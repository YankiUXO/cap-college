import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isAiFeatureEnabled } from '../../core/ai-connector';
import { plainTitle } from '../../core/sanitize';
import { getDstFormat } from '../../core/types';
import type {
  Chapter,
  ChapterClassStatus,
  DstExam,
  SubjectId,
  SvgAstNode,
  SynthesisRule,
} from '../../core/types';
import { generateDynamicExercises } from '../../engines/ai-workflows';
import { buildProgressiveCourseSteps } from '../../engines/lesson-checkpoints';
import { AiTutorDrawer } from '../ai/AiTutorDrawer';
import { RichText } from '../components/RichText';
import { SvgFigure } from '../components/SvgFigure';
import { useApp } from '../state/AppContext';
import { InteractiveLabWidget } from '../widgets/InteractiveLabWidget';

type ExplorerTab = 'cours' | 'fiche';
type StatusFilter = 'all' | ChapterClassStatus;

const TAB_ORDER: readonly ExplorerTab[] = ['cours', 'fiche'];

const RULE_KIND_META: Record<
  SynthesisRule['kind'],
  { label: string; badgeClass: string }
> = {
  rule: { label: 'Règle', badgeClass: 'cap-rule-badge--rule' },
  structure: { label: 'Structure', badgeClass: 'cap-rule-badge--structure' },
  formula: { label: 'Formule', badgeClass: 'cap-rule-badge--formula' },
  repere: { label: 'Repère', badgeClass: 'cap-rule-badge--repere' },
};

const CLASS_STATUS_META: Record<
  ChapterClassStatus,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  current: {
    label: '📍 En cours',
    shortLabel: 'En cours',
    badgeClass: 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/35',
  },
  done: {
    label: '✓ Vu en classe',
    shortLabel: 'Vu en classe',
    badgeClass: 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/35',
  },
  upcoming: {
    label: '⏳ À venir',
    shortLabel: 'À venir',
    badgeClass: 'bg-[var(--surface-2)] text-[var(--muted)] border-[var(--border)]',
  },
};

function normalizeFold(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function isBridge5eChapterId(id: string): boolean {
  return /_5e$/.test(id);
}

function isAnnalesChapterId(id: string): boolean {
  return /^m4_annales_/.test(id);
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
    updateSettings,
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

  const chapterStatusMap = db.settings.chapterStatus ?? {};

  const [selectedSubject, setSelectedSubject] = useState<SubjectId | null>(null);
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [show5eShelf, setShow5eShelf] = useState(false);
  const [showAnnalesShelf, setShowAnnalesShelf] = useState(false);

  // Chapter detail exploratory states — default entry point is "Comprendre le cours"
  const [activeTab, setActiveTab] = useState<ExplorerTab>('cours');
  const [collapsedLessonIndices, setCollapsedLessonIndices] = useState<Set<number>>(() => new Set());
  const [openGlossaryKey, setOpenGlossaryKey] = useState<string | null>(null);
  const [glossaryQuery, setGlossaryQuery] = useState('');
  const [flippedFlashcards, setFlippedFlashcards] = useState<Set<number>>(() => new Set());
  const [checkpointChoices, setCheckpointChoices] = useState<Record<number, number>>({});
  const [openStepExamples, setOpenStepExamples] = useState<Set<string>>(() => new Set());

  // Optional AI chapter assistant states (hidden when AI is OFF)
  const [aiTutorOpen, setAiTutorOpen] = useState(false);
  const [tutorStepHeading, setTutorStepHeading] = useState<string | null>(null);
  const [aiExLoading, setAiExLoading] = useState(false);
  const [aiExError, setAiExError] = useState<string | null>(null);
  const aiTutorEnabled = isAiFeatureEnabled(db.settings.ai, 'tutor');
  const aiDynExEnabled = isAiFeatureEnabled(db.settings.ai, 'dynamicExercises');

  const tabButtonRefs = useRef<Partial<Record<ExplorerTab, HTMLButtonElement | null>>>({});

  // Reset all chapter-local exploratory states when switching chapters
  useEffect(() => {
    setActiveTab('cours');
    setCollapsedLessonIndices(new Set());
    setOpenGlossaryKey(null);
    setGlossaryQuery('');
    setFlippedFlashcards(new Set());
    setCheckpointChoices({});
    setOpenStepExamples(new Set());
    setTutorStepHeading(null);
    if (selectedChapterId) {
      scrollPageToTop();
    }
  }, [selectedChapterId]);

  const filteredAllChapters = useMemo(() => {
    const list = contentIndex.getChapters(
      selectedSubject ? { subjectId: selectedSubject, level: '4e' } : { level: '4e' },
    );
    const q = normalizeFold(search.trim());
    return list.filter((c) => {
      if (statusFilter !== 'all') {
        const st = chapterStatusMap[c.id];
        if (statusFilter === 'upcoming') {
          if (st && st !== 'upcoming') return false;
        } else if (st !== statusFilter) {
          return false;
        }
      }
      if (!q) return true;
      const hay = normalizeFold(`${plainTitle(c.title)} ${c.theme} ${c.id}`);
      return hay.includes(q);
    });
  }, [contentIndex, selectedSubject, search, statusFilter, chapterStatusMap]);

  const { mainChapters, bridge5eChapters, annalesChapters } = useMemo(() => {
    const main: typeof filteredAllChapters = [];
    const bridge5e: typeof filteredAllChapters = [];
    const annales: typeof filteredAllChapters = [];
    for (const c of filteredAllChapters) {
      if (isBridge5eChapterId(c.id)) {
        bridge5e.push(c);
      } else if (isAnnalesChapterId(c.id)) {
        annales.push(c);
      } else {
        main.push(c);
      }
    }
    return { mainChapters: main, bridge5eChapters: bridge5e, annalesChapters: annales };
  }, [filteredAllChapters]);

  const groupedMainChapters = useMemo(() => {
    const groups: { theme: string; items: typeof mainChapters }[] = [];
    const byTheme = new Map<string, typeof mainChapters>();
    for (const ch of mainChapters) {
      const key = selectedSubject ? ch.theme || 'Programme de 4e' : ch.subjectId;
      const label = selectedSubject
        ? ch.theme || 'Programme de 4e'
        : (contentIndex.getSubject(ch.subjectId)?.name ?? ch.subjectId);
      let arr = byTheme.get(key);
      if (!arr) {
        arr = [];
        byTheme.set(key, arr);
        groups.push({ theme: label, items: arr });
      }
      arr.push(ch);
    }
    return groups;
  }, [mainChapters, selectedSubject, contentIndex]);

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

  const progressiveCourse = useMemo(
    () =>
      selectedChapter
        ? buildProgressiveCourseSteps(selectedChapter)
        : { steps: [], unassignedMethods: [], unassignedExamples: [] },
    [selectedChapter],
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

  const pitfalls = useMemo(() => {
    const trapsFromMethods = methods
      .map((m) => (m.trap && m.trap.trim() ? m.trap.trim() : ''))
      .filter(Boolean);
    const chapterPitfalls = Array.isArray(selectedChapter?.pitfalls)
      ? selectedChapter.pitfalls.map((p) => p.html).filter(Boolean)
      : [];
    return [...new Set([...trapsFromMethods, ...chapterPitfalls])];
  }, [methods, selectedChapter]);

  // F16 — Contrôles blancs linked to this chapter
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

  const filteredGlossary = useMemo(() => {
    const q = normalizeFold(glossaryQuery.trim());
    if (!q) return glossary;
    return glossary.filter(([term, def]) => {
      return normalizeFold(`${term} ${def}`).includes(q);
    });
  }, [glossary, glossaryQuery]);

  const stepCount = progressiveCourse.steps.length;
  const allLessonsOpen = stepCount > 0 && collapsedLessonIndices.size === 0;
  const allFlashcardsFlipped =
    flashcards.length > 0 && flippedFlashcards.size >= flashcards.length;

  const passedCheckpointCount = useMemo(() => {
    let ok = 0;
    for (const step of progressiveCourse.steps) {
      if (step.checkpoint && checkpointChoices[step.stepIndex] === step.checkpoint.answer) {
        ok += 1;
      }
    }
    return ok;
  }, [progressiveCourse.steps, checkpointChoices]);

  const totalCheckpoints = useMemo(
    () => progressiveCourse.steps.filter((s) => Boolean(s.checkpoint)).length,
    [progressiveCourse.steps],
  );

  const toggleLessonBlock = (idx: number) => {
    setCollapsedLessonIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  const openOnlyOrFocusStep = (idx: number) => {
    setCollapsedLessonIndices((prev) => {
      const next = new Set(prev);
      next.delete(idx);
      return next;
    });
    if (typeof document !== 'undefined') {
      const el = document.getElementById(`explorer-step-${idx}`);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  const toggleAllLessonBlocks = () => {
    if (allLessonsOpen) {
      setCollapsedLessonIndices(new Set(progressiveCourse.steps.map((_, idx) => idx)));
    } else {
      setCollapsedLessonIndices(new Set());
    }
  };

  const toggleStepExample = (exId: string) => {
    setOpenStepExamples((prev) => {
      const next = new Set(prev);
      if (next.has(exId)) {
        next.delete(exId);
      } else {
        next.add(exId);
      }
      return next;
    });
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

  const setChapterStatus = (chapterId: string, status: ChapterClassStatus) => {
    updateSettings({
      chapterStatus: {
        [chapterId]: status,
      },
    });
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
      id: 'cours',
      label: '📖 Comprendre le cours',
      shortLabel: '📖 Cours',
      count: stepCount,
      testId: 'explorer-tab-cours',
    },
    {
      id: 'fiche',
      label: '⚡ Fiche de révision',
      shortLabel: '⚡ Fiche',
      count: rules.length + methods.length,
      testId: 'explorer-tab-fiche',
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

  const renderChapterCard = (ch: Chapter) => {
    const hasLab = Array.isArray(ch.lesson) && ch.lesson.some((b) => Boolean(b.widget));
    const lessonSteps = Array.isArray(ch.lesson)
      ? ch.lesson.filter((b) => Boolean(b.html && b.html.trim().length > 0) || Boolean(b.fig)).length
      : 0;
    const chStatus = chapterStatusMap[ch.id];
    const statusMeta = chStatus ? CLASS_STATUS_META[chStatus] : null;
    return (
      <button
        key={ch.id}
        type="button"
        data-testid="explorer-chapter-card"
        data-chapter-id={ch.id}
        onClick={() => setSelectedChapterId(ch.id)}
        className="cap-card p-4 text-left hover:border-[var(--accent)] transition-all cursor-pointer space-y-1.5"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--accent)]">
            {contentIndex.getSubject(ch.subjectId)?.shortName ?? ch.subjectId}
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            {statusMeta && (
              <span
                data-testid="explorer-card-status-badge"
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>
            )}
            {hasLab && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)]">
                🧪 Labo
              </span>
            )}
            <span className="text-[11px] text-[var(--muted)]">
              {lessonSteps} étape{lessonSteps > 1 ? 's' : ''}
            </span>
          </div>
        </div>
        <div className="font-bold text-sm text-[var(--ink)]">{plainTitle(ch.title)}</div>
        <div className="text-xs text-[var(--muted)] line-clamp-1">{ch.theme}</div>
      </button>
    );
  };

  const selectedStatus: ChapterClassStatus =
    (selectedChapter && chapterStatusMap[selectedChapter.id]) || 'upcoming';

  const isSearching = search.trim().length > 0;

  return (
    <div data-testid="explorer-view" className="space-y-5 cap-fade-in">
      {!selectedChapter && (
        <>
          <div className="space-y-1">
            <h1 className="text-2xl font-extrabold m-0">Explorer la 4e</h1>
            <p className="text-sm text-[var(--muted)] m-0">
              8 matières · cours progressifs, fiches de révision visuelles, labos interactifs, ateliers langues et contrôles blancs volontaires.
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

          {/* Search bar + Class status filter pills */}
          <div className="space-y-2.5">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un chapitre ou un thème de 4e..."
              className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-4 py-3 text-sm shadow-sm"
            />
            <div
              role="group"
              aria-label="Filtrer par avancement en classe"
              data-testid="explorer-status-filters"
              className="flex items-center gap-1.5 flex-wrap"
            >
              {(
                [
                  { id: 'all', label: 'Tous les chapitres' },
                  { id: 'current', label: '📍 En cours' },
                  { id: 'done', label: '✓ Vus en classe' },
                  { id: 'upcoming', label: '⏳ À venir' },
                ] as { id: StatusFilter; label: string }[]
              ).map((f) => {
                const active = statusFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    data-testid={`explorer-filter-${f.id}`}
                    aria-pressed={active}
                    onClick={() => setStatusFilter(f.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                        : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] hover:bg-[var(--surface-2)]'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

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
                const pure4eCount = sub.chapters.filter(
                  (c) => !isBridge5eChapterId(c.id) && !isAnnalesChapterId(c.id),
                ).length;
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
                      {pure4eCount} chapitres 4e
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* Selected Chapter Detail OR Chapter Catalog */}
      {selectedChapter ? (
        <section
          data-testid="explorer-chapter-detail"
          className="cap-card-elevated p-5 sm:p-6 space-y-5 cap-fade-in"
        >
          {/* Always-visible header: Back button MUST remain the very first button inside explorer-chapter-detail */}
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0 space-y-1.5">
              <button
                type="button"
                data-testid="explorer-back-btn"
                aria-label="Retour à tous les chapitres"
                onClick={() => {
                  setSelectedChapterId(null);
                  scrollPageToTop();
                }}
                className="no-print text-xs font-bold text-[var(--accent)] bg-transparent border-0 p-0 mb-1 cursor-pointer hover:underline"
              >
                ← Tous les chapitres
              </button>
              <h2 className="text-xl font-extrabold m-0">{plainTitle(selectedChapter.title)}</h2>
              <p className="text-xs text-[var(--muted)] m-0">{selectedChapter.theme}</p>

              {/* Class Status 3-state selector */}
              <div
                data-testid="explorer-chapter-status-control"
                role="group"
                aria-label="Avancement en classe pour ce chapitre"
                className="no-print flex items-center gap-1.5 flex-wrap pt-1"
              >
                <span className="text-[11px] font-bold text-[var(--muted)] mr-0.5">
                  En classe :
                </span>
                {(['current', 'done', 'upcoming'] as ChapterClassStatus[]).map((st) => {
                  const meta = CLASS_STATUS_META[st];
                  const isActive = selectedStatus === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      data-testid={`explorer-status-btn-${st}`}
                      aria-pressed={isActive}
                      onClick={() => setChapterStatus(selectedChapter.id, st)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition-colors ${
                        isActive
                          ? meta.badgeClass
                          : 'bg-[var(--surface)] text-[var(--muted)] border-[var(--border)] hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-1.5 pt-0.5" data-testid="explorer-header-pills">
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)]">
                  {stepCount} {stepCount > 1 ? 'étapes de cours' : 'étape de cours'}
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)]">
                  {methods.length} méth.
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)]">
                  {workedExamples.length} {workedExamples.length > 1 ? 'exemples' : 'exemple'}
                </span>
                {labBlocks.length > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)]">
                    🧪 {labBlocks.length} labo{labBlocks.length > 1 ? 's' : ''}
                  </span>
                )}
              </div>
            </div>

            <div className="no-print flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="explorer-chapter-practice-btn"
                onClick={() => launchDailySession({ scopeChapterId: selectedChapter.id })}
                className="cap-btn-primary px-4 py-2 text-xs sm:text-sm"
              >
                Lancer une séance sur ce chapitre →
              </button>

              {aiTutorEnabled && (
                <button
                  type="button"
                  data-testid="explorer-ai-tutor-btn"
                  onClick={() => {
                    setTutorStepHeading(null);
                    setAiTutorOpen(true);
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[var(--indigo-soft)] text-[var(--indigo)] border border-[var(--indigo)]/30 hover:bg-[var(--indigo)] hover:text-white transition-colors cursor-pointer"
                >
                  🤖 Compagnon IA du chapitre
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
              stepHeading={tutorStepHeading ?? undefined}
            />
          )}

          {/* Accessible 2-View Primary Navigation Bar: Comprendre le cours (default) + Fiche de révision */}
          <div
            role="tablist"
            aria-label="Modes d'apprentissage du chapitre"
            data-testid="explorer-chapter-tabs"
            className="cap-explorer-tabs cap-explorer-tabs--two"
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

          {/* Active View Panel */}
          <div
            role="tabpanel"
            id={`explorer-panel-${activeTab}`}
            aria-labelledby={`explorer-tab-${activeTab}`}
            data-testid="explorer-tab-panel"
            className="space-y-5 min-w-0"
          >
            {/* VIEW 1 (DEFAULT): COMPRENDRE LE COURS — Progressif, exploratoire, visuel */}
            {activeTab === 'cours' && (
              <div className="space-y-5">
                {/* Chapter storytelling anchor ("Pourquoi ce chapitre ?") */}
                {selectedChapter.storyHook && (
                  <section
                    data-testid="explorer-story-hook"
                    className="cap-story-hook space-y-2"
                  >
                    <div className="text-xs font-extrabold uppercase tracking-wide text-[var(--accent)]">
                      🎯 Pourquoi ce chapitre ? — Le fil rouge
                    </div>
                    <p className="text-sm text-[var(--ink)] leading-relaxed m-0">
                      {selectedChapter.storyHook.situation}
                    </p>
                    <div className="rounded-xl bg-[var(--surface)]/85 border border-[var(--border)] px-3 py-2 text-xs sm:text-sm font-bold text-[var(--ink)]">
                      💡 Question clé : {selectedChapter.storyHook.question}
                    </div>
                    <p className="text-xs text-[var(--ink-soft)] m-0">
                      <strong>Objectif 4e :</strong> {selectedChapter.storyHook.goal}
                    </p>
                  </section>
                )}

                {/* Chapter visual summary SVG */}
                {selectedChapter.synth?.fig && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                      Schéma clé du chapitre
                    </div>
                    <SvgFigure fig={selectedChapter.synth.fig} testId="card-svg-figure" />
                  </div>
                )}

                {/* Always-visible Interactive Labs — Stanislas's favorite exploratory door */}
                {labBlocks.length > 0 && (
                  <div data-testid="explorer-lab-container" className="space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--emerald)] m-0">
                        🧪 Manipuler pour comprendre ({labBlocks.length} labo
                        {labBlocks.length > 1 ? 's' : ''})
                      </h3>
                      <span className="text-xs text-[var(--muted)]">
                        Teste les curseurs pour observer la règle en direct
                      </span>
                    </div>
                    {labBlocks.map((b, i) => (
                      <InteractiveLabWidget
                        key={`${selectedChapter.id}-${b.widget!.id}-${i}`}
                        descriptor={b.widget!}
                      />
                    ))}
                  </div>
                )}

                {/* Step Progression Header */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="space-y-0.5">
                      <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                        Parcours progressif ({stepCount} étape{stepCount > 1 ? 's' : ''})
                      </h3>
                      {totalCheckpoints > 0 && (
                        <p className="text-xs text-[var(--muted)] m-0">
                          Points de contrôle validés : {passedCheckpointCount} / {totalCheckpoints}
                        </p>
                      )}
                    </div>
                    {stepCount > 1 && (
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

                  {/* Sticky numbered step navigation pills */}
                  {stepCount > 1 && (
                    <div
                      data-testid="explorer-step-nav"
                      className="no-print sticky top-14 z-20 flex items-center gap-1.5 flex-wrap rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xs px-2.5 py-2 shadow-xs"
                    >
                      {progressiveCourse.steps.map((step) => {
                        const isOpen = !collapsedLessonIndices.has(step.stepIndex);
                        const isChecked =
                          step.checkpoint &&
                          checkpointChoices[step.stepIndex] === step.checkpoint.answer;
                        return (
                          <button
                            key={step.stepIndex}
                            type="button"
                            onClick={() => openOnlyOrFocusStep(step.stepIndex)}
                            className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer transition-colors ${
                              isChecked
                                ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/40'
                                : isOpen
                                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40'
                                  : 'bg-[var(--surface)] text-[var(--muted)] border-[var(--border)] hover:bg-[var(--surface-2)]'
                            }`}
                          >
                            {isChecked ? '✓ ' : ''}
                            Étape {step.stepIndex + 1}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {stepCount === 0 ? (
                    <p className="text-sm text-[var(--muted)] m-0">
                      Aucun bloc de cours détaillé disponible pour ce chapitre.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {progressiveCourse.steps.map((step) => {
                        const b = step.block;
                        const idx = step.stepIndex;
                        const isOpen = !collapsedLessonIndices.has(idx);
                        const hasBothFigs = Boolean(b.fig && b.fig2);
                        const chosenOpt = checkpointChoices[idx];
                        const cp = step.checkpoint;
                        const cpPassed = cp !== null && chosenOpt === cp.answer;
                        const hasNextStep = idx + 1 < stepCount;

                        const activeStepTerm = step.glossaryTerms.find(
                          ([term]) => openGlossaryKey === `step-${idx}::${term}`,
                        );

                        return (
                          <div
                            key={`${selectedChapter.id}-lesson-${idx}`}
                            id={`explorer-step-${idx}`}
                            data-testid="explorer-lesson-block"
                            className={`cap-accordion scroll-mt-28 ${isOpen ? 'is-open' : ''}`}
                          >
                            <button
                              type="button"
                              className="cap-accordion-trigger"
                              aria-expanded={isOpen}
                              aria-controls={`explorer-lesson-body-${idx}`}
                              onClick={() => toggleLessonBlock(idx)}
                            >
                              <span className="flex items-center gap-2 text-left">
                                <span
                                  className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-extrabold shrink-0 ${
                                    cpPassed
                                      ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                                      : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                  }`}
                                >
                                  {cpPassed ? '✓' : idx + 1}
                                </span>
                                <span>{b.heading}</span>
                              </span>
                              <span className="cap-accordion-chevron" aria-hidden="true">
                                ▾
                              </span>
                            </button>

                            {isOpen && (
                              <div
                                id={`explorer-lesson-body-${idx}`}
                                className="cap-accordion-body space-y-4"
                              >
                                {/* Lesson rich prose */}
                                {b.html && b.html.trim().length > 0 && (
                                  <RichText
                                    html={b.html}
                                    inlineFigs={b.inlineFigs}
                                    className="text-sm"
                                  />
                                )}

                                {/* Visual figures for this step */}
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

                                {aiTutorEnabled && (
                                  <div className="flex justify-end">
                                    <button
                                      type="button"
                                      data-testid={`explorer-step-tutor-btn-${idx}`}
                                      onClick={() => {
                                        setTutorStepHeading(b.heading);
                                        setAiTutorOpen(true);
                                      }}
                                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[var(--indigo-soft)] text-[var(--indigo)] border border-[var(--indigo)]/25 hover:bg-[var(--indigo)] hover:text-white transition-colors cursor-pointer"
                                    >
                                      💬 Une question sur cette étape ? Demander au compagnon IA
                                    </button>
                                  </div>
                                )}

                                {/* Inline glossary key terms directly in context */}
                                {step.glossaryTerms.length > 0 && (
                                  <div className="space-y-1.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-[11px] font-semibold text-[var(--muted)]">
                                        Mots-clés de l&apos;étape :
                                      </span>
                                      {step.glossaryTerms.map(([term]) => {
                                        const chipKey = `step-${idx}::${term}`;
                                        const isChipOpen = openGlossaryKey === chipKey;
                                        return (
                                          <button
                                            key={term}
                                            type="button"
                                            data-testid="explorer-method-glossary-btn"
                                            aria-expanded={isChipOpen}
                                            onClick={() =>
                                              setOpenGlossaryKey(isChipOpen ? null : chipKey)
                                            }
                                            className="cap-glossary-chip"
                                          >
                                            <span aria-hidden="true">?</span>
                                            <span>{term}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                    {activeStepTerm && (
                                      <div
                                        data-testid="explorer-method-glossary-popover"
                                        role="note"
                                        className="cap-glossary-popover"
                                      >
                                        <strong className="text-[var(--ink)]">
                                          {activeStepTerm[0]} :
                                        </strong>{' '}
                                        {activeStepTerm[1]}
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* Contextual step methods (integrated directly in flow) */}
                                {step.methods.length > 0 && (
                                  <div className="space-y-2.5 pt-1">
                                    <div className="text-xs font-extrabold uppercase tracking-wide text-[var(--indigo)]">
                                      🧭 Méthode appliquée à cette étape
                                    </div>
                                    {step.methods.map((m) => {
                                      const linkedEx = m.workedExampleId
                                        ? workedExamples.find((w) => w.id === m.workedExampleId)
                                        : undefined;
                                      const linkedKey = `method-ex:${m.id}`;
                                      const linkedOpen = openStepExamples.has(linkedKey);
                                      return (
                                        <article
                                          key={m.id}
                                          data-testid="explorer-method-card"
                                          className="cap-method-card"
                                        >
                                          <div className="font-bold text-sm text-[var(--ink)]">
                                            <RichText as="span" html={m.ifAsked} />
                                          </div>
                                          <RichText
                                            html={m.method}
                                            className="text-sm text-[var(--ink-soft)]"
                                          />
                                          {m.trap && (
                                            <div className="cap-method-trap">
                                              <strong>Piège :</strong>{' '}
                                              <RichText as="span" html={m.trap} />
                                            </div>
                                          )}
                                          <div className="pt-0.5 flex flex-wrap items-center gap-2">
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
                                              S&apos;entraîner sur cette méthode →
                                            </button>
                                            {linkedEx && (
                                              <button
                                                type="button"
                                                data-testid="explorer-method-example-toggle"
                                                aria-expanded={linkedOpen}
                                                onClick={() => toggleStepExample(linkedKey)}
                                                className="px-3 py-1.5 rounded-xl text-xs font-bold border border-[var(--border)] bg-[var(--surface-2)] text-[var(--ink-soft)] hover:text-[var(--ink)] cursor-pointer"
                                              >
                                                {linkedOpen
                                                  ? 'Masquer l’exemple ▴'
                                                  : 'Voir l’exemple résolu ▾'}
                                              </button>
                                            )}
                                          </div>
                                          {linkedEx && linkedOpen && (
                                            <div
                                              data-testid="explorer-method-worked-example-preview"
                                              className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm"
                                            >
                                              <RichText
                                                html={linkedEx.html}
                                                inlineFigs={linkedEx.inlineFigs}
                                              />
                                            </div>
                                          )}
                                        </article>
                                      );
                                    })}
                                  </div>
                                )}

                                {/* Contextual worked examples (collapsible per example to keep reading clean) */}
                                {step.examples.length > 0 && (
                                  <div className="space-y-2">
                                    <div className="text-xs font-extrabold uppercase tracking-wide text-[var(--emerald)]">
                                      ✏️ Exemple{step.examples.length > 1 ? 's' : ''} résolu
                                      {step.examples.length > 1 ? 's' : ''} commenté
                                      {step.examples.length > 1 ? 's' : ''}
                                    </div>
                                    {step.examples.map((ex) => {
                                      const exOpen = openStepExamples.has(ex.id);
                                      const optionalFig = (ex as { fig?: SvgAstNode }).fig;
                                      return (
                                        <div
                                          key={ex.id}
                                          data-testid="explorer-worked-example"
                                          data-example-id={ex.id}
                                          className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-3 space-y-2"
                                        >
                                          <button
                                            type="button"
                                            aria-expanded={exOpen}
                                            onClick={() => toggleStepExample(ex.id)}
                                            className="w-full flex items-center justify-between gap-2 text-left bg-transparent border-0 p-0 cursor-pointer"
                                          >
                                            <span className="text-xs sm:text-sm font-bold text-[var(--ink)]">
                                              {ex.heading}
                                            </span>
                                            <span className="text-xs font-bold text-[var(--accent)] shrink-0">
                                              {exOpen ? 'Masquer ▴' : 'Voir la résolution ▾'}
                                            </span>
                                          </button>
                                          {exOpen && (
                                            <div className="pt-1 space-y-2 border-t border-[var(--border)]">
                                              <RichText
                                                html={ex.html}
                                                inlineFigs={ex.inlineFigs}
                                                className="text-sm"
                                              />
                                              {optionalFig && (
                                                <SvgFigure
                                                  fig={optionalFig}
                                                  testId={`explorer-example-fig-${ex.id}`}
                                                />
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                                {/* Interactive Micro-checkpoint ("Vérifie que tu as compris") */}
                                {cp && (
                                  <div
                                    data-testid="lesson-checkpoint"
                                    className="cap-checkpoint-box space-y-2.5"
                                  >
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <span className="text-xs font-extrabold uppercase tracking-wide text-[var(--accent)]">
                                        ✅ Vérifie que tu as compris — Étape {idx + 1}
                                      </span>
                                      {cpPassed && (
                                        <span className="text-xs font-bold text-[var(--emerald)]">
                                          Étape validée !
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-sm font-semibold text-[var(--ink)]">
                                      <RichText as="span" html={cp.question} />
                                    </div>
                                    <div className="grid grid-cols-1 gap-2">
                                      {cp.options.map((opt, optIdx) => {
                                        const isChosen = chosenOpt === optIdx;
                                        const isCorrectOpt = optIdx === cp.answer;
                                        const answered = chosenOpt !== undefined;
                                        let btnStyle =
                                          'bg-[var(--surface)] border-[var(--border)] text-[var(--ink)] hover:border-[var(--accent)]';
                                        if (answered && isCorrectOpt) {
                                          btnStyle =
                                            'bg-[var(--emerald-soft)] border-[var(--emerald)] text-[var(--emerald)]';
                                        } else if (answered && isChosen && !isCorrectOpt) {
                                          btnStyle =
                                            'bg-[var(--rose-soft)] border-[var(--rose)] text-[var(--rose)]';
                                        }
                                        return (
                                          <button
                                            key={optIdx}
                                            type="button"
                                            data-testid={`lesson-checkpoint-opt-${optIdx}`}
                                            onClick={() =>
                                              setCheckpointChoices((prev) => ({
                                                ...prev,
                                                [idx]: optIdx,
                                              }))
                                            }
                                            className={`w-full text-left px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold cursor-pointer transition-colors ${btnStyle}`}
                                          >
                                            <RichText as="span" html={opt} />
                                          </button>
                                        );
                                      })}
                                    </div>
                                    {chosenOpt !== undefined && (
                                      <div
                                        data-testid="lesson-checkpoint-feedback"
                                        className={`rounded-xl px-3 py-2 text-xs sm:text-sm ${
                                          cpPassed
                                            ? 'bg-[var(--emerald-soft)]/70 text-[var(--ink)]'
                                            : 'bg-[var(--amber-soft)]/70 text-[var(--ink)]'
                                        }`}
                                      >
                                        <strong className="mr-1">
                                          {cpPassed ? 'Bravo !' : 'À retenir :'}
                                        </strong>
                                        <RichText as="span" html={cp.explanation} />
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* Next step CTA */}
                                {hasNextStep && (
                                  <div className="flex justify-end pt-1">
                                    <button
                                      type="button"
                                      data-testid={`explorer-next-step-${idx}`}
                                      onClick={() => openOnlyOrFocusStep(idx + 1)}
                                      className="cap-btn-soft px-3.5 py-1.5 text-xs font-bold text-[var(--accent)]"
                                    >
                                      Passer à l&apos;étape {idx + 2} →
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Unassigned methods or worked examples (so zero content is ever hidden) */}
                {(progressiveCourse.unassignedMethods.length > 0 ||
                  progressiveCourse.unassignedExamples.length > 0) && (
                  <div className="space-y-3 pt-2 border-t border-[var(--border)]">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                      Pour aller plus loin : méthodes &amp; exemples complémentaires
                    </h3>
                    {progressiveCourse.unassignedMethods.map((m) => {
                      const linkedEx = m.workedExampleId
                        ? workedExamples.find((w) => w.id === m.workedExampleId)
                        : undefined;
                      const linkedKey = `method-ex:${m.id}`;
                      const linkedOpen = openStepExamples.has(linkedKey);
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
                          <div className="flex flex-wrap items-center gap-2">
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
                              S&apos;entraîner sur cette méthode →
                            </button>
                            {linkedEx && (
                              <button
                                type="button"
                                data-testid="explorer-method-example-toggle"
                                aria-expanded={linkedOpen}
                                onClick={() => toggleStepExample(linkedKey)}
                                className="px-3 py-1.5 rounded-xl text-xs font-bold border border-[var(--border)] bg-[var(--surface-2)] text-[var(--ink-soft)] hover:text-[var(--ink)] cursor-pointer"
                              >
                                {linkedOpen
                                  ? 'Masquer l’exemple ▴'
                                  : 'Voir l’exemple résolu ▾'}
                              </button>
                            )}
                          </div>
                          {linkedEx && linkedOpen && (
                            <div
                              data-testid="explorer-method-worked-example-preview"
                              className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm"
                            >
                              <RichText
                                html={linkedEx.html}
                                inlineFigs={linkedEx.inlineFigs}
                              />
                            </div>
                          )}
                        </article>
                      );
                    })}
                    {progressiveCourse.unassignedExamples.map((ex) => (
                      <article
                        key={ex.id}
                        data-testid="explorer-worked-example"
                        data-example-id={ex.id}
                        className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 space-y-2"
                      >
                        <div className="font-bold text-sm text-[var(--ink)]">{ex.heading}</div>
                        <RichText html={ex.html} inlineFigs={ex.inlineFigs} className="text-sm" />
                      </article>
                    ))}
                  </div>
                )}

                {/* Gentle bridge to Fiche de révision */}
                <div className="no-print rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 flex items-center justify-between gap-3 flex-wrap">
                  <div className="space-y-0.5">
                    <div className="text-sm font-bold text-[var(--ink)]">
                      Besoin de tout revoir en 2 minutes avant un contrôle ?
                    </div>
                    <div className="text-xs text-[var(--muted)]">
                      Retrouve l&apos;essentiel, les formules, les pièges et les cartes mémo sur la Fiche de révision imprimable.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('fiche')}
                    className="cap-btn-soft px-4 py-2 text-xs font-bold text-[var(--accent)]"
                  >
                    ⚡ Ouvrir la Fiche de révision →
                  </button>
                </div>
              </div>
            )}

            {/* VIEW 2: FICHE DE RÉVISION — Synthèse visuelle condensée & imprimable */}
            {activeTab === 'fiche' && (
              <div data-testid="explorer-revision-sheet" className="space-y-6">
                {/* Print / PDF action bar */}
                <div className="no-print flex items-center justify-between gap-3 flex-wrap rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3">
                  <div className="space-y-0.5">
                    <div className="text-sm font-extrabold text-[var(--ink)]">
                      ⚡ Fiche de révision express — {plainTitle(selectedChapter.title)}
                    </div>
                    <div className="text-xs text-[var(--muted)]">
                      L&apos;essentiel du chapitre sur une vue claire, prête à imprimer ou à relire avant un DST.
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="explorer-print-fiche-btn"
                    onClick={() => {
                      if (typeof window !== 'undefined' && typeof window.print === 'function') {
                        window.print();
                      }
                    }}
                    className="cap-btn-soft px-3.5 py-2 text-xs font-bold"
                  >
                    🖨️ Imprimer / PDF
                  </button>
                </div>

                {/* Visual Summary Diagram */}
                {selectedChapter.synth?.fig && (
                  <div className="cap-revision-sheet-card space-y-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wide text-[var(--muted)] m-0">
                      Schéma bilan à mémoriser
                    </h3>
                    <SvgFigure fig={selectedChapter.synth.fig} testId="card-svg-figure" />
                  </div>
                )}

                {/* Synthesis Rules / Formulas / Structures / Repères */}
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

                {/* Compact "Si on te demande... -> Méthode express" checklist */}
                {methods.length > 0 && (
                  <div data-testid="explorer-fiche-methods" className="space-y-3">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                      Réflexes au contrôle ({methods.length})
                    </h3>
                    <div className="space-y-2.5">
                      {methods.map((m) => (
                        <article
                          key={m.id}
                          data-testid="explorer-method-card"
                          className="cap-method-card"
                        >
                          <div className="font-bold text-sm text-[var(--ink)]">
                            <RichText as="span" html={m.ifAsked} />
                          </div>
                          <RichText html={m.method} className="text-sm text-[var(--ink-soft)]" />
                          <div className="no-print pt-0.5">
                            <button
                              type="button"
                              data-testid="explorer-method-practice-btn"
                              onClick={() =>
                                launchDailySession({
                                  scopeChapterId: selectedChapter.id,
                                  scopeMethodId: m.id,
                                })
                              }
                              className="cap-btn-soft px-3 py-1 text-xs"
                            >
                              Pratiquer cette méthode →
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                )}

                {/* Classic Traps Summary Card */}
                {pitfalls.length > 0 && (
                  <div
                    data-testid="explorer-fiche-pitfalls"
                    className="rounded-2xl border border-[var(--amber)]/35 bg-[var(--amber-soft)]/45 p-4 space-y-2"
                  >
                    <h3 className="text-sm font-extrabold text-[var(--amber)] m-0">
                      ⚠️ Pièges classiques à éviter au contrôle
                    </h3>
                    <ul className="m-0 pl-5 space-y-1.5 text-sm text-[var(--ink)]">
                      {pitfalls.slice(0, 6).map((trap, i) => (
                        <li key={i}>
                          <RichText as="span" html={trap} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Chronological Timeline (HG/EMC) */}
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

                {/* Interactive Flashcards */}
                {flashcards.length > 0 && (
                  <div data-testid="explorer-flashcards-section" className="no-print space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                        Cartes mémo express ({flashcards.length})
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
                                <RichText html={back} className="text-sm text-[var(--ink)]" />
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

                {/* Searchable Glossary */}
                {glossary.length > 0 && (
                  <div data-testid="explorer-glossary-section" className="space-y-3">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)] m-0">
                      Glossaire ({filteredGlossary.length}
                      {glossaryQuery.trim() ? `/${glossary.length}` : ''})
                    </h3>
                    <input
                      type="search"
                      data-testid="explorer-glossary-search"
                      aria-label="Filtrer le glossaire"
                      value={glossaryQuery}
                      onChange={(e) => setGlossaryQuery(e.target.value)}
                      placeholder="Filtrer un terme ou une définition..."
                      className="no-print w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3.5 py-2 text-sm"
                    />
                    {filteredGlossary.length === 0 ? (
                      <div
                        data-testid="explorer-glossary-empty"
                        className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm text-[var(--muted)]"
                      >
                        Aucun terme ne correspond à « {glossaryQuery.trim()} ».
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
                )}
              </div>
            )}
          </div>

          {/* F16 — Explorer ↔ Contrôle blanc bridge */}
          <div
            data-testid="explorer-linked-dsts"
            className="no-print rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3"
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
        <div className="space-y-6">
          {/* Main 4e Program Chapters — cleanly grouped by theme (or subject) */}
          {groupedMainChapters.length === 0 &&
          bridge5eChapters.length === 0 &&
          annalesChapters.length === 0 ? (
            <div className="cap-card p-6 text-center text-sm text-[var(--muted)]">
              Aucun chapitre ne correspond à ce filtre.
            </div>
          ) : (
            <div className="space-y-5">
              {groupedMainChapters.map((group) => (
                <div key={group.theme} className="space-y-2.5">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-[var(--muted)] m-0 px-1">
                    {group.theme} ({group.items.length})
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {group.items.map(renderChapterCard)}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Dedicated collapsible shelf: Bases de 5e (rappels) */}
          {bridge5eChapters.length > 0 && (
            <section
              data-testid="explorer-5e-shelf"
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-4 space-y-3"
            >
              <button
                type="button"
                aria-expanded={show5eShelf || isSearching}
                onClick={() => setShow5eShelf((v) => !v)}
                className="w-full flex items-center justify-between gap-2 text-left bg-transparent border-0 p-0 cursor-pointer"
              >
                <div>
                  <div className="text-sm font-extrabold text-[var(--ink)]">
                    📚 Bases de 5e — Rappels indispensables ({bridge5eChapters.length})
                  </div>
                  <div className="text-xs text-[var(--muted)]">
                    Prérequis rapides à revoir si une notion de 4e résiste
                  </div>
                </div>
                <span className="text-xs font-bold text-[var(--accent)] shrink-0">
                  {show5eShelf || isSearching ? 'Masquer ▴' : 'Afficher ▾'}
                </span>
              </button>
              {(show5eShelf || isSearching) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {bridge5eChapters.map(renderChapterCard)}
                </div>
              )}
            </section>
          )}

          {/* Dedicated collapsible shelf: Annales & Sujets bilans */}
          {annalesChapters.length > 0 && (
            <section
              data-testid="explorer-annales-shelf"
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-4 space-y-3"
            >
              <button
                type="button"
                aria-expanded={showAnnalesShelf || isSearching}
                onClick={() => setShowAnnalesShelf((v) => !v)}
                className="w-full flex items-center justify-between gap-2 text-left bg-transparent border-0 p-0 cursor-pointer"
              >
                <div>
                  <div className="text-sm font-extrabold text-[var(--ink)]">
                    📝 Annales &amp; Sujets bilans de 4e ({annalesChapters.length})
                  </div>
                  <div className="text-xs text-[var(--muted)]">
                    Banques de contrôles courts et devoirs sur table réels
                  </div>
                </div>
                <span className="text-xs font-bold text-[var(--accent)] shrink-0">
                  {showAnnalesShelf || isSearching ? 'Masquer ▴' : 'Afficher ▾'}
                </span>
              </button>
              {(showAnnalesShelf || isSearching) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {annalesChapters.map(renderChapterCard)}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
