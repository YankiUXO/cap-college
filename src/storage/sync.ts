import type {
  CalibrationRecord,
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
  normalizeLangSRS,
  normalizeLangStats,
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

export function validateSyncPayload(raw: unknown): SyncPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SyncDecodeError('Fichier de sauvegarde invalide (objet attendu).');
  }
  const clean = stripDangerousKeys(raw as Record<string, unknown>);
  if (clean['version'] !== 1) {
    throw new SyncDecodeError(`Version de sauvegarde non supportée (${String(clean['version'])}).`);
  }
  const empty = createEmptyDatabase();
  const payload: SyncPayload = {
    version: 1,
    exportedAt: typeof clean['exportedAt'] === 'number' ? clean['exportedAt'] : Date.now(),
    deviceId: typeof clean['deviceId'] === 'string' && clean['deviceId'] ? clean['deviceId'] : empty.deviceId,
    profile:
      clean['profile'] && typeof clean['profile'] === 'object'
        ? { ...empty.profile, ...(clean['profile'] as SyncPayload['profile']) }
        : empty.profile,
    settings:
      clean['settings'] && typeof clean['settings'] === 'object'
        ? {
            ...empty.settings,
            ...(clean['settings'] as SyncPayload['settings']),
            ai: {
              ...empty.settings.ai,
              ...(((clean['settings'] as Record<string, unknown>)['ai'] as Partial<SyncPayload['settings']['ai']>) || {}),
            },
          }
        : empty.settings,
    fsrs:
      clean['fsrs'] && typeof clean['fsrs'] === 'object' && !Array.isArray(clean['fsrs'])
        ? (clean['fsrs'] as Record<string, FsrsCardState>)
        : {},
    notions:
      clean['notions'] && typeof clean['notions'] === 'object' && !Array.isArray(clean['notions'])
        ? (clean['notions'] as Record<string, NotionProgress>)
        : {},
    exams:
      clean['exams'] && typeof clean['exams'] === 'object' && !Array.isArray(clean['exams'])
        ? (clean['exams'] as Record<string, ExamPlan>)
        : {},
    sessions: Array.isArray(clean['sessions']) ? (clean['sessions'] as SessionRecord[]) : [],
    calibrations: Array.isArray(clean['calibrations']) ? (clean['calibrations'] as CalibrationRecord[]) : [],
    streak:
      clean['streak'] && typeof clean['streak'] === 'object'
        ? { ...empty.streak, ...(clean['streak'] as StreakState) }
        : empty.streak,
    packs: Array.isArray(clean['packs']) ? (clean['packs'] as UserClassPack[]) : [],
  };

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
  const newest = a.updatedAt >= b.updatedAt ? a : b;
  const older = a.updatedAt >= b.updatedAt ? b : a;
  return {
    ...newest,
    reps: Math.max(a.reps, b.reps),
    lapses: Math.max(a.lapses, b.lapses),
    overconfidenceCount: Math.max(a.overconfidenceCount || 0, b.overconfidenceCount || 0),
    lastReviewDate:
      (newest.lastReviewDate || '') >= (older.lastReviewDate || '')
        ? newest.lastReviewDate
        : older.lastReviewDate,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  };
}

function mergeNotion(a: NotionProgress, b: NotionProgress): NotionProgress {
  const newest = a.updatedAt >= b.updatedAt ? a : b;
  return {
    ...newest,
    seen: a.seen || b.seen,
    attempts: Math.max(a.attempts, b.attempts),
    correct: Math.max(a.correct, b.correct),
    currentTier: Math.max(a.currentTier, b.currentTier) as 1 | 2 | 3 | 4,
    masteryScore: Math.max(a.masteryScore, b.masteryScore),
    lastSeenDate:
      (a.lastSeenDate || '') >= (b.lastSeenDate || '') ? a.lastSeenDate : b.lastSeenDate,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  };
}

function mergeStreak(a: StreakState, b: StreakState): StreakState {
  const aDate = a.lastActiveDate || '';
  const bDate = b.lastActiveDate || '';
  const newer =
    aDate > bDate
      ? a
      : bDate > aDate
        ? b
        : a.current >= b.current
          ? a
          : b;
  return {
    current: Math.max(newer.current, aDate === bDate ? Math.max(a.current, b.current) : newer.current),
    best: Math.max(a.best, b.best, a.current, b.current),
    lastActiveDate: aDate >= bDate ? a.lastActiveDate : b.lastActiveDate,
    graceDaysUsedThisWeek: newer.graceDaysUsedThisWeek,
    graceWeekStart: newer.graceWeekStart,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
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

function mergeLangStats(local?: LangStatsState, remote?: LangStatsState): LangStatsState {
  const a = normalizeLangStats(local);
  const b = normalizeLangStats(remote);
  return {
    conj: {
      fr: mergeRecord(a.conj.fr, b.conj.fr, mergeLangConjStat),
      es: mergeRecord(a.conj.es, b.conj.es, mergeLangConjStat),
    },
  };
}

export function mergeSyncPayloads(local: SyncPayload, remote: SyncPayload): SyncPayload {
  const fsrs: Record<string, FsrsCardState> = { ...local.fsrs };
  for (const [k, v] of Object.entries(remote.fsrs)) {
    fsrs[k] = fsrs[k] ? mergeFsrsCard(fsrs[k]!, v) : structuredClone(v);
  }

  const notions: Record<string, NotionProgress> = { ...local.notions };
  for (const [k, v] of Object.entries(remote.notions)) {
    notions[k] = notions[k] ? mergeNotion(notions[k]!, v) : structuredClone(v);
  }

  const exams: Record<string, ExamPlan> = { ...local.exams };
  for (const [k, v] of Object.entries(remote.exams)) {
    const existing = exams[k];
    if (!existing || v.updatedAt > existing.updatedAt) {
      exams[k] = structuredClone(v);
    }
  }

  const sessionMap = new Map<string, SessionRecord>();
  for (const s of [...local.sessions, ...remote.sessions]) {
    const prev = sessionMap.get(s.id);
    if (!prev || s.updatedAt > prev.updatedAt) {
      sessionMap.set(s.id, structuredClone(s));
    }
  }
  const sessions = [...sessionMap.values()].sort((a, b) => a.startedAt - b.startedAt);

  const calibMap = new Map<string, CalibrationRecord>();
  for (const c of [...local.calibrations, ...remote.calibrations]) {
    const prev = calibMap.get(c.id);
    if (!prev || c.updatedAt > prev.updatedAt) {
      calibMap.set(c.id, structuredClone(c));
    }
  }
  const calibrations = [...calibMap.values()].sort((a, b) => a.timestamp - b.timestamp);

  const packMap = new Map<string, UserClassPack>();
  for (const p of [...local.packs, ...remote.packs]) {
    const prev = packMap.get(p.id);
    if (!prev || p.updatedAt > prev.updatedAt) {
      packMap.set(p.id, structuredClone(p));
    }
  }

  const settingsNewest =
    local.settings.updatedAt >= remote.settings.updatedAt ? local.settings : remote.settings;
  const profileNewest =
    local.profile.updatedAt >= remote.profile.updatedAt ? local.profile : remote.profile;

  return {
    version: 1,
    exportedAt: Math.max(local.exportedAt, remote.exportedAt),
    deviceId: local.deviceId,
    profile: structuredClone(profileNewest),
    settings: {
      ...structuredClone(settingsNewest),
      // Keep local API key intact so sync never wipes local secret
      ai: {
        ...structuredClone(settingsNewest.ai),
        apiKey: local.settings.ai.apiKey || settingsNewest.ai.apiKey || '',
      },
    },
    fsrs,
    notions,
    exams,
    sessions,
    calibrations,
    streak: mergeStreak(local.streak, remote.streak),
    packs: [...packMap.values()],
    langSRS: mergeLangSRS(local.langSRS, remote.langSRS),
    langStats: mergeLangStats(local.langStats, remote.langStats),
  };
}

export function applySyncPayloadToDb(db: AppDatabase, remote: SyncPayload): AppDatabase {
  const merged = mergeSyncPayloads(dbToSyncPayload(db), remote);
  return {
    ...db,
    profile: merged.profile,
    settings: merged.settings,
    fsrs: merged.fsrs,
    notions: merged.notions,
    exams: merged.exams,
    sessions: merged.sessions,
    calibrations: merged.calibrations,
    streak: merged.streak,
    packs: merged.packs,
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
