import React, { useMemo } from 'react';
import { plainTitle } from '../../core/sanitize';
import { diffDaysIso, isoToday } from '../../engines/fsrs';
import { useApp } from '../state/AppContext';

/**
 * Student Progress View (`#/progress`).
 * STRICT INVARIANT (Q6a): ZERO `/20` score text anywhere in this view!
 * Shows concrete, empowering milestones: methods solidified, soft streak, and exam readiness.
 */
export const ProgressView: React.FC = () => {
  const { db, contentIndex, launchDailySession } = useApp();
  const today = isoToday();

  const solidifiedMethods = useMemo(() => {
    const items: { id: string; title: string; chapterTitle: string; subjectId: string }[] = [];
    const seen = new Set<string>();

    for (const [id, card] of Object.entries(db.fsrs)) {
      if (card.reps >= 1 && card.lapses === 0 && !seen.has(id)) {
        seen.add(id);
        const method = contentIndex.getMethod(id);
        const notion = contentIndex.getNotion(id);
        const ch = contentIndex.getChapter(method?.chapterId || notion?.chapterId || '');
        items.push({
          id,
          title: plainTitle(method?.ifAsked || notion?.label || ch?.title || id),
          chapterTitle: ch ? plainTitle(ch.title) : '',
          subjectId: method?.subjectId || notion?.subjectId || ch?.subjectId || 'maths',
        });
      }
    }

    for (const np of Object.values(db.notions)) {
      if (np.seen && np.masteryScore >= 50 && !seen.has(np.notionId)) {
        seen.add(np.notionId);
        const notion = contentIndex.getNotion(np.notionId);
        const ch = contentIndex.getChapter(np.chapterId);
        items.push({
          id: np.notionId,
          title: plainTitle(notion?.label || ch?.title || np.notionId),
          chapterTitle: ch ? plainTitle(ch.title) : '',
          subjectId: np.subjectId,
        });
      }
    }

    return items;
  }, [db.fsrs, db.notions, contentIndex]);

  const examReadiness = useMemo(() => {
    return Object.values(db.exams)
      .filter((e) => e && !e.archived)
      .map((ex) => {
        const days = diffDaysIso(today, ex.examDate);
        const notions = ex.chapterIds.flatMap((id) => contentIndex.getChapter(id)?.notions ?? []);
        const solidCount = notions.filter((nid) => (db.notions[nid]?.masteryScore ?? 0) >= 60).length;
        const pct = notions.length > 0 ? Math.round((solidCount / notions.length) * 100) : 0;
        return { exam: ex, days, solidCount, totalNotions: notions.length, pct };
      })
      .sort((a, b) => a.days - b.days);
  }, [db.exams, db.notions, contentIndex, today]);

  const totalCardsCompleted = useMemo(
    () => db.sessions.reduce((sum, s) => sum + s.cards.length, 0),
    [db.sessions],
  );

  return (
    <div data-testid="progress-view" className="max-w-3xl mx-auto space-y-5 cap-fade-in">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold m-0">Mes progrès</h1>
        <p className="text-sm text-[var(--muted)] m-0">
          Ce que tu sais faire aujourd&apos;hui — à ton rythme, sans note stressante.
        </p>
      </div>

      {/* Key empowering milestones */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div data-testid="progress-streak-value" className="cap-card p-5">
          <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
            Régularité douce
          </div>
          <div className="text-3xl font-extrabold mt-1 text-[var(--amber)]">
            {db.streak.current} jour{db.streak.current > 1 ? 's' : ''}
          </div>
          <div className="text-xs text-[var(--muted)] mt-1">
            Record : {db.streak.best} j · 1 jour de grâce par semaine
          </div>
        </div>

        <div className="cap-card p-5">
          <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
            Méthodes solidifiées
          </div>
          <div className="text-3xl font-extrabold mt-1 text-[var(--emerald)]">
            {solidifiedMethods.length}
          </div>
          <div className="text-xs text-[var(--muted)] mt-1">
            {totalCardsCompleted} carte{totalCardsCompleted > 1 ? 's' : ''} complétée
            {totalCardsCompleted > 1 ? 's' : ''}
          </div>
        </div>

        <div className="cap-card p-5">
          <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
            Séances réalisées
          </div>
          <div className="text-3xl font-extrabold mt-1 text-[var(--accent)]">
            {db.sessions.length}
          </div>
          <div className="text-xs text-[var(--muted)] mt-1">
            Chaque sprint renforce ta mémoire
          </div>
        </div>
      </div>

      {/* Exam readiness */}
      <section data-testid="progress-exam-readiness" className="cap-card p-5 space-y-3">
        <h2 className="text-lg font-bold m-0">Préparation aux prochains contrôles</h2>
        {examReadiness.length > 0 ? (
          <div className="space-y-3">
            {examReadiness.map(({ exam, days, solidCount, totalNotions, pct }) => (
              <div
                key={exam.id}
                className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="font-bold text-sm">
                    {exam.title}{' '}
                    <span className="text-xs font-semibold text-[var(--amber)]">
                      ({days <= 0 ? "Aujourd'hui" : `J-${days}`})
                    </span>
                  </div>
                  <div className="text-xs text-[var(--muted)]">
                    {solidCount} notion{solidCount > 1 ? 's' : ''} solide
                    {solidCount > 1 ? 's' : ''} sur {Math.max(1, totalNotions)} · {pct} % prêt
                  </div>
                  <div className="w-44 h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--emerald)]"
                      style={{ width: `${Math.max(6, pct)}%` }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => launchDailySession({ examId: exam.id })}
                  className="cap-btn-soft px-4 py-1.5 text-xs self-start sm:self-center"
                >
                  S&apos;entraîner
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-[var(--muted)] m-0">
            Aucun contrôle planifié pour le moment. Tu peux en ajouter un en 2 clics depuis « Ma séance ».
          </p>
        )}
      </section>

      {/* Solidified methods list */}
      <section data-testid="progress-methods-solidified" className="cap-card p-5 space-y-3">
        <h2 className="text-lg font-bold m-0">Ce que tu sais déjà faire</h2>
        {solidifiedMethods.length > 0 ? (
          <ul className="list-none p-0 m-0 space-y-2">
            {solidifiedMethods.slice(0, 12).map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-[var(--surface-2)] px-3.5 py-2.5 text-sm"
              >
                <div>
                  <span className="font-semibold text-[var(--ink)]">{item.title}</span>
                  {item.chapterTitle && (
                    <span className="block text-xs text-[var(--muted)]">{item.chapterTitle}</span>
                  )}
                </div>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] shrink-0">
                  Acquis ✓
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--muted)] m-0">
            Lance ta première séance de 12 minutes : tes méthodes validées apparaîtront ici dès la fin du premier sprint.
          </p>
        )}
      </section>
    </div>
  );
};
