import React, { useMemo, useState } from 'react';
import type { SubjectId } from '../../core/types';
import { plainTitle } from '../../core/sanitize';
import { addDaysIso, isoToday } from '../../engines/fsrs';
import { useApp } from '../state/AppContext';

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exam-modal-title"
    >
      <div
        data-testid="exam-modal"
        className="cap-card-elevated w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 cap-fade-in"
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
