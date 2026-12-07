import React, { useMemo, useState } from 'react';
import { gradeQuestion, score20 } from '../../core/grading';
import { plainTitle } from '../../core/sanitize';
import type { DstExam } from '../../core/types';
import { isoToday } from '../../engines/fsrs';
import { RichText } from '../components/RichText';
import { SvgFigure } from '../components/SvgFigure';
import { QuestionInput } from '../session/QuestionInput';
import { useApp } from '../state/AppContext';

export const ControleBlancView: React.FC = () => {
  const { contentIndex, navigate, recordControleBlanc } = useApp();

  const allDsts = useMemo(() => {
    const out: { dst: DstExam; chapterTitle: string; subjectName: string }[] = [];
    for (const ch of contentIndex.getChapters({ level: '4e' })) {
      const subName = contentIndex.getSubject(ch.subjectId)?.name ?? ch.subjectId;
      for (const dst of ch.dsts) {
        out.push({ dst, chapterTitle: plainTitle(ch.title), subjectName: subName });
      }
    }
    return out;
  }, [contentIndex]);

  const [activeDst, setActiveDst] = useState<DstExam | null>(null);
  const [answers, setAnswers] = useState<Record<number, unknown>>({});
  const [result, setResult] = useState<{
    s20: number;
    earned: number;
    total: number;
    details: { correct: boolean; explanation: string }[];
  } | null>(null);

  const startDst = (dst: DstExam) => {
    setActiveDst(dst);
    setAnswers({});
    setResult(null);
  };

  const handleSubmit = () => {
    if (!activeDst) return;
    let earned = 0;
    let total = 0;
    const details: { correct: boolean; explanation: string }[] = [];

    activeDst.questions.forEach((q, idx) => {
      const pts = q.points ?? 1;
      total += pts;
      let val = answers[idx];
      if (q.type === 'match' && val && typeof val === 'object') {
        const pairs = (q.items ?? []) as [string, string][];
        const rec = val as Record<number, string>;
        val = pairs.map((_p, i) => rec[i] ?? '');
      }
      if (q.type === 'order' && Array.isArray(val)) {
        const items = (q.items ?? []) as string[];
        val = (val as number[]).map((i) => items[i] ?? '');
      }
      const g = gradeQuestion(q, val);
      if (g.correct) earned += pts;
      details.push({ correct: g.correct, explanation: q.explanation || g.diagnostic || g.note || '' });
    });

    const s20 = score20(earned, Math.max(1, total));
    setResult({ s20, earned, total, details });
    recordControleBlanc({
      dstId: activeDst.id,
      chapterId: activeDst.chapterId,
      subjectId: activeDst.subjectId,
      title: plainTitle(activeDst.title),
      date: isoToday(),
      score20: s20,
      earned,
      total,
    });
  };

  return (
    <div data-testid="controle-blanc-view" className="max-w-4xl mx-auto space-y-5 cap-fade-in">
      <div>
        <button
          type="button"
          onClick={() => (activeDst ? setActiveDst(null) : navigate('#/explorer'))}
          className="text-xs font-bold text-[var(--accent)] bg-transparent border-0 p-0 mb-1 cursor-pointer hover:underline"
        >
          ← {activeDst ? 'Tous les contrôles blancs' : 'Retour à Explorer'}
        </button>
        <h1 className="text-2xl font-extrabold m-0">Contrôle blanc volontaire (4e)</h1>
        <p className="text-sm text-[var(--muted)] m-0">
          Entraînement noté sur 20 uniquement quand tu choisis de te tester en conditions réelles ({allDsts.length} sujets).
        </p>
      </div>

      {activeDst ? (
        <section className="cap-card-elevated p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-xl font-extrabold m-0">{plainTitle(activeDst.title)}</h2>
              <p className="text-xs text-[var(--muted)] m-0 mt-0.5">
                {activeDst.questions.length} questions · ~{activeDst.minutes} min
              </p>
            </div>
            {result && (
              <div
                data-testid="controle-blanc-score20"
                className="px-4 py-2 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] font-extrabold text-lg"
              >
                {result.s20.toFixed(1)} / 20
              </div>
            )}
          </div>

          <div className="space-y-4">
            {activeDst.questions.map((q, idx) => (
              <div
                key={q.id || idx}
                className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3"
              >
                <div className="text-xs font-bold text-[var(--muted)]">
                  Question {idx + 1} / {activeDst.questions.length}
                </div>
                <RichText html={q.prompt} inlineFigs={q.inlineFigs} className="text-sm font-bold" />
                {q.fig && <SvgFigure fig={q.fig} />}
                <QuestionInput
                  question={q}
                  value={answers[idx] ?? null}
                  onChange={(v) => setAnswers((prev) => ({ ...prev, [idx]: v }))}
                  disabled={Boolean(result)}
                />
                {result?.details[idx] && (
                  <div
                    className={`text-xs rounded-xl p-2.5 ${
                      result.details[idx]!.correct
                        ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                        : 'bg-[var(--rose-soft)] text-[var(--rose)]'
                    }`}
                  >
                    <strong>{result.details[idx]!.correct ? '✓ Correct' : '✗ À revoir'}</strong>
                    {result.details[idx]!.explanation && (
                      <RichText html={result.details[idx]!.explanation} className="mt-1" />
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          {!result ? (
            <button
              type="button"
              data-testid="controle-blanc-submit-btn"
              onClick={handleSubmit}
              className="cap-btn-primary w-full py-3.5 text-base"
            >
              Corriger mon contrôle blanc
            </button>
          ) : (
            <div className="flex flex-wrap gap-2 justify-end">
              <button
                type="button"
                onClick={() => startDst(activeDst)}
                className="cap-btn-soft px-4 py-2 text-sm"
              >
                Recommencer
              </button>
              <button
                type="button"
                onClick={() => setActiveDst(null)}
                className="cap-btn-primary px-5 py-2 text-sm"
              >
                Choisir un autre sujet
              </button>
            </div>
          )}
        </section>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {allDsts.map(({ dst, chapterTitle, subjectName }) => (
            <article
              key={dst.id}
              data-testid="controle-blanc-card"
              data-dst-id={dst.id}
              className="cap-card p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[var(--accent)]">{subjectName}</span>
                  <span className="text-[var(--muted)]">
                    {dst.questions.length} q. · ~{dst.minutes} min
                  </span>
                </div>
                <h2 className="text-sm font-extrabold m-0">{plainTitle(dst.title)}</h2>
                <p className="text-xs text-[var(--muted)] m-0">{chapterTitle}</p>
              </div>

              <button
                type="button"
                data-testid="controle-blanc-start-btn"
                onClick={() => startDst(dst)}
                className="cap-btn-soft px-4 py-2 text-xs self-start"
              >
                Démarrer ce contrôle blanc →
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
