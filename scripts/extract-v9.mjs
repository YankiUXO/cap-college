import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXPECTED_SHA256 = 'cdadc5ab58b8776876c33e9d23d8c95e0fd69b19361c19c466d4e89f2713f26c';
const EXPECTED_BYTES = 4852162;

const DEFAULT_SOURCE = '/home/antigravity/upload/Portail_Revision_College_v9.html';
const DEFAULT_OUT_DIR = path.resolve(fileURLToPath(new URL('../src/data', import.meta.url)));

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

const ALLOWED_WIDGET_IDS = new Set([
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
]);

const ALLOWED_GENERATORS = new Set([
  // 57 built-in core generators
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
  // 12 language generators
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

const ALLOWED_QUESTION_TYPES = new Set([
  'qcm',
  'num',
  'text',
  'tf',
  'match',
  'order',
  'multi',
  'cloze',
  'essay',
]);

const SUBJECT_SHORT_NAMES = {
  maths: 'Maths',
  fr: 'Français',
  phys: 'Physique',
  svt: 'SVT',
  hg: 'Hist-Géo',
  en: 'Anglais',
  es: 'Espagnol',
  tech: 'Techno',
};

// Verified wiring plan for all 30 4e chapters that lacked `.gen` in V9.
const PROPOSED_WIRING_30 = {
  m4_quadri: { gen: ['angle_tri:quad', 'area_fig', 'gloss', 'gldef'], ngen: 3 },
  m4_cosinus: { gen: ['trigo_calc:cos', 'gloss', 'gldef'], ngen: 3 },
  m4_transfo: {
    gen: ['angle_tri', 'thales', 'vol_sphere_scale:scale', 'gloss', 'gldef'],
    ngen: 4,
  },
  m4_annales_dst: {
    gen: [
      'rel_prio',
      'frac_add',
      'frac_mul',
      'pow_rules',
      'sci',
      'lit_dev',
      'lit_dbl',
      'lit_fact',
      'eq1',
      'eq2',
      'pyth_hyp',
      'prop4',
      'pct',
      'dur',
      'speed',
      'thales',
      'trigo_calc:cos',
      'vol',
      'gloss',
      'gldef',
    ],
    ngen: 5,
  },
  m4_annales_ie: {
    gen: [
      'rel_add',
      'rel_mul',
      'rel_prio',
      'frac_add',
      'frac_mul',
      'pow_calc',
      'pow_rules',
      'sci',
      'lit_dev',
      'lit_eval',
      'lit_fact',
      'eq1',
      'pyth_hyp',
      'pyth_side',
      'pyth_rec',
      'sqrt_enc',
      'pct',
      'dur',
      'speed',
      'trigo_calc:cos',
      'area_fig',
      'vol',
      'gloss',
      'gldef',
    ],
    ngen: 5,
  },
  f_recit: {
    gen: ['frval:imparfait,passe_simple', 'frconj:imparfait,passe_simple', 'gloss', 'gldef'],
    ngen: 3,
  },
  f_gram: {
    gen: ['frgram:fr_classes_gram,fr_fonctions_phrase,fr_phrase_complexe', 'gloss', 'gldef'],
    ngen: 4,
  },
  f_poe: { gen: ['frgram:fr_figures_style', 'gloss', 'gldef'], ngen: 3 },
  f_info: {
    gen: ['frgram:fr_discours_indirect,fr_negation_interrogation', 'connectors:fr', 'gloss', 'gldef'],
    ngen: 3,
  },
  f_paragraphe_argumente_202611: {
    gen: ['connectors:fr', 'frgram:fr_ponctuation_reprises,fr_phrase_complexe', 'gloss', 'gldef'],
    ngen: 3,
  },
  s_5e: { gen: ['gloss', 'gldef'], ngen: 3 },
  s_geo: { gen: ['gloss', 'gldef'], ngen: 3 },
  s_rep: { gen: ['gloss', 'gldef'], ngen: 3 },
  s_nerf: { gen: ['gloss', 'gldef'], ngen: 3 },
  s_imm: { gen: ['gloss', 'gldef'], ngen: 3 },
  h_5e: { gen: ['gloss', 'gldef', 'tlorder', 'tldate'], ngen: 4 },
  h_xviii: { gen: ['gloss', 'gldef', 'tlorder', 'tldate'], ngen: 4 },
  h_rev: { gen: ['gloss', 'gldef', 'tlorder', 'tldate'], ngen: 4 },
  h_ind: { gen: ['gloss', 'gldef', 'tlorder', 'tldate'], ngen: 4 },
  h_col: { gen: ['gloss', 'gldef', 'tlorder', 'tldate'], ngen: 4 },
  h_rep: { gen: ['gloss', 'gldef', 'tlorder', 'tldate'], ngen: 4 },
  g_5e: { gen: ['gloss', 'gldef'], ngen: 3 },
  g_urb: { gen: ['gloss', 'gldef'], ngen: 3 },
  g_mob: { gen: ['gloss', 'gldef'], ngen: 3 },
  g_mer: { gen: ['gloss', 'gldef'], ngen: 3 },
  a_kill_rumours_202611: {
    gen: [
      'engram:en_past_simp_cont',
      'enirr:pret',
      'enirr_ctx:pret',
      'vocab:en.School',
      'en_false_friends',
      'gloss',
      'gldef',
    ],
    ngen: 4,
  },
  t_5e: { gen: ['tech_chaine', 'gloss', 'gldef'], ngen: 3 },
  t_chaine: { gen: ['tech_chaine', 'gloss', 'gldef'], ngen: 4 },
  t_prog: { gen: ['tech_algo', 'scratch_trace', 'gloss', 'gldef'], ngen: 4 },
  t_res: { gen: ['tech_bin', 'gloss', 'gldef'], ngen: 4 },
};

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// ---------------------------------------------------------------------------
// CLI Argument Parser
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  let source = DEFAULT_SOURCE;
  let outDir = DEFAULT_OUT_DIR;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--source') {
      const next = argv[i + 1];
      if (!next) throw new Error('Missing value for --source');
      source = path.resolve(next);
      i++;
    } else if (arg === '--out-dir') {
      const next = argv[i + 1];
      if (!next) throw new Error('Missing value for --out-dir');
      outDir = path.resolve(next);
      i++;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  return { source, outDir };
}

// ---------------------------------------------------------------------------
// Zero-eval Recursive-Descent SVG Expression Parser
// ---------------------------------------------------------------------------

function parseSvgExpr(input, contextLabel) {
  const src = input.trim();
  let pos = 0;

  function fail(msg) {
    throw new Error(`SVG AST parse error (${contextLabel}) at offset ${pos}: ${msg} | near: ${JSON.stringify(src.slice(Math.max(0, pos - 20), pos + 40))}`);
  }

  function skipWs() {
    while (pos < src.length) {
      const ch = src.charCodeAt(pos);
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 0xfeff) {
        pos++;
      } else {
        break;
      }
    }
  }

  function peek() {
    skipWs();
    return pos < src.length ? src[pos] : '';
  }

  function isIdentStart(ch) {
    return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_' || ch === '$';
  }

  function isIdentPart(ch) {
    return isIdentStart(ch) || (ch >= '0' && ch <= '9');
  }

  function isDigit(ch) {
    return ch >= '0' && ch <= '9';
  }

  function parseIdent() {
    skipWs();
    const start = pos;
    if (pos >= src.length || !isIdentStart(src[pos])) {
      fail('Expected identifier');
    }
    pos++;
    while (pos < src.length && isIdentPart(src[pos])) {
      pos++;
    }
    return src.slice(start, pos);
  }

  function parseString() {
    skipWs();
    const quote = src[pos];
    if (quote !== '"' && quote !== "'") {
      fail('Expected string quote');
    }
    pos++;
    let out = '';
    while (pos < src.length) {
      const ch = src[pos];
      if (ch === quote) {
        pos++;
        return out;
      }
      if (ch === '\\') {
        pos++;
        if (pos >= src.length) fail('Unterminated string escape');
        const esc = src[pos++];
        switch (esc) {
          case '"':
          case "'":
          case '\\':
          case '/':
            out += esc;
            break;
          case 'n':
            out += '\n';
            break;
          case 'r':
            out += '\r';
            break;
          case 't':
            out += '\t';
            break;
          case 'b':
            out += '\b';
            break;
          case 'f':
            out += '\f';
            break;
          case 'v':
            out += '\v';
            break;
          case '0':
            out += '\0';
            break;
          case 'x': {
            const hex = src.slice(pos, pos + 2);
            if (!/^[0-9a-fA-F]{2}$/.test(hex)) fail('Invalid \\x escape');
            pos += 2;
            out += String.fromCharCode(Number.parseInt(hex, 16));
            break;
          }
          case 'u': {
            const hex = src.slice(pos, pos + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('Invalid \\u escape');
            pos += 4;
            out += String.fromCharCode(Number.parseInt(hex, 16));
            break;
          }
          default:
            out += esc;
            break;
        }
      } else {
        out += ch;
        pos++;
      }
    }
    fail('Unterminated string literal');
  }

  function parseNumber() {
    skipWs();
    const start = pos;
    if (src[pos] === '-' || src[pos] === '+') {
      pos++;
      skipWs();
    }
    const digitStart = pos;
    while (pos < src.length && isDigit(src[pos])) {
      pos++;
    }
    if (src[pos] === '.') {
      pos++;
      while (pos < src.length && isDigit(src[pos])) {
        pos++;
      }
    }
    if (pos === digitStart || (pos === digitStart + 1 && src[digitStart] === '.')) {
      fail('Invalid number literal');
    }
    if (src[pos] === 'e' || src[pos] === 'E') {
      pos++;
      if (src[pos] === '+' || src[pos] === '-') {
        pos++;
      }
      const expStart = pos;
      while (pos < src.length && isDigit(src[pos])) {
        pos++;
      }
      if (pos === expStart) fail('Invalid exponent in number literal');
    }
    const rawNum = src.slice(start, pos).replace(/\s+/g, '');
    const value = Number(rawNum);
    if (!Number.isFinite(value)) {
      fail(`Non-finite number literal: ${rawNum}`);
    }
    return value;
  }

  function parseArray() {
    skipWs();
    if (src[pos] !== '[') fail('Expected "["');
    pos++;
    const items = [];
    skipWs();
    if (src[pos] === ']') {
      pos++;
      return items;
    }
    while (pos < src.length) {
      items.push(parseValue());
      skipWs();
      if (src[pos] === ',') {
        pos++;
        skipWs();
        if (src[pos] === ']') {
          pos++;
          return items;
        }
      } else if (src[pos] === ']') {
        pos++;
        return items;
      } else {
        fail('Expected "," or "]" in array literal');
      }
    }
    fail('Unterminated array literal');
  }

  function parseObject() {
    skipWs();
    if (src[pos] !== '{') fail('Expected "{"');
    pos++;
    const obj = {};
    skipWs();
    if (src[pos] === '}') {
      pos++;
      return obj;
    }
    while (pos < src.length) {
      skipWs();
      let key;
      const ch = src[pos];
      if (ch === '"' || ch === "'") {
        key = parseString();
      } else if (isIdentStart(ch)) {
        key = parseIdent();
      } else if (isDigit(ch)) {
        const start = pos;
        while (pos < src.length && isDigit(src[pos])) pos++;
        key = src.slice(start, pos);
      } else {
        fail('Expected object property key');
      }

      if (FORBIDDEN_KEYS.has(key)) {
        fail(`Forbidden object key: ${key}`);
      }

      skipWs();
      if (src[pos] !== ':') fail(`Expected ":" after key "${key}"`);
      pos++;
      obj[key] = parseValue();

      skipWs();
      if (src[pos] === ',') {
        pos++;
        skipWs();
        if (src[pos] === '}') {
          pos++;
          return obj;
        }
      } else if (src[pos] === '}') {
        pos++;
        return obj;
      } else {
        fail('Expected "," or "}" in object literal');
      }
    }
    fail('Unterminated object literal');
  }

  function parseCall(identName) {
    if (!ALLOWED_FIG_BUILDERS.has(identName)) {
      fail(`Unknown SVG builder function: "${identName}"`);
    }
    skipWs();
    if (src[pos] !== '(') fail(`Expected "(" after builder "${identName}"`);
    pos++;
    const args = [];
    skipWs();
    if (src[pos] === ')') {
      pos++;
      return { $fig: identName, args };
    }
    while (pos < src.length) {
      args.push(parseValue());
      skipWs();
      if (src[pos] === ',') {
        pos++;
        skipWs();
        if (src[pos] === ')') {
          pos++;
          return { $fig: identName, args };
        }
      } else if (src[pos] === ')') {
        pos++;
        return { $fig: identName, args };
      } else {
        fail(`Expected "," or ")" in call to "${identName}"`);
      }
    }
    fail(`Unterminated call to "${identName}"`);
  }

  function parseValue() {
    const ch = peek();
    if (!ch) fail('Unexpected end of expression');
    if (ch === '"' || ch === "'") return parseString();
    if (ch === '[') return parseArray();
    if (ch === '{') return parseObject();
    if (ch === '-' || ch === '+' || isDigit(ch)) return parseNumber();
    if (isIdentStart(ch)) {
      const ident = parseIdent();
      if (ident === 'true') return true;
      if (ident === 'false') return false;
      if (ident === 'null') return null;
      skipWs();
      if (src[pos] === '(') {
        return parseCall(ident);
      }
      fail(`Unsupported bare identifier "${ident}"`);
    }
    fail(`Unexpected token "${ch}"`);
  }

  const rootIdent = parseIdent();
  const ast = parseCall(rootIdent);
  skipWs();
  if (pos !== src.length) {
    fail(`Unexpected trailing content "${src.slice(pos)}"`);
  }
  return ast;
}

// ---------------------------------------------------------------------------
// Balanced <div> Depth Parser for Structured Pedagogical Blocks
// ---------------------------------------------------------------------------

function extractPedagogicalBlocks(chapterId, lessonIndex, heading, html, lessonInlineFigs, counters) {
  const workedExamples = [];
  const pitfalls = [];
  const laws = [];
  const formulas = [];

  const divRegex = /<(\/?)div\b([^>]*)>/gi;
  const stack = [];

  for (const match of html.matchAll(divRegex)) {
    const isClosing = match[1] === '/';
    const attrs = match[2] ?? '';
    const matchIndex = match.index ?? 0;

    if (!isClosing) {
      const classMatch = /\bclass="([^"]+)"/i.exec(attrs);
      const cls = classMatch ? classMatch[1].trim() : null;
      let kind = null;
      if (cls === 'ok') kind = 'worked_example';
      else if (cls === 'warn') kind = 'pitfall';
      else if (cls === 'law') kind = 'law';
      else if (cls === 'formula') kind = 'formula';

      const enclosingLaw =
        kind === 'formula'
          ? [...stack].reverse().find((entry) => entry.kind === 'law')
          : undefined;

      stack.push({
        kind,
        innerStart: matchIndex + match[0].length,
        hasNestedFormula: false,
        nestedInLaw: Boolean(enclosingLaw),
        enclosingLaw,
      });
    } else {
      if (stack.length === 0) {
        throw new Error(`Unbalanced </div> in ${chapterId}.lesson[${lessonIndex}]`);
      }
      const entry = stack.pop();
      if (!entry.kind) continue;

      const innerHtml = html.slice(entry.innerStart, matchIndex).trim();
      const referencedFigs = collectReferencedInlineFigs(innerHtml, lessonInlineFigs);

      if (entry.kind === 'worked_example') {
        const block = {
          id: `${chapterId}:ok${counters.ok++}`,
          kind: 'worked_example',
          chapterId,
          lessonIndex,
          heading,
          html: innerHtml,
        };
        if (referencedFigs) block.inlineFigs = referencedFigs;
        workedExamples.push(block);
      } else if (entry.kind === 'pitfall') {
        const block = {
          id: `${chapterId}:warn${counters.warn++}`,
          kind: 'pitfall',
          chapterId,
          lessonIndex,
          heading,
          html: innerHtml,
        };
        if (referencedFigs) block.inlineFigs = referencedFigs;
        pitfalls.push(block);
      } else if (entry.kind === 'law') {
        const block = {
          id: `${chapterId}:law${counters.law++}`,
          kind: 'law',
          chapterId,
          lessonIndex,
          heading,
          html: innerHtml,
          hasNestedFormula: entry.hasNestedFormula,
        };
        if (referencedFigs) block.inlineFigs = referencedFigs;
        laws.push(block);
      } else if (entry.kind === 'formula') {
        if (entry.enclosingLaw) {
          entry.enclosingLaw.hasNestedFormula = true;
        }
        const block = {
          id: `${chapterId}:formula${counters.formula++}`,
          kind: 'formula',
          chapterId,
          lessonIndex,
          heading,
          html: innerHtml,
          nestedInLaw: entry.nestedInLaw,
        };
        if (referencedFigs) block.inlineFigs = referencedFigs;
        formulas.push(block);
      }
    }
  }

  if (stack.length !== 0) {
    throw new Error(`Unclosed <div> (${stack.length} open) in ${chapterId}.lesson[${lessonIndex}]`);
  }

  return { workedExamples, pitfalls, laws, formulas };
}

function collectReferencedInlineFigs(html, sourceInlineFigs) {
  if (!sourceInlineFigs) return undefined;
  const subset = {};
  let found = 0;
  for (const m of html.matchAll(/\[\[FIG:([A-Za-z0-9_]+)\]\]/g)) {
    const id = m[1];
    if (id && Object.prototype.hasOwnProperty.call(sourceInlineFigs, id)) {
      subset[id] = sourceInlineFigs[id];
      found++;
    }
  }
  return found > 0 ? subset : undefined;
}

// ---------------------------------------------------------------------------
// Inline & Field SVG Helpers
// ---------------------------------------------------------------------------

function compileFieldSvg(rawExpr, contextLabel, stats) {
  const trimmed = String(rawExpr).trim();
  let expr = trimmed;
  if (expr.startsWith('⟦') && expr.endsWith('⟧')) {
    const inner = expr.slice(1, -1).trim();
    if (inner.includes('⟦') || inner.includes('⟧')) {
      throw new Error(`Unexpected multiple ⟦...⟧ tokens in field SVG (${contextLabel})`);
    }
    expr = inner;
  } else if (expr.includes('⟦') || expr.includes('⟧')) {
    throw new Error(`Partial ⟦...⟧ wrapper in field SVG (${contextLabel})`);
  }

  const ast = parseSvgExpr(expr, contextLabel);
  stats.svgAstField++;
  return ast;
}

function compileInlineSvgs(text, idPrefix, contextLabel, stats, targetMap) {
  if (typeof text !== 'string' || (!text.includes('⟦') && !text.includes('⟧'))) {
    return text;
  }

  let out = '';
  let pos = 0;
  let count = Object.keys(targetMap).length;

  while (pos < text.length) {
    const open = text.indexOf('⟦', pos);
    const strayClose = text.indexOf('⟧', pos);
    if (strayClose !== -1 && (open === -1 || strayClose < open)) {
      throw new Error(`Unmatched closing "⟧" in ${contextLabel}`);
    }
    if (open === -1) {
      out += text.slice(pos);
      break;
    }
    const close = text.indexOf('⟧', open + 1);
    if (close === -1) {
      throw new Error(`Unclosed opening "⟦" in ${contextLabel}`);
    }
    const inner = text.slice(open + 1, close);
    if (inner.includes('⟦')) {
      throw new Error(`Nested "⟦" inside inline SVG token in ${contextLabel}`);
    }
    const figId = `${idPrefix}_${count}`;
    count++;
    targetMap[figId] = parseSvgExpr(inner, `${contextLabel}::${figId}`);
    stats.svgAstInline++;

    out += text.slice(pos, open);
    out += `[[FIG:${figId}]]`;
    pos = close + 1;
  }

  return out;
}

// ---------------------------------------------------------------------------
// Question, Widget & Chapter Normalization
// ---------------------------------------------------------------------------

function normalizeAudioLang(rawLang) {
  const lower = String(rawLang || '').toLowerCase();
  if (lower.startsWith('en')) return 'en';
  if (lower.startsWith('es')) return 'es';
  if (lower.startsWith('fr')) return 'fr';
  throw new Error(`Unsupported audio lang: ${rawLang}`);
}

function clampTier(rawTier) {
  const n = Number(rawTier);
  if (n === 1 || n === 2 || n === 3 || n === 4) return n;
  return 2;
}

function normalizeQuestion(raw, meta, stats) {
  const { id, chapterId, subjectId, validNotions, defaultNotion } = meta;
  const rawType = raw.t ?? raw.type ?? 'qcm';
  if (!ALLOWED_QUESTION_TYPES.has(rawType)) {
    throw new Error(`Unknown question type "${rawType}" on ${id}`);
  }
  const type = rawType;

  const notionId = raw.notionId ?? defaultNotion;
  if (!validNotions.has(notionId)) {
    throw new Error(`Invalid notionId "${notionId}" on question ${id}`);
  }

  const inlineFigs = {};
  const figPrefix = id.replace(/[^A-Za-z0-9_]/g, '_');

  const prompt = compileInlineSvgs(String(raw.q ?? ''), figPrefix, `${id}.prompt`, stats, inlineFigs);
  // CRITICAL FIX: V9 untyped visual QCMs store explanation in `raw.e`.
  const explanation = compileInlineSvgs(
    String(raw.x ?? raw.exp ?? raw.e ?? ''),
    figPrefix,
    `${id}.explanation`,
    stats,
    inlineFigs,
  );

  const out = {
    id,
    type,
    prompt,
    answer: undefined,
    explanation,
    tier: clampTier(raw.tier),
    notionId,
    chapterId,
    subjectId,
  };

  const rawFig = raw.f ?? raw.fig;
  if (rawFig !== undefined && rawFig !== null && String(rawFig).trim() !== '') {
    out.fig = compileFieldSvg(rawFig, `${id}.fig`, stats);
  }

  if (raw.typicalErrors && typeof raw.typicalErrors === 'object') {
    out.typicalErrors = raw.typicalErrors;
  }

  const unit = raw.u ?? raw.unit;
  if (unit !== undefined && unit !== '') {
    out.unit = String(unit);
  }
  if (raw.tol !== undefined) {
    out.tolerance = Number(raw.tol);
  }
  if (raw.irr !== undefined) {
    out.irreducible = Boolean(raw.irr);
  }
  if (raw.af !== undefined) {
    out.acceptFraction = Boolean(raw.af);
  }
  if (raw.pre !== undefined) {
    out.prefix = String(raw.pre);
  }
  const ctx = raw.c ?? raw.ctx;
  if (ctx !== undefined) {
    out.context = compileInlineSvgs(String(ctx), figPrefix, `${id}.context`, stats, inlineFigs);
  }
  if (raw.sec !== undefined) {
    out.section = String(raw.sec);
  }
  if (raw.tag !== undefined) {
    out.tag = String(raw.tag);
  }
  const dstIndices = raw.d ?? raw.dst;
  if (Array.isArray(dstIndices)) {
    out.dstIndices = dstIndices;
  }
  if (raw.ruleId !== undefined) {
    out.ruleId = String(raw.ruleId);
  }
  if (raw.audio && typeof raw.audio === 'object') {
    out.audio = {
      text: String(raw.audio.text),
      lang: normalizeAudioLang(raw.audio.lang),
      locale: String(raw.audio.lang),
    };
  }

  const rawOpts = raw.o ?? raw.opts;

  switch (type) {
    case 'tf': {
      out.opts = ['Vrai', 'Faux'];
      out.answer = raw.a === true || raw.a === 0 ? 0 : 1;
      break;
    }
    case 'qcm': {
      if (!Array.isArray(rawOpts) || rawOpts.length < 2) {
        throw new Error(`QCM missing opts on ${id}`);
      }
      out.opts = rawOpts.map((opt, idx) =>
        compileInlineSvgs(String(opt), figPrefix, `${id}.opts[${idx}]`, stats, inlineFigs),
      );
      out.answer = Number(raw.a);
      break;
    }
    case 'multi': {
      if (!Array.isArray(rawOpts) || rawOpts.length < 2) {
        throw new Error(`Multi missing opts on ${id}`);
      }
      out.opts = rawOpts.map((opt, idx) =>
        compileInlineSvgs(String(opt), figPrefix, `${id}.opts[${idx}]`, stats, inlineFigs),
      );
      out.answer = Array.isArray(raw.a) ? raw.a.map(Number) : [Number(raw.a)];
      break;
    }
    case 'num': {
      out.answer = raw.a;
      break;
    }
    case 'text': {
      out.answer = raw.a;
      break;
    }
    case 'match': {
      const rawItems = raw.i ?? raw.items;
      if (!Array.isArray(rawItems) || rawItems.length === 0) {
        throw new Error(`Match missing items on ${id}`);
      }
      const items = rawItems.map((pair, idx) => {
        if (!Array.isArray(pair) || pair.length !== 2) {
          throw new Error(`Match item[${idx}] is not a 2-tuple on ${id}`);
        }
        const left = compileInlineSvgs(
          String(pair[0]),
          figPrefix,
          `${id}.items[${idx}][0]`,
          stats,
          inlineFigs,
        );
        const right = compileInlineSvgs(
          String(pair[1]),
          figPrefix,
          `${id}.items[${idx}][1]`,
          stats,
          inlineFigs,
        );
        return [left, right];
      });
      out.items = items;
      const rawChoices = raw.ch ?? raw.choices;
      out.choices = Array.isArray(rawChoices)
        ? rawChoices.map((c, idx) =>
            compileInlineSvgs(String(c), figPrefix, `${id}.choices[${idx}]`, stats, inlineFigs),
          )
        : [...new Set(items.map(([, right]) => right))];
      out.answer = items.map(([, right]) => right);
      break;
    }
    case 'order': {
      const rawItems = raw.i ?? raw.items;
      if (!Array.isArray(rawItems) || rawItems.length === 0) {
        throw new Error(`Order missing items on ${id}`);
      }
      out.items = rawItems.map((item, idx) =>
        compileInlineSvgs(String(item), figPrefix, `${id}.items[${idx}]`, stats, inlineFigs),
      );
      out.answer = out.items.map((_, idx) => idx);
      break;
    }
    case 'cloze': {
      if (!Array.isArray(raw.gaps) || raw.gaps.length === 0) {
        throw new Error(`Cloze missing gaps on ${id}`);
      }
      out.text = String(raw.text ?? '');
      const gapsRecord = {};
      const answerRecord = {};
      for (const gap of raw.gaps) {
        const key = String(gap.id);
        gapsRecord[key] = {
          answer: Array.isArray(gap.answers) ? gap.answers : [String(gap.answers)],
          explanation: gap.explanation !== undefined ? String(gap.explanation) : undefined,
          entry: gap.entry !== undefined ? String(gap.entry) : undefined,
        };
        answerRecord[key] = gapsRecord[key].answer;
      }
      out.gaps = gapsRecord;
      out.answer = answerRecord;
      break;
    }
    case 'essay': {
      out.source = raw.source;
      out.model = String(raw.model ?? '');
      out.analysis = Array.isArray(raw.analysis) ? raw.analysis : [];
      out.errors = Array.isArray(raw.errors) ? raw.errors : [];
      out.rubric = Array.isArray(raw.rubric) ? raw.rubric : [];
      out.answer = out.model;
      break;
    }
  }

  if (Object.keys(inlineFigs).length > 0) {
    out.inlineFigs = inlineFigs;
  }

  const rawPoints = raw.p ?? raw.pts;
  if (rawPoints !== undefined) {
    out.points = Number(rawPoints);
  } else if (type === 'cloze' && out.gaps) {
    out.points = Object.keys(out.gaps).length;
  } else if (type === 'essay' && Array.isArray(out.rubric)) {
    out.points = out.rubric.reduce((sum, r) => sum + Number(r.max || 0), 0) || 20;
  } else if (type === 'match' || type === 'order') {
    out.points = 2;
  } else {
    out.points = 1;
  }

  stats.questionsByType[type]++;
  return out;
}

function normalizeWidget(rawWidget, contextLabel) {
  if (typeof rawWidget === 'string') {
    if (!ALLOWED_WIDGET_IDS.has(rawWidget)) {
      throw new Error(`Unknown widget string "${rawWidget}" at ${contextLabel}`);
    }
    return { id: rawWidget };
  }
  if (rawWidget && typeof rawWidget === 'object' && typeof rawWidget.id === 'string') {
    if (!ALLOWED_WIDGET_IDS.has(rawWidget.id)) {
      throw new Error(`Unknown widget id "${rawWidget.id}" at ${contextLabel}`);
    }
    return structuredClone(rawWidget);
  }
  throw new Error(`Invalid widget descriptor at ${contextLabel}`);
}

function validateGeneratorSpecs(chapterId, specs, timelineLength) {
  if (!Array.isArray(specs) || specs.length === 0) {
    throw new Error(`Chapter ${chapterId} has empty generator wiring`);
  }
  for (const spec of specs) {
    const trimmed = String(spec).trim();
    const colonIdx = trimmed.indexOf(':');
    const name = colonIdx === -1 ? trimmed : trimmed.slice(0, colonIdx).trim();
    if (!ALLOWED_GENERATORS.has(name)) {
      throw new Error(`Invalid generator "${spec}" (parsed name "${name}") on chapter ${chapterId}`);
    }
    if ((name === 'tlorder' || name === 'tldate') && timelineLength < 4) {
      throw new Error(`Timeline generator "${spec}" wired on chapter ${chapterId} with only ${timelineLength} timeline items`);
    }
  }
}

function normalizeChapter(rawCh, subjectId, valid4eNotions, stats) {
  const chapterId = rawCh.id;
  const notions = Array.isArray(rawCh.notions) ? rawCh.notions : [];
  if (notions.length === 0) {
    throw new Error(`Chapter ${chapterId} has no notions`);
  }
  for (const nId of notions) {
    if (!valid4eNotions.has(nId)) {
      throw new Error(`Chapter ${chapterId} references unknown 4e notion "${nId}"`);
    }
  }

  const defaultNotion = rawCh.defaultNotion ?? notions[0];
  if (!valid4eNotions.has(defaultNotion)) {
    throw new Error(`Chapter ${chapterId} has invalid defaultNotion "${defaultNotion}"`);
  }

  const tagToNotion = rawCh.tagToNotion && typeof rawCh.tagToNotion === 'object' ? rawCh.tagToNotion : {};
  for (const [tag, nId] of Object.entries(tagToNotion)) {
    if (!valid4eNotions.has(nId)) {
      throw new Error(`Chapter ${chapterId}.tagToNotion["${tag}"] points to invalid notion "${nId}"`);
    }
  }

  const blockCounters = { ok: 0, warn: 0, law: 0, formula: 0 };
  const workedExamples = [];
  const pitfalls = [];
  const laws = [];
  const formulas = [];

  const lesson = (rawCh.lesson ?? []).map((sec, idx) => {
    const inlineFigs = {};
    const rawHtml = typeof sec.c === 'string' ? sec.c : '';
    const html = compileInlineSvgs(
      rawHtml,
      `${chapterId}_l${idx}`,
      `${chapterId}.lesson[${idx}].c`,
      stats,
      inlineFigs,
    );

    const blocks = extractPedagogicalBlocks(
      chapterId,
      idx,
      String(sec.h ?? ''),
      html,
      Object.keys(inlineFigs).length > 0 ? inlineFigs : undefined,
      blockCounters,
    );
    workedExamples.push(...blocks.workedExamples);
    pitfalls.push(...blocks.pitfalls);
    laws.push(...blocks.laws);
    formulas.push(...blocks.formulas);

    const lessonBlock = {
      heading: String(sec.h ?? ''),
      html,
    };
    if (sec.f !== undefined && sec.f !== null && String(sec.f).trim() !== '') {
      lessonBlock.fig = compileFieldSvg(sec.f, `${chapterId}.lesson[${idx}].f`, stats);
    }
    if (sec.f2 !== undefined && sec.f2 !== null && String(sec.f2).trim() !== '') {
      lessonBlock.fig2 = compileFieldSvg(sec.f2, `${chapterId}.lesson[${idx}].f2`, stats);
    }
    if (Object.keys(inlineFigs).length > 0) {
      lessonBlock.inlineFigs = inlineFigs;
    }
    if (sec.w !== undefined) {
      lessonBlock.widget = normalizeWidget(sec.w, `${chapterId}.lesson[${idx}].w`);
      stats.widgets++;
    }
    return lessonBlock;
  });

  stats.workedExamples += workedExamples.length;
  stats.pitfalls += pitfalls.length;
  stats.laws += laws.length;
  stats.formulas += formulas.length;
  stats.nestedFormulasInLaws += formulas.filter((f) => f.nestedInLaw).length;

  const rawSynth = rawCh.synth ?? { rules: [], methods: [] };
  const methods = (rawSynth.methods ?? []).map((m, idx) => ({
    id: `${chapterId}:m${idx}`,
    chapterId,
    subjectId,
    ...(typeof m.notionId === 'string' && valid4eNotions.has(m.notionId) ? { notionId: m.notionId } : {}),
    ifAsked: String(m.ifAsked ?? ''),
    method: String(m.method ?? ''),
    trap: String(m.trap ?? ''),
  }));
  const rules = (rawSynth.rules ?? []).map((r) => ({
    kind: r.kind,
    title: String(r.title ?? ''),
    body: String(r.body ?? ''),
  }));

  const synth = { rules, methods };
  if (rawSynth.fig !== undefined && rawSynth.fig !== null && String(rawSynth.fig).trim() !== '') {
    synth.fig = compileFieldSvg(rawSynth.fig, `${chapterId}.synth.fig`, stats);
  }
  stats.methods += methods.length;
  stats.rules += rules.length;

  const questions = (rawCh.qs ?? []).map((q, idx) =>
    normalizeQuestion(
      q,
      {
        id: `${chapterId}:q${idx}`,
        chapterId,
        subjectId,
        validNotions: valid4eNotions,
        defaultNotion,
      },
      stats,
    ),
  );
  stats.staticQuestions += questions.length;

  const dsts = (rawCh.dsts ?? []).map((dst, dstIdx) => {
    const dstQuestions = (dst.qs ?? []).map((q, qIdx) =>
      normalizeQuestion(
        q,
        {
          id: `${chapterId}:d${dstIdx}:q${qIdx}`,
          chapterId,
          subjectId,
          validNotions: valid4eNotions,
          defaultNotion,
        },
        stats,
      ),
    );
    stats.dstQuestions += dstQuestions.length;
    return {
      id: `${chapterId}:dst${dstIdx}`,
      chapterId,
      subjectId,
      title: String(dst.title ?? ''),
      desc: String(dst.desc ?? ''),
      minutes: Number(dst.min ?? 45),
      questions: dstQuestions,
    };
  });
  stats.dsts += dsts.length;

  const flashcards = (rawCh.fl ?? []).map((pair) => [String(pair[0]), String(pair[1])]);
  const glossary = (rawCh.gl ?? []).map((pair) => [String(pair[0]), String(pair[1])]);
  const timeline = (rawCh.tl ?? []).map((pair) => [String(pair[0]), String(pair[1])]);
  stats.flashcards += flashcards.length;
  stats.glossary += glossary.length;
  stats.timeline += timeline.length;

  let gen;
  let ngen;
  if (Array.isArray(rawCh.gen) && rawCh.gen.length > 0) {
    gen = [...rawCh.gen];
    ngen = rawCh.ngen !== undefined ? Number(rawCh.ngen) : Math.max(2, gen.length);
  } else {
    const wired = PROPOSED_WIRING_30[chapterId];
    if (!wired) {
      throw new Error(`Unwired 4e chapter missing from PROPOSED_WIRING_30: ${chapterId}`);
    }
    gen = [...wired.gen];
    ngen = wired.ngen;
  }
  validateGeneratorSpecs(chapterId, gen, timeline.length);
  stats.wiredChapters++;

  const chapter = {
    id: chapterId,
    subjectId,
    level: '4e',
    title: String(rawCh.title ?? ''),
    theme: String(rawCh.theme ?? ''),
    ...(rawCh.subDomain !== undefined ? { subDomain: rawCh.subDomain } : {}),
    notions,
    defaultNotion,
    tagToNotion,
    ...(rawCh.tags !== undefined ? { tags: rawCh.tags } : {}),
    ...(rawCh.src !== undefined ? { src: String(rawCh.src) } : {}),
    ...(rawCh.customEngine !== undefined ? { customEngine: String(rawCh.customEngine) } : {}),
    lesson,
    keys: (rawCh.keys ?? []).map(String),
    workedExamples,
    pitfalls,
    laws,
    formulas,
    flashcards,
    glossary,
    timeline,
    ...(Array.isArray(rawCh.bands) ? { bands: rawCh.bands } : {}),
    ...(Array.isArray(rawCh.vocabulary) ? { vocabulary: rawCh.vocabulary } : {}),
    synth,
    questions,
    dsts,
    gen,
    ngen,
    ...(rawCh.ndst !== undefined ? { ndst: Number(rawCh.ndst) } : {}),
    ...(rawCh.dstMin !== undefined ? { dstMin: Number(rawCh.dstMin) } : {}),
  };

  return chapter;
}

// ---------------------------------------------------------------------------
// Notions DAG Closure & Cycle Check
// ---------------------------------------------------------------------------

function build4eNotionsClosure(allNotions) {
  const byId = new Map();
  for (const n of allNotions) {
    if (byId.has(n.id)) {
      throw new Error(`Duplicate notion id in V9: ${n.id}`);
    }
    byId.set(n.id, n);
  }

  const closure = new Map();
  const queue = [];

  for (const n of allNotions) {
    if (n.level === '4e') {
      closure.set(n.id, n);
      queue.push(n);
    }
  }

  while (queue.length > 0) {
    const current = queue.shift();
    for (const prereqId of current.prereqs ?? []) {
      const target = byId.get(prereqId);
      if (!target) {
        throw new Error(`Dangling prereq edge: ${current.id} -> ${prereqId}`);
      }
      if (!closure.has(prereqId)) {
        closure.set(prereqId, target);
        queue.push(target);
      }
    }
  }

  // DFS 3-color cycle check (0=unvisited, 1=visiting, 2=visited)
  const color = new Map();
  function dfs(id) {
    color.set(id, 1);
    const node = closure.get(id);
    for (const p of node.prereqs ?? []) {
      const c = color.get(p) ?? 0;
      if (c === 1) {
        throw new Error(`Cycle detected in notions DAG involving ${id} -> ${p}`);
      }
      if (c === 0) {
        dfs(p);
      }
    }
    color.set(id, 2);
  }

  const sortedNodes = [...closure.values()]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((n) => ({
      id: n.id,
      subjectId: n.subjectId,
      level: n.level,
      chapterId: n.chapterId,
      label: n.label,
      prereqs: [...(n.prereqs ?? [])],
      isPrereqRef: n.level !== '4e',
    }));

  for (const node of sortedNodes) {
    if ((color.get(node.id) ?? 0) === 0) {
      dfs(node.id);
    }
  }

  return sortedNodes;
}

// ---------------------------------------------------------------------------
// Optional Existing Enrichment Validation (Non-Destructive)
// ---------------------------------------------------------------------------

async function validateExistingEnrichment(enrichmentDir, chaptersById, validNotionIds, methodsById) {
  const fadingPath = path.join(enrichmentDir, 'fading.json');
  try {
    const raw = await fs.readFile(fadingPath, 'utf8');
    const cards = JSON.parse(raw);
    if (!Array.isArray(cards)) throw new Error('fading.json must be an array');
    for (const card of cards) {
      const ch = chaptersById.get(card.chapterId);
      if (!ch) {
        throw new Error(`fading.json card ${card.id} references unknown chapterId "${card.chapterId}"`);
      }
      if (card.subjectId !== ch.subjectId) {
        throw new Error(
          `fading.json card ${card.id} subjectId "${card.subjectId}" does not match chapter ${ch.id} subjectId "${ch.subjectId}"`,
        );
      }
      if (!validNotionIds.has(card.notionId) || !ch.notions.includes(card.notionId)) {
        throw new Error(`fading.json card ${card.id} references invalid notionId "${card.notionId}" for chapter "${ch.id}"`);
      }
      const method = methodsById.get(card.methodId);
      if (!method || method.chapterId !== card.chapterId) {
        throw new Error(`fading.json card ${card.id} references invalid methodId "${card.methodId}" for chapter "${ch.id}"`);
      }

      const steps = Array.isArray(card.steps) ? card.steps : [];
      const placeholderCounts = new Map();
      let shownCount = 0;
      let fadedCount = 0;

      for (const step of steps) {
        const mode = step.mode;
        const label = String(step.label ?? '');
        const content = String(step.content ?? '');

        if (/\{\{\w+\}\}/.test(label)) {
          throw new Error(`fading.json card ${card.id} must not place {{k}} placeholders inside step label "${label}"`);
        }

        if (mode === 'shown') {
          shownCount++;
          if (/\{\{\w+\}\}/.test(content)) {
            throw new Error(`fading.json card ${card.id} has {{k}} placeholder inside a "shown" step`);
          }
        } else if (mode === 'faded') {
          fadedCount++;
          for (const m of content.matchAll(/\{\{(\w+)\}\}/g)) {
            const key = m[1];
            const prev = placeholderCounts.get(key) ?? 0;
            if (prev >= 1) {
              throw new Error(`fading.json card ${card.id} duplicates placeholder {{${key}}} across faded steps`);
            }
            placeholderCounts.set(key, prev + 1);
          }
        } else {
          throw new Error(`fading.json card ${card.id} has invalid step mode "${String(mode)}"`);
        }
      }

      if (shownCount < 1 || fadedCount < 1) {
        throw new Error(`fading.json card ${card.id} must contain at least one shown step and one faded step`);
      }
      if (placeholderCounts.size < 1) {
        throw new Error(`fading.json card ${card.id} has no {{k}} placeholders in faded steps`);
      }
      if (!card.blanks || typeof card.blanks !== 'object' || Array.isArray(card.blanks)) {
        throw new Error(`fading.json card ${card.id} must have a blanks object`);
      }

      const blankKeys = Object.keys(card.blanks);
      for (const key of placeholderCounts.keys()) {
        if (!Object.prototype.hasOwnProperty.call(card.blanks, key)) {
          throw new Error(`fading.json card ${card.id} uses placeholder {{${key}}} missing from blanks`);
        }
      }
      for (const key of blankKeys) {
        if (!placeholderCounts.has(key)) {
          throw new Error(`fading.json card ${card.id} defines blank "${key}" unused in faded steps`);
        }
      }
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT') throw err;
  }

  const paperPath = path.join(enrichmentDir, 'paper-pencil.json');
  try {
    const raw = await fs.readFile(paperPath, 'utf8');
    const cards = JSON.parse(raw);
    if (!Array.isArray(cards)) throw new Error('paper-pencil.json must be an array');
    for (const card of cards) {
      const ch = chaptersById.get(card.chapterId);
      if (!ch) {
        throw new Error(`paper-pencil.json card ${card.id} references unknown chapterId "${card.chapterId}"`);
      }
      if (card.subjectId !== ch.subjectId) {
        throw new Error(
          `paper-pencil.json card ${card.id} subjectId "${card.subjectId}" does not match chapter ${ch.id} subjectId "${ch.subjectId}"`,
        );
      }
      if (!validNotionIds.has(card.notionId) || !ch.notions.includes(card.notionId)) {
        throw new Error(`paper-pencil.json card ${card.id} references invalid notionId "${card.notionId}" for chapter "${ch.id}"`);
      }
      const method = methodsById.get(card.methodId);
      if (!method || method.chapterId !== card.chapterId) {
        throw new Error(`paper-pencil.json card ${card.id} references invalid methodId "${card.methodId}" for chapter "${ch.id}"`);
      }
      if (!Array.isArray(card.rubric) || card.rubric.length !== 3) {
        throw new Error(`paper-pencil.json card ${card.id} must have exactly 3 rubric items`);
      }
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT') throw err;
  }
}

// ---------------------------------------------------------------------------
// Deterministic JSON Emitter
// ---------------------------------------------------------------------------

async function writeDeterministicJson(filePath, data, forbidBrackets = false) {
  const serialized = `${JSON.stringify(data, null, 2)}\n`;
  if (forbidBrackets && (serialized.includes('⟦') || serialized.includes('⟧'))) {
    throw new Error(`Uncompiled ⟦/⟧ token leaked into ${filePath}`);
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, serialized, 'utf8');
}

// ---------------------------------------------------------------------------
// Main Extraction Pipeline
// ---------------------------------------------------------------------------

async function main() {
  const { source, outDir } = parseArgs(process.argv.slice(2));
  const html = await fs.readFile(source, 'utf8');

  const match = /<script type="application\/json" id="portal-data">([\s\S]*?)<\/script>/.exec(html);
  if (!match || !match[1]) {
    throw new Error(`Could not locate <script type="application/json" id="portal-data"> in ${source}`);
  }

  const rawJson = match[1];
  const byteLength = Buffer.byteLength(rawJson, 'utf8');
  const sha256 = crypto.createHash('sha256').update(rawJson, 'utf8').digest('hex');

  if (byteLength !== EXPECTED_BYTES) {
    throw new Error(`Unexpected #portal-data byte length: got ${byteLength}, expected ${EXPECTED_BYTES}`);
  }
  if (sha256 !== EXPECTED_SHA256) {
    throw new Error(`Unexpected #portal-data SHA-256: got ${sha256}, expected ${EXPECTED_SHA256}`);
  }

  const portalData = JSON.parse(rawJson);

  // 1. Build 4e notions DAG with full transitive prereq closure.
  const notions4eClosure = build4eNotionsClosure(portalData.notions);
  const valid4eNotions = new Set(notions4eClosure.filter((n) => !n.isPrereqRef).map((n) => n.id));
  const gradeNotionsCount = valid4eNotions.size;
  const prereqRefCount = notions4eClosure.length - gradeNotionsCount;

  if (gradeNotionsCount !== 182 || prereqRefCount !== 141 || notions4eClosure.length !== 323) {
    throw new Error(
      `Unexpected notion counts: grade=${gradeNotionsCount}, prereq=${prereqRefCount}, total=${notions4eClosure.length}`,
    );
  }

  // 2. Extract all 8 subjects & 65 4e chapters.
  const stats = {
    subjects: 0,
    chapters: 0,
    gradeNotions: gradeNotionsCount,
    prereqRefNotions: prereqRefCount,
    totalNotions: notions4eClosure.length,
    staticQuestions: 0,
    dstQuestions: 0,
    totalQuestions: 0,
    questionsByType: {
      qcm: 0,
      num: 0,
      text: 0,
      tf: 0,
      match: 0,
      order: 0,
      multi: 0,
      cloze: 0,
      essay: 0,
    },
    flashcards: 0,
    glossary: 0,
    timeline: 0,
    dsts: 0,
    methods: 0,
    rules: 0,
    widgets: 0,
    svgAstField: 0,
    svgAstInline: 0,
    svgAstTotal: 0,
    workedExamples: 0,
    pitfalls: 0,
    laws: 0,
    formulas: 0,
    nestedFormulasInLaws: 0,
    wiredChapters: 0,
  };

  const subjectOrder = portalData.meta.subjectOrder;
  const subjectsById = new Map(portalData.subjects.map((s) => [s.id, s]));

  const grade4eDir = path.join(outDir, 'grades', '4e');
  const languagesDir = path.join(outDir, 'languages');
  await fs.mkdir(grade4eDir, { recursive: true });
  await fs.mkdir(languagesDir, { recursive: true });

  const subjectMetas = [];
  const chaptersById = new Map();
  const methodsById = new Map();

  for (const subjectId of subjectOrder) {
    const rawSubject = subjectsById.get(subjectId);
    if (!rawSubject) {
      throw new Error(`Subject "${subjectId}" missing from portal-data.subjects`);
    }
    const raw4eChapters = (rawSubject.chapters ?? []).filter((ch) => ch.level === '4e');
    const chapters = raw4eChapters.map((rawCh) => {
      const ch = normalizeChapter(rawCh, subjectId, valid4eNotions, stats);
      chaptersById.set(ch.id, ch);
      for (const m of ch.synth.methods) {
        methodsById.set(m.id, m);
      }
      return ch;
    });

    const subjectMeta = {
      id: subjectId,
      name: String(rawSubject.name),
      shortName: SUBJECT_SHORT_NAMES[subjectId] ?? String(rawSubject.name),
      color: String(rawSubject.color),
      desc: String(rawSubject.desc),
      ...(rawSubject.lang !== undefined ? { lang: rawSubject.lang } : {}),
      chapterCount: chapters.length,
    };

    subjectMetas.push(subjectMeta);
    stats.subjects++;
    stats.chapters += chapters.length;

    const subjectPack = {
      grade: '4e',
      subject: subjectMeta,
      chapters,
    };
    await writeDeterministicJson(path.join(grade4eDir, `${subjectId}.json`), subjectPack, true);
  }

  stats.totalQuestions = stats.staticQuestions + stats.dstQuestions;
  stats.svgAstTotal = stats.svgAstField + stats.svgAstInline;

  // Hard invariant assertions on extracted 4e patrimoine
  if (stats.chapters !== 65) throw new Error(`Expected 65 4e chapters, got ${stats.chapters}`);
  if (stats.wiredChapters !== 65) throw new Error(`Expected 65 wired chapters, got ${stats.wiredChapters}`);
  if (stats.staticQuestions !== 812 || stats.dstQuestions !== 422 || stats.totalQuestions !== 1234) {
    throw new Error(`Unexpected question counts: static=${stats.staticQuestions}, dst=${stats.dstQuestions}`);
  }
  if (stats.svgAstField !== 258 || stats.svgAstInline !== 23 || stats.svgAstTotal !== 281) {
    throw new Error(
      `Unexpected SVG AST counts: field=${stats.svgAstField}, inline=${stats.svgAstInline}, total=${stats.svgAstTotal}`,
    );
  }
  if (
    stats.workedExamples !== 130 ||
    stats.pitfalls !== 91 ||
    stats.laws !== 160 ||
    stats.formulas !== 46 ||
    stats.nestedFormulasInLaws !== 23
  ) {
    throw new Error(
      `Unexpected pedagogical block counts: ok=${stats.workedExamples}, warn=${stats.pitfalls}, law=${stats.laws}, formula=${stats.formulas}, nested=${stats.nestedFormulasInLaws}`,
    );
  }
  if (stats.methods !== 262 || stats.rules !== 262 || stats.widgets !== 23 || stats.dsts !== 33) {
    throw new Error(
      `Unexpected synthesis/widget/dst counts: methods=${stats.methods}, rules=${stats.rules}, widgets=${stats.widgets}, dsts=${stats.dsts}`,
    );
  }

  const gradeMeta = {
    grade: '4e',
    sourceFile: path.basename(source),
    sourcePortalDataSha256: sha256,
    sourcePortalDataBytes: byteLength,
    subjectOrder,
    subjects: subjectMetas,
    counts: stats,
  };

  await writeDeterministicJson(path.join(grade4eDir, 'meta.json'), gradeMeta, true);
  await writeDeterministicJson(path.join(grade4eDir, 'notions.json'), notions4eClosure, true);

  // 3. Emit all 6 language datasets verbatim & assert typicalErrors integrity.
  const langs = portalData.languages;
  const grammarRules = langs.grammarRules;
  let totalGrammarExos = 0;
  let typicalErrorsExos = 0;
  let typicalErrorsEntries = 0;
  for (const rule of grammarRules.rules) {
    for (const ex of rule.exercises) {
      totalGrammarExos++;
      if (ex.typicalErrors && Object.keys(ex.typicalErrors).length > 0) {
        typicalErrorsExos++;
        typicalErrorsEntries += Object.keys(ex.typicalErrors).length;
      }
    }
  }
  if (
    grammarRules.rules.length !== 34 ||
    totalGrammarExos !== 355 ||
    typicalErrorsExos !== 287 ||
    typicalErrorsEntries !== 542
  ) {
    throw new Error(
      `Unexpected grammarRules integrity: rules=${grammarRules.rules.length}, exos=${totalGrammarExos}, typicalErrors=${typicalErrorsExos} (${typicalErrorsEntries} entries)`,
    );
  }

  await writeDeterministicJson(path.join(languagesDir, 'conjugation-fr.json'), langs.conjugationFr);
  await writeDeterministicJson(path.join(languagesDir, 'conjugation-es.json'), langs.conjugationEs);
  await writeDeterministicJson(path.join(languagesDir, 'en-irregular-verbs.json'), langs.enIrregularVerbs);
  await writeDeterministicJson(path.join(languagesDir, 'grammar-rules.json'), grammarRules);
  await writeDeterministicJson(path.join(languagesDir, 'vocab-srs.json'), langs.vocabSrs);
  await writeDeterministicJson(path.join(languagesDir, 'writing-prompts.json'), langs.writingPrompts);

  // 4. Validate existing enrichment files if present (without overwriting them).
  await validateExistingEnrichment(
    path.join(grade4eDir, 'enrichment'),
    chaptersById,
    valid4eNotions,
    methodsById,
  );

  console.log(
    `Extracted Cap 4e from ${path.basename(source)} (SHA-256 ${sha256.slice(0, 16)}): ` +
      `${stats.subjects} subjects, ${stats.chapters} chapters (65/65 wired), ` +
      `${stats.totalQuestions} questions (${stats.staticQuestions} static + ${stats.dstQuestions} DST), ` +
      `${stats.svgAstTotal} SVG ASTs (${stats.svgAstField} field + ${stats.svgAstInline} inline), ` +
      `${stats.totalNotions} notions (${stats.gradeNotions} 4e + ${stats.prereqRefNotions} prereq refs), ` +
      `${stats.workedExamples} ok / ${stats.pitfalls} warn / ${stats.laws} law / ${stats.formulas} formula, ` +
      `${typicalErrorsExos} grammar typicalErrors (${typicalErrorsEntries} entries).`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack || err.message : String(err));
  process.exit(1);
});
