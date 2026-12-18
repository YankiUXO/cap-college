import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isAiFeatureEnabled } from '../../core/ai-connector';
import {
  gradeQuestion,
  normalizeText,
  orderClicksToRanks,
  parseNumericInput,
  prepareQuestion,
} from '../../core/grading';
import { stripHtml } from '../../core/sanitize';
import { speakText, stopSpeech } from '../../core/speech';
import type { ConfidenceLevel, SvgAstNode } from '../../core/types';
import {
  PHASE_LABELS,
  canSkipToDirectTest,
  requiresConfidenceCalibration,
} from '../../engines/card-flow';
import { resolveProgressiveHints } from '../../engines/progressive-hints';
import type { AtomicSessionCard } from '../../engines/session-orchestrator';
import { AiTutorDrawer } from '../ai/AiTutorDrawer';
import { RichText } from '../components/RichText';
import { SvgFigure } from '../components/SvgFigure';
import { useApp } from '../state/AppContext';
import { CalculatorBadgeBar } from '../widgets/CalculatorBadgeBar';
import { QuestionInput } from './QuestionInput';

interface FeedbackState {
  correct: boolean;
  explanation: string;
  diagnostic?: string;
  expectedDisplay?: string;
  expectedInlineFigs?: Record<string, SvgAstNode>;
  overconfident?: boolean;
  luckyGuess?: boolean;
}

function scrollWindowToTop(): void {
  if (typeof window === 'undefined' || typeof window.scrollTo !== 'function') return;
  try {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  } catch {
    try {
      window.scrollTo(0, 0);
    } catch {
      // jsdom or restricted environment
    }
  }
}

function normalizeFeedbackForDedup(html?: string): string {
  if (!html) return '';
  return normalizeText(stripHtml(html));
}

function pickNonEmptyFeedback(...candidates: Array<string | undefined>): string | undefined {
  for (const c of candidates) {
    if (c && stripHtml(c).trim().length > 0) return c;
  }
  return undefined;
}

export const SessionPlayer: React.FC = () => {
  const {
    activeSession,
    db,
    contentIndex,
    recordCardCompletion,
    advanceSessionCard,
    replaceCurrentCardWithDirectTest,
    launchRound2,
    quitSession,
    navigate,
  } = useApp();

  const card: AtomicSessionCard | undefined = activeSession?.built.cards[activeSession.currentIndex];
  const sessionId = activeSession?.built.id ?? 'none';
  const isFinished = Boolean(activeSession?.finished);
  const cardKey = card ? `${sessionId}:${card.id}` : 'none';
  const scrollKey = activeSession
    ? isFinished || !card
      ? `${sessionId}:recap`
      : cardKey
    : 'none';

  const preparedQuestion = useMemo(() => {
    if (!card?.question) return null;
    return prepareQuestion(card.question, `${cardKey}:${card.question.id}`);
  }, [cardKey, card?.question]);

  const isDefiCard = Boolean(
    card &&
      (card.isChallenge ||
        activeSession?.built.mode === 'challenge' ||
        (card.question && card.question.tier >= 3)),
  );

  const currentChapter = useMemo(
    () => (card ? contentIndex.getChapter(card.chapterId) ?? undefined : undefined),
    [card, contentIndex],
  );

  const questionHints = useMemo(() => {
    if (!card?.question || !preparedQuestion) return [];
    const ch = currentChapter;
    const method = card.methodId ? contentIndex.getMethod(card.methodId) : undefined;
    return resolveProgressiveHints(
      {
        ...card.question,
        hints: preparedQuestion.hints ?? card.question.hints,
      },
      {
        chapter: ch,
        method,
        ensureTwoLevels: isDefiCard,
      },
    );
  }, [card, preparedQuestion, currentChapter, contentIndex, isDefiCard]);

  const [answer, setAnswer] = useState<unknown>(null);
  const [fadingInputs, setFadingInputs] = useState<Record<string, string>>({});
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [questionHintLevel, setQuestionHintLevel] = useState<number>(0);
  const [confidence, setConfidence] = useState<ConfidenceLevel | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  // Paper-pencil states
  const [paperRevealed, setPaperRevealed] = useState(false);
  const [selfChecks, setSelfChecks] = useState<[boolean, boolean, boolean]>([false, false, false]);

  // Flashcard states
  const [flashFlipped, setFlashFlipped] = useState(false);

  // Guided drafting skeleton & post-error quick revision sheet states
  const [draftingOpen, setDraftingOpen] = useState(false);
  const [draftingChecked, setDraftingChecked] = useState<Record<number, boolean>>({});
  const [showRevisionOverlay, setShowRevisionOverlay] = useState(false);

  // Optional contextual AI Tutor drawer state (inactive when AI is OFF)
  const [aiTutorOpen, setAiTutorOpen] = useState(false);
  const aiTutorEnabled = isAiFeatureEnabled(db.settings.ai, 'tutor');

  const cardStartRef = useRef<number>(Date.now());
  const submittedCardKeyRef = useRef<string | null>(null);
  const advancedCardKeyRef = useRef<string | null>(null);
  const enterHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});

  // Reset per-card interaction state whenever cardKey changes
  useEffect(() => {
    setAnswer(null);
    setFadingInputs({});
    setRevealedHints({});
    setQuestionHintLevel(0);
    setConfidence(null);
    setFeedback(null);
    setPaperRevealed(false);
    setSelfChecks([false, false, false]);
    setFlashFlipped(false);
    setDraftingOpen(false);
    setDraftingChecked({});
    setShowRevisionOverlay(false);
    setAiTutorOpen(false);
    cardStartRef.current = Date.now();
    submittedCardKeyRef.current = null;
    advancedCardKeyRef.current = null;
  }, [cardKey]);

  // Reset scroll to top and stop any playing audio on every card change AND recap transition
  useEffect(() => {
    stopSpeech();
    if (scrollKey !== 'none') {
      scrollWindowToTop();
    }
  }, [scrollKey]);

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, []);

  // Register a single stable window keydown listener for the Enter shortcut (F07)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      enterHandlerRef.current(e);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const elapsedSec = () => Math.max(5, Math.round((Date.now() - cardStartRef.current) / 1000));

  const solidifiedLabels = useMemo(() => {
    if (!activeSession) return [];
    const ids = [
      ...new Set(
        activeSession.completedCards
          .filter((c) => c.correct !== false)
          .map((c) => c.methodId || c.notionId),
      ),
    ];
    return ids.map((id) => {
      const m = contentIndex.getMethod(id);
      const n = contentIndex.getNotion(id);
      return m?.ifAsked || n?.label || id;
    });
  }, [activeSession, contentIndex]);

  // Clear handler before early returns so loading/recap never hold a stale card callback
  enterHandlerRef.current = () => {};

  if (!activeSession) {
    return (
      <div data-testid="session-player" className="max-w-xl mx-auto cap-card p-8 text-center">
        <p className="text-sm text-[var(--muted)]">Préparation de ta séance...</p>
      </div>
    );
  }

  // ---- SESSION RECAP (Zero /20, concrete achievements + Round 2 CTA) ----
  if (activeSession.finished || !card) {
    const completedCount = activeSession.completedCards.length;
    const isRound1 = activeSession.built.round === 1;

    return (
      <div data-testid="session-player" className="max-w-xl mx-auto cap-fade-in">
        <section
          data-testid="session-recap"
          className="cap-card-elevated p-6 sm:p-8 text-center space-y-5"
        >
          <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-bold bg-[var(--emerald-soft)] text-[var(--emerald)]">
            ✓ {isRound1 ? 'Sprint terminé !' : 'Round 2 bouclé !'}
          </div>

          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold m-0">
              Bien joué, tu as tenu le rythme !
            </h1>
            <p className="text-sm text-[var(--muted)] m-0 mt-1.5">
              {completedCount} carte{completedCount > 1 ? 's' : ''} travaillée
              {completedCount > 1 ? 's' : ''} · Série douce : {db.streak.current} jour
              {db.streak.current > 1 ? 's' : ''}
            </p>
          </div>

          <div
            data-testid="session-recap-methods"
            className="text-left rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-4 space-y-2"
          >
            <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
              Méthodes travaillées aujourd&apos;hui
            </div>
            {solidifiedLabels.length > 0 ? (
              <ul className="list-none p-0 m-0 space-y-1.5 text-sm">
                {solidifiedLabels.slice(0, 6).map((lbl, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <span className="text-[var(--emerald)] font-bold">✓</span>
                    <RichText as="span" html={lbl} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--ink-soft)] m-0">
                Tes repères de séance sont enregistrés pour tes prochains rappels FSRS.
              </p>
            )}
          </div>

          <div className="space-y-2.5 pt-1">
            {isRound1 && (
              <button
                type="button"
                data-testid="session-round2-btn"
                onClick={launchRound2}
                className="cap-btn-primary w-full py-3.5 px-6 text-base"
              >
                Encore un round (~6 min · découverte &amp; défi) →
              </button>
            )}
            <button
              type="button"
              data-testid="session-finish-btn"
              onClick={() => {
                quitSession();
                navigate('#/');
              }}
              className={`${isRound1 ? 'cap-btn-soft' : 'cap-btn-primary'} w-full py-3 px-6 text-sm`}
            >
              Terminer et revenir à l&apos;accueil
            </button>
          </div>
        </section>
      </div>
    );
  }

  const totalCards = activeSession.built.cards.length;
  const currentNum = activeSession.currentIndex + 1;
  const remainingSec = activeSession.built.cards
    .slice(activeSession.currentIndex)
    .reduce((sum, c) => sum + (c.estimatedSec ?? 60), 0);
  const remainingMinutes = Math.max(1, Math.round(remainingSec / 60));
  const needsConfidence = requiresConfidenceCalibration(card.phase);
  const showSkipBtn = canSkipToDirectTest(card.phase) && !feedback;

  const hasAnswerInput = (): boolean => {
    if (card.phase === 'fading' && card.fadingCard) {
      const keys = Object.keys(card.fadingCard.blanks);
      return keys.every((k) => (fadingInputs[k] ?? '').trim().length > 0);
    }
    if (!card.question) return true;
    const t = card.question.type;
    if (t === 'qcm' || t === 'tf') return typeof answer === 'number' && answer >= 0;
    if (t === 'multi') return Array.isArray(answer) && answer.length > 0;
    if (t === 'order') {
      const itemsLen = Array.isArray(card.question.items) ? card.question.items.length : 0;
      return Array.isArray(answer) && (itemsLen > 0 ? answer.length === itemsLen : answer.length > 0);
    }
    if (t === 'match') {
      const m = answer as Record<number, string> | null;
      return Boolean(m && Object.values(m).some((v) => v && v.trim().length > 0));
    }
    if (t === 'cloze') {
      const m = answer as Record<string, string> | null;
      return Boolean(m && Object.values(m).some((v) => v && v.trim().length > 0));
    }
    return typeof answer === 'string' && answer.trim().length > 0;
  };

  // Submit handler for amorce / autonomy / fading
  const handleSubmit = () => {
    if (feedback || submittedCardKeyRef.current === cardKey) return;
    submittedCardKeyRef.current = cardKey;

    // 1. Fading guided fill-in-the-blank card
    if (card.phase === 'fading' && card.fadingCard) {
      const fc = card.fadingCard;
      const blankKeys = Object.keys(fc.blanks);
      let allCorrect = true;
      const diagnostics: string[] = [];

      for (const k of blankKeys) {
        const spec = fc.blanks[k]!;
        const userVal = (fadingInputs[k] ?? '').trim();
        const expectedList = Array.isArray(spec.expected) ? spec.expected : [spec.expected];
        let matched = false;

        if (spec.numeric) {
          const parsedUser = parseNumericInput(userVal);
          for (const exp of expectedList) {
            const parsedExp = parseNumericInput(String(exp));
            if (
              parsedUser &&
              parsedExp &&
              Math.abs(parsedUser.value - parsedExp.value) <= (spec.tolerance ?? 0.02)
            ) {
              matched = true;
              break;
            }
          }
        }
        if (!matched) {
          const normUser = normalizeText(userVal);
          matched = expectedList.some((e) => normalizeText(String(e)) === normUser);
        }

        if (!matched) {
          allCorrect = false;
          diagnostics.push(
            `Trou (${k}) : attendu « ${expectedList[0]} ». ${spec.explanation || spec.hint}`,
          );
        }
      }

      const expectedSummary = allCorrect
        ? undefined
        : blankKeys
            .map((k) => {
              const spec = fc.blanks[k]!;
              const exp = Array.isArray(spec.expected) ? spec.expected[0] : spec.expected;
              return `(${k}) ${exp}${spec.unit ? ` ${spec.unit}` : ''}`;
            })
            .join(' · ');

      recordCardCompletion({
        card,
        correct: allCorrect,
        durationSec: elapsedSec(),
      });
      setFeedback({
        correct: allCorrect,
        explanation: allCorrect
          ? 'Super ! Tu as bien complété les étapes clés de la méthode.'
          : fc.workedExampleSummary,
        diagnostic: allCorrect
          ? undefined
          : `${diagnostics.join(' ')} ${fc.trapReminder ? `Piège : ${fc.trapReminder}` : ''}`.trim(),
        expectedDisplay: expectedSummary,
      });
      return;
    }

    // 2. Amorce or Autonomy question card
    if (card.question && preparedQuestion) {
      let gradedInput: unknown = answer;
      if (preparedQuestion.type === 'match' && answer && typeof answer === 'object') {
        const pairs = (preparedQuestion.items ?? []) as [string, string][];
        const rec = answer as Record<number, string>;
        gradedInput = pairs.map((_p, idx) => rec[idx] ?? '');
      }
      if (preparedQuestion.type === 'order' && Array.isArray(answer)) {
        const items = (preparedQuestion.items ?? []) as string[];
        gradedInput = orderClicksToRanks(answer as number[], items.length);
      }

      const res = gradeQuestion(preparedQuestion, gradedInput);
      const isCorrect = res.correct;
      const chosenConf = needsConfidence ? (confidence ?? 'hesitant') : undefined;
      const overconfident = chosenConf === 'sure' && !isCorrect;
      const luckyGuess = chosenConf === 'guess' && isCorrect;

      let diagnosticMsg: string | undefined;
      if (!isCorrect) {
        diagnosticMsg = pickNonEmptyFeedback(
          res.diagnostic,
          res.diagnosticDetail?.message,
          res.note,
          card.question.explanation,
          'Regarde bien la méthode ci-dessus pour repérer où le raisonnement a bifurqué.',
        );
      }

      const expectedDisplay =
        !isCorrect && res.expectedDisplay && res.expectedDisplay !== '—'
          ? res.expectedDisplay
          : undefined;

      recordCardCompletion({
        card,
        correct: isCorrect,
        confidence: chosenConf,
        skippedToTest: Boolean(card.isSkippedToTest),
        durationSec: elapsedSec(),
      });

      setFeedback({
        correct: isCorrect,
        explanation:
          pickNonEmptyFeedback(card.question.explanation) ?? (isCorrect ? 'Bonne réponse !' : ''),
        diagnostic: diagnosticMsg,
        expectedDisplay,
        expectedInlineFigs: card.question.inlineFigs,
        overconfident,
        luckyGuess,
      });
    }
  };

  // Guarded card advance (prevents double-skip via rapid clicks or repeated Enter)
  const handleAdvanceCard = () => {
    if (advancedCardKeyRef.current === cardKey) return;
    advancedCardKeyRef.current = cardKey;
    advanceSessionCard();
  };

  // Worked example quick advance
  const handleWorkedExampleContinue = () => {
    if (advancedCardKeyRef.current === cardKey) return;
    advancedCardKeyRef.current = cardKey;
    recordCardCompletion({ card, correct: true, durationSec: elapsedSec() });
    advanceSessionCard();
  };

  // Paper-pencil complete handler
  const handlePaperComplete = () => {
    if (advancedCardKeyRef.current === cardKey) return;
    advancedCardKeyRef.current = cardKey;
    const passed = selfChecks.filter(Boolean).length;
    recordCardCompletion({
      card,
      correct: passed >= 2,
      selfCheckPassedCount: passed,
      durationSec: elapsedSec(),
    });
    advanceSessionCard();
  };

  // Flashcard rate handler
  const handleFlashRate = (rating: 'good' | 'again') => {
    if (confidence === null) return;
    if (advancedCardKeyRef.current === cardKey) return;
    advancedCardKeyRef.current = cardKey;
    const isGood = rating === 'good';
    recordCardCompletion({
      card,
      correct: isGood,
      confidence,
      durationSec: elapsedSec(),
    });
    advanceSessionCard();
  };

  const canSubmitQuestion =
    hasAnswerInput() && (!needsConfidence || confidence !== null);

  // Enter key shortcut handler for the active card (F07)
  enterHandlerRef.current = (e: KeyboardEvent) => {
    if (
      e.key !== 'Enter' ||
      e.repeat ||
      e.isComposing ||
      e.keyCode === 229 ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.shiftKey ||
      e.defaultPrevented
    ) {
      return;
    }

    if (
      typeof document !== 'undefined' &&
      document.querySelector('[role="dialog"][aria-modal="true"]')
    ) {
      return;
    }

    const targetEl =
      e.target instanceof Element
        ? e.target
        : typeof document !== 'undefined' && document.activeElement instanceof Element
          ? document.activeElement
          : null;

    if (targetEl) {
      if (
        targetEl.closest(
          'textarea:not(:disabled), select:not(:disabled), a[href], summary, [contenteditable="true"], [contenteditable=""], [role="link"], [role="combobox"], [role="listbox"]',
        ) ||
        (targetEl instanceof HTMLElement && targetEl.isContentEditable)
      ) {
        return;
      }

      const interactiveBtn = targetEl.closest(
        'button:not(:disabled), [role="button"]:not(:disabled):not([aria-disabled="true"])',
      );
      if (interactiveBtn) {
        const testId = interactiveBtn.getAttribute('data-testid') ?? '';
        const isAlreadySelectedChoiceOrConfidence =
          interactiveBtn.getAttribute('aria-pressed') === 'true' &&
          interactiveBtn.getAttribute('role') !== 'checkbox' &&
          (testId.startsWith('confidence-') || testId.startsWith('card-option-'));
        const primaryReadyForChoiceCarveOut =
          ((card.phase === 'amorce' || card.phase === 'autonomy') &&
            !feedback &&
            canSubmitQuestion) ||
          (card.phase === 'flashcard_recall' && !flashFlipped && confidence !== null);

        if (!(isAlreadySelectedChoiceOrConfidence && primaryReadyForChoiceCarveOut)) {
          return;
        }
      }
    }

    if (aiTutorOpen) {
      return;
    }

    if (card.phase === 'worked_example' && card.workedExample) {
      e.preventDefault();
      handleWorkedExampleContinue();
      return;
    }

    if (card.phase === 'revision_sheet' && card.revisionSheet) {
      e.preventDefault();
      handleWorkedExampleContinue();
      return;
    }

    if (card.phase === 'fading' && card.fadingCard) {
      if (!feedback) {
        if (hasAnswerInput()) {
          e.preventDefault();
          handleSubmit();
        }
      } else {
        e.preventDefault();
        handleAdvanceCard();
      }
      return;
    }

    if (card.phase === 'amorce' || card.phase === 'autonomy') {
      if (!feedback) {
        if (canSubmitQuestion) {
          e.preventDefault();
          handleSubmit();
        }
      } else {
        e.preventDefault();
        handleAdvanceCard();
      }
      return;
    }

    if (card.phase === 'paper_pencil' && card.paperPencilCard) {
      if (!paperRevealed) {
        e.preventDefault();
        setPaperRevealed(true);
      } else {
        e.preventDefault();
        handlePaperComplete();
      }
      return;
    }

    if (card.phase === 'flashcard_recall' && card.flashcard) {
      if (!flashFlipped && confidence !== null) {
        e.preventDefault();
        setFlashFlipped(true);
      }
    }
  };

  const hasThreeActs = activeSession.built.cards.some((c) => typeof c.act === 'number');
  const currentAct = card.act ?? 1;

  return (
    <div data-testid="session-player" className="max-w-2xl mx-auto space-y-4 cap-fade-in">
      {/* Slim Focus Progress Bar + 3-Act Milestones */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div
            data-testid="session-progress-indicator"
            role="progressbar"
            aria-valuenow={currentNum}
            aria-valuemin={1}
            aria-valuemax={totalCards}
            className="flex-1 space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs font-bold text-[var(--muted)]">
              <span>
                Carte {currentNum} / {totalCards}
                {card.act ? ` · Acte ${card.act}/3` : ''}
              </span>
              <span>
                ~{remainingMinutes} min restante{remainingMinutes > 1 ? 's' : ''}
              </span>
            </div>
            <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${totalCards}, 1fr)` }}>
              {activeSession.built.cards.map((c, idx) => (
                <div
                  key={c.id}
                  className={`h-1.5 rounded-full transition-colors ${
                    idx < activeSession.currentIndex
                      ? 'bg-[var(--emerald)]'
                      : idx === activeSession.currentIndex
                        ? 'bg-[var(--accent)]'
                        : 'bg-[var(--surface-3)]'
                  }`}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            data-testid="card-quit-btn"
            onClick={() => {
              stopSpeech();
              quitSession();
            }}
            className="cap-btn-soft px-3 py-1.5 text-xs shrink-0"
          >
            Pause
          </button>
        </div>

        {hasThreeActs && (
          <div
            data-testid="session-acts-bar"
            className="grid grid-cols-3 gap-1.5 text-[11px] font-bold"
          >
            {(
              [
                { act: 1, label: '1. Échauffement' },
                { act: 2, label: '2. Cœur & Fiches' },
                { act: 3, label: '3. Transfert & Défi' },
              ] as const
            ).map((step) => {
              const isPast = currentAct > step.act;
              const isActive = currentAct === step.act;
              return (
                <div
                  key={step.act}
                  data-act-state={isActive ? 'active' : isPast ? 'done' : 'pending'}
                  className={`rounded-xl px-2.5 py-1 text-center border transition-colors ${
                    isActive
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40'
                      : isPast
                        ? 'bg-[var(--emerald-soft)]/70 text-[var(--emerald)] border-[var(--emerald)]/30'
                        : 'bg-[var(--surface-2)] text-[var(--muted)] border-[var(--border)]'
                  }`}
                >
                  {isPast ? '✓ ' : ''}
                  {step.label}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Atomic Action Card */}
      <article
        data-testid="session-card"
        className="cap-card-elevated p-5 sm:p-7 space-y-5"
      >
        {/* Card Header: Subject + Phase + Discreet Skip-to-Test on guided phases */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              data-testid="card-subject-badge"
              className="px-3 py-1 rounded-full text-xs font-bold bg-[var(--accent-soft)] text-[var(--accent)]"
            >
              {card.subjectName}
            </span>
            <span
              data-testid="card-phase-badge"
              data-phase={card.phase}
              className="px-3 py-1 rounded-full text-xs font-bold bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)]"
            >
              {PHASE_LABELS[card.phase]}
            </span>
            {isDefiCard && (
              <span
                data-testid="card-defi-badge"
                className="px-3 py-1 rounded-full text-xs font-bold bg-[var(--indigo-soft)] text-[var(--indigo)] border border-[var(--indigo)]/30"
              >
                {card.isChallenge || activeSession.built.mode === 'challenge'
                  ? '🏆 Défi transversal'
                  : `🏆 Défi · Niv. ${card.question?.tier ?? 3}`}
              </span>
            )}
          </div>

          {showSkipBtn && (
            <button
              type="button"
              data-testid="card-skip-to-test-btn"
              onClick={() => replaceCurrentCardWithDirectTest(card)}
              className="text-xs font-semibold text-[var(--accent)] bg-transparent border-0 cursor-pointer hover:underline"
            >
              Je maîtrise déjà → tester direct
            </button>
          )}
        </div>

        <div className="text-xs text-[var(--muted)] font-medium -mt-2">
          {card.chapterTitle}
          {card.reasonTag ? ` · ${card.reasonTag}` : ''}
        </div>

        {/* === PHASE R: REVISION SHEET (Mini Fiche de révision intégrée, ZERO confidence bar) === */}
        {card.phase === 'revision_sheet' && card.revisionSheet && (
          <div data-testid="revision-sheet-card" className="space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-extrabold uppercase tracking-wide text-[var(--accent)]">
                ⚡ Pause Fiche de révision — Avant la série d&apos;exercices
              </div>
              <h2 data-testid="card-question-prompt" className="text-lg sm:text-xl font-extrabold m-0">
                {card.revisionSheet.title}
              </h2>
            </div>

            {card.revisionSheet.fig && <SvgFigure fig={card.revisionSheet.fig} />}

            {card.revisionSheet.rules.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {card.revisionSheet.rules.map((r, rIdx) => (
                  <div
                    key={rIdx}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 space-y-1"
                  >
                    <div className="text-xs font-extrabold text-[var(--ink)]">{r.title}</div>
                    <RichText html={r.body} className="text-xs sm:text-sm text-[var(--ink-soft)]" />
                  </div>
                ))}
              </div>
            )}

            {card.revisionSheet.keyMethod && (
              <div className="rounded-xl bg-[var(--accent-soft)]/60 border border-[var(--accent)]/25 p-3.5 space-y-1">
                <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
                  Réflexe clé : <RichText as="span" html={card.revisionSheet.keyMethod.ifAsked} />
                </div>
                <RichText
                  html={card.revisionSheet.keyMethod.method}
                  className="text-xs sm:text-sm text-[var(--ink)]"
                />
              </div>
            )}

            {card.revisionSheet.trap && (
              <div className="rounded-xl bg-[var(--amber-soft)] text-[var(--amber)] px-3.5 py-2.5 text-xs sm:text-sm">
                <strong>⚠️ Piège classique :</strong>{' '}
                <RichText as="span" html={card.revisionSheet.trap} />
              </div>
            )}

            <button
              type="button"
              data-testid="card-next-btn"
              onClick={handleWorkedExampleContinue}
              className="cap-btn-primary w-full py-3.5 text-sm sm:text-base"
            >
              J&apos;ai revu l&apos;essentiel → Passer aux exercices
            </button>
          </div>
        )}

        {/* === PHASE A: WORKED EXAMPLE (1 compact screen, NEVER a wall of text) === */}
        {card.phase === 'worked_example' && card.workedExample && (
          <div className="space-y-4">
            <h2 data-testid="card-question-prompt" className="text-lg sm:text-xl font-extrabold m-0">
              <RichText as="span" html={card.workedExample.ifAsked} />
            </h2>

            <div className="rounded-2xl bg-[var(--accent-soft)]/60 border border-[var(--accent)]/25 p-4 space-y-1">
              <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
                La méthode en 1 coup d&apos;œil
              </div>
              <RichText
                html={card.workedExample.methodSteps}
                className="text-sm sm:text-base font-medium text-[var(--ink)]"
              />
            </div>

            {card.workedExample.fig && <SvgFigure fig={card.workedExample.fig} />}

            <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-4">
              <div className="text-xs font-bold uppercase tracking-wide text-[var(--emerald)] mb-1.5">
                Exemple résolu pas à pas
              </div>
              <RichText
                html={card.workedExample.exampleHtml}
                inlineFigs={card.workedExample.inlineFigs}
                className="text-sm"
              />
            </div>

            <div className="rounded-xl bg-[var(--amber-soft)] text-[var(--amber)] px-3.5 py-2.5 text-xs sm:text-sm">
              <strong>Piège classique :</strong>{' '}
              <RichText as="span" html={card.workedExample.trap} />
            </div>

            <button
              type="button"
              data-testid="card-next-btn"
              onClick={handleWorkedExampleContinue}
              className="cap-btn-primary w-full py-3.5 text-sm sm:text-base"
            >
              J&apos;ai compris, étape suivante →
            </button>
          </div>
        )}

        {/* === PHASE B: FADING (Guided fill-in-the-step) === */}
        {card.phase === 'fading' && card.fadingCard && (
          <div className="space-y-4">
            <div>
              <h2 data-testid="card-question-prompt" className="text-lg font-extrabold m-0">
                {card.fadingCard.title}
              </h2>
              <p className="text-sm text-[var(--ink-soft)] m-0 mt-1">
                {card.fadingCard.problemStatement}
              </p>
            </div>

            <div data-testid="card-input-area" className="space-y-3">
              {card.fadingCard.steps.map((step, sIdx) => {
                if (step.mode === 'shown') {
                  return (
                    <div
                      key={sIdx}
                      className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3.5 text-sm"
                    >
                      <span className="text-xs font-bold uppercase text-[var(--emerald)] block mb-0.5">
                        {step.label} (guidé)
                      </span>
                      <span>{step.content}</span>
                    </div>
                  );
                }

                const segments = step.content.split(/(\{\{\d+\}\})/g);
                const stepBlankKeys = [
                  ...new Set(
                    segments
                      .map((seg) => /^\{\{(\d+)\}\}$/.exec(seg)?.[1])
                      .filter((k): k is string => Boolean(k)),
                  ),
                ];
                return (
                  <div
                    key={sIdx}
                    className="rounded-xl bg-[var(--accent-soft)]/50 border-2 border-[var(--accent)]/40 p-3.5 text-sm space-y-2"
                  >
                    <span className="text-xs font-bold uppercase text-[var(--accent)] block">
                      {step.label} (à toi de compléter)
                    </span>
                    <div className="leading-relaxed">
                      {segments.map((seg, i) => {
                        const match = /^\{\{(\d+)\}\}$/.exec(seg);
                        if (!match) return <span key={i}>{seg}</span>;
                        const blankKey = match[1]!;
                        const blankSpec = card.fadingCard?.blanks[blankKey];
                        return (
                          <input
                            key={i}
                            type="text"
                            inputMode={blankSpec?.numeric ? 'decimal' : 'text'}
                            disabled={Boolean(feedback)}
                            value={fadingInputs[blankKey] ?? ''}
                            aria-label={`Étape à compléter ${blankKey}`}
                            placeholder={blankSpec?.numeric ? 'Nombre...' : 'Complète...'}
                            onChange={(e) =>
                              setFadingInputs((prev) => ({ ...prev, [blankKey]: e.target.value }))
                            }
                            className="inline-block min-w-28 max-w-48 mx-1 px-2.5 py-1 rounded-lg border-2 border-[var(--accent)] bg-[var(--surface)] text-[var(--ink)] text-sm font-semibold"
                          />
                        );
                      })}
                    </div>

                    {stepBlankKeys.some((k) => Boolean(card.fadingCard?.blanks[k]?.hint)) && (
                      <div className="pt-1 space-y-1.5">
                        <div className="flex flex-wrap gap-1.5">
                          {stepBlankKeys.map((blankKey) => {
                            const hintText = card.fadingCard?.blanks[blankKey]?.hint;
                            if (!hintText) return null;
                            const isOpen = Boolean(revealedHints[blankKey]);
                            const labelSuffix = stepBlankKeys.length > 1 ? ` (${blankKey})` : '';
                            return (
                              <button
                                key={blankKey}
                                type="button"
                                data-testid={`fading-hint-btn-${blankKey}`}
                                aria-expanded={isOpen}
                                onClick={() =>
                                  setRevealedHints((prev) => ({
                                    ...prev,
                                    [blankKey]: !prev[blankKey],
                                  }))
                                }
                                className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-[var(--accent)]/35 bg-[var(--surface)] text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer transition-colors"
                              >
                                {isOpen ? `Masquer l'indice${labelSuffix}` : `💡 Indice${labelSuffix}`}
                              </button>
                            );
                          })}
                        </div>
                        {stepBlankKeys.map((blankKey) => {
                          const hintText = card.fadingCard?.blanks[blankKey]?.hint;
                          if (!hintText || !revealedHints[blankKey]) return null;
                          return (
                            <div
                              key={blankKey}
                              data-testid={`fading-hint-text-${blankKey}`}
                              className="text-xs rounded-lg bg-[var(--surface)] border border-[var(--border)] px-3 py-2 text-[var(--ink-soft)]"
                            >
                              {stepBlankKeys.length > 1 && (
                                <strong className="text-[var(--accent)] mr-1">
                                  Trou ({blankKey}) :
                                </strong>
                              )}
                              <RichText as="span" html={hintText} />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {!feedback ? (
              <button
                type="button"
                data-testid="card-submit-btn"
                disabled={!hasAnswerInput()}
                onClick={handleSubmit}
                className="cap-btn-primary w-full py-3.5 text-sm sm:text-base"
              >
                Vérifier mon étape
              </button>
            ) : (
              <FeedbackSection feedback={feedback} onNext={handleAdvanceCard} />
            )}
          </div>
        )}

        {/* === PHASE C: PAPER-PENCIL COMPANION (3-point metacognitive rubric, ZERO confidence bar) === */}
        {card.phase === 'paper_pencil' && card.paperPencilCard && (
          <div data-testid="paper-pencil-card" className="space-y-4">
            <div className="rounded-xl bg-[var(--emerald-soft)] text-[var(--emerald)] px-3.5 py-2 text-xs font-bold inline-flex items-center gap-1.5">
              📓 {card.paperPencilCard.materialsHint} (~{card.paperPencilCard.estimatedMinutes} min)
            </div>

            <h2 data-testid="card-question-prompt" className="text-lg font-extrabold m-0">
              <RichText as="span" html={card.paperPencilCard.title} />
            </h2>
            <RichText
              html={card.paperPencilCard.prompt}
              className="text-sm sm:text-base text-[var(--ink-soft)] leading-relaxed"
            />

            {!paperRevealed ? (
              <button
                type="button"
                data-testid="paper-reveal-btn"
                onClick={() => setPaperRevealed(true)}
                className="cap-btn-primary w-full py-3.5 text-sm sm:text-base"
              >
                J&apos;ai rédigé sur mon cahier → voir le corrigé
              </button>
            ) : (
              <div className="space-y-4 cap-fade-in">
                <div
                  data-testid="paper-model-solution"
                  className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-4 space-y-2"
                >
                  <div className="text-xs font-bold uppercase tracking-wide text-[var(--emerald)]">
                    Corrigé modèle
                  </div>
                  <ol className="m-0 pl-5 space-y-1.5 text-sm text-[var(--ink)]">
                    {card.paperPencilCard.modelSolution.map((step, i) => (
                      <li key={i}>
                        <RichText html={step} />
                      </li>
                    ))}
                  </ol>
                  <div className="text-xs text-[var(--amber)] pt-1">
                    <strong>Piège à vérifier :</strong>{' '}
                    <RichText as="span" html={card.paperPencilCard.commonTrap} />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                    Auto-vérification en 3 points (coche ce que tu as réussi sur ton cahier) :
                  </div>
                  {card.paperPencilCard.rubric.map((item, idx) => {
                    const checked = selfChecks[idx] ?? false;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`selfcheck-item-${idx}`}
                        aria-pressed={checked}
                        onClick={() =>
                          setSelfChecks((prev) => {
                            const next: [boolean, boolean, boolean] = [...prev];
                            next[idx] = !next[idx];
                            return next;
                          })
                        }
                        className={`w-full text-left p-3 rounded-xl border-2 transition-all cursor-pointer flex items-start gap-3 ${
                          checked
                            ? 'border-[var(--emerald)] bg-[var(--emerald-soft)]/60 text-[var(--ink)]'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-soft)]'
                        }`}
                      >
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${
                            checked
                              ? 'bg-[var(--emerald)] border-[var(--emerald)] text-white'
                              : 'border-[var(--border-strong)] text-transparent'
                          }`}
                        >
                          ✓
                        </span>
                        <span className="text-sm">
                          <strong className="block">{item.label}</strong>
                          <RichText
                            as="span"
                            html={item.checkHint}
                            className="text-xs text-[var(--muted)]"
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  data-testid="paper-complete-btn"
                  onClick={handlePaperComplete}
                  className="cap-btn-primary w-full py-3.5 text-sm sm:text-base"
                >
                  Valider mon auto-vérification →
                </button>
              </div>
            )}
          </div>
        )}

        {/* === PHASE D: FLASHCARD RECALL (ONLY on already-seen notions, WITH confidence calibration) === */}
        {card.phase === 'flashcard_recall' && card.flashcard && (
          <div className="space-y-4">
            <div data-testid="card-question-prompt" className="text-lg font-extrabold">
              <RichText html={card.flashcard.front} />
            </div>

            {/* Confidence calibration BEFORE reveal (locked after flip) */}
            <ConfidenceBar
              value={confidence}
              onChange={setConfidence}
              disabled={flashFlipped}
            />

            {!flashFlipped ? (
              <div className="space-y-2">
                {confidence === null && (
                  <p
                    data-testid="flashcard-confidence-hint"
                    className="text-xs text-[var(--muted)] text-center m-0"
                  >
                    Choisis d&apos;abord ton niveau de confiance ci-dessus pour retourner la carte.
                  </p>
                )}
                <button
                  type="button"
                  data-testid="flashcard-flip-btn"
                  disabled={confidence === null}
                  onClick={() => {
                    if (confidence === null) return;
                    setFlashFlipped(true);
                  }}
                  className="cap-btn-primary w-full py-3.5 text-sm sm:text-base"
                >
                  Retourner la carte
                </button>
              </div>
            ) : (
              <div className="space-y-4 cap-fade-in">
                <div
                  data-testid="flashcard-back"
                  className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-4 text-sm sm:text-base"
                >
                  <RichText html={card.flashcard.back} />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    data-testid="flashcard-rate-again"
                    onClick={() => handleFlashRate('again')}
                    className="cap-btn-soft py-3 text-sm text-[var(--rose)] border-[var(--rose)]/30"
                  >
                    À revoir vite
                  </button>
                  <button
                    type="button"
                    data-testid="flashcard-rate-good"
                    onClick={() => handleFlashRate('good')}
                    className="cap-btn-primary py-3 text-sm"
                  >
                    Je l&apos;avais ! ✓
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* === PHASE E: AMORCE (guided, NO confidence) OR AUTONOMY (WITH confidence calibration) === */}
        {(card.phase === 'amorce' || card.phase === 'autonomy') && card.question && preparedQuestion && (
          <div className="space-y-4">
            {card.question.context && (
              <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-3.5 py-2.5 text-sm text-[var(--ink-soft)]">
                <RichText html={card.question.context} inlineFigs={card.question.inlineFigs} />
              </div>
            )}

            <div data-testid="card-question-prompt" className="text-base sm:text-lg font-bold leading-snug">
              <RichText html={card.question.prompt} inlineFigs={card.question.inlineFigs} />
            </div>

            {preparedQuestion.audio && (
              <button
                type="button"
                data-testid="audio-play-btn"
                onClick={() =>
                  speakText(preparedQuestion.audio!.text, preparedQuestion.audio!.lang, {
                    rate: db.settings.speechRate,
                  })
                }
                className="cap-btn-soft px-3.5 py-2 text-xs"
              >
                🔊 Écouter l&apos;audio
              </button>
            )}

            {card.question.fig && <SvgFigure fig={card.question.fig} />}

            {/* Wave 2: Automatic collège calculator policy & integrated calculator */}
            <CalculatorBadgeBar
              question={{
                ...card.question,
                context: card.question.context,
                opts: preparedQuestion.opts ?? card.question.opts,
              }}
              questionKey={cardKey}
              disabled={Boolean(feedback)}
              onInsertResult={
                preparedQuestion.type === 'num'
                  ? (val) => setAnswer(val)
                  : undefined
              }
            />

            {/* Wave 3: Guided Drafting Skeleton ("Squelette de rédaction") on complex problems */}
            {!feedback &&
              Array.isArray(card.question.draftingSteps) &&
              card.question.draftingSteps.length > 0 && (
                <div
                  data-testid="card-drafting-skeleton"
                  className="rounded-xl border border-[var(--emerald)]/30 bg-[var(--emerald-soft)]/35 p-3 space-y-2"
                >
                  <button
                    type="button"
                    data-testid="card-drafting-toggle"
                    aria-expanded={draftingOpen}
                    onClick={() => setDraftingOpen((v) => !v)}
                    className="w-full flex items-center justify-between gap-2 text-left bg-transparent border-0 p-0 cursor-pointer"
                  >
                    <span className="text-xs font-extrabold text-[var(--emerald)]">
                      ✍️ Squelette de rédaction guidée ({card.question.draftingSteps.length} étapes)
                    </span>
                    <span className="text-xs font-bold text-[var(--emerald)]">
                      {draftingOpen ? 'Masquer ▴' : 'M’aider à rédiger ▾'}
                    </span>
                  </button>
                  {draftingOpen && (
                    <ol className="m-0 p-0 list-none space-y-1.5 pt-1 border-t border-[var(--emerald)]/20">
                      {card.question.draftingSteps.map((step, sIdx) => {
                        const done = Boolean(draftingChecked[sIdx]);
                        return (
                          <li key={sIdx}>
                            <button
                              type="button"
                              aria-pressed={done}
                              onClick={() =>
                                setDraftingChecked((prev) => ({ ...prev, [sIdx]: !prev[sIdx] }))
                              }
                              className={`w-full text-left rounded-lg px-2.5 py-2 border text-xs flex items-start gap-2 cursor-pointer transition-colors ${
                                done
                                  ? 'bg-[var(--emerald-soft)]/70 border-[var(--emerald)]/40 text-[var(--ink)]'
                                  : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-soft)]'
                              }`}
                            >
                              <span className="font-extrabold text-[var(--emerald)] shrink-0">
                                {done ? '✓' : '○'}
                              </span>
                              <span>
                                <strong className="block text-[var(--ink)]">{step.label}</strong>
                                <span>{step.prompt}</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>
              )}

            <QuestionInput
              question={preparedQuestion}
              value={answer}
              onChange={setAnswer}
              disabled={Boolean(feedback)}
            />

            {/* F28: 2-level progressive hints (level 1 strategy cue -> level 2 formula/key step) */}
            {!feedback && questionHints.length > 0 && (
              <div className="space-y-2">
                <button
                  type="button"
                  data-testid="card-hint-btn"
                  disabled={questionHintLevel >= questionHints.length}
                  onClick={() =>
                    setQuestionHintLevel((lvl) => Math.min(questionHints.length, lvl + 1))
                  }
                  className="text-xs font-bold px-3 py-1.5 rounded-xl border border-[var(--indigo)]/35 bg-[var(--indigo-soft)]/60 text-[var(--indigo)] hover:bg-[var(--indigo-soft)] disabled:opacity-60 disabled:cursor-default cursor-pointer transition-colors"
                >
                  {questionHintLevel === 0
                    ? `💡 Indice (1/${questionHints.length})`
                    : questionHintLevel < questionHints.length
                      ? `💡 Indice suivant (${questionHintLevel + 1}/${questionHints.length})`
                      : `💡 Indices affichés (${questionHints.length}/${questionHints.length})`}
                </button>

                {questionHintLevel > 0 && (
                  <div
                    data-testid="card-hint-box"
                    className="rounded-xl bg-[var(--surface-2)] border border-[var(--indigo)]/25 p-3 space-y-2 text-xs sm:text-sm text-[var(--ink-soft)]"
                  >
                    {questionHints.slice(0, questionHintLevel).map((hintText, idx) => (
                      <div key={idx} className="leading-relaxed">
                        <strong className="text-[var(--indigo)] mr-1">
                          Indice {idx + 1}/{questionHints.length} :
                        </strong>
                        <RichText as="span" html={hintText} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* HARD INVARIANT: Confidence calibration rendered ONLY on autonomy & flashcard_recall */}
            {needsConfidence && !feedback && (
              <ConfidenceBar value={confidence} onChange={setConfidence} />
            )}

            {!feedback ? (
              <button
                type="button"
                data-testid="card-submit-btn"
                disabled={!canSubmitQuestion}
                onClick={handleSubmit}
                className="cap-btn-primary w-full py-3.5 text-sm sm:text-base"
              >
                {card.phase === 'amorce' ? 'Tester mon intuition' : 'Valider ma réponse'}
              </button>
            ) : (
              <FeedbackSection
                feedback={feedback}
                onNext={handleAdvanceCard}
                onAskTutor={aiTutorEnabled ? () => setAiTutorOpen(true) : undefined}
                onOpenRevisionSheet={
                  !feedback.correct && currentChapter
                    ? () => setShowRevisionOverlay((v) => !v)
                    : undefined
                }
                revisionOpen={showRevisionOverlay}
              />
            )}

            {showRevisionOverlay && currentChapter && (
              <div
                data-testid="session-error-revision-drawer"
                className="rounded-2xl border-2 border-[var(--accent)]/35 bg-[var(--surface-2)] p-4 space-y-3 cap-fade-in"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-[var(--accent)]">
                    ⚡ Fiche express — {card.chapterTitle}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowRevisionOverlay(false)}
                    className="text-xs font-bold text-[var(--muted)] bg-transparent border-0 cursor-pointer"
                  >
                    Fermer ✕
                  </button>
                </div>
                {currentChapter.synth?.fig && <SvgFigure fig={currentChapter.synth.fig} />}
                {currentChapter.synth?.rules?.length > 0 && (
                  <div className="space-y-2">
                    {currentChapter.synth.rules.slice(0, 3).map((r, rIdx) => (
                      <div
                        key={rIdx}
                        className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5 text-xs sm:text-sm"
                      >
                        <strong className="block text-[var(--ink)]">{r.title}</strong>
                        <RichText html={r.body} className="text-[var(--ink-soft)]" />
                      </div>
                    ))}
                  </div>
                )}
                {currentChapter.synth?.methods?.[0]?.trap && (
                  <div className="rounded-xl bg-[var(--amber-soft)] text-[var(--amber)] px-3 py-2 text-xs">
                    <strong>Piège à éviter :</strong>{' '}
                    <RichText as="span" html={currentChapter.synth.methods[0].trap} />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </article>

      {aiTutorEnabled && card && (
        <AiTutorDrawer
          open={aiTutorOpen}
          onClose={() => setAiTutorOpen(false)}
          subjectId={card.subjectId}
          chapterId={card.chapterId}
          notionId={card.notionId}
          methodId={card.methodId}
          questionPrompt={
            card.question?.prompt ||
            card.paperPencilCard?.prompt ||
            card.workedExample?.ifAsked ||
            card.chapterTitle
          }
          studentAttempt={
            typeof answer === 'string' || typeof answer === 'number'
              ? String(answer)
              : undefined
          }
          isExerciseUnsolved={Boolean((card.question || card.fadingCard) && !feedback)}
          feedbackSummary={
            feedback ? (feedback.correct ? 'Réponse juste' : 'Réponse à corriger') : undefined
          }
        />
      )}
    </div>
  );
};

const ConfidenceBar: React.FC<{
  value: ConfidenceLevel | null;
  onChange: (c: ConfidenceLevel) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled = false }) => {
  const opts: { id: ConfidenceLevel; label: string; emoji: string }[] = [
    { id: 'sure', label: 'Sûr', emoji: '💪' },
    { id: 'hesitant', label: 'Hésitant', emoji: '🤔' },
    { id: 'guess', label: 'Au hasard', emoji: '🎲' },
  ];

  return (
    <div
      data-testid="card-confidence-group"
      role="group"
      aria-label="Ton niveau de confiance avant correction"
      className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3.5 space-y-2"
    >
      <div className="text-xs font-bold text-[var(--muted)]">
        Avant de voir la correction, tu es plutôt...
      </div>
      <div className="grid grid-cols-3 gap-2">
        {opts.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              data-testid={`confidence-${opt.id}`}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => {
                if (!disabled) onChange(opt.id);
              }}
              className={`py-2 px-2.5 rounded-xl border-2 text-xs sm:text-sm font-bold transition-all cursor-pointer disabled:opacity-70 disabled:cursor-default ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-soft)] hover:border-[var(--border-strong)]'
              }`}
            >
              {opt.emoji} {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};

const FeedbackSection: React.FC<{
  feedback: FeedbackState;
  onNext: () => void;
  onAskTutor?: () => void;
  onOpenRevisionSheet?: () => void;
  revisionOpen?: boolean;
}> = ({ feedback, onNext, onAskTutor, onOpenRevisionSheet, revisionOpen = false }) => {
  const normExplanation = normalizeFeedbackForDedup(feedback.explanation);
  const normDiagnostic =
    !feedback.correct && feedback.diagnostic
      ? normalizeFeedbackForDedup(feedback.diagnostic)
      : '';
  const showExplanation =
    normExplanation.length > 0 &&
    (feedback.correct || !normDiagnostic || normExplanation !== normDiagnostic);

  return (
    <div className="space-y-3 cap-fade-in">
      <div
        data-testid="card-feedback"
        className={`rounded-2xl border p-4 space-y-2 ${
          feedback.correct
            ? 'bg-[var(--emerald-soft)]/70 border-[var(--emerald)]/40 text-[var(--ink)]'
            : 'bg-[var(--rose-soft)]/70 border-[var(--rose)]/40 text-[var(--ink)]'
        }`}
      >
        <div className="font-extrabold text-sm flex items-center gap-2">
          <span>{feedback.correct ? '✓ Bien joué !' : '✗ Pas tout à fait — regardons pourquoi'}</span>
          {feedback.overconfident && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)]">
              Piège repéré
            </span>
          )}
          {feedback.luckyGuess && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
              À revoir vite pour ancrer
            </span>
          )}
        </div>

        {!feedback.correct && feedback.expectedDisplay && (
          <div
            data-testid="card-expected-answer"
            className="text-sm rounded-xl bg-[var(--emerald-soft)]/60 border border-[var(--emerald)]/30 px-3 py-2 text-[var(--ink)]"
          >
            <strong className="text-xs uppercase tracking-wide text-[var(--emerald)] mr-1.5">
              Réponse attendue :
            </strong>
            {feedback.expectedDisplay.includes('[[FIG:') && feedback.expectedInlineFigs ? (
              <RichText
                html={feedback.expectedDisplay}
                inlineFigs={feedback.expectedInlineFigs}
                className="font-semibold mt-1"
              />
            ) : (
              <RichText as="span" html={feedback.expectedDisplay} className="font-semibold" />
            )}
          </div>
        )}

        {!feedback.correct &&
          Boolean(feedback.diagnostic && stripHtml(feedback.diagnostic).trim().length > 0) && (
            <div
              data-testid="card-diagnostic"
              className="text-sm rounded-xl bg-[var(--surface)]/85 border border-[var(--border)] p-3 text-[var(--ink)]"
            >
              <strong className="block text-xs uppercase tracking-wide text-[var(--amber)] mb-0.5">
                Diagnostic ciblé
              </strong>
              <RichText html={feedback.diagnostic!} />
            </div>
          )}

        {showExplanation && (
          <RichText html={feedback.explanation} className="text-sm text-[var(--ink-soft)]" />
        )}

        {(onAskTutor || onOpenRevisionSheet) && (
          <div className="pt-1 flex flex-wrap gap-2">
            {onOpenRevisionSheet && (
              <button
                type="button"
                data-testid="card-open-revision-btn"
                onClick={onOpenRevisionSheet}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30 hover:bg-[var(--accent)] hover:text-[var(--accent-ink)] transition-colors cursor-pointer"
              >
                ⚡ {revisionOpen ? 'Masquer la fiche express' : 'Voir la fiche de révision'}
              </button>
            )}
            {onAskTutor && (
              <button
                type="button"
                data-testid="card-ai-tutor-btn"
                onClick={onAskTutor}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[var(--indigo-soft)] text-[var(--indigo)] border border-[var(--indigo)]/30 hover:bg-[var(--indigo)] hover:text-white transition-colors cursor-pointer"
              >
                🤖 {feedback.correct ? 'Approfondir avec le tuteur IA' : 'Mieux comprendre avec le tuteur IA'}
              </button>
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        data-testid="card-next-btn"
        onClick={onNext}
        className="cap-btn-primary w-full py-3.5 text-sm sm:text-base"
      >
        Carte suivante →
      </button>
    </div>
  );
};
