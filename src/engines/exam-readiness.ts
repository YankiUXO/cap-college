import type { ContentIndex } from '../core/content-index';
import type { ExamPlan } from '../core/types';
import type { AppDatabase } from '../storage/db';

export const SOLID_MASTERY_THRESHOLD = 60;

export interface ExamReadinessResult {
  /** 0..100 integer readiness percentage: Math.round(averageMastery). */
  percent: number;
  /** Unique exam notions with seen === true and masteryScore >= SOLID_MASTERY_THRESHOLD. */
  solidCount: number;
  /** Unique exam notions with seen === true. */
  seenCount: number;
  /** Total deduplicated notion count across exam.chapterIds. */
  totalNotions: number;
  /** 0..100 1-decimal mean mastery over all unique exam notions (unseen = 0). */
  averageMastery: number;
}

/**
 * Collects all unique notion IDs covered by a list of chapter IDs,
 * deduplicating both chapters and shared notions across chapters.
 */
export function collectExamNotionIds(
  chapterIds: readonly string[],
  index: ContentIndex,
): string[] {
  const uniqueNotions = new Set<string>();
  const seenChapters = new Set<string>();

  for (const rawChId of chapterIds) {
    if (typeof rawChId !== 'string' || !rawChId || seenChapters.has(rawChId)) continue;
    seenChapters.add(rawChId);

    const ch = index.getChapter(rawChId);
    let addedForChapter = 0;

    if (ch && Array.isArray(ch.notions)) {
      for (const nid of ch.notions) {
        if (typeof nid === 'string' && nid.trim()) {
          uniqueNotions.add(nid.trim());
          addedForChapter += 1;
        }
      }
    }

    for (const node of index.getNotionsForChapter(rawChId)) {
      if (node?.id) {
        uniqueNotions.add(node.id);
        addedForChapter += 1;
      }
    }

    if (addedForChapter === 0 && ch?.defaultNotion) {
      uniqueNotions.add(ch.defaultNotion);
    }
  }

  return [...uniqueNotions];
}

/**
 * Unified Exam Readiness computation shared across HomeView, ProgressView,
 * and Parent analytics so every surface reports the exact same integer %.
 */
export function computeExamReadiness(
  exam: ExamPlan,
  db: AppDatabase,
  index: ContentIndex,
): ExamReadinessResult {
  const notionIds = collectExamNotionIds(exam?.chapterIds ?? [], index);
  const totalNotions = notionIds.length;

  if (totalNotions === 0) {
    return {
      percent: 0,
      solidCount: 0,
      seenCount: 0,
      totalNotions: 0,
      averageMastery: 0,
    };
  }

  let seenCount = 0;
  let solidCount = 0;
  let masterySum = 0;

  for (const nid of notionIds) {
    const np = db.notions?.[nid];
    const isSeen = Boolean(np?.seen);
    const mastery =
      isSeen && typeof np?.masteryScore === 'number' && Number.isFinite(np.masteryScore)
        ? Math.max(0, Math.min(100, np.masteryScore))
        : 0;

    if (isSeen) seenCount += 1;
    if (mastery >= SOLID_MASTERY_THRESHOLD) solidCount += 1;
    masterySum += mastery;
  }

  const rawAverage = masterySum / totalNotions;
  const averageMastery = Math.round(rawAverage * 10) / 10;
  const percent = Math.max(0, Math.min(100, Math.round(rawAverage)));

  return {
    percent,
    solidCount,
    seenCount,
    totalNotions,
    averageMastery,
  };
}
