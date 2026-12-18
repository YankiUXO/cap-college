import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isAiFeatureEnabled } from '../../core/ai-connector';
import {
  gradeQuestion,
  orderClicksToRanks,
  prepareQuestion,
  score20,
  type GradeResult,
  type NormalizedQuestion,
  type RubricScoreResult,
} from '../../core/grading';
import { plainTitle } from '../../core/sanitize';
import { getSpeechStatus, speakText, stopSpeech } from '../../core/speech';
import { getDstFormat } from '../../core/types';
import type {
  Chapter,
  DstExam,
  DstFormat,
  QuestionAudioSpec,
  SubjectId,
  SvgAstNode,
} from '../../core/types';
import {
  generateDynamicDst,
  gradeEssayWithAi,
  type AiEssayGradeResult,
} from '../../engines/ai-workflows';
import {
  resolveCalculatorPolicy,
  resolveDstQuestionSectionRules,
} from '../../engines/calculator-policy';
import { GENERATED_DST_FORMATS, generateOnTheFlyDst } from '../../engines/dst-generator';
import {
  computeDstRemediation,
  pickRemediationNotionIds,
  type DstQuestionOutcome,
  type DstRemediationSummary,
} from '../../engines/dst-remediation';
import { isoToday } from '../../engines/fsrs';
import {
  countWords,
  evaluateWordCountStatus as rawEvaluateWordCountStatus,
} from '../../engines/language-ateliers';
import {
  clearDstDraft,
  isDraftCompatible,
  listDstDrafts,
  loadDstDraft,
  saveDstDraft,
  type DstDraft,
} from '../../storage/dst-draft';
import { RichText } from '../components/RichText';
import { SvgFigure } from '../components/SvgFigure';
import { useDialogA11y } from '../home/ExamModal';
import { QuestionInput } from '../session/QuestionInput';
import { useApp } from '../state/AppContext';
import { CalculatorBadgeBar } from '../widgets/CalculatorBadgeBar';

interface WordCountStatusResult {
  status: 'empty' | 'under' | 'over' | 'ok';
  inRange: boolean;
  count: number;
  min: number;
  max: number;
  delta: number;
  tone: 'neutral' | 'warn' | 'good';
  label: string;
}

const evaluateWordCount = rawEvaluateWordCountStatus as unknown as (
  count: number,
  min: number,
  max: number,
) => WordCountStatusResult;

/** Height (px) of the sticky AppShell top bar (`h-15` + 1px border) the exam HUD sits under. */
const TOPBAR_OFFSET_PX = 61;

type StatusFilter = 'all' | 'todo' | 'done';
type FormatFilter = 'all' | DstFormat;

interface DstHistoryEntry {
  best: number;
  count: number;
  lastDate: string;
}

interface ActiveDstSession {
  attemptId: number;
  attemptSeed: string;
  dst: DstExam;
  questions: NormalizedQuestion[];
}

interface DstQuestionDetail {
  correct: boolean;
  status: GradeResult['status'];
  earned: number;
  maxPts: number;
  expectedDisplay: string;
  userDisplay: string;
  explanation: string;
  note?: string;
  cloze?: GradeResult['cloze'];
  rubricResult?: RubricScoreResult;
}

interface DstGradeSummary {
  s20: number;
  earned: number;
  total: number;
  details: DstQuestionDetail[];
}

type StickyFigSource =
  | { kind: 'ast'; fig: SvgAstNode; sourceIdx: number; scopeContext: string | null }
  | { kind: 'html'; html: string; sourceIdx: number; scopeContext: string | null };

interface QuestionRenderGroup {
  key: string;
  sectionHeader?: string;
  stickyFig?: StickyFigSource;
  questionIndices: number[];
}

function scrollWindowToTop(): void {
  if (typeof window === 'undefined' || typeof window.scrollTo !== 'function') return;
  try {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  } catch {
    try {
      window.scrollTo(0, 0);
    } catch {
      // jsdom or restricted environment
    }
  }
}

function normalizeSearch(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function formatTimerMmSs(totalSec: number): string {
  const clamped = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatPts(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return String(rounded).replace('.', ',');
}

function isSvgAstNode(fig: unknown): fig is SvgAstNode {
  return Boolean(fig && typeof fig === 'object' && '$fig' in (fig as Record<string, unknown>));
}

function resolveEssayBounds(q: NormalizedQuestion): { min: number; max: number } | null {
  if (
    typeof q.minWords === 'number' &&
    Number.isFinite(q.minWords) &&
    q.minWords > 0 &&
    typeof q.maxWords === 'number' &&
    Number.isFinite(q.maxWords) &&
    q.maxWords >= q.minWords
  ) {
    return { min: Math.trunc(q.minWords), max: Math.trunc(q.maxWords) };
  }
  const match = /(\d+)\s*(?:à|–|-)\s*(\d+)\s*mots/i.exec(q.prompt || '');
  if (match && match[1] && match[2]) {
    const min = Number(match[1]);
    const max = Number(match[2]);
    if (Number.isFinite(min) && Number.isFinite(max) && min > 0 && max >= min) {
      return { min, max };
    }
  }
  return null;
}

function resolveAudioSpec(q: NormalizedQuestion): { text: string; langTag: string } | null {
  const raw = q.audio as QuestionAudioSpec | string | undefined;
  if (!raw) return null;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return null;
    const langTag =
      q.subjectId === 'en' ? 'en-GB' : q.subjectId === 'es' ? 'es-ES' : 'fr-FR';
    return { text, langTag };
  }
  if (typeof raw === 'object' && typeof raw.text === 'string' && raw.text.trim().length > 0) {
    const langTag =
      raw.locale ||
      (raw.lang === 'es'
        ? 'es-ES'
        : raw.lang === 'fr'
          ? 'fr-FR'
          : raw.lang === 'en'
            ? 'en-GB'
            : q.subjectId === 'es'
              ? 'es-ES'
              : q.subjectId === 'en'
                ? 'en-GB'
                : 'fr-FR');
    return { text: raw.text.trim(), langTag };
  }
  return null;
}

const PROMPT_INLINE_FIG_RE =
  /<div\s+class=["']fig["'][^>]*>[\s\S]*?<svg[\s\S]*?<\/svg>[\s\S]*?<\/div>/i;

const EXPLICIT_FIG_REF_RE =
  /\b(figure\s+pr[eé]c[eé]dente|m[eê]me\s+(?:type\s+de\s+)?(?:circuit|figure|sch[eé]ma|rep[eè]re|graphique)|cette\s+(?:figure|intensit[eé]|tension|courbe|repr[eé]sentation)|sur\s+(?:la|cette)\s+(?:figure|courbe|sch[eé]ma)|d['’]apr[eè]s\s+(?:la|le|cette)\s+(?:figure|sch[eé]ma|graphique|circuit))(?=$|[\s.,;:!?()[\]])/i;

function extractPromptInlineFig(prompt: string): { cleanPrompt: string; figHtml: string | null } {
  const match = PROMPT_INLINE_FIG_RE.exec(prompt);
  if (!match) return { cleanPrompt: prompt, figHtml: null };
  const figHtml = match[0];
  const cleanPrompt = prompt.replace(figHtml, '').trim();
  return { cleanPrompt, figHtml };
}

function extractSourceLines(source: Record<string, unknown> | undefined): {
  title?: string;
  author?: string;
  reference?: string;
  note?: string;
  lines: string[];
} | null {
  if (!source || typeof source !== 'object') return null;
  const title = typeof source['title'] === 'string' ? source['title'] : undefined;
  const author = typeof source['author'] === 'string' ? source['author'] : undefined;
  const reference = typeof source['reference'] === 'string' ? source['reference'] : undefined;
  const note = typeof source['note'] === 'string' ? source['note'] : undefined;

  let lines: string[] = [];
  if (Array.isArray(source['lines'])) {
    lines = source['lines'].map((l) => String(l ?? ''));
  } else if (typeof source['text'] === 'string' && source['text'].trim().length > 0) {
    lines = source['text'].split(/\r?\n/);
  }

  if (!title && !author && !reference && !note && lines.length === 0) return null;
  return { title, author, reference, note, lines };
}

function getRubricScoreSteps(max: number): number[] {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 1;
  const steps: number[] = [];
  const floorMax = Math.floor(safeMax);
  for (let s = 0; s <= floorMax; s++) {
    steps.push(s);
  }
  if (safeMax > floorMax) {
    steps.push(Math.round(safeMax * 100) / 100);
  }
  return steps;
}

function isQuestionAnswered(
  q: NormalizedQuestion,
  val: unknown,
  essayRubric?: Record<number, number>,
): boolean {
  if (q.type === 'qcm' || q.type === 'tf') {
    return typeof val === 'number' && val >= 0;
  }
  if (q.type === 'multi') {
    return Array.isArray(val) && val.length > 0;
  }
  if (q.type === 'num' || q.type === 'text') {
    return typeof val === 'string' && val.trim().length > 0;
  }
  if (q.type === 'match') {
    return Boolean(
      val &&
        typeof val === 'object' &&
        !Array.isArray(val) &&
        Object.values(val as Record<string, string>).some(
          (v) => typeof v === 'string' && v.trim().length > 0,
        ),
    );
  }
  if (q.type === 'order') {
    return Array.isArray(val) && val.length > 0;
  }
  if (q.type === 'cloze') {
    return Boolean(
      val &&
        typeof val === 'object' &&
        !Array.isArray(val) &&
        Object.values(val as Record<string, string>).some(
          (v) => typeof v === 'string' && v.trim().length > 0,
        ),
    );
  }
  if (q.type === 'essay') {
    return (
      (typeof val === 'string' && val.trim().length > 0) ||
      Boolean(essayRubric && Object.keys(essayRubric).length > 0)
    );
  }
  return false;
}

function computeQuestionGroups(questions: readonly NormalizedQuestion[]): {
  groups: QuestionRenderGroup[];
  stickySourceIndices: Set<number>;
} {
  const figByIdx: (StickyFigSource | null)[] = [];
  const sectionByIdx: (string | null)[] = [];
  const ownerSourceIdx: (number | null)[] = [];

  let currentSection: string | null = null;
  let activeFig: StickyFigSource | null = null;

  questions.forEach((q, idx) => {
    if (q.section) {
      currentSection = q.section;
      activeFig = null;
    }
    sectionByIdx.push(currentSection);

    let ownFig: StickyFigSource | null = null;
    if (isSvgAstNode(q.fig)) {
      ownFig = {
        kind: 'ast',
        fig: q.fig,
        sourceIdx: idx,
        scopeContext: q.context ?? null,
      };
    } else if (typeof q.fig === 'string' && q.fig.trim().length > 0) {
      ownFig = {
        kind: 'html',
        html: q.fig,
        sourceIdx: idx,
        scopeContext: q.context ?? null,
      };
    } else {
      const extracted = extractPromptInlineFig(q.prompt);
      if (extracted.figHtml) {
        ownFig = {
          kind: 'html',
          html: extracted.figHtml,
          sourceIdx: idx,
          scopeContext: q.context ?? null,
        };
      }
    }

    figByIdx.push(ownFig);

    if (ownFig) {
      activeFig = ownFig;
      ownerSourceIdx.push(idx);
    } else if (activeFig) {
      const qContext = q.context ?? null;
      const contextConflict = Boolean(
        qContext && activeFig.scopeContext && qContext !== activeFig.scopeContext,
      );
      const matchesSharedContext = Boolean(
        activeFig.scopeContext !== null &&
          qContext !== null &&
          qContext === activeFig.scopeContext,
      );
      const carriesSectionHtml = Boolean(
        activeFig.kind === 'html' &&
          activeFig.scopeContext === null &&
          currentSection !== null &&
          !contextConflict,
      );
      const carriesExplicitAstRef = Boolean(
        activeFig.kind === 'ast' &&
          !contextConflict &&
          EXPLICIT_FIG_REF_RE.test(q.prompt || ''),
      );
      if (matchesSharedContext || carriesSectionHtml || carriesExplicitAstRef) {
        ownerSourceIdx.push(activeFig.sourceIdx);
      } else {
        ownerSourceIdx.push(null);
      }
    } else {
      ownerSourceIdx.push(null);
    }
  });

  const stickySourceIndices = new Set<number>();
  const groups: QuestionRenderGroup[] = [];
  let i = 0;
  while (i < questions.length) {
    const q = questions[i]!;
    if (figByIdx[i] && ownerSourceIdx[i] === i) {
      let lastDepIdx = i;
      for (let k = i + 1; k < questions.length; k++) {
        if (sectionByIdx[k] !== sectionByIdx[i]) break;
        if (figByIdx[k] !== null) break;
        if (ownerSourceIdx[k] === i) {
          lastDepIdx = k;
        }
      }
      if (lastDepIdx > i) {
        stickySourceIndices.add(i);
        const indices: number[] = [];
        for (let k = i; k <= lastDepIdx; k++) {
          indices.push(k);
        }
        groups.push({
          key: `sticky-${i}`,
          sectionHeader: q.section,
          stickyFig: figByIdx[i]!,
          questionIndices: indices,
        });
        i = lastDepIdx + 1;
        continue;
      }
    }

    groups.push({
      key: `single-${i}`,
      sectionHeader: q.section,
      questionIndices: [i],
    });
    i += 1;
  }

  return { groups, stickySourceIndices };
}

export const ControleBlancView: React.FC = () => {
  const {
    contentIndex,
    db,
    isOffline,
    navigate,
    recordControleBlanc,
    launchDailySession,
    pendingControleBlanc,
    consumeControleBlancLaunch,
  } = useApp();

  // Optional AI Contrôle Blanc & Essay Grader states (hidden when AI is OFF)
  const aiDynDstEnabled = isAiFeatureEnabled(db.settings.ai, 'dynamicExercises');
  const aiEssayEnabled =
    isAiFeatureEnabled(db.settings.ai, 'dynamicExercises') ||
    isAiFeatureEnabled(db.settings.ai, 'languages');
  const [aiGenIncludeEssay, setAiGenIncludeEssay] = useState(false);
  const [aiGenLoading, setAiGenLoading] = useState(false);
  const [aiGenError, setAiGenError] = useState<string | null>(null);
  const [aiEssayLoading, setAiEssayLoading] = useState<Record<number, boolean>>({});
  const [aiEssayFeedback, setAiEssayFeedback] = useState<Record<number, AiEssayGradeResult>>({});
  const [aiEssayError, setAiEssayError] = useState<Record<number, string>>({});

  const allDsts = useMemo(() => {
    const out: {
      dst: DstExam;
      chapterTitle: string;
      subjectName: string;
      format: DstFormat;
    }[] = [];
    for (const ch of contentIndex.getChapters({ level: '4e' })) {
      const subName = contentIndex.getSubject(ch.subjectId)?.name ?? ch.subjectId;
      for (const dst of ch.dsts) {
        out.push({
          dst,
          chapterTitle: plainTitle(ch.title),
          subjectName: subName,
          format: getDstFormat(dst),
        });
      }
    }
    return out;
  }, [contentIndex]);

  const dstById = useMemo(() => {
    const map = new Map<string, DstExam>();
    for (const item of allDsts) {
      map.set(item.dst.id, item.dst);
    }
    return map;
  }, [allDsts]);

  // Prototype-safe history map keyed by dstId (F15)
  const historyByDst = useMemo(() => {
    const map = new Map<string, DstHistoryEntry>();
    for (const r of db.controleBlancResults ?? []) {
      if (!r || typeof r.dstId !== 'string' || !r.dstId || !Number.isFinite(r.score20)) continue;
      const prev = map.get(r.dstId);
      if (!prev) {
        map.set(r.dstId, { best: r.score20, count: 1, lastDate: r.date });
      } else {
        map.set(r.dstId, {
          best: Math.max(prev.best, r.score20),
          count: prev.count + 1,
          lastDate: r.date > prev.lastDate ? r.date : prev.lastDate,
        });
      }
    }
    return map;
  }, [db.controleBlancResults]);

  const subjectCounts = useMemo(() => {
    const counts = new Map<SubjectId, { name: string; count: number }>();
    for (const item of allDsts) {
      const subId = item.dst.subjectId;
      const prev = counts.get(subId);
      if (prev) {
        prev.count += 1;
      } else {
        counts.set(subId, { name: item.subjectName, count: 1 });
      }
    }
    return Array.from(counts.entries()).map(([id, info]) => ({
      id,
      name: info.name,
      count: info.count,
    }));
  }, [allDsts]);

  // Generator selectors data (F18): all 8 subjects and their 4e chapters (pure-4e first)
  const subjectsList = useMemo(() => contentIndex.getSubjects(), [contentIndex]);
  const chaptersBySubject = useMemo(() => {
    const map = new Map<SubjectId, Chapter[]>();
    for (const sub of subjectsList) {
      const list = contentIndex
        .getChapters({ subjectId: sub.id, level: '4e' })
        .slice()
        .sort((a, b) => Number(/_5e$/.test(a.id)) - Number(/_5e$/.test(b.id)));
      map.set(sub.id, list);
    }
    return map;
  }, [contentIndex, subjectsList]);

  const [subjectFilter, setSubjectFilter] = useState<SubjectId | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // On-the-fly generator controls (F18)
  const [genSubject, setGenSubject] = useState<SubjectId>(
    () => subjectsList[0]?.id ?? 'maths',
  );
  const genSubjectChapters = useMemo(
    () => chaptersBySubject.get(genSubject) ?? [],
    [chaptersBySubject, genSubject],
  );
  const [genChapterId, setGenChapterId] = useState<string>('');
  const resolvedGenChapterId = useMemo(() => {
    if (genChapterId && genSubjectChapters.some((c) => c.id === genChapterId)) {
      return genChapterId;
    }
    return genSubjectChapters[0]?.id ?? '';
  }, [genChapterId, genSubjectChapters]);
  const [genFormat, setGenFormat] = useState<DstFormat>('court');

  // Saved drafts in localStorage (F14)
  const [savedDrafts, setSavedDrafts] = useState<DstDraft[]>(() => listDstDrafts());
  const refreshDrafts = useCallback(() => {
    setSavedDrafts(listDstDrafts());
  }, []);

  const draftByDstId = useMemo(() => {
    const map = new Map<string, DstDraft>();
    for (const d of savedDrafts) {
      map.set(d.dstId, d);
    }
    return map;
  }, [savedDrafts]);

  const generatedDrafts = useMemo(
    () => savedDrafts.filter((d) => Boolean(d.generatedDst)),
    [savedDrafts],
  );

  const statusCounts = useMemo(() => {
    let done = 0;
    for (const { dst } of allDsts) {
      if (historyByDst.has(dst.id)) done += 1;
    }
    return {
      all: allDsts.length,
      done,
      todo: allDsts.length - done,
    };
  }, [allDsts, historyByDst]);

  const filteredDsts = useMemo(() => {
    const qNorm = normalizeSearch(searchQuery);
    return allDsts.filter(({ dst, chapterTitle, subjectName, format }) => {
      if (subjectFilter !== 'all' && dst.subjectId !== subjectFilter) return false;
      const isDone = historyByDst.has(dst.id);
      if (statusFilter === 'done' && !isDone) return false;
      if (statusFilter === 'todo' && isDone) return false;
      if (formatFilter !== 'all' && format !== formatFilter) return false;
      if (!qNorm) return true;
      const haystack = normalizeSearch(
        `${plainTitle(dst.title)} ${dst.desc || ''} ${chapterTitle} ${subjectName}`,
      );
      return haystack.includes(qNorm);
    });
  }, [allDsts, subjectFilter, statusFilter, formatFilter, searchQuery, historyByDst]);

  const attemptCounterRef = useRef(0);
  const submittedAttemptIdRef = useRef<number | null>(null);
  const submittedResultIdRef = useRef<string | null>(null);
  const gradedEssayIndicesAtSubmitRef = useRef<Set<number>>(new Set());
  const [activeSession, setActiveSession] = useState<ActiveDstSession | null>(null);
  const [answers, setAnswers] = useState<Record<number, unknown>>({});
  const [essayRubricScores, setEssayRubricScores] = useState<
    Record<number, Record<number, number>>
  >({});
  const [result, setResult] = useState<DstGradeSummary | null>(null);
  const [remediationSummary, setRemediationSummary] = useState<DstRemediationSummary | null>(null);
  const [rubricDirtyAfterSubmit, setRubricDirtyAfterSubmit] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);

  // Custom accessible confirmation modal (F14) — replaces window.confirm
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const confirmPanelRef = useRef<HTMLDivElement>(null);
  const confirmCancelBtnRef = useRef<HTMLButtonElement>(null);
  const { backdropProps: confirmBackdropProps } = useDialogA11y({
    open: Boolean(confirmModalOpen && activeSession && !result),
    onClose: () => setConfirmModalOpen(false),
    panelRef: confirmPanelRef,
    initialFocusRef: confirmCancelBtnRef,
  });

  // Optional countdown timer
  const [timerEnabled, setTimerEnabled] = useState(false);
  const [timerRunning, setTimerRunning] = useState(false);
  const [remainingSec, setRemainingSec] = useState(0);
  const remainingSecRef = useRef(0);
  remainingSecRef.current = remainingSec;

  // Sticky HUD measured height for desktop shared-figure offset (F13)
  const stickyHudRef = useRef<HTMLDivElement>(null);
  const [stickyHudHeight, setStickyHudHeight] = useState(112);

  // Per-question audio transcript & sticky-fig collapse states
  const [expandedTranscripts, setExpandedTranscripts] = useState<Record<number, boolean>>({});
  const [audioRates, setAudioRates] = useState<Record<number, number>>({});
  const [collapsedStickyFigs, setCollapsedStickyFigs] = useState<Record<number, boolean>>({});

  const timerExpired = remainingSec <= 0;

  useEffect(() => {
    if (timerRunning && timerExpired) {
      setTimerRunning(false);
    }
  }, [timerRunning, timerExpired]);

  useEffect(() => {
    if (!activeSession || !timerEnabled || !timerRunning || result || timerExpired) {
      return;
    }
    const id = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeSession, timerEnabled, timerRunning, result, timerExpired]);

  useEffect(() => {
    if (!activeSession) return;
    const hudEl = stickyHudRef.current;
    if (!hudEl) return;
    const update = () => {
      const h = Math.round(hudEl.getBoundingClientRect().height);
      if (h > 0) setStickyHudHeight(h);
    };
    update();
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(update);
      ro.observe(hudEl);
      return () => ro.disconnect();
    }
    return undefined;
  }, [activeSession]);

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, []);

  const gradeAllQuestions = (
    questions: readonly NormalizedQuestion[],
    ansMap: Record<number, unknown>,
    rubricMap: Record<number, Record<number, number>>,
  ): DstGradeSummary => {
    let earned = 0;
    let total = 0;
    const details: DstQuestionDetail[] = [];

    questions.forEach((q, idx) => {
      let val = ansMap[idx];
      if (q.type === 'match' && val && typeof val === 'object' && !Array.isArray(val)) {
        const pairs = (q.items ?? []) as [string, string][];
        const rec = val as Record<number, string>;
        val = pairs.map((_p, i) => rec[i] ?? '');
      } else if (q.type === 'order' && Array.isArray(val)) {
        const items = (q.items ?? []) as string[];
        val = orderClicksToRanks(val as number[], items.length);
      } else if (q.type === 'essay') {
        const essayText = typeof val === 'string' ? val : '';
        const qRubric = rubricMap[idx];
        if (qRubric && Object.keys(qRubric).length > 0 && Array.isArray(q.rubric)) {
          const manualScores = q.rubric.map((_, cIdx) =>
            Object.hasOwn(qRubric, cIdx) ? (qRubric[cIdx] ?? null) : null,
          );
          val = { text: essayText, manualScores };
        } else {
          val = essayText;
        }
      }

      const g = gradeQuestion(q, val);
      earned += g.earned;
      total += g.maxPts;
      details.push({
        correct: g.correct,
        status: g.status,
        earned: g.earned,
        maxPts: g.maxPts,
        expectedDisplay: g.expectedDisplay,
        userDisplay: g.userDisplay,
        explanation: g.explanation || q.explanation || g.diagnostic || g.note || '',
        note: g.note,
        cloze: g.cloze,
        rubricResult: g.rubricResult,
      });
    });

    const roundedEarned = Math.round(earned * 100) / 100;
    const roundedTotal = Math.round(total * 100) / 100;
    const s20 = roundedTotal > 0 ? score20(roundedEarned, roundedTotal) : 0;
    return { s20, earned: roundedEarned, total: roundedTotal, details };
  };

  const buildRemediationSummary = useCallback(
    (
      session: ActiveDstSession,
      summary: DstGradeSummary,
      ansMap: Record<number, unknown>,
      rubricMap: Record<number, Record<number, number>>,
    ): DstRemediationSummary => {
      const outcomes: DstQuestionOutcome[] = session.questions.map((q, idx) => {
        const det = summary.details[idx];
        const fallbackNotion =
          contentIndex.getChapter(q.chapterId || session.dst.chapterId)?.defaultNotion ?? '';
        const notionId = q.notionId || fallbackNotion;
        const notionNode = notionId ? contentIndex.getNotion(notionId) : null;
        return {
          notionId,
          chapterId: notionNode?.chapterId || q.chapterId || session.dst.chapterId,
          subjectId: notionNode?.subjectId || q.subjectId || session.dst.subjectId,
          earned: det?.earned ?? 0,
          maxPts: det?.maxPts ?? (q.points ?? 1),
          status: det?.status ?? 'bad',
          answered: isQuestionAnswered(q, ansMap[idx], rubricMap[idx]),
        };
      });
      return computeDstRemediation(outcomes, {
        resolveLabel: (id) => contentIndex.getNotion(id)?.label,
      });
    },
    [contentIndex],
  );

  const startDst = useCallback(
    (dst: DstExam, opts?: { fresh?: boolean; restoredDraft?: DstDraft }) => {
      stopSpeech();
      attemptCounterRef.current += 1;
      submittedAttemptIdRef.current = null;
      submittedResultIdRef.current = null;
      gradedEssayIndicesAtSubmitRef.current = new Set();

      let draftToRestore: DstDraft | null = null;
      if (opts?.fresh) {
        clearDstDraft(dst.id);
      } else {
        const candidate = opts?.restoredDraft ?? loadDstDraft(dst.id);
        if (candidate && isDraftCompatible(candidate, dst)) {
          draftToRestore = candidate;
        }
      }

      const attemptSeed =
        draftToRestore?.attemptSeed ??
        `${dst.id}:${attemptCounterRef.current}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      const prepared = dst.questions.map((q, idx) =>
        prepareQuestion(q, `${attemptSeed}:${idx}`),
      );

      setActiveSession({
        attemptId: attemptCounterRef.current,
        attemptSeed,
        dst,
        questions: prepared,
      });
      setAnswers(draftToRestore ? { ...draftToRestore.answers } : {});
      setAiEssayLoading({});
      setAiEssayFeedback({});
      setAiEssayError({});
      setEssayRubricScores(
        draftToRestore ? { ...draftToRestore.essayRubricScores } : {},
      );
      setDraftRestored(Boolean(draftToRestore));
      setResult(null);
      setRemediationSummary(null);
      setRubricDirtyAfterSubmit(false);
      setConfirmModalOpen(false);
      setTimerEnabled(Boolean(draftToRestore?.timerEnabled));
      setTimerRunning(false);
      setRemainingSec(
        draftToRestore?.remainingSec !== undefined
          ? draftToRestore.remainingSec
          : Math.max(1, dst.minutes || 30) * 60,
      );
      setExpandedTranscripts({});
      setAudioRates({});
      setCollapsedStickyFigs({});
      if (opts?.fresh) {
        refreshDrafts();
      }
      scrollWindowToTop();
    },
    [refreshDrafts],
  );

  // Consume one-shot launch requests from ExplorerView (F16 / F18)
  useEffect(() => {
    if (!pendingControleBlanc) return;
    const req = consumeControleBlancLaunch();
    if (!req) return;
    if (req.dstId) {
      const targetDst = dstById.get(req.dstId);
      if (targetDst) {
        startDst(targetDst);
      }
    } else if (req.generateChapterId) {
      const targetChapter = contentIndex.getChapter(req.generateChapterId);
      if (targetChapter) {
        const generated = generateOnTheFlyDst(targetChapter, {
          format: req.generateFormat === 'bilan' ? 'bilan' : 'court',
          index: contentIndex,
        });
        startDst(generated, { fresh: true });
      }
    }
  }, [pendingControleBlanc, consumeControleBlancLaunch, dstById, contentIndex, startDst]);

  const answeredFlags = useMemo(() => {
    if (!activeSession) return [] as boolean[];
    return activeSession.questions.map((q, idx) =>
      isQuestionAnswered(q, answers[idx], essayRubricScores[idx]),
    );
  }, [activeSession, answers, essayRubricScores]);

  const answeredCount = useMemo(
    () => answeredFlags.filter(Boolean).length,
    [answeredFlags],
  );

  const unansweredCount = activeSession
    ? activeSession.questions.length - answeredCount
    : 0;

  const buildActiveDraft = (
    session: ActiveDstSession,
    ansMap: Record<number, unknown>,
    rubricMap: Record<number, Record<number, number>>,
    count: number,
    isTimerEnabled: boolean,
    remSec: number,
  ): DstDraft => ({
    v: 1,
    dstId: session.dst.id,
    title: plainTitle(session.dst.title),
    subjectId: session.dst.subjectId,
    chapterId: session.dst.chapterId,
    attemptSeed: session.attemptSeed,
    questionIds: session.dst.questions.map((q) => String(q.id ?? '')),
    answers: ansMap,
    essayRubricScores: rubricMap,
    answeredCount: count,
    totalQuestions: session.questions.length,
    remainingSec: remSec,
    timerEnabled: isTimerEnabled,
    savedAt: Date.now(),
    generatedDst: session.dst.isGenerated ? session.dst : undefined,
  });

  const draftSnapshotRef = useRef({
    activeSession,
    answers,
    essayRubricScores,
    result,
    timerEnabled,
    answeredCount,
  });
  draftSnapshotRef.current = {
    activeSession,
    answers,
    essayRubricScores,
    result,
    timerEnabled,
    answeredCount,
  };

  // Flush elapsed countdown timer to draft if user navigates away while a session is active
  useEffect(() => {
    return () => {
      const snap = draftSnapshotRef.current;
      if (
        snap.activeSession &&
        !snap.result &&
        submittedAttemptIdRef.current !== snap.activeSession.attemptId &&
        snap.answeredCount > 0
      ) {
        saveDstDraft(
          buildActiveDraft(
            snap.activeSession,
            snap.answers,
            snap.essayRubricScores,
            snap.answeredCount,
            snap.timerEnabled,
            remainingSecRef.current,
          ),
        );
      }
    };
  }, []);

  const exitDst = () => {
    stopSpeech();
    if (
      activeSession &&
      !result &&
      submittedAttemptIdRef.current !== activeSession.attemptId &&
      answeredCount > 0
    ) {
      saveDstDraft(
        buildActiveDraft(
          activeSession,
          answers,
          essayRubricScores,
          answeredCount,
          timerEnabled,
          remainingSecRef.current,
        ),
      );
    }
    submittedAttemptIdRef.current = null;
    submittedResultIdRef.current = null;
    gradedEssayIndicesAtSubmitRef.current = new Set();
    setConfirmModalOpen(false);
    setActiveSession(null);
    setResult(null);
    setRemediationSummary(null);
    setRubricDirtyAfterSubmit(false);
    setDraftRestored(false);
    setTimerEnabled(false);
    setTimerRunning(false);
    refreshDrafts();
    scrollWindowToTop();
  };

  // Auto-save active draft to localStorage synchronously whenever answers or timer state change (F14)
  useEffect(() => {
    if (!activeSession || result) return;
    if (answeredCount > 0) {
      saveDstDraft(
        buildActiveDraft(
          activeSession,
          answers,
          essayRubricScores,
          answeredCount,
          timerEnabled,
          remainingSecRef.current,
        ),
      );
    } else {
      clearDstDraft(activeSession.dst.id);
      if (draftRestored) setDraftRestored(false);
    }
  }, [
    activeSession,
    answers,
    essayRubricScores,
    result,
    timerEnabled,
    timerRunning,
    answeredCount,
    draftRestored,
  ]);

  const { sectionRules, calcSummary } = useMemo(() => {
    if (!activeSession) {
      return {
        sectionRules: [] as Array<'allowed' | 'forbidden' | null>,
        calcSummary: { allowed: 0, forbidden: 0 },
      };
    }
    const rules = resolveDstQuestionSectionRules({
      title: activeSession.dst.title,
      desc: activeSession.dst.desc,
      questions: activeSession.questions,
    });
    let allowed = 0;
    let forbidden = 0;
    activeSession.questions.forEach((q, i) => {
      const mode = resolveCalculatorPolicy({
        ...q,
        subjectId: (q.subjectId || activeSession.dst.subjectId || 'maths') as SubjectId,
        chapterId: q.chapterId || activeSession.dst.chapterId || '',
        context: q.context,
        section: q.section,
        opts: q.opts,
        activeSectionRule: rules[i] ?? null,
      }).mode;
      if (mode === 'allowed') allowed += 1;
      else if (mode === 'forbidden') forbidden += 1;
    });
    return { sectionRules: rules, calcSummary: { allowed, forbidden } };
  }, [activeSession]);

  const { groups: questionGroups, stickySourceIndices } = useMemo(() => {
    if (!activeSession) {
      return { groups: [] as QuestionRenderGroup[], stickySourceIndices: new Set<number>() };
    }
    return computeQuestionGroups(activeSession.questions);
  }, [activeSession]);

  const persistDstResult = (
    dst: DstExam,
    summary: DstGradeSummary,
    remediation?: DstRemediationSummary,
    resultId?: string,
  ) => {
    recordControleBlanc(
      {
        id: resultId,
        dstId: dst.id,
        chapterId: dst.chapterId,
        subjectId: dst.subjectId,
        title: plainTitle(dst.title),
        date: isoToday(),
        score20: summary.s20,
        earned: summary.earned,
        total: summary.total,
      },
      remediation,
    );
  };

  const executeSubmit = () => {
    if (!activeSession || result || submittedAttemptIdRef.current === activeSession.attemptId) {
      return;
    }
    submittedAttemptIdRef.current = activeSession.attemptId;
    const resultId = `cb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    submittedResultIdRef.current = resultId;
    stopSpeech();
    setConfirmModalOpen(false);
    setTimerRunning(false);
    const summary = gradeAllQuestions(activeSession.questions, answers, essayRubricScores);
    const gradedEssays = new Set<number>();
    activeSession.questions.forEach((q, idx) => {
      if (q.type === 'essay' && summary.details[idx]?.status !== 'pending') {
        gradedEssays.add(idx);
      }
    });
    gradedEssayIndicesAtSubmitRef.current = gradedEssays;
    const rem = buildRemediationSummary(activeSession, summary, answers, essayRubricScores);
    clearDstDraft(activeSession.dst.id);
    setDraftRestored(false);
    refreshDrafts();
    setResult(summary);
    setRemediationSummary(rem);
    setRubricDirtyAfterSubmit(false);
    persistDstResult(activeSession.dst, summary, rem, resultId);
    scrollWindowToTop();
  };

  const handleSubmit = () => {
    if (!activeSession || result || submittedAttemptIdRef.current === activeSession.attemptId) {
      return;
    }
    if (unansweredCount > 0) {
      setConfirmModalOpen(true);
      return;
    }
    executeSubmit();
  };

  const handleRubricScoreSelect = (qIdx: number, critIdx: number, score: number) => {
    const nextMap: Record<number, Record<number, number>> = {
      ...essayRubricScores,
      [qIdx]: {
        ...(essayRubricScores[qIdx] ?? {}),
        [critIdx]: score,
      },
    };
    setEssayRubricScores(nextMap);

    if (result && activeSession) {
      const recomputed = gradeAllQuestions(activeSession.questions, answers, nextMap);
      setResult(recomputed);
      setRemediationSummary(
        buildRemediationSummary(activeSession, recomputed, answers, nextMap),
      );
      setRubricDirtyAfterSubmit(true);
    }
  };

  const handleSaveUpdatedRubricScore = () => {
    if (!activeSession || !result) return;
    const newlyGradedEssayOutcomes: DstQuestionOutcome[] = [];
    activeSession.questions.forEach((q, idx) => {
      if (q.type !== 'essay') return;
      if (gradedEssayIndicesAtSubmitRef.current.has(idx)) return;
      const det = result.details[idx];
      if (!det || det.status === 'pending') return;
      gradedEssayIndicesAtSubmitRef.current.add(idx);
      const fallbackNotion =
        contentIndex.getChapter(q.chapterId || activeSession.dst.chapterId)?.defaultNotion ?? '';
      const notionId = q.notionId || fallbackNotion;
      const notionNode = notionId ? contentIndex.getNotion(notionId) : null;
      newlyGradedEssayOutcomes.push({
        notionId,
        chapterId: notionNode?.chapterId || q.chapterId || activeSession.dst.chapterId,
        subjectId: notionNode?.subjectId || q.subjectId || activeSession.dst.subjectId,
        earned: det.earned,
        maxPts: det.maxPts,
        status: det.status,
        answered: isQuestionAnswered(q, answers[idx], essayRubricScores[idx]),
      });
    });
    const essayRemDelta =
      newlyGradedEssayOutcomes.length > 0
        ? computeDstRemediation(newlyGradedEssayOutcomes, {
            resolveLabel: (id) => contentIndex.getNotion(id)?.label,
          })
        : undefined;
    persistDstResult(
      activeSession.dst,
      result,
      essayRemDelta,
      submittedResultIdRef.current ?? undefined,
    );
    setRubricDirtyAfterSubmit(false);
  };

  const handleTimerToggle = () => {
    if (!activeSession || result) return;
    const fullDuration = Math.max(1, activeSession.dst.minutes || 30) * 60;
    if (!timerEnabled) {
      setTimerEnabled(true);
      if (remainingSec <= 0) {
        setRemainingSec(fullDuration);
      }
      setTimerRunning(true);
    } else if (remainingSec <= 0) {
      setRemainingSec(fullDuration);
      setTimerRunning(true);
    } else {
      setTimerRunning((prev) => !prev);
    }
  };

  const jumpToQuestion = (idx: number) => {
    if (typeof document === 'undefined') return;
    const el = document.getElementById(`dst-q-${idx}`);
    if (!el) return;
    if (typeof el.scrollIntoView === 'function') {
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch {
        el.scrollIntoView();
      }
    }
  };

  const handleGenerateCustomDst = () => {
    if (!resolvedGenChapterId) return;
    const ch = contentIndex.getChapter(resolvedGenChapterId);
    if (!ch) return;
    const generated = generateOnTheFlyDst(ch, {
      format: genFormat,
      index: contentIndex,
    });
    startDst(generated, { fresh: true });
  };

  const renderQuestionCard = (q: NormalizedQuestion, idx: number, isStickyHost: boolean) => {
    const totalQ = activeSession?.questions.length ?? 0;
    const audioSpec = resolveAudioSpec(q);
    // F15: unlock q.source document box for ALL question types (not only essay)
    const sourceInfo = extractSourceLines(q.source);
    const essayBounds = q.type === 'essay' ? resolveEssayBounds(q) : null;
    const essayText = q.type === 'essay' && typeof answers[idx] === 'string' ? answers[idx] : '';
    const essayWc = q.type === 'essay' ? countWords(essayText) : 0;
    const essayWcStatus =
      q.type === 'essay' && essayBounds
        ? evaluateWordCount(essayWc, essayBounds.min, essayBounds.max)
        : null;

    const extractedPromptFig = isStickyHost ? extractPromptInlineFig(q.prompt) : null;
    const displayPrompt = extractedPromptFig?.figHtml ? extractedPromptFig.cleanPrompt : q.prompt;
    const detail = result?.details[idx];
    const qPts = q.points ?? 1;

    return (
      <div
        id={`dst-q-${idx}`}
        key={`${activeSession?.attemptId ?? 0}-${q.id || idx}`}
        className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3 min-w-0 scroll-mt-44"
      >
        <div className="flex items-center justify-between gap-2 text-xs font-bold text-[var(--muted)] flex-wrap">
          <span>
            Question {idx + 1} / {totalQ}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)]">
            {formatPts(qPts)} pt{qPts > 1 ? 's' : ''}
          </span>
        </div>

        {q.context && (
          <div
            data-testid="dst-question-context"
            className="rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3.5 py-2.5 text-xs sm:text-sm text-[var(--ink-soft)]"
          >
            <RichText html={q.context} inlineFigs={q.inlineFigs} />
          </div>
        )}

        {audioSpec && (() => {
          const speechStatus = getSpeechStatus(audioSpec.langTag);
          const rate = audioRates[idx] ?? db.settings.speechRate ?? 1.0;
          const showTranscript = !speechStatus.hasVoice || Boolean(expandedTranscripts[idx]);
          return (
            <div
              data-testid="dst-audio-bar"
              className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  data-testid="dst-audio-play-btn"
                  onClick={() =>
                    speakText(audioSpec.text, audioSpec.langTag, {
                      rate,
                      transcript: audioSpec.text,
                    })
                  }
                  className="cap-btn-soft px-3 py-1.5 text-xs"
                >
                  🔊 Écouter l&apos;audio
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setAudioRates((prev) => {
                      const current = prev[idx] ?? db.settings.speechRate ?? 1.0;
                      return {
                        ...prev,
                        [idx]: current <= 0.8 ? 1.0 : 0.75,
                      };
                    })
                  }
                  className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-xs font-semibold text-[var(--ink-soft)] cursor-pointer"
                >
                  Vitesse : {rate === 1 ? '1×' : `${String(rate).replace('.', ',')}×`}
                </button>
                {speechStatus.hasVoice && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedTranscripts((prev) => ({ ...prev, [idx]: !prev[idx] }))
                    }
                    className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-xs font-semibold text-[var(--accent)] cursor-pointer"
                  >
                    {showTranscript ? 'Masquer la transcription' : 'Afficher la transcription'}
                  </button>
                )}
              </div>
              {showTranscript && (
                <div
                  data-testid="dst-audio-transcript"
                  className="text-xs rounded-lg bg-[var(--surface-2)] border border-[var(--border)] px-3 py-2 text-[var(--ink-soft)] space-y-1"
                >
                  {!speechStatus.hasVoice && (
                    <div className="text-[var(--amber)] font-semibold">
                      {speechStatus.fallbackMessage}
                    </div>
                  )}
                  <p className="m-0 text-[var(--ink)]">{audioSpec.text}</p>
                </div>
              )}
            </div>
          );
        })()}

        {sourceInfo && (
          <div
            data-testid="essay-source"
            className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3.5 space-y-2"
          >
            {(sourceInfo.title || sourceInfo.author || sourceInfo.reference) && (
              <div className="space-y-0.5">
                {sourceInfo.title && (
                  <div className="text-sm font-extrabold text-[var(--ink)]">
                    {sourceInfo.title}
                  </div>
                )}
                {(sourceInfo.author || sourceInfo.reference) && (
                  <div className="text-xs text-[var(--muted)]">
                    {[sourceInfo.author, sourceInfo.reference].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>
            )}
            {sourceInfo.lines.length > 0 && (
              <blockquote className="m-0 pl-3 border-l-2 border-[var(--accent)]/40 space-y-1 text-xs sm:text-sm text-[var(--ink-soft)] leading-relaxed">
                {sourceInfo.lines.map((line, lIdx) =>
                  line.trim() === '' ? (
                    <div key={lIdx} className="h-2" />
                  ) : (
                    <p key={lIdx} className="m-0">
                      {line}
                    </p>
                  ),
                )}
              </blockquote>
            )}
            {sourceInfo.note && (
              <p className="m-0 text-xs italic text-[var(--muted)]">{sourceInfo.note}</p>
            )}
          </div>
        )}

        <RichText
          html={displayPrompt}
          inlineFigs={q.inlineFigs}
          className="text-sm font-bold"
        />

        {!isStickyHost && q.fig && (
          isSvgAstNode(q.fig) ? (
            <div className="max-w-full overflow-x-auto">
              <SvgFigure fig={q.fig} />
            </div>
          ) : (
            <div className="max-w-full overflow-x-auto">
              <RichText html={q.fig} />
            </div>
          )
        )}

        <CalculatorBadgeBar
          question={{
            ...q,
            subjectId: (q.subjectId || activeSession?.dst.subjectId || 'maths') as SubjectId,
            chapterId: q.chapterId || activeSession?.dst.chapterId || '',
            context: q.context,
            section: q.section,
            opts: q.opts,
            activeSectionRule: sectionRules[idx] ?? null,
          }}
          questionKey={`${activeSession?.attemptId ?? 0}-${idx}-${q.id ?? ''}`}
          disabled={Boolean(result)}
          onInsertResult={
            q.type === 'num'
              ? (val) => setAnswers((prev) => ({ ...prev, [idx]: val }))
              : undefined
          }
        />

        <QuestionInput
          key={`${activeSession?.attemptId ?? 0}-${idx}-${q.id ?? ''}`}
          question={q}
          value={answers[idx] ?? null}
          onChange={(v) => setAnswers((prev) => ({ ...prev, [idx]: v }))}
          disabled={Boolean(result)}
        />

        {q.type === 'essay' && (
          <div
            data-testid="essay-word-count"
            className={`text-xs font-semibold px-3 py-1.5 rounded-xl border inline-flex items-center gap-2 flex-wrap ${
              essayWcStatus
                ? essayWcStatus.tone === 'good'
                  ? 'bg-[var(--emerald-soft)]/70 border-[var(--emerald)]/40 text-[var(--emerald)]'
                  : essayWcStatus.tone === 'warn'
                    ? 'bg-[var(--amber-soft)]/70 border-[var(--amber)]/40 text-[var(--amber)]'
                    : 'bg-[var(--surface)] border-[var(--border)] text-[var(--muted)]'
                : 'bg-[var(--surface)] border-[var(--border)] text-[var(--muted)]'
            }`}
          >
            {essayWcStatus ? (
              <span>{essayWcStatus.label}</span>
            ) : (
              <span>
                {essayWc} mot{essayWc > 1 ? 's' : ''}
              </span>
            )}
          </div>
        )}

        {q.type === 'essay' && Array.isArray(q.rubric) && q.rubric.length > 0 && (
          <div
            data-testid="essay-rubric"
            className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
                Grille d&apos;auto-évaluation ({formatPts(qPts)} pts)
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {aiEssayEnabled && (
                  <button
                    type="button"
                    data-testid={`dst-essay-ai-grade-btn-${idx}`}
                    disabled={
                      Boolean(aiEssayLoading[idx]) ||
                      isOffline ||
                      typeof answers[idx] !== 'string' ||
                      countWords(String(answers[idx] || '')) < 5
                    }
                    onClick={async () => {
                      const text = typeof answers[idx] === 'string' ? answers[idx] : '';
                      setAiEssayError((prev) => {
                        const next = { ...prev };
                        delete next[idx];
                        return next;
                      });
                      setAiEssayLoading((prev) => ({ ...prev, [idx]: true }));
                      try {
                        const res = await gradeEssayWithAi({
                          db,
                          contentIndex,
                          subjectId: (q.subjectId || activeSession?.dst.subjectId || 'fr') as SubjectId,
                          chapterId: q.chapterId || activeSession?.dst.chapterId,
                          prompt: plainTitle(q.prompt || ''),
                          studentText: text,
                          rubric: q.rubric ?? [],
                          modelAnswer: typeof q.model === 'string' ? plainTitle(q.model) : undefined,
                          minWords: q.minWords,
                          maxWords: q.maxWords,
                          config: db.settings.ai,
                        });
                        if (!res.ok || !res.data) {
                          setAiEssayError((prev) => ({
                            ...prev,
                            [idx]: res.error || 'Évaluation IA indisponible.',
                          }));
                          return;
                        }
                        setAiEssayFeedback((prev) => ({ ...prev, [idx]: res.data! }));
                        for (const c of res.data.criteria) {
                          const steps = getRubricScoreSteps(c.max);
                          // Snap to closest valid step button
                          let bestStep = steps[0] ?? 0;
                          let bestDist = Infinity;
                          for (const s of steps) {
                            const d = Math.abs(s - c.earned);
                            if (d < bestDist) {
                              bestDist = d;
                              bestStep = s;
                            }
                          }
                          handleRubricScoreSelect(idx, c.index, bestStep);
                        }
                      } catch (err) {
                        setAiEssayError((prev) => ({
                          ...prev,
                          [idx]: err instanceof Error ? err.message : 'Erreur d’évaluation IA.',
                        }));
                      } finally {
                        setAiEssayLoading((prev) => ({ ...prev, [idx]: false }));
                      }
                    }}
                    className="px-3 py-1 rounded-xl text-xs font-bold bg-[var(--indigo-soft)] text-[var(--indigo)] border border-[var(--indigo)]/35 hover:bg-[var(--indigo)] hover:text-white transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {aiEssayLoading[idx] ? 'Évaluation IA…' : '✨ Évaluer ma rédaction avec l’IA'}
                  </button>
                )}
                <span className="text-xs text-[var(--muted)]">
                  {result
                    ? 'Compare avec le corrigé modèle et ajuste tes points :'
                    : 'Tu peux t’auto-évaluer avant ou après la correction'}
                </span>
              </div>
            </div>

            {aiEssayError[idx] && (
              <div
                role="alert"
                className="rounded-lg bg-[var(--rose-soft)] text-[var(--rose)] border border-[var(--rose)]/30 px-3 py-1.5 text-xs font-semibold"
              >
                {aiEssayError[idx]}
              </div>
            )}

            {aiEssayFeedback[idx] && (
              <div
                data-testid={`dst-essay-ai-feedback-${idx}`}
                className="rounded-xl bg-[var(--indigo-soft)]/40 border border-[var(--indigo)]/30 p-3 text-xs space-y-2"
              >
                <div className="font-extrabold text-[var(--indigo)]">
                  ✨ Retour IA ({formatPts(aiEssayFeedback[idx]!.totalEarned)} /{' '}
                  {formatPts(aiEssayFeedback[idx]!.totalMax)} pts pré-remplis)
                </div>
                <p className="m-0 font-semibold text-[var(--ink)]">
                  {aiEssayFeedback[idx]!.encouragement}
                </p>
                {aiEssayFeedback[idx]!.criteria.length > 0 && (
                  <ul className="m-0 pl-4 space-y-0.5 text-[var(--ink-soft)]">
                    {aiEssayFeedback[idx]!.criteria.map((c) => (
                      <li key={c.index}>
                        <strong>{c.label}</strong> ({formatPts(c.earned)}/{formatPts(c.max)}) :{' '}
                        {c.comment}
                      </li>
                    ))}
                  </ul>
                )}
                {aiEssayFeedback[idx]!.improvements.length > 0 && (
                  <div className="text-[var(--amber)]">
                    <strong>À améliorer :</strong> {aiEssayFeedback[idx]!.improvements.join(' · ')}
                  </div>
                )}
              </div>
            )}
            <div className="space-y-2">
              {q.rubric.map((crit, cIdx) => {
                const chosenScore = essayRubricScores[idx]?.[cIdx];
                const steps = getRubricScoreSteps(crit.max);
                return (
                  <div
                    key={cIdx}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2.5 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-[var(--ink)]">
                          {crit.label}
                        </div>
                        {crit.detail && (
                          <div className="text-xs text-[var(--muted)]">{crit.detail}</div>
                        )}
                      </div>
                      <span className="text-xs font-bold text-[var(--accent)] shrink-0">
                        /{formatPts(crit.max)}
                      </span>
                    </div>
                    <div
                      data-testid={`essay-rubric-crit-${idx}-${cIdx}`}
                      className="flex flex-wrap gap-1.5"
                    >
                      {steps.map((step) => {
                        const active = chosenScore === step;
                        return (
                          <button
                            key={step}
                            type="button"
                            aria-pressed={active}
                            onClick={() => handleRubricScoreSelect(idx, cIdx, step)}
                            className={`min-w-8 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                              active
                                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-soft)] hover:border-[var(--accent)]'
                            }`}
                          >
                            {formatPts(step)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {detail && (
          <div className="space-y-2.5">
            <div
              className={`text-xs rounded-xl p-3 space-y-2 ${
                detail.status === 'good'
                  ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                  : detail.status === 'part'
                    ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                    : detail.status === 'pending'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'bg-[var(--rose-soft)] text-[var(--rose)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <strong>
                  {detail.status === 'good'
                    ? '✓ Correct'
                    : detail.status === 'part'
                      ? '◐ Partiellement correct'
                      : detail.status === 'pending'
                        ? '📝 Auto-évaluation attendue'
                        : '✗ À revoir'}
                </strong>
                <span className="font-bold">
                  {formatPts(detail.earned)} / {formatPts(detail.maxPts)} pt
                  {detail.maxPts > 1 ? 's' : ''}
                </span>
              </div>

              {!detail.correct &&
                q.type !== 'essay' &&
                q.type !== 'cloze' &&
                detail.expectedDisplay &&
                detail.expectedDisplay !== '—' && (
                  <div
                    data-testid="dst-expected-answer"
                    className="rounded-lg bg-[var(--surface)]/85 border border-[var(--border)] px-2.5 py-1.5 text-[var(--ink)]"
                  >
                    <strong className="text-[var(--emerald)] mr-1">Réponse attendue :</strong>
                    {detail.expectedDisplay.includes('[[FIG:') && q.inlineFigs ? (
                      <RichText
                        html={detail.expectedDisplay}
                        inlineFigs={q.inlineFigs}
                        className="font-semibold mt-1"
                      />
                    ) : (
                      <RichText
                        as="span"
                        html={detail.expectedDisplay}
                        className="font-semibold"
                      />
                    )}
                  </div>
                )}

              {detail.cloze && detail.cloze.gaps.length > 0 && (
                <div
                  data-testid="dst-cloze-gaps-feedback"
                  className="rounded-lg bg-[var(--surface)]/90 border border-[var(--border)] p-2.5 text-[var(--ink)] space-y-1.5"
                >
                  <div className="font-bold text-xs">
                    Bilan des trous : {detail.cloze.correctCount} / {detail.cloze.totalGaps} réussi
                    {detail.cloze.correctCount > 1 ? 's' : ''}
                  </div>
                  <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
                    {detail.cloze.gaps.map((gap) => (
                      <div
                        key={gap.id}
                        className={`rounded-md px-2 py-1 text-xs border ${
                          gap.ok
                            ? 'bg-[var(--emerald-soft)]/50 border-[var(--emerald)]/30'
                            : 'bg-[var(--rose-soft)]/50 border-[var(--rose)]/30'
                        }`}
                      >
                        <span className="font-bold mr-1.5">
                          {gap.ok ? '✓' : '✗'} #{gap.id}
                        </span>
                        <span>
                          Ta réponse : <strong>{gap.userAnswer || '—'}</strong>
                        </span>
                        {!gap.ok && gap.expected.length > 0 && (
                          <span className="ml-2 text-[var(--emerald)]">
                            · Attendu : <strong>{gap.expected.join(' / ')}</strong>
                          </span>
                        )}
                        {gap.explanation && (
                          <div className="text-[var(--ink-soft)] mt-0.5">{gap.explanation}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {detail.explanation && (
                <RichText html={detail.explanation} className="text-[var(--ink)]" />
              )}
            </div>

            {q.type === 'essay' && (
              <div className="space-y-2">
                {q.model && (
                  <div
                    data-testid="essay-model"
                    className="rounded-xl bg-[var(--surface)] border border-[var(--emerald)]/35 p-3.5 space-y-1.5 text-xs sm:text-sm"
                  >
                    <div className="text-xs font-bold uppercase tracking-wide text-[var(--emerald)]">
                      Corrigé modèle
                    </div>
                    <RichText html={q.model} className="text-[var(--ink)] whitespace-pre-line" />
                  </div>
                )}

                {Array.isArray(q.analysis) && q.analysis.length > 0 && (
                  <div
                    data-testid="essay-analysis"
                    className="rounded-xl bg-[var(--surface)] border border-[var(--accent)]/35 p-3.5 space-y-1.5 text-xs sm:text-sm"
                  >
                    <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
                      Points clés de l&apos;analyse
                    </div>
                    <ul className="m-0 pl-5 space-y-1 text-[var(--ink-soft)]">
                      {q.analysis.map((item, aIdx) => (
                        <li key={aIdx}>
                          <RichText as="span" html={item} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {Array.isArray(q.errors) && q.errors.length > 0 && (
                  <div
                    data-testid="essay-errors"
                    className="rounded-xl bg-[var(--amber-soft)]/50 border border-[var(--amber)]/35 p-3.5 space-y-1.5 text-xs sm:text-sm"
                  >
                    <div className="text-xs font-bold uppercase tracking-wide text-[var(--amber)]">
                      Erreurs fréquentes à éviter
                    </div>
                    <ul className="m-0 pl-5 space-y-1 text-[var(--ink)]">
                      {q.errors.map((errItem, eIdx) => (
                        <li key={eIdx}>
                          <RichText as="span" html={errItem} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const activeDst = activeSession?.dst ?? null;
  const totalActiveQ = activeSession?.questions.length ?? 0;
  const progressPct = totalActiveQ > 0 ? Math.round((answeredCount / totalActiveQ) * 100) : 0;

  return (
    <div data-testid="controle-blanc-view" className="max-w-4xl mx-auto space-y-5 cap-fade-in">
      <div>
        <button
          type="button"
          onClick={() => (activeSession ? exitDst() : navigate('#/explorer'))}
          className="text-xs font-bold text-[var(--accent)] bg-transparent border-0 p-0 mb-1 cursor-pointer hover:underline"
        >
          ← {activeSession ? 'Tous les contrôles blancs' : 'Retour à Explorer'}
        </button>
        <h1 className="text-2xl font-extrabold m-0">Contrôle blanc volontaire (4e)</h1>
        <p className="text-sm text-[var(--muted)] m-0">
          Entraînement noté sur 20 uniquement quand tu choisis de te tester en conditions réelles (
          {allDsts.length} sujet{allDsts.length > 1 ? 's' : ''}).
        </p>
      </div>

      {activeSession && activeDst ? (
        <section className="cap-card-elevated p-4 sm:p-6 space-y-5 min-w-0">
          {/* Exam Title & Score Header */}
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                  {getDstFormat(activeDst) === 'court' ? 'Format Court' : 'Format Bilan'}
                </span>
                {calcSummary.allowed > 0 && calcSummary.forbidden > 0 && (
                  <span
                    data-testid="dst-calc-summary-badge"
                    className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)]"
                  >
                    🧮 Calculatrice mixte ({calcSummary.allowed} autorisée
                    {calcSummary.allowed > 1 ? 's' : ''} · {calcSummary.forbidden} sans)
                  </span>
                )}
                {calcSummary.allowed > 0 && calcSummary.forbidden === 0 && (
                  <span
                    data-testid="dst-calc-summary-badge"
                    className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)]"
                  >
                    🧮 Calculatrice collège autorisée ({calcSummary.allowed} calcul
                    {calcSummary.allowed > 1 ? 's' : ''})
                  </span>
                )}
                {calcSummary.forbidden > 0 && calcSummary.allowed === 0 && (
                  <span
                    data-testid="dst-calc-summary-badge"
                    className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)]"
                  >
                    🧠 Sans calculatrice ({calcSummary.forbidden} calcul
                    {calcSummary.forbidden > 1 ? 's' : ''})
                  </span>
                )}
                {activeDst.isGenerated && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--indigo-soft)] text-[var(--indigo)]">
                    ✨ Généré à la volée
                  </span>
                )}
              </div>
              <h2 className="text-xl font-extrabold m-0 break-words">
                {plainTitle(activeDst.title)}
              </h2>
              <p className="text-xs text-[var(--muted)] m-0">
                {totalActiveQ} question{totalActiveQ > 1 ? 's' : ''} · ~{activeDst.minutes} min
              </p>
            </div>

            {result && (
              <div className="flex flex-col items-end gap-1">
                <div
                  data-testid="controle-blanc-score20"
                  className="px-4 py-2 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] font-extrabold text-lg"
                >
                  {result.s20.toFixed(1)} / 20
                </div>
                <span className="text-xs text-[var(--muted)]">
                  ({formatPts(result.earned)} / {formatPts(result.total)} pt
                  {result.total > 1 ? 's' : ''})
                </span>
              </div>
            )}
          </div>

          {/* F13 — Sticky Exam HUD (answered counter, live timer, progress bar, Q1..QN quick-jump nav) */}
          <div
            ref={stickyHudRef}
            data-testid="controle-blanc-sticky-hud"
            style={{ top: `${TOPBAR_OFFSET_PX}px` }}
            className="sticky z-20 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)]/95 backdrop-blur-md shadow-sm p-3 space-y-2.5 min-w-0"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <span
                  data-testid="controle-blanc-answered-count"
                  className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-extrabold bg-[var(--surface-2)] text-[var(--ink)] border border-[var(--border)]"
                >
                  {answeredCount} / {totalActiveQ} répondue{answeredCount > 1 ? 's' : ''}
                </span>
                {draftRestored && !result && (
                  <span
                    data-testid="controle-blanc-draft-badge"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--amber-soft)] text-[var(--amber)] border border-[var(--amber)]/35"
                  >
                    <span>💾 Brouillon restauré</span>
                    <button
                      type="button"
                      onClick={() => startDst(activeDst, { fresh: true })}
                      className="underline font-extrabold bg-transparent border-0 p-0 text-[var(--amber)] cursor-pointer text-[11px]"
                    >
                      Repartir à zéro
                    </button>
                  </span>
                )}
              </div>

              {!result && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    data-testid="controle-blanc-timer-toggle"
                    onClick={handleTimerToggle}
                    className="cap-btn-soft px-3 py-1 text-xs"
                  >
                    {!timerEnabled
                      ? `⏱ Chrono (${activeDst.minutes} min)`
                      : remainingSec <= 0
                        ? '↺ Relancer'
                        : timerRunning
                          ? '⏸ Pause'
                          : '▶ Reprendre'}
                  </button>
                  {timerEnabled && (
                    <span
                      data-testid="controle-blanc-timer-display"
                      className={`px-2.5 py-1 rounded-xl text-xs font-extrabold border ${
                        remainingSec === 0
                          ? 'bg-[var(--rose-soft)] text-[var(--rose)] border-[var(--rose)]/40'
                          : 'bg-[var(--surface-2)] text-[var(--ink)] border-[var(--border)]'
                      }`}
                    >
                      {remainingSec === 0 ? 'Temps écoulé' : formatTimerMmSs(remainingSec)}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div
              role="progressbar"
              aria-label="Progression du contrôle blanc"
              aria-valuenow={answeredCount}
              aria-valuemin={0}
              aria-valuemax={totalActiveQ}
              className="h-1.5 w-full rounded-full bg-[var(--surface-3)] overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div
              data-testid="controle-blanc-qnav-grid"
              aria-label="Navigation rapide entre les questions"
              className="flex flex-wrap gap-1.5"
            >
              {activeSession.questions.map((_q, idx) => {
                const answered = answeredFlags[idx] ?? false;
                const qDet = result?.details[idx];
                const stateClasses = qDet
                  ? qDet.status === 'good'
                    ? 'bg-[var(--emerald)] text-white border-[var(--emerald)]'
                    : qDet.status === 'part'
                      ? 'bg-[var(--amber)] text-white border-[var(--amber)]'
                      : qDet.status === 'pending'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]'
                        : 'bg-[var(--rose)] text-white border-[var(--rose)]'
                  : answered
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                    : 'bg-[var(--surface-2)] text-[var(--ink-soft)] border-[var(--border)] hover:border-[var(--accent)]';

                return (
                  <button
                    key={idx}
                    type="button"
                    data-testid={`controle-blanc-qnav-item-${idx}`}
                    data-answered={answered ? 'true' : 'false'}
                    aria-label={`Question ${idx + 1} (${answered ? 'répondue' : 'non répondue'})`}
                    onClick={() => jumpToQuestion(idx)}
                    className={`min-w-7 h-7 px-1.5 rounded-lg border text-[11px] font-extrabold cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${stateClasses}`}
                  >
                    Q{idx + 1}
                  </button>
                );
              })}
            </div>
          </div>

          {result && rubricDirtyAfterSubmit && (
            <div className="rounded-xl bg-[var(--accent-soft)]/60 border border-[var(--accent)]/35 px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap">
              <span className="text-xs sm:text-sm font-semibold text-[var(--ink)]">
                Ta grille d&apos;auto-évaluation a été mise à jour ({result.s20.toFixed(1)} / 20).
              </span>
              <button
                type="button"
                onClick={handleSaveUpdatedRubricScore}
                className="cap-btn-primary px-3.5 py-1.5 text-xs"
              >
                Enregistrer ma note actualisée
              </button>
            </div>
          )}

          {/* F17 — Post-DST Per-Notion Recap & Targeted Remediation Loop */}
          {result && remediationSummary && remediationSummary.entries.length > 0 && (
            <div
              data-testid="controle-blanc-notion-recap"
              className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-2)] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold m-0 text-[var(--ink)]">
                    Bilan par notion
                  </h3>
                  <p className="text-xs text-[var(--muted)] m-0 mt-0.5">
                    {remediationSummary.failedNotionIds.length > 0
                      ? 'Les notions fragiles ou à revoir ont été injectées automatiquement dans tes révisions FSRS.'
                      : 'Bravo ! Toutes les notions évaluées sur ce sujet sont solides.'}
                  </p>
                </div>
                {remediationSummary.failedNotionIds.length > 0 && (
                  <button
                    type="button"
                    data-testid="controle-blanc-remediate-btn"
                    onClick={() =>
                      launchDailySession({
                        scopeNotionIds: pickRemediationNotionIds(remediationSummary),
                        scopeChapterId: activeDst.chapterId,
                        mode: 'remediation',
                      })
                    }
                    className="cap-btn-primary px-4 py-2 text-xs sm:text-sm"
                  >
                    🎯 Réviser mes erreurs (mini-séance ciblée) →
                  </button>
                )}
              </div>

              <ul className="m-0 p-0 list-none grid grid-cols-1 sm:grid-cols-2 gap-2">
                {remediationSummary.entries.map((entry) => {
                  const statusMeta =
                    entry.status === 'acquis'
                      ? {
                          label: 'Acquis',
                          cls: 'bg-[var(--emerald-soft)] text-[var(--emerald)]',
                        }
                      : entry.status === 'fragile'
                        ? {
                            label: 'Fragile',
                            cls: 'bg-[var(--amber-soft)] text-[var(--amber)]',
                          }
                        : {
                            label: 'À revoir',
                            cls: 'bg-[var(--rose-soft)] text-[var(--rose)]',
                          };
                  return (
                    <li
                      key={entry.notionId}
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 flex items-center justify-between gap-2 min-w-0"
                    >
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-[var(--ink)] break-words">
                          {entry.label}
                        </div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {formatPts(entry.earned)} / {formatPts(entry.total)} pt
                          {entry.total > 1 ? 's' : ''} · {entry.correctCount}/{entry.questionCount}{' '}
                          réussie{entry.correctCount > 1 ? 's' : ''}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold ${statusMeta.cls}`}
                      >
                        {statusMeta.label}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="space-y-4">
            {questionGroups.map((group) => {
              const stickyFig = group.stickyFig;
              const isCollapsed = stickyFig
                ? Boolean(collapsedStickyFigs[stickyFig.sourceIdx])
                : false;

              return (
                <div key={group.key} className="space-y-4">
                  {group.sectionHeader && (
                    <h3
                      data-testid="dst-section-header"
                      className="text-sm sm:text-base font-extrabold text-[var(--accent)] border-b border-[var(--border)] pb-1.5 pt-2 m-0"
                    >
                      <RichText as="span" html={group.sectionHeader} />
                    </h3>
                  )}

                  {stickyFig && (
                    <div
                      data-testid="dst-sticky-fig"
                      style={{ top: `${TOPBAR_OFFSET_PX + stickyHudHeight + 8}px` }}
                      className="sm:sticky z-10 rounded-2xl border border-[var(--accent)]/35 bg-[var(--surface)]/95 backdrop-blur-sm shadow-sm p-3 space-y-2 max-w-full overflow-x-auto"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[var(--accent)]">
                          Figure partagée (Q{group.questionIndices[0]! + 1}–Q
                          {group.questionIndices[group.questionIndices.length - 1]! + 1})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedStickyFigs((prev) => ({
                              ...prev,
                              [stickyFig.sourceIdx]: !prev[stickyFig.sourceIdx],
                            }))
                          }
                          className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-[var(--ink-soft)] cursor-pointer"
                        >
                          {isCollapsed
                            ? `Afficher la figure (Q${stickyFig.sourceIdx + 1})`
                            : 'Masquer la figure'}
                        </button>
                      </div>
                      {!isCollapsed && (
                        <div className="max-w-full overflow-x-auto">
                          {stickyFig.kind === 'ast' ? (
                            <SvgFigure fig={stickyFig.fig} />
                          ) : (
                            <RichText html={stickyFig.html} />
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {group.questionIndices.map((qIdx) => {
                    const q = activeSession.questions[qIdx]!;
                    const isStickyHost = stickySourceIndices.has(qIdx);
                    return renderQuestionCard(q, qIdx, isStickyHost);
                  })}
                </div>
              );
            })}
          </div>

          {!result ? (
            <div className="space-y-3">
              {unansweredCount > 0 && (
                <div
                  data-testid="controle-blanc-empty-warning"
                  className="rounded-xl bg-[var(--amber-soft)]/70 border border-[var(--amber)]/35 px-3.5 py-2 text-xs font-semibold text-[var(--amber)]"
                >
                  ⚠ {unansweredCount} question{unansweredCount > 1 ? 's' : ''} sans réponse
                </div>
              )}
              <button
                type="button"
                data-testid="controle-blanc-submit-btn"
                onClick={handleSubmit}
                className="cap-btn-primary w-full py-3.5 text-base"
              >
                Corriger mon contrôle blanc
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2 justify-end">
              {rubricDirtyAfterSubmit && (
                <button
                  type="button"
                  onClick={handleSaveUpdatedRubricScore}
                  className="cap-btn-soft px-4 py-2 text-sm text-[var(--accent)]"
                >
                  Enregistrer ma note actualisée
                </button>
              )}
              <button
                type="button"
                onClick={() => startDst(activeDst, { fresh: true })}
                className="cap-btn-soft px-4 py-2 text-sm"
              >
                Recommencer
              </button>
              <button
                type="button"
                onClick={exitDst}
                className="cap-btn-primary px-5 py-2 text-sm"
              >
                Choisir un autre sujet
              </button>
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-4">
          {/* F14 — Saved drafts banner for generated DSTs (survives reload) */}
          {generatedDrafts.length > 0 && (
            <section
              aria-label="Brouillons de contrôles blancs générés"
              className="rounded-2xl border border-[var(--amber)]/40 bg-[var(--amber-soft)]/50 p-4 space-y-2.5"
            >
              <div className="text-xs font-extrabold uppercase tracking-wide text-[var(--amber)]">
                💾 Brouillon{generatedDrafts.length > 1 ? 's' : ''} de contrôle généré en cours
              </div>
              <div className="space-y-2">
                {generatedDrafts.map((draft) => (
                  <div
                    key={draft.dstId}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 flex items-center justify-between gap-3 flex-wrap"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[var(--ink)] break-words">
                        {draft.title}
                      </div>
                      <div className="text-xs text-[var(--muted)]">
                        {draft.answeredCount} / {draft.totalQuestions} répondue
                        {draft.answeredCount > 1 ? 's' : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() =>
                          draft.generatedDst &&
                          startDst(draft.generatedDst, { restoredDraft: draft })
                        }
                        className="cap-btn-primary px-3.5 py-1.5 text-xs"
                      >
                        Reprendre le brouillon →
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearDstDraft(draft.dstId);
                          refreshDrafts();
                        }}
                        className="cap-btn-soft px-3 py-1.5 text-xs"
                      >
                        Supprimer
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* F18 — On-the-fly Chapter Contrôle Blanc Generator Card */}
          <section
            data-testid="controle-blanc-generator-card"
            className="cap-card p-4 sm:p-5 space-y-3 border-[var(--accent)]/35 bg-[var(--surface)]"
          >
            <div className="space-y-0.5">
              <h2 className="text-base font-extrabold m-0 text-[var(--ink)]">
                ✨ Générer un contrôle blanc sur mesure
              </h2>
              <p className="text-xs text-[var(--muted)] m-0">
                Compose un sujet inédit noté sur 20 à partir de n&apos;importe quel chapitre de 4e.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1 text-xs font-bold text-[var(--ink-soft)] min-w-0">
                <span className="block">Matière</span>
                <select
                  aria-label="Matière du contrôle blanc généré"
                  value={genSubject}
                  onChange={(e) => {
                    const nextSub = e.target.value as SubjectId;
                    setGenSubject(nextSub);
                    const firstCh = chaptersBySubject.get(nextSub)?.[0]?.id ?? '';
                    setGenChapterId(firstCh);
                  }}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--ink)] px-3 py-2 text-xs sm:text-sm font-semibold"
                >
                  {subjectsList.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs font-bold text-[var(--ink-soft)] min-w-0">
                <span className="block">Chapitre</span>
                <select
                  aria-label="Chapitre du contrôle blanc généré"
                  value={resolvedGenChapterId}
                  onChange={(e) => setGenChapterId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--ink)] px-3 py-2 text-xs sm:text-sm font-semibold"
                >
                  {genSubjectChapters.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {plainTitle(ch.title)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
              <div
                role="group"
                aria-label="Format du contrôle blanc généré"
                className="flex flex-wrap gap-1.5"
              >
                {(['court', 'bilan'] as const).map((fmt) => {
                  const spec = GENERATED_DST_FORMATS[fmt];
                  const active = genFormat === fmt;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setGenFormat(fmt)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                        active
                          ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                          : 'bg-[var(--surface-2)] text-[var(--ink-soft)] border-[var(--border)] hover:border-[var(--accent)]'
                      }`}
                    >
                      {spec.label} ({spec.minQ}–{spec.maxQ} Q · {spec.minMinutes}–
                      {spec.maxMinutes} min)
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="controle-blanc-generate-btn"
                  disabled={!resolvedGenChapterId}
                  onClick={handleGenerateCustomDst}
                  className="cap-btn-primary px-4 py-2 text-xs sm:text-sm"
                >
                  Générer et démarrer →
                </button>

                {aiDynDstEnabled && (
                  <button
                    type="button"
                    data-testid="controle-blanc-ai-generate-btn"
                    disabled={!resolvedGenChapterId || aiGenLoading || isOffline}
                    onClick={async () => {
                      if (!resolvedGenChapterId) return;
                      setAiGenError(null);
                      setAiGenLoading(true);
                      try {
                        const res = await generateDynamicDst({
                          db,
                          contentIndex,
                          chapterId: resolvedGenChapterId,
                          format: genFormat,
                          difficulty: db.settings.studyPace === 'fast' ? 'defi' : 'standard',
                          includeEssay: aiGenIncludeEssay,
                          config: db.settings.ai,
                        });
                        if (!res.ok || !res.dst) {
                          setAiGenError(
                            res.error || 'Impossible de générer ce contrôle blanc avec l’IA.',
                          );
                          return;
                        }
                        startDst(res.dst, { fresh: true });
                      } catch (err) {
                        setAiGenError(
                          err instanceof Error ? err.message : 'Erreur de génération IA.',
                        );
                      } finally {
                        setAiGenLoading(false);
                      }
                    }}
                    className="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-[var(--indigo)] text-white border border-[var(--indigo)] hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-60"
                  >
                    {aiGenLoading ? 'Création du sujet IA…' : '✨ Sujet inédit IA (Gemini)'}
                  </button>
                )}
              </div>
            </div>

            {aiDynDstEnabled && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border)]/60 text-xs">
                <label className="inline-flex items-center gap-2 font-semibold text-[var(--ink-soft)] cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="controle-blanc-ai-essay-checkbox"
                    checked={aiGenIncludeEssay}
                    onChange={(e) => setAiGenIncludeEssay(e.target.checked)}
                  />
                  <span>Inclure 1 question ouverte rédigée (évaluable par l&apos;IA)</span>
                </label>
                <span className="text-[11px] text-[var(--muted)]">
                  Adapté au chapitre &amp; vérifié sur 20 pts
                </span>
              </div>
            )}

            {aiGenError && (
              <div
                role="alert"
                className="rounded-xl bg-[var(--rose-soft)] text-[var(--rose)] border border-[var(--rose)]/30 px-3 py-2 text-xs font-semibold"
              >
                {aiGenError}
              </div>
            )}
          </section>

          {/* F15 — Catalog Subject, Status, Format & Search Filters */}
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="controle-blanc-filter-all"
                aria-pressed={subjectFilter === 'all'}
                onClick={() => setSubjectFilter('all')}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  subjectFilter === 'all'
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                    : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] hover:border-[var(--accent)]'
                }`}
              >
                Toutes ({allDsts.length})
              </button>
              {subjectCounts.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  data-testid={`controle-blanc-filter-${sub.id}`}
                  aria-pressed={subjectFilter === sub.id}
                  onClick={() => setSubjectFilter(sub.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                    subjectFilter === sub.id
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                      : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] hover:border-[var(--accent)]'
                  }`}
                >
                  {sub.name} ({sub.count})
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Filtrer par statut"
                className="flex flex-wrap gap-1.5"
              >
                {(
                  [
                    { id: 'all', label: `Tous (${statusCounts.all})` },
                    { id: 'todo', label: `À faire (${statusCounts.todo})` },
                    { id: 'done', label: `Déjà faits (${statusCounts.done})` },
                  ] as const
                ).map((item) => {
                  const active = statusFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`controle-blanc-status-${item.id}`}
                      aria-pressed={active}
                      onClick={() => setStatusFilter(item.id)}
                      className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                        active
                          ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                          : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] hover:border-[var(--accent)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div
                role="group"
                aria-label="Filtrer par format"
                className="flex flex-wrap gap-1.5"
              >
                {(
                  [
                    { id: 'all', label: 'Tous formats' },
                    { id: 'court', label: 'Court (15–20 min)' },
                    { id: 'bilan', label: 'Bilan (40–55 min)' },
                  ] as const
                ).map((item) => {
                  const active = formatFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`controle-blanc-format-${item.id}`}
                      aria-pressed={active}
                      onClick={() => setFormatFilter(item.id)}
                      className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                        active
                          ? 'bg-[var(--indigo)] text-white border-[var(--indigo)]'
                          : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] hover:border-[var(--accent)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <input
              type="search"
              data-testid="controle-blanc-search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher un sujet, chapitre ou notion..."
              className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-4 py-2.5 text-sm"
            />
          </div>

          {filteredDsts.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredDsts.map(({ dst, chapterTitle, subjectName, format }) => {
                const hist = historyByDst.get(dst.id);
                const draft = draftByDstId.get(dst.id);
                return (
                  <article
                    key={dst.id}
                    data-testid="controle-blanc-card"
                    data-dst-id={dst.id}
                    className="cap-card p-4 flex flex-col justify-between gap-3 min-w-0"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between gap-2 text-xs flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-[var(--accent)]">{subjectName}</span>
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--surface-2)] text-[var(--ink-soft)] border border-[var(--border)]">
                            {format === 'court' ? 'Court' : 'Bilan'}
                          </span>
                        </div>
                        <span className="text-[var(--muted)]">
                          {dst.questions.length} question{dst.questions.length > 1 ? 's' : ''} · ~
                          {dst.minutes} min
                        </span>
                      </div>
                      <h2 className="text-sm font-extrabold m-0 break-words">
                        {plainTitle(dst.title)}
                      </h2>
                      <p className="text-xs text-[var(--muted)] m-0">{chapterTitle}</p>

                      {(hist || draft) && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {hist && (
                            <span
                              data-testid="controle-blanc-history-badge"
                              className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--emerald-soft)] text-[var(--emerald)]"
                            >
                              ✓ Fait · Meilleure note {hist.best.toFixed(1).replace('.', ',')}/20
                            </span>
                          )}
                          {draft && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--amber-soft)] text-[var(--amber)]">
                              💾 Brouillon en cours ({draft.answeredCount}/{draft.totalQuestions})
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        data-testid="controle-blanc-start-btn"
                        onClick={() => startDst(dst)}
                        className="cap-btn-soft px-4 py-2 text-xs self-start"
                      >
                        {draft ? 'Reprendre le brouillon →' : 'Démarrer ce contrôle blanc →'}
                      </button>
                      {draft && (
                        <button
                          type="button"
                          onClick={() => {
                            clearDstDraft(dst.id);
                            refreshDrafts();
                          }}
                          className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--rose)] bg-transparent border-0 p-1 cursor-pointer"
                        >
                          Effacer le brouillon
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="cap-card p-6 text-center space-y-3">
              <p className="text-sm text-[var(--muted)] m-0">
                Aucun contrôle blanc ne correspond à tes filtres.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSubjectFilter('all');
                  setStatusFilter('all');
                  setFormatFilter('all');
                  setSearchQuery('');
                }}
                className="cap-btn-soft px-4 py-2 text-xs"
              >
                Réinitialiser les filtres
              </button>
            </div>
          )}
        </div>
      )}

      {/* F14 — Accessible In-DOM Confirmation Modal (ZERO window.confirm) */}
      {confirmModalOpen && activeSession && !result && (
        <div
          data-testid="controle-blanc-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cb-confirm-modal-title"
          {...confirmBackdropProps}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
        >
          <div
            ref={confirmPanelRef}
            tabIndex={-1}
            className="cap-card-elevated w-full max-w-md p-5 sm:p-6 space-y-4 outline-none"
          >
            <div className="space-y-1.5">
              <h2 id="cb-confirm-modal-title" className="text-lg font-extrabold m-0 text-[var(--ink)]">
                Questions sans réponse
              </h2>
              <p className="text-sm text-[var(--ink-soft)] m-0">
                {unansweredCount === 1
                  ? 'Il reste 1 question sans réponse.'
                  : `Il reste ${unansweredCount} questions sans réponse sur ${totalActiveQ}.`}{' '}
                Veux-tu revenir compléter ta copie ou corriger ton contrôle blanc maintenant ?
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 flex-wrap pt-1">
              <button
                ref={confirmCancelBtnRef}
                type="button"
                onClick={() => setConfirmModalOpen(false)}
                className="cap-btn-soft px-4 py-2 text-xs sm:text-sm"
              >
                Continuer mon contrôle
              </button>
              <button
                type="button"
                data-testid="controle-blanc-confirm-submit"
                onClick={executeSubmit}
                className="cap-btn-primary px-4 py-2 text-xs sm:text-sm"
              >
                Corriger quand même
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
