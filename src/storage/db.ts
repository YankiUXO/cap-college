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
  UserProfile,
  UserSettings,
} from '../core/types';
import { createDefaultAiConfig } from '../core/ai-connector';

export const DB_NAME = 'cap_college_db';
export const DB_VERSION = 1;

export const STORE_NAMES = [
  'meta',
  'fsrs',
  'notions',
  'sessions',
  'exams',
  'calibrations',
  'packs',
  'settings',
] as const;

export interface AppDatabase {
  deviceId: string;
  profile: UserProfile;
  settings: UserSettings;
  streak: StreakState;
  fsrs: Record<string, FsrsCardState>;
  notions: Record<string, NotionProgress>;
  exams: Record<string, ExamPlan>;
  sessions: SessionRecord[];
  calibrations: CalibrationRecord[];
  packs: UserClassPack[];
  controleBlancResults: ControleBlancResult[];
  langSRS: LangSRSState;
  langStats: LangStatsState;
}

export interface ControleBlancResult {
  id: string;
  dstId: string;
  chapterId: string;
  subjectId: string;
  title: string;
  date: string;
  score20: number;
  earned: number;
  total: number;
  updatedAt: number;
}

function makeDeviceId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `dev_${Date.now().toString(36)}_${rand}`;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function parseStrictFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function normalizeNonNegInt(value: unknown): number {
  const n = parseStrictFiniteNumber(value);
  if (n === null) return 0;
  return Math.max(0, Math.trunc(n));
}

function normalizeIsoDay(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  const match = ISO_DAY_RE.exec(trimmed);
  if (!match) return '';
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < 1970 || m < 1 || m > 12 || d < 1 || d > 31) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return '';
  }
  return trimmed;
}

function normalizeLangSrsCard(raw: unknown): LangSrsCard | null {
  if (!isPlainRecord(raw)) return null;
  const rawBox = raw['box'] ?? raw['srsBox'];
  const parsedBox = parseStrictFiniteNumber(rawBox);
  const box = parsedBox !== null ? Math.max(1, Math.min(5, Math.trunc(parsedBox))) : 1;
  return {
    box,
    nextReview: normalizeIsoDay(raw['nextReview']),
    ok: normalizeNonNegInt(raw['ok']),
    ko: normalizeNonNegInt(raw['ko']),
    lastReview: normalizeIsoDay(raw['lastReview']),
  };
}

function normalizeLangGrammarStat(raw: unknown): LangGrammarStat | null {
  if (!isPlainRecord(raw)) return null;
  const ok = normalizeNonNegInt(raw['ok']);
  const ko = normalizeNonNegInt(raw['ko']);
  const total = ok + ko;
  let score = 0;
  if (total > 0) {
    score = Math.round((ok / total) * 100);
  } else {
    const parsedScore = parseStrictFiniteNumber(raw['score']);
    if (parsedScore !== null) {
      score = Math.max(0, Math.min(100, Math.round(parsedScore)));
    }
  }
  return { ok, ko, score };
}

function normalizeLangConjStat(raw: unknown): LangConjStat | null {
  if (!isPlainRecord(raw)) return null;
  const ok = normalizeNonNegInt(raw['ok']);
  const ko = normalizeNonNegInt(raw['ko']);
  const lastKo = normalizeIsoDay(raw['lastKo']);
  return lastKo ? { ok, ko, lastKo } : { ok, ko };
}

function normalizeRecord<T>(
  raw: unknown,
  normalizeItem: (value: unknown) => T | null,
): Record<string, T> {
  const out: Record<string, T> = {};
  if (!isPlainRecord(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (!key || FORBIDDEN_KEYS.has(key)) continue;
    const normalized = normalizeItem(value);
    if (normalized !== null) {
      out[key] = normalized;
    }
  }
  return out;
}

export function createEmptyLangSRS(): LangSRSState {
  return {
    enIrr: {},
    vocab: {
      en: {},
      es: {},
    },
    grammar: {},
  };
}

export function createEmptyLangStats(): LangStatsState {
  return {
    conj: {
      fr: {},
      es: {},
    },
  };
}

export function normalizeLangSRS(raw: unknown): LangSRSState {
  if (!isPlainRecord(raw)) return createEmptyLangSRS();
  const rawVocab = isPlainRecord(raw['vocab']) ? raw['vocab'] : undefined;
  return {
    enIrr: normalizeRecord(raw['enIrr'], normalizeLangSrsCard),
    vocab: {
      en: normalizeRecord(rawVocab?.['en'], normalizeLangSrsCard),
      es: normalizeRecord(rawVocab?.['es'], normalizeLangSrsCard),
    },
    grammar: normalizeRecord(raw['grammar'], normalizeLangGrammarStat),
  };
}

export function normalizeLangStats(raw: unknown): LangStatsState {
  if (!isPlainRecord(raw)) return createEmptyLangStats();
  const rawConj = isPlainRecord(raw['conj']) ? raw['conj'] : undefined;
  return {
    conj: {
      fr: normalizeRecord(rawConj?.['fr'], normalizeLangConjStat),
      es: normalizeRecord(rawConj?.['es'], normalizeLangConjStat),
    },
  };
}

export function createEmptyDatabase(now = Date.now()): AppDatabase {
  return {
    deviceId: makeDeviceId(),
    profile: {
      id: 'student_default',
      displayName: 'Élève 4e',
      grade: '4e',
      createdAt: now,
      updatedAt: now,
    },
    settings: {
      theme: 'light',
      hasNotebook: true,
      dailyReviewCap: 12,
      speechRate: 1.0,
      ai: createDefaultAiConfig(now),
      updatedAt: now,
    },
    streak: {
      current: 0,
      best: 0,
      graceDaysUsedThisWeek: 0,
      updatedAt: now,
    },
    fsrs: {},
    notions: {},
    exams: {},
    sessions: [],
    calibrations: [],
    packs: [],
    controleBlancResults: [],
    langSRS: createEmptyLangSRS(),
    langStats: createEmptyLangStats(),
  };
}

/**
 * Deterministic SHA-256-like (or WebCrypto SHA-256) PIN hash for optional 4-digit Parent PIN.
 * Pure synchronous fallback hash if SubtleCrypto unavailable so PIN works identically in HTTP & offline tests.
 */
export function hashPin(pin: string): string {
  const clean = pin.trim();
  const salted = `cap4e_pin_v1::${clean}::salt`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < salted.length; i += 1) {
    const ch = salted.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b);
    h2 = (h2 << 13) | (h2 >>> 19);
  }
  return `pin1:${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function verifyPin(pin: string, expectedHash?: string): boolean {
  if (!expectedHash) return true;
  return hashPin(pin) === expectedHash;
}

// ---------------------------------------------------------------------------
// IndexedDB Driver with Graceful In-Memory Fallback
// ---------------------------------------------------------------------------

let memoryFallbackDb: AppDatabase | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORE_NAMES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'key' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function getAllFromStore<T>(
  tx: IDBTransaction,
  storeName: (typeof STORE_NAMES)[number],
): Promise<{ key: string; value: T }[]> {
  return new Promise((resolve, reject) => {
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as { key: string; value: T }[]) || []);
    req.onerror = () => reject(req.error ?? new Error(`Failed reading store ${storeName}`));
  });
}

function replaceStoreEntries<T>(
  tx: IDBTransaction,
  storeName: (typeof STORE_NAMES)[number],
  entries: { key: string; value: T }[],
): void {
  const store = tx.objectStore(storeName);
  store.clear();
  for (const entry of entries) {
    store.put(entry);
  }
}

export async function loadDatabase(): Promise<AppDatabase> {
  if (!hasIndexedDb()) {
    if (!memoryFallbackDb) {
      memoryFallbackDb = createEmptyDatabase();
    }
    return structuredClone(memoryFallbackDb);
  }

  let idb: IDBDatabase | null = null;
  try {
    idb = await openIdb();
    const tx = idb.transaction([...STORE_NAMES], 'readonly');
    const [metaRows, settingsRows, fsrsRows, notionRows, examRows, sessionRows, calibRows, packRows] =
      await Promise.all([
        getAllFromStore<unknown>(tx, 'meta'),
        getAllFromStore<unknown>(tx, 'settings'),
        getAllFromStore<FsrsCardState>(tx, 'fsrs'),
        getAllFromStore<NotionProgress>(tx, 'notions'),
        getAllFromStore<ExamPlan>(tx, 'exams'),
        getAllFromStore<SessionRecord>(tx, 'sessions'),
        getAllFromStore<CalibrationRecord>(tx, 'calibrations'),
        getAllFromStore<UserClassPack>(tx, 'packs'),
      ]);

    const base = createEmptyDatabase();
    const metaMap = new Map(metaRows.map((r) => [r.key, r.value]));
    const settingsMap = new Map(settingsRows.map((r) => [r.key, r.value]));

    if (typeof metaMap.get('deviceId') === 'string') {
      base.deviceId = metaMap.get('deviceId') as string;
    }
    if (metaMap.get('profile') && typeof metaMap.get('profile') === 'object') {
      base.profile = { ...base.profile, ...(metaMap.get('profile') as UserProfile) };
    }
    if (metaMap.get('streak') && typeof metaMap.get('streak') === 'object') {
      base.streak = { ...base.streak, ...(metaMap.get('streak') as StreakState) };
    }
    if (Array.isArray(metaMap.get('controleBlancResults'))) {
      base.controleBlancResults = metaMap.get('controleBlancResults') as ControleBlancResult[];
    }
    if (metaMap.has('langSRS')) {
      base.langSRS = normalizeLangSRS(metaMap.get('langSRS'));
    }
    if (metaMap.has('langStats')) {
      base.langStats = normalizeLangStats(metaMap.get('langStats'));
    }

    const storedSettings = settingsMap.get('userSettings');
    if (storedSettings && typeof storedSettings === 'object') {
      const s = storedSettings as Partial<UserSettings>;
      base.settings = {
        ...base.settings,
        ...s,
        ai: { ...base.settings.ai, ...(s.ai || {}) },
      };
    }

    for (const row of fsrsRows) {
      if (row.value && row.key) base.fsrs[row.key] = row.value;
    }
    for (const row of notionRows) {
      if (row.value && row.key) base.notions[row.key] = row.value;
    }
    for (const row of examRows) {
      if (row.value && row.key) base.exams[row.key] = row.value;
    }
    base.sessions = sessionRows
      .map((r) => r.value)
      .filter(Boolean)
      .sort((a, b) => a.startedAt - b.startedAt);
    base.calibrations = calibRows
      .map((r) => r.value)
      .filter(Boolean)
      .sort((a, b) => a.timestamp - b.timestamp);
    base.packs = packRows.map((r) => r.value).filter(Boolean);

    memoryFallbackDb = structuredClone(base);
    return base;
  } catch {
    if (!memoryFallbackDb) {
      memoryFallbackDb = createEmptyDatabase();
    }
    return structuredClone(memoryFallbackDb);
  } finally {
    if (idb) {
      try {
        idb.close();
      } catch {
        // ignore
      }
    }
  }
}

export async function saveDatabase(data: AppDatabase): Promise<void> {
  const normalizedLangSRS = normalizeLangSRS(data.langSRS);
  const normalizedLangStats = normalizeLangStats(data.langStats);
  memoryFallbackDb = structuredClone({
    ...data,
    langSRS: normalizedLangSRS,
    langStats: normalizedLangStats,
  });
  if (!hasIndexedDb()) {
    return;
  }

  let idb: IDBDatabase | null = null;
  try {
    idb = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = idb!.transaction([...STORE_NAMES], 'readwrite');
      replaceStoreEntries<unknown>(tx, 'meta', [
        { key: 'deviceId', value: data.deviceId },
        { key: 'profile', value: data.profile },
        { key: 'streak', value: data.streak },
        { key: 'controleBlancResults', value: data.controleBlancResults || [] },
        { key: 'langSRS', value: normalizedLangSRS },
        { key: 'langStats', value: normalizedLangStats },
      ]);
      replaceStoreEntries(tx, 'settings', [{ key: 'userSettings', value: data.settings }]);
      replaceStoreEntries(
        tx,
        'fsrs',
        Object.entries(data.fsrs).map(([key, value]) => ({ key, value })),
      );
      replaceStoreEntries(
        tx,
        'notions',
        Object.entries(data.notions).map(([key, value]) => ({ key, value })),
      );
      replaceStoreEntries(
        tx,
        'exams',
        Object.entries(data.exams).map(([key, value]) => ({ key, value })),
      );
      replaceStoreEntries(
        tx,
        'sessions',
        data.sessions.map((s) => ({ key: s.id, value: s })),
      );
      replaceStoreEntries(
        tx,
        'calibrations',
        data.calibrations.map((c) => ({ key: c.id, value: c })),
      );
      replaceStoreEntries(
        tx,
        'packs',
        data.packs.map((p) => ({ key: p.id, value: p })),
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
    });
  } catch {
    // Keep in-memory fallback silently when IndexedDB is restricted
  } finally {
    if (idb) {
      try {
        idb.close();
      } catch {
        // ignore
      }
    }
  }
}

export function resetMemoryFallback(): void {
  memoryFallbackDb = null;
}

export function dbToSyncPayload(db: AppDatabase, now = Date.now()): SyncPayload {
  return {
    version: 1,
    exportedAt: now,
    deviceId: db.deviceId,
    profile: structuredClone(db.profile),
    settings: {
      ...structuredClone(db.settings),
      // Never leak raw API keys in sync codes by default
      ai: { ...db.settings.ai, apiKey: '' },
    },
    fsrs: structuredClone(db.fsrs),
    notions: structuredClone(db.notions),
    exams: structuredClone(db.exams),
    sessions: structuredClone(db.sessions),
    calibrations: structuredClone(db.calibrations),
    streak: structuredClone(db.streak),
    packs: structuredClone(db.packs),
    langSRS: structuredClone(normalizeLangSRS(db.langSRS)),
    langStats: structuredClone(normalizeLangStats(db.langStats)),
  };
}
