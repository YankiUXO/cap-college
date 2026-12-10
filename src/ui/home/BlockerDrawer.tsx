import React, { useMemo, useRef, useState } from 'react';
import {
  askOptionalAi,
  buildSocraticPrompt,
  isAiFeatureEnabled,
} from '../../core/ai-connector';
import { searchHomeworkBlockers } from '../../engines/blocker-triage';
import type { BlockerResult } from '../../engines/blocker-triage';
import { AiTutorDrawer } from '../ai/AiTutorDrawer';
import { RichText } from '../components/RichText';
import { useApp } from '../state/AppContext';
import { useDialogA11y } from './ExamModal';

interface BlockerDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const BlockerDrawer: React.FC<BlockerDrawerProps> = ({ open, onClose }) => {
  const { contentIndex, db, launchDailySession } = useApp();
  const [query, setQuery] = useState('');
  const [activePromptId, setActivePromptId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [aiReply, setAiReply] = useState<{ id: string; text: string; error?: string } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [tutorBlocker, setTutorBlocker] = useState<BlockerResult | null>(null);
  const aiTutorEnabled = isAiFeatureEnabled(db.settings.ai, 'tutor');

  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { backdropProps } = useDialogA11y({
    open,
    onClose,
    panelRef,
    initialFocusRef: searchInputRef,
  });

  const results = useMemo(
    () => searchHomeworkBlockers(query, contentIndex, { limit: 6 }),
    [query, contentIndex],
  );

  if (!open) return null;

  const handleCopy = async (id: string, prompt: string) => {
    try {
      await navigator.clipboard?.writeText(prompt);
    } catch {
      // ignore restricted clipboard contexts
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  const handleAskAi = async (res: BlockerResult, prompt: string) => {
    setAiLoading(true);
    setAiReply(null);
    try {
      const out = await askOptionalAi(prompt, db.settings.ai);
      setAiReply({ id: res.id, text: out.text, error: out.error });
    } catch (err) {
      setAiReply({
        id: res.id,
        text: '',
        error: err instanceof Error ? err.message : 'Erreur IA',
      });
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div
      data-testid="blocker-drawer-backdrop"
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="blocker-drawer-title"
      {...backdropProps}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        data-testid="blocker-drawer"
        className="w-full max-w-xl h-full bg-[var(--bg)] border-l border-[var(--border)] shadow-2xl overflow-y-auto p-5 sm:p-6 cap-fade-in focus:outline-none"
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h2 id="blocker-drawer-title" className="text-xl font-extrabold m-0">
              Je bloque sur un devoir
            </h2>
            <p className="text-sm text-[var(--muted)] m-0 mt-0.5">
              Tape un mot-clé de ton exercice : méthode directe, piège à éviter et exemple pas à pas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer l'aide devoirs"
            className="cap-btn-soft px-3 py-1.5 text-sm"
          >
            ✕
          </button>
        </div>

        <input
          ref={searchInputRef}
          type="search"
          data-testid="blocker-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ex. Pythagore, loi d'Ohm, fractions, imparfait, prétérit..."
          className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-4 py-3 text-sm shadow-sm mb-4"
        />

        <div className="space-y-3">
          {results.map((res) => {
            const promptText = buildSocraticPrompt(res.socraticContext);
            const showPrompt = activePromptId === res.id;

            return (
              <article
                key={res.id}
                data-testid="blocker-result-card"
                className="cap-card p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-[var(--accent-soft)] text-[var(--accent)]">
                    {res.subjectName}
                  </span>
                  <span className="text-xs text-[var(--muted)]">{res.chapterTitle}</span>
                </div>

                <h3 className="text-base font-bold m-0">
                  <RichText as="span" html={res.ifAsked} />
                </h3>

                <div
                  data-testid="blocker-method-text"
                  className="text-sm text-[var(--ink-soft)] bg-[var(--surface-2)] rounded-xl p-3"
                >
                  <strong className="block text-xs uppercase tracking-wide text-[var(--emerald)] mb-1">
                    Méthode pas à pas
                  </strong>
                  <RichText html={res.methodText} />
                </div>

                <div className="text-xs text-[var(--amber)] bg-[var(--amber-soft)] rounded-xl px-3 py-2">
                  <strong>Piège fréquent :</strong> <RichText as="span" html={res.trapText} />
                </div>

                {res.workedExampleHtml && (
                  <details className="text-sm rounded-xl border border-[var(--border)] px-3 py-2 bg-[var(--surface)]">
                    <summary className="cursor-pointer font-semibold text-xs text-[var(--ink-soft)]">
                      Voir un exemple résolu
                    </summary>
                    <div className="mt-2">
                      <RichText
                        html={res.workedExampleHtml}
                        inlineFigs={res.workedExampleInlineFigs}
                      />
                    </div>
                  </details>
                )}

                {res.prereqs.length > 0 && (
                  <div className="text-xs text-[var(--muted)] space-y-1.5">
                    <strong className="block">Prérequis utiles :</strong>
                    <div className="flex flex-wrap gap-1.5">
                      {res.prereqs.map((prereq) => (
                        <button
                          key={prereq.id}
                          type="button"
                          data-testid="blocker-prereq-btn"
                          data-prereq-id={prereq.id}
                          data-chapter-id={prereq.chapterId}
                          onClick={() => {
                            onClose();
                            launchDailySession({ scopeChapterId: prereq.chapterId });
                          }}
                          title={`Réviser ce prérequis : ${prereq.label}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-left max-w-full text-xs font-semibold bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                        >
                          <span>{prereq.label}</span>
                          <span aria-hidden="true" className="shrink-0">
                            →
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="blocker-practice-btn"
                    onClick={() => {
                      onClose();
                      launchDailySession({
                        scopeChapterId: res.chapterId,
                        scopeMethodId: res.method?.id,
                      });
                    }}
                    className="cap-btn-primary px-4 py-2 text-xs"
                  >
                    M&apos;entraîner sur cette méthode (5 min)
                  </button>

                  <button
                    type="button"
                    data-testid="blocker-socratic-btn"
                    onClick={() => setActivePromptId(showPrompt ? null : res.id)}
                    className="cap-btn-soft px-3.5 py-2 text-xs"
                  >
                    {showPrompt ? 'Masquer le prompt tuteur' : 'Générer un prompt tuteur IA'}
                  </button>

                  {aiTutorEnabled && (
                    <button
                      type="button"
                      data-testid="blocker-ai-chat-btn"
                      onClick={() => setTutorBlocker(res)}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[var(--indigo-soft)] text-[var(--indigo)] border border-[var(--indigo)]/30 hover:bg-[var(--indigo)] hover:text-white transition-colors cursor-pointer"
                    >
                      🤖 Discuter avec le tuteur IA
                    </button>
                  )}
                </div>

                {showPrompt && (
                  <div className="mt-2 p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] space-y-2">
                    <div className="text-xs font-semibold text-[var(--muted)]">
                      Prompt socratique prêt à copier (guide sans donner la réponse — 0 réseau envoyé) :
                    </div>
                    <textarea
                      data-testid="socratic-prompt-box"
                      readOnly
                      rows={6}
                      value={promptText}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] p-2.5 text-xs font-mono"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="socratic-copy-btn"
                        onClick={() => handleCopy(res.id, promptText)}
                        className="cap-btn-primary px-3.5 py-1.5 text-xs"
                      >
                        {copiedId === res.id ? 'Copié ✓' : 'Copier le prompt'}
                      </button>

                      {db.settings.ai.enabled && (
                        <button
                          type="button"
                          disabled={aiLoading}
                          onClick={() => handleAskAi(res, promptText)}
                          className="cap-btn-soft px-3.5 py-1.5 text-xs"
                        >
                          {aiLoading ? 'Réflexion...' : 'Demander au tuteur configuré'}
                        </button>
                      )}
                    </div>

                    {aiReply && aiReply.id === res.id && (
                      <div className="text-xs p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                        {aiReply.error ? (
                          <span className="text-[var(--rose)]">{aiReply.error}</span>
                        ) : (
                          <p className="m-0 whitespace-pre-wrap">{aiReply.text}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {results.length === 0 && (
            <div className="cap-card p-6 text-center text-sm text-[var(--muted)]">
              Aucune méthode trouvée pour « {query} ». Essaie un mot plus court (ex. fraction, angle, atome, prétérit).
            </div>
          )}
        </div>
      </div>

      {tutorBlocker && (
        <AiTutorDrawer
          open={Boolean(tutorBlocker)}
          onClose={() => setTutorBlocker(null)}
          subjectId={tutorBlocker.subjectId}
          chapterId={tutorBlocker.chapterId}
          notionId={tutorBlocker.notionId}
          methodId={tutorBlocker.method?.id}
          questionPrompt={query.trim() || tutorBlocker.ifAsked}
        />
      )}
    </div>
  );
};
