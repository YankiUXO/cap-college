import {
  callAiChat,
  callAiStructured,
  type AiChatMessage,
  type AiMessagePart,
} from '../core/ai-connector';
import type { ContentIndex } from '../core/content-index';
import { plainTitle, sanitizeInlineHtml as sanitizeHtml } from '../core/sanitize';
import type {
  AiConfig,
  CanonicalQuestion,
  ClozeGapSpec,
  DstExam,
  DstFormat,
  EssayRubricItem,
  LanguageCode,
  SubjectId,
} from '../core/types';
import type { AppDatabase } from '../storage/db';
import { allocateHalfPoints } from './dst-generator';
import {
  buildDynamicHarness,
  evaluateSafeMathExpr,
  SUBJECT_HARNESS_PROFILES,
  type DynamicHarness,
  type HarnessScope,
} from './ai-harness';

// ---------------------------------------------------------------------------
// 1. Multi-Turn Socratic Tutor Workflow
// ---------------------------------------------------------------------------

export interface TutorTurnMessage {
  role: 'user' | 'model';
  text: string;
  hasAudio?: boolean;
  timestamp: number;
}

export async function runSocraticTutorTurn(opts: {
  db: AppDatabase;
  contentIndex: ContentIndex;
  scope: Omit<HarnessScope, 'mode'>;
  history: TutorTurnMessage[];
  userText?: string;
  userAudio?: { mimeType: string; base64Data: string };
  config: AiConfig;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; reply: string; harness: DynamicHarness; error?: string }> {
  const harness = buildDynamicHarness(opts.db, opts.contentIndex, {
    ...opts.scope,
    mode: 'socratic_tutor',
  });

  const messages: AiChatMessage[] = opts.history.slice(-10).map((m) => ({
    role: m.role,
    parts: [{ text: m.text }],
  }));

  const currentParts: AiMessagePart[] = [];
  if (opts.userAudio) {
    currentParts.push({ inlineAudio: opts.userAudio });
  }
  const cleanText = (opts.userText || '').trim();
  if (cleanText) {
    currentParts.push({ text: cleanText });
  } else if (opts.userAudio) {
    currentParts.push({
      text: "Écoute ma question vocale et réponds-moi selon la méthode socratique du cours.",
    });
  }

  if (currentParts.length === 0) {
    return { ok: false, reply: '', harness, error: 'Écris ou dis ta question pour commencer.' };
  }
  messages.push({ role: 'user', parts: currentParts });

  const res = await callAiChat(
    {
      systemPrompt: harness.systemPrompt,
      messages,
      maxOutputTokens: 700,
    },
    opts.config,
    opts.fetchImpl,
  );

  return {
    ok: res.ok,
    reply: res.text,
    harness,
    error: res.error,
  };
}

// ---------------------------------------------------------------------------
// 2. Interactive Oral & Conversation Language Coach (EN / ES / FR)
// ---------------------------------------------------------------------------

export interface LanguageCoachScenario {
  id: string;
  lang: LanguageCode;
  title: string;
  level: 'A2' | 'A2+' | 'B1';
  situation: string;
  roleAi: string;
  grammarFocus: string;
  openingLine: string;
  openingFrenchHint: string;
  starterChips: string[];
}

export const LANGUAGE_COACH_SCENARIOS: readonly LanguageCoachScenario[] = [
  // Anglais LV1 (4e A2 -> B1)
  {
    id: 'en_london_cafe',
    lang: 'en',
    title: 'At a London café',
    level: 'A2',
    situation: 'Tu es à Londres et tu commandes à manger et à boire, puis tu discutes du temps et de ta visite.',
    roleAi: 'Friendly barista in a London café',
    grammarFocus: 'Polite requests (Could I have / Would you like), food vocab, present simple',
    openingLine: "Hi there! Welcome to Camden Coffee! What can I get for you today?",
    openingFrenchHint: 'Salut ! Bienvenue au Camden Coffee ! Qu’est-ce que je peux te servir aujourd’hui ?',
    starterChips: [
      'Hi! Could I have a hot chocolate and a muffin, please?',
      'Hello! What do you recommend?',
      'I would like an orange juice, please.',
    ],
  },
  {
    id: 'en_last_weekend',
    lang: 'en',
    title: 'Talking about last weekend',
    level: 'A2+',
    situation: 'Ton correspondant anglais te demande ce que tu as fait le week-end dernier.',
    roleAi: 'English penpal aged 14 from Bristol',
    grammarFocus: 'Preterite (irregular verbs), time markers (yesterday, last Saturday), be + V-ing',
    openingLine: "Hey! How was your weekend? Did you do anything fun?",
    openingFrenchHint: 'Salut ! Comment était ton week-end ? Tu as fait quelque chose de sympa ?',
    starterChips: [
      'It was great! On Saturday I played sport with my friends.',
      'I went to the cinema and watched an action film.',
      'I stayed at home and relaxed. What about you?',
    ],
  },
  {
    id: 'en_club_interview',
    lang: 'en',
    title: 'Sports / Coding club interview',
    level: 'B1',
    situation: 'Tu rejoins un club international (sport, musique ou robotique) et tu parles de ton expérience.',
    roleAi: 'Enthusiastic club leader in an international school',
    grammarFocus: 'Present Perfect (for / since / ever), can / would like to, hobbies',
    openingLine: "Welcome! We're so glad you want to join our club. How long have you been interested in this activity?",
    openingFrenchHint: 'Bienvenue ! Depuis combien de temps t’intéresses-tu à cette activité ?',
    starterChips: [
      'I have practised it for three years!',
      'I have liked it since I was ten.',
      'I have never tried it before, but I really want to learn!',
    ],
  },
  {
    id: 'en_smartphones_debate',
    lang: 'en',
    title: 'Mini-debate: Smartphones at school',
    level: 'B1',
    situation: 'Débat rapide avec un camarade anglais : faut-il interdire les téléphones au collège ?',
    roleAi: 'Classmate in Year 9 debating politely',
    grammarFocus: 'Opinion (In my opinion, I think that), modals (should / mustn’t), connectors (however, because)',
    openingLine: "So, what do you think? Should students be allowed to use their phones at school?",
    openingFrenchHint: 'Alors, qu’en penses-tu ? Les élèves devraient-ils pouvoir utiliser leur téléphone au collège ?',
    starterChips: [
      'In my opinion, phones should stay in bags during lessons.',
      'I think phones can be useful for research, however they are distracting.',
      'I disagree because we need to focus in class.',
    ],
  },
  // Espagnol LV2 (4e A1+ -> A2+)
  {
    id: 'es_madrid_tapas',
    lang: 'es',
    title: 'En un café en Madrid',
    level: 'A2',
    situation: 'Tu es à Madrid avec ta famille et tu commandes au serveur puis tu poses une question sur le quartier.',
    roleAi: 'Camarero simpático en una cafetería de Madrid',
    grammarFocus: 'Quisiera / quiero, comidas, por favor / gracias, estar (ubicación)',
    openingLine: '¡Hola! ¡Buenas tardes! ¿Qué te gustaría tomar hoy?',
    openingFrenchHint: 'Bonjour ! Qu’aimerais-tu prendre aujourd’hui ?',
    starterChips: [
      '¡Hola! Quisiera un zumo de naranja y un bocadillo, por favor.',
      'Buenas tardes, ¿qué me recomiendas?',
      'Para mí, un chocolate con churros, por favor.',
    ],
  },
  {
    id: 'es_vacaciones',
    lang: 'es',
    title: 'Mis últimas vacaciones',
    level: 'A2+',
    situation: 'Ton correspondant espagnol te demande de raconter tes dernières vacances.',
    roleAi: 'Corresponsal español de 14 años de Valencia',
    grammarFocus: 'Pretérito indefinido (fui, visité, comí), imperfecto (hacía sol), gustar',
    openingLine: '¡Hola amigo! ¿Adónde fuiste en tus últimas vacaciones? ¿Te gustó?',
    openingFrenchHint: 'Salut ! Où es-tu allé pendant tes dernières vacances ? Ça t’a plu ?',
    starterChips: [
      'Fui a la playa con mi familia y hacía muy buen tiempo.',
      'Me gustó mucho porque visité lugares increíbles.',
      'Me quedé en casa y salí con mis amigos. ¿Y tú?',
    ],
  },
  {
    id: 'es_instituto_gustos',
    lang: 'es',
    title: 'Mi instituto y mis aficiones',
    level: 'A2',
    situation: 'Tu présentes ton collège, ta matière préférée et tes loisirs à un élève espagnol.',
    roleAi: 'Estudiante de 3º de ESO en Sevilla',
    grammarFocus: 'Ser vs estar, gustar / encantar, horarios, presente con diptongo',
    openingLine: '¡Hola! ¿Cómo es tu colegio y cuál es tu asignatura favorita?',
    openingFrenchHint: 'Salut ! Comment est ton collège et quelle est ta matière préférée ?',
    starterChips: [
      'Mi colegio es grande y me encantan las matemáticas y el deporte.',
      'Me gusta la informática porque es muy interesante.',
      'Las clases empiezan a las ocho y media.',
    ],
  },
  // Français (Oral & Argumentation 4e)
  {
    id: 'fr_oral_argument',
    lang: 'fr',
    title: 'Oral argumenté (style Brevet)',
    level: 'B1',
    situation: 'Tu t’entraînes à présenter et défendre une idée ou un livre à l’oral avec un vocabulaire précis.',
    roleAi: 'Professeur de français bienveillant qui prépare à l’oral',
    grammarFocus: 'Connecteurs logiques, registre courant/soutenu, exemples précis',
    openingLine: 'Bonjour ! Quel livre, film ou sujet d’actualité aimerais-tu me présenter et défendre aujourd’hui ?',
    openingFrenchHint: 'Présente ton sujet en 2–3 phrases en donnant déjà une raison de ton choix.',
    starterChips: [
      'J’aimerais te parler d’un livre que j’ai beaucoup aimé récemment.',
      'Je voudrais défendre l’idée que le sport aide à mieux réussir au collège.',
    ],
  },
];

export interface LanguageCoachCorrection {
  original: string;
  corrected: string;
  rule: string;
}

export interface LanguageCoachTurnResult {
  transcript: string;
  reply: string;
  replyFrenchHint: string;
  pronunciationTip?: string;
  corrections: LanguageCoachCorrection[];
  nextPromptSuggestions: string[];
}

const LANGUAGE_COACH_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    transcript: {
      type: 'string',
      description: "Exact transcript of what the student said or wrote.",
    },
    reply: {
      type: 'string',
      description: 'Natural, friendly reply in the target language (2-4 short sentences, A2-B1) ending with a simple question.',
    },
    replyFrenchHint: {
      type: 'string',
      description: 'Natural French translation of reply.',
    },
    pronunciationTip: {
      type: 'string',
      description: 'Short, encouraging pronunciation tip in French if audio was provided (otherwise empty string).',
    },
    corrections: {
      type: 'array',
      description: 'At most 2 gentle, high-value corrections of the student utterance.',
      items: {
        type: 'object',
        properties: {
          original: { type: 'string' },
          corrected: { type: 'string' },
          rule: { type: 'string', description: 'Brief rule explanation in French.' },
        },
        required: ['original', 'corrected', 'rule'],
      },
    },
    nextPromptSuggestions: {
      type: 'array',
      description: '2 or 3 short natural starter sentences in the target language to help the student reply next.',
      items: { type: 'string' },
    },
  },
  required: ['transcript', 'reply', 'replyFrenchHint', 'corrections', 'nextPromptSuggestions'],
};

function validateLanguageCoachResult(raw: unknown): LanguageCoachTurnResult | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const reply = typeof obj['reply'] === 'string' ? obj['reply'].trim() : '';
  if (!reply) return null;
  const transcript = typeof obj['transcript'] === 'string' ? obj['transcript'].trim() : '';
  const replyFrenchHint =
    typeof obj['replyFrenchHint'] === 'string' ? obj['replyFrenchHint'].trim() : '';
  const pronunciationTip =
    typeof obj['pronunciationTip'] === 'string' && obj['pronunciationTip'].trim()
      ? obj['pronunciationTip'].trim()
      : undefined;

  const rawCorrections = Array.isArray(obj['corrections']) ? obj['corrections'] : [];
  const corrections: LanguageCoachCorrection[] = rawCorrections
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => ({
      original: typeof c['original'] === 'string' ? c['original'].trim() : '',
      corrected: typeof c['corrected'] === 'string' ? c['corrected'].trim() : '',
      rule: typeof c['rule'] === 'string' ? c['rule'].trim() : '',
    }))
    .filter((c) => c.original && c.corrected && c.original.toLowerCase() !== c.corrected.toLowerCase())
    .slice(0, 2);

  const nextPromptSuggestions = Array.isArray(obj['nextPromptSuggestions'])
    ? obj['nextPromptSuggestions']
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim())
        .slice(0, 3)
    : [];

  return {
    transcript,
    reply,
    replyFrenchHint,
    ...(pronunciationTip ? { pronunciationTip } : {}),
    corrections,
    nextPromptSuggestions,
  };
}

export async function runLanguageCoachTurn(opts: {
  db: AppDatabase;
  contentIndex: ContentIndex;
  lang: LanguageCode;
  scenario: LanguageCoachScenario;
  levelMode: 'A2' | 'B1';
  history: Array<{ role: 'user' | 'model'; text: string }>;
  userText?: string;
  userAudio?: { mimeType: string; base64Data: string };
  config: AiConfig;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; data?: LanguageCoachTurnResult; harness: DynamicHarness; error?: string }> {
  const subjectId: SubjectId = opts.lang === 'en' ? 'en' : opts.lang === 'es' ? 'es' : 'fr';
  const harness = buildDynamicHarness(opts.db, opts.contentIndex, {
    mode: 'lang_coach',
    subjectId,
    language: opts.lang,
    difficulty: opts.levelMode === 'B1' ? 'defi' : 'standard',
  });

  const langLabel = opts.lang === 'en' ? 'anglais' : opts.lang === 'es' ? 'espagnol' : 'français';
  const scenarioSystem = [
    harness.systemPrompt,
    '',
    `SCÉNARIO ACTIF (${opts.scenario.title}) :`,
    `- Ton rôle : ${opts.scenario.roleAi}`,
    `- Situation : ${opts.scenario.situation}`,
    `- Points grammaticaux à encourager : ${opts.scenario.grammarFocus}`,
    `- Niveau cible : ${opts.levelMode === 'B1' ? 'B1 fluide mais accessible en 4e' : 'A2 clair et guidé'}`,
    `- Langue de la réponse ("reply" et "nextPromptSuggestions") : ${langLabel}.`,
    '- Langue des explications ("replyFrenchHint", "pronunciationTip", "rule") : français.',
    'Retourne UNIQUEMENT un objet JSON strict conforme au schéma.',
  ].join('\n');

  const messages: AiChatMessage[] = opts.history.slice(-10).map((m) => ({
    role: m.role,
    parts: [{ text: m.text }],
  }));

  const parts: AiMessagePart[] = [];
  if (opts.userAudio) {
    parts.push({ inlineAudio: opts.userAudio });
  }
  const cleanText = (opts.userText || '').trim();
  if (cleanText) {
    parts.push({ text: cleanText });
  } else if (opts.userAudio) {
    parts.push({
      text: `L'élève vient de parler en ${langLabel} dans le scénario "${opts.scenario.title}". Transcris fidèlement son audio dans "transcript", commente brièvement sa prononciation dans "pronunciationTip" et réponds dans le rôle.`,
    });
  }

  if (parts.length === 0) {
    return { ok: false, harness, error: 'Parle dans le micro ou écris une phrase.' };
  }
  messages.push({ role: 'user', parts });

  const res = await callAiStructured(
    {
      systemPrompt: scenarioSystem,
      messages,
      responseSchema: LANGUAGE_COACH_SCHEMA,
      maxOutputTokens: 900,
    },
    validateLanguageCoachResult,
    opts.config,
    opts.fetchImpl,
  );

  if (res.ok && res.data && !res.data.transcript && cleanText) {
    res.data.transcript = cleanText;
  }

  return {
    ok: res.ok,
    data: res.data,
    harness,
    error: res.error,
  };
}

// ---------------------------------------------------------------------------
// 3. AI Essay & Open-Ended Question Grader (Writing Ateliers + Contrôle Blanc)
// ---------------------------------------------------------------------------

export interface AiEssayCriterionScore {
  index: number;
  label: string;
  earned: number;
  max: number;
  comment: string;
}

export interface AiEssayGradeResult {
  criteria: AiEssayCriterionScore[];
  totalEarned: number;
  totalMax: number;
  strengths: string[];
  improvements: string[];
  improvedSample: string;
  encouragement: string;
}

const ESSAY_GRADER_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    criteria: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          earned: { type: 'number' },
          comment: { type: 'string' },
        },
        required: ['index', 'earned', 'comment'],
      },
    },
    strengths: {
      type: 'array',
      items: { type: 'string' },
    },
    improvements: {
      type: 'array',
      items: { type: 'string' },
    },
    improvedSample: { type: 'string' },
    encouragement: { type: 'string' },
  },
  required: ['criteria', 'strengths', 'improvements', 'improvedSample', 'encouragement'],
};

function makeEssayValidator(rubric: readonly EssayRubricItem[]) {
  return (raw: unknown): AiEssayGradeResult | null => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    const rawCriteria = Array.isArray(obj['criteria']) ? obj['criteria'] : [];
    const byIndex = new Map<number, { earned: number; comment: string }>();
    for (const item of rawCriteria) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const idx = typeof rec['index'] === 'number' ? Math.trunc(rec['index']) : -1;
      const earnedRaw = typeof rec['earned'] === 'number' ? rec['earned'] : Number(rec['earned']);
      const comment = typeof rec['comment'] === 'string' ? rec['comment'].trim() : '';
      if (idx >= 0 && idx < rubric.length && Number.isFinite(earnedRaw)) {
        byIndex.set(idx, { earned: earnedRaw, comment });
      }
    }

    const criteria: AiEssayCriterionScore[] = rubric.map((crit, idx) => {
      const hit = byIndex.get(idx);
      const rawScore = hit ? hit.earned : 0;
      const clamped = Math.max(0, Math.min(crit.max, rawScore));
      // Round to half-point granularity
      const rounded = Math.round(clamped * 2) / 2;
      return {
        index: idx,
        label: crit.label,
        earned: rounded,
        max: crit.max,
        comment: hit?.comment || 'Critère évalué.',
      };
    });

    const totalEarned = Math.round(criteria.reduce((s, c) => s + c.earned, 0) * 100) / 100;
    const totalMax = Math.round(criteria.reduce((s, c) => s + c.max, 0) * 100) / 100;

    const strengths = Array.isArray(obj['strengths'])
      ? obj['strengths']
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim())
          .slice(0, 3)
      : [];
    const improvements = Array.isArray(obj['improvements'])
      ? obj['improvements']
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim())
          .slice(0, 3)
      : [];
    const improvedSample =
      typeof obj['improvedSample'] === 'string' ? obj['improvedSample'].trim() : '';
    const encouragement =
      typeof obj['encouragement'] === 'string' && obj['encouragement'].trim()
        ? obj['encouragement'].trim()
        : 'Beau travail de rédaction !';

    return {
      criteria,
      totalEarned,
      totalMax,
      strengths,
      improvements,
      improvedSample,
      encouragement,
    };
  };
}

export async function gradeEssayWithAi(opts: {
  db: AppDatabase;
  contentIndex: ContentIndex;
  subjectId: SubjectId;
  chapterId?: string;
  prompt: string;
  studentText: string;
  rubric: readonly EssayRubricItem[];
  modelAnswer?: string;
  minWords?: number;
  maxWords?: number;
  config: AiConfig;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; data?: AiEssayGradeResult; harness: DynamicHarness; error?: string }> {
  const harness = buildDynamicHarness(opts.db, opts.contentIndex, {
    mode: 'essay_grader',
    subjectId: opts.subjectId,
    chapterId: opts.chapterId,
  });

  const trimmed = (opts.studentText || '').trim();
  if (trimmed.length < 10) {
    return {
      ok: false,
      harness,
      error: 'Écris au moins quelques phrases avant de demander une correction IA.',
    };
  }

  const rubricLines = opts.rubric.map(
    (c, i) => `  [${i}] ${c.label} (max ${c.max} pts)${c.detail ? ` — ${c.detail}` : ''}`,
  );

  const userPrompt = [
    `Consigne : ${opts.prompt}`,
    opts.minWords && opts.maxWords
      ? `Longueur attendue : ${opts.minWords} à ${opts.maxWords} mots.`
      : '',
    '',
    'Grille de notation officielle :',
    ...rubricLines,
    opts.modelAnswer ? `\nCorrigé modèle indicatif :\n${opts.modelAnswer.slice(0, 900)}` : '',
    '',
    `Texte rédigé par l'élève :\n"""\n${trimmed.slice(0, 4000)}\n"""`,
    '',
    'Évalue chaque critère par son "index" (0..N-1), attribue "earned" entre 0 et max (pas de demi-point), explique en français, puis propose une version améliorée réaliste niveau 4e dans la langue du sujet.',
  ]
    .filter(Boolean)
    .join('\n');

  const res = await callAiStructured(
    {
      systemPrompt: harness.systemPrompt,
      messages: [{ role: 'user', parts: [{ text: userPrompt }] }],
      responseSchema: ESSAY_GRADER_SCHEMA,
      maxOutputTokens: 1200,
    },
    makeEssayValidator(opts.rubric),
    opts.config,
    opts.fetchImpl,
  );

  return {
    ok: res.ok,
    data: res.data,
    harness,
    error: res.error,
  };
}

// ---------------------------------------------------------------------------
// 4. Dynamic AI Exercise & Contrôle Blanc Generator + Deterministic Validator
// ---------------------------------------------------------------------------

const GENERATED_QUESTIONS_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['qcm', 'num', 'tf', 'text', 'cloze', 'essay'] },
          prompt: { type: 'string' },
          opts: {
            type: 'array',
            items: { type: 'string' },
            description: 'Required for qcm: exactly 4 distinct options.',
          },
          answerIndex: {
            type: 'integer',
            description: 'Required for qcm: 0-based index of the correct option in opts.',
          },
          answerNumber: {
            type: 'number',
            description: 'Required for num: exact numeric value.',
          },
          verificationExpr: {
            type: 'string',
            description:
              'Required for num in maths/phys/tech: pure arithmetic expression (e.g. "sqrt(6^2 + 8^2)" or "12 / 0.5") evaluating to answerNumber.',
          },
          unit: { type: 'string', description: 'Optional unit for num (e.g. cm, V, m/s).' },
          tolerance: { type: 'number', description: 'Optional numeric tolerance (e.g. 0.05).' },
          answerBoolean: {
            type: 'boolean',
            description: 'Required for tf: true for Vrai, false for Faux.',
          },
          answerTexts: {
            type: 'array',
            items: { type: 'string' },
            description: 'Required for text: 1 to 3 short accepted answers.',
          },
          clozeText: {
            type: 'string',
            description: 'Required for cloze: text containing {{1}}, {{2}} placeholders.',
          },
          clozeGaps: {
            type: 'array',
            description: 'Required for cloze: list of gap answers in order (1, 2, ...).',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                answer: { type: 'string' },
                explanation: { type: 'string' },
              },
              required: ['key', 'answer'],
            },
          },
          wordBank: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional word bank for cloze.',
          },
          rubric: {
            type: 'array',
            description: 'Required for essay: 3 to 4 grading criteria.',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                max: { type: 'number' },
                detail: { type: 'string' },
              },
              required: ['label', 'max'],
            },
          },
          model: { type: 'string', description: 'Optional model answer for essay.' },
          minWords: { type: 'integer' },
          maxWords: { type: 'integer' },
          explanation: { type: 'string' },
          hints: {
            type: 'array',
            items: { type: 'string' },
            description: '2 progressive hints (level 1 gentle, level 2 concrete).',
          },
          tier: { type: 'integer', minimum: 1, maximum: 4 },
        },
        required: ['type', 'prompt', 'explanation'],
      },
    },
  },
  required: ['title', 'questions'],
};

interface SanitizeOptions {
  subjectId: SubjectId;
  chapterId: string;
  defaultNotionId: string;
  allowEssay: boolean;
  strictMathVerification: boolean;
  idPrefix: string;
}

/**
 * Deterministically validates, sanitizes, and cross-checks AI-generated questions
 * into native `CanonicalQuestion[]` ready for SessionPlayer or ControleBlancView.
 */
export function validateAndSanitizeAiQuestions(
  raw: unknown,
  opts: SanitizeOptions,
): { title: string; questions: CanonicalQuestion[]; rejectedCount: number } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const title =
    typeof obj['title'] === 'string' && obj['title'].trim()
      ? plainTitle(obj['title']).slice(0, 90)
      : 'Série dynamique IA';

  const rawList = Array.isArray(obj['questions']) ? obj['questions'] : [];
  if (rawList.length === 0) return null;

  const out: CanonicalQuestion[] = [];
  let rejectedCount = 0;
  const seenPrompts = new Set<string>();

  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      rejectedCount += 1;
      continue;
    }
    const q = item as Record<string, unknown>;
    const type = q['type'];
    const rawPrompt = typeof q['prompt'] === 'string' ? sanitizeHtml(q['prompt'].trim()) : '';
    const explanation =
      typeof q['explanation'] === 'string' && q['explanation'].trim()
        ? sanitizeHtml(q['explanation'].trim())
        : 'Vérifie la méthode du chapitre.';

    const promptNorm = plainTitle(rawPrompt).toLowerCase();
    if (!rawPrompt || seenPrompts.has(promptNorm)) {
      rejectedCount += 1;
      continue;
    }

    const rawTier = typeof q['tier'] === 'number' ? Math.trunc(q['tier']) : 2;
    const tier = (rawTier >= 1 && rawTier <= 4 ? rawTier : 2) as 1 | 2 | 3 | 4;
    const hints = Array.isArray(q['hints'])
      ? q['hints']
          .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
          .map((h) => sanitizeHtml(h.trim()))
          .slice(0, 2)
      : undefined;

    const base = {
      id: `${opts.idPrefix}_${i + 1}`,
      prompt: rawPrompt,
      explanation,
      tier,
      notionId: opts.defaultNotionId,
      chapterId: opts.chapterId,
      subjectId: opts.subjectId,
      ...(hints && hints.length > 0 ? { hints } : {}),
    };

    if (type === 'qcm') {
      const rawOpts = Array.isArray(q['opts'])
        ? q['opts']
            .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
            .map((o) => sanitizeHtml(o.trim()))
        : [];
      const uniqueOpts = [...new Set(rawOpts)];
      const ansIdx =
        typeof q['answerIndex'] === 'number'
          ? Math.trunc(q['answerIndex'])
          : typeof q['answer'] === 'number'
            ? Math.trunc(q['answer'])
            : -1;
      if (uniqueOpts.length < 3 || ansIdx < 0 || ansIdx >= rawOpts.length) {
        rejectedCount += 1;
        continue;
      }
      const correctOpt = rawOpts[ansIdx]!;
      const finalIdx = uniqueOpts.indexOf(correctOpt);
      if (finalIdx < 0) {
        rejectedCount += 1;
        continue;
      }
      seenPrompts.add(promptNorm);
      out.push({
        ...base,
        type: 'qcm',
        opts: uniqueOpts.slice(0, 4),
        answer: finalIdx,
      });
      continue;
    }

    if (type === 'num') {
      let ansNum =
        typeof q['answerNumber'] === 'number'
          ? q['answerNumber']
          : typeof q['answer'] === 'number'
            ? q['answer']
            : Number(q['answerNumber'] ?? q['answer']);
      if (!Number.isFinite(ansNum)) {
        rejectedCount += 1;
        continue;
      }
      const rawTol = typeof q['tolerance'] === 'number' && q['tolerance'] >= 0 ? q['tolerance'] : 0.02;
      const tolerance = Math.min(2, Math.max(0.01, rawTol));

      // Deterministic math cross-check via zero-eval arithmetic parser!
      const expr = typeof q['verificationExpr'] === 'string' ? q['verificationExpr'].trim() : '';
      if (opts.strictMathVerification && expr) {
        const computed = evaluateSafeMathExpr(expr);
        if (computed !== null && Number.isFinite(computed)) {
          const diff = Math.abs(computed - ansNum);
          // Allow rounding differences (e.g. 2 decimals) or auto-snap small discrepancies; reject blatant hallucinations
          const relDiff = Math.abs(computed) > 1 ? diff / Math.abs(computed) : diff;
          if (relDiff > 0.05 && diff > Math.max(0.15, tolerance * 2)) {
            rejectedCount += 1;
            continue;
          }
          // Round cleanly if close
          ansNum = Math.round(ansNum * 1000) / 1000;
        }
      }

      const unit = typeof q['unit'] === 'string' && q['unit'].trim() ? q['unit'].trim() : undefined;
      seenPrompts.add(promptNorm);
      out.push({
        ...base,
        type: 'num',
        answer: ansNum,
        tolerance,
        ...(unit ? { unit } : {}),
      });
      continue;
    }

    if (type === 'tf') {
      const ansBool =
        typeof q['answerBoolean'] === 'boolean'
          ? q['answerBoolean']
          : typeof q['answer'] === 'boolean'
            ? q['answer']
            : null;
      if (ansBool === null) {
        rejectedCount += 1;
        continue;
      }
      seenPrompts.add(promptNorm);
      out.push({
        ...base,
        type: 'tf',
        answer: ansBool,
      });
      continue;
    }

    if (type === 'text') {
      const rawTexts = Array.isArray(q['answerTexts'])
        ? q['answerTexts']
        : typeof q['answer'] === 'string'
          ? [q['answer']]
          : Array.isArray(q['answer'])
            ? q['answer']
            : [];
      const cleanTexts = rawTexts
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => plainTitle(t).trim())
        .slice(0, 4);
      if (cleanTexts.length === 0) {
        rejectedCount += 1;
        continue;
      }
      seenPrompts.add(promptNorm);
      out.push({
        ...base,
        type: 'text',
        answer: cleanTexts.length === 1 ? cleanTexts[0]! : cleanTexts,
      });
      continue;
    }

    if (type === 'cloze') {
      const clozeText =
        typeof q['clozeText'] === 'string' ? sanitizeHtml(q['clozeText'].trim()) : '';
      const rawGaps = Array.isArray(q['clozeGaps']) ? q['clozeGaps'] : [];
      const gaps: Record<string, ClozeGapSpec> = {};
      for (const g of rawGaps) {
        if (!g || typeof g !== 'object') continue;
        const gr = g as Record<string, unknown>;
        const key = String(gr['key'] ?? '').trim();
        const ans = typeof gr['answer'] === 'string' ? gr['answer'].trim() : '';
        if (!key || !ans || !clozeText.includes(`{{${key}}}`)) continue;
        gaps[key] = {
          answer: ans,
          ...(typeof gr['explanation'] === 'string' && gr['explanation'].trim()
            ? { explanation: sanitizeHtml(gr['explanation'].trim()) }
            : {}),
        };
      }
      if (!clozeText || Object.keys(gaps).length === 0) {
        rejectedCount += 1;
        continue;
      }
      const wordBank = Array.isArray(q['wordBank'])
        ? q['wordBank']
            .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
            .map((w) => plainTitle(w).trim())
        : undefined;
      seenPrompts.add(promptNorm);
      out.push({
        ...base,
        type: 'cloze',
        text: clozeText,
        gaps,
        answer: null,
        ...(wordBank && wordBank.length >= Object.keys(gaps).length ? { wordBank } : {}),
      });
      continue;
    }

    if (type === 'essay' && opts.allowEssay) {
      const rawRubric = Array.isArray(q['rubric']) ? q['rubric'] : [];
      const rubric: EssayRubricItem[] = rawRubric
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => ({
          label: typeof r['label'] === 'string' ? plainTitle(r['label']).trim() : '',
          max:
            typeof r['max'] === 'number' && Number.isFinite(r['max']) && r['max'] > 0
              ? Math.min(6, Math.round(r['max'] * 2) / 2)
              : 1,
          ...(typeof r['detail'] === 'string' && r['detail'].trim()
            ? { detail: plainTitle(r['detail']).trim() }
            : {}),
        }))
        .filter((r) => r.label.length > 0)
        .slice(0, 5);
      if (rubric.length < 2) {
        rejectedCount += 1;
        continue;
      }
      const model =
        typeof q['model'] === 'string' && q['model'].trim()
          ? sanitizeHtml(q['model'].trim())
          : undefined;
      seenPrompts.add(promptNorm);
      out.push({
        ...base,
        type: 'essay',
        answer: null,
        rubric,
        ...(model ? { model } : {}),
        ...(typeof q['minWords'] === 'number' && q['minWords'] > 0
          ? { minWords: Math.trunc(q['minWords']) }
          : {}),
        ...(typeof q['maxWords'] === 'number' && q['maxWords'] > 0
          ? { maxWords: Math.trunc(q['maxWords']) }
          : {}),
      });
      continue;
    }

    rejectedCount += 1;
  }

  if (out.length === 0) return null;
  return { title, questions: out, rejectedCount };
}

export async function generateDynamicExercises(opts: {
  db: AppDatabase;
  contentIndex: ContentIndex;
  chapterId: string;
  count?: number;
  difficulty?: 'standard' | 'approfondissement' | 'defi';
  config: AiConfig;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  title?: string;
  questions?: CanonicalQuestion[];
  rejectedCount?: number;
  harness: DynamicHarness;
  error?: string;
}> {
  const chapter = opts.contentIndex.getChapter(opts.chapterId);
  if (!chapter) {
    const fallback = buildDynamicHarness(opts.db, opts.contentIndex, {
      mode: 'dynamic_exercise',
      subjectId: 'maths',
    });
    return { ok: false, harness: fallback, error: 'Chapitre introuvable.' };
  }

  const profile = SUBJECT_HARNESS_PROFILES[chapter.subjectId];
  const harness = buildDynamicHarness(opts.db, opts.contentIndex, {
    mode: 'dynamic_exercise',
    subjectId: chapter.subjectId,
    chapterId: chapter.id,
    difficulty: opts.difficulty,
  });

  const count = Math.max(3, Math.min(8, opts.count ?? 5));
  const allowedTypes = profile.preferredQuestionTypes.filter((t) => t !== 'essay');

  const userPrompt = [
    `Génère exactement ${count} exercices originaux et variés de niveau 4e sur le chapitre « ${plainTitle(chapter.title)} ».`,
    `Types autorisés : ${allowedTypes.join(', ')}.`,
    'Varie les situations (contextes concrets de la vie courante, petites mises en situation) et fournis 2 indices progressifs ("hints") par question.',
    'Assure-toi que chaque question soit 100 % autonome, sans faute de calcul ni ambiguïté.',
  ].join('\n');

  const idPrefix = `ai_ex_${chapter.id}_${Date.now()}`;
  const res = await callAiStructured(
    {
      systemPrompt: harness.systemPrompt,
      messages: [{ role: 'user', parts: [{ text: userPrompt }] }],
      responseSchema: GENERATED_QUESTIONS_SCHEMA,
      maxOutputTokens: 2800,
    },
    (raw) =>
      validateAndSanitizeAiQuestions(raw, {
        subjectId: chapter.subjectId,
        chapterId: chapter.id,
        defaultNotionId: chapter.defaultNotion,
        allowEssay: false,
        strictMathVerification: profile.strictMathVerification,
        idPrefix,
      }),
    opts.config,
    opts.fetchImpl,
  );

  return {
    ok: res.ok,
    title: res.data?.title,
    questions: res.data?.questions,
    rejectedCount: res.data?.rejectedCount,
    harness,
    error: res.error,
  };
}

export async function generateDynamicDst(opts: {
  db: AppDatabase;
  contentIndex: ContentIndex;
  chapterId: string;
  format: DstFormat;
  difficulty?: 'standard' | 'approfondissement' | 'defi';
  includeEssay?: boolean;
  config: AiConfig;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  dst?: DstExam;
  rejectedCount?: number;
  harness: DynamicHarness;
  error?: string;
}> {
  const chapter = opts.contentIndex.getChapter(opts.chapterId);
  if (!chapter) {
    const fallback = buildDynamicHarness(opts.db, opts.contentIndex, {
      mode: 'dynamic_dst',
      subjectId: 'maths',
    });
    return { ok: false, harness: fallback, error: 'Chapitre introuvable.' };
  }

  const profile = SUBJECT_HARNESS_PROFILES[chapter.subjectId];
  const harness = buildDynamicHarness(opts.db, opts.contentIndex, {
    mode: 'dynamic_dst',
    subjectId: chapter.subjectId,
    chapterId: chapter.id,
    difficulty: opts.difficulty,
  });

  const targetCount = opts.format === 'bilan' ? 12 : 8;
  const allowEssay = Boolean(opts.includeEssay);
  const allowedTypes = allowEssay
    ? [...new Set([...profile.preferredQuestionTypes, 'essay'])]
    : profile.preferredQuestionTypes.filter((t) => t !== 'essay');

  const userPrompt = [
    `Crée un Contrôle Blanc inédit de 4e (${opts.format === 'bilan' ? 'format Bilan complet' : 'format Court'}) sur le chapitre « ${plainTitle(chapter.title)} ».`,
    `Génère exactement ${targetCount} questions progressives (des bases vers l’application et un petit défi final).`,
    `Types autorisés : ${allowedTypes.join(', ')}.`,
    allowEssay
      ? 'Inclus exactement 1 question ouverte finale de type "essay" avec une grille "rubric" de 3 à 4 critères précis et un corrigé "model".'
      : 'N’inclus pas de question de type "essay".',
    'Chaque question doit être 100 % autonome (aucune référence à une figure non affichée).',
  ].join('\n');

  const stamp = Date.now();
  const idPrefix = `ai_dst_${chapter.id}_${stamp}`;

  const res = await callAiStructured(
    {
      systemPrompt: harness.systemPrompt,
      messages: [{ role: 'user', parts: [{ text: userPrompt }] }],
      responseSchema: GENERATED_QUESTIONS_SCHEMA,
      maxOutputTokens: 4200,
    },
    (raw) =>
      validateAndSanitizeAiQuestions(raw, {
        subjectId: chapter.subjectId,
        chapterId: chapter.id,
        defaultNotionId: chapter.defaultNotion,
        allowEssay,
        strictMathVerification: profile.strictMathVerification,
        idPrefix,
      }),
    opts.config,
    opts.fetchImpl,
  );

  if (!res.ok || !res.data || res.data.questions.length < 3) {
    return {
      ok: false,
      harness,
      error:
        res.error ||
        "Trop peu de questions valides ont été générées pour ce contrôle. Réessaie.",
    };
  }

  // Allocate exact 20-point scale cleanly (respecting essay rubric max when present)
  const questions = res.data.questions;
  const essayIdx = questions.findIndex((q) => q.type === 'essay' && Array.isArray(q.rubric));
  let finalQuestions: CanonicalQuestion[];

  if (essayIdx >= 0) {
    const essayQ = questions[essayIdx]!;
    const essayPts = Math.min(
      6,
      Math.max(
        2,
        Math.round(
          (essayQ.rubric ?? []).reduce((s, r) => s + r.max, 0) * 2,
        ) / 2,
      ),
    );
    const remainingPts = Math.max(4, 20 - essayPts);
    const nonEssayIndices = questions.map((_, idx) => idx).filter((idx) => idx !== essayIdx);
    const weights = nonEssayIndices.map((idx) => (questions[idx]!.type === 'tf' ? 1 : 2));
    const alloc = allocateHalfPoints(weights, remainingPts);
    finalQuestions = questions.map((q, idx) => {
      if (idx === essayIdx) return { ...q, points: essayPts };
      const pos = nonEssayIndices.indexOf(idx);
      return { ...q, points: alloc[pos] ?? 1 };
    });
  } else {
    const weights = questions.map((q) => (q.type === 'tf' ? 1 : q.type === 'qcm' ? 1.5 : 2));
    const alloc = allocateHalfPoints(weights, 20);
    finalQuestions = questions.map((q, idx) => ({ ...q, points: alloc[idx] ?? 1 }));
  }

  const dst: DstExam = {
    id: `gen:ai:${chapter.id}:${opts.format}:${stamp}`,
    chapterId: chapter.id,
    subjectId: chapter.subjectId,
    title: `✨ ${res.data.title} (IA)`,
    desc: `Contrôle blanc dynamique généré par Gemini · ${harness.badgeLabel} · ${finalQuestions.length} questions sur 20 pts.`,
    minutes: opts.format === 'bilan' ? 35 : 20,
    questions: finalQuestions,
    format: opts.format,
    isGenerated: true,
  };

  return {
    ok: true,
    dst,
    rejectedCount: res.data.rejectedCount,
    harness,
  };
}
