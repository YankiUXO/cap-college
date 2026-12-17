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
    updateSettings,
    deleteExam,
    navigate,
  } = useApp();

  const [examModalOpen, setExamModalOpen] = useState(false);
  const [blockerOpen, setBlockerOpen] = useState(false);

  const today = isoToday();
  const hasNotebook = db.settings.hasNotebook;
  const studyPace = db.settings.studyPace === 'fast' ? 'fast' : 'standard';
  const sessionDuration = db.settings.sessionDurationMinutes ?? 25;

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

  const revisionSheetCount = previewSession.cards.filter(
    (c) => c.phase === 'revision_sheet',
  ).length;

  return (
    <div className="max-w-2xl mx-auto space-y-5 cap-fade-in">
      {/* Main 1-tap Launchpad Card — Zero wizard, zero /20, calm warm paper */}
      <section className="cap-card-elevated p-5 sm:p-8 space-y-5 sm:space-y-6">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent)] m-0 mb-1">
              Ta séance du jour · 4e
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold m-0 leading-tight">
              Prêt pour ta séance en 3 actes ?
            </h1>
            <p className="text-sm sm:text-base text-[var(--muted)] m-0 mt-1.5">
              Échauffement mental, fiches de révision, exercices variés et défi guidé — un vrai bloc efficace.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              data-testid="home-rhythm-toggle"
              aria-pressed={studyPace === 'fast'}
              onClick={() =>
                updateSettings({
                  studyPace: studyPace === 'fast' ? 'standard' : 'fast',
                })
              }
              className={`px-3 py-2 rounded-full text-xs font-bold border transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                studyPace === 'fast'
                  ? 'bg-[var(--indigo-soft)] text-[var(--indigo)] border-[var(--indigo)]/35'
                  : 'bg-[var(--surface-2)] text-[var(--ink-soft)] border-[var(--border)]'
              }`}
            >
              {studyPace === 'fast' ? '⚡ Rythme rapide / Défi' : '🧭 Rythme standard'}
            </button>

            <button
              type="button"
              data-testid="home-notebook-toggle"
              aria-pressed={hasNotebook}
              onClick={toggleNotebook}
              className={`px-3 py-2 rounded-full text-xs font-bold border transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                hasNotebook
                  ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/30'
                  : 'bg-[var(--surface-2)] text-[var(--ink-soft)] border-[var(--border)]'
              }`}
            >
              {hasNotebook ? '📓 Avec cahier' : '📱 Sans cahier'}
            </button>
          </div>
        </div>

        <div
          data-testid="home-session-preview"
          className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-4 flex flex-col gap-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="space-y-0.5 min-w-0">
              <div className="text-sm font-bold text-[var(--ink)]">
                ~{previewSession.estimatedMinutes} min · {previewSession.cards.length} cartes en 3 actes
              </div>
              <div className="text-xs text-[var(--muted)]">
                {subjectTags}
                {revisionSheetCount > 0
                  ? ` · ${revisionSheetCount} fiche${revisionSheetCount > 1 ? 's' : ''} de révision`
                  : ''}
                {studyPace === 'fast' ? ' · positionnement rapide' : ''}
                {hasNotebook ? ' · 1 pause cahier' : ' · 100 % sur écran'}
              </div>
            </div>

            {/* Discreet 15 / 25 / 35 min duration selector (default 25 min) */}
            <div
              role="group"
              aria-label="Durée cible de la séance"
              data-testid="home-duration-selector"
              className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5 self-start sm:self-center shrink-0"
            >
              {([15, 25, 35] as const).map((mins) => {
                const active = sessionDuration === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    data-testid={`home-duration-${mins}`}
                    aria-pressed={active}
                    onClick={() => updateSettings({ sessionDurationMinutes: mins })}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'bg-transparent text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {mins} min
                  </button>
                );
              })}
            </div>
          </div>

          {upcomingExams[0] && (
            <span className="inline-block px-3 py-1 rounded-full text-xs font-bold bg-[var(--amber-soft)] text-[var(--amber)] self-start max-w-full truncate">
              Priorité : {upcomingExams[0].exam.title}
            </span>
          )}
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            data-testid="home-launch-btn"
            onClick={() => launchDailySession()}
            className="cap-btn-primary w-full py-3.5 sm:py-4 px-4 sm:px-6 text-[15px] sm:text-lg whitespace-nowrap"
          >
            <span>Lancer ma séance</span>
            <span className="text-xs sm:text-sm font-semibold opacity-90">
              (~{previewSession.estimatedMinutes} min)
            </span>
            <span aria-hidden="true">→</span>
          </button>

          <button
            type="button"
            data-testid="home-challenge-btn"
            onClick={() => launchDailySession({ mode: 'challenge', studyPace: 'fast' })}
            className="w-full rounded-2xl border border-[var(--indigo)]/35 bg-[var(--indigo-soft)]/70 hover:bg-[var(--indigo-soft)] text-[var(--indigo)] px-4 py-3 text-xs sm:text-sm font-bold transition-colors cursor-pointer flex items-center justify-between gap-2 text-left"
          >
            <span className="min-w-0">
              🏆 Mode Défi transversal · Problèmes avancés multi-matières avec indices progressifs
            </span>
            <span aria-hidden="true" className="shrink-0">→</span>
          </button>
        </div>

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
            <div className="min-w-0">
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
            <div className="min-w-0">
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
            <div className="min-w-0">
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
            <div className="min-w-0">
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
