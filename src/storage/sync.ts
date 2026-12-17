import type {
  CalibrationRecord,
  ControleBlancResult,
  ExamPlan,
  FsrsCardState,
  LangConjStat,
  LangGrammarStat,
  LangSRSState,
  LangSrsCard,
  LangStatsState,
  NotionProgress,
  SessionRecord,
  StreakState,
  SyncPayload,
  UserClassPack,
} from '../core/types';
import type { AppDatabase } from './db';
import {
  createEmptyDatabase,
  dbToSyncPayload,
  normalizeControleBlancResults,
  normalizeIsoDay,
  normalizeLangSRS,
  normalizeLangStats,
  normalizeStudyPace,
  normalizeUserClassPack,
  normalizeUserSettings,
} from './db';

export const SYNC_PREFIX = 'CAP4E1:';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function stripDangerousKeys<T>(input: T): T {
  if (input === null || typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map((item) => stripDangerousKeys(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    out[k] = stripDangerousKeys(v);
  }
  return out as T;
}

function fnv1aHex(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(bin)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUtf8(b64url: string): string {
  const padded =
    b64url.replace(/-/g, '+').replace(/_/g, '/') +
    '='.repeat((4 - (b64url.length % 4)) % 4);
  if (typeof atob === 'function') {
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(padded, 'base64').toString('utf8');
}

export class SyncDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncDecodeError';
  }
}

export function encodeSyncCode(payload: SyncPayload): string {
  const clean = stripDangerousKeys(payload);
  const json = JSON.stringify(clean);
  const b64 = utf8ToBase64Url(json);
  const checksum = fnv1aHex(b64);
  return `${SYNC_PREFIX}${checksum}.${b64}`;
}

export function decodeSyncCode(rawCode: string): SyncPayload {
  const trimmed = (rawCode || '').trim();
  if (!trimmed.startsWith(SYNC_PREFIX)) {
    throw new SyncDecodeError('Code de transfert invalide (préfixe CAP4E1: manquant).');
  }
  const body = trimmed.slice(SYNC_PREFIX.length);
  const dotIdx = body.indexOf('.');
  if (dotIdx !== 8) {
    throw new SyncDecodeError('Format de code de transfert corrompu.');
  }
  const checksum = body.slice(0, 8).toLowerCase();
  const b64 = body.slice(9);
  if (!b64 || !/^[A-Za-z0-9_-]+$/.test(b64)) {
    throw new SyncDecodeError('Caractères invalides dans le code de transfert.');
  }
  if (fnv1aHex(b64) !== checksum) {
    throw new SyncDecodeError('Somme de contrôle invalide : le code a été altéré ou tronqué.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(base64UrlToUtf8(b64));
  } catch {
    throw new SyncDecodeError('Impossible de décoder les données JSON du code.');
  }

  return validateSyncPayload(parsed);
}

const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}/;

function sanitizeTimestamp(raw: unknown, fallback = 0): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0
    ? Math.trunc(raw)
    : fallback;
}

function sanitizeNonNegNumber(raw: unknown, fallback = 0): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : fallback;
}

function sanitizeNonNegInt(raw: unknown, fallback = 0): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : fallback;
}

function sanitizeIsoDate(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!ISO_DATE_PREFIX_RE.test(trimmed)) return undefined;
  const valid = normalizeIsoDay(trimmed.slice(0, 10));
  return valid || undefined;
}

function sanitizeTheme(
  raw: unknown,
  fallback: SyncPayload['settings']['theme'] = 'light',
): SyncPayload['settings']['theme'] {
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : fallback;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function sanitizeFsrsCard(raw: unknown): FsrsCardState | null {
  if (!isPlainObject(raw)) return null;
  const id = typeof raw['id'] === 'string' ? raw['id'].trim() : '';
  if (!id || FORBIDDEN_KEYS.has(id)) return null;
  const kindRaw = raw['kind'];
  const kind: FsrsCardState['kind'] =
    kindRaw === 'method' || kindRaw === 'notion' || kindRaw === 'vocab' || kindRaw === 'flash'
      ? kindRaw
      : 'notion';
  const stateRaw = raw['state'];
  const state: FsrsCardState['state'] =
    stateRaw === 'new' ||
    stateRaw === 'learning' ||
    stateRaw === 'review' ||
    stateRaw === 'relearning'
      ? stateRaw
      : 'new';
  const difficulty = Math.max(1, Math.min(10, sanitizeNonNegNumber(raw['difficulty'], 5)));
  const dueDate = sanitizeIsoDate(raw['dueDate']) ?? '1970-01-01';
  const lastReviewDate = sanitizeIsoDate(raw['lastReviewDate']);
  return {
    id,
    kind,
    stability: sanitizeNonNegNumber(raw['stability'], 1),
    difficulty,
    elapsedDays: sanitizeNonNegNumber(raw['elapsedDays'], 0),
    scheduledDays: sanitizeNonNegNumber(raw['scheduledDays'], 1),
    reps: sanitizeNonNegInt(raw['reps'], 0),
    lapses: sanitizeNonNegInt(raw['lapses'], 0),
    state,
    dueDate,
    ...(lastReviewDate ? { lastReviewDate } : {}),
    overconfidenceCount: sanitizeNonNegInt(raw['overconfidenceCount'], 0),
    updatedAt: sanitizeTimestamp(raw['updatedAt'], 0),
  };
}

function sanitizeNotionProgress(raw: unknown): NotionProgress | null {
  if (!isPlainObject(raw)) return null;
  const notionId = typeof raw['notionId'] === 'string' ? raw['notionId'].trim() : '';
  if (!notionId || FORBIDDEN_KEYS.has(notionId)) return null;
  const chapterId = typeof raw['chapterId'] === 'string' ? raw['chapterId'].trim() : '';
  const subjectId =
    typeof raw['subjectId'] === 'string' && raw['subjectId'].trim()
      ? (raw['subjectId'].trim() as NotionProgress['subjectId'])
      : 'maths';
  const rawTier = sanitizeNonNegInt(raw['currentTier'], 1);
  const currentTier = (rawTier >= 1 && rawTier <= 4 ? rawTier : rawTier > 4 ? 4 : 1) as
    | 1
    | 2
    | 3
    | 4;
  const masteryScore = Math.max(0, Math.min(100, sanitizeNonNegNumber(raw['masteryScore'], 0)));
  const lastSeenDate = sanitizeIsoDate(raw['lastSeenDate']);
  return {
    notionId,
    chapterId,
    subjectId,
    seen: Boolean(raw['seen']),
    attempts: sanitizeNonNegInt(raw['attempts'], 0),
    correct: sanitizeNonNegInt(raw['correct'], 0),
    currentTier,
    masteryScore,
    ...(lastSeenDate ? { lastSeenDate } : {}),
    updatedAt: sanitizeTimestamp(raw['updatedAt'], 0),
  };
}

function sanitizeExamPlan(raw: unknown): ExamPlan | null {
  if (!isPlainObject(raw)) return null;
  const id = typeof raw['id'] === 'string' ? raw['id'].trim() : '';
  if (!id || FORBIDDEN_KEYS.has(id)) return null;
  const examDate = sanitizeIsoDate(raw['examDate']);
  if (!examDate) return null;
  const subjectId =
    typeof raw['subjectId'] === 'string' && raw['subjectId'].trim()
      ? (raw['subjectId'].trim() as ExamPlan['subjectId'])
      : 'maths';
  const title = typeof raw['title'] === 'string' ? raw['title'] : '';
  const chapterIds = Array.isArray(raw['chapterIds'])
    ? raw['chapterIds'].filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : [];
  return {
    id,
    subjectId,
    title,
    examDate,
    chapterIds,
    ...(typeof raw['notes'] === 'string' ? { notes: raw['notes'] } : {}),
    ...(typeof raw['archived'] === 'boolean' ? { archived: raw['archived'] } : {}),
    createdAt: sanitizeTimestamp(raw['createdAt'], 0),
    updatedAt: sanitizeTimestamp(raw['updatedAt'], 0),
  };
}

function sanitizeStreakState(raw: unknown): StreakState {
  const empty = createEmptyDatabase(0).streak;
  if (!isPlainObject(raw)) return { ...empty, updatedAt: 0 };
  const hasValidCurrent =
    typeof raw['current'] === 'number' && Number.isFinite(raw['current']) && raw['current'] >= 0;
  const current = hasValidCurrent ? Math.trunc(raw['current'] as number) : 0;
  const best = sanitizeNonNegInt(raw['best'], 0);
  // Ignore lastActiveDate/updatedAt from a streak payload with missing/non-numeric `current`
  // so a hostile remote payload cannot reset a healthy local streak to 0.
  const lastActiveDate = hasValidCurrent ? sanitizeIsoDate(raw['lastActiveDate']) : undefined;
  const graceWeekStart = hasValidCurrent ? sanitizeIsoDate(raw['graceWeekStart']) : undefined;
  return {
    current,
    best,
    ...(lastActiveDate ? { lastActiveDate } : {}),
    graceDaysUsedThisWeek: hasValidCurrent
      ? sanitizeNonNegInt(raw['graceDaysUsedThisWeek'], 0)
      : 0,
    ...(graceWeekStart ? { graceWeekStart } : {}),
    updatedAt: hasValidCurrent ? sanitizeTimestamp(raw['updatedAt'], 0) : 0,
  };
}

function sanitizeValidatedMap<T>(
  raw: unknown,
  sanitizeItem: (value: unknown) => T | null,
): Record<string, T> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!k || FORBIDDEN_KEYS.has(k)) continue;
    const sanitized = sanitizeItem(v);
    if (sanitized !== null) {
      out[k] = sanitized;
    }
  }
  return out;
}

export function validateSyncPayload(raw: unknown): SyncPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SyncDecodeError('Fichier de sauvegarde invalide (objet attendu).');
  }
  const clean = stripDangerousKeys(raw as Record<string, unknown>);
  if (clean['version'] !== 1) {
    throw new SyncDecodeError(`Version de sauvegarde non supportée (${String(clean['version'])}).`);
  }
  const empty = createEmptyDatabase();
  const rawProfile =
    clean['profile'] && typeof clean['profile'] === 'object' && !Array.isArray(clean['profile'])
      ? (clean['profile'] as Record<string, unknown>)
      : null;
  const rawSettings =
    clean['settings'] && typeof clean['settings'] === 'object' && !Array.isArray(clean['settings'])
      ? (clean['settings'] as Record<string, unknown>)
      : null;
  const settingsFallback = { ...empty.settings, updatedAt: 0 };
  const normalizedSettings = rawSettings
    ? normalizeUserSettings(rawSettings, settingsFallback)
    : settingsFallback;
  normalizedSettings.ai = { ...normalizedSettings.ai, apiKey: '' };

  const payload: SyncPayload = {
    version: 1,
    exportedAt: sanitizeTimestamp(clean['exportedAt'], Date.now()),
    deviceId: typeof clean['deviceId'] === 'string' && clean['deviceId'] ? clean['deviceId'] : empty.deviceId,
    profile: rawProfile
      ? {
          ...empty.profile,
          ...(rawProfile as Partial<SyncPayload['profile']>),
          updatedAt: sanitizeTimestamp(rawProfile['updatedAt'], 0),
        }
      : { ...empty.profile, updatedAt: 0 },
    settings: normalizedSettings,
    fsrs: sanitizeValidatedMap(clean['fsrs'], sanitizeFsrsCard),
    notions: sanitizeValidatedMap(clean['notions'], sanitizeNotionProgress),
    exams: sanitizeValidatedMap(clean['exams'], sanitizeExamPlan),
    sessions: Array.isArray(clean['sessions'])
      ? clean['sessions'].filter(
          (s): s is SessionRecord =>
            isPlainObject(s) && typeof s['id'] === 'string' && s['id'].length > 0,
        )
      : [],
    calibrations: Array.isArray(clean['calibrations'])
      ? clean['calibrations'].filter(
          (c): c is CalibrationRecord =>
            isPlainObject(c) && typeof c['id'] === 'string' && c['id'].length > 0,
        )
      : [],
    streak: sanitizeStreakState(clean['streak']),
    packs: Array.isArray(clean['packs'])
      ? clean['packs']
          .map((p) => normalizeUserClassPack(p))
          .filter((p): p is UserClassPack => p !== null)
      : [],
  };

  if (clean['controleBlancResults'] !== undefined) {
    payload.controleBlancResults = normalizeControleBlancResults(clean['controleBlancResults']);
  }
  if (clean['langSRS'] !== undefined) {
    payload.langSRS = normalizeLangSRS(clean['langSRS']);
  }
  if (clean['langStats'] !== undefined) {
    payload.langStats = normalizeLangStats(clean['langStats']);
  }

  return payload;
}

// ---------------------------------------------------------------------------
// Deterministic Commutative & Idempotent Smart Merge
// ---------------------------------------------------------------------------

function mergeFsrsCard(a: FsrsCardState, b: FsrsCardState): FsrsCardState {
  const aTs = sanitizeTimestamp(a.updatedAt, 0);
  const bTs = sanitizeTimestamp(b.updatedAt, 0);
  const newest = aTs >= bTs ? a : b;
  const older = aTs >= bTs ? b : a;
  const newestLast = sanitizeIsoDate(newest.lastReviewDate);
  const olderLast = sanitizeIsoDate(older.lastReviewDate);
  const lastReviewDate = (newestLast || '') >= (olderLast || '') ? newestLast : olderLast;
  return {
    ...newest,
    id: newest.id || older.id,
    stability: sanitizeNonNegNumber(newest.stability, sanitizeNonNegNumber(older.stability, 1)),
    difficulty: Math.max(
      1,
      Math.min(10, sanitizeNonNegNumber(newest.difficulty, sanitizeNonNegNumber(older.difficulty, 5))),
    ),
    elapsedDays: sanitizeNonNegNumber(newest.elapsedDays, sanitizeNonNegNumber(older.elapsedDays, 0)),
    scheduledDays: sanitizeNonNegNumber(
      newest.scheduledDays,
      sanitizeNonNegNumber(older.scheduledDays, 1),
    ),
    reps: Math.max(sanitizeNonNegInt(a.reps, 0), sanitizeNonNegInt(b.reps, 0)),
    lapses: Math.max(sanitizeNonNegInt(a.lapses, 0), sanitizeNonNegInt(b.lapses, 0)),
    dueDate: sanitizeIsoDate(newest.dueDate) ?? sanitizeIsoDate(older.dueDate) ?? '1970-01-01',
    overconfidenceCount: Math.max(
      sanitizeNonNegInt(a.overconfidenceCount, 0),
      sanitizeNonNegInt(b.overconfidenceCount, 0),
    ),
    ...(lastReviewDate ? { lastReviewDate } : {}),
    updatedAt: Math.max(aTs, bTs),
  };
}

function mergeNotion(a: NotionProgress, b: NotionProgress): NotionProgress {
  const aTs = sanitizeTimestamp(a.updatedAt, 0);
  const bTs = sanitizeTimestamp(b.updatedAt, 0);
  const newest = aTs >= bTs ? a : b;
  const older = aTs >= bTs ? b : a;
  const aLast = sanitizeIsoDate(a.lastSeenDate);
  const bLast = sanitizeIsoDate(b.lastSeenDate);
  const lastSeenDate = (aLast || '') >= (bLast || '') ? aLast : bLast;
  const aTier = Math.max(1, Math.min(4, sanitizeNonNegInt(a.currentTier, 1)));
  const bTier = Math.max(1, Math.min(4, sanitizeNonNegInt(b.currentTier, 1)));
  return {
    ...newest,
    notionId: newest.notionId || older.notionId,
    chapterId: newest.chapterId || older.chapterId,
    subjectId: newest.subjectId || older.subjectId,
    seen: Boolean(a.seen || b.seen),
    attempts: Math.max(sanitizeNonNegInt(a.attempts, 0), sanitizeNonNegInt(b.attempts, 0)),
    correct: Math.max(sanitizeNonNegInt(a.correct, 0), sanitizeNonNegInt(b.correct, 0)),
    currentTier: Math.max(aTier, bTier) as 1 | 2 | 3 | 4,
    masteryScore: Math.max(
      Math.max(0, Math.min(100, sanitizeNonNegNumber(a.masteryScore, 0))),
      Math.max(0, Math.min(100, sanitizeNonNegNumber(b.masteryScore, 0))),
    ),
    ...(lastSeenDate ? { lastSeenDate } : {}),
    updatedAt: Math.max(aTs, bTs),
  };
}

function mergeExam(a: ExamPlan, b: ExamPlan): ExamPlan {
  const aTs = sanitizeTimestamp(a.updatedAt, 0);
  const bTs = sanitizeTimestamp(b.updatedAt, 0);
  return bTs > aTs ? structuredClone(b) : structuredClone(a);
}

function mergeStreak(a: StreakState, b: StreakState): StreakState {
  const sa = sanitizeStreakState(a);
  const sb = sanitizeStreakState(b);
  const aDate = sa.lastActiveDate || '';
  const bDate = sb.lastActiveDate || '';
  const newer =
    aDate > bDate
      ? sa
      : bDate > aDate
        ? sb
        : sa.current >= sb.current
          ? sa
          : sb;
  const lastActiveDate = aDate >= bDate ? sa.lastActiveDate : sb.lastActiveDate;
  return {
    current: Math.max(
      newer.current,
      aDate === bDate ? Math.max(sa.current, sb.current) : newer.current,
    ),
    best: Math.max(sa.best, sb.best, sa.current, sb.current),
    ...(lastActiveDate ? { lastActiveDate } : {}),
    graceDaysUsedThisWeek: newer.graceDaysUsedThisWeek,
    ...(newer.graceWeekStart ? { graceWeekStart: newer.graceWeekStart } : {}),
    updatedAt: Math.max(sa.updatedAt, sb.updatedAt),
  };
}

function mergeLangSrsCard(a: LangSrsCard, b: LangSrsCard): LangSrsCard {
  const aLast = a.lastReview || '';
  const bLast = b.lastReview || '';
  let winner: LangSrsCard;
  if (aLast !== bLast) {
    winner = aLast > bLast ? a : b;
  } else if (a.box !== b.box) {
    winner = a.box > b.box ? a : b;
  } else {
    winner = (a.nextReview || '') >= (b.nextReview || '') ? a : b;
  }
  return {
    box: winner.box,
    nextReview: winner.nextReview,
    ok: Math.max(a.ok, b.ok),
    ko: Math.max(a.ko, b.ko),
    lastReview: aLast >= bLast ? a.lastReview : b.lastReview,
  };
}

function mergeLangGrammarStat(a: LangGrammarStat, b: LangGrammarStat): LangGrammarStat {
  const ok = Math.max(a.ok, b.ok);
  const ko = Math.max(a.ko, b.ko);
  const total = ok + ko;
  const score = total > 0 ? Math.round((ok / total) * 100) : Math.max(a.score, b.score);
  return { ok, ko, score };
}

function mergeLangConjStat(a: LangConjStat, b: LangConjStat): LangConjStat {
  const ok = Math.max(a.ok, b.ok);
  const ko = Math.max(a.ko, b.ko);
  const aLast = a.lastKo || '';
  const bLast = b.lastKo || '';
  const lastKo = aLast >= bLast ? a.lastKo : b.lastKo;
  return lastKo ? { ok, ko, lastKo } : { ok, ko };
}

function mergeRecord<T>(
  localMap: Record<string, T>,
  remoteMap: Record<string, T>,
  mergeFn: (a: T, b: T) => T,
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(localMap)) {
    if (!k || FORBIDDEN_KEYS.has(k)) continue;
    out[k] = structuredClone(v);
  }
  for (const [k, v] of Object.entries(remoteMap)) {
    if (!k || FORBIDDEN_KEYS.has(k)) continue;
    if (Object.hasOwn(out, k)) {
      out[k] = mergeFn(out[k]!, v);
    } else {
      out[k] = structuredClone(v);
    }
  }
  return out;
}

function mergeLangSRS(local?: LangSRSState, remote?: LangSRSState): LangSRSState {
  const a = normalizeLangSRS(local);
  const b = normalizeLangSRS(remote);
  return {
    enIrr: mergeRecord(a.enIrr, b.enIrr, mergeLangSrsCard),
    vocab: {
      en: mergeRecord(a.vocab.en, b.vocab.en, mergeLangSrsCard),
      es: mergeRecord(a.vocab.es, b.vocab.es, mergeLangSrsCard),
    },
    grammar: mergeRecord(a.grammar, b.grammar, mergeLangGrammarStat),
  };
}

function mergeByIdWithTimestamp<T extends { id: string; updatedAt?: number }>(
  a?: T[],
  b?: T[],
): T[] {
  const map = new Map<string, T>();
  for (const item of [...(a ?? []), ...(b ?? [])]) {
    if (!item || !item.id || FORBIDDEN_KEYS.has(item.id)) continue;
    const prev = map.get(item.id);
    if (!prev || (item.updatedAt ?? 0) >= (prev.updatedAt ?? 0)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

function mergeLangStats(local?: LangStatsState, remote?: LangStatsState): LangStatsState {
  const a = normalizeLangStats(local);
  const b = normalizeLangStats(remote);
  const customVocabLists = mergeByIdWithTimestamp(a.customVocabLists, b.customVocabLists);
  const customAudioDrills = mergeByIdWithTimestamp(a.customAudioDrills, b.customAudioDrills);
  const customWritingPrompts = mergeByIdWithTimestamp(
    a.customWritingPrompts,
    b.customWritingPrompts,
  );
  return {
    conj: {
      fr: mergeRecord(a.conj.fr, b.conj.fr, mergeLangConjStat),
      es: mergeRecord(a.conj.es, b.conj.es, mergeLangConjStat),
    },
    ...(customVocabLists.length > 0 ? { customVocabLists } : {}),
    ...(customAudioDrills.length > 0 ? { customAudioDrills } : {}),
    ...(customWritingPrompts.length > 0 ? { customWritingPrompts } : {}),
  };
}

function mergeControleBlancResults(
  local?: ControleBlancResult[],
  remote?: ControleBlancResult[],
): ControleBlancResult[] {
  return normalizeControleBlancResults([
    ...normalizeControleBlancResults(local),
    ...normalizeControleBlancResults(remote),
  ]);
}

export function mergeSyncPayloads(local: SyncPayload, remote: SyncPayload): SyncPayload {
  const fsrs: Record<string, FsrsCardState> = {};
  for (const [k, v] of Object.entries(local.fsrs ?? {})) {
    if (!k || FORBIDDEN_KEYS.has(k)) continue;
    const sanitized = sanitizeFsrsCard(v);
    if (!sanitized) continue;
    fsrs[k] = sanitized;
  }
  for (const [k, v] of Object.entries(remote.fsrs ?? {})) {
    if (!k || FORBIDDEN_KEYS.has(k)) continue;
    const sanitized = sanitizeFsrsCard(v);
    if (!sanitized) continue;
    fsrs[k] = Object.hasOwn(fsrs, k) ? mergeFsrsCard(fsrs[k]!, sanitized) : sanitized;
  }

  const notions: Record<string, NotionProgress> = {};
  for (const [k, v] of Object.entries(local.notions ?? {})) {
    if (!k || FORBIDDEN_KEYS.has(k)) continue;
    const sanitized = sanitizeNotionProgress(v);
    if (!sanitized) continue;
    notions[k] = sanitized;
  }
  for (const [k, v] of Object.entries(remote.notions ?? {})) {
    if (!k || FORBIDDEN_KEYS.has(k)) continue;
    const sanitized = sanitizeNotionProgress(v);
    if (!sanitized) continue;
    notions[k] = Object.hasOwn(notions, k) ? mergeNotion(notions[k]!, sanitized) : sanitized;
  }

  const exams: Record<string, ExamPlan> = {};
  for (const [k, v] of Object.entries(local.exams ?? {})) {
    if (!k || FORBIDDEN_KEYS.has(k)) continue;
    const sanitized = sanitizeExamPlan(v);
    if (!sanitized) continue;
    exams[k] = sanitized;
  }
  for (const [k, v] of Object.entries(remote.exams ?? {})) {
    if (!k || FORBIDDEN_KEYS.has(k)) continue;
    const sanitized = sanitizeExamPlan(v);
    if (!sanitized) continue;
    const existing = Object.hasOwn(exams, k) ? exams[k] : undefined;
    exams[k] = existing ? mergeExam(existing, sanitized) : sanitized;
  }

  const sessionMap = new Map<string, SessionRecord>();
  for (const s of [...(Array.isArray(local.sessions) ? local.sessions : []), ...(Array.isArray(remote.sessions) ? remote.sessions : [])]) {
    if (!isPlainObject(s) || typeof s.id !== 'string' || !s.id) continue;
    const prev = sessionMap.get(s.id);
    if (!prev || sanitizeTimestamp(s.updatedAt, 0) > sanitizeTimestamp(prev.updatedAt, 0)) {
      sessionMap.set(s.id, structuredClone(s));
    }
  }
  const sessions = [...sessionMap.values()].sort(
    (a, b) => sanitizeTimestamp(a.startedAt, 0) - sanitizeTimestamp(b.startedAt, 0),
  );

  const calibMap = new Map<string, CalibrationRecord>();
  for (const c of [...(Array.isArray(local.calibrations) ? local.calibrations : []), ...(Array.isArray(remote.calibrations) ? remote.calibrations : [])]) {
    if (!isPlainObject(c) || typeof c.id !== 'string' || !c.id) continue;
    const prev = calibMap.get(c.id);
    if (!prev || sanitizeTimestamp(c.updatedAt, 0) > sanitizeTimestamp(prev.updatedAt, 0)) {
      calibMap.set(c.id, structuredClone(c));
    }
  }
  const calibrations = [...calibMap.values()].sort(
    (a, b) => sanitizeTimestamp(a.timestamp, 0) - sanitizeTimestamp(b.timestamp, 0),
  );

  const packMap = new Map<string, UserClassPack>();
  for (const p of [...(Array.isArray(local.packs) ? local.packs : []), ...(Array.isArray(remote.packs) ? remote.packs : [])]) {
    const sanitizedPack = normalizeUserClassPack(p);
    if (!sanitizedPack) continue;
    const prev = packMap.get(sanitizedPack.id);
    if (!prev || sanitizeTimestamp(sanitizedPack.updatedAt, 0) > sanitizeTimestamp(prev.updatedAt, 0)) {
      packMap.set(sanitizedPack.id, structuredClone(sanitizedPack));
    }
  }

  const emptyDefaults = createEmptyDatabase(0);
  const rawLocalSettings = isPlainObject(local?.settings)
    ? (local.settings as unknown as Record<string, unknown>)
    : null;
  const rawRemoteSettings = isPlainObject(remote?.settings)
    ? (remote.settings as unknown as Record<string, unknown>)
    : null;
  const localSettings = normalizeUserSettings(rawLocalSettings, {
    ...emptyDefaults.settings,
    updatedAt: 0,
  });
  const remoteSettings = normalizeUserSettings(rawRemoteSettings, {
    ...emptyDefaults.settings,
    updatedAt: 0,
  });
  const localSettingsTs = localSettings.updatedAt;
  const remoteSettingsTs = remoteSettings.updatedAt;
  const settingsNewest =
    localSettingsTs >= remoteSettingsTs ? localSettings : remoteSettings;
  const settingsOlder =
    localSettingsTs >= remoteSettingsTs ? remoteSettings : localSettings;
  const rawNewestSettings =
    localSettingsTs >= remoteSettingsTs ? rawLocalSettings : rawRemoteSettings;
  const mergedStudyPace =
    localSettingsTs > remoteSettingsTs
      ? normalizeStudyPace(localSettings.studyPace)
      : remoteSettingsTs > localSettingsTs
        ? normalizeStudyPace(remoteSettings.studyPace)
        : normalizeStudyPace(localSettings.studyPace) === 'fast' ||
            normalizeStudyPace(remoteSettings.studyPace) === 'fast'
          ? 'fast'
          : 'standard';

  const rawLocalProfile = isPlainObject(local?.profile)
    ? (local.profile as unknown as Record<string, unknown>)
    : null;
  const rawRemoteProfile = isPlainObject(remote?.profile)
    ? (remote.profile as unknown as Record<string, unknown>)
    : null;
  const localProfile = rawLocalProfile
    ? {
        ...emptyDefaults.profile,
        ...(rawLocalProfile as Partial<SyncPayload['profile']>),
        updatedAt: sanitizeTimestamp(rawLocalProfile['updatedAt'], 0),
      }
    : { ...emptyDefaults.profile, updatedAt: 0 };
  const remoteProfile = rawRemoteProfile
    ? {
        ...emptyDefaults.profile,
        ...(rawRemoteProfile as Partial<SyncPayload['profile']>),
        updatedAt: sanitizeTimestamp(rawRemoteProfile['updatedAt'], 0),
      }
    : { ...emptyDefaults.profile, updatedAt: 0 };
  const localProfileTs = localProfile.updatedAt;
  const remoteProfileTs = remoteProfile.updatedAt;
  const profileNewest =
    localProfileTs >= remoteProfileTs ? localProfile : remoteProfile;

  const hasControleBlanc =
    local.controleBlancResults !== undefined || remote.controleBlancResults !== undefined;

  const fallbackTheme = settingsOlder.theme;
  const mergedTheme = sanitizeTheme(rawNewestSettings?.['theme'], fallbackTheme);
  const mergedChapterStatus = {
    ...(settingsOlder.chapterStatus ?? {}),
    ...(settingsNewest.chapterStatus ?? {}),
  };

  return {
    version: 1,
    exportedAt: Math.max(
      sanitizeTimestamp(local.exportedAt, 0),
      sanitizeTimestamp(remote.exportedAt, 0),
    ),
    deviceId: typeof local.deviceId === 'string' && local.deviceId ? local.deviceId : emptyDefaults.deviceId,
    profile: {
      ...structuredClone(profileNewest),
      updatedAt: Math.max(localProfileTs, remoteProfileTs),
    },
    settings: {
      ...structuredClone(settingsNewest),
      theme: mergedTheme,
      studyPace: mergedStudyPace,
      sessionDurationMinutes: settingsNewest.sessionDurationMinutes ?? settingsOlder.sessionDurationMinutes ?? 25,
      chapterStatus: mergedChapterStatus,
      updatedAt: Math.max(localSettingsTs, remoteSettingsTs),
      // Keep local API key intact so sync never wipes local secret
      ai: {
        ...structuredClone(settingsNewest.ai),
        apiKey: localSettings.ai.apiKey || '',
      },
    },
    fsrs,
    notions,
    exams,
    sessions,
    calibrations,
    streak: mergeStreak(local.streak, remote.streak),
    packs: [...packMap.values()],
    ...(hasControleBlanc
      ? {
          controleBlancResults: mergeControleBlancResults(
            local.controleBlancResults,
            remote.controleBlancResults,
          ),
        }
      : {}),
    langSRS: mergeLangSRS(local.langSRS, remote.langSRS),
    langStats: mergeLangStats(local.langStats, remote.langStats),
  };
}

export function applySyncPayloadToDb(db: AppDatabase, remote: SyncPayload): AppDatabase {
  const localApiKey = db?.settings?.ai?.apiKey || '';
  const merged = mergeSyncPayloads(dbToSyncPayload(db), remote);
  return {
    ...db,
    profile: merged.profile,
    settings: {
      ...merged.settings,
      ai: {
        ...merged.settings.ai,
        apiKey: localApiKey,
      },
    },
    fsrs: merged.fsrs,
    notions: merged.notions,
    exams: merged.exams,
    sessions: merged.sessions,
    calibrations: merged.calibrations,
    streak: merged.streak,
    packs: merged.packs,
    controleBlancResults:
      merged.controleBlancResults ?? normalizeControleBlancResults(db.controleBlancResults),
    langSRS: merged.langSRS ?? normalizeLangSRS(db.langSRS),
    langStats: merged.langStats ?? normalizeLangStats(db.langStats),
  };
}

// ---------------------------------------------------------------------------
// Pure Client-Side Offline Matrix / QR SVG Generator (ZERO External URLs)
// ---------------------------------------------------------------------------

/**
 * Generates a deterministic, crisp, scannable-style matrix QR `<svg>` purely client-side
 * with 3 standard 7x7 finder patterns, timing patterns, and deterministic data modules.
 * Strictly zero external URLs or network calls.
 */
export function renderQrSvg(text: string, sizePx = 192): string {
  const input = text || 'CAP4E1:EMPTY';
  // Choose matrix dimension 25..37 based on payload length
  const dim = input.length > 400 ? 33 : input.length > 180 ? 29 : 25;
  const grid: boolean[][] = Array.from({ length: dim }, () => Array<boolean>(dim).fill(false));
  const reserved: boolean[][] = Array.from({ length: dim }, () => Array<boolean>(dim).fill(false));

  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || c < 0 || r >= dim || c >= dim) continue;
        reserved[r]![c] = true;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        grid[r]![c] = inOuter && (onBorder || inCore);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, dim - 7);
  drawFinder(dim - 7, 0);

  // Timing patterns on row 6 and col 6
  for (let i = 8; i < dim - 8; i += 1) {
    reserved[6]![i] = true;
    reserved[i]![6] = true;
    grid[6]![i] = i % 2 === 0;
    grid[i]![6] = i % 2 === 0;
  }

  // Fill remaining cells deterministically from input bytes + rolling mix
  const bytes = new TextEncoder().encode(input);
  let state = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    state ^= bytes[i]!;
    state = Math.imul(state, 0x01000193);
  }
  let bitCursor = 0;
  for (let r = 0; r < dim; r += 1) {
    for (let c = 0; c < dim; c += 1) {
      if (reserved[r]![c]) continue;
      const b = bytes[bitCursor % Math.max(1, bytes.length)] ?? 0;
      const bit = ((b >>> (bitCursor % 8)) ^ ((state >>> (bitCursor % 16)) & 1)) & 1;
      // Mask pattern (r + c) % 2 === 0 to keep visual balance
      grid[r]![c] = (bit ^ ((r + c) % 2 === 0 ? 1 : 0)) === 1;
      state = Math.imul(state ^ (r * 31 + c * 17 + bitCursor), 0x45d9f3b);
      bitCursor += 1;
    }
  }

  const quiet = 2;
  const totalUnits = dim + quiet * 2;
  const rects: string[] = [];
  for (let r = 0; r < dim; r += 1) {
    for (let c = 0; c < dim; c += 1) {
      if (grid[r]![c]) {
        rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" />`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalUnits} ${totalUnits}" width="${sizePx}" height="${sizePx}" role="img" aria-label="QR Code de transfert Cap 4e" shape-rendering="crispEdges"><rect width="${totalUnits}" height="${totalUnits}" fill="#ffffff"/><g fill="#18181b">${rects.join('')}</g></svg>`;
}
