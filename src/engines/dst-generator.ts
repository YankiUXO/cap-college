/**
 * On-the-fly chapter Contrôle blanc generator — F18.
 *
 * Builds a fresh, exam-like DST for ANY 4e chapter:
 *  - `court`: 10–12 questions, 15–20 min
 *  - `bilan`: 16–20 questions, 40–45 min
 *
 * Sources (interleaved, then progressively widened if the chapter is too small):
 *  1. procedural generators declared by the chapter (`ch.gen`, tiers rising with the format),
 *  2. the chapter static question pool,
 *  3. questions of the chapter's own DSTs (self-contained ones only),
 *  4. last resort: static questions of sibling chapters of the same subject.
 *
 * Guarantees: no duplicate id / normalized prompt, no essay (self-assessed rubrics cannot be
 * rescaled safely), every `notionId` is a valid 4e notion (fallback to the chapter notion),
 * `isGenerated: true`, `format` set, and an exact 20-point scale (half-point granularity).
 */
import type { ContentIndex } from '../core/content-index';
import { createRng, hashStr, shuffle } from '../core/rng';
import { plainTitle } from '../core/sanitize';
import type { CanonicalQuestion, Chapter, DstExam, DstFormat, QuestionType } from '../core/types';
import { generateCanonicalQuestion } from './generators';
import { normalizeQuestionPrompt } from './session-orchestrator';

export interface DstFormatSpec {
  minQ: number;
  maxQ: number;
  minMinutes: number;
  maxMinutes: number;
  label: string;
}

export const GENERATED_DST_FORMATS: Readonly<Record<DstFormat, DstFormatSpec>> = {
  court: { minQ: 10, maxQ: 12, minMinutes: 15, maxMinutes: 20, label: 'Court' },
  bilan: { minQ: 16, maxQ: 20, minMinutes: 40, maxMinutes: 45, label: 'Bilan' },
};

export const GENERATED_DST_TOTAL_POINTS = 20;
export const GENERATED_DST_ID_PREFIX = 'gen:';

export interface GenerateDstOptions {
  format: DstFormat;
  seed?: string;
  /** Used to validate notionIds and to borrow sibling chapters when the pool is too small. */
  index?: Pick<ContentIndex, 'getNotion' | 'getChapters'>;
  /** Force a question count (clamped to the format range). */
  questionCount?: number;
}

const TYPE_WEIGHT: Readonly<Record<QuestionType, number>> = {
  tf: 1,
  qcm: 1.5,
  multi: 2,
  num: 2,
  text: 2,
  match: 2.5,
  order: 2.5,
  cloze: 2.5,
  essay: 4,
};

/** Prompts that depend on a figure/question shown earlier in the source DST. */
const DEPENDENT_PROMPT_RE =
  /\b(question\s+pr[eé]c[eé]dente|figure\s+pr[eé]c[eé]dente|ci-dessus|m[eê]me\s+(?:figure|sch[eé]ma|circuit|graphique)|cette\s+(?:figure|courbe)|sur\s+(?:la|cette)\s+(?:figure|courbe))/i;

export function isGeneratedDstId(id: string | undefined | null): boolean {
  return typeof id === 'string' && id.startsWith(GENERATED_DST_ID_PREFIX);
}

function isEligibleQuestion(q: CanonicalQuestion | null | undefined): q is CanonicalQuestion {
  if (!q || typeof q !== 'object') return false;
  if (q.type === 'essay') return false;
  if (typeof q.prompt !== 'string' || q.prompt.trim().length === 0) {
    // cloze questions carry their content in `text`
    if (!(q.type === 'cloze' && typeof q.text === 'string' && q.text.trim().length > 0)) {
      return false;
    }
  }
  if (q.type === 'cloze' && (!q.gaps || Object.keys(q.gaps).length === 0)) return false;
  return true;
}

function isSelfContainedDstQuestion(q: CanonicalQuestion): boolean {
  if (q.fig || q.context) return true;
  return !DEPENDENT_PROMPT_RE.test(q.prompt || '');
}

/**
 * Allocates exactly `total` points (half-point granularity) proportionally to `weights`,
 * with at least 0.5 pt per question (largest-remainder method on half-point units).
 */
export function allocateHalfPoints(weights: readonly number[], total = GENERATED_DST_TOTAL_POINTS): number[] {
  const n = weights.length;
  if (n === 0) return [];
  if (!Number.isFinite(total) || total <= 0) {
    throw new Error(`Invalid total points: ${total}`);
  }
  const units = Math.round(total * 2);
  if (n > units) {
    throw new Error(`Cannot spread ${total} pts over ${n} questions with 0.5 pt minimum`);
  }
  const safe = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 1));
  const sum = safe.reduce((a, b) => a + b, 0);
  const raw = safe.map((w) => (w / sum) * units);
  const alloc = raw.map((r) => Math.max(1, Math.floor(r)));
  let assigned = alloc.reduce((a, b) => a + b, 0);

  // Distribute the remaining units to the largest fractional remainders
  const byRemainder = raw
    .map((r, i) => ({ i, rem: r - Math.floor(r) }))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  let k = 0;
  while (assigned < units) {
    const target = byRemainder[k % n]!;
    alloc[target.i]! += 1;
    assigned += 1;
    k += 1;
  }
  // Remove surplus (caused by the 1-unit minimum) from the largest allocations
  while (assigned > units) {
    let maxIdx = -1;
    for (let i = 0; i < n; i += 1) {
      if (alloc[i]! > 1 && (maxIdx < 0 || alloc[i]! > alloc[maxIdx]!)) maxIdx = i;
    }
    if (maxIdx < 0) break;
    alloc[maxIdx]! -= 1;
    assigned -= 1;
  }
  return alloc.map((u) => u / 2);
}

export function questionWeight(q: Pick<CanonicalQuestion, 'type' | 'tier'>): number {
  const base = TYPE_WEIGHT[q.type] ?? 1.5;
  const tier = q.tier ?? 2;
  return base + Math.max(0, tier - 1) * 0.5;
}

function minutesFor(format: DstFormat, count: number): number {
  const spec = GENERATED_DST_FORMATS[format];
  const span = spec.maxQ - spec.minQ;
  const t = span > 0 ? (Math.min(spec.maxQ, Math.max(spec.minQ, count)) - spec.minQ) / span : 0;
  return Math.round(spec.minMinutes + t * (spec.maxMinutes - spec.minMinutes));
}

function tierCycle(format: DstFormat): (1 | 2 | 3 | 4)[] {
  return format === 'court' ? [1, 2, 2, 3] : [1, 2, 3, 2, 3, 4];
}

export function generateOnTheFlyDst(chapter: Chapter, opts: GenerateDstOptions): DstExam {
  const format: DstFormat = opts.format === 'bilan' ? 'bilan' : 'court';
  const spec = GENERATED_DST_FORMATS[format];
  const seed = opts.seed ?? `${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
  const rng = createRng(hashStr(`dstgen:${chapter.id}:${format}:${seed}`));
  const target =
    typeof opts.questionCount === 'number' && Number.isFinite(opts.questionCount)
      ? Math.min(spec.maxQ, Math.max(spec.minQ, Math.trunc(opts.questionCount)))
      : spec.minQ + Math.floor(rng() * (spec.maxQ - spec.minQ + 1));

  const isValidNotion = (notionId: string | undefined): boolean => {
    if (!notionId) return false;
    if (opts.index) {
      const n = opts.index.getNotion(notionId);
      return Boolean(n && n.level === '4e' && !n.isPrereqRef);
    }
    return chapter.notions.includes(notionId);
  };
  const fallbackNotion =
    [chapter.defaultNotion, ...chapter.notions].find((id) => isValidNotion(id)) ??
    chapter.defaultNotion;

  const usedIds = new Set<string>();
  const usedPrompts = new Set<string>();
  const picked: CanonicalQuestion[] = [];

  const promptKey = (q: CanonicalQuestion): string =>
    normalizeQuestionPrompt(q.type === 'cloze' && q.text ? `${q.prompt} ${q.text}` : q.prompt);

  const tryAdd = (q: CanonicalQuestion | null | undefined): boolean => {
    if (picked.length >= target || !isEligibleQuestion(q)) return false;
    const key = promptKey(q);
    if ((q.id && usedIds.has(q.id)) || (key && usedPrompts.has(key))) return false;
    if (q.id) usedIds.add(q.id);
    if (key) usedPrompts.add(key);
    picked.push(q);
    return true;
  };

  // 1 + 2. Interleave procedural and static questions (≈ half procedural when available)
  const staticPool = shuffle(chapter.questions.filter(isEligibleQuestion), rng);
  const tiers = tierCycle(format);
  const genSpecs = Array.isArray(chapter.gen) ? chapter.gen : [];
  let genAttempts = 0;
  const maxGenAttempts = genSpecs.length > 0 ? target * 6 : 0;
  const nextGenerated = (): CanonicalQuestion | null => {
    while (genAttempts < maxGenAttempts) {
      const specIdx = genAttempts % genSpecs.length;
      const cycle = Math.floor(genAttempts / genSpecs.length);
      const specId = genSpecs[specIdx]!;
      const tier = tiers[(specIdx + cycle) % tiers.length]!;
      genAttempts += 1;
      let q: CanonicalQuestion | null = null;
      try {
        q = generateCanonicalQuestion(specId, chapter, tier, rng);
      } catch {
        q = null;
      }
      if (!isEligibleQuestion(q)) continue;
      const key = promptKey(q);
      if ((q.id && usedIds.has(q.id)) || (key && usedPrompts.has(key))) continue;
      return q;
    }
    return null;
  };

  let staticIdx = 0;
  let turn = 0;
  while (picked.length < target) {
    const wantGenerated = turn % 2 === 0;
    turn += 1;
    let added = false;
    if (wantGenerated) {
      added = tryAdd(nextGenerated());
    }
    if (!added) {
      while (staticIdx < staticPool.length && !added) {
        added = tryAdd(staticPool[staticIdx]);
        staticIdx += 1;
      }
    }
    if (!added && !wantGenerated) {
      added = tryAdd(nextGenerated());
    }
    if (!added) break;
  }

  // 3. Chapter DST questions (self-contained ones)
  if (picked.length < target) {
    const dstPool = shuffle(
      chapter.dsts.flatMap((d) => d.questions).filter((q) => isEligibleQuestion(q) && isSelfContainedDstQuestion(q)),
      rng,
    );
    for (const q of dstPool) {
      if (picked.length >= target) break;
      tryAdd(q);
    }
  }

  // 4. Sibling chapters of the same subject (pure 4e first)
  if (picked.length < target && opts.index) {
    const siblings = opts.index
      .getChapters({ level: '4e' })
      .filter((c) => c.subjectId === chapter.subjectId && c.id !== chapter.id)
      .sort((a, b) => Number(/_5e$/.test(a.id)) - Number(/_5e$/.test(b.id)));
    for (const sib of siblings) {
      if (picked.length >= target) break;
      for (const q of shuffle(sib.questions.filter(isEligibleQuestion), rng)) {
        if (picked.length >= target) break;
        tryAdd(q);
      }
    }
    if (picked.length < target) {
      for (const sib of siblings) {
        if (picked.length >= target) break;
        const sibDstPool = shuffle(
          sib.dsts
            .flatMap((d) => d.questions)
            .filter((q) => isEligibleQuestion(q) && isSelfContainedDstQuestion(q)),
          rng,
        );
        for (const q of sibDstPool) {
          if (picked.length >= target) break;
          tryAdd(q);
        }
      }
    }
    if (picked.length < target) {
      for (const sib of siblings) {
        if (picked.length >= target) break;
        const sibGens = Array.isArray(sib.gen) ? sib.gen : [];
        for (let attempt = 0; attempt < sibGens.length * 4 && picked.length < target; attempt += 1) {
          const specIdx = attempt % sibGens.length;
          const cycle = Math.floor(attempt / sibGens.length);
          const specId = sibGens[specIdx]!;
          const tier = tiers[(specIdx + cycle) % tiers.length]!;
          let q: CanonicalQuestion | null = null;
          try {
            q = generateCanonicalQuestion(specId, sib, tier, rng);
          } catch {
            q = null;
          }
          tryAdd(q);
        }
      }
    }
  }

  // Progressive difficulty: stable sort by tier
  const ordered = picked
    .map((q, i) => ({ q, i }))
    .sort((a, b) => (a.q.tier ?? 2) - (b.q.tier ?? 2) || a.i - b.i)
    .map((e) => e.q);

  const points = allocateHalfPoints(ordered.map(questionWeight));
  const dstId = `${GENERATED_DST_ID_PREFIX}${chapter.id}:${format}:${hashStr(seed).toString(36)}`;
  const splitIdx =
    format === 'bilan' ? ordered.findIndex((q) => (q.tier ?? 2) >= 3) : -1;

  const questions: CanonicalQuestion[] = ordered.map((q, i) => {
    const notionId = isValidNotion(q.notionId) ? q.notionId : fallbackNotion;
    const out: CanonicalQuestion = {
      ...q,
      id: `${dstId}:q${i}`,
      notionId,
      chapterId: q.chapterId || chapter.id,
      subjectId: q.subjectId || chapter.subjectId,
      points: points[i]!,
    };
    delete out.section;
    delete out.dstIndices;
    if (format === 'bilan') {
      if (i === 0) out.section = 'Partie 1 — Connaissances et automatismes';
      else if (splitIdx > 0 && i === splitIdx) out.section = 'Partie 2 — Raisonnement et problèmes';
    }
    return out;
  });

  const chapterTitle = plainTitle(chapter.title);
  return {
    id: dstId,
    chapterId: chapter.id,
    subjectId: chapter.subjectId,
    title: `Contrôle blanc généré (${spec.label}) — ${chapterTitle}`,
    desc: `Sujet inédit généré pour « ${chapterTitle} » : ${questions.length} questions, barème sur 20 points.`,
    minutes: minutesFor(format, questions.length),
    questions,
    format,
    isGenerated: true,
  };
}
