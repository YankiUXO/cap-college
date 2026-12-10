import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SubjectId } from '../../core/types';
import { plainTitle } from '../../core/sanitize';
import { addDaysIso, isoToday } from '../../engines/fsrs';
import { useApp } from '../state/AppContext';

export interface ReadonlyElRef {
  readonly current: HTMLElement | null;
}

export interface UseDialogA11yOptions {
  open: boolean;
  onClose: () => void;
  panelRef: ReadonlyElRef;
  initialFocusRef?: ReadonlyElRef;
}

export interface UseDialogA11yResult {
  backdropProps: {
    onMouseDown: (e: React.MouseEvent<HTMLDivElement>) => void;
    onClick: (e: React.MouseEvent<HTMLDivElement>) => void;
  };
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'details > summary:first-of-type',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[tabindex]',
].join(', ');

function isFocusableElement(el: HTMLElement, container: HTMLElement): boolean {
  const rawTabIndex = el.getAttribute('tabindex');
  if (rawTabIndex !== null) {
    const parsed = Number.parseInt(rawTabIndex, 10);
    if (Number.isNaN(parsed) || parsed < 0) return false;
  }

  if (el.hasAttribute('disabled')) return false;
  if ('disabled' in el && Boolean((el as HTMLButtonElement).disabled)) return false;

  let anc: HTMLElement | null = el.parentElement;
  while (anc && anc !== container.parentElement) {
    if (anc.tagName === 'FIELDSET' && anc.hasAttribute('disabled')) {
      const firstLegend = Array.from(anc.children).find((c) => c.tagName === 'LEGEND');
      if (!firstLegend || !firstLegend.contains(el)) return false;
    }
    if (anc.tagName === 'DETAILS' && !anc.hasAttribute('open')) {
      const firstSummary = Array.from(anc.children).find((c) => c.tagName === 'SUMMARY');
      if (!firstSummary || !firstSummary.contains(el)) return false;
    }
    if (anc === container) break;
    anc = anc.parentElement;
  }

  let curr: HTMLElement | null = el;
  while (curr && curr !== container.parentElement) {
    if (curr.hidden || curr.hasAttribute('hidden') || curr.hasAttribute('inert')) {
      return false;
    }
    const style = window.getComputedStyle(curr);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    ) {
      return false;
    }
    if (curr === container) break;
    curr = curr.parentElement;
  }

  return true;
}

/**
 * Returns focusable elements inside `container` in DOM order.
 * Safe in both real Chromium and Vitest/jsdom (never depends on offsetParent or getBoundingClientRect).
 */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => isFocusableElement(el, container));
}

/**
 * Shared accessible dialog hook: Escape dismissal, drag-safe backdrop dismissal,
 * Tab/Shift+Tab focus trap, initial focus placement, and focus restoration on close/unmount.
 */
export function useDialogA11y({
  open,
  onClose,
  panelRef,
  initialFocusRef,
}: UseDialogA11yOptions): UseDialogA11yResult {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const initialFocusRefHolder = useRef(initialFocusRef);
  useEffect(() => {
    initialFocusRefHolder.current = initialFocusRef;
  }, [initialFocusRef]);

  const startedOnBackdropRef = useRef(true);

  useEffect(() => {
    if (!open) return;

    startedOnBackdropRef.current = true;
    const panel = panelRef.current;
    if (!panel) return;

    const activeBeforeOpen =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previouslyFocused =
      activeBeforeOpen &&
      activeBeforeOpen !== document.body &&
      !panel.contains(activeBeforeOpen)
        ? activeBeforeOpen
        : null;

    const preferred = initialFocusRefHolder.current?.current ?? null;
    const focusablesOnOpen = getFocusableElements(panel);
    if (preferred && panel.contains(preferred) && focusablesOnOpen.includes(preferred)) {
      preferred.focus();
    } else if (focusablesOnOpen[0]) {
      focusablesOnOpen[0].focus();
    } else {
      panel.focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (event.isComposing || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }

      const focusables = getFocusableElements(panel);
      if (focusables.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;

      if (focusables.length === 1) {
        event.preventDefault();
        first.focus();
        return;
      }

      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const activeIndex = active ? focusables.indexOf(active) : -1;

      if (activeIndex === -1) {
        event.preventDefault();
        if (active && panel.contains(active) && active !== panel) {
          if (event.shiftKey) {
            const prev = [...focusables]
              .reverse()
              .find((el) =>
                Boolean(el.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING),
              );
            (prev ?? last).focus();
          } else {
            const next = focusables.find((el) =>
              Boolean(active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING),
            );
            (next ?? first).focus();
          }
        } else {
          (event.shiftKey ? last : first).focus();
        }
        return;
      }

      if (event.shiftKey) {
        if (active === first) {
          event.preventDefault();
          last.focus();
        }
        return;
      }

      if (active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [open, panelRef]);

  const handleBackdropMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    startedOnBackdropRef.current = e.target === e.currentTarget;
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const allowClose = startedOnBackdropRef.current;
    startedOnBackdropRef.current = true;
    if (allowClose && e.target === e.currentTarget) {
      onCloseRef.current();
    }
  };

  return {
    backdropProps: {
      onMouseDown: handleBackdropMouseDown,
      onClick: handleBackdropClick,
    },
  };
}

interface ExamModalProps {
  open: boolean;
  onClose: () => void;
}

const SUBJECT_OPTIONS: { id: SubjectId; label: string }[] = [
  { id: 'maths', label: 'Mathématiques' },
  { id: 'fr', label: 'Français' },
  { id: 'phys', label: 'Physique-Chimie' },
  { id: 'svt', label: 'SVT' },
  { id: 'hg', label: 'Histoire-Géo & EMC' },
  { id: 'en', label: 'Anglais' },
  { id: 'es', label: 'Espagnol' },
  { id: 'tech', label: 'Technologie' },
];

export const ExamModal: React.FC<ExamModalProps> = ({ open, onClose }) => {
  const { contentIndex, addExam } = useApp();
  const [subjectId, setSubjectId] = useState<SubjectId>('maths');
  const [chapterSearch, setChapterSearch] = useState('');
  const [selectedChapterIds, setSelectedChapterIds] = useState<string[]>([]);
  const [examDate, setExamDate] = useState(() => addDaysIso(isoToday(), 5));
  const [title, setTitle] = useState('');
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    setValidationError('');
  }, [open]);

  const panelRef = useRef<HTMLDivElement>(null);
  const subjectSelectRef = useRef<HTMLSelectElement>(null);
  const { backdropProps } = useDialogA11y({
    open,
    onClose,
    panelRef,
    initialFocusRef: subjectSelectRef,
  });

  const chapters = useMemo(() => {
    const list = contentIndex.getChapters({ subjectId, level: '4e' });
    const q = chapterSearch
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (!q) return list;
    return list.filter((c) => {
      const hay = `${plainTitle(c.title)} ${c.theme} ${c.id}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return hay.includes(q);
    });
  }, [contentIndex, subjectId, chapterSearch]);

  if (!open) return null;

  const toggleChapter = (id: string) => {
    setValidationError('');
    setSelectedChapterIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSubjectChange = (next: SubjectId) => {
    setSubjectId(next);
    setSelectedChapterIds([]);
    setChapterSearch('');
    setValidationError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedChapterIds.length === 0) {
      setValidationError('Sélectionne au moins un chapitre au programme du contrôle.');
      return;
    }
    const chosenIds = selectedChapterIds;
    const subLabel = SUBJECT_OPTIONS.find((s) => s.id === subjectId)?.label ?? subjectId;
    const firstCh = chosenIds[0] ? contentIndex.getChapter(chosenIds[0]) : undefined;
    const cleanTitle =
      title.trim() ||
      (firstCh ? `Contrôle ${subLabel} — ${plainTitle(firstCh.title)}` : `Contrôle ${subLabel}`);

    addExam({
      subjectId,
      title: cleanTitle,
      examDate: examDate || addDaysIso(isoToday(), 5),
      chapterIds: chosenIds,
    });
    setTitle('');
    setSelectedChapterIds([]);
    setChapterSearch('');
    setValidationError('');
    onClose();
  };

  return (
    <div
      data-testid="exam-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exam-modal-title"
      {...backdropProps}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        data-testid="exam-modal"
        className="cap-card-elevated w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 cap-fade-in focus:outline-none"
      >
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h2 id="exam-modal-title" className="text-xl font-extrabold m-0">
              J&apos;ai un contrôle bientôt
            </h2>
            <p className="text-sm text-[var(--muted)] m-0 mt-0.5">
              Choisis le vrai chapitre au programme : ta prochaine séance se calera dessus.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="cap-btn-soft px-3 py-1.5 text-sm"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)] mb-1">
                Matière
              </span>
              <select
                ref={subjectSelectRef}
                data-testid="exam-subject-select"
                value={subjectId}
                onChange={(e) => handleSubjectChange(e.target.value as SubjectId)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2.5 text-sm font-medium"
              >
                {SUBJECT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)] mb-1">
                Date du contrôle
              </span>
              <input
                type="date"
                data-testid="exam-date-input"
                value={examDate}
                min={isoToday()}
                onChange={(e) => setExamDate(e.target.value)}
                required
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2.5 text-sm font-medium"
              />
            </label>
          </div>

          <div>
            <span className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)] mb-1">
              Chapitre(s) à réviser
            </span>
            <input
              type="search"
              data-testid="exam-chapter-search"
              value={chapterSearch}
              onChange={(e) => setChapterSearch(e.target.value)}
              placeholder="Filtrer un chapitre (ex. Pythagore, tension, imparfait...)"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-sm mb-2"
            />
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {chapters.map((ch) => {
                const selected = selectedChapterIds.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    data-testid="exam-chapter-option"
                    data-chapter-id={ch.id}
                    aria-pressed={selected}
                    onClick={() => toggleChapter(ch.id)}
                    className={`w-full text-left px-3 py-2 rounded-xl border text-sm transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      selected
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--ink)] font-semibold'
                        : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--ink-soft)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <span>{plainTitle(ch.title)}</span>
                    <span className="text-xs shrink-0">{selected ? '✓ Choisi' : '+'}</span>
                  </button>
                );
              })}
              {chapters.length === 0 && (
                <p className="text-sm text-[var(--muted)] py-3 text-center">
                  Aucun chapitre trouvé pour ce filtre.
                </p>
              )}
            </div>
          </div>

          <label className="block">
            <span className="block text-xs font-bold uppercase tracking-wide text-[var(--muted)] mb-1">
              Nom du contrôle (optionnel)
            </span>
            <input
              type="text"
              data-testid="exam-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex. DS Maths Pythagore & Fractions"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-sm"
            />
          </label>

          {validationError && (
            <p role="alert" className="text-xs font-bold text-[var(--rose)] m-0">
              {validationError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="cap-btn-soft px-4 py-2 text-sm">
              Annuler
            </button>
            <button
              type="submit"
              data-testid="exam-submit-btn"
              className="cap-btn-primary px-5 py-2.5 text-sm"
            >
              Enregistrer ce contrôle
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
