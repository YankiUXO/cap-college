import type { BareRng } from '../../core/rng';
import type { CanonicalQuestion, Chapter, SubjectId, SvgAstNode } from '../../core/types';
import { getLanguageBank } from '../../data/registry';
import {
  BUILTIN_GENERATORS,
  generateQuestion as rawGenerateQuestion,
  hasGenerator,
  listGenerators,
  parseSpec,
  registerGenerator,
  resolveRng,
} from './core-generators.js';
import {
  LANGUAGE_GENERATORS,
  registerLanguageGenerators,
} from './language-generators.js';
import { getGeneratorProgressiveHints } from '../progressive-hints';

export {
  FR_TENSES,
  FR_PRONOUNS,
  FR_IMPERATIVE_PERSONS,
  listFrVerbs,
  getFrVerb,
  frPronoun,
  conjugateFrFull,
  conjugateFr,
  frAcceptableForms,
} from './conjugation-fr.js';

export {
  ES_TENSES,
  ES_PRONOUNS,
  ES_IMPERATIVE_PERSONS,
  listEsVerbs,
  getEsVerb,
  conjugateEsFull,
  conjugateEs,
  esAcceptableForms,
} from './conjugation-es.js';

export {
  BUILTIN_GENERATORS,
  LANGUAGE_GENERATORS,
  hasGenerator,
  listGenerators,
  parseSpec,
  registerGenerator,
};

let languageRegistered = false;

export function ensureGeneratorsRegistered(): string[] {
  if (!languageRegistered) {
    registerLanguageGenerators(registerGenerator, () => getLanguageBank());
    languageRegistered = true;
  }
  return listGenerators();
}

// Auto-register on module import so all 69 generators are immediately available.
ensureGeneratorsRegistered();

function isSvgAstNode(v: unknown): v is SvgAstNode {
  return (
    v !== null &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    typeof (v as Record<string, unknown>)['$fig'] === 'string' &&
    Array.isArray((v as Record<string, unknown>)['args'])
  );
}

/**
 * Adapts a Cap 4e `Chapter` into the legacy-compatible shape expected by
 * procedural generators (`gl`, `tl`, `sid`, `notions`, `defaultNotion`, `level`).
 */
export function adaptChapterForGenerator(chapter?: Chapter | null): Record<string, unknown> | null {
  if (!chapter) return null;
  return {
    id: chapter.id,
    sid: chapter.subjectId,
    subjectId: chapter.subjectId,
    level: chapter.level,
    title: chapter.title,
    theme: chapter.theme,
    notions: chapter.notions,
    defaultNotion: chapter.defaultNotion,
    tagToNotion: chapter.tagToNotion,
    gl: chapter.glossary,
    glossary: chapter.glossary,
    tl: chapter.timeline,
    timeline: chapter.timeline,
    fl: chapter.flashcards,
    qs: chapter.questions,
    gen: chapter.gen,
  };
}

let genSeq = 0;

/**
 * Generates a canonical question for a chapter & generator spec, preserving
 * zero-eval `SvgAstNode` figures and `typicalErrors` diagnostics.
 */
export function generateCanonicalQuestion(
  spec: string,
  chapter?: Chapter | null,
  tier: 1 | 2 | 3 | 4 = 2,
  rng?: BareRng | number | string | null,
): CanonicalQuestion | null {
  ensureGeneratorsRegistered();
  const adapted = adaptChapterForGenerator(chapter);
  const parsed = parseSpec(spec);
  const raw = rawGenerateQuestion(spec, rng ? resolveRng(rng) : undefined, adapted, tier);
  if (!raw || !raw.prompt) return null;

  const rawRec = raw as unknown as Record<string, unknown>;
  const fig = isSvgAstNode(rawRec['fig']) ? rawRec['fig'] : undefined;

  const subjectId: SubjectId = chapter?.subjectId ?? 'maths';
  const chapterId = chapter?.id ?? `gen_${parsed.name}`;
  const notionId =
    (typeof raw.notionId === 'string' && raw.notionId.trim().length > 0
      ? raw.notionId.trim()
      : chapter?.defaultNotion) ?? `${subjectId}.4.general`;

  genSeq += 1;

  const q: CanonicalQuestion = {
    id: `gen_${chapterId}_${parsed.name}_${tier}_${genSeq}`,
    type: raw.type,
    prompt: raw.prompt,
    answer: raw.answer,
    explanation: raw.explanation || '',
    tier: (raw.tier || tier) as 1 | 2 | 3 | 4,
    notionId,
    chapterId,
    subjectId,
    points: raw.points ?? 1,
  };

  if (raw.opts) q.opts = raw.opts;
  if (raw.typicalErrors && Object.keys(raw.typicalErrors).length > 0) {
    q.typicalErrors = raw.typicalErrors;
  }
  if (raw.unit) q.unit = raw.unit;
  if (raw.tolerance !== undefined) q.tolerance = raw.tolerance;
  if (raw.irreducible !== undefined) q.irreducible = raw.irreducible;
  if (raw.acceptFraction !== undefined) q.acceptFraction = raw.acceptFraction;
  if (raw.prefix) q.prefix = raw.prefix;
  if (raw.items) q.items = raw.items;
  if (raw.choices) q.choices = raw.choices;
  if (raw.text) q.text = raw.text;
  if (raw.gaps) q.gaps = raw.gaps;
  if (raw.rubric) q.rubric = raw.rubric;
  if (raw.model) q.model = raw.model;
  if (fig) q.fig = fig;
  if (raw.audio) q.audio = raw.audio;
  if (raw.tag) q.tag = raw.tag;
  if (raw.ruleId) q.ruleId = raw.ruleId;

  const rawHints: string[] = [];
  if (Array.isArray(rawRec['hints'])) {
    for (const h of rawRec['hints'] as unknown[]) {
      if (typeof h === 'string' && h.trim().length > 0 && !rawHints.includes(h.trim())) {
        rawHints.push(h.trim());
      }
    }
  }
  if (typeof rawRec['hint'] === 'string' && rawRec['hint'].trim().length > 0) {
    const h = rawRec['hint'].trim();
    if (!rawHints.includes(h)) rawHints.push(h);
  }
  if (rawHints.length < 2 && q.tier >= 3) {
    const genHints = getGeneratorProgressiveHints(spec);
    if (genHints) {
      for (const gh of genHints) {
        if (!rawHints.includes(gh)) rawHints.push(gh);
        if (rawHints.length >= 2) break;
      }
    }
  }
  if (rawHints.length > 0) {
    q.hints = rawHints.slice(0, 2);
  }

  return q;
}
