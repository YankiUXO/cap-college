import React, { useMemo, useState } from 'react';
import { plainTitle } from '../../core/sanitize';
import type { Chapter, SubjectId } from '../../core/types';
import { RichText } from '../components/RichText';
import { SvgFigure } from '../components/SvgFigure';
import { useApp } from '../state/AppContext';
import { InteractiveLabWidget } from '../widgets/InteractiveLabWidget';

export const ExplorerView: React.FC = () => {
  const { contentIndex, navigate, launchDailySession } = useApp();
  const subjects = useMemo(() => contentIndex.getSubjects(), [contentIndex]);

  const [selectedSubject, setSelectedSubject] = useState<SubjectId | null>(null);
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const chapters = useMemo(() => {
    const list = contentIndex.getChapters(
      selectedSubject ? { subjectId: selectedSubject, level: '4e' } : { level: '4e' },
    );
    const q = search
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
  }, [contentIndex, selectedSubject, search]);

  const selectedChapter: Chapter | undefined = selectedChapterId
    ? (contentIndex.getChapter(selectedChapterId) ?? undefined)
    : undefined;

  return (
    <div data-testid="explorer-view" className="space-y-5 cap-fade-in">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold m-0">Explorer la 4e</h1>
        <p className="text-sm text-[var(--muted)] m-0">
          8 matières, méthodes pas à pas, labos interactifs, ateliers langues audio et contrôles blancs volontaires.
        </p>
      </div>

      {/* Spotlight quick doors: Ateliers Langues & Contrôle blanc volontaire */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          data-testid="explorer-open-langues"
          onClick={() => navigate('#/langues')}
          className="cap-card p-4 text-left hover:border-[var(--accent)] transition-all cursor-pointer flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center text-xl shrink-0">
              🎧
            </span>
            <div>
              <div className="font-bold text-sm text-[var(--ink)]">Ateliers Langues</div>
              <div className="text-xs text-[var(--muted)]">
                FR / EN / ES · Verbes, grammaire, audio &amp; IPA
              </div>
            </div>
          </div>
          <span className="text-[var(--muted)]">→</span>
        </button>

        <button
          type="button"
          data-testid="explorer-open-controle-blanc"
          onClick={() => navigate('#/controle-blanc')}
          className="cap-card p-4 text-left hover:border-[var(--accent)] transition-all cursor-pointer flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-[var(--amber-soft)] text-[var(--amber)] flex items-center justify-center text-xl shrink-0">
              📝
            </span>
            <div>
              <div className="font-bold text-sm text-[var(--ink)]">Contrôle blanc volontaire</div>
              <div className="text-xs text-[var(--muted)]">
                33 vrais DST &amp; IE de 4e pour se tester en conditions réelles
              </div>
            </div>
          </div>
          <span className="text-[var(--muted)]">→</span>
        </button>
      </div>

      {/* Search bar */}
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Rechercher un chapitre ou un thème de 4e..."
        className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-4 py-3 text-sm shadow-sm"
      />

      {/* 8 Subjects selector */}
      <div className="space-y-2">
        {selectedSubject && (
          <button
            type="button"
            onClick={() => {
              setSelectedSubject(null);
              setSelectedChapterId(null);
            }}
            className="text-xs font-bold text-[var(--accent)] bg-transparent border-0 p-0 cursor-pointer hover:underline"
          >
            ← Afficher les 8 matières
          </button>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {subjects.map((sub) => {
            const active = selectedSubject === sub.id;
            return (
              <button
                key={sub.id}
                type="button"
                data-testid={`explorer-subject-${sub.id}`}
                aria-pressed={active}
                onClick={() => {
                  setSelectedSubject(sub.id);
                  setSelectedChapterId(null);
                }}
                className={`cap-card p-3.5 text-left transition-all cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="font-bold text-sm text-[var(--ink)]">{sub.name}</div>
                <div className="text-xs text-[var(--muted)] mt-0.5">{sub.chapterCount} chapitres</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Chapter Detail OR Chapter Cards Grid */}
      {selectedChapter ? (
        <section data-testid="explorer-chapter-detail" className="cap-card-elevated p-5 sm:p-6 space-y-5 cap-fade-in">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <button
                type="button"
                onClick={() => setSelectedChapterId(null)}
                className="text-xs font-bold text-[var(--accent)] bg-transparent border-0 p-0 mb-1 cursor-pointer hover:underline"
              >
                ← Tous les chapitres
              </button>
              <h2 className="text-xl font-extrabold m-0">{plainTitle(selectedChapter.title)}</h2>
              <p className="text-xs text-[var(--muted)] m-0 mt-0.5">{selectedChapter.theme}</p>
            </div>

            <button
              type="button"
              data-testid="explorer-method-practice-btn"
              onClick={() => launchDailySession({ scopeChapterId: selectedChapter.id })}
              className="cap-btn-primary px-4 py-2 text-xs sm:text-sm"
            >
              Lancer une mini-séance en cartes →
            </button>
          </div>

          {selectedChapter.synth.fig && (
            <SvgFigure fig={selectedChapter.synth.fig} testId="card-svg-figure" />
          )}

          {/* Interactive Lab Widgets present in chapter */}
          {selectedChapter.lesson.some((b) => b.widget) && (
            <div data-testid="explorer-lab-container" className="space-y-3">
              <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                Labos interactifs du chapitre
              </h3>
              {selectedChapter.lesson
                .filter((b) => Boolean(b.widget))
                .map((b, i) => (
                  <InteractiveLabWidget key={i} descriptor={b.widget!} />
                ))}
            </div>
          )}

          {/* Compact Methods List (Si on te demande / Méthode / Piège — never a wall of text) */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
              Méthodes clés ({selectedChapter.synth.methods.length})
            </h3>
            {selectedChapter.synth.methods.map((m) => (
              <div
                key={m.id}
                className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-2"
              >
                <div className="font-bold text-sm text-[var(--ink)]">{plainTitle(m.ifAsked)}</div>
                <p className="text-sm text-[var(--ink-soft)] m-0">{plainTitle(m.method)}</p>
                {m.trap && (
                  <p className="text-xs text-[var(--amber)] m-0">
                    <strong>Piège :</strong> {plainTitle(m.trap)}
                  </p>
                )}
                <button
                  type="button"
                  data-testid="explorer-method-practice-btn"
                  onClick={() =>
                    launchDailySession({
                      scopeChapterId: selectedChapter.id,
                      scopeMethodId: m.id,
                    })
                  }
                  className="cap-btn-soft px-3.5 py-1.5 text-xs"
                >
                  Pratiquer cette méthode →
                </button>
              </div>
            ))}
          </div>

          {/* Worked examples collapsible */}
          {selectedChapter.workedExamples.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                Exemples résolus ({selectedChapter.workedExamples.length})
              </h3>
              {selectedChapter.workedExamples.slice(0, 3).map((ex) => (
                <details
                  key={ex.id}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm"
                >
                  <summary className="cursor-pointer font-semibold">{ex.heading}</summary>
                  <div className="mt-2">
                    <RichText html={ex.html} inlineFigs={ex.inlineFigs} />
                  </div>
                </details>
              ))}
            </div>
          )}
        </section>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {chapters.map((ch) => {
            const hasLab = ch.lesson.some((b) => Boolean(b.widget));
            return (
              <button
                key={ch.id}
                type="button"
                data-testid="explorer-chapter-card"
                data-chapter-id={ch.id}
                onClick={() => setSelectedChapterId(ch.id)}
                className="cap-card p-4 text-left hover:border-[var(--accent)] transition-all cursor-pointer space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--accent)]">
                    {contentIndex.getSubject(ch.subjectId)?.shortName ?? ch.subjectId}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {hasLab && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)]">
                        Labo
                      </span>
                    )}
                    <span className="text-[11px] text-[var(--muted)]">
                      {ch.synth.methods.length} méth.
                    </span>
                  </div>
                </div>
                <div className="font-bold text-sm text-[var(--ink)]">{plainTitle(ch.title)}</div>
                <div className="text-xs text-[var(--muted)] line-clamp-1">{ch.theme}</div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
