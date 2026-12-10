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
import { buildDynamicHarness } from '../../engines/ai-harness';
import {
  generateDynamicExercises,
  runSocraticTutorTurn,
  type TutorTurnMessage,
} from '../../engines/ai-workflows';
import { useDialogA11y } from '../home/ExamModal';
import { useApp } from '../state/AppContext';

export interface AiTutorDrawerProps {
  open: boolean;
  onClose: () => void;
  subjectId: SubjectId;
  chapterId?: string;
  notionId?: string;
  methodId?: string;
  questionPrompt?: string;
  studentAttempt?: string;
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
}) => {
  const { db, contentIndex, isOffline, navigate, launchDynamicExercisesSession } = useApp();
  const [messages, setMessages] = useState<TutorTurnMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [generatingEx, setGeneratingEx] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHarnessDetails, setShowHarnessDetails] = useState(false);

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
      }),
    [db, contentIndex, subjectId, chapterId, notionId, methodId, questionPrompt, studentAttempt],
  );

  // Reset conversation when switching chapter/question context
  const contextKey = `${subjectId}:${chapterId || ''}:${notionId || ''}:${questionPrompt || ''}`;
  useEffect(() => {
    setMessages([]);
    setError(null);
    setInput('');
  }, [contextKey]);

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
      setError('Connexion internet requise pour interroger ton tuteur IA.');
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
        },
        history: messages,
        userText: cleanText || undefined,
        userAudio: opts.audio
          ? { mimeType: opts.audio.mimeType, base64Data: opts.audio.base64Data }
          : undefined,
        config: db.settings.ai,
      });

      if (!res.ok) {
        setError(res.error || 'Le tuteur IA n’a pas pu répondre.');
      } else {
        setMessages((prev) => [
          ...prev,
          { role: 'model', text: res.reply, timestamp: Date.now() },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue du tuteur IA.');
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
                Tuteur IA guidé
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer le tuteur IA"
              className="cap-btn-soft px-3 py-1.5 text-sm shrink-0"
            >
              ✕
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowHarnessDetails((v) => !v)}
              className="text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--ink)] bg-transparent border-0 p-0 cursor-pointer"
            >
              {showHarnessDetails
                ? 'Masquer les garde-fous du harness ▲'
                : `Garde-fous actifs (${harness.guardrails.length}) ▼`}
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
                Un parent peut activer Gemini BYOK dans Réglages pour débloquer le tuteur dynamique,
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
                      Dis-moi où tu bloques — je te guide étape par étape sans te spoiler la réponse.
                    </p>
                    {questionPrompt && (
                      <p className="m-0 text-xs text-[var(--muted)]">
                        Contexte chargé : question active + méthode du chapitre.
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
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)]'
                    }`}
                  >
                    {m.text}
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
