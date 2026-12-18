// Canonical TypeScript interfaces for Cap 4e (`cap-college`).
// All modules across M1–M5 import their shared contracts from this file.

export type GradeLevel = '6e' | '5e' | '4e' | '3e';

export type SubjectId = 'maths' | 'fr' | 'phys' | 'svt' | 'hg' | 'en' | 'es' | 'tech';

export type LanguageCode = 'fr' | 'en' | 'es';

// ---------------------------------------------------------------------------
// Zero-eval SVG AST Contract
// ---------------------------------------------------------------------------

export interface SvgAstNode {
  $fig: string;
  args: unknown[]; // may contain nested SvgAstNode (e.g. inside figs([...]))
}

// ---------------------------------------------------------------------------
// Canonical Questions, Methods & Structured Lesson Content
// ---------------------------------------------------------------------------

export type QuestionType =
  | 'qcm'
  | 'num'
  | 'text'
  | 'tf'
  | 'match'
  | 'order'
  | 'multi'
  | 'cloze'
  | 'essay';

export interface ClozeGapSpec {
  answer: string | string[];
  explanation?: string;
  entry?: string;
}

export interface EssayRubricItem {
  label: string;
  max: number;
  detail?: string;
}

export interface QuestionAudioSpec {
  text: string;
  lang: LanguageCode;
  locale?: string;
}

export interface DraftingStep {
  label: string;
  prompt: string;
  model?: string;
}

export interface CanonicalQuestion {
  id: string;
  type: QuestionType;
  prompt: string; // sanitized rich-text string (may contain inline [[FIG:<id>]] tokens)
  opts?: string[];
  answer: unknown;
  explanation: string;
  typicalErrors?: Record<string, string>; // PRESERVED from grammarRules + enrichment
  unit?: string;
  tolerance?: number;
  irreducible?: boolean;
  acceptFraction?: boolean;
  prefix?: string;
  items?: [string, string][] | string[];
  choices?: string[];
  text?: string; // cloze narrative containing {{1}}..{{n}}
  gaps?: Record<string, ClozeGapSpec>;
  wordBank?: string[];
  rubric?: EssayRubricItem[];
  model?: string;
  source?: Record<string, unknown>;
  analysis?: string[];
  errors?: string[];
  minWords?: number;
  maxWords?: number;
  fig?: SvgAstNode;
  inlineFigs?: Record<string, SvgAstNode>;
  audio?: QuestionAudioSpec;
  context?: string;
  section?: string;
  tag?: string;
  dstIndices?: number[];
  ruleId?: string;
  tier: 1 | 2 | 3 | 4;
  notionId: string;
  chapterId: string;
  subjectId: SubjectId;
  points?: number;
  hints?: string[];
  hint?: string;
  calculator?: 'allowed' | 'forbidden' | 'hidden';
  draftingSteps?: DraftingStep[];
}

export interface ClozeQuestion extends CanonicalQuestion {
  type: 'cloze';
  wordBank?: string[];
}

export interface MethodItem {
  id: string; // `${chapterId}:m${index}`
  chapterId: string;
  subjectId: SubjectId;
  notionId?: string;
  workedExampleId?: string;
  ifAsked: string;
  method: string;
  trap: string;
}

// ---------------------------------------------------------------------------
// 16 Interactive Lab Widgets (Discriminated Union)
// ---------------------------------------------------------------------------

export type InteractiveLabId =
  | 'labo'
  | 'labo_pythagore'
  | 'labo_affine'
  | 'labo_synoptique'
  | 'labo_binaire'
  | 'labo_ohm'
  | 'labo_chimie'
  | 'labo_schema_svt'
  | 'labo_genetique'
  | 'labo_effort'
  | 'labo_carte_reperes'
  | 'labo_frise'
  | 'labo_syntaxe'
  | 'labo_reecriture'
  | 'labo_lang_builder'
  | 'labo_lang_choice'
  | 'labo_relatifs'
  | 'labo_fractions'
  | 'labo_balance_eq'
  | 'labo_thales'
  | 'labo_solides'
  | 'labo_probas_stats'
  | 'labo_lois_elec'
  | 'labo_mouvement'
  | 'labo_signaux'
  | 'labo_phrase_complexe'
  | 'labo_scratch';

export type InteractiveLabDescriptor =
  | { id: 'labo' }
  | { id: 'labo_binaire' }
  | { id: 'labo_genetique' }
  | { id: 'labo_effort' }
  | { id: 'labo_pythagore'; a?: number; b?: number; mode?: 'pyth' | 'cos' | 'trigo' }
  | { id: 'labo_affine'; a?: number; b?: number; mode?: 'prop' | 'affine' }
  | { id: 'labo_synoptique'; scenario?: 'eclairage' | 'robot' | 'serre' }
  | { id: 'labo_ohm'; mode?: 'ohm' | 'power' }
  | { id: 'labo_chimie'; tab?: 'ph' | 'eq'; eq?: 'methane' | 'fer_acide' }
  | {
      id: 'labo_schema_svt';
      schema?: 'cellule_animale' | 'cellule_vegetale' | 'tectonique' | 'arc_reflexe' | 'alveole';
      title?: string;
      zones?: { n: number; x: number; y: number; name: string; desc: string }[];
    }
  | { id: 'labo_carte_reperes'; map?: 'monde' | 'france' | 'peuplement' | 'ue' | 'urbanisation' | 'mobilites' }
  | {
      id: 'labo_frise';
      title?: string;
      count?: number;
      items?: { ord?: number; y: string; txt: string }[];
    }
  | {
      id: 'labo_syntaxe';
      title?: string;
      items?: { groups: { txt: string; role: string; col: string }[] }[];
    }
  | {
      id: 'labo_reecriture';
      items?: { consigne: string; source: string; expected: string; hint?: string }[];
    }
  | {
      id: 'labo_lang_builder';
      lang?: 'en' | 'es';
      tasks?: { target: string[]; fr: string }[];
    }
  | {
      id: 'labo_lang_choice';
      lang?: 'en' | 'es';
      topic?: 'for_since' | 'past_choice' | 'ser_estar' | 'por_para';
      title?: string;
      items?: {
        before: string;
        after: string;
        opts: string[];
        ans: number;
        rule: string;
        visual?: string;
      }[];
    }
  | { id: 'labo_relatifs'; mode?: 'add' | 'mul' }
  | { id: 'labo_fractions'; mode?: 'add' | 'mul' }
  | { id: 'labo_balance_eq'; a?: number; b?: number; c?: number; d?: number }
  | { id: 'labo_thales'; ratio?: number; mode?: 'triangle' | 'papillon' }
  | { id: 'labo_solides'; solid?: 'pyramide' | 'cone' }
  | { id: 'labo_probas_stats'; mode?: 'stats' | 'probas' }
  | { id: 'labo_lois_elec'; mode?: 'serie' | 'derivation' }
  | { id: 'labo_mouvement'; mode?: 'chrono' | 'poids' }
  | { id: 'labo_signaux'; mode?: 'orage' | 'echo' | 'spectre' }
  | { id: 'labo_phrase_complexe'; mode?: 'analyse' | 'voix' }
  | { id: 'labo_scratch'; preset?: 'carre' | 'escalier' | 'compteur' };

// ---------------------------------------------------------------------------
// Chapters, Subjects, Notions DAG & Multi-Grade Packs
// ---------------------------------------------------------------------------

export interface LessonCheckpoint {
  question: string;
  options: string[];
  answer: number;
  explanation: string;
}

export interface LessonBlock {
  heading: string;
  html: string;
  fig?: SvgAstNode;
  fig2?: SvgAstNode;
  inlineFigs?: Record<string, SvgAstNode>;
  widget?: InteractiveLabDescriptor;
  methodIds?: string[];
  workedExampleIds?: string[];
  checkpoint?: LessonCheckpoint;
}

export interface PedagogicalBlockBase {
  id: string;
  chapterId: string;
  lessonIndex: number;
  heading: string;
  html: string;
  inlineFigs?: Record<string, SvgAstNode>;
}

export interface WorkedExampleBlock extends PedagogicalBlockBase {
  kind: 'worked_example';
}

export interface PitfallBlock extends PedagogicalBlockBase {
  kind: 'pitfall';
}

export interface LawBlock extends PedagogicalBlockBase {
  kind: 'law';
  hasNestedFormula: boolean;
}

export interface FormulaBlock extends PedagogicalBlockBase {
  kind: 'formula';
  nestedInLaw: boolean;
}

export interface SynthesisRule {
  kind: 'rule' | 'structure' | 'formula' | 'repere';
  title: string;
  body: string;
}

export interface SynthesisBlock {
  rules: SynthesisRule[];
  methods: MethodItem[];
  fig?: SvgAstNode;
}

export type DstFormat = 'court' | 'bilan';

export interface DstExam {
  id: string;
  chapterId: string;
  subjectId: SubjectId;
  title: string;
  desc: string;
  minutes: number;
  questions: CanonicalQuestion[];
  format?: DstFormat;
  isGenerated?: boolean;
}

export function getDstFormat(
  dst: Pick<DstExam, 'format' | 'minutes' | 'questions'>,
): DstFormat {
  if (dst.format === 'court' || dst.format === 'bilan') {
    return dst.format;
  }
  const qCount = Array.isArray(dst.questions) ? dst.questions.length : 0;
  return Number.isFinite(dst.minutes) && dst.minutes <= 25 && qCount <= 13
    ? 'court'
    : 'bilan';
}

export interface ChapterVocabularyItem {
  en: string;
  category: string;
  fr: string;
  definition: string;
  example: string;
  past?: string;
  ing?: string;
}

export interface ChapterStoryHook {
  /** Concrete real-life situation anchoring the chapter */
  situation: string;
  /** Driving question answered progressively across the chapter steps */
  question: string;
  /** Clear 4e competency / DST goal */
  goal: string;
}

export interface Chapter {
  id: string;
  subjectId: SubjectId;
  level: GradeLevel;
  title: string;
  theme: string;
  subDomain?: 'hist' | 'geo' | 'emc';
  storyHook?: ChapterStoryHook;
  notions: string[];
  defaultNotion: string;
  tagToNotion: Record<string, string>;
  tags?: Record<string, string>;
  src?: string;
  customEngine?: string;
  lesson: LessonBlock[];
  keys: string[];
  workedExamples: WorkedExampleBlock[];
  pitfalls: PitfallBlock[];
  laws: LawBlock[];
  formulas: FormulaBlock[];
  flashcards: [string, string][];
  glossary: [string, string][];
  timeline: [string, string][];
  bands?: [number, number, string, string][];
  vocabulary?: ChapterVocabularyItem[];
  synth: SynthesisBlock;
  questions: CanonicalQuestion[];
  dsts: DstExam[];
  gen: string[];
  ngen: number;
  ndst?: number;
  dstMin?: number;
}

export interface SubjectMeta {
  id: SubjectId;
  name: string;
  shortName: string;
  color: string;
  desc: string;
  lang?: LanguageCode;
  chapterCount: number;
}

export interface SubjectPack {
  grade: GradeLevel;
  subject: SubjectMeta;
  chapters: Chapter[];
}

export interface NotionNode {
  id: string;
  subjectId: SubjectId;
  level: GradeLevel;
  chapterId: string;
  label: string;
  prereqs: string[];
  isPrereqRef: boolean;
}

export interface GradeExtractionCounts {
  subjects: number;
  chapters: number;
  gradeNotions: number;
  prereqRefNotions: number;
  totalNotions: number;
  staticQuestions: number;
  dstQuestions: number;
  totalQuestions: number;
  questionsByType: Record<QuestionType, number>;
  flashcards: number;
  glossary: number;
  timeline: number;
  dsts: number;
  methods: number;
  rules: number;
  widgets: number;
  svgAstField: number;
  svgAstInline: number;
  svgAstTotal: number;
  workedExamples: number;
  pitfalls: number;
  laws: number;
  formulas: number;
  nestedFormulasInLaws: number;
  wiredChapters: number;
}

export interface GradeMeta {
  grade: GradeLevel;
  sourceFile: string;
  sourcePortalDataSha256: string;
  sourcePortalDataBytes: number;
  subjectOrder: SubjectId[];
  subjects: SubjectMeta[];
  counts: GradeExtractionCounts;
}

// ---------------------------------------------------------------------------
// Option 2 Pedagogical Enrichment (Fading & Paper-Pencil Companion Cards)
// ---------------------------------------------------------------------------

export interface FadingBlank {
  expected: string | string[];
  hint: string;
  explanation: string;
  unit?: string;
  numeric?: boolean;
  tolerance?: number;
}

export interface FadingStep {
  mode: 'shown' | 'faded';
  label: string;
  content: string; // 'faded' steps contain {{1}}, {{2}}, ... matching FadingCard.blanks keys
}

export interface FadingCard {
  id: string;
  subjectId: SubjectId;
  chapterId: string;
  notionId: string;
  methodId: string;
  title: string;
  tier: 1 | 2 | 3 | 4;
  problemStatement: string;
  workedExampleSummary: string;
  steps: FadingStep[];
  blanks: Record<string, FadingBlank>;
  trapReminder: string;
}

export interface SelfCheckRubricItem {
  id: string;
  label: string;
  checkHint: string;
}

export interface PaperPencilCard {
  id: string;
  subjectId: SubjectId;
  chapterId: string;
  notionId: string;
  methodId: string;
  title: string;
  tier: 1 | 2 | 3 | 4;
  estimatedMinutes: number;
  materialsHint: string;
  prompt: string;
  modelSolution: string[];
  commonTrap: string;
  rubric: [SelfCheckRubricItem, SelfCheckRubricItem, SelfCheckRubricItem];
}

export interface GradeEnrichment {
  fading: FadingCard[];
  paperPencil: PaperPencilCard[];
}

export interface GradePack {
  grade: GradeLevel;
  meta: GradeMeta;
  notions: NotionNode[];
  subjects: Record<SubjectId, SubjectPack>;
  enrichment: GradeEnrichment;
}

// ---------------------------------------------------------------------------
// Language Datasets (`src/data/languages/*`)
// ---------------------------------------------------------------------------

export interface ConjugationTense {
  id: string;
  label: string;
  group: string;
  description: string;
}

export interface ConjugationMemo {
  id: string;
  title: string;
  content: string;
}

export interface ConjugationFrVerb {
  id: string;
  inf: string;
  group: number;
  aux: 'avoir' | 'être';
  level: GradeLevel;
  pp: string;
  stemRule?: string;
  pres?: string[];
  impStem?: string;
  futStem?: string;
  ps?: string[];
  subj?: string[];
  imper?: string[] | null;
  pronominal?: boolean;
  aspiratedH?: boolean;
}

export interface ValeurDesTempsItem {
  id: string;
  level: GradeLevel;
  tense: string;
  value: string;
  q: string;
  o: string[];
  a: number;
  x: string;
}

export interface ConjugationFrBank {
  tenses: ConjugationTense[];
  verbs: ConjugationFrVerb[];
  memos: ConjugationMemo[];
  valeursDesTemps: ValeurDesTempsItem[];
}

export interface ConjugationEsVerb {
  id: string;
  inf: string;
  fr: string;
  group: string;
  level: GradeLevel;
  stemChange?: string;
  pp?: string;
  ortho?: string;
  pretStem?: string;
  futStem?: string;
  yo?: string;
  pret?: string[];
  pres?: string[];
  impTu?: string;
  impAf?: string[] | null;
  subj?: string[];
  reflexive?: boolean;
  imperf?: string[];
  pret3s?: string;
}

export interface ConjugationEsBank {
  tenses: ConjugationTense[];
  verbs: ConjugationEsVerb[];
  memos: ConjugationMemo[];
}

export interface EnIrregularFamily {
  id: string;
  label: string;
  pattern: string;
  tip: string;
}

export interface EnIrregularVerb {
  id: string;
  base: string;
  pret: string;
  pp: string;
  fr: string;
  family: string;
  ipa: [string, string, string];
  level: GradeLevel;
  ctxPret: string;
  ctxPP: string;
}

export interface EnIrregularVerbsBank {
  families: EnIrregularFamily[];
  verbs: EnIrregularVerb[];
}

export interface GrammarExercise {
  t: 'qcm' | 'text' | 'tf';
  tier: 1 | 2 | 3 | 4;
  q: string;
  o?: string[];
  a: number | boolean | string | string[];
  x: string;
  typicalErrors?: Record<string, string>;
}

export interface GrammarRule {
  id: string;
  lang: LanguageCode;
  level: GradeLevel;
  chapterId: string;
  title: string;
  formula: string;
  examples: string[];
  trap: string;
  exercises: GrammarExercise[];
}

export interface GrammarRulesBank {
  rules: GrammarRule[];
}

export interface VocabTheme {
  id: string;
  label: string;
  fr: string;
}

export interface VocabItem {
  id: string;
  fr: string;
  target: string;
  example: string;
  theme: string;
  level: GradeLevel;
  pos: string;
}

export interface FalseFriendItem {
  id: string;
  word: string;
  falseFriendFr: string;
  realMeaningFr: string;
  realTranslation: string;
  example: string;
  trapNote: string;
}

export interface ConnectorFunction {
  id: string;
  label: string;
}

export interface ConnectorItem {
  id: string;
  text: string;
  fr: string;
  fn: string;
  level: GradeLevel;
  example: string;
}

export interface VocabSrsBank {
  themes: {
    en: VocabTheme[];
    es: VocabTheme[];
  };
  vocab: {
    en: VocabItem[];
    es: VocabItem[];
  };
  falseFriends: {
    en: FalseFriendItem[];
    es: FalseFriendItem[];
  };
  connectors: {
    functions: ConnectorFunction[];
    fr: ConnectorItem[];
    en: ConnectorItem[];
    es: ConnectorItem[];
  };
}

export interface WritingPromptSource {
  author: string;
  title: string;
  reference: string;
  lines: string[];
}

export interface WritingComprehensionQuestion {
  q: string;
  o: string[];
  a: number;
  x: string;
}

export interface WritingPromptItem {
  id: string;
  lang: LanguageCode;
  level: GradeLevel;
  title: string;
  sourceRef?: string;
  source: WritingPromptSource;
  comprehensionQs: WritingComprehensionQuestion[];
  prompt: string;
  minWords: number;
  maxWords: number;
  suggestedConnectorFns: string[];
  model: string;
  analysis: string[];
  errors: string[];
  rubric: EssayRubricItem[];
}

export interface AudioDrillQuestion {
  q: string;
  o: string[];
  a: number;
  x: string;
}

export interface AudioDrill {
  id: string;
  lang: 'en' | 'es';
  level: GradeLevel;
  title: string;
  transcript: string;
  ipaHint: string;
  questions: AudioDrillQuestion[];
}

export interface WritingPromptsBank {
  prompts: WritingPromptItem[];
  audioDrills: {
    en: AudioDrill[];
    es: AudioDrill[];
  };
}

export interface LanguageBank {
  conjugationFr: ConjugationFrBank;
  conjugationEs: ConjugationEsBank;
  enIrregularVerbs: EnIrregularVerbsBank;
  grammarRules: GrammarRulesBank;
  vocabSrs: VocabSrsBank;
  writingPrompts: WritingPromptsBank;
}

// ---------------------------------------------------------------------------
// Pedagogical State, FSRS, Sessions, Storage, Sync, AI & Parent Contracts
// ---------------------------------------------------------------------------

export type ConfidenceLevel = 'sure' | 'hesitant' | 'guess';

export type CardPhase =
  | 'amorce'
  | 'worked_example'
  | 'fading'
  | 'autonomy'
  | 'paper_pencil'
  | 'flashcard_recall'
  | 'revision_sheet';

export interface FsrsCardState {
  id: string; // methodId | notionId | vocabId | flashId
  kind: 'method' | 'notion' | 'vocab' | 'flash';
  stability: number; // days
  difficulty: number; // 1..10
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: 'new' | 'learning' | 'review' | 'relearning';
  dueDate: string; // ISO YYYY-MM-DD
  lastReviewDate?: string;
  overconfidenceCount: number; // count of "sure" + incorrect
  updatedAt: number; // epoch ms for multi-device smart merge
}

export interface UserProfile {
  id: string;
  displayName: string;
  grade: GradeLevel;
  createdAt: number;
  updatedAt: number;
}

export type AiProvider = 'none' | 'gemini' | 'openai_compatible' | 'ollama';

export interface AiFeatureFlags {
  tutor: boolean;
  languages: boolean;
  dynamicExercises: boolean;
}

export interface AiConfig {
  enabled: boolean;
  provider: AiProvider;
  endpoint: string;
  model: string;
  apiKey?: string;
  features?: AiFeatureFlags;
  dailyQuota?: number;
  updatedAt: number;
}

export type StudyPace = 'standard' | 'fast';

export type ChapterClassStatus = 'done' | 'current' | 'upcoming';

export type SessionDurationMinutes = 15 | 25 | 35;

export interface UserSettings {
  theme: 'light' | 'dark' | 'system';
  hasNotebook: boolean;
  dailyReviewCap: number;
  speechRate: number;
  studyPace?: StudyPace;
  sessionDurationMinutes?: SessionDurationMinutes;
  chapterStatus?: Record<string, ChapterClassStatus>;
  parentPinHash?: string;
  ai: AiConfig;
  updatedAt: number;
}

export interface StreakState {
  current: number;
  best: number;
  lastActiveDate?: string; // ISO YYYY-MM-DD
  graceDaysUsedThisWeek: number;
  graceWeekStart?: string; // ISO YYYY-MM-DD (Monday)
  updatedAt: number;
}

export interface NotionProgress {
  notionId: string;
  chapterId: string;
  subjectId: SubjectId;
  seen: boolean;
  attempts: number;
  correct: number;
  currentTier: 1 | 2 | 3 | 4;
  masteryScore: number; // 0..100 internal metric
  lastSeenDate?: string;
  updatedAt: number;
}

export interface ExamPlan {
  id: string;
  subjectId: SubjectId;
  title: string;
  examDate: string; // ISO YYYY-MM-DD
  chapterIds: string[];
  notes?: string;
  archived?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CalibrationRecord {
  id: string;
  timestamp: number;
  date: string; // ISO YYYY-MM-DD
  subjectId: SubjectId;
  chapterId: string;
  notionId: string;
  methodId?: string;
  confidence: ConfidenceLevel;
  correct: boolean;
  isOverconfident: boolean;
  isLuckyGuess: boolean;
  updatedAt: number;
}

export interface SessionCardRecord {
  cardId: string;
  phase: CardPhase;
  subjectId: SubjectId;
  chapterId: string;
  notionId: string;
  methodId?: string;
  correct?: boolean;
  confidence?: ConfidenceLevel;
  skippedToTest?: boolean;
  selfCheckPassedCount?: number;
  durationSec: number;
}

export interface SessionRecord {
  id: string;
  date: string; // ISO YYYY-MM-DD
  startedAt: number;
  completedAt: number;
  round: 1 | 2;
  hasNotebook: boolean;
  examId?: string;
  cards: SessionCardRecord[];
  methodsSolidified: string[];
  updatedAt: number;
}

export interface UserClassPack {
  id: string;
  name: string;
  version?: string;
  importedAt: number;
  chapters: Chapter[];
  updatedAt: number;
}

export interface LangSrsCard {
  box: number; // Leitner box 1..5
  nextReview: string; // ISO YYYY-MM-DD (or '' if unset/due)
  ok: number;
  ko: number;
  lastReview: string; // ISO YYYY-MM-DD (or '' if unset)
}

export interface LangGrammarStat {
  ok: number;
  ko: number;
  score: number; // 0..100
}

export interface LangConjStat {
  ok: number;
  ko: number;
  lastKo?: string; // ISO YYYY-MM-DD
}

export interface LangSRSState {
  enIrr: Record<string, LangSrsCard>;
  vocab: {
    en: Record<string, LangSrsCard>;
    es: Record<string, LangSrsCard>;
  };
  grammar: Record<string, LangGrammarStat>;
}

export interface CustomVocabList {
  id: string;
  lang: 'en' | 'es';
  title: string;
  source: 'manual' | 'ai';
  items: VocabItem[];
  createdAt: number;
  updatedAt: number;
}

export interface LangStatsState {
  conj: {
    fr: Record<string, LangConjStat>;
    es: Record<string, LangConjStat>;
  };
  customVocabLists?: CustomVocabList[];
  customAudioDrills?: AudioDrill[];
  customWritingPrompts?: WritingPromptItem[];
}

export interface ControleBlancResult {
  id: string;
  dstId: string;
  chapterId: string;
  subjectId: SubjectId | string;
  title: string;
  date: string;
  score20: number;
  earned: number;
  total: number;
  updatedAt: number;
}

export interface SyncPayload {
  version: 1;
  exportedAt: number;
  deviceId: string;
  profile: UserProfile;
  settings: UserSettings;
  fsrs: Record<string, FsrsCardState>;
  notions: Record<string, NotionProgress>;
  exams: Record<string, ExamPlan>;
  sessions: SessionRecord[];
  calibrations: CalibrationRecord[];
  streak: StreakState;
  packs: UserClassPack[];
  controleBlancResults?: ControleBlancResult[];
  langSRS?: LangSRSState;
  langStats?: LangStatsState;
}

export interface SocraticPromptContext {
  grade: GradeLevel;
  subjectName: string;
  chapterTitle: string;
  notionLabel?: string;
  methodIfAsked?: string;
  methodSteps?: string;
  commonTrap?: string;
  studentQuestion: string;
  studentAttempt?: string;
}

export interface BlockerPrereq {
  id: string;
  label: string;
  chapterId: string;
  subjectId: SubjectId;
}

export interface BlockerResult {
  id: string;
  subjectId: SubjectId;
  subjectName: string;
  chapterId: string;
  chapterTitle: string;
  notionId: string;
  method?: MethodItem;
  ifAsked: string;
  methodText: string;
  trapText: string;
  workedExampleHtml?: string;
  workedExampleInlineFigs?: Record<string, SvgAstNode>;
  prereqs: BlockerPrereq[];
  prereqLabels: string[];
  score: number;
  socraticContext: SocraticPromptContext;
}

export interface ExamReadinessSummary {
  examId: string;
  title: string;
  subjectId: SubjectId;
  examDate: string;
  daysRemaining: number;
  readinessPct: number; // 0..100
  coveredChapters: number;
  totalChapters: number;
  weakChapterIds: string[];
}

export interface OverconfidenceAlert {
  id: string;
  subjectId: SubjectId;
  chapterId: string;
  notionId: string;
  label: string;
  count: number;
  lastSeenDate: string;
}

export interface HumanHelpPoint {
  subjectId: SubjectId;
  chapterId: string;
  notionId: string;
  title: string;
  reason: string;
  suggestedAction: string;
  priority: number;
}

export interface ParentDigest {
  generatedDate: string; // ISO YYYY-MM-DD
  weeklySessions: number;
  weeklyMinutes: number;
  activeDays7: number;
  examReadiness: ExamReadinessSummary[];
  estimatedScore20: number | null; // Parent view ONLY — never imported/displayed in student daily views
  humanHelpPoints: HumanHelpPoint[];
  overconfidenceAlerts: OverconfidenceAlert[];
  streak: StreakState;
}
