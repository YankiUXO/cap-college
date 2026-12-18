import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isAiFeatureEnabled, isAiReady } from '../../core/ai-connector';
import {
  getVoiceCaptureCapabilities,
  startAudioRecording,
  startSpeechDictation,
  type AudioRecorderController,
  type SpeechDictationController,
} from '../../core/voice-capture';
import type { LanguageCode, SubjectId } from '../../core/types';
import { buildDynamicHarness, type TutorIntent } from '../../engines/ai-harness';
import {
  generateDynamicExercises,
  runSocraticTutorTurn,
  type TutorTurnMessage,
} from '../../engines/ai-workflows';
import { useDialogA11y } from '../home/ExamModal';
import { useApp } from '../state/AppContext';

function renderInlineTutorFormatting(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      tokens.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={keyIdx++} className="font-bold text-[var(--ink)]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={keyIdx++}
          className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--ink)] font-mono text-[0.9em]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    lastIdx = match.index + token.length;
  }
  if (lastIdx < text.length) {
    tokens.push(text.slice(lastIdx));
  }
  return tokens;
}

const FormattedTutorText: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let bulletItems: string[] = [];
  let keyIdx = 0;

  const flushBullets = () => {
    if (bulletItems.length === 0) return;
    blocks.push(
      <ul key={keyIdx++} className="m-0 pl-5 space-y-1">
        {bulletItems.map((item, bIdx) => (
          <li key={bIdx}>{renderInlineTutorFormatting(item)}</li>
        ))}
      </ul>,
    );
    bulletItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushBullets();
      continue;
    }
    const bulletMatch = /^(?:[-•*]|\d+\.)\s+(.*)$/.exec(trimmed);
    if (bulletMatch && bulletMatch[1]) {
      bulletItems.push(bulletMatch[1]);
    } else {
      flushBullets();
      blocks.push(
        <p key={keyIdx++} className="m-0">
          {renderInlineTutorFormatting(trimmed)}
        </p>,
      );
    }
  }
  flushBullets();

  return <div className="space-y-1.5 leading-relaxed">{blocks}</div>;
};

export interface AiTutorDrawerProps {
  open: boolean;
  onClose: () => void;
  subjectId: SubjectId;
  chapterId?: string;
  notionId?: string;
  methodId?: string;
  questionPrompt?: string;
  studentAttempt?: string;
  isExerciseUnsolved?: boolean;
  stepHeading?: string;
  feedbackSummary?: string;
}

export const AiTutorDrawer: React.FC<AiTutorDrawerProps> = ({
  open,
  onClose,
  subjectId,
  chapterId,
  notionId,
  methodId,
  questionPrompt,
  studentAttempt,
  isExerciseUnsolved = false,
  stepHeading,
  feedbackSummary,
}) => {
  const { db, contentIndex, isOffline, navigate, launchDynamicExercisesSession } = useApp();
  const [messages, setMessages] = useState<TutorTurnMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [generatingEx, setGeneratingEx] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHarnessDetails, setShowHarnessDetails] = useState(false);
  const defaultIntent: TutorIntent = isExerciseUnsolved ? 'exercise_help' : 'companion';
  const [tutorIntent, setTutorIntent] = useState<TutorIntent>(defaultIntent);

  // Voice input states
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const recorderRef = useRef<AudioRecorderController | null>(null);
  const dictationRef = useRef<SpeechDictationController | null>(null);
  const recTimerRef = useRef<number | null>(null);

  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  const { backdropProps } = useDialogA11y({
    open,
    onClose,
    panelRef,
    initialFocusRef: inputRef,
  });

  const aiReady = isAiReady(db.settings.ai);
  const canGenerateEx =
    Boolean(chapterId) && isAiFeatureEnabled(db.settings.ai, 'dynamicExercises') && !isOffline;
  const voiceCaps = useMemo(() => getVoiceCaptureCapabilities(), []);

  const harness = useMemo(
    () =>
      buildDynamicHarness(db, contentIndex, {
        mode: 'socratic_tutor',
        subjectId,
        chapterId,
        notionId,
        methodId,
        questionPrompt,
        studentAttempt,
        tutorIntent,
        stepHeading,
        feedbackSummary,
      }),
    [
      db,
      contentIndex,
      subjectId,
      chapterId,
      notionId,
      methodId,
      questionPrompt,
      studentAttempt,
      tutorIntent,
      stepHeading,
      feedbackSummary,
    ],
  );

  // Reset conversation when switching chapter/question/step context
  const contextKey = `${subjectId}:${chapterId || ''}:${notionId || ''}:${stepHeading || ''}:${questionPrompt || ''}:${isExerciseUnsolved ? '1' : '0'}`;
  useEffect(() => {
    setMessages([]);
    setError(null);
    setInput('');
    setTutorIntent(isExerciseUnsolved ? 'exercise_help' : 'companion');
  }, [contextKey, isExerciseUnsolved]);

  // Cleanup any active recording on close/unmount
  useEffect(() => {
    if (!open) {
      recorderRef.current?.cancel();
      recorderRef.current = null;
      dictationRef.current?.stop();
      dictationRef.current = null;
      if (recTimerRef.current !== null) {
        window.clearInterval(recTimerRef.current);
        recTimerRef.current = null;
      }
      setRecording(false);
      setRecordingSec(0);
    }
  }, [open]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  if (!open) return null;

  const sendMessage = async (opts: {
    text?: string;
    audio?: { mimeType: string; base64Data: string; durationSec?: number };
  }) => {
    if (!aiReady || loading) return;
    if (isOffline) {
      setError('Connexion internet requise pour échanger avec ton compagnon IA.');
      return;
    }
    const cleanText = (opts.text ?? '').trim();
    if (!cleanText && !opts.audio) return;

    setError(null);
    const userTurn: TutorTurnMessage = {
      role: 'user',
      text: cleanText || `🎤 Question vocale (${opts.audio?.durationSec ?? 1} s)`,
      hasAudio: Boolean(opts.audio),
      timestamp: Date.now(),
    };
    const nextHistory = [...messages, userTurn];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const res = await runSocraticTutorTurn({
        db,
        contentIndex,
        scope: {
          subjectId,
          chapterId,
          notionId,
          methodId,
          questionPrompt,
          studentAttempt,
          tutorIntent,
          stepHeading,
          feedbackSummary,
        },
        history: messages,
        userText: cleanText || undefined,
        userAudio: opts.audio
          ? { mimeType: opts.audio.mimeType, base64Data: opts.audio.base64Data }
          : undefined,
        config: db.settings.ai,
      });

      if (!res.ok) {
        setError(res.error || 'Le compagnon IA n’a pas pu répondre.');
      } else {
        setMessages((prev) => [
          ...prev,
          { role: 'model', text: res.reply, timestamp: Date.now() },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue du compagnon IA.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleMic = async () => {
    if (recording) {
      if (recTimerRef.current !== null) {
        window.clearInterval(recTimerRef.current);
        recTimerRef.current = null;
      }
      setRecording(false);
      setRecordingSec(0);
      if (recorderRef.current) {
        const ctrl = recorderRef.current;
        recorderRef.current = null;
        try {
          const clip = await ctrl.stop();
          await sendMessage({ audio: clip });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Enregistrement vocal annulé.');
        }
      } else if (dictationRef.current) {
        dictationRef.current.stop();
        dictationRef.current = null;
      }
      return;
    }

    setError(null);
    const useNativeGeminiAudio =
      db.settings.ai.provider === 'gemini' && voiceCaps.canRecordAudio;

    if (useNativeGeminiAudio) {
      try {
        const ctrl = await startAudioRecording({
          maxDurationSec: 40,
          onAutoStop: (clip) => {
            if (recTimerRef.current !== null) {
              window.clearInterval(recTimerRef.current);
              recTimerRef.current = null;
            }
            recorderRef.current = null;
            setRecording(false);
            setRecordingSec(0);
            void sendMessage({ audio: clip });
          },
          onError: (msg) => {
            setError(msg);
            setRecording(false);
          },
        });
        recorderRef.current = ctrl;
        setRecording(true);
        setRecordingSec(0);
        recTimerRef.current = window.setInterval(() => {
          setRecordingSec((s) => s + 1);
        }, 1000);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Micro indisponible.');
      }
      return;
    }

    if (voiceCaps.canRecognizeSpeech) {
      const lang: LanguageCode =
        subjectId === 'en' ? 'en' : subjectId === 'es' ? 'es' : 'fr';
      setRecording(true);
      dictationRef.current = startSpeechDictation(lang, {
        onTranscript: (txt, isFinal) => {
          setInput(txt);
          if (isFinal) {
            setRecording(false);
            dictationRef.current = null;
          }
        },
        onError: (msg) => {
          setError(msg);
          setRecording(false);
          dictationRef.current = null;
        },
        onEnd: () => {
          setRecording(false);
          dictationRef.current = null;
        },
      });
    } else {
      setError("Aucun mode micro n'est disponible sur ce navigateur.");
    }
  };

  const handleGenerateExercises = async () => {
    if (!chapterId || generatingEx) return;
    setError(null);
    setGeneratingEx(true);
    try {
      const res = await generateDynamicExercises({
        db,
        contentIndex,
        chapterId,
        count: 5,
        difficulty: db.settings.studyPace === 'fast' ? 'defi' : 'standard',
        config: db.settings.ai,
      });
      if (!res.ok || !res.questions || res.questions.length === 0) {
        setError(res.error || 'Impossible de générer la série d’exercices IA.');
        return;
      }
      onClose();
      launchDynamicExercisesSession?.({
        chapterId,
        questions: res.questions,
        title: res.title,
        isChallenge: db.settings.studyPace === 'fast',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de génération IA.');
    } finally {
      setGeneratingEx(false);
    }
  };

  return (
    <div
      data-testid="ai-tutor-backdrop"
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-tutor-title"
      {...backdropProps}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        data-testid="ai-tutor-drawer"
        className="w-full max-w-xl h-full bg-[var(--bg)] border-l border-[var(--border)] shadow-2xl flex flex-col focus:outline-none cap-fade-in"
      >
        {/* Header with active Dynamic Harness badge */}
        <div className="p-4 sm:p-5 border-b border-[var(--border)] space-y-2.5 bg-[var(--surface)]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--indigo-soft)] text-[var(--indigo)] mb-1">
                <span>⚡</span>
                <span data-testid="ai-harness-badge">{harness.badgeLabel}</span>
              </div>
              <h2 id="ai-tutor-title" className="text-lg font-extrabold m-0">
                Compagnon IA · Comprendre &amp; Approfondir
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer le compagnon IA"
              className="cap-btn-soft px-3 py-1.5 text-sm shrink-0"
            >
              ✕
            </button>
          </div>

          <div
            data-testid="ai-tutor-intent-bar"
            role="group"
            aria-label="Mode du compagnon IA"
            className="flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                {
                  id: (isExerciseUnsolved ? 'exercise_help' : 'companion') as TutorIntent,
                  label: '💡 Comprendre',
                },
                { id: 'deep_dive' as TutorIntent, label: '🚀 Aller plus loin' },
                { id: 'quiz_me' as TutorIntent, label: '🎯 Me tester' },
              ] as const
            ).map((opt) => {
              const active = tutorIntent === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`ai-tutor-intent-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => setTutorIntent(opt.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                      : 'bg-[var(--surface-2)] text-[var(--ink-soft)] border-[var(--border)] hover:border-[var(--accent)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowHarnessDetails((v) => !v)}
              className="text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--ink)] bg-transparent border-0 p-0 cursor-pointer"
            >
              {showHarnessDetails
                ? 'Masquer les repères du compagnon ▲'
                : `Repères actifs (${harness.guardrails.length}) ▼`}
            </button>

            {canGenerateEx && (
              <button
                type="button"
                data-testid="ai-tutor-generate-exercises-btn"
                disabled={generatingEx}
                onClick={handleGenerateExercises}
                className="px-3 py-1 rounded-full text-[11px] font-bold bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30 hover:bg-[var(--accent)] hover:text-[var(--accent-ink)] transition-colors cursor-pointer disabled:opacity-60"
              >
                {generatingEx ? 'Génération…' : '✨ 5 exercices IA inédits'}
              </button>
            )}
          </div>

          {showHarnessDetails && (
            <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3 text-xs space-y-1">
              <div className="font-bold text-[var(--ink)]">Harness pédagogique actif :</div>
              <ul className="m-0 pl-4 space-y-0.5 text-[var(--ink-soft)]">
                {harness.guardrails.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {!aiReady ? (
            <div className="cap-card p-5 space-y-3 text-center">
              <div className="text-2xl">🔑</div>
              <h3 className="text-base font-extrabold m-0">Assistant IA non activé</h3>
              <p className="text-xs text-[var(--muted)] m-0">
                Un parent peut activer Gemini BYOK dans Réglages pour débloquer le compagnon IA,
                le coach oral Langues et les exercices inédits.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate('#/settings');
                }}
                className="cap-btn-primary px-4 py-2 text-xs"
              >
                Ouvrir les Réglages IA →
              </button>
            </div>
          ) : (
            <>
              {messages.length === 0 && (
                <div className="space-y-3">
                  <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 text-sm text-[var(--ink-soft)] space-y-1.5">
                    <p className="m-0 font-semibold text-[var(--ink)]">
                      {isExerciseUnsolved
                        ? 'Bloqué sur cet exercice ? Je t’explique la méthode avec un exemple parallèle sans te spoiler la réponse, ou j’approfondis la notion avec toi.'
                        : 'Pose-moi n’importe quelle question sur le cours : je t’explique le pourquoi avec des exemples concrets, je réponds à tes curiosités et je t’aide à aller plus loin.'}
                    </p>
                    {(stepHeading || questionPrompt) && (
                      <p className="m-0 text-xs text-[var(--muted)]">
                        Contexte chargé :{' '}
                        {stepHeading ? `étape « ${stepHeading} »` : 'question active + méthode du chapitre'}
                        .
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {harness.quickPrompts.map((chip, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => void sendMessage({ text: chip })}
                        disabled={loading || isOffline}
                        className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--surface)] text-[var(--ink-soft)] border border-[var(--border)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer text-left"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)] whitespace-pre-wrap'
                        : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)]'
                    }`}
                  >
                    {m.role === 'model' ? <FormattedTutorText text={m.text} /> : m.text}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="flex justify-start">
                  <div className="rounded-2xl px-4 py-3 text-xs font-semibold bg-[var(--surface-2)] text-[var(--muted)] border border-[var(--border)]">
                    Réflexion pédagogique en cours…
                  </div>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-xl bg-[var(--rose-soft)] text-[var(--rose)] border border-[var(--rose)]/30 px-3.5 py-2.5 text-xs font-semibold"
                >
                  {error}
                </div>
              )}
              <div ref={scrollEndRef} />
            </>
          )}
        </div>

        {/* Input bar */}
        {aiReady && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage({ text: input });
            }}
            className="p-3 sm:p-4 border-t border-[var(--border)] bg-[var(--surface)] flex items-center gap-2"
          >
            {(voiceCaps.canRecordAudio || voiceCaps.canRecognizeSpeech) && (
              <button
                type="button"
                data-testid="ai-tutor-mic-btn"
                onClick={() => void handleToggleMic()}
                disabled={loading || isOffline}
                aria-pressed={recording}
                title={recording ? 'Arrêter et envoyer' : 'Poser ta question au micro'}
                className={`px-3 py-2.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer shrink-0 ${
                  recording
                    ? 'bg-[var(--rose)] text-white border-[var(--rose)]'
                    : 'bg-[var(--surface-2)] text-[var(--ink)] border-[var(--border)] hover:border-[var(--accent)]'
                }`}
              >
                {recording ? `⏹ ${recordingSec}s` : '🎤'}
              </button>
            )}

            <input
              ref={inputRef}
              type="text"
              data-testid="ai-tutor-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading || isOffline}
              placeholder={
                isOffline
                  ? 'Hors-ligne — reconnecte-toi pour le tuteur IA'
                  : 'Pose ta question ou explique ton raisonnement…'
              }
              className="flex-1 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] px-3.5 py-2.5 text-sm"
            />

            <button
              type="submit"
              data-testid="ai-tutor-send-btn"
              disabled={loading || isOffline || !input.trim()}
              className="cap-btn-primary px-4 py-2.5 text-xs shrink-0"
            >
              Envoyer
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
