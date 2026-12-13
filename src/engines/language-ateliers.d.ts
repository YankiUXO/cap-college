import type {
  AudioDrill,
  ConjugationEsBank,
  ConjugationEsVerb,
  ConjugationFrBank,
  ConjugationFrVerb,
  ConnectorItem,
  EnIrregularVerb,
  EnIrregularVerbsBank,
  FalseFriendItem,
  GradeLevel,
  GrammarRule,
  GrammarRulesBank,
  LangConjStat,
  LangGrammarStat,
  LangSRSState,
  LangSrsCard,
  LangStatsState,
  LanguageBank,
  LanguageCode,
  VocabItem,
  VocabSrsBank,
  WritingPromptItem,
  WritingPromptsBank,
} from '../core/types';

export type RngFn = () => number;

export type LevelFilter =
  | GradeLevel
  | 'up_to_4e'
  | 'up_to_5e'
  | 'all'
  | readonly (GradeLevel | 'all')[];

export interface LangDatabaseLike {
  langSRS?: Partial<LangSRSState> & {
    enIrr?: Record<string, LangSrsCard>;
    vocab?: {
      en?: Record<string, LangSrsCard>;
      es?: Record<string, LangSrsCard>;
    };
    grammar?: Record<string, LangGrammarStat>;
  };
  langStats?: Partial<LangStatsState> & {
    conj?: {
      fr?: Record<string, LangConjStat>;
      es?: Record<string, LangConjStat>;
    };
  };
}

export type LangDataInput =
  | Partial<LanguageBank>
  | EnIrregularVerbsBank
  | GrammarRulesBank
  | ConjugationFrBank
  | ConjugationEsBank
  | VocabSrsBank
  | WritingPromptsBank
  | {
      irregularVerbs?: EnIrregularVerbsBank;
      grammar?: GrammarRulesBank | GrammarRule[];
    };

// ---------------------------------------------------------------------------
// Module 1 — English Irregular Verbs
// ---------------------------------------------------------------------------

export const LEITNER_INTERVALS: readonly [1, 3, 7, 14, 30];

export interface IrregularVerbFilters {
  family?: string;
  level?: LevelFilter;
  box?: number | 'all' | '' | null;
  search?: string;
  dueOnly?: boolean;
  today?: string | Date | null;
}

export interface EnrichedIrregularVerb extends Omit<EnIrregularVerb, 'ipa'> {
  ipa: string[];
  familyLabel: string;
  familyPattern: string;
  box: number;
  seen: boolean;
  isDue: boolean;
  ok: number;
  ko: number;
  nextReview: string | null;
  lastReview: string | null;
  srs: LangSrsCard | null;
}

export type IrregularDrillMode = 'family' | 'inf_to_past' | 'triplet' | 'reverse' | 'context';

export interface IrregularDrillOptions {
  mode?: IrregularDrillMode;
  count?: number;
  family?: string;
  level?: LevelFilter;
  box?: number | 'all' | '' | null;
  today?: string | Date | null;
}

export interface IrregularDrillBase {
  verbId: string;
  base: string;
  fr: string;
  family: string;
  ipa: string[];
  p: 1;
  tier: 1 | 2 | 3;
  notionId: 'en.irregular_verbs';
  speechLang: 'en-GB';
  speakText: string;
  q: string;
  x: string;
}

export interface IrregularDrillFamilyItem extends IrregularDrillBase {
  mode: 'family';
  t: 'qcm';
  o: string[];
  a: number;
}

export interface IrregularDrillInfToPastItem extends IrregularDrillBase {
  mode: 'inf_to_past';
  t: 'text';
  a: string[];
  expected: {
    pret: string;
    pp: string;
    pretVariants: string[];
    ppVariants: string[];
  };
}

export interface IrregularDrillTripletItem extends IrregularDrillBase {
  mode: 'triplet';
  t: 'text';
  a: string[];
  expected: {
    base: string;
    pret: string;
    pp: string;
    pretVariants: string[];
    ppVariants: string[];
  };
}

export interface IrregularDrillReverseItem extends IrregularDrillBase {
  mode: 'reverse';
  t: 'qcm';
  shownForm: string;
  formKind: 'pret' | 'pp';
  o: string[];
  a: number;
}

export interface IrregularDrillContextItem extends IrregularDrillBase {
  mode: 'context';
  t: 'text';
  tenseForm: 'pret' | 'pp';
  sentence: string;
  a: string[];
}

export type IrregularDrillItem =
  | IrregularDrillFamilyItem
  | IrregularDrillInfToPastItem
  | IrregularDrillTripletItem
  | IrregularDrillReverseItem
  | IrregularDrillContextItem;

export function getIrregularVerbs(
  filters?: IrregularVerbFilters,
  db?: LangDatabaseLike | null,
  langData?: LangDataInput | null,
): EnrichedIrregularVerb[];

export function buildIrregularDrill(
  options?: IrregularDrillOptions,
  db?: LangDatabaseLike | null,
  rng?: RngFn | null,
  langData?: LangDataInput | null,
): IrregularDrillItem[];

export function recordIrregularResult(
  db: LangDatabaseLike | null,
  verbId: string,
  isCorrect: boolean,
  today?: string | Date | null,
): LangSrsCard | null;

// ---------------------------------------------------------------------------
// Module 2 — Active Grammar & Syntax (EN, ES, FR)
// ---------------------------------------------------------------------------

export interface EnrichedGrammarRule extends GrammarRule {
  exerciseCount: number;
}

export interface GrammarDrillBase {
  q: string;
  x: string;
  ruleId: string;
  ruleTitle: string;
  lang: LanguageCode;
  level: GradeLevel;
  trap: string;
  typicalErrors: Record<string, string>;
  p: 1;
  tier: 1 | 2 | 3 | 4;
  notionId: string;
}

export interface GrammarDrillQcmItem extends GrammarDrillBase {
  t: 'qcm';
  o: string[];
  a: number;
}

export interface GrammarDrillTfItem extends GrammarDrillBase {
  t: 'tf';
  o: string[];
  a: boolean;
}

export interface GrammarDrillTextItem extends GrammarDrillBase {
  t: 'text';
  o?: undefined;
  a: string | string[];
}

export type GrammarDrillItem =
  | GrammarDrillQcmItem
  | GrammarDrillTfItem
  | GrammarDrillTextItem;

export interface GrammarErrorExplainable {
  t?: 'qcm' | 'text' | 'tf' | string;
  type?: 'qcm' | 'text' | 'tf' | string;
  o?: readonly string[];
  opts?: readonly string[];
  typicalErrors?: Record<string, string>;
  x?: string;
  exp?: string;
  trap?: string;
}

export function getGrammarRules(
  lang?: LanguageCode | 'all',
  level?: LevelFilter,
  langData?: LangDataInput | null,
): EnrichedGrammarRule[];

export function buildGrammarDrill(
  lang?: LanguageCode | 'all',
  ruleId?: string | null,
  count?: number,
  rng?: RngFn | null,
  langData?: LangDataInput | null,
): GrammarDrillItem[];

export function explainGrammarError(
  exercise: GrammarErrorExplainable | null | undefined,
  userAnswer: string | number | boolean | null | undefined,
): string;

export function recordGrammarResult(
  db: LangDatabaseLike | null,
  ruleId: string,
  isCorrect: boolean,
): LangGrammarStat | null;

// ---------------------------------------------------------------------------
// Module 3 — Multi-Tense Conjugation (FR & ES) & Valeurs des Temps
// ---------------------------------------------------------------------------

export interface ConjugationDrillOptions {
  count?: number;
  tenses?: readonly string[];
  verbs?: readonly string[];
  level?: LevelFilter;
  focusErrors?: boolean;
}

export interface ConjugationDrillItem {
  t: 'text';
  lang: 'fr' | 'es';
  verbId: string;
  verb: string;
  tense: string;
  tenseLabel: string;
  personIdx: number;
  pronoun: string;
  q: string;
  a: string[];
  expectedForm: string;
  x: string;
  p: 1;
  tier: 1 | 2 | 3 | 4;
  notionId: string;
  fromErrorFocus: boolean;
}

export interface ValeursDesTempsOptions {
  count?: number;
  level?: LevelFilter;
  tense?: string;
}

export interface ValeurDesTempsDrillItem {
  id: string;
  t: 'qcm';
  level: GradeLevel;
  tense: string;
  value: string;
  q: string;
  o: string[];
  a: number;
  x: string;
  p: 1;
  tier: 2 | 3 | 4;
  notionId: string;
}

export type ConjugationCellStatus = 'unseen' | 'mastered' | 'fragile' | 'weak';

export interface ConjugationHeatmapCell {
  key: string;
  verb: string;
  tense: string;
  ok: number;
  ko: number;
  attempts: number;
  accuracy: number | null;
  errorRate: number;
  status: ConjugationCellStatus;
  lastKo: string | null;
}

export interface ConjugationHeatmapSummary {
  totalCells: number;
  totalOk: number;
  totalKo: number;
  overallAccuracy: number | null;
}

export interface ConjugationHeatmap {
  lang: string;
  verbs: string[];
  tenses: string[];
  cells: ConjugationHeatmapCell[];
  matrix: Record<string, Record<string, ConjugationHeatmapCell>>;
  hotspots: ConjugationHeatmapCell[];
  summary: ConjugationHeatmapSummary;
}

export function buildConjugationDrill(
  lang: 'fr' | 'es',
  options?: ConjugationDrillOptions,
  db?: LangDatabaseLike | null,
  rng?: RngFn | null,
  langData?: LangDataInput | null,
): ConjugationDrillItem[];

export function buildValeursDesTempsDrill(
  countOrOptions?: number | ValeursDesTempsOptions,
  rng?: RngFn | null,
  langData?: LangDataInput | null,
): ValeurDesTempsDrillItem[];

export function recordConjugationResult(
  db: LangDatabaseLike | null,
  lang: 'fr' | 'es',
  verb: string,
  tense: string,
  isCorrect: boolean,
  today?: string | Date | null,
): LangConjStat | null;

export function getConjugationHeatmap(
  db: LangDatabaseLike | null | undefined,
  lang: 'fr' | 'es',
): ConjugationHeatmap;

export interface ConjugationTableRow {
  pronoun: string;
  form: string;
  full: string;
}

export interface ConjugationTenseTable {
  tenseId: string;
  tenseLabel: string;
  group: string;
  description: string;
  rows: ConjugationTableRow[];
}

export interface ConjugationVerbTable {
  lang: 'fr' | 'es';
  verb: ConjugationFrVerb | ConjugationEsVerb;
  tables: ConjugationTenseTable[];
}

export function getConjugationTable(
  lang: 'fr' | 'es',
  verbId: string,
  langData?: LangDataInput | null,
): ConjugationVerbTable | null;

// ---------------------------------------------------------------------------
// Module 4 — SRS Vocabulary, False Friends & Logical Connectors
// ---------------------------------------------------------------------------

export type VocabMasteryStatus = 'new' | 'review' | 'learning' | 'almost' | 'mastered';

export interface VocabMasteryMeta {
  status: VocabMasteryStatus;
  label: string;
  shortLabel: string;
  box: number;
  seen: boolean;
  isDue: boolean;
  ok: number;
  ko: number;
}

export interface EnrichedVocabItem extends VocabItem {
  lang: 'en' | 'es';
  themeLabel: string;
  themeFr: string;
  speakText: string;
  speechLang: 'en-GB' | 'es-ES';
  masteryStatus: VocabMasteryStatus;
  masteryLabel: string;
  box: number;
  seen: boolean;
  isDue: boolean;
  ok: number;
  ko: number;
  isCustom?: boolean;
  customListId?: string;
  customListTitle?: string;
}

export interface VocabListFilters {
  theme?: string;
  level?: LevelFilter;
  mastery?: 'all' | 'new' | 'review' | 'learning' | 'mastered';
  onlyToReview?: boolean;
  search?: string;
  today?: string | Date | null;
}

export interface VocabThemeSummary {
  id: string;
  label: string;
  fr: string;
  isCustom: boolean;
  customListId?: string;
  source?: 'manual' | 'ai';
  total: number;
  mastered: number;
  toReview: number;
  newCount: number;
  progressPct: number;
}

export interface EnrichedFalseFriendItem extends FalseFriendItem {
  lang: 'en' | 'es';
  speakText: string;
  speechLang: 'en-GB' | 'es-ES';
}

export type VocabDrillMode =
  | 'fr_to_target'
  | 'target_to_fr'
  | 'qcm'
  | 'qcm_target_to_fr'
  | 'qcm_fr_to_target'
  | 'context'
  | 'flashcard';

export interface VocabDrillOptions {
  count?: number;
  theme?: string;
  level?: LevelFilter;
  mode?: VocabDrillMode;
  onlyToReview?: boolean;
  vocabIds?: readonly string[];
  today?: string | Date | null;
}

export interface VocabDrillBase {
  vocabId: string;
  lang: 'en' | 'es';
  mode: VocabDrillMode;
  theme: string;
  level: GradeLevel;
  pos: string;
  fr: string;
  target: string;
  example: string;
  speakText: string;
  speechLang: 'en-GB' | 'es-ES';
  srsBox: number;
  masteryStatus: VocabMasteryStatus;
  masteryLabel: string;
  p: 1;
  tier: 1 | 2 | 3;
  notionId: string;
  q: string;
  x: string;
}

export interface VocabDrillTextItem extends VocabDrillBase {
  t: 'text';
  mode: 'fr_to_target' | 'target_to_fr' | 'context' | 'flashcard';
  sentence?: string;
  o?: undefined;
  a: string[];
}

export interface VocabDrillQcmItem extends VocabDrillBase {
  t: 'qcm';
  mode: 'qcm' | 'qcm_target_to_fr' | 'qcm_fr_to_target';
  o: string[];
  a: number;
}

export type VocabDrillItem = VocabDrillTextItem | VocabDrillQcmItem;

export interface FalseFriendDrillItem {
  id: string;
  t: 'qcm';
  lang: 'en' | 'es';
  word: string;
  falseFriendFr: string;
  realMeaningFr: string;
  realTranslation: string;
  example: string;
  trapNote: string;
  q: string;
  o: string[];
  a: number;
  x: string;
  speakText: string;
  speechLang: 'en-GB' | 'es-ES';
  p: 1;
  tier: 2;
  notionId: string;
}

export interface EnrichedConnectorItem extends ConnectorItem {
  fnLabel: string;
}

export interface ConnectorDrillItem {
  id: string;
  t: 'qcm';
  lang: LanguageCode;
  fn: string;
  fnLabel: string;
  connector: string;
  example: string;
  q: string;
  o: string[];
  a: number;
  x: string;
  p: 1;
  tier: 1 | 2 | 3;
  notionId: string;
}

export function getVocabMasteryMeta(
  card: LangSrsCard | null | undefined,
  todayStr?: string | Date | null,
): VocabMasteryMeta;

export function getVocabList(
  lang: 'en' | 'es',
  filters?: VocabListFilters,
  db?: LangDatabaseLike | null,
  langData?: LangDataInput | null,
): EnrichedVocabItem[];

export function getVocabThemeStats(
  lang: 'en' | 'es',
  level?: LevelFilter,
  db?: LangDatabaseLike | null,
  langData?: LangDataInput | null,
): VocabThemeSummary[];

export function getVocabDrill(
  lang: 'en' | 'es',
  options?: VocabDrillOptions,
  db?: LangDatabaseLike | null,
  rng?: RngFn | null,
  langData?: LangDataInput | null,
): VocabDrillItem[];

export function recordVocabResult(
  db: LangDatabaseLike | null,
  lang: 'en' | 'es',
  vocabId: string,
  isCorrect: boolean,
  today?: string | Date | null,
): LangSrsCard | null;

export function getFalseFriendsList(
  lang: 'en' | 'es',
  filters?: { search?: string },
  langData?: LangDataInput | null,
): EnrichedFalseFriendItem[];

export function getFalseFriendsDrill(
  lang: 'en' | 'es',
  count?: number,
  rng?: RngFn | null,
  langData?: LangDataInput | null,
): FalseFriendDrillItem[];

export function getConnectors(
  lang: LanguageCode,
  fnFilter?: string,
  langData?: LangDataInput | null,
): EnrichedConnectorItem[];

export function buildConnectorsDrill(
  lang: LanguageCode,
  count?: number,
  rng?: RngFn | null,
  langData?: LangDataInput | null,
): ConnectorDrillItem[];

// ---------------------------------------------------------------------------
// Module 5 — Local Web Speech Audio Comprehension & Dictation Drills
// ---------------------------------------------------------------------------

export interface AudioComprehensionQuestion {
  id: string;
  t: 'qcm';
  q: string;
  o: string[];
  a: number;
  x: string;
  p: 1;
}

export interface AudioComprehensionDrill extends Omit<AudioDrill, 'questions'> {
  speechLang: 'en-GB' | 'es-ES';
  speakText: string;
  recommendedRates: [0.75, 1.0];
  questions: AudioComprehensionQuestion[];
}

export type AudioDictationSource = 'vocab' | 'irregular' | 'sentences' | 'mixed';

export interface AudioDictationOptions {
  count?: number;
  source?: AudioDictationSource;
  theme?: string;
  family?: string;
  level?: LevelFilter;
  today?: string | Date | null;
}

export interface AudioDictationItem {
  id: string;
  t: 'text';
  lang: 'en' | 'es';
  speechLang: 'en-GB' | 'es-ES';
  source: 'vocab' | 'irregular' | 'sentences';
  itemId: string;
  level: GradeLevel;
  speakText: string;
  q: string;
  a: string[];
  expected: string;
  hintFr: string;
  ipaHint: string;
  example: string;
  x: string;
  recommendedRates: [0.75, 1.0];
  p: 1;
}

export function getAudioComprehensionDrills(
  lang?: 'all' | 'en' | 'es',
  langData?: LangDataInput | null,
): AudioComprehensionDrill[];

export function buildAudioDictationDrill(
  lang: 'en' | 'es',
  options?: AudioDictationOptions,
  db?: LangDatabaseLike | null,
  rng?: RngFn | null,
  langData?: LangDataInput | null,
): AudioDictationItem[];

// ---------------------------------------------------------------------------
// Module 6 — Written Expression & Word Counter
// ---------------------------------------------------------------------------

export interface WordCountStatus {
  status: 'empty' | 'under' | 'over' | 'ok';
  inRange: boolean;
  count: number;
  min: number;
  max: number;
  delta: number;
  tone: 'neutral' | 'warn' | 'good';
  label: string;
}

export interface EnrichedWritingPrompt extends WritingPromptItem {
  rubricMax: number;
  modelWordCount: number;
}

export function countWords(text: string): number;

export function evaluateWordCountStatus(
  count: number,
  min?: number,
  max?: number,
): WordCountStatus;

export function getWritingPrompts(
  lang?: LanguageCode | 'all',
  level?: LevelFilter,
  langData?: LangDataInput | null,
): EnrichedWritingPrompt[];
