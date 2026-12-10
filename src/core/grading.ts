import type {
  CanonicalQuestion,
  ClozeGapSpec,
  EnIrregularVerbsBank,
  EssayRubricItem,
  FalseFriendItem,
  LanguageCode,
  QuestionAudioSpec,
  QuestionType,
  SubjectId,
  SvgAstNode,
  VocabSrsBank,
} from './types';
import { resolveRng, shuffle, type RngInput } from './rng';
import { stripHtml } from './sanitize';
import vocabSrsRaw from '../data/languages/vocab-srs.json';
import enIrregularRaw from '../data/languages/en-irregular-verbs.json';

/**
 * Tolerant grading engine for all 9 canonical question types, V9 formatting utilities,
 * 287 preserved grammar `typicalErrors`, and 7 algorithmic misconception detectors.
 */

const VOCAB_SRS = vocabSrsRaw as unknown as VocabSrsBank;
const EN_IRREGULAR_BANK = enIrregularRaw as unknown as EnIrregularVerbsBank;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const VF: readonly [string, string] = Object.freeze(['Vrai', 'Faux']);
const NA_DISPLAY = '—';

/* ================= FORMAT & NORMALIZATION UTILITIES (V9 PARITY) ================= */

/**
 * Non-negative integer Euclidean GCD (safe on negatives, zero, and non-finite inputs).
 */
export function gcd(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 1;
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

/**
 * Reduce a fraction to lowest terms `[num, den]` with positive denominator and no `-0`.
 * Guards `d === 0` or non-finite inputs cleanly without returning NaN or Infinity.
 */
export function simplifyFrac(n: number, d: number): [number, number] {
  if (!Number.isFinite(n) || !Number.isFinite(d)) return [0, 0];
  let num = Math.trunc(n);
  let den = Math.trunc(d);
  if (den === 0) {
    return num === 0 ? [0, 0] : [num > 0 ? 1 : -1, 0];
  }
  if (den < 0) {
    num = -num;
    den = -den;
  }
  if (num === 0) return [0, 1];
  const g = gcd(num, den);
  const rn = num / g;
  const rd = den / g;
  return [rn === 0 ? 0 : rn, rd];
}

export const frac = simplifyFrac;

/**
 * Format a number in French decimal style (comma separator, typographic minus `−`, no `-0`).
 */
export function fmtNum(n: unknown, maxDecimals = 2): string {
  if (n === null || n === undefined) return '—';
  if (typeof n !== 'number') return String(n);
  if (!Number.isFinite(n)) return '—';
  const decimals = Number.isFinite(maxDecimals)
    ? Math.max(0, Math.min(10, Math.trunc(maxDecimals)))
    : 2;
  const factor = Math.pow(10, decimals);
  let r = Math.round(n * factor) / factor;
  if (Object.is(r, -0) || r === 0) r = 0;
  return String(r).replace('.', ',').replace(/^-/, '−');
}

/**
 * V5/V9-compatible 4-decimal French number formatter.
 */
export function fmt(n: unknown): string {
  return fmtNum(n, 4);
}

/**
 * Format a reduced fraction as `'num'` when `den === 1`, `'−p/q'` or `'p/q'` otherwise, or `'—'` on `den === 0`.
 */
export function fracStr(n: number, d: number): string {
  const [p, q] = simplifyFrac(n, d);
  if (q === 0) return '—';
  if (q === 1) return fmtNum(p, 0);
  return `${p < 0 ? '−' : ''}${Math.abs(p)}/${q}`;
}

/**
 * Strip combining diacritical marks via NFD normalization. Safe on null/undefined.
 */
export function noAcc(str: unknown): string {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Accent-preserving normalization (lowercase, typographic apostrophes, whitespace, trailing punctuation).
 */
export function nrm(str: unknown): string {
  return String(str ?? '')
    .toLowerCase()
    .replace(/[’‘`´ʼ]/g, "'")
    .replace(/\s*'\s*/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s*[.!;?]+$/, '')
    .trim();
}

/**
 * Canonical accent-insensitive text normalization.
 */
export function normalizeText(str: unknown): string {
  return noAcc(nrm(str));
}

/**
 * Compute a clamped 0..20 score rounded to 1 decimal place.
 */
export function score20(earned: number, total?: number): number {
  if (total === undefined) {
    if (!Number.isFinite(earned)) return 0;
    const clamped = Math.max(0, Math.min(20, earned));
    const rounded = Math.round(clamped * 10) / 10;
    return Object.is(rounded, -0) ? 0 : rounded;
  }
  if (!Number.isFinite(earned) || !Number.isFinite(total) || total <= 0) return 0;
  const raw = (earned / total) * 20;
  const clamped = Math.max(0, Math.min(20, raw));
  const rounded = Math.round(clamped * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function fmtScore20(s20: number | null | undefined): string {
  if (s20 === null || s20 === undefined || !Number.isFinite(s20)) return '—';
  return `${fmtNum(s20, 1)}/20`;
}

export function scoreColor(s20: number | null | undefined): string {
  if (s20 === null || s20 === undefined || !Number.isFinite(s20)) return 'var(--muted, #6b7280)';
  if (s20 >= 14) return 'var(--score-good, #15803d)';
  if (s20 >= 10) return 'var(--score-warn, #c2410c)';
  return 'var(--score-bad, #b91c1c)';
}

/* ================= TYPES & INTERFACES ================= */

export type MisconceptionCode =
  | 'grammar_typical_error'
  | 'unsimplified_fraction'
  | 'sign_error'
  | 'pythagoras_missing_sqrt'
  | 'pythagoras_hyp_leg_swap'
  | 'physics_unit_power10'
  | 'lang_false_friend'
  | 'lang_tense_mode_confusion';

export interface MisconceptionDiagnostic {
  code: MisconceptionCode;
  message: string;
  source: 'typicalErrors' | 'detector';
}

export interface LegacyClozeGapItem {
  id: string | number;
  entry?: string;
  answer?: string | string[];
  answers?: string[];
  explanation?: string;
}

/**
 * Dual-schema raw question input supporting both Cap 4e `CanonicalQuestion`
 * and compact V9 generator / legacy pack objects.
 */
export type QuestionInput =
  | CanonicalQuestion
  | {
      id?: string;
      type?: QuestionType | string;
      t?: QuestionType | string;
      prompt?: string;
      q?: string;
      opts?: string[];
      o?: string[];
      answer?: unknown;
      a?: unknown;
      explanation?: string;
      x?: string;
      exp?: string;
      e?: string;
      typicalErrors?: Record<string, string>;
      points?: number;
      pts?: number;
      p?: number;
      unit?: string;
      u?: string;
      tolerance?: number;
      tol?: number;
      irreducible?: boolean;
      irr?: boolean | number;
      acceptFraction?: boolean;
      af?: boolean | number;
      prefix?: string;
      pre?: string;
      items?: [string, string][] | string[];
      i?: [string, string][] | string[];
      choices?: string[];
      ch?: string[];
      text?: string;
      gaps?: Record<string, ClozeGapSpec> | LegacyClozeGapItem[];
      wordBank?: string[];
      rubric?: EssayRubricItem[];
      model?: string;
      source?: Record<string, unknown>;
      analysis?: string[];
      errors?: string[];
      minWords?: number;
      maxWords?: number;
      fig?: SvgAstNode | string;
      f?: SvgAstNode | string;
      inlineFigs?: Record<string, SvgAstNode>;
      audio?: QuestionAudioSpec | string;
      context?: string;
      ctx?: string;
      c?: string;
      section?: string;
      sec?: string;
      tag?: string;
      dstIndices?: number[];
      dst?: number[];
      d?: number[];
      ruleId?: string;
      tier?: number;
      notionId?: string | null;
      chapterId?: string;
      subjectId?: SubjectId;
      gen?: string;
      lang?: LanguageCode;
      trap?: string;
      qKey?: string;
      hints?: string[];
      hint?: string;
      _n?: boolean;
      _o?: number[];
      _c?: string[];
      _autoChoices?: boolean;
    };

export interface NormalizedQuestion {
  _n: true;
  id?: string;
  type: QuestionType;
  prompt: string;
  opts?: string[];
  answer: unknown;
  explanation: string;
  typicalErrors?: Record<string, string>;
  points: number;
  unit: string;
  tolerance?: number;
  irreducible: boolean;
  acceptFraction: boolean;
  prefix?: string;
  items?: [string, string][] | string[];
  choices?: string[];
  text?: string;
  gaps?: Record<string, ClozeGapSpec>;
  wordBank?: string[];
  rubric?: EssayRubricItem[];
  model?: string;
  source?: Record<string, unknown>;
  analysis?: string[];
  errors?: string[];
  minWords?: number;
  maxWords?: number;
  fig?: SvgAstNode | string;
  inlineFigs?: Record<string, SvgAstNode>;
  audio?: QuestionAudioSpec;
  context?: string;
  section?: string;
  tag?: string;
  dstIndices?: number[];
  ruleId?: string;
  tier: 1 | 2 | 3 | 4;
  notionId: string | null;
  chapterId?: string;
  subjectId?: SubjectId;
  gen?: string;
  lang?: LanguageCode;
  trap?: string;
  qKey?: string;
  hints?: string[];
  _o?: number[];
  _c?: string[];
  _autoChoices?: boolean;
}

export interface ParsedNumericInput {
  value: number;
  v: number;
  p: number | null;
  q: number | null;
  isFraction: boolean;
  isIrreducible: boolean;
  isInteger: boolean;
  isDecimal: boolean;
  isDecimalFraction: boolean;
  unit: string;
}

export interface ParsedExpectedNum {
  value: number;
  v: number;
  p: number | null;
  q: number | null;
  isFraction: boolean;
  isInteger: boolean;
}

export interface ClozeGapGradeItem {
  id: string;
  entry: string;
  userAnswer: string;
  expected: string[];
  autoOk: boolean;
  overridden: boolean;
  ok: boolean;
  earned: number;
  maxPts: number;
  status: 'good' | 'bad';
  explanation: string;
}

export interface ClozeGradeResult {
  status: 'good' | 'part' | 'bad';
  earned: number;
  maxPts: number;
  correctCount: number;
  totalGaps: number;
  score20: number;
  gaps: ClozeGapGradeItem[];
  results: ClozeGapGradeItem[];
}

export interface RubricCriterionResult {
  index: number;
  label: string;
  score: number | null;
  clampedScore: number;
  max: number;
  detail: string;
  missing: boolean;
}

export interface RubricScoreResult {
  status: 'good' | 'part' | 'bad' | 'pending';
  earned: number;
  maxPts: number;
  score20: number;
  ratio: number;
  clampedScores: number[];
  complete: boolean;
  missingIndices: number[];
  criterionCount: number;
  criteria: RubricCriterionResult[];
  tags: Record<string, [number, number]>;
}

export type GradeStatus = 'good' | 'part' | 'bad' | 'pending';

export interface GradeResult {
  correct: boolean;
  status: GradeStatus;
  score: number;
  earned: number;
  maxScore: number;
  maxPts: number;
  expectedDisplay: string;
  expected: string;
  userDisplay: string;
  note?: string;
  explanation: string;
  diagnostic?: string;
  misconceptionCode?: MisconceptionCode;
  diagnosticDetail?: MisconceptionDiagnostic;
  cloze?: ClozeGradeResult;
  rubricResult?: RubricScoreResult;
}

/* ================= INTERNAL PARSING & VALIDATION HELPERS ================= */

const UNIT_SEG = '(?:[a-zA-ZÀ-ÖØ-öø-ÿµμΩ°%€$£]+(?:[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+|\\^[+-]?\\d+|[23])?)';
const UNIT_RE = new RegExp(`^${UNIT_SEG}(?:[\\/·*⋅]${UNIT_SEG})*$`);

const PREFIX_CURRENCY_RE =
  /^(?:([+-])([€$£])((?:\d|\.\d).*)|([€$£])([+-]?(?:\d|\.\d).*))$/;
const SPLIT_EXP_PRE_RE = /\d[\s\u00A0\u202F]+[eE][\s\u00A0\u202F]*[+-]?[\s\u00A0\u202F]*\d/;
const SPLIT_EXP_POST_RE =
  /\d[eE](?:[\s\u00A0\u202F]+[+-]?|[+-][\s\u00A0\u202F]+)[\s\u00A0\u202F]*\d/;
const MIXED_FRAC_SPACE_RE = /[+-]?\d+[\s\u00A0\u202F]+\d+\s*\//;
const FR_THOUSANDS_FRAC_NUM_RE =
  /^[+-]?(?:[€$£]\s*)?\d{1,3}(?:[\s\u00A0\u202F]\d{3})+\s*\//;
const FRAC_DEN_SPACE_RE = /\/\s*[+-]?\d+(?:[.,]\d+)?[\s\u00A0\u202F]+\d+/;
const FR_THOUSANDS_FRAC_DEN_RE =
  /\/\s*[+-]?\d{1,3}(?:[\s\u00A0\u202F]\d{3})+(?:[.,]\d+)?(?:[\s\u00A0\u202F]*[^\d\s\u00A0\u202F.,].*)?$/;
const INT_FRAC_RE = /^([+-]?\d+)\/([+-]?\d+)(.*)$/;
const DEC_FRAC_RE =
  /^([+-]?(?:\d+\.\d+|\.\d+))\/([+-]?\d+(?:\.\d+)?)(.*)$|^([+-]?\d+)\/([+-]?(?:\d+\.\d+|\.\d+))(.*)$/;
const NUM_LITERAL_RE = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(.*)$/;

const VALID_QUESTION_TYPES = new Set<QuestionType>([
  'qcm',
  'num',
  'text',
  'tf',
  'match',
  'order',
  'multi',
  'cloze',
  'essay',
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function normZero(n: number): number {
  return Object.is(n, -0) || n === 0 ? 0 : n;
}

function normText(str: unknown): string {
  return nrm(
    String(str ?? '')
      .normalize('NFC')
      .replace(/[œŒ]/g, 'oe')
      .replace(/[æÆ]/g, 'ae')
  );
}

function displayVal(val: unknown): string {
  return val === null || val === undefined || val === '' ? NA_DISPLAY : String(val);
}

function resolveTolerance(rawTol: unknown, expectedValue: number): number {
  if (
    rawTol !== '' &&
    rawTol !== null &&
    rawTol !== undefined &&
    typeof rawTol !== 'boolean' &&
    !(typeof rawTol === 'string' && rawTol.trim() === '')
  ) {
    const parsed = Number(rawTol);
    if (Number.isFinite(parsed)) {
      return Math.max(0, parsed);
    }
  }
  return Math.max(1e-6, Math.abs(expectedValue) * 0.002);
}

function clampTier(raw: unknown): 1 | 2 | 3 | 4 {
  if (raw === null || raw === undefined || raw === '') return 2;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 2;
  const t = Math.max(1, Math.min(4, Math.trunc(n)));
  return t as 1 | 2 | 3 | 4;
}

function parseIntIndex(val: unknown): number | null {
  if (val === null || val === undefined || typeof val === 'boolean') return null;
  if (typeof val === 'string' && val.trim() === '') return null;
  if (typeof val !== 'number' && typeof val !== 'string') return null;
  const num = Number(val);
  if (!Number.isInteger(num) || num < 0) return null;
  return num;
}

function parseTfIndex(val: unknown): number | null {
  if (typeof val === 'boolean') return val ? 0 : 1;
  if (typeof val === 'number') {
    return val === 0 || val === 1 ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim().toLowerCase();
    if (trimmed === '0' || trimmed === 'true' || trimmed === 'vrai') return 0;
    if (trimmed === '1' || trimmed === 'false' || trimmed === 'faux') return 1;
    return null;
  }
  return null;
}

function getSafeMapValue(map: unknown, key: string | number): unknown {
  if (!map || typeof map !== 'object') return undefined;
  const keyStr = String(key);
  if (FORBIDDEN_KEYS.has(keyStr)) return undefined;
  const rec = map as Record<string, unknown>;
  if (Object.hasOwn(rec, keyStr)) return rec[keyStr];
  return undefined;
}

function cloneSafeStringRecord(raw: unknown): Record<string, string> | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    if (typeof v === 'string' && v.length > 0) {
      out[k] = v;
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

function validateTrailingUnit(rawRest: string): string | null {
  if (!rawRest) return '';
  let candidate = rawRest;
  if (candidate.endsWith('.') && candidate.length > 1) {
    candidate = candidate.slice(0, -1);
  }
  return UNIT_RE.test(candidate) ? candidate : null;
}

function computeRubricMax(rubric: unknown): number {
  if (!Array.isArray(rubric) || rubric.length === 0) return 0;
  let sum = 0;
  for (const crit of rubric) {
    if (!isPlainObject(crit)) continue;
    const raw = Number(crit['max']);
    if (Number.isFinite(raw) && raw > 0) {
      sum += raw;
    }
  }
  return Math.round(sum * 100) / 100;
}

interface NormalizedClozeGapEntry {
  id: string;
  entry: string;
  hint: string;
  accepted: string[];
  explanation: string;
}

function extractClozeGapEntries(rawGaps: unknown): NormalizedClozeGapEntry[] {
  const out: NormalizedClozeGapEntry[] = [];
  if (Array.isArray(rawGaps)) {
    for (let i = 0; i < rawGaps.length; i++) {
      const g = rawGaps[i];
      if (!isPlainObject(g)) continue;
      const gapId = g['id'] !== undefined && g['id'] !== null ? String(g['id']) : String(i + 1);
      if (FORBIDDEN_KEYS.has(gapId)) continue;
      let accepted: string[] = [];
      if (Array.isArray(g['answers'])) {
        accepted = g['answers'].map((a) => String(a ?? ''));
      } else if (Array.isArray(g['answer'])) {
        accepted = g['answer'].map((a) => String(a ?? ''));
      } else if (g['answer'] !== undefined && g['answer'] !== null) {
        accepted = [String(g['answer'])];
      }
      out.push({
        id: gapId,
        entry: typeof g['entry'] === 'string' ? g['entry'] : '',
        hint: typeof g['hint'] === 'string' ? g['hint'] : '',
        accepted,
        explanation: typeof g['explanation'] === 'string' ? g['explanation'] : '',
      });
    }
    return out;
  }

  if (isPlainObject(rawGaps)) {
    for (const [gapId, spec] of Object.entries(rawGaps)) {
      if (FORBIDDEN_KEYS.has(gapId) || !isPlainObject(spec)) continue;
      let accepted: string[] = [];
      if (Array.isArray(spec['answers'])) {
        accepted = spec['answers'].map((a) => String(a ?? ''));
      } else if (Array.isArray(spec['answer'])) {
        accepted = spec['answer'].map((a) => String(a ?? ''));
      } else if (spec['answer'] !== undefined && spec['answer'] !== null) {
        accepted = [String(spec['answer'])];
      }
      out.push({
        id: gapId,
        entry: typeof spec['entry'] === 'string' ? spec['entry'] : '',
        hint: typeof spec['hint'] === 'string' ? spec['hint'] : '',
        accepted,
        explanation: typeof spec['explanation'] === 'string' ? spec['explanation'] : '',
      });
    }
  }
  return out;
}

function normalizeClozeGapsRecord(rawGaps: unknown): Record<string, ClozeGapSpec> | undefined {
  const entries = extractClozeGapEntries(rawGaps);
  if (entries.length === 0) return undefined;
  const rec: Record<string, ClozeGapSpec> = {};
  for (const g of entries) {
    const spec: ClozeGapSpec & { hint?: string } = {
      answer: g.accepted.length === 1 ? (g.accepted[0] ?? '') : g.accepted.slice(),
    };
    if (g.explanation) spec.explanation = g.explanation;
    if (g.entry) spec.entry = g.entry;
    if (g.hint) spec.hint = g.hint;
    rec[g.id] = spec;
  }
  return rec;
}

/* ================= QUESTION POINTS, NORMALIZE & PREPARE ================= */

/**
 * Compute the point value of a raw or normalized question (supports BOTH Record and Array cloze gaps).
 */
export function questionPoints(q: unknown): number {
  if (!isPlainObject(q)) return 1;
  const rawPts =
    q['points'] !== undefined ? q['points'] : q['p'] !== undefined ? q['p'] : q['pts'];
  if (rawPts !== null && rawPts !== undefined && rawPts !== '') {
    const parsed = Number(rawPts);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  const type = String(q['t'] || q['type'] || 'qcm');
  if (type === 'cloze') {
    const gapEntries = extractClozeGapEntries(q['gaps']);
    return gapEntries.length > 0 ? gapEntries.length : 1;
  }
  if (type === 'essay') {
    const rubMax = computeRubricMax(q['rubric']);
    return rubMax > 0 ? rubMax : 20;
  }
  if (type === 'match' || type === 'order') {
    return 2;
  }
  return 1;
}

export const pts = questionPoints;

/**
 * Pure, non-mutating, idempotent question normalizer supporting BOTH Cap 4e
 * `CanonicalQuestion` AND compact V9 generator / legacy pack keys across all 9 types,
 * strictly preserving `typicalErrors`, `ruleId`, `tol: 0`, `inlineFigs`, `audio`, and cloze gaps.
 */
export function normalizeQuestion(
  q: QuestionInput | null | undefined,
  fallbackNotionId: string | null = null
): NormalizedQuestion {
  const cleanFallback =
    typeof fallbackNotionId === 'string' && fallbackNotionId.trim()
      ? fallbackNotionId.trim()
      : null;

  if (!isPlainObject(q)) {
    return {
      _n: true,
      type: 'qcm',
      prompt: '',
      opts: [],
      answer: 0,
      explanation: '',
      points: 1,
      unit: '',
      irreducible: false,
      acceptFraction: false,
      tier: 2,
      notionId: cleanFallback,
    };
  }

  const rawType = String(q['t'] || q['type'] || 'qcm').trim();
  const type: QuestionType = VALID_QUESTION_TYPES.has(rawType as QuestionType)
    ? (rawType as QuestionType)
    : 'qcm';

  let opts: string[] | undefined;
  if (Array.isArray(q['o'])) {
    opts = q['o'].map((v) => String(v ?? ''));
  } else if (Array.isArray(q['opts'])) {
    opts = q['opts'].map((v) => String(v ?? ''));
  }

  const rawAnswer = q['answer'] !== undefined ? q['answer'] : q['a'];
  let answer: unknown = Array.isArray(rawAnswer) ? rawAnswer.slice() : rawAnswer;

  if (type === 'tf') {
    if (!Array.isArray(opts) || opts.length === 0) {
      opts = [...VF];
    }
    const tfIdx = parseTfIndex(answer);
    if (tfIdx !== null) {
      answer = tfIdx;
    }
  }

  let items: [string, string][] | string[] | undefined;
  const rawItems = Array.isArray(q['i'])
    ? q['i']
    : Array.isArray(q['items'])
      ? q['items']
      : undefined;
  if (rawItems) {
    if (type === 'match') {
      items = rawItems.map((entry) =>
        Array.isArray(entry)
          ? ([String(entry[0] ?? ''), String(entry[1] ?? '')] as [string, string])
          : ([String(entry ?? ''), ''] as [string, string])
      );
    } else {
      items = rawItems.map((entry) => String(entry ?? ''));
    }
  }

  let choices: string[] | undefined;
  const rawChoices = Array.isArray(q['ch'])
    ? q['ch']
    : Array.isArray(q['choices'])
      ? q['choices']
      : undefined;
  if (rawChoices) {
    choices = rawChoices.map((v) => String(v ?? ''));
  }

  let autoChoices = Boolean(q['_autoChoices']);
  if (
    type === 'match' &&
    (!Array.isArray(choices) || choices.length === 0) &&
    Array.isArray(items)
  ) {
    const seen = new Set<string>();
    const derived: string[] = [];
    for (const pair of items) {
      if (Array.isArray(pair) && pair.length >= 2 && pair[1] !== undefined && pair[1] !== null) {
        const rhs = String(pair[1]);
        if (!seen.has(rhs)) {
          seen.add(rhs);
          derived.push(rhs);
        }
      }
    }
    choices = derived;
    autoChoices = true;
  }

  const prompt = String(q['prompt'] ?? q['q'] ?? '');
  const explanation = String(q['explanation'] ?? q['x'] ?? q['exp'] ?? q['e'] ?? '');
  const context =
    typeof q['context'] === 'string'
      ? q['context']
      : typeof q['ctx'] === 'string'
        ? q['ctx']
        : typeof q['c'] === 'string'
          ? q['c']
          : undefined;
  const fig = (q['fig'] !== undefined ? q['fig'] : q['f']) as SvgAstNode | string | undefined;
  const unit = String(q['unit'] ?? q['u'] ?? '');
  const rawTol: unknown = q['tolerance'] !== undefined ? q['tolerance'] : q['tol'];
  const tolerance =
    rawTol !== undefined &&
    rawTol !== null &&
    rawTol !== '' &&
    !(typeof rawTol === 'string' && rawTol.trim() === '') &&
    typeof rawTol !== 'boolean' &&
    Number.isFinite(Number(rawTol))
      ? Number(rawTol)
      : undefined;
  const rawDst = q['dstIndices'] ?? q['dst'] ?? q['d'];
  const dstIndices = Array.isArray(rawDst)
    ? rawDst.map((v) => Number(v)).filter((v) => Number.isFinite(v))
    : undefined;
  const notionId =
    (typeof q['notionId'] === 'string' && q['notionId'].trim() ? q['notionId'].trim() : null) ||
    cleanFallback;

  const gaps = normalizeClozeGapsRecord(q['gaps']);
  const rubric = Array.isArray(q['rubric'])
    ? (q['rubric'] as EssayRubricItem[]).map((r) => ({ ...r }))
    : undefined;
  const typicalErrors = cloneSafeStringRecord(q['typicalErrors']);

  const normalized: NormalizedQuestion = {
    _n: true,
    type,
    prompt,
    opts,
    answer,
    explanation,
    points: questionPoints({
      type,
      points: q['points'],
      p: q['p'],
      pts: q['pts'],
      gaps: q['gaps'],
      rubric,
    }),
    unit,
    tolerance,
    irreducible: Boolean(q['irreducible'] ?? q['irr']),
    acceptFraction: Boolean(q['acceptFraction'] ?? q['af']),
    tier: clampTier(q['tier']),
    notionId,
  };

  if (typeof q['id'] === 'string') normalized.id = q['id'];
  if (typicalErrors) normalized.typicalErrors = typicalErrors;
  if (typeof q['prefix'] === 'string' || typeof q['pre'] === 'string') {
    normalized.prefix = String(q['prefix'] ?? q['pre']);
  }
  if (items !== undefined) normalized.items = items;
  if (choices !== undefined) normalized.choices = choices;
  if (context !== undefined) normalized.context = context;
  if (fig !== undefined) normalized.fig = fig;
  if (isPlainObject(q['inlineFigs'])) {
    normalized.inlineFigs = { ...(q['inlineFigs'] as Record<string, SvgAstNode>) };
  }
  if (isPlainObject(q['audio'])) {
    normalized.audio = { ...(q['audio'] as unknown as QuestionAudioSpec) };
  } else if (typeof q['audio'] === 'string' && q['audio'].trim().length > 0) {
    const rawLang = q['lang'];
    const rawSub = q['subjectId'];
    const derivedLang: LanguageCode =
      rawLang === 'fr' || rawLang === 'en' || rawLang === 'es'
        ? rawLang
        : rawSub === 'fr' || rawSub === 'en' || rawSub === 'es'
          ? rawSub
          : 'fr';
    normalized.audio = {
      text: q['audio'].trim(),
      lang: derivedLang,
    };
  }
  if (typeof q['section'] === 'string' || typeof q['sec'] === 'string') {
    normalized.section = String(q['section'] ?? q['sec']);
  }
  if (typeof q['tag'] === 'string') normalized.tag = q['tag'];
  if (dstIndices !== undefined) normalized.dstIndices = dstIndices;
  if (typeof q['ruleId'] === 'string') normalized.ruleId = q['ruleId'];
  if (typeof q['chapterId'] === 'string') normalized.chapterId = q['chapterId'];
  if (typeof q['subjectId'] === 'string') normalized.subjectId = q['subjectId'] as SubjectId;
  if (typeof q['gen'] === 'string') normalized.gen = q['gen'];
  if (q['lang'] === 'fr' || q['lang'] === 'en' || q['lang'] === 'es') normalized.lang = q['lang'];
  if (typeof q['trap'] === 'string') normalized.trap = q['trap'];
  if (typeof q['qKey'] === 'string') normalized.qKey = q['qKey'];

  if (autoChoices) normalized._autoChoices = true;
  if (Array.isArray(q['_o'])) {
    normalized._o = q['_o'].map((v) => Number(v));
  }
  if (Array.isArray(q['_c'])) {
    normalized._c = q['_c'].map((v) => String(v));
  }

  // Native cloze properties
  if (typeof q['text'] === 'string') normalized.text = q['text'];
  if (gaps !== undefined) normalized.gaps = gaps;
  if (Array.isArray(q['wordBank'])) {
    const bank = q['wordBank']
      .map((w) => String(w ?? '').trim())
      .filter((w) => w.length > 0);
    if (bank.length > 0) {
      normalized.wordBank = bank;
    }
  }

  // Native essay properties
  if (isPlainObject(q['source'])) normalized.source = { ...q['source'] };
  if (typeof q['model'] === 'string') normalized.model = q['model'];
  if (Array.isArray(q['analysis'])) {
    normalized.analysis = q['analysis'].map((v) => String(v));
  }
  if (Array.isArray(q['errors'])) {
    normalized.errors = q['errors'].map((v) => String(v));
  }
  if (rubric !== undefined) normalized.rubric = rubric;
  if (typeof q['minWords'] === 'number' && Number.isFinite(q['minWords'])) {
    normalized.minWords = q['minWords'];
  }
  if (typeof q['maxWords'] === 'number' && Number.isFinite(q['maxWords'])) {
    normalized.maxWords = q['maxWords'];
  }

  // Progressive hints (normalize `hints` array + singular `hint` alias without mutating input)
  const normalizedHints: string[] = [];
  if (Array.isArray(q['hints'])) {
    for (const item of q['hints']) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (trimmed.length > 0 && !normalizedHints.includes(trimmed)) {
        normalizedHints.push(trimmed);
      }
    }
  }
  if (typeof q['hint'] === 'string') {
    const trimmedHint = q['hint'].trim();
    if (trimmedHint.length > 0 && !normalizedHints.includes(trimmedHint)) {
      normalizedHints.push(trimmedHint);
    }
  }
  if (normalizedHints.length > 0) {
    normalized.hints = normalizedHints;
  }

  return normalized;
}

export const nq = normalizeQuestion;

/**
 * Prepare a normalized, non-mutating copy of a question with deterministic display
 * permutations (`_o` for qcm/multi/tf/order, `_c` for match).
 */
export function prepareQuestion(
  q: QuestionInput | NormalizedQuestion,
  rng?: RngInput
): NormalizedQuestion {
  const c = normalizeQuestion(q);
  const rand = resolveRng(rng, c.id || c.prompt || 'prep');

  if (c.type === 'qcm' || c.type === 'multi') {
    const len = Array.isArray(c.opts) ? c.opts.length : 0;
    const indices = Array.from({ length: len }, (_, i) => i);
    c._o = shuffle(indices, rand);
  } else if (c.type === 'tf') {
    c._o = [0, 1];
  } else if (c.type === 'order') {
    const len = Array.isArray(c.items) ? c.items.length : 0;
    const indices = Array.from({ length: len }, (_, i) => i);
    c._o = shuffle(indices, rand);
  } else if (c.type === 'match') {
    const base = Array.isArray(c.choices) ? c.choices : [];
    c._c = shuffle(base, rand);
  }

  return c;
}

export const prep = prepareQuestion;

/**
 * Validate a display permutation `_o` for an array of `length` items.
 * Returns a fresh copy of `rawPerm` iff it is a bijection on `0..length-1`;
 * otherwise falls back to the identity order `[0, 1, ..., length - 1]`.
 */
export function resolveDisplayOrder(
  rawPerm: readonly number[] | null | undefined,
  length: number
): number[] {
  const len = Number.isFinite(length) ? Math.max(0, Math.trunc(length)) : 0;
  if (len === 0) return [];
  if (Array.isArray(rawPerm) && rawPerm.length === len) {
    const seen = new Set<number>();
    let valid = true;
    for (const v of rawPerm) {
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v >= len || seen.has(v)) {
        valid = false;
        break;
      }
      seen.add(v);
    }
    if (valid && seen.size === len) {
      return rawPerm.slice();
    }
  }
  return Array.from({ length: len }, (_, i) => i);
}

/**
 * Convert a student's click sequence of display-slot indices (`chosenDisplayIndices[pos] = displayIdx`)
 * into the display-indexed rank array (`ranks[displayIdx] = pos`) expected by `gradeQuestionCore`
 * for `order` questions (`parseIntIndex(ansArr[j]) === perm[j]`).
 */
export function orderClicksToRanks(
  chosenDisplayIndices: readonly number[] | null | undefined,
  itemCount: number
): (number | null)[] {
  const len = Number.isFinite(itemCount) ? Math.max(0, Math.trunc(itemCount)) : 0;
  const ranks: (number | null)[] = Array.from({ length: len }, () => null);
  if (!Array.isArray(chosenDisplayIndices) || len === 0) {
    return ranks;
  }
  const seen = new Set<number>();
  let rank = 0;
  for (const rawIdx of chosenDisplayIndices) {
    const dispIdx = parseIntIndex(rawIdx);
    if (dispIdx === null || dispIdx < 0 || dispIdx >= len) continue;
    if (seen.has(dispIdx)) continue;
    seen.add(dispIdx);
    ranks[dispIdx] = rank;
    rank += 1;
  }
  return ranks;
}

/* ================= TOLERANT NUMERIC / FRACTION / UNIT PARSER ================= */

/**
 * Parse a student's numeric or fractional answer with full support for French decimal commas,
 * Unicode minus signs, thousands spaces, prefix currencies, and compound units.
 */
export function parseNumericInput(raw: unknown): ParsedNumericInput | null {
  if (raw === null || raw === undefined) return null;

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    const val = normZero(raw);
    const isInt = Number.isInteger(val);
    return {
      value: val,
      v: val,
      p: null,
      q: null,
      isFraction: false,
      isIrreducible: false,
      isInteger: isInt,
      isDecimal: !isInt,
      isDecimalFraction: false,
      unit: '',
    };
  }

  if (typeof raw !== 'string') return null;

  const normalizedRaw = raw.replace(/[−–—]/g, '-').trim();
  if (!normalizedRaw) return null;

  if (SPLIT_EXP_PRE_RE.test(normalizedRaw) || SPLIT_EXP_POST_RE.test(normalizedRaw)) {
    return null;
  }

  // Reject mixed fractions like "1 1/2" or denominator spaces like "1/2 3" while preserving French thousands grouping ("1 000/2", "1/1 000")
  if (MIXED_FRAC_SPACE_RE.test(normalizedRaw) && !FR_THOUSANDS_FRAC_NUM_RE.test(normalizedRaw)) {
    return null;
  }
  if (FRAC_DEN_SPACE_RE.test(normalizedRaw) && !FR_THOUSANDS_FRAC_DEN_RE.test(normalizedRaw)) {
    return null;
  }

  let s = normalizedRaw.replace(/[\s\u00A0\u202F]+/g, '').replace(/,/g, '.');
  if (!s) return null;

  let prefixUnit = '';
  const curMatch = PREFIX_CURRENCY_RE.exec(s);
  if (curMatch) {
    if (curMatch[2]) {
      prefixUnit = curMatch[2];
      s = `${curMatch[1] ?? ''}${curMatch[3] ?? ''}`;
    } else {
      prefixUnit = curMatch[4] ?? '';
      s = curMatch[5] ?? '';
    }
  }

  // Branch A: Integer fraction p/q (+ optional trailing unit)
  const intFracMatch = INT_FRAC_RE.exec(s);
  if (intFracMatch) {
    const validUnit = validateTrailingUnit(intFracMatch[3] ?? '');
    if (validUnit !== null) {
      const p = normZero(Number(intFracMatch[1]));
      const q = normZero(Number(intFracMatch[2]));
      if (q === 0 || !Number.isSafeInteger(p) || !Number.isSafeInteger(q)) {
        return null;
      }
      const value = normZero(p / q);
      if (!Number.isFinite(value)) return null;
      const isIrreducible = q > 1 && gcd(Math.abs(p), Math.abs(q)) === 1;
      return {
        value,
        v: value,
        p,
        q,
        isFraction: true,
        isIrreducible,
        isInteger: false,
        isDecimal: false,
        isDecimalFraction: false,
        unit: validUnit || prefixUnit,
      };
    }
  }

  // Branch B: Decimal fraction (e.g. "1.5/3" or "3/1.5")
  const decFracMatch = DEC_FRAC_RE.exec(s);
  if (decFracMatch) {
    const numStr = decFracMatch[1] ?? decFracMatch[4] ?? '';
    const denStr = decFracMatch[2] ?? decFracMatch[5] ?? '';
    const rest = decFracMatch[3] ?? decFracMatch[6] ?? '';
    const validUnit = validateTrailingUnit(rest);
    if (validUnit !== null) {
      const num = Number(numStr);
      const den = Number(denStr);
      if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) {
        return null;
      }
      const value = normZero(num / den);
      if (!Number.isFinite(value)) return null;
      return {
        value,
        v: value,
        p: null,
        q: null,
        isFraction: false,
        isIrreducible: false,
        isInteger: false,
        isDecimal: true,
        isDecimalFraction: true,
        unit: validUnit || prefixUnit,
      };
    }
    return null;
  }

  // Branch C: Integer or decimal / scientific number (+ optional trailing unit)
  const numMatch = NUM_LITERAL_RE.exec(s);
  if (numMatch) {
    const numStr = numMatch[1] ?? '';
    const validUnit = validateTrailingUnit(numMatch[2] ?? '');
    if (validUnit === null) return null;
    const rawVal = Number(numStr);
    if (!Number.isFinite(rawVal)) return null;
    const value = normZero(rawVal);
    const hasDecimalOrExp = numStr.includes('.') || /[eE]/.test(numStr);
    return {
      value,
      v: value,
      p: null,
      q: null,
      isFraction: false,
      isIrreducible: false,
      isInteger: !hasDecimalOrExp,
      isDecimal: hasDecimalOrExp,
      isDecimalFraction: false,
      unit: validUnit || prefixUnit,
    };
  }

  return null;
}

export const parseNum = parseNumericInput;

/**
 * Parse and reduce the expected numeric/rational answer of a question
 * (supports both CanonicalQuestion `.answer`, V9 `.a`, and raw scalar values).
 */
export function parseExpectedNum(q: unknown): ParsedExpectedNum | null {
  let rawA: unknown = q;
  if (isPlainObject(q)) {
    if (Object.hasOwn(q, 'answer') && q['answer'] !== undefined) {
      rawA = q['answer'];
    } else if (Object.hasOwn(q, 'a') && q['a'] !== undefined) {
      rawA = q['a'];
    }
  }
  const parsed = parseNumericInput(rawA);
  if (!parsed) return null;

  if (parsed.isFraction && parsed.p !== null && parsed.q !== null) {
    const [ap, aq] = simplifyFrac(parsed.p, parsed.q);
    if (aq === 0) return null;
    const value = normZero(ap / aq);
    return {
      value,
      v: value,
      p: ap,
      q: aq,
      isFraction: aq > 1,
      isInteger: aq === 1,
    };
  }

  const value = parsed.value;
  if (Number.isInteger(value) && Number.isSafeInteger(value)) {
    return {
      value,
      v: value,
      p: value,
      q: 1,
      isFraction: false,
      isInteger: true,
    };
  }

  return {
    value,
    v: value,
    p: null,
    q: null,
    isFraction: false,
    isInteger: false,
  };
}

export const numA = parseExpectedNum;

/* ================= CLOZE & ESSAY RUBRIC GRADERS ================= */

/**
 * Generalized cloze grader supporting BOTH Cap 4e Record `gaps` and V9 Array `gaps`,
 * arbitrary gap counts, multi-answer arrays, normalized matching, and adult overrides.
 */
export function gradeCloze(
  q: QuestionInput | NormalizedQuestion | { gaps?: unknown; points?: number; p?: number; pts?: number },
  answersMap: unknown,
  overridesMap: unknown = null
): ClozeGradeResult {
  const qObj = isPlainObject(q) ? q : {};
  const gaps = extractClozeGapEntries(qObj['gaps']);
  const totalGaps = gaps.length;

  if (totalGaps === 0) {
    return {
      status: 'bad',
      earned: 0,
      maxPts: 0,
      correctCount: 0,
      totalGaps: 0,
      score20: 0,
      gaps: [],
      results: [],
    };
  }

  const results: ClozeGapGradeItem[] = [];
  let correctCount = 0;

  for (const g of gaps) {
    const rawAns = getSafeMapValue(answersMap, g.id);
    const userAnswer = rawAns === null || rawAns === undefined ? '' : String(rawAns);
    const normUser = normText(userAnswer);

    const autoOk = normUser !== '' && g.accepted.some((acc) => normText(acc) === normUser);
    const overrideVal = getSafeMapValue(overridesMap, g.id);
    const overridden = overrideVal === true;
    const ok = autoOk || overridden;
    if (ok) correctCount += 1;

    results.push({
      id: g.id,
      entry: g.entry,
      userAnswer,
      expected: g.accepted,
      autoOk,
      overridden,
      ok,
      earned: ok ? 1 : 0,
      maxPts: 1,
      status: ok ? 'good' : 'bad',
      explanation: g.explanation,
    });
  }

  const effectiveTotal = results.length;
  const rawMax: unknown =
    qObj['points'] !== undefined
      ? qObj['points']
      : qObj['p'] !== undefined
        ? qObj['p']
        : qObj['pts'];
  const parsedMax = Number(rawMax);
  const maxPts =
    rawMax !== null &&
    rawMax !== undefined &&
    rawMax !== '' &&
    typeof rawMax !== 'boolean' &&
    Number.isFinite(parsedMax) &&
    parsedMax > 0
      ? parsedMax
      : effectiveTotal;

  const earned =
    effectiveTotal === 0
      ? 0
      : maxPts === effectiveTotal
        ? correctCount
        : Math.round((correctCount / effectiveTotal) * maxPts * 4) / 4;

  const s20 = score20(earned, maxPts);
  const status: 'good' | 'part' | 'bad' =
    effectiveTotal > 0 && correctCount >= effectiveTotal
      ? 'good'
      : correctCount > 0
        ? 'part'
        : 'bad';

  return {
    status,
    earned,
    maxPts,
    correctCount,
    totalGaps: effectiveTotal,
    score20: s20,
    gaps: results,
    results,
  };
}

function parseCriterionScore(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim().replace(/[−–—]/g, '-').replace(/,/g, '.');
    if (trimmed === '') return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

/**
 * Generalized essay rubric scorer supporting arbitrary criterion counts and point totals.
 * Accepts `manualScores` as an array or map keyed by index, string index, or criterion label.
 */
export function computeRubricScore(
  rubric: readonly EssayRubricItem[] | undefined,
  manualScores: unknown
): RubricScoreResult {
  const list = Array.isArray(rubric) ? rubric : [];
  const criterionCount = list.length;

  const criteria: RubricCriterionResult[] = [];
  const clampedScores: number[] = [];
  const missingIndices: number[] = [];
  const tags: Record<string, [number, number]> = {};
  let earnedSum = 0;
  let maxSum = 0;

  for (let i = 0; i < criterionCount; i++) {
    const crit = isPlainObject(list[i]) ? (list[i] as unknown as Record<string, unknown>) : {};
    const label =
      typeof crit['label'] === 'string' && crit['label'] ? crit['label'] : `Critère ${i + 1}`;
    const rawMax = Number(crit['max']);
    const critMax = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 0;
    maxSum += critMax;

    let rawVal: unknown;
    if (Array.isArray(manualScores)) {
      rawVal = manualScores[i];
    } else if (isPlainObject(manualScores)) {
      rawVal = getSafeMapValue(manualScores, i);
      if (rawVal === undefined) {
        rawVal = getSafeMapValue(manualScores, label);
      }
    }

    const parsed = parseCriterionScore(rawVal);
    const missing = parsed === null;
    const clamped = missing
      ? 0
      : Math.round(Math.max(0, Math.min(critMax, parsed)) * 100) / 100;

    if (missing) {
      missingIndices.push(i);
    }

    earnedSum += clamped;
    clampedScores.push(clamped);
    criteria.push({
      index: i,
      label,
      score: missing ? null : clamped,
      clampedScore: clamped,
      max: critMax,
      detail: typeof crit['detail'] === 'string' ? crit['detail'] : '',
      missing,
    });
    if (!FORBIDDEN_KEYS.has(label)) {
      tags[label] = [clamped, critMax];
    }
  }

  const maxPts = normZero(Math.round(maxSum * 100) / 100);
  const earned = normZero(Math.round(earnedSum * 100) / 100);
  const ratio = maxPts > 0 ? earned / maxPts : 0;
  const s20 = score20(earned, maxPts);
  const complete = criterionCount > 0 && missingIndices.length === 0;

  let status: GradeStatus;
  if (!complete) {
    status = 'pending';
  } else if (maxPts <= 0) {
    status = 'bad';
  } else if (ratio >= 0.8) {
    status = 'good';
  } else if (ratio >= 0.5) {
    status = 'part';
  } else {
    status = 'bad';
  }

  return {
    status,
    earned,
    maxPts,
    score20: s20,
    ratio,
    clampedScores,
    complete,
    missingIndices,
    criterionCount,
    criteria,
    tags,
  };
}

/* ================= TARGETED DIAGNOSTIC INDEXES (FALSE FRIENDS & IRREGULARS) ================= */

interface IndexedFalseFriend {
  item: FalseFriendItem;
  wordForms: Set<string>;
  trapFrForms: Set<string>;
  realFrForms: Set<string>;
  realTrForms: Set<string>;
}

function stripLeadingParticle(s: string, lang: 'fr' | 'en' | 'es'): string {
  const trimmed = s.trim();
  if (lang === 'en') {
    return trimmed.replace(/^(?:to|a|an|the)\s+/i, '').trim();
  }
  if (lang === 'es') {
    return trimmed.replace(/^(?:el|la|los|las|un|una|unos|unas)\s+/i, '').trim();
  }
  return trimmed.replace(/^(?:l'|le\s+|la\s+|les\s+|un\s+|une\s+|des\s+|du\s+|de\s+la\s+|d')/i, '').trim();
}

function collectNormalizedForms(raw: string, lang: 'fr' | 'en' | 'es', splitAlternates: boolean): Set<string> {
  const out = new Set<string>();
  const chunks = splitAlternates ? raw.split(/[/,;]+/) : [raw];
  for (const chunk of chunks) {
    const full = normalizeText(chunk);
    if (full) out.add(full);
    const noParens = normalizeText(chunk.replace(/\([^)]*\)/g, ' '));
    if (noParens) {
      out.add(noParens);
      const stripped = stripLeadingParticle(noParens, lang);
      if (stripped) out.add(stripped);
    }
    const strippedFull = stripLeadingParticle(full, lang);
    if (strippedFull) out.add(strippedFull);
  }
  return out;
}

function buildFalseFriendIndex(items: readonly FalseFriendItem[], lang: 'en' | 'es'): IndexedFalseFriend[] {
  return items.map((item) => ({
    item,
    wordForms: collectNormalizedForms(item.word, lang, true),
    trapFrForms: collectNormalizedForms(item.falseFriendFr, 'fr', true),
    realFrForms: collectNormalizedForms(item.realMeaningFr, 'fr', true),
    realTrForms: collectNormalizedForms(item.realTranslation, lang, true),
  }));
}

const FALSE_FRIEND_INDEX: Readonly<Record<'en' | 'es', readonly IndexedFalseFriend[]>> = {
  en: buildFalseFriendIndex(VOCAB_SRS.falseFriends.en, 'en'),
  es: buildFalseFriendIndex(VOCAB_SRS.falseFriends.es, 'es'),
};

interface IrregularSlotMatch {
  verb: (typeof EN_IRREGULAR_BANK.verbs)[number];
  slot: 'base' | 'pret' | 'pp';
}

const EN_IRREGULAR_MAP = new Map<string, IrregularSlotMatch[]>();
for (const verb of EN_IRREGULAR_BANK.verbs) {
  const slots: Array<['base' | 'pret' | 'pp', string]> = [
    ['base', verb.base],
    ['pret', verb.pret],
    ['pp', verb.pp],
  ];
  for (const [slot, rawForms] of slots) {
    const variants = rawForms
      .split('/')
      .map((s) => normalizeText(s))
      .filter(Boolean);
    for (const form of variants) {
      let arr = EN_IRREGULAR_MAP.get(form);
      if (!arr) {
        arr = [];
        EN_IRREGULAR_MAP.set(form, arr);
      }
      arr.push({ verb, slot });
    }
  }
}

/* ================= MISCONCEPTION DETECTORS (1 GRAMMAR + 7 ALGORITHMIC) ================= */

function lookupTypicalError(
  n: NormalizedQuestion,
  userAns: unknown,
  status: GradeStatus
): string | null {
  const errorsMap = n.typicalErrors;
  if (!errorsMap) return null;

  const candidates: string[] = [];
  if (n.type === 'qcm') {
    const opts = Array.isArray(n.opts) ? n.opts : [];
    const uIdx = parseIntIndex(userAns);
    if (uIdx !== null && uIdx < opts.length) {
      const optStr = opts[uIdx];
      if (optStr !== undefined) candidates.push(optStr);
      candidates.push(String(uIdx));
    } else if (typeof userAns === 'string' && userAns.trim()) {
      candidates.push(userAns.trim());
    }
  } else if (n.type === 'tf') {
    const uIdx = parseTfIndex(userAns);
    if (uIdx === 0) {
      candidates.push('Vrai', 'true', '0');
    } else if (uIdx === 1) {
      candidates.push('Faux', 'false', '1');
    } else if (typeof userAns === 'string' && userAns.trim()) {
      candidates.push(userAns.trim());
    }
  } else if (userAns !== null && userAns !== undefined && typeof userAns !== 'object') {
    const trimmed = String(userAns).trim();
    if (trimmed) candidates.push(trimmed);
  }

  if (candidates.length === 0) return null;

  // Tier 1: exact own-property match
  for (const cand of candidates) {
    if (!FORBIDDEN_KEYS.has(cand) && Object.hasOwn(errorsMap, cand) && errorsMap[cand]) {
      return errorsMap[cand]!;
    }
  }

  // Tier 2: accent-preserving nrm() match
  for (const cand of candidates) {
    const candNrm = nrm(cand);
    if (!candNrm) continue;
    for (const [k, msg] of Object.entries(errorsMap)) {
      if (FORBIDDEN_KEYS.has(k) || !msg) continue;
      if (nrm(k) === candNrm) return msg;
    }
  }

  // Tier 3: accent-stripped normalizeText() match (ONLY on 'bad' to prevent false match on accent-only 'part')
  if (status === 'bad') {
    for (const cand of candidates) {
      const candNorm = normalizeText(cand);
      if (!candNorm) continue;
      for (const [k, msg] of Object.entries(errorsMap)) {
        if (FORBIDDEN_KEYS.has(k) || !msg) continue;
        if (normalizeText(k) === candNorm) return msg;
      }
    }
  }

  return null;
}

/**
 * Look up an immediate French pedagogical explanation for a student's typical grammar mistake.
 * Falls back to the exercise explanation or rule trap when no specific typicalError matches.
 */
export function explainGrammarError(
  exercise: QuestionInput | NormalizedQuestion,
  userAnswer: unknown
): string {
  if (!isPlainObject(exercise)) return '';
  const n = normalizeQuestion(exercise);
  const direct = lookupTypicalError(n, userAnswer, 'bad');
  if (direct) return direct;
  return n.explanation || n.trap || '';
}

interface NumericPairContext {
  expected: ParsedExpectedNum;
  user: ParsedNumericInput;
  expectedDisplay: string;
  expectedUnit: string;
  sameUnit: boolean;
}

function extractNumericComparison(
  n: NormalizedQuestion,
  userAns: unknown
): NumericPairContext | null {
  if (n.type === 'num') {
    const A = parseExpectedNum(n);
    const v = parseNumericInput(userAns);
    if (!A || !v) return null;
    const unitSuffix = n.unit ? ` ${n.unit}` : '';
    const expectedDisplay =
      (A.q !== null && A.q > 1 && A.p !== null ? fracStr(A.p, A.q) : fmtNum(A.value, 4)) +
      unitSuffix;
    return {
      expected: A,
      user: v,
      expectedDisplay,
      expectedUnit: n.unit || '',
      sameUnit: !v.unit || !n.unit || v.unit === n.unit,
    };
  }

  if (n.type === 'qcm') {
    const opts = Array.isArray(n.opts) ? n.opts : [];
    const expIdx = parseIntIndex(n.answer);
    const uIdx = parseIntIndex(userAns);
    if (expIdx === null || uIdx === null || expIdx >= opts.length || uIdx >= opts.length) {
      return null;
    }
    const expRaw = stripHtml(opts[expIdx] ?? '');
    const usrRaw = stripHtml(opts[uIdx] ?? '');
    const expParsed = parseNumericInput(expRaw);
    const usrParsed = parseNumericInput(usrRaw);
    if (!expParsed || !usrParsed) return null;
    const expected = parseExpectedNum(expRaw);
    if (!expected) return null;
    return {
      expected,
      user: usrParsed,
      expectedDisplay: expRaw,
      expectedUnit: expParsed.unit,
      sameUnit: expParsed.unit === usrParsed.unit,
    };
  }

  return null;
}

function detectUnsimplifiedFraction(
  n: NormalizedQuestion,
  pair: NumericPairContext | null,
  status: GradeStatus
): MisconceptionDiagnostic | null {
  if (!pair) return null;
  const { expected: A, user: v, expectedDisplay, sameUnit } = pair;
  if (!sameUnit || !v.isFraction || v.p === null || v.q === null || A.p === null || A.q === null) {
    return null;
  }
  const shouldCheck =
    (n.type === 'num' && status === 'part' && n.irreducible) ||
    (n.type === 'qcm' && status === 'bad');
  if (!shouldCheck) return null;

  if (BigInt(v.p) * BigInt(A.q) !== BigInt(A.p) * BigInt(v.q)) {
    return null;
  }
  if (v.isIrreducible && A.q > 1) {
    return null;
  }

  let message: string;
  if (A.q === 1) {
    message = `Ta fraction vaut bien ${fmtNum(A.p, 0)}, mais il faut la simplifier jusqu’à l’entier ${fmtNum(A.p, 0)}.`;
  } else if (v.q < 0) {
    message = `Ta fraction a la bonne valeur, mais place le signe moins devant la fraction (dénominateur positif) : ${expectedDisplay}.`;
  } else {
    const g = gcd(Math.abs(v.p), Math.abs(v.q));
    message = `Ta fraction est juste en valeur, mais non simplifiée : divise le numérateur et le dénominateur par ${g} pour obtenir ${expectedDisplay}.`;
  }

  return {
    code: 'unsimplified_fraction',
    message,
    source: 'detector',
  };
}

function detectSignError(
  n: NormalizedQuestion,
  pair: NumericPairContext | null,
  status: GradeStatus
): MisconceptionDiagnostic | null {
  if (status !== 'bad' || !pair || !pair.sameUnit) return null;
  const { expected: A, user: v, expectedDisplay } = pair;
  if (A.value === 0 || v.value === 0) return null;
  const oppositeSigns = (A.value > 0 && v.value < 0) || (A.value < 0 && v.value > 0);
  if (!oppositeSigns) return null;

  let equalMag = false;
  if (
    n.irreducible &&
    v.isFraction &&
    v.p !== null &&
    v.q !== null &&
    A.p !== null &&
    A.q !== null
  ) {
    equalMag = BigInt(v.p) * BigInt(A.q) === -BigInt(A.p) * BigInt(v.q);
  } else {
    const tol = resolveTolerance(n.tolerance, A.value);
    equalMag = Math.abs(v.value + A.value) <= tol;
  }

  if (!equalMag) return null;
  return {
    code: 'sign_error',
    message: `Erreur de signe : la valeur absolue est juste, mais le signe est opposé (${expectedDisplay} attendu). Vérifie la règle des signes.`,
    source: 'detector',
  };
}

function isPythagorasContext(n: NormalizedQuestion): boolean {
  const nid = n.notionId ?? '';
  if (
    nid.startsWith('m.4.cos') ||
    nid.startsWith('m.4.trigo') ||
    n.gen === 'trigo_calc' ||
    n.gen === 'angle_tri' ||
    n.unit.trim() === '°' ||
    /angle/i.test(nid)
  ) {
    return false;
  }
  const promptPlain = stripHtml(n.prompt);
  const expPlain = stripHtml(n.explanation);
  const combined = `${promptPlain} ${expPlain}`;
  if (/\b(cos|sin|tan)\b/i.test(expPlain) && !/pythagore/i.test(combined)) {
    return false;
  }
  if (nid === 'm.4.pyth_sqrt') {
    return promptPlain.includes('√') || /racine\s+carr/i.test(promptPlain);
  }
  if (nid === 'm.4.pyth_hyp' || nid === 'm.4.pyth_side' || nid === 'm.4.pyth_rec') {
    return true;
  }
  if (n.gen === 'pyth_hyp' || n.gen === 'pyth_side') {
    return true;
  }
  if (isPlainObject(n.fig)) {
    const figNode = n.fig as unknown as SvgAstNode;
    if (
      figNode.$fig === 'TRI' &&
      Array.isArray(figNode.args) &&
      isPlainObject(figNode.args[0]) &&
      Array.isArray(figNode.args[0]['s']) &&
      (figNode.args[0]['s'] as unknown[]).some(
        (side) => typeof side === 'string' && side.trim() !== ''
      )
    ) {
      return true;
    }
    if (
      figNode.$fig === 'GEOM_PLANE' &&
      Array.isArray(figNode.args) &&
      isPlainObject(figNode.args[0]) &&
      figNode.args[0]['type'] === 'pythagore'
    ) {
      return true;
    }
  }
  if (n.chapterId === 'm_pyth') {
    return true;
  }
  return (
    /pythagore|hypot[ée]nuse/i.test(combined) &&
    (combined.includes('√') || combined.includes('²'))
  );
}

function detectPythagorasMissingSqrt(
  n: NormalizedQuestion,
  pair: NumericPairContext | null,
  status: GradeStatus
): MisconceptionDiagnostic | null {
  if (status !== 'bad' || !pair || !pair.sameUnit) return null;
  if (!isPythagorasContext(n)) return null;
  const { expected: A, user: v, expectedDisplay } = pair;
  if (A.value <= 1 || v.value <= A.value) return null;
  const tol = Math.max(resolveTolerance(n.tolerance, A.value), 1e-6);
  if (Math.abs(Math.sqrt(v.value) - A.value) > tol) return null;

  return {
    code: 'pythagoras_missing_sqrt',
    message: `Tu as oublié de prendre la racine carrée à la dernière étape : ${fmtNum(v.value, 2)} est la longueur au carré (L²), donc L = √${fmtNum(v.value, 2)} ≈ ${expectedDisplay}.`,
    source: 'detector',
  };
}

function parseSideValue(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  if (raw.includes('?')) return null;
  const m = /(\d+(?:[.,]\d+)?)/.exec(raw);
  if (!m || !m[1]) return null;
  const val = Number(m[1].replace(',', '.'));
  return Number.isFinite(val) && val > 0 ? val : null;
}

function sidesMatchExpected(s1: number, s2: number, expectedVal: number, tol: number): boolean {
  if (s1 <= 0 || s2 <= 0 || s1 === s2) return false;
  const big = Math.max(s1, s2);
  const small = Math.min(s1, s2);
  const sumRoot = Math.sqrt(big * big + small * small);
  const diffRoot = Math.sqrt(big * big - small * small);
  return Math.abs(sumRoot - expectedVal) <= tol || Math.abs(diffRoot - expectedVal) <= tol;
}

function extractPythagorasSides(
  n: NormalizedQuestion,
  expectedVal: number,
  tol: number
): [number, number] | null {
  // 1. Structured fig AST (TRI or GEOM_PLANE pythagore)
  if (isPlainObject(n.fig)) {
    const figNode = n.fig as unknown as SvgAstNode;
    const arg0 = Array.isArray(figNode.args) && isPlainObject(figNode.args[0]) ? figNode.args[0] : null;
    if (figNode.$fig === 'TRI' && arg0 && Array.isArray(arg0['s'])) {
      const nums = arg0['s']
        .map((entry) => parseSideValue(entry))
        .filter((v): v is number => v !== null);
      if (nums.length === 2 && sidesMatchExpected(nums[0]!, nums[1]!, expectedVal, tol)) {
        return [nums[0]!, nums[1]!];
      }
    }
    if (figNode.$fig === 'GEOM_PLANE' && arg0 && arg0['type'] === 'pythagore') {
      const nums = [arg0['ab'], arg0['bc'], arg0['ac']]
        .map((entry) => parseSideValue(entry))
        .filter((v): v is number => v !== null);
      if (nums.length === 2 && sidesMatchExpected(nums[0]!, nums[1]!, expectedVal, tol)) {
        return [nums[0]!, nums[1]!];
      }
    }
  }

  // 2. Explanation squared terms `a² ± b²` or `c² = ... + a²`
  const expPlain = stripHtml(n.explanation);
  const sqNums: number[] = [];
  for (const m of expPlain.matchAll(/(\d+(?:[.,]\d+)?)²/g)) {
    if (!m[1]) continue;
    const val = Number(m[1].replace(',', '.'));
    if (Number.isFinite(val) && val > 0 && !sqNums.includes(val)) {
      sqNums.push(val);
    }
  }
  for (let i = 0; i < sqNums.length; i++) {
    for (let j = i + 1; j < sqNums.length; j++) {
      if (sidesMatchExpected(sqNums[i]!, sqNums[j]!, expectedVal, tol)) {
        return [sqNums[i]!, sqNums[j]!];
      }
    }
  }

  // 3. Prompt lengths (excluding rounding clauses)
  const promptNoRound = stripHtml(n.prompt).replace(
    /arrond[ie]?\s+à\s+\d+(?:[.,]\d+)?\s*(?:cm|m|km|mm|dm)?/gi,
    ' '
  );
  const promptLens: number[] = [];
  for (const m of promptNoRound.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:cm|m|km|mm|dm)\b/gi)) {
    if (!m[1]) continue;
    const val = Number(m[1].replace(',', '.'));
    if (Number.isFinite(val) && val > 0) {
      promptLens.push(val);
    }
  }
  if (
    promptLens.length === 2 &&
    sidesMatchExpected(promptLens[0]!, promptLens[1]!, expectedVal, tol)
  ) {
    return [promptLens[0]!, promptLens[1]!];
  }

  // 4. Explanation pre-squared sum `846,81 = 466,56 + IN²`
  const preSqMatch = /(\d+(?:[.,]\d+)?)\s*=\s*(\d+(?:[.,]\d+)?)\s*\+/.exec(expPlain);
  if (preSqMatch && preSqMatch[1] && preSqMatch[2]) {
    const sq1 = Number(preSqMatch[1].replace(',', '.'));
    const sq2 = Number(preSqMatch[2].replace(',', '.'));
    if (Number.isFinite(sq1) && Number.isFinite(sq2) && sq1 > 0 && sq2 > 0) {
      const r1 = Math.sqrt(sq1);
      const r2 = Math.sqrt(sq2);
      if (sidesMatchExpected(r1, r2, expectedVal, tol)) {
        return [r1, r2];
      }
    }
  }

  return null;
}

function detectPythagorasHypLegSwap(
  n: NormalizedQuestion,
  pair: NumericPairContext | null,
  status: GradeStatus
): MisconceptionDiagnostic | null {
  if (status !== 'bad' || !pair || !pair.sameUnit) return null;
  if (!isPythagorasContext(n) || n.notionId === 'm.4.pyth_sqrt') return null;

  const { expected: A, user: v } = pair;
  if (A.value <= 0 || v.value <= 0) return null;
  const tol = Math.max(resolveTolerance(n.tolerance, A.value), 0.06);
  const sides = extractPythagorasSides(n, A.value, tol);
  if (!sides) return null;

  const big = Math.max(sides[0], sides[1]);
  const small = Math.min(sides[0], sides[1]);
  const sumSq = big * big + small * small;
  const diffSq = big * big - small * small;

  if (Math.abs(Math.sqrt(sumSq) - A.value) <= tol) {
    // Verified HYPOTENUSE question — check if student subtracted instead
    if (diffSq > 0) {
      const wrongLeg = Math.sqrt(diffSq);
      if (
        Math.abs(v.value - wrongLeg) <= tol ||
        (v.value > wrongLeg && Math.abs(Math.sqrt(v.value) - wrongLeg) <= tol)
      ) {
        return {
          code: 'pythagoras_hyp_leg_swap',
          message: `Tu as soustrait les carrés au lieu de les additionner : ici tu cherches l’hypoténuse (le plus grand côté, opposé à l’angle droit), donc on ADDITIONNE les carrés (${fmtNum(big, 2)}² + ${fmtNum(small, 2)}²).`,
          source: 'detector',
        };
      }
    }
  } else if (diffSq > 0 && Math.abs(Math.sqrt(diffSq) - A.value) <= tol) {
    // Verified LEG question — check if student added instead
    const wrongHyp = Math.sqrt(sumSq);
    if (
      Math.abs(v.value - wrongHyp) <= tol ||
      (v.value > wrongHyp && Math.abs(Math.sqrt(v.value) - wrongHyp) <= tol)
    ) {
      return {
        code: 'pythagoras_hyp_leg_swap',
        message: `Tu as additionné les carrés comme si tu cherchais l’hypoténuse ! Ici l’hypoténuse (${fmtNum(big, 2)}) est déjà connue : pour trouver un côté de l’angle droit, on SOUSTRAIT (${fmtNum(big, 2)}² − ${fmtNum(small, 2)}²).`,
        source: 'detector',
      };
    }
  }

  return null;
}

interface SiUnitSpec {
  readonly dim: string;
  readonly exp: number;
}

const SI_UNIT_DIM_EXP: ReadonlyMap<string, SiUnitSpec> = new Map<string, SiUnitSpec>([
  // Length (base m)
  ['µm', { dim: 'len', exp: -6 }],
  ['μm', { dim: 'len', exp: -6 }],
  ['mm', { dim: 'len', exp: -3 }],
  ['cm', { dim: 'len', exp: -2 }],
  ['dm', { dim: 'len', exp: -1 }],
  ['m', { dim: 'len', exp: 0 }],
  ['dam', { dim: 'len', exp: 1 }],
  ['hm', { dim: 'len', exp: 2 }],
  ['km', { dim: 'len', exp: 3 }],
  // Current (base A)
  ['µA', { dim: 'curr', exp: -6 }],
  ['μA', { dim: 'curr', exp: -6 }],
  ['mA', { dim: 'curr', exp: -3 }],
  ['A', { dim: 'curr', exp: 0 }],
  ['kA', { dim: 'curr', exp: 3 }],
  // Voltage (base V)
  ['µV', { dim: 'volt', exp: -6 }],
  ['μV', { dim: 'volt', exp: -6 }],
  ['mV', { dim: 'volt', exp: -3 }],
  ['V', { dim: 'volt', exp: 0 }],
  ['kV', { dim: 'volt', exp: 3 }],
  ['MV', { dim: 'volt', exp: 6 }],
  // Resistance (base Ω)
  ['mΩ', { dim: 'res', exp: -3 }],
  ['Ω', { dim: 'res', exp: 0 }],
  ['kΩ', { dim: 'res', exp: 3 }],
  ['MΩ', { dim: 'res', exp: 6 }],
  // Mass (base g)
  ['µg', { dim: 'mass', exp: -6 }],
  ['μg', { dim: 'mass', exp: -6 }],
  ['mg', { dim: 'mass', exp: -3 }],
  ['cg', { dim: 'mass', exp: -2 }],
  ['dg', { dim: 'mass', exp: -1 }],
  ['g', { dim: 'mass', exp: 0 }],
  ['dag', { dim: 'mass', exp: 1 }],
  ['hg', { dim: 'mass', exp: 2 }],
  ['kg', { dim: 'mass', exp: 3 }],
  ['t', { dim: 'mass', exp: 6 }],
  // Volume (base L = dm³)
  ['mL', { dim: 'vol', exp: -3 }],
  ['cm³', { dim: 'vol', exp: -3 }],
  ['cL', { dim: 'vol', exp: -2 }],
  ['dL', { dim: 'vol', exp: -1 }],
  ['L', { dim: 'vol', exp: 0 }],
  ['dm³', { dim: 'vol', exp: 0 }],
  ['daL', { dim: 'vol', exp: 1 }],
  ['hL', { dim: 'vol', exp: 2 }],
  ['m³', { dim: 'vol', exp: 3 }],
  // Area (base m²)
  ['mm²', { dim: 'area', exp: -6 }],
  ['cm²', { dim: 'area', exp: -4 }],
  ['dm²', { dim: 'area', exp: -2 }],
  ['m²', { dim: 'area', exp: 0 }],
  ['dam²', { dim: 'area', exp: 2 }],
  ['hm²', { dim: 'area', exp: 4 }],
  ['km²', { dim: 'area', exp: 6 }],
  // Power (base W)
  ['mW', { dim: 'pow', exp: -3 }],
  ['W', { dim: 'pow', exp: 0 }],
  ['kW', { dim: 'pow', exp: 3 }],
  ['MW', { dim: 'pow', exp: 6 }],
  // Sub-second time (base s)
  ['µs', { dim: 'time_s', exp: -6 }],
  ['μs', { dim: 'time_s', exp: -6 }],
  ['ms', { dim: 'time_s', exp: -3 }],
  ['s', { dim: 'time_s', exp: 0 }],
  // Energy (base J)
  ['mJ', { dim: 'energy', exp: -3 }],
  ['J', { dim: 'energy', exp: 0 }],
  ['kJ', { dim: 'energy', exp: 3 }],
  ['MJ', { dim: 'energy', exp: 6 }],
  // Pressure (base Pa)
  ['Pa', { dim: 'press', exp: 0 }],
  ['hPa', { dim: 'press', exp: 2 }],
  ['kPa', { dim: 'press', exp: 3 }],
  ['MPa', { dim: 'press', exp: 6 }],
  // Frequency (base Hz)
  ['Hz', { dim: 'freq', exp: 0 }],
  ['kHz', { dim: 'freq', exp: 3 }],
  ['MHz', { dim: 'freq', exp: 6 }],
  ['GHz', { dim: 'freq', exp: 9 }],
  // Force (base N)
  ['mN', { dim: 'force', exp: -3 }],
  ['N', { dim: 'force', exp: 0 }],
  ['kN', { dim: 'force', exp: 3 }],
  // Data (decimal SI bytes, base o)
  ['o', { dim: 'data', exp: 0 }],
  ['ko', { dim: 'data', exp: 3 }],
  ['Mo', { dim: 'data', exp: 6 }],
  ['Go', { dim: 'data', exp: 9 }],
  ['To', { dim: 'data', exp: 12 }],
]);

const SI_UNIT_CASE_ALIASES: ReadonlyMap<string, string> = new Map<string, string>([
  // Length
  ['mm', 'mm'],
  ['cm', 'cm'],
  ['dm', 'dm'],
  ['dam', 'dam'],
  ['hm', 'hm'],
  ['km', 'km'],
  // Current / Voltage / Power / Energy / Force / Frequency / Pressure
  ['ma', 'mA'],
  ['ka', 'kA'],
  ['a', 'A'],
  ['mv', 'mV'],
  ['kv', 'kV'],
  ['v', 'V'],
  ['mw', 'mW'],
  ['kw', 'kW'],
  ['w', 'W'],
  ['mj', 'mJ'],
  ['kj', 'kJ'],
  ['j', 'J'],
  ['mn', 'mN'],
  ['kn', 'kN'],
  ['n', 'N'],
  ['hz', 'Hz'],
  ['khz', 'kHz'],
  ['mhz', 'MHz'],
  ['ghz', 'GHz'],
  ['pa', 'Pa'],
  ['hpa', 'hPa'],
  ['kpa', 'kPa'],
  ['mpa', 'MPa'],
  // Mass
  ['mg', 'mg'],
  ['cg', 'cg'],
  ['dg', 'dg'],
  ['dag', 'dag'],
  ['hg', 'hg'],
  ['kg', 'kg'],
  // Volume & Area
  ['ml', 'mL'],
  ['cl', 'cL'],
  ['dl', 'dL'],
  ['l', 'L'],
  ['dal', 'daL'],
  ['hl', 'hL'],
  ['cm3', 'cm³'],
  ['cm^3', 'cm³'],
  ['dm3', 'dm³'],
  ['dm^3', 'dm³'],
  ['m3', 'm³'],
  ['m^3', 'm³'],
  ['mm2', 'mm²'],
  ['mm^2', 'mm²'],
  ['cm2', 'cm²'],
  ['cm^2', 'cm²'],
  ['dm2', 'dm²'],
  ['dm^2', 'dm²'],
  ['m2', 'm²'],
  ['m^2', 'm²'],
  ['km2', 'km²'],
  ['km^2', 'km²'],
  // Sub-second time
  ['ms', 'ms'],
  // Compound speed & density
  ['m/s', 'm/s'],
  ['km/h', 'km/h'],
  ['g/cm³', 'g/cm³'],
  ['g/cm3', 'g/cm³'],
  ['g/cm^3', 'g/cm³'],
  ['kg/m³', 'kg/m³'],
  ['kg/m3', 'kg/m³'],
  ['kg/m^3', 'kg/m³'],
]);

const COMPOUND_SI_UNIT_DIM: ReadonlyMap<string, string> = new Map<string, string>([
  ['m/s', 'speed'],
  ['km/h', 'speed'],
  ['g/cm³', 'density'],
  ['kg/m³', 'density'],
]);

function canonicalizeSiUnit(rawUnit: string): string {
  const trimmed = rawUnit.trim();
  if (!trimmed) return '';
  if (SI_UNIT_DIM_EXP.has(trimmed) || COMPOUND_SI_UNIT_DIM.has(trimmed)) {
    return trimmed;
  }
  return SI_UNIT_CASE_ALIASES.get(trimmed.toLowerCase()) ?? trimmed;
}

function getSiUnitConversionExp(fromUnit: string, toUnit: string): number | null {
  const a = SI_UNIT_DIM_EXP.get(canonicalizeSiUnit(fromUnit));
  const b = SI_UNIT_DIM_EXP.get(canonicalizeSiUnit(toUnit));
  if (!a || !b || a.dim !== b.dim) return null;
  return a.exp - b.exp;
}

function areIncompatibleRecognizedSiUnits(canonUser: string, canonExpected: string): boolean {
  if (!canonUser || !canonExpected || canonUser === canonExpected) return false;
  const userSpec = SI_UNIT_DIM_EXP.get(canonUser);
  const expSpec = SI_UNIT_DIM_EXP.get(canonExpected);
  if (userSpec && expSpec) {
    return userSpec.dim !== expSpec.dim || userSpec.exp !== expSpec.exp;
  }
  const userDim = userSpec?.dim ?? COMPOUND_SI_UNIT_DIM.get(canonUser);
  const expDim = expSpec?.dim ?? COMPOUND_SI_UNIT_DIM.get(canonExpected);
  // Both units are recognized SI / compound SI units (either different dimensions or incompatible compound scales like m/s vs km/h, g/cm³ vs kg/m³)
  return Boolean(userDim && expDim);
}

const METRIC_SI_UNITS = new Set<string>([
  ...SI_UNIT_DIM_EXP.keys(),
  ...COMPOUND_SI_UNIT_DIM.keys(),
]);

const NON_SI_DECIMAL_UNITS = new Set([
  '°c',
  '°f',
  '°',
  '%',
  '€',
  '$',
  '£',
  'ans',
  'an',
  'h',
  'min',
  'pas',
  'milliards',
  'millions',
  '€/kg',
  'ph',
]);

function isNonSiUnit(u: string): boolean {
  return NON_SI_DECIMAL_UNITS.has(u.trim().toLowerCase());
}

const PROMPT_SI_SYMBOL_RE =
  /(?:^|[\s(,;:\d])(?:µm|μm|mm|cm|dm|dam|hm|km|µA|μA|mA|kA|µV|μV|mV|kV|MV|kΩ|MΩ|mg|kg|mL|cL|dL|mW|kW|MW|ms|kJ|MJ|hPa|kPa|kHz|MHz|GHz|ko|Mo|Go|To|cm³|dm³|m³|cm²|m²|m\/s|km\/h|g\/cm³|kg\/m³)(?=$|[\s),.;:?!])|(?:^|[\s(,;:])[Ee]n\s+(?:A|V|W|J|N|L|g|m|s|Ω|Hz|Pa)(?=$|[\s),.;:?!])/;

const PROMPT_SI_WORD_RE =
  /\b(?:amp[èe]res?|volts?|ohms?|watts?|joules?|newtons?|litres?|grammes?|m[èe]tres?|hertz|pascals?)\b/i;

const POWER10_EXPONENTS = new Set([-6, -3, -2, -1, 1, 2, 3, 6]);

function isPhysicsUnitContext(
  n: NormalizedQuestion,
  expectedUnit: string,
  userUnit = ''
): boolean {
  const nid = n.notionId ?? '';
  if (
    nid.startsWith('m.4.pow') ||
    n.gen === 'pow_calc' ||
    n.gen === 'pow_rules' ||
    n.gen === 'sci' ||
    n.chapterId === 'm_pow'
  ) {
    return false;
  }

  const promptPlain = stripHtml(n.prompt);
  // Exclude multimeter calibre selection QCMs (range choice, not unit conversion)
  if (n.type === 'qcm' && /\bcalibres?\b/i.test(promptPlain)) {
    return false;
  }

  const targetUnit = (n.unit || expectedUnit || '').trim();
  // Explicitly reject non-SI/non-decimal units and pH questions BEFORE subjectId === 'phys' fallback
  if (targetUnit && isNonSiUnit(targetUnit)) {
    return false;
  }
  if (!targetUnit && /\bpH\b/.test(promptPlain)) {
    return false;
  }

  if (n.subjectId === 'phys' || nid.startsWith('p.') || n.gen?.startsWith('ph_')) {
    if (targetUnit) {
      return METRIC_SI_UNITS.has(targetUnit);
    }
    return (
      Boolean(userUnit && METRIC_SI_UNITS.has(userUnit.trim())) ||
      PROMPT_SI_SYMBOL_RE.test(promptPlain) ||
      PROMPT_SI_WORD_RE.test(promptPlain)
    );
  }
  if (n.tag === 'Unités') return true;
  return Boolean(targetUnit && METRIC_SI_UNITS.has(targetUnit));
}

function detectPhysicsUnitPower10(
  n: NormalizedQuestion,
  pair: NumericPairContext | null,
  status: GradeStatus
): MisconceptionDiagnostic | null {
  if (status !== 'bad' || !pair) return null;
  const { expected: A, user: v } = pair;
  if (!isPhysicsUnitContext(n, pair.expectedUnit, v.unit)) return null;
  if (A.value === 0 || v.value === 0) return null;
  if (A.value * v.value <= 0) return null; // opposite signs handled by sign_error

  const targetUnit = (n.unit || pair.expectedUnit || '').trim();
  const userUnit = (v.unit || '').trim();

  if (userUnit && targetUnit && userUnit !== targetUnit) {
    const convExp = getSiUnitConversionExp(userUnit, targetUnit);
    if (convExp === null) {
      return null;
    }
    const convertedVal = v.value * Math.pow(10, convExp);
    const relDiff = Math.abs(convertedVal - A.value) / Math.max(Math.abs(A.value), 1e-12);
    if (relDiff <= 1e-4) {
      return {
        code: 'physics_unit_power10',
        message: `Tu as répondu en ${userUnit} au lieu de ${targetUnit} : pense à convertir (facteur 10^${Math.abs(convExp)}).`,
        source: 'detector',
      };
    }
    const physRatio = convertedVal / A.value;
    const pk = Math.round(Math.log10(physRatio));
    if (!POWER10_EXPONENTS.has(pk)) return null;
    const physPow = Math.pow(10, pk);
    if (Math.abs(physRatio - physPow) / physPow > 1e-4) return null;
    const factorLabel = fmtNum(Math.pow(10, Math.abs(pk)), 0);
    const userValLabel = fmtNum(v.value, 4);
    const message =
      pk > 0
        ? `Erreur de conversion d’unité / puissance de 10 : ta réponse (${userValLabel} ${userUnit}) est ${factorLabel} fois trop grande (×${factorLabel}). Vérifie la conversion en ${targetUnit}.`
        : `Erreur de conversion d’unité / puissance de 10 : ta réponse (${userValLabel} ${userUnit}) est ${factorLabel} fois trop petite (÷${factorLabel}). Vérifie la conversion en ${targetUnit}.`;
    return {
      code: 'physics_unit_power10',
      message,
      source: 'detector',
    };
  }

  const ratio = v.value / A.value;
  const k = Math.round(Math.log10(ratio));
  if (!POWER10_EXPONENTS.has(k)) return null;
  const pow = Math.pow(10, k);
  if (Math.abs(ratio - pow) / pow > 1e-4) return null;

  const factorLabel = fmtNum(Math.pow(10, Math.abs(k)), 0);
  const unitHint = targetUnit ? ` en ${targetUnit}` : '';
  const message =
    k > 0
      ? `Erreur de conversion d’unité / puissance de 10 : ta réponse est ${factorLabel} fois trop grande (×${factorLabel}). Vérifie la conversion${unitHint}.`
      : `Erreur de conversion d’unité / puissance de 10 : ta réponse est ${factorLabel} fois trop petite (÷${factorLabel}). Vérifie la conversion${unitHint}.`;

  return {
    code: 'physics_unit_power10',
    message,
    source: 'detector',
  };
}

function inferQuestionLang(n: NormalizedQuestion): LanguageCode | null {
  if (n.lang === 'fr' || n.lang === 'en' || n.lang === 'es') return n.lang;
  if (n.subjectId === 'fr' || n.subjectId === 'en' || n.subjectId === 'es') return n.subjectId;
  const nid = n.notionId ?? '';
  if (nid.startsWith('en.') || nid.startsWith('a.')) return 'en';
  if (nid.startsWith('es.') || nid.startsWith('e.')) return 'es';
  if (nid.startsWith('fr.') || nid.startsWith('f.')) return 'fr';
  const gen = n.gen ?? '';
  if (gen.startsWith('en') || gen === 'enirr' || gen === 'enirr_ctx') return 'en';
  if (gen.startsWith('es')) return 'es';
  if (gen.startsWith('fr')) return 'fr';
  const ch = n.chapterId ?? '';
  if (/^a(?:_|4_)/.test(ch)) return 'en';
  if (/^e(?:_|4_)/.test(ch)) return 'es';
  if (/^f(?:_|4_)/.test(ch)) return 'fr';
  return null;
}

function extractTextAnswerPair(
  n: NormalizedQuestion,
  userAns: unknown
): { expectedStr: string; expectedList: string[]; userStr: string } | null {
  if (n.type === 'qcm') {
    const opts = Array.isArray(n.opts) ? n.opts : [];
    const expIdx = parseIntIndex(n.answer);
    const uIdx = parseIntIndex(userAns);
    if (expIdx === null || uIdx === null || expIdx >= opts.length || uIdx >= opts.length) {
      return null;
    }
    const exp = stripHtml(opts[expIdx] ?? '').trim();
    const usr = stripHtml(opts[uIdx] ?? '').trim();
    if (!exp || !usr) return null;
    return { expectedStr: exp, expectedList: [exp], userStr: usr };
  }
  if (n.type === 'text') {
    const list = Array.isArray(n.answer)
      ? n.answer.map((v) => stripHtml(String(v ?? '')).trim()).filter(Boolean)
      : n.answer !== null && n.answer !== undefined
        ? [stripHtml(String(n.answer)).trim()].filter(Boolean)
        : [];
    const usr =
      userAns !== null && userAns !== undefined && typeof userAns !== 'object'
        ? stripHtml(String(userAns)).trim()
        : '';
    if (list.length === 0 || !usr) return null;
    return { expectedStr: list[0]!, expectedList: list, userStr: usr };
  }
  return null;
}

function setsIntersect(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  for (const val of a) {
    if (b.has(val)) return true;
  }
  return false;
}

function hasWholeWordInNormText(
  paddedHaystack: string,
  paddedSplitHaystack: string,
  needle: string
): boolean {
  const cleanNeedle = needle.replace(/[^a-z0-9']+/g, ' ').trim();
  if (!cleanNeedle || cleanNeedle.length < 2) return false;
  if (paddedHaystack.includes(` ${cleanNeedle} `)) return true;
  const splitNeedle = cleanNeedle.replace(/'/g, ' ').replace(/\s+/g, ' ').trim();
  if (!splitNeedle || splitNeedle.length < 2) return false;
  return paddedSplitHaystack.includes(` ${splitNeedle} `);
}

function detectLangFalseFriend(
  n: NormalizedQuestion,
  userAns: unknown,
  status: GradeStatus
): MisconceptionDiagnostic | null {
  if (status !== 'bad' && status !== 'part') return null;
  if (n.type !== 'qcm' && n.type !== 'text') return null;
  const lang = inferQuestionLang(n);
  if (lang !== 'en' && lang !== 'es') return null;

  const pair = extractTextAnswerPair(n, userAns);
  if (!pair) return null;

  const userForms = collectNormalizedForms(pair.userStr, lang, false);
  const userFrForms = collectNormalizedForms(pair.userStr, 'fr', false);
  const allUserForms = new Set<string>([...userForms, ...userFrForms]);

  const expectedForms = new Set<string>();
  for (const exp of pair.expectedList) {
    for (const f of collectNormalizedForms(exp, lang, false)) expectedForms.add(f);
    for (const f of collectNormalizedForms(exp, 'fr', false)) expectedForms.add(f);
  }
  if (setsIntersect(allUserForms, expectedForms)) return null;

  const promptNorm = normalizeText(stripHtml(n.prompt)).replace(/[^a-z0-9']+/g, ' ').trim();
  const paddedPrompt = ` ${promptNorm} `;
  const paddedSplitPrompt = ` ${promptNorm.replace(/'/g, ' ').replace(/\s+/g, ' ').trim()} `;

  const list = FALSE_FRIEND_INDEX[lang];
  for (const entry of list) {
    // Direction A: Target language word in prompt/context → student fell for French trap meaning
    if (setsIntersect(allUserForms, entry.trapFrForms)) {
      const promptMatchesWord = [...entry.wordForms].some((w) =>
        hasWholeWordInNormText(paddedPrompt, paddedSplitPrompt, w)
      );
      const expectedMatchesRealFr = setsIntersect(expectedForms, entry.realFrForms);
      if (promptMatchesWord || expectedMatchesRealFr) {
        const ff = entry.item;
        return {
          code: 'lang_false_friend',
          message: `Faux-ami (${lang.toUpperCase()}) : « ${ff.word} » signifie « ${ff.realMeaningFr} » et non « ${ff.falseFriendFr} ». ${ff.trapNote}`,
          source: 'detector',
        };
      }
    }

    // Direction B: French word in prompt/context → student wrote English/Spanish false friend
    if (setsIntersect(allUserForms, entry.wordForms)) {
      const promptMatchesTrapFr = [...entry.trapFrForms].some((t) =>
        hasWholeWordInNormText(paddedPrompt, paddedSplitPrompt, t)
      );
      const expectedMatchesRealTr = setsIntersect(expectedForms, entry.realTrForms);
      if (promptMatchesTrapFr || expectedMatchesRealTr) {
        const ff = entry.item;
        return {
          code: 'lang_false_friend',
          message: `Faux-ami (${lang.toUpperCase()}) : « ${ff.word} » signifie « ${ff.realMeaningFr} » et non « ${ff.falseFriendFr} ». ${ff.trapNote}`,
          source: 'detector',
        };
      }
    }
  }

  return null;
}

/* ---------- Language Tense / Mode / Aspect Confusion Sub-Detectors ---------- */

function formatAu(labeled: string): string {
  if (labeled.startsWith('le ')) return `au ${labeled.slice(3)}`;
  if (labeled.startsWith('les ')) return `aux ${labeled.slice(4)}`;
  if (labeled.startsWith('la ')) return `à la ${labeled.slice(3)}`;
  if (labeled.startsWith("l'") || labeled.startsWith('l’')) return `à ${labeled}`;
  return `au ${labeled}`;
}

function formatDu(labeled: string): string {
  if (labeled.startsWith('le ')) return `du ${labeled.slice(3)}`;
  if (labeled.startsWith('les ')) return `des ${labeled.slice(4)}`;
  if (labeled.startsWith('la ')) return `de la ${labeled.slice(3)}`;
  if (labeled.startsWith("l'") || labeled.startsWith('l’')) return `de ${labeled}`;
  return `de ${labeled}`;
}

const FR_TENSE_LABELS: ReadonlyArray<[string, RegExp]> = [
  ['plus-que-parfait', /\bplus[\s-]que[\s-]parfait\b/i],
  ['passé simple', /\bpass[ée]\s+simple\b/i],
  ['passé composé', /\bpass[ée]\s+compos[ée]\b/i],
  ['futur antérieur', /\bfutur\s+ant[ée]rieur\b/i],
  ['conditionnel passé', /\bconditionnel\s+pass[ée]\b/i],
  ['conditionnel', /\bconditionnel\b/i],
  ['subjonctif', /\bsubjonctif\b/i],
  ['imparfait', /\bimparfait\b/i],
  ['impératif', /\bimp[ée]ratif\b/i],
  ['futur', /\bfutur\b/i],
  ['présent', /\bpr[ée]sent\b/i],
];

const FR_BUCKET_NAMES: Readonly<Record<string, string>> = {
  passe_compose: 'le passé composé',
  plus_que_parfait: 'le plus-que-parfait',
  conditionnel: 'le conditionnel présent',
  futur: 'le futur simple',
  imparfait: 'l’imparfait',
  passe_simple: 'le passé simple',
  subjonctif: 'le subjonctif présent',
  participe_passe: 'le participe passé',
  present: 'le présent de l’indicatif',
};

const FR_SUBJ_IRREG = new Set([
  'sois',
  'soit',
  'soyons',
  'soyez',
  'soient',
  'aie',
  'aies',
  'ait',
  'ayons',
  'ayez',
  'aient',
  'fasse',
  'fasses',
  'fassions',
  'fassiez',
  'fassent',
  'aille',
  'ailles',
  'aillent',
  'puisse',
  'puisses',
  'puissions',
  'puissiez',
  'puissent',
  'sache',
  'saches',
  'sachions',
  'sachiez',
  'sachent',
  'veuille',
  'veuilles',
  'veuillent',
  'vienne',
  'viennes',
  'prenne',
  'prennes',
]);

const FR_PS_IRREG = new Set([
  'fus',
  'fut',
  'fûmes',
  'fûtes',
  'furent',
  'eus',
  'eut',
  'eûmes',
  'eûtes',
  'eurent',
  'fis',
  'fit',
  'fîmes',
  'fîtes',
  'firent',
  'pris',
  'prit',
  'prîmes',
  'prîtes',
  'prirent',
  'vins',
  'vint',
  'vînmes',
  'vîntes',
  'vinrent',
  'vîmes',
  'vîtes',
  'virent',
  'dîmes',
  'dîtes',
  'dirent',
  'allai',
  'allas',
  'alla',
  'allâmes',
  'allâtes',
  'allèrent',
  'finîmes',
  'finîtes',
  'finirent',
]);

// Identical in présent de l'indicatif and passé simple (e.g. dire, vivre/voir, 2nd-group -ir)
const FR_PRES_OR_PS_AMBIG = new Set([
  'finis',
  'finit',
  'choisis',
  'choisit',
  'réussis',
  'réussit',
  'grandis',
  'grandit',
  'réfléchis',
  'réfléchit',
  'obéis',
  'obéit',
  'dis',
  'dit',
  'vis',
  'vit',
]);

// Identical in présent de l'indicatif 3pl and subjonctif présent 3pl
const FR_PRES_OR_SUBJ_3PL = new Set(['viennent', 'prennent']);

// Exclusively imparfait (distinct stems from subjonctif présent: soyons/ayons/fassions/puissions/sachions)
const FR_IMP_ONLY_IONS = new Set([
  'étions',
  'étiez',
  'avions',
  'aviez',
  'faisions',
  'faisiez',
  'pouvions',
  'pouviez',
  'savions',
  'saviez',
]);

// Present/subjunctive 3pl forms ending in -aient (-ayer verbs: payer -> ils paient, NOT imparfait payaient)
const FR_NOT_IMPARFAIT_AIENT = new Set([
  'paient',
  'essaient',
  'balaient',
  'effraient',
  'égaient',
  'relaient',
  'déblaient',
  'remblaient',
  'raient',
]);

// Present/subjunctive 3pl forms ending in -èrent (-érer/-quérir verbs: ils préfèrent, NOT passé simple préférèrent)
const FR_NOT_PS_ERENT = new Set([
  'préfèrent',
  'espèrent',
  'gèrent',
  'libèrent',
  'accélèrent',
  'considèrent',
  'modèrent',
  'opèrent',
  'repèrent',
  'suggèrent',
  'tolèrent',
  'réfèrent',
  'diffèrent',
  'transfèrent',
  'insèrent',
  'digèrent',
  'exagèrent',
  'adhèrent',
  'altèrent',
  'aèrent',
  'vénèrent',
  'acquièrent',
  'requièrent',
  'conquièrent',
]);

const FR_NON_FUTURE_IR_STEMS = new Set([
  'tir',
  'attir',
  'retir',
  'étir',
  'soutir',
  'admir',
  'respir',
  'inspir',
  'expir',
  'aspir',
  'conspir',
  'transpir',
  'désir',
  'déchir',
  'vir',
  'chavir',
  'cir',
  'mir',
  'soupir',
  'empir',
  'délir',
  'éclair',
  'flair',
  'foir',
  'moir',
]);

const FR_NON_FUTURE_DR_STEMS = new Set([
  'cadr',
  'encadr',
  'effondr',
  'engendr',
  'poudr',
  'saupoudr',
]);

const FR_NON_PS_AI_A_WORDS = new Set([
  'vrai',
  'frai',
  'quai',
  'balai',
  'essai',
  'délai',
  'geai',
  'cela',
  'déjà',
  'deja',
  'voilà',
  'voila',
  'extra',
  'ultra',
  'bras',
  'gras',
  'repas',
  'trépas',
  'compas',
  'matelas',
  'lilas',
  'pyjama',
  'cinéma',
  'opéra',
  'caméra',
  'agenda',
  'sofa',
]);

/**
 * Verify that `stem` (ending in `'r'`) is a genuine French futur/conditionnel stem,
 * excluding 1st-group `-rer` / `-trer` / `-érer` / `-irer` / `-urer` and 3rd-group `cour-`/`mour-`/`ouvr-`
 * stems whose imparfait (`entrais`/`préférait`/`courait`) or passé simple (`entrai`/`préféra`) end in `-r` + ending.
 */
function isFrenchFutureStem(stem: string): boolean {
  if (!stem || !stem.endsWith('r')) return false;
  // All 1st-group future stems + ser-/fer- end in unaccented literal "er" (never accented "ér" like préfér-)
  if (stem.length >= 3 && stem.endsWith('er')) return true;
  // aller ("ir"), haïr ("haïr"), and 2nd/3rd-group -ir stems (excluding 1st-group -irer/-airer/-oirer)
  if (stem === 'ir') return true;
  if (stem.length >= 3 && stem.endsWith('ïr')) return true;
  if (stem.length >= 3 && stem.endsWith('ir') && !FR_NON_FUTURE_IR_STEMS.has(stem)) return true;
  // 3rd-group -dr stems (prendr, viendr, tiendr, voudr, vaudr, faudr, craindr, peindr, résoudr, coudr, rendr, vendr...)
  if (
    /(?:endr|ondr|erdr|ordr|aindr|eindr|oindr|oudr|audr|iendr)$/.test(stem) &&
    !FR_NON_FUTURE_DR_STEMS.has(stem)
  ) {
    return true;
  }
  // 3rd-group -ttr / -aîtr / -oîtr stems (mettr, battr, naîtr, connaîtr, paraîtr, croîtr)
  if (
    /(?:ttr|aîtr|oîtr)$/.test(stem) ||
    /^(?:(?:re)?naitr|(?:re)?connaitr|(?:ap|dis|com)?paraitr|(?:ac|dé)?croitr)$/.test(stem)
  ) {
    return true;
  }
  // Remaining irregular 3rd-group future stems
  if (
    /^(?:(?:re|aper|con|dé|per)?cevr|(?:re)?devr|(?:re)?pleuvr|(?:pour)?suivr|(?:re|sur)?vivr|(?:é|pro)?mouvr|(?:re|entre)?verr|pourr|r?enverr|(?:ac|con|dis|par|re|se)?courr|mourr|(?:ac|con|en|re)querr|aur|saur|(?:con|ex|in)clur|(?:cor|inter)?rompr|(?:con)?vaincr|r?assiér)$/.test(
      stem
    )
  ) {
    return true;
  }
  return false;
}

const FR_PRES_IRREG = new Set([
  'suis',
  'es',
  'est',
  'sommes',
  'êtes',
  'sont',
  'ai',
  'as',
  'a',
  'avons',
  'avez',
  'ont',
  'vais',
  'vas',
  'va',
  'allons',
  'allez',
  'vont',
  'fais',
  'fait',
  'faisons',
  'faites',
  'font',
  'prends',
  'prend',
  'prenons',
  'prenez',
  'peux',
  'peut',
  'pouvons',
  'pouvez',
  'peuvent',
  'veux',
  'veut',
  'voulons',
  'voulez',
  'veulent',
  'sais',
  'sait',
  'savons',
  'savez',
  'savent',
  'viens',
  'vient',
  'venons',
  'venez',
  'hais',
  'hait',
  'connais',
  'connaît',
  'reconnais',
  'reconnaît',
  'parais',
  'paraît',
  'apparais',
  'apparaît',
  'disparais',
  'disparaît',
  'nais',
  'naît',
  'plais',
  'plaît',
  'tais',
  'taît',
  'trais',
  'extrais',
  'distrais',
]);

function stripFrSubject(raw: string): string {
  return nrm(raw)
    .replace(/^(?:que\s+|qu')/i, '')
    .replace(/^(?:je\s+|j'|tu\s+|il\s+|elle\s+|on\s+|nous\s+|vous\s+|ils\s+|elles\s+)/i, '')
    .trim();
}

function hasIndicativePresentCue(promptPlain: string): boolean {
  if (!promptPlain) return false;
  return (
    /\bpr[ée]sent\b/i.test(promptPlain) &&
    !/\b(?:conditionnel|subjonctif|imp[ée]ratif)\s+pr[ée]sent\b/i.test(promptPlain)
  );
}

function classifyFrVerbBucket(raw: string, promptPlain = ''): string | null {
  const s = stripFrSubject(raw);
  if (!s) return null;
  if (/^(?:ai|as|a|avons|avez|ont|suis|es|est|sommes|êtes|sont)\s+\S+/.test(s)) {
    return 'passe_compose';
  }
  if (/^(?:avais|avait|avions|aviez|avaient|étais|était|étions|étiez|étaient)\s+\S+/.test(s)) {
    return 'plus_que_parfait';
  }
  if (/\s/.test(s)) return null; // multi-word non-compound phrase

  const hasQuePrefix = /^(?:que\s+|qu['’])/i.test(raw.trim());
  const hasPsCue = Boolean(promptPlain) && /\bpass[ée]\s+simple\b/i.test(promptPlain);
  const hasPresCue = hasIndicativePresentCue(promptPlain);
  const hasSubjCue = Boolean(promptPlain) && /\bsubjonctif\b/i.test(promptPlain);
  const hasImpCue = Boolean(promptPlain) && /\bimparfait\b/i.test(promptPlain);

  // Disambiguate forms identical in présent and passé simple via explicit prompt cues
  if (FR_PRES_OR_PS_AMBIG.has(s)) {
    if (hasPsCue && !hasPresCue) return 'passe_simple';
    if (hasPresCue && !hasPsCue) return 'present';
    return null;
  }

  // Disambiguate 3pl forms identical in présent and subjonctif (viennent, prennent)
  if (FR_PRES_OR_SUBJ_3PL.has(s)) {
    if (hasQuePrefix) return 'subjonctif';
    if (hasSubjCue && !hasPresCue) return 'subjonctif';
    if (hasPresCue && !hasSubjCue) return 'present';
    return 'present';
  }

  if (FR_SUBJ_IRREG.has(s)) return 'subjonctif';
  if (FR_IMP_ONLY_IONS.has(s)) return 'imparfait';
  if (FR_PS_IRREG.has(s)) return 'passe_simple';
  if (FR_PRES_IRREG.has(s)) return 'present';

  // Conditionnel présent: genuine future stem + -ais/-ait/-ions/-iez/-aient
  const condM = /^(.+r)(?:ais|ait|ions|iez|aient)$/.exec(s);
  if (condM && s.length >= 5 && isFrenchFutureStem(condM[1]!)) {
    return 'conditionnel';
  }

  // Futur simple: genuine future stem + -ai/-as/-a/-ons/-ez/-ont
  const futM = /^(.+r)(?:ai|as|a|ons|ez|ont)$/.exec(s);
  if (futM && (s === 'ira' || s.length >= 4) && isFrenchFutureStem(futM[1]!)) {
    return 'futur';
  }

  // General -ions / -iez disambiguation (subjonctif présent vs imparfait)
  if (/(?:ions|iez)$/.test(s) && s.length >= 5) {
    if (hasQuePrefix) return 'subjonctif';
    if (hasSubjCue && !hasImpCue) return 'subjonctif';
    if (hasImpCue && !hasSubjCue) return 'imparfait';
    return null;
  }

  if (/(?:ais|ait|aient)$/.test(s) && s.length >= 4 && !FR_NOT_IMPARFAIT_AIENT.has(s)) {
    return 'imparfait';
  }

  const isPsPlural =
    s.length >= 4 &&
    ((/(?:âmes|âtes|îmes|îtes|ûmes|ûtes)$/.test(s)) ||
      (s.endsWith('èrent') && !FR_NOT_PS_ERENT.has(s)) ||
      (s.endsWith('irent') && !FR_NON_FUTURE_IR_STEMS.has(s.slice(0, -3))) ||
      (/[^eo]urent$/.test(s)));
  if (isPsPlural) {
    return 'passe_simple';
  }

  // 1st-group passé simple singular (-ai, -as, -a), already guarded against futur/irreg present above
  if (/(?:ai|as|a)$/.test(s) && s.length >= 4 && !FR_NON_PS_AI_A_WORDS.has(s)) {
    return 'passe_simple';
  }

  // Explicit `que / qu'` + subjunctive ending (-e, -es, -ent)
  if (hasQuePrefix && /(?:e|es|ent)$/.test(s) && s.length >= 3) {
    return 'subjonctif';
  }

  return null;
}

function detectFrTenseMode(
  n: NormalizedQuestion,
  expectedStr: string,
  userStr: string
): MisconceptionDiagnostic | null {
  const promptPlain = stripHtml(n.prompt);

  // FR-1: -rai (futur) vs -rais (conditionnel), guarded against passé simple / imparfait prompts & non-future stems
  const expV = stripFrSubject(expectedStr);
  const usrV = stripFrSubject(userStr);
  const isPsOrImpPrompt = /\b(?:pass[ée]\s+simple|imparfait)\b/i.test(promptPlain);
  if (
    !isPsOrImpPrompt &&
    expV.length >= 4 &&
    expV.endsWith('rai') &&
    usrV === `${expV}s` &&
    isFrenchFutureStem(expV.slice(0, -2))
  ) {
    return {
      code: 'lang_tense_mode_confusion',
      message: `Confusion futur simple / conditionnel présent : au futur simple (1re pers.), on écrit « -rai » sans -s (${expectedStr}).`,
      source: 'detector',
    };
  }
  if (
    !isPsOrImpPrompt &&
    expV.length >= 5 &&
    expV.endsWith('rais') &&
    `${usrV}s` === expV &&
    isFrenchFutureStem(expV.slice(0, -3))
  ) {
    return {
      code: 'lang_tense_mode_confusion',
      message: `Confusion conditionnel présent / futur simple : au conditionnel présent, il faut un -s final (« -rais », ${expectedStr}).`,
      source: 'detector',
    };
  }

  // FR-2: Explicit tense/mode QCM labels
  const findTenseLabel = (s: string): string | null => {
    for (const [label, re] of FR_TENSE_LABELS) {
      if (re.test(s)) return label;
    }
    return null;
  };
  const expLbl = findTenseLabel(expectedStr);
  const usrLbl = findTenseLabel(userStr);
  if (expLbl && usrLbl && expLbl !== usrLbl) {
    return {
      code: 'lang_tense_mode_confusion',
      message: `Confusion de temps ou de mode : tu as choisi « ${usrLbl} » au lieu de « ${expLbl} ».`,
      source: 'detector',
    };
  }

  // FR-3: Conjugation verb-form mismatch (guarded to conjugation context)
  const nid = n.notionId ?? '';
  const isFrConj =
    n.gen === 'frconj' ||
    nid.startsWith('f.4.conj') ||
    nid.startsWith('fr.conj') ||
    /conjugue|pass[ée]\s+simple|imparfait|subjonctif|conditionnel|futur|participe\s+pass[ée]/i.test(
      promptPlain
    );
  if (!isFrConj) return null;

  // Prompt tense cues disambiguate the expected target tense only (never force the student's wrong form into the target tense)
  const expBucket = classifyFrVerbBucket(expectedStr, promptPlain);
  const usrBucket = classifyFrVerbBucket(userStr, '');
  if (expBucket && usrBucket && expBucket !== usrBucket) {
    const expName = FR_BUCKET_NAMES[expBucket] ?? expBucket;
    const usrName = FR_BUCKET_NAMES[usrBucket] ?? usrBucket;
    return {
      code: 'lang_tense_mode_confusion',
      message: `Confusion de temps ou de mode en français : tu as conjugué ${formatAu(usrName)} au lieu ${formatDu(expName)} (${expectedStr}).`,
      source: 'detector',
    };
  }

  return null;
}

const EN_SLOT_LABELS: Readonly<Record<'base' | 'pret' | 'pp', string>> = {
  base: 'la base verbale',
  pret: 'le prétérit (Past Simple)',
  pp: 'le participe passé (V-en)',
};

const EN_BUCKET_LABELS: Readonly<Record<string, string>> = {
  present_continuous: 'le Present Continuous (BE + V-ing)',
  past_continuous: 'le Past Continuous (was/were + V-ing)',
  present_perfect: 'le Present Perfect (have/has + participe passé)',
  future_going_to: 'le futur proche (BE going to + BV)',
  future_will: 'le futur avec WILL',
  past_simple: 'le Past Simple (prétérit)',
  present_simple: 'le Present Simple',
};

const EN_NON_PAST_ED = new Set([
  'need',
  'speed',
  'seed',
  'feed',
  'bleed',
  'breed',
  'red',
  'bed',
  'sled',
  'shed',
  'wed',
  'hundred',
  'bored',
  'tired',
  'excited',
  'interested',
  'scared',
  'surprised',
  'frightened',
  'worried',
  'married',
  'crowded',
  'closed',
]);

const EN_NON_VERB_WORDS = new Set([
  'a',
  'an',
  'the',
  'in',
  'on',
  'at',
  'to',
  'of',
  'by',
  'for',
  'from',
  'with',
  'into',
  'onto',
  'upon',
  'over',
  'under',
  'since',
  'until',
  'about',
  'after',
  'before',
  'during',
  'between',
  'among',
  'through',
  'without',
  'within',
  'and',
  'or',
  'but',
  'nor',
  'so',
  'yet',
  'because',
  'although',
  'though',
  'while',
  'when',
  'where',
  'which',
  'who',
  'whom',
  'whose',
  'what',
  'that',
  'this',
  'these',
  'those',
  'there',
  'here',
  'then',
  'than',
  'never',
  'always',
  'often',
  'sometimes',
  'usually',
  'seldom',
  'rarely',
  'already',
  'just',
  'still',
  'ever',
  'very',
  'too',
  'also',
  'only',
  'not',
  'no',
  'yes',
  'good',
  'bad',
  'well',
  'much',
  'many',
  'more',
  'most',
  'some',
  'any',
  'all',
  'each',
  'every',
  'both',
  'either',
  'neither',
  'my',
  'your',
  'his',
  'her',
  'its',
  'our',
  'their',
  'me',
  'him',
  'us',
  'them',
]);

const EN_AUX_BLANK_RE =
  /\b(didn['’]?t|did\s+not|did|don['’]?t|doesn['’]?t|do|does|will|won['’]?t|can|can['’]?t|could|couldn['’]?t|should|shouldn['’]?t|must|mustn['’]?t|would|wouldn['’]?t)\s+(?:[a-z'’]+\s+){0,3}(?:\.{2,3}|…|_{2,})/i;

function extractEnMainToken(raw: string): string {
  const cleaned = normalizeText(raw)
    .replace(/^(?:i|you|he|she|it|we|they)\s+/, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  return parts.length === 1 ? (parts[0] ?? '') : '';
}

interface EnClauseAnalysis {
  bucket: string;
  stem: string | null;
  hasExplicitAux: boolean;
}

function normalizeEnStem(word: string): string {
  const w = word.toLowerCase();
  const irr = EN_IRREGULAR_MAP.get(w);
  if (irr && irr[0]) return irr[0].verb.base;
  if (EN_NON_PAST_ED.has(w)) return w;
  if (w.length > 4 && w.endsWith('ing')) {
    const base = w.slice(0, -3);
    // e.g. running -> run, playing -> play, making -> mak
    return base.length >= 2 && base[base.length - 1] === base[base.length - 2]
      ? base.slice(0, -1)
      : base;
  }
  if (w.length > 4 && w.endsWith('ied')) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith('ed')) {
    const base = w.slice(0, -2);
    const dedup =
      base.length >= 2 && base[base.length - 1] === base[base.length - 2]
        ? base.slice(0, -1)
        : base;
    return dedup.replace(/e$/, '');
  }
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith('es')) {
    const base = w.slice(0, -2);
    return base.endsWith('ch') ||
      base.endsWith('sh') ||
      base.endsWith('s') ||
      base.endsWith('x') ||
      base.endsWith('z') ||
      base.endsWith('o')
      ? base
      : w.slice(0, -1).replace(/e$/, '');
  }
  if (w.length > 3 && w.endsWith('s')) return w.slice(0, -1).replace(/e$/, '');
  return w.replace(/e$/, '');
}

function enStemsMatch(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  if (a === b) return a.length >= 2;
  const minLen = Math.min(a.length, b.length);
  if (minLen < 3) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  return a.startsWith(b) || b.startsWith(a);
}

function classifyEnClause(raw: string): EnClauseAnalysis | null {
  const s = normalizeText(raw)
    .replace(/^(?:i|you|he|she|it|we|they)\s+/, '')
    .trim();
  if (!s) return null;

  // Going to future
  const goingTo = /^(?:am|is|are|'m|'s|'re)\s+(?:not\s+)?going\s+to\s+([a-z]+)/.exec(s);
  if (goingTo) {
    return {
      bucket: 'future_going_to',
      stem: normalizeEnStem(goingTo[1] ?? ''),
      hasExplicitAux: true,
    };
  }
  if (/^(?:am|is|are)\s+going\s+to$/.test(s)) {
    return { bucket: 'future_going_to', stem: null, hasExplicitAux: true };
  }

  // Will future
  const willM = /^(?:will|'ll|won't|will\s+not)\s+([a-z]+)/.exec(s);
  if (willM) {
    return { bucket: 'future_will', stem: normalizeEnStem(willM[1] ?? ''), hasExplicitAux: true };
  }
  if (/^(?:will|'ll|won't)$/.test(s)) {
    return { bucket: 'future_will', stem: null, hasExplicitAux: true };
  }

  // Present continuous
  const presCont = /^(?:am|is|are|'m|'s|'re)\s+(?:not\s+)?([a-z]+ing)\b/.exec(s);
  if (presCont) {
    return {
      bucket: 'present_continuous',
      stem: normalizeEnStem(presCont[1] ?? ''),
      hasExplicitAux: true,
    };
  }

  // Past continuous
  const pastCont = /^(?:was|were|wasn't|weren't)\s+(?:not\s+)?([a-z]+ing)\b/.exec(s);
  if (pastCont) {
    return {
      bucket: 'past_continuous',
      stem: normalizeEnStem(pastCont[1] ?? ''),
      hasExplicitAux: true,
    };
  }

  // Present perfect (including split QCM form "Have / been" or "has just finished")
  const presPerf =
    /^(?:have|has|haven't|hasn't|'ve|'s)\s+(?:(?:just|already|never|ever|not|yet)\s+|\/\s*)*([a-z]+)\b/.exec(
      s
    );
  if (presPerf && presPerf[1]) {
    const tok = presPerf[1];
    const isPP =
      (tok.endsWith('ed') && !EN_NON_PAST_ED.has(tok)) ||
      (EN_IRREGULAR_MAP.get(tok)?.some((m) => m.slot === 'pp') ?? false);
    if (isPP) {
      return { bucket: 'present_perfect', stem: normalizeEnStem(tok), hasExplicitAux: true };
    }
  }

  // Past simple with Did
  const didM = /^(?:did|didn't)\s+(?:\/\s*)?([a-z]+)\b/.exec(s);
  if (didM && didM[1]) {
    return { bucket: 'past_simple', stem: normalizeEnStem(didM[1]), hasExplicitAux: true };
  }

  // Present simple with do/does
  const doM = /^(?:do|does|don't|doesn't)\s+(?:\/\s*)?([a-z]+)\b/.exec(s);
  if (doM && doM[1]) {
    return { bucket: 'present_simple', stem: normalizeEnStem(doM[1]), hasExplicitAux: true };
  }

  // Single verb word
  if (/^[a-z]+$/.test(s)) {
    if (EN_NON_VERB_WORDS.has(s)) return null;
    const irr = EN_IRREGULAR_MAP.get(s);
    if (irr && irr.some((m) => m.slot === 'pret') && !irr.some((m) => m.slot === 'base')) {
      return { bucket: 'past_simple', stem: normalizeEnStem(s), hasExplicitAux: false };
    }
    if (s.length > 3 && s.endsWith('ed') && !EN_NON_PAST_ED.has(s)) {
      return { bucket: 'past_simple', stem: normalizeEnStem(s), hasExplicitAux: false };
    }
    if (!s.endsWith('ing')) {
      return { bucket: 'present_simple', stem: normalizeEnStem(s), hasExplicitAux: false };
    }
  }

  return null;
}

function detectEnTenseMode(
  n: NormalizedQuestion,
  expectedStr: string,
  userStr: string
): MisconceptionDiagnostic | null {
  const promptPlain = stripHtml(n.prompt);
  const expTok = extractEnMainToken(expectedStr);
  const usrTok = extractEnMainToken(userStr);

  // EN-0: Auxiliary-preceded blank expecting bare base verb (e.g. "We didn't … the film." -> "like" vs "liked")
  const auxBlankMatch = EN_AUX_BLANK_RE.exec(promptPlain);
  if (auxBlankMatch && auxBlankMatch[1] && expTok && usrTok && expTok !== usrTok) {
    const auxRaw = auxBlankMatch[1];
    const expIsBareVerb =
      /^[a-z]+$/.test(expTok) &&
      !EN_NON_VERB_WORDS.has(expTok) &&
      !(expTok.length > 3 && expTok.endsWith('ed') && !EN_NON_PAST_ED.has(expTok)) &&
      !expTok.endsWith('ing');
    if (expIsBareVerb) {
      const usrIrr = EN_IRREGULAR_MAP.get(usrTok);
      const usrIsPastForm =
        (usrTok.length > 3 && usrTok.endsWith('ed') && !EN_NON_PAST_ED.has(usrTok)) ||
        Boolean(
          usrIrr && usrIrr.some((m) => m.slot === 'pret') && !usrIrr.some((m) => m.slot === 'base')
        );
      if (usrIsPastForm && enStemsMatch(normalizeEnStem(expTok), normalizeEnStem(usrTok))) {
        const isDidAux = /^did(?:n['’]?t|\s+not)?$/i.test(auxRaw);
        return {
          code: 'lang_tense_mode_confusion',
          message: isDidAux
            ? `Après l’auxiliaire did/didn’t, le verbe reste à la base verbale (sans -ed ni prétérit) : ${expectedStr}.`
            : `Après l’auxiliaire « ${auxRaw} », le verbe reste à la base verbale (sans -ed ni prétérit) : ${expectedStr}.`,
          source: 'detector',
        };
      }
      // Never fall through to EN-3 claiming a bare base verb after an auxiliary is "Present Simple"
      return null;
    }
  }

  // EN-1: 115 Irregular Verbs base / pret / pp slot confusion
  if (expTok && usrTok && expTok !== usrTok) {
    const expMatches = EN_IRREGULAR_MAP.get(expTok);
    const usrMatches = EN_IRREGULAR_MAP.get(usrTok);
    if (expMatches && usrMatches) {
      for (const em of expMatches) {
        const um = usrMatches.find((m) => m.verb.id === em.verb.id && m.slot !== em.slot);
        if (um) {
          // Avoid firing if user's word ALSO belongs to the expected slot for this verb
          const userAlsoInExpSlot = usrMatches.some(
            (m) => m.verb.id === em.verb.id && m.slot === em.slot
          );
          if (!userAlsoInExpSlot) {
            const v = em.verb;
            return {
              code: 'lang_tense_mode_confusion',
              message: `Confusion de forme verbale anglaise (${v.base} – ${v.pret} – ${v.pp}) : tu as utilisé ${EN_SLOT_LABELS[um.slot]} au lieu ${formatDu(EN_SLOT_LABELS[em.slot])}.`,
              source: 'detector',
            };
          }
        }
      }
    }
  }

  // EN-2: Bare V-ing missing BE auxiliary (e.g. "playing" when "is playing" / "was playing" expected)
  const expNorm = normalizeText(expectedStr);
  const usrNorm = normalizeText(userStr);
  const expBeIng =
    /^(?:(?:i|you|he|she|it|we|they)\s+)?(?:am|is|are|was|were|'m|'s|'re)\s+([a-z]+ing)\b/.exec(
      expNorm
    );
  if (expBeIng && expBeIng[1] && usrNorm === expBeIng[1]) {
    return {
      code: 'lang_tense_mode_confusion',
      message: `Auxiliaire BE manquant : pour former le présent ou le prétérit en BE + V-ing, il faut toujours l’auxiliaire BE (am/is/are/was/were) devant « ${userStr} » (${expectedStr}).`,
      source: 'detector',
    };
  }

  // EN-3: Tense / aspect bucket mismatch
  const expA = classifyEnClause(expectedStr);
  const usrA = classifyEnClause(userStr);
  if (expA && usrA && expA.bucket !== usrA.bucket) {
    const sharesStem = enStemsMatch(expA.stem, usrA.stem);
    const bothExplicitAux = expA.hasExplicitAux && usrA.hasExplicitAux;
    if (sharesStem || bothExplicitAux) {
      const usrLbl = EN_BUCKET_LABELS[usrA.bucket] ?? usrA.bucket;
      const expLbl = EN_BUCKET_LABELS[expA.bucket] ?? expA.bucket;
      return {
        code: 'lang_tense_mode_confusion',
        message: `Confusion de temps ou d’aspect en anglais : tu as choisi ${usrLbl} au lieu ${formatDu(expLbl)}.`,
        source: 'detector',
      };
    }
  }

  return null;
}

const ES_SER_FORMS = new Set([
  'ser',
  'soy',
  'eres',
  'es',
  'somos',
  'sois',
  'son',
  'era',
  'eras',
  'éramos',
  'eramos',
  'erais',
  'eran',
  'fui',
  'fuiste',
  'fue',
  'fuimos',
  'fuisteis',
  'fueron',
  'seré',
  'sere',
  'serás',
  'seras',
  'será',
  'sera',
  'seremos',
  'seréis',
  'sereis',
  'serán',
  'seran',
  'sea',
  'seas',
  'seamos',
  'seáis',
  'seais',
  'sean',
]);

// Exclude unaccented Spanish demonstratives ("esta", "estas", "este") from global estar set
const ES_ESTAR_FORMS = new Set([
  'estar',
  'estoy',
  'estás',
  'está',
  'estamos',
  'estáis',
  'estais',
  'están',
  'estan',
  'estaba',
  'estabas',
  'estábamos',
  'estabamos',
  'estabais',
  'estaban',
  'estuve',
  'estuviste',
  'estuvo',
  'estuvimos',
  'estuvisteis',
  'estuvieron',
  'estaré',
  'estare',
  'estarás',
  'estaras',
  'estará',
  'estara',
  'estaremos',
  'estaréis',
  'estareis',
  'estarán',
  'estaran',
  'esté',
  'estés',
  'estes',
  'estemos',
  'estéis',
  'esteis',
  'estén',
  'esten',
]);

const ES_ESTAR_ACCENTLESS_IN_SER_CTX = new Set(['esta', 'estas']);

const ES_BUCKET_LABELS: Readonly<Record<string, string>> = {
  imperfecto: 'l’imparfait (imperfecto)',
  condicional: 'le conditionnel (condicional)',
  indefinido: 'le prétérit (pretérito indefinido)',
  futuro_proximo: 'le futur proche (ir a + infinitif)',
  futuro: 'le futur simple (futuro)',
  imperativo: 'l’impératif (imperativo)',
  subjuntivo: 'le subjonctif (subjuntivo)',
  presente: 'le présent de l’indicatif (presente)',
};

const ES_INDEF_IRREG = new Set([
  'fui',
  'fuiste',
  'fue',
  'fuimos',
  'fueron',
  'hice',
  'hiciste',
  'hizo',
  'hicimos',
  'hicieron',
  'tuve',
  'tuviste',
  'tuvo',
  'tuvimos',
  'tuvieron',
  'dije',
  'dijiste',
  'dijo',
  'dijimos',
  'dijeron',
  'vine',
  'viniste',
  'vino',
  'vinimos',
  'vinieron',
  'estuve',
  'estuviste',
  'estuvo',
  'estuvimos',
  'estuvieron',
  'pude',
  'pudo',
  'puse',
  'puso',
  'supe',
  'supo',
  'quise',
  'quiso',
]);

const ES_IMPERF_IRREG = new Set([
  'iba',
  'ibas',
  'íbamos',
  'ibais',
  'iban',
  'era',
  'eras',
  'éramos',
  'erais',
  'eran',
  'veía',
  'veías',
  'veíamos',
  'veíais',
  'veían',
]);

const ES_SUBJ_IRREG = new Set([
  'esté',
  'estés',
  'estemos',
  'estéis',
  'estén',
  'sea',
  'seas',
  'seamos',
  'seáis',
  'sean',
  'venga',
  'vengas',
  'vengamos',
  'vengáis',
  'vengan',
  'tenga',
  'tengas',
  'tengamos',
  'tengáis',
  'tengan',
  'haga',
  'hagas',
  'hagamos',
  'hagáis',
  'hagan',
  'vaya',
  'vayas',
  'vayamos',
  'vayáis',
  'vayan',
  'pueda',
  'puedas',
  'podamos',
  'podáis',
  'puedan',
  'sepa',
  'sepas',
  'sepamos',
  'sepáis',
  'sepan',
  'diga',
  'digas',
  'digamos',
  'digáis',
  'digan',
  'prefiera',
  'prefieras',
  'prefiramos',
  'prefiráis',
  'prefieran',
  'quiera',
  'quieras',
  'queramos',
  'queráis',
  'quieran',
  'salga',
  'salgas',
  'salgamos',
  'salgáis',
  'salgan',
  'ponga',
  'pongas',
  'pongamos',
  'pongáis',
  'pongan',
  'dé',
  'des',
  'demos',
  'deis',
  'den',
  'haya',
  'hayas',
  'hayamos',
  'hayáis',
  'hayan',
]);

const ES_IMPER_IRREG = new Set(['ven', 'haz', 'di', 'sal', 'pon', 'ten', 've', 'sé']);

const ES_PRET_CUE_RE =
  /\b(?:ayer|anoche|el a[ñn]o pasado|el verano pasado|la semana pasada|pret[ée]rito|indefinido)\b/i;

function stripEsSubject(raw: string): string {
  return nrm(raw)
    .replace(/^(?:yo|tú|tu|él|el|ella|usted|nosotros|vosotros|ellos|ellas|ustedes)\s+/i, '')
    .trim();
}

function classifyEsVerbBucket(raw: string, promptPlain: string, nid = ''): string | null {
  const s = stripEsSubject(raw);
  if (!s) return null;
  if (/^(?:voy|vas|va|vamos|vais|van)\s+a\s+[a-záéíóúñ]+(?:ar|er|ir)$/.test(s)) {
    return 'futuro_proximo';
  }
  if (/\s/.test(s)) return null;
  if (ES_IMPERF_IRREG.has(s)) return 'imperfecto';
  if (ES_INDEF_IRREG.has(s)) return 'indefinido';
  // Check exact subjunctive irregulars BEFORE `é$` so 'esté' is subjunctive (not indefinido) and 'pasea' is not matched
  if (ES_SUBJ_IRREG.has(s)) return 'subjuntivo';
  if (/imp[ée]ratif|imperativo/i.test(promptPlain) && ES_IMPER_IRREG.has(s)) {
    return 'imperativo';
  }
  if (/(?:ría|rías|ríamos|ríais|rían)$/.test(s) && s.length >= 5) return 'condicional';
  if (/(?:aba|abas|ábamos|abais|aban|ía|ías|íamos|íais|ían)$/.test(s) && s.length >= 4) {
    return 'imperfecto';
  }
  if (
    /(?:aré|arás|ará|aremos|aréis|arán|eré|erás|erá|eremos|eréis|erán|iré|irás|irá|iremos|iréis|irán)$/.test(
      s
    )
  ) {
    return 'futuro';
  }
  if (/(?:é|aste|ó|aron|í|iste|ió|ieron)$/.test(s) && s.length >= 3) {
    return 'indefinido';
  }
  if (s === 'vamos') {
    return 'presente';
  }
  // 1pl -amos / -imos is ambiguous between presente and pretérito indefinido
  if (/(?:amos|imos)$/.test(s) && s.length >= 5) {
    const isPreteriteCtx = /pret|indef/i.test(nid) || ES_PRET_CUE_RE.test(promptPlain);
    return isPreteriteCtx ? 'indefinido' : null;
  }
  if (/(?:o|as|a|áis|an|es|e|emos|éis|en|ís)$/.test(s) && s.length >= 3) {
    return 'presente';
  }
  return null;
}

function detectEsTenseMode(
  n: NormalizedQuestion,
  expectedStr: string,
  userStr: string
): MisconceptionDiagnostic | null {
  const nid = n.notionId ?? '';
  if (
    nid.includes('por_para') ||
    nid.includes('comp_sup') ||
    nid.includes('vocab') ||
    n.gen === 'vocab'
  ) {
    return null;
  }

  const expWord = stripEsSubject(expectedStr);
  const usrWord = stripEsSubject(userStr);
  const isSerEstarCtx = nid.includes('ser_estar') || n.chapterId === 'e_ser';
  const isEstarForm = (w: string): boolean =>
    ES_ESTAR_FORMS.has(w) || (isSerEstarCtx && ES_ESTAR_ACCENTLESS_IN_SER_CTX.has(w));

  // ES-0: ser vs estar confusion (after vocab/por_para/comp_sup exclusions)
  if (
    (ES_SER_FORMS.has(expWord) && isEstarForm(usrWord)) ||
    (isEstarForm(expWord) && ES_SER_FORMS.has(usrWord))
  ) {
    return {
      code: 'lang_tense_mode_confusion',
      message:
        'Confusion ser / estar : « ser » exprime l’identité, l’origine ou une caractéristique durable ; « estar » exprime le lieu, un état passager ou l’action en cours (estar + gérondif).',
      source: 'detector',
    };
  }

  const promptPlain = stripHtml(n.prompt);

  // ES-1: Paired narrative imperfecto / indefinido (e.g. "leía / sonó" vs "leí / sonaba")
  if (expectedStr.includes('/') && userStr.includes('/')) {
    const expParts = expectedStr.split('/').map((p) => p.trim());
    const usrParts = userStr.split('/').map((p) => p.trim());
    if (expParts.length === 2 && usrParts.length === 2) {
      const e1 = classifyEsVerbBucket(expParts[0]!, promptPlain, nid);
      const e2 = classifyEsVerbBucket(expParts[1]!, promptPlain, nid);
      const u1 = classifyEsVerbBucket(usrParts[0]!, promptPlain, nid);
      const u2 = classifyEsVerbBucket(usrParts[1]!, promptPlain, nid);
      const pairDiff = (e1 && u1 && e1 !== u1) || (e2 && u2 && e2 !== u2);
      const involvesImperfIndef =
        [e1, e2, u1, u2].includes('imperfecto') && [e1, e2, u1, u2].includes('indefinido');
      if (pairDiff && involvesImperfIndef) {
        return {
          code: 'lang_tense_mode_confusion',
          message:
            'Confusion imperfecto / pretérito indefinido : l’imparfait décrit l’arrière-plan en cours, le prétérit (indefinido) marque l’action ponctuelle qui interrompt.',
          source: 'detector',
        };
      }
    }
  }

  const isEsConjContext =
    n.gen === 'esconj' ||
    /^es\..*(pres|pret|indef|imp|fut|subj|obl)/i.test(nid) ||
    /imperfecto|indefinido|pr[ée]t[ée]rit|imparfait|futur|subjonctif|imp[ée]ratif|conjugue/i.test(
      promptPlain
    );
  if (!isEsConjContext) return null;

  // ES-2: Single-verb tense/mode bucket mismatch
  const expB = classifyEsVerbBucket(expectedStr, promptPlain, nid);
  const usrB = classifyEsVerbBucket(userStr, promptPlain, nid);
  if (expB && usrB && expB !== usrB) {
    const usrLbl = ES_BUCKET_LABELS[usrB] ?? usrB;
    const expLbl = ES_BUCKET_LABELS[expB] ?? expB;
    return {
      code: 'lang_tense_mode_confusion',
      message: `Confusion de temps ou de mode en espagnol : tu as choisi ${usrLbl} au lieu ${formatDu(expLbl)} (${expectedStr}).`,
      source: 'detector',
    };
  }

  return null;
}

function detectLangTenseModeConfusion(
  n: NormalizedQuestion,
  userAns: unknown,
  status: GradeStatus
): MisconceptionDiagnostic | null {
  if (status !== 'bad') return null;
  if (n.type !== 'qcm' && n.type !== 'text') return null;
  const lang = inferQuestionLang(n);
  if (!lang) return null;

  const pair = extractTextAnswerPair(n, userAns);
  if (!pair) return null;

  if (lang === 'fr') return detectFrTenseMode(n, pair.expectedStr, pair.userStr);
  if (lang === 'en') return detectEnTenseMode(n, pair.expectedStr, pair.userStr);
  return detectEsTenseMode(n, pair.expectedStr, pair.userStr);
}

/**
 * Run targeted misconception diagnosis in deterministic priority order:
 * 1. grammar_typical_error (287 authored typicalErrors)
 * 2. unsimplified_fraction
 * 3. sign_error
 * 4. pythagoras_missing_sqrt
 * 5. pythagoras_hyp_leg_swap
 * 6. physics_unit_power10
 * 7. lang_false_friend (66 EN/ES false friends)
 * 8. lang_tense_mode_confusion (FR/EN/ES)
 *
 * Strictly returns `null` when status is `'good'` or `'pending'`.
 */
export function diagnoseMisconception(
  q: QuestionInput | NormalizedQuestion,
  userAns: unknown,
  gradeStatus?: GradeStatus | Pick<GradeResult, 'status'>
): MisconceptionDiagnostic | null {
  const n = normalizeQuestion(q);
  const status: GradeStatus =
    typeof gradeStatus === 'string'
      ? gradeStatus
      : gradeStatus && typeof gradeStatus === 'object'
        ? gradeStatus.status
        : gradeQuestionCore(n, userAns).status;

  if (status === 'good' || status === 'pending') {
    return null;
  }

  // 1. Grammar typicalErrors (highest specificity, runs on 'bad' and 'part')
  const grammarMsg = lookupTypicalError(n, userAns, status);
  if (grammarMsg) {
    return {
      code: 'grammar_typical_error',
      message: grammarMsg,
      source: 'typicalErrors',
    };
  }

  const numPair = extractNumericComparison(n, userAns);

  // 2. Unsimplified fraction
  const fracDiag = detectUnsimplifiedFraction(n, numPair, status);
  if (fracDiag) return fracDiag;

  // 3. Sign error
  const signDiag = detectSignError(n, numPair, status);
  if (signDiag) return signDiag;

  // 4. Pythagoras missing square root
  const sqrtDiag = detectPythagorasMissingSqrt(n, numPair, status);
  if (sqrtDiag) return sqrtDiag;

  // 5. Pythagoras hypotenuse / leg swap
  const swapDiag = detectPythagorasHypLegSwap(n, numPair, status);
  if (swapDiag) return swapDiag;

  // 6. Physics unit power-of-10 conversion error
  const unitDiag = detectPhysicsUnitPower10(n, numPair, status);
  if (unitDiag) return unitDiag;

  // 7. EN/ES false friends (66 entries)
  const ffDiag = detectLangFalseFriend(n, userAns, status);
  if (ffDiag) return ffDiag;

  // 8. FR/EN/ES tense / mode / aspect / irregular-verb confusion
  const tenseDiag = detectLangTenseModeConfusion(n, userAns, status);
  if (tenseDiag) return tenseDiag;

  return null;
}

/* ================= CORE QUESTION GRADER (ALL 9 TYPES) ================= */

interface CoreGradePayload {
  status: GradeStatus;
  earned: number;
  maxPts: number;
  userDisplay: string;
  expectedDisplay: string;
  explanation: string;
  note: string;
  cloze?: ClozeGradeResult;
  rubricResult?: RubricScoreResult;
}

function gradeQuestionCore(n: NormalizedQuestion, userAns: unknown): CoreGradePayload {
  const maxPts = n.points;
  const explanation = n.explanation || '';

  if (n.type === 'qcm') {
    const opts = Array.isArray(n.opts) ? n.opts : [];
    const expIdx = parseIntIndex(n.answer);
    const uIdx = parseIntIndex(userAns);
    const expectedDisplay =
      expIdx !== null && expIdx < opts.length ? String(opts[expIdx]) : NA_DISPLAY;
    const userDisplay = uIdx !== null && uIdx < opts.length ? String(opts[uIdx]) : NA_DISPLAY;
    const ok =
      uIdx !== null &&
      expIdx !== null &&
      uIdx >= 0 &&
      uIdx < opts.length &&
      expIdx >= 0 &&
      expIdx < opts.length &&
      uIdx === expIdx;
    return {
      status: ok ? 'good' : 'bad',
      earned: ok ? maxPts : 0,
      maxPts,
      userDisplay,
      expectedDisplay,
      explanation,
      note: '',
    };
  }

  if (n.type === 'tf') {
    const opts = Array.isArray(n.opts) && n.opts.length >= 2 ? n.opts : [...VF];
    const expIdx = parseTfIndex(n.answer);
    const uIdx = parseTfIndex(userAns);
    const expectedDisplay =
      expIdx !== null && expIdx < opts.length ? String(opts[expIdx]) : NA_DISPLAY;
    const userDisplay = uIdx !== null && uIdx < opts.length ? String(opts[uIdx]) : NA_DISPLAY;
    const ok =
      uIdx !== null &&
      expIdx !== null &&
      uIdx >= 0 &&
      uIdx < opts.length &&
      expIdx >= 0 &&
      expIdx < opts.length &&
      uIdx === expIdx;
    return {
      status: ok ? 'good' : 'bad',
      earned: ok ? maxPts : 0,
      maxPts,
      userDisplay,
      expectedDisplay,
      explanation,
      note: '',
    };
  }

  if (n.type === 'multi') {
    const opts = Array.isArray(n.opts) ? n.opts : [];
    let expHasInvalid = false;
    const expSet = new Set<number>();
    if (Array.isArray(n.answer)) {
      for (const item of n.answer) {
        const idx = parseIntIndex(item);
        if (idx === null || (opts.length > 0 && idx >= opts.length)) {
          expHasInvalid = true;
        } else {
          expSet.add(idx);
        }
      }
    }
    const expSorted = [...expSet].sort((a, b) => a - b);

    let hasInvalid = false;
    const uSet = new Set<number>();
    if (Array.isArray(userAns)) {
      for (const item of userAns) {
        const idx = parseIntIndex(item);
        if (idx === null || (opts.length > 0 && idx >= opts.length)) {
          hasInvalid = true;
        } else {
          uSet.add(idx);
        }
      }
    } else if (userAns !== null && userAns !== undefined) {
      hasInvalid = true;
    }
    const uSorted = [...uSet].sort((a, b) => a - b);

    const expectedDisplay = expSorted.length
      ? expSorted.map((i) => (i < opts.length ? String(opts[i]) : String(i))).join(', ')
      : NA_DISPLAY;
    const userDisplay = uSorted.length
      ? uSorted.map((i) => (i < opts.length ? String(opts[i]) : String(i))).join(', ')
      : NA_DISPLAY;

    const ok =
      !expHasInvalid &&
      !hasInvalid &&
      expSorted.length > 0 &&
      uSorted.length === expSorted.length &&
      uSorted.every((val, idx) => val === expSorted[idx]);

    return {
      status: ok ? 'good' : 'bad',
      earned: ok ? maxPts : 0,
      maxPts,
      userDisplay,
      expectedDisplay,
      explanation,
      note: '',
    };
  }

  if (n.type === 'num') {
    const A = parseExpectedNum(n);
    const unitSuffix = n.unit ? ` ${n.unit}` : '';
    const expectedDisplay = A
      ? (A.q !== null && A.q > 1 && A.p !== null ? fracStr(A.p, A.q) : fmtNum(A.value, 4)) +
        unitSuffix
      : NA_DISPLAY;

    const userDisplay =
      userAns !== null && userAns !== undefined && String(userAns).trim() !== ''
        ? String(userAns).trim()
        : NA_DISPLAY;

    const v = parseNumericInput(userAns);
    let earned = 0;
    let status: GradeStatus = 'bad';
    let note = '';

    if (A && v) {
      if (n.irreducible) {
        if (A.q !== null && A.q > 1 && A.p !== null) {
          if (v.isFraction && v.p !== null && v.q !== null) {
            if (BigInt(v.p) * BigInt(A.q) === BigInt(A.p) * BigInt(v.q)) {
              if (v.isIrreducible) {
                earned = maxPts;
                status = 'good';
              } else {
                earned = maxPts / 2;
                status = 'part';
                note = 'Résultat juste mais fraction non simplifiée.';
              }
            }
          } else if (v.isDecimal || v.isDecimalFraction) {
            note = 'Une fraction irréductible est attendue (écriture décimale refusée).';
          }
        } else if (A.q === 1 && A.p !== null) {
          if (v.isInteger && v.value === A.p) {
            earned = maxPts;
            status = 'good';
          } else if (
            v.isFraction &&
            v.p !== null &&
            v.q !== null &&
            BigInt(v.p) === BigInt(A.p) * BigInt(v.q)
          ) {
            earned = maxPts / 2;
            status = 'part';
            note = 'Résultat juste mais fraction non simplifiée.';
          } else if (v.isDecimal || v.isDecimalFraction) {
            note = 'Écriture décimale refusée : donne un entier ou une fraction irréductible.';
          }
        } else {
          const tol = resolveTolerance(n.tolerance, A.value);
          if (Math.abs(v.value - A.value) <= tol) {
            earned = maxPts;
            status = 'good';
          }
        }
      } else {
        const tol = resolveTolerance(n.tolerance, A.value);
        if (Math.abs(v.value - A.value) <= tol) {
          earned = maxPts;
          status = 'good';
        }
      }

      // Reject incompatible-scale, cross-dimension, or compound SI unit mismatches (e.g. "0.25 mA"/"0.25 ma"/"0.25 V" for "0.25 A", "100 m/s" for "100 km/h", "1 g/cm³" for "1 kg/m³")
      const expectedUnitTrim = n.unit.trim();
      const userUnitTrim = v.unit.trim();
      if (
        (status === 'good' || status === 'part') &&
        expectedUnitTrim &&
        userUnitTrim &&
        expectedUnitTrim !== userUnitTrim
      ) {
        const canonUser = canonicalizeSiUnit(userUnitTrim);
        const canonExpected = canonicalizeSiUnit(expectedUnitTrim);
        if (canonUser !== canonExpected) {
          const convExp = getSiUnitConversionExp(canonUser, canonExpected);
          if (
            (convExp !== null && convExp !== 0) ||
            areIncompatibleRecognizedSiUnits(canonUser, canonExpected)
          ) {
            status = 'bad';
            earned = 0;
            note = `Attention à l’unité : tu as répondu en ${userUnitTrim} au lieu de ${expectedUnitTrim}.`;
          }
        }
      }
    }

    return {
      status,
      earned,
      maxPts,
      userDisplay,
      expectedDisplay,
      explanation,
      note,
    };
  }

  if (n.type === 'text') {
    const accepted = Array.isArray(n.answer)
      ? n.answer.map((x) => String(x ?? ''))
      : n.answer !== null && n.answer !== undefined
        ? [String(n.answer)]
        : [];
    const expectedDisplay = accepted.length > 0 ? (accepted[0] ?? NA_DISPLAY) : NA_DISPLAY;
    const rawUser =
      userAns !== null && userAns !== undefined && typeof userAns !== 'object'
        ? String(userAns).trim()
        : '';
    const userDisplay = rawUser !== '' ? rawUser : NA_DISPLAY;

    let earned = 0;
    let status: GradeStatus = 'bad';
    let note = '';

    if (rawUser !== '' && accepted.length > 0) {
      const normU = normText(rawUser);
      if (normU !== '' && accepted.some((acc) => normText(acc) === normU)) {
        earned = maxPts;
        status = 'good';
      } else {
        const noAccU = noAcc(normU);
        if (noAccU !== '' && accepted.some((acc) => noAcc(normText(acc)) === noAccU)) {
          earned = maxPts / 2;
          status = 'part';
          note = 'Attention aux accents.';
        }
      }
    }

    return {
      status,
      earned,
      maxPts,
      userDisplay,
      expectedDisplay,
      explanation,
      note,
    };
  }

  if (n.type === 'match') {
    const items = Array.isArray(n.items) ? (n.items as [string, string][]) : [];
    const expectedDisplay = items.length
      ? items
          .map((pair) => {
            const left = Array.isArray(pair) ? displayVal(pair[0]) : NA_DISPLAY;
            const right = Array.isArray(pair) ? displayVal(pair[1]) : NA_DISPLAY;
            return `${left} → ${right}`;
          })
          .join(' ; ')
      : NA_DISPLAY;
    const ansArr = Array.isArray(userAns) ? userAns : null;

    let okCount = 0;
    if (items.length > 0 && ansArr) {
      for (let j = 0; j < items.length; j++) {
        const pair = items[j];
        const expectedChoice = Array.isArray(pair) ? pair[1] : undefined;
        if (
          expectedChoice !== undefined &&
          expectedChoice !== null &&
          ansArr[j] !== undefined &&
          ansArr[j] !== null &&
          String(ansArr[j]) === String(expectedChoice)
        ) {
          okCount += 1;
        }
      }
    }

    const earned =
      items.length > 0 ? Math.round((okCount / items.length) * maxPts * 4) / 4 : 0;
    const status: GradeStatus =
      items.length > 0 && earned >= maxPts ? 'good' : earned > 0 ? 'part' : 'bad';
    const hasAnyAns =
      items.length > 0 &&
      ansArr !== null &&
      ansArr.some((val) => val !== null && val !== undefined && String(val) !== '');
    const userDisplay =
      hasAnyAns && ansArr
        ? items
            .map((pair, j) => {
              const left = Array.isArray(pair) ? displayVal(pair[0]) : NA_DISPLAY;
              return `${left} → ${displayVal(ansArr[j])}`;
            })
            .join(' ; ')
        : NA_DISPLAY;

    return {
      status,
      earned,
      maxPts,
      userDisplay,
      expectedDisplay,
      explanation,
      note: '',
    };
  }

  if (n.type === 'order') {
    const items = Array.isArray(n.items) ? (n.items as string[]) : [];
    const perm = resolveDisplayOrder(n._o, items.length);
    const expectedDisplay = items.length
      ? items.map((label, i) => `${i + 1}. ${displayVal(label)}`).join(' → ')
      : NA_DISPLAY;
    const ansArr = Array.isArray(userAns) ? userAns : null;

    let okCount = 0;
    if (items.length > 0 && ansArr) {
      for (let j = 0; j < items.length; j++) {
        const rank = parseIntIndex(ansArr[j]);
        if (rank !== null && rank === perm[j]) {
          okCount += 1;
        }
      }
    }

    const earned =
      items.length > 0 ? Math.round((okCount / items.length) * maxPts * 4) / 4 : 0;
    const status: GradeStatus =
      items.length > 0 && earned >= maxPts ? 'good' : earned > 0 ? 'part' : 'bad';
    const hasAnyAns =
      items.length > 0 &&
      ansArr !== null &&
      ansArr.some((val) => parseIntIndex(val) !== null);
    const userDisplay =
      hasAnyAns && ansArr
        ? perm
            .map((origIdx, j) => {
              const rank = parseIntIndex(ansArr[j]);
              return `${displayVal(items[origIdx])} (#${rank !== null ? rank + 1 : NA_DISPLAY})`;
            })
            .join(' ; ')
        : NA_DISPLAY;

    return {
      status,
      earned,
      maxPts,
      userDisplay,
      expectedDisplay,
      explanation,
      note: '',
    };
  }

  if (n.type === 'cloze') {
    let answers: unknown = userAns;
    let overrides: unknown = null;
    if (
      isPlainObject(userAns) &&
      (Object.hasOwn(userAns, 'answers') || Object.hasOwn(userAns, 'overrides')) &&
      (userAns['answers'] === undefined ||
        userAns['answers'] === null ||
        typeof userAns['answers'] === 'object')
    ) {
      answers = userAns['answers'] ?? null;
      overrides = userAns['overrides'] ?? null;
    }
    const res = gradeCloze(n, answers, overrides);
    return {
      status: res.status,
      earned: res.earned,
      maxPts: res.maxPts,
      userDisplay: `${res.correctCount}/${res.totalGaps}`,
      expectedDisplay: `${res.totalGaps}/${res.totalGaps}`,
      explanation,
      note: '',
      cloze: res,
    };
  }

  if (n.type === 'essay') {
    let manualScores: unknown = null;
    let essayText = '';
    if (Array.isArray(userAns)) {
      manualScores = userAns;
    } else if (isPlainObject(userAns)) {
      if (userAns['manualScores'] !== undefined && userAns['manualScores'] !== null) {
        manualScores = userAns['manualScores'];
      } else if (userAns['manual'] !== undefined && userAns['manual'] !== null) {
        manualScores = userAns['manual'];
      }
      if (typeof userAns['text'] === 'string') {
        essayText = userAns['text'].trim();
      } else if (typeof userAns['essay'] === 'string') {
        essayText = userAns['essay'].trim();
      }
    } else if (typeof userAns === 'string') {
      essayText = userAns.trim();
    }

    if (manualScores !== null) {
      const rubRes = computeRubricScore(n.rubric, manualScores);
      return {
        status: rubRes.status,
        earned: rubRes.earned,
        maxPts: rubRes.maxPts,
        userDisplay: essayText || `${rubRes.earned}/${rubRes.maxPts}`,
        expectedDisplay: n.model || `${rubRes.maxPts}/${rubRes.maxPts}`,
        explanation,
        note: rubRes.complete ? '' : 'Grille incomplète.',
        rubricResult: rubRes,
      };
    }

    const rubMax = computeRubricMax(n.rubric);
    return {
      status: 'pending',
      earned: 0,
      maxPts: rubMax > 0 ? rubMax : maxPts,
      userDisplay: essayText || NA_DISPLAY,
      expectedDisplay: n.model || NA_DISPLAY,
      explanation,
      note: 'Évaluation manuelle requise selon la grille.',
    };
  }

  return {
    status: 'bad',
    earned: 0,
    maxPts,
    userDisplay: NA_DISPLAY,
    expectedDisplay: NA_DISPLAY,
    explanation,
    note: '',
  };
}

/**
 * Pure grader for all 9 canonical question types (`qcm`, `tf`, `multi`, `num`, `text`,
 * `match`, `order`, `cloze`, `essay`) with automatic targeted misconception diagnostics.
 */
export function gradeQuestion(
  q: QuestionInput | NormalizedQuestion,
  userAns: unknown
): GradeResult {
  const n = normalizeQuestion(q);
  const core = gradeQuestionCore(n, userAns);
  const diagnosticDetail = diagnoseMisconception(n, userAns, core.status) ?? undefined;

  const result: GradeResult = {
    correct: core.status === 'good',
    status: core.status,
    score: core.earned,
    earned: core.earned,
    maxScore: core.maxPts,
    maxPts: core.maxPts,
    expectedDisplay: core.expectedDisplay,
    expected: core.expectedDisplay,
    userDisplay: core.userDisplay,
    note: core.note,
    explanation: core.explanation,
  };

  if (diagnosticDetail) {
    result.diagnostic = diagnosticDetail.message;
    result.misconceptionCode = diagnosticDetail.code;
    result.diagnosticDetail = diagnosticDetail;
  }
  if (core.cloze) {
    result.cloze = core.cloze;
  }
  if (core.rubricResult) {
    result.rubricResult = core.rubricResult;
  }

  return result;
}

export const grade = gradeQuestion;
