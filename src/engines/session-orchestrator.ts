import type { ContentIndex } from '../core/content-index';
import { createRng, hashStr } from '../core/rng';
import { plainTitle } from '../core/sanitize';
import type {
  CanonicalQuestion,
  CardPhase,
  Chapter,
  FadingCard,
  MethodItem,
  PaperPencilCard,
  StreakState,
  SubjectId,
  SvgAstNode,
} from '../core/types';
import { getGradePack } from '../data/registry';
import type { AppDatabase } from '../storage/db';
import { generateCanonicalQuestion } from './generators';
import { getInitialPhase } from './card-flow';
import { diffDaysIso, isoToday, selectDueItems } from './fsrs';

export interface WorkedExamplePayload {
  title: string;
  ifAsked: string;
  methodSteps: string;
  exampleHtml: string;
  trap: string;
  fig?: SvgAstNode;
}

export interface FlashcardPayload {
  front: string;
  back: string;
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
  question?: CanonicalQuestion;
  workedExample?: WorkedExamplePayload;
  fadingCard?: FadingCard;
  paperPencilCard?: PaperPencilCard;
  flashcard?: FlashcardPayload;
  /** Ready fallback question if the student clicks "Je maîtrise déjà → tester direct" */
  directTestQuestion?: CanonicalQuestion;
}

export interface BuiltSession {
  id: string;
  round: 1 | 2;
  date: string;
  hasNotebook: boolean;
  examId?: string;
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
  examId?: string;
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

function pickQuestionForChapter(
  ch: Chapter,
  tier: 1 | 2 | 3 | 4,
  rng: ReturnType<typeof createRng>,
  usedQuestionIds: Set<string>,
  preferGenerated = false,
): CanonicalQuestion | null {
  if (preferGenerated && ch.gen.length > 0) {
    const spec = ch.gen[Math.floor(rng() * ch.gen.length)]!;
    const genQ = generateCanonicalQuestion(spec, ch, tier, rng);
    if (genQ && !usedQuestionIds.has(genQ.id)) {
      usedQuestionIds.add(genQ.id);
      return genQ;
    }
  }

  // Filter static questions matching tier first, then any unused static question
  const unused = ch.questions.filter((q) => !usedQuestionIds.has(q.id));
  const tierMatch = unused.filter((q) => q.tier === tier);
  const pool = tierMatch.length > 0 ? tierMatch : unused;
  if (pool.length > 0) {
    const chosen = pool[Math.floor(rng() * pool.length)]!;
    usedQuestionIds.add(chosen.id);
    return chosen;
  }

  // Fallback to procedural generator
  if (ch.gen.length > 0) {
    const spec = ch.gen[Math.floor(rng() * ch.gen.length)]!;
    const genQ = generateCanonicalQuestion(spec, ch, tier, rng);
    if (genQ) {
      usedQuestionIds.add(genQ.id);
      return genQ;
    }
  }

  // Final synthetic check from chapter keys/glossary so a chapter NEVER dead-ends
  if (ch.flashcards.length > 0) {
    const [front, back] = ch.flashcards[0]!;
    const synthetic: CanonicalQuestion = {
      id: `syn_${ch.id}_0`,
      type: 'text',
      prompt: front,
      answer: back,
      explanation: back,
      tier,
      notionId: ch.defaultNotion,
      chapterId: ch.id,
      subjectId: ch.subjectId,
    };
    usedQuestionIds.add(synthetic.id);
    return synthetic;
  }
  return null;
}

function buildWorkedExamplePayload(ch: Chapter, method?: MethodItem): WorkedExamplePayload {
  const m = method ?? ch.synth.methods[0];
  const ex = ch.workedExamples[0];
  const pitfall = ch.pitfalls[0];
  const fig = ch.synth.fig ?? ch.lesson.find((b) => b.fig)?.fig;
  return {
    title: plainTitle(m?.ifAsked || ch.title),
    ifAsked: plainTitle(m?.ifAsked || `Méthode clé — ${ch.title}`),
    methodSteps: plainTitle(
      m?.method ||
        ch.synth.rules[0]?.body ||
        ch.keys[0] ||
        'Repère les données utiles, applique la propriété du cours étape par étape puis vérifie ton résultat.',
    ),
    exampleHtml:
      ex?.html ||
      ch.synth.rules[0]?.body ||
      `<p><strong>Application :</strong> ${plainTitle(ch.keys[0] || ch.title)}</p>`,
    trap: plainTitle(
      m?.trap ||
        pitfall?.html ||
        'Prends 10 secondes pour relire la question et vérifier les unités ou les signes.',
    ),
    fig,
  };
}

function findFadingCard(ch: Chapter, fadingBank: FadingCard[]): FadingCard | undefined {
  return fadingBank.find((f) => f.chapterId === ch.id);
}

function findPaperPencilCard(ch: Chapter, ppBank: PaperPencilCard[]): PaperPencilCard | undefined {
  return ppBank.find((p) => p.chapterId === ch.id);
}

function makeSyntheticPaperPencil(ch: Chapter, method?: MethodItem): PaperPencilCard {
  const m = method ?? ch.synth.methods[0];
  return {
    id: `pp_auto_${ch.id}`,
    subjectId: ch.subjectId,
    chapterId: ch.id,
    notionId: m?.notionId || ch.defaultNotion,
    methodId: m?.id || `${ch.id}:m0`,
    title: plainTitle(m?.ifAsked || ch.title),
    tier: 2,
    estimatedMinutes: 3,
    materialsHint: 'Prends ton cahier et ton stylo (2 à 3 min).',
    prompt: `Sur ton cahier, rédige proprement les étapes de la méthode « ${plainTitle(m?.ifAsked || ch.title)} » puis applique-la sur un exemple.`,
    modelSolution: [
      `1. Identifier la situation : ${plainTitle(m?.ifAsked || ch.title)}`,
      `2. Appliquer la méthode : ${plainTitle(m?.method || ch.keys[0] || 'Appliquer la propriété du chapitre.')}`,
      `3. Vérifier et éviter le piège : ${plainTitle(m?.trap || 'Vérifier les unités et rédiger une phrase réponse.')}`,
    ],
    commonTrap: plainTitle(m?.trap || 'Oublier de justifier ou de conclure par une phrase claire.'),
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
        checkHint: plainTitle(m?.trap || 'Résultat cohérent et rédigé proprement.'),
      },
    ],
  };
}

/**
 * Selects prioritized chapters for a daily session, honoring:
 * 1. Explicit scopeChapterId (from Blocker or Explorer)
 * 2. Upcoming exams' EXACT `exam.chapterIds`
 * 3. Due FSRS reviews (capped by `settings.dailyReviewCap`)
 * 4. Balanced 4e discovery across distinct subjects (guarantees >= 2 subjects interleaved)
 */
function selectTargetChapters(
  db: AppDatabase,
  index: ContentIndex,
  todayIso: string,
  opts: BuildSessionOptions,
): { primary: Chapter[]; secondary: Chapter[]; activeExamId?: string } {
  const allChapters = index.getChapters({ level: '4e' });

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
  const upcomingExams = Object.values(db.exams)
    .filter((ex) => ex && !ex.archived && diffDaysIso(todayIso, ex.examDate) >= 0 && diffDaysIso(todayIso, ex.examDate) <= 21)
    .sort((a, b) => diffDaysIso(todayIso, a.examDate) - diffDaysIso(todayIso, b.examDate));

  const targetExam = opts.examId
    ? upcomingExams.find((e) => e.id === opts.examId)
    : upcomingExams[0];

  if (targetExam) {
    activeExamId = targetExam.id;
    for (const chId of targetExam.chapterIds) {
      const ch = index.getChapter(chId);
      if (ch && !seenChIds.has(ch.id)) {
        primary.push(ch);
        seenChIds.add(ch.id);
      }
    }
  }

  // 2. Due FSRS items (capped by dailyReviewCap)
  const priorityPrefixes = new Set(primary.map((c) => c.id));
  const dueFsrs = selectDueItems(
    db.fsrs,
    todayIso,
    db.settings.dailyReviewCap || 12,
    priorityPrefixes,
  );
  for (const item of dueFsrs) {
    const chId = item.id.includes(':') ? item.id.split(':')[0]! : index.getNotion(item.id)?.chapterId;
    if (chId && !seenChIds.has(chId)) {
      const ch = index.getChapter(chId);
      if (ch) {
        primary.push(ch);
        seenChIds.add(ch.id);
      }
    }
    if (primary.length >= 3) break;
  }

  // 3. Fill with diverse subjects so we ALWAYS interleave >= 2-3 subjects across the 4e curriculum
  const preferredSubjectOrder: SubjectId[] = ['maths', 'fr', 'phys', 'en', 'hg', 'svt', 'es', 'tech'];
  const usedSubjects = new Set(primary.map((c) => c.subjectId));
  const secondary: Chapter[] = [];

  for (const sid of preferredSubjectOrder) {
    const subChapters = allChapters.filter((c) => c.subjectId === sid && !seenChIds.has(c.id));
    if (subChapters.length === 0) continue;
    // Prefer a chapter with enrichment cards or unseen notions
    const best =
      subChapters.find((c) => !db.notions[c.defaultNotion]?.seen) ?? subChapters[0]!;
    if (primary.length === 0) {
      primary.push(best);
      seenChIds.add(best.id);
      usedSubjects.add(sid);
    } else if (!usedSubjects.has(sid)) {
      secondary.push(best);
      seenChIds.add(best.id);
      usedSubjects.add(sid);
    }
    if (primary.length + secondary.length >= 5) break;
  }

  // Guarantee non-empty fallback
  if (primary.length === 0 && allChapters[0]) {
    primary.push(allChapters[0]);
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
  const hasNotebook = opts.hasNotebook ?? db.settings.hasNotebook ?? true;
  const rng = createRng(hashStr(opts.seed ?? `cap4e:${today}:${db.sessions.length}`));
  const pack4e = getGradePack('4e');
  const fadingBank = pack4e.enrichment.fading;
  const ppBank = pack4e.enrichment.paperPencil;

  const usedCardIds = new Set<string>(opts.excludeCardIds ?? []);
  const usedQuestionIds = new Set<string>(opts.excludeQuestionIds ?? []);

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

  const addChapterSequence = (
    ch: Chapter,
    budget: number,
    allowPaperPencil: boolean,
    reasonTag?: string,
  ): AtomicSessionCard[] => {
    const out: AtomicSessionCard[] = [];
    const subName = SUBJECT_NAMES[ch.subjectId];
    const chTitle = plainTitle(ch.title);
    const method =
      (opts.scopeMethodId ? ch.synth.methods.find((m) => m.id === opts.scopeMethodId) : undefined) ??
      ch.synth.methods[0];
    const notionId = method?.notionId || ch.defaultNotion;
    const notionProg = db.notions[notionId];
    const initialPhase = getInitialPhase(notionProg);
    const tier = notionProg?.currentTier ?? 1;

    if (initialPhase === 'amorce') {
      // 1. Amorce (problem-first)
      const amorceQ = pickQuestionForChapter(ch, 1, rng, usedQuestionIds, false);
      const directTestQ = pickQuestionForChapter(ch, 2, rng, usedQuestionIds, true) ?? amorceQ;
      if (amorceQ && out.length < budget) {
        out.push({
          id: makeCardId('amorce', ch.id),
          phase: 'amorce',
          subjectId: ch.subjectId,
          subjectName: subName,
          chapterId: ch.id,
          chapterTitle: chTitle,
          notionId,
          methodId: method?.id,
          estimatedSec: 60,
          reasonTag: reasonTag ?? 'Découverte active',
          question: amorceQ,
          directTestQuestion: directTestQ ?? undefined,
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
          directTestQuestion: directTestQ ?? undefined,
        });
      }

      // 3. Fading (guided fill-in-the-step before full autonomy)
      const fadingCard = findFadingCard(ch, fadingBank);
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
          directTestQuestion: directTestQ ?? undefined,
        });
      }

      // 4. Autonomy exercise (triggers Confidence Calibration!)
      const autoQ = pickQuestionForChapter(ch, 2, rng, usedQuestionIds, true);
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
          question: autoQ,
        });
      }
    } else {
      // Already seen notion -> direct Autonomy + optional Flashcard recall (SAFE because seen === true!)
      const autoQ1 = pickQuestionForChapter(ch, tier, rng, usedQuestionIds, true);
      if (autoQ1 && out.length < budget) {
        out.push({
          id: makeCardId('auto', ch.id),
          phase: 'autonomy',
          subjectId: ch.subjectId,
          subjectName: subName,
          chapterId: ch.id,
          chapterTitle: chTitle,
          notionId: autoQ1.notionId || notionId,
          methodId: method?.id,
          estimatedSec: 75,
          reasonTag: reasonTag ?? 'Consolidation FSRS',
          question: autoQ1,
        });
      }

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

      const autoQ2 = pickQuestionForChapter(ch, tier, rng, usedQuestionIds, false);
      if (autoQ2 && out.length < budget) {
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
          reasonTag: reasonTag ?? 'Entraînement',
          question: autoQ2,
        });
      }
    }

    // Optional Paper-Pencil companion card ONLY when hasNotebook === true
    if (allowPaperPencil && hasNotebook && out.length < budget) {
      const pp = findPaperPencilCard(ch, ppBank) ?? makeSyntheticPaperPencil(ch, method);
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

  // Assemble 8-10 cards interleaved across 2-3 subjects (or 5 cards when scoped to 1 chapter)
  const isScoped = Boolean(opts.scopeChapterId);
  if (isScoped && primary[0]) {
    targetCards.push(...addChapterSequence(primary[0], 5, true, 'Déblocage ciblé'));
  } else {
    const chA = primary[0];
    const chB = secondary[0] ?? primary[1];
    const chC = secondary[1] ?? secondary[0] ?? primary[2];

    const seqA = chA
      ? addChapterSequence(chA, 4, true, activeExamId ? 'Priorité contrôle' : undefined)
      : [];
    const seqB = chB ? addChapterSequence(chB, 3, false, 'Entrelacement') : [];
    const seqC = chC && chC.id !== chB?.id ? addChapterSequence(chC, 2, false, 'Ouverture') : [];

    // Interleave cleanly so subjects alternate naturally without breaking guided order of chA
    const maxLen = Math.max(seqA.length, seqB.length, seqC.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (seqA[i]) targetCards.push(seqA[i]!);
      if (seqB[i]) targetCards.push(seqB[i]!);
      if (seqC[i]) targetCards.push(seqC[i]!);
    }

    // Guarantee at least 1 paper_pencil card when hasNotebook === true and target count 8..10
    if (hasNotebook && !targetCards.some((c) => c.phase === 'paper_pencil') && chA) {
      const pp = findPaperPencilCard(chA, ppBank) ?? makeSyntheticPaperPencil(chA);
      targetCards.push({
        id: makeCardId('paper', chA.id),
        phase: 'paper_pencil',
        subjectId: chA.subjectId,
        subjectName: SUBJECT_NAMES[chA.subjectId],
        chapterId: chA.id,
        chapterTitle: plainTitle(chA.title),
        notionId: pp.notionId || chA.defaultNotion,
        methodId: pp.methodId,
        estimatedSec: 90,
        reasonTag: 'Sur ton cahier',
        paperPencilCard: pp,
      });
    }

    // Pad up to 8 cards if needed using autonomy exercises from secondary chapters
    const fallbackPool = [...primary, ...secondary, ...index.getChapters({ level: '4e' }).slice(0, 6)];
    let padIdx = 0;
    while (targetCards.length < 8 && padIdx < fallbackPool.length * 2) {
      const ch = fallbackPool[padIdx % fallbackPool.length]!;
      padIdx += 1;
      const q = pickQuestionForChapter(ch, 2, rng, usedQuestionIds, true);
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
          reasonTag: 'Entraînement',
          question: q,
        });
      }
    }
  }

  // Enforce hard cap of 10 cards & hard invariant: if !hasNotebook, ZERO paper_pencil cards
  const finalCards = targetCards
    .filter((c) => (hasNotebook ? true : c.phase !== 'paper_pencil'))
    .slice(0, 10);

  const totalSec = finalCards.reduce((sum, c) => sum + c.estimatedSec, 0);
  const subjectsIncluded = [...new Set(finalCards.map((c) => c.subjectId))];

  return {
    id: `sess_${today}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    round: 1,
    date: today,
    hasNotebook,
    examId: activeExamId,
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
  const hasNotebook = opts.hasNotebook ?? db.settings.hasNotebook ?? true;
  const excludeCardIds = new Set<string>([
    ...(opts.excludeCardIds ?? []),
    ...round1Cards.map((c) => c.id),
  ]);
  const excludeQuestionIds = new Set<string>([
    ...(opts.excludeQuestionIds ?? []),
    ...round1Cards.map((c) => c.question?.id).filter((id): id is string => Boolean(id)),
  ]);
  const round1Chapters = new Set(round1Cards.map((c) => c.chapterId));
  const rng = createRng(hashStr(opts.seed ?? `cap4e:r2:${today}:${round1Cards.length}:${db.sessions.length}`));
  const allChapters = index.getChapters({ level: '4e' });

  // Prefer fresh chapters from different subjects for an energizing Round 2
  const fresh = allChapters.filter((c) => !round1Chapters.has(c.id));
  const pool = fresh.length >= 2 ? fresh : allChapters;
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
    const q = pickQuestionForChapter(ch, 2, rng, excludeQuestionIds, true);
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
      question: q,
    });
  }

  // Ensure 4-5 cards
  let idx = 0;
  while (cards.length < 4 && idx < pool.length) {
    const ch = pool[idx]!;
    idx += 1;
    const q = pickQuestionForChapter(ch, 2, rng, excludeQuestionIds, true);
    if (!q) continue;
    const cid = `r2_extra_${ch.id}_${seq++}`;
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
      question: q,
    });
  }

  const totalSec = cards.reduce((s, c) => s + c.estimatedSec, 0);
  return {
    id: `sess_r2_${today}_${Date.now().toString(36)}`,
    round: 2,
    date: today,
    hasNotebook,
    estimatedMinutes: Math.max(4, Math.round(totalSec / 60)),
    cards: cards.slice(0, 5),
    subjectsIncluded: [...new Set(cards.map((c) => c.subjectId))],
  };
}
