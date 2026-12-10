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

function parseSafeIsoParts(isoDate: unknown): [number, number, number] {
  if (typeof isoDate === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (Number.isFinite(y) && Number.isFinite(mo) && Number.isFinite(d) && y >= 1970 && y <= 9999 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return [y, mo, d];
      }
    }
  }
  const fallback = isoToday();
  const parts = fallback.split('-').map(Number);
  return [parts[0] || 2026, parts[1] || 1, parts[2] || 1];
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = parseSafeIsoParts(isoDate);
  const safeDays =
    typeof days === 'number' && Number.isFinite(days)
      ? Math.max(-36500, Math.min(36500, Math.round(days)))
      : 1;
  const dt = new Date(Date.UTC(y, m - 1, d + safeDays));
  if (Number.isNaN(dt.getTime())) {
    return isoToday();
  }
  return dt.toISOString().slice(0, 10);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [ay, am, ad] = parseSafeIsoParts(fromIso);
  const [by, bm, bd] = parseSafeIsoParts(toIso);
  const ta = Date.UTC(ay, am - 1, ad);
  const tb = Date.UTC(by, bm - 1, bd);
  const diff = Math.round((tb - ta) / 86_400_000);
  return Number.isFinite(diff) ? diff : 0;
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
  const safeToday =
    typeof todayIso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(todayIso.trim())
      ? todayIso.trim().slice(0, 10)
      : isoToday();
  const safeNow = typeof now === 'number' && Number.isFinite(now) && now >= 0 ? Math.trunc(now) : Date.now();
  const initial = createInitialFsrsState(id, kind, safeToday, safeNow);
  const base: FsrsCardState =
    prev && typeof prev === 'object'
      ? {
          id: typeof prev.id === 'string' && prev.id ? prev.id : initial.id,
          kind:
            prev.kind === 'method' ||
            prev.kind === 'notion' ||
            prev.kind === 'vocab' ||
            prev.kind === 'flash'
              ? prev.kind
              : initial.kind,
          stability:
            typeof prev.stability === 'number' && Number.isFinite(prev.stability) && prev.stability >= 0
              ? prev.stability
              : initial.stability,
          difficulty:
            typeof prev.difficulty === 'number' && Number.isFinite(prev.difficulty)
              ? Math.max(1, Math.min(10, prev.difficulty))
              : initial.difficulty,
          elapsedDays:
            typeof prev.elapsedDays === 'number' &&
            Number.isFinite(prev.elapsedDays) &&
            prev.elapsedDays >= 0
              ? prev.elapsedDays
              : initial.elapsedDays,
          scheduledDays:
            typeof prev.scheduledDays === 'number' &&
            Number.isFinite(prev.scheduledDays) &&
            prev.scheduledDays >= 0
              ? prev.scheduledDays
              : initial.scheduledDays,
          reps:
            typeof prev.reps === 'number' && Number.isFinite(prev.reps) && prev.reps >= 0
              ? Math.trunc(prev.reps)
              : initial.reps,
          lapses:
            typeof prev.lapses === 'number' && Number.isFinite(prev.lapses) && prev.lapses >= 0
              ? Math.trunc(prev.lapses)
              : initial.lapses,
          state:
            prev.state === 'new' ||
            prev.state === 'learning' ||
            prev.state === 'review' ||
            prev.state === 'relearning'
              ? prev.state
              : initial.state,
          dueDate:
            typeof prev.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(prev.dueDate.trim())
              ? prev.dueDate.trim().slice(0, 10)
              : initial.dueDate,
          ...(typeof prev.lastReviewDate === 'string' &&
          /^\d{4}-\d{2}-\d{2}/.test(prev.lastReviewDate.trim())
            ? { lastReviewDate: prev.lastReviewDate.trim().slice(0, 10) }
            : {}),
          overconfidenceCount:
            typeof prev.overconfidenceCount === 'number' &&
            Number.isFinite(prev.overconfidenceCount) &&
            prev.overconfidenceCount >= 0
              ? Math.trunc(prev.overconfidenceCount)
              : initial.overconfidenceCount,
          updatedAt:
            typeof prev.updatedAt === 'number' && Number.isFinite(prev.updatedAt) && prev.updatedAt >= 0
              ? Math.trunc(prev.updatedAt)
              : initial.updatedAt,
        }
      : initial;

  const elapsed = base.lastReviewDate ? Math.max(0, diffDaysIso(base.lastReviewDate, safeToday)) : 0;

  const isOverconfident = input.confidence === 'sure' && !input.correct;
  const isLuckyGuess = input.confidence === 'guess' && input.correct;

  let stability = base.stability;
  let difficulty = base.difficulty;
  const reps = base.reps + 1;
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
    const retrievabilityBonus = elapsed > 0 ? Math.min(0.6, (elapsed / Math.max(2, stability)) * 0.35) : 0;
    const factor = 1.9 + (10 - difficulty) * 0.14 + retrievabilityBonus;
    stability = Math.min(180, Math.max(2, Number((Math.max(1, stability) * factor).toFixed(2))));
  }

  const safeStability = Number.isFinite(stability) && stability > 0 ? stability : 1;
  const safeDifficulty = Number.isFinite(difficulty) ? Math.max(1, Math.min(10, difficulty)) : 5;
  const scheduledDays = Math.max(1, Math.round(safeStability));
  const dueDate = addDaysIso(safeToday, scheduledDays);

  return {
    nextState: {
      id: base.id,
      kind: base.kind,
      stability: safeStability,
      difficulty: safeDifficulty,
      elapsedDays: elapsed,
      scheduledDays,
      reps,
      lapses,
      state,
      dueDate,
      lastReviewDate: safeToday,
      overconfidenceCount,
      updatedAt: safeNow,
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
  const limit = Number.isFinite(dailyCap) && dailyCap >= 0 ? Math.trunc(dailyCap) : 12;
  const cap = Math.max(1, Math.min(40, limit || 12));
  const due = Object.values(items || {}).filter(
    (item) => item && typeof item.dueDate === 'string' && item.dueDate <= todayIso,
  );

  const scoreItem = (item: FsrsCardState): number => {
    let score = 0;
    const overdueDays = Math.max(0, diffDaysIso(item.dueDate, todayIso));
    score += Math.min(30, overdueDays * 2);
    score += (Number.isFinite(item.overconfidenceCount) ? item.overconfidenceCount : 0) * 50;
    if (item.state === 'relearning') score += 25;
    if (typeof item.id === 'string') {
      for (const prefix of priorityPrefixes) {
        if (item.id === prefix || item.id.startsWith(`${prefix}:`)) {
          score += 80;
          break;
        }
      }
    }
    return score;
  };

  return due.sort((a, b) => scoreItem(b) - scoreItem(a)).slice(0, cap);
}
