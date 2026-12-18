import { describe, it, expect, beforeEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import {
  callAiChat,
  createDefaultAiConfig,
  extractJsonFromText,
  GEMINI_DEFAULT_ENDPOINT,
  GEMINI_DEFAULT_MODEL,
  getAiDailyUsage,
  isAiFeatureEnabled,
  isAiReady,
  listGeminiModels,
  resetAiDailyUsage,
  testAiConnection,
} from '../../src/core/ai-connector';
import { createContentIndex } from '../../src/core/content-index';
import type { AiConfig, SubjectId } from '../../src/core/types';
import {
  buildDynamicHarness,
  evaluateSafeMathExpr,
  SUBJECT_HARNESS_PROFILES,
} from '../../src/engines/ai-harness';
import {
  generateDynamicDst,
  generateDynamicExercises,
  gradeEssayWithAi,
  LANGUAGE_COACH_SCENARIOS,
  runLanguageCoachTurn,
  runSocraticTutorTurn,
  validateAndSanitizeAiQuestions,
} from '../../src/engines/ai-workflows';
import {
  createEmptyDatabase,
  dbToSyncPayload,
  normalizeUserSettings,
  resetMemoryFallback,
  saveDatabase,
} from '../../src/storage/db';
import { applySyncPayloadToDb, validateSyncPayload } from '../../src/storage/sync';
import { AppProvider } from '../../src/ui/state/AppContext';
import { SettingsView } from '../../src/ui/settings/SettingsView';
import { AiTutorDrawer } from '../../src/ui/ai/AiTutorDrawer';
import { AiLanguageCoach } from '../../src/ui/ai/AiLanguageCoach';

function makeGeminiConfig(overrides?: Partial<AiConfig>): AiConfig {
  return {
    ...createDefaultAiConfig(1000),
    enabled: true,
    provider: 'gemini',
    endpoint: GEMINI_DEFAULT_ENDPOINT,
    model: GEMINI_DEFAULT_MODEL,
    apiKey: 'AIzaSyTestKey123',
    dailyQuota: 60,
    ...overrides,
  };
}

function makeMockFetchJson(payload: unknown, status = 200): typeof fetch {
  return vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  })) as unknown as typeof fetch;
}

describe('Gemini BYOK Connector, Storage & Sync Safety', () => {
  beforeEach(() => {
    resetAiDailyUsage();
    resetMemoryFallback();
  });

  it('calls native Gemini generateContent with x-goog-api-key, systemInstruction, audio inlineData & responseJsonSchema', async () => {
    const mockFetch = makeMockFetchJson({
      candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
    });

    const res = await callAiChat(
      {
        systemPrompt: 'Système pédagogique 4e',
        messages: [
          {
            role: 'user',
            parts: [
              { inlineAudio: { mimeType: 'audio/webm', base64Data: 'AAAA' } },
              { text: 'Bonjour' },
            ],
          },
        ],
        responseSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
        maxOutputTokens: 200,
      },
      makeGeminiConfig(),
      mockFetch,
    );

    expect(res.ok).toBe(true);
    expect(res.text).toBe('{"ok":true}');
    expect(getAiDailyUsage().count).toBe(1);

    const [url, init] = (mockFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toContain(`/v1beta/models/${GEMINI_DEFAULT_MODEL}:generateContent`);
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('AIzaSyTestKey123');
    const body = JSON.parse(String(init.body));
    expect(body.systemInstruction.parts[0].text).toBe('Système pédagogique 4e');
    expect(body.contents[0].parts[0].inlineData).toEqual({
      mimeType: 'audio/webm',
      data: 'AAAA',
    });
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.responseJsonSchema).toBeDefined();
    expect(body.generationConfig.maxOutputTokens).toBeGreaterThanOrEqual(2048);
  });

  it('filters out Gemini thought:true parts so thinking tokens never leak or corrupt JSON', async () => {
    const mockFetch = makeMockFetchJson({
      candidates: [
        {
          content: {
            parts: [
              { thought: true, text: 'Internal reasoning...' },
              { text: 'OK Cap 4e' },
            ],
          },
          finishReason: 'STOP',
        },
      ],
    });
    const res = await testAiConnection(makeGeminiConfig(), mockFetch);
    expect(res.ok).toBe(true);
    expect(res.text).toBe('OK Cap 4e');
    const [, init] = (mockFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    const body = JSON.parse(String(init.body));
    expect(body.generationConfig?.maxOutputTokens).toBeUndefined();
  });

  it('enforces soft daily quota and skips quota on testAiConnection', async () => {
    const cfg = makeGeminiConfig({ dailyQuota: 5 });
    const mockFetch = makeMockFetchJson({
      candidates: [{ content: { parts: [{ text: 'OK Cap 4e' }] } }],
    });

    const ping = await testAiConnection(cfg, mockFetch);
    expect(ping.ok).toBe(true);
    expect(getAiDailyUsage().count).toBe(0);

    for (let i = 0; i < 5; i += 1) {
      const r = await callAiChat(
        { systemPrompt: 'test', messages: [{ role: 'user', parts: [{ text: 'hi' }] }] },
        cfg,
        mockFetch,
      );
      expect(r.ok).toBe(true);
    }

    const blocked = await callAiChat(
      { systemPrompt: 'test', messages: [{ role: 'user', parts: [{ text: 'hi' }] }] },
      cfg,
      mockFetch,
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toContain('Plafond quotidien atteint');
  });

  it('discovers generateContent Gemini models and filters out embedding/imagen/veo/tts models', async () => {
    const mockFetch = makeMockFetchJson({
      models: [
        {
          name: 'models/gemini-3.8-flash',
          displayName: 'Gemini 3.8 Flash',
          supportedGenerationMethods: ['generateContent'],
        },
        {
          name: 'models/gemini-embedding-001',
          displayName: 'Embedding',
          supportedGenerationMethods: ['embedContent'],
        },
        {
          name: 'models/gemini-3.8-flash-tts',
          displayName: 'Gemini TTS',
          supportedGenerationMethods: ['generateContent'],
        },
        {
          name: 'models/gemini-2.5-pro',
          displayName: 'Gemini 2.5 Pro',
          supportedGenerationMethods: ['generateContent'],
        },
      ],
    });

    const res = await listGeminiModels('AIzaSyKey', GEMINI_DEFAULT_ENDPOINT, mockFetch);
    expect(res.ok).toBe(true);
    expect(res.models.map((m) => m.id)).toEqual(['gemini-3.8-flash', 'gemini-2.5-pro']);
  });

  it('extracts JSON robustly from fenced and wrapped responses', () => {
    expect(extractJsonFromText('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(extractJsonFromText('Voici le résultat : {"b": [2, 3]} merci !')).toEqual({
      b: [2, 3],
    });
  });

  it('preserves gemini provider & features in db normalization while stripping apiKey from sync export and protecting local apiKey on merge', () => {
    const db = createEmptyDatabase(1000);
    db.settings.ai = makeGeminiConfig({
      features: { tutor: true, languages: true, dynamicExercises: false },
      dailyQuota: 120,
    });
    const normalized = normalizeUserSettings(db.settings, createEmptyDatabase(1000).settings);
    expect(normalized.ai.provider).toBe('gemini');
    expect(normalized.ai.dailyQuota).toBe(120);
    expect(normalized.ai.features?.dynamicExercises).toBe(false);
    expect(isAiReady(normalized.ai)).toBe(true);
    expect(isAiFeatureEnabled(normalized.ai, 'tutor')).toBe(true);
    expect(isAiFeatureEnabled(normalized.ai, 'dynamicExercises')).toBe(false);

    const syncPayload = dbToSyncPayload(db, 2000);
    expect(syncPayload.settings.ai.apiKey).toBe('');
    const validated = validateSyncPayload(syncPayload);
    expect(validated.settings.ai.apiKey).toBe('');

    const merged = applySyncPayloadToDb(db, validated);
    expect(merged.settings.ai.apiKey).toBe('AIzaSyTestKey123');
    expect(merged.settings.ai.provider).toBe('gemini');
  });
});

describe('Dynamic Pedagogical Harness & Zero-Eval Math Verifier', () => {
  const index = createContentIndex();

  it('defines tailored harness profiles for all 8 college subjects', () => {
    const subjects: SubjectId[] = ['maths', 'fr', 'phys', 'svt', 'hg', 'en', 'es', 'tech'];
    for (const s of subjects) {
      const p = SUBJECT_HARNESS_PROFILES[s];
      expect(p).toBeDefined();
      expect(p.persona.length).toBeGreaterThan(20);
      expect(p.programBoundaries.length).toBeGreaterThan(20);
      expect(p.errorWatchlist.length).toBeGreaterThanOrEqual(2);
      expect(p.quickPrompts.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('grounds harness dynamically on chapter methods, pitfalls, fast pace, and FSRS illusions', () => {
    const db = createEmptyDatabase(1000);
    db.settings.studyPace = 'fast';
    const pythChapter = index.getChapter('m_pyth')!;
    expect(pythChapter).toBeDefined();

    db.notions[pythChapter.defaultNotion] = {
      notionId: pythChapter.defaultNotion,
      chapterId: pythChapter.id,
      subjectId: 'maths',
      seen: true,
      attempts: 3,
      correct: 1,
      currentTier: 2,
      masteryScore: 35,
      updatedAt: 1000,
    };
    db.fsrs[pythChapter.defaultNotion] = {
      id: pythChapter.defaultNotion,
      kind: 'notion',
      stability: 1,
      difficulty: 7,
      elapsedDays: 1,
      scheduledDays: 1,
      reps: 3,
      lapses: 2,
      state: 'relearning',
      dueDate: '2026-12-10',
      overconfidenceCount: 2,
      updatedAt: 1000,
    };

    const harness = buildDynamicHarness(db, index, {
      mode: 'socratic_tutor',
      subjectId: 'maths',
      chapterId: pythChapter.id,
    });

    expect(harness.badgeLabel).toContain('Mathématiques');
    expect(harness.badgeLabel).toContain('Défi');
    expect(harness.systemPrompt).toContain('MODE COMPAGNON PÉDAGOGIQUE 4e');
    expect(harness.systemPrompt).toContain('NE TERMINE PAS chaque réponse par une question');
    expect(harness.systemPrompt).toContain('Illusion fréquente');
    expect(harness.weakSignals.length).toBeGreaterThanOrEqual(2);
    expect(harness.guardrails.some((g) => g.includes('Compagnon pédagogique'))).toBe(true);

    // Verify all 4 companion intents + stepHeading & feedbackSummary grounding
    const companionHarness = buildDynamicHarness(db, index, {
      mode: 'socratic_tutor',
      subjectId: 'maths',
      chapterId: pythChapter.id,
      tutorIntent: 'companion',
      stepHeading: 'Triangle rectangle et hypoténuse',
      feedbackSummary: 'Réponse à corriger',
    });
    expect(companionHarness.systemPrompt).toContain('COMPAGNON DE COURS');
    expect(companionHarness.systemPrompt).toContain('Triangle rectangle et hypoténuse');
    expect(companionHarness.systemPrompt).toContain('Réponse à corriger');

    const exerciseHelp = buildDynamicHarness(db, index, {
      mode: 'socratic_tutor',
      subjectId: 'maths',
      chapterId: pythChapter.id,
      tutorIntent: 'exercise_help',
    });
    expect(exerciseHelp.systemPrompt).toContain('NE DONNE PAS la réponse finale');
    expect(exerciseHelp.guardrails.some((g) => g.includes('sans spoiler'))).toBe(true);

    const deepDive = buildDynamicHarness(db, index, {
      mode: 'socratic_tutor',
      subjectId: 'maths',
      chapterId: pythChapter.id,
      tutorIntent: 'deep_dive',
    });
    expect(deepDive.systemPrompt).toContain('ALLER PLUS LOIN');
    expect(deepDive.guardrails.some((g) => g.includes('4e → Brevet'))).toBe(true);

    const quizMe = buildDynamicHarness(db, index, {
      mode: 'socratic_tutor',
      subjectId: 'maths',
      chapterId: pythChapter.id,
      tutorIntent: 'quiz_me',
    });
    expect(quizMe.systemPrompt).toContain('MINI-DÉFI');
    expect(quizMe.guardrails.some((g) => g.includes('mini-défi'))).toBe(true);
  });

  it('evaluates pure math expressions deterministically without eval and blocks invalid inputs', () => {
    expect(evaluateSafeMathExpr('sqrt(3^2 + 4^2)')).toBeCloseTo(5, 6);
    expect(evaluateSafeMathExpr('(12 + 8) / 4 * 2.5')).toBeCloseTo(12.5, 6);
    expect(evaluateSafeMathExpr('round(sqrt(50) * 100) / 100')).toBeCloseTo(7.07, 6);
    expect(evaluateSafeMathExpr('cosdeg(60)')).toBeCloseTo(0.5, 6);
    expect(evaluateSafeMathExpr('10 / 0')).toBeNull();
    expect(evaluateSafeMathExpr('window.alert(1)')).toBeNull();
    expect(evaluateSafeMathExpr('')).toBeNull();
  });
});

describe('AI Workflows (Tutor, Oral Coach, Essay Grader, Dynamic Exercises & DST)', () => {
  const index = createContentIndex();

  beforeEach(() => {
    resetAiDailyUsage();
  });

  it('runs multi-turn Socratic tutor with audio input', async () => {
    const db = createEmptyDatabase(1000);
    const mockFetch = makeMockFetchJson({
      candidates: [
        {
          content: {
            parts: [
              {
                text: 'Très bien vu pour le triangle rectangle ! Quel est le côté le plus long ici ?',
              },
            ],
          },
        },
      ],
    });

    const res = await runSocraticTutorTurn({
      db,
      contentIndex: index,
      scope: { subjectId: 'maths', chapterId: 'm_pyth' },
      history: [],
      userAudio: { mimeType: 'audio/webm', base64Data: 'AUDIO_B64' },
      config: makeGeminiConfig(),
      fetchImpl: mockFetch,
    });

    expect(res.ok).toBe(true);
    expect(res.reply).toContain('triangle rectangle');
    expect(res.harness.subjectId).toBe('maths');
  });

  it('runs interactive Language Oral Coach and validates structured corrections & pronunciation tip', async () => {
    const db = createEmptyDatabase(1000);
    const scenario = LANGUAGE_COACH_SCENARIOS.find((s) => s.lang === 'en')!;
    const structured = {
      transcript: 'Yesterday I have went to London with my family.',
      reply: 'Oh, London is amazing! What was your favourite place there?',
      replyFrenchHint: 'Oh, Londres est génial ! Quel a été ton endroit préféré là-bas ?',
      pronunciationTip: 'Pense à bien prononcer le "th" de "with" avec la langue entre les dents.',
      corrections: [
        {
          original: 'I have went',
          corrected: 'I went',
          rule: 'Avec une date passée précise (yesterday), on utilise le prétérit simple.',
        },
      ],
      nextPromptSuggestions: ['My favourite place was the British Museum!', 'I loved Big Ben.'],
    };
    const mockFetch = makeMockFetchJson({
      candidates: [{ content: { parts: [{ text: JSON.stringify(structured) }] } }],
    });

    const res = await runLanguageCoachTurn({
      db,
      contentIndex: index,
      lang: 'en',
      scenario,
      levelMode: 'B1',
      history: [{ role: 'model', text: scenario.openingLine }],
      userAudio: { mimeType: 'audio/webm', base64Data: 'VOICE_B64' },
      config: makeGeminiConfig(),
      fetchImpl: mockFetch,
    });

    expect(res.ok).toBe(true);
    expect(res.data?.transcript).toContain('London');
    expect(res.data?.pronunciationTip).toContain('with');
    expect(res.data?.corrections).toHaveLength(1);
    expect(res.data?.nextPromptSuggestions.length).toBe(2);
  });

  it('grades essays strictly within rubric bounds and clamps out-of-range scores', async () => {
    const db = createEmptyDatabase(1000);
    const rubric = [
      { label: 'Respect de la consigne', max: 2 },
      { label: 'Correction de la langue', max: 3 },
    ];
    const mockFetch = makeMockFetchJson({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  criteria: [
                    { index: 0, earned: 99, comment: 'Très bien traité.' },
                    { index: 1, earned: 2.3, comment: 'Quelques petites erreurs de temps.' },
                  ],
                  strengths: ['Idées claires et bien organisées'],
                  improvements: ['Attention au prétérit de go (went)'],
                  improvedSample: 'Last weekend, I went to the park with my friends.',
                  encouragement: 'Très bon effort !',
                }),
              },
            ],
          },
        },
      ],
    });

    const res = await gradeEssayWithAi({
      db,
      contentIndex: index,
      subjectId: 'en',
      prompt: 'Describe your last weekend (50-80 words).',
      studentText: 'Last weekend I go to the park with my friends and we played football.',
      rubric,
      config: makeGeminiConfig(),
      fetchImpl: mockFetch,
    });

    expect(res.ok).toBe(true);
    expect(res.data?.criteria[0]?.earned).toBe(2); // clamped from 99 to max 2
    expect(res.data?.criteria[1]?.earned).toBe(2.5); // rounded to 0.5 granularity
    expect(res.data?.totalEarned).toBe(4.5);
    expect(res.data?.totalMax).toBe(5);
  });

  it('rejects hallucinated math answers via deterministic verificationExpr cross-check', () => {
    const sanitized = validateAndSanitizeAiQuestions(
      {
        title: 'Pythagore Défi',
        questions: [
          {
            type: 'num',
            prompt: 'Un triangle rectangle a des côtés de 6 cm et 8 cm. Calcule l’hypoténuse.',
            answerNumber: 10,
            verificationExpr: 'sqrt(6^2 + 8^2)',
            unit: 'cm',
            explanation: '6² + 8² = 100, donc √100 = 10 cm.',
          },
          {
            type: 'num',
            prompt: 'Question hallucinée : calcule 5 × 5.',
            answerNumber: 42, // Hallucination!
            verificationExpr: '5 * 5',
            explanation: 'Faux calcul.',
          },
          {
            type: 'qcm',
            prompt: 'Dans un triangle rectangle, le plus grand côté s’appelle :',
            opts: ['La médiane', "L'hypoténuse", 'La hauteur', 'La bissectrice'],
            answerIndex: 1,
            explanation: "L'hypoténuse est opposée à l'angle droit.",
          },
        ],
      },
      {
        subjectId: 'maths',
        chapterId: 'm_pyth',
        defaultNotionId: 'm_pyth',
        allowEssay: false,
        strictMathVerification: true,
        idPrefix: 'test_ai',
      },
    );

    expect(sanitized).not.toBeNull();
    expect(sanitized!.questions).toHaveLength(2);
    expect(sanitized!.rejectedCount).toBe(1);
    expect(sanitized!.questions[0]!.answer).toBe(10);
  });

  it('generates dynamic exercises and an exact 20-point Contrôle Blanc IA (including optional essay)', async () => {
    const db = createEmptyDatabase(1000);
    const mockExFetch = makeMockFetchJson({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  title: 'Pythagore appliqué',
                  questions: [
                    {
                      type: 'num',
                      prompt: 'Échelle de 5 m posée à 3 m du mur. Hauteur atteinte ?',
                      answerNumber: 4,
                      verificationExpr: 'sqrt(5^2 - 3^2)',
                      unit: 'm',
                      explanation: '√(25 - 9) = 4 m.',
                      hints: ['Identifie l’hypoténuse (l’échelle).', 'Calcule 5² − 3².'],
                    },
                    {
                      type: 'tf',
                      prompt: 'Si AB² + BC² = AC², alors le triangle ABC est rectangle en B.',
                      answerBoolean: true,
                      explanation: 'C’est la réciproque du théorème de Pythagore.',
                    },
                    {
                      type: 'qcm',
                      prompt: 'Quelle est la valeur de √81 ?',
                      opts: ['7', '8', '9', '10'],
                      answerIndex: 2,
                      explanation: '9 × 9 = 81.',
                    },
                    {
                      type: 'essay',
                      prompt: 'Explique comment vérifier si un mur est perpendiculaire au sol.',
                      rubric: [
                        { label: 'Choix des mesures', max: 2 },
                        { label: 'Calcul et conclusion', max: 2 },
                      ],
                      model: 'On utilise la règle 3-4-5 et la réciproque de Pythagore.',
                      explanation: 'Démarche attendue.',
                    },
                  ],
                }),
              },
            ],
          },
        },
      ],
    });

    const exRes = await generateDynamicExercises({
      db,
      contentIndex: index,
      chapterId: 'm_pyth',
      count: 3,
      config: makeGeminiConfig(),
      fetchImpl: mockExFetch,
    });
    expect(exRes.ok).toBe(true);
    expect(exRes.questions).toHaveLength(3); // essay automatically excluded from daily exercises

    const dstRes = await generateDynamicDst({
      db,
      contentIndex: index,
      chapterId: 'm_pyth',
      format: 'court',
      includeEssay: true,
      config: makeGeminiConfig(),
      fetchImpl: mockExFetch,
    });
    expect(dstRes.ok).toBe(true);
    expect(dstRes.dst?.isGenerated).toBe(true);
    expect(dstRes.dst?.questions).toHaveLength(4);
    const totalPts = (dstRes.dst?.questions ?? []).reduce((s, q) => s + (q.points ?? 0), 0);
    expect(totalPts).toBeCloseTo(20, 5);
  });
});

describe('AI UI Components (SettingsView, AiTutorDrawer, AiLanguageCoach) — Zero /20', () => {
  beforeEach(async () => {
    resetAiDailyUsage();
    resetMemoryFallback();
    const db = createEmptyDatabase(Date.now());
    db.settings.ai = makeGeminiConfig();
    await saveDatabase(db);
  });

  it('SettingsView exposes Gemini provider, model selector, test & load-models buttons', async () => {
    render(
      <AppProvider>
        <SettingsView />
      </AppProvider>,
    );

    const toggle = await screen.findByTestId('settings-ai-advanced-toggle');
    fireEvent.click(toggle);

    expect(screen.getByTestId('settings-ai-panel')).toBeInTheDocument();
    expect(screen.getByTestId('settings-ai-provider-select')).toHaveValue('gemini');
    expect(screen.getByTestId('settings-ai-model-select')).toBeInTheDocument();
    expect(screen.getByTestId('settings-ai-test-btn')).toBeInTheDocument();
    expect(screen.getByTestId('settings-ai-load-models-btn')).toBeInTheDocument();
  });

  it('AiTutorDrawer displays Dynamic Harness badge & guardrails and enforces ZERO /20', async () => {
    render(
      <AppProvider>
        <AiTutorDrawer open={true} onClose={() => {}} subjectId="maths" chapterId="m_pyth" />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('ai-tutor-drawer')).toBeInTheDocument();
    });
    expect(screen.getByTestId('ai-harness-badge').textContent).toContain('Mathématiques');
    expect(screen.getByTestId('ai-tutor-drawer').textContent).not.toMatch(/\/\s*20/);
  });

  it('AiLanguageCoach opens EN oral scenario panel and enforces ZERO /20', async () => {
    render(
      <AppProvider>
        <AiLanguageCoach activeLang="en" />
      </AppProvider>,
    );

    const toggleBtn = await screen.findByTestId('ai-language-coach-toggle');
    fireEvent.click(toggleBtn);

    expect(screen.getByTestId('ai-coach-text-input')).toBeInTheDocument();
    expect(screen.getByTestId('ai-language-coach-card').textContent).toContain('At a London café');
    expect(screen.getByTestId('ai-language-coach-card').textContent).not.toMatch(/\/\s*20/);
  });
});
