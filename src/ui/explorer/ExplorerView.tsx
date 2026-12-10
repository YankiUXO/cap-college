import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isAiFeatureEnabled } from '../../core/ai-connector';
import { plainTitle } from '../../core/sanitize';
import { getDstFormat } from '../../core/types';
import type {
  Chapter,
  DstExam,
  MethodItem,
  SubjectId,
  SvgAstNode,
  SynthesisRule,
} from '../../core/types';
import { generateDynamicExercises } from '../../engines/ai-workflows';
import { AiTutorDrawer } from '../ai/AiTutorDrawer';
import { RichText } from '../components/RichText';
import { SvgFigure } from '../components/SvgFigure';
import { useApp } from '../state/AppContext';
import { InteractiveLabWidget } from '../widgets/InteractiveLabWidget';

type ExplorerTab = 'methods' | 'cours' | 'examples' | 'glossary';

const TAB_ORDER: readonly ExplorerTab[] = ['methods', 'cours', 'examples', 'glossary'];

const RULE_KIND_META: Record<
  SynthesisRule['kind'],
  { label: string; badgeClass: string }
> = {
  rule: { label: 'Règle', badgeClass: 'cap-rule-badge--rule' },
  structure: { label: 'Structure', badgeClass: 'cap-rule-badge--structure' },
  formula: { label: 'Formule', badgeClass: 'cap-rule-badge--formula' },
  repere: { label: 'Repère', badgeClass: 'cap-rule-badge--repere' },
};

function normalizeFold(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMatchingGlossaryTerms(
  method: MethodItem,
  glossary: readonly [string, string][],
): [string, string][] {
  if (!glossary.length) return [];
  const haystack = normalizeFold(
    plainTitle(`${method.ifAsked} ${method.method} ${method.trap}`),
  );
  if (!haystack) return [];

  const matched: [string, string][] = [];
  const seen = new Set<string>();

  for (const entry of glossary) {
    const rawTerm = typeof entry[0] === 'string' ? entry[0].trim() : '';
    const rawDef = typeof entry[1] === 'string' ? entry[1].trim() : '';
    if (!rawTerm || !rawDef) continue;

    const fullNorm = normalizeFold(rawTerm);
    if (fullNorm.length < 2 || seen.has(fullNorm)) continue;

    const candidates: string[] = [fullNorm];
    const parenIdx = rawTerm.indexOf('(');
    if (parenIdx > 0) {
      const baseNorm = normalizeFold(rawTerm.slice(0, parenIdx).trim());
      if (baseNorm.length >= 3 && baseNorm !== fullNorm) {
        candidates.push(baseNorm);
      }
    }

    const isMatch = candidates.some((cand) => {
      const pluralSuffix = cand.length >= 4 && !cand.includes(' ') ? 's?' : '';
      const pattern = new RegExp(
        `(^|[^a-z0-9])${escapeRegex(cand)}${pluralSuffix}(?=$|[^a-z0-9])`,
        'i',
      );
      return pattern.test(haystack);
    });

    if (isMatch) {
      seen.add(fullNorm);
      matched.push([rawTerm, rawDef]);
    }
  }

  return matched;
}

function scrollPageToTop(): void {
  if (typeof document !== 'undefined') {
    document.documentElement.scrollTop = 0;
    if (document.body) {
      document.body.scrollTop = 0;
    }
  }
  if (
    typeof window !== 'undefined' &&
    typeof window.scrollTo === 'function' &&
    !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
  ) {
    try {
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch {
      window.scrollTo(0, 0);
    }
  }
}

export const ExplorerView: React.FC = () => {
  const {
    contentIndex,
    navigate,
    launchDailySession,
    launchDynamicExercisesSession,
    openControleBlanc,
    db,
    isOffline,
  } = useApp();
  const subjects = useMemo(() => contentIndex.getSubjects(), [contentIndex]);

  const dstCount = useMemo(
    () =>
      contentIndex
        .getChapters({ level: '4e' })
        .reduce((sum, c) => sum + (Array.isArray(c.dsts) ? c.dsts.length : 0), 0),
    [contentIndex],
  );

  const [selectedSubject, setSelectedSubject] = useState<SubjectId | null>(null);
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Chapter detail exploratory states
  const [activeTab, setActiveTab] = useState<ExplorerTab>('methods');
  const [openLessonIndices, setOpenLessonIndices] = useState<Set<number>>(() => new Set([0]));
  const [openGlossaryKey, setOpenGlossaryKey] = useState<string | null>(null);
  const [glossaryQuery, setGlossaryQuery] = useState('');
  const [flippedFlashcards, setFlippedFlashcards] = useState<Set<number>>(() => new Set());
  const [expandedMethodExamples, setExpandedMethodExamples] = useState<Set<string>>(
    () => new Set(),
  );
  const [highlightedExampleId, setHighlightedExampleId] = useState<string | null>(null);

  // Optional AI chapter assistant states (hidden when AI is OFF)
  const [aiTutorOpen, setAiTutorOpen] = useState(false);
  const [aiExLoading, setAiExLoading] = useState(false);
  const [aiExError, setAiExError] = useState<string | null>(null);
  const aiTutorEnabled = isAiFeatureEnabled(db.settings.ai, 'tutor');
  const aiDynExEnabled = isAiFeatureEnabled(db.settings.ai, 'dynamicExercises');

  const tabButtonRefs = useRef<Partial<Record<ExplorerTab, HTMLButtonElement | null>>>({});

  // Reset all chapter-local exploratory states when switching chapters
  useEffect(() => {
    setActiveTab('methods');
    setOpenLessonIndices(new Set([0]));
    setOpenGlossaryKey(null);
    setGlossaryQuery('');
    setFlippedFlashcards(new Set());
    setExpandedMethodExamples(new Set());
    setHighlightedExampleId(null);
    if (selectedChapterId) {
      scrollPageToTop();
    }
  }, [selectedChapterId]);

  const chapters = useMemo(() => {
    const list = contentIndex.getChapters(
      selectedSubject ? { subjectId: selectedSubject, level: '4e' } : { level: '4e' },
    );
    const q = normalizeFold(search.trim());
    if (!q) return list;
    return list.filter((c) => {
      const hay = normalizeFold(`${plainTitle(c.title)} ${c.theme} ${c.id}`);
      return hay.includes(q);
    });
  }, [contentIndex, selectedSubject, search]);

  const selectedChapter: Chapter | undefined = selectedChapterId
    ? (contentIndex.getChapter(selectedChapterId) ?? undefined)
    : undefined;

  const lessonList = useMemo(
    () => (Array.isArray(selectedChapter?.lesson) ? selectedChapter.lesson : []),
    [selectedChapter],
  );

  const labBlocks = useMemo(
    () => lessonList.filter((b) => Boolean(b.widget)),
    [lessonList],
  );

  // Exclude empty widget-only blocks (e.g. p_int.lesson[7]) since labs live above the tabs
  const courseLessonBlocks = useMemo(
    () =>
      lessonList.filter(
        (b) => Boolean(b.html && b.html.trim().length > 0) || Boolean(b.fig) || Boolean(b.fig2),
      ),
    [lessonList],
  );

  const methods = useMemo(
    () =>
      Array.isArray(selectedChapter?.synth?.methods) ? selectedChapter.synth.methods : [],
    [selectedChapter],
  );

  const rules = useMemo(
    () => (Array.isArray(selectedChapter?.synth?.rules) ? selectedChapter.synth.rules : []),
    [selectedChapter],
  );

  const workedExamples = useMemo(
    () =>
      Array.isArray(selectedChapter?.workedExamples) ? selectedChapter.workedExamples : [],
    [selectedChapter],
  );

  const glossary = useMemo(
    () => (Array.isArray(selectedChapter?.glossary) ? selectedChapter.glossary : []),
    [selectedChapter],
  );

  const flashcards = useMemo(
    () => (Array.isArray(selectedChapter?.flashcards) ? selectedChapter.flashcards : []),
    [selectedChapter],
  );

  const timeline = useMemo(
    () => (Array.isArray(selectedChapter?.timeline) ? selectedChapter.timeline : []),
    [selectedChapter],
  );

  const bands = useMemo(
    () => (Array.isArray(selectedChapter?.bands) ? selectedChapter.bands : []),
    [selectedChapter],
  );

  const glossaryTotalCount = glossary.length + flashcards.length + timeline.length;

  // F16 — Contrôles blancs linked to this chapter: direct `dst.chapterId` match first,
  // then DSTs (e.g. annales) whose questions overlap the chapter notions.
  const linkedDsts = useMemo(() => {
    if (!selectedChapter) return [] as { dst: DstExam; direct: boolean; overlap: number }[];
    const chNotions = new Set(selectedChapter.notions ?? []);
    const out: { dst: DstExam; direct: boolean; overlap: number }[] = [];
    for (const ch of contentIndex.getChapters({ level: '4e' })) {
      for (const dst of ch.dsts) {
        const direct = dst.chapterId === selectedChapter.id;
        const overlap = dst.questions.filter((q) => chNotions.has(q.notionId)).length;
        if (direct || overlap > 0) out.push({ dst, direct, overlap });
      }
    }
    return out.sort(
      (a, b) =>
        Number(b.direct) - Number(a.direct) ||
        b.overlap - a.overlap ||
        a.dst.id.localeCompare(b.dst.id),
    );
  }, [contentIndex, selectedChapter]);

  const bestScoreByDst = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of db.controleBlancResults ?? []) {
      if (!r || typeof r.dstId !== 'string' || !r.dstId || !Number.isFinite(r.score20)) continue;
      const prev = map.get(r.dstId);
      if (prev === undefined || r.score20 > prev) map.set(r.dstId, r.score20);
    }
    return map;
  }, [db.controleBlancResults]);

  const [generateFormat, setGenerateFormat] = useState<'court' | 'bilan'>('court');
  const [showAllLinkedDsts, setShowAllLinkedDsts] = useState(false);
  useEffect(() => {
    setShowAllLinkedDsts(false);
  }, [selectedChapterId]);

  const methodGlossaryMap = useMemo(() => {
    const map = new Map<string, [string, string][]>();
    for (const m of methods) {
      map.set(m.id, findMatchingGlossaryTerms(m, glossary));
    }
    return map;
  }, [methods, glossary]);

  const filteredGlossary = useMemo(() => {
    const q = normalizeFold(glossaryQuery.trim());
    if (!q) return glossary;
    return glossary.filter(([term, def]) => {
      return normalizeFold(`${term} ${def}`).includes(q);
    });
  }, [glossary, glossaryQuery]);

  const allLessonsOpen =
    courseLessonBlocks.length > 0 && openLessonIndices.size >= courseLessonBlocks.length;

  const allFlashcardsFlipped =
    flashcards.length > 0 && flippedFlashcards.size >= flashcards.length;

  const toggleLessonBlock = (idx: number) => {
    setOpenLessonIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  const toggleAllLessonBlocks = () => {
    if (allLessonsOpen) {
      setOpenLessonIndices(new Set());
    } else {
      setOpenLessonIndices(new Set(courseLessonBlocks.map((_, idx) => idx)));
    }
  };

  const toggleMethodExamplePreview = (methodId: string) => {
    setExpandedMethodExamples((prev) => {
      const next = new Set(prev);
      if (next.has(methodId)) {
        next.delete(methodId);
      } else {
        next.add(methodId);
      }
      return next;
    });
  };

  const jumpToWorkedExample = (exampleId: string) => {
    setHighlightedExampleId(exampleId);
    setActiveTab('examples');
  };

  const toggleFlashcard = (idx: number) => {
    setFlippedFlashcards((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  const toggleAllFlashcards = () => {
    if (allFlashcardsFlipped) {
      setFlippedFlashcards(new Set());
    } else {
      setFlippedFlashcards(new Set(flashcards.map((_, idx) => idx)));
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, tab: ExplorerTab) => {
    const idx = TAB_ORDER.indexOf(tab);
    if (idx < 0) return;

    let targetTab: ExplorerTab | null = null;
    if (e.key === 'ArrowRight') {
      targetTab = TAB_ORDER[(idx + 1) % TAB_ORDER.length] ?? null;
    } else if (e.key === 'ArrowLeft') {
      targetTab = TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length] ?? null;
    } else if (e.key === 'Home') {
      targetTab = TAB_ORDER[0] ?? null;
    } else if (e.key === 'End') {
      targetTab = TAB_ORDER[TAB_ORDER.length - 1] ?? null;
    }

    if (targetTab) {
      e.preventDefault();
      setActiveTab(targetTab);
      tabButtonRefs.current[targetTab]?.focus();
    }
  };

  const tabItems: {
    id: ExplorerTab;
    label: string;
    shortLabel: string;
    count: number;
    testId: string;
  }[] = [
    {
      id: 'methods',
      label: 'Méthodes pas à pas',
      shortLabel: 'Méthodes',
      count: methods.length,
      testId: 'explorer-tab-methods',
    },
    {
      id: 'cours',
      label: 'Comprendre le cours',
      shortLabel: 'Cours',
      count: courseLessonBlocks.length,
      testId: 'explorer-tab-cours',
    },
    {
      id: 'examples',
      label: 'Exemples résolus',
      shortLabel: 'Exemples',
      count: workedExamples.length,
      testId: 'explorer-tab-examples',
    },
    {
      id: 'glossary',
      label: 'Glossaire & Repères',
      shortLabel: 'Glossaire',
      count: glossaryTotalCount,
      testId: 'explorer-tab-glossary',
    },
  ];

  const getTimelineDotColor = (idx: number): string | undefined => {
    for (const [startIdx, endIdx, , color] of bands) {
      if (idx >= startIdx && idx <= endIdx && typeof color === 'string' && color.trim()) {
        return color;
      }
    }
    return undefined;
  };

  return (
    <div data-testid="explorer-view" className="space-y-5 cap-fade-in">
      {!selectedChapter && (
        <>
          <div className="space-y-1">
            <h1 className="text-2xl font-extrabold m-0">Explorer la 4e</h1>
            <p className="text-sm text-[var(--muted)] m-0">
              8 matières, cours complets, méthodes pas à pas, labos interactifs, ateliers langues audio et contrôles blancs volontaires.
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
                {dstCount} sujets types DST de 4e pour se tester en conditions réelles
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
                <div className="text-xs text-[var(--muted)] mt-0.5">
                  {sub.chapterCount} chapitres
                </div>
              </button>
            );
          })}
        </div>
      </div>
        </>
      )}

      {/* Selected Chapter Detail OR Chapter Cards Grid */}
      {selectedChapter ? (
        <section
          data-testid="explorer-chapter-detail"
          className="cap-card-elevated p-5 sm:p-6 space-y-5 cap-fade-in"
        >
          {/* Always-visible header: Back button MUST remain the very first button inside explorer-chapter-detail */}
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0 space-y-1">
              <button
                type="button"
                data-testid="explorer-back-btn"
                aria-label="Retour à tous les chapitres"
                onClick={() => {
                  setSelectedChapterId(null);
                  scrollPageToTop();
                }}
                className="text-xs font-bold text-[var(--accent)] bg-transparent border-0 p-0 mb-1 cursor-pointer hover:underline"
              >
                ← Tous les chapitres
              </button>
              <h2 className="text-xl font-extrabold m-0">{plainTitle(selectedChapter.title)}</h2>
              <p className="text-xs text-[var(--muted)] m-0">{selectedChapter.theme}</p>
              <div className="flex flex-wrap gap-1.5 pt-1" data-testid="explorer-header-pills">
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)]">
                  {methods.length} méth.
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)]">
                  {courseLessonBlocks.length}{' '}
                  {courseLessonBlocks.length > 1 ? 'parties de cours' : 'partie de cours'}
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)]">
                  {workedExamples.length} {workedExamples.length > 1 ? 'exemples' : 'exemple'}
                </span>
                {glossaryTotalCount > 0 && (
                  <span
                    data-testid="explorer-header-glossary-pill"
                    title={[
                      glossary.length > 0
                        ? `${glossary.length} ${glossary.length > 1 ? 'termes' : 'terme'}`
                        : null,
                      flashcards.length > 0
                        ? `${flashcards.length} ${flashcards.length > 1 ? 'cartes mémo' : 'carte mémo'}`
                        : null,
                      timeline.length > 0
                        ? `${timeline.length} ${timeline.length > 1 ? 'repères' : 'repère'}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)]"
                  >
                    {glossaryTotalCount}{' '}
                    {glossaryTotalCount === 1
                      ? flashcards.length === 1
                        ? 'carte mémo'
                        : timeline.length === 1
                          ? 'repère'
                          : 'terme'
                      : flashcards.length > 0 || timeline.length > 0
                        ? 'termes & repères'
                        : 'termes'}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="explorer-chapter-practice-btn"
                onClick={() => launchDailySession({ scopeChapterId: selectedChapter.id })}
                className="cap-btn-primary px-4 py-2 text-xs sm:text-sm"
              >
                Lancer une mini-séance en cartes →
              </button>

              {aiTutorEnabled && (
                <button
                  type="button"
                  data-testid="explorer-ai-tutor-btn"
                  onClick={() => setAiTutorOpen(true)}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[var(--indigo-soft)] text-[var(--indigo)] border border-[var(--indigo)]/30 hover:bg-[var(--indigo)] hover:text-white transition-colors cursor-pointer"
                >
                  🤖 Tuteur IA du chapitre
                </button>
              )}

              {aiDynExEnabled && (
                <button
                  type="button"
                  data-testid="explorer-ai-exercises-btn"
                  disabled={aiExLoading || isOffline}
                  onClick={async () => {
                    setAiExError(null);
                    setAiExLoading(true);
                    try {
                      const res = await generateDynamicExercises({
                        db,
                        contentIndex,
                        chapterId: selectedChapter.id,
                        count: 5,
                        difficulty: db.settings.studyPace === 'fast' ? 'defi' : 'standard',
                        config: db.settings.ai,
                      });
                      if (!res.ok || !res.questions?.length) {
                        setAiExError(
                          res.error || "Impossible de générer la série d'exercices IA.",
                        );
                        return;
                      }
                      launchDynamicExercisesSession?.({
                        chapterId: selectedChapter.id,
                        questions: res.questions,
                        title: res.title,
                        isChallenge: db.settings.studyPace === 'fast',
                      });
                    } catch (err) {
                      setAiExError(
                        err instanceof Error ? err.message : 'Erreur de génération IA.',
                      );
                    } finally {
                      setAiExLoading(false);
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30 hover:bg-[var(--accent)] hover:text-[var(--accent-ink)] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {aiExLoading ? 'Génération IA…' : '✨ Exercices IA inédits (5 Q)'}
                </button>
              )}
            </div>
          </div>

          {aiExError && (
            <div
              role="alert"
              className="rounded-xl bg-[var(--rose-soft)] text-[var(--rose)] border border-[var(--rose)]/30 px-3.5 py-2 text-xs font-semibold"
            >
              {aiExError}
            </div>
          )}

          {aiTutorEnabled && (
            <AiTutorDrawer
              open={aiTutorOpen}
              onClose={() => setAiTutorOpen(false)}
              subjectId={selectedChapter.subjectId}
              chapterId={selectedChapter.id}
            />
          )}

          {/* Always-visible chapter diagram */}
          {selectedChapter.synth?.fig && (
            <SvgFigure fig={selectedChapter.synth.fig} testId="card-svg-figure" />
          )}

          {/* Always-visible Interactive Lab Widgets */}
          {labBlocks.length > 0 && (
            <div data-testid="explorer-lab-container" className="space-y-3">
              <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                Labos interactifs du chapitre
              </h3>
              {labBlocks.map((b, i) => (
                <InteractiveLabWidget
                  key={`${selectedChapter.id}-${b.widget!.id}-${i}`}
                  descriptor={b.widget!}
                />
              ))}
            </div>
          )}

          {/* Accessible 4-Tab Exploratory Navigation Bar */}
          <div
            role="tablist"
            aria-label="Sections du chapitre"
            data-testid="explorer-chapter-tabs"
            className="cap-explorer-tabs"
          >
            {tabItems.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabButtonRefs.current[tab.id] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`explorer-tab-${tab.id}`}
                  data-testid={tab.testId}
                  aria-selected={isSelected}
                  aria-controls={`explorer-panel-${tab.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, tab.id)}
                  className="cap-explorer-tab"
                >
                  <span className="sm:hidden whitespace-nowrap">{tab.shortLabel}</span>
                  <span className="hidden sm:inline truncate">{tab.label}</span>
                  <span className="cap-explorer-tab-count">{tab.count}</span>
                </button>
              );
            })}
          </div>

          {/* Active Tab Panel */}
          <div
            role="tabpanel"
            id={`explorer-panel-${activeTab}`}
            aria-labelledby={`explorer-tab-${activeTab}`}
            data-testid="explorer-tab-panel"
            className="space-y-4 min-w-0"
          >
            {/* TAB 1: MÉTHODES PAS À PAS (DEFAULT) */}
            {activeTab === 'methods' && (
              <div className="space-y-3">
                <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                  Méthodes pas à pas ({methods.length})
                </h3>

                {methods.length === 0 ? (
                  <p className="text-sm text-[var(--muted)] m-0">
                    Aucune méthode répertoriée pour ce chapitre.
                  </p>
                ) : (
                  methods.map((m) => {
                    const matchedTerms = methodGlossaryMap.get(m.id) ?? [];
                    const matchedExample = m.workedExampleId
                      ? workedExamples.find((w) => w.id === m.workedExampleId)
                      : undefined;
                    const isExamplePreviewOpen = expandedMethodExamples.has(m.id);

                    const activeTermEntry = matchedTerms.find(
                      ([term]) => openGlossaryKey === `${m.id}::${term}`,
                    );

                    return (
                      <article
                        key={m.id}
                        data-testid="explorer-method-card"
                        className="cap-method-card"
                      >
                        <div className="font-bold text-sm text-[var(--ink)]">
                          <RichText as="span" html={m.ifAsked} />
                        </div>

                        <RichText html={m.method} className="text-sm text-[var(--ink-soft)]" />

                        {m.trap && (
                          <div className="cap-method-trap">
                            <strong>Piège :</strong> <RichText as="span" html={m.trap} />
                          </div>
                        )}

                        {/* Interactive inline glossary term chips */}
                        {matchedTerms.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-[var(--muted)]">
                                Termes clés :
                              </span>
                              {matchedTerms.map(([term]) => {
                                const chipKey = `${m.id}::${term}`;
                                const isOpen = openGlossaryKey === chipKey;
                                return (
                                  <button
                                    key={term}
                                    type="button"
                                    data-testid="explorer-method-glossary-btn"
                                    aria-expanded={isOpen}
                                    onClick={() =>
                                      setOpenGlossaryKey(isOpen ? null : chipKey)
                                    }
                                    className="cap-glossary-chip"
                                  >
                                    <span aria-hidden="true">?</span>
                                    <span>{term}</span>
                                  </button>
                                );
                              })}
                            </div>
                            {activeTermEntry && (
                              <div
                                data-testid="explorer-method-glossary-popover"
                                role="note"
                                className="cap-glossary-popover"
                              >
                                <strong className="text-[var(--ink)]">
                                  {activeTermEntry[0]} :
                                </strong>{' '}
                                {activeTermEntry[1]}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Linked worked example preview when workedExampleId matches */}
                        {matchedExample && (
                          <div className="space-y-2">
                            <button
                              type="button"
                              data-testid="explorer-method-example-toggle"
                              aria-expanded={isExamplePreviewOpen}
                              onClick={() => toggleMethodExamplePreview(m.id)}
                              className="text-xs font-bold text-[var(--indigo)] bg-transparent border-0 p-0 cursor-pointer hover:underline"
                            >
                              {isExamplePreviewOpen
                                ? "Masquer l'exemple lié"
                                : "Voir l'exemple lié"}
                            </button>

                            {isExamplePreviewOpen && (
                              <div
                                data-testid="explorer-method-worked-example-preview"
                                className="cap-method-example-preview space-y-2"
                              >
                                <div className="font-bold text-xs text-[var(--ink)]">
                                  {matchedExample.heading}
                                </div>
                                <RichText
                                  html={matchedExample.html}
                                  inlineFigs={matchedExample.inlineFigs}
                                  className="text-xs sm:text-sm"
                                />
                                <button
                                  type="button"
                                  data-testid="explorer-method-open-example-btn"
                                  onClick={() => jumpToWorkedExample(matchedExample.id)}
                                  className="text-xs font-bold text-[var(--accent)] bg-transparent border-0 p-0 cursor-pointer hover:underline"
                                >
                                  Ouvrir dans Exemples résolus →
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="pt-0.5">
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
                      </article>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 2: COMPRENDRE LE COURS */}
            {activeTab === 'cours' && (
              <div className="space-y-6">
                {/* Section A: Synthesis Rules */}
                {rules.length > 0 && (
                  <div data-testid="explorer-synth-rules" className="space-y-3">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                      L&apos;essentiel à retenir ({rules.length})
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {rules.map((r, idx) => {
                        const meta = RULE_KIND_META[r.kind] ?? RULE_KIND_META.rule;
                        return (
                          <article
                            key={`${selectedChapter.id}-rule-${idx}`}
                            data-testid="explorer-synth-rule"
                            data-rule-kind={r.kind}
                            className="cap-rule-card"
                          >
                            <span className={`cap-rule-badge ${meta.badgeClass}`}>
                              {meta.label}
                            </span>
                            <div className="font-bold text-sm text-[var(--ink)]">{r.title}</div>
                            <RichText html={r.body} className="text-sm text-[var(--ink-soft)]" />
                          </article>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Section B: Full Collapsible Lesson Blocks */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                      Cours détaillé ({courseLessonBlocks.length})
                    </h3>
                    {courseLessonBlocks.length > 1 && (
                      <button
                        type="button"
                        data-testid="explorer-lesson-toggle-all"
                        onClick={toggleAllLessonBlocks}
                        className="cap-btn-soft px-3 py-1 text-xs"
                      >
                        {allLessonsOpen ? 'Tout replier' : 'Tout déplier'}
                      </button>
                    )}
                  </div>

                  {courseLessonBlocks.length === 0 ? (
                    <p className="text-sm text-[var(--muted)] m-0">
                      Aucun bloc de cours détaillé disponible pour ce chapitre.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {courseLessonBlocks.map((b, idx) => {
                        const isOpen = openLessonIndices.has(idx);
                        const hasBothFigs = Boolean(b.fig && b.fig2);
                        return (
                          <div
                            key={`${selectedChapter.id}-lesson-${idx}`}
                            data-testid="explorer-lesson-block"
                            className={`cap-accordion ${isOpen ? 'is-open' : ''}`}
                          >
                            <button
                              type="button"
                              className="cap-accordion-trigger"
                              aria-expanded={isOpen}
                              aria-controls={`explorer-lesson-body-${idx}`}
                              onClick={() => toggleLessonBlock(idx)}
                            >
                              <span>
                                {idx + 1}. {b.heading}
                              </span>
                              <span className="cap-accordion-chevron" aria-hidden="true">
                                ▾
                              </span>
                            </button>

                            {isOpen && (
                              <div
                                id={`explorer-lesson-body-${idx}`}
                                className="cap-accordion-body space-y-3"
                              >
                                {b.html && b.html.trim().length > 0 && (
                                  <RichText
                                    html={b.html}
                                    inlineFigs={b.inlineFigs}
                                    className="text-sm"
                                  />
                                )}
                                {hasBothFigs ? (
                                  <div className="cap-fig-pair">
                                    <SvgFigure
                                      fig={b.fig}
                                      testId={`explorer-lesson-fig-${idx}`}
                                    />
                                    <SvgFigure
                                      fig={b.fig2}
                                      testId={`explorer-lesson-fig2-${idx}`}
                                    />
                                  </div>
                                ) : (
                                  <>
                                    {b.fig && (
                                      <SvgFigure
                                        fig={b.fig}
                                        testId={`explorer-lesson-fig-${idx}`}
                                      />
                                    )}
                                    {b.fig2 && (
                                      <SvgFigure
                                        fig={b.fig2}
                                        testId={`explorer-lesson-fig2-${idx}`}
                                      />
                                    )}
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: EXEMPLES RÉSOLUS (ALL EXAMPLES — NO .slice(0, 3)) */}
            {activeTab === 'examples' && (
              <div className="space-y-3">
                <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                  Exemples résolus ({workedExamples.length})
                </h3>

                {workedExamples.length === 0 ? (
                  <div
                    data-testid="explorer-examples-empty"
                    className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm text-[var(--muted)]"
                  >
                    Aucun exemple résolu rédigé pour ce chapitre pour le moment. Consulte les méthodes pas à pas ou lance une mini-séance d&apos;entraînement.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {workedExamples.map((ex, idx) => {
                      const isHighlighted = highlightedExampleId === ex.id;
                      const optionalFig = (ex as { fig?: SvgAstNode }).fig;
                      return (
                        <article
                          key={ex.id}
                          data-testid="explorer-worked-example"
                          data-example-id={ex.id}
                          className={`rounded-2xl border p-4 space-y-2.5 bg-[var(--surface)] ${
                            isHighlighted
                              ? 'border-[var(--accent)] ring-2 ring-[var(--accent-soft)]'
                              : 'border-[var(--border)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)] shrink-0">
                                Exemple {idx + 1}
                              </span>
                              <h4 className="text-sm font-bold text-[var(--ink)] m-0">
                                {ex.heading}
                              </h4>
                            </div>
                            {isHighlighted && (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                                Exemple lié
                              </span>
                            )}
                          </div>
                          <RichText
                            html={ex.html}
                            inlineFigs={ex.inlineFigs}
                            className="text-sm"
                          />
                          {optionalFig && (
                            <SvgFigure
                              fig={optionalFig}
                              testId={`explorer-example-fig-${idx}`}
                            />
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: GLOSSAIRE & REPÈRES (TIMELINE, SEARCHABLE GLOSSARY, INTERACTIVE FLASHCARDS) */}
            {activeTab === 'glossary' && (
              <div className="space-y-6">
                {/* Chronological Timeline (when present, e.g. HG/EMC) */}
                {timeline.length > 0 && (
                  <div data-testid="explorer-timeline-section" className="cap-timeline">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                      Repères chronologiques ({timeline.length})
                    </h3>

                    {bands.length > 0 && (
                      <div
                        data-testid="explorer-timeline-bands"
                        className="cap-timeline-bands"
                      >
                        {bands.map(([startIdx, endIdx, label, color], idx) => {
                          const startDate = timeline[startIdx]?.[0];
                          const endDate = timeline[endIdx]?.[0];
                          return (
                            <span key={`${label}-${idx}`} className="cap-timeline-band">
                              <span
                                aria-hidden="true"
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: color || 'var(--accent)' }}
                              />
                              <span>{label}</span>
                              {startDate && endDate && (
                                <span className="text-[var(--muted)] font-normal">
                                  ({startDate} – {endDate})
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <ol className="cap-timeline-list">
                      {timeline.map(([date, event], idx) => {
                        const dotColor = getTimelineDotColor(idx);
                        return (
                          <li
                            key={`${date}-${idx}`}
                            data-testid="explorer-timeline-item"
                            className="cap-timeline-item"
                          >
                            <span
                              aria-hidden="true"
                              className="cap-timeline-dot"
                              style={dotColor ? { backgroundColor: dotColor } : undefined}
                            />
                            <span className="cap-timeline-date">{date}</span>
                            <span className="cap-timeline-event">{event}</span>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}

                {/* Searchable Glossary */}
                <div data-testid="explorer-glossary-section" className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                      Glossaire ({filteredGlossary.length}
                      {glossaryQuery.trim() ? `/${glossary.length}` : ''})
                    </h3>
                  </div>

                  {glossary.length > 0 && (
                    <input
                      type="search"
                      data-testid="explorer-glossary-search"
                      aria-label="Filtrer le glossaire"
                      value={glossaryQuery}
                      onChange={(e) => setGlossaryQuery(e.target.value)}
                      placeholder="Filtrer un terme ou une définition..."
                      className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3.5 py-2 text-sm"
                    />
                  )}

                  {filteredGlossary.length === 0 ? (
                    <div
                      data-testid="explorer-glossary-empty"
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm text-[var(--muted)]"
                    >
                      {glossaryQuery.trim()
                        ? `Aucun terme ne correspond à « ${glossaryQuery.trim()} ».`
                        : 'Aucun terme de glossaire pour ce chapitre.'}
                    </div>
                  ) : (
                    <div className="cap-glossary-grid">
                      {filteredGlossary.map(([term, definition], idx) => (
                        <div
                          key={`${term}-${idx}`}
                          data-testid="explorer-glossary-item"
                          className="cap-glossary-card"
                        >
                          <strong className="text-sm text-[var(--ink)]">{term}</strong>
                          <p className="text-xs sm:text-sm text-[var(--ink-soft)] m-0">
                            {definition}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Interactive Flip Flashcards */}
                {flashcards.length > 0 && (
                  <div data-testid="explorer-flashcards-section" className="space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                        Cartes mémo ({flashcards.length})
                      </h3>
                      <button
                        type="button"
                        data-testid="explorer-flashcards-toggle-all"
                        onClick={toggleAllFlashcards}
                        className="cap-btn-soft px-3 py-1 text-xs"
                      >
                        {allFlashcardsFlipped ? 'Tout masquer' : 'Tout révéler'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {flashcards.map(([front, back], idx) => {
                        const isFlipped = flippedFlashcards.has(idx);
                        return (
                          <button
                            key={`${selectedChapter.id}-flash-${idx}`}
                            type="button"
                            data-testid="explorer-flashcard-item"
                            data-flipped={isFlipped ? 'true' : 'false'}
                            aria-pressed={isFlipped}
                            onClick={() => toggleFlashcard(idx)}
                            className={`cap-flashcard ${
                              isFlipped ? 'cap-flashcard--flipped' : ''
                            }`}
                          >
                            <div className="cap-flashcard-inner">
                              <div
                                className="cap-flashcard-face cap-flashcard-front"
                                aria-hidden={isFlipped}
                              >
                                <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--accent)]">
                                  Question {idx + 1}
                                </span>
                                <RichText
                                  html={front}
                                  className="text-sm font-semibold text-[var(--ink)]"
                                />
                                <span className="text-xs font-semibold text-[var(--muted)]">
                                  Voir la réponse
                                </span>
                              </div>

                              <div
                                className="cap-flashcard-face cap-flashcard-back"
                                aria-hidden={!isFlipped}
                              >
                                <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--emerald)]">
                                  Réponse
                                </span>
                                <RichText
                                  html={back}
                                  className="text-sm text-[var(--ink)]"
                                />
                                <span className="text-xs font-semibold text-[var(--muted)]">
                                  Masquer la réponse
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* F16 — Explorer ↔ Contrôle blanc bridge */}
          <div
            data-testid="explorer-linked-dsts"
            className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold m-0 text-[var(--ink)]">
                  📝 Contrôles blancs sur ce chapitre
                </h3>
                <p className="text-xs text-[var(--muted)] m-0 mt-0.5">
                  {linkedDsts.length > 0
                    ? `${linkedDsts.length} sujet${linkedDsts.length > 1 ? 's' : ''} lié${linkedDsts.length > 1 ? 's' : ''} (dédiés ou annales qui travaillent ces notions)`
                    : 'Aucun sujet dédié pour l’instant : génère un contrôle blanc inédit.'}
                </p>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <div
                  role="group"
                  aria-label="Format du contrôle blanc généré"
                  className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5"
                >
                  {(['court', 'bilan'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      aria-pressed={generateFormat === fmt}
                      onClick={() => setGenerateFormat(fmt)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                        generateFormat === fmt
                          ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                          : 'bg-transparent text-[var(--ink-soft)]'
                      }`}
                    >
                      {fmt === 'court' ? 'Court' : 'Bilan'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  data-testid="explorer-generate-dst-btn"
                  onClick={() =>
                    openControleBlanc({
                      generateChapterId: selectedChapter.id,
                      generateFormat,
                    })
                  }
                  className="cap-btn-soft px-3 py-1.5 text-xs"
                >
                  ✨ Générer un contrôle blanc {generateFormat === 'court' ? 'court' : 'bilan'}
                </button>
              </div>
            </div>

            {linkedDsts.length > 0 && (
              <ul className="m-0 p-0 list-none grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(showAllLinkedDsts ? linkedDsts : linkedDsts.slice(0, 4)).map(({ dst, direct }) => {
                  const best = bestScoreByDst.get(dst.id);
                  const fmt = getDstFormat(dst);
                  return (
                    <li
                      key={dst.id}
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 flex flex-col gap-2 min-w-0"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-semibold">
                          <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                            {fmt === 'court' ? 'Court' : 'Bilan'}
                          </span>
                          <span className="text-[var(--muted)]">
                            {direct ? 'Sujet du chapitre' : 'Annales liées'}
                          </span>
                          {best !== undefined && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)]">
                              ✓ Déjà fait
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-bold text-[var(--ink)] break-words">
                          {plainTitle(dst.title)}
                        </div>
                        <div className="text-xs text-[var(--muted)]">
                          {dst.questions.length} question{dst.questions.length > 1 ? 's' : ''} · ~
                          {dst.minutes} min
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid="explorer-launch-dst-btn"
                        data-dst-id={dst.id}
                        onClick={() => openControleBlanc({ dstId: dst.id })}
                        className="cap-btn-primary px-3 py-1.5 text-xs self-start"
                      >
                        Lancer ce contrôle blanc →
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {linkedDsts.length > 4 && (
              <button
                type="button"
                onClick={() => setShowAllLinkedDsts((v) => !v)}
                className="text-xs font-bold text-[var(--accent)] bg-transparent border-0 p-0 cursor-pointer hover:underline"
              >
                {showAllLinkedDsts
                  ? 'Afficher moins de sujets'
                  : `Afficher les ${linkedDsts.length - 4} autres sujets liés`}
              </button>
            )}
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {chapters.map((ch) => {
            const hasLab = Array.isArray(ch.lesson) && ch.lesson.some((b) => Boolean(b.widget));
            const methodCount = Array.isArray(ch.synth?.methods) ? ch.synth.methods.length : 0;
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
                      {methodCount} méth.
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
