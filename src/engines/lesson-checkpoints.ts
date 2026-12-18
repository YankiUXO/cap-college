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

const TWO_CHAR_DOMAIN_TOKENS = new Set([
  'ip',
  'ph',
  'ue',
  'o2',
  'h2',
  'n2',
  'ko',
  'mo',
  'go',
  'hz',
  'db',
  'km',
  'ms',
]);

const STOPWORDS = new Set([
  // French function & generic pedagogical words
  'les',
  'des',
  'une',
  'par',
  'sur',
  'aux',
  'est',
  'que',
  'qui',
  'pas',
  'ses',
  'ces',
  'ont',
  'ete',
  'etre',
  'avoir',
  'faire',
  'dire',
  'dans',
  'pour',
  'avec',
  'sans',
  'comme',
  'cette',
  'sont',
  'quel',
  'quelle',
  'quelles',
  'quels',
  'comment',
  'pourquoi',
  'plus',
  'moins',
  'entre',
  'tout',
  'tous',
  'toute',
  'toutes',
  'fait',
  'peut',
  'doit',
  'alors',
  'donc',
  'mais',
  'aussi',
  'bien',
  'tres',
  'chaque',
  'autre',
  'autres',
  'meme',
  'memes',
  'elle',
  'elles',
  'nous',
  'vous',
  'leur',
  'leurs',
  'dont',
  'quand',
  'apres',
  'avant',
  'sous',
  'vers',
  'chez',
  'cela',
  'ceci',
  'encore',
  'toujours',
  'jamais',
  'soit',
  'etape',
  'etapes',
  'question',
  'questions',
  'reponse',
  'reponses',
  'exemple',
  'exemples',
  'methode',
  'methodes',
  'cours',
  'chapitre',
  'controle',
  'calculer',
  'donner',
  'trouver',
  'choisir',
  'parmi',
  'suivantes',
  'suivants',
  'suivante',
  'suivant',
  'signifie',
  'appelle',
  'vrai',
  'faux',
  // English function words
  'the',
  'and',
  'for',
  'are',
  'was',
  'were',
  'that',
  'this',
  'with',
  'from',
  'have',
  'what',
  'which',
  'when',
  'where',
  // Spanish function & generic words
  'los',
  'las',
  'una',
  'del',
  'para',
  'como',
  'pero',
  'este',
  'esta',
  'estos',
  'estas',
  'sobre',
  'cual',
  'quien',
]);

export function tokenizeDistinctive(text: string): string[] {
  const tokens = normalizeFold(stripHtml(text)).split(/[^a-z0-9]+/);
  const kept: string[] = [];
  for (const tok of tokens) {
    if (!tok) continue;
    if (TWO_CHAR_DOMAIN_TOKENS.has(tok)) {
      kept.push(tok);
    } else if (tok.length >= 3 && !STOPWORDS.has(tok)) {
      kept.push(tok);
    }
  }
  return [...new Set(kept)];
}

export function isValidLessonCheckpoint(
  cp: LessonCheckpoint | undefined | null,
): cp is LessonCheckpoint {
  if (!cp || typeof cp !== 'object') return false;
  if (typeof cp.question !== 'string' || cp.question.trim().length === 0) return false;
  if (!Array.isArray(cp.options) || cp.options.length < 2) return false;
  if (
    typeof cp.answer !== 'number' ||
    !Number.isInteger(cp.answer) ||
    cp.answer < 0 ||
    cp.answer >= cp.options.length
  ) {
    return false;
  }
  return true;
}

function scoreTextAgainstStep(
  textTokens: readonly string[],
  stepProfile: ReadonlyMap<string, number>,
  idfMap: ReadonlyMap<string, number>,
): number {
  let score = 0;
  for (const tok of textTokens) {
    const weight = stepProfile.get(tok);
    if (weight !== undefined && weight > 0) {
      score += weight * (idfMap.get(tok) ?? 0.25);
    }
  }
  return score;
}

export function computeStepAlignmentScore(
  text: string,
  stepHeading: string,
  stepHtml: string,
  allSteps: readonly { heading: string; html: string }[],
): number {
  const stepProfiles: Map<string, number>[] = [];
  const df = new Map<string, number>();

  for (const s of allSteps) {
    const hToks = tokenizeDistinctive(s.heading);
    const bToks = tokenizeDistinctive(s.html);
    const profile = new Map<string, number>();
    for (const t of bToks) profile.set(t, 1);
    for (const t of hToks) profile.set(t, 3);
    stepProfiles.push(profile);
    for (const t of profile.keys()) {
      df.set(t, (df.get(t) ?? 0) + 1);
    }
  }

  const totalSteps = allSteps.length || 1;
  const idfMap = new Map<string, number>();
  for (const [tok, count] of df.entries()) {
    const idf =
      totalSteps === 1 ? 1.0 : Math.log((totalSteps + 1) / (count + 1)) + 0.25;
    idfMap.set(tok, idf);
  }

  const hToks = tokenizeDistinctive(stepHeading);
  const bToks = tokenizeDistinctive(stepHtml);
  const targetProfile = new Map<string, number>();
  for (const t of bToks) targetProfile.set(t, 1);
  for (const t of hToks) targetProfile.set(t, 3);

  return scoreTextAgainstStep(tokenizeDistinctive(text), targetProfile, idfMap);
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

const GENERIC_SUMMARY_HEADING_RE =
  /exemple\s+(?:type\s+)?r[eé]solu|pi[eè]ges?\s+classiques/i;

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

  // Build weighted token profiles (heading=3, body=1) and chapter-local IDF weights
  const stepProfiles: Map<string, number>[] = [];
  const docFreq = new Map<string, number>();

  for (const entry of visibleEntries) {
    const hToks = tokenizeDistinctive(entry.block.heading);
    const bToks = tokenizeDistinctive(entry.block.html);
    const profile = new Map<string, number>();
    for (const t of bToks) profile.set(t, 1);
    for (const t of hToks) profile.set(t, 3);
    stepProfiles.push(profile);
    for (const t of profile.keys()) {
      docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
    }
  }

  const totalSteps = visibleEntries.length;
  const idfMap = new Map<string, number>();
  for (const [tok, df] of docFreq.entries()) {
    const idf =
      totalSteps <= 1 ? 1.0 : Math.log((totalSteps + 1) / (df + 1)) + 0.25;
    idfMap.set(tok, idf);
  }

  const assignedMethodIds = new Set<string>();
  const assignedExampleIds = new Set<string>();

  // Assign worked examples: explicit workedExampleIds first, then valid in-bounds lessonIndex,
  // then lexical alignment (>= 2.0) for unanchored chapter examples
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
      if (
        !assignedExampleIds.has(ex.id) &&
        typeof ex.lessonIndex === 'number' &&
        ex.lessonIndex === entry.rawIndex
      ) {
        list.push(ex);
        assignedExampleIds.add(ex.id);
      }
    }
    examplesByStep.set(stepIdx, list);
  });

  if (totalSteps > 0) {
    for (const ex of workedExamples) {
      if (assignedExampleIds.has(ex.id)) continue;
      const exTokens = tokenizeDistinctive(`${ex.heading} ${ex.html}`);
      let bestStep = -1;
      let bestScore = 0;
      for (let s = 0; s < totalSteps; s += 1) {
        const score = scoreTextAgainstStep(exTokens, stepProfiles[s]!, idfMap);
        if (score > bestScore) {
          bestScore = score;
          bestStep = s;
        }
      }
      if (bestStep >= 0 && bestScore >= 2.0) {
        examplesByStep.get(bestStep)!.push(ex);
        assignedExampleIds.add(ex.id);
      }
    }
  }

  // Assign methods to steps:
  // 1. Explicit block.methodIds
  // 2. Dedicated workedExampleId (referenced by exactly 1 method)
  // 3. Lexical step alignment with heading priority and summary-step penalty,
  //    falling back to shared workedExampleId step only if lexical score < 1.5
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

  const workedExRefCount = new Map<string, number>();
  for (const m of methods) {
    if (m.workedExampleId) {
      workedExRefCount.set(
        m.workedExampleId,
        (workedExRefCount.get(m.workedExampleId) ?? 0) + 1,
      );
    }
  }

  const findExampleStep = (workedExampleId?: string): number => {
    if (!workedExampleId) return -1;
    for (let s = 0; s < totalSteps; s += 1) {
      if (examplesByStep.get(s)?.some((ex) => ex.id === workedExampleId)) {
        return s;
      }
    }
    return -1;
  };

  for (const m of methods) {
    if (assignedMethodIds.has(m.id)) continue;
    let targetStep = -1;

    const exRefCount = m.workedExampleId ? (workedExRefCount.get(m.workedExampleId) ?? 0) : 0;
    if (m.workedExampleId && exRefCount === 1) {
      targetStep = findExampleStep(m.workedExampleId);
    }

    if (targetStep < 0 && totalSteps > 0) {
      const mTokens = tokenizeDistinctive(`${m.ifAsked} ${m.method}`);
      let bestStep = -1;
      let bestScore = 0;
      for (let s = 0; s < totalSteps; s += 1) {
        let score = scoreTextAgainstStep(mTokens, stepProfiles[s]!, idfMap);
        if (score > 0 && GENERIC_SUMMARY_HEADING_RE.test(visibleEntries[s]!.block.heading)) {
          score *= 0.65;
        }
        if (score > bestScore) {
          bestScore = score;
          bestStep = s;
        }
      }

      if (bestStep >= 0 && bestScore >= 1.5) {
        targetStep = bestStep;
      } else {
        const sharedExStep = findExampleStep(m.workedExampleId);
        if (sharedExStep >= 0) {
          targetStep = sharedExStep;
        } else if (bestStep >= 0 && bestScore > 0) {
          targetStep = bestStep;
        }
      }
    }

    if (targetStep >= 0) {
      methodsByStep.get(targetStep)!.push(m);
      assignedMethodIds.add(m.id);
    }
  }

  // Use explicit valid block.checkpoint first; fall back to global optimal bipartite matching
  const checkpointsByStep = new Map<number, LessonCheckpoint | null>();
  const unassignedStepIndices: number[] = [];

  visibleEntries.forEach((entry, stepIndex) => {
    if (isValidLessonCheckpoint(entry.block.checkpoint)) {
      checkpointsByStep.set(stepIndex, entry.block.checkpoint);
    } else {
      checkpointsByStep.set(stepIndex, null);
      unassignedStepIndices.push(stepIndex);
    }
  });

  if (unassignedStepIndices.length > 0) {
    assignSynthesizedCheckpoints(
      chapter,
      unassignedStepIndices,
      stepProfiles,
      idfMap,
      checkpointsByStep,
    );
  }

  const steps: EnrichedCourseStep[] = visibleEntries.map((entry, stepIndex) => {
    const stepMethods = methodsByStep.get(stepIndex) ?? [];
    const stepExamples = examplesByStep.get(stepIndex) ?? [];
    const glossaryTerms = findMatchingGlossaryTermsInText(
      `${entry.block.heading} ${entry.block.html}`,
      glossary,
      6,
    );

    return {
      stepIndex,
      rawLessonIndex: entry.rawIndex,
      block: entry.block,
      methods: stepMethods,
      examples: stepExamples,
      glossaryTerms,
      checkpoint: checkpointsByStep.get(stepIndex) ?? null,
    };
  });

  const unassignedMethods = methods.filter((m) => !assignedMethodIds.has(m.id));
  const unassignedExamples = workedExamples.filter((ex) => !assignedExampleIds.has(ex.id));

  return { steps, unassignedMethods, unassignedExamples };
}

interface CheckpointCandidate {
  id: string;
  tokens: string[];
  bonus: number;
  build: (stepIndex: number) => LessonCheckpoint;
}

function assignSynthesizedCheckpoints(
  chapter: Chapter,
  unassignedStepIndices: readonly number[],
  stepProfiles: readonly Map<string, number>[],
  idfMap: ReadonlyMap<string, number>,
  out: Map<number, LessonCheckpoint | null>,
): void {
  const candidates: CheckpointCandidate[] = [];

  for (const q of chapter.questions ?? []) {
    if (
      q.type === 'qcm' &&
      Array.isArray(q.opts) &&
      q.opts.length >= 2 &&
      typeof q.answer === 'number' &&
      Number.isInteger(q.answer) &&
      q.answer >= 0 &&
      q.answer < q.opts.length
    ) {
      const answerIdx = q.answer;
      const ansText = q.opts[answerIdx] ?? '';
      candidates.push({
        id: `q:${q.id}`,
        tokens: tokenizeDistinctive(`${q.prompt} ${q.tag ?? ''} ${ansText}`),
        bonus: 0.35,
        build: () => ({
          question: q.prompt,
          options: q.opts!,
          answer: answerIdx,
          explanation: q.explanation || 'Bien vu ! Tu peux passer à la suite.',
        }),
      });
    } else if (q.type === 'tf' && typeof q.answer === 'boolean') {
      const answerIdx = q.answer ? 0 : 1;
      candidates.push({
        id: `tf:${q.id}`,
        tokens: tokenizeDistinctive(`${q.prompt} ${q.tag ?? ''}`),
        bonus: 0.35,
        build: () => ({
          question: q.prompt,
          options: ['Vrai', 'Faux'],
          answer: answerIdx,
          explanation: q.explanation || 'Bien vu ! Tu peux passer à la suite.',
        }),
      });
    }
  }

  const flashcards = Array.isArray(chapter.flashcards) ? chapter.flashcards : [];
  if (flashcards.length >= 3) {
    flashcards.forEach(([front, correctBack], fcIdx) => {
      const distractorPool = flashcards
        .map((f, idx) => ({ idx, back: f[1] }))
        .filter((d) => d.idx !== fcIdx && normalizeFold(d.back) !== normalizeFold(correctBack));
      if (distractorPool.length < 2) return;

      candidates.push({
        id: `fc:${fcIdx}`,
        tokens: tokenizeDistinctive(`${front} ${correctBack}`),
        bonus: 0,
        build: (stepIndex: number) => {
          const rng = createRng(hashStr(`${chapter.id}:cp:${stepIndex}:${fcIdx}`));
          const distractors = shuffle(distractorPool, rng)
            .slice(0, 2)
            .map((d) => d.back);
          const entries = shuffle(
            [
              { text: correctBack, ok: true },
              { text: distractors[0]!, ok: false },
              { text: distractors[1]!, ok: false },
            ],
            rng,
          );
          return {
            question: front,
            options: entries.map((e) => e.text),
            answer: entries.findIndex((e) => e.ok),
            explanation: `Réponse attendue : ${correctBack}`,
          };
        },
      });
    });
  }

  const pairs: { stepIdx: number; candIdx: number; totalScore: number }[] = [];
  for (const stepIdx of unassignedStepIndices) {
    const profile = stepProfiles[stepIdx]!;
    for (let candIdx = 0; candIdx < candidates.length; candIdx += 1) {
      const cand = candidates[candIdx]!;
      const baseScore = scoreTextAgainstStep(cand.tokens, profile, idfMap);
      if (baseScore <= 0) continue;
      const totalScore = baseScore + cand.bonus;
      if (totalScore >= 1.2) {
        pairs.push({ stepIdx, candIdx, totalScore });
      }
    }
  }

  pairs.sort(
    (a, b) =>
      b.totalScore - a.totalScore ||
      a.stepIdx - b.stepIdx ||
      a.candIdx - b.candIdx,
  );

  const usedSteps = new Set<number>();
  const usedCandidates = new Set<number>();

  for (const pair of pairs) {
    if (usedSteps.has(pair.stepIdx) || usedCandidates.has(pair.candIdx)) continue;
    usedSteps.add(pair.stepIdx);
    usedCandidates.add(pair.candIdx);
    out.set(pair.stepIdx, candidates[pair.candIdx]!.build(pair.stepIdx));
  }
}
