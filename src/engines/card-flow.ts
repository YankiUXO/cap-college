import type { CardPhase, NotionProgress } from '../core/types';

export const GUIDED_PHASES: readonly CardPhase[] = [
  'amorce',
  'worked_example',
  'fading',
  'paper_pencil',
] as const;

export const CONFIDENCE_CALIBRATED_PHASES: readonly CardPhase[] = [
  'autonomy',
  'flashcard_recall',
] as const;

export const PHASE_LABELS: Readonly<Record<CardPhase, string>> = {
  amorce: 'Mise en situation',
  worked_example: 'Méthode & exemple',
  fading: 'À toi de compléter',
  autonomy: 'En autonomie',
  paper_pencil: 'Sur ton cahier',
  flashcard_recall: 'Rappel rapide',
};

/**
 * Determines the starting phase for a notion:
 * - Unseen or fragile (`!seen || masteryScore < 45`) -> `'amorce'` (problem-first, never cold flashcard)
 * - Already seen & solidifying -> `'autonomy'` directly
 */
export function getInitialPhase(progress?: NotionProgress | null): CardPhase {
  if (!progress || !progress.seen || progress.masteryScore < 45) {
    return 'amorce';
  }
  return 'autonomy';
}

/**
 * Hard Invariant (Q5 / PROJECT.md §3):
 * Confidence calibration ("Sûr / Hésitant / Au hasard") is requested ONLY on
 * `'autonomy'` and `'flashcard_recall'` — NEVER on guided phases (`amorce`, `worked_example`, `fading`, `paper_pencil`).
 */
export function requiresConfidenceCalibration(phase: CardPhase): boolean {
  return phase === 'autonomy' || phase === 'flashcard_recall';
}

export function isGuidedPhase(phase: CardPhase): boolean {
  return (
    phase === 'amorce' ||
    phase === 'worked_example' ||
    phase === 'fading' ||
    phase === 'paper_pencil'
  );
}

/**
 * Whether the discreet "Je maîtrise déjà → tester direct" shortcut is shown.
 * Available on guided teaching phases (`amorce`, `worked_example`, `fading`).
 */
export function canSkipToDirectTest(phase: CardPhase): boolean {
  return phase === 'amorce' || phase === 'worked_example' || phase === 'fading';
}

/**
 * Computes the next adaptive phase when moving through a guided notion sequence.
 */
export function getNextGuidedPhase(
  current: CardPhase,
  opts: { hasFading: boolean; hasNotebook: boolean; hasPaperPencil: boolean },
): CardPhase | null {
  if (current === 'amorce') return 'worked_example';
  if (current === 'worked_example') {
    if (opts.hasFading) return 'fading';
    return opts.hasNotebook && opts.hasPaperPencil ? 'paper_pencil' : 'autonomy';
  }
  if (current === 'fading') {
    return opts.hasNotebook && opts.hasPaperPencil ? 'paper_pencil' : 'autonomy';
  }
  return null;
}

/**
 * Updates NotionProgress after completing a card.
 * Enforces that any unseen notion becomes `seen = true` once viewed/completed.
 */
export function applyCardOutcomeToNotion(
  prev: NotionProgress | undefined,
  meta: {
    notionId: string;
    chapterId: string;
    subjectId: NotionProgress['subjectId'];
    phase: CardPhase;
    correct?: boolean;
    selfCheckPassedCount?: number;
    skippedToTest?: boolean;
  },
  todayIso: string,
  now = Date.now(),
): NotionProgress {
  const base: NotionProgress = prev
    ? { ...prev }
    : {
        notionId: meta.notionId,
        chapterId: meta.chapterId,
        subjectId: meta.subjectId,
        seen: false,
        attempts: 0,
        correct: 0,
        currentTier: 1,
        masteryScore: 0,
        updatedAt: now,
      };

  base.seen = true;
  base.lastSeenDate = todayIso;
  base.updatedAt = now;

  if (meta.phase === 'worked_example') {
    base.masteryScore = Math.max(base.masteryScore, 25);
    return base;
  }

  if (meta.phase === 'paper_pencil') {
    const passed = Math.max(0, Math.min(3, meta.selfCheckPassedCount ?? 0));
    base.attempts += 1;
    if (passed >= 2) base.correct += 1;
    const delta = passed === 3 ? 20 : passed === 2 ? 12 : -5;
    base.masteryScore = Math.max(10, Math.min(100, base.masteryScore + delta));
    if (base.masteryScore >= 75 && base.currentTier < 4) {
      base.currentTier = (base.currentTier + 1) as 1 | 2 | 3 | 4;
    }
    return base;
  }

  if (meta.correct !== undefined) {
    base.attempts += 1;
    if (meta.correct) {
      base.correct += 1;
      const gain = meta.phase === 'autonomy' ? 18 : meta.phase === 'fading' ? 14 : 10;
      base.masteryScore = Math.min(100, base.masteryScore + gain);
      if (base.masteryScore >= 75 && base.currentTier < 4) {
        base.currentTier = (base.currentTier + 1) as 1 | 2 | 3 | 4;
      } else if (base.masteryScore >= 45 && base.currentTier < 2) {
        base.currentTier = 2;
      }
    } else {
      const drop = meta.phase === 'amorce' ? 0 : 10;
      base.masteryScore = Math.max(15, base.masteryScore - drop);
    }
  }

  return base;
}
