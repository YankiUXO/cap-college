import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isAiFeatureEnabled } from '../../core/ai-connector';
import { DEFAULT_LANG_TAGS, speakText, stopSpeech } from '../../core/speech';
import {
  getVoiceCaptureCapabilities,
  startAudioRecording,
  startSpeechDictation,
  type AudioRecorderController,
  type SpeechDictationController,
} from '../../core/voice-capture';
import type { LanguageCode } from '../../core/types';
import {
  buildVocabCoachScenario,
  LANGUAGE_COACH_SCENARIOS,
  runLanguageCoachTurn,
  type LanguageCoachCorrection,
  type LanguageCoachScenario,
  type LanguageCoachVocabFocus,
} from '../../engines/ai-workflows';
import { useApp } from '../state/AppContext';

interface CoachBubble {
  id: string;
  role: 'user' | 'model';
  text: string;
  frenchHint?: string;
  pronunciationTip?: string;
  corrections?: LanguageCoachCorrection[];
  spokenByAudio?: boolean;
}

export interface AiLanguageCoachVocabLaunch extends LanguageCoachVocabFocus {
  lang: 'en' | 'es';
  nonce: number;
}

export interface AiLanguageCoachProps {
  activeLang: LanguageCode;
  vocabLaunch?: AiLanguageCoachVocabLaunch | null;
  onClearVocabLaunch?: () => void;
}

export const AiLanguageCoach: React.FC<AiLanguageCoachProps> = ({
  activeLang,
  vocabLaunch,
  onClearVocabLaunch,
}) => {
  const { db, contentIndex, isOffline, mutateLangDb } = useApp();
  const enabled = isAiFeatureEnabled(db.settings.ai, 'languages');

  const activeVocabFocus =
    vocabLaunch && vocabLaunch.lang === activeLang ? vocabLaunch : null;

  const vocabScenario = useMemo(
    () =>
      activeVocabFocus
        ? buildVocabCoachScenario(activeVocabFocus.lang, {
            themeLabel: activeVocabFocus.themeLabel,
            targetWords: activeVocabFocus.targetWords,
          })
        : null,
    [activeVocabFocus],
  );

  const scenarios = useMemo(() => {
    const base = LANGUAGE_COACH_SCENARIOS.filter((s) => s.lang === activeLang);
    return vocabScenario ? [vocabScenario, ...base] : base;
  }, [activeLang, vocabScenario]);

  const [open, setOpen] = useState(false);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(scenarios[0]?.id ?? '');
  const [levelMode, setLevelMode] = useState<'A2' | 'B1'>(
    db.settings.studyPace === 'fast' ? 'B1' : 'A2',
  );
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [bubbles, setBubbles] = useState<CoachBubble[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const recorderRef = useRef<AudioRecorderController | null>(null);
  const dictationRef = useRef<SpeechDictationController | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const lastLaunchNonceRef = useRef<number>(0);

  const voiceCaps = useMemo(() => getVoiceCaptureCapabilities(), []);
  const langTag = DEFAULT_LANG_TAGS[activeLang] || 'en-GB';

  const activeScenario: LanguageCoachScenario | undefined =
    scenarios.find((s) => s.id === selectedScenarioId) ?? scenarios[0];

  // Auto-open and switch to the launched vocabulary theme scenario
  useEffect(() => {
    if (
      activeVocabFocus &&
      vocabScenario &&
      activeVocabFocus.nonce !== lastLaunchNonceRef.current
    ) {
      lastLaunchNonceRef.current = activeVocabFocus.nonce;
      setSelectedScenarioId(vocabScenario.id);
      setOpen(true);
    }
  }, [activeVocabFocus, vocabScenario]);

  // Reset conversation when language or scenario changes
  useEffect(() => {
    const first = scenarios[0];
    if (first && !scenarios.some((s) => s.id === selectedScenarioId)) {
      setSelectedScenarioId(first.id);
    }
  }, [scenarios, selectedScenarioId]);

  useEffect(() => {
    stopSpeech();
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
    setError(null);
    setRevealedHints({});
    if (activeScenario) {
      setBubbles([
        {
          id: `open_${activeScenario.id}`,
          role: 'model',
          text: activeScenario.openingLine,
          frenchHint: activeScenario.openingFrenchHint,
        },
      ]);
      setSuggestions(activeScenario.starterChips);
    } else {
      setBubbles([]);
      setSuggestions([]);
    }
  }, [activeLang, activeScenario?.id]);

  useEffect(() => {
    return () => {
      stopSpeech();
      recorderRef.current?.cancel();
      dictationRef.current?.stop();
      if (recTimerRef.current !== null) {
        window.clearInterval(recTimerRef.current);
      }
    };
  }, []);

  if (!enabled || !activeScenario) {
    return null;
  }

  const speakCoachLine = (text: string, rate = db.settings.speechRate || 1.0) => {
    speakText(text, langTag, { rate });
  };

  const sendTurn = async (opts: {
    text?: string;
    audio?: { mimeType: string; base64Data: string; durationSec?: number };
  }) => {
    if (loading) return;
    if (isOffline) {
      setError('Mode hors-ligne : reconnecte-toi pour pratiquer avec le Coach Oral IA.');
      return;
    }
    const cleanText = (opts.text || '').trim();
    if (!cleanText && !opts.audio) return;

    setError(null);
    stopSpeech();
    const userBubbleId = `u_${Date.now()}`;
    const placeholderText = cleanText || `🎤 Audio vocal (${opts.audio?.durationSec ?? 1} s)…`;
    const prevHistory = bubbles.map((b) => ({ role: b.role, text: b.text }));

    setBubbles((prev) => [
      ...prev,
      {
        id: userBubbleId,
        role: 'user',
        text: placeholderText,
        spokenByAudio: Boolean(opts.audio),
      },
    ]);
    setInput('');
    setLoading(true);

    try {
      const usingVocabScenario =
        Boolean(activeVocabFocus) && vocabScenario && activeScenario.id === vocabScenario.id;
      const res = await runLanguageCoachTurn({
        db,
        contentIndex,
        lang: activeLang,
        scenario: activeScenario,
        levelMode,
        history: prevHistory,
        userText: cleanText || undefined,
        userAudio: opts.audio
          ? { mimeType: opts.audio.mimeType, base64Data: opts.audio.base64Data }
          : undefined,
        vocabFocus: usingVocabScenario && activeVocabFocus
          ? {
              themeLabel: activeVocabFocus.themeLabel,
              targetWords: activeVocabFocus.targetWords,
            }
          : undefined,
        config: db.settings.ai,
      });

      if (!res.ok || !res.data) {
        setError(res.error || 'Le Coach Oral IA n’a pas pu répondre.');
        return;
      }

      const data = res.data;
      setBubbles((prev) => {
        // Update user's audio bubble with Gemini's exact transcript!
        const updated = prev.map((b) =>
          b.id === userBubbleId && data.transcript
            ? { ...b, text: data.transcript }
            : b,
        );
        return [
          ...updated,
          {
            id: `m_${Date.now()}`,
            role: 'model',
            text: data.reply,
            frenchHint: data.replyFrenchHint,
            pronunciationTip: data.pronunciationTip,
            corrections: data.corrections,
          },
        ];
      });

      if (data.nextPromptSuggestions.length > 0) {
        setSuggestions(data.nextPromptSuggestions);
      }

      // Count unified daily study activity cleanly without touching SRS cards
      mutateLangDb(() => {}, { countActivity: true });

      if (autoSpeak) {
        speakCoachLine(data.reply);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur du Coach Oral IA.');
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
          await sendTurn({ audio: clip });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Enregistrement annulé.');
        }
      } else if (dictationRef.current) {
        dictationRef.current.stop();
        dictationRef.current = null;
      }
      return;
    }

    setError(null);
    stopSpeech();

    const useNativeGeminiAudio =
      db.settings.ai.provider === 'gemini' && voiceCaps.canRecordAudio;

    if (useNativeGeminiAudio) {
      try {
        const ctrl = await startAudioRecording({
          maxDurationSec: 35,
          onAutoStop: (clip) => {
            if (recTimerRef.current !== null) {
              window.clearInterval(recTimerRef.current);
              recTimerRef.current = null;
            }
            recorderRef.current = null;
            setRecording(false);
            setRecordingSec(0);
            void sendTurn({ audio: clip });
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
      setRecording(true);
      dictationRef.current = startSpeechDictation(activeLang, {
        onTranscript: (txt, isFinal) => {
          setInput(txt);
          if (isFinal) {
            setRecording(false);
            dictationRef.current = null;
            void sendTurn({ text: txt });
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

  const langFlag = activeLang === 'en' ? '🇬🇧' : activeLang === 'es' ? '🇪🇸' : '🇫🇷';
  const langName =
    activeLang === 'en' ? 'Anglais' : activeLang === 'es' ? 'Espagnol' : 'Français oral';

  return (
    <section
      data-testid="ai-language-coach-card"
      className="rounded-2xl border border-[var(--indigo)]/35 bg-[var(--indigo-soft)]/35 p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="text-xs font-extrabold uppercase tracking-wide text-[var(--indigo)]">
            {langFlag} Coach Oral &amp; Conversation IA ({langName})
          </div>
          <p className="text-xs text-[var(--ink-soft)] m-0 mt-0.5">
            Parle au micro (Gemini écoute ta prononciation) ou écris en jeu de rôle A2→B1 avec
            corrections douces.
          </p>
        </div>

        <button
          type="button"
          data-testid="ai-language-coach-toggle"
          aria-expanded={open}
          onClick={() => {
            const next = !open;
            setOpen(next);
            if (next && autoSpeak && activeScenario) {
              speakCoachLine(activeScenario.openingLine);
            } else if (!next) {
              stopSpeech();
            }
          }}
          className="cap-btn-primary px-4 py-2 text-xs shrink-0"
        >
          {open ? 'Réduire le Coach Oral ▲' : '🎙️ Pratiquer à l’oral →'}
        </button>
      </div>

      {open && (
        <div className="space-y-3 pt-2 border-t border-[var(--indigo)]/20 cap-fade-in">
          {/* Scenario + Level + Auto-TTS Controls */}
          <div className="flex flex-wrap items-center gap-2 justify-between">
            <div className="flex flex-wrap gap-1.5">
              {scenarios.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setSelectedScenarioId(sc.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-colors ${
                    sc.id === activeScenario.id
                      ? 'bg-[var(--indigo)] text-white border-[var(--indigo)]'
                      : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] hover:border-[var(--indigo)]'
                  }`}
                >
                  {sc.title} ({sc.level})
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5 text-[11px] font-bold">
                {(['A2', 'B1'] as const).map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    onClick={() => setLevelMode(lv)}
                    className={`px-2.5 py-0.5 rounded-full border-0 cursor-pointer ${
                      levelMode === lv
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'bg-transparent text-[var(--muted)]'
                    }`}
                  >
                    {lv}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink-soft)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSpeak}
                  onChange={(e) => setAutoSpeak(e.target.checked)}
                />
                <span>Voix auto</span>
              </label>
            </div>
          </div>

          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3.5 py-2.5 text-xs text-[var(--ink-soft)] space-y-2">
            <div>
              <strong className="text-[var(--ink)]">Mission :</strong> {activeScenario.situation}{' '}
              <span className="text-[var(--muted)]">({activeScenario.grammarFocus})</span>
            </div>
            {activeVocabFocus &&
              vocabScenario &&
              activeScenario.id === vocabScenario.id &&
              activeVocabFocus.targetWords.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border)]">
                  <span className="text-[11px] font-bold text-[var(--indigo)]">
                    Mots à placer :
                  </span>
                  {activeVocabFocus.targetWords.slice(0, 8).map((w, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setInput((prev) => (prev ? `${prev} ${w}` : w))}
                      className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--indigo-soft)] text-[var(--indigo)] border border-[var(--indigo)]/30 cursor-pointer hover:opacity-90"
                      title="Cliquer pour insérer dans ta réponse"
                    >
                      + {w}
                    </button>
                  ))}
                  {onClearVocabLaunch && (
                    <button
                      type="button"
                      onClick={onClearVocabLaunch}
                      className="ml-auto text-[11px] font-semibold text-[var(--muted)] bg-transparent border-0 cursor-pointer hover:underline"
                    >
                      Retirer ce thème
                    </button>
                  )}
                </div>
              )}
          </div>

          {/* Conversation bubbles */}
          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            {bubbles.map((b) => (
              <div
                key={b.id}
                className={`flex flex-col ${b.role === 'user' ? 'items-end' : 'items-start'} gap-1.5`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed space-y-2 ${
                    b.role === 'user'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)]'
                  }`}
                >
                  <p className="m-0 whitespace-pre-wrap">{b.text}</p>

                  {b.role === 'model' && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => speakCoachLine(b.text, db.settings.speechRate || 1.0)}
                        className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)] cursor-pointer hover:border-[var(--accent)]"
                      >
                        🔊 Écouter
                      </button>
                      <button
                        type="button"
                        onClick={() => speakCoachLine(b.text, 0.78)}
                        className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)] cursor-pointer hover:border-[var(--accent)]"
                      >
                        🐢 Lent
                      </button>
                      {b.frenchHint && (
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedHints((prev) => ({ ...prev, [b.id]: !prev[b.id] }))
                          }
                          className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-transparent text-[var(--muted)] border border-[var(--border)] cursor-pointer hover:text-[var(--ink)]"
                        >
                          {revealedHints[b.id] ? 'Masquer FR' : 'Traduire'}
                        </button>
                      )}
                    </div>
                  )}

                  {b.role === 'model' && b.frenchHint && revealedHints[b.id] && (
                    <div className="text-xs text-[var(--muted)] italic pt-1 border-t border-[var(--border)]">
                      {b.frenchHint}
                    </div>
                  )}
                </div>

                {/* Pronunciation feedback */}
                {b.pronunciationTip && (
                  <div className="max-w-[90%] rounded-xl bg-[var(--emerald-soft)] text-[var(--emerald)] border border-[var(--emerald)]/30 px-3 py-1.5 text-xs">
                    <strong>🎙️ Prononciation :</strong> {b.pronunciationTip}
                  </div>
                )}

                {/* Gentle Grammar Corrections (max 2) */}
                {b.corrections && b.corrections.length > 0 && (
                  <div className="max-w-[90%] rounded-xl bg-[var(--amber-soft)]/70 border border-[var(--amber)]/35 px-3 py-2 text-xs space-y-1">
                    <div className="font-bold text-[var(--amber)]">
                      Petit coup de pouce langue :
                    </div>
                    {b.corrections.map((c, idx) => (
                      <div key={idx} className="text-[var(--ink-soft)]">
                        <span className="line-through text-[var(--rose)]">{c.original}</span>{' '}
                        → <strong className="text-[var(--emerald)]">{c.corrected}</strong>
                        {c.rule && <span className="block text-[11px] text-[var(--muted)]">{c.rule}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="text-xs font-semibold text-[var(--muted)] px-2">
                Le coach t’écoute et prépare sa réponse…
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[var(--rose-soft)] text-[var(--rose)] border border-[var(--rose)]/30 px-3 py-2 text-xs font-semibold"
            >
              {error}
            </div>
          )}

          {/* Starter reply suggestions */}
          {suggestions.length > 0 && !loading && (
            <div className="space-y-1">
              <div className="text-[11px] font-bold text-[var(--muted)]">
                Idées pour répondre (clique ou dis à voix haute) :
              </div>
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((sug, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => void sendTurn({ text: sug })}
                    className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--surface)] text-[var(--ink-soft)] border border-[var(--border)] hover:border-[var(--indigo)] cursor-pointer text-left"
                  >
                    💬 {sug}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Tactile Voice + Text Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendTurn({ text: input });
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1"
          >
            {(voiceCaps.canRecordAudio || voiceCaps.canRecognizeSpeech) && (
              <button
                type="button"
                data-testid="ai-coach-mic-btn"
                onClick={() => void handleToggleMic()}
                disabled={loading || isOffline}
                aria-pressed={recording}
                className={`px-4 py-2.5 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer shrink-0 ${
                  recording
                    ? 'bg-[var(--rose)] text-white border-[var(--rose)] animate-pulse'
                    : 'bg-[var(--indigo)] text-white border-[var(--indigo)] hover:opacity-95'
                }`}
              >
                {recording
                  ? `⏹ Envoyer ma voix (${recordingSec}s)`
                  : db.settings.ai.provider === 'gemini' && voiceCaps.canRecordAudio
                    ? '🎤 Parler au micro'
                    : '🎤 Dicter'}
              </button>
            )}

            <div className="flex flex-1 gap-2 min-w-0">
              <input
                type="text"
                data-testid="ai-coach-text-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={loading || isOffline}
                placeholder={`Écris ta réponse en ${langName.toLowerCase()}…`}
                className="flex-1 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-xs sm:text-sm"
              />
              <button
                type="submit"
                disabled={loading || isOffline || !input.trim()}
                className="cap-btn-primary px-4 py-2 text-xs shrink-0"
              >
                Envoyer
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
};
