import type { CardPhase, NotionProgress, StudyPace } from '../core/types';

export const GUIDED_PHASES: readonly CardPhase[] = [
  'amorce',
  'worked_example',
  'fading',
  'paper_pencil',
  'revision_sheet',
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
  revision_sheet: 'Fiche de révision',
};

/**
 * Determines the starting phase for a notion:
 * - Standard pace: unseen or fragile (`!seen || masteryScore < 45`) -> `'amorce'` (problem-first, never cold flashcard);
 *   already seen & solidifying -> `'autonomy'` directly.
 * - Fast pace (« Bon élève / Défi »): unseen notion -> `'autonomy'` (direct positioning test);
 *   if a previous attempt failed and mastery remains `< 45` -> falls back to `'amorce'` (guided support);
 *   otherwise -> `'autonomy'`.
 */
export function getInitialPhase(
  progress?: NotionProgress | null,
  pace: StudyPace = 'standard',
): CardPhase {
  if (pace === 'fast') {
    if (!progress || !progress.seen) {
      return 'autonomy';
    }
    const hadFailure = progress.attempts > 0 && progress.correct < progress.attempts;
    if (hadFailure && progress.masteryScore < 45) {
      return 'amorce';
    }
    return 'autonomy';
  }
  if (!progress || !progress.seen || progress.masteryScore < 45) {
    return 'amorce';
  }
  return 'autonomy';
}

/**
 * Hard Invariant (Q5 / PROJECT.md §3):
 * Confidence calibration ("Sûr / Hésitant / Au hasard") is requested ONLY on
 * `'autonomy'` and `'flashcard_recall'` — NEVER on guided phases (`amorce`, `worked_example`, `fading`, `paper_pencil`, `revision_sheet`).
 */
export function requiresConfidenceCalibration(phase: CardPhase): boolean {
  return phase === 'autonomy' || phase === 'flashcard_recall';
}

export function isGuidedPhase(phase: CardPhase): boolean {
  return (
    phase === 'amorce' ||
    phase === 'worked_example' ||
    phase === 'fading' ||
    phase === 'paper_pencil' ||
    phase === 'revision_sheet'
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
 * In `pace === 'fast'`, strong autonomy/positioning wins accelerate mastery and Tier 3–4 progression,
 * while a failed positioning test keeps mastery below 45 to trigger guided fallback.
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
    pace?: StudyPace;
  },
  todayIso: string,
  now = Date.now(),
): NotionProgress {
  const pace: StudyPace = meta.pace ?? 'standard';
  const wasUnseen = !prev || !prev.seen || prev.attempts === 0;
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
    const delta =
      pace === 'fast'
        ? passed === 3
          ? 24
          : passed === 2
            ? 16
            : -5
        : passed === 3
          ? 20
          : passed === 2
            ? 12
            : -5;
    base.masteryScore = Math.max(10, Math.min(100, base.masteryScore + delta));
    if (pace === 'fast') {
      if (base.masteryScore >= 82) {
        base.currentTier = 4;
      } else if (base.masteryScore >= 60 && base.currentTier < 3) {
        base.currentTier = 3;
      } else if (base.masteryScore >= 40 && base.currentTier < 2) {
        base.currentTier = 2;
      }
    } else if (base.masteryScore >= 75 && base.currentTier < 4) {
      base.currentTier = (base.currentTier + 1) as 1 | 2 | 3 | 4;
    }
    return base;
  }

  if (meta.correct !== undefined) {
    base.attempts += 1;
    if (meta.correct) {
      base.correct += 1;
      if (pace === 'fast') {
        if (meta.phase === 'autonomy' && wasUnseen) {
          // Passed direct positioning test -> skip guided phase and jump directly to Tier 3!
          base.masteryScore = Math.min(100, Math.max(base.masteryScore + 28, 60));
        } else {
          const fastGain = meta.phase === 'autonomy' ? 24 : meta.phase === 'fading' ? 16 : 12;
          base.masteryScore = Math.min(100, base.masteryScore + fastGain);
        }
        if (base.masteryScore >= 82) {
          base.currentTier = 4;
        } else if (base.masteryScore >= 60 && base.currentTier < 3) {
          base.currentTier = 3;
        } else if (base.masteryScore >= 40 && base.currentTier < 2) {
          base.currentTier = 2;
        }
      } else {
        const gain = meta.phase === 'autonomy' ? 18 : meta.phase === 'fading' ? 14 : 10;
        base.masteryScore = Math.min(100, base.masteryScore + gain);
        if (meta.skippedToTest) {
          base.masteryScore = Math.max(base.masteryScore, 55);
          if (base.currentTier < 2) base.currentTier = 2;
        }
        if (base.masteryScore >= 75 && base.currentTier < 4) {
          base.currentTier = (base.currentTier + 1) as 1 | 2 | 3 | 4;
        } else if (base.masteryScore >= 45 && base.currentTier < 2) {
          base.currentTier = 2;
        }
      }
    } else {
      const drop = meta.phase === 'amorce' ? 0 : 10;
      base.masteryScore = Math.max(15, base.masteryScore - drop);
      if (pace === 'fast' && wasUnseen) {
        // Failed positioning test -> keep mastery low so guided support activates cleanly
        base.masteryScore = Math.min(base.masteryScore, 20);
      }
    }
  }

  return base;
}
