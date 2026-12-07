import type { ConfidenceLevel, FsrsCardState } from '../core/types';

export interface FsrsReviewInput {
  correct: boolean;
  confidence: ConfidenceLevel;
}

export interface FsrsReviewResult {
  nextState: FsrsCardState;
  isOverconfident: boolean;
  isLuckyGuess: boolean;
}

export function isoToday(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const parts = isoDate.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0] || 2026, (parts[1] || 1) - 1, (parts[2] || 1) + Math.round(days)));
  return dt.toISOString().slice(0, 10);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = fromIso.slice(0, 10).split('-').map(Number);
  const b = toIso.slice(0, 10).split('-').map(Number);
  const ta = Date.UTC(a[0] || 2026, (a[1] || 1) - 1, a[2] || 1);
  const tb = Date.UTC(b[0] || 2026, (b[1] || 1) - 1, b[2] || 1);
  return Math.round((tb - ta) / 86_400_000);
}

export function createInitialFsrsState(
  id: string,
  kind: FsrsCardState['kind'],
  todayIso: string,
  now = Date.now(),
): FsrsCardState {
  return {
    id,
    kind,
    stability: 1,
    difficulty: 5,
    elapsedDays: 0,
    scheduledDays: 1,
    reps: 0,
    lapses: 0,
    state: 'new',
    dueDate: todayIso,
    overconfidenceCount: 0,
    updatedAt: now,
  };
}

/**
 * FSRS-inspired spaced repetition extended to methods/notions/vocab/flashcards,
 * tightly coupled to metacognitive confidence calibration:
 * - "sure" + wrong => Overconfidence alert (illusion of competence): sharp stability drop + priority re-review
 * - "guess" + right => Lucky guess guard: prevents false mastery (capped short stability, stays in learning)
 * - "hesitant" + right => Hard/Good stability gain
 * - "sure" + right => Strong stability growth
 */
export function reviewFsrsItem(
  prev: FsrsCardState | null | undefined,
  id: string,
  kind: FsrsCardState['kind'],
  input: FsrsReviewInput,
  todayIso: string,
  now = Date.now(),
): FsrsReviewResult {
  const base = prev ? { ...prev } : createInitialFsrsState(id, kind, todayIso, now);
  const elapsed = base.lastReviewDate ? Math.max(0, diffDaysIso(base.lastReviewDate, todayIso)) : 0;

  const isOverconfident = input.confidence === 'sure' && !input.correct;
  const isLuckyGuess = input.confidence === 'guess' && input.correct;

  let stability = base.stability;
  let difficulty = base.difficulty;
  let reps = base.reps + 1;
  let lapses = base.lapses;
  let state: FsrsCardState['state'] = base.state;
  let overconfidenceCount = base.overconfidenceCount || 0;

  if (!input.correct) {
    lapses += 1;
    state = base.reps > 0 ? 'relearning' : 'learning';
    if (isOverconfident) {
      overconfidenceCount += 1;
      // Illusion of competence: bring back tomorrow & raise difficulty noticeably
      difficulty = Math.min(10, Number((difficulty + 1.1).toFixed(2)));
      stability = 0.8;
    } else {
      difficulty = Math.min(10, Number((difficulty + 0.6).toFixed(2)));
      stability = Math.max(1, Number((stability * 0.35).toFixed(2)));
    }
  } else if (isLuckyGuess) {
    // Guard against false mastery on a lucky guess
    state = 'learning';
    difficulty = Math.min(10, Number((difficulty + 0.25).toFixed(2)));
    stability = Math.min(1.5, Math.max(1, Number((stability * 0.75).toFixed(2))));
  } else if (input.confidence === 'hesitant') {
    state = base.reps >= 1 ? 'review' : 'learning';
    difficulty = Math.max(1, Number((difficulty - 0.1).toFixed(2)));
    const factor = 1.45 + (10 - difficulty) * 0.08;
    stability = Math.min(120, Math.max(1.5, Number((Math.max(1, stability) * factor).toFixed(2))));
  } else {
    // Sure + correct => full FSRS growth
    state = 'review';
    difficulty = Math.max(1, Number((difficulty - 0.35).toFixed(2)));
    const retrievabilityBonus = elapsed > 0 ? Math.min(0.6, elapsed / Math.max(2, stability) * 0.35) : 0;
    const factor = 1.9 + (10 - difficulty) * 0.14 + retrievabilityBonus;
    stability = Math.min(180, Math.max(2, Number((Math.max(1, stability) * factor).toFixed(2))));
  }

  const scheduledDays = Math.max(1, Math.round(stability));
  const dueDate = addDaysIso(todayIso, scheduledDays);

  return {
    nextState: {
      id: base.id,
      kind: base.kind,
      stability,
      difficulty,
      elapsedDays: elapsed,
      scheduledDays,
      reps,
      lapses,
      state,
      dueDate,
      lastReviewDate: todayIso,
      overconfidenceCount,
      updatedAt: now,
    },
    isOverconfident,
    isLuckyGuess,
  };
}

/**
 * Selects due FSRS reviews capped at `dailyCap` (anti-backlog wall),
 * prioritizing items linked to upcoming exam chapters and overconfidence flags.
 */
export function selectDueItems(
  items: Record<string, FsrsCardState>,
  todayIso: string,
  dailyCap = 12,
  priorityPrefixes: ReadonlySet<string> = new Set(),
): FsrsCardState[] {
  const cap = Math.max(1, Math.min(40, Math.round(dailyCap || 12)));
  const due = Object.values(items).filter((item) => item && item.dueDate <= todayIso);

  const scoreItem = (item: FsrsCardState): number => {
    let score = 0;
    const overdueDays = Math.max(0, diffDaysIso(item.dueDate, todayIso));
    score += Math.min(30, overdueDays * 2);
    score += (item.overconfidenceCount || 0) * 50;
    if (item.state === 'relearning') score += 25;
    for (const prefix of priorityPrefixes) {
      if (item.id === prefix || item.id.startsWith(`${prefix}:`)) {
        score += 80;
        break;
      }
    }
    return score;
  };

  return due.sort((a, b) => scoreItem(b) - scoreItem(a)).slice(0, cap);
}
