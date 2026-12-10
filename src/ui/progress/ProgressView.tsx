import React, { useMemo, useState } from 'react';
import { plainTitle } from '../../core/sanitize';
import { computeExamReadiness } from '../../engines/exam-readiness';
import { diffDaysIso, isoToday } from '../../engines/fsrs';
import { RichText } from '../components/RichText';
import { ExamModal } from '../home/ExamModal';
import { useApp } from '../state/AppContext';

const SUBJECT_LABELS: Record<string, string> = {
  maths: 'Maths',
  fr: 'Français',
  phys: 'Physique-Chimie',
  svt: 'SVT',
  hg: 'HG-EMC',
  en: 'Anglais',
  es: 'Espagnol',
  tech: 'Technologie',
};

/**
 * Student Progress View (`#/progress`).
 * STRICT INVARIANT (Q6a): ZERO `/20` score text anywhere in this view!
 * Shows concrete, empowering milestones: methods solidified, soft streak, exam readiness,
 * Contrôles blancs practice count, and Ateliers Langues activity.
 */
export const ProgressView: React.FC = () => {
  const { db, contentIndex, launchDailySession, navigate } = useApp();
  const [examModalOpen, setExamModalOpen] = useState(false);
  const today = isoToday();

  const solidifiedMethods = useMemo(() => {
    const items: { id: string; title: string; chapterTitle: string; subjectId: string }[] = [];
    const seen = new Set<string>();

    for (const [id, card] of Object.entries(db.fsrs ?? {})) {
      if (card.reps >= 1 && card.lapses === 0 && !seen.has(id)) {
        seen.add(id);
        const method = contentIndex.getMethod(id);
        const notion = contentIndex.getNotion(id);
        const ch = contentIndex.getChapter(method?.chapterId || notion?.chapterId || '');
        items.push({
          id,
          title: method?.ifAsked || notion?.label || ch?.title || id,
          chapterTitle: ch ? plainTitle(ch.title) : '',
          subjectId: method?.subjectId || notion?.subjectId || ch?.subjectId || 'maths',
        });
      }
    }

    for (const np of Object.values(db.notions ?? {})) {
      if (np.seen && np.masteryScore >= 50 && !seen.has(np.notionId)) {
        seen.add(np.notionId);
        const notion = contentIndex.getNotion(np.notionId);
        const ch = contentIndex.getChapter(np.chapterId);
        items.push({
          id: np.notionId,
          title: notion?.label || ch?.title || np.notionId,
          chapterTitle: ch ? plainTitle(ch.title) : '',
          subjectId: np.subjectId,
        });
      }
    }

    return items;
  }, [db.fsrs, db.notions, contentIndex]);

  const examReadiness = useMemo(() => {
    return Object.values(db.exams ?? {})
      .filter((e) => e && !e.archived)
      .map((ex) => {
        const days = diffDaysIso(today, ex.examDate);
        const readiness = computeExamReadiness(ex, db, contentIndex);
        return { exam: ex, days, readiness };
      })
      .sort((a, b) => a.days - b.days);
  }, [db, contentIndex, today]);

  const totalCardsCompleted = useMemo(
    () => db.sessions.reduce((sum, s) => sum + s.cards.length, 0),
    [db.sessions],
  );

  // F29: Qualitative Contrôles blancs summary (STRICTLY ZERO /20!)
  const dstProgress = useMemo(() => {
    const results = db.controleBlancResults ?? [];
    const uniqueDsts = new Set(results.map((r) => r.dstId));
    const uniqueSubjects = [
      ...new Set(
        results
          .map((r) => r.subjectId)
          .filter((sid): sid is string => typeof sid === 'string' && sid.length > 0),
      ),
    ];
    return {
      completedCount: results.length,
      uniqueSubjectsCount: uniqueSubjects.length,
      uniqueDstCount: uniqueDsts.size,
      subjectLabels: uniqueSubjects.map((sid) => SUBJECT_LABELS[sid] ?? sid),
    };
  }, [db.controleBlancResults]);

  // F29: Qualitative Ateliers Langues summary (STRICTLY ZERO /20!)
  const langProgress = useMemo(() => {
    const enIrrCards = Object.values(db.langSRS?.enIrr ?? {});
    const enIrrMastered = enIrrCards.filter((c) => c.box >= 3).length;
    const enIrrAttempts = enIrrCards.reduce((s, c) => s + c.ok + c.ko, 0);

    const vocabEnCards = Object.values(db.langSRS?.vocab?.en ?? {});
    const vocabEsCards = Object.values(db.langSRS?.vocab?.es ?? {});
    const vocabSeen = vocabEnCards.length + vocabEsCards.length;
    const vocabAttempts =
      vocabEnCards.reduce((s, c) => s + c.ok + c.ko, 0) +
      vocabEsCards.reduce((s, c) => s + c.ok + c.ko, 0);

    const grammarEntries = Object.values(db.langSRS?.grammar ?? {});
    const grammarAttempts = grammarEntries.reduce((s, g) => s + g.ok + g.ko, 0);

    const conjFrEntries = Object.values(db.langStats?.conj?.fr ?? {});
    const conjEsEntries = Object.values(db.langStats?.conj?.es ?? {});
    const conjAttempts =
      conjFrEntries.reduce((s, c) => s + c.ok + c.ko, 0) +
      conjEsEntries.reduce((s, c) => s + c.ok + c.ko, 0);

    const totalExercises = enIrrAttempts + vocabAttempts + grammarAttempts + conjAttempts;

    return {
      enIrrSeen: enIrrCards.length,
      enIrrMastered,
      vocabSeen,
      grammarRules: grammarEntries.length,
      grammarAttempts,
      conjAttempts,
      totalExercises,
    };
  }, [db.langSRS, db.langStats]);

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

      {/* F29: Unified Effort Summaries — Contrôles blancs & Ateliers Langues (STRICTLY ZERO /20!) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <section data-testid="progress-dst-summary" className="cap-card p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold m-0">📝 Contrôles blancs</h2>
            <button
              type="button"
              onClick={() => navigate('#/controle-blanc')}
              className="text-xs font-semibold text-[var(--accent)] bg-transparent border-0 cursor-pointer hover:underline shrink-0"
            >
              Ouvrir →
            </button>
          </div>
          {dstProgress.completedCount > 0 ? (
            <div className="space-y-1">
              <div className="text-2xl font-extrabold text-[var(--emerald)]">
                {dstProgress.completedCount} sujet{dstProgress.completedCount > 1 ? 's' : ''} réalisé
                {dstProgress.completedCount > 1 ? 's' : ''}
              </div>
              <p className="text-xs text-[var(--muted)] m-0">
                {dstProgress.uniqueSubjectsCount} matière
                {dstProgress.uniqueSubjectsCount > 1 ? 's' : ''} entraînée
                {dstProgress.uniqueSubjectsCount > 1 ? 's' : ''}
                {dstProgress.subjectLabels.length > 0
                  ? ` : ${dstProgress.subjectLabels.join(', ')}`
                  : ''}
                . Tes erreurs nourrissent tes révisions ciblées.
              </p>
            </div>
          ) : (
            <p className="text-xs text-[var(--muted)] m-0 leading-relaxed">
              Aucun contrôle blanc réalisé pour le moment. Entraîne-toi en conditions réelles quand tu le souhaites : chaque sujet complété compte dans ta régularité.
            </p>
          )}
        </section>

        <section data-testid="progress-lang-summary" className="cap-card p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold m-0">🎧 Ateliers Langues</h2>
            <button
              type="button"
              onClick={() => navigate('#/langues')}
              className="text-xs font-semibold text-[var(--accent)] bg-transparent border-0 cursor-pointer hover:underline shrink-0"
            >
              Ouvrir →
            </button>
          </div>
          {langProgress.totalExercises > 0 ? (
            <div className="space-y-1">
              <div className="text-2xl font-extrabold text-[var(--indigo)]">
                {langProgress.totalExercises} exercice{langProgress.totalExercises > 1 ? 's' : ''}{' '}
                pratiqué{langProgress.totalExercises > 1 ? 's' : ''}
              </div>
              <p className="text-xs text-[var(--muted)] m-0">
                Anglais, Espagnol &amp; Français : {langProgress.enIrrSeen} verbe
                {langProgress.enIrrSeen > 1 ? 's' : ''} irrégulier
                {langProgress.enIrrSeen > 1 ? 's' : ''} ({langProgress.enIrrMastered} ancré
                {langProgress.enIrrMastered > 1 ? 's' : ''}), {langProgress.vocabSeen} mot
                {langProgress.vocabSeen > 1 ? 's' : ''} de vocabulaire, {langProgress.grammarRules}{' '}
                règle{langProgress.grammarRules > 1 ? 's' : ''} de grammaire et{' '}
                {langProgress.conjAttempts} essai{langProgress.conjAttempts > 1 ? 's' : ''} de
                conjugaison.
              </p>
            </div>
          ) : (
            <p className="text-xs text-[var(--muted)] m-0 leading-relaxed">
              Pratique les verbes irréguliers, la grammaire, le vocabulaire et l&apos;audio en Anglais, Espagnol et Français : chaque série renforce ta régularité.
            </p>
          )}
        </section>
      </div>

      {/* Exam readiness */}
      <section data-testid="progress-exam-readiness" className="cap-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-lg font-bold m-0">Préparation aux prochains contrôles</h2>
          {examReadiness.length > 0 && (
            <button
              type="button"
              data-testid="progress-add-exam-btn"
              onClick={() => setExamModalOpen(true)}
              className="cap-btn-soft px-3.5 py-1.5 text-xs shrink-0"
            >
              + Ajouter un contrôle
            </button>
          )}
        </div>
        {examReadiness.length > 0 ? (
          <div className="space-y-3">
            {examReadiness.map(({ exam, days, readiness }) => (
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
                    {readiness.solidCount} notion{readiness.solidCount > 1 ? 's' : ''} solide
                    {readiness.solidCount > 1 ? 's' : ''} sur {Math.max(1, readiness.totalNotions)} ·{' '}
                    {readiness.percent} % prêt
                  </div>
                  <div className="w-44 h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--emerald)]"
                      style={{ width: `${readiness.percent > 0 ? Math.max(6, readiness.percent) : 0}%` }}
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
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-4">
            <p className="text-sm text-[var(--muted)] m-0">
              Aucun contrôle planifié pour le moment. Planifie ton prochain contrôle pour caler tes séances dessus.
            </p>
            <button
              type="button"
              data-testid="progress-add-exam-btn"
              onClick={() => setExamModalOpen(true)}
              className="cap-btn-primary px-4 py-2 text-xs shrink-0 self-start sm:self-center"
            >
              + Ajouter un contrôle
            </button>
          </div>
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
                  <RichText as="span" html={item.title} className="font-semibold text-[var(--ink)]" />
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

      <ExamModal open={examModalOpen} onClose={() => setExamModalOpen(false)} />
    </div>
  );
};
