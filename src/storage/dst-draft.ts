/**
 * Contrôle blanc (DST) draft persistence — F14.
 *
 * Drafts are stored in `localStorage` (NOT IndexedDB, so `DB_VERSION` stays 1) under
 * `cap4e_cb_draft_v1:<dst.id>`. Every access is wrapped in try/catch so private mode,
 * quota errors, disabled storage or corrupted JSON never crash the exam UI.
 *
 * Generated (on-the-fly) DSTs are not part of the static catalog, so their full
 * `DstExam` payload is embedded in the draft (`generatedDst`) to allow a faithful
 * restore after a page reload. The `attemptSeed` is persisted too so that option
 * shuffles (`prepareQuestion`) are reproduced exactly and stored answer indices stay valid.
 */
import type { DstExam } from '../core/types';

export const DST_DRAFT_PREFIX = 'cap4e_cb_draft_v1:';
export const DST_DRAFT_VERSION = 1;
/** Max number of generated-DST drafts kept (oldest pruned first) to bound storage usage. */
export const MAX_GENERATED_DRAFTS = 5;

export interface DstDraft {
  v: typeof DST_DRAFT_VERSION;
  dstId: string;
  title: string;
  subjectId: string;
  chapterId: string;
  attemptSeed: string;
  /** Question ids of the DST at save time — used to reject drafts of a modified DST. */
  questionIds: string[];
  answers: Record<number, unknown>;
  essayRubricScores: Record<number, Record<number, number>>;
  answeredCount: number;
  totalQuestions: number;
  remainingSec?: number;
  timerEnabled?: boolean;
  savedAt: number;
  generatedDst?: DstExam;
}

export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

function resolveStorage(storage?: DraftStorage | null): DraftStorage | null {
  if (storage) return storage;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    // Accessing localStorage can throw (e.g. sandboxed iframes / disabled cookies)
    return null;
  }
}

export function dstDraftKey(dstId: string): string {
  return `${DST_DRAFT_PREFIX}${dstId}`;
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

const NON_NEG_INT_KEY_RE = /^\d+$/;

function parseNonNegIntKey(k: string): number | null {
  if (!NON_NEG_INT_KEY_RE.test(k)) return null;
  const idx = Number(k);
  return Number.isSafeInteger(idx) ? idx : null;
}

function sanitizeIndexedRecord(raw: unknown): Record<number, unknown> {
  const out: Record<number, unknown> = {};
  if (!isPlainRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const idx = parseNonNegIntKey(k);
    if (idx === null) continue;
    if (v === undefined || v === null) continue;
    out[idx] = v;
  }
  return out;
}

function sanitizeRubricMap(raw: unknown): Record<number, Record<number, number>> {
  const out: Record<number, Record<number, number>> = {};
  if (!isPlainRecord(raw)) return out;
  for (const [qk, crits] of Object.entries(raw)) {
    const qIdx = parseNonNegIntKey(qk);
    if (qIdx === null || !isPlainRecord(crits)) continue;
    const inner: Record<number, number> = {};
    for (const [ck, score] of Object.entries(crits)) {
      const cIdx = parseNonNegIntKey(ck);
      if (cIdx === null) continue;
      if (typeof score !== 'number' || !Number.isFinite(score) || score < 0) continue;
      inner[cIdx] = score;
    }
    if (Object.keys(inner).length > 0) out[qIdx] = inner;
  }
  return out;
}

function isValidGeneratedDst(raw: unknown, expectedDstId: string): raw is DstExam {
  return (
    isPlainRecord(raw) &&
    typeof raw['id'] === 'string' &&
    raw['id'].length > 0 &&
    raw['id'] === expectedDstId &&
    typeof raw['title'] === 'string' &&
    typeof raw['chapterId'] === 'string' &&
    typeof raw['subjectId'] === 'string' &&
    Array.isArray(raw['questions']) &&
    (raw['questions'] as unknown[]).length > 0 &&
    (raw['questions'] as unknown[]).every(isPlainRecord)
  );
}

/** Validates and normalizes an arbitrary parsed value into a `DstDraft` (or `null`). */
export function parseDstDraft(raw: unknown): DstDraft | null {
  if (!isPlainRecord(raw)) return null;
  if (raw['v'] !== DST_DRAFT_VERSION) return null;
  const dstId = raw['dstId'];
  const attemptSeed = raw['attemptSeed'];
  if (typeof dstId !== 'string' || dstId.length === 0) return null;
  if (typeof attemptSeed !== 'string' || attemptSeed.length === 0) return null;
  const questionIds = Array.isArray(raw['questionIds'])
    ? (raw['questionIds'] as unknown[]).map((q) => String(q ?? ''))
    : [];
  const rawTotalQuestions = raw['totalQuestions'];
  const rawAnsweredCount = raw['answeredCount'];
  const rawSavedAt = raw['savedAt'];
  const rawRemainingSec = raw['remainingSec'];
  const generatedDst = isValidGeneratedDst(raw['generatedDst'], dstId)
    ? raw['generatedDst']
    : undefined;
  if (raw['generatedDst'] !== undefined && !generatedDst) return null;

  return {
    v: DST_DRAFT_VERSION,
    dstId,
    title: typeof raw['title'] === 'string' ? raw['title'] : dstId,
    subjectId: typeof raw['subjectId'] === 'string' ? raw['subjectId'] : '',
    chapterId: typeof raw['chapterId'] === 'string' ? raw['chapterId'] : '',
    attemptSeed,
    questionIds,
    answers: sanitizeIndexedRecord(raw['answers']),
    essayRubricScores: sanitizeRubricMap(raw['essayRubricScores']),
    answeredCount:
      typeof rawAnsweredCount === 'number' &&
      Number.isFinite(rawAnsweredCount) &&
      rawAnsweredCount >= 0
        ? Math.trunc(rawAnsweredCount)
        : 0,
    totalQuestions:
      typeof rawTotalQuestions === 'number' &&
      Number.isFinite(rawTotalQuestions) &&
      rawTotalQuestions >= 0
        ? Math.trunc(rawTotalQuestions)
        : questionIds.length,
    remainingSec:
      typeof rawRemainingSec === 'number' &&
      Number.isFinite(rawRemainingSec) &&
      rawRemainingSec >= 0
        ? Math.trunc(rawRemainingSec)
        : undefined,
    timerEnabled: raw['timerEnabled'] === true,
    savedAt:
      typeof rawSavedAt === 'number' && Number.isFinite(rawSavedAt) && rawSavedAt > 0
        ? rawSavedAt
        : 0,
    generatedDst,
  };
}

/** Loads a draft for `dstId`; corrupted entries are removed and `null` is returned. */
export function loadDstDraft(dstId: string, storage?: DraftStorage | null): DstDraft | null {
  const store = resolveStorage(storage);
  if (!store || !dstId) return null;
  let rawText: string | null = null;
  try {
    rawText = store.getItem(dstDraftKey(dstId));
  } catch {
    return null;
  }
  if (!rawText) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    clearDstDraft(dstId, store);
    return null;
  }
  const draft = parseDstDraft(parsed);
  if (!draft || draft.dstId !== dstId) {
    clearDstDraft(dstId, store);
    return null;
  }
  return draft;
}

export function clearDstDraft(dstId: string, storage?: DraftStorage | null): void {
  const store = resolveStorage(storage);
  if (!store || !dstId) return;
  try {
    store.removeItem(dstDraftKey(dstId));
  } catch {
    // ignore storage failures
  }
}

/** Lists every valid draft, most recently saved first. Corrupted entries are skipped. */
export function listDstDrafts(storage?: DraftStorage | null): DstDraft[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  const ids: string[] = [];
  try {
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key && key.startsWith(DST_DRAFT_PREFIX)) {
        ids.push(key.slice(DST_DRAFT_PREFIX.length));
      }
    }
  } catch {
    return [];
  }
  const drafts: DstDraft[] = [];
  for (const id of ids) {
    const d = loadDstDraft(id, store);
    if (d) drafts.push(d);
  }
  return drafts.sort((a, b) => b.savedAt - a.savedAt);
}

function pruneGeneratedDrafts(store: DraftStorage, keepDstId: string): void {
  const generated = listDstDrafts(store).filter((d) => d.generatedDst && d.dstId !== keepDstId);
  // keepDstId counts as one slot
  const overflow = generated.length - (MAX_GENERATED_DRAFTS - 1);
  if (overflow <= 0) return;
  const oldestFirst = generated.slice().sort((a, b) => a.savedAt - b.savedAt);
  for (const d of oldestFirst.slice(0, overflow)) {
    clearDstDraft(d.dstId, store);
  }
}

/**
 * Persists a draft. Returns `true` on success, `false` when storage is unavailable or full.
 * On a quota error, stale generated drafts are pruned and the write is retried once.
 */
export function saveDstDraft(draft: DstDraft, storage?: DraftStorage | null): boolean {
  const store = resolveStorage(storage);
  if (!store || !draft.dstId) return false;
  let serialized: string;
  try {
    serialized = JSON.stringify(draft);
  } catch {
    return false;
  }
  if (draft.generatedDst) {
    pruneGeneratedDrafts(store, draft.dstId);
  }
  try {
    store.setItem(dstDraftKey(draft.dstId), serialized);
    return true;
  } catch {
    // Quota exceeded: drop every other generated draft and retry once
    try {
      for (const d of listDstDrafts(store)) {
        if (d.generatedDst && d.dstId !== draft.dstId) clearDstDraft(d.dstId, store);
      }
      store.setItem(dstDraftKey(draft.dstId), serialized);
      return true;
    } catch {
      return false;
    }
  }
}

/** A draft can be restored onto `dst` only if its question ids still match exactly. */
export function isDraftCompatible(
  draft: DstDraft,
  dst: Pick<DstExam, 'id' | 'questions'>,
): boolean {
  if (!dst || !Array.isArray(dst.questions)) return false;
  if (draft.dstId !== dst.id) return false;
  if (draft.questionIds.length !== dst.questions.length) return false;
  return dst.questions.every(
    (q, idx) => Boolean(q) && typeof q === 'object' && String(q.id ?? '') === draft.questionIds[idx],
  );
}
