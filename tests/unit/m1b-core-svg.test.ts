import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import type {
  CanonicalQuestion,
  Chapter,
  GradePack,
  GrammarRulesBank,
  NotionNode,
  SvgAstNode,
  UserClassPack,
  VocabSrsBank,
} from '../../src/core/types';
import { getGradePack, getLanguageBank } from '../../src/data/registry';

import {
  RNG,
  createRng,
  hash,
  hashSeed,
  hashStr,
  pick,
  randInt,
  resolveRng,
  sample,
  shuffle,
  wrapBareRng,
} from '../../src/core/rng';

import {
  ALGO_SYN,
  ATOME,
  BARS,
  CARTE_GEO,
  CARTE_HIST,
  CELLULE,
  CHAIN,
  CHAINE_IE,
  CHRONO,
  CLADO,
  CYC,
  FLOW,
  FORCES_DOI,
  FRISE_SYNC,
  FUNC_SYSML,
  GENETIQUE,
  GEOLOGIE,
  GEOM_PLANE,
  GRAPH,
  MAP_CULTURE,
  MM,
  MOL,
  NL,
  ONDE,
  OPTIQUE,
  P,
  PHOTOSYNTH,
  PHYSIO,
  PH_SCALE,
  REACTION,
  RECIT_POESIE,
  RESEAU,
  RINGS,
  S,
  SCRATCH,
  SOLIDE,
  SVG_BUILDERS,
  SVG_BUILDER_NAMES,
  SYM,
  SYNTAX_FR,
  SYNTAX_LANG,
  TEMPS_FR,
  TENSE_AXIS,
  THALES,
  TL,
  TRANSFO,
  TRI,
  VERRERIE,
  figs,
  isSvgAstNode,
  renderDstLineChart,
  renderSvgAst,
  renderWeeklyActivityChart,
  safeColor,
  sanitizeSvgExtra,
  svgBarChart,
  svgLineChart,
  svgMasteryRing,
} from '../../src/engines/svg-builders';

import {
  esc,
  escapeHtml,
  plainTitle,
  sanitizeInlineHtml,
  sanitizeRichText,
  sanitizeSvgFragment,
  stripHtml,
} from '../../src/core/sanitize';

import {
  DEFAULT_LANG_TAGS,
  FALLBACK_MESSAGE,
  getSpeechStatus,
  getVoicesForLang,
  isSpeechSupported,
  onVoicesChanged,
  refreshVoices,
  resetSpeechCache,
  scoreVoice,
  setSpeechProvider,
  speakText,
  stopSpeech,
  type SpeechProvider,
  type SpeechUtteranceLike,
  type SpeechVoiceLike,
} from '../../src/core/speech';

import {
  computeRubricScore,
  diagnoseMisconception,
  explainGrammarError,
  fmt,
  fmtNum,
  fracStr,
  gcd,
  gradeCloze,
  gradeQuestion,
  noAcc,
  normalizeQuestion,
  normalizeText,
  nrm,
  parseExpectedNum,
  parseNumericInput,
  prepareQuestion,
  questionPoints,
  score20,
  simplifyFrac,
} from '../../src/core/grading';

import {
  createContentIndex,
  getChapter,
  getChapters,
  getContentIndex,
  getDependents,
  getFadingCard,
  getFadingCards,
  getLanguageData,
  getMeta,
  getMethod,
  getMethods,
  getMethodsForChapter,
  getNotion,
  getNotions,
  getNotionsForChapter,
  getPaperPencilCard,
  getPaperPencilCards,
  getPrerequisiteChain,
  getPrerequisites,
  getRules,
  getSubject,
  getSubjects,
  searchAll,
  searchContent,
  toSearchKey,
} from '../../src/core/content-index';

const ROOT_DIR = import.meta.url.startsWith('file:')
  ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  : process.cwd();

const PACK_4E = getGradePack('4e');
const LANG_BANK = getLanguageBank();

function collectAll4eChapters(): Chapter[] {
  return PACK_4E.meta.subjectOrder.flatMap((sid) => PACK_4E.subjects[sid].chapters);
}

function collectAll4eQuestions(): CanonicalQuestion[] {
  const out: CanonicalQuestion[] = [];
  for (const ch of collectAll4eChapters()) {
    out.push(...ch.questions);
    for (const dst of ch.dsts) {
      out.push(...dst.questions);
    }
  }
  return out;
}

function collectAll4eSvgAsts(): Array<{ location: string; ast: SvgAstNode }> {
  const out: Array<{ location: string; ast: SvgAstNode }> = [];
  for (const ch of collectAll4eChapters()) {
    ch.lesson.forEach((les, li) => {
      if (les.fig) out.push({ location: `${ch.id}:lesson[${li}].fig`, ast: les.fig });
      if (les.fig2) out.push({ location: `${ch.id}:lesson[${li}].fig2`, ast: les.fig2 });
      if (les.inlineFigs) {
        for (const [k, v] of Object.entries(les.inlineFigs)) {
          out.push({ location: `${ch.id}:lesson[${li}].inlineFigs.${k}`, ast: v });
        }
      }
    });
    if (ch.synth.fig) {
      out.push({ location: `${ch.id}:synth.fig`, ast: ch.synth.fig });
    }
    const collectQ = (q: CanonicalQuestion, label: string): void => {
      if (q.fig) out.push({ location: `${label}.fig`, ast: q.fig });
      if (q.inlineFigs) {
        for (const [k, v] of Object.entries(q.inlineFigs)) {
          out.push({ location: `${label}.inlineFigs.${k}`, ast: v });
        }
      }
    };
    ch.questions.forEach((q, qi) => collectQ(q, `${ch.id}:q[${qi}]`));
    ch.dsts.forEach((d, di) =>
      d.questions.forEach((q, qi) => collectQ(q, `${ch.id}:dst[${di}].q[${qi}]`))
    );
  }
  return out;
}

function extractSvgIds(html: string): string[] {
  return [...html.matchAll(/\bid="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((id): id is string => Boolean(id));
}

function findQuestionById(id: string): CanonicalQuestion {
  const found = collectAll4eQuestions().find((q) => q.id === id);
  if (!found) {
    throw new Error(`Expected 4e question "${id}" not found.`);
  }
  return found;
}

/* ============================================================================
 * 1. RNG (Mulberry32 Determinism & V9 Parity)
 * ============================================================================ */

describe('src/core/rng.ts — deterministic Mulberry32 PRNG', () => {
  it('matches exact V9 hashStr golden vector and aliases', () => {
    expect(hashStr('m_pyth|1|0')).toBe(4139957135);
    expect(hash('m_pyth|1|0')).toBe(4139957135);
    expect(hashSeed('m_pyth|1|0')).toBe(4139957135);
    expect(hashStr(null)).toBe(hashStr(''));
    expect(hashStr(undefined)).toBe(hashStr(''));
  });

  it('matches exact V9 Mulberry32 golden sequences and seed 0/NaN -> 7 fallback', () => {
    const r = createRng(4139957135);
    expect([r(), r(), r()]).toEqual([
      0.993196121416986,
      0.05080200871452689,
      0.6106157412286848,
    ]);

    const r0 = createRng(0);
    const rNeg0 = createRng(-0);
    const rNaN = createRng(Number.NaN);
    const r7 = RNG(7);
    const expected7 = [
      0.011704753153026104,
      0.06195825757458806,
      0.97690763277933,
    ];
    expect([r0(), r0(), r0()]).toEqual(expected7);
    expect([rNeg0(), rNeg0(), rNeg0()]).toEqual(expected7);
    expect([rNaN(), rNaN(), rNaN()]).toEqual(expected7);
    expect([r7(), r7(), r7()]).toEqual(expected7);
  });

  it('supports int/i, nz, pick/p, shuffle/sh, sample without mutating input', () => {
    const r = createRng(12345);
    expect(r.int(5, 5)).toBe(5);
    const swapped = r.i(10, 2);
    expect(swapped).toBeGreaterThanOrEqual(2);
    expect(swapped).toBeLessThanOrEqual(10);

    expect(r.nz(0, 0)).toBe(1);
    const nzSeen = new Set<number>();
    for (let k = 0; k < 1000; k++) {
      const val = r.nz(-3, 3);
      expect(val).not.toBe(0);
      expect(val).toBeGreaterThanOrEqual(-3);
      expect(val).toBeLessThanOrEqual(3);
      nzSeen.add(val);
    }
    expect([...nzSeen].sort((a, b) => a - b)).toEqual([-3, -2, -1, 1, 2, 3]);

    expect(r.pick([])).toBeUndefined();
    expect(r.p([])).toBeUndefined();

    const original = [1, 2, 3, 4, 5, 6];
    const s1 = createRng(99).shuffle(original);
    const s2 = createRng(99).sh(original);
    expect(s1).toEqual(s2);
    expect(original).toEqual([1, 2, 3, 4, 5, 6]);
    expect(createRng(99).sample(original, 3)).toEqual(s1.slice(0, 3));
    expect(createRng(99).sample(original, 0)).toEqual([]);
  });

  it('provides deterministic standalone helpers, wrapBareRng, and resolveRng with ZERO Math.random', () => {
    expect(randInt(1, 100)).toBe(randInt(1, 100));
    expect(pick(['a', 'b', 'c', 'd'])).toBe(pick(['a', 'b', 'c', 'd']));
    expect(shuffle([1, 2, 3, 4, 5])).toEqual(shuffle([1, 2, 3, 4, 5]));
    expect(sample([1, 2, 3, 4, 5], 3)).toEqual(sample([1, 2, 3, 4, 5], 3));

    const wrappedBad = wrapBareRng(() => Number.NaN);
    expect(wrappedBad()).toBe(0.5);
    expect(wrappedBad.pick(['x', 'y'])).toBe('y');

    const existing = createRng(42);
    expect(resolveRng(existing)).toBe(existing);
    expect(resolveRng('seed-a')()).toBe(createRng(hashStr('seed-a'))());
    expect(resolveRng(42)()).toBe(createRng(42)());
    expect(resolveRng(null, 'fb')()).toBe(createRng(hashStr('fb'))());
    expect(resolveRng(undefined)()).toBe(createRng(7)());

    const src = fs.readFileSync(path.join(ROOT_DIR, 'src/core/rng.ts'), 'utf8');
    expect(src).not.toMatch(/\bMath\.random\b/);
  });
});

/* ============================================================================
 * 2. SVG BUILDERS (All 47 Builders, 3 Charts, 281 4e ASTs, 12 Gen Shapes, XSS)
 * ============================================================================ */

describe('src/engines/svg-builders.ts — 47 pure SVG builders, 3 charts & zero-eval AST renderer', () => {
  it('registers all 47 pure SVG builders with zero eval / DOM / Math.random in source', () => {
    expect(SVG_BUILDER_NAMES).toHaveLength(47);
    expect(Object.keys(SVG_BUILDERS)).toHaveLength(47);

    const src = fs.readFileSync(path.join(ROOT_DIR, 'src/engines/svg-builders.ts'), 'utf8');
    expect(src).not.toMatch(/\beval\s*\(/);
    expect(src).not.toMatch(/\bnew\s+Function\s*\(/);
    expect(src).not.toMatch(/\bdocument\./);
    expect(src).not.toMatch(/\bwindow\./);
    expect(src).not.toMatch(/\binnerHTML\b/);
    expect(src).not.toMatch(/\bMath\.random\b/);
  });

  it('renders ALL extracted 4e SVG ASTs (>=281) cleanly, deterministically, and with disjoint IDs', () => {
    const allAsts = collectAll4eSvgAsts();
    expect(allAsts.length).toBeGreaterThanOrEqual(281);

    for (let i = 0; i < allAsts.length; i++) {
      const { location, ast } = allAsts[i]!;
      expect(isSvgAstNode(ast), location).toBe(true);

      const outA1 = renderSvgAst(ast, { idPrefix: `a-${i}` });
      const outA2 = renderSvgAst(ast, { idPrefix: `a-${i}` });
      const outB = renderSvgAst(ast, { idPrefix: `b-${i}` });

      expect(outA1, `${location} must render <svg`).toContain('<svg');
      expect(outA1, `${location} must close </svg>`).toContain('</svg>');
      expect(outA1, `${location} must be deterministic`).toBe(outA2);
      expect(outA1, `${location} must have no NaN`).not.toContain('NaN');
      expect(outA1, `${location} must have no undefined`).not.toContain('undefined');
      expect(outA1, `${location} must have no <script`).not.toMatch(/<script/i);
      expect(outA1, `${location} must have no event handlers`).not.toMatch(/\son[a-z]+\s*=/i);
      expect(outA1, `${location} must have no javascript:`).not.toMatch(/javascript:/i);

      const idsA = extractSvgIds(outA1);
      const idsB = extractSvgIds(outB);
      // Zero duplicate IDs within a single render (critical for `figs` siblings like TRI+TRI!)
      expect(new Set(idsA).size, `${location} duplicate IDs in single render`).toBe(idsA.length);
      // Disjoint IDs across distinct prefixes
      const setB = new Set(idsB);
      for (const id of idsA) {
        expect(setB.has(id), `${location} ID collision across prefixes: ${id}`).toBe(false);
      }
    }
  });

  it('renders ALL 47 builders directly (including all 10 non-4e-static builders and modes) + ALL 3 charts', () => {
    const directOutputs: Array<[string, string]> = [
      ['S', S({ top: ['G'], bottom: ['L:L1', 'R:100 Ω'], cur: 'I' })],
      ['P', P({ top: ['G'], rungs: [['L:L1'], ['M:M']], cur: { top: 'I', rungs: ['I1', 'I2'] } })],
      ['SYM', SYM('W')],
      ['MM', MM('4.52', '20 V', 'V et COM', true)],
      ['figs', figs([[SYM('G'), 'Générateur'], [SYM('L'), 'Lampe']])],
      ['TL', TL([['1789', 'DDHC'], ['1792', 'République']], { bands: [[0, 1, 'Révolution']] })],
      ['FLOW', FLOW(420, 180, [['a', 100, 90, 'Entrée'], ['b', 320, 90, 'Sortie']], [['a', 'b', 'flux']])],
      ['CHAIN', CHAIN(['Étape 1', 'Étape 2', 'Étape 3'])],
      ['CYC', CYC(['A', 'B', 'C'], { center: 'Cycle' })],
      ['TRI', TRI({ v: ['A', 'B', 'C'], s: ['3 cm', '4 cm', '?'] })],
      ['BARS', BARS([['Fer', 7.8], ['Or', 19.3]], { u: 'g/cm³', t: 'Masse volumique' })],
      ['RINGS', RINGS([['Noyau', '#ef4444'], ['Manteau', '#f97316']])],
      ['NL', NL(-5, 5, [[-2.5, 'A'], [3, 'B']])],
      ['GEOM_PLANE rect', GEOM_PLANE({ type: 'pythagore' })],
      ['GEOM_PLANE quadri', GEOM_PLANE({ type: 'losange' })],
      ['GEOM_PLANE angles', GEOM_PLANE({ type: 'angles' })],
      ['GEOM_PLANE cercle', GEOM_PLANE({ type: 'cercle_aire' })],
      ['THALES tri', THALES({ mode: 'triangle' })],
      ['THALES papillon', THALES({ mode: 'papillon' })],
      ['TRANSFO axiale', TRANSFO({ mode: 'axiale' })],
      ['TRANSFO centrale', TRANSFO({ mode: 'centrale' })],
      ['TRANSFO homothetie', TRANSFO({ mode: 'homothetie' })],
      ['TRANSFO translation', TRANSFO({ mode: 'translation' })],
      ['GRAPH cartesian', GRAPH({ lines: [{ a: 2, b: -1, label: 'f(x)=2x-1' }], points: [[1, 1, 'A']] })],
      ['GRAPH hist', GRAPH({ mode: 'hist' })],
      ['GRAPH bars', GRAPH({ mode: 'bars' })],
      ['GRAPH box', GRAPH({ mode: 'box', min: 3, q1: 7, med: 11, q3: 15, max: 19 })],
      ['SOLIDE pave', SOLIDE({ kind: 'pave' })],
      ['SOLIDE prisme', SOLIDE({ kind: 'prisme' })],
      ['SOLIDE cylindre', SOLIDE({ kind: 'cylindre' })],
      ['SOLIDE pyramide', SOLIDE({ kind: 'pyramide' })],
      ['SOLIDE cone', SOLIDE({ kind: 'cone' })],
      ['SOLIDE sphere', SOLIDE({ kind: 'sphere' })],
      ['SOLIDE patron_cube', SOLIDE({ kind: 'patron_cube' })],
      ['SOLIDE patron_pave', SOLIDE({ kind: 'patron_pave' })],
      ['SOLIDE patron_cylindre', SOLIDE({ kind: 'patron_cylindre' })],
      ['SOLIDE patron_pyramide', SOLIDE({ kind: 'patron_pyramide' })],
      ['SCRATCH', SCRATCH([{ t: 'evt', txt: 'Quand drapeau cliqué' }, { t: 'mov', txt: 'Avancer de 10', indent: 1 }])],
      ['ALGO_SYN', ALGO_SYN({ init: 'x ← 0', cond: 'x < 10 ?', quiz: true })],
      ['CHAINE_IE', CHAINE_IE({ quiz: true })],
      ['FUNC_SYSML bete', FUNC_SYSML({ mode: 'bete' })],
      ['FUNC_SYSML pieuvre', FUNC_SYSML({ mode: 'pieuvre' })],
      ['FUNC_SYSML sysml', FUNC_SYSML({ mode: 'sysml' })],
      ['RESEAU', RESEAU()],
      ['MOL', MOL(['H2O', 'CO2', 'CH4', 'O2', 'N2', 'H2'], 'Molécules')],
      ['REACTION', REACTION()],
      ['ATOME C', ATOME({ Z: 6, sym: 'C', name: 'Carbone' })],
      ['ATOME Cl', ATOME({ Z: 17, sym: 'Cl', name: 'Chlore' })],
      ['PH_SCALE', PH_SCALE({ val: 3, quiz: true })],
      ['VERRERIE filt', VERRERIE({ mode: 'filtration' })],
      ['VERRERIE dist', VERRERIE({ mode: 'distillation' })],
      ['VERRERIE decant', VERRERIE({ mode: 'decantation' })],
      ['FORCES_DOI forces', FORCES_DOI({ mode: 'forces' })],
      ['FORCES_DOI doi', FORCES_DOI({ mode: 'doi' })],
      ['CHRONO', CHRONO()],
      ['OPTIQUE', OPTIQUE()],
      ['ONDE', ONDE()],
      ['CELLULE animale', CELLULE({ mode: 'animale' })],
      ['CELLULE vegetale', CELLULE({ mode: 'vegetale', quiz: true })],
      ['GENETIQUE chr', GENETIQUE({ mode: 'chromosomes', a1: 'A', a2: 'O' })],
      ['GENETIQUE mitose', GENETIQUE({ mode: 'mitose_meiose' })],
      ['CLADO arbre', CLADO({ mode: 'arbre' })],
      ['CLADO emboites', CLADO({ mode: 'emboites' })],
      ['PHYSIO nerveux', PHYSIO({ mode: 'nerveux' })],
      ['PHYSIO alveole', PHYSIO({ mode: 'alveole' })],
      ['PHYSIO muscle', PHYSIO({ mode: 'muscle' })],
      ['PHYSIO cycle', PHYSIO({ mode: 'cycle' })],
      ['PHYSIO immunite', PHYSIO({ mode: 'immunite' })],
      ['GEOLOGIE tecto', GEOLOGIE({ mode: 'tectonique' })],
      ['GEOLOGIE seisme', GEOLOGIE({ mode: 'seisme' })],
      ['GEOLOGIE volcan', GEOLOGIE({ mode: 'volcan' })],
      ['GEOLOGIE serre', GEOLOGIE({ mode: 'serre' })],
      ['PHOTOSYNTH', PHOTOSYNTH()],
      ['CARTE_GEO monde', CARTE_GEO({ mode: 'monde_maritime' })],
      ['CARTE_GEO france', CARTE_GEO({ mode: 'france' })],
      ['CARTE_GEO metropole', CARTE_GEO({ mode: 'metropole' })],
      ['CARTE_GEO peuplement', CARTE_GEO({ mode: 'peuplement' })],
      ['CARTE_GEO ue', CARTE_GEO({ mode: 'ue' })],
      ['CARTE_HIST gf', CARTE_HIST({ mode: 'guerre_froide' })],
      ['CARTE_HIST ww1', CARTE_HIST({ mode: 'ww1' })],
      ['CARTE_HIST 1945', CARTE_HIST({ mode: 'europe_1945' })],
      ['CARTE_HIST colonial', CARTE_HIST({ mode: 'colonial' })],
      ['FRISE_SYNC', FRISE_SYNC({ quiz: true, hideIdx: 1 })],
      ['SYNTAX_FR', SYNTAX_FR({ quiz: true, hideIdx: [1] })],
      ['RECIT_POESIE narratif', RECIT_POESIE({ mode: 'narratif' })],
      ['RECIT_POESIE versif', RECIT_POESIE({ mode: 'versif' })],
      ['RECIT_POESIE figures', RECIT_POESIE({ mode: 'figures' })],
      ['RECIT_POESIE actantiel', RECIT_POESIE({ mode: 'actantiel' })],
      ['TEMPS_FR', TEMPS_FR()],
      ['TENSE_AXIS past', TENSE_AXIS({ mode: 'past_interrupted' })],
      ['TENSE_AXIS pp', TENSE_AXIS({ mode: 'present_perfect' })],
      ['TENSE_AXIS pres', TENSE_AXIS({ mode: 'pres_simple_cont' })],
      ['TENSE_AXIS es_passe', TENSE_AXIS({ mode: 'es_passe' })],
      ['TENSE_AXIS es_futuro', TENSE_AXIS({ mode: 'es_futuro' })],
      ['TENSE_AXIS es_subj', TENSE_AXIS({ mode: 'es_subjuntivo' })],
      ['SYNTAX_LANG wh', SYNTAX_LANG({ mode: 'en_wh' })],
      ['SYNTAX_LANG passive', SYNTAX_LANG({ mode: 'en_passive' })],
      ['SYNTAX_LANG modals', SYNTAX_LANG({ mode: 'en_modals' })],
      ['SYNTAX_LANG gustar', SYNTAX_LANG({ mode: 'es_gustar' })],
      ['SYNTAX_LANG diphth', SYNTAX_LANG({ mode: 'es_diphtongues' })],
      ['SYNTAX_LANG ser', SYNTAX_LANG({ mode: 'es_ser_estar' })],
      ['SYNTAX_LANG por', SYNTAX_LANG({ mode: 'es_por_para' })],
      ['MAP_CULTURE en', MAP_CULTURE({ lang: 'en' })],
      ['MAP_CULTURE es', MAP_CULTURE({ lang: 'es' })],
    ];

    for (const [name, svg] of directOutputs) {
      expect(svg, name).toContain('<svg');
      expect(svg, name).toContain('</svg>');
      expect(svg, name).not.toContain('NaN');
      expect(svg, name).not.toContain('undefined');
    }

    // 3 Chart helpers + aliases
    expect(renderDstLineChart).toBe(svgLineChart);
    expect(renderWeeklyActivityChart).toBe(svgBarChart);
    expect(svgLineChart([], { idPrefix: 'empty-l' })).toContain('Aucun DST');
    const lineOut = svgLineChart(
      [
        { label: 'S1', score: 12.5, tier: 2 },
        { label: 'S2', score: 15.0, tier: 3 },
        { label: 'S3', score: 17.5, tier: 4 },
      ],
      { target: 16, idPrefix: 'dst-chart' }
    );
    expect(lineOut).toContain('Objectif 16/20');
    expect(lineOut).toContain('id="dst-chart-ah"');

    expect(svgBarChart([], { idPrefix: 'empty-b' })).toContain('Aucune donnée');
    const weeklyOut = svgBarChart(
      [
        { label: 'Lun', prog: 4, dst: 2, lesson: 1 },
        { label: 'Mar', segments: [{ value: 3, label: 'FSRS' }] },
      ],
      { title: 'Activité', unit: 'cartes', idPrefix: 'wk' }
    );
    expect(weeklyOut).toContain('Activité');
    expect(weeklyOut).toContain('id="wk-ah"');

    expect(svgMasteryRing(82, { sublabel: 'Maths' })).toContain('82%');
    expect(svgMasteryRing(0)).toContain('stroke-opacity="0"');
    expect(svgMasteryRing(Number.NaN)).toContain('0%');
  });

  it('renders all 12 dynamic V9 generator SVG AST shapes cleanly', () => {
    const generatorAsts: SvgAstNode[] = [
      { $fig: 'TRI', args: [{ v: ['A', 'B', 'C'], s: ['3 cm', '4 cm', '?'] }] },
      { $fig: 'GEOM_PLANE', args: [{ type: 'pythagore', pts: ['B', 'A', 'C'], ab: '6 cm', bc: '8 cm', ac: '?' }] },
      { $fig: 'TRI', args: [{ v: ['A', 'B', 'C'], s: ['?', '12 cm', '13 cm'] }] },
      { $fig: 'THALES', args: [{ mode: 'triangle', am: '3', ab: '9', mn: '4', bc: 'BC = ?', quiz: true }] },
      { $fig: 'S', args: [{ top: ['G:12 V'], bottom: ['L1:4,5 V', 'M:U = ?'] }] },
      { $fig: 'S', args: [{ top: ['G:U = ?'], right: ['Ab:0,25 A'], bottom: ['R:100 Ω'] }] },
      { $fig: 'TRI', args: [{ v: ['A', 'B', 'C'], s: ['', '', ''] }] },
      { $fig: 'GRAPH', args: [{ lines: [{ a: 2, b: -1, color: '#2563eb', quizLabel: 'Droite (d)' }], quiz: true }] },
      { $fig: 'GEOM_PLANE', args: [{ type: 'trigo', pts: ['C', 'A', 'B'], angle: '35°', ab: '5 cm', bc: '?', ac: '' }] },
      { $fig: 'FORCES_DOI', args: [{ mode: 'forces', p: 'P = ?', r: 'R', quiz: true }] },
      { $fig: 'PH_SCALE', args: [{ quiz: true, val: 3 }] },
      { $fig: 'CHAINE_IE', args: [{ quiz: true }] },
      { $fig: 'ALGO_SYN', args: [{ start: 'Début', cond: 'Badge ET non Obstacle ?', yes: 'Ouvrir', no: 'Fermer', quiz: true }] },
    ];

    generatorAsts.forEach((ast, idx) => {
      const html = renderSvgAst(ast, { idPrefix: `gen-${idx}` });
      expect(html).toContain('<svg');
      expect(html).not.toContain('NaN');
      expect(html).not.toContain('undefined');
    });
  });

  it('hardens AST dispatch, P({ extra }), figs raw items, colors, and numeric args against XSS', () => {
    // Unknown / prototype-polluted $fig safely returns ''
    expect(renderSvgAst({ $fig: '__proto__', args: [] })).toBe('');
    expect(renderSvgAst({ $fig: 'constructor', args: [] })).toBe('');
    expect(renderSvgAst({ $fig: 'toString', args: [] })).toBe('');
    expect(renderSvgAst({ $fig: 'NON_EXISTENT', args: [] })).toBe('');

    // Excess recursion depth terminates cleanly
    let nested: SvgAstNode = { $fig: 'SYM', args: ['G'] };
    for (let i = 0; i < 15; i++) {
      nested = { $fig: 'figs', args: [[[nested, `L${i}`]]] };
    }
    expect(renderSvgAst(nested, { maxDepth: 4 })).toBe('');

    // Legitimate single-quoted `p_int` extra preserved
    const legitExtra =
      "<text x='105' y='40' font-size='12' text-anchor='middle' fill='#1d4ed8' font-weight='700' font-family='Arial,sans-serif'>Branche principale</text><text x='22' y='138' font-size='12' text-anchor='middle' fill='#1d4ed8' font-weight='700' font-family='Arial,sans-serif'>Nœud</text>";
    const cleanExtra = sanitizeSvgExtra(legitExtra);
    expect(cleanExtra).toContain('Branche principale');
    expect(cleanExtra).toContain('Nœud');
    expect(cleanExtra).toContain('fill="#1d4ed8"');

    // Malicious extra neutralized
    const evilExtra =
      `<script>alert(1)</script><foreignObject><div>evil</div></foreignObject><text x="10" y="20" onclick="alert(1)" fill="red&quot; onload=&quot;x">Safe</text>`;
    const outP = P({ top: ['G'], rungs: [['L']], extra: evilExtra });
    expect(outP).not.toMatch(/<script/i);
    expect(outP).not.toMatch(/foreignObject/i);
    expect(outP).not.toMatch(/onclick|onload/i);
    expect(outP).toContain('Safe');

    // Crafted AST `figs` rejecting raw HTML strings and escaping captions
    const evilFigs: SvgAstNode = {
      $fig: 'figs',
      args: [
        [
          ['<script>alert(1)</script>', 'evil'],
          [{ $fig: 'SYM', args: ['R'] }, '<img src=x onerror=alert(1)>'],
        ],
      ],
    };
    const renderedFigs = renderSvgAst(evilFigs, { idPrefix: 'evil' });
    expect(renderedFigs).not.toContain('<script');
    expect(renderedFigs).not.toContain('<img');
    expect(renderedFigs).toContain('&lt;img src=x onerror=alert(1)&gt;');

    // Color breakout neutralized
    expect(safeColor('#2563eb', '#000')).toBe('#2563eb');
    expect(safeColor('var(--svg-pal-0, #2563eb)', '#000')).toBe('var(--svg-pal-0, #2563eb)');
    expect(safeColor('" onload="alert(1)', '#000')).toBe('#000');
    const ringOut = svgMasteryRing(50, { color: '" onload="alert(1)' });
    expect(ringOut).not.toContain('onload');
  });
});

/* ============================================================================
 * 3. SANITIZE (18 Static SVGs, 23 [[FIG]], Math Inequalities, XSS Matrix)
 * ============================================================================ */

describe('src/core/sanitize.ts — zero-DOM allowlist sanitizer & math preservation', () => {
  it('preserves ALL 18/18 static <svg> diagrams in 4e maths.json with exact camelCase attributes', () => {
    const mathsChs = PACK_4E.subjects.maths.chapters;
    const staticSvgStrings: string[] = [];
    for (const ch of mathsChs) {
      for (const les of ch.lesson) {
        if (les.html.includes('<svg')) staticSvgStrings.push(les.html);
      }
      for (const dst of ch.dsts) {
        for (const q of dst.questions) {
          if (q.prompt.includes('<svg')) staticSvgStrings.push(q.prompt);
        }
      }
    }
    expect(staticSvgStrings.length).toBeGreaterThanOrEqual(18);

    for (const html of staticSvgStrings) {
      const out = sanitizeRichText(html);
      expect(out).toContain('<svg');
      expect(out).toContain('viewBox="');
      expect(out).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(out).not.toContain('viewbox="'); // camelCase preserved!
      expect(out).toBe(sanitizeRichText(out)); // idempotent
    }

    // Verify marker + local url(#tv) preserved in m4_transfo
    const transfoCh = mathsChs.find((c) => c.id === 'm4_transfo');
    expect(transfoCh).toBeDefined();
    const transfoOut = sanitizeRichText(transfoCh!.lesson[0]!.html);
    expect(transfoOut).toContain('refX="');
    expect(transfoOut).toContain('markerWidth="');
    expect(transfoOut).toContain('marker-end="url(#tv)"');
  });

  it('expands ALL 23/23 [[FIG:<id>]] tokens in phys.json cleanly with zero leakage', () => {
    const physChs = PACK_4E.subjects.phys.chapters;
    let expandedCount = 0;

    for (const ch of physChs) {
      for (const les of ch.lesson) {
        const matches = [...les.html.matchAll(/\[\[FIG:([a-zA-Z0-9_-]+)\]\]/g)];
        if (matches.length > 0) {
          expandedCount += matches.length;
          const out = sanitizeRichText(les.html, les.inlineFigs, { idPrefix: ch.id });
          expect(out).not.toContain('[[FIG:');
          expect(out).toContain('<svg');
        }
      }
      for (const dst of ch.dsts) {
        for (const q of dst.questions) {
          if (q.inlineFigs && Array.isArray(q.items)) {
            for (const item of q.items) {
              if (Array.isArray(item) && item[0].includes('[[FIG:')) {
                expandedCount += 1;
                const out = sanitizeRichText(item[0], q.inlineFigs, { idPrefix: q.id });
                expect(out).not.toContain('[[FIG:');
                expect(out).toContain('<svg');
              }
            }
          }
        }
      }
    }
    expect(expandedCount).toBeGreaterThanOrEqual(23);
  });

  it('preserves 4e stacked fractions, overlines, tables, and mathematical inequalities', () => {
    const fracHtml =
      '<span style="display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;font-size:.92em;margin:0 2px;line-height:1.15"><span style="border-bottom:1.5px solid currentColor;padding:0 3px">AC</span><span style="padding:0 3px">2</span></span>';
    const outFrac = sanitizeRichText(fracHtml);
    expect(outFrac).toContain('display:inline-flex');
    expect(outFrac).toContain('border-bottom:1.5px solid currentColor');
    expect(outFrac).toContain('>AC<');

    expect(sanitizeRichText('<span style="text-decoration:overline">A</span>')).toBe(
      '<span style="text-decoration:overline">A</span>'
    );
    expect(
      sanitizeRichText('<table class="t"><tr><th style="width:24%" scope="col">Qui ?</th><td colspan="2" rowspan="5">X</td></tr></table>')
    ).toContain('colspan="2" rowspan="5"');

    // Math inequalities in BOTH sanitizeRichText and stripHtml
    const mathCases: Array<[string, string, string]> = [
      ['−3 < −2,5 < 0,5 < 1', '−3 &lt; −2,5 &lt; 0,5 &lt; 1', '−3 < −2,5 < 0,5 < 1'],
      ['score < 10', 'score &lt; 10', 'score < 10'],
      ['<b>3/4 < 5/6</b>', '<b>3/4 &lt; 5/6</b>', '3/4 < 5/6'],
      ['10 > 10', '10 &gt; 10', '10 > 10'],
      ['e>ie', 'e&gt;ie', 'e>ie'],
      ['>= 2', '&gt;= 2', '>= 2'],
      ['présent->imparfait', 'présent-&gt;imparfait', 'présent->imparfait'],
      ['4000 W > 3680 W', '4000 W &gt; 3680 W', '4000 W > 3680 W'],
      ['a<b && c>d', 'a&lt;b &amp;&amp; c&gt;d', 'a<b && c>d'],
      ['0<x<1', '0&lt;x&lt;1', '0<x<1'],
    ];
    for (const [input, expectedRich, expectedPlain] of mathCases) {
      expect(sanitizeRichText(input)).toBe(expectedRich);
      expect(stripHtml(input)).toBe(expectedPlain);
    }

    // Safe entity preservation without double-encoding or tag decoding
    expect(sanitizeRichText('(&ge; 13 ans) &amp; x &lt;script&gt;')).toBe(
      '(&ge; 13 ans) &amp; x &lt;script&gt;'
    );
    expect(plainTitle('Le XVIII<sup>e</sup> siècle')).toBe('Le XVIIIᵉ siècle');
    expect(esc(`a < b & "c" 'd'`)).toBe('a &lt; b &amp; &quot;c&quot; &#39;d&#39;');
    expect(escapeHtml).toBe(esc);
  });

  it('neutralizes exhaustive XSS attack vectors, entity obfuscation, CSS exploits, and prototype FIG tokens', () => {
    const vectors = [
      '<script>alert(1)</script><p>ok</p>',
      '<scr<script>ipt>alert(1)</script>ok',
      '<img src=x onerror=alert(1)>ok',
      '<svg onload=alert(1)><circle cx="5" cy="5" r="3"/></svg>',
      '<svg/onload=alert(1)><rect width="10" height="10"/></svg>',
      '<svg><script>alert(1)</script></svg>',
      '<svg><foreignObject><div onclick=alert(1)>pwn</div></foreignObject></svg>',
      '<svg><animate onbegin=alert(1) attributeName=x></animate></svg>',
      '<svg><use href="javascript:alert(1)"/></svg>',
      '<a href="javascript:alert(1)">click</a>',
      '<iframe src="data:text/html,<script>alert(1)</script>">hidden</iframe>',
      '<span style="background:url(javascript:alert(1));width:expression(alert(1));@import \'x\'">ok</span>',
      '<span style="width:&#101;xpression(alert(1))">ok</span>',
      '<b on&#99;lick="alert(1)">bold</b>',
      '<svg><line marker-end="url(https://evil.com/x.svg#a)" x1="0" y1="0" x2="10" y2="10"/></svg>',
      '<title>hidden title</title>ok',
      '[[FIG:__proto__]][[FIG:constructor]][[FIG:unknown]]⟦alert(1)⟧ok',
    ];

    for (const payload of vectors) {
      const out = sanitizeRichText(payload, { valid: { $fig: 'SYM', args: ['G'] } });
      expect(out, payload).not.toMatch(/<script|<iframe|<img|<foreignObject|<animate|<use|<a\b/i);
      expect(out, payload).not.toMatch(/\son[a-z]+\s*=/i);
      expect(out, payload).not.toMatch(/javascript:|vbscript:|data:text|expression\(|@import|evil\.com/i);
      expect(out, payload).not.toContain('alert(1)');
      expect(out, payload).not.toContain('pwn');
      expect(out, payload).not.toContain('hidden title');
      expect(out, payload).not.toContain('[[FIG:');
      expect(out, payload).not.toContain('⟦');
    }

    // <title> IS preserved strictly inside <svg> namespace
    expect(sanitizeSvgFragment('<svg><title>Graph</title><circle cx="5" cy="5" r="2"/></svg>')).toBe(
      '<svg><title>Graph</title><circle cx="5" cy="5" r="2"/></svg>'
    );

    // sanitizeInlineHtml strips attributes and dangerous tags while preserving inline formatting
    expect(sanitizeInlineHtml('<b onclick="alert(1)">2<sup>3</sup> < 10</b><script>x</script>')).toBe(
      '<b>2<sup>3</sup> &lt; 10</b>'
    );
  });
});

/* ============================================================================
 * 4. SPEECH (Voice Scoring, Clamping, Injectable Provider & Offline Fallback)
 * ============================================================================ */

describe('src/core/speech.ts — local-first Web Speech wrapper & IPA/transcript fallback', () => {
  function makeMockProvider(opts: {
    supported?: boolean;
    voices?: SpeechVoiceLike[];
    onSpeak?: (u: SpeechUtteranceLike) => void;
    throwOnSpeak?: boolean;
  }): { provider: SpeechProvider; spoken: SpeechUtteranceLike[]; triggerVoicesChanged: () => void; cancelCount: () => number } {
    const spoken: SpeechUtteranceLike[] = [];
    let cancels = 0;
    const listeners = new Set<() => void>();
    const provider: SpeechProvider = {
      isSupported: () => opts.supported ?? true,
      getVoices: () => opts.voices ?? [],
      cancel: () => {
        cancels += 1;
      },
      createUtterance: (text: string): SpeechUtteranceLike => ({
        text,
        lang: '',
        rate: 1,
        pitch: 1,
        voice: null,
        onend: null,
        onerror: null,
      }),
      speak: (u: SpeechUtteranceLike) => {
        spoken.push(u);
        if (opts.throwOnSpeak) {
          throw new Error('synth crash');
        }
        opts.onSpeak?.(u);
      },
      onVoicesChanged: (cb: () => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    };
    return {
      provider,
      spoken,
      cancelCount: () => cancels,
      triggerVoicesChanged: () => listeners.forEach((cb) => cb()),
    };
  }

  it('ranks voices by exact V9 weights (region, preferred locale, localService, quality name, default)', () => {
    const voices: SpeechVoiceLike[] = [
      { name: 'Generic AU', lang: 'en-AU', voiceURI: 'au', localService: false, default: false },
      { name: 'US Voice', lang: 'en-US', voiceURI: 'us', localService: true, default: true },
      { name: 'Daniel', lang: 'en-GB', voiceURI: 'gb-daniel', localService: true, default: false },
      { name: 'Basic GB', lang: 'en-GB', voiceURI: 'gb-basic', localService: false, default: false },
      { name: 'ES MX', lang: 'es-MX', voiceURI: 'es-mx', localService: true },
      { name: 'Monica', lang: 'es-ES', voiceURI: 'es-monica', localService: true },
      { name: 'FR CA', lang: 'fr-CA', voiceURI: 'fr-ca', localService: true },
      { name: 'Thomas', lang: 'fr-FR', voiceURI: 'fr-thomas', localService: true },
    ];

    expect(scoreVoice(voices[2]!, 'en-gb', 'en')).toBe(100 + 50 + 5 + 2);
    expect(scoreVoice(voices[1]!, 'en', 'en')).toBe(30 + 5 + 1);

    const mock = makeMockProvider({ voices });
    const enRanked = getVoicesForLang('en', mock.provider);
    expect(enRanked.map((v) => v.voiceURI)).toEqual(['gb-daniel', 'gb-basic', 'us', 'au']);
    expect(getVoicesForLang('es', mock.provider).map((v) => v.voiceURI)).toEqual(['es-monica', 'es-mx']);
    expect(getVoicesForLang('fr', mock.provider).map((v) => v.voiceURI)).toEqual(['fr-thomas', 'fr-ca']);
  });

  it('clamps rate and pitch, honors voiceURI, and always returns transcript + IPA fallback', () => {
    expect(DEFAULT_LANG_TAGS).toEqual({ en: 'en-GB', es: 'es-ES', fr: 'fr-FR' });

    const voices: SpeechVoiceLike[] = [
      { name: 'Daniel', lang: 'en-GB', voiceURI: 'gb-1', localService: true },
      { name: 'Samantha', lang: 'en-US', voiceURI: 'us-1', localService: true },
    ];
    const mock = makeMockProvider({ voices });

    const res = speakText('Hello world', 'en', {
      rate: 99,
      pitch: 0.1,
      voiceURI: 'us-1',
      transcript: 'Hello world!',
      ipa: '/həˈləʊ wɜːld/',
      provider: mock.provider,
    });
    expect(res.spoken).toBe(true);
    expect(res.supported).toBe(true);
    expect(res.fallback).toBe(false);
    expect(res.fallbackMessage).toBe('');
    expect(res.rate).toBe(2.0);
    expect(res.pitch).toBe(0.5);
    expect(res.voice?.voiceURI).toBe('us-1');
    expect(res.transcript).toBe('Hello world!');
    expect(res.ipa).toBe('/həˈləʊ wɜːld/');
    expect(mock.cancelCount()).toBe(1);

    // Supported but 0 voices -> fallback banner true, transcript/IPA intact
    const emptyMock = makeMockProvider({ supported: true, voices: [] });
    const statusEmpty = getSpeechStatus('es', emptyMock.provider);
    expect(statusEmpty).toEqual({
      supported: true,
      hasVoice: false,
      voiceCount: 0,
      fallbackMessage: FALLBACK_MESSAGE,
    });
    const resEmpty = speakText('Hola', 'es', { ipa: '/ˈola/', provider: emptyMock.provider });
    expect(resEmpty.spoken).toBe(true);
    expect(resEmpty.fallback).toBe(true);
    expect(resEmpty.fallbackMessage).toBe(FALLBACK_MESSAGE);
    expect(resEmpty.transcript).toBe('Hola');
    expect(resEmpty.ipa).toBe('/ˈola/');

    // Unsupported -> never throws, returns structured fallback with transcript + IPA
    const unsup = makeMockProvider({ supported: false });
    let errCaptured = '';
    const resUnsup = speakText('Good morning', 'en', {
      ipa: '/ɡʊd ˈmɔːnɪŋ/',
      provider: unsup.provider,
      onError: (r) => {
        errCaptured = r.reason ?? '';
      },
    });
    expect(resUnsup.spoken).toBe(false);
    expect(resUnsup.supported).toBe(false);
    expect(resUnsup.fallback).toBe(true);
    expect(resUnsup.reason).toBe('unsupported');
    expect(resUnsup.transcript).toBe('Good morning');
    expect(resUnsup.ipa).toBe('/ɡʊd ˈmɔːnɪŋ/');
    expect(errCaptured).toBe('unsupported');

    // Sync error & throwing speak
    const syncErrMock = makeMockProvider({
      voices,
      onSpeak: (u) => u.onerror?.({ error: 'audio-busy' }),
    });
    expect(speakText('Test', 'en', { provider: syncErrMock.provider }).reason).toBe('audio-busy');

    const crashMock = makeMockProvider({ voices, throwOnSpeak: true });
    expect(speakText('Test', 'en', { provider: crashMock.provider }).reason).toBe('synthesis-failed');

    // Empty text
    expect(speakText('   ', 'en', { provider: mock.provider }).reason).toBe('empty');

    // Global provider lifecycle + onVoicesChanged + stopSpeech + resetSpeechCache
    setSpeechProvider(mock.provider);
    try {
      expect(isSpeechSupported()).toBe(true);
      expect(refreshVoices()).toHaveLength(2);
      let updates = 0;
      const unsub = onVoicesChanged(() => {
        updates += 1;
      });
      mock.triggerVoicesChanged();
      expect(updates).toBe(1);
      unsub();
      mock.triggerVoicesChanged();
      expect(updates).toBe(1);
      stopSpeech();
      expect(mock.cancelCount()).toBe(2);
    } finally {
      resetSpeechCache();
      setSpeechProvider(null);
    }
  });
});

/* ============================================================================
 * 5. CONTENT INDEX (323 DAG, 262 Methods, Enrichment, Search, Safe Packs)
 * ============================================================================ */

describe('src/core/content-index.ts — 323-node DAG, search & prototype-safe pack overlay', () => {
  it('indexes all 4e subjects, chapters, 323 notions, 262 methods, 262 rules & 42 enrichment cards', () => {
    expect(getSubjects()).toHaveLength(8);
    expect(getSubject('maths')?.chapters).toHaveLength(19);
    expect(getSubject('__proto__')).toBeNull();
    expect(getChapters()).toHaveLength(68);
    expect(getChapters({ subjectId: 'hg', subDomain: 'emc' }).length).toBeGreaterThanOrEqual(2);
    expect(getChapter('m_pyth')?.plainTitle).toContain('Pythagore');
    expect(getNotions()).toHaveLength(323);
    expect(getNotions({ includePrereqRefs: false })).toHaveLength(182);
    expect(getNotionsForChapter('m_pyth').length).toBeGreaterThan(0);

    expect(getMethods().length).toBeGreaterThanOrEqual(262);
    expect(getMethodsForChapter('m_pyth').length).toBeGreaterThan(0);
    expect(getMethod('m_pyth:m0')?.chapterId).toBe('m_pyth');
    expect(getRules().length).toBeGreaterThanOrEqual(262);

    expect(getFadingCards()).toHaveLength(68);
    expect(getFadingCard(getFadingCards()[0]!.id)).not.toBeNull();
    expect(getPaperPencilCards()).toHaveLength(68);
    expect(getPaperPencilCard(getPaperPencilCards()[0]!.id)).not.toBeNull();

    expect(getLanguageData().enIrregularVerbs.verbs).toHaveLength(115);
    expect(getMeta().grade).toBe('4e');
    expect(getContentIndex().getChapter('m_pyth')?.id).toBe('m_pyth');
  });

  it('resolves deepest 4e prereq chain (hg.4.emc_medias: depth 10 / 21 ancestors), reverse dependents & cycles safely', () => {
    const chain = getPrerequisiteChain('hg.4.emc_medias');
    expect(chain).toHaveLength(21);
    expect(chain.some((n) => n.id === 'hg.6.preh_evol')).toBe(true);
    expect(getPrerequisiteChain('hg.4.emc_medias', { maxDepth: 0 })).toEqual([]);

    // Reverse edge consistency across ALL 323 notions
    for (const notion of getNotions()) {
      for (const prereq of getPrerequisites(notion.id)) {
        const deps = getDependents(prereq.id);
        expect(deps.some((d) => d.id === notion.id)).toBe(true);
      }
    }

    // Synthetic cyclic graph (self-loop + 2-cycle + 3-cycle + diamond)
    const cyclicNotions: NotionNode[] = [
      { id: 'n.a', subjectId: 'maths', level: '4e', chapterId: 'm_pyth', label: 'A', prereqs: ['n.a', 'n.b', 'n.c'], isPrereqRef: false },
      { id: 'n.b', subjectId: 'maths', level: '4e', chapterId: 'm_pyth', label: 'B', prereqs: ['n.a', 'n.d'], isPrereqRef: false },
      { id: 'n.c', subjectId: 'maths', level: '4e', chapterId: 'm_pyth', label: 'C', prereqs: ['n.d'], isPrereqRef: false },
      { id: 'n.d', subjectId: 'maths', level: '4e', chapterId: 'm_pyth', label: 'D', prereqs: ['n.b', 'dangling.x'], isPrereqRef: false },
    ];
    const syntheticPack: GradePack = {
      ...PACK_4E,
      notions: cyclicNotions,
    };
    const idx = createContentIndex({ gradePack: syntheticPack, languageBank: LANG_BANK });
    expect(idx.getPrerequisites('n.a').map((n) => n.id)).toEqual(['n.b', 'n.c']);
    expect(idx.getPrerequisiteChain('n.a').map((n) => n.id)).toEqual(['n.b', 'n.c', 'n.d']);
    expect(idx.getDependents('n.d').map((n) => n.id).sort()).toEqual(['n.b', 'n.c']);
  });

  it('performs instant offline French search across chapters, methods, notions, rules, glossary & verbs', () => {
    expect(toSearchKey('Le XVIII<sup>e</sup> siècle & cœur')).toBe('le xviiie siecle coeur');

    const pythTitle = getChapter('m_pyth')!.plainTitle;
    const exactChapter = searchContent(pythTitle);
    expect(exactChapter.length).toBeGreaterThan(0);
    expect(exactChapter[0]!.type).toBe('chapter');
    expect(exactChapter[0]!.id).toBe('m_pyth');

    const pythResults = searchContent('pythagore');
    expect(pythResults.some((r) => r.type === 'chapter' && r.id === 'm_pyth')).toBe(true);
    expect(pythResults.some((r) => r.type === 'notion')).toBe(true);
    expect(pythResults.some((r) => r.type === 'method')).toBe(true);
    expect(pythResults.some((r) => r.type === 'glossary')).toBe(true);

    // Method search (for M3 blocker-triage)
    const methodResults = searchAll('hypoténuse', { types: ['method'] });
    expect(methodResults.length).toBeGreaterThan(0);
    expect(methodResults.every((r) => r.type === 'method')).toBe(true);

    // Ligature & superscript folding
    expect(searchAll('coeur').length).toBeGreaterThan(0);
    expect(searchAll('xviiie').length).toBeGreaterThan(0);

    // Irregular verb search
    const verbRes = searchAll('went', { types: ['irregularVerb'] });
    expect(verbRes.some((r) => r.verb?.base === 'go')).toBe(true);

    // Edge limits & punctuation
    expect(searchAll('!!!')).toEqual([]);
    expect(searchAll('pythagore', { limit: 0 })).toEqual([]);
    expect(searchAll('pythagore', { limit: 3 })).toHaveLength(3);
  });

  it('applies user class packs safely without mutating built-ins and blocks prototype pollution', () => {
    const idx = createContentIndex({ grade: '4e' });
    const baseChapterCount = idx.getChapters().length;
    const baseMathsCount = PACK_4E.subjects.maths.chapters.length;

    const customChapter: Chapter = {
      ...PACK_4E.subjects.maths.chapters[0]!,
      id: 'm_custom_test',
      subjectId: 'maths',
      title: 'Chapitre Bonus Vecteurs',
      theme: 'Géométrie avancée',
      synth: {
        rules: [{ kind: 'rule', title: 'Règle Vecteur', body: 'Relation de Chasles' }],
        methods: [
          {
            id: 'm_custom_test:m0',
            chapterId: 'm_custom_test',
            subjectId: 'maths',
            ifAsked: 'Additionner deux vecteurs',
            method: 'Appliquer Chasles',
            trap: 'Sens de la flèche',
          },
        ],
      },
    };

    const userPack: UserClassPack = {
      id: 'pack-1',
      name: 'Pack Prof',
      importedAt: Date.now(),
      updatedAt: Date.now(),
      chapters: [customChapter],
    };

    // Include prototype-pollution attack payload
    const maliciousPack = {
      name: 'Evil',
      subjects: [
        { id: '__proto__', chapters: [{ ...customChapter, id: 'polluted' }] },
        { id: 'constructor', chapters: [{ ...customChapter, id: 'polluted2' }] },
        { id: 'maths', chapters: [{ ...customChapter, id: '__proto__' }] },
      ],
    };

    idx.applyUserPacks([userPack, maliciousPack]);
    expect(idx.getChapters()).toHaveLength(baseChapterCount + 1);
    expect(idx.getChapter('m_custom_test')?.title).toBe('Chapitre Bonus Vecteurs');
    expect(idx.getMethod('m_custom_test:m0')?.ifAsked).toBe('Additionner deux vecteurs');
    expect(idx.searchAll('Chasles').length).toBeGreaterThan(0);

    // Zero prototype pollution & zero mutation of built-in pack
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(idx.getChapter('polluted')).toBeNull();
    expect(idx.getChapter('__proto__')).toBeNull();
    expect(PACK_4E.subjects.maths.chapters).toHaveLength(baseMathsCount);

    // Restoring empty packs restores exact baseline
    idx.reloadUserPacks([]);
    expect(idx.getChapters()).toHaveLength(baseChapterCount);
    expect(idx.getChapter('m_custom_test')).toBeNull();
  });
});

/* ============================================================================
 * 6. GRADING (All 9 Types, 287 typicalErrors & 7 Misconception Detectors)
 * ============================================================================ */

describe('src/core/grading.ts — 9 question types, 287 typicalErrors & 7 misconception detectors', () => {
  it('matches V9 formatting utilities', () => {
    expect(gcd(-24, 36)).toBe(12);
    expect(simplifyFrac(6, -9)).toEqual([-2, 3]);
    expect(simplifyFrac(5, 0)).toEqual([1, 0]);
    expect(fmtNum(-3.5, 2)).toBe('−3,5');
    expect(fmt(0.12345)).toBe('0,1235');
    expect(fracStr(-4, 6)).toBe('−2/3');
    expect(fracStr(8, 2)).toBe('4');
    expect(noAcc('Éléphant')).toBe('Elephant');
    expect(nrm("  L’élève  a   réussi ! ")).toBe("l'élève a réussi");
    expect(normalizeText("L’été !")).toBe("l'ete");
    expect(score20(15, 20)).toBe(15);
    expect(score20(3, 0)).toBe(0);
  });

  it('grades all 9 canonical question types (including Record & Array cloze gaps and tol: 0)', () => {
    // 1. qcm
    const qcm = normalizeQuestion({
      t: 'qcm',
      q: '2 + 2 =',
      o: ['3', '4', '5'],
      a: 1,
      x: '2+2=4',
      typicalErrors: { '5': 'Tu as ajouté 1 de trop.' },
    });
    expect(normalizeQuestion(qcm)).toEqual(qcm); // idempotent
    expect(gradeQuestion(qcm, 1).correct).toBe(true);
    expect(gradeQuestion(qcm, 2).diagnostic).toBe('Tu as ajouté 1 de trop.');

    // 2. tf (boolean and index)
    const tf = normalizeQuestion({ t: 'tf', q: 'La Terre est ronde.', a: true, x: 'Oui.' });
    expect(gradeQuestion(tf, true).correct).toBe(true);
    expect(gradeQuestion(tf, 0).correct).toBe(true);
    expect(gradeQuestion(tf, false).correct).toBe(false);

    // 3. multi
    const multi = normalizeQuestion({
      t: 'multi',
      q: 'Nombres pairs',
      o: ['1', '2', '3', '4'],
      a: [1, 3],
      x: '2 et 4',
    });
    expect(gradeQuestion(multi, [3, 1]).correct).toBe(true);
    expect(gradeQuestion(multi, [1]).correct).toBe(false);
    expect(gradeQuestion(multi, [1, 'bad']).correct).toBe(false);

    // 4. num (exact tol: 0, French commas, Unicode minus, prefix currency, compound units, split exp rejection)
    const emcTol0 = findQuestionById('emc4_lib:q0'); // answer 1905, tolerance 0
    expect(emcTol0.tolerance).toBe(0);
    expect(gradeQuestion(emcTol0, '1905').correct).toBe(true);
    expect(gradeQuestion(emcTol0, '1905,0001').correct).toBe(false);

    expect(parseNumericInput('−12,5 km/h.')?.value).toBe(-12.5);
    expect(parseNumericInput('€12,50')?.unit).toBe('€');
    expect(parseNumericInput('-€5')?.value).toBe(-5);
    expect(parseNumericInput('1 e 3')).toBeNull();
    expect(parseNumericInput('2.5e-4')?.value).toBeCloseTo(0.00025);
    expect(parseExpectedNum({ answer: '6/4' })).toEqual({
      value: 1.5,
      v: 1.5,
      p: 3,
      q: 2,
      isFraction: true,
      isInteger: false,
    });

    // 5. text (exact vs accent-only partial credit)
    const txt = normalizeQuestion({ t: 'text', q: 'Capitale', a: ['été'], x: 'été' });
    expect(gradeQuestion(txt, 'Été !').status).toBe('good');
    expect(gradeQuestion(txt, 'ete').status).toBe('part');
    expect(gradeQuestion(txt, 'hiver').status).toBe('bad');

    // 6. match (autoChoices + materialized RHS shuffle)
    const matchQ = prepareQuestion(
      {
        type: 'match',
        prompt: 'Relie',
        items: [
          ['A', '1'],
          ['B', '2'],
          ['C', '3'],
          ['D', '4'],
        ],
        choices: ['1', '2', '3', '4'],
        answer: null,
        explanation: 'ok',
        tier: 1,
        notionId: 'n',
        chapterId: 'c',
        subjectId: 'maths',
        id: 'm1',
      },
      42
    );
    expect(matchQ._c).toHaveLength(4);
    expect(gradeQuestion(matchQ, ['1', '2', '3', '4']).status).toBe('good');
    expect(gradeQuestion(matchQ, ['1', '2', 'X', 'X']).status).toBe('part');

    // 7. order
    const orderQ = prepareQuestion(
      {
        t: 'order',
        q: 'Classe',
        i: ['Premier', 'Deuxième', 'Troisième'],
        x: 'ordre',
      },
      7
    );
    expect(gradeQuestion(orderQ, orderQ._o).status).toBe('good');

    // 8. cloze — BOTH real 4e Record gaps (6 standalone gaps with wordBank) AND legacy V9 Array gaps
    const realCloze = findQuestionById('a_kill_rumours_202611:d0:q0');
    expect(realCloze).toBeDefined();
    expect(questionPoints(realCloze)).toBe(6);
    const allCorrectAnswers: Record<string, string> = {};
    for (const [gid, spec] of Object.entries(realCloze!.gaps!)) {
      allCorrectAnswers[gid] = Array.isArray(spec.answer) ? spec.answer[0]! : spec.answer;
    }
    const clozeFull = gradeQuestion(realCloze!, allCorrectAnswers);
    expect(clozeFull.correct).toBe(true);
    expect(clozeFull.cloze?.correctCount).toBe(6);

    const legacyArrayCloze = {
      t: 'cloze',
      q: 'Fill',
      gaps: [
        { id: 1, answer: 'went', explanation: 'past' },
        { id: 2, answers: ['seen', 'saw'], explanation: 'verb' },
      ],
    };
    const clozeLegacyRes = gradeCloze(legacyArrayCloze, { '1': 'went', '2': 'wrong' }, { '2': true });
    expect(clozeLegacyRes.status).toBe('good');
    expect(clozeLegacyRes.correctCount).toBe(2);

    // 9. essay & computeRubricScore
    const realEssay = PACK_4E.subjects.fr.chapters
      .find((ch) => ch.id === 'f_paragraphe_argumente_202611')
      ?.dsts[0]?.questions.find((q) => q.type === 'essay');
    expect(realEssay).toBeDefined();
    expect(gradeQuestion(realEssay!, 'Mon texte rédigé...').status).toBe('pending');
    const maxScores = realEssay!.rubric!.map((r) => r.max);
    const essayGraded = gradeQuestion(realEssay!, { text: 'Mon texte', manualScores: maxScores });
    expect(essayGraded.correct).toBe(true);
    expect(essayGraded.rubricResult?.score20).toBe(20);
    expect(
      computeRubricScore(realEssay!.rubric, { [realEssay!.rubric![0]!.label]: 2 }).complete
    ).toBe(false);
  });

  it('preserves and matches ALL 287/287 typicalErrors (542 entries) including shuffled QCM and accent-only diffs', () => {
    const grammarBank: GrammarRulesBank = LANG_BANK.grammarRules;
    let exercisesWithTypical = 0;
    let totalEntriesMatched = 0;

    for (const rule of grammarBank.rules) {
      for (let ei = 0; ei < rule.exercises.length; ei++) {
        const ex = rule.exercises[ei]!;
        if (!ex.typicalErrors || Object.keys(ex.typicalErrors).length === 0) continue;
        exercisesWithTypical += 1;

        const normalized = normalizeQuestion({
          ...ex,
          ruleId: rule.id,
          lang: rule.lang,
          chapterId: rule.chapterId,
          subjectId: rule.lang,
        });
        expect(normalized.typicalErrors).toEqual(ex.typicalErrors);
        expect(normalized.ruleId).toBe(rule.id);

        for (const [wrongKey, expectedMsg] of Object.entries(ex.typicalErrors)) {
          let userAns: unknown = wrongKey;
          if (normalized.type === 'qcm' && Array.isArray(normalized.opts)) {
            const idx = normalized.opts.indexOf(wrongKey);
            expect(idx, `${rule.id}#${ei} key "${wrongKey}"`).toBeGreaterThanOrEqual(0);
            userAns = idx;
          }
          const res = gradeQuestion(normalized, userAns);
          expect(res.correct, `${rule.id}#${ei} "${wrongKey}" should not be good`).toBe(false);
          expect(res.misconceptionCode, `${rule.id}#${ei} "${wrongKey}"`).toBe(
            'grammar_typical_error'
          );
          expect(res.diagnostic, `${rule.id}#${ei} "${wrongKey}"`).toBe(expectedMsg);
          expect(explainGrammarError(normalized, userAns)).toBe(expectedMsg);
          totalEntriesMatched += 1;
        }
      }
    }

    expect(exercisesWithTypical).toBe(287);
    expect(totalEntriesMatched).toBe(542);

    // Verify QCM shuffling invariance (`prepareQuestion` keeps option indices aligned!)
    const sampleQcmRule = grammarBank.rules.find((r) =>
      r.exercises.some((e) => e.t === 'qcm' && e.typicalErrors)
    )!;
    const sampleEx = sampleQcmRule.exercises.find((e) => e.t === 'qcm' && e.typicalErrors)!;
    const prepped = prepareQuestion(sampleEx, 1337);
    const [firstErrKey, firstErrMsg] = Object.entries(sampleEx.typicalErrors!)[0]!;
    const origWrongIdx = prepped.opts!.indexOf(firstErrKey);
    expect(gradeQuestion(prepped, origWrongIdx).diagnostic).toBe(firstErrMsg);

    // Explicit verification of the 2 accent-only diffs ('Damelo' and 'claires et fraiches')
    const esEnclise = grammarBank.rules.find((r) => r.id === 'es_pronoms_enclise')!;
    const dameloEx = esEnclise.exercises.find((e) => e.typicalErrors && 'Damelo' in e.typicalErrors)!;
    const dameloRes = gradeQuestion(dameloEx, 'Damelo');
    expect(dameloRes.status).toBe('part');
    expect(dameloRes.misconceptionCode).toBe('grammar_typical_error');
    expect(dameloRes.diagnostic).toContain('Dámelo');

    const frAccords = grammarBank.rules.find((r) => r.id === 'fr_accords_sv_gn')!;
    const fraichesEx = frAccords.exercises.find(
      (e) => e.typicalErrors && 'claires et fraiches' in e.typicalErrors
    )!;
    const fraichesRes = gradeQuestion(fraichesEx, 'claires et fraiches');
    expect(fraichesRes.status).toBe('part');
    expect(fraichesRes.misconceptionCode).toBe('grammar_typical_error');
    expect(fraichesRes.diagnostic).toContain('fraîches');
  });

  it('triggers all 7 non-grammar misconception detectors accurately with zero false positives', () => {
    // 1. unsimplified_fraction
    const irrQ = normalizeQuestion({
      t: 'num',
      q: 'Calcule 1/4 + 1/4',
      a: '1/2',
      irr: true,
      x: '2/4 = 1/2',
    });
    const resFrac = gradeQuestion(irrQ, '2/4');
    expect(resFrac.correct).toBe(false);
    expect(resFrac.status).toBe('part');
    expect(resFrac.misconceptionCode).toBe('unsimplified_fraction');
    expect(resFrac.diagnostic).toContain('2');
    // Decimal rejected as bad (not unsimplified_fraction)
    expect(gradeQuestion(irrQ, '0.5').misconceptionCode).toBeUndefined();
    // Integer expected with irr: true
    const irrInt = normalizeQuestion({ t: 'num', q: '6/2', a: '3', irr: true, x: '3' });
    const resIntFrac = gradeQuestion(irrInt, '6/2');
    expect(resIntFrac.status).toBe('part');
    expect(resIntFrac.misconceptionCode).toBe('unsimplified_fraction');
    expect(resIntFrac.diagnostic).toContain('entier');

    // 2. sign_error (num & real 4e QCM m_pow:q1)
    const relQ = normalizeQuestion({ t: 'num', q: '(-3) × 4', a: -12, x: '-12' });
    expect(gradeQuestion(relQ, '12').misconceptionCode).toBe('sign_error');
    expect(gradeQuestion(relQ, '10').misconceptionCode).toBeUndefined();

    const powQ1 = findQuestionById('m_pow:q1'); // −3² = −9 vs 9
    const wrongIdxPow = powQ1.opts!.findIndex((o) => stripHtml(o).trim() === '9');
    expect(wrongIdxPow).toBeGreaterThanOrEqual(0);
    expect(gradeQuestion(powQ1, wrongIdxPow).misconceptionCode).toBe('sign_error');

    // 3. pythagoras_missing_sqrt (positive on real 4e m_pyth:q11 & m_pyth:q6; zero-FP on m_5e:q1 & m_pyth:q8)
    const pythQ11 = findQuestionById('m_pyth:q11'); // 3-4-5 right triangle, 25 vs 5
    const idx25 = pythQ11.opts!.findIndex((o) => stripHtml(o).includes('25'));
    expect(gradeQuestion(pythQ11, idx25).misconceptionCode).toBe('pythagoras_missing_sqrt');

    const pythQ6 = findQuestionById('m_pyth:q6'); // 48² + 27² = 3033 -> 55.1
    expect(gradeQuestion(pythQ6, '3033').misconceptionCode).toBe('pythagoras_missing_sqrt');

    const m5eQ1 = findQuestionById('m_5e:q1');
    expect(diagnoseMisconception(m5eQ1, 0, 'bad')?.code).not.toBe('pythagoras_missing_sqrt');
    const pythQ8 = findQuestionById('m_pyth:q8'); // "Calcule 12² + 16²" (no sqrt asked!)
    expect(gradeQuestion(pythQ8, '160000').misconceptionCode).not.toBe('pythagoras_missing_sqrt');

    // 4. pythagoras_hyp_leg_swap (both hypotenuse and leg directions)
    const hypQ = normalizeQuestion({
      t: 'num',
      q: 'Triangle rectangle de côtés 6 cm et 8 cm. Calcule l’hypoténuse.',
      a: 10,
      u: 'cm',
      x: '6² + 8² = 36 + 64 = 100, √100 = 10 cm.',
      notionId: 'm.4.pyth_hyp',
      chapterId: 'm_pyth',
      subjectId: 'maths',
    });
    const wrongSub = gradeQuestion(hypQ, String(Math.sqrt(64 - 36)));
    expect(wrongSub.misconceptionCode).toBe('pythagoras_hyp_leg_swap');
    expect(wrongSub.diagnostic).toContain('ADDITIONNE');

    const legQ = normalizeQuestion({
      t: 'num',
      q: 'Hypoténuse 13 cm, un côté 5 cm. Calcule l’autre côté.',
      a: 12,
      u: 'cm',
      x: '13² − 5² = 169 − 25 = 144, √144 = 12 cm.',
      notionId: 'm.4.pyth_side',
      chapterId: 'm_pyth',
      subjectId: 'maths',
    });
    const wrongAdd = gradeQuestion(legQ, String(Math.sqrt(169 + 25)));
    expect(wrongAdd.misconceptionCode).toBe('pythagoras_hyp_leg_swap');
    expect(wrongAdd.diagnostic).toContain('SOUSTRAIT');
    // Unrelated wrong number -> no false positive
    expect(gradeQuestion(legQ, '7').misconceptionCode).toBeUndefined();

    // 5. physics_unit_power10 (positive on phys; zero-FP on m_pow)
    const physConvQ = normalizeQuestion({
      t: 'num',
      q: 'Convertis 750 mA en A.',
      a: 0.75,
      u: 'A',
      x: '750 / 1000 = 0,75 A',
      subjectId: 'phys',
      notionId: 'p.4.int_mesure',
    });
    expect(gradeQuestion(physConvQ, '750').misconceptionCode).toBe('physics_unit_power10');
    expect(gradeQuestion(physConvQ, '750 mA').diagnostic).toContain('mA');
    expect(gradeQuestion(physConvQ, '0.075').misconceptionCode).toBe('physics_unit_power10');

    const powMathQ = normalizeQuestion({
      t: 'num',
      q: 'Calcule 10³',
      a: 1000,
      x: '1000',
      subjectId: 'maths',
      chapterId: 'm_pow',
      notionId: 'm.4.pow_10',
    });
    expect(gradeQuestion(powMathQ, '100').misconceptionCode).toBeUndefined();

    // 6. lang_false_friend (ALL 106 EN/ES false friends + real 4e a_kill_rumours_202611:q19)
    const vocabBank: VocabSrsBank = LANG_BANK.vocabSrs;
    expect(vocabBank.falseFriends.en.length + vocabBank.falseFriends.es.length).toBe(106);
    for (const lang of ['en', 'es'] as const) {
      for (const ff of vocabBank.falseFriends[lang]) {
        const probeQ = normalizeQuestion({
          t: 'text',
          q: `Que signifie « ${ff.word} » en français ?`,
          a: ff.realMeaningFr,
          x: ff.trapNote,
          subjectId: lang,
          lang,
        });
        const firstTrap = ff.falseFriendFr.split(/[/,;]+/)[0]!.trim();
        const diag = gradeQuestion(probeQ, firstTrap);
        if (!diag.correct) {
          expect(diag.misconceptionCode, `${ff.id} (${ff.word})`).toBe('lang_false_friend');
          expect(diag.diagnostic, `${ff.id}`).toContain(ff.trapNote);
        }
      }
    }

    const hurtQ = findQuestionById('a_kill_rumours_202611:q19');
    const hurtRes = gradeQuestion(hurtQ, 'bless');
    expect(hurtRes.misconceptionCode).toBe('lang_false_friend');
    expect(hurtRes.diagnostic).toContain('bénir');

    // 7. lang_tense_mode_confusion (FR, EN, ES + negative zero-FP cases)
    // FR -rai vs -rais
    const frFutQ = normalizeQuestion({
      t: 'text',
      q: 'Conjugue au futur simple : je (aller)',
      a: 'irai',
      x: 'futur en -rai',
      subjectId: 'fr',
      notionId: 'f.4.conj_fut',
    });
    expect(gradeQuestion(frFutQ, 'irais').misconceptionCode).toBe('lang_tense_mode_confusion');

    // FR tense label QCM
    const frLblQ = normalizeQuestion({
      t: 'qcm',
      q: 'Quel temps est utilisé ?',
      o: ['Imparfait', 'Passé simple'],
      a: 1,
      x: 'action brève',
      subjectId: 'fr',
    });
    expect(gradeQuestion(frLblQ, 0).misconceptionCode).toBe('lang_tense_mode_confusion');

    // EN irregular verb slot (wrote vs written)
    const enIrrQ = normalizeQuestion({
      t: 'text',
      q: 'Participe passé de write',
      a: 'written',
      x: 'write - wrote - written',
      subjectId: 'en',
    });
    const enIrrRes = gradeQuestion(enIrrQ, 'wrote');
    expect(enIrrRes.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(enIrrRes.diagnostic).toContain('write');

    // EN bare V-ing missing BE aux
    const enIngQ = normalizeQuestion({
      t: 'text',
      q: 'Look! She ___ (play) tennis.',
      a: 'is playing',
      x: 'BE + V-ing',
      subjectId: 'en',
    });
    expect(gradeQuestion(enIngQ, 'playing').misconceptionCode).toBe('lang_tense_mode_confusion');

    // EN zero-FP on since/for
    const sinceForQ = normalizeQuestion({
      t: 'qcm',
      q: 'I have lived here ___ 2020.',
      o: ['since', 'for'],
      a: 0,
      x: 'since + point de départ',
      subjectId: 'en',
    });
    expect(gradeQuestion(sinceForQ, 1).misconceptionCode).toBeUndefined();

    // ES ser vs estar
    const esSerQ = normalizeQuestion({
      t: 'qcm',
      q: 'Madrid ___ en España.',
      o: ['es', 'está'],
      a: 1,
      x: 'lieu -> estar',
      subjectId: 'es',
    });
    expect(gradeQuestion(esSerQ, 0).misconceptionCode).toBe('lang_tense_mode_confusion');

    // ES paired narrative imperfecto / indefinido
    const esNarrQ = normalizeQuestion({
      t: 'qcm',
      q: 'Mientras yo ___ un libro, ___ el teléfono.',
      o: ['leía / sonó', 'leí / sonaba'],
      a: 0,
      x: 'imperfecto + indefinido',
      subjectId: 'es',
      notionId: 'es.4.imp_indef',
    });
    expect(gradeQuestion(esNarrQ, 1).misconceptionCode).toBe('lang_tense_mode_confusion');

    // ES zero-FP on same-tense person error (tomé vs tomó) & por/para
    const esPersonQ = normalizeQuestion({
      t: 'text',
      q: 'Conjugue tomar au pretérito indefinido (yo)',
      a: 'tomé',
      x: 'yo tomé',
      subjectId: 'es',
      gen: 'esconj',
    });
    expect(gradeQuestion(esPersonQ, 'tomó').misconceptionCode).toBeUndefined();

    const esPorPara = normalizeQuestion({
      t: 'qcm',
      q: 'Este regalo es ___ ti.',
      o: ['por', 'para'],
      a: 1,
      x: 'destinataire',
      subjectId: 'es',
      notionId: 'es.4.por_para',
    });
    expect(gradeQuestion(esPorPara, 0).misconceptionCode).toBeUndefined();
  });

  it('NEVER attaches a diagnostic when a student answers correctly across all 4e questions (>=1,323)', () => {
    const allQuestions = collectAll4eQuestions();
    expect(allQuestions.length).toBeGreaterThanOrEqual(1323);

    for (const q of allQuestions) {
      let correctAns: unknown = q.answer;
      if (q.type === 'text' && Array.isArray(q.answer)) {
        correctAns = q.answer[0];
      } else if (q.type === 'match' && Array.isArray(q.items)) {
        correctAns = (q.items as [string, string][]).map((pair) => pair[1]);
      } else if (q.type === 'order' && Array.isArray(q.items)) {
        correctAns = q.items.map((_, idx) => idx);
      } else if (q.type === 'cloze' && q.gaps) {
        const rec: Record<string, string> = {};
        for (const [gid, spec] of Object.entries(q.gaps)) {
          rec[gid] = Array.isArray(spec.answer) ? spec.answer[0]! : spec.answer;
        }
        correctAns = rec;
      } else if (q.type === 'essay' && q.rubric) {
        correctAns = q.rubric.map((r) => r.max);
      }

      const res = gradeQuestion(q, correctAns);
      expect(res.correct, `${q.id} (${q.type})`).toBe(true);
      expect(res.diagnostic, `${q.id} must have no diagnostic on good`).toBeUndefined();
      expect(res.misconceptionCode, `${q.id} must have no code on good`).toBeUndefined();
    }
  });
});

/* ============================================================================
 * 7. Iteration 2 Remediation Regressions (All 24 Defects Across All 6 Modules)
 * ============================================================================ */

describe('Iteration 2 Remediation Regressions (all 6 M1b modules)', () => {
  it('sanitize.ts: blocks [[FIG:...]] attribute breakout, SVG text smuggling & JSON prototype keys', () => {
    const validFigs: Record<string, SvgAstNode> = {
      f0: { $fig: 'S', args: [{ top: ['L1'], bottom: ['L2'] }] },
      f1: { $fig: 'SYM', args: ['G'] },
    };

    // 1. Never expand [[FIG:...]] inside HTML/SVG attributes
    const attrNested = sanitizeRichText(
      '<svg><g aria-label="[[FIG:f1]]"></g></svg>',
      validFigs,
      { idPrefix: 'probe' }
    );
    expect(attrNested).toBe('<svg><g aria-label="[[FIG:f1]]"></g></svg>');
    expect(attrNested).not.toContain('viewBox=');
    expect(attrNested).not.toContain('style=');

    const attrRoot = sanitizeRichText(
      '<svg aria-label="[[FIG:f0]]"></svg>',
      validFigs,
      { idPrefix: 'probe' }
    );
    expect(attrRoot).toBe('<svg aria-label="[[FIG:f0]]"></svg>');
    expect(attrRoot).not.toContain('style=');

    // 2. Never expand [[FIG:...]] inside <svg><text> or <svg><title>
    const svgText = sanitizeRichText('<svg><text>[[FIG:f1]]</text></svg>', validFigs);
    expect(svgText).toBe('<svg><text>[[FIG:f1]]</text></svg>');
    const svgTitle = sanitizeRichText('<svg><title>[[FIG:f1]]</title></svg>', validFigs);
    expect(svgTitle).toBe('<svg><title>[[FIG:f1]]</title></svg>');

    // Normal HTML text node outside <svg> still expands cleanly
    const richOk = sanitizeRichText('<p>Schéma : [[FIG:f1]]</p>', validFigs, { idPrefix: 'ok' });
    expect(richOk).toContain('<p>Schéma : <svg');
    expect(richOk).toContain('</p>');

    // 3. JSON-parsed own prototype keys (__proto__, constructor, prototype) & unknown keys neutralized
    const hostileFigs = JSON.parse(
      '{"__proto__":{"$fig":"P","args":[{"extra":"<script>alert(1)</script>"}]},"constructor":{"$fig":"S","args":[{}]},"prototype":{"$fig":"S","args":[{}]},"safe":{"$fig":"SYM","args":["G"]}}'
    ) as Record<string, SvgAstNode>;
    const protoOut = sanitizeRichText(
      'A [[FIG:__proto__]] B [[FIG:constructor]] C [[FIG:prototype]] D [[FIG:toString]] E [[FIG:unknown]]',
      hostileFigs
    );
    expect(protoOut).toBe('A  B  C  D  E ');
    expect(protoOut).not.toContain('<svg');
    expect(sanitizeRichText('OK [[FIG:safe]]', hostileFigs)).toContain('<svg');
  });

  it('sanitize.ts: closes self-closing non-void HTML tags, preserves unspaced math, hardens stripHtml & SVG <title>/aria-label', () => {
    // 1. Self-closing non-void HTML tags emit balanced pairs
    expect(sanitizeRichText('<div class="ok"/><b>hello</b>')).toBe(
      '<div class="ok"></div><b>hello</b>'
    );
    expect(sanitizeInlineHtml('<b/>hello')).toBe('<b></b>hello');
    expect(sanitizeRichText('<span/>world')).toBe('<span></span>world');
    expect(sanitizeRichText('<br/>a<hr/>')).toBe('<br>a<hr>');

    // 2. Unspaced math inequalities with words/variables preserved in sanitizeRichText and stripHtml
    const unspacedMath: Array<[string, string, string]> = [
      ['si a<b ou c>d', 'si a&lt;b ou c&gt;d', 'si a<b ou c>d'],
      ['a<b and c>d', 'a&lt;b and c&gt;d', 'a<b and c>d'],
      ['x<y ou z>0', 'x&lt;y ou z&gt;0', 'x<y ou z>0'],
      ['x<y and z>0', 'x&lt;y and z&gt;0', 'x<y and z>0'],
      ['<x>', '&lt;x&gt;', '<x>'],
    ];
    for (const [input, expectedRich, expectedPlain] of unspacedMath) {
      expect(sanitizeRichText(input), input).toBe(expectedRich);
      expect(stripHtml(input), input).toBe(expectedPlain);
    }
    // Dangerous tags with `=` are still parsed and stripped cleanly
    expect(sanitizeRichText('<b onclick="alert(1)">ok</b>')).toBe('<b>ok</b>');
    expect(sanitizeRichText('<svg/onload=1></svg>')).toBe('<svg></svg>');

    // 3. stripHtml / plainTitle CDATA, PI, DOCTYPE internal subset, <title>, and nested <scr<script>ipt>
    expect(stripHtml('<![CDATA[<script>alert(1)</script>]]>')).toBe('');
    expect(stripHtml('<?xml-stylesheet type="text/xsl" href="evil.xsl"?><p>ok</p>')).toBe('ok');
    expect(stripHtml('<!DOCTYPE html [<!ENTITY x ">">]><script>alert(1)</script>')).toBe('');
    expect(stripHtml('<title>Secret</title>Hello')).toBe('Hello');
    expect(stripHtml('<scr<script>ipt>alert(1)</scr</script>ipt>')).toBe('');
    expect(stripHtml('Hello <scr<script>ipt>alert(1)</scr</script>ipt>')).toBe('Hello');
    expect(stripHtml('&lt;script&gt;')).toBe('<script>');
    expect(plainTitle('<?pi?><title>Secret</title>Le XVIII<sup>e</sup> siècle')).toBe(
      'Le XVIIIᵉ siècle'
    );

    // 4. sanitizeSvgFragment drops bare <title> outside <svg> root but preserves inside <svg>
    expect(sanitizeSvgFragment('<title><img src=x onerror=alert(1)></title>')).toBe('');
    expect(
      sanitizeSvgFragment('<svg viewBox="0 0 10 10"><title>Ok</title><circle cx="5" cy="5" r="4"/></svg>')
    ).toBe('<svg viewBox="0 0 10 10"><title>Ok</title><circle cx="5" cy="5" r="4"/></svg>');

    // 5. sanitizeSvgAttr preserves safe entities in aria-label without double-escaping
    expect(sanitizeRichText('<svg aria-label="a &lt; b &amp; c"></svg>')).toBe(
      '<svg aria-label="a &lt; b &amp; c"></svg>'
    );
    expect(sanitizeRichText('<svg aria-label="a < b & c"></svg>')).toBe(
      '<svg aria-label="a &lt; b &amp; c"></svg>'
    );
  });

  it('grading.ts: fixes ES preterite/subjunctive/ser-estar, EN aux-blank/stems, FR fait/sait/allions/finis/irai & French contractions', () => {
    // 1. Real 4e Spanish preterite QCMs: e_pret:q3, e_pret:q5, e_pret:q9
    const ePretQ3 = findQuestionById('e_pret:q3'); // Ayer nosotros ... (comimos)
    const idxComieron = ePretQ3.opts!.indexOf('comieron');
    const idxComiamos = ePretQ3.opts!.indexOf('comíamos');
    const idxComemos = ePretQ3.opts!.indexOf('comemos');
    expect(gradeQuestion(ePretQ3, idxComieron).misconceptionCode).toBeUndefined();
    const resComiamos = gradeQuestion(ePretQ3, idxComiamos);
    expect(resComiamos.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resComiamos.diagnostic).toContain('imparfait');
    expect(resComiamos.diagnostic).toContain('au lieu du prétérit (pretérito indefinido)');
    expect(resComiamos.diagnostic).not.toContain('presente');
    expect(resComiamos.diagnostic).not.toMatch(/\b(?:au le|de le)\b|au l[’']/i);
    const resComemos = gradeQuestion(ePretQ3, idxComemos);
    expect(resComemos.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resComemos.diagnostic).toContain('au lieu du prétérit');

    const ePretQ5 = findQuestionById('e_pret:q5'); // El año pasado mis padres ... (viajaron)
    expect(gradeQuestion(ePretQ5, ePretQ5.opts!.indexOf('viajamos')).misconceptionCode).toBeUndefined();

    const ePretQ9 = findQuestionById('e_pret:q9'); // El verano pasado nosotros ... (viajamos)
    expect(gradeQuestion(ePretQ9, ePretQ9.opts!.indexOf('viajaron')).misconceptionCode).toBeUndefined();
    expect(gradeQuestion(ePretQ9, ePretQ9.opts!.indexOf('viajé')).misconceptionCode).toBeUndefined();
    const resViajabamos = gradeQuestion(ePretQ9, ePretQ9.opts!.indexOf('viajábamos'));
    expect(resViajabamos.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resViajabamos.diagnostic).toContain('au lieu du prétérit');
    expect(resViajabamos.diagnostic).not.toContain('presente');

    // 'pasea' (NOT subjuntivo) and 'esté' (subjuntivo, NOT indefinido)
    const esPaseaQ = normalizeQuestion({
      t: 'text',
      q: 'Conjugue pasear au présent (él)',
      a: 'pasea',
      x: 'presente',
      subjectId: 'es',
      gen: 'esconj',
    });
    const resPasea = gradeQuestion(esPaseaQ, 'paseaba');
    expect(resPasea.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resPasea.diagnostic).toContain('au lieu du présent de l’indicatif (presente)');
    expect(resPasea.diagnostic).not.toContain('subjuntivo');

    const esEsteQ = normalizeQuestion({
      t: 'text',
      q: 'Conjugue estar au subjonctif (él)',
      a: 'esté',
      x: 'subjuntivo',
      subjectId: 'es',
      gen: 'esconj',
    });
    const resEste = gradeQuestion(esEsteQ, 'estuvo');
    expect(resEste.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resEste.diagnostic).toContain('au lieu du subjonctif (subjuntivo)');

    // Real 4e e_ser:q1 preserves ser/estar for both 'está' and accentless 'esta', while vocab/demo has 0 FP
    const eSerQ1 = findQuestionById('e_ser:q1');
    expect(gradeQuestion(eSerQ1, eSerQ1.opts!.indexOf('está')).misconceptionCode).toBe(
      'lang_tense_mode_confusion'
    );
    expect(gradeQuestion(eSerQ1, eSerQ1.opts!.indexOf('esta')).misconceptionCode).toBe(
      'lang_tense_mode_confusion'
    );
    const esDemoQ = normalizeQuestion({
      t: 'qcm',
      q: 'Choisis le démonstratif : ___ casa',
      o: ['esta', 'es'],
      a: 0,
      x: 'démonstratif',
      subjectId: 'es',
      notionId: 'es.4.vocab_maison',
    });
    expect(gradeQuestion(esDemoQ, 1).misconceptionCode).toBeUndefined();

    // 2. Real 4e English a_past:q3 auxiliary-preceded base verb & non-past/short-stem zero-FP
    const aPastQ3 = findQuestionById('a_past:q3'); // "We didn’t … the film."
    const resLiked = gradeQuestion(aPastQ3, aPastQ3.opts!.indexOf('liked'));
    expect(resLiked.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resLiked.diagnostic).toBe(
      'Après l’auxiliaire did/didn’t, le verbe reste à la base verbale (sans -ed ni prétérit) : like.'
    );
    expect(resLiked.diagnostic).not.toContain('Present Simple');
    expect(gradeQuestion(aPastQ3, aPastQ3.opts!.indexOf('likes')).misconceptionCode).toBeUndefined();

    const enDidIrrQ = normalizeQuestion({
      t: 'text',
      q: 'Did you ... to school yesterday?',
      a: 'go',
      x: 'Did + base verbale',
      subjectId: 'en',
    });
    const resDidWent = gradeQuestion(enDidIrrQ, 'went');
    expect(resDidWent.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resDidWent.diagnostic).toContain('Après l’auxiliaire did/didn’t');

    const enZeroFpCases: Array<[string[], number, number]> = [
      [['need', 'never', 'always'], 0, 1],
      [['in', 'invited', 'on'], 0, 1],
      [['a', 'asked', 'the'], 0, 1],
      [['for', 'forced', 'since'], 0, 1],
      [['bored', 'bore', 'boring'], 0, 1],
      [['went', 'good', 'bad'], 0, 1],
    ];
    for (const [opts, ans, usr] of enZeroFpCases) {
      const q = normalizeQuestion({ t: 'qcm', q: 'Choose', o: opts, a: ans, x: 'x', subjectId: 'en' });
      expect(gradeQuestion(q, usr).misconceptionCode, opts.join('/')).toBeUndefined();
    }

    // 3. French FR-3 ('fait'/'sait', 'allions'/'finis'), FR-1 ('irai'/'irais'), and French contractions
    const frFaitQ = normalizeQuestion({
      t: 'text',
      q: 'Conjugue faire au présent (il)',
      a: 'fait',
      x: 'il fait',
      subjectId: 'fr',
      gen: 'frconj',
    });
    const resFait = gradeQuestion(frFaitQ, 'faisait');
    expect(resFait.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resFait.diagnostic).toBe(
      'Confusion de temps ou de mode en français : tu as conjugué à l’imparfait au lieu du présent de l’indicatif (fait).'
    );

    const frSaitQ = normalizeQuestion({
      t: 'text',
      q: 'Conjugue savoir au présent (il)',
      a: 'sait',
      x: 'il sait',
      subjectId: 'fr',
      gen: 'frconj',
    });
    const resSait = gradeQuestion(frSaitQ, 'savait');
    expect(resSait.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resSait.diagnostic).toContain('à l’imparfait au lieu du présent de l’indicatif (sait)');

    const frAllionsImp = normalizeQuestion({
      t: 'text',
      q: 'Conjugue aller à l’imparfait (nous)',
      a: 'nous allions',
      x: 'nous allions',
      subjectId: 'fr',
      gen: 'frconj',
    });
    const resAllions = gradeQuestion(frAllionsImp, 'nous allons');
    expect(resAllions.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resAllions.diagnostic).toContain('au présent de l’indicatif au lieu de l’imparfait');
    expect(resAllions.diagnostic).not.toContain('subjonctif');

    const frAllionsAmbig = normalizeQuestion({
      t: 'text',
      q: 'Conjugue aller (nous)',
      a: 'nous allions',
      x: 'nous allions',
      subjectId: 'fr',
      gen: 'frconj',
    });
    expect(gradeQuestion(frAllionsAmbig, 'nous allons').misconceptionCode).toBeUndefined();

    const frFinisPres = normalizeQuestion({
      t: 'text',
      q: 'Conjugue finir au présent (je)',
      a: 'je finis',
      x: 'je finis',
      subjectId: 'fr',
      gen: 'frconj',
    });
    const resFinis = gradeQuestion(frFinisPres, 'je finissais');
    expect(resFinis.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resFinis.diagnostic).toContain('à l’imparfait au lieu du présent de l’indicatif');
    expect(resFinis.diagnostic).not.toContain('passé simple');

    // FR-1 'irai' vs 'irais' (exact FR-1 diagnostic, not FR-3)
    const frIraiQ = normalizeQuestion({
      t: 'text',
      q: 'Conjugue au futur simple : je (aller)',
      a: 'irai',
      x: 'futur',
      subjectId: 'fr',
      notionId: 'f.4.conj_fut',
    });
    const resIrai = gradeQuestion(frIraiQ, 'irais');
    expect(resIrai.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resIrai.diagnostic).toContain('on écrit « -rai » sans -s (irai)');

    const frIraisQ = normalizeQuestion({
      t: 'text',
      q: 'Conjugue au conditionnel présent : je (aller)',
      a: 'irais',
      x: 'cond',
      subjectId: 'fr',
      notionId: 'f.4.conj_cond',
    });
    const resIrais = gradeQuestion(frIraisQ, 'irai');
    expect(resIrais.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(resIrais.diagnostic).toContain('« -rais », irais');

    const frVraiQ = normalizeQuestion({
      t: 'text',
      q: 'Accord adjectif : vrai',
      a: 'vrai',
      x: 'sing',
      subjectId: 'fr',
    });
    expect(gradeQuestion(frVraiQ, 'vrais').misconceptionCode).toBeUndefined();

    // Exhaustive sweep across ALL 1,234 4e QCM distractors: ZERO broken French contractions ("au le", "au l’", "de le")
    const all4e = collectAll4eQuestions();
    for (const q of all4e) {
      if (q.type !== 'qcm' || !Array.isArray(q.opts)) continue;
      for (let i = 0; i < q.opts.length; i += 1) {
        if (i === q.answer) continue;
        const r = gradeQuestion(q, i);
        if (r.diagnostic) {
          expect(r.diagnostic, `${q.id} opt=${i}`).not.toMatch(/\b(?:au le|de le)\b|au l[’']/i);
        }
      }
    }
  });

  it('grading.ts: fixes physics SI conversion/non-SI/calibre, Pythagoras angle_tri, false friends quotes/elision, mixed fractions, tf/multi/tol/unit-scale', () => {
    // 1. Physics exact SI conversion table, calibre QCM exclusion & non-SI exclusions
    const mPropQ5 = findQuestionById('m_prop:q5'); // 1 km vs 100 m
    const res100m = gradeQuestion(mPropQ5, mPropQ5.opts!.indexOf('100 m'));
    expect(res100m.misconceptionCode).toBe('physics_unit_power10');
    expect(res100m.diagnostic).toContain('10 fois trop petite (÷10)');
    expect(res100m.diagnostic).toContain('en km');
    expect(res100m.diagnostic).not.toContain('10^2');

    for (const calId of ['p_int:d0:q13', 'p_int:d1:q16', 'p_int:d1:q19']) {
      const q = findQuestionById(calId);
      const wrongIdx = q.opts!.findIndex((o, idx) => idx !== q.answer && o.includes('mA'));
      expect(wrongIdx, calId).toBeGreaterThanOrEqual(0);
      expect(gradeQuestion(q, wrongIdx).misconceptionCode, calId).toBeUndefined();
    }

    const p5eQ2 = findQuestionById('p_5e:q2'); // 100 °C
    expect(gradeQuestion(p5eQ2, '1000').misconceptionCode).toBeUndefined();
    expect(gradeQuestion(p5eQ2, '10').misconceptionCode).toBeUndefined();

    const physPctQ = normalizeQuestion({
      t: 'num',
      q: 'Pourcentage de dioxygène dans l’air ?',
      a: 21,
      u: '%',
      x: '21 %',
      subjectId: 'phys',
    });
    expect(gradeQuestion(physPctQ, '2.1').misconceptionCode).toBeUndefined();

    const physPhQ = normalizeQuestion({
      t: 'num',
      q: 'Quel est le pH d’une solution neutre ?',
      a: 7,
      u: '',
      x: 'pH = 7',
      subjectId: 'phys',
    });
    expect(gradeQuestion(physPhQ, '70').misconceptionCode).toBeUndefined();

    const physConvQ = normalizeQuestion({
      t: 'num',
      q: 'Convertis 750 mA en A.',
      a: 0.75,
      u: 'A',
      x: '0,75 A',
      subjectId: 'phys',
    });
    const res750mA = gradeQuestion(physConvQ, '750 mA');
    expect(res750mA.misconceptionCode).toBe('physics_unit_power10');
    expect(res750mA.diagnostic).toBe(
      'Tu as répondu en mA au lieu de A : pense à convertir (facteur 10^3).'
    );
    expect(gradeQuestion(physConvQ, '750 m').misconceptionCode).toBeUndefined();

    // 2. isPythagorasContext zero-FP on angle_tri with TRI and unit: '°'
    const angleTriQ = normalizeQuestion({
      t: 'num',
      q: 'Calcule l’angle manquant du triangle ABC.',
      a: 12,
      u: '°',
      x: '180 − 100 − 68 = 12°',
      gen: 'angle_tri',
      fig: { $fig: 'TRI', args: [{ v: ['A', 'B', 'C'], s: ['', '', ''] }] },
      subjectId: 'maths',
    });
    expect(gradeQuestion(angleTriQ, '144').misconceptionCode).toBeUndefined();

    // 3. detectLangFalseFriend handles single quotes & French elisions
    const ffQuoteQ = normalizeQuestion({
      t: 'text',
      q: "What does 'actually' mean?",
      a: 'en vérité',
      x: 'en fait',
      subjectId: 'en',
    });
    expect(gradeQuestion(ffQuoteQ, 'actuellement').misconceptionCode).toBe('lang_false_friend');

    const ffElisionEnQ = normalizeQuestion({
      t: 'text',
      q: "Traduis : l'habit",
      a: 'garment',
      x: 'clothes',
      subjectId: 'en',
    });
    expect(gradeQuestion(ffElisionEnQ, 'habit').misconceptionCode).toBe('lang_false_friend');

    const ffElisionEsQ = normalizeQuestion({
      t: 'text',
      q: "Traduis : l'habitation",
      a: 'el hogar',
      x: 'vivienda',
      subjectId: 'es',
    });
    expect(gradeQuestion(ffElisionEsQ, 'la habitación').misconceptionCode).toBe('lang_false_friend');

    // 4. parseNumericInput rejects mixed fractions while preserving French thousands fractions
    expect(parseNumericInput('1 1/2')).toBeNull();
    expect(parseNumericInput('2 3/4')).toBeNull();
    expect(parseNumericInput('-1 1/2')).toBeNull();
    expect(parseNumericInput('1 000/2')?.value).toBe(500);
    expect(parseNumericInput('1 / 2')?.value).toBe(0.5);
    expect(
      gradeQuestion(
        { type: 'num', prompt: 'Frac', answer: '11/2', irreducible: true, explanation: '' },
        '1 1/2'
      ).correct
    ).toBe(false);

    // 5. tf string booleans/labels & multi OOB bounds check
    expect(
      gradeQuestion({ type: 'tf', prompt: 'T', answer: true, explanation: '' }, 'true').correct
    ).toBe(true);
    expect(
      gradeQuestion({ type: 'tf', prompt: 'T', answer: true, explanation: '' }, 'Vrai').correct
    ).toBe(true);
    expect(
      gradeQuestion({ type: 'tf', prompt: 'T', answer: false, explanation: '' }, 'Faux').correct
    ).toBe(true);
    expect(
      gradeQuestion({ type: 'tf', prompt: 'T', answer: 'true', explanation: '' }, true).correct
    ).toBe(true);

    expect(
      gradeQuestion(
        { type: 'multi', prompt: 'M', opts: ['A', 'B', 'C'], answer: [0, 99], explanation: '' },
        [0, 99]
      ).correct
    ).toBe(false);
    expect(
      gradeQuestion(
        { type: 'multi', prompt: 'M', opts: ['A', 'B', 'C'], answer: [0, 1], explanation: '' },
        [0, 1, 5]
      ).correct
    ).toBe(false);

    // 6. normalizeQuestion whitespace tol & num incompatible-scale SI unit mismatch
    const wsTolRaw = { t: 'num', q: 'val', a: 10, tol: '   ', x: 'x' } as unknown as Parameters<
      typeof normalizeQuestion
    >[0];
    expect(normalizeQuestion(wsTolRaw).tolerance).toBeUndefined();

    const unitMismatchRes = gradeQuestion(
      { type: 'num', prompt: 'I', answer: 0.25, unit: 'A', subjectId: 'phys', explanation: '' },
      '0.25 mA'
    );
    expect(unitMismatchRes.status).toBe('bad');
    expect(unitMismatchRes.correct).toBe(false);
    expect(unitMismatchRes.note).toBe('Attention à l’unité : tu as répondu en mA au lieu de A.');

    // Same-scale equivalent SI unit (1 dm³ = 1 L) stays accepted
    expect(
      gradeQuestion(
        { type: 'num', prompt: 'V', answer: 1, unit: 'L', subjectId: 'phys', explanation: '' },
        '1 dm³'
      ).status
    ).toBe('good');
  });

  it('svg-builders.ts: guards NL huge bounds against infinite loop and GRAPH box / svgMasteryRing against NaN/Infinity', () => {
    const nlHuge1 = NL(1e16, 1e16 + 10);
    const nlHuge2 = NL(1e18, 1e18 + 10);
    const nlAst = renderSvgAst({ $fig: 'NL', args: [1e16, 1e16 + 10] });
    for (const out of [nlHuge1, nlHuge2, nlAst]) {
      expect(out).toContain('<svg');
      expect(out).toContain('</svg>');
      expect(out).not.toContain('NaN');
      expect(out).not.toContain('Infinity');
    }

    const boxHuge = GRAPH({
      mode: 'box',
      min: -1e308,
      q1: -1e307,
      med: 0,
      q3: 1e307,
      max: 1e308,
    });
    expect(boxHuge).toContain('<svg');
    expect(boxHuge).not.toContain('NaN');
    expect(boxHuge).not.toContain('Infinity');

    const ring100 = svgMasteryRing(100, { size: 1e308 });
    const ring50 = svgMasteryRing(50, { size: 1e308, strokeWidth: 1e308 });
    for (const out of [ring100, ring50]) {
      expect(out).toContain('width="2048"');
      expect(out).not.toContain('NaN');
      expect(out).not.toContain('Infinity');
    }
  });

  it('speech.ts: retains listeners across setSpeechProvider(null), makes explicit provider: null consistent, isolates listener copies & fixes empty lang', () => {
    const g = globalThis as unknown as Record<string, unknown>;
    const origSynth = g['speechSynthesis'];
    const origUtt = g['SpeechSynthesisUtterance'];

    const browserVoices: SpeechVoiceLike[] = [
      { name: 'Daniel', lang: 'en-GB', voiceURI: 'browser-en-gb', localService: true },
    ];
    const browserListeners = new Set<() => void>();
    const spokenBrowser: SpeechUtteranceLike[] = [];

    class FakeBrowserUtterance implements SpeechUtteranceLike {
      text: string;
      lang = '';
      rate = 1;
      pitch = 1;
      voice: SpeechVoiceLike | null = null;
      onend: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    g['SpeechSynthesisUtterance'] = FakeBrowserUtterance;
    g['speechSynthesis'] = {
      getVoices: () => browserVoices,
      speak: (u: SpeechUtteranceLike) => {
        spokenBrowser.push(u);
      },
      cancel: () => {},
      addEventListener: (type: string, cb: () => void) => {
        if (type === 'voiceschanged') browserListeners.add(cb);
      },
      removeEventListener: (type: string, cb: () => void) => {
        if (type === 'voiceschanged') browserListeners.delete(cb);
      },
    };

    try {
      resetSpeechCache();
      const customVoices: SpeechVoiceLike[] = [
        { name: 'Anna', lang: 'de-DE', voiceURI: 'de-anna' },
        { name: 'Arthur', lang: 'en-GB', voiceURI: 'en-arthur', localService: true },
      ];
      let providerCb: (() => void) | null = null;
      const customProvider: SpeechProvider = {
        isSupported: () => true,
        getVoices: () => customVoices,
        speak: () => {},
        cancel: () => {},
        createUtterance: (text: string) => new FakeBrowserUtterance(text),
        onVoicesChanged: (cb: () => void) => {
          providerCb = cb;
          return () => {
            providerCb = null;
          };
        },
      };

      setSpeechProvider(customProvider);

      // 1. Explicit provider: null reads browser voices consistently while activeProvider is set
      expect(isSpeechSupported(null)).toBe(true);
      expect(refreshVoices(null).map((v) => v.voiceURI)).toEqual(['browser-en-gb']);
      expect(getVoicesForLang('en', null).map((v) => v.voiceURI)).toEqual(['browser-en-gb']);
      expect(getSpeechStatus('en', null).hasVoice).toBe(true);
      const explicitSpeak = speakText('Hello', 'en', { provider: null });
      expect(explicitSpeak.spoken).toBe(true);
      expect(explicitSpeak.fallback).toBe(false);
      expect(explicitSpeak.voice?.voiceURI).toBe('browser-en-gb');
      expect(spokenBrowser.length).toBe(1);

      const explicitEvents: string[][] = [];
      const unsubExplicit = onVoicesChanged((vs) => {
        explicitEvents.push(vs.map((v) => v.voiceURI));
      }, null);
      browserListeners.forEach((fn) => fn());
      expect(explicitEvents).toEqual([['browser-en-gb']]);
      unsubExplicit();

      // 2. Listener isolation (mutating array in cb1 cannot affect cb2)
      let cb2Count = -1;
      const u1 = onVoicesChanged((vs) => {
        vs.length = 0;
      });
      const u2 = onVoicesChanged((vs) => {
        cb2Count = vs.length;
      });
      if (providerCb) (providerCb as () => void)();
      expect(cb2Count).toBe(2);

      // 3. setSpeechProvider(null) re-binds browser voiceschanged for active listeners
      const receivedAfterNull: string[][] = [];
      const u3 = onVoicesChanged((vs) => {
        receivedAfterNull.push(vs.map((v) => v.voiceURI));
      });
      setSpeechProvider(null);
      expect(browserListeners.size).toBeGreaterThan(0);
      browserListeners.forEach((fn) => fn());
      expect(receivedAfterNull).toEqual([['browser-en-gb']]);
      u1();
      u2();
      u3();

      // 4. speakText(text, '') ranks using defaultLang ('en-GB'), NOT arbitrary unsorted de-DE
      const emptyLangRes = speakText('Hello', '', { provider: customProvider });
      expect(emptyLangRes.voice?.voiceURI).toBe('en-arthur');
      expect(emptyLangRes.lang).toBe('en-GB');
    } finally {
      setSpeechProvider(null);
      resetSpeechCache();
      if (origSynth === undefined) delete g['speechSynthesis'];
      else g['speechSynthesis'] = origSynth;
      if (origUtt === undefined) delete g['SpeechSynthesisUtterance'];
      else g['SpeechSynthesisUtterance'] = origUtt;
    }
  });

  it('content-index.ts & rng.ts: fixes invalid level/limit -Infinity/trimmed pack IDs/getSubject cloning & extreme RNG bounds', () => {
    const idx = createContentIndex();

    // 1. Invalid level string returns [] consistently across getChapters, getNotions, searchContent
    const badLevelFilter = { level: '2nde' } as unknown as Parameters<typeof idx.getChapters>[0];
    expect(idx.getChapters(badLevelFilter)).toEqual([]);
    expect(idx.getNotions({ level: '2nde' })).toEqual([]);
    expect(idx.searchContent('pythagore', { level: '2nde' })).toEqual([]);

    // 2. limit: -Infinity returns []
    expect(idx.searchContent('pythagore', { limit: -Infinity })).toEqual([]);

    // 3. Untrimmed chapter ID in user pack overrides cleanly without creating duplicate 66th chapter
    const pyth = idx.getChapter('m_pyth');
    expect(pyth).not.toBeNull();
    idx.applyUserPacks([
      {
        name: 'WsPack',
        chapters: [{ ...(pyth as Chapter), id: ' m_pyth ', title: 'Pythagore Override' }],
      },
    ]);
    expect(idx.getChapters().length).toBe(68);
    expect(idx.getChapter('m_pyth')?.title).toBe('Pythagore Override');
    expect(idx.getChapter('m_pyth')?.id).toBe('m_pyth');
    idx.reloadUserPacks([]);

    // 4. getSubject() returns defensive shallow copy
    const mathsView = idx.getSubject('maths');
    expect(mathsView).not.toBeNull();
    mathsView!.chapters.length = 0;
    mathsView!.name = 'Hacked';
    expect(idx.getSubject('maths')?.chapters.length).toBe(19);
    expect(idx.getSubject('maths')?.name).not.toBe('Hacked');

    // 5. rng.ts overflow-safe bounds on [-1e308, 1e308]
    const r = createRng(42);
    const vInt = r.int(-1e308, 1e308);
    expect(Number.isFinite(vInt)).toBe(true);
    expect(vInt).toBeGreaterThanOrEqual(-1e308);
    expect(vInt).toBeLessThanOrEqual(1e308);

    const vRandInt = randInt(-1e308, 1e308, 7);
    expect(Number.isFinite(vRandInt)).toBe(true);
    expect(vRandInt).toBeGreaterThanOrEqual(-1e308);
    expect(vRandInt).toBeLessThanOrEqual(1e308);
    expect(randInt(-1e308, 1e308, 7)).toBe(vRandInt);

    const vNz = createRng(42).nz(-1e308, 1e308);
    expect(Number.isFinite(vNz)).toBe(true);
    expect(vNz).not.toBe(0);
    expect(vNz).toBeGreaterThanOrEqual(-1e308);
    expect(vNz).toBeLessThanOrEqual(1e308);
  });
});

describe('Iteration 3 Final Polish Regressions (NEW-1..NEW-4, N1..N5 & LOW-A/LOW-D)', () => {
  it('sanitize.ts: eliminates O(n^2) ReDoS on 96 KB unclosed [[FIG:/⟦ tokens (NEW-1) and deep nested-tag bypass in stripHtml/plainTitle (NEW-4)', () => {
    const bigUnclosedFig = '[[FIG:'.repeat(16000);
    const bigClosedFig = `${bigUnclosedFig}]]`;
    const bigUnclosedLegacy = '⟦'.repeat(16000);
    const bigClosedLegacy = `${bigUnclosedLegacy}⟧`;

    const t0 = performance.now();
    const outRichFig = sanitizeRichText(bigUnclosedFig, {});
    const outRichFigClosed = sanitizeRichText(bigClosedFig, {});
    const outInlineFig = sanitizeInlineHtml(bigUnclosedFig);
    const outStripFig = stripHtml(bigUnclosedFig);
    const outRichLeg = sanitizeRichText(bigUnclosedLegacy, {});
    const outRichLegClosed = sanitizeRichText(bigClosedLegacy, {});
    const outInlineLeg = sanitizeInlineHtml(bigUnclosedLegacy);
    const outStripLeg = stripHtml(bigUnclosedLegacy);
    const elapsedMs = performance.now() - t0;

    // Previously 9.5+ seconds across the 3 [[FIG: calls alone; strictly linear O(n) now (< 200 ms total)
    expect(elapsedMs).toBeLessThan(200);
    expect(outRichFig.length).toBe(bigUnclosedFig.length);
    expect(outRichFigClosed.length).toBeLessThan(bigClosedFig.length);
    expect(outInlineFig.length).toBe(bigUnclosedFig.length);
    expect(outStripFig.length).toBe(bigUnclosedFig.length);
    expect(outRichLeg.length).toBe(bigUnclosedLegacy.length);
    expect(outRichLegClosed.length).toBeLessThan(bigClosedLegacy.length);
    expect(outInlineLeg.length).toBe(bigUnclosedLegacy.length);
    expect(outStripLeg.length).toBe(bigUnclosedLegacy.length);

    // Valid tokens still expand / replace cleanly
    const figAst: SvgAstNode = { $fig: 'TRI', args: [{ v: ['A', 'B', 'C'] }] };
    expect(sanitizeRichText('Voir [[FIG:f0]]', { f0: figAst })).toContain('<svg');
    expect(sanitizeInlineHtml('Voir [[FIG:f0]] et ⟦TRI()⟧')).toBe('Voir [schéma] et [schéma]');
    expect(stripHtml('Voir [[FIG:f0]] et ⟦TRI()⟧')).toBe('Voir [schéma] et [schéma]');

    // NEW-4: 4-deep and 8-deep nested tag reconstruction converge cleanly to '' in stripHtml & plainTitle
    const deepScript4 = '<scr<b<b<b<b/>/>/>/>ipt>alert(1)</scr<b<b<b<b/>/>/>/>ipt>';
    const deepImg4 = '<im<im<im<im<b/>g src=1>g src=1>g src=1>g src=x onerror=alert(1)>';
    const deepScript8 =
      '<scr<b<b<b<b<b<b<b<b/>/>/>/>/>/>/>/>ipt>alert(1)</scr<b<b<b<b<b<b<b<b/>/>/>/>/>/>/>/>ipt>';
    expect(stripHtml(deepScript4)).toBe('');
    expect(stripHtml(deepImg4)).toBe('');
    expect(stripHtml(deepScript8)).toBe('');
    expect(plainTitle(deepScript4)).toBe('');
    expect(plainTitle(deepImg4)).toBe('');
    // Math inequalities remain preserved
    expect(stripHtml('si a<b ou c>d')).toBe('si a<b ou c>d');
  });

  it('grading.ts: fixes real 4e conjugation-fr.json tense classification (NEW-2), tf string typicalErrors (NEW-3), unit mismatches (LOW-A) & denom/EN-aux polish (LOW-D)', () => {
    // 1. NEW-2 exact repros on real 4e conjugation-fr.json bank verbs (entrer, préférer, dire, parler, courir, haïr, finir)
    const frBank = getLanguageBank().conjugationFr;
    const bankVerbIds = new Set(frBank.verbs.map((v) => v.id));
    for (const id of ['entrer', 'preferer', 'dire', 'parler', 'courir', 'mourir', 'ouvrir', 'hair', 'connaitre', 'payer']) {
      expect(bankVerbIds.has(id), id).toBe(true);
    }

    const rEntrerImp = gradeQuestion(
      {
        type: 'text',
        prompt: 'Conjugue entrer à l’imparfait (il)',
        answer: 'il entrait',
        subjectId: 'fr',
        gen: 'frconj',
        explanation: '',
      },
      'il entra'
    );
    expect(rEntrerImp.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(rEntrerImp.diagnostic).toBe(
      'Confusion de temps ou de mode en français : tu as conjugué au passé simple au lieu de l’imparfait (il entrait).'
    );

    const rEntrerPs = gradeQuestion(
      {
        type: 'text',
        prompt: 'Conjugue entrer au passé simple (je)',
        answer: "j'entrai",
        subjectId: 'fr',
        gen: 'frconj',
        explanation: '',
      },
      "j'entrais"
    );
    expect(rEntrerPs.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(rEntrerPs.diagnostic).toBe(
      "Confusion de temps ou de mode en français : tu as conjugué à l’imparfait au lieu du passé simple (j'entrai)."
    );
    expect(rEntrerPs.diagnostic).not.toContain('futur');
    expect(rEntrerPs.diagnostic).not.toContain('conditionnel');

    const rPrefImp = gradeQuestion(
      {
        type: 'text',
        prompt: 'Conjugue préférer à l’imparfait (il)',
        answer: 'il préférait',
        subjectId: 'fr',
        gen: 'frconj',
        explanation: '',
      },
      'il préféra'
    );
    expect(rPrefImp.diagnostic).toBe(
      'Confusion de temps ou de mode en français : tu as conjugué au passé simple au lieu de l’imparfait (il préférait).'
    );

    const rPrefCond = gradeQuestion(
      {
        type: 'text',
        prompt: 'Conjugue préférer au conditionnel présent (il)',
        answer: 'il préférerait',
        subjectId: 'fr',
        gen: 'frconj',
        explanation: '',
      },
      'il préférait'
    );
    expect(rPrefCond.diagnostic).toBe(
      'Confusion de temps ou de mode en français : tu as conjugué à l’imparfait au lieu du conditionnel présent (il préférerait).'
    );

    const rDirePres = gradeQuestion(
      {
        type: 'text',
        prompt: 'Conjugue dire au présent (je)',
        answer: 'je dis',
        subjectId: 'fr',
        gen: 'frconj',
        explanation: '',
      },
      'je disais'
    );
    expect(rDirePres.diagnostic).toBe(
      'Confusion de temps ou de mode en français : tu as conjugué à l’imparfait au lieu du présent de l’indicatif (je dis).'
    );

    const rDirePs = gradeQuestion(
      {
        type: 'text',
        prompt: 'Conjugue dire au passé simple (je)',
        answer: 'je dis',
        subjectId: 'fr',
        gen: 'frconj',
        explanation: '',
      },
      'je disais'
    );
    expect(rDirePs.diagnostic).toBe(
      'Confusion de temps ou de mode en français : tu as conjugué à l’imparfait au lieu du passé simple (je dis).'
    );

    // Ambiguous prompt for 'je dis' returns no false tense diagnostic
    expect(
      gradeQuestion(
        {
          type: 'text',
          prompt: 'Conjugue dire (je)',
          answer: 'je dis',
          subjectId: 'fr',
          gen: 'frconj',
          explanation: '',
        },
        'je disais'
      ).misconceptionCode
    ).toBeUndefined();

    // General -ions / -iez subjunctive disambiguation
    const rParlerSubj = gradeQuestion(
      {
        type: 'text',
        prompt: 'Conjugue parler au subjonctif présent (nous)',
        answer: 'que nous parlions',
        subjectId: 'fr',
        gen: 'frconj',
        explanation: '',
      },
      'nous parlerons'
    );
    expect(rParlerSubj.diagnostic).toBe(
      'Confusion de temps ou de mode en français : tu as conjugué au futur simple au lieu du subjonctif présent (que nous parlions).'
    );

    // Additional bank edge cases: courir imp vs cond, haïr pres vs fut, conditionnel présent cue non-leakage on finir
    const rCourir = gradeQuestion(
      {
        type: 'text',
        prompt: 'Conjugue courir à l’imparfait (il)',
        answer: 'il courait',
        subjectId: 'fr',
        gen: 'frconj',
        explanation: '',
      },
      'il courrait'
    );
    expect(rCourir.diagnostic).toBe(
      'Confusion de temps ou de mode en français : tu as conjugué au conditionnel présent au lieu de l’imparfait (il courait).'
    );

    const rHair = gradeQuestion(
      {
        type: 'text',
        prompt: 'Conjugue haïr au présent (je)',
        answer: 'je hais',
        subjectId: 'fr',
        gen: 'frconj',
        explanation: '',
      },
      'je haïrai'
    );
    expect(rHair.diagnostic).toBe(
      'Confusion de temps ou de mode en français : tu as conjugué au futur simple au lieu du présent de l’indicatif (je hais).'
    );

    // 'conditionnel présent' must NOT leak into indicative 'présent' for ambiguous 'je finis'
    expect(
      gradeQuestion(
        {
          type: 'text',
          prompt: 'Conjugue finir au conditionnel présent (je)',
          answer: 'je finirais',
          subjectId: 'fr',
          gen: 'frconj',
          explanation: '',
        },
        'je finis'
      ).misconceptionCode
    ).toBeUndefined();

    // 2. NEW-3: lookupTypicalError & explainGrammarError parity for tf string answers
    const tfTyp1 = {
      type: 'tf' as const,
      prompt: 'La somme des angles d’un triangle vaut 180°.',
      answer: true,
      typicalErrors: { Faux: 'C’est bien vrai !' },
      explanation: 'Somme = 180°.',
    };
    for (const wrongInput of [false, 'false', 'Faux', '1', 1]) {
      const r = gradeQuestion(tfTyp1, wrongInput);
      expect(r.correct, String(wrongInput)).toBe(false);
      expect(r.misconceptionCode, String(wrongInput)).toBe('grammar_typical_error');
      expect(r.diagnostic, String(wrongInput)).toBe('C’est bien vrai !');
      expect(explainGrammarError(tfTyp1, wrongInput), String(wrongInput)).toBe('C’est bien vrai !');
    }

    const tfTyp2 = {
      type: 'tf' as const,
      prompt: '1 + 1 = 3',
      answer: false,
      typicalErrors: { '0': 'Non, 1 + 1 = 2.' },
      explanation: '1 + 1 = 2.',
    };
    for (const wrongInput of [true, 'true', 'Vrai', '0', 0]) {
      const r = gradeQuestion(tfTyp2, wrongInput);
      expect(r.misconceptionCode, String(wrongInput)).toBe('grammar_typical_error');
      expect(r.diagnostic, String(wrongInput)).toBe('Non, 1 + 1 = 2.');
    }

    // 3. LOW-A: num unit-mismatch guard handles case typos, cross-dimension SI, and compound speed/density units
    const numCurrQ = {
      type: 'num' as const,
      prompt: 'Intensité ?',
      answer: 0.25,
      unit: 'A',
      subjectId: 'phys' as const,
      explanation: '',
    };
    const rCaseMa = gradeQuestion(numCurrQ, '0.25 ma');
    expect(rCaseMa.status).toBe('bad');
    expect(rCaseMa.note).toBe('Attention à l’unité : tu as répondu en ma au lieu de A.');

    const rCrossVolt = gradeQuestion(numCurrQ, '0.25 V');
    expect(rCrossVolt.status).toBe('bad');
    expect(rCrossVolt.note).toBe('Attention à l’unité : tu as répondu en V au lieu de A.');

    const rVolMl = gradeQuestion(
      { type: 'num', prompt: 'V ?', answer: 1, unit: 'L', subjectId: 'phys', explanation: '' },
      '1 ml'
    );
    expect(rVolMl.status).toBe('bad');
    expect(rVolMl.note).toBe('Attention à l’unité : tu as répondu en ml au lieu de L.');

    // Same unit lowercase alias ('1 l' for '1 L') stays 'good'
    expect(
      gradeQuestion(
        { type: 'num', prompt: 'V ?', answer: 1, unit: 'L', subjectId: 'phys', explanation: '' },
        '1 l'
      ).status
    ).toBe('good');

    const rSpeed = gradeQuestion(
      { type: 'num', prompt: 'v ?', answer: 100, unit: 'km/h', subjectId: 'phys', explanation: '' },
      '100 m/s'
    );
    expect(rSpeed.status).toBe('bad');
    expect(rSpeed.note).toBe('Attention à l’unité : tu as répondu en m/s au lieu de km/h.');

    const rDensity = gradeQuestion(
      { type: 'num', prompt: 'ρ ?', answer: 1, unit: 'kg/m³', subjectId: 'phys', explanation: '' },
      '1 g/cm³'
    );
    expect(rDensity.status).toBe('bad');
    expect(rDensity.note).toBe('Attention à l’unité : tu as répondu en g/cm³ au lieu de kg/m³.');

    // Non-SI units ('10 euros' for '10 €') remain accepted
    expect(
      gradeQuestion(
        { type: 'num', prompt: 'Prix ?', answer: 10, unit: '€', subjectId: 'maths', explanation: '' },
        '10 euros'
      ).status
    ).toBe('good');

    // 4. LOW-D: denominator space guard & EN multi-word subject after auxiliary
    expect(parseNumericInput('1/2 3')).toBeNull();
    expect(parseNumericInput('1/2.5 3')).toBeNull();
    expect(parseNumericInput('1/1 000')?.value).toBeCloseTo(0.001, 10);
    expect(parseNumericInput('1 000 / 2 000')?.value).toBeCloseTo(0.5, 10);

    const rEnMultiWordSubj = gradeQuestion(
      {
        type: 'text',
        prompt: 'Did your sister … the film?',
        answer: 'like',
        subjectId: 'en',
        explanation: '',
      },
      'liked'
    );
    expect(rEnMultiWordSubj.misconceptionCode).toBe('lang_tense_mode_confusion');
    expect(rEnMultiWordSubj.diagnostic).toBe(
      'Après l’auxiliaire did/didn’t, le verbe reste à la base verbale (sans -ed ni prétérit) : like.'
    );
  });

  it('svg-builders.ts: eliminates NaN/Infinity attrs (N1) and Infinity labels / bar & rolling-avg collapse (N2) under extreme ±1e308 values', () => {
    // N1: all 8 SVG builders & charts reachable via renderSvgAst or direct call
    const n1Outputs: Array<[string, string]> = [
      [
        'TL huge band',
        renderSvgAst({
          $fig: 'TL',
          args: [
            [
              ['1789', 'A'],
              ['1799', 'B'],
            ],
            { bands: [[-1e308, 1e308, 'Huge']] },
          ],
        }),
      ],
      ['TL pos band', TL([['1789', 'A']], { bands: [[1e308, 1e308, 'Pos']] })],
      [
        'FLOW huge edge',
        renderSvgAst({
          $fig: 'FLOW',
          args: [
            440,
            220,
            [
              ['a', -1e308, -1e308, 'A'],
              ['b', 1e308, 1e308, 'B'],
            ],
            [['a', 'b', 'edge']],
          ],
        }),
      ],
      [
        'FLOW huge dims',
        FLOW(1e308, 1e308, [['a', -1.5e308, -1.5e308, 'A']], [], { bw: 1e308, bh: 1e308 }),
      ],
      [
        'GRAPH cartesian huge',
        renderSvgAst({
          $fig: 'GRAPH',
          args: [
            {
              mode: 'cartesian',
              points: [
                [1e308, 1e308, 'P'],
                [-1e308, -1e308, 'Q'],
              ],
            },
          ],
        }),
      ],
      [
        'svgBarChart huge barWidth/gap',
        svgBarChart(
          [
            { label: 'A', value: 10 },
            { label: 'B', value: 20 },
          ],
          { barWidth: 1e308, gap: 1e308 }
        ),
      ],
      ['CHAIN huge', renderSvgAst({ $fig: 'CHAIN', args: [['A', 'B', 'C'], { bw: 1e308, h: 1e308 }] })],
      ['CYC huge', renderSvgAst({ $fig: 'CYC', args: [['A', 'B', 'C'], { r: 1e308 }] })],
      [
        'S huge',
        renderSvgAst({
          $fig: 'S',
          args: [{ top: ['G'], bottom: ['L'], h: 1e308, bypass: [['bottom', 0, 1e308, 'V']] }],
        }),
      ],
      [
        'P huge',
        renderSvgAst({
          $fig: 'P',
          args: [{ top: ['G'], right: ['L', 'L'], rungs: [['L1'], ['L2']], gap: 1e308 }],
        }),
      ],
    ];

    for (const [label, out] of n1Outputs) {
      expect(out, label).toContain('<svg');
      expect(out, label).toContain('</svg>');
      expect(out, label).not.toContain('NaN');
      expect(out, label).not.toContain('Infinity');
    }

    // N2: overflow-safe fmtNum, BARS, GRAPH hist, svgLineChart rolling avg, svgBarChart stacked segments
    const barsExtreme = BARS([['A', 1.6e308]]);
    expect(barsExtreme).not.toContain('Infinity');
    expect(barsExtreme).not.toContain('NaN');
    expect(barsExtreme).toContain('height="170"');
    expect(barsExtreme).toContain('1,6e+308');

    const histExtreme = GRAPH({ mode: 'hist', data: [{ lbl: 'A', v: 1e308 }] });
    expect(histExtreme).not.toContain('Infinity');
    expect(histExtreme).not.toContain('NaN');

    const lineExtreme = svgLineChart(
      [
        { score: 1e308, label: 'A' },
        { score: 1e308, label: 'B' },
      ],
      { maxY: 1e308, target: 1e308, showRollingAvg: true }
    );
    expect(lineExtreme).not.toContain('Infinity');
    expect(lineExtreme).not.toContain('NaN');
    // Rolling-avg polyline must stay at y=20.0 (top), NOT collapse to y=254.0 (bottom)
    const polylines = lineExtreme.match(/<polyline points="([^"]+)"/g) ?? [];
    expect(polylines.length).toBe(2);
    expect(polylines[1]).toContain('44.0,20.0 734.0,20.0');

    const stackedExtreme = svgBarChart([
      {
        label: 'A',
        segments: [
          { value: 1e308, label: 's1' },
          { value: 1e308, label: 's2' },
        ],
      },
    ]);
    expect(stackedExtreme).not.toContain('Infinity');
    expect(stackedExtreme).not.toContain('NaN');
    const segHeights = [...stackedExtreme.matchAll(/<rect[^>]*height="([0-9.]+)"/g)].map((m) =>
      Number(m[1])
    );
    expect(segHeights.length).toBe(2);
    expect(segHeights[0]).toBeGreaterThan(0);
    expect(segHeights[1]).toBeGreaterThan(0);
  });

  it('speech.ts: fixes explicit cross-lang voiceURI fallback flag (N3) and legacy onvoiceschanged out-of-order unsubscribe (N4)', () => {
    const g = globalThis as unknown as Record<string, unknown>;
    const origSynth = g['speechSynthesis'];
    const origUtt = g['SpeechSynthesisUtterance'];

    class FakeUtt implements SpeechUtteranceLike {
      text: string;
      lang = '';
      rate = 1;
      pitch = 1;
      voice: SpeechVoiceLike | null = null;
      onend: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    const legacySynth: {
      getVoices: () => SpeechVoiceLike[];
      speak: () => void;
      cancel: () => void;
      onvoiceschanged: (() => void) | null;
    } = {
      getVoices: () => [{ name: 'Thomas', lang: 'fr-FR', voiceURI: 'fr-thomas', localService: true }],
      speak: () => {},
      cancel: () => {},
      onvoiceschanged: null,
    };

    g['SpeechSynthesisUtterance'] = FakeUtt;
    g['speechSynthesis'] = legacySynth;

    try {
      resetSpeechCache();
      const frOnlyProvider: SpeechProvider = {
        isSupported: () => true,
        getVoices: () => [{ name: 'Thomas', lang: 'fr-FR', voiceURI: 'fr-thomas', localService: true }],
        speak: () => {},
        cancel: () => {},
        createUtterance: (text: string) => new FakeUtt(text),
      };

      // N3: Explicit cross-lang voiceURI that resolves to a real voice sets fallback: false
      const crossLangRes = speakText('Hello', 'en', {
        provider: frOnlyProvider,
        voiceURI: 'fr-thomas',
      });
      expect(crossLangRes.spoken).toBe(true);
      expect(crossLangRes.voice?.voiceURI).toBe('fr-thomas');
      expect(crossLangRes.fallback).toBe(false);
      expect(crossLangRes.fallbackMessage).toBe('');

      // Without voiceURI when no 'en' voice exists, fallback stays true
      const missingLangRes = speakText('Hello', 'en', { provider: frOnlyProvider });
      expect(missingLangRes.spoken).toBe(true);
      expect(missingLangRes.voice).toBeNull();
      expect(missingLangRes.fallback).toBe(true);
      expect(missingLangRes.fallbackMessage.length).toBeGreaterThan(0);

      // N4: Legacy onvoiceschanged (no addEventListener) out-of-order unsubscribe must not invoke unsubscribed listener
      setSpeechProvider(frOnlyProvider);
      let c1 = 0;
      let c2 = 0;
      const u1 = onVoicesChanged(() => {
        c1 += 1;
      }, null);
      const u2 = onVoicesChanged(() => {
        c2 += 1;
      }, null);
      u1();
      legacySynth.onvoiceschanged?.();
      expect(c1).toBe(0);
      expect(c2).toBe(1);
      u2();
      legacySynth.onvoiceschanged?.();
      expect(c1).toBe(0);
      expect(c2).toBe(1);
    } finally {
      setSpeechProvider(null);
      resetSpeechCache();
      if (origSynth === undefined) delete g['speechSynthesis'];
      else g['speechSynthesis'] = origSynth;
      if (origUtt === undefined) delete g['SpeechSynthesisUtterance'];
      else g['SpeechSynthesisUtterance'] = origUtt;
    }
  });

  it('content-index.ts: trims untrimmed NotionNode.chapterId and prereqs in user packs (N5)', () => {
    const idx = createContentIndex();
    expect(idx.getNotion('m.5.sym_angles')).not.toBeNull();
    idx.applyUserPacks([
      {
        name: 'WsNotion',
        notions: [
          {
            id: ' custom.n1 ',
            label: 'Test Notion',
            subjectId: ' maths ' as NotionNode['subjectId'],
            level: '4e',
            chapterId: ' m_pyth ',
            prereqs: [' m.5.sym_angles '],
            isPrereqRef: false,
          },
        ],
      },
    ]);

    const custom = idx.getNotion('custom.n1');
    expect(custom).not.toBeNull();
    expect(custom?.id).toBe('custom.n1');
    expect(custom?.chapterId).toBe('m_pyth');
    expect(custom?.subjectId).toBe('maths');
    expect(custom?.prereqs).toEqual(['m.5.sym_angles']);
    expect(idx.getNotionsForChapter('m_pyth').some((n) => n.id === 'custom.n1')).toBe(true);
    expect(idx.getPrereqs('custom.n1').map((n) => n.id)).toEqual(['m.5.sym_angles']);
    expect(idx.getDependents('m.5.sym_angles').some((n) => n.id === 'custom.n1')).toBe(true);
    idx.reloadUserPacks([]);
  });
});


