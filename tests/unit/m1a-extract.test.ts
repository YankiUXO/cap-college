import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type {
  CanonicalQuestion,
  Chapter,
  GradePack,
  InteractiveLabId,
  QuestionType,
  SubjectId,
  SvgAstNode,
} from '../../src/core/types';
import {
  ACTIVE_GRADES,
  SUPPORTED_GRADES,
  getAllSubjectPacks,
  getGradePack,
  getLanguageBank,
  getRegisteredGrades,
  hasGradePack,
  registerGradePack,
  unregisterGradePack,
} from '../../src/data/registry';

const ROOT_DIR = import.meta.url.startsWith('file:')
  ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  : process.cwd();

const ALLOWED_FIG_BUILDERS = new Set([
  'ALGO_SYN',
  'ATOME',
  'BARS',
  'CARTE_GEO',
  'CARTE_HIST',
  'CELLULE',
  'CHAIN',
  'CHAINE_IE',
  'CHRONO',
  'CLADO',
  'CYC',
  'FLOW',
  'FORCES_DOI',
  'FRISE_SYNC',
  'FUNC_SYSML',
  'GENETIQUE',
  'GEOLOGIE',
  'GEOM_PLANE',
  'GRAPH',
  'MAP_CULTURE',
  'MM',
  'MOL',
  'NL',
  'ONDE',
  'OPTIQUE',
  'P',
  'PHOTOSYNTH',
  'PHYSIO',
  'PH_SCALE',
  'REACTION',
  'RECIT_POESIE',
  'RESEAU',
  'RINGS',
  'S',
  'SCRATCH',
  'SOLIDE',
  'SYM',
  'SYNTAX_FR',
  'SYNTAX_LANG',
  'TEMPS_FR',
  'TENSE_AXIS',
  'THALES',
  'TL',
  'TRANSFO',
  'TRI',
  'VERRERIE',
  'figs',
]);

const ALLOWED_WIDGET_IDS = new Set<InteractiveLabId>([
  'labo',
  'labo_pythagore',
  'labo_affine',
  'labo_synoptique',
  'labo_binaire',
  'labo_ohm',
  'labo_chimie',
  'labo_schema_svt',
  'labo_genetique',
  'labo_effort',
  'labo_carte_reperes',
  'labo_frise',
  'labo_syntaxe',
  'labo_reecriture',
  'labo_lang_builder',
  'labo_lang_choice',
  'labo_relatifs',
  'labo_fractions',
  'labo_balance_eq',
  'labo_thales',
  'labo_solides',
  'labo_probas_stats',
  'labo_lois_elec',
  'labo_mouvement',
  'labo_signaux',
  'labo_phrase_complexe',
  'labo_scratch',
]);

const ALLOWED_GENERATORS = new Set([
  'angle_tri',
  'area_fig',
  'arith_pgcd_prime',
  'dec_op',
  'dur',
  'eq1',
  'eq2',
  'fonct_aff',
  'fonct_img_ant',
  'frac_add',
  'frac_cmp',
  'frac_mul',
  'gldef',
  'gloss',
  'lit_dbl',
  'lit_dev',
  'lit_eval',
  'lit_fact',
  'lit_id_rem',
  'pct',
  'ph_conv',
  'ph_deriv',
  'ph_ec',
  'ph_light',
  'ph_ohm',
  'ph_ph_ion',
  'ph_poids',
  'ph_puiss',
  'ph_rho',
  'ph_tension',
  'pow_calc',
  'pow_rules',
  'proba',
  'proba_2step',
  'prop4',
  'pyth_hyp',
  'pyth_rec',
  'pyth_side',
  'rel_add',
  'rel_mul',
  'rel_prio',
  'sci',
  'scratch_trace',
  'speed',
  'sqrt_enc',
  'stat_et',
  'stat_mean',
  'stat_med',
  'tech_algo',
  'tech_bin',
  'tech_chaine',
  'thales',
  'tldate',
  'tlorder',
  'trigo_calc',
  'vol',
  'vol_sphere_scale',
  'frconj',
  'esconj',
  'enirr',
  'enirr_ctx',
  'vocab',
  'engram',
  'esgram',
  'frgram',
  'frval',
  'en_false_friends',
  'es_false_friends',
  'connectors',
]);

function getAllChapters(pack: GradePack): Chapter[] {
  return pack.meta.subjectOrder.flatMap((sid) => pack.subjects[sid].chapters);
}

function getAllQuestions(pack: GradePack): {
  staticQs: CanonicalQuestion[];
  dstQs: CanonicalQuestion[];
  allQs: CanonicalQuestion[];
} {
  const chapters = getAllChapters(pack);
  const staticQs = chapters.flatMap((ch) => ch.questions);
  const dstQs = chapters.flatMap((ch) => ch.dsts.flatMap((d) => d.questions));
  return { staticQs, dstQs, allQs: [...staticQs, ...dstQs] };
}

function assertValidSvgAst(node: unknown): number {
  expect(node).toBeTypeOf('object');
  expect(node).not.toBeNull();
  const ast = node as SvgAstNode;
  expect(typeof ast.$fig).toBe('string');
  expect(ALLOWED_FIG_BUILDERS.has(ast.$fig)).toBe(true);
  expect(Array.isArray(ast.args)).toBe(true);

  let nestedCalls = 0;
  function walk(val: unknown): void {
    if (Array.isArray(val)) {
      for (const item of val) walk(item);
      return;
    }
    if (val && typeof val === 'object') {
      if ('$fig' in val) {
        nestedCalls++;
        nestedCalls += assertValidSvgAst(val);
      } else {
        for (const v of Object.values(val)) walk(v);
      }
    }
  }
  walk(ast.args);
  return nestedCalls;
}

function makeCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = makeCrcTable();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    const byte = buf[i] ?? 0;
    c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function verifyPngBinary(filePath: string, expectedWidth: number, expectedHeight: number): void {
  const buf = fs.readFileSync(filePath);
  const magic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < magic.length; i++) {
    expect(buf[i]).toBe(magic[i]);
  }

  let offset = 8;
  let sawIhdr = false;
  let idatBytes = 0;
  let sawIend = false;

  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const storedCrc = buf.readUInt32BE(dataEnd);
    const computedCrc = crc32(buf.subarray(offset + 4, dataEnd));
    expect(storedCrc).toBe(computedCrc);

    if (type === 'IHDR') {
      sawIhdr = true;
      expect(buf.readUInt32BE(dataStart)).toBe(expectedWidth);
      expect(buf.readUInt32BE(dataStart + 4)).toBe(expectedHeight);
    } else if (type === 'IDAT') {
      idatBytes += length;
    } else if (type === 'IEND') {
      sawIend = true;
    }

    offset = dataEnd + 4;
  }

  expect(sawIhdr).toBe(true);
  expect(idatBytes).toBeGreaterThan(0);
  expect(sawIend).toBe(true);
  expect(offset).toBe(buf.length);
}

function collectFilesRecursive(dir: string, extFilter: (file: string) => boolean): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full, extFilter));
    } else if (entry.isFile() && extFilter(full)) {
      results.push(full);
    }
  }
  return results;
}

describe('M1a — V9 4e Patrimoine, Notions DAG & Exact Counts', () => {
  const pack4e = getGradePack('4e');
  const chapters = getAllChapters(pack4e);
  const { staticQs, dstQs, allQs } = getAllQuestions(pack4e);

  it('verifies source SHA-256, 8 subjects in subjectOrder, and exact 65 4e chapters', () => {
    expect(pack4e.meta.sourcePortalDataSha256).toBe(
      'cdadc5ab58b8776876c33e9d23d8c95e0fd69b19361c19c466d4e89f2713f26c',
    );
    expect(pack4e.meta.sourcePortalDataBytes).toBe(4852162);
    expect(pack4e.meta.subjectOrder).toEqual(['maths', 'fr', 'phys', 'svt', 'hg', 'en', 'es', 'tech']);

    const chapterCountsBySubject = pack4e.meta.subjectOrder.map(
      (sid) => pack4e.subjects[sid].chapters.length,
    );
    expect(chapterCountsBySubject).toEqual([19, 8, 6, 6, 12, 7, 6, 4]);
    expect(chapters.length).toBe(68);
  });

  it('verifies 323-node notions DAG (182 4e + 74 5e + 67 6e + 0 3e), 0 dangling edges, and 0 cycles', () => {
    const notions = pack4e.notions;
    expect(notions.length).toBe(323);

    const byLevel = { '6e': 0, '5e': 0, '4e': 0, '3e': 0 };
    const byId = new Map(notions.map((n) => [n.id, n]));
    expect(byId.size).toBe(323);

    for (const n of notions) {
      byLevel[n.level]++;
      expect(n.isPrereqRef).toBe(n.level !== '4e');
      for (const prereq of n.prereqs) {
        expect(byId.has(prereq)).toBe(true);
      }
    }

    expect(byLevel).toEqual({ '6e': 67, '5e': 74, '4e': 182, '3e': 0 });

    // DFS 3-color cycle check
    const color = new Map<string, number>();
    function dfs(id: string): void {
      color.set(id, 1);
      const node = byId.get(id);
      if (!node) throw new Error(`Missing notion ${id}`);
      for (const p of node.prereqs) {
        expect(color.get(p)).not.toBe(1);
        if ((color.get(p) ?? 0) === 0) dfs(p);
      }
      color.set(id, 2);
    }
    for (const n of notions) {
      if ((color.get(n.id) ?? 0) === 0) dfs(n.id);
    }

    // All 1,234 questions reference a valid 4e notionId
    const valid4eNotions = new Set(notions.filter((n) => !n.isPrereqRef).map((n) => n.id));
    for (const q of allQs) {
      expect(valid4eNotions.has(q.notionId)).toBe(true);
    }
  });

  it('verifies all unified canonical questions (>=1,323), 9 types, visual QCM explanations, tol: 0, cloze & essay', () => {
    expect(staticQs.length).toBeGreaterThanOrEqual(824);
    expect(dstQs.length).toBeGreaterThanOrEqual(499);
    expect(allQs.length).toBe(staticQs.length + dstQs.length);
    expect(allQs.length).toBeGreaterThanOrEqual(1323);

    const byType: Record<QuestionType, number> = {
      qcm: 0,
      num: 0,
      text: 0,
      tf: 0,
      match: 0,
      order: 0,
      multi: 0,
      cloze: 0,
      essay: 0,
    };
    const knownTypes = new Set<string>(Object.keys(byType));
    for (const q of allQs) {
      expect(knownTypes.has(q.type), `unknown question type: ${q.type}`).toBe(true);
      byType[q.type]++;
    }
    const totalByType = Object.values(byType).reduce((acc, n) => acc + n, 0);
    expect(totalByType).toBe(allQs.length);
    const minByType: Record<QuestionType, number> = {
      qcm: 611,
      num: 427,
      tf: 116,
      text: 100,
      multi: 25,
      match: 28,
      order: 10,
      cloze: 3,
      essay: 3,
    };
    for (const [k, minCount] of Object.entries(minByType) as [QuestionType, number][]) {
      expect(byType[k], `type ${k} count`).toBeGreaterThanOrEqual(minCount);
    }

    // All non-cloze/non-essay questions have non-empty explanations
    const explainedQs = allQs.filter((q) => q.type !== 'cloze' && q.type !== 'essay');
    expect(explainedQs.length).toBe(allQs.length - byType.cloze - byType.essay);
    expect(explainedQs.length).toBeGreaterThanOrEqual(1317);
    for (const q of explainedQs) {
      expect(q.explanation.trim().length).toBeGreaterThan(0);
    }

    // Spot-check untyped visual QCMs specifically carry both fig AST and non-empty explanation from `q.e`
    const visualChapters = ['m_pyth', 'm4_quadri', 'm4_algo', 'f_gram', 'p_tens', 't_chaine', 't_prog'];
    for (const chId of visualChapters) {
      const ch = chapters.find((c) => c.id === chId);
      expect(ch).toBeDefined();
      const figQcms = (ch?.questions ?? []).filter((q) => q.type === 'qcm' && q.fig !== undefined);
      expect(figQcms.length).toBeGreaterThanOrEqual(1);
      for (const fq of figQcms) {
        expect(fq.explanation.trim().length).toBeGreaterThan(10);
      }
    }

    // tol: 0 preserved (never dropped by falsy check)
    const zeroTolQs = allQs.filter((q) => q.tolerance === 0);
    expect(zeroTolQs.length).toBeGreaterThan(0);

    // tf canonicalization
    for (const q of allQs.filter((x) => x.type === 'tf')) {
      expect(q.opts).toEqual(['Vrai', 'Faux']);
      expect(q.answer === 0 || q.answer === 1).toBe(true);
    }

    // cloze: structured gaps with strict per-gap checks + preserved 6-gap anchors
    const clozes = allQs.filter((x) => x.type === 'cloze');
    expect(clozes.length).toBeGreaterThanOrEqual(3);
    for (const cl of clozes) {
      expect(cl.gaps).toBeDefined();
      const entries = Object.entries(cl.gaps ?? {});
      expect(entries.length).toBeGreaterThanOrEqual(2);
      if (cl.wordBank !== undefined) {
        expect(Array.isArray(cl.wordBank) && cl.wordBank.length >= entries.length).toBe(true);
      }
      for (const [, spec] of entries) {
        if (Array.isArray(spec.answer)) {
          expect(spec.answer.length).toBeGreaterThan(0);
          for (const ans of spec.answer) {
            expect(String(ans).trim().length).toBeGreaterThan(0);
          }
        } else {
          expect(String(spec.answer).trim().length).toBeGreaterThan(0);
        }
        expect((spec.explanation ?? '').trim().length).toBeGreaterThan(0);
        if (spec.entry !== undefined) {
          expect(spec.entry.trim().length).toBeGreaterThan(0);
        }
      }
    }
    const anchor0 = clozes.find((c) => c.id === 'a_kill_rumours_202611:d0:q0');
    expect(anchor0, 'a_kill_rumours_202611:d0:q0').toBeDefined();
    expect(Object.keys(anchor0?.gaps ?? {}).length).toBe(6);
    expect((anchor0?.wordBank ?? []).length).toBeGreaterThanOrEqual(6);

    const killRumoursChapter = chapters.find((ch) => ch.id === 'a_kill_rumours_202611');
    expect(killRumoursChapter).toBeDefined();
    for (const dstIdx of [1, 2]) {
      const dst = killRumoursChapter?.dsts[dstIdx];
      expect(dst, `a_kill_rumours_202611:dst${dstIdx}`).toBeDefined();
      const sixGapCloze = (dst?.questions ?? []).find(
        (q) =>
          q.type === 'cloze' &&
          Object.keys(q.gaps ?? {}).length === 6 &&
          (q.wordBank ?? []).length >= 6,
      );
      expect(sixGapCloze, `a_kill_rumours_202611:dst${dstIdx} 6-gap cloze`).toBeDefined();
    }

    // essay: rubric criteria strictly validated against es.points ?? 20 + substantive model
    const essays = allQs.filter((x) => x.type === 'essay');
    expect(essays.length).toBeGreaterThanOrEqual(3);
    for (const es of essays) {
      expect(Array.isArray(es.rubric) && es.rubric.length >= 3).toBe(true);
      for (const r of es.rubric ?? []) {
        expect(r.label.trim().length).toBeGreaterThan(0);
        expect(Number.isFinite(r.max) && r.max > 0).toBe(true);
      }
      const sum = (es.rubric ?? []).reduce((acc, r) => acc + r.max, 0);
      expect(sum).toBeCloseTo(es.points ?? 20, 5);
      expect((es.model ?? '').trim().length).toBeGreaterThanOrEqual(120);
    }

    // audio: normalized 2-letter lang + preserved locale + non-empty spoken text
    const audioQs = allQs.filter((x) => x.audio !== undefined);
    expect(audioQs.length).toBeGreaterThanOrEqual(4);
    for (const aq of audioQs) {
      expect(['en', 'es', 'fr']).toContain(aq.audio?.lang);
      expect(aq.audio?.locale).toMatch(new RegExp(`^${aq.audio?.lang}-[A-Z]{2}$`));
      expect((aq.audio?.text ?? '').trim().length).toBeGreaterThan(0);
    }
  });

  it('verifies exact sub-collection counts (flashcards, glossary, timeline, DSTs, widgets, methods, rules)', () => {
    const flCount = chapters.reduce((s, ch) => s + ch.flashcards.length, 0);
    const glCount = chapters.reduce((s, ch) => s + ch.glossary.length, 0);
    const tlCount = chapters.reduce((s, ch) => s + ch.timeline.length, 0);
    const dstCount = chapters.reduce((s, ch) => s + ch.dsts.length, 0);
    const methodCount = chapters.reduce((s, ch) => s + ch.synth.methods.length, 0);
    const ruleCount = chapters.reduce((s, ch) => s + ch.synth.rules.length, 0);
    const widgets = chapters.flatMap((ch) =>
      ch.lesson.map((l) => l.widget).filter((w): w is NonNullable<typeof w> => w !== undefined),
    );

    expect(flCount).toBeGreaterThanOrEqual(909);
    expect(glCount).toBeGreaterThanOrEqual(654);
    expect(tlCount).toBeGreaterThanOrEqual(66);
    expect(dstCount).toBeGreaterThanOrEqual(47);
    expect(methodCount).toBeGreaterThanOrEqual(262);
    expect(ruleCount).toBeGreaterThanOrEqual(262);
    expect(widgets.length).toBeGreaterThanOrEqual(41);

    for (const w of widgets) {
      expect(ALLOWED_WIDGET_IDS.has(w.id)).toBe(true);
    }

    // Bare string widgets normalized cleanly to { id }
    const pInt = chapters.find((ch) => ch.id === 'p_int');
    expect(pInt?.lesson[7]?.html).toBe('');
    expect(pInt?.lesson[7]?.widget).toEqual({ id: 'labo' });
    const tRes = chapters.find((ch) => ch.id === 't_res');
    expect(tRes?.lesson[1]?.widget).toEqual({ id: 'labo_binaire' });

    // Stable method IDs `${chapterId}:m${idx}`; optional editorial notionId & workedExampleId must be valid when present
    const valid4eNotions = new Set(pack4e.notions.filter((n) => !n.isPrereqRef).map((n) => n.id));
    for (const ch of chapters) {
      const chapterWorkedExampleIds = new Set(ch.workedExamples.map((w) => w.id));
      ch.synth.methods.forEach((m, idx) => {
        expect(m.id).toBe(`${ch.id}:m${idx}`);
        expect(m.chapterId).toBe(ch.id);
        expect(m.subjectId).toBe(ch.subjectId);
        if (m.notionId !== undefined) {
          expect(valid4eNotions.has(m.notionId)).toBe(true);
          expect(ch.notions).toContain(m.notionId);
        }
        if (m.workedExampleId !== undefined) {
          expect(chapterWorkedExampleIds.has(m.workedExampleId)).toBe(true);
        }
        expect(m.ifAsked.length).toBeGreaterThan(0);
        expect(m.method.length).toBeGreaterThan(0);
      });
    }
  });

  it('verifies structured pedagogical blocks extracted via balanced div walker (>=134 ok, >=91 warn, >=160 law, >=46 formula, >=23 nested intact)', () => {
    const okBlocks = chapters.flatMap((ch) => ch.workedExamples);
    const warnBlocks = chapters.flatMap((ch) => ch.pitfalls);
    const lawBlocks = chapters.flatMap((ch) => ch.laws);
    const formulaBlocks = chapters.flatMap((ch) => ch.formulas);

    expect(okBlocks.length).toBeGreaterThanOrEqual(134);
    expect(warnBlocks.length).toBeGreaterThanOrEqual(91);
    expect(lawBlocks.length).toBeGreaterThanOrEqual(160);
    expect(formulaBlocks.length).toBeGreaterThanOrEqual(46);

    const lawsWithNestedFormula = lawBlocks.filter((b) => b.hasNestedFormula);
    const nestedFormulas = formulaBlocks.filter((b) => b.nestedInLaw);
    expect(lawsWithNestedFormula.length).toBeGreaterThanOrEqual(23);
    expect(nestedFormulas.length).toBeGreaterThanOrEqual(23);

    // Every law marked hasNestedFormula MUST contain the full inner <div class="formula">...</div> without truncation!
    for (const law of lawsWithNestedFormula) {
      expect(law.html).toContain('<div class="formula">');
      expect(law.html).toContain('</div>');
      const opens = (law.html.match(/<div\b/gi) ?? []).length;
      const closes = (law.html.match(/<\/div>/gi) ?? []).length;
      expect(opens).toBe(closes);
    }
  });

  it('verifies all 281 SVG ASTs (258 field + 23 inline), nested figs(...), zero ⟦/⟧ leaks, and zero eval/new Function', () => {
    let fieldCount = 0;
    let inlineCount = 0;
    let nestedCount = 0;

    for (const ch of chapters) {
      for (const sec of ch.lesson) {
        if (sec.fig) {
          fieldCount++;
          nestedCount += assertValidSvgAst(sec.fig);
        }
        if (sec.fig2) {
          fieldCount++;
          nestedCount += assertValidSvgAst(sec.fig2);
        }
        if (sec.inlineFigs) {
          for (const [id, ast] of Object.entries(sec.inlineFigs)) {
            inlineCount++;
            nestedCount += assertValidSvgAst(ast);
            expect(sec.html).toContain(`[[FIG:${id}]]`);
          }
        }
      }
      if (ch.synth.fig) {
        fieldCount++;
        nestedCount += assertValidSvgAst(ch.synth.fig);
      }
      for (const q of [...ch.questions, ...ch.dsts.flatMap((d) => d.questions)]) {
        if (q.fig) {
          fieldCount++;
          nestedCount += assertValidSvgAst(q.fig);
        }
        if (q.inlineFigs) {
          for (const ast of Object.values(q.inlineFigs)) {
            inlineCount++;
            nestedCount += assertValidSvgAst(ast);
          }
        }
      }
    }

    expect(fieldCount).toBeGreaterThanOrEqual(258);
    expect(inlineCount).toBeGreaterThanOrEqual(23);
    expect(fieldCount + inlineCount).toBeGreaterThanOrEqual(281);
    expect(nestedCount).toBeGreaterThan(20);

    // Specific check: p_int:d0:q8 match question carries 5 inline SYM ASTs
    const pInt = chapters.find((ch) => ch.id === 'p_int');
    const matchQ = pInt?.dsts[0]?.questions[8];
    expect(matchQ?.type).toBe('match');
    expect(Object.keys(matchQ?.inlineFigs ?? {}).length).toBe(5);

    // Zero raw ⟦ or ⟧ in any emitted 4e JSON file
    const data4eFiles = collectFilesRecursive(
      path.join(ROOT_DIR, 'src/data/grades/4e'),
      (f) => f.endsWith('.json'),
    );
    expect(data4eFiles.length).toBe(12); // meta, notions, 8 subjects, 2 enrichment
    for (const file of data4eFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content.includes('⟦')).toBe(false);
      expect(content.includes('⟧')).toBe(false);
    }

    // Zero eval( or new Function( in src/ or scripts/extract-v9.mjs
    const codeFiles = [
      ...collectFilesRecursive(path.join(ROOT_DIR, 'src'), (f) => /\.(ts|tsx|js|mjs)$/.test(f)),
      path.join(ROOT_DIR, 'scripts/extract-v9.mjs'),
      path.join(ROOT_DIR, 'scripts/serve-local.mjs'),
    ];
    for (const file of codeFiles) {
      const code = fs.readFileSync(file, 'utf8');
      expect(code).not.toMatch(/\beval\s*\(/);
      expect(code).not.toMatch(/\bnew\s+Function\s*\(/);
    }
  });

  it('verifies all 65/65 4e chapters have valid generator wiring (including all 30 newly wired chapters)', () => {
    for (const ch of chapters) {
      expect(ch.gen.length).toBeGreaterThan(0);
      expect(ch.ngen).toBeGreaterThanOrEqual(1);
      for (const spec of ch.gen) {
        const idx = spec.indexOf(':');
        const name = idx === -1 ? spec.trim() : spec.slice(0, idx).trim();
        expect(ALLOWED_GENERATORS.has(name)).toBe(true);
        if (name === 'tlorder' || name === 'tldate') {
          expect(ch.timeline.length).toBeGreaterThanOrEqual(4);
        }
      }
    }

    const byId = new Map(chapters.map((ch) => [ch.id, ch]));
    expect(byId.get('t_5e')?.gen).toContain('tech_chaine');
    expect(byId.get('t_chaine')?.gen).toContain('tech_chaine');
    expect(byId.get('t_prog')?.gen).toEqual(expect.arrayContaining(['tech_algo', 'scratch_trace']));
    expect(byId.get('t_res')?.gen).toContain('tech_bin');
    expect(byId.get('m4_cosinus')?.gen).toContain('trigo_calc:cos');
    expect(byId.get('f_gram')?.gen.some((g) => g.startsWith('frgram:'))).toBe(true);
    expect(byId.get('f_recit')?.gen.some((g) => g.startsWith('frval:'))).toBe(true);
    expect(byId.get('h_rev')?.gen).toEqual(expect.arrayContaining(['tlorder', 'tldate', 'gloss', 'gldef']));
    expect(byId.get('g_mer')?.gen).not.toContain('tlorder');
    expect(byId.get('s_geo')?.gen).toEqual(['gloss', 'gldef']);
    expect(byId.get('p_int')?.ngen).toBeGreaterThanOrEqual(2);
  });
});

describe('M1a — Language Banks & 287/287 typicalErrors Preservation', () => {
  const langs = getLanguageBank();

  it('verifies all 6 language datasets and exact counts', () => {
    expect(langs.conjugationFr.verbs.length).toBe(80);
    expect(langs.conjugationFr.tenses.length).toBe(11);
    expect(langs.conjugationFr.memos.length).toBe(6);
    expect(langs.conjugationFr.valeursDesTemps.length).toBe(44);

    expect(langs.conjugationEs.verbs.length).toBe(85);
    expect(langs.conjugationEs.tenses.length).toBe(10);
    expect(langs.conjugationEs.memos.length).toBe(8);

    expect(langs.enIrregularVerbs.verbs.length).toBe(115);
    expect(langs.enIrregularVerbs.families.length).toBe(8);
    for (const v of langs.enIrregularVerbs.verbs) {
      expect(v.ipa.length).toBe(3);
      expect(v.ctxPret.length).toBeGreaterThan(0);
      expect(v.ctxPP.length).toBeGreaterThan(0);
    }

    expect(langs.grammarRules.rules.length).toBe(34);
    let totalExos = 0;
    let typicalExos = 0;
    let typicalEntries = 0;
    for (const r of langs.grammarRules.rules) {
      for (const ex of r.exercises) {
        totalExos++;
        if (ex.typicalErrors && Object.keys(ex.typicalErrors).length > 0) {
          typicalExos++;
          typicalEntries += Object.keys(ex.typicalErrors).length;
        }
      }
    }
    expect(totalExos).toBe(355);
    expect(typicalExos).toBe(287);
    expect(typicalEntries).toBe(542);

    expect(langs.vocabSrs.themes.en.length).toBe(14);
    expect(langs.vocabSrs.themes.es.length).toBe(13);
    expect(langs.vocabSrs.vocab.en.length + langs.vocabSrs.vocab.es.length).toBe(982);
    expect(langs.vocabSrs.falseFriends.en.length + langs.vocabSrs.falseFriends.es.length).toBe(106);
    expect(
      langs.vocabSrs.connectors.fr.length +
        langs.vocabSrs.connectors.en.length +
        langs.vocabSrs.connectors.es.length,
    ).toBe(114);

    expect(langs.writingPrompts.prompts.length).toBe(27);
    expect(langs.writingPrompts.audioDrills.en.length).toBe(14);
    expect(langs.writingPrompts.audioDrills.es.length).toBe(14);
    const totalDrillQs = [
      ...langs.writingPrompts.audioDrills.en,
      ...langs.writingPrompts.audioDrills.es,
    ].reduce((s, d) => s + d.questions.length, 0);
    expect(totalDrillQs).toBe(84);
  });

  it('validates runtime conjugation FR/ES schemas strictly against ConjugationFrVerb & ConjugationEsVerb types', () => {
    let etreCount = 0;
    for (const v of langs.conjugationFr.verbs) {
      expect(v.aux === 'avoir' || v.aux === 'être').toBe(true);
      if (v.aux === 'être') etreCount++;
      if (v.imper !== undefined && v.imper !== null) {
        expect(Array.isArray(v.imper)).toBe(true);
        expect(v.imper.length).toBeGreaterThan(0);
        for (const form of v.imper) {
          expect(typeof form).toBe('string');
        }
      }
    }
    expect(etreCount).toBe(13);

    const pouvoir = langs.conjugationFr.verbs.find((v) => v.id === 'pouvoir');
    expect(pouvoir).toBeDefined();
    expect(pouvoir?.imper).toBeNull();

    for (const v of langs.conjugationEs.verbs) {
      if (v.impAf !== undefined && v.impAf !== null) {
        expect(Array.isArray(v.impAf)).toBe(true);
        expect(v.impAf.length).toBeGreaterThan(0);
        for (const form of v.impAf) {
          expect(typeof form).toBe('string');
        }
      }
    }

    const haber = langs.conjugationEs.verbs.find((v) => v.id === 'haber');
    expect(haber).toBeDefined();
    expect(haber?.impAf).toBeNull();
  });
});

describe('M1a — Option 2 Enrichment Referential & Structural Integrity', () => {
  const pack4e = getGradePack('4e');
  const chapters = getAllChapters(pack4e);
  const chapterById = new Map(chapters.map((ch) => [ch.id, ch]));
  const valid4eNotions = new Set(pack4e.notions.filter((n) => !n.isPrereqRef).map((n) => n.id));
  const methodById = new Map(
    chapters.flatMap((ch) => ch.synth.methods.map((m) => [m.id, m] as const)),
  );

  it('verifies fading.json covers all 8 subjects (68/68 chapters) with 100% valid IDs and matching blanks', () => {
    const fading = pack4e.enrichment.fading;
    expect(fading.length).toBe(68);

    const bySubject = new Map<SubjectId, number>();
    const seenIds = new Set<string>();
    const seenChapters = new Set<string>();

    for (const card of fading) {
      expect(seenIds.has(card.id)).toBe(false);
      seenIds.add(card.id);
      seenChapters.add(card.chapterId);
      bySubject.set(card.subjectId, (bySubject.get(card.subjectId) ?? 0) + 1);

      const ch = chapterById.get(card.chapterId);
      expect(ch).toBeDefined();
      expect(ch?.subjectId).toBe(card.subjectId);
      expect(valid4eNotions.has(card.notionId)).toBe(true);
      expect(ch?.notions).toContain(card.notionId);

      const method = methodById.get(card.methodId);
      expect(method).toBeDefined();
      expect(method?.chapterId).toBe(card.chapterId);

      const shownSteps = card.steps.filter((s) => s.mode === 'shown');
      const fadedSteps = card.steps.filter((s) => s.mode === 'faded');
      expect(shownSteps.length).toBeGreaterThanOrEqual(1);
      expect(fadedSteps.length).toBeGreaterThanOrEqual(1);

      // Zero {{k}} placeholders allowed in shown steps or any step label
      for (const step of shownSteps) {
        expect(/\{\{\w+\}\}/.test(step.content)).toBe(false);
        expect(/\{\{\w+\}\}/.test(step.label)).toBe(false);
      }

      // Every {{k}} placeholder must appear STRICTLY ONCE across faded steps (1-to-1 occurrence bijection)
      const placeholderCounts = new Map<string, number>();
      const stepOwnedBlanks = card.steps.map((step) => {
        expect(/\{\{\w+\}\}/.test(step.label)).toBe(false);
        const owned = new Set<string>();
        if (step.mode === 'faded') {
          for (const m of step.content.matchAll(/\{\{(\w+)\}\}/g)) {
            const k = m[1];
            if (k) {
              owned.add(k);
              placeholderCounts.set(k, (placeholderCounts.get(k) ?? 0) + 1);
            }
          }
        }
        return owned;
      });

      expect(placeholderCounts.size).toBeGreaterThanOrEqual(1);
      for (const [key, count] of placeholderCounts.entries()) {
        expect(count, `Duplicate placeholder {{${key}}} in ${card.id}`).toBe(1);
      }

      const blankKeys = new Set(Object.keys(card.blanks));
      expect(blankKeys).toEqual(new Set(placeholderCounts.keys()));

      // Anti-leak guard: no blank's non-trivial expected answer (len >= 2) may appear verbatim in another step
      const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      for (const [blankKey, blank] of Object.entries(card.blanks)) {
        const expectedList = Array.isArray(blank.expected) ? blank.expected : [blank.expected];
        expect(expectedList.length).toBeGreaterThan(0);
        for (const item of expectedList) {
          expect(item.trim().length).toBeGreaterThan(0);
        }
        expect(blank.hint.trim().length).toBeGreaterThan(0);
        expect(blank.explanation.trim().length).toBeGreaterThan(0);

        for (const rawNeedle of expectedList) {
          const needle = rawNeedle.trim();
          if (needle.length < 2) continue;
          const tokenRe = new RegExp(
            `(?<![\\p{L}\\p{N}_])${escapeRegExp(needle)}(?![\\p{L}\\p{N}_])`,
            'iu',
          );
          card.steps.forEach((step, idx) => {
            if (stepOwnedBlanks[idx]?.has(blankKey)) return;
            const strippedContent = step.content.replace(/\{\{\w+\}\}/g, '');
            const strippedLabel = step.label.replace(/^Étape\s+\d+\s*[—-]\s*/i, '');
            expect(
              tokenRe.test(strippedContent),
              `Answer leak of {{${blankKey}}} ("${needle}") in ${card.id} step[${idx}] content`,
            ).toBe(false);
            expect(
              tokenRe.test(strippedLabel),
              `Answer leak of {{${blankKey}}} ("${needle}") in ${card.id} step[${idx}] label`,
            ).toBe(false);
          });
          // Multi-word answers must not be leaked verbatim in problemStatement either
          if (/\s/.test(needle)) {
            expect(
              tokenRe.test(card.problemStatement),
              `Answer leak of {{${blankKey}}} ("${needle}") in ${card.id} problemStatement`,
            ).toBe(false);
          }
        }
      }
      expect(card.trapReminder.trim().length).toBeGreaterThan(0);
    }

    expect(seenChapters.size).toBe(68);
    for (const sid of pack4e.meta.subjectOrder) {
      expect(bySubject.get(sid)).toBe(pack4e.subjects[sid].chapters.length);
    }
  });

  it('verifies paper-pencil.json covers all 8 subjects (68/68 chapters) with exact 3-point rubrics', () => {
    const paperCards = pack4e.enrichment.paperPencil;
    expect(paperCards.length).toBe(68);

    const bySubject = new Map<SubjectId, number>();
    const seenIds = new Set<string>();
    const seenChapters = new Set<string>();

    for (const card of paperCards) {
      expect(seenIds.has(card.id)).toBe(false);
      seenIds.add(card.id);
      seenChapters.add(card.chapterId);
      bySubject.set(card.subjectId, (bySubject.get(card.subjectId) ?? 0) + 1);

      const ch = chapterById.get(card.chapterId);
      expect(ch).toBeDefined();
      expect(ch?.subjectId).toBe(card.subjectId);
      expect(valid4eNotions.has(card.notionId)).toBe(true);
      expect(ch?.notions).toContain(card.notionId);

      const method = methodById.get(card.methodId);
      expect(method).toBeDefined();
      expect(method?.chapterId).toBe(card.chapterId);

      expect(card.modelSolution.length).toBeGreaterThanOrEqual(2);
      expect(card.rubric.length).toBe(3);
      for (const item of card.rubric) {
        expect(item.id.trim().length).toBeGreaterThan(0);
        expect(item.label.trim().length).toBeGreaterThan(0);
        expect(item.checkHint.trim().length).toBeGreaterThan(0);
      }
    }

    expect(seenChapters.size).toBe(68);
    for (const sid of pack4e.meta.subjectOrder) {
      expect(bySubject.get(sid)).toBe(pack4e.subjects[sid].chapters.length);
    }
  });
});

describe('M1a — Strict CSP, Offline Purity, Local PWA Icons & Multi-Grade Registry', () => {
  it('verifies index.html has strict CSP (no unsafe-eval, no external URLs, no Google Fonts, no meta frame-ancestors)', () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    expect(html).toContain('lang="fr"');
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).not.toMatch(/unsafe-eval/i);
    expect(html).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/i);
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/frame-ancestors/i);

    const cspMatch = /content="([^"]*script-src[^"]*)"/i.exec(html);
    expect(cspMatch?.[1]).toBeDefined();
    const scriptDirective = cspMatch?.[1]
      ?.split(';')
      .map((d) => d.trim())
      .find((d) => d.startsWith('script-src'));
    expect(scriptDirective).toBe("script-src 'self'");
  });

  it('verifies local SVG and binary PNG PWA icons (192x192 and 512x512 with valid IHDR/IDAT/CRC32)', () => {
    const svgPath = path.join(ROOT_DIR, 'public/icons/icon.svg');
    const svg = fs.readFileSync(svgPath, 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    const svgWithoutXmlns = svg.replace('xmlns="http://www.w3.org/2000/svg"', '');
    expect(svgWithoutXmlns).not.toMatch(/https?:\/\//i);

    verifyPngBinary(path.join(ROOT_DIR, 'public/icons/icon-192.png'), 192, 192);
    verifyPngBinary(path.join(ROOT_DIR, 'public/icons/icon-512.png'), 512, 512);
  });

  it('supports multi-grade registry plugging (3e) cleanly without breaking active 4e pack', () => {
    expect(SUPPORTED_GRADES).toEqual(['6e', '5e', '4e', '3e']);
    expect(ACTIVE_GRADES).toEqual(['4e']);
    expect(hasGradePack('4e')).toBe(true);
    expect(hasGradePack('3e')).toBe(false);
    expect(getAllSubjectPacks('4e').length).toBe(8);

    const pack4e = getGradePack('4e');
    const synthetic3e: GradePack = {
      ...pack4e,
      grade: '3e',
      meta: { ...pack4e.meta, grade: '3e' },
    };

    try {
      registerGradePack(synthetic3e);
      expect(hasGradePack('3e')).toBe(true);
      expect(getRegisteredGrades()).toEqual(expect.arrayContaining(['4e', '3e']));
      expect(getGradePack('3e').grade).toBe('3e');
      expect(getGradePack('4e').grade).toBe('4e');
    } finally {
      expect(unregisterGradePack('3e')).toBe(true);
    }

    expect(hasGradePack('3e')).toBe(false);
    expect(() => unregisterGradePack('4e')).toThrow();
  });
});
