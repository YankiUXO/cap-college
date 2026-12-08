import React, { useMemo, useState } from 'react';
import { plainTitle } from '../../core/sanitize';
import { computeExamReadiness } from '../../engines/exam-readiness';
import { diffDaysIso, isoToday } from '../../engines/fsrs';
import { useApp } from '../state/AppContext';
import { BlockerDrawer } from './BlockerDrawer';
import { ExamModal } from './ExamModal';

const SUBJECT_SHORT: Record<string, string> = {
  maths: 'Maths',
  fr: 'Français',
  phys: 'Physique',
  svt: 'SVT',
  hg: 'HG-EMC',
  en: 'Anglais',
  es: 'Espagnol',
  tech: 'Techno',
};

export const HomeView: React.FC = () => {
  const {
    db,
    contentIndex,
    previewSession,
    launchDailySession,
    toggleNotebook,
    deleteExam,
    navigate,
  } = useApp();

  const [examModalOpen, setExamModalOpen] = useState(false);
  const [blockerOpen, setBlockerOpen] = useState(false);

  const today = isoToday();
  const hasNotebook = db.settings.hasNotebook;

  const upcomingExams = useMemo(() => {
    return Object.values(db.exams)
      .filter((ex) => ex && !ex.archived)
      .map((ex) => {
        const days = diffDaysIso(today, ex.examDate);
        const chapterTitles = ex.chapterIds
          .map((id) => contentIndex.getChapter(id))
          .filter((c): c is NonNullable<typeof c> => Boolean(c))
          .map((c) => plainTitle(c.title));

        // Unified readiness calculation (concrete %, strictly zero /20)
        const readiness = computeExamReadiness(ex, db, contentIndex);

        return { exam: ex, days, chapterTitles, readiness };
      })
      .filter((x) => x.days >= -1)
      .sort((a, b) => a.days - b.days);
  }, [db, contentIndex, today]);

  const subjectTags = previewSession.subjectsIncluded
    .map((sid) => SUBJECT_SHORT[sid] ?? sid)
    .join(' · ');

  return (
    <div className="max-w-2xl mx-auto space-y-5 cap-fade-in">
      {/* Main 1-tap Launchpad Card — Zero wizard, zero /20, calm warm paper */}
      <section className="cap-card-elevated p-6 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent)] m-0 mb-1">
              Ta séance du jour · 4e
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold m-0 leading-tight">
              Prêt pour un petit sprint ?
            </h1>
            <p className="text-sm sm:text-base text-[var(--muted)] m-0 mt-1.5">
              Des cartes courtes pas à pas, sans mur de texte ni pression.
            </p>
          </div>

          <button
            type="button"
            data-testid="home-notebook-toggle"
            aria-pressed={hasNotebook}
            onClick={toggleNotebook}
            className={`px-3.5 py-2 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
              hasNotebook
                ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/30'
                : 'bg-[var(--surface-2)] text-[var(--ink-soft)] border-[var(--border)]'
            }`}
          >
            {hasNotebook ? '📓 Avec cahier' : '📱 Sans cahier'}
          </button>
        </div>

        <div
          data-testid="home-session-preview"
          className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-0.5">
            <div className="text-sm font-bold text-[var(--ink)]">
              ~{previewSession.estimatedMinutes} min · {previewSession.cards.length} cartes rythmées
            </div>
            <div className="text-xs text-[var(--muted)]">
              {subjectTags}
              {hasNotebook ? ' · inclut 1 pause cahier' : ' · 100 % sur écran'}
            </div>
          </div>
          {upcomingExams[0] && (
            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-[var(--amber-soft)] text-[var(--amber)] self-start sm:self-center">
              Priorité : {upcomingExams[0].exam.title}
            </span>
          )}
        </div>

        <button
          type="button"
          data-testid="home-launch-btn"
          onClick={() => launchDailySession()}
          className="cap-btn-primary w-full py-4 px-6 text-base sm:text-lg"
        >
          <span>Lancer ma séance</span>
          <span className="text-sm font-semibold opacity-90">
            (~{previewSession.estimatedMinutes} min)
          </span>
          <span aria-hidden="true">→</span>
        </button>

        {/* Direct shortcuts (2x2 calm launchpad grid, zero /20) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            data-testid="home-exam-shortcut"
            onClick={() => setExamModalOpen(true)}
            className="cap-card p-4 text-left hover:border-[var(--accent)] transition-colors cursor-pointer flex items-center gap-3"
          >
            <span className="w-10 h-10 rounded-xl bg-[var(--amber-soft)] text-[var(--amber)] flex items-center justify-center text-lg shrink-0">
              📅
            </span>
            <div>
              <div className="font-bold text-sm text-[var(--ink)]">J&apos;ai un contrôle bientôt</div>
              <div className="text-xs text-[var(--muted)]">Caler la séance sur le bon chapitre</div>
            </div>
          </button>

          <button
            type="button"
            data-testid="home-blocker-shortcut"
            onClick={() => setBlockerOpen(true)}
            className="cap-card p-4 text-left hover:border-[var(--accent)] transition-colors cursor-pointer flex items-center gap-3"
          >
            <span className="w-10 h-10 rounded-xl bg-[var(--indigo-soft)] text-[var(--indigo)] flex items-center justify-center text-lg shrink-0">
              🧩
            </span>
            <div>
              <div className="font-bold text-sm text-[var(--ink)]">Je bloque sur un devoir</div>
              <div className="text-xs text-[var(--muted)]">{'Méthode express + exemple en 30\u00A0s'}</div>
            </div>
          </button>

          <button
            type="button"
            data-testid="home-open-langues"
            onClick={() => navigate('#/langues')}
            className="cap-card p-4 text-left hover:border-[var(--accent)] transition-colors cursor-pointer flex items-center gap-3"
          >
            <span className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center text-lg shrink-0">
              🎧
            </span>
            <div>
              <div className="font-bold text-sm text-[var(--ink)]">Ateliers Langues</div>
              <div className="text-xs text-[var(--muted)]">FR / EN / ES · Verbes, grammaire &amp; audio</div>
            </div>
          </button>

          <button
            type="button"
            data-testid="home-open-controle-blanc"
            onClick={() => navigate('#/controle-blanc')}
            className="cap-card p-4 text-left hover:border-[var(--accent)] transition-colors cursor-pointer flex items-center gap-3"
          >
            <span className="w-10 h-10 rounded-xl bg-[var(--emerald-soft)] text-[var(--emerald)] flex items-center justify-center text-lg shrink-0">
              📝
            </span>
            <div>
              <div className="font-bold text-sm text-[var(--ink)]">Contrôle blanc</div>
              <div className="text-xs text-[var(--muted)]">Sujets de 4e pour s&apos;entraîner en conditions réelles</div>
            </div>
          </button>
        </div>
      </section>

      {/* Upcoming Scheduled Exams List (with concrete readiness gauge & delete button) */}
      <section data-testid="home-upcoming-exams" className="space-y-2.5">
        {upcomingExams.length > 0 && (
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
              Contrôles à préparer
            </h2>
            <button
              type="button"
              onClick={() => setExamModalOpen(true)}
              className="text-xs font-semibold text-[var(--accent)] bg-transparent border-0 cursor-pointer hover:underline"
            >
              + Ajouter
            </button>
          </div>
        )}

        <ul className="list-none p-0 m-0 space-y-2.5">
          {upcomingExams.map(({ exam, days, chapterTitles, readiness }) => (
            <li
              key={exam.id}
              className="cap-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[var(--amber-soft)] text-[var(--amber)]">
                    {days <= 0 ? "Aujourd'hui" : days === 1 ? 'Demain' : `Dans ${days} j`}
                  </span>
                  <strong className="text-sm font-bold text-[var(--ink)]">{exam.title}</strong>
                </div>
                {chapterTitles.length > 0 && (
                  <p className="text-xs text-[var(--muted)] m-0">
                    {chapterTitles.join(' · ')}
                  </p>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <div className="w-28 h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--emerald)] transition-all"
                      style={{ width: `${readiness.percent > 0 ? Math.max(8, readiness.percent) : 0}%` }}
                    />
                  </div>
                  <span className="text-xs font-semibold text-[var(--ink-soft)]">
                    Préparation : {readiness.percent} %
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => launchDailySession({ examId: exam.id })}
                  className="cap-btn-soft px-3.5 py-1.5 text-xs"
                >
                  Réviser
                </button>
                <button
                  type="button"
                  data-testid="exam-delete-btn"
                  onClick={() => deleteExam(exam.id)}
                  aria-label={`Supprimer ${exam.title}`}
                  className="cap-btn-soft px-3 py-1.5 text-xs text-[var(--rose)]"
                >
                  Retirer
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <ExamModal open={examModalOpen} onClose={() => setExamModalOpen(false)} />
      <BlockerDrawer open={blockerOpen} onClose={() => setBlockerOpen(false)} />
    </div>
  );
};
