import { createRng, hashStr, shuffle } from '../core/rng';
import { plainTitle, stripHtml } from '../core/sanitize';
import type {
  Chapter,
  LessonBlock,
  LessonCheckpoint,
  MethodItem,
  WorkedExampleBlock,
} from '../core/types';

function normalizeFold(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenize(text: string): string[] {
  return [
    ...new Set(
      normalizeFold(stripHtml(text))
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4),
    ),
  ];
}

/**
 * Matches glossary terms mentioned in a given HTML/text snippet for inline tooltips.
 */
export function findMatchingGlossaryTermsInText(
  text: string,
  glossary: readonly [string, string][],
  maxTerms = 6,
): [string, string][] {
  if (!glossary.length) return [];
  const haystack = normalizeFold(plainTitle(text));
  if (!haystack) return [];

  const matched: [string, string][] = [];
  const seen = new Set<string>();

  for (const entry of glossary) {
    const rawTerm = typeof entry[0] === 'string' ? entry[0].trim() : '';
    const rawDef = typeof entry[1] === 'string' ? entry[1].trim() : '';
    if (!rawTerm || !rawDef) continue;

    const fullNorm = normalizeFold(rawTerm);
    if (fullNorm.length < 3 || seen.has(fullNorm)) continue;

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
      if (matched.length >= maxTerms) break;
    }
  }

  return matched;
}

export interface EnrichedCourseStep {
  stepIndex: number;
  rawLessonIndex: number;
  block: LessonBlock;
  methods: MethodItem[];
  examples: WorkedExampleBlock[];
  glossaryTerms: [string, string][];
  checkpoint: LessonCheckpoint | null;
}

/**
 * Maps chapter lesson blocks to their matching methods, worked examples, inline glossary terms,
 * and interactive micro-checkpoints so "Comprendre le cours" flows progressively without fragmentation.
 */
export function buildProgressiveCourseSteps(chapter: Chapter): {
  steps: EnrichedCourseStep[];
  unassignedMethods: MethodItem[];
  unassignedExamples: WorkedExampleBlock[];
} {
  const rawLessons = Array.isArray(chapter.lesson) ? chapter.lesson : [];
  const methods = Array.isArray(chapter.synth?.methods) ? chapter.synth.methods : [];
  const workedExamples = Array.isArray(chapter.workedExamples) ? chapter.workedExamples : [];
  const glossary = Array.isArray(chapter.glossary) ? chapter.glossary : [];

  const visibleEntries: { rawIndex: number; block: LessonBlock }[] = [];
  rawLessons.forEach((block, rawIndex) => {
    const hasContent =
      Boolean(block.html && block.html.trim().length > 0) ||
      Boolean(block.fig) ||
      Boolean(block.fig2);
    if (hasContent) {
      visibleEntries.push({ rawIndex, block });
    }
  });

  const assignedMethodIds = new Set<string>();
  const assignedExampleIds = new Set<string>();

  // Pre-build example map by explicit workedExampleIds or lessonIndex
  const examplesByStep = new Map<number, WorkedExampleBlock[]>();
  visibleEntries.forEach((entry, stepIdx) => {
    const list: WorkedExampleBlock[] = [];
    if (Array.isArray(entry.block.workedExampleIds) && entry.block.workedExampleIds.length > 0) {
      for (const id of entry.block.workedExampleIds) {
        const ex = workedExamples.find((w) => w.id === id);
        if (ex && !assignedExampleIds.has(ex.id)) {
          list.push(ex);
          assignedExampleIds.add(ex.id);
        }
      }
    }
    for (const ex of workedExamples) {
      if (!assignedExampleIds.has(ex.id) && ex.lessonIndex === entry.rawIndex) {
        list.push(ex);
        assignedExampleIds.add(ex.id);
      }
    }
    examplesByStep.set(stepIdx, list);
  });

  // Assign methods to steps: explicit methodIds first, then via workedExampleId link, then best lexical overlap
  const methodsByStep = new Map<number, MethodItem[]>();
  visibleEntries.forEach((_, stepIdx) => methodsByStep.set(stepIdx, []));

  visibleEntries.forEach((entry, stepIdx) => {
    if (Array.isArray(entry.block.methodIds)) {
      for (const mId of entry.block.methodIds) {
        const m = methods.find((item) => item.id === mId);
        if (m && !assignedMethodIds.has(m.id)) {
          methodsByStep.get(stepIdx)!.push(m);
          assignedMethodIds.add(m.id);
        }
      }
    }
  });

  const stepTokens = visibleEntries.map((e) =>
    tokenize(`${e.block.heading} ${e.block.html}`),
  );

  for (const m of methods) {
    if (assignedMethodIds.has(m.id)) continue;
    let targetStep = -1;

    if (m.workedExampleId) {
      for (let s = 0; s < visibleEntries.length; s += 1) {
        if (examplesByStep.get(s)?.some((ex) => ex.id === m.workedExampleId)) {
          targetStep = s;
          break;
        }
      }
    }

    if (targetStep < 0 && visibleEntries.length > 0) {
      const mTokens = tokenize(`${m.ifAsked} ${m.method}`);
      let bestScore = 0;
      for (let s = 0; s < visibleEntries.length; s += 1) {
        const sTokens = stepTokens[s]!;
        let score = 0;
        for (const tok of mTokens) {
          if (sTokens.includes(tok)) score += 1;
        }
        if (score > bestScore) {
          bestScore = score;
          targetStep = s;
        }
      }
    }

    if (targetStep >= 0) {
      methodsByStep.get(targetStep)!.push(m);
      assignedMethodIds.add(m.id);
    }
  }

  // Build deterministic micro-checkpoints for each step
  const usedQuestionIds = new Set<string>();
  const usedFlashcardIndices = new Set<number>();

  const steps: EnrichedCourseStep[] = visibleEntries.map((entry, stepIndex) => {
    const stepMethods = methodsByStep.get(stepIndex) ?? [];
    const stepExamples = examplesByStep.get(stepIndex) ?? [];
    const glossaryTerms = findMatchingGlossaryTermsInText(
      `${entry.block.heading} ${entry.block.html}`,
      glossary,
      6,
    );

    const checkpoint =
      entry.block.checkpoint ??
      synthesizeStepCheckpoint(
        chapter,
        entry.block,
        stepIndex,
        usedQuestionIds,
        usedFlashcardIndices,
      );

    return {
      stepIndex,
      rawLessonIndex: entry.rawIndex,
      block: entry.block,
      methods: stepMethods,
      examples: stepExamples,
      glossaryTerms,
      checkpoint,
    };
  });

  const unassignedMethods = methods.filter((m) => !assignedMethodIds.has(m.id));
  const unassignedExamples = workedExamples.filter((ex) => !assignedExampleIds.has(ex.id));

  return { steps, unassignedMethods, unassignedExamples };
}

function synthesizeStepCheckpoint(
  chapter: Chapter,
  block: LessonBlock,
  stepIndex: number,
  usedQuestionIds: Set<string>,
  usedFlashcardIndices: Set<number>,
): LessonCheckpoint | null {
  const blockTokens = tokenize(`${block.heading} ${block.html}`);

  // 1. Prefer a chapter QCM question matching this step's topic
  const qcmPool = (chapter.questions ?? []).filter(
    (q) =>
      q.type === 'qcm' &&
      Array.isArray(q.opts) &&
      q.opts.length >= 2 &&
      typeof q.answer === 'number' &&
      q.answer >= 0 &&
      q.answer < q.opts.length &&
      !usedQuestionIds.has(q.id),
  );

  if (qcmPool.length > 0) {
    let bestQ = qcmPool[0]!;
    let bestScore = -1;
    for (const q of qcmPool) {
      const qToks = tokenize(`${q.prompt} ${q.tag ?? ''}`);
      let score = 0;
      for (const t of qToks) {
        if (blockTokens.includes(t)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestQ = q;
      }
    }
    usedQuestionIds.add(bestQ.id);
    return {
      question: bestQ.prompt,
      options: bestQ.opts!,
      answer: bestQ.answer as number,
      explanation: bestQ.explanation || 'Bien vu ! Tu peux passer à la suite.',
    };
  }

  // 2. Fallback: build a clean 3-choice QCM from chapter flashcards
  const flashcards = Array.isArray(chapter.flashcards) ? chapter.flashcards : [];
  if (flashcards.length >= 3) {
    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < flashcards.length; i += 1) {
      if (usedFlashcardIndices.has(i)) continue;
      const [front, back] = flashcards[i]!;
      const fToks = tokenize(`${front} ${back}`);
      let score = 0;
      for (const t of fToks) {
        if (blockTokens.includes(t)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      usedFlashcardIndices.add(bestIdx);
      const [front, correctBack] = flashcards[bestIdx]!;
      const rng = createRng(hashStr(`${chapter.id}:cp:${stepIndex}:${bestIdx}`));
      const distractorPool = flashcards
        .map((f, idx) => ({ idx, back: f[1] }))
        .filter((d) => d.idx !== bestIdx && normalizeFold(d.back) !== normalizeFold(correctBack));
      const distractors = shuffle(distractorPool, rng)
        .slice(0, 2)
        .map((d) => d.back);
      if (distractors.length === 2) {
        const entries = shuffle(
          [
            { text: correctBack, ok: true },
            { text: distractors[0]!, ok: false },
            { text: distractors[1]!, ok: false },
          ],
          rng,
        );
        const answer = entries.findIndex((e) => e.ok);
        return {
          question: front,
          options: entries.map((e) => e.text),
          answer,
          explanation: `Réponse attendue : ${correctBack}`,
        };
      }
    }
  }

  return null;
}
