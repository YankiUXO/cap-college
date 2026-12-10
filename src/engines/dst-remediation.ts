/**
 * Post-DST remediation engine — F17.
 *
 * Turns per-question Contrôle blanc grading outcomes into:
 *  1. a per-notion recap (earned / total points, status acquis / fragile / à revoir),
 *  2. the list of failed notions to target in a short "Réviser mes erreurs" mini-session,
 *  3. a pure database update injecting the DST evidence into `db.notions` (attempts /
 *     correct / mastery via `applyCardOutcomeToNotion`) and failed notions into `db.fsrs`
 *     (lapse → scheduled for a near review via `reviewFsrsItem`).
 *
 * Self-assessed essays whose rubric is still empty (`status: 'pending'`) carry no evidence
 * and are excluded from the stats.
 */
import type { NotionProgress, SubjectId } from '../core/types';
import type { AppDatabase } from '../storage/db';
import { applyCardOutcomeToNotion } from './card-flow';
import { reviewFsrsItem } from './fsrs';

export type DstOutcomeStatus = 'good' | 'part' | 'bad' | 'pending';

export interface DstQuestionOutcome {
  notionId: string;
  chapterId: string;
  subjectId: SubjectId | string;
  earned: number;
  maxPts: number;
  status: DstOutcomeStatus;
  answered: boolean;
}

export type NotionRecapStatus = 'acquis' | 'fragile' | 'a_revoir';

export interface NotionRecapEntry {
  notionId: string;
  label: string;
  chapterId: string;
  subjectId: SubjectId | string;
  questionCount: number;
  correctCount: number;
  unansweredCount: number;
  earned: number;
  total: number;
  ratio: number;
  status: NotionRecapStatus;
}

export interface DstRemediationSummary {
  /** Per-notion recap sorted from weakest to strongest. */
  entries: NotionRecapEntry[];
  /** Notions below the mastery threshold, weakest first. */
  failedNotionIds: string[];
  /** Notions solidly acquired in this DST. */
  strongNotionIds: string[];
  /** Raw graded outcomes (pending essays excluded) used for DB injection. */
  outcomes: DstQuestionOutcome[];
}

export interface ComputeRemediationOptions {
  resolveLabel?: (notionId: string) => string | undefined;
  /** ratio >= acquiredThreshold → 'acquis' (default 0.8). */
  acquiredThreshold?: number;
  /** ratio >= fragileThreshold → 'fragile' (default 0.5), below → 'a_revoir'. */
  fragileThreshold?: number;
}

/** Max number of notions targeted by one remediation mini-session. */
export const MAX_REMEDIATION_NOTIONS = 6;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isSafeNotionId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.trim() !== '' &&
    !FORBIDDEN_KEYS.has(id) &&
    !Object.hasOwn(Object.prototype, id)
  );
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeDstRemediation(
  outcomes: readonly DstQuestionOutcome[],
  opts: ComputeRemediationOptions = {},
): DstRemediationSummary {
  const acquired = opts.acquiredThreshold ?? 0.8;
  const fragile = opts.fragileThreshold ?? 0.5;
  const byNotion = new Map<string, NotionRecapEntry>();
  const graded: DstQuestionOutcome[] = [];

  for (const o of outcomes) {
    if (!o || !isSafeNotionId(o.notionId)) continue;
    if (o.status === 'pending') continue;
    const maxPts = Number.isFinite(o.maxPts) && o.maxPts > 0 ? o.maxPts : 0;
    if (maxPts <= 0) continue;
    const earned = Math.max(0, Math.min(maxPts, Number.isFinite(o.earned) ? o.earned : 0));
    graded.push({ ...o, earned, maxPts });

    let entry = byNotion.get(o.notionId);
    if (!entry) {
      entry = {
        notionId: o.notionId,
        label: opts.resolveLabel?.(o.notionId) || o.notionId,
        chapterId: o.chapterId,
        subjectId: o.subjectId,
        questionCount: 0,
        correctCount: 0,
        unansweredCount: 0,
        earned: 0,
        total: 0,
        ratio: 0,
        status: 'a_revoir',
      };
      byNotion.set(o.notionId, entry);
    }
    entry.questionCount += 1;
    if (o.status === 'good' || (maxPts > 0 && earned / maxPts >= acquired)) {
      entry.correctCount += 1;
    }
    if (!o.answered) entry.unansweredCount += 1;
    entry.earned = round2(entry.earned + earned);
    entry.total = round2(entry.total + maxPts);
  }

  const entries = Array.from(byNotion.values()).map((e) => {
    const roundedRatio = round2(e.total > 0 ? e.earned / e.total : 0);
    const status: NotionRecapStatus =
      roundedRatio >= acquired ? 'acquis' : roundedRatio >= fragile ? 'fragile' : 'a_revoir';
    return { ...e, ratio: roundedRatio, status };
  });

  entries.sort(
    (a, b) => a.ratio - b.ratio || b.total - a.total || a.notionId.localeCompare(b.notionId),
  );

  return {
    entries,
    failedNotionIds: entries.filter((e) => e.status !== 'acquis').map((e) => e.notionId),
    strongNotionIds: entries.filter((e) => e.status === 'acquis').map((e) => e.notionId),
    outcomes: graded,
  };
}

/** Notions to target in the remediation mini-session (weakest first, capped). */
export function pickRemediationNotionIds(
  summary: Pick<DstRemediationSummary, 'failedNotionIds'>,
  max = MAX_REMEDIATION_NOTIONS,
): string[] {
  const safeMax = Number.isFinite(max) ? Math.max(1, Math.trunc(max)) : MAX_REMEDIATION_NOTIONS;
  return summary.failedNotionIds.slice(0, safeMax);
}

/**
 * Pure DB update: returns a NEW database where DST evidence is injected.
 * - `db.notions`: every graded question counts as one autonomy attempt
 *   (`correct` when `status === 'good'` or partial credit `>= 80%`) through `applyCardOutcomeToNotion`.
 * - `db.fsrs`: each failed notion records one lapse (`correct: false`), pulling the
 *   notion back into the daily review queue.
 */
export function applyDstRemediationToDb(
  db: AppDatabase,
  summary: Pick<DstRemediationSummary, 'outcomes' | 'failedNotionIds'>,
  todayIso: string,
  now = Date.now(),
): AppDatabase {
  const next = structuredClone(db);
  if (!next.notions || typeof next.notions !== 'object' || Array.isArray(next.notions)) {
    next.notions = {};
  }
  if (!next.fsrs || typeof next.fsrs !== 'object' || Array.isArray(next.fsrs)) {
    next.fsrs = {};
  }
  for (const o of summary.outcomes) {
    if (!o || !isSafeNotionId(o.notionId)) continue;
    const prev: NotionProgress | undefined = Object.hasOwn(next.notions, o.notionId)
      ? next.notions[o.notionId]
      : undefined;
    const isSuccess =
      o.status === 'good' ||
      (Number.isFinite(o.maxPts) &&
        o.maxPts > 0 &&
        Number.isFinite(o.earned) &&
        o.earned / o.maxPts >= 0.8);
    next.notions[o.notionId] = applyCardOutcomeToNotion(
      prev,
      {
        notionId: o.notionId,
        chapterId: o.chapterId,
        subjectId: o.subjectId as NotionProgress['subjectId'],
        phase: 'autonomy',
        correct: isSuccess,
      },
      todayIso,
      now,
    );
  }
  for (const notionId of new Set(summary.failedNotionIds)) {
    if (!isSafeNotionId(notionId)) continue;
    const prevFsrs = Object.hasOwn(next.fsrs, notionId) ? next.fsrs[notionId] : undefined;
    const { nextState } = reviewFsrsItem(
      prevFsrs,
      notionId,
      'notion',
      { correct: false, confidence: 'hesitant' },
      todayIso,
      now,
    );
    next.fsrs[notionId] = nextState;
  }
  return next;
}
