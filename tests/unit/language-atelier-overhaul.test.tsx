// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { getLanguageBank } from '../../src/data/registry';
import {
  buildAudioDictationDrill,
  getConjugationTable,
  getFalseFriendsList,
  getVocabDrill,
  getVocabList,
  getVocabMasteryMeta,
  getVocabThemeStats,
} from '../../src/engines/language-ateliers';
import {
  buildVocabCoachScenario,
  generateAudioComprehensionWithAi,
  generateCustomVocabListWithAi,
  generateWritingPromptWithAi,
  runLanguageCoachTurn,
} from '../../src/engines/ai-workflows';
import { parseManualVocabLines } from '../../src/ui/explorer/langAtelierShared';
import {
  createEmptyDatabase,
  DB_NAME,
  dbToSyncPayload,
  loadDatabase,
  resetMemoryFallback,
  saveDatabase,
  type AppDatabase,
} from '../../src/storage/db';
import { decodeSyncCode, encodeSyncCode, mergeSyncPayloads } from '../../src/storage/sync';
import { createDefaultAiConfig } from '../../src/core/ai-connector';
import { createContentIndex } from '../../src/core/content-index';
import type { AiConfig, CustomVocabList } from '../../src/core/types';
import { AppProvider, useApp } from '../../src/ui/state/AppContext';
import { LanguageAteliersView } from '../../src/ui/explorer/LanguageAteliersView';

function createEnabledAiSettings(): AiConfig {
  const base = createDefaultAiConfig();
  return {
    ...base,
    enabled: true,
    provider: 'openai_compatible',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
    apiKey: 'sk-test-local-only',
    features: {
      ...base.features,
      tutor: true,
      languages: true,
      dynamicExercises: true,
    },
  };
}

function makeMockFetch(replyContent: string): typeof fetch {
  return vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content: replyContent } }],
      usage: { prompt_tokens: 40, completion_tokens: 60, total_tokens: 100 },
    }),
    text: async () => replyContent,
  })) as unknown as typeof fetch;
}

async function clearStorage(): Promise<void> {
  resetMemoryFallback();
  localStorage.clear();
  sessionStorage.clear();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

const ReadyGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { ready } = useApp();
  if (!ready) return <div data-testid="booting">loading</div>;
  return <>{children}</>;
};

async function renderAteliers(seedDb?: (db: AppDatabase) => void) {
  if (seedDb) {
    const db = createEmptyDatabase(Date.now());
    seedDb(db);
    await saveDatabase(db);
  }
  const view = render(
    <AppProvider>
      <ReadyGate>
        <LanguageAteliersView />
      </ReadyGate>
    </AppProvider>,
  );
  await waitFor(() => {
    expect(screen.getByTestId('langues-view')).toBeTruthy();
  });
  return view;
}

describe('Language Ateliers Overhaul — Content Banks & Engine Helpers', () => {
  it('ensures every EN (14) and ES (13) theme is richly populated under cumulative 6e–4e and 4e filters', () => {
    const bank = getLanguageBank();
    expect(bank.vocabSrs.themes.en).toHaveLength(14);
    expect(bank.vocabSrs.themes.es).toHaveLength(13);

    for (const theme of bank.vocabSrs.themes.en) {
      const upTo4e = getVocabList('en', { theme: theme.id, level: 'up_to_4e' });
      const only4e = getVocabList('en', { theme: theme.id, level: '4e' });
      expect(upTo4e.length, `EN theme ${theme.id} in 6e-4e`).toBeGreaterThanOrEqual(22);
      expect(only4e.length, `EN theme ${theme.id} in 4e`).toBeGreaterThanOrEqual(12);
    }

    for (const theme of bank.vocabSrs.themes.es) {
      const upTo4e = getVocabList('es', { theme: theme.id, level: 'up_to_4e' });
      const only4e = getVocabList('es', { theme: theme.id, level: '4e' });
      expect(upTo4e.length, `ES theme ${theme.id} in 6e-4e`).toBeGreaterThanOrEqual(24);
      expect(only4e.length, `ES theme ${theme.id} in 4e`).toBeGreaterThanOrEqual(12);
    }
  });

  it('computes 5 clear French mastery statuses without box jargon', () => {
    expect(getVocabMasteryMeta(undefined)).toMatchObject({ status: 'new', label: 'Nouveau' });
    expect(
      getVocabMasteryMeta({ box: 1, ok: 0, ko: 1, nextReview: '2026-12-13', lastReview: '2026-12-12' }),
    ).toMatchObject({
      status: 'review',
      label: 'À revoir',
    });
    expect(
      getVocabMasteryMeta({ box: 2, ok: 1, ko: 0, nextReview: '2026-12-14', lastReview: '2026-12-12' }),
    ).toMatchObject({
      status: 'learning',
      label: 'En cours',
    });
    expect(
      getVocabMasteryMeta({ box: 4, ok: 3, ko: 0, nextReview: '2026-12-20', lastReview: '2026-12-12' }),
    ).toMatchObject({
      status: 'almost',
      label: 'Presque acquis',
    });
    expect(
      getVocabMasteryMeta({ box: 5, ok: 5, ko: 0, nextReview: '2026-12-26', lastReview: '2026-12-12' }),
    ).toMatchObject({
      status: 'mastered',
      label: 'Maîtrisé ✓',
    });
  });

  it('supports getVocabList, getVocabThemeStats, context cloze, flashcard, onlyToReview, vocabIds, and custom lists', () => {
    const db = createEmptyDatabase(1000);
    const customList: CustomVocabList = {
      id: 'custom_test_1',
      lang: 'en',
      title: 'Chapitre London',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
      source: 'manual',
      items: [
        {
          id: 'c1',
          theme: 'custom:custom_test_1',
          level: '4e',
          target: 'underground',
          fr: 'le métro',
          pos: 'nom',
          example: 'We took the underground to Westminster.',
        },
        {
          id: 'c2',
          theme: 'custom:custom_test_1',
          level: '4e',
          target: 'bridge',
          fr: 'le pont',
          pos: 'nom',
          example: 'Tower Bridge crosses the Thames.',
        },
        {
          id: 'c3',
          theme: 'custom:custom_test_1',
          level: '4e',
          target: 'palace',
          fr: 'le palais',
          pos: 'nom',
          example: 'Buckingham Palace is famous.',
        },
      ],
    };
    db.langStats.customVocabLists = [customList];
    db.langSRS.vocab.en = {
      c1: { box: 1, ok: 0, ko: 2, nextReview: '2026-12-13', lastReview: '2026-12-12' },
      c2: { box: 4, ok: 4, ko: 0, nextReview: '2026-12-26', lastReview: '2026-12-12' },
    };

    const listItems = getVocabList('en', { theme: 'custom:custom_test_1', level: 'all' }, db);
    expect(listItems).toHaveLength(3);
    expect(listItems[0]!.id).toBe('c1');
    expect(listItems[0]!.masteryStatus).toBe('review');

    const reviewOnly = getVocabDrill(
      'en',
      { theme: 'custom:custom_test_1', level: 'all', onlyToReview: true, mode: 'context', count: 5 },
      db,
    );
    expect(reviewOnly).toHaveLength(1);
    expect(reviewOnly[0]!.vocabId).toBe('c1');
    expect(reviewOnly[0]!.q).toContain('___');
    expect(reviewOnly[0]!.target).toBe('underground');

    const targetedRetry = getVocabDrill(
      'en',
      { theme: 'custom:custom_test_1', level: 'all', vocabIds: ['c3'], mode: 'flashcard', count: 5 },
      db,
    );
    expect(targetedRetry).toHaveLength(1);
    expect(targetedRetry[0]!.vocabId).toBe('c3');
    expect(targetedRetry[0]!.mode).toBe('flashcard');

    const stats = getVocabThemeStats('en', 'up_to_4e', db);
    const customStat = stats.find((s) => s.id === 'custom:custom_test_1');
    expect(customStat).toMatchObject({ total: 3, mastered: 1, toReview: 1, isCustom: true });

    const dict = buildAudioDictationDrill('en', { source: 'vocab', theme: 'custom:custom_test_1', count: 3 }, db);
    expect(dict).toHaveLength(3);
    expect(dict.map((d) => d.expected).sort()).toEqual(['bridge', 'palace', 'underground']);
  });

  it('exposes complete False Friends study lists and full FR (80) & ES (85) conjugation tables', () => {
    expect(getFalseFriendsList('en')).toHaveLength(58);
    expect(getFalseFriendsList('es')).toHaveLength(48);
    expect(getFalseFriendsList('en', { search: 'actuellement' }).some((f) => f.word === 'actually')).toBe(true);

    const bank = getLanguageBank();
    expect(bank.conjugationFr.verbs).toHaveLength(80);
    expect(bank.conjugationEs.verbs).toHaveLength(85);

    for (const v of bank.conjugationFr.verbs) {
      const table = getConjugationTable('fr', v.id);
      expect(table, `FR table ${v.id}`).not.toBeNull();
      expect(table!.tables.length).toBeGreaterThanOrEqual(6);
      for (const t of table!.tables) {
        expect(t.rows.length).toBeGreaterThan(0);
      }
    }

    for (const v of bank.conjugationEs.verbs) {
      const table = getConjugationTable('es', v.id);
      expect(table, `ES table ${v.id}`).not.toBeNull();
      expect(table!.tables.length).toBeGreaterThanOrEqual(5);
    }

    const despertarse = getConjugationTable('es', 'despertarse');
    const impAf = despertarse?.tables.find((t) => t.tenseId === 'imperativo_af');
    expect(impAf?.rows.some((r) => /despiértate/i.test(r.form))).toBe(true);
  });

  it('parses manual teacher vocab handouts cleanly across common separators', () => {
    const parsed = parseManualVocabLines(
      [
        'to achieve ; réussir / accomplir',
        'freedom - la liberté',
        'reliable\tfiable',
        'freedom ; doublon ignoré',
        'ligne sans séparateur',
        'schedule = emploi du temps',
      ].join('\n'),
      'list_test',
      '4e',
      'target_first',
    );
    expect(parsed).toHaveLength(4);
    expect(parsed[0]).toMatchObject({ target: 'to achieve', fr: 'réussir / accomplir' });
    expect(parsed[1]).toMatchObject({ target: 'freedom', fr: 'la liberté' });
    expect(parsed[2]).toMatchObject({ target: 'reliable', fr: 'fiable' });
    expect(parsed[3]).toMatchObject({ target: 'schedule', fr: 'emploi du temps' });
  });

  it('preserves customVocabLists, customAudioDrills, and customWritingPrompts across sync encode/decode/merge', () => {
    const dbA = createEmptyDatabase(1000);
    dbA.langStats.customVocabLists = [
      {
        id: 'list_a',
        lang: 'en',
        title: 'Liste A',
        createdAt: 1000,
        updatedAt: 2000,
        source: 'manual',
        items: [{ id: 'w1', theme: 'custom:list_a', level: '4e', target: 'castle', fr: 'château', pos: 'nom', example: '' }],
      },
    ];
    dbA.langStats.customAudioDrills = [
      {
        id: 'aud_a',
        lang: 'en',
        level: '4e',
        title: 'Dublin Trip',
        transcript: 'Last summer we visited Dublin and walked across the Liffey river.',
        ipaHint: '/ˈdʌblɪn/',
        questions: [
          { q: 'Where did they go?', o: ['Dublin', 'London', 'Paris'], a: 0, x: 'Dublin is mentioned.' },
        ],
      },
    ];
    dbA.langStats.customWritingPrompts = [
      {
        id: 'wr_a',
        lang: 'fr',
        level: '4e',
        title: 'Sujet perso',
        source: { author: 'Perso', title: 'Sujet perso', reference: '4e', lines: [] },
        comprehensionQs: [],
        prompt: 'Rédige un paragraphe sur ton livre préféré.',
        minWords: 80,
        maxWords: 140,
        suggestedConnectorFns: ['intro'],
        rubric: [{ label: 'Contenu', max: 20, detail: 'Complet' }],
        model: 'Un modèle rédigé.',
        analysis: [],
        errors: [],
      },
    ];

    const payloadA = dbToSyncPayload(dbA, 2000);
    const code = encodeSyncCode(payloadA);
    const decoded = decodeSyncCode(code);
    expect(decoded.langStats?.customVocabLists).toHaveLength(1);
    expect(decoded.langStats?.customAudioDrills).toHaveLength(1);
    expect(decoded.langStats?.customWritingPrompts).toHaveLength(1);

    const dbB = createEmptyDatabase(1500);
    const merged = mergeSyncPayloads(dbToSyncPayload(dbB, 1500), decoded);
    expect(merged.langStats?.customVocabLists?.[0]?.title).toBe('Liste A');
    expect(merged.langStats?.customAudioDrills?.[0]?.title).toBe('Dublin Trip');
    expect(merged.langStats?.customWritingPrompts?.[0]?.title).toBe('Sujet perso');
  });
});

describe('Language Ateliers Overhaul — Optional AI Workflows (Mocked)', () => {
  const contentIndex = createContentIndex();

  it('generates custom vocab list, audio comprehension, and writing prompt via AI workflows', async () => {
    const db = createEmptyDatabase(1000);
    const config = createEnabledAiSettings();

    const vocabFetch = makeMockFetch(
      JSON.stringify({
        title: 'Les médias et Internet',
        items: [
          { target: 'headline', fr: 'le gros titre', example: 'The headline caught my eye.' },
          { target: 'source', fr: 'la source', example: 'Always check your source.' },
          { target: 'fact-check', fr: 'vérifier les faits', example: 'Journalists fact-check every claim.' },
        ],
      }),
    );
    const vocabRes = await generateCustomVocabListWithAi({
      db,
      contentIndex,
      lang: 'en',
      topic: 'Les médias',
      count: 10,
      config,
      fetchImpl: vocabFetch,
    });
    expect(vocabRes.ok).toBe(true);
    expect(vocabRes.list?.items).toHaveLength(3);
    expect(vocabRes.list?.source).toBe('ai');

    const audioFetch = makeMockFetch(
      JSON.stringify({
        title: 'A Weekend in Edinburgh',
        transcript:
          'Last Saturday my cousin and I took the train to Edinburgh. We climbed Arthur’s Seat and visited the castle before eating fish and chips.',
        questions: [
          { q: 'How did they travel?', o: ['By train', 'By bus', 'By plane'], a: 0, x: 'They took the train.' },
          { q: 'What did they climb?', o: ['Ben Nevis', 'Arthur’s Seat', 'Snowdon'], a: 1, x: 'Arthur’s Seat.' },
          { q: 'What did they eat?', o: ['Pizza', 'Fish and chips', 'Burgers'], a: 1, x: 'Fish and chips.' },
        ],
      }),
    );
    const audioRes = await generateAudioComprehensionWithAi({
      db,
      contentIndex,
      lang: 'en',
      topic: 'Édimbourg',
      level: '4e',
      config,
      fetchImpl: audioFetch,
    });
    expect(audioRes.ok).toBe(true);
    expect(audioRes.drill?.questions).toHaveLength(3);

    const writingFetch = makeMockFetch(
      JSON.stringify({
        title: 'Décrire une invention utile',
        sourceTitle: 'Inventions au collège',
        sourceLines: ['Une invention utile répond à un besoin concret.'],
        comprehensionQs: [
          { q: 'Quel est le thème ?', o: ['Une invention', 'Un voyage'], a: 0, x: 'Une invention.' },
        ],
        prompt: 'Présente une invention récente qui améliore le quotidien des collégiens.',
        minWords: 120,
        maxWords: 180,
        rubric: [
          { label: 'Réponse au sujet', max: 6, detail: 'Complet' },
          { label: 'Arguments et exemples', max: 6, detail: 'Précis' },
          { label: 'Cohérence et connecteurs', max: 4, detail: 'Fluide' },
          { label: 'Correction de la langue', max: 4, detail: 'Soigné' },
        ],
        model: 'Parmi les inventions utiles au collège, la liseuse numérique permet de transporter tous ses livres.',
        analysis: ['Structure en 3 paragraphes.'],
        errors: ['Oublier des exemples concrets.'],
      }),
    );
    const writingRes = await generateWritingPromptWithAi({
      db,
      contentIndex,
      lang: 'fr',
      topic: 'Invention utile',
      level: '4e',
      config,
      fetchImpl: writingFetch,
    });
    expect(writingRes.ok).toBe(true);
    const rubricSum = writingRes.promptItem?.rubric.reduce((s, r) => s + r.max, 0);
    expect(rubricSum).toBe(20);
  });

  it('injects vocabulary theme target words into Language Coach turn prompt', async () => {
    const db = createEmptyDatabase(1000);
    const config = createEnabledAiSettings();
    const fetchMock = makeMockFetch(
      JSON.stringify({
        reply: 'Hello! How did you get to the train station today?',
        frenchHint: 'Comment es-tu allé à la gare aujourd’hui ?',
        gentleCorrection: '',
        vocabularyBonus: ['ticket office — guichet'],
        usedGoodForms: ['took the underground'],
        nextPromptSuggestion: 'Tell me about your boarding pass.',
      }),
    );

    const focus = {
      themeId: 'en_travel',
      themeLabel: 'Voyages & transports',
      targetWords: ['underground', 'boarding pass'],
      toReviewWords: ['boarding pass'],
    };
    const scenario = buildVocabCoachScenario('en', focus);
    const res = await runLanguageCoachTurn({
      db,
      contentIndex,
      lang: 'en',
      scenario,
      levelMode: 'A2',
      history: [],
      userText: 'I took the underground to the airport.',
      vocabFocus: focus,
      config,
      fetchImpl: fetchMock,
    });

    expect(res.ok).toBe(true);
    const callArgs = (fetchMock as ReturnType<typeof vi.fn>).mock.calls[0]!;
    const body = JSON.parse(String(callArgs[1].body));
    const systemMsg = body.messages.find((m: { role: string }) => m.role === 'system')?.content ?? '';
    expect(systemMsg).toContain('Voyages & transports');
    expect(systemMsg).toContain('underground');
    expect(systemMsg).toContain('boarding pass');
  });
});

describe('Language Ateliers Overhaul — DOM Integration Flows', () => {
  beforeEach(async () => {
    await clearStorage();
  });

  afterEach(() => {
    cleanup();
  });

  it(
    'opens directly on Vocabulaire (1. Fiches & Listes), supports Cache-cache, Flashcard practice, and Recap retry',
    async () => {
      await renderAteliers();

      // Default tab is vocab
      expect(screen.getByTestId('lang-tab-vocab').getAttribute('aria-pressed')).toBe('true');
      const panel = screen.getByRole('tabpanel');
      expect(panel.textContent).toContain('1. Fiches & Listes');
      expect(panel.textContent).toContain('2. S’entraîner');

      // Pick a single theme pill so study table is focused (also tests theme pill filtering)
      const schoolPill = within(panel).getByRole('button', { name: /L['’]école/i });
      fireEvent.click(schoolPill);

      // Toggle Mode cache-cache
      const cacheBtn = within(panel).getByRole('button', { name: /Mode cache-cache/i });
      fireEvent.click(cacheBtn);
      expect(cacheBtn.getAttribute('aria-pressed')).toBe('true');
      expect(
        within(panel).getAllByRole('button', { name: /Cliquer pour révéler/i }).length,
      ).toBeGreaterThan(0);

      // Launch practice directly from study list CTA
      fireEvent.click(within(panel).getByRole('button', { name: /Me tester sur cette liste/i }));
      expect(within(panel).getByTestId('vocab-step-practice').getAttribute('aria-pressed')).toBe(
        'true',
      );

      // Switch to Flashcard mode (1 card at a time)
      const modeSelect = within(panel).getByRole('combobox', {
        name: /Mode d['’]exercice de vocabulaire/i,
      });
      fireEvent.change(modeSelect, { target: { value: 'flashcard' } });
      expect(panel.textContent).toMatch(/Carte 1 \/ \d+/);

      // Reveal and mark first card "À revoir", then complete remaining cards to verify Recap + Retry missed
      let safety = 0;
      while (safety < 15 && !panel.textContent?.includes('Série terminée')) {
        const showBtn = within(panel).queryByRole('button', { name: /Voir la traduction/i });
        if (showBtn) {
          fireEvent.click(showBtn);
        }
        const rateBtn =
          safety === 0
            ? within(panel).getByRole('button', { name: /À revoir/i })
            : within(panel).getByRole('button', { name: /Je sais/i });
        fireEvent.click(rateBtn);
        safety += 1;
      }

      expect(panel.textContent).toContain('Série terminée');
      const retryBtn = within(panel).getByTestId('vocab-retry-missed-btn');
      fireEvent.click(retryBtn);
      expect(panel.textContent).toContain('Carte 1 / 1');
    },
    15_000,
  );

  it('creates a manual custom list in Mes listes perso, persists to IDB, practices it, and deletes it', async () => {
    await renderAteliers();
    const panel = screen.getByRole('tabpanel');

    fireEvent.click(within(panel).getByTestId('vocab-subtab-custom'));

    fireEvent.change(within(panel).getByTestId('vocab-manual-title'), {
      target: { value: 'Cours Londres' },
    });
    fireEvent.change(within(panel).getByTestId('vocab-manual-textarea'), {
      target: { value: 'raincoat ; imperméable\numbrella ; parapluie\nfoggy ; brumeux' },
    });
    fireEvent.click(within(panel).getByTestId('vocab-manual-save-btn'));

    expect(panel.textContent).toContain('Cours Londres');

    await waitFor(async () => {
      resetMemoryFallback();
      const reloaded = await loadDatabase();
      expect(reloaded.langStats.customVocabLists?.some((l) => l.title === 'Cours Londres')).toBe(
        true,
      );
    });

    // Launch practice on the custom list
    fireEvent.click(within(panel).getByRole('button', { name: /🎯 Me tester/i }));
    expect(panel.textContent).toContain('Cours Londres');

    // Return to Mes listes perso and delete it
    fireEvent.click(within(panel).getByTestId('vocab-subtab-custom'));
    fireEvent.click(within(panel).getByRole('button', { name: /Supprimer/i }));
    expect(panel.textContent).not.toContain('Cours Londres');
  });

  it(
    'supports Faux-amis 2-step flow, Conjugaison Tableaux -> verb drill, and Vocab -> Dictée audio / Coach IA handoffs',
    async () => {
      await renderAteliers((db) => {
        db.settings.ai = createEnabledAiSettings();
      });
      const panel = screen.getByRole('tabpanel');
      // Wait for AppProvider async IDB hydration so AI settings are active
      await waitFor(() => {
        expect(within(panel).getByTestId('vocab-launch-coach-btn')).toBeTruthy();
      });

      // 1. Vocab -> Dictée audio handoff
      fireEvent.click(within(panel).getByRole('button', { name: /Dictée audio/i }));
      expect(screen.getByTestId('lang-tab-audio').getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByRole('tabpanel').textContent).toContain('Dictée audio');

      // 2. Back to Vocab -> Faux-amis 2-step flow
      fireEvent.click(screen.getByTestId('lang-tab-vocab'));
      const vocabPanel = screen.getByRole('tabpanel');
      fireEvent.click(within(vocabPanel).getByTestId('vocab-subtab-false-friends'));
      expect(vocabPanel.textContent).toContain('1. Fiche des pièges');
      fireEvent.click(within(vocabPanel).getByRole('button', { name: /Faire le quiz/i }));
      expect(vocabPanel.textContent).toContain('Que signifie');

      // 3. Back to Vocab -> Coach IA launch with target-word chips
      fireEvent.click(within(vocabPanel).getByTestId('vocab-subtab-themes'));
      fireEvent.click(within(vocabPanel).getByTestId('vocab-launch-coach-btn'));
      await waitFor(() => {
        expect(screen.getByText(/Mots à placer/i)).toBeTruthy();
      });

      // 4. Switch to FR -> Conjugaison -> Tableaux -> train on specific verb
      const langGroup = screen.getByRole('group', { name: /choisir la langue/i });
      fireEvent.click(within(langGroup).getByRole('button', { name: /français/i }));
      fireEvent.click(screen.getByTestId('lang-tab-conjugation'));
      const conjPanel = screen.getByRole('tabpanel');
      fireEvent.click(within(conjPanel).getByRole('tab', { name: /Tableaux \(80\)/i }));
      expect(conjPanel.textContent).toContain('Présent');
      fireEvent.click(within(conjPanel).getByRole('button', { name: /M’entraîner sur « /i }));
      expect(conjPanel.textContent).toMatch(/Verbe\s*:\s*parler/i);
    },
    15_000,
  );
});
