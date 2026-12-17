import type { ContentIndex } from '../core/content-index';
import { createRng, hashStr } from '../core/rng';
import { plainTitle, stripHtml } from '../core/sanitize';
import type {
  CanonicalQuestion,
  CardPhase,
  Chapter,
  ExamPlan,
  FadingCard,
  MethodItem,
  NotionProgress,
  PaperPencilCard,
  SessionDurationMinutes,
  StreakState,
  StudyPace,
  SubjectId,
  SvgAstNode,
  SynthesisRule,
  WorkedExampleBlock,
} from '../core/types';
import type { AppDatabase } from '../storage/db';
import { resolveCalculatorPolicy } from './calculator-policy';
import { resolveDraftingSteps } from './drafting-skeletons';
import { generateCanonicalQuestion } from './generators';
import { canSkipToDirectTest, getInitialPhase } from './card-flow';
import { diffDaysIso, isoToday, selectDueItems } from './fsrs';
import { resolveProgressiveHints } from './progressive-hints';

export interface WorkedExamplePayload {
  title: string;
  ifAsked: string;
  methodSteps: string;
  exampleHtml: string;
  trap: string;
  fig?: SvgAstNode;
  inlineFigs?: Record<string, SvgAstNode>;
}

export interface FlashcardPayload {
  front: string;
  back: string;
}

export interface RevisionSheetPayload {
  title: string;
  theme: string;
  fig?: SvgAstNode;
  rules: SynthesisRule[];
  keyMethod?: { ifAsked: string; method: string; trap: string };
  trap?: string;
}

export interface AtomicSessionCard {
  id: string;
  phase: CardPhase;
  subjectId: SubjectId;
  subjectName: string;
  chapterId: string;
  chapterTitle: string;
  notionId: string;
  methodId?: string;
  estimatedSec: number;
  reasonTag?: string;
  /** 3-Act structure marker for structured 25-min sessions */
  act?: 1 | 2 | 3;
  actLabel?: string;
  /** True when this card is part of Mode Défi transversal (F28) */
  isChallenge?: boolean;
  /** True when this card is a fast-pace direct positioning test on an unseen notion (F27) */
  isPositioningTest?: boolean;
  /** True when this card was switched to a direct test via "Je maîtrise déjà → tester direct" */
  isSkippedToTest?: boolean;
  question?: CanonicalQuestion;
  workedExample?: WorkedExamplePayload;
  fadingCard?: FadingCard;
  paperPencilCard?: PaperPencilCard;
  flashcard?: FlashcardPayload;
  revisionSheet?: RevisionSheetPayload;
  /** Ready fallback question if the student clicks "Je maîtrise déjà → tester direct" */
  directTestQuestion?: CanonicalQuestion;
}

export interface BuiltSession {
  id: string;
  round: 1 | 2;
  date: string;
  hasNotebook: boolean;
  examId?: string;
  mode?: 'daily' | 'remediation' | 'challenge';
  studyPace?: StudyPace;
  targetDurationMinutes?: SessionDurationMinutes;
  estimatedMinutes: number;
  cards: AtomicSessionCard[];
  subjectsIncluded: SubjectId[];
}

export interface BuildSessionOptions {
  todayIso?: string;
  hasNotebook?: boolean;
  seed?: string;
  scopeChapterId?: string;
  scopeMethodId?: string;
  scopeNotionIds?: string[];
  studyPace?: StudyPace;
  durationMinutes?: SessionDurationMinutes;
  mode?: 'daily' | 'remediation' | 'challenge';
  examId?: string;
  include5eReview?: boolean;
  excludeCardIds?: ReadonlySet<string>;
  excludeQuestionIds?: ReadonlySet<string>;
}

const SUBJECT_NAMES: Readonly<Record<SubjectId, string>> = {
  maths: 'Mathématiques',
  fr: 'Français',
  phys: 'Physique-Chimie',
  svt: 'SVT',
  hg: 'Histoire-Géo & EMC',
  en: 'Anglais',
  es: 'Espagnol',
  tech: 'Technologie',
};

function mondayOfIsoWeek(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return dt.toISOString().slice(0, 10);
}

/**
 * Updates soft streak with 1 grace day per ISO week.
 * HARD INVARIANT: MUST NOT increment when `completedCardCount <= 0`.
 */
export function updateSoftStreak(
  prev: StreakState,
  todayIso: string,
  completedCardCount: number,
  now = Date.now(),
): StreakState {
  if (completedCardCount <= 0) {
    return { ...prev };
  }

  const weekStart = mondayOfIsoWeek(todayIso);
  const sameWeek = prev.graceWeekStart === weekStart;
  let graceUsed = sameWeek ? prev.graceDaysUsedThisWeek : 0;

  if (!prev.lastActiveDate) {
    return {
      current: 1,
      best: Math.max(prev.best, 1),
      lastActiveDate: todayIso,
      graceDaysUsedThisWeek: graceUsed,
      graceWeekStart: weekStart,
      updatedAt: now,
    };
  }

  const gap = diffDaysIso(prev.lastActiveDate, todayIso);
  if (gap <= 0) {
    // Already counted today
    const cur = Math.max(1, prev.current);
    return {
      ...prev,
      current: cur,
      best: Math.max(prev.best, cur),
      graceWeekStart: prev.graceWeekStart || weekStart,
      updatedAt: now,
    };
  }

  if (gap === 1) {
    const nextCur = prev.current + 1;
    return {
      current: nextCur,
      best: Math.max(prev.best, nextCur),
      lastActiveDate: todayIso,
      graceDaysUsedThisWeek: graceUsed,
      graceWeekStart: weekStart,
      updatedAt: now,
    };
  }

  if (gap === 2 && graceUsed < 1) {
    // Soft grace day absorbs 1 missed day per week without breaking streak
    graceUsed += 1;
    const nextCur = prev.current + 1;
    return {
      current: nextCur,
      best: Math.max(prev.best, nextCur),
      lastActiveDate: todayIso,
      graceDaysUsedThisWeek: graceUsed,
      graceWeekStart: weekStart,
      updatedAt: now,
    };
  }

  return {
    current: 1,
    best: Math.max(prev.best, 1),
    lastActiveDate: todayIso,
    graceDaysUsedThisWeek: graceUsed,
    graceWeekStart: weekStart,
    updatedAt: now,
  };
}

const MATCH_STOPWORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'au', 'aux',
  'et', 'ou', 'en', 'sur', 'dans', 'par', 'pour', 'avec', 'sans',
  'son', 'sa', 'ses', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes',
  'qui', 'que', 'quoi', 'dont', 'est', 'sont', 'pas', 'plus',
  'tout', 'tous', 'toute', 'toutes', 'comme', 'quand', 'alors',
  'donc', 'mais', 'car', 'aussi', 'bien', 'tres', 'peu', 'etre',
  'avoir', 'faire', 'dun', 'dune', 'sil', 'quil', 'non', 'oui',
]);

export function isBridge5eChapter(ch: Pick<Chapter, 'id'>): boolean {
  return /_5e$/.test(ch.id);
}

function tokenizeForMatch(htmlOrText: string): string[] {
  const plain = stripHtml(htmlOrText)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const raw = plain.split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !MATCH_STOPWORDS.has(t));
  return [...new Set(raw)];
}

function tokensMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4) {
    return a.startsWith(b) || b.startsWith(a);
  }
  return false;
}

function scoreWeightedOverlap(
  weightedQuery: readonly [string, number][],
  targetTokens: readonly string[],
): number {
  let score = 0;
  for (const [qTok, weight] of weightedQuery) {
    if (targetTokens.some((tTok) => tokensMatch(qTok, tTok))) {
      score += weight;
    }
  }
  return score;
}

function buildMethodWeightedTokens(method: MethodItem): [string, number][] {
  const map = new Map<string, number>();
  for (const tok of tokenizeForMatch(method.ifAsked)) {
    map.set(tok, Math.max(map.get(tok) ?? 0, 3));
  }
  for (const tok of tokenizeForMatch(method.method)) {
    map.set(tok, Math.max(map.get(tok) ?? 0, 1));
  }
  return [...map.entries()];
}

export function resolveWorkedExampleForMethod(
  ch: Chapter,
  method?: MethodItem,
): WorkedExampleBlock | undefined {
  if (ch.workedExamples.length === 0) return undefined;
  if (method?.workedExampleId) {
    const exact = ch.workedExamples.find((w) => w.id === method.workedExampleId);
    if (exact) return exact;
  }
  if (method && ch.workedExamples.length > 1) {
    const queryTokens = buildMethodWeightedTokens(method);
    if (queryTokens.length > 0) {
      let best: WorkedExampleBlock | undefined;
      let bestScore = 0;
      for (const w of ch.workedExamples) {
        const headingTokens = tokenizeForMatch(w.heading);
        const lessonHeadingTokens = tokenizeForMatch(ch.lesson[w.lessonIndex]?.heading ?? '');
        const bodyTokens = tokenizeForMatch(w.html);
        const score =
          scoreWeightedOverlap(queryTokens, headingTokens) * 3 +
          scoreWeightedOverlap(queryTokens, lessonHeadingTokens) * 2 +
          scoreWeightedOverlap(queryTokens, bodyTokens);
        if (score > bestScore) {
          bestScore = score;
          best = w;
        }
      }
      if (best && bestScore > 0) return best;
    }
  }
  return ch.workedExamples[0];
}

interface QuestionTarget {
  notionId?: string;
  method?: MethodItem;
}

function findMatchingGenSpecs(ch: Chapter, target?: QuestionTarget): string[] {
  if (!target || ch.gen.length === 0) return [];
  const targetNotionId = target.method?.notionId ?? target.notionId;
  const notionParts = targetNotionId
    ? targetNotionId
        .toLowerCase()
        .split(/[._:-]+/)
        .filter((p) => p.length >= 3)
    : [];
  const methodTokens = target.method ? tokenizeForMatch(`${target.method.ifAsked} ${target.method.method}`) : [];
  if (notionParts.length === 0 && methodTokens.length === 0) return [];

  const nonGeneric = ch.gen.filter((spec) => spec !== 'gloss' && spec !== 'gldef');
  const scored: { spec: string; score: number }[] = [];
  for (const spec of nonGeneric) {
    const parts = spec
      .toLowerCase()
      .split(/[_:,]+/)
      .filter((p) => p.length >= 3);
    let score = 0;
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i]!;
      const specificity = i === parts.length - 1 && parts.length > 1 ? 3 : 1;
      if (notionParts.some((np) => np === part || (part.length >= 3 && np.startsWith(part)))) {
        score += 4 * specificity;
      }
      if (
        methodTokens.some(
          (mt) => mt === part || (part.length >= 3 && (mt.startsWith(part) || part.startsWith(mt))),
        )
      ) {
        score += 2 * specificity;
      }
    }
    if (score > 0) {
      scored.push({ spec, score });
    }
  }
  if (scored.length === 0) return [];
  const maxScore = Math.max(...scored.map((s) => s.score));
  return scored.filter((s) => s.score === maxScore).map((s) => s.spec);
}

function scoreQuestionForMethod(q: CanonicalQuestion, method: MethodItem): number {
  const queryTokens = buildMethodWeightedTokens(method);
  if (queryTokens.length === 0) return 0;
  const qTokens = tokenizeForMatch(`${q.prompt} ${q.explanation} ${q.tag ?? ''}`);
  const notionParts = (q.notionId || '')
    .toLowerCase()
    .split(/[._:-]+/)
    .filter((p) => p.length >= 3);
  let score = scoreWeightedOverlap(queryTokens, qTokens);
  for (const [qTok, weight] of queryTokens) {
    if (notionParts.some((np) => np === qTok || (np.length >= 3 && qTok.startsWith(np)))) {
      score += weight * 2;
    }
  }
  return score;
}

export function normalizeQuestionPrompt(prompt: string | undefined | null): string {
  if (!prompt) return '';
  const withScripts = String(prompt)
    .replace(/<sup>([\s\S]*?)<\/sup>/gi, '^($1)')
    .replace(/<sub>([\s\S]*?)<\/sub>/gi, '_($1)');
  return stripHtml(withScripts)
    .normalize('NFC')
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isQuestionUsed(
  q: Pick<CanonicalQuestion, 'id' | 'prompt'>,
  usedQuestionIds: ReadonlySet<string>,
  usedQuestionPrompts?: ReadonlySet<string>,
): boolean {
  if (usedQuestionIds.has(q.id)) return true;
  if (usedQuestionPrompts) {
    const norm = normalizeQuestionPrompt(q.prompt);
    if (norm && usedQuestionPrompts.has(norm)) return true;
  }
  return false;
}

function markQuestionUsed(
  q: Pick<CanonicalQuestion, 'id' | 'prompt'>,
  usedQuestionIds: Set<string>,
  usedQuestionPrompts?: Set<string>,
): void {
  usedQuestionIds.add(q.id);
  if (usedQuestionPrompts) {
    const norm = normalizeQuestionPrompt(q.prompt);
    if (norm) usedQuestionPrompts.add(norm);
  }
}

function tryGenerateFromSpecs(
  specs: readonly string[],
  ch: Chapter,
  tier: 1 | 2 | 3 | 4,
  rng: ReturnType<typeof createRng>,
  usedQuestionIds: Set<string>,
  targetNotionId?: string,
  requireExactNotion = false,
  usedQuestionPrompts?: Set<string>,
): CanonicalQuestion | null {
  if (specs.length === 0) return null;
  let fallback: CanonicalQuestion | null = null;
  const attempts = Math.min(12, Math.max(6, specs.length * 3));
  const startIdx = Math.floor(rng() * specs.length);
  for (let i = 0; i < attempts; i += 1) {
    const spec = specs[(startIdx + i) % specs.length]!;
    const genQ = generateCanonicalQuestion(spec, ch, tier, rng);
    if (!genQ || isQuestionUsed(genQ, usedQuestionIds, usedQuestionPrompts)) continue;
    if (!targetNotionId || genQ.notionId === targetNotionId) {
      markQuestionUsed(genQ, usedQuestionIds, usedQuestionPrompts);
      return genQ;
    }
    if (!requireExactNotion && !fallback) fallback = genQ;
  }
  if (!requireExactNotion && fallback) {
    markQuestionUsed(fallback, usedQuestionIds, usedQuestionPrompts);
    return fallback;
  }
  return null;
}

function pickQuestionForChapter(
  ch: Chapter,
  tier: 1 | 2 | 3 | 4,
  rng: ReturnType<typeof createRng>,
  usedQuestionIds: Set<string>,
  preferGenerated = false,
  target?: QuestionTarget,
  usedQuestionPrompts?: Set<string>,
): CanonicalQuestion | null {
  const targetNotionId = target?.method?.notionId ?? target?.notionId;
  const unused = ch.questions.filter((q) => !isQuestionUsed(q, usedQuestionIds, usedQuestionPrompts));
  const matchingGens = findMatchingGenSpecs(ch, target);

  const staticByNotion = targetNotionId
    ? unused.filter((q) => q.notionId === targetNotionId)
    : [];

  let staticByMethod: CanonicalQuestion[] = [];
  if (target?.method && staticByNotion.length === 0 && unused.length > 0) {
    const scored = unused
      .map((q) => ({ q, score: scoreQuestionForMethod(q, target.method!) }))
      .filter((entry) => entry.score > 0);
    if (scored.length > 0) {
      const maxScore = Math.max(...scored.map((s) => s.score));
      const threshold = Math.max(1, maxScore * 0.6);
      staticByMethod = scored.filter((s) => s.score >= threshold).map((s) => s.q);
    }
  }
  const hasTargetedStatic = staticByNotion.length > 0 || staticByMethod.length > 0;
  const requireExactNotion = Boolean(targetNotionId && staticByNotion.length > 0);

  if (preferGenerated && ch.gen.length > 0) {
    if (matchingGens.length > 0) {
      const genQ = tryGenerateFromSpecs(
        matchingGens,
        ch,
        tier,
        rng,
        usedQuestionIds,
        targetNotionId,
        requireExactNotion,
        usedQuestionPrompts,
      );
      if (genQ) return genQ;
    }
    if (!target || !hasTargetedStatic) {
      const genQ = tryGenerateFromSpecs(
        ch.gen,
        ch,
        tier,
        rng,
        usedQuestionIds,
        targetNotionId,
        requireExactNotion,
        usedQuestionPrompts,
      );
      if (genQ) return genQ;
    }
  }

  // Targeted static questions: exact notionId first, then method keyword overlap
  if (staticByNotion.length > 0) {
    const tierMatch = staticByNotion.filter((q) => q.tier === tier);
    const pool = tierMatch.length > 0 ? tierMatch : staticByNotion;
    const chosen = pool[Math.floor(rng() * pool.length)]!;
    markQuestionUsed(chosen, usedQuestionIds, usedQuestionPrompts);
    return chosen;
  }

  if (staticByMethod.length > 0) {
    const tierMatch = staticByMethod.filter((q) => q.tier === tier);
    const pool = tierMatch.length > 0 ? tierMatch : staticByMethod;
    const chosen = pool[Math.floor(rng() * pool.length)]!;
    markQuestionUsed(chosen, usedQuestionIds, usedQuestionPrompts);
    return chosen;
  }

  // Unfiltered static questions: tier match first, then any unused
  const tierMatch = unused.filter((q) => q.tier === tier);
  const pool = tierMatch.length > 0 ? tierMatch : unused;
  if (pool.length > 0) {
    const chosen = pool[Math.floor(rng() * pool.length)]!;
    markQuestionUsed(chosen, usedQuestionIds, usedQuestionPrompts);
    return chosen;
  }

  // Fallback to procedural generator (matching specs first, then any)
  if (ch.gen.length > 0) {
    const genQ =
      tryGenerateFromSpecs(
        matchingGens,
        ch,
        tier,
        rng,
        usedQuestionIds,
        targetNotionId,
        false,
        usedQuestionPrompts,
      ) ??
      tryGenerateFromSpecs(
        ch.gen,
        ch,
        tier,
        rng,
        usedQuestionIds,
        undefined,
        false,
        usedQuestionPrompts,
      );
    if (genQ) return genQ;
  }

  // Final synthetic check from chapter flashcards so a chapter NEVER dead-ends
  for (let i = 0; i < ch.flashcards.length; i += 1) {
    const synId = `syn_${ch.id}_${i}`;
    if (usedQuestionIds.has(synId)) continue;
    const [front, back] = ch.flashcards[i]!;
    const normFront = normalizeQuestionPrompt(front);
    if (usedQuestionPrompts && normFront && usedQuestionPrompts.has(normFront)) continue;
    const synthetic: CanonicalQuestion = {
      id: synId,
      type: 'text',
      prompt: front,
      answer: back,
      explanation: back,
      tier,
      notionId: targetNotionId || ch.defaultNotion,
      chapterId: ch.id,
      subjectId: ch.subjectId,
    };
    markQuestionUsed(synthetic, usedQuestionIds, usedQuestionPrompts);
    return synthetic;
  }
  return null;
}

function pickFallbackDirectQuestion(
  ch: Chapter,
  currentQuestion: CanonicalQuestion | undefined,
): CanonicalQuestion | undefined {
  const currentId = currentQuestion?.id;
  const currentPrompt = normalizeQuestionPrompt(currentQuestion?.prompt);
  const diffFromCurrent = ch.questions.filter((q) => {
    if (currentId && q.id === currentId) return false;
    const norm = normalizeQuestionPrompt(q.prompt);
    if (currentPrompt && norm && norm === currentPrompt) return false;
    return true;
  });
  return (
    diffFromCurrent.find((q) => q.tier >= 2) ??
    diffFromCurrent[0] ??
    currentQuestion ??
    ch.questions.find((q) => q.tier >= 2) ??
    ch.questions[0]
  );
}

function resolveTargetTier(
  notionProg: NotionProgress | undefined,
  studyPace: StudyPace,
  baseTier: 1 | 2 | 3 | 4 = 2,
): 1 | 2 | 3 | 4 {
  const progTier = notionProg?.currentTier ?? 1;
  if (studyPace === 'fast') {
    if (!notionProg || !notionProg.seen) {
      return Math.max(baseTier, 2) as 1 | 2 | 3 | 4;
    }
    if (notionProg.masteryScore >= 82 || progTier >= 4) return 4;
    if (notionProg.masteryScore >= 55 || progTier >= 3) return 3;
    return Math.max(baseTier, progTier, 2) as 1 | 2 | 3 | 4;
  }
  return Math.max(baseTier, progTier) as 1 | 2 | 3 | 4;
}

function attachProgressiveHints(
  q: CanonicalQuestion,
  ch: Chapter | null | undefined,
  method: MethodItem | undefined,
  ensureTwoLevels = false,
): CanonicalQuestion {
  const resolved = resolveProgressiveHints(q, {
    chapter: ch,
    method,
    ensureTwoLevels: ensureTwoLevels || q.tier >= 3,
  });
  if (resolved.length === 0) return q;
  return { ...q, hints: resolved };
}

/**
 * Selects a fresh direct-test question when replacing a guided card via
 * "Je maîtrise déjà -> tester direct", avoiding ID and normalized prompt collisions
 * with all cards currently in the active session (including `card.question`).
 */
export function pickFreshDirectTestQuestion(
  card: AtomicSessionCard,
  allSessionCards: readonly AtomicSessionCard[],
  currentIndex: number,
  chapter: Chapter | null | undefined,
  seed: string,
  targetTier: 1 | 2 | 3 | 4 = 2,
): CanonicalQuestion | undefined {
  const usedIds = new Set<string>();
  const usedPrompts = new Set<string>();

  for (const c of allSessionCards) {
    if (c.question) {
      markQuestionUsed(c.question, usedIds, usedPrompts);
    }
  }
  if (card.question) {
    markQuestionUsed(card.question, usedIds, usedPrompts);
  }

  if (card.directTestQuestion && !isQuestionUsed(card.directTestQuestion, usedIds, usedPrompts)) {
    return card.directTestQuestion;
  }

  if (chapter) {
    const method = card.methodId
      ? chapter.synth.methods.find((m) => m.id === card.methodId)
      : undefined;
    const target: QuestionTarget = {
      notionId: method?.notionId || card.notionId,
      method,
    };
    const rng = createRng(hashStr(`${seed}:${currentIndex}`));
    const fresh = pickQuestionForChapter(
      chapter,
      targetTier,
      rng,
      new Set(usedIds),
      true,
      target,
      new Set(usedPrompts),
    );
    if (fresh) return attachProgressiveHints(fresh, chapter, method, targetTier >= 3);

    const fallback = pickFallbackDirectQuestion(chapter, card.question);
    if (fallback) return attachProgressiveHints(fallback, chapter, method, targetTier >= 3);
  }

  return (
    card.directTestQuestion ??
    card.question ??
    chapter?.questions.find((q) => q.tier >= targetTier) ??
    chapter?.questions.find((q) => q.tier >= 2) ??
    chapter?.questions[0]
  );
}

/**
 * Builds immediate guided support cards (`worked_example`, plus `fading` when available)
 * when a student in `studyPace === 'fast'` fails a direct positioning test (F27 fallback).
 */
export function buildGuidedFallbackCardsForCard(
  failedCard: AtomicSessionCard,
  index: ContentIndex,
  excludeCardIds: ReadonlySet<string>,
): AtomicSessionCard[] {
  const ch = index.getChapter(failedCard.chapterId);
  if (!ch) return [];
  const method = failedCard.methodId
    ? ch.synth.methods.find((m) => m.id === failedCard.methodId)
    : ch.synth.methods.find((m) => m.notionId === failedCard.notionId) ?? ch.synth.methods[0];
  const subName = SUBJECT_NAMES[ch.subjectId];
  const chTitle = plainTitle(ch.title);

  const makeUniqueId = (prefix: string) => {
    let n = 0;
    let id = `${prefix}_${ch.id}_fb_${n}`;
    while (excludeCardIds.has(id)) {
      n += 1;
      id = `${prefix}_${ch.id}_fb_${n}`;
    }
    return id;
  };

  const out: AtomicSessionCard[] = [
    {
      id: makeUniqueId('worked'),
      phase: 'worked_example',
      subjectId: ch.subjectId,
      subjectName: subName,
      chapterId: ch.id,
      chapterTitle: chTitle,
      notionId: failedCard.notionId || ch.defaultNotion,
      methodId: method?.id,
      estimatedSec: 60,
      reasonTag: 'Soutien guidé · Méthode',
      workedExample: buildWorkedExamplePayload(ch, method),
    },
  ];

  const fadingCard = findFadingCard(ch, index.getFadingCards(), method, false);
  if (fadingCard) {
    out.push({
      id: makeUniqueId('fading'),
      phase: 'fading',
      subjectId: ch.subjectId,
      subjectName: subName,
      chapterId: ch.id,
      chapterTitle: chTitle,
      notionId: fadingCard.notionId || failedCard.notionId || ch.defaultNotion,
      methodId: fadingCard.methodId || method?.id,
      estimatedSec: 75,
      reasonTag: 'Soutien guidé · Étape',
      fadingCard,
    });
  }

  return out;
}

function buildWorkedExamplePayload(ch: Chapter, method?: MethodItem): WorkedExamplePayload {
  const m = method ?? ch.synth.methods[0];
  const ex = resolveWorkedExampleForMethod(ch, m);
  const pitfall = ch.pitfalls[0];

  let fig: SvgAstNode | undefined;
  if (ex && ex.lessonIndex >= 0 && ch.lesson[ex.lessonIndex]?.fig) {
    fig = ch.lesson[ex.lessonIndex]!.fig;
  } else if (!method || ch.synth.methods.length <= 1) {
    fig = ch.synth.fig;
  }

  return {
    title: plainTitle(m?.ifAsked || ch.title),
    ifAsked: m?.ifAsked || `Méthode clé — ${plainTitle(ch.title)}`,
    methodSteps:
      m?.method ||
      ch.synth.rules[0]?.body ||
      ch.keys[0] ||
      'Repère les données utiles, applique la propriété du cours étape par étape puis vérifie ton résultat.',
    exampleHtml:
      ex?.html ||
      ch.synth.rules[0]?.body ||
      `<p><strong>Application :</strong> ${ch.keys[0] || plainTitle(ch.title)}</p>`,
    trap:
      m?.trap ||
      pitfall?.html ||
      'Prends 10 secondes pour relire la question et vérifier les unités ou les signes.',
    fig,
    inlineFigs: ex?.inlineFigs,
  };
}

function findFadingCard(
  ch: Chapter,
  fadingBank: FadingCard[],
  method?: MethodItem,
  strictMethodScope = false,
): FadingCard | undefined {
  if (method) {
    const byMethod = fadingBank.find((f) => f.chapterId === ch.id && f.methodId === method.id);
    if (byMethod) return byMethod;
    if (method.notionId) {
      const byNotion = fadingBank.find((f) => f.chapterId === ch.id && f.notionId === method.notionId);
      if (byNotion) return byNotion;
    }
    if (strictMethodScope) return undefined;
  }
  return fadingBank.find((f) => f.chapterId === ch.id);
}

function findPaperPencilCard(
  ch: Chapter,
  ppBank: PaperPencilCard[],
  method?: MethodItem,
  strictMethodScope = false,
): PaperPencilCard | undefined {
  if (method) {
    const byMethod = ppBank.find((p) => p.chapterId === ch.id && p.methodId === method.id);
    if (byMethod) return byMethod;
    if (method.notionId) {
      const byNotion = ppBank.find((p) => p.chapterId === ch.id && p.notionId === method.notionId);
      if (byNotion) return byNotion;
    }
    if (strictMethodScope) return undefined;
  }
  return ppBank.find((p) => p.chapterId === ch.id);
}

function formatExpectedAnswerForNotebook(q: CanonicalQuestion): string {
  if (q.type === 'qcm' && Array.isArray(q.opts)) {
    const idx = Number(q.answer);
    if (Number.isInteger(idx) && idx >= 0 && idx < q.opts.length) {
      return q.opts[idx]!;
    }
  }
  if (q.type === 'multi' && Array.isArray(q.opts) && Array.isArray(q.answer)) {
    const labels = q.answer
      .map((i) => q.opts![Number(i)])
      .filter((s): s is string => typeof s === 'string' && s.length > 0);
    if (labels.length > 0) return labels.join(' ; ');
  }
  if (q.type === 'tf') {
    const isTrue =
      q.answer === true || q.answer === 0 || String(q.answer).trim().toLowerCase() === 'true';
    return isTrue ? 'Vrai' : 'Faux';
  }
  if (q.type === 'num') {
    const val = String(q.answer ?? '').trim();
    return q.unit ? `${val} ${q.unit}` : val;
  }
  if (q.type === 'text') {
    if (Array.isArray(q.answer)) {
      return String(q.answer[0] ?? '').trim();
    }
    return String(q.answer ?? '').trim();
  }
  if (q.type === 'order' && Array.isArray(q.items)) {
    return (q.items as string[]).join(' → ');
  }
  if (q.type === 'match' && Array.isArray(q.items)) {
    return (q.items as [string, string][])
      .map((pair) => (Array.isArray(pair) ? `${pair[0]} → ${pair[1]}` : String(pair)))
      .join(' ; ');
  }
  return String(q.answer ?? '').trim();
}

function pickConcretePaperPencilQuestion(
  ch: Chapter,
  method: MethodItem | undefined,
  rng: ReturnType<typeof createRng>,
  usedQuestionIds?: Set<string>,
  usedQuestionPrompts?: Set<string>,
): CanonicalQuestion | null {
  const isUnused = (q: CanonicalQuestion) =>
    !usedQuestionIds || !isQuestionUsed(q, usedQuestionIds, usedQuestionPrompts);
  const openTypes = (q: CanonicalQuestion) => q.type === 'num' || q.type === 'text';

  const pickBest = (candidates: CanonicalQuestion[]): CanonicalQuestion | null => {
    if (candidates.length === 0) return null;
    if (method?.notionId) {
      const byNotion = candidates.filter((q) => q.notionId === method.notionId);
      if (byNotion.length > 0) {
        return byNotion[Math.floor(rng() * byNotion.length)]!;
      }
    }
    if (method) {
      const scored = candidates
        .map((q) => ({ q, score: scoreQuestionForMethod(q, method) }))
        .filter((s) => s.score > 0);
      if (scored.length > 0) {
        const maxScore = Math.max(...scored.map((s) => s.score));
        const best = scored.filter((s) => s.score >= maxScore * 0.7).map((s) => s.q);
        return best[Math.floor(rng() * best.length)]!;
      }
    }
    return candidates[Math.floor(rng() * candidates.length)]!;
  };

  // 1a. Unused open-ended static question (num or text)
  const unusedOpen = ch.questions.filter((q) => isUnused(q) && openTypes(q));
  const pickedOpen = pickBest(unusedOpen);
  if (pickedOpen) {
    if (usedQuestionIds) markQuestionUsed(pickedOpen, usedQuestionIds, usedQuestionPrompts);
    return pickedOpen;
  }

  // 1b. Procedural generator (preferring non-glossary matching specs)
  if (ch.gen.length > 0) {
    const target: QuestionTarget | undefined = method
      ? { notionId: method.notionId, method }
      : undefined;
    const matchingGens = findMatchingGenSpecs(ch, target);
    const nonGloss = ch.gen.filter((s) => s !== 'gloss' && s !== 'gldef');
    const specs = matchingGens.length > 0 ? matchingGens : nonGloss.length > 0 ? nonGloss : ch.gen;
    const usedSet = usedQuestionIds ?? new Set<string>();
    const hasUnusedExactNotion = Boolean(
      method?.notionId && ch.questions.some((q) => isUnused(q) && q.notionId === method.notionId),
    );
    const genQ = tryGenerateFromSpecs(
      specs,
      ch,
      2,
      rng,
      usedSet,
      method?.notionId,
      hasUnusedExactNotion,
      usedQuestionPrompts,
    );
    if (genQ) return genQ;
  }

  // 1c. Any unused static question, then any static question
  const unusedAny = ch.questions.filter(isUnused);
  const pickedAny = pickBest(unusedAny) ?? pickBest(ch.questions);
  if (pickedAny) {
    if (usedQuestionIds) markQuestionUsed(pickedAny, usedQuestionIds, usedQuestionPrompts);
    return pickedAny;
  }

  return null;
}

function makeSyntheticPaperPencil(
  ch: Chapter,
  method?: MethodItem,
  rng?: ReturnType<typeof createRng>,
  usedQuestionIds?: Set<string>,
  usedQuestionPrompts?: Set<string>,
): PaperPencilCard {
  const m = method ?? ch.synth.methods[0];
  const localRng = rng ?? createRng(hashStr(`pp:${ch.id}:${m?.id ?? 'default'}`));
  const trapText =
    m?.trap ||
    ch.pitfalls[0]?.html ||
    'Oublier de justifier ou de conclure par une phrase claire.';
  const methodText =
    m?.method ||
    ch.synth.rules[0]?.body ||
    ch.keys[0] ||
    'Appliquer la propriété du chapitre.';

  let prompt: string;
  let modelSolution: string[];

  const concreteQ = pickConcretePaperPencilQuestion(
    ch,
    m,
    localRng,
    usedQuestionIds,
    usedQuestionPrompts,
  );
  if (concreteQ) {
    const parts: string[] = [];
    if (concreteQ.context) {
      parts.push(concreteQ.context);
    }
    parts.push(concreteQ.prompt);
    if ((concreteQ.type === 'qcm' || concreteQ.type === 'multi') && concreteQ.opts?.length) {
      parts.push(`Propositions : ${concreteQ.opts.join(' · ')}`);
    }
    prompt = `Sur ton cahier, résous en rédigeant toutes les étapes : ${parts.join(' ')}`;
    const expected = formatExpectedAnswerForNotebook(concreteQ);
    modelSolution = [
      `Méthode : ${methodText}`,
      expected
        ? `Réponse attendue : ${expected}`
        : `Résultat : vérifier la cohérence avec la méthode du chapitre.`,
      `Justification : ${concreteQ.explanation || trapText}`,
    ];
  } else {
    const ex = resolveWorkedExampleForMethod(ch, m);
    if (ex) {
      prompt = `Sur ton cahier, refais sans regarder le corrigé l’exercice « ${ex.heading} » en rédigeant toutes les étapes.`;
      modelSolution = [
        `Méthode : ${methodText}`,
        ex.html,
        `Point de vigilance : ${trapText}`,
      ];
    } else if (ch.flashcards.length > 0) {
      const [front, back] = ch.flashcards[0]!;
      prompt = `Sur ton cahier, rédige une réponse complète et justifiée à la question : ${front}`;
      modelSolution = [
        `Méthode : ${methodText}`,
        `Réponse attendue : ${back}`,
        `Point de vigilance : ${trapText}`,
      ];
    } else {
      prompt = `Sur ton cahier, rédige les étapes clés pour « ${m?.ifAsked || plainTitle(ch.title)} » et vérifie chaque condition d’application.`;
      modelSolution = [
        `1. Identifier la situation : ${m?.ifAsked || plainTitle(ch.title)}`,
        `2. Appliquer la méthode : ${methodText}`,
        `3. Vérifier et éviter le piège : ${trapText}`,
      ];
    }
  }

  return {
    id: `pp_auto_${ch.id}${m ? `_${m.id.split(':')[1] ?? 'm'}` : ''}`,
    subjectId: ch.subjectId,
    chapterId: ch.id,
    notionId: m?.notionId || ch.defaultNotion,
    methodId: m?.id || `${ch.id}:m0`,
    title: m?.ifAsked || plainTitle(ch.title),
    tier: 2,
    estimatedMinutes: 3,
    materialsHint: 'Prends ton cahier et ton stylo (2 à 3 min).',
    prompt,
    modelSolution,
    commonTrap: trapText,
    rubric: [
      {
        id: 'r0',
        label: 'J’ai bien repéré les données utiles de l’énoncé',
        checkHint: 'Les informations importantes sont notées clairement au brouillon.',
      },
      {
        id: 'r1',
        label: 'J’ai appliqué les étapes de la méthode dans le bon ordre',
        checkHint: 'Chaque étape découle logiquement de la précédente.',
      },
      {
        id: 'r2',
        label: 'J’ai vérifié mon résultat et évité le piège classique',
        checkHint: trapText,
      },
    ],
  };
}

function isAnnalesChapter(ch: Pick<Chapter, 'id'>): boolean {
  return /^m4_annales_/.test(ch.id);
}

function pickSubjectDiscoveryChapter(
  subChapters: readonly Chapter[],
  db: AppDatabase,
  include5eReview: boolean,
): Chapter | undefined {
  const nonAnnales = subChapters.filter((c) => !isAnnalesChapter(c));
  const pool = nonAnnales.length > 0 ? nonAnnales : subChapters;
  if (pool.length === 0) return undefined;

  const statusMap = db.settings?.chapterStatus ?? {};
  const hasAnyActiveStatus = Object.values(statusMap).some(
    (st) => st === 'current' || st === 'done',
  );

  if (hasAnyActiveStatus) {
    const currentCh = pool.filter((c) => statusMap[c.id] === 'current');
    if (currentCh.length > 0) {
      return currentCh.find((c) => !db.notions?.[c.defaultNotion]?.seen) ?? currentCh[0];
    }
    const doneCh = pool.filter((c) => statusMap[c.id] === 'done');
    if (doneCh.length > 0) {
      return doneCh.find((c) => !db.notions?.[c.defaultNotion]?.seen) ?? doneCh[0];
    }
    // If all chapters in this subject are explicitly marked 'upcoming', skip if possible
    const unmarked = pool.filter((c) => !statusMap[c.id] && !isBridge5eChapter(c));
    if (unmarked.length === 0) return undefined;
  }

  if (include5eReview) {
    return pool.find((c) => !db.notions?.[c.defaultNotion]?.seen) ?? pool[0];
  }
  const non5e = pool.filter((c) => !isBridge5eChapter(c));
  const bridge5e = pool.filter(isBridge5eChapter);
  return (
    non5e.find((c) => !db.notions?.[c.defaultNotion]?.seen) ??
    bridge5e.find((c) => !db.notions?.[c.defaultNotion]?.seen) ??
    non5e[0] ??
    bridge5e[0]
  );
}

/**
 * Selects prioritized chapters for a daily session, honoring:
 * 1. Explicit scopeChapterId (from Blocker or Explorer)
 * 2. Upcoming exams' EXACT `exam.chapterIds`
 * 3. Chapters marked `'current'` (En cours au collège)
 * 4. Due FSRS reviews (capped by `settings.dailyReviewCap`)
 * 5. Balanced 4e discovery across distinct subjects (honoring `'done'` / `'current'` over `'upcoming'`)
 */
function selectTargetChapters(
  db: AppDatabase,
  index: ContentIndex,
  todayIso: string,
  opts: BuildSessionOptions,
): { primary: Chapter[]; secondary: Chapter[]; activeExamId?: string } {
  const allChapters = index.getChapters({ level: '4e' });
  const include5eReview = Boolean(opts.include5eReview);
  const statusMap = db.settings?.chapterStatus ?? {};

  if (opts.scopeChapterId) {
    const ch = index.getChapter(opts.scopeChapterId);
    if (ch) {
      return { primary: [ch], secondary: [] };
    }
  }

  const primary: Chapter[] = [];
  const seenChIds = new Set<string>();
  let activeExamId: string | undefined;

  // 1. Upcoming exams (exact chapterIds!)
  const upcomingExams: ExamPlan[] = [];
  for (const ex of Object.values(db.exams ?? {})) {
    if (!ex || ex.archived) continue;
    if (typeof ex.examDate !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(ex.examDate)) continue;
    const days = diffDaysIso(todayIso, ex.examDate);
    if (days >= 0 && days <= 21) {
      upcomingExams.push(ex);
    }
  }
  upcomingExams.sort((a, b) => diffDaysIso(todayIso, a.examDate) - diffDaysIso(todayIso, b.examDate));

  const targetExam = opts.examId
    ? upcomingExams.find((e) => e.id === opts.examId)
    : upcomingExams[0];

  if (targetExam) {
    activeExamId = targetExam.id;
    const examChapterIds = Array.isArray(targetExam.chapterIds) ? targetExam.chapterIds : [];
    for (const chId of examChapterIds) {
      const ch = index.getChapter(chId);
      if (ch && !seenChIds.has(ch.id)) {
        primary.push(ch);
        seenChIds.add(ch.id);
      }
    }
  }

  // 2. Chapters currently being studied in class ('current')
  for (const ch of allChapters) {
    if (statusMap[ch.id] === 'current' && !seenChIds.has(ch.id) && !isAnnalesChapter(ch)) {
      primary.push(ch);
      seenChIds.add(ch.id);
      if (primary.length >= 3) break;
    }
  }

  // 3. Due FSRS items (capped by dailyReviewCap)
  const priorityPrefixes = new Set(primary.map((c) => c.id));
  const dueFsrs = selectDueItems(
    db.fsrs ?? {},
    todayIso,
    (db.settings?.dailyReviewCap ?? 8) || 8,
    priorityPrefixes,
  );
  for (const item of dueFsrs) {
    const chId = item.id.includes(':') ? item.id.split(':')[0]! : index.getNotion(item.id)?.chapterId;
    if (chId && !seenChIds.has(chId) && statusMap[chId] !== 'upcoming') {
      const ch = index.getChapter(chId);
      if (ch && !isAnnalesChapter(ch)) {
        primary.push(ch);
        seenChIds.add(ch.id);
      }
    }
    if (primary.length >= 4) break;
  }

  // 4. Fill with diverse subjects so we ALWAYS interleave >= 2-3 subjects across the 4e curriculum
  const preferredSubjectOrder: SubjectId[] = ['maths', 'fr', 'phys', 'en', 'hg', 'svt', 'es', 'tech'];
  const usedSubjects = new Set(primary.map((c) => c.subjectId));
  const secondary: Chapter[] = [];

  for (const sid of preferredSubjectOrder) {
    const subChapters = allChapters.filter((c) => c.subjectId === sid && !seenChIds.has(c.id));
    if (subChapters.length === 0) continue;
    const best = pickSubjectDiscoveryChapter(subChapters, db, include5eReview);
    if (!best) continue;
    if (primary.length === 0) {
      primary.push(best);
      seenChIds.add(best.id);
      usedSubjects.add(sid);
    } else if (!usedSubjects.has(sid)) {
      secondary.push(best);
      seenChIds.add(best.id);
      usedSubjects.add(sid);
    }
    if (primary.length + secondary.length >= 6) break;
  }

  // Guarantee non-empty fallback (if every chapter was marked upcoming, fall back gracefully)
  if (primary.length === 0 && allChapters.length > 0) {
    const non5eNonAnnales = allChapters.filter((c) => !isBridge5eChapter(c) && !isAnnalesChapter(c));
    const fallback = non5eNonAnnales[0] ?? allChapters[0];
    if (fallback) primary.push(fallback);
  }
  return { primary, secondary, activeExamId };
}

/**
 * Builds the 1-tap Daily Launchpad Session (~12 min · 8–10 atomic cards).
 * Enforces every hard pedagogical invariant:
 * - Interleaves >= 2 distinct subjects (unless scoped to 1 chapter/method)
 * - Guided cycle (`amorce -> worked_example -> fading -> autonomy/paper_pencil`) on unseen notions
 * - NEVER schedules `flashcard_recall` on an unseen notion
 * - Respects `hasNotebook`: includes a 3-point `paper_pencil` card when true, ZERO when false
 * - Exact `exam.chapterIds` prioritized first
 */
export function buildDailySession(
  db: AppDatabase,
  index: ContentIndex,
  opts: BuildSessionOptions = {},
): BuiltSession {
  const today = opts.todayIso ?? isoToday();
  const hasNotebook = opts.hasNotebook ?? db.settings?.hasNotebook ?? true;
  const studyPace: StudyPace = opts.studyPace ?? db.settings?.studyPace ?? 'standard';
  const requestedMode = opts.mode;
  const sessionCount = Array.isArray(db.sessions) ? db.sessions.length : 0;
  const rng = createRng(hashStr(opts.seed ?? `cap4e:${today}:${sessionCount}`));
  const fadingBank = index.getFadingCards();
  const ppBank = index.getPaperPencilCards();

  const usedCardIds = new Set<string>(opts.excludeCardIds ?? []);
  const usedQuestionIds = new Set<string>(opts.excludeQuestionIds ?? []);
  const usedQuestionPrompts = new Set<string>();

  const { primary, secondary, activeExamId } = selectTargetChapters(db, index, today, opts);
  const targetCards: AtomicSessionCard[] = [];
  const cardSeq = { n: 0 };

  const makeCardId = (prefix: string, chId: string) => {
    let cid = `${prefix}_${chId}_${cardSeq.n}`;
    while (usedCardIds.has(cid)) {
      cardSeq.n += 1;
      cid = `${prefix}_${chId}_${cardSeq.n}`;
    }
    usedCardIds.add(cid);
    cardSeq.n += 1;
    return cid;
  };

  /**
   * Mode Défi transversal (F28): 6–8 cross-chapter, multi-subject Tier 3–4 challenge cards
   * equipped with 2-level progressive hints and `isChallenge: true`.
   */
  const buildChallengeCards = (): AtomicSessionCard[] => {
    const all4e = index.getChapters({ level: '4e' });
    const pure4e = all4e.filter((c) => !isBridge5eChapter(c));
    const subjectOrder: SubjectId[] = ['maths', 'phys', 'fr', 'svt', 'hg', 'en', 'es', 'tech'];
    const out: AtomicSessionCard[] = [];
    const usedChapters = new Set<string>();
    const wanted = 8;

    const pickChallengeQuestionForChapter = (ch: Chapter, preferTier4: boolean): CanonicalQuestion | null => {
      const unusedT34 = ch.questions.filter(
        (q) => q.tier >= 3 && !isQuestionUsed(q, usedQuestionIds, usedQuestionPrompts),
      );
      const withHints = unusedT34.filter((q) => (q.hints?.length ?? 0) >= 2);
      const pool = withHints.length > 0 ? withHints : unusedT34;
      if (pool.length > 0) {
        const preferred = preferTier4
          ? pool.filter((q) => q.tier === 4)
          : pool.filter((q) => q.tier === 3);
        const bucket = preferred.length > 0 ? preferred : pool;
        const chosen = bucket[Math.floor(rng() * bucket.length)]!;
        markQuestionUsed(chosen, usedQuestionIds, usedQuestionPrompts);
        const method =
          ch.synth.methods.find((m) => m.notionId === chosen.notionId) ?? ch.synth.methods[0];
        return attachProgressiveHints(chosen, ch, method, true);
      }

      // Procedural Tier 3-4 fallback
      const targetTier: 3 | 4 = preferTier4 ? 4 : 3;
      const nonGloss = ch.gen.filter((s) => s !== 'gloss' && s !== 'gldef');
      const specs = nonGloss.length > 0 ? nonGloss : ch.gen;
      const genQ = tryGenerateFromSpecs(
        specs,
        ch,
        targetTier,
        rng,
        usedQuestionIds,
        undefined,
        false,
        usedQuestionPrompts,
      );
      if (genQ) {
        const method =
          ch.synth.methods.find((m) => m.notionId === genQ.notionId) ?? ch.synth.methods[0];
        return attachProgressiveHints(genQ, ch, method, true);
      }

      const fallbackQ = pickQuestionForChapter(
        ch,
        targetTier,
        rng,
        usedQuestionIds,
        false,
        undefined,
        usedQuestionPrompts,
      );
      if (fallbackQ) {
        const method =
          ch.synth.methods.find((m) => m.notionId === fallbackQ.notionId) ?? ch.synth.methods[0];
        return attachProgressiveHints({ ...fallbackQ, tier: Math.max(3, fallbackQ.tier) as 3 | 4 }, ch, method, true);
      }
      return null;
    };

    // Pass 1: One Tier 3-4 challenge card per distinct subject (transversal coverage!)
    for (let pass = 0; pass < 2 && out.length < wanted; pass += 1) {
      for (const sid of subjectOrder) {
        if (out.length >= wanted) break;
        const candidates = pure4e.filter((c) => {
          if (c.subjectId !== sid) return false;
          if (pass === 0 && usedChapters.has(c.id)) return false;
          return (
            c.questions.some(
              (q) => q.tier >= 3 && !isQuestionUsed(q, usedQuestionIds, usedQuestionPrompts),
            ) || c.gen.length > 0
          );
        });
        if (candidates.length === 0) continue;
        // Prefer chapters with static Tier 3-4 hinted questions
        const rich = candidates.filter((c) =>
          c.questions.some(
            (q) => q.tier >= 3 && !isQuestionUsed(q, usedQuestionIds, usedQuestionPrompts),
          ),
        );
        const chPool = rich.length > 0 ? rich : candidates;
        const ch = chPool[Math.floor(rng() * chPool.length)]!;
        const q = pickChallengeQuestionForChapter(ch, out.length % 2 === 1);
        if (!q) continue;
        usedChapters.add(ch.id);
        const method =
          ch.synth.methods.find((m) => m.notionId === q.notionId) ?? ch.synth.methods[0];
        out.push({
          id: makeCardId('defi', ch.id),
          phase: 'autonomy',
          subjectId: ch.subjectId,
          subjectName: SUBJECT_NAMES[ch.subjectId],
          chapterId: ch.id,
          chapterTitle: plainTitle(ch.title),
          notionId: q.notionId || ch.defaultNotion,
          methodId: method?.id,
          estimatedSec: 85,
          reasonTag: 'Mode Défi · Transversal',
          isChallenge: true,
          question: q,
        });
      }
    }

    return out;
  };

  const addChapterSequence = (
    ch: Chapter,
    budget: number,
    allowPaperPencil: boolean,
    reasonTag?: string,
    seqOpts?: { preferAutonomyOverFading?: boolean; strictMethodScope?: boolean },
  ): AtomicSessionCard[] => {
    const out: AtomicSessionCard[] = [];
    const subName = SUBJECT_NAMES[ch.subjectId];
    const chTitle = plainTitle(ch.title);
    const matchedScopedMethod = opts.scopeMethodId
      ? ch.synth.methods.find((m) => m.id === opts.scopeMethodId)
      : undefined;
    const method = matchedScopedMethod ?? ch.synth.methods[0];
    const strictMethodScope = Boolean(seqOpts?.strictMethodScope && matchedScopedMethod);
    const qTarget: QuestionTarget | undefined = strictMethodScope
      ? { notionId: method?.notionId, method }
      : method?.notionId
        ? { notionId: method.notionId, method }
        : undefined;
    const notionId = method?.notionId || ch.defaultNotion;
    const notionProg = db.notions?.[notionId];
    const initialPhase = getInitialPhase(notionProg, studyPace);
    const tier = resolveTargetTier(notionProg, studyPace, 2);

    if (initialPhase === 'amorce') {
      // 1. Amorce (problem-first)
      const amorceQ = pickQuestionForChapter(
        ch,
        1,
        rng,
        usedQuestionIds,
        false,
        qTarget,
        usedQuestionPrompts,
      );
      if (amorceQ && out.length < budget) {
        out.push({
          id: makeCardId('amorce', ch.id),
          phase: 'amorce',
          subjectId: ch.subjectId,
          subjectName: subName,
          chapterId: ch.id,
          chapterTitle: chTitle,
          notionId: amorceQ.notionId || notionId,
          methodId: method?.id,
          estimatedSec: 60,
          reasonTag: reasonTag ?? 'Découverte active',
          question: attachProgressiveHints(amorceQ, ch, method),
        });
      }

      // 2. Worked Example (short 1-screen method + example, NEVER a wall of text)
      if (out.length < budget) {
        out.push({
          id: makeCardId('worked', ch.id),
          phase: 'worked_example',
          subjectId: ch.subjectId,
          subjectName: subName,
          chapterId: ch.id,
          chapterTitle: chTitle,
          notionId,
          methodId: method?.id,
          estimatedSec: 60,
          reasonTag: reasonTag ?? 'Méthode clé',
          workedExample: buildWorkedExamplePayload(ch, method),
        });
      }

      if (seqOpts?.preferAutonomyOverFading) {
        // Prefer autonomy when earlier blocks lacked one, but fall back to fading if autoQ is unavailable
        const autoQ =
          out.length < budget
            ? pickQuestionForChapter(
                ch,
                tier,
                rng,
                usedQuestionIds,
                true,
                qTarget,
                usedQuestionPrompts,
              )
            : null;
        if (autoQ && out.length < budget) {
          out.push({
            id: makeCardId('auto', ch.id),
            phase: 'autonomy',
            subjectId: ch.subjectId,
            subjectName: subName,
            chapterId: ch.id,
            chapterTitle: chTitle,
            notionId: autoQ.notionId || notionId,
            methodId: method?.id,
            estimatedSec: 75,
            reasonTag: reasonTag ?? 'Mise en autonomie',
            question: attachProgressiveHints(autoQ, ch, method),
          });
        } else if (out.length < budget) {
          const fadingCard = findFadingCard(ch, fadingBank, method, strictMethodScope);
          if (fadingCard) {
            out.push({
              id: makeCardId('fading', ch.id),
              phase: 'fading',
              subjectId: ch.subjectId,
              subjectName: subName,
              chapterId: ch.id,
              chapterTitle: chTitle,
              notionId: fadingCard.notionId || notionId,
              methodId: fadingCard.methodId || method?.id,
              estimatedSec: 75,
              reasonTag: 'Étape guidée',
              fadingCard,
            });
          }
        }
      } else {
        // 3. Fading (guided fill-in-the-step before full autonomy)
        const fadingCard = findFadingCard(ch, fadingBank, method, strictMethodScope);
        if (fadingCard && out.length < budget) {
          out.push({
            id: makeCardId('fading', ch.id),
            phase: 'fading',
            subjectId: ch.subjectId,
            subjectName: subName,
            chapterId: ch.id,
            chapterTitle: chTitle,
            notionId: fadingCard.notionId || notionId,
            methodId: fadingCard.methodId || method?.id,
            estimatedSec: 75,
            reasonTag: 'Étape guidée',
            fadingCard,
          });
        }

        // 4. Autonomy exercise (triggers Confidence Calibration!)
        if (out.length < budget) {
          const autoQ = pickQuestionForChapter(
            ch,
            tier,
            rng,
            usedQuestionIds,
            true,
            qTarget,
            usedQuestionPrompts,
          );
          if (autoQ) {
            out.push({
              id: makeCardId('auto', ch.id),
              phase: 'autonomy',
              subjectId: ch.subjectId,
              subjectName: subName,
              chapterId: ch.id,
              chapterTitle: chTitle,
              notionId: autoQ.notionId || notionId,
              methodId: method?.id,
              estimatedSec: 75,
              reasonTag: reasonTag ?? 'Mise en autonomie',
              question: attachProgressiveHints(autoQ, ch, method),
            });
          }
        }
      }
    } else {
      const isFastPositioning = studyPace === 'fast' && (!notionProg || !notionProg.seen);
      const firstTier: 1 | 2 | 3 | 4 = isFastPositioning ? 2 : tier;
      const followUpTier: 1 | 2 | 3 | 4 =
        studyPace === 'fast'
          ? (Math.min(4, Math.max(3, tier)) as 1 | 2 | 3 | 4)
          : tier;

      // Direct Autonomy (either positioning test in fast pace, or consolidation on already-seen notion)
      if (out.length < budget) {
        const autoQ1 = pickQuestionForChapter(
          ch,
          firstTier,
          rng,
          usedQuestionIds,
          true,
          qTarget,
          usedQuestionPrompts,
        );
        if (autoQ1) {
          out.push({
            id: makeCardId(isFastPositioning ? 'pos' : 'auto', ch.id),
            phase: 'autonomy',
            subjectId: ch.subjectId,
            subjectName: subName,
            chapterId: ch.id,
            chapterTitle: chTitle,
            notionId: autoQ1.notionId || notionId,
            methodId: method?.id,
            estimatedSec: 75,
            reasonTag: isFastPositioning
              ? 'Test de positionnement · Rythme rapide'
              : (reasonTag ?? 'Consolidation FSRS'),
            isPositioningTest: isFastPositioning || undefined,
            question: attachProgressiveHints(autoQ1, ch, method),
          });
        }
      }

      // Flashcard recall ONLY when notionProg?.seen is strictly true (HARD INVARIANT: never on unseen!)
      if (ch.flashcards.length > 0 && notionProg?.seen && out.length < budget) {
        const [front, back] = ch.flashcards[Math.floor(rng() * ch.flashcards.length)]!;
        out.push({
          id: makeCardId('flash', ch.id),
          phase: 'flashcard_recall',
          subjectId: ch.subjectId,
          subjectName: subName,
          chapterId: ch.id,
          chapterTitle: chTitle,
          notionId,
          methodId: method?.id,
          estimatedSec: 45,
          reasonTag: 'Rappel espacé',
          flashcard: { front, back },
        });
      }

      if (out.length < budget) {
        const autoQ2 = pickQuestionForChapter(
          ch,
          followUpTier,
          rng,
          usedQuestionIds,
          false,
          qTarget,
          usedQuestionPrompts,
        );
        if (autoQ2) {
          out.push({
            id: makeCardId('auto', ch.id),
            phase: 'autonomy',
            subjectId: ch.subjectId,
            subjectName: subName,
            chapterId: ch.id,
            chapterTitle: chTitle,
            notionId: autoQ2.notionId || notionId,
            methodId: method?.id,
            estimatedSec: 75,
            reasonTag:
              studyPace === 'fast' && followUpTier >= 3
                ? `Défi · Niveau ${followUpTier}`
                : (reasonTag ?? 'Entraînement'),
            question: attachProgressiveHints(autoQ2, ch, method, followUpTier >= 3),
          });
        }
      }

      // In fast mode, if budget still has room (e.g. scoped chapter practice), push a Tier 3-4 challenge step
      if (studyPace === 'fast' && out.length < budget) {
        const challengeTier: 3 | 4 = followUpTier >= 4 ? 4 : 3;
        const autoQ3 = pickQuestionForChapter(
          ch,
          challengeTier,
          rng,
          usedQuestionIds,
          true,
          qTarget,
          usedQuestionPrompts,
        );
        if (autoQ3) {
          out.push({
            id: makeCardId('auto', ch.id),
            phase: 'autonomy',
            subjectId: ch.subjectId,
            subjectName: subName,
            chapterId: ch.id,
            chapterTitle: chTitle,
            notionId: autoQ3.notionId || notionId,
            methodId: method?.id,
            estimatedSec: 80,
            reasonTag: `Défi · Niveau ${Math.max(3, autoQ3.tier)}`,
            question: attachProgressiveHints(autoQ3, ch, method, true),
          });
        }
      }
    }

    // Optional Paper-Pencil companion card ONLY when hasNotebook === true
    if (allowPaperPencil && hasNotebook && out.length < budget) {
      const pp =
        findPaperPencilCard(ch, ppBank, method, strictMethodScope) ??
        makeSyntheticPaperPencil(ch, method, rng, usedQuestionIds, usedQuestionPrompts);
      out.push({
        id: makeCardId('paper', ch.id),
        phase: 'paper_pencil',
        subjectId: ch.subjectId,
        subjectName: subName,
        chapterId: ch.id,
        chapterTitle: chTitle,
        notionId: pp.notionId || notionId,
        methodId: pp.methodId || method?.id,
        estimatedSec: 90,
        reasonTag: 'Sur ton cahier',
        paperPencilCard: pp,
      });
    }

    return out;
  };

  const makePaperPencilCardForChapter = (ch: Chapter, method?: MethodItem): AtomicSessionCard => {
    const pp =
      findPaperPencilCard(ch, ppBank, method, false) ??
      makeSyntheticPaperPencil(ch, method, rng, usedQuestionIds, usedQuestionPrompts);
    return {
      id: makeCardId('paper', ch.id),
      phase: 'paper_pencil',
      subjectId: ch.subjectId,
      subjectName: SUBJECT_NAMES[ch.subjectId],
      chapterId: ch.id,
      chapterTitle: plainTitle(ch.title),
      notionId: pp.notionId || ch.defaultNotion,
      methodId: pp.methodId || method?.id,
      estimatedSec: 90,
      reasonTag: 'Sur ton cahier',
      paperPencilCard: pp,
    };
  };

  /**
   * Notion-scoped remediation (post-DST "Réviser mes erreurs"): 4–6 autonomy cards
   * round-robin across the targeted notions (max 6 notions), exact-notion static
   * questions first, then procedural variants. Unknown notion ids are ignored.
   */
  const buildNotionRemediationCards = (notionIds: readonly string[]): AtomicSessionCard[] => {
    const targets: { notionId: string; ch: Chapter }[] = [];
    const seenNotions = new Set<string>();
    for (const raw of notionIds) {
      const id = typeof raw === 'string' ? raw.trim() : '';
      if (!id || seenNotions.has(id)) continue;
      seenNotions.add(id);
      const node = index.getNotion(id);
      const ch =
        (node ? index.getChapter(node.chapterId) : null) ??
        index.getChapters({ level: '4e' }).find((c) => c.notions.includes(id)) ??
        null;
      if (ch) targets.push({ notionId: id, ch });
      if (targets.length >= 6) break;
    }
    if (targets.length === 0) return [];

    const wanted = Math.min(6, Math.max(4, targets.length * 2));
    const out: AtomicSessionCard[] = [];
    for (let round = 0; round < 4 && out.length < wanted; round += 1) {
      let added = 0;
      for (const { notionId, ch } of targets) {
        if (out.length >= wanted) break;
        const tier = db.notions?.[notionId]?.currentTier ?? 1;
        const q = pickQuestionForChapter(
          ch,
          tier,
          rng,
          usedQuestionIds,
          round % 2 === 1,
          { notionId },
          usedQuestionPrompts,
        );
        if (!q) continue;
        const method = ch.synth.methods.find((m) => m.notionId === notionId);
        out.push({
          id: makeCardId('remed', ch.id),
          phase: 'autonomy',
          subjectId: ch.subjectId,
          subjectName: SUBJECT_NAMES[ch.subjectId],
          chapterId: ch.id,
          chapterTitle: plainTitle(ch.title),
          notionId: q.notionId || notionId,
          methodId: method?.id,
          estimatedSec: 75,
          reasonTag: 'Réviser mes erreurs',
          question: attachProgressiveHints(q, ch, method),
        });
        added += 1;
      }
      if (added === 0) break;
    }
    return out;
  };

  const remediationCards =
    Array.isArray(opts.scopeNotionIds) && opts.scopeNotionIds.length > 0
      ? buildNotionRemediationCards(opts.scopeNotionIds)
      : [];

  const makeRevisionSheetCard = (
    ch: Chapter,
    act: 1 | 2 | 3,
    actLabel: string,
    reasonTag = 'Rappel · Fiche de révision',
  ): AtomicSessionCard => {
    const primaryMethod = ch.synth.methods[0];
    const rules = Array.isArray(ch.synth?.rules) ? ch.synth.rules.slice(0, 3) : [];
    const trap = primaryMethod?.trap || ch.pitfalls?.[0]?.html || '';
    return {
      id: makeCardId('rev', ch.id),
      phase: 'revision_sheet',
      subjectId: ch.subjectId,
      subjectName: SUBJECT_NAMES[ch.subjectId],
      chapterId: ch.id,
      chapterTitle: plainTitle(ch.title),
      notionId: primaryMethod?.notionId || ch.defaultNotion,
      methodId: primaryMethod?.id,
      estimatedSec: 55,
      reasonTag,
      act,
      actLabel,
      revisionSheet: {
        title: plainTitle(ch.title),
        theme: ch.theme,
        fig: ch.synth?.fig,
        rules,
        ...(primaryMethod
          ? {
              keyMethod: {
                ifAsked: primaryMethod.ifAsked,
                method: primaryMethod.method,
                trap: primaryMethod.trap,
              },
            }
          : {}),
        ...(trap ? { trap } : {}),
      },
    };
  };

  const tagAct = (
    cards: AtomicSessionCard[],
    act: 1 | 2 | 3,
    actLabel: string,
  ): AtomicSessionCard[] =>
    cards.map((c) => ({
      ...c,
      act,
      actLabel,
    }));

  const pickAct1WarmupCard = (
    ch: Chapter,
    reasonTag: string,
  ): AtomicSessionCard | null => {
    if (ch.gen.length === 0 && ch.questions.length <= 2) {
      return null;
    }
    const method = ch.synth.methods[0];
    const notionId = method?.notionId || ch.defaultNotion;
    const progress = db.notions?.[notionId];
    // Prefer mental math / non-calculator automatismes in Act 1
    let chosen: CanonicalQuestion | null = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const cand = pickQuestionForChapter(
        ch,
        1,
        rng,
        usedQuestionIds,
        attempt > 0,
        undefined,
        usedQuestionPrompts,
      );
      if (!cand) break;
      chosen = cand;
      const pol = resolveCalculatorPolicy(cand);
      if (pol.mode !== 'allowed') break;
    }
    if (!chosen) return null;
    const phase = getInitialPhase(progress, studyPace) === 'autonomy' ? 'autonomy' : 'amorce';
    return {
      id: makeCardId('warm', ch.id),
      phase,
      subjectId: ch.subjectId,
      subjectName: SUBJECT_NAMES[ch.subjectId],
      chapterId: ch.id,
      chapterTitle: plainTitle(ch.title),
      notionId: chosen.notionId || notionId,
      methodId: method?.id,
      estimatedSec: 60,
      reasonTag,
      act: 1,
      actLabel: 'Échauffement',
      question: attachProgressiveHints(chosen, ch, method, false),
    };
  };

  const pickAct3TransferCard = (
    ch: Chapter,
    reasonTag: string,
  ): AtomicSessionCard | null => {
    const method = ch.synth.methods[0];
    const q = pickQuestionForChapter(
      ch,
      3,
      rng,
      usedQuestionIds,
      true,
      undefined,
      usedQuestionPrompts,
    );
    if (!q) return null;
    const hinted = attachProgressiveHints(q, ch, method, true);
    const withDrafting: CanonicalQuestion = {
      ...hinted,
      tier: Math.max(3, hinted.tier) as 3 | 4,
      draftingSteps: resolveDraftingSteps(hinted, ch),
    };
    return {
      id: makeCardId('xfer', ch.id),
      phase: 'autonomy',
      subjectId: ch.subjectId,
      subjectName: SUBJECT_NAMES[ch.subjectId],
      chapterId: ch.id,
      chapterTitle: plainTitle(ch.title),
      notionId: q.notionId || ch.defaultNotion,
      methodId: method?.id,
      estimatedSec: 95,
      reasonTag,
      act: 3,
      actLabel: 'Transfert & Défi',
      isChallenge: true,
      question: withDrafting,
    };
  };

  // Assemble structured 3-Act daily session (default 25 min · 15/25/35 min configurable)
  // or compact 5–8 card focused sessions for scoped chapter / remediation / challenge
  const isScoped = Boolean(opts.scopeChapterId && index.getChapter(opts.scopeChapterId));
  let resolvedMode: 'daily' | 'remediation' | 'challenge' = requestedMode ?? 'daily';
  const durationMinutes: SessionDurationMinutes =
    opts.durationMinutes ?? db.settings?.sessionDurationMinutes ?? 25;

  const durationPlan =
    durationMinutes === 15
      ? { totalCap: 12, act1: 3, act2PerBlock: 2, revCards: 2, act3: 2 }
      : durationMinutes === 35
        ? { totalCap: 24, act1: 4, act2PerBlock: 4, revCards: 3, act3: 4 }
        : { totalCap: 18, act1: 3, act2PerBlock: 3, revCards: 3, act3: 3 };

  const hardCap =
    requestedMode === 'challenge' || remediationCards.length > 0 || isScoped
      ? 10
      : durationPlan.totalCap;

  if (requestedMode === 'challenge') {
    resolvedMode = 'challenge';
    targetCards.push(...buildChallengeCards());
  } else if (remediationCards.length > 0) {
    resolvedMode = 'remediation';
    targetCards.push(...remediationCards);
  } else if (isScoped && primary[0]) {
    targetCards.push(
      ...addChapterSequence(primary[0], 5, true, 'Déblocage ciblé', {
        strictMethodScope: Boolean(opts.scopeMethodId),
      }),
    );
  } else {
    const chA = primary[0];
    const otherCandidates: Chapter[] = [];
    const seenPick = new Set<string>(chA ? [chA.id] : []);
    for (const c of [...primary.slice(1), ...secondary]) {
      if (!seenPick.has(c.id)) {
        seenPick.add(c.id);
        otherCandidates.push(c);
      }
    }
    const chB =
      otherCandidates.find((c) => c.subjectId !== chA?.subjectId) ?? otherCandidates[0];
    const remainingPrimary = primary
      .slice(1)
      .filter((c) => c.id !== chA?.id && c.id !== chB?.id);
    const remainingCandidates = otherCandidates.filter((c) => c.id !== chB?.id);
    const chC =
      remainingPrimary.find(
        (c) => c.subjectId !== chA?.subjectId && c.subjectId !== chB?.subjectId,
      ) ??
      remainingPrimary[0] ??
      remainingCandidates.find(
        (c) => c.subjectId !== chA?.subjectId && c.subjectId !== chB?.subjectId,
      ) ??
      remainingCandidates[0];
    const chD = remainingCandidates.find(
      (c) => c.id !== chC?.id && c.subjectId !== chC?.subjectId,
    );

    const coreChapters = (
      durationMinutes === 35 ? [chA, chB, chC, chD] : [chA, chB, chC]
    ).filter((c): c is Chapter => Boolean(c));

    // ---- ACTE 1: Échauffement & Automatismes (~4-5 min) ----
    // Card 0 ALWAYS belongs to chA so exam / current chapter priority is immediately honored
    for (let i = 0; i < durationPlan.act1 && coreChapters.length > 0; i += 1) {
      const targetCh = coreChapters[i % coreChapters.length]!;
      const label =
        i === 0 && activeExamId ? 'Priorité contrôle · Échauffement' : 'Acte 1 · Échauffement';
      const warmCard = pickAct1WarmupCard(targetCh, label);
      if (warmCard) targetCards.push(warmCard);
    }

    // ---- ACTE 2: Cœur de séance alternant Fiches de révision + exercices variés (~15 min) ----
    let revInserted = 0;
    coreChapters.forEach((ch, idx) => {
      if (revInserted < durationPlan.revCards) {
        targetCards.push(
          makeRevisionSheetCard(
            ch,
            2,
            'Cœur de séance',
            idx === 0 && activeExamId
              ? 'Fiche contrôle · L’essentiel'
              : 'Rappel · Fiche de révision',
          ),
        );
        revInserted += 1;
      }

      const seq = addChapterSequence(
        ch,
        durationPlan.act2PerBlock,
        false,
        idx === 0 && activeExamId
          ? 'Priorité contrôle'
          : idx === 1
            ? 'Entrelacement'
            : 'Approfondissement',
        { preferAutonomyOverFading: idx > 0 },
      );
      targetCards.push(...tagAct(seq, 2, 'Cœur de séance'));
    });

    // Guarantee 1 Paper-Pencil card in Act 2 when hasNotebook === true
    if (hasNotebook && chA && !targetCards.some((c) => c.phase === 'paper_pencil')) {
      const pp = makePaperPencilCardForChapter(chA, chA.synth.methods[0]);
      targetCards.push({ ...pp, act: 2, actLabel: 'Cœur de séance' });
    }

    // ---- ACTE 3: Transfert & Problèmes synthétiques avec squelette de rédaction (~5-6 min) ----
    for (let i = 0; i < durationPlan.act3 && coreChapters.length > 0; i += 1) {
      const targetCh = coreChapters[i % coreChapters.length]!;
      const xfer = pickAct3TransferCard(
        targetCh,
        i === 0 && activeExamId ? 'Transfert contrôle · Rédaction' : 'Acte 3 · Transfert & Défi',
      );
      if (xfer) targetCards.push(xfer);
    }

    // Pad up to target duration count if any pool was thin
    const all4e = index.getChapters({ level: '4e' });
    const statusMap = db.settings?.chapterStatus ?? {};
    const hasActiveStatuses = Object.values(statusMap).some(
      (st) => st === 'current' || st === 'done',
    );
    const orderedExtra = all4e.filter((c) => {
      if (isAnnalesChapter(c)) return false;
      if (!opts.include5eReview && isBridge5eChapter(c)) return false;
      if (hasActiveStatuses && statusMap[c.id] === 'upcoming') return false;
      return true;
    });
    const fallbackPool: Chapter[] = [];
    const seenFb = new Set<string>();
    for (const c of [...coreChapters, ...orderedExtra.slice(0, 10)]) {
      if (!seenFb.has(c.id)) {
        seenFb.add(c.id);
        fallbackPool.push(c);
      }
    }

    let safetyPasses = 0;
    while (targetCards.length < durationPlan.totalCap && fallbackPool.length > 0 && safetyPasses < 5) {
      let addedThisPass = 0;
      for (const ch of fallbackPool) {
        if (targetCards.length >= durationPlan.totalCap) break;
        const padTier = resolveTargetTier(db.notions?.[ch.defaultNotion], studyPace, 2);
        const q = pickQuestionForChapter(
          ch,
          padTier,
          rng,
          usedQuestionIds,
          true,
          undefined,
          usedQuestionPrompts,
        );
        if (q) {
          targetCards.push({
            id: makeCardId('auto', ch.id),
            phase: 'autonomy',
            subjectId: ch.subjectId,
            subjectName: SUBJECT_NAMES[ch.subjectId],
            chapterId: ch.id,
            chapterTitle: plainTitle(ch.title),
            notionId: q.notionId || ch.defaultNotion,
            methodId: ch.synth.methods[0]?.id,
            estimatedSec: 75,
            reasonTag: 'Entraînement varié',
            act: 2,
            actLabel: 'Cœur de séance',
            question: attachProgressiveHints(q, ch, ch.synth.methods[0]),
          });
          addedThisPass += 1;
        }
      }
      if (addedThisPass === 0) break;
      safetyPasses += 1;
    }
  }

  // Enforce hard cap & hard invariant:
  // - if !hasNotebook: ZERO paper_pencil cards
  // - if hasNotebook && !isScoped: preserve paper_pencil inside the cap
  const filteredCards = targetCards.filter((c) => (hasNotebook ? true : c.phase !== 'paper_pencil'));
  const finalCards = filteredCards.slice(0, hardCap);
  if (
    hasNotebook &&
    filteredCards.length > hardCap &&
    !finalCards.some((c) => c.phase === 'paper_pencil')
  ) {
    const ppCard = filteredCards.find((c) => c.phase === 'paper_pencil');
    if (ppCard && finalCards.length > 0) {
      finalCards[finalCards.length - 1] = ppCard;
    }
  }

  // Post-pass: assign distinct directTestQuestion payloads AFTER all scheduled cards
  // (autoQ, spacedQ, paper_pencil, padding) are finalized so directTestQuestion never
  // starves autoQ and never repeats a scheduled card's question or another guided card's skip.
  const reservedDirectIds = new Set<string>(usedQuestionIds);
  const reservedDirectPrompts = new Set<string>(usedQuestionPrompts);
  for (const c of finalCards) {
    if (c.question) {
      markQuestionUsed(c.question, reservedDirectIds, reservedDirectPrompts);
    }
  }
  for (const card of finalCards) {
    if (!canSkipToDirectTest(card.phase)) continue;
    const ch = index.getChapter(card.chapterId);
    if (!ch) continue;
    const method = card.methodId
      ? ch.synth.methods.find((m) => m.id === card.methodId)
      : ch.synth.methods[0];
    const qTarget: QuestionTarget | undefined = method
      ? { notionId: method.notionId || card.notionId, method }
      : card.notionId
        ? { notionId: card.notionId }
        : undefined;
    const directTier = resolveTargetTier(db.notions?.[card.notionId], studyPace, 2);
    const directQ =
      pickQuestionForChapter(
        ch,
        directTier,
        rng,
        reservedDirectIds,
        true,
        qTarget,
        reservedDirectPrompts,
      ) ?? pickFallbackDirectQuestion(ch, card.question);
    if (directQ) {
      card.directTestQuestion = attachProgressiveHints(directQ, ch, method, directTier >= 3);
    }
  }

  const totalSec = finalCards.reduce((sum, c) => sum + c.estimatedSec, 0);
  const subjectsIncluded = [...new Set(finalCards.map((c) => c.subjectId))];

  return {
    id: `sess_${today}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    round: 1,
    date: today,
    hasNotebook,
    examId: activeExamId,
    mode: resolvedMode,
    studyPace,
    targetDurationMinutes: durationMinutes,
    estimatedMinutes: Math.max(5, Math.round(totalSec / 60)),
    cards: finalCards,
    subjectsIncluded,
  };
}

/**
 * Builds Round 2 ("Encore un round de 6 min ?"): 4–5 cards with ZERO duplicates from Round 1.
 */
export function buildRound2Session(
  db: AppDatabase,
  index: ContentIndex,
  round1Cards: readonly AtomicSessionCard[],
  opts: BuildSessionOptions = {},
): BuiltSession {
  const today = opts.todayIso ?? isoToday();
  const hasNotebook = opts.hasNotebook ?? db.settings?.hasNotebook ?? true;
  const studyPace: StudyPace = opts.studyPace ?? db.settings?.studyPace ?? 'standard';
  const include5eReview = Boolean(opts.include5eReview);
  const excludeCardIds = new Set<string>([
    ...(opts.excludeCardIds ?? []),
    ...round1Cards.map((c) => c.id),
  ]);
  const excludeQuestionIds = new Set<string>([
    ...(opts.excludeQuestionIds ?? []),
    ...round1Cards.map((c) => c.question?.id).filter((id): id is string => Boolean(id)),
  ]);
  const excludeQuestionPrompts = new Set<string>(
    round1Cards
      .map((c) => normalizeQuestionPrompt(c.question?.prompt))
      .filter((p): p is string => Boolean(p)),
  );
  const round1Chapters = new Set(round1Cards.map((c) => c.chapterId));
  const sessionCount = Array.isArray(db.sessions) ? db.sessions.length : 0;
  const rng = createRng(hashStr(opts.seed ?? `cap4e:r2:${today}:${round1Cards.length}:${sessionCount}`));
  const allChapters = index.getChapters({ level: '4e' });

  // Prefer fresh non-5e chapters from different subjects (unless include5eReview === true)
  const freshAll = allChapters.filter((c) => !round1Chapters.has(c.id));
  const freshNon5e = freshAll.filter((c) => !isBridge5eChapter(c));
  const fresh5e = freshAll.filter(isBridge5eChapter);
  const allNon5e = allChapters.filter((c) => !isBridge5eChapter(c));
  const all5e = allChapters.filter(isBridge5eChapter);

  const pool = include5eReview
    ? freshAll.length >= 2
      ? freshAll
      : allChapters
    : freshNon5e.length >= 2
      ? freshNon5e
      : freshNon5e.length + fresh5e.length >= 2
        ? [...freshNon5e, ...fresh5e]
        : allNon5e.length >= 2
          ? [...allNon5e, ...all5e]
          : allChapters;

  const picked: Chapter[] = [];
  const pickedSubs = new Set<SubjectId>();

  for (const ch of pool) {
    if (!pickedSubs.has(ch.subjectId)) {
      picked.push(ch);
      pickedSubs.add(ch.subjectId);
    }
    if (picked.length >= 3) break;
  }

  const cards: AtomicSessionCard[] = [];
  let seq = 0;

  for (const ch of picked) {
    if (cards.length >= 5) break;
    const r2Tier = resolveTargetTier(
      db.notions?.[ch.defaultNotion],
      studyPace,
      studyPace === 'fast' ? 3 : 2,
    );
    const q = pickQuestionForChapter(
      ch,
      r2Tier,
      rng,
      excludeQuestionIds,
      true,
      undefined,
      excludeQuestionPrompts,
    );
    if (!q) continue;
    let cid = `r2_auto_${ch.id}_${seq}`;
    while (excludeCardIds.has(cid)) {
      seq += 1;
      cid = `r2_auto_${ch.id}_${seq}`;
    }
    excludeCardIds.add(cid);
    seq += 1;
    cards.push({
      id: cid,
      phase: 'autonomy',
      subjectId: ch.subjectId,
      subjectName: SUBJECT_NAMES[ch.subjectId],
      chapterId: ch.id,
      chapterTitle: plainTitle(ch.title),
      notionId: q.notionId || ch.defaultNotion,
      methodId: ch.synth.methods[0]?.id,
      estimatedSec: 75,
      reasonTag: 'Round 2 · Élan',
      question: attachProgressiveHints(q, ch, ch.synth.methods[0], r2Tier >= 3),
    });
  }

  // Ensure 4-5 cards (bounded multi-pass over pool when few chapters exist)
  let safetyPasses = 0;
  while (cards.length < 4 && pool.length > 0 && safetyPasses < 4) {
    let addedThisPass = 0;
    for (const ch of pool) {
      if (cards.length >= 4) break;
      const extraTier = resolveTargetTier(
        db.notions?.[ch.defaultNotion],
        studyPace,
        studyPace === 'fast' ? 3 : 2,
      );
      const q = pickQuestionForChapter(
        ch,
        extraTier,
        rng,
        excludeQuestionIds,
        true,
        undefined,
        excludeQuestionPrompts,
      );
      if (!q) continue;
      let cid = `r2_extra_${ch.id}_${seq}`;
      while (excludeCardIds.has(cid)) {
        seq += 1;
        cid = `r2_extra_${ch.id}_${seq}`;
      }
      excludeCardIds.add(cid);
      seq += 1;
      cards.push({
        id: cid,
        phase: 'autonomy',
        subjectId: ch.subjectId,
        subjectName: SUBJECT_NAMES[ch.subjectId],
        chapterId: ch.id,
        chapterTitle: plainTitle(ch.title),
        notionId: q.notionId || ch.defaultNotion,
        methodId: ch.synth.methods[0]?.id,
        estimatedSec: 75,
        reasonTag: 'Round 2 · Défi',
        question: attachProgressiveHints(q, ch, ch.synth.methods[0], extraTier >= 3),
      });
      addedThisPass += 1;
    }
    if (addedThisPass === 0) break;
    safetyPasses += 1;
  }

  const totalSec = cards.reduce((s, c) => s + c.estimatedSec, 0);
  return {
    id: `sess_r2_${today}_${Date.now().toString(36)}`,
    round: 2,
    date: today,
    hasNotebook,
    studyPace,
    estimatedMinutes: Math.max(4, Math.round(totalSec / 60)),
    cards: cards.slice(0, 5),
    subjectsIncluded: [...new Set(cards.map((c) => c.subjectId))],
  };
}
