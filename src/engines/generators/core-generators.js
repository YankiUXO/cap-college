import { createRng, hashStr, pick, shuffle } from '../../core/rng';
import { fmt, fmtNum, fracStr, gcd, simplifyFrac, normalizeQuestion } from '../../core/grading';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf']);
const REGISTRY = new Map();

const BUILTIN_GENERATORS = Object.freeze([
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
  'vol_sphere_scale'
]);

const GEN_NOTION_CANDIDATES = Object.freeze({
  rel_add: Object.freeze(['m.4.rel_add_sub', 'm.5.rel_add_sub', 'm.4.rappel5e_arith']),
  rel_mul: Object.freeze(['m.4.rel_mul_div']),
  rel_prio: Object.freeze(['m.4.rel_prio', 'm.5.prio_op']),
  frac_add: Object.freeze(['m.4.frac_ops', 'm.5.frac_add', 'm.4.rappel5e_arith']),
  frac_mul: Object.freeze(['m.4.frac_ops']),
  pow_calc: Object.freeze(['m.4.pow_def']),
  pow_rules: Object.freeze(['m.4.pow_10']),
  sci: Object.freeze(['m.4.pow_sci']),
  lit_dev: Object.freeze(['m.4.lit_red_dev', 'm.5.prio_dist']),
  lit_dbl: Object.freeze(['m.4.lit_red_dev']),
  lit_eval: Object.freeze(['m.4.lit_prob', 'm.5.lit_subst']),
  eq1: Object.freeze(['m.4.lit_eq']),
  eq2: Object.freeze(['m.4.lit_eq']),
  pyth_hyp: Object.freeze(['m.4.pyth_hyp']),
  pyth_side: Object.freeze(['m.4.pyth_side']),
  pyth_rec: Object.freeze(['m.4.pyth_rec']),
  sqrt_enc: Object.freeze(['m.4.pyth_sqrt']),
  prop4: Object.freeze(['m.4.prop_4e', 'm.5.prop_tab', 'm.6.prop_unit', 'm.4.grand_comp']),
  pct: Object.freeze(['m.4.prop_pct', 'm.5.prop_pct', 'm.6.prop_pct', 'm.4.grand_evol']),
  dur: Object.freeze(['m.4.prop_dur']),
  speed: Object.freeze(['m.4.prop_vit', 'p.5.mvt_vit', 'p.4.mvt_vit', 'm.4.grand_comp']),
  stat_mean: Object.freeze(['m.4.stat_ind', 'm.5.stat_moy']),
  stat_med: Object.freeze(['m.4.stat_med', 'm.3.stat_disp']),
  stat_et: Object.freeze(['m.4.stat_ind', 'm.3.stat_disp']),
  proba: Object.freeze(['m.4.proba_base']),
  vol: Object.freeze(['m.4.esp_vol', 'm.4.geo_vol_conv', 'm.6.esp_pave', 'm.5.stat_aires']),
  thales: Object.freeze(['m.4.thales_tri', 'm.3.thales_pap']),
  ph_conv: Object.freeze(['p.4.int_mes']),
  ph_deriv: Object.freeze(['p.4.int_lois', 'p.5.elec_serie_deriv']),
  ph_tension: Object.freeze(['p.4.tens_lois']),
  ph_ohm: Object.freeze(['p.4.tens_ohm']),
  ph_rho: Object.freeze(['p.4.mat_rho', 'p.4.rappel5e_etats', 'p.5.etats_mv']),
  ph_light: Object.freeze(['p.4.sig_calc', 'p.4.sig_lum', 'p.4.sig_son', 'p.3.univ_sig']),
  dec_op: Object.freeze(['m.6.dec_op', 'm.6.dec_pow10', 'm.6.dec_num', 'm.5.prio_op']),
  frac_cmp: Object.freeze(['m.5.frac_cmp', 'm.6.frac_eq', 'm.6.frac_quant']),
  angle_tri: Object.freeze(['m.5.sym_angles', 'm.6.geo_angles', 'm.6.fig_tri_rect', 'm.4.rappel5e_geo']),
  area_fig: Object.freeze(['m.6.fig_aire', 'm.6.fig_perim', 'm.5.stat_aires', 'm.4.rappel5e_aires']),
  arith_pgcd_prime: Object.freeze(['m.3.arith_frac', 'm.3.arith_div', 'm.3.arith_prob', 'm.4.rappel5e_arith']),
  lit_id_rem: Object.freeze(['m.3.lit_id_rem']),
  lit_fact: Object.freeze(['m.3.lit_fact', 'm.3.lit_eq_ineq', 'm.4.lit_fact']),
  fonct_img_ant: Object.freeze(['m.3.fonct_not', 'm.3.fonct_lin', 'm.3.brevet_trans']),
  fonct_aff: Object.freeze(['m.3.fonct_aff', 'm.3.fonct_lin', 'm.3.brevet_trans']),
  trigo_calc: Object.freeze(['m.3.trigo_long', 'm.3.trigo_angle', 'm.3.trigo_rap', 'm.4.cos_long', 'm.4.cos_angle', 'm.4.cos_def']),
  proba_2step: Object.freeze(['m.3.proba_2step', 'm.3.brevet_trans']),
  vol_sphere_scale: Object.freeze(['m.3.esp_sphere', 'm.3.esp_scale', 'm.4.geo_agrand']),
  scratch_trace: Object.freeze(['m.4.algo_trace', 'm.4.algo_var', 'm.4.algo_boucle', 'm.3.brevet_algo', 't.6.algo_seq', 't.5.algo_cond', 't.4.prog_var_bcl', 't.3.algo_brevet']),
  ph_poids: Object.freeze(['p.3.meca_poids', 'p.3.univ_brevet']),
  ph_ec: Object.freeze(['p.3.ener_cinet', 'p.3.univ_brevet']),
  ph_puiss: Object.freeze(['p.3.elec_puiss', 'p.3.elec_ener', 'p.3.univ_brevet']),
  ph_ph_ion: Object.freeze(['p.3.ph_acide', 'p.3.ions_tests', 'p.3.react_acide', 'p.3.univ_brevet']),
  tech_bin: Object.freeze(['t.4.res_proto', 't.3.res_ip', 't.6.algo_poste']),
  tech_chaine: Object.freeze(['t.4.chaine_info', 't.4.chaine_ener', 't.3.sys_chaines', 't.3.sys_auto', 't.5.ener_base']),
  tech_algo: Object.freeze(['t.5.algo_cond', 't.5.algo_capt', 't.4.prog_var_bcl', 't.4.prog_cond', 't.3.algo_fonct', 't.3.algo_brevet', 't.6.algo_seq', 'm.4.algo_boucle'])
});

/* ================= SHARED HELPERS ================= */

function roundDec(n, dec = 4) {
  if (!Number.isFinite(n)) return 0;
  const factor = Math.pow(10, dec);
  const r = Math.round(n * factor) / factor;
  return Object.is(r, -0) || r === 0 ? 0 : r;
}

function isMidpointAmbiguous(exact, dec = 1) {
  const factor = Math.pow(10, dec);
  const fracPart = (((exact * factor) % 1) + 1) % 1;
  return Math.abs(fracPart - 0.5) <= 0.06;
}

const sgn = (v) => (v < 0 ? `(${fmt(v)})` : fmt(v));

const alts = (s) =>
  String(s ?? '')
    .split('/')
    .map((x) => x.trim())
    .filter(Boolean);

const pickN = (R, l, n) => R.shuffle(l).slice(0, n);

function fmtLeadTerm(c, varPart = 'x') {
  if (!Number.isFinite(c) || c === 0) return '';
  if (!varPart) return fmt(c);
  if (c === 1) return varPart;
  if (c === -1) return `−${varPart}`;
  return `${fmt(c)}${varPart}`;
}

function fmtNextTerm(c, varPart = '') {
  if (!Number.isFinite(c) || c === 0) return '';
  const sign = c < 0 ? '−' : '+';
  const abs = Math.abs(c);
  if (!varPart) return `${sign} ${fmt(abs)}`;
  if (abs === 1) return `${sign} ${varPart}`;
  return `${sign} ${fmt(abs)}${varPart}`;
}

function fmtLinear(a, b = 0, v = 'x') {
  const parts = [];
  if (a !== 0) {
    parts.push(fmtLeadTerm(a, v));
  }
  if (b !== 0) {
    parts.push(parts.length === 0 ? fmt(b) : fmtNextTerm(b, ''));
  }
  return parts.length > 0 ? parts.join(' ') : '0';
}

function fmtQuad(A, B = 0, C = 0, v = 'x') {
  const parts = [];
  if (A !== 0) {
    parts.push(fmtLeadTerm(A, `${v}²`));
  }
  if (B !== 0) {
    parts.push(parts.length === 0 ? fmtLeadTerm(B, v) : fmtNextTerm(B, v));
  }
  if (C !== 0) {
    parts.push(parts.length === 0 ? fmt(C) : fmtNextTerm(C, ''));
  }
  return parts.length > 0 ? parts.join(' ') : '0';
}

function qcmOf(R, q, good, bad, x, extra = {}) {
  const goodStr = String(good ?? '').trim();
  const seen = new Set([goodStr]);
  const distractors = [];
  if (Array.isArray(bad)) {
    for (const item of bad) {
      const s = String(item ?? '').trim();
      if (s && !seen.has(s)) {
        seen.add(s);
        distractors.push(s);
        if (distractors.length === 3) break;
      }
    }
  }
  let fallbackIdx = 1;
  while (distractors.length < 3) {
    const candidate = `Option ${fallbackIdx++}`;
    if (!seen.has(candidate)) {
      seen.add(candidate);
      distractors.push(candidate);
    }
  }
  return Object.assign({ t: 'qcm', q, o: [goodStr, ...distractors], a: 0, x }, extra);
}

function parseSpec(spec) {
  if (typeof spec !== 'string') return { name: '', arg: undefined };
  const trimmed = spec.trim();
  if (!trimmed) return { name: '', arg: undefined };
  const idx = trimmed.indexOf(':');
  if (idx === -1) return { name: trimmed, arg: undefined };
  const name = trimmed.slice(0, idx).trim();
  const rawArg = trimmed.slice(idx + 1);
  return { name, arg: rawArg.length > 0 ? rawArg : undefined };
}

function clampTier(raw) {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return 2;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 2;
  return Math.max(1, Math.min(4, Math.trunc(n)));
}

function wrapBareRng(fn) {
  const f = () => {
    const val = Number(fn());
    return Number.isFinite(val) && val >= 0 && val < 1 ? val : 0.5;
  };
  const intFn = (min, max) => {
    let lo = Math.trunc(min);
    let hi = Math.trunc(max);
    if (lo > hi) [lo, hi] = [hi, lo];
    return lo + Math.floor(f() * (hi - lo + 1));
  };
  const pickFn = (arr) => pick(arr, f);
  const shuffleFn = (arr) => shuffle(arr, f);
  const nzFn = (min, max) => {
    let lo = Math.trunc(min);
    let hi = Math.trunc(max);
    if (lo > hi) [lo, hi] = [hi, lo];
    if (lo === 0 && hi === 0) return 1;
    if (lo > 0 || hi < 0) return intFn(lo, hi);
    const count = hi - lo;
    const val = lo + Math.floor(f() * count);
    return val >= 0 ? val + 1 : val;
  };
  f.int = intFn;
  f.i = intFn;
  f.pick = pickFn;
  f.p = pickFn;
  f.shuffle = shuffleFn;
  f.sh = shuffleFn;
  f.nz = nzFn;
  return f;
}

function resolveRng(rng, fallbackSeedStr = 'gen') {
  if (typeof rng === 'function') {
    if (
      typeof rng.int === 'function' &&
      typeof rng.pick === 'function' &&
      typeof rng.shuffle === 'function' &&
      typeof rng.nz === 'function'
    ) {
      return rng;
    }
    return wrapBareRng(rng);
  }
  if (typeof rng === 'number' && Number.isFinite(rng)) {
    return createRng(rng);
  }
  return createRng(hashStr(fallbackSeedStr));
}

function cleanNotionsList(rawNotions) {
  if (!Array.isArray(rawNotions)) return null;
  const cleaned = rawNotions
    .filter((n) => typeof n === 'string' && n.trim().length > 0)
    .map((n) => n.trim());
  return cleaned.length > 0 ? cleaned : null;
}

function resolveNotion(ch, byChapter, preferred, fallback) {
  const chNotions = cleanNotionsList(ch?.notions);
  if (preferred && (!chNotions || chNotions.includes(preferred))) {
    return preferred;
  }
  if (ch?.id && byChapter && Object.hasOwn(byChapter, ch.id)) {
    const mapped = byChapter[ch.id];
    if (!chNotions || chNotions.includes(mapped)) {
      return mapped;
    }
  }
  if (chNotions) {
    if (byChapter) {
      const match = Object.values(byChapter).find((id) => chNotions.includes(id));
      if (match) return match;
    }
    return chNotions[0];
  }
  return preferred || fallback;
}

function resolveFallbackNotionId(name, raw, ch) {
  const candidates = Object.hasOwn(GEN_NOTION_CANDIDATES, name) ? GEN_NOTION_CANDIDATES[name] : null;
  const chNotions = cleanNotionsList(ch?.notions);

  // Priority (a1): if chapter has tagToNotion matching raw.tag AND that notion is in ch.notions (e.g. ph_light on p_sig)
  if (
    ch?.tagToNotion &&
    typeof raw?.tag === 'string' &&
    !FORBIDDEN_KEYS.has(raw.tag) &&
    Object.hasOwn(ch.tagToNotion, raw.tag)
  ) {
    const tagged = ch.tagToNotion[raw.tag];
    if (typeof tagged === 'string' && tagged.trim()) {
      // Only prefer candidate over tagToNotion when tag is generic like "Pythagore" (pyth_side vs pyth_hyp) or "Puissances de 10" (sci vs pow_rules)
      if (name === 'ph_light') {
        return tagged.trim();
      }
    }
  }

  // Priority (a2): Chapter-scoped candidate match
  if (chNotions && candidates) {
    for (const cand of candidates) {
      if (chNotions.includes(cand)) return cand;
    }
  }

  // Priority (b): Chapter tagToNotion match
  if (
    ch?.tagToNotion &&
    typeof raw?.tag === 'string' &&
    !FORBIDDEN_KEYS.has(raw.tag) &&
    Object.hasOwn(ch.tagToNotion, raw.tag)
  ) {
    const tagged = ch.tagToNotion[raw.tag];
    if (typeof tagged === 'string' && tagged.trim()) {
      return tagged.trim();
    }
  }

  // Priority (c): Chapter defaultNotion
  if (typeof ch?.defaultNotion === 'string' && ch.defaultNotion.trim()) {
    return ch.defaultNotion.trim();
  }

  // Priority (d): First chapter notion
  if (chNotions) {
    return chNotions[0];
  }

  // Priority (e): Standalone generator default
  if (candidates && candidates.length > 0) {
    return candidates[0];
  }
  return null;
}

function cleanPairs(list) {
  if (!Array.isArray(list)) return [];
  const seenA = new Set();
  const seenB = new Set();
  const valid = [];
  for (const entry of list) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const a = typeof entry[0] === 'string' ? entry[0].trim() : '';
    const b = typeof entry[1] === 'string' ? entry[1].trim() : '';
    if (!a || !b) continue;
    if (seenA.has(a) || seenB.has(b)) continue;
    seenA.add(a);
    seenB.add(b);
    valid.push([a, b]);
  }
  return valid;
}

/* ================= 1. FOUR UNIVERSAL GENERATORS ================= */

function gen_gloss(R, _arg, ch, tier = 2) {
  const valid = cleanPairs(ch?.gl);
  if (valid.length < 4) return null;
  const countMap = { 1: 3, 2: 4, 3: Math.min(5, valid.length), 4: Math.min(6, valid.length) };
  const pairCount = countMap[tier] || 4;
  const g = pickN(R, valid, pairCount);
  const extraCount = tier === 1 ? pairCount : Math.min(valid.length, pairCount + 2);
  const all = pickN(R, valid, extraCount);
  const ch2 = [...new Set([...g, ...all].map((x) => x[1]))];
  return {
    t: 'match',
    p: 2,
    tag: 'Vocabulaire du chapitre',
    q: 'Associe chaque notion à sa définition.',
    i: g.map(([a, b]) => [a, b]),
    ch: R.shuffle(ch2),
    x: g.map(([a, b]) => `<b>${a}</b> : ${b}`).join('<br>')
  };
}

function gen_gldef(R, _arg, ch, tier = 2) {
  const valid = cleanPairs(ch?.gl);
  if (valid.length < 4) return null;
  const e = R.pick(valid);
  const others = valid.filter((x) => x[0] !== e[0] && x[1] !== e[1]);
  if (others.length < 3) return null;

  if (tier === 3) {
    const badDefs = pickN(
      R,
      others.map((x) => x[1]),
      3
    );
    return qcmOf(
      R,
      `Quelle est la définition correspondant à la notion : « <b>${e[0]}</b> » ?`,
      e[1],
      badDefs,
      `<b>${e[0]}</b> : ${e[1]}.`,
      { p: 2, tag: 'Vocabulaire du chapitre' }
    );
  }

  if (tier === 4) {
    const plainTerm = e[0];
    const words = plainTerm.split(/\s+/).filter(Boolean);
    if (!/<[^>]+>/.test(plainTerm) && words.length <= 2) {
      return {
        t: 'text',
        p: 2,
        tag: 'Vocabulaire du chapitre',
        q: `Quel terme du chapitre correspond exactement à cette définition : « ${e[1]} » ?`,
        a: alts(plainTerm),
        x: `<b>${e[0]}</b> : ${e[1]}.`
      };
    }
    const badDefs = pickN(
      R,
      others.map((x) => x[1]),
      3
    );
    return qcmOf(
      R,
      `Quelle définition caractérise précisément « <b>${e[0]}</b> » ?`,
      e[1],
      badDefs,
      `<b>${e[0]}</b> : ${e[1]}.`,
      { p: 2, tag: 'Vocabulaire du chapitre' }
    );
  }

  const badTerms = pickN(
    R,
    others.map((x) => x[0]),
    3
  );
  return qcmOf(
    R,
    `Quel mot correspond à cette définition : « ${e[1]} » ?`,
    e[0],
    badTerms,
    `<b>${e[0]}</b> : ${e[1]}.`,
    { p: 1, tag: 'Vocabulaire du chapitre' }
  );
}

function gen_tlorder(R, _arg, ch, tier = 2) {
  const valid = cleanPairs(ch?.tl);
  if (valid.length < 4) return null;

  let idx;
  if (tier === 1) {
    idx = pickN(
      R,
      valid.map((_, i) => i),
      3
    ).sort((a, b) => a - b);
  } else if (tier === 3) {
    const k = Math.min(5, valid.length);
    idx = pickN(
      R,
      valid.map((_, i) => i),
      k
    ).sort((a, b) => a - b);
  } else if (tier === 4) {
    const k = Math.min(6, valid.length);
    const maxStart = Math.max(0, valid.length - k);
    const start = R.int(0, maxStart);
    idx = Array.from({ length: k }, (_, j) => start + j);
  } else {
    idx = pickN(
      R,
      valid.map((_, i) => i),
      4
    ).sort((a, b) => a - b);
  }

  return {
    t: 'order',
    p: 2,
    tag: 'Chronologie',
    q: 'Remets ces événements dans l’ordre chronologique.',
    i: idx.map((i) => valid[i][1]),
    x: idx.map((i) => `<b>${valid[i][0]}</b> : ${valid[i][1]}`).join('<br>')
  };
}

function gen_tldate(R, _arg, ch, tier = 2) {
  const valid = cleanPairs(ch?.tl);
  if (valid.length < 4) return null;
  const e = R.pick(valid);
  const others = valid.filter((x) => x[0] !== e[0] && x[1] !== e[1]);
  if (others.length < 3) return null;

  if (tier === 3) {
    const badEvents = pickN(
      R,
      others.map((x) => x[1]),
      3
    );
    return qcmOf(
      R,
      `Quel événement correspond à la date <b>${e[0]}</b> ?`,
      e[1],
      badEvents,
      `<b>${e[0]}</b> : ${e[1]}.`,
      { p: 2, tag: 'Chronologie' }
    );
  }

  if (tier === 4) {
    const rawDate = e[0].trim();
    if (/^\d{3,4}$/.test(rawDate)) {
      return {
        t: 'num',
        tol: 0,
        p: 2,
        tag: 'Chronologie',
        q: `En quelle année a lieu cet événement : <b>${e[1]}</b> ?`,
        a: Number(rawDate),
        x: `${e[1]} : <b>${e[0]}</b>.`
      };
    }
    const badEvents = pickN(
      R,
      others.map((x) => x[1]),
      3
    );
    return qcmOf(
      R,
      `Quel événement historique a lieu en <b>${e[0]}</b> ?`,
      e[1],
      badEvents,
      `<b>${e[0]}</b> : ${e[1]}.`,
      { p: 2, tag: 'Chronologie' }
    );
  }

  const badDates = pickN(
    R,
    others.map((x) => x[0]),
    3
  );
  return qcmOf(
    R,
    `De quand date cet événement : <b>${e[1]}</b> ?`,
    e[0],
    badDates,
    `${e[1]} : <b>${e[0]}</b>.`,
    { p: 1, tag: 'Chronologie' }
  );
}

/* ================= 2. V5 MATHS GENERATORS (PART 1: 1..14) ================= */

function gen_rel_add(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const a = R.nz(-10, 10);
    const b = R.nz(-10, 10);
    const sub = R.int(0, 1) === 1;
    const ans = sub ? a - b : a + b;
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Nombres relatifs',
      q: `Calcule : ${fmt(a)} ${sub ? '−' : '+'} ${sgn(b)}`,
      a: ans,
      x: `${fmt(a)} ${sub ? '−' : '+'} ${sgn(b)} = <b>${fmt(ans)}</b>.`
    };
  }
  if (tier === 3) {
    const a = R.nz(-25, 25);
    const b = R.nz(-25, 25);
    const c = R.nz(-20, 20);
    const d = R.nz(-20, 20);
    const ans = a - b + c - d;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Nombres relatifs',
      q: `Calcule la somme algébrique : ${fmt(a)} − ${sgn(b)} + ${sgn(c)} − ${sgn(d)}`,
      a: ans,
      x: `${fmt(a)} + ${sgn(-b)} + ${sgn(c)} + ${sgn(-d)} = <b>${fmt(ans)}</b>.`
    };
  }
  if (tier === 4) {
    const a = roundDec(R.nz(-35, 35) / 2, 1);
    const b = roundDec(R.nz(-25, 25) / 2, 1);
    const c = roundDec(R.nz(-25, 25) / 2, 1);
    const d = roundDec(R.nz(-20, 20) / 2, 1);
    const inner = roundDec(b - c, 1);
    const ans = roundDec(a - inner + d, 1);
    return {
      t: 'num',
      tol: 1e-6,
      p: 2,
      tag: 'Nombres relatifs',
      q: `Calcule : ${fmt(a)} − (${fmt(b)} − ${sgn(c)}) + ${sgn(d)}`,
      a: ans,
      x: `Parenthèses : ${fmt(b)} − ${sgn(c)} = ${fmt(inner)}. Puis ${fmt(a)} − ${sgn(inner)} + ${sgn(d)} = <b>${fmt(ans)}</b>.`
    };
  }
  const a = R.nz(-15, 15);
  const b = R.nz(-15, 15);
  const c = R.nz(-12, 12);
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Nombres relatifs',
    q: `Calcule : ${fmt(a)} + ${sgn(b)} − ${sgn(c)}`,
    a: a + b - c,
    x: `${fmt(a)} + ${sgn(b)} + ${sgn(-c)} = <b>${fmt(a + b - c)}</b> (soustraire un nombre, c’est ajouter son opposé).`
  };
}

function gen_rel_mul(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const a = R.int(-9, -2);
    const b = R.nz(-9, 9);
    const r = a * b;
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Nombres relatifs',
      q: `Calcule : ${sgn(a)} × ${sgn(b)}`,
      a: r,
      x: `Règle des signes : ${b < 0 ? 'deux facteurs négatifs donnent un produit positif' : 'deux facteurs de signes contraires donnent un produit négatif'}. Résultat : <b>${fmt(r)}</b>.`
    };
  }
  if (tier === 3) {
    const c = R.pick([-6, -5, -4, -3, -2, 2, 3, 4, 5, 6]);
    const q = R.nz(-8, 8);
    const b = R.nz(-6, 6);
    const a = c * q;
    const r = q * b;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Nombres relatifs',
      q: `Calcule : (${sgn(a)} × ${sgn(b)}) ÷ ${sgn(c)}`,
      a: r,
      x: `Numérateur : ${sgn(a)} × ${sgn(b)} = ${fmt(a * b)}. Puis ${fmt(a * b)} ÷ ${sgn(c)} = <b>${fmt(r)}</b>.`
    };
  }
  if (tier === 4) {
    const d = R.pick([-4, -3, -2, 2, 3, 4]);
    const e = R.pick([-3, -2, 2, 3]);
    const k = R.nz(-6, 6);
    const a = d * k;
    const b = e;
    const c = R.nz(-4, 4);
    const num = a * b * c;
    const den = d * e;
    const r = k * c;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Nombres relatifs',
      q: `Calcule le quotient : (${sgn(a)} × ${sgn(b)} × ${sgn(c)}) ÷ (${sgn(d)} × ${sgn(e)})`,
      a: r,
      x: `Numérateur = ${fmt(num)} ; dénominateur = ${fmt(den)}. Quotient = ${fmt(num)} ÷ ${sgn(den)} = <b>${fmt(r)}</b>.`
    };
  }
  const a = R.nz(-9, 9);
  const b = R.nz(-9, 9);
  const c = R.nz(-3, 3);
  const r = a * b * c;
  const n = [a, b, c].filter((v) => v < 0).length;
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Nombres relatifs',
    q: `Calcule : ${sgn(a)} × ${sgn(b)} × ${sgn(c)}`,
    a: r,
    x: `${n} facteur(s) négatif(s) : le produit est ${n % 2 ? 'négatif' : 'positif'}. Résultat : <b>${fmt(r)}</b>.`
  };
}

function gen_rel_prio(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const a = R.int(2, 15);
    const b = R.int(2, 8);
    const c = R.int(2, 8);
    const r = a + b * c;
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Priorités opératoires',
      q: `Calcule : ${a} + ${b} × ${c}`,
      a: r,
      x: `La multiplication est prioritaire : ${b} × ${c} = ${b * c}, puis ${a} + ${b * c} = <b>${r}</b>.`
    };
  }
  if (tier === 3) {
    const a = R.nz(-12, 12);
    const b = R.int(2, 7);
    const c = R.nz(-8, 8);
    let d = R.nz(-7, 7);
    if (d === c) d = c > 0 ? -c : 2;
    const r = a - b * (c - d);
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Priorités opératoires',
      q: `Calcule : ${fmt(a)} − ${b} × (${fmt(c)} − ${sgn(d)})`,
      a: r,
      x: `Parenthèses : ${fmt(c)} − ${sgn(d)} = ${fmt(c - d)} ; produit : ${b} × ${sgn(c - d)} = ${fmt(b * (c - d))} ; enfin ${fmt(a)} − ${sgn(b * (c - d))} = <b>${fmt(r)}</b>.`
    };
  }
  if (tier === 4) {
    const a = R.nz(-10, 10);
    const b = R.nz(-5, 5);
    const c = R.nz(-4, 4);
    const e = R.pick([-4, -3, -2, 2, 3, 4]);
    const q = R.nz(-6, 6);
    const d = e * q;
    const r = a + b * (c * c) - q;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Priorités opératoires',
      q: `Calcule : ${fmt(a)} + ${sgn(b)} × ${sgn(c)}² − ${sgn(d)} ÷ ${sgn(e)}`,
      a: r,
      x: `Carré : ${sgn(c)}² = ${c * c} ; produit : ${sgn(b)} × ${c * c} = ${fmt(b * c * c)} ; quotient : ${sgn(d)} ÷ ${sgn(e)} = ${fmt(q)} ; total : ${fmt(a)} + ${sgn(b * c * c)} − ${sgn(q)} = <b>${fmt(r)}</b>.`
    };
  }
  const a = R.nz(-9, 9);
  const b = R.int(2, 6);
  const c = R.nz(-7, 7);
  let d = R.nz(-5, 5);
  if (d === c) d = -c;
  const r = a + b * (c - d);
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Priorités opératoires',
    q: `Calcule : ${fmt(a)} + ${b} × (${fmt(c)} − ${sgn(d)})`,
    a: r,
    x: `Parenthèses d’abord : ${fmt(c)} − ${sgn(d)} = ${fmt(c - d)} ; puis la multiplication : ${b} × ${sgn(c - d)} = ${fmt(b * (c - d))} ; enfin ${fmt(a)} + ${sgn(b * (c - d))} = <b>${fmt(r)}</b>.`
  };
}

function gen_frac_add(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const d = R.pick([3, 4, 5, 6, 7, 8, 9, 10]);
    const a = R.int(1, d + 3);
    const c = R.int(1, d + 2);
    const p = a + c;
    const [P, Q] = simplifyFrac(p, d);
    return {
      t: 'num',
      irr: 1,
      p: 1,
      tag: 'Fractions',
      q: `Calcule et donne le résultat sous forme de fraction irréductible : ${a}/${d} + ${c}/${d}`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `Même dénominateur : (${a} + ${c})/${d} = ${p}/${d} = <b>${fracStr(p, d)}</b>.`
    };
  }
  if (tier === 3) {
    const pairs = [
      [2, 3],
      [3, 4],
      [2, 5],
      [3, 5],
      [4, 5],
      [3, 7],
      [4, 7],
      [5, 6]
    ];
    const [b, d] = R.pick(pairs);
    const a = R.nz(-7, 7);
    const c = R.nz(-7, 7);
    const op = R.pick(['+', '−']);
    const den = b * d;
    const p = a * d + (op === '+' ? c * b : -c * b);
    const [P, Q] = simplifyFrac(p, den);
    return {
      t: 'num',
      irr: 1,
      p: 2,
      tag: 'Fractions',
      q: `Calcule et donne le résultat sous forme de fraction irréductible : ${fmt(a)}/${b} ${op} ${sgn(c)}/${d}`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `Dénominateur commun ${den} : ${fmt(a * d)}/${den} ${op} ${sgn(c * b)}/${den} = ${fmt(p)}/${den} = <b>${fracStr(p, den)}</b>.`
    };
  }
  if (tier === 4) {
    const n = R.nz(-3, 4);
    const [b, d] = R.pick([
      [2, 3],
      [3, 4],
      [2, 5],
      [3, 5]
    ]);
    const a = R.nz(-5, 5);
    const c = R.nz(-5, 5);
    const den = b * d;
    const p = n * den + a * d - c * b;
    const [P, Q] = simplifyFrac(p, den);
    return {
      t: 'num',
      irr: 1,
      p: 2,
      tag: 'Fractions',
      q: `Calcule et donne le résultat sous forme de fraction irréductible : ${fmt(n)} + ${sgn(a)}/${b} − ${sgn(c)}/${d}`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `Tout sur ${den} : ${fmt(n * den)}/${den} + ${sgn(a * d)}/${den} − ${sgn(c * b)}/${den} = ${fmt(p)}/${den} = <b>${fracStr(p, den)}</b>.`
    };
  }
  const b = R.pick([2, 3, 4, 5, 6]);
  const k = R.pick([2, 3]);
  const d = b * k;
  const a = R.nz(-7, 7);
  const c = R.nz(-9, 9);
  const op = R.pick(['+', '−']);
  const p = a * k + (op === '+' ? c : -c);
  const [P, Q] = simplifyFrac(p, d);
  return {
    t: 'num',
    irr: 1,
    p: 1,
    tag: 'Fractions',
    q: `Calcule et donne le résultat sous forme de fraction irréductible : ${fmt(a)}/${b} ${op} ${sgn(c)}/${d}`,
    a: Q === 1 ? P : `${P}/${Q}`,
    x: `Même dénominateur : ${fmt(a)}/${b} = ${fmt(a * k)}/${d}. Puis ${fmt(a * k)}/${d} ${op} ${sgn(c)}/${d} = ${fmt(p)}/${d} = <b>${fracStr(p, d)}</b>.`
  };
}

function gen_frac_mul(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const a = R.int(1, 5);
    const b = R.int(2, 6);
    const c = R.int(1, 5);
    const d = R.int(2, 6);
    const p = a * c;
    const q = b * d;
    const [P, Q] = simplifyFrac(p, q);
    return {
      t: 'num',
      irr: 1,
      p: 1,
      tag: 'Fractions',
      q: `Calcule et simplifie (fraction irréductible) : ${a}/${b} × ${c}/${d}`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `On multiplie numérateurs et dénominateurs : ${p}/${q} = <b>${fracStr(p, q)}</b>.`
    };
  }
  if (tier === 3) {
    const a = R.nz(-8, 8);
    const b = R.int(2, 9);
    const c = R.nz(-8, 8);
    const d = R.int(2, 9);
    const e = R.nz(-5, 5);
    const f = R.int(2, 6);
    const p = a * c * e;
    const q = b * d * f;
    const [P, Q] = simplifyFrac(p, q);
    return {
      t: 'num',
      irr: 1,
      p: 2,
      tag: 'Fractions',
      q: `Calcule et donne le résultat sous forme de fraction irréductible : ${fmt(a)}/${b} × ${sgn(c)}/${d} × ${sgn(e)}/${f}`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `Produit des numérateurs sur produit des dénominateurs : ${fmt(p)}/${q} = <b>${fracStr(p, q)}</b>.`
    };
  }
  if (tier === 4) {
    const a = R.nz(-5, 5);
    const b = R.pick([2, 3, 4, 5]);
    const c = R.nz(-5, 5);
    const d = R.pick([2, 3, 4]);
    const e = R.nz(-5, 5);
    const f = R.pick([2, 3, 5]);
    const prodNum = c * e;
    const prodDen = d * f;
    const p = a * prodDen + prodNum * b;
    const q = b * prodDen;
    const [P, Q] = simplifyFrac(p, q);
    return {
      t: 'num',
      irr: 1,
      p: 2,
      tag: 'Fractions',
      q: `Calcule en respectant les priorités (fraction irréductible) : ${fmt(a)}/${b} + ${sgn(c)}/${d} × ${sgn(e)}/${f}`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `Multiplication prioritaire : ${sgn(c)}/${d} × ${sgn(e)}/${f} = ${fmt(prodNum)}/${prodDen}. Puis ${fmt(a)}/${b} + ${sgn(prodNum)}/${prodDen} = ${fmt(p)}/${q} = <b>${fracStr(p, q)}</b>.`
    };
  }
  const a = R.nz(-6, 6);
  const b = R.int(2, 9);
  const c = R.nz(-6, 6);
  const d = R.int(2, 9);
  const div = R.int(0, 1);
  const p = div ? a * d : a * c;
  const q = div ? b * c : b * d;
  const [P, Q] = simplifyFrac(p, q);
  const invStr = c < 0 ? `${d}/(${fmt(c)})` : `${d}/${fmt(c)}`;
  const rawFrac = q < 0 ? `${fmt(-p)}/${fmt(-q)}` : `${fmt(p)}/${fmt(q)}`;
  return {
    t: 'num',
    irr: 1,
    p: 1,
    tag: 'Fractions',
    q: `Calcule et simplifie : ${fmt(a)}/${b} ${div ? '÷' : '×'} ${sgn(c)}/${d}`,
    a: Q === 1 ? P : `${P}/${Q}`,
    x: div
      ? `Diviser, c’est multiplier par l’inverse : ${fmt(a)}/${b} × ${invStr} = ${rawFrac} = <b>${fracStr(p, q)}</b>.`
      : `On multiplie numérateurs et dénominateurs : ${fmt(a * c)}/${b * d} = <b>${fracStr(p, q)}</b>.`
  };
}

function gen_pow_calc(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const b = R.pick([2, 3, 4, 5, 10]);
    const n = R.int(2, 3);
    const val = Math.pow(b, n);
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Puissances',
      q: `Calcule : ${b}<sup>${n}</sup>`,
      a: val,
      x: `${b}<sup>${n}</sup> = ${Array(n).fill(b).join(' × ')} = <b>${fmt(val)}</b>.`
    };
  }
  if (tier === 3) {
    const b = R.pick([2, 3, 4, 5]);
    const n = R.pick([2, 3, 4]);
    const hasParens = R.int(0, 1) === 1;
    const val = hasParens ? Math.pow(-b, n) : -Math.pow(b, n);
    const expr = hasParens ? `(−${b})<sup>${n}</sup>` : `−${b}<sup>${n}</sup>`;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Puissances',
      q: `Calcule en faisant attention aux parenthèses : ${expr}`,
      a: val,
      x: hasParens
        ? `La base est (−${b}) avec un exposant ${n % 2 === 0 ? 'pair' : 'impair'} : ${expr} = <b>${fmt(val)}</b>.`
        : `Sans parenthèses, l’exposant ne porte que sur ${b} : −(${b}<sup>${n}</sup>) = <b>${fmt(val)}</b>.`
    };
  }
  if (tier === 4) {
    const a = R.nz(-10, 10);
    const k = R.nz(-4, 4);
    const b = R.pick([-3, -2, 2, 3]);
    const n = R.pick([2, 3]);
    const pVal = Math.pow(b, n);
    const ans = a + k * pVal;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Puissances',
      q: `Calcule : ${fmt(a)} + ${sgn(k)} × ${b < 0 ? `(${fmt(b)})` : b}<sup>${n}</sup>`,
      a: ans,
      x: `Puissance d’abord : ${b < 0 ? `(${fmt(b)})` : b}<sup>${n}</sup> = ${fmt(pVal)}. Puis ${sgn(k)} × ${sgn(pVal)} = ${fmt(k * pVal)} et ${fmt(a)} + ${sgn(k * pVal)} = <b>${fmt(ans)}</b>.`
    };
  }
  const b = R.pick([-3, -2, 2, 3, 5, -1, 10]);
  const n = R.int(2, b === 10 ? 6 : 4);
  const val = Math.pow(b, n);
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Puissances',
    q: `Calcule : ${b < 0 ? '(' + fmt(b) + ')' : b}<sup>${n}</sup>`,
    a: val,
    x: `${b < 0 ? '(' + fmt(b) + ')' : b}<sup>${n}</sup> = ${Array(n).fill(sgn(b)).join(' × ')} = <b>${fmt(val)}</b>.${
      b < 0 ? ' Exposant ' + (n % 2 ? 'impair : résultat négatif.' : 'pair : résultat positif.') : ''
    }`
  };
}

function gen_pow_rules(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const m = R.int(2, 6);
    const n = R.int(1, m - 1);
    const mul = R.int(0, 1) === 1;
    const ans = mul ? m + n : m - n;
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Puissances de 10',
      q: `Écris sous la forme 10<sup>n</sup> : 10<sup>${m}</sup> ${mul ? '×' : '÷'} 10<sup>${n}</sup>. Donne la valeur de n.`,
      a: ans,
      x: `Pour les puissances de 10, ${mul ? 'on additionne' : 'on soustrait'} les exposants : n = ${m} ${mul ? '+' : '−'} ${n} = <b>${ans}</b>.`
    };
  }
  if (tier === 3) {
    const m = R.int(-6, 7);
    const n = R.int(-5, 6);
    const p = R.int(-5, 6);
    const ans = m + n - p;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Puissances de 10',
      q: `Écris sous la forme 10<sup>n</sup> : (10<sup>${fmt(m)}</sup> × 10<sup>${fmt(n)}</sup>) ÷ 10<sup>${fmt(p)}</sup>. Donne la valeur de n.`,
      a: ans,
      x: `Numérateur : ${fmt(m)} + ${sgn(n)} = ${fmt(m + n)}. Quotient : ${fmt(m + n)} − ${sgn(p)} = <b>${fmt(ans)}</b>.`
    };
  }
  if (tier === 4) {
    const a = R.int(-5, 6);
    const b = R.nz(-4, 4);
    const c = R.nz(-3, 3);
    const d = R.int(-5, 5);
    const e = R.int(-4, 5);
    const numExp = a + b * c;
    const denExp = d + e;
    const ans = numExp - denExp;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Puissances de 10',
      q: `Écris sous la forme 10<sup>n</sup> : (10<sup>${fmt(a)}</sup> × (10<sup>${fmt(b)}</sup>)<sup>${fmt(c)}</sup>) ÷ (10<sup>${fmt(d)}</sup> × 10<sup>${fmt(e)}</sup>). Donne la valeur de n.`,
      a: ans,
      x: `Numérateur : ${fmt(a)} + ${fmt(b)} × ${sgn(c)} = ${fmt(numExp)}. Dénominateur : ${fmt(d)} + ${sgn(e)} = ${fmt(denExp)}. Exposant final : ${fmt(numExp)} − ${sgn(denExp)} = <b>${fmt(ans)}</b>.`
    };
  }
  const m = R.int(-5, 7);
  const n = R.int(-4, 6);
  const k = R.int(0, 2);
  const pExp = Math.abs(n) || 2;
  const ex =
    k === 0
      ? [`10<sup>${fmt(m)}</sup> × 10<sup>${fmt(n)}</sup>`, m + n, 'on additionne les exposants']
      : k === 1
        ? [`10<sup>${fmt(m)}</sup> ÷ 10<sup>${fmt(n)}</sup>`, m - n, 'on soustrait les exposants']
        : [`(10<sup>${fmt(m)}</sup>)<sup>${pExp}</sup>`, m * pExp, 'on multiplie les exposants'];
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Puissances de 10',
    q: `Écris sous la forme 10<sup>n</sup> : ${ex[0]}. Donne la valeur de n.`,
    a: ex[1],
    x: `Pour les puissances de 10, ${ex[2]} : n = <b>${fmt(ex[1])}</b>.`
  };
}

function gen_sci(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const m = R.int(12, 95) / 10;
    const e = R.pick([2, 3, 4]);
    const v = Math.round(m * Math.pow(10, e));
    const s = fmt(v);
    const good = `${fmt(m)} × 10<sup>${e}</sup>`;
    return qcmOf(
      R,
      `Quelle est la notation scientifique de ${s} ?`,
      good,
      [
        `${fmt(roundDec(m * 10, 2))} × 10<sup>${e - 1}</sup>`,
        `${fmt(m)} × 10<sup>${fmt(-e)}</sup>`,
        `${fmt(roundDec(m / 10, 2))} × 10<sup>${e + 1}</sup>`,
        `${fmt(m)} × 10<sup>${e + 1}</sup>`
      ],
      `Notation scientifique : a × 10<sup>n</sup> avec 1 ≤ a &lt; 10. Ici <b>${good}</b>.`,
      { p: 1, tag: 'Puissances de 10' }
    );
  }
  if (tier === 3) {
    const m = R.int(12, 95) / 10;
    const shift = R.pick([1, 2]);
    const p = R.pick([-6, -5, -4, -3, 2, 3, 4, 5]);
    const rawM = roundDec(m * Math.pow(10, shift), 1);
    const e = p + shift;
    const good = `${fmt(m)} × 10<sup>${fmt(e)}</sup>`;
    return qcmOf(
      R,
      `Donne l’écriture scientifique de ${fmt(rawM)} × 10<sup>${fmt(p)}</sup> :`,
      good,
      [
        `${fmt(m)} × 10<sup>${fmt(p - shift)}</sup>`,
        `${fmt(rawM)} × 10<sup>${fmt(e)}</sup>`,
        `${fmt(roundDec(m / 10, 2))} × 10<sup>${fmt(e + 1)}</sup>`,
        `${fmt(m)} × 10<sup>${fmt(p)}</sup>`
      ],
      `${fmt(rawM)} = ${fmt(m)} × 10<sup>${shift}</sup>, donc ${fmt(rawM)} × 10<sup>${fmt(p)}</sup> = <b>${good}</b>.`,
      { p: 2, tag: 'Puissances de 10' }
    );
  }
  if (tier === 4) {
    const a = R.pick([3, 4, 5, 6, 7, 8, 9]);
    const b = R.pick([4, 5, 6, 7, 8, 9]);
    const p = R.int(-5, 6);
    const q = R.int(-4, 5);
    const prod = a * b;
    const m = roundDec(prod / 10, 2);
    const carry = 1;
    const e = p + q + carry;
    const good = `${fmt(m)} × 10<sup>${fmt(e)}</sup>`;
    return qcmOf(
      R,
      `Donne l’écriture scientifique de (${a} × 10<sup>${fmt(p)}</sup>) × (${b} × 10<sup>${fmt(q)}</sup>) :`,
      good,
      [
        `${fmt(prod)} × 10<sup>${fmt(p + q)}</sup>`,
        `${fmt(m)} × 10<sup>${fmt(p + q)}</sup>`,
        `${fmt(m)} × 10<sup>${fmt(e + 1)}</sup>`,
        `${fmt(m)} × 10<sup>${fmt(e - 2)}</sup>`,
        `${fmt(roundDec(m / 10, 2))} × 10<sup>${fmt(e + 1)}</sup>`,
        `${fmt(a + b)} × 10<sup>${fmt(p + q)}</sup>`
      ],
      `${a} × ${b} = ${prod} = ${fmt(m)} × 10<sup>${carry}</sup> et 10<sup>${fmt(p)}</sup> × 10<sup>${fmt(q)}</sup> = 10<sup>${fmt(p + q)}</sup>, d’où <b>${good}</b>.`,
      { p: 2, tag: 'Puissances de 10' }
    );
  }
  const m = R.int(11, 98) / 10;
  const e = R.pick([-5, -4, -3, -2, 3, 4, 5, 6]);
  const v = m * Math.pow(10, e);
  const s =
    e < 0
      ? '0,' + '0'.repeat(-e - 1) + String(Math.round(m * 10)).replace(/0$/, '')
      : fmt(Math.round(v));
  const good = `${fmt(m)} × 10<sup>${fmt(e)}</sup>`;
  return qcmOf(
    R,
    `Quelle est la notation scientifique de ${s} ?`,
    good,
    [
      `${fmt(roundDec(m * 10, 2))} × 10<sup>${fmt(e - 1)}</sup>`,
      `${fmt(m)} × 10<sup>${fmt(-e)}</sup>`,
      `${fmt(roundDec(m / 10, 2))} × 10<sup>${fmt(e + 1)}</sup>`,
      `${fmt(m)} × 10<sup>${fmt(e + 1)}</sup>`
    ],
    `Notation scientifique : a × 10<sup>n</sup> avec 1 ≤ a &lt; 10. Ici <b>${good}</b>.`,
    { p: 1, tag: 'Puissances de 10' }
  );
}

function gen_lit_dev(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const k = R.int(2, 6);
    const a = R.int(2, 6);
    const b = R.int(1, 9);
    const good = fmtLinear(k * a, k * b);
    const kaAlt = k + a === k * a ? k + a + 1 : k + a;
    return qcmOf(
      R,
      `Développe et réduis : ${k}(${fmtLinear(a, b)})`,
      good,
      [
        fmtLinear(k * a, b),
        fmtLinear(k * a, -k * b),
        fmtLinear(kaAlt, k * b),
        fmtLinear(a, k * b)
      ],
      `Distributivité : ${k} × ${a}x + ${k} × ${b} = <b>${good}</b>.`,
      { p: 1, tag: 'Calcul littéral' }
    );
  }
  if (tier === 3) {
    const k = R.pick([-6, -5, -4, -3, -2, 2, 3, 4, 5, 6]);
    const a = R.int(2, 6);
    const b = R.nz(-8, 8);
    const good = fmtQuad(k * a, k * b, 0);
    const kaAlt = k + a === k * a ? k + a + 1 : k + a;
    return qcmOf(
      R,
      `Développe et réduis : ${fmt(k)}x(${fmtLinear(a, b)})`,
      good,
      [
        fmtQuad(k * a, b, 0),
        fmtQuad(k * a, -k * b, 0),
        fmtLinear(k * a, k * b),
        fmtQuad(kaAlt, k * b, 0)
      ],
      `${fmt(k)}x × ${a}x = ${fmt(k * a)}x² et ${fmt(k)}x × ${sgn(b)} = ${fmtLeadTerm(k * b, 'x')}. Résultat : <b>${good}</b>.`,
      { p: 2, tag: 'Calcul littéral' }
    );
  }
  if (tier === 4) {
    const k1 = R.int(2, 5);
    const k2 = R.int(2, 5);
    const a1 = R.int(2, 5);
    let a2 = R.int(2, 5);
    if (k1 * a1 === k2 * a2) a2 += 1;
    const b1 = R.nz(-6, 6);
    let b2 = R.nz(-6, 6);
    if (k1 * b1 === k2 * b2) b2 = b2 > 0 ? b2 + 1 : b2 - 1;
    const A = k1 * a1 - k2 * a2;
    const B = k1 * b1 - k2 * b2;
    const good = fmtLinear(A, B);
    return qcmOf(
      R,
      `Développe et réduis : ${k1}(${fmtLinear(a1, b1)}) − ${k2}(${fmtLinear(a2, b2)})`,
      good,
      [
        fmtLinear(A, k1 * b1 + k2 * b2),
        fmtLinear(k1 * a1 + k2 * a2, B),
        fmtLinear(k1 * a1 + k2 * a2, k1 * b1 + k2 * b2),
        fmtLinear(A, b1 - b2)
      ],
      `On distribue ${k1} et −${k2} : ${fmtLinear(k1 * a1, k1 * b1)} ${fmtNextTerm(-k2 * a2, 'x')} ${fmtNextTerm(-k2 * b2, '')} = <b>${good}</b>.`,
      { p: 2, tag: 'Calcul littéral' }
    );
  }
  const k = R.pick([-6, -5, -4, -3, -2, 2, 3, 4, 5, 6]);
  const a = R.int(2, 7);
  const b = R.nz(-9, 9);
  const good = fmtLinear(k * a, k * b);
  const kaAlt = k + a === k * a ? k + a + 1 : k + a;
  return qcmOf(
    R,
    `Développe et réduis : ${fmt(k)}(${fmtLinear(a, b)})`,
    good,
    [
      fmtLinear(k * a, b),
      fmtLinear(k * a, -k * b),
      fmtLinear(kaAlt, k * b),
      fmtLinear(a, k * b)
    ],
    `Distributivité : k(a + b) = ka + kb. ${fmt(k)} × ${a}x = ${fmt(k * a)}x et ${fmt(k)} × ${sgn(b)} = ${fmt(k * b)}. Résultat : <b>${good}</b>.`,
    { p: 1, tag: 'Calcul littéral' }
  );
}

function buildDblDistractors(A, B, C, a, b, c, d) {
  if (B === 0) {
    const cross = 2 * a * d;
    return [
      fmtQuad(A, cross, C),
      fmtQuad(A, -cross, C),
      fmtQuad(A, 0, -C),
      fmtQuad(A, cross, -C)
    ];
  }
  return [
    fmtQuad(A, 0, C),
    fmtQuad(A, -B, C),
    fmtQuad(A, B, -C),
    fmtQuad(A, a * d - b * c, C),
    fmtQuad(A, B, b + d || C + 1)
  ];
}

function gen_lit_dbl(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const b = R.int(1, 6);
    const d = R.int(1, 6);
    const A = 1;
    const B = b + d;
    const C = b * d;
    const good = fmtQuad(A, B, C);
    return qcmOf(
      R,
      `Développe et réduis : (${fmtLinear(1, b)})(${fmtLinear(1, d)})`,
      good,
      buildDblDistractors(A, B, C, 1, b, 1, d),
      `Double distributivité : x² + ${d}x + ${b}x + ${C} = <b>${good}</b>.`,
      { p: 1, tag: 'Calcul littéral' }
    );
  }
  if (tier === 3) {
    const a = R.int(2, 5);
    const c = R.int(2, 5);
    const b = R.nz(-7, 7);
    const d = R.nz(-7, 7);
    const A = a * c;
    const B = a * d + b * c;
    const C = b * d;
    const good = fmtQuad(A, B, C);
    return qcmOf(
      R,
      `Développe et réduis : (${fmtLinear(a, b)})(${fmtLinear(c, d)})`,
      good,
      buildDblDistractors(A, B, C, a, b, c, d),
      `Double distributivité : (a + b)(c + d) = ac + ad + bc + bd. On obtient <b>${good}</b>.`,
      { p: 2, tag: 'Calcul littéral' }
    );
  }
  if (tier === 4) {
    const a = R.int(1, 4);
    const b = R.nz(-5, 5);
    const c = R.int(1, 4);
    const d = R.nz(-5, 5);
    const k = R.int(2, 4);
    const e = R.int(1, 4);
    const f = R.nz(-5, 5);
    const A = a * c;
    const B = a * d + b * c - k * e;
    const C = b * d - k * f;
    const good = fmtQuad(A, B, C);
    return qcmOf(
      R,
      `Développe et réduis : (${fmtLinear(a, b)})(${fmtLinear(c, d)}) − ${k}(${fmtLinear(e, f)})`,
      good,
      [
        fmtQuad(A, B, b * d + k * f),
        fmtQuad(A, a * d + b * c + k * e, C),
        fmtQuad(A, a * d + b * c + k * e, b * d + k * f),
        fmtQuad(A, -k * e, C),
        fmtQuad(A + 1, B, C)
      ],
      `Produit : ${fmtQuad(a * c, a * d + b * c, b * d)} ; puis − ${k}(${fmtLinear(e, f)}) donne <b>${good}</b>.`,
      { p: 2, tag: 'Calcul littéral' }
    );
  }
  const a = R.int(1, 5);
  const b = R.nz(-6, 6);
  const c = R.int(1, 4);
  const d = R.nz(-6, 6);
  const A = a * c;
  const B = a * d + b * c;
  const C = b * d;
  const good = fmtQuad(A, B, C);
  return qcmOf(
    R,
    `Développe et réduis : (${fmtLinear(a, b)})(${fmtLinear(c, d)})`,
    good,
    buildDblDistractors(A, B, C, a, b, c, d),
    `Double distributivité : (a + b)(c + d) = ac + ad + bc + bd. On obtient <b>${good}</b>.`,
    { p: 1, tag: 'Calcul littéral' }
  );
}

function gen_lit_eval(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const a = R.int(2, 6);
    const b = R.nz(-9, 9);
    const x = R.int(1, 6);
    const v = a * x + b;
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Calcul littéral',
      q: `Calcule A = ${fmtLinear(a, b)} pour x = ${x}.`,
      a: v,
      x: `On remplace x par ${x} : ${a} × ${x} ${fmtNextTerm(b, '')} = ${a * x} ${fmtNextTerm(b, '')} = <b>${fmt(v)}</b>.`
    };
  }
  if (tier === 3) {
    const a = R.int(1, 4);
    const b = R.nz(-6, 6);
    const c = R.int(1, 4);
    const d = R.nz(-6, 6);
    const x = R.int(-5, -1);
    const f1 = a * x + b;
    const f2 = c * x + d;
    const v = f1 * f2;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Calcul littéral',
      q: `Calcule A = (${fmtLinear(a, b)})(${fmtLinear(c, d)}) pour x = ${fmt(x)}.`,
      a: v,
      x: `Premier facteur : ${fmt(f1)} ; second facteur : ${fmt(f2)}. Produit : ${sgn(f1)} × ${sgn(f2)} = <b>${fmt(v)}</b>.`
    };
  }
  if (tier === 4) {
    const a = R.pick([-4, -2, 2, 4]);
    const b = R.pick([-6, -4, -2, 2, 4, 6]);
    const c = R.nz(-8, 8);
    const x = R.pick([-2.5, -1.5, -0.5, 0.5, 1.5, 2.5]);
    const v = roundDec(a * x * x + b * x + c, 2);
    return {
      t: 'num',
      tol: 1e-6,
      p: 2,
      tag: 'Calcul littéral',
      q: `Calcule A = ${fmtQuad(a, b, c)} pour x = ${fmt(x)}.`,
      a: v,
      x: `Pour x = ${fmt(x)}, x² = ${fmt(roundDec(x * x, 2))}, donc A = ${fmt(roundDec(a * x * x, 2))} ${fmtNextTerm(roundDec(b * x, 2), '')} ${fmtNextTerm(c, '')} = <b>${fmt(v)}</b>.`
    };
  }
  const a = R.nz(-4, 4);
  const b = R.nz(-6, 6);
  const c = R.nz(-9, 9);
  const x = R.nz(-4, 4);
  const v = a * x * x + b * x + c;
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Calcul littéral',
    q: `Calcule A = ${fmtQuad(a, b, c)} pour x = ${fmt(x)}.`,
    a: v,
    x: `On remplace x par ${sgn(x)} : ${fmt(a)} × ${sgn(x)}² ${fmtNextTerm(b, '')} × ${sgn(x)} ${fmtNextTerm(c, '')} = ${fmt(a * x * x)} ${fmtNextTerm(b * x, '')} ${fmtNextTerm(c, '')} = <b>${fmt(v)}</b>. Attention : ${sgn(x)}² = ${x * x}.`
  };
}

function gen_eq1(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const a = R.int(2, 6);
    const x = R.int(1, 10);
    const b = R.nz(-10, 10);
    const c = a * x + b;
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Équations',
      q: `Résous l’équation : ${fmtLinear(a, b)} = ${fmt(c)}. x = ?`,
      a: x,
      x: `${a}x = ${fmt(c)} ${fmtNextTerm(-b, '')} = ${fmt(c - b)} ; x = ${fmt(c - b)} ÷ ${a} = <b>${fmt(x)}</b>.`
    };
  }
  if (tier === 3) {
    const a = R.pick([-7, -6, -5, -4, -3, 3, 4, 5, 6, 7]);
    const b = R.nz(-12, 12);
    let rhs = R.nz(-15, 15);
    if (rhs === b) rhs += 1;
    const num = rhs - b;
    const [P, Q] = simplifyFrac(num, a);
    return {
      t: 'num',
      irr: 1,
      p: 2,
      tag: 'Équations',
      q: `Résous l’équation (entier ou fraction irréductible) : ${fmtLinear(a, b)} = ${fmt(rhs)}. x = ?`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `${fmt(a)}x = ${fmt(rhs)} ${fmtNextTerm(-b, '')} = ${fmt(num)}, d’où x = ${fmt(num)}/${fmt(a)} = <b>${fracStr(num, a)}</b>.`
    };
  }
  if (tier === 4) {
    const k = R.pick([-4, -3, -2, 2, 3, 4]);
    const a = R.int(2, 5);
    const b = R.nz(-7, 7);
    const c = R.nz(-9, 9);
    const d = R.nz(-12, 12);
    const num = d + c - k * b;
    const den = k * a;
    const [P, Q] = simplifyFrac(num, den);
    return {
      t: 'num',
      irr: 1,
      p: 2,
      tag: 'Équations',
      q: `Résous l’équation (entier ou fraction irréductible) : ${fmt(k)}(${fmtLinear(a, b)}) ${fmtNextTerm(-c, '')} = ${fmt(d)}. x = ?`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `On développe : ${fmtLinear(den, k * b - c)} = ${fmt(d)}, donc ${fmt(den)}x = ${fmt(num)} et x = <b>${fracStr(num, den)}</b>.`
    };
  }
  const a = R.pick([-7, -6, -5, -4, -3, -2, 2, 3, 4, 5, 6, 7]);
  const x = R.nz(-9, 9);
  const b = R.nz(-12, 12);
  const c = a * x + b;
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Équations',
    q: `Résous l’équation : ${fmtLinear(a, b)} = ${fmt(c)}. x = ?`,
    a: x,
    x: `${fmt(a)}x = ${fmt(c)} ${fmtNextTerm(-b, '')} = ${fmt(c - b)} ; x = ${fmt(c - b)} ÷ ${sgn(a)} = <b>${fmt(x)}</b>. Vérification : ${fmt(a)} × ${sgn(x)} ${fmtNextTerm(b, '')} = ${fmt(c)}.`
  };
}

function gen_eq2(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const c = R.int(2, 5);
    const a = c + R.int(2, 5);
    const x = R.int(1, 8);
    const b = R.int(1, 10);
    const d = (a - c) * x + b;
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Équations',
      q: `Résous : ${fmtLinear(a, b)} = ${fmtLinear(c, d)}. x = ?`,
      a: x,
      x: `On regroupe les x à gauche : ${fmtLeadTerm(a - c, 'x')} = ${fmt(d - b)} ; x = <b>${fmt(x)}</b>.`
    };
  }
  if (tier === 3) {
    const k = R.int(2, 4);
    const a = R.int(2, 4);
    let c = R.nz(-6, 6);
    if (c === k * a || Math.abs(k * a - c) <= 1) c = k * a + 2;
    const x = R.nz(-6, 6);
    const b = R.nz(-6, 6);
    const d = (k * a - c) * x + k * b;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Équations',
      q: `Résous : ${k}(${fmtLinear(a, b)}) = ${fmtLinear(c, d)}. x = ?`,
      a: x,
      x: `On développe à gauche : ${fmtLinear(k * a, k * b)} = ${fmtLinear(c, d)}, soit ${fmtLeadTerm(k * a - c, 'x')} = ${fmt(d - k * b)}, d’où x = <b>${fmt(x)}</b>.`
    };
  }
  if (tier === 4) {
    const k1 = R.int(2, 4);
    const a = R.int(2, 4);
    const b = R.nz(-5, 5);
    const k2 = R.int(2, 4);
    let c = R.int(2, 4);
    if (k1 * a === k2 * c) c += 1;
    const d = R.nz(-6, 6);
    const num = k2 * d - k1 * b;
    const den = k1 * a - k2 * c;
    const [P, Q] = simplifyFrac(num, den);
    return {
      t: 'num',
      irr: 1,
      p: 2,
      tag: 'Équations',
      q: `Résous (entier ou fraction irréductible) : ${k1}(${fmtLinear(a, b)}) = ${k2}(${fmtLinear(c, d)}). x = ?`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `On développe : ${fmtLinear(k1 * a, k1 * b)} = ${fmtLinear(k2 * c, k2 * d)}, soit ${fmtLeadTerm(den, 'x')} = ${fmt(num)}, d’où x = <b>${fracStr(num, den)}</b>.`
    };
  }
  const pool = [-8, -7, -6, -5, -4, -3, -2, 2, 3, 4, 5, 6, 7, 8];
  const a = R.pick(pool);
  const c = R.pick(pool.filter((v) => v !== a && Math.abs(a - v) > 1));
  const x = R.nz(-6, 6);
  let b = R.nz(-10, 10);
  let d = (a - c) * x + b;
  if (d === 0) {
    b = b > 0 ? b + 1 : b - 1;
    d = (a - c) * x + b;
  }
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Équations',
    q: `Résous : ${fmtLinear(a, b)} = ${fmtLinear(c, d)}. x = ?`,
    a: x,
    x: `On regroupe les x à gauche : ${fmtLeadTerm(a - c, 'x')} = ${fmt(d)} − ${sgn(b)} = ${fmt(d - b)} ; x = <b>${fmt(x)}</b>.`
  };
}

function gen_pyth_hyp(R, _arg, _ch, tier = 2) {
  const v = R.pick([
    ['E', 'F', 'G'],
    ['R', 'S', 'T'],
    ['A', 'B', 'C'],
    ['K', 'L', 'M']
  ]);
  if (tier === 1) {
    const T = R.pick([
      [3, 4],
      [6, 8],
      [5, 12],
      [9, 12],
      [8, 15]
    ]);
    const [a, b] = R.shuffle(T);
    const c = Math.round(Math.sqrt(a * a + b * b));
    return {
      t: 'num',
      tol: 0,
      u: 'cm',
      p: 1,
      tag: 'Pythagore',
      q: `Le triangle ${v.join('')} est rectangle en ${v[0]}, avec ${v[0]}${v[1]} = ${a} cm et ${v[0]}${v[2]} = ${b} cm. Calcule ${v[1]}${v[2]}.`,
      fig: { $fig: 'TRI', args: [{ v, s: [a + ' cm', b + ' cm', '?'] }] },
      a: c,
      x: `D’après le théorème de Pythagore : ${v[1]}${v[2]}² = ${a}² + ${b}² = ${a * a} + ${b * b} = ${a * a + b * b}, donc ${v[1]}${v[2]} = √${a * a + b * b} = <b>${c} cm</b>.`
    };
  }
  if (tier === 3) {
    const T = R.pick([
      [4, 7],
      [5, 8],
      [6, 10],
      [7, 11],
      [5, 9]
    ]);
    const [a, b] = R.shuffle(T);
    const c = Math.sqrt(a * a + b * b);
    const r = roundDec(c, 1);
    return {
      t: 'num',
      tol: 0.051,
      u: 'cm',
      p: 2,
      tag: 'Pythagore',
      q: `Un écran rectangulaire a pour côtés ${v[0]}${v[1]} = ${a} cm et ${v[0]}${v[2]} = ${b} cm. Calcule la longueur de sa diagonale ${v[1]}${v[2]} (arrondie au dixième).`,
      fig: { $fig: 'TRI', args: [{ v, s: [a + ' cm', b + ' cm', '?'] }] },
      a: r,
      x: `Dans le triangle ${v.join('')} rectangle en ${v[0]} : ${v[1]}${v[2]}² = ${a * a} + ${b * b} = ${a * a + b * b}, d’où ${v[1]}${v[2]} = √${a * a + b * b} ≈ <b>${fmt(r)} cm</b>.`
    };
  }
  if (tier === 4) {
    const T = R.pick([
      [3, 4],
      [6, 8],
      [5, 12],
      [8, 15]
    ]);
    const [a, b] = R.shuffle(T);
    const aMm = a * 10;
    const c = Math.round(Math.sqrt(a * a + b * b));
    return {
      t: 'num',
      tol: 0,
      u: 'cm',
      p: 2,
      tag: 'Pythagore',
      q: `Le triangle ${v.join('')} est rectangle en ${v[0]}, avec ${v[0]}${v[1]} = ${aMm} mm et ${v[0]}${v[2]} = ${b} cm. Calcule ${v[1]}${v[2]} en cm.`,
      fig: { $fig: 'TRI', args: [{ v, s: [aMm + ' mm', b + ' cm', '?'] }] },
      a: c,
      x: `On convertit d’abord : ${aMm} mm = ${a} cm. Puis ${v[1]}${v[2]}² = ${a}² + ${b}² = ${a * a + b * b}, soit ${v[1]}${v[2]} = <b>${c} cm</b>.`
    };
  }
  const T = R.pick([
    [3, 4],
    [6, 8],
    [5, 12],
    [9, 12],
    [8, 15],
    [2.5, 6],
    [4.5, 6],
    [7, 9],
    [5, 7],
    [6, 11]
  ]);
  const [a, b] = R.shuffle(T);
  const c = Math.sqrt(a * a + b * b);
  const r = roundDec(c, 1);
  const isExact = Math.abs(c - r) < 1e-9;
  return {
    t: 'num',
    tol: 0.051,
    u: 'cm',
    p: 1,
    tag: 'Pythagore',
    q: `Le triangle ${v.join('')} est rectangle en ${v[0]}, avec ${v[0]}${v[1]} = ${fmt(a)} cm et ${v[0]}${v[2]} = ${fmt(b)} cm. Calcule ${v[1]}${v[2]}${isExact ? '' : ' (arrondi au dixième)'}.`,
    fig: { $fig: 'GEOM_PLANE', args: [{ type: 'pythagore', pts: [v[1], v[0], v[2]], ab: v[0] + v[1] + ' = ' + fmt(a) + ' cm', bc: v[0] + v[2] + ' = ' + fmt(b) + ' cm', ac: v[1] + v[2] + ' = ?' }] },
    a: r,
    x: `Le triangle est rectangle en ${v[0]}, donc d’après le théorème de Pythagore : ${v[1]}${v[2]}² = ${v[0]}${v[1]}² + ${v[0]}${v[2]}² = ${fmt(roundDec(a * a, 2))} + ${fmt(roundDec(b * b, 2))} = ${fmt(roundDec(a * a + b * b, 2))}. ${v[1]}${v[2]} = √${fmt(roundDec(a * a + b * b, 2))} ${isExact ? '=' : '≈'} <b>${fmt(r)} cm</b>.`
  };
}

/* ================= 3. V5 MATHS GENERATORS (PART 2: 15..27) ================= */

function gen_pyth_side(R, _arg, _ch, tier = 2) {
  const v = R.pick([
    ['M', 'N', 'P'],
    ['A', 'I', 'M'],
    ['U', 'B', 'S']
  ]);
  if (tier === 1) {
    const T = R.pick([
      [3, 4, 5],
      [6, 8, 10],
      [5, 12, 13]
    ]);
    const [a, b, c] = T;
    return {
      t: 'num',
      tol: 0,
      u: 'cm',
      p: 1,
      tag: 'Pythagore',
      q: `Le triangle ${v.join('')} est rectangle en ${v[0]}. On sait que ${v[1]}${v[2]} = ${c} cm et ${v[0]}${v[2]} = ${b} cm. Calcule ${v[0]}${v[1]}.`,
      fig: { $fig: 'TRI', args: [{ v, s: ['?', b + ' cm', c + ' cm'] }] },
      a,
      x: `L’hypoténuse est ${v[1]}${v[2]}. ${v[0]}${v[1]}² = ${c}² − ${b}² = ${c * c} − ${b * b} = ${a * a}, donc ${v[0]}${v[1]} = <b>${a} cm</b>.`
    };
  }
  if (tier === 3) {
    const T = R.pick([
      [5, 9],
      [6, 11],
      [7, 12],
      [8, 13],
      [4, 9]
    ]);
    const [b, c] = T;
    const exact = Math.sqrt(c * c - b * b);
    const r = roundDec(exact, 1);
    return {
      t: 'num',
      tol: 0.051,
      u: 'cm',
      p: 2,
      tag: 'Pythagore',
      q: `Le triangle ${v.join('')} est rectangle en ${v[0]}. On sait que l’hypoténuse ${v[1]}${v[2]} = ${c} cm et ${v[0]}${v[2]} = ${b} cm. Calcule ${v[0]}${v[1]} (arrondi au dixième).`,
      fig: { $fig: 'TRI', args: [{ v, s: ['?', b + ' cm', c + ' cm'] }] },
      a: r,
      x: `${v[0]}${v[1]}² = ${c}² − ${b}² = ${c * c} − ${b * b} = ${c * c - b * b}, donc ${v[0]}${v[1]} = √${c * c - b * b} ≈ <b>${fmt(r)} cm</b>.`
    };
  }
  if (tier === 4) {
    const T = R.pick([
      [3, 4, 5],
      [1.5, 2, 2.5],
      [2.4, 1.8, 3],
      [4.5, 6, 7.5]
    ]);
    const [b, a, c] = T;
    return {
      t: 'num',
      tol: 1e-6,
      u: 'm',
      p: 2,
      tag: 'Pythagore',
      q: `Une échelle de longueur ${fmt(c)} m est posée contre un mur vertical (${v[0]}${v[1]}). Son pied est à ${fmt(b)} m du mur (${v[0]}${v[2]}). À quelle hauteur ${v[0]}${v[1]} touche-t-elle le mur ?`,
      fig: { $fig: 'TRI', args: [{ v, s: ['?', fmt(b) + ' m', fmt(c) + ' m'] }] },
      a,
      x: `Le mur et le sol forment un angle droit en ${v[0]}. ${v[0]}${v[1]}² = ${fmt(c)}² − ${fmt(b)}² = ${fmt(roundDec(c * c - b * b, 2))}, d’où ${v[0]}${v[1]} = <b>${fmt(a)} m</b>.`
    };
  }
  const T = R.pick([
    [3, 4, 5],
    [6, 8, 10],
    [5, 12, 13],
    [8, 15, 17],
    [7, 24, 25]
  ]);
  const k = R.pick([1, 1, 2]);
  const [a, b, c] = T.map((x) => x * k);
  return {
    t: 'num',
    tol: 0,
    u: 'cm',
    p: 1,
    tag: 'Pythagore',
    q: `Le triangle ${v.join('')} est rectangle en ${v[0]}. On sait que ${v[1]}${v[2]} = ${c} cm et ${v[0]}${v[2]} = ${b} cm. Calcule ${v[0]}${v[1]}.`,
    fig: { $fig: 'GEOM_PLANE', args: [{ type: 'pythagore', pts: [v[1], v[0], v[2]], ab: v[0] + v[1] + ' = ?', bc: v[0] + v[2] + ' = ' + b + ' cm', ac: v[1] + v[2] + ' = ' + c + ' cm' }] },
    a,
    x: `L’hypoténuse est ${v[1]}${v[2]} (côté opposé à l’angle droit). ${v[1]}${v[2]}² = ${v[0]}${v[1]}² + ${v[0]}${v[2]}², donc ${v[0]}${v[1]}² = ${c * c} − ${b * b} = ${a * a} et ${v[0]}${v[1]} = √${a * a} = <b>${a} cm</b>.`
  };
}

function gen_pyth_rec(R, _arg, _ch, tier = 2) {
  const ok = R.int(0, 1);
  if (tier === 1) {
    const T = ok
      ? R.pick([
          [3, 4, 5],
          [6, 8, 10],
          [5, 12, 13]
        ])
      : R.pick([
          [4, 5, 7],
          [5, 6, 9],
          [6, 7, 10]
        ]);
    const [a, b, c] = T;
    return {
      t: 'qcm',
      p: 1,
      tag: 'Réciproque de Pythagore',
      q: `Un triangle BUS vérifie BU = ${a} cm, US = ${b} cm et BS = ${c} cm. Est-il rectangle ?`,
      o: ['Oui, rectangle en U', 'Non, il n’est pas rectangle', 'Oui, rectangle en S', 'On ne peut pas savoir'],
      a: ok ? 0 : 1,
      x: `[BS] est le plus grand côté. BS² = ${c * c} et BU² + US² = ${a * a} + ${b * b} = ${a * a + b * b}. ${
        ok
          ? 'Égalité : d’après la <b>réciproque</b> du théorème de Pythagore, BUS est rectangle en U.'
          : `${c * c} ≠ ${a * a + b * b} : d’après la <b>contraposée</b> du théorème de Pythagore, BUS n’est pas rectangle.`
      }`
    };
  }
  if (tier === 3) {
    const T = ok
      ? R.pick([
          [2.5, 6, 6.5],
          [3.6, 4.8, 6],
          [4.5, 6, 7.5]
        ])
      : R.pick([
          [2.5, 5.5, 6.5],
          [3.5, 4.8, 6],
          [4.5, 5.5, 7.5]
        ]);
    const [a, b, c] = T;
    const c2 = roundDec(c * c, 2);
    const ab2 = roundDec(a * a + b * b, 2);
    return {
      t: 'qcm',
      p: 2,
      tag: 'Réciproque de Pythagore',
      q: `Un triangle ABC vérifie BC = ${fmt(c)} cm, AB = ${fmt(a)} cm et AC = ${fmt(b)} cm. Est-il rectangle ?`,
      o: ['Oui, rectangle en A', 'Non, il n’est pas rectangle', 'Oui, rectangle en B', 'Oui, rectangle en C'],
      a: ok ? 0 : 1,
      x: `Le plus grand côté est [BC]. BC² = ${fmt(c2)} et AB² + AC² = ${fmt(roundDec(a * a, 2))} + ${fmt(roundDec(b * b, 2))} = ${fmt(ab2)}. ${
        ok ? 'Il y a égalité : ABC est rectangle en A.' : 'Les valeurs diffèrent : ABC n’est pas rectangle.'
      }`
    };
  }
  if (tier === 4) {
    const T = ok
      ? R.pick([
          [8, 15, 17],
          [7, 24, 25],
          [9, 40, 41]
        ])
      : R.pick([
          [8, 15, 17.1],
          [7, 10, 12.2],
          [9, 12, 15.1]
        ]);
    const [a, b, c] = T;
    const c2 = roundDec(c * c, 2);
    const ab2 = roundDec(a * a + b * b, 2);
    return {
      t: 'qcm',
      p: 2,
      tag: 'Réciproque de Pythagore',
      q: `Un triangle KLM vérifie KL = ${fmt(a)} cm, LM = ${fmt(b)} cm et KM = ${fmt(c)} cm. Que peut-on affirmer avec exactitude ?`,
      o: [
        'Oui, il est rectangle en L (réciproque de Pythagore)',
        'Non, il n’est pas rectangle (contraposée de Pythagore)',
        'Oui, il est rectangle en M',
        'Oui, il est rectangle en K'
      ],
      a: ok ? 0 : 1,
      x: `KM² = ${fmt(c2)} et KL² + LM² = ${fmt(ab2)}. ${
        ok
          ? 'L’égalité est exacte : KLM est rectangle en L.'
          : `${fmt(c2)} ≠ ${fmt(ab2)} : l’égalité n’est qu’approchée, donc KLM n’est pas rectangle.`
      }`
    };
  }
  const T = ok
    ? R.pick([
        [9, 12, 15],
        [5, 12, 13],
        [8, 15, 17],
        [12, 16, 20],
        [7, 24, 25],
        [20, 21, 29]
      ])
    : R.pick([
        [6, 8, 11],
        [5, 11, 13],
        [7, 9, 12],
        [10, 14, 17],
        [9, 13, 16]
      ]);
  const [a, b, c] = T;
  return {
    t: 'qcm',
    p: 1,
    tag: 'Réciproque de Pythagore',
    q: `Un triangle BUS vérifie BU = ${a} cm, US = ${b} cm et BS = ${c} cm. Est-il rectangle ?`,
    o: ['Oui, rectangle en U', 'Non, il n’est pas rectangle', 'Oui, rectangle en S', 'On ne peut pas savoir'],
    a: ok ? 0 : 1,
    x: `[BS] est le plus grand côté. BS² = ${c * c} et BU² + US² = ${a * a} + ${b * b} = ${a * a + b * b}. ${
      ok
        ? 'Égalité : d’après la <b>réciproque</b> du théorème de Pythagore, BUS est rectangle en U.'
        : `${c * c} ≠ ${a * a + b * b} : d’après la <b>contraposée</b> du théorème de Pythagore, BUS n’est pas rectangle.`
    }`
  };
}

function gen_sqrt_enc(R, _arg, _ch, tier = 2) {
  if (tier === 4) {
    const v = R.pick([2, 3, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 17, 19]);
    const root10 = Math.floor(Math.sqrt(v) * 10);
    const lo = roundDec(root10 / 10, 1);
    const hi = roundDec((root10 + 1) / 10, 1);
    const good = `${fmt(lo)} et ${fmt(hi)}`;
    return qcmOf(
      R,
      `Entre quels dixièmes consécutifs se situe √${v} ?`,
      good,
      [
        `${fmt(roundDec(lo - 0.1, 1))} et ${fmt(lo)}`,
        `${fmt(hi)} et ${fmt(roundDec(hi + 0.1, 1))}`,
        `${fmt(roundDec(lo + 0.2, 1))} et ${fmt(roundDec(hi + 0.2, 1))}`,
        `${fmt(roundDec(lo - 0.2, 1))} et ${fmt(roundDec(lo - 0.1, 1))}`
      ],
      `${fmt(lo)}² = ${fmt(roundDec(lo * lo, 2))} &lt; ${v} &lt; ${fmt(roundDec(hi * hi, 2))} = ${fmt(hi)}², donc <b>${fmt(lo)} &lt; √${v} &lt; ${fmt(hi)}</b>.`,
      { p: 2, tag: 'Racine carrée' }
    );
  }
  const n = tier === 1 ? R.int(2, 8) : tier === 3 ? R.int(12, 24) : R.int(3, 14);
  const v = R.int(n * n + 1, (n + 1) * (n + 1) - 1);
  let d3 = Math.floor(v / 2);
  if (d3 === n || d3 === n - 1 || d3 === n + 1) {
    d3 = n + 2;
  }
  return qcmOf(
    R,
    `Entre quels entiers consécutifs se situe √${v} ?`,
    `${n} et ${n + 1}`,
    [`${n - 1} et ${n}`, `${n + 1} et ${n + 2}`, `${d3} et ${d3 + 1}`, `${n + 2} et ${n + 3}`],
    `${n}² = ${n * n} &lt; ${v} &lt; ${(n + 1) * (n + 1)} = ${n + 1}², donc <b>${n} &lt; √${v} &lt; ${n + 1}</b>.`,
    { p: tier >= 3 ? 2 : 1, tag: 'Racine carrée' }
  );
}

function gen_prop4(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const a = R.pick([2, 3, 4, 5]);
    const unitRate = R.int(2, 8);
    const pa = a * unitRate;
    const mult = R.pick([2, 3, 4]);
    const b = a * mult;
    const r = b * unitRate;
    return {
      t: 'num',
      tol: 0,
      u: '€',
      p: 1,
      tag: 'Proportionnalité',
      q: `${a} kg de pommes coûtent ${pa} €. Situation de proportionnalité : combien coûtent ${b} kg ?`,
      a: r,
      x: `Prix d’un kg : ${pa} ÷ ${a} = ${unitRate} €. Pour ${b} kg : ${b} × ${unitRate} = <b>${r} €</b>.`
    };
  }
  if (tier === 3) {
    const a = R.pick([4, 5, 8]);
    const unitPrice = R.pick([1.5, 2.5, 3.5, 4.5]);
    const pa = roundDec(a * unitPrice, 2);
    const b = R.pick([6, 10, 12, 14]);
    const pb = roundDec(b * unitPrice, 2);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'kg',
      p: 2,
      tag: 'Proportionnalité',
      q: `${a} kg de fruits coûtent ${fmt(pa)} €. Quelle masse (en kg) peut-on acheter avec ${fmt(pb)} € ?`,
      a: b,
      x: `Produit en croix : ${a} × ${fmt(pb)} ÷ ${fmt(pa)} = <b>${fmt(b)} kg</b>.`
    };
  }
  if (tier === 4) {
    const scaleDen = R.pick([25000, 50000, 100000]);
    const dCm = R.pick([4, 6, 8, 12, 15]);
    const realKm = roundDec((dCm * scaleDen) / 100000, 2);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'km',
      p: 2,
      tag: 'Proportionnalité',
      q: `Sur une carte à l’échelle 1/${fmt(scaleDen)}, deux villes sont distantes de ${dCm} cm. Quelle est la distance réelle en km ?`,
      a: realKm,
      x: `${dCm} × ${fmt(scaleDen)} = ${fmt(dCm * scaleDen)} cm = <b>${fmt(realKm)} km</b> (car 1 km = 100 000 cm).`
    };
  }
  const p = R.pick([
    [3, 'kg', R.int(2, 9) * 1.5, '€'],
    [4, 'L', R.int(3, 12), 'km'],
    [5, 'stylos', R.int(2, 6) * 1.2, '€']
  ]);
  const a = p[0];
  const pa = roundDec(p[2] * a, 2);
  const b = R.int(6, 15);
  const r = roundDec((pa / a) * b, 2);
  return {
    t: 'num',
    tol: 1e-6,
    u: p[3],
    p: 1,
    tag: 'Proportionnalité',
    q: `${a} ${p[1]} coûtent (ou correspondent à) ${fmt(pa)} ${p[3]}. Situation de proportionnalité : combien pour ${b} ${p[1]} ?`,
    a: r,
    x: `Produit en croix : ${fmt(pa)} × ${b} ÷ ${a} = <b>${fmt(r)} ${p[3]}</b>.`
  };
}

function gen_pct(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const p = R.pick([10, 20, 25, 50]);
    const v = R.int(2, 15) * 20;
    const ans = roundDec((v * p) / 100, 2);
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Pourcentages',
      q: `Calcule ${p} % de ${v}.`,
      a: ans,
      x: `${p} % de ${v} = ${v} × ${p}/100 = <b>${fmt(ans)}</b>.`
    };
  }
  if (tier === 3) {
    const p = R.pick([5, 12, 15, 20, 25, 30]);
    const v = R.int(4, 25) * 10;
    const ans = roundDec(v * (1 + p / 100), 2);
    return {
      t: 'num',
      tol: 1e-6,
      u: '€',
      p: 2,
      tag: 'Pourcentages',
      q: `Un abonnement coûte ${v} €. Son tarif augmente de ${p} %. Quel est le nouveau tarif ?`,
      a: ans,
      x: `Coefficient multiplicateur : 1 + ${p}/100 = ${fmt(1 + p / 100)}. Nouveau prix : ${v} × ${fmt(1 + p / 100)} = <b>${fmt(ans)} €</b>.`
    };
  }
  if (tier === 4) {
    const p = R.pick([10, 20, 25, 30, 50]);
    const initPrice = R.int(3, 20) * 20;
    const coef = roundDec(1 - p / 100, 2);
    const finalPrice = roundDec(initPrice * coef, 2);
    return {
      t: 'num',
      tol: 1e-6,
      u: '€',
      p: 2,
      tag: 'Pourcentages',
      q: `Après une remise de ${p} %, un article coûte ${fmt(finalPrice)} €. Quel était son prix initial avant la remise ?`,
      a: initPrice,
      x: `Le prix réduit vaut ${fmt(coef)} fois le prix initial : P<sub>initial</sub> = ${fmt(finalPrice)} ÷ ${fmt(coef)} = <b>${fmt(initPrice)} €</b>.`
    };
  }
  const k = R.int(0, 2);
  const p = R.pick([10, 15, 20, 25, 30, 40]);
  const v = R.int(4, 40) * 5;
  if (k === 0) {
    const ans = roundDec((v * p) / 100, 2);
    return {
      t: 'num',
      tol: 1e-6,
      p: 1,
      tag: 'Pourcentages',
      q: `Calcule ${p} % de ${v}.`,
      a: ans,
      x: `${p} % de ${v} = ${v} × ${p}/100 = <b>${fmt(ans)}</b>.`
    };
  }
  if (k === 1) {
    const ans = roundDec(v * (1 - p / 100), 2);
    return {
      t: 'num',
      tol: 1e-6,
      u: '€',
      p: 1,
      tag: 'Pourcentages',
      q: `Un article coûte ${v} €. Il bénéficie d’une réduction de ${p} %. Quel est son nouveau prix ?`,
      a: ans,
      x: `Réduction : ${v} × ${p}/100 = ${fmt(roundDec((v * p) / 100, 2))} €. Nouveau prix : ${v} − ${fmt(roundDec((v * p) / 100, 2))} = <b>${fmt(ans)} €</b> (ou ${v} × ${fmt(roundDec(1 - p / 100, 2))}).`
    };
  }
  const n = R.int(10, 30);
  const t = n * R.pick([2, 4, 5]);
  const ans = roundDec((n / t) * 100, 2);
  return {
    t: 'num',
    tol: 1e-6,
    u: '%',
    p: 1,
    tag: 'Pourcentages',
    q: `Sur ${t} élèves d’un collège interrogés, ${n} viennent à vélo. Quel pourcentage cela représente-t-il ?`,
    a: ans,
    x: `${n} ÷ ${t} × 100 = <b>${fmt(ans)} %</b>.`
  };
}

function gen_dur(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const h = R.int(1, 3);
    const q = R.pick([0.25, 0.5, 0.75]);
    const ans = Math.round((h + q) * 60);
    return {
      t: 'num',
      tol: 0,
      u: 'min',
      p: 1,
      tag: 'Durées',
      q: `Convertis ${fmt(h + q)} h en minutes.`,
      a: ans,
      x: `${fmt(h + q)} h = ${h} × 60 + ${Math.round(q * 60)} = <b>${ans} min</b>.`
    };
  }
  if (tier === 3) {
    const h = R.int(1, 4);
    const q = R.pick([0.05, 0.15, 0.35, 0.45, 0.65, 0.85]);
    const m = Math.round(q * 60);
    const ans = roundDec(h + q, 2);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'h',
      p: 2,
      tag: 'Durées',
      q: `Convertis ${h} h ${m} min en heures (écriture décimale).`,
      a: ans,
      x: `${m} min = ${m}/60 h = ${fmt(q)} h, donc ${h} h ${m} min = <b>${fmt(ans)} h</b>.`
    };
  }
  if (tier === 4) {
    const decH = R.pick([1.25, 1.5, 1.75, 2.25, 2.5, 2.75, 3.25]);
    const s = Math.round(decH * 3600);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'h',
      p: 2,
      tag: 'Durées',
      q: `Convertis ${s} secondes en heures (écriture décimale).`,
      a: decH,
      x: `1 h = 3 600 s, donc ${s} ÷ 3 600 = <b>${fmt(decH)} h</b>.`
    };
  }
  const k = R.int(0, 2);
  if (k === 0) {
    const h = R.int(1, 4);
    const q = R.pick([0.25, 0.5, 0.75, 0.1, 0.2, 0.4]);
    const ans = Math.round((h + q) * 60);
    return {
      t: 'num',
      tol: 0,
      u: 'min',
      p: 1,
      tag: 'Durées',
      q: `Convertis ${fmt(roundDec(h + q, 2))} h en minutes.`,
      a: ans,
      x: `${fmt(roundDec(h + q, 2))} h = ${h} h + ${fmt(q)} × 60 min = ${h} h ${Math.round(q * 60)} min = <b>${ans} min</b>. Attention : ${fmt(roundDec(h + q, 2))} h ≠ ${h} h ${Math.round(q * 100)} min !`
    };
  }
  if (k === 1) {
    const h = R.int(1, 3);
    const m = R.pick([6, 12, 15, 24, 30, 36, 45, 48]);
    const ans = roundDec(h + m / 60, 3);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'h',
      p: 1,
      tag: 'Durées',
      q: `Convertis ${h} h ${m} min en heures (écriture décimale).`,
      a: ans,
      x: `${m} min = ${m}/60 h = ${fmt(roundDec(m / 60, 3))} h, donc ${h} h ${m} min = <b>${fmt(ans)} h</b>.`
    };
  }
  const s = R.int(2, 9) * 450 + R.pick([0, 30]);
  const ans = roundDec(s / 60, 2);
  return {
    t: 'num',
    tol: 1e-6,
    u: 'min',
    p: 1,
    tag: 'Durées',
    q: `Convertis ${s} secondes en minutes (écriture décimale).`,
    a: ans,
    x: `${s} ÷ 60 = <b>${fmt(ans)} min</b>.`
  };
}

function gen_speed(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const v = R.pick([20, 40, 50, 60, 80, 90, 100]);
    const t = R.pick([2, 3, 4]);
    const d = v * t;
    const findV = R.int(0, 1) === 0;
    return findV
      ? {
          t: 'num',
          tol: 0,
          u: 'km/h',
          p: 1,
          tag: 'Vitesses',
          q: `Un véhicule parcourt ${d} km en ${t} h. Calcule sa vitesse moyenne.`,
          a: v,
          x: `v = d ÷ t = ${d} ÷ ${t} = <b>${v} km/h</b>.`
        }
      : {
          t: 'num',
          tol: 0,
          u: 'km',
          p: 1,
          tag: 'Vitesses',
          q: `Un véhicule roule à ${v} km/h pendant ${t} h. Quelle distance parcourt-il ?`,
          a: d,
          x: `d = v × t = ${v} × ${t} = <b>${d} km</b>.`
        };
  }
  if (tier === 3) {
    const vMs = R.pick([5, 10, 15, 20, 25, 30]);
    const vKmh = Math.round(vMs * 3.6);
    const toMs = R.int(0, 1) === 1;
    return toMs
      ? {
          t: 'num',
          tol: 0,
          u: 'm/s',
          p: 2,
          tag: 'Vitesses',
          q: `Convertis une vitesse de ${vKmh} km/h en m/s.`,
          a: vMs,
          x: `On divise par 3,6 : ${vKmh} ÷ 3,6 = <b>${vMs} m/s</b>.`
        }
      : {
          t: 'num',
          tol: 0,
          u: 'km/h',
          p: 2,
          tag: 'Vitesses',
          q: `Un sprinteur court à ${vMs} m/s. Quelle est sa vitesse en km/h ?`,
          a: vKmh,
          x: `On multiplie par 3,6 : ${vMs} × 3,6 = <b>${vKmh} km/h</b>.`
        };
  }
  if (tier === 4) {
    const leg = R.pick([
      [60, 1, 90, 2],
      [40, 1, 80, 1],
      [50, 2, 100, 2],
      [30, 1, 70, 1],
      [80, 1, 110, 1]
    ]);
    const [v1, t1, v2, t2] = leg;
    const d1 = v1 * t1;
    const d2 = v2 * t2;
    const vmoy = roundDec((d1 + d2) / (t1 + t2), 2);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'km/h',
      p: 2,
      tag: 'Vitesses',
      q: `Un automobiliste parcourt ${d1} km en ${t1} h, puis ${d2} km en ${t2} h. Quelle est sa vitesse moyenne sur l’ensemble du trajet ?`,
      a: vmoy,
      x: `Distance totale = ${d1} + ${d2} = ${d1 + d2} km ; durée totale = ${t1} + ${t2} = ${t1 + t2} h. Vitesse moyenne = ${d1 + d2} ÷ ${t1 + t2} = <b>${fmt(vmoy)} km/h</b>.`
    };
  }
  const k = R.int(0, 2);
  const v = R.pick([12, 15, 18, 40, 60, 72, 90, 110]);
  const t = R.pick([0.5, 0.75, 1.5, 2, 2.25, 1.2]);
  const d = roundDec(v * t, 2);
  const hPart = Math.floor(t) ? `${Math.floor(t)} h ` : '';
  const mPart = Math.round((t % 1) * 60) ? `${Math.round((t % 1) * 60)} min` : '';
  const tt = `${hPart}${mPart}`.trim();
  if (k === 0) {
    return {
      t: 'num',
      tol: 0,
      u: 'km/h',
      p: 1,
      tag: 'Vitesses',
      q: `Un véhicule parcourt ${fmt(d)} km en ${tt}. Calcule sa vitesse moyenne.`,
      a: v,
      x: `${tt} = ${fmt(t)} h. v = d ÷ t = ${fmt(d)} ÷ ${fmt(t)} = <b>${v} km/h</b>.`
    };
  }
  if (k === 1) {
    return {
      t: 'num',
      tol: 1e-6,
      u: 'km',
      p: 1,
      tag: 'Vitesses',
      q: `Un cycliste roule à ${v} km/h pendant ${tt}. Quelle distance parcourt-il ?`,
      a: d,
      x: `${tt} = ${fmt(t)} h. d = v × t = ${v} × ${fmt(t)} = <b>${fmt(d)} km</b>.`
    };
  }
  const mins = Math.round(t * 60);
  return {
    t: 'num',
    tol: 0,
    u: 'min',
    p: 1,
    tag: 'Vitesses',
    q: `Combien de minutes faut-il pour parcourir ${fmt(d)} km à ${v} km/h ?`,
    a: mins,
    x: `t = d ÷ v = ${fmt(d)} ÷ ${v} = ${fmt(t)} h = <b>${mins} min</b>.`
  };
}

function gen_stat_mean(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const target = R.int(10, 16);
    const d1 = R.int(1, 3);
    const d2 = R.int(1, 4);
    const l = R.shuffle([target - d1, target + d1, target - d2, target + d2]);
    const sum = l.reduce((a, b) => a + b, 0);
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Statistiques',
      q: `Notes d’un élève : ${l.join(' ; ')}. Calcule la moyenne.`,
      a: target,
      x: `Somme = ${sum} ; 4 notes ; moyenne = ${sum} ÷ 4 = <b>${target}</b>.`
    };
  }
  if (tier === 3) {
    const n1 = R.int(8, 16);
    const n2 = R.int(10, 18);
    const n3 = R.int(9, 17);
    const c1 = R.pick([1, 2]);
    const c2 = R.pick([2, 3]);
    const c3 = 5 - c1;
    const totCoef = c1 + c2 + c3;
    const sum = n1 * c1 + n2 * c2 + n3 * c3;
    const m = roundDec(sum / totCoef, 1);
    return {
      t: 'num',
      tol: 0.051,
      p: 2,
      tag: 'Statistiques',
      q: `Un élève a obtenu ${n1} (coeff. ${c1}), ${n2} (coeff. ${c2}) et ${n3} (coeff. ${c3}). Calcule sa moyenne pondérée (arrondie au dixième).`,
      a: m,
      x: `Somme pondérée = ${n1}×${c1} + ${n2}×${c2} + ${n3}×${c3} = ${sum}. Effectif total = ${totCoef}. Moyenne = ${sum} ÷ ${totCoef} ≈ <b>${fmt(m)}</b>.`
    };
  }
  if (tier === 4) {
    const target = R.int(12, 16);
    const l = [R.int(9, 15), R.int(10, 16), R.int(11, 17)];
    const sum3 = l.reduce((a, b) => a + b, 0);
    const missing = 4 * target - sum3;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Statistiques',
      q: `Après 3 devoirs (coefficient 1), un élève a les notes : ${l.join(' ; ')}. Quelle note doit-il obtenir au 4<sup>e</sup> devoir pour avoir exactement ${target} de moyenne ?`,
      a: missing,
      x: `Pour une moyenne de ${target} sur 4 notes, la somme totale doit valoir 4 × ${target} = ${4 * target}. Comme ${l.join(' + ')} = ${sum3}, il faut ${4 * target} − ${sum3} = <b>${missing}</b>.`
    };
  }
  const n = R.pick([5, 6, 7]);
  const l = Array.from({ length: n }, () => R.int(5, 19));
  let sum = l.reduce((a, b) => a + b, 0);
  if (isMidpointAmbiguous(sum / n, 1)) {
    l[0] = l[0] < 19 ? l[0] + 1 : l[0] - 1;
    sum = l.reduce((a, b) => a + b, 0);
  }
  const m = roundDec(sum / n, 1);
  return {
    t: 'num',
    tol: 0.051,
    p: 1,
    tag: 'Statistiques',
    q: `Notes d’un élève : ${l.join(' ; ')}. Calcule la moyenne (arrondie au dixième).`,
    a: m,
    x: `Somme = ${sum} ; ${n} notes ; moyenne = ${sum} ÷ ${n} ≈ <b>${fmt(m)}</b>.`
  };
}

function gen_stat_med(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const l = Array.from({ length: 5 }, () => R.int(2, 20));
    const s = [...l].sort((a, b) => a - b);
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Statistiques',
      q: `Série : ${l.join(' ; ')}. Quelle est la médiane ?`,
      a: s[2],
      x: `On range dans l’ordre croissant : ${s.join(' ; ')}. La médiane est la 3<sup>e</sup> valeur : <b>${s[2]}</b>.`
    };
  }
  if (tier === 3) {
    const n = R.pick([6, 8]);
    const l = Array.from({ length: n }, () => R.int(2, 30));
    const s = [...l].sort((a, b) => a - b);
    const mid1 = s[n / 2 - 1];
    const mid2 = s[n / 2];
    const med = roundDec((mid1 + mid2) / 2, 1);
    return {
      t: 'num',
      tol: 1e-6,
      p: 2,
      tag: 'Statistiques',
      q: `Série d’effectif pair (${n} valeurs) : ${l.join(' ; ')}. Quelle est la médiane ?`,
      a: med,
      x: `Ordre croissant : ${s.join(' ; ')}. Moyenne des ${n / 2}<sup>e</sup> et ${n / 2 + 1}<sup>e</sup> valeurs : (${mid1} + ${mid2}) ÷ 2 = <b>${fmt(med)}</b>.`
    };
  }
  if (tier === 4) {
    const vals = [10, 12, 15, 18];
    const effs = [R.int(2, 4), R.int(4, 6), R.int(3, 5), R.int(2, 4)];
    let N = effs.reduce((a, b) => a + b, 0);
    if (N % 2 === 0) {
      effs[1] += 1;
      N += 1;
    }
    const targetRank = (N + 1) / 2;
    let cum = 0;
    let med = vals[0];
    for (let i = 0; i < vals.length; i++) {
      cum += effs[i];
      if (cum >= targetRank) {
        med = vals[i];
        break;
      }
    }
    const desc = vals.map((v, i) => `${v} (effectif ${effs[i]})`).join(', ');
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Statistiques',
      q: `Dans une série pondérée d’effectif total N = ${N}, les valeurs sont : ${desc}. Quelle est la médiane ?`,
      a: med,
      x: `N = ${N} est impair : la médiane est la ${targetRank}<sup>e</sup> valeur par effectifs cumulés croissants, soit <b>${med}</b>.`
    };
  }
  const n = R.pick([7, 9]);
  const l = Array.from({ length: n }, () => R.int(1, 30));
  const s = [...l].sort((a, b) => a - b);
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Statistiques',
    q: `Série : ${l.join(' ; ')}. Quelle est la médiane ?`,
    a: s[(n - 1) / 2],
    x: `On range dans l’ordre croissant : ${s.join(' ; ')}. Il y a ${n} valeurs : la médiane est la ${(n + 1) / 2}<sup>e</sup>, soit <b>${s[(n - 1) / 2]}</b>.`
  };
}

function gen_stat_et(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const l = Array.from({ length: 5 }, () => R.int(1, 20));
    const ans = Math.max(...l) - Math.min(...l);
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Statistiques',
      q: `Série : ${l.join(' ; ')}. Quelle est l’étendue ?`,
      a: ans,
      x: `Étendue = ${Math.max(...l)} − ${Math.min(...l)} = <b>${ans}</b>.`
    };
  }
  if (tier === 3) {
    const minT = R.int(-12, -2);
    const maxT = R.int(6, 18);
    const mid = Array.from({ length: 5 }, () => R.int(minT + 1, maxT - 1));
    const l = R.shuffle([minT, maxT, ...mid]);
    const ans = maxT - minT;
    return {
      t: 'num',
      tol: 0,
      u: '°C',
      p: 2,
      tag: 'Statistiques',
      q: `Températures relevées (en °C) : ${l.map((v) => fmt(v)).join(' ; ')}. Quelle est l’étendue de cette série ?`,
      a: ans,
      x: `Maximum = ${maxT} °C ; minimum = ${fmt(minT)} °C. Étendue = ${maxT} − (${fmt(minT)}) = <b>${ans} °C</b>.`
    };
  }
  if (tier === 4) {
    const minVal = R.int(4, 12);
    const etendue = R.int(14, 25);
    const maxVal = minVal + etendue;
    const mid = [minVal + 3, minVal + 7, minVal + 11];
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Statistiques',
      q: `Une série rangée dans l’ordre croissant est : ${minVal} ; ${mid.join(' ; ')} ; x. Sachant que son étendue vaut ${etendue}, calcule x.`,
      a: maxVal,
      x: `Puisque la série est croissante, x est le maximum : x − ${minVal} = ${etendue}, d’où x = ${minVal} + ${etendue} = <b>${maxVal}</b>.`
    };
  }
  const l = Array.from({ length: 7 }, () => R.int(2, 40));
  const ans = Math.max(...l) - Math.min(...l);
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Statistiques',
    q: `Série : ${l.join(' ; ')}. Quelle est l’étendue ?`,
    a: ans,
    x: `Étendue = plus grande − plus petite valeur = ${Math.max(...l)} − ${Math.min(...l)} = <b>${ans}</b>.`
  };
}

function gen_proba(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const t = R.pick([6, 8, 10, 12]);
    const r = R.int(1, t - 2);
    const b = t - r;
    const [P, Q] = simplifyFrac(r, t);
    return {
      t: 'num',
      irr: 1,
      p: 1,
      tag: 'Probabilités',
      q: `Un sac contient ${r} jetons rouges et ${b} jetons bleus (total ${t}). Quelle est la probabilité de tirer un jeton rouge ? (fraction irréductible)`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `p = ${r}/${t} = <b>${fracStr(r, t)}</b>.`
    };
  }
  if (tier === 3) {
    const r = R.int(2, 7);
    const b = R.int(2, 6);
    const v = R.int(1, 5);
    const t = r + b + v;
    const fav = b + v;
    const [P, Q] = simplifyFrac(fav, t);
    return {
      t: 'num',
      irr: 1,
      p: 2,
      tag: 'Probabilités',
      q: `Une urne contient ${r} boules rouges, ${b} bleues et ${v} vertes. On tire une boule au hasard. Quelle est la probabilité qu’elle ne soit <b>pas</b> rouge ? (fraction irréductible)`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `Événement contraire : 1 − ${r}/${t} = (${b} + ${v})/${t} = ${fav}/${t} = <b>${fracStr(fav, t)}</b>.`
    };
  }
  if (tier === 4) {
    const n = R.pick([12, 15, 18, 20, 24, 30]);
    let mult3 = 0;
    for (let k = 1; k <= n; k++) {
      if (k % 3 === 0 || k % 5 === 0) mult3 += 1;
    }
    const [P, Q] = simplifyFrac(mult3, n);
    return {
      t: 'num',
      irr: 1,
      p: 2,
      tag: 'Probabilités',
      q: `On tire au hasard une carte numérotée de 1 à ${n}. Quelle est la probabilité d’obtenir un multiple de 3 ou de 5 ? (fraction irréductible)`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `Parmi les entiers de 1 à ${n}, il y a ${mult3} multiples de 3 ou de 5. Probabilité = ${mult3}/${n} = <b>${fracStr(mult3, n)}</b>.`
    };
  }
  const r = R.int(2, 7);
  const b = R.int(1, 6);
  const v = R.int(1, 5);
  const t = r + b + v;
  const c = R.pick([
    ['rouge', r],
    ['bleue', b],
    ['verte', v]
  ]);
  const [P, Q] = simplifyFrac(c[1], t);
  return {
    t: 'num',
    irr: 1,
    p: 1,
    tag: 'Probabilités',
    q: `Une urne contient ${r} boules rouges, ${b} bleues et ${v} vertes, indiscernables au toucher. On tire une boule au hasard. Quelle est la probabilité qu’elle soit ${c[0]} ? (fraction irréductible)`,
    a: Q === 1 ? P : `${P}/${Q}`,
    x: `Situation d’équiprobabilité : p = nombre de cas favorables ÷ nombre de cas possibles = ${c[1]}/${t} = <b>${fracStr(c[1], t)}</b>.`
  };
}

function gen_vol(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const L = R.int(3, 8);
    const l = R.int(2, 6);
    const h = R.int(2, 7);
    const v = L * l * h;
    return {
      t: 'num',
      tol: 0,
      u: 'cm³',
      p: 1,
      tag: 'Volumes',
      q: `Calcule le volume d’un pavé droit de dimensions ${L} cm, ${l} cm et ${h} cm.`,
      a: v,
      x: `V = L × l × h = ${L} × ${l} × ${h} = <b>${v} cm³</b>.`
    };
  }
  if (tier === 3) {
    const r = R.pick([2, 3, 4, 5, 6]);
    let h = R.int(4, 10);
    let exact = Math.PI * r * r * h;
    if (isMidpointAmbiguous(exact, 0)) {
      h += 1;
      exact = Math.PI * r * r * h;
    }
    const ans = Math.round(exact);
    return {
      t: 'num',
      tol: 0.6,
      u: 'cm³',
      p: 2,
      tag: 'Volumes',
      q: `Calcule le volume d’un cylindre de révolution de diamètre ${2 * r} cm et de hauteur ${h} cm (arrondi à l’unité).`,
      a: ans,
      x: `Rayon r = ${2 * r} ÷ 2 = ${r} cm. V = π × r² × h = π × ${r * r} × ${h} ≈ <b>${ans} cm³</b>.`
    };
  }
  if (tier === 4) {
    const a = R.pick([3, 4, 5, 6, 8]);
    const h = R.pick([6, 9, 12, 15]);
    const v = (a * a * h) / 3;
    return {
      t: 'num',
      tol: 0,
      u: 'cm',
      p: 2,
      tag: 'Volumes',
      q: `Une pyramide à base carrée de côté ${a} cm a un volume de ${v} cm³. Calcule sa hauteur h.`,
      a: h,
      x: `V = (a² × h) ÷ 3, donc h = (3 × V) ÷ a² = (3 × ${v}) ÷ ${a * a} = <b>${h} cm</b>.`
    };
  }
  const k = R.int(0, 1);
  const a = R.int(3, 9);
  let h = R.int(4, 12);
  if (k === 0) {
    const exact = (a * a * h) / 3;
    const isInt = (a * a * h) % 3 === 0;
    const ans = roundDec(exact, 1);
    return {
      t: 'num',
      u: 'cm³',
      tol: isInt ? 0 : 0.051,
      p: 1,
      tag: 'Volumes',
      q: `Calcule le volume d’une pyramide de hauteur ${h} cm dont la base est un carré de côté ${a} cm${isInt ? '' : ' (arrondi au dixième)'}.`,
      a: ans,
      x: `V = (aire de la base × hauteur) ÷ 3 = ${a * a} × ${h} ÷ 3 ${isInt ? '=' : '≈'} <b>${fmt(ans)} cm³</b>.`
    };
  }
  let v = (Math.PI * a * a * h) / 3;
  if (isMidpointAmbiguous(v, 0)) {
    h += 1;
    v = (Math.PI * a * a * h) / 3;
  }
  return {
    t: 'num',
    u: 'cm³',
    tol: 0.6,
    p: 1,
    tag: 'Volumes',
    q: `Calcule le volume d’un cône de révolution de rayon ${a} cm et de hauteur ${h} cm (arrondi à l’unité).`,
    a: Math.round(v),
    x: `V = π × r² × h ÷ 3 = π × ${a * a} × ${h} ÷ 3 ≈ <b>${Math.round(v)} cm³</b>.`
  };
}

function gen_thales(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const k = R.pick([2, 3]);
    const am = R.int(2, 6);
    const mn = R.int(3, 7);
    const bc = mn * k;
    return {
      t: 'num',
      tol: 0,
      u: 'cm',
      p: 1,
      tag: 'Thalès',
      q: `Dans le triangle ABC, M ∈ [AB] et N ∈ [AC] avec (MN) // (BC). AM = ${am} cm, AB = ${am * k} cm, MN = ${mn} cm. Calcule BC.`,
      a: bc,
      x: `D’après le théorème de Thalès : AM/AB = MN/BC, donc BC = ${mn} × ${am * k} ÷ ${am} = <b>${bc} cm</b>.`
    };
  }
  if (tier === 3) {
    const am = R.int(2, 5);
    const mb = am * R.pick([1, 2, 3]);
    const ab = am + mb;
    const k = ab / am;
    const mn = R.int(3, 8);
    const bc = mn * k;
    return {
      t: 'num',
      tol: 0,
      u: 'cm',
      p: 2,
      tag: 'Thalès',
      q: `Dans le triangle ABC, M ∈ [AB] et N ∈ [AC] avec (MN) // (BC). On donne AM = ${am} cm, MB = ${mb} cm et BC = ${bc} cm. Calcule MN.`,
      a: mn,
      x: `Attention : AB = AM + MB = ${am} + ${mb} = ${ab} cm. D’après Thalès : MN/BC = AM/AB, soit MN = ${bc} × ${am} ÷ ${ab} = <b>${mn} cm</b>.`
    };
  }
  if (tier === 4) {
    const k = R.pick([1.5, 2, 2.5, 3]);
    const oa = R.int(2, 6);
    const oc = roundDec(oa * k, 1);
    const ab = R.int(4, 10);
    const cd = roundDec(ab * k, 1);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'cm',
      p: 2,
      tag: 'Thalès',
      q: `Les droites (AC) et (BD) sont sécantes en O et (AB) // (CD) (configuration papillon). On donne OA = ${oa} cm, OC = ${fmt(oc)} cm et AB = ${ab} cm. Calcule CD.`,
      a: cd,
      x: `D’après le théorème de Thalès (configuration papillon) : OA/OC = OB/OD = AB/CD, d’où CD = ${ab} × ${fmt(oc)} ÷ ${oa} = <b>${fmt(cd)} cm</b>.`
    };
  }
  const k = R.pick([2, 3, 1.5, 2.5]);
  const am = R.int(2, 6);
  const mn = R.int(3, 7);
  const bc = roundDec(mn * k, 2);
  return {
    t: 'num',
    tol: 1e-6,
    u: 'cm',
    p: 1,
    tag: 'Thalès',
    fig: { $fig: 'THALES', args: [{ mode: 'triangle', am: 'AM = ' + am + ' cm', ab: 'AB = ' + fmt(roundDec(am * k, 2)) + ' cm', mn: 'MN = ' + mn + ' cm', bc: 'BC = ?', quiz: true }] },
    q: `Dans le triangle ABC, M ∈ [AB] et N ∈ [AC] avec (MN) // (BC). AM = ${am} cm, AB = ${fmt(roundDec(am * k, 2))} cm, MN = ${mn} cm. Calcule BC.`,
    a: bc,
    x: `D’après le théorème de Thalès : AM/AB = AN/AC = MN/BC, donc ${am}/${fmt(roundDec(am * k, 2))} = ${mn}/BC et BC = ${mn} × ${fmt(roundDec(am * k, 2))} ÷ ${am} = <b>${fmt(bc)} cm</b>.`
  };
}

/* ================= 4. SIX V5 PHYSIQUE-CHIMIE GENERATORS ================= */

function gen_ph_conv(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const k = R.int(0, 1);
    const v = R.pick([0.5, 1, 1.5, 2]);
    return k
      ? {
          t: 'num',
          tol: 0,
          u: 'mA',
          p: 1,
          tag: 'Unités',
          q: `Convertis : ${fmt(v)} A = … mA`,
          a: Math.round(v * 1000),
          x: `A → mA : × 1 000. <b>${Math.round(v * 1000)} mA</b>.`
        }
      : {
          t: 'num',
          tol: 1e-6,
          u: 'A',
          p: 1,
          tag: 'Unités',
          q: `Convertis : ${Math.round(v * 1000)} mA = … A`,
          a: v,
          x: `mA → A : ÷ 1 000. <b>${fmt(v)} A</b>.`
        };
  }
  if (tier === 3) {
    const item = R.pick([
      ['kΩ', 'Ω', 2.2, 2200, '× 1 000'],
      ['kΩ', 'Ω', 4.7, 4700, '× 1 000'],
      ['mV', 'V', 450, 0.45, '÷ 1 000'],
      ['kW', 'W', 1.8, 1800, '× 1 000']
    ]);
    return {
      t: 'num',
      tol: 1e-6,
      u: item[1],
      p: 2,
      tag: 'Unités',
      q: `Convertis : ${fmt(item[2])} ${item[0]} = … ${item[1]}`,
      a: item[3],
      x: `${item[0]} → ${item[1]} : ${item[4]}. Résultat : <b>${fmt(item[3])} ${item[1]}</b>.`
    };
  }
  if (tier === 4) {
    const iMa = R.pick([45, 120, 180, 350, 750]);
    const good = iMa <= 200 ? '200 mA' : iMa <= 500 ? '500 mA' : '2 A';
    return qcmOf(
      R,
      `On veut mesurer un courant d’environ ${iMa} mA avec un multimètre disposant des calibres 20 mA, 200 mA, 500 mA et 2 A. Quel est le calibre le mieux adapté ?`,
      good,
      ['20 mA', '200 mA', '500 mA', '2 A', '10 A'],
      `Le meilleur calibre est le plus petit calibre immédiatement supérieur à la valeur mesurée (${iMa} mA), soit <b>${good}</b>.`,
      { p: 2, tag: 'Unités' }
    );
  }
  const k = R.int(0, 1);
  const v = k ? R.pick([0.02, 0.15, 0.4, 1.2, 0.075]) : R.pick([35, 250, 1500, 62.5, 8]);
  return k
    ? {
        t: 'num',
        tol: 1e-6,
        u: 'mA',
        p: 1,
        tag: 'Unités',
        q: `Convertis : ${fmt(v)} A = … mA`,
        a: roundDec(v * 1000, 3),
        x: `A → mA : × 1 000. <b>${fmt(roundDec(v * 1000, 3))} mA</b>.`
      }
    : {
        t: 'num',
        tol: 1e-6,
        u: 'A',
        p: 1,
        tag: 'Unités',
        q: `Convertis : ${fmt(v)} mA = … A`,
        a: roundDec(v / 1000, 5),
        x: `mA → A : ÷ 1 000. <b>${fmt(roundDec(v / 1000, 5))} A</b>.`
      };
}

function gen_ph_deriv(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const a = R.int(2, 10) * 50;
    const b = R.int(2, 10) * 50;
    return {
      t: 'num',
      tol: 0,
      u: 'mA',
      p: 1,
      tag: 'Loi d’additivité',
      q: `Deux lampes sont branchées en dérivation. On mesure I<sub>1</sub> = ${a} mA et I<sub>2</sub> = ${b} mA. Calcule l’intensité principale I.`,
      a: a + b,
      x: `Loi d’additivité des intensités : I = I<sub>1</sub> + I<sub>2</sub> = ${a} + ${b} = <b>${a + b} mA</b>.`
    };
  }
  if (tier === 3) {
    const i1 = R.int(10, 35) * 10;
    const i2 = R.int(10, 35) * 10;
    const i3 = R.int(10, 35) * 10;
    const iTot = i1 + i2 + i3;
    return {
      t: 'num',
      tol: 0,
      u: 'mA',
      p: 2,
      tag: 'Loi d’additivité',
      q: `Trois dipôles sont branchés en dérivation. L’intensité principale vaut I = ${fmt(roundDec(iTot / 1000, 3))} A, avec I<sub>1</sub> = ${i1} mA et I<sub>2</sub> = ${i2} mA. Calcule I<sub>3</sub> en mA.`,
      a: i3,
      x: `On convertit : I = ${iTot} mA. Puis I<sub>3</sub> = I − I<sub>1</sub> − I<sub>2</sub> = ${iTot} − ${i1} − ${i2} = <b>${i3} mA</b>.`
    };
  }
  if (tier === 4) {
    const iBranch1 = R.int(15, 45) * 10;
    const iBranch2 = R.int(15, 45) * 10;
    const iMain = iBranch1 + iBranch2;
    return {
      t: 'num',
      tol: 0,
      u: 'mA',
      p: 2,
      tag: 'Loi d’additivité',
      q: `Dans un circuit mixte, la branche 1 contient deux lampes L<sub>1</sub> et L<sub>2</sub> en série, et la branche 2 contient un moteur M en dérivation. L’intensité principale est I = ${iMain} mA et I<sub>M</sub> = ${iBranch2} mA. Quelle est l’intensité traversant la lampe L<sub>2</sub> ?`,
      a: iBranch1,
      x: `Loi des nœuds : I<sub>branche 1</sub> = I − I<sub>M</sub> = ${iMain} − ${iBranch2} = ${iBranch1} mA. Comme L<sub>1</sub> et L<sub>2</sub> sont en série dans la branche 1, l’intensité y est la même : I<sub>L2</sub> = <b>${iBranch1} mA</b>.`
    };
  }
  const a = R.int(5, 40) * 10;
  const b = R.int(5, 40) * 10;
  return {
    t: 'num',
    tol: 0,
    u: 'mA',
    p: 1,
    tag: 'Loi d’additivité',
    q: `Deux lampes sont en dérivation. I = ${a + b} mA dans la branche principale et I<sub>1</sub> = ${a} mA. Calcule I<sub>2</sub>.`,
    a: b,
    x: `I = I<sub>1</sub> + I<sub>2</sub> donc I<sub>2</sub> = ${a + b} − ${a} = <b>${b} mA</b>.`
  };
}

function gen_ph_tension(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const u1 = R.int(2, 6);
    const u2 = R.int(2, 5);
    return {
      t: 'num',
      tol: 0,
      u: 'V',
      p: 1,
      tag: 'Tension',
      q: `Deux lampes L<sub>1</sub> (${u1} V) et L<sub>2</sub> (${u2} V) sont en série. Quelle est la tension du générateur U<sub>G</sub> ?`,
      a: u1 + u2,
      x: `En série, les tensions s’ajoutent : U<sub>G</sub> = ${u1} + ${u2} = <b>${u1 + u2} V</b>.`
    };
  }
  if (tier === 3) {
    const u1 = roundDec(R.int(15, 45) / 10, 1);
    const u2 = roundDec(R.int(15, 45) / 10, 1);
    const u3 = roundDec(R.int(15, 45) / 10, 1);
    const uG = roundDec(u1 + u2 + u3, 1);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'V',
      p: 2,
      tag: 'Tension',
      q: `Trois dipôles sont branchés en série aux bornes d’un générateur de ${fmt(uG)} V. On mesure U<sub>1</sub> = ${fmt(u1)} V et U<sub>2</sub> = ${fmt(u2)} V. Calcule U<sub>3</sub>.`,
      a: u3,
      x: `U<sub>3</sub> = U<sub>G</sub> − U<sub>1</sub> − U<sub>2</sub> = ${fmt(uG)} − ${fmt(u1)} − ${fmt(u2)} = <b>${fmt(u3)} V</b>.`
    };
  }
  if (tier === 4) {
    const u1 = roundDec(R.int(20, 50) / 10, 1);
    const u2 = roundDec(R.int(20, 50) / 10, 1);
    const uG = roundDec(u1 + u2, 1);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'V',
      p: 2,
      tag: 'Tension',
      q: `Aux bornes d’un générateur de tension U<sub>G</sub> = ${fmt(uG)} V, une première branche en dérivation comporte deux lampes L<sub>1</sub> et L<sub>2</sub> en série. Si U<sub>L1</sub> = ${fmt(u1)} V, quelle est la tension U<sub>L2</sub> ?`,
      a: u2,
      x: `La tension aux bornes de la branche vaut U<sub>G</sub> = ${fmt(uG)} V (unicité en dérivation). Dans cette branche en série, U<sub>L2</sub> = U<sub>G</sub> − U<sub>L1</sub> = ${fmt(uG)} − ${fmt(u1)} = <b>${fmt(u2)} V</b>.`
    };
  }
  const k = R.int(0, 1);
  const u1 = R.int(10, 60) / 10;
  const u2 = R.int(10, 40) / 10;
  const uSum = roundDec(u1 + u2, 1);
  return k
    ? {
        t: 'num',
        tol: 1e-6,
        u: 'V',
        p: 1,
        tag: 'Tension',
        fig: { $fig: 'S', args: [{ top: ['G:' + fmt(uSum) + ' V'], bottom: ['L1:' + fmt(u1) + ' V', 'M:U = ?'] }] },
        q: `Une lampe L1 et un moteur M sont branchés en série avec une pile de ${fmt(uSum)} V. U<sub>L1</sub> = ${fmt(u1)} V. Calcule U<sub>M</sub>.`,
        a: u2,
        x: `Loi d’additivité des tensions en série : U<sub>pile</sub> = U<sub>L1</sub> + U<sub>M</sub>, donc U<sub>M</sub> = ${fmt(uSum)} − ${fmt(u1)} = <b>${fmt(u2)} V</b>.`
      }
    : {
        t: 'num',
        tol: 1e-6,
        u: 'V',
        p: 1,
        tag: 'Tension',
        q: `Deux lampes sont branchées en dérivation aux bornes d’un générateur de ${fmt(u1)} V. Quelle est la tension aux bornes de chaque lampe ?`,
        a: u1,
        x: `Loi d’unicité des tensions en dérivation : <b>${fmt(u1)} V</b> aux bornes de chaque branche.`
      };
}

function gen_ph_ohm(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const r = R.pick([10, 20, 50, 100]);
    const i = R.pick([0.1, 0.2, 0.5, 1]);
    const u = roundDec(r * i, 2);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'V',
      p: 1,
      tag: 'Loi d’Ohm',
      q: `Une résistance R = ${r} Ω est traversée par un courant I = ${fmt(i)} A. Calcule la tension U à ses bornes.`,
      a: u,
      x: `Loi d’Ohm : U = R × I = ${r} × ${fmt(i)} = <b>${fmt(u)} V</b>.`
    };
  }
  if (tier === 3) {
    const r = R.pick([20, 50, 100, 150, 200]);
    const iMa = R.pick([20, 40, 50, 80, 100]);
    const u = roundDec((r * iMa) / 1000, 2);
    return {
      t: 'num',
      tol: 0,
      u: 'Ω',
      p: 2,
      tag: 'Loi d’Ohm',
      q: `Aux bornes d’un conducteur ohmique, la tension vaut U = ${fmt(u)} V lorsqu’il est traversé par un courant I = ${iMa} mA. Calcule sa résistance R en Ω.`,
      a: r,
      x: `Conversion : I = ${iMa} mA = ${fmt(iMa / 1000)} A. Puis R = U ÷ I = ${fmt(u)} ÷ ${fmt(iMa / 1000)} = <b>${r} Ω</b>.`
    };
  }
  if (tier === 4) {
    const uG = R.pick([6, 9, 12]);
    const uDel = 2;
    const iMa = R.pick([10, 20, 25, 40]);
    const uR = uG - uDel;
    const r = Math.round((uR * 1000) / iMa);
    return {
      t: 'num',
      tol: 0,
      u: 'Ω',
      p: 2,
      tag: 'Loi d’Ohm',
      q: `Une DEL (tension U<sub>DEL</sub> = ${uDel} V) est protégée par une résistance R branchée en série sur un générateur de ${uG} V. Pour limiter le courant à I = ${iMa} mA, quelle doit être la valeur de R (en Ω) ?`,
      a: r,
      x: `Tension aux bornes de R : U<sub>R</sub> = ${uG} − ${uDel} = ${uR} V. Avec I = ${fmt(iMa / 1000)} A, la loi d’Ohm donne R = U<sub>R</sub> ÷ I = ${uR} ÷ ${fmt(iMa / 1000)} = <b>${r} Ω</b>.`
    };
  }
  const r = R.pick([10, 22, 47, 100, 220]);
  const i = R.pick([0.02, 0.05, 0.1, 0.2]);
  const u = roundDec(r * i, 3);
  return {
    t: 'num',
    tol: 1e-6,
    u: 'V',
    p: 1,
    tag: 'Loi d’Ohm',
    fig: { $fig: 'S', args: [{ top: ['G:U = ?'], right: ['Ab:' + fmt(i) + ' A'], bottom: ['R:' + r + ' Ω'] }] },
    q: `Une résistance R = ${r} Ω est traversée par un courant I = ${fmt(i)} A. Calcule la tension U à ses bornes.`,
    a: u,
    x: `Loi d’Ohm : U = R × I = ${r} × ${fmt(i)} = <b>${fmt(u)} V</b>.`
  };
}

function gen_ph_rho(R, _arg, _ch, tier = 2) {
  if (tier === 1) {
    const mat = R.pick([
      [270, 100, 'aluminium'],
      [790, 100, 'fer'],
      [890, 100, 'cuivre']
    ]);
    const ans = roundDec(mat[0] / mat[1], 2);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'g/cm³',
      p: 1,
      tag: 'Masse volumique',
      q: `Un bloc de ${mat[2]} a une masse de ${mat[0]} g et un volume de ${mat[1]} cm³. Calcule sa masse volumique.`,
      a: ans,
      x: `ρ = m ÷ V = ${mat[0]} ÷ ${mat[1]} = <b>${fmt(ans)} g/cm³</b>.`
    };
  }
  if (tier === 3) {
    const mat = R.pick([
      ['aluminium', 2.7],
      ['fer', 7.9],
      ['cuivre', 8.9],
      ['or', 19.3],
      ['argent', 10.5]
    ]);
    const v = R.pick([10, 20, 30, 50, 80]);
    const m = roundDec(mat[1] * v, 1);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'g',
      p: 2,
      tag: 'Masse volumique',
      q: `La masse volumique du ${mat[0]} est ρ = ${fmt(mat[1])} g/cm³. Calcule la masse d’un objet en ${mat[0]} de volume V = ${v} cm³.`,
      a: m,
      x: `m = ρ × V = ${fmt(mat[1])} × ${v} = <b>${fmt(m)} g</b>.`
    };
  }
  if (tier === 4) {
    const mat = R.pick([
      ['aluminium', 2.7],
      ['fer', 7.9],
      ['cuivre', 8.9],
      ['plomb', 11.3]
    ]);
    const v1 = R.pick([40, 50, 60]);
    const dV = R.pick([10, 20, 30]);
    const v2 = v1 + dV;
    const m = roundDec(mat[1] * dV, 1);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'g/cm³',
      p: 2,
      tag: 'Masse volumique',
      q: `Un solide de masse m = ${fmt(m)} g est plongé dans une éprouvette graduée : le niveau d’eau passe de V<sub>1</sub> = ${v1} mL à V<sub>2</sub> = ${v2} mL. Calcule la masse volumique ρ du solide en g/cm³.`,
      a: mat[1],
      x: `Volume déplacé : V = ${v2} − ${v1} = ${dV} mL = ${dV} cm³. Masse volumique : ρ = ${fmt(m)} ÷ ${dV} = <b>${fmt(mat[1])} g/cm³</b>.`
    };
  }
  const m = R.pick([
    [540, 200, 'aluminium'],
    [1580, 200, 'fer'],
    [89, 10, 'cuivre'],
    [79, 100, 'éthanol'],
    [920, 1000, 'huile']
  ]);
  const ans = roundDec(m[0] / m[1], 3);
  return {
    t: 'num',
    tol: 1e-6,
    u: 'g/cm³',
    p: 1,
    tag: 'Masse volumique',
    q: `Un échantillon de ${m[2]} a une masse de ${m[0]} g pour un volume de ${m[1]} cm³ (ou mL). Calcule sa masse volumique.`,
    a: ans,
    x: `ρ = m ÷ V = ${m[0]} ÷ ${m[1]} = <b>${fmt(ans)} g/cm³</b>.`
  };
}

function gen_ph_light(R, _arg, _ch, tier = 2) {
  const k = R.int(0, 1);
  if (tier === 1) {
    if (k) {
      const t = R.pick([1, 2, 3, 5]);
      return {
        t: 'num',
        tol: 0,
        u: 'km',
        p: 1,
        tag: 'Vitesse de la lumière',
        q: `La lumière se propage à 300 000 km/s. Quelle distance parcourt-elle en ${t} s ?`,
        a: 300000 * t,
        x: `d = v × t = 300 000 × ${t} = <b>${fmt(300000 * t)} km</b>.`
      };
    }
    const t = R.pick([1, 2, 3, 4]);
    const d = 340 * t;
    return {
      t: 'num',
      tol: 0,
      u: 's',
      p: 1,
      tag: 'Vitesse du son',
      q: `L’orage est à ${d} m. Le son parcourt 340 m/s dans l’air. En combien de secondes le tonnerre nous parvient-il ?`,
      a: t,
      x: `t = d ÷ v = ${d} ÷ 340 = <b>${t} s</b>.`
    };
  }
  if (tier === 3) {
    if (k) {
      const t = R.pick([1.2, 1.5, 2.5, 4.5]);
      const d = Math.round(300000 * t);
      return {
        t: 'num',
        tol: 1e-6,
        u: 's',
        p: 2,
        tag: 'Vitesse de la lumière',
        q: `Un signal lumineux (v = 300 000 km/s) parcourt une distance de ${fmt(d)} km. Calcule la durée de propagation en secondes.`,
        a: t,
        x: `t = d ÷ v = ${fmt(d)} ÷ 300 000 = <b>${fmt(t)} s</b>.`
      };
    }
    const t = R.pick([0.4, 0.6, 0.8, 1.2, 1.5]);
    const d = Math.round(1500 * t);
    return {
      t: 'num',
      tol: 0,
      u: 'm',
      p: 2,
      tag: 'Vitesse du son',
      q: `Dans l’eau, le son se propage à 1 500 m/s. Quelle distance parcourt une onde sonore sous-marine en ${fmt(t)} s ?`,
      a: d,
      x: `d = v × t = 1 500 × ${fmt(t)} = <b>${d} m</b>.`
    };
  }
  if (tier === 4) {
    if (k) {
      const tRound = R.pick([2.4, 2.5, 2.6]);
      const d = Math.round((300000 * tRound) / 2);
      return {
        t: 'num',
        tol: 0,
        u: 'km',
        p: 2,
        tag: 'Vitesse de la lumière',
        q: `Un tir laser envoyé depuis la Terre vers un réflecteur sur la Lune effectue l’aller-retour en Δt = ${fmt(tRound)} s (v = 300 000 km/s). Calcule la distance Terre-Lune.`,
        a: d,
        x: `Attention à l’aller-retour : d = (v × Δt) ÷ 2 = (300 000 × ${fmt(tRound)}) ÷ 2 = <b>${fmt(d)} km</b>.`
      };
    }
    const tEcho = R.pick([0.8, 1.2, 1.6, 2.4, 3.0]);
    const depth = Math.round((1500 * tEcho) / 2);
    return {
      t: 'num',
      tol: 0,
      u: 'm',
      p: 2,
      tag: 'Vitesse du son',
      q: `Le sonar d’un navire émet une impulsion ultrasonore (v = 1 500 m/s dans l’eau) et reçoit l’écho réfléchi par le fond marin après Δt = ${fmt(tEcho)} s. Quelle est la profondeur sous le navire ?`,
      a: depth,
      x: `L’onde effectue un aller-retour : d = (v × Δt) ÷ 2 = (1 500 × ${fmt(tEcho)}) ÷ 2 = <b>${depth} m</b>.`
    };
  }
  if (k) {
    const t = R.pick([1.3, 8.3, 0.5, 2]);
    const ans = Math.round(300000 * t);
    return {
      t: 'num',
      tol: 0,
      u: 'km',
      p: 1,
      tag: 'Vitesse de la lumière',
      q: `La lumière (300 000 km/s) met ${fmt(t)} s pour aller d’un astre à un autre. Quelle distance parcourt-elle ?`,
      a: ans,
      x: `d = v × t = 300 000 × ${fmt(t)} = <b>${fmt(ans)} km</b>.`
    };
  }
  const d = R.pick([340, 1020, 1700, 680]);
  const ans = roundDec(d / 340, 2);
  return {
    t: 'num',
    tol: 1e-6,
    u: 's',
    p: 1,
    tag: 'Vitesse du son',
    q: `L’orage est à ${d} m. Le son se propage dans l’air à 340 m/s. Combien de temps après l’éclair entend-on le tonnerre ?`,
    a: ans,
    x: `t = d ÷ v = ${d} ÷ 340 = <b>${fmt(ans)} s</b>. La lumière, elle, arrive quasi instantanément.`
  };
}

/* ================= 5. THIRTEEN NEW 6e/5e/3e MATHS GENERATORS ================= */

function gen_dec_op(R, arg, ch, tier = 2) {
  const byCh = { m6_dec: 'm.6.dec_op', m5_prio: 'm.5.prio_op' };
  if (tier === 1) {
    if (arg === 'pow10' || (arg !== 'add' && R.int(0, 1) === 1)) {
      const A = roundDec(R.int(12, 987) / 100, 2);
      const k = R.pick([10, 100, 1000]);
      const ans = roundDec(A * k, 2);
      return {
        t: 'num',
        tol: 1e-6,
        p: 1,
        tag: 'Nombres décimaux',
        notionId: resolveNotion(ch, byCh, 'm.6.dec_pow10', 'm.6.dec_op'),
        q: `Calcule : ${fmt(A)} × ${fmt(k)}`,
        a: ans,
        x: `Multiplier par ${fmt(k)} décale la virgule vers la droite : <b>${fmt(ans)}</b>.`
      };
    }
    let A = R.int(12, 89);
    let B = R.int(11, 59);
    const sub = R.int(0, 1) === 1;
    if (sub && A <= B) [A, B] = [B + 10, A];
    const aDec = roundDec(A / 10, 1);
    const bDec = roundDec(B / 10, 1);
    const ans = roundDec((sub ? A - B : A + B) / 10, 1);
    return {
      t: 'num',
      tol: 1e-6,
      p: 1,
      tag: 'Nombres décimaux',
      notionId: resolveNotion(ch, byCh, 'm.6.dec_op', 'm.6.dec_op'),
      q: `Calcule : ${fmt(aDec)} ${sub ? '−' : '+'} ${fmt(bDec)}`,
      a: ans,
      x: `${fmt(aDec)} ${sub ? '−' : '+'} ${fmt(bDec)} = <b>${fmt(ans)}</b>.`
    };
  }
  if (tier === 3) {
    const b = R.int(2, 7);
    const cTenths = R.int(11, 35);
    const cDec = roundDec(cTenths / 10, 1);
    const sub = R.int(0, 1) === 1;
    const prodTenths = b * cTenths;
    const aTenths = sub ? prodTenths + R.int(15, 65) : R.int(15, 85);
    const aDec = roundDec(aTenths / 10, 1);
    const ans = roundDec((sub ? aTenths - prodTenths : aTenths + prodTenths) / 10, 1);
    return {
      t: 'num',
      tol: 1e-6,
      p: 2,
      tag: 'Priorités et décimaux',
      notionId: resolveNotion(ch, byCh, ch?.id === 'm5_prio' ? 'm.5.prio_op' : 'm.6.dec_op', 'm.6.dec_op'),
      q: `Calcule en respectant les priorités : ${fmt(aDec)} ${sub ? '−' : '+'} ${b} × ${fmt(cDec)}`,
      a: ans,
      x: `La multiplication est prioritaire : ${b} × ${fmt(cDec)} = ${fmt(roundDec(prodTenths / 10, 1))}. Puis ${fmt(aDec)} ${sub ? '−' : '+'} ${fmt(roundDec(prodTenths / 10, 1))} = <b>${fmt(ans)}</b>.`
    };
  }
  if (tier === 4) {
    const n1 = R.int(2, 4);
    const c1 = R.pick([125, 150, 175, 220, 240, 250]);
    const n2 = R.int(2, 3);
    const c2 = R.pick([80, 110, 130, 160, 190]);
    const totCents = n1 * c1 + n2 * c2;
    const bill = totCents < 1500 ? 20 : 50;
    const change = roundDec((bill * 100 - totCents) / 100, 2);
    return {
      t: 'num',
      tol: 1e-6,
      u: '€',
      p: 2,
      tag: 'Problème avec décimaux',
      notionId: resolveNotion(ch, byCh, 'm.6.dec_op', 'm.6.dec_op'),
      q: `Léo achète ${n1} cahiers à ${fmt(roundDec(c1 / 100, 2))} € l’unité et ${n2} stylos à ${fmt(roundDec(c2 / 100, 2))} € l’unité. Il paie avec un billet de ${bill} €. Combien lui rend-on ?`,
      a: change,
      x: `Total des achats : ${n1} × ${fmt(roundDec(c1 / 100, 2))} + ${n2} × ${fmt(roundDec(c2 / 100, 2))} = ${fmt(roundDec(totCents / 100, 2))} €. Monnaie rendue : ${bill} − ${fmt(roundDec(totCents / 100, 2))} = <b>${fmt(change)} €</b>.`
    };
  }
  const mode = arg === 'ord' ? 2 : arg === 'pow10' ? 0 : R.int(0, 2);
  if (mode === 0) {
    const A = roundDec(R.int(15, 950) / 10, 1);
    const k = R.pick([10, 100]);
    const ans = roundDec(A / k, 3);
    return {
      t: 'num',
      tol: 1e-6,
      p: 1,
      tag: 'Nombres décimaux',
      notionId: resolveNotion(ch, byCh, 'm.6.dec_pow10', 'm.6.dec_op'),
      q: `Calcule : ${fmt(A)} ÷ ${k}`,
      a: ans,
      x: `Diviser par ${k} décale la virgule vers la gauche : <b>${fmt(ans)}</b>.`
    };
  }
  if (mode === 1) {
    const A = R.int(12, 48);
    const B = R.int(12, 35);
    const ans = roundDec((A * B) / 100, 2);
    return {
      t: 'num',
      tol: 1e-6,
      p: 1,
      tag: 'Nombres décimaux',
      notionId: resolveNotion(ch, byCh, 'm.6.dec_op', 'm.6.dec_op'),
      q: `Calcule le produit : ${fmt(roundDec(A / 10, 1))} × ${fmt(roundDec(B / 10, 1))}`,
      a: ans,
      x: `${A} × ${B} = ${A * B}, puis deux chiffres après la virgule : <b>${fmt(ans)}</b>.`
    };
  }
  const p1 = R.pick([20, 30, 40, 50, 60]);
  const p2 = R.pick([10, 20, 30, 50]);
  const d1 = R.pick([-0.3, -0.2, 0.2, 0.3]);
  const d2 = R.pick([-0.2, 0.2, -0.3]);
  const prod = p1 * p2;
  const good = fmt(prod);
  return qcmOf(
    R,
    `Quel est le meilleur ordre de grandeur du produit ${fmt(roundDec(p1 + d1, 1))} × ${fmt(roundDec(p2 + d2, 1))} ?`,
    good,
    [fmt(prod / 10), fmt(prod * 10), fmt(p1 + p2), fmt(prod + p1 * 5)],
    `${fmt(roundDec(p1 + d1, 1))} ≈ ${p1} et ${fmt(roundDec(p2 + d2, 1))} ≈ ${p2}, donc l’ordre de grandeur est ${p1} × ${p2} = <b>${good}</b>.`,
    {
      p: 1,
      tag: 'Ordre de grandeur',
      notionId: resolveNotion(ch, byCh, 'm.6.dec_num', 'm.6.dec_op')
    }
  );
}

function gen_frac_cmp(R, arg, ch, tier = 2) {
  const byCh = { m6_frac: 'm.6.frac_eq', m5_frac: 'm.5.frac_cmp' };
  if (tier === 1) {
    if (arg === 'quant' || (arg !== 'eq' && R.int(0, 1) === 1)) {
      const d = R.pick([2, 3, 4, 5]);
      const a = R.int(1, d - 1);
      const m = R.int(3, 15);
      const Q = d * m;
      const ans = a * m;
      return {
        t: 'num',
        tol: 0,
        p: 1,
        tag: 'Fraction d’une quantité',
        notionId: resolveNotion(ch, byCh, 'm.6.frac_quant', 'm.5.frac_cmp'),
        q: `Calcule les ${a}/${d} de ${Q}.`,
        a: ans,
        x: `(${Q} ÷ ${d}) × ${a} = ${m} × ${a} = <b>${ans}</b>.`
      };
    }
    const b = R.pick([2, 3, 4, 5, 6]);
    const a = R.int(1, b - 1);
    const k = R.pick([2, 3, 4, 5]);
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Fractions égales',
      notionId: resolveNotion(ch, byCh, 'm.6.frac_eq', 'm.5.frac_cmp'),
      q: `Complète l’égalité de fractions : ${a}/${b} = …/${b * k}`,
      a: a * k,
      x: `On multiplie numérateur et dénominateur par ${k} : ${a} × ${k} = <b>${a * k}</b>.`
    };
  }
  if (tier === 3) {
    const D = R.pick([12, 18, 20, 24]);
    const pool = [];
    for (let n = 1; n < D; n++) {
      pool.push(n);
    }
    const picked = pickN(R, pool, 4).sort((a, b) => a - b);
    const items = picked.map((n) => `${n}/${D}`);
    return {
      t: 'order',
      p: 2,
      tag: 'Comparaison de fractions',
      notionId: resolveNotion(ch, byCh, 'm.5.frac_cmp', 'm.5.frac_cmp'),
      q: 'Range ces fractions dans l’ordre croissant (de la plus petite à la plus grande).',
      i: items,
      x: `Même dénominateur ${D} : on range selon les numérateurs croissants : <b>${items.join(' &lt; ')}</b>.`
    };
  }
  if (tier === 4) {
    const b = R.pick([3, 4, 5]);
    const d = R.pick([2, 3, 4]);
    const a = R.int(1, b - 1);
    const c = R.int(1, d - 1);
    const m = R.int(2, 6);
    const Q = b * d * m;
    const rem1 = m * (b - a) * d;
    const remFinal = m * (b - a) * (d - c);
    return {
      t: 'num',
      tol: 0,
      u: 'L',
      p: 2,
      tag: 'Fraction d’une quantité',
      notionId: resolveNotion(ch, byCh, 'm.6.frac_quant', 'm.5.frac_cmp'),
      q: `Une cuve contient ${Q} L d’eau. On utilise d’abord ${a}/${b} de son contenu, puis ${c}/${d} de ce qu’il reste. Combien de litres d’eau reste-t-il à la fin ?`,
      a: remFinal,
      x: `Après le 1<sup>er</sup> prélèvement, il reste ${b - a}/${b} de ${Q} L = ${rem1} L. On retire ensuite ${c}/${d} de ${rem1} L, il en reste ${d - c}/${d} × ${rem1} = <b>${remFinal} L</b>.`
    };
  }
  const b = R.pick([3, 4, 5, 6]);
  const k = R.pick([2, 3, 4]);
  const a = R.int(1, b - 1);
  let c = R.int(1, b * k - 1);
  if (c === a * k) c = c > 1 ? c - 1 : c + 1;
  const f1 = `${a}/${b}`;
  const f2 = `${c}/${b * k}`;
  const good = a * k < c ? `${f1} < ${f2}` : `${f1} > ${f2}`;
  return qcmOf(
    R,
    `Compare les fractions ${f1} et ${f2} :`,
    good,
    [`${f1} < ${f2}`, `${f1} > ${f2}`, `${f1} = ${f2}`, 'On ne peut pas les comparer'],
    `On met au même dénominateur ${b * k} : ${f1} = ${a * k}/${b * k}. Comme ${a * k} ${a * k < c ? '&lt;' : '&gt;'} ${c}, on a <b>${good}</b>.`,
    {
      p: 1,
      tag: 'Comparaison de fractions',
      notionId: resolveNotion(ch, byCh, 'm.5.frac_cmp', 'm.5.frac_cmp')
    }
  );
}

function gen_angle_tri(R, arg, ch, tier = 2) {
  const byCh = { m5_sym: 'm.5.sym_angles', m6_geo: 'm.6.geo_angles', m6_fig: 'm.6.fig_tri_rect', m_5e: 'm.4.rappel5e_geo' };
  const notionId = resolveNotion(ch, byCh, 'm.5.sym_angles', 'm.5.sym_angles');
  if (tier === 1) {
    if (arg === 'rect' || R.int(0, 1) === 1) {
      const ang = R.int(20, 70);
      const ans = 90 - ang;
      const v = ['A', 'B', 'C'];
      return {
        t: 'num',
        tol: 0,
        u: '°',
        p: 1,
        tag: 'Angles du triangle',
        notionId,
        fig: { $fig: 'TRI', args: [{ v, s: ['', '', ''] }] },
        q: `Le triangle ABC est rectangle en A et l’angle B̂ mesure ${ang}°. Quelle est la mesure de l’angle Ĉ ?`,
        a: ans,
        x: `Dans un triangle rectangle, les deux angles aigus sont complémentaires : 90° − ${ang}° = <b>${ans}°</b>.`
      };
    }
    const a = R.int(25, 80);
    const b = R.int(25, Math.min(80, 155 - a));
    const ans = 180 - a - b;
    return {
      t: 'num',
      tol: 0,
      u: '°',
      p: 1,
      tag: 'Angles du triangle',
      notionId,
      q: `Dans un triangle ABC, Â = ${a}° et B̂ = ${b}°. Calcule la mesure de l’angle Ĉ.`,
      a: ans,
      x: `La somme des angles d’un triangle vaut 180° : Ĉ = 180° − (${a}° + ${b}°) = <b>${ans}°</b>.`
    };
  }
  if (tier === 3) {
    if (arg === 'quad' || R.int(0, 1) === 1) {
      const a = R.int(65, 115);
      const b = R.int(65, 115);
      const c = R.int(65, 105);
      const ans = 360 - (a + b + c);
      return {
        t: 'num',
        tol: 0,
        u: '°',
        p: 2,
        tag: 'Angles',
        notionId,
        q: `Dans un quadrilatère ABCD, trois angles mesurent Â = ${a}°, B̂ = ${b}° et Ĉ = ${c}°. Calcule la mesure du quatrième angle D̂.`,
        a: ans,
        x: `La somme des angles d’un quadrilatère vaut 360° : D̂ = 360° − (${a}° + ${b}° + ${c}°) = <b>${ans}°</b>.`
      };
    }
    const alpha = R.int(32, 148);
    return {
      t: 'num',
      tol: 0,
      u: '°',
      p: 2,
      tag: 'Angles alternes-internes',
      notionId,
      q: `Deux droites parallèles (d<sub>1</sub>) et (d<sub>2</sub>) sont coupées par une sécante (Δ). L’un des angles formés sur (d<sub>1</sub>) mesure ${alpha}°. Quelle est la mesure de l’angle alterne-interne correspondant sur (d<sub>2</sub>) ?`,
      a: alpha,
      x: `Si deux droites sont parallèles, alors les angles alternes-internes ont la même mesure : <b>${alpha}°</b>.`
    };
  }
  if (tier === 4) {
    const x = R.int(20, 36);
    const k = 180 - 4 * x;
    return {
      t: 'num',
      tol: 0,
      u: '°',
      p: 2,
      tag: 'Angles et équation',
      notionId,
      q: `Dans un triangle ABC, on sait que B̂ = 2 × Â et que Ĉ = Â + ${k}°. Calcule la mesure de l’angle Â.`,
      a: x,
      x: `Â + B̂ + Ĉ = 180° donne Â + 2Â + Â + ${k}° = 180°, soit 4Â = ${180 - k}° et Â = ${180 - k} ÷ 4 = <b>${x}°</b>.`
    };
  }
  const givenVertex = R.int(0, 1) === 1;
  if (givenVertex) {
    const angA = 2 * R.int(15, 65);
    const ans = (180 - angA) / 2;
    return {
      t: 'num',
      tol: 0,
      u: '°',
      p: 1,
      tag: 'Triangle isocèle',
      notionId,
      q: `Le triangle ABC est isocèle en A avec Â = ${angA}°. Calcule la mesure de l’angle à la base B̂.`,
      a: ans,
      x: `Les angles à la base sont égaux : B̂ = Ĉ = (180° − ${angA}°) ÷ 2 = <b>${ans}°</b>.`
    };
  }
  const angB = R.int(25, 76);
  const ans = 180 - 2 * angB;
  return {
    t: 'num',
    tol: 0,
    u: '°',
    p: 1,
    tag: 'Triangle isocèle',
    notionId,
    q: `Le triangle ABC est isocèle en A et l’angle à la base B̂ mesure ${angB}°. Calcule la mesure de l’angle au sommet principal Â.`,
    a: ans,
    x: `B̂ = Ĉ = ${angB}°, donc Â = 180° − 2 × ${angB}° = <b>${ans}°</b>.`
  };
}

function gen_area_fig(R, arg, ch, tier = 2) {
  const byCh = { m6_fig: 'm.6.fig_aire', m5_stat: 'm.5.stat_aires', m_5e: 'm.4.rappel5e_aires' };
  if (tier === 1) {
    if (arg === 'perim' || R.int(0, 1) === 1) {
      const L = R.int(5, 14);
      const l = R.int(2, L - 1);
      const ans = 2 * (L + l);
      return {
        t: 'num',
        tol: 0,
        u: 'cm',
        p: 1,
        tag: 'Périmètres',
        notionId: resolveNotion(ch, byCh, 'm.6.fig_perim', 'm.6.fig_aire'),
        q: `Calcule le périmètre d’un rectangle de longueur ${L} cm et de largeur ${l} cm.`,
        a: ans,
        x: `P = 2 × (${L} + ${l}) = 2 × ${L + l} = <b>${ans} cm</b>.`
      };
    }
    const L = R.int(4, 12);
    const l = R.int(2, 9);
    const ans = L * l;
    return {
      t: 'num',
      tol: 0,
      u: 'cm²',
      p: 1,
      tag: 'Aires',
      notionId: resolveNotion(ch, byCh, 'm.6.fig_aire', 'm.6.fig_aire'),
      q: `Calcule l’aire d’un rectangle de longueur ${L} cm et de largeur ${l} cm.`,
      a: ans,
      x: `A = L × l = ${L} × ${l} = <b>${ans} cm²</b>.`
    };
  }
  if (tier === 3) {
    if (arg === 'disk' || R.int(0, 1) === 1) {
      const r = R.pick([2, 3, 4, 5, 6, 7, 8, 9]);
      const d = 2 * r;
      const ans = roundDec(Math.PI * r * r, 1);
      return {
        t: 'num',
        tol: 0.051,
        u: 'cm²',
        p: 2,
        tag: 'Aire du disque',
        notionId: resolveNotion(ch, byCh, 'm.6.fig_aire', 'm.6.fig_aire'),
        q: `Calcule l’aire d’un disque de <b>diamètre</b> ${d} cm (arrondie au dixième).`,
        a: ans,
        x: `Rayon r = ${d} ÷ 2 = ${r} cm. Aire = π × r² = π × ${r * r} ≈ <b>${fmt(ans)} cm²</b>.`
      };
    }
    const b = R.int(5, 14);
    const h = R.int(3, 9);
    const s = h + R.int(2, 4);
    const ans = b * h;
    return {
      t: 'num',
      tol: 0,
      u: 'cm²',
      p: 2,
      tag: 'Aires',
      notionId: resolveNotion(ch, byCh, 'm.5.stat_aires', 'm.6.fig_aire'),
      q: `Un parallélogramme a une base de ${b} cm, un côté oblique de ${s} cm et une hauteur relative à la base de ${h} cm. Calcule son aire.`,
      a: ans,
      x: `Aire du parallélogramme = base × hauteur = ${b} × ${h} = <b>${ans} cm²</b> (le côté oblique de ${s} cm est une donnée inutile pour l’aire).`
    };
  }
  if (tier === 4) {
    const L = 2 * R.int(3, 7);
    const H = R.int(4, 9);
    const ht = R.int(3, 8);
    const areaRect = L * H;
    const areaTri = (L * ht) / 2;
    const ans = areaRect + areaTri;
    return {
      t: 'num',
      tol: 0,
      u: 'cm²',
      p: 2,
      tag: 'Aires composées',
      notionId: resolveNotion(ch, byCh, 'm.6.fig_aire', 'm.6.fig_aire'),
      q: `La façade d’un pignon est composée d’un rectangle de base ${L} cm et de hauteur ${H} cm, surmonté d’un triangle de même base ${L} cm et de hauteur ${ht} cm. Calcule l’aire totale de cette figure.`,
      a: ans,
      x: `Aire du rectangle = ${L} × ${H} = ${areaRect} cm² ; aire du triangle = (${L} × ${ht}) ÷ 2 = ${areaTri} cm². Aire totale = ${areaRect} + ${areaTri} = <b>${ans} cm²</b>.`
    };
  }
  const b = 2 * R.int(2, 7);
  const h = R.int(3, 11);
  const ans = (b * h) / 2;
  return {
    t: 'num',
    tol: 0,
    u: 'cm²',
    p: 1,
    tag: 'Aires',
    notionId: resolveNotion(ch, byCh, 'm.6.fig_aire', 'm.6.fig_aire'),
    q: `Calcule l’aire d’un triangle de base ${b} cm et de hauteur ${h} cm.`,
    a: ans,
    x: `A = (base × hauteur) ÷ 2 = (${b} × ${h}) ÷ 2 = <b>${ans} cm²</b>.`
  };
}

function gen_arith_pgcd_prime(R, arg, ch, tier = 2) {
  const byCh = { m3_arith: 'm.3.arith_frac', m_5e: 'm.4.rappel5e_arith' };
  if (tier === 1) {
    const prime = R.pick([13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97]);
    const comps = pickN(R, [21, 27, 33, 39, 49, 51, 57, 63, 69, 77, 81, 87, 91, 93], 3);
    return qcmOf(
      R,
      'Lequel de ces nombres entiers est un <b>nombre premier</b> ?',
      String(prime),
      comps.map(String),
      `<b>${prime}</b> n’est divisible que par 1 et par lui-même.`,
      {
        p: 1,
        tag: 'Nombres premiers',
        notionId: resolveNotion(ch, byCh, 'm.3.arith_div', 'm.3.arith_div')
      }
    );
  }
  if (tier === 3) {
    const g = R.pick([6, 8, 9, 12, 14, 15, 18, 21, 24]);
    const pairs = [
      [2, 3],
      [3, 4],
      [3, 5],
      [4, 5],
      [5, 6],
      [5, 7],
      [4, 7],
      [7, 9],
      [5, 8]
    ];
    const [u, v] = R.pick(pairs);
    const num = g * u;
    const den = g * v;
    return {
      t: 'num',
      irr: 1,
      p: 2,
      tag: 'Arithmétique et fractions',
      notionId: resolveNotion(ch, byCh, 'm.3.arith_frac', 'm.3.arith_frac'),
      q: `Rends la fraction ${num}/${den} irréductible (fraction irréductible).`,
      a: `${u}/${v}`,
      x: `PGCD(${num} ; ${den}) = ${g}. En divisant numérateur et dénominateur par ${g}, on obtient <b>${u}/${v}</b>.`
    };
  }
  if (tier === 4) {
    if (arg === 'gears' || R.int(0, 1) === 1) {
      const g = R.pick([2, 3, 4, 5, 6]);
      const [u, v] = R.pick([
        [2, 3],
        [3, 4],
        [3, 5],
        [4, 5],
        [5, 6],
        [4, 7]
      ]);
      const a = g * u;
      const b = g * v;
      return {
        t: 'num',
        tol: 0,
        p: 2,
        tag: 'Engrenages et PPCM',
        notionId: resolveNotion(ch, byCh, 'm.3.arith_prob', 'm.3.arith_prob'),
        q: `Un engrenage est composé d’une petite roue de ${a} dents et d’une grande roue de ${b} dents. Au bout de combien de tours complets de la <b>petite roue</b> les deux roues reviennent-elles pour la première fois dans leur position initiale ?`,
        a: v,
        x: `PPCM(${a} ; ${b}) = ${g * u * v} dents. Nombre de tours de la petite roue : ${g * u * v} ÷ ${a} = <b>${v} tours</b>.`
      };
    }
    const g = R.pick([12, 14, 15, 16, 18, 24, 30]);
    const [u, v] = R.pick([
      [3, 4],
      [3, 5],
      [4, 5],
      [5, 7],
      [4, 7]
    ]);
    const A = g * u;
    const B = g * v;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Partage et PGCD',
      notionId: resolveNotion(ch, byCh, 'm.3.arith_prob', 'm.3.arith_prob'),
      q: `Un pâtissier dispose de ${A} macarons au chocolat et ${B} macarons à la framboise. Il veut réaliser le nombre maximal de boîtes identiques en utilisant tous les macarons. Combien de boîtes peut-il préparer ?`,
      a: g,
      x: `Le nombre maximal de boîtes est PGCD(${A} ; ${B}) = <b>${g}</b> (chaque boîte contiendra ${u} macarons au chocolat et ${v} à la framboise).`
    };
  }
  if (arg === 'decomp' || R.int(0, 1) === 1) {
    const item = R.pick([
      [36, '2² × 3²', ['2 × 3²', '4 × 9', '2³ × 3']],
      [60, '2² × 3 × 5', ['4 × 3 × 5', '2 × 3² × 5', '2³ × 5']],
      [72, '2³ × 3²', ['2² × 3³', '8 × 9', '2³ × 3']],
      [90, '2 × 3² × 5', ['2² × 3 × 5', '2 × 9 × 5', '3² × 10']],
      [120, '2³ × 3 × 5', ['2² × 3² × 5', '8 × 3 × 5', '2³ × 15']],
      [180, '2² × 3² × 5', ['2³ × 3 × 5', '4 × 9 × 5', '2² × 3 × 5²']]
    ]);
    return qcmOf(
      R,
      `Quelle est la décomposition en produit de facteurs premiers de ${item[0]} ?`,
      item[1],
      item[2],
      `${item[0]} = <b>${item[1]}</b> (tous les facteurs sont premiers).`,
      {
        p: 1,
        tag: 'Facteurs premiers',
        notionId: resolveNotion(ch, byCh, 'm.3.arith_div', 'm.3.arith_div')
      }
    );
  }
  const g = R.pick([4, 6, 8, 9, 12, 14, 15, 18]);
  const [u, v] = R.pick([
    [2, 3],
    [3, 4],
    [3, 5],
    [4, 5],
    [5, 6],
    [5, 7]
  ]);
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'PGCD',
    notionId: resolveNotion(ch, byCh, 'm.3.arith_frac', 'm.3.arith_frac'),
    q: `Quel est le plus grand diviseur commun (PGCD) de ${g * u} et ${g * v} ?`,
    a: g,
    x: `${g * u} = ${g} × ${u} et ${g * v} = ${g} × ${v} avec PGCD(${u} ; ${v}) = 1, donc PGCD = <b>${g}</b>.`
  };
}

function gen_lit_id_rem(R, arg, ch, tier = 2) {
  const byCh = { m3_lit: 'm.3.lit_id_rem' };
  const notionId = resolveNotion(ch, byCh, 'm.3.lit_id_rem', 'm.3.lit_id_rem');
  if (tier === 1) {
    const b = R.int(3, 9);
    const kind = arg === 'plus' ? 0 : arg === 'minus' ? 1 : arg === 'diff' ? 2 : R.int(0, 2);
    if (kind === 0) {
      const good = fmtQuad(1, 2 * b, b * b);
      return qcmOf(
        R,
        `Développe à l’aide d’une identité remarquable : (x + ${b})²`,
        good,
        [fmtQuad(1, 0, b * b), fmtQuad(1, b, b * b), fmtQuad(1, -2 * b, b * b), fmtQuad(1, 2 * b, 2 * b)],
        `(a + b)² = a² + 2ab + b² = <b>${good}</b>.`,
        { p: 1, tag: 'Identités remarquables', notionId }
      );
    }
    if (kind === 1) {
      const good = fmtQuad(1, -2 * b, b * b);
      return qcmOf(
        R,
        `Développe à l’aide d’une identité remarquable : (x − ${b})²`,
        good,
        [fmtQuad(1, 0, -b * b), fmtQuad(1, -2 * b, -b * b), fmtQuad(1, 2 * b, b * b), fmtQuad(1, -b, b * b)],
        `(a − b)² = a² − 2ab + b² = <b>${good}</b>.`,
        { p: 1, tag: 'Identités remarquables', notionId }
      );
    }
    const good = fmtQuad(1, 0, -b * b);
    return qcmOf(
      R,
      `Développe à l’aide d’une identité remarquable : (x + ${b})(x − ${b})`,
      good,
      [fmtQuad(1, 0, b * b), fmtQuad(1, -2 * b, -b * b), fmtQuad(1, -2 * b, b * b), fmtQuad(1, 2 * b, -b * b)],
      `(a + b)(a − b) = a² − b² = <b>${good}</b>.`,
      { p: 1, tag: 'Identités remarquables', notionId }
    );
  }
  if (tier === 3) {
    const item = R.pick([
      ['103²', '(100 + 3)² = 10 000 + 600 + 9', 10609],
      ['104²', '(100 + 4)² = 10 000 + 800 + 16', 10816],
      ['98²', '(100 − 2)² = 10 000 − 400 + 4', 9604],
      ['97²', '(100 − 3)² = 10 000 − 600 + 9', 9409],
      ['52 × 48', '(50 + 2)(50 − 2) = 50² − 2² = 2 500 − 4', 2496],
      ['103 × 97', '(100 + 3)(100 − 3) = 100² − 3² = 10 000 − 9', 9991],
      ['61 × 59', '(60 + 1)(60 − 1) = 60² − 1² = 3 600 − 1', 3599]
    ]);
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Calcul mental et identités',
      notionId,
      q: `Calcule astucieusement à l’aide d’une identité remarquable : ${item[0]}`,
      a: item[2],
      x: `${item[0]} = ${item[1]} = <b>${fmt(item[2])}</b>.`
    };
  }
  if (tier === 4) {
    const a = R.int(2, 4);
    let c = R.int(1, 3);
    if (c === a) c = a === 2 ? 3 : 2;
    const b = R.int(1, 5);
    const d = R.int(1, 5);
    const A = a * a - c * c;
    const B = 2 * (a * b - c * d);
    const C = b * b - d * d;
    const good = fmtQuad(A, B, C);
    return qcmOf(
      R,
      `Développe et réduis l’expression : E = (${fmtLinear(a, b)})² − (${fmtLinear(c, d)})²`,
      good,
      [
        fmtQuad(A, 2 * (a * b + c * d), b * b + d * d),
        fmtQuad(A, 0, C || -1),
        fmtQuad(a * a + c * c, B, C),
        fmtQuad(A, -B || 2, -C || 3)
      ],
      `(${fmtLinear(a, b)})² = ${fmtQuad(a * a, 2 * a * b, b * b)} et (${fmtLinear(c, d)})² = ${fmtQuad(c * c, 2 * c * d, d * d)}. En soustrayant terme à terme : E = <b>${good}</b>.`,
      { p: 2, tag: 'Identités remarquables', notionId }
    );
  }
  const a = R.int(2, 6);
  const b = R.int(1, 7);
  const kind = R.int(0, 2);
  if (kind === 0) {
    const good = fmtQuad(a * a, 2 * a * b, b * b);
    return qcmOf(
      R,
      `Développe et réduis : (${a}x + ${b})²`,
      good,
      [
        fmtQuad(a, 2 * a * b, b * b),
        fmtQuad(a * a, 0, b * b),
        fmtQuad(a * a, a * b, b * b),
        fmtQuad(a * a, -2 * a * b, b * b)
      ],
      `(${a}x)² + 2 × ${a}x × ${b} + ${b}² = <b>${good}</b>.`,
      { p: 1, tag: 'Identités remarquables', notionId }
    );
  }
  if (kind === 1) {
    const good = fmtQuad(a * a, -2 * a * b, b * b);
    return qcmOf(
      R,
      `Développe et réduis : (${a}x − ${b})²`,
      good,
      [
        fmtQuad(a, -2 * a * b, b * b),
        fmtQuad(a * a, -2 * a * b, -b * b),
        fmtQuad(a * a, 0, -b * b),
        fmtQuad(a * a, 2 * a * b, b * b)
      ],
      `(${a}x)² − 2 × ${a}x × ${b} + ${b}² = <b>${good}</b>.`,
      { p: 1, tag: 'Identités remarquables', notionId }
    );
  }
  const good = fmtQuad(a * a, 0, -b * b);
  return qcmOf(
    R,
    `Développe et réduis : (${a}x + ${b})(${a}x − ${b})`,
    good,
    [
      fmtQuad(a, 0, -b * b),
      fmtQuad(a * a, 0, b * b),
      fmtQuad(a * a, -2 * a * b, -b * b),
      fmtQuad(a * a, 2 * a * b, b * b)
    ],
    `(${a}x)² − ${b}² = <b>${good}</b>.`,
    { p: 1, tag: 'Identités remarquables', notionId }
  );
}

function gen_lit_fact(R, arg, ch, tier = 2) {
  const byCh = { m3_lit: 'm.3.lit_fact', m_lit: 'm.4.lit_fact' };
  if (tier === 1) {
    const k = R.int(2, 9);
    const b = R.int(1, 8);
    const expr = fmtLinear(k, k * b);
    const good = `${k}(${fmtLinear(1, b)})`;
    return qcmOf(
      R,
      `Factorise l’expression : ${expr}`,
      good,
      [`${k}(${fmtLinear(1, k * b)})`, `${b}(${fmtLinear(k, 1)})`, `${k}x(${fmtLinear(1, b)})`, `${k}(${fmtLinear(1, -b)})`],
      `Facteur commun ${k} : ${expr} = <b>${good}</b>.`,
      {
        p: 1,
        tag: 'Factorisation',
        notionId: resolveNotion(ch, byCh, 'm.3.lit_fact', 'm.3.lit_fact')
      }
    );
  }
  if (tier === 3) {
    if (arg === 'eq0' || R.int(0, 1) === 1) {
      const r1 = R.int(1, 4);
      const r2 = R.int(5, 9);
      const s1 = R.int(0, 1) === 1 ? r1 : -r1;
      const s2 = R.int(0, 1) === 1 ? r2 : -r2;
      const eqStr = `(${fmtLinear(1, -s1)})(${fmtLinear(1, -s2)}) = 0`;
      const good = `${fmt(s1)} et ${fmt(s2)}`;
      return qcmOf(
        R,
        `Quelles sont les solutions de l’équation produit nul ${eqStr} ?`,
        good,
        [
          `${fmt(-s1)} et ${fmt(-s2)}`,
          `${fmt(s1)} et ${fmt(-s2)}`,
          `${fmt(-s1)} et ${fmt(s2)}`,
          `${fmt(s1 + s2)} uniquement`
        ],
        `Un produit est nul si et seulement si l’un de ses facteurs est nul : ${fmtLinear(1, -s1)} = 0 ou ${fmtLinear(1, -s2)} = 0, soit x = <b>${good}</b>.`,
        {
          p: 2,
          tag: 'Équation produit nul',
          notionId: resolveNotion(ch, byCh, 'm.3.lit_eq_ineq', 'm.3.lit_fact')
        }
      );
    }
    const a = R.int(1, 5);
    const b = R.int(2, 4);
    const d = R.int(1, 3);
    const c = R.int(1, 5);
    const e = R.int(1, 5);
    const sumB = b + d;
    const sumC = c + e;
    const good = `(${fmtLinear(1, a)})(${fmtLinear(sumB, sumC)})`;
    return qcmOf(
      R,
      `Factorise : (${fmtLinear(1, a)})(${fmtLinear(b, c)}) + (${fmtLinear(1, a)})(${fmtLinear(d, e)})`,
      good,
      [
        `(${fmtLinear(1, a)})(${fmtLinear(b * d, c * e)})`,
        `(${fmtLinear(1, a)})²(${fmtLinear(sumB, sumC)})`,
        `(${fmtLinear(1, a)})(${fmtLinear(sumB, c - e || 1)})`,
        `(${fmtLinear(2, 2 * a)})(${fmtLinear(sumB, sumC)})`
      ],
      `On met (${fmtLinear(1, a)}) en facteur commun : (${fmtLinear(1, a)})[(${fmtLinear(b, c)}) + (${fmtLinear(d, e)})] = <b>${good}</b>.`,
      {
        p: 2,
        tag: 'Factorisation',
        notionId: resolveNotion(ch, byCh, 'm.3.lit_fact', 'm.3.lit_fact')
      }
    );
  }
  if (tier === 4) {
    const a = R.int(2, 4);
    const b = R.int(1, 5);
    let c = R.int(2, 7);
    if (c === b) c += 1;
    const k1 = b - c;
    const k2 = b + c;
    const good = `(${fmtLinear(a, k1)})(${fmtLinear(a, k2)})`;
    return qcmOf(
      R,
      `Factorise à l’aide de a² − b² : E = (${fmtLinear(a, b)})² − ${c * c}`,
      good,
      [
        `(${fmtLinear(a, b - c * c)})(${fmtLinear(a, b + c * c)})`,
        `(${fmtLinear(a, k1)})²`,
        `(${fmtLinear(a, k2)})²`,
        `(${fmtLinear(a, -k1)})(${fmtLinear(a, -k2)})`
      ],
      `${c * c} = ${c}², donc E = ((${fmtLinear(a, b)}) − ${c})((${fmtLinear(a, b)}) + ${c}) = <b>${good}</b>.`,
      {
        p: 2,
        tag: 'Factorisation avancée',
        notionId: resolveNotion(ch, byCh, 'm.3.lit_fact', 'm.3.lit_fact')
      }
    );
  }
  const a = R.int(1, 5);
  let b = R.int(2, 9);
  if (gcd(a, b) > 1) b += 1;
  const expr = fmtQuad(a * a, 0, -b * b);
  const good = `(${fmtLinear(a, -b)})(${fmtLinear(a, b)})`;
  const altDiff = a === 1 ? `(${fmtLinear(1, -b * b)})(${fmtLinear(1, 1)})` : `(${fmtLinear(a * a, -b)})(${fmtLinear(1, b)})`;
  return qcmOf(
    R,
    `Factorise l’expression : ${expr}`,
    good,
    [`(${fmtLinear(a, -b)})²`, `(${fmtLinear(a, b)})²`, altDiff, `(${fmtLinear(a, -b * b)})(${fmtLinear(a, 1)})`],
    `a² − b² = (a − b)(a + b) avec a = ${fmtLeadTerm(a, 'x')} et b = ${b} : <b>${good}</b>.`,
    {
      p: 1,
      tag: 'Factorisation',
      notionId: resolveNotion(ch, byCh, 'm.3.lit_fact', 'm.3.lit_fact')
    }
  );
}

function gen_fonct_img_ant(R, arg, ch, tier = 2) {
  const byCh = { m3_fonct: 'm.3.fonct_not', m3_brevet: 'm.3.brevet_trans' };
  const notionId = resolveNotion(ch, byCh, 'm.3.fonct_not', 'm.3.fonct_not');
  if (tier === 1) {
    const a = R.int(2, 7);
    const b = R.nz(-8, 8);
    const x = R.int(1, 6);
    const ans = a * x + b;
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Image par une fonction',
      notionId,
      q: `Soit la fonction f définie par f(x) = ${fmtLinear(a, b)}. Calcule l’image de ${x} par f.`,
      a: ans,
      x: `f(${x}) = ${a} × ${x} ${fmtNextTerm(b, '')} = <b>${fmt(ans)}</b>.`
    };
  }
  if (tier === 3) {
    if (arg === 'ant' || R.int(0, 1) === 1) {
      const a = R.pick([3, 4, 5, 6]);
      const b = R.nz(-8, 8);
      let num = R.pick([-7, -5, -2, 2, 5, 7, 11]);
      if (num % a === 0) num += 1;
      const y = num + b;
      const [P, Q] = simplifyFrac(num, a);
      return {
        t: 'num',
        irr: 1,
        p: 2,
        tag: 'Antécédent',
        notionId,
        q: `Soit f(x) = ${fmtLinear(a, b)}. Détermine l’antécédent de ${fmt(y)} par f (entier ou fraction irréductible).`,
        a: Q === 1 ? P : `${P}/${Q}`,
        x: `On résout ${fmtLinear(a, b)} = ${fmt(y)}, soit ${a}x = ${fmt(num)} et x = <b>${fracStr(num, a)}</b>.`
      };
    }
    const a = R.int(1, 3);
    const b = R.nz(-5, 5);
    const c = R.nz(-8, 8);
    const x = R.int(-5, -1);
    const ans = a * x * x + b * x + c;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Image par une fonction',
      notionId,
      q: `Soit la fonction f définie par f(x) = ${fmtQuad(a, b, c)}. Calcule f(${fmt(x)}).`,
      a: ans,
      x: `f(${fmt(x)}) = ${a} × (${fmt(x)})² ${fmtNextTerm(b, '')} × (${fmt(x)}) ${fmtNextTerm(c, '')} = ${a * x * x} ${fmtNextTerm(b * x, '')} ${fmtNextTerm(c, '')} = <b>${fmt(ans)}</b>.`
    };
  }
  if (tier === 4) {
    const k = R.int(2, 9);
    const c = R.nz(-6, 6);
    const y = k * k + c;
    const good = `−${k} et ${k}`;
    return qcmOf(
      R,
      `Soit la fonction f définie par f(x) = ${fmtQuad(1, 0, c)}. Quels sont les antécédents de ${fmt(y)} par f ?`,
      good,
      [`${k} uniquement`, `−${k * k} et ${k * k}`, 'Aucun antécédent réel', `0 et ${k}`],
      `On résout ${fmtQuad(1, 0, c)} = ${fmt(y)}, soit x² = ${k * k}, ce qui donne deux solutions : x = <b>−${k} et ${k}</b>.`,
      { p: 2, tag: 'Antécédents', notionId }
    );
  }
  if (arg === 'img' || R.int(0, 1) === 0) {
    const a = R.pick([-6, -5, -4, -3, -2, 2, 3, 4, 5, 6]);
    const b = R.nz(-9, 9);
    const x = R.int(-5, -1);
    const ans = a * x + b;
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Image par une fonction',
      notionId,
      q: `Soit f(x) = ${fmtLinear(a, b)}. Calcule l’image de ${fmt(x)} par f.`,
      a: ans,
      x: `f(${fmt(x)}) = ${fmt(a)} × (${fmt(x)}) ${fmtNextTerm(b, '')} = ${fmt(a * x)} ${fmtNextTerm(b, '')} = <b>${fmt(ans)}</b>.`
    };
  }
  const a = R.int(2, 7);
  const x0 = R.nz(-6, 8);
  const b = R.nz(-9, 9);
  const y = a * x0 + b;
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Antécédent',
    notionId,
    q: `Soit la fonction f définie par f(x) = ${fmtLinear(a, b)}. Calcule l’antécédent de ${fmt(y)} par f.`,
    a: x0,
    x: `On cherche x tel que ${fmtLinear(a, b)} = ${fmt(y)}, soit ${a}x = ${fmt(y - b)}, d’où x = <b>${fmt(x0)}</b>.`
  };
}

function gen_fonct_aff(R, arg, ch, tier = 2) {
  const byCh = { m3_fonct: 'm.3.fonct_aff', m3_brevet: 'm.3.brevet_trans' };
  if (tier === 1) {
    const x0 = R.int(2, 8);
    const a = R.pick([-6, -5, -4, -3, -2, 2, 3, 4, 5, 6, 7]);
    const y0 = a * x0;
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Fonction linéaire',
      notionId: resolveNotion(ch, byCh, 'm.3.fonct_lin', 'm.3.fonct_aff'),
      q: `Soit f une fonction linéaire telle que f(${x0}) = ${fmt(y0)}. Quel est son coefficient directeur a ?`,
      a: a,
      x: `Une fonction linéaire vérifie f(x) = ax, donc a = f(${x0}) ÷ ${x0} = ${fmt(y0)} ÷ ${x0} = <b>${fmt(a)}</b>.`
    };
  }
  if (tier === 3) {
    const a = R.pick([-5, -4, -3, -2, 2, 3, 4, 5]);
    const b = R.nz(-8, 8);
    const x1 = R.int(-3, 2);
    const x2 = x1 + R.int(2, 5);
    const y1 = a * x1 + b;
    const y2 = a * x2 + b;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Fonction affine',
      notionId: resolveNotion(ch, byCh, 'm.3.fonct_aff', 'm.3.fonct_aff'),
      q: `Soit f une fonction affine telle que f(${fmt(x1)}) = ${fmt(y1)} et f(${fmt(x2)}) = ${fmt(y2)}. Calcule son coefficient directeur a.`,
      a: a,
      x: `a = (f(${fmt(x2)}) − f(${fmt(x1)})) ÷ (${fmt(x2)} − ${sgn(x1)}) = (${fmt(y2)} − ${sgn(y1)}) ÷ ${x2 - x1} = <b>${fmt(a)}</b>.`
    };
  }
  if (tier === 4) {
    if (arg === 'eq' || R.int(0, 1) === 1) {
      const pA = R.int(8, 12);
      const pB = R.int(3, pA - 2);
      const n0 = R.int(5, 14);
      const F = (pA - pB) * n0;
      return {
        t: 'num',
        tol: 0,
        p: 2,
        tag: 'Modélisation par fonctions affines',
        notionId: resolveNotion(ch, byCh, 'm.3.fonct_aff', 'm.3.fonct_aff'),
        q: `Une piscine propose deux tarifs : Tarif A à ${pA} € l’entrée ; Tarif B avec une carte d’abonnement de ${F} € puis ${pB} € par entrée. Pour combien d’entrées les deux tarifs sont-ils égaux ?`,
        a: n0,
        x: `On résout ${pA}x = ${pB}x + ${F}, soit ${pA - pB}x = ${F}, d’où x = ${F} ÷ ${pA - pB} = <b>${n0} entrées</b>.`
      };
    }
    const a = R.pick([-4, -3, -2, 2, 3, 4]);
    const b = R.nz(-7, 7);
    const x1 = R.int(1, 3);
    const x2 = x1 + R.int(2, 4);
    const y1 = a * x1 + b;
    const y2 = a * x2 + b;
    const good = fmtLinear(a, b);
    return qcmOf(
      R,
      `Détermine l’expression de la fonction affine f vérifiant f(${x1}) = ${fmt(y1)} et f(${x2}) = ${fmt(y2)} :`,
      good,
      [fmtLinear(-a, b), fmtLinear(a, -b), fmtLinear(a, y1), fmtLinear(b, a)],
      `Coefficient directeur : a = (${fmt(y2)} − ${sgn(y1)}) ÷ (${x2} − ${x1}) = ${fmt(a)}. Puis b = ${fmt(y1)} − ${fmt(a)} × ${x1} = ${fmt(b)}, soit f(x) = <b>${good}</b>.`,
      {
        p: 2,
        tag: 'Fonction affine',
        notionId: resolveNotion(ch, byCh, 'm.3.fonct_aff', 'm.3.fonct_aff')
      }
    );
  }
  if (arg === 'pct' || R.int(0, 1) === 1) {
    const p = R.pick([5, 10, 15, 20, 25, 30, 40]);
    const hausse = R.int(0, 1) === 1;
    const coef = roundDec(hausse ? 1 + p / 100 : 1 - p / 100, 2);
    return {
      t: 'num',
      tol: 1e-6,
      p: 1,
      tag: 'Fonction linéaire et pourcentages',
      notionId: resolveNotion(ch, byCh, 'm.3.fonct_lin', 'm.3.fonct_aff'),
      q: `Une ${hausse ? 'augmentation' : 'diminution'} de ${p} % correspond à une fonction linéaire f(x) = ax. Quelle est la valeur décimale du coefficient a ?`,
      a: coef,
      x: `a = 1 ${hausse ? '+' : '−'} ${p}/100 = <b>${fmt(coef)}</b>.`
    };
  }
  const a = R.pick([-5, -4, -3, -2, 2, 3, 4, 5]);
  const b = R.nz(-8, 8);
  const x1 = R.int(2, 6);
  const y1 = a * x1 + b;
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Fonction affine',
    notionId: resolveNotion(ch, byCh, 'm.3.fonct_aff', 'm.3.fonct_aff'),
    fig: { $fig: 'GRAPH', args: [{ lines: [{ a, b, color: '#2563eb', quizLabel: 'Droite (d)' }], quiz: true }] },
    q: `Soit f une fonction affine de coefficient directeur a = ${fmt(a)} telle que f(${x1}) = ${fmt(y1)}. Calcule son ordonnée à l’origine b.`,
    a: b,
    x: `f(${x1}) = ${fmt(a)} × ${x1} + b = ${fmt(y1)}, donc b = ${fmt(y1)} − ${sgn(a * x1)} = <b>${fmt(b)}</b>.`
  };
}

function gen_trigo_calc(R, arg, ch, tier = 2) {
  const isCosOnly = ch?.id === 'm4_cosinus' || arg === 'cos';
  const v = R.pick([
    ['A', 'B', 'C'],
    ['R', 'S', 'T'],
    ['E', 'F', 'G'],
    ['M', 'N', 'P']
  ]);

  if (tier === 1) {
    const fn = isCosOnly ? 'cos' : R.pick(['cos', 'sin', 'tan']);
    const segV0V1 = `${v[0]}${v[1]}`;
    const segV0V2 = `${v[0]}${v[2]}`;
    const segV1V2 = `${v[1]}${v[2]}`;
    const good =
      fn === 'cos'
        ? `${segV0V2}/${segV1V2}`
        : fn === 'sin'
          ? `${segV0V1}/${segV1V2}`
          : `${segV0V1}/${segV0V2}`;
    return qcmOf(
      R,
      `Dans le triangle ${v.join('')} rectangle en ${v[0]}, quelle est l’expression de <b>${fn}(${v[2]}̂)</b> ?`,
      good,
      [
        `${segV0V2}/${segV1V2}`,
        `${segV0V1}/${segV1V2}`,
        `${segV0V1}/${segV0V2}`,
        `${segV0V2}/${segV0V1}`,
        `${segV1V2}/${segV0V2}`
      ],
      `En ${v[2]}̂ : côté adjacent = [${segV0V2}], côté opposé = [${segV0V1}], hypoténuse = [${segV1V2}]. Donc ${fn}(${v[2]}̂) = <b>${good}</b>.`,
      {
        p: 1,
        tag: isCosOnly ? 'Cosinus' : 'Trigonométrie',
        notionId: isCosOnly ? 'm.4.cos_def' : 'm.3.trigo_rap',
        fig: { $fig: 'TRI', args: [{ v, s: [segV0V1, segV0V2, segV1V2] }] }
      }
    );
  }

  if (tier === 3) {
    if (arg === 'angle' || R.int(0, 1) === 1) {
      let adj = R.int(4, 10);
      let hyp = adj + R.int(3, 8);
      let deg = (Math.acos(adj / hyp) * 180) / Math.PI;
      if (isMidpointAmbiguous(deg, 0)) {
        hyp += 1;
        deg = (Math.acos(adj / hyp) * 180) / Math.PI;
      }
      const ans = Math.round(deg);
      return {
        t: 'num',
        tol: 0.51,
        u: '°',
        p: 2,
        tag: 'Calculer un angle',
        notionId: isCosOnly ? 'm.4.cos_angle' : 'm.3.trigo_angle',
        fig: { $fig: 'TRI', args: [{ v, s: ['', adj + ' cm', hyp + ' cm'] }] },
        q: `Le triangle ${v.join('')} est rectangle en ${v[0]} avec ${v[0]}${v[2]} = ${adj} cm et ${v[1]}${v[2]} = ${hyp} cm. Calcule la mesure de l’angle ${v[2]}̂ (arrondie au degré près).`,
        a: ans,
        x: `cos(${v[2]}̂) = ${v[0]}${v[2]}/${v[1]}${v[2]} = ${adj}/${hyp}, donc ${v[2]}̂ = arccos(${adj}/${hyp}) ≈ <b>${ans}°</b>.`
      };
    }
    const adj = R.int(5, 14);
    let deg = R.int(25, 62);
    let exact = adj / Math.cos((deg * Math.PI) / 180);
    if (isMidpointAmbiguous(exact, 1)) {
      deg += 1;
      exact = adj / Math.cos((deg * Math.PI) / 180);
    }
    const ans = roundDec(exact, 1);
    return {
      t: 'num',
      tol: 0.051,
      u: 'cm',
      p: 2,
      tag: 'Calculer une longueur',
      notionId: isCosOnly ? 'm.4.cos_long' : 'm.3.trigo_long',
      fig: { $fig: 'TRI', args: [{ v, s: ['', adj + ' cm', '?'] }] },
      q: `Dans le triangle ${v.join('')} rectangle en ${v[0]}, on donne ${v[0]}${v[2]} = ${adj} cm et ${v[2]}̂ = ${deg}°. Calcule l’hypoténuse ${v[1]}${v[2]} (arrondie au dixième).`,
      a: ans,
      x: `cos(${deg}°) = ${adj}/${v[1]}${v[2]}, donc ${v[1]}${v[2]} = ${adj} ÷ cos(${deg}°) ≈ <b>${fmt(ans)} cm</b>.`
    };
  }

  if (tier === 4) {
    if (isCosOnly) {
      const hypM = R.int(4, 10);
      let deg = R.int(55, 74);
      let exact = hypM * Math.cos((deg * Math.PI) / 180);
      if (isMidpointAmbiguous(exact, 1)) {
        deg += 1;
        exact = hypM * Math.cos((deg * Math.PI) / 180);
      }
      const ans = roundDec(exact, 1);
      return {
        t: 'num',
        tol: 0.051,
        u: 'm',
        p: 2,
        tag: 'Cosinus',
        notionId: 'm.4.cos_long',
        fig: { $fig: 'TRI', args: [{ v, s: ['', '?', hypM + ' m'] }] },
        q: `Une échelle de ${hypM} m fait un angle de ${deg}° avec le sol horizontal. À quelle distance du pied du mur se trouve le pied de l’échelle (arrondie au dixième de mètre) ?`,
        a: ans,
        x: `d = ${hypM} × cos(${deg}°) ≈ <b>${fmt(ans)} m</b>.`
      };
    }
    const d = R.int(10, 25);
    let deg = R.int(24, 52);
    let exact = 1.6 + d * Math.tan((deg * Math.PI) / 180);
    if (isMidpointAmbiguous(exact, 1)) {
      deg += 1;
      exact = 1.6 + d * Math.tan((deg * Math.PI) / 180);
    }
    const ans = roundDec(exact, 1);
    return {
      t: 'num',
      tol: 0.051,
      u: 'm',
      p: 2,
      tag: 'Trigonométrie appliquée',
      notionId: 'm.3.trigo_long',
      fig: { $fig: 'TRI', args: [{ v, s: ['?', d + ' m', ''] }] },
      q: `Un observateur dont les yeux sont à 1,6 m du sol se tient à ${d} m d’un arbre vertical. Il vise le sommet de l’arbre sous un angle d’élévation de ${deg}°. Calcule la hauteur totale de l’arbre (arrondie au dixième de mètre).`,
      a: ans,
      x: `Hauteur au-dessus des yeux : ${d} × tan(${deg}°) ≈ ${fmt(roundDec(exact - 1.6, 2))} m. Hauteur totale : 1,6 + ${fmt(roundDec(exact - 1.6, 2))} ≈ <b>${fmt(ans)} m</b>.`
    };
  }

  const fn = isCosOnly ? 'cos' : R.pick(['cos', 'sin', 'tan']);
  const given = R.int(6, 16);
  let deg = R.int(24, 64);
  const calc = (g, d) =>
    fn === 'cos'
      ? g * Math.cos((d * Math.PI) / 180)
      : fn === 'sin'
        ? g * Math.sin((d * Math.PI) / 180)
        : g * Math.tan((d * Math.PI) / 180);
  let exact = calc(given, deg);
  if (isMidpointAmbiguous(exact, 1)) {
    deg += 1;
    exact = calc(given, deg);
  }
  const ans = roundDec(exact, 1);
  const targetSeg = fn === 'cos' ? `${v[0]}${v[2]}` : `${v[0]}${v[1]}`;
  const givenSeg = fn === 'tan' ? `${v[0]}${v[2]}` : `${v[1]}${v[2]}`;
  const sArr =
    fn === 'cos'
      ? ['', '?', given + ' cm']
      : fn === 'sin'
        ? ['?', '', given + ' cm']
        : ['?', given + ' cm', ''];
  return {
    t: 'num',
    tol: 0.051,
    u: 'cm',
    p: 1,
    tag: isCosOnly ? 'Calculer une longueur' : 'Trigonométrie',
    notionId: isCosOnly ? 'm.4.cos_long' : 'm.3.trigo_long',
    fig: { $fig: 'GEOM_PLANE', args: [{ type: 'trigo', pts: [v[2], v[0], v[1]], angle: deg + '°', ab: sArr[1] || 'Adjacent', bc: sArr[0] || 'Opposé', ac: sArr[2] || 'Hypoténuse' }] },
    q: `Dans le triangle ${v.join('')} rectangle en ${v[0]}, on donne ${givenSeg} = ${given} cm et ${v[2]}̂ = ${deg}°. Calcule ${targetSeg} (arrondi au dixième).`,
    a: ans,
    x: `${fn}(${deg}°) = ${targetSeg}/${givenSeg}, donc ${targetSeg} = ${given} × ${fn}(${deg}°) ≈ <b>${fmt(ans)} cm</b>.`
  };
}

function gen_proba_2step(R, arg, ch, tier = 2) {
  const byCh = { m3_stat: 'm.3.proba_2step', m3_brevet: 'm.3.brevet_trans' };
  const notionId = resolveNotion(ch, byCh, 'm.3.proba_2step', 'm.3.proba_2step');
  if (tier === 1) {
    const n1 = R.pick([2, 3, 4]);
    const n2 = R.pick([3, 4, 5, 6]);
    const tot = n1 * n2;
    return {
      t: 'num',
      irr: 1,
      p: 1,
      tag: 'Probabilités à deux épreuves',
      notionId,
      q: `On fait tourner une roue équilibrée à ${n1} secteurs numérotés de 1 à ${n1}, puis une seconde roue à ${n2} secteurs numérotés de 1 à ${n2}. Quelle est la probabilité d’obtenir 1 sur la première roue et 1 sur la seconde ? (fraction irréductible)`,
      a: `1/${tot}`,
      x: `Il y a ${n1} × ${n2} = ${tot} issues équiprobables et 1 seule issue favorable : p = <b>1/${tot}</b>.`
    };
  }
  if (tier === 3) {
    if (arg === 'dice' || R.int(0, 1) === 1) {
      const targetSum = R.pick([5, 6, 7, 8, 9]);
      let fav = 0;
      for (let d1 = 1; d1 <= 6; d1++) {
        for (let d2 = 1; d2 <= 6; d2++) {
          if (d1 + d2 === targetSum) fav += 1;
        }
      }
      const [P, Q] = simplifyFrac(fav, 36);
      return {
        t: 'num',
        irr: 1,
        p: 2,
        tag: 'Probabilités à deux épreuves',
        notionId,
        q: `On lance deux dés équilibrés à 6 faces et on additionne les deux numéros obtenus. Quelle est la probabilité d’obtenir une somme égale à ${targetSum} ? (fraction irréductible)`,
        a: Q === 1 ? P : `${P}/${Q}`,
        x: `Sur 6 × 6 = 36 couples équiprobables, ${fav} couples donnent une somme égale à ${targetSum}. Probabilité = ${fav}/36 = <b>${fracStr(fav, 36)}</b>.`
      };
    }
    const r = R.int(2, 5);
    const b = R.int(2, 5);
    const T = r + b;
    const num = r * (r - 1);
    const den = T * (T - 1);
    const [P, Q] = simplifyFrac(num, den);
    return {
      t: 'num',
      irr: 1,
      p: 2,
      tag: 'Tirages sans remise',
      notionId,
      q: `Une urne contient ${r} boules rouges et ${b} boules bleues. On tire successivement 2 boules <b>sans remise</b>. Quelle est la probabilité d’obtenir deux boules rouges ? (fraction irréductible)`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `1<sup>er</sup> tirage : ${r}/${T} ; 2<sup>e</sup> tirage (sans remise) : ${r - 1}/${T - 1}. Produit = ${num}/${den} = <b>${fracStr(num, den)}</b>.`
    };
  }
  if (tier === 4) {
    const r = R.int(2, 5);
    const b = R.int(2, 5);
    const T = r + b;
    const num = 2 * r * b;
    const den = T * (T - 1);
    const [P, Q] = simplifyFrac(num, den);
    return {
      t: 'num',
      irr: 1,
      p: 2,
      tag: 'Arbre de probabilités',
      notionId,
      q: `Une urne contient ${r} boules rouges et ${b} boules bleues. On tire successivement 2 boules <b>sans remise</b>. Quelle est la probabilité d’obtenir deux boules de <b>couleurs différentes</b> ? (fraction irréductible)`,
      a: Q === 1 ? P : `${P}/${Q}`,
      x: `Deux chemins favorables (Rouge puis Bleue, ou Bleue puis Rouge) : (${r}×${b} + ${b}×${r}) / (${T}×${T - 1}) = ${num}/${den} = <b>${fracStr(num, den)}</b>.`
    };
  }
  const r = R.int(2, 5);
  const b = R.int(2, 5);
  const T = r + b;
  const num = r * r;
  const den = T * T;
  const [P, Q] = simplifyFrac(num, den);
  return {
    t: 'num',
    irr: 1,
    p: 1,
    tag: 'Tirages avec remise',
    notionId,
    q: `Une urne contient ${r} boules rouges et ${b} boules bleues. On tire deux fois de suite une boule <b>avec remise</b>. Quelle est la probabilité d’obtenir deux fois une boule rouge ? (fraction irréductible)`,
    a: Q === 1 ? P : `${P}/${Q}`,
    x: `À chaque tirage, p(Rouge) = ${r}/${T}. Sur deux tirages indépendants : (${r}/${T})² = ${num}/${den} = <b>${fracStr(num, den)}</b>.`
  };
}

function gen_vol_sphere_scale(R, arg, ch, tier = 2) {
  const byCh = { m3_esp: 'm.3.esp_sphere', m_geo: 'm.4.geo_agrand' };
  if (tier === 1) {
    if (arg === 'sphere' || (ch?.id === 'm3_esp' && R.int(0, 1) === 1)) {
      const r = R.pick([2, 3, 4, 5, 6, 7, 8, 9]);
      const exact = 4 * Math.PI * r * r;
      const ans = Math.round(exact);
      return {
        t: 'num',
        tol: 0.51,
        u: 'cm²',
        p: 1,
        tag: 'Sphère et boule',
        notionId: resolveNotion(ch, byCh, 'm.3.esp_sphere', 'm.3.esp_sphere'),
        q: `Calcule l’aire d’une sphère de rayon ${r} cm (arrondie à l’unité).`,
        a: ans,
        x: `A = 4 × π × r² = 4 × π × ${r * r} ≈ <b>${ans} cm²</b>.`
      };
    }
    const k = R.pick([2, 3, 4, 5]);
    const A = R.int(6, 25);
    const ans = A * k * k;
    return {
      t: 'num',
      tol: 0,
      u: 'cm²',
      p: 1,
      tag: 'Agrandissement-réduction',
      notionId: resolveNotion(ch, byCh, 'm.3.esp_scale', 'm.3.esp_sphere'),
      q: `Une figure d’aire ${A} cm² subit un agrandissement de rapport k = ${k}. Quelle est l’aire de la figure agrandie ?`,
      a: ans,
      x: `Dans un agrandissement de rapport k, les aires sont multipliées par k² : ${A} × ${k}² = ${A} × ${k * k} = <b>${ans} cm²</b>.`
    };
  }
  if (tier === 3) {
    if (arg === 'scale' || R.int(0, 1) === 1) {
      const d = R.pick([2, 3]);
      const m = R.int(2, 12);
      const V = m * d * d * d;
      return {
        t: 'num',
        tol: 0,
        u: 'cm³',
        p: 2,
        tag: 'Agrandissement-réduction',
        notionId: resolveNotion(ch, byCh, 'm.3.esp_scale', 'm.3.esp_sphere'),
        q: `Un solide de volume ${V} cm³ subit une réduction de rapport k = 1/${d}. Quel est le volume du solide réduit ?`,
        a: m,
        x: `Les volumes sont multipliés par k³ = (1/${d})³ = 1/${d * d * d} : V’ = ${V} ÷ ${d * d * d} = <b>${m} cm³</b>.`
      };
    }
    const r = R.pick([3, 4, 5, 6, 8]);
    const exact = (4 / 3) * Math.PI * r * r * r;
    const ans = roundDec(exact, 1);
    return {
      t: 'num',
      tol: 0.051,
      u: 'cm³',
      p: 2,
      tag: 'Sphère et boule',
      notionId: resolveNotion(ch, byCh, 'm.3.esp_sphere', 'm.3.esp_sphere'),
      q: `Calcule le volume d’une boule de <b>diamètre</b> ${2 * r} cm (arrondi au dixième).`,
      a: ans,
      x: `Rayon r = ${2 * r} ÷ 2 = ${r} cm. V = (4/3) × π × r³ = (4/3) × π × ${r * r * r} ≈ <b>${fmt(ans)} cm³</b>.`
    };
  }
  if (tier === 4) {
    const d = R.pick([2, 3]);
    const m = R.int(3, 15);
    const V = m * d * d * d;
    return {
      t: 'num',
      tol: 0,
      u: 'cm³',
      p: 2,
      tag: 'Agrandissement-réduction',
      notionId: resolveNotion(ch, byCh, 'm.3.esp_scale', 'm.3.esp_sphere'),
      q: `Une réduction multiplie les <b>aires</b> d’un solide par 1/${d * d}. Sachant que le volume initial du solide est de ${V} cm³, quel est son volume après réduction ?`,
      a: m,
      x: `Si k² = 1/${d * d}, alors le rapport de réduction est k = 1/${d}. Le volume est donc multiplié par k³ = 1/${d * d * d} : ${V} ÷ ${d * d * d} = <b>${m} cm³</b>.`
    };
  }
  if (arg === 'scale' || R.int(0, 1) === 1) {
    const k = R.pick([2, 3, 4]);
    const V = R.int(5, 25);
    const ans = V * k * k * k;
    return {
      t: 'num',
      tol: 0,
      u: 'cm³',
      p: 1,
      tag: 'Agrandissement-réduction',
      notionId: resolveNotion(ch, byCh, 'm.3.esp_scale', 'm.3.esp_sphere'),
      q: `Un solide de volume ${V} cm³ subit un agrandissement de rapport k = ${k}. Quel est le volume du solide agrandi ?`,
      a: ans,
      x: `Les volumes sont multipliés par k³ = ${k}³ = ${k * k * k} : ${V} × ${k * k * k} = <b>${ans} cm³</b>.`
    };
  }
  const r = R.pick([3, 4, 5, 6, 7, 8, 9]);
  const exact = (4 / 3) * Math.PI * r * r * r;
  const ans = Math.round(exact);
  return {
    t: 'num',
    tol: 0.51,
    u: 'cm³',
    p: 1,
    tag: 'Sphère et boule',
    notionId: resolveNotion(ch, byCh, 'm.3.esp_sphere', 'm.3.esp_sphere'),
    q: `Calcule le volume d’une boule de rayon ${r} cm (arrondi à l’unité).`,
    a: ans,
    x: `V = (4/3) × π × r³ = (4/3) × π × ${r * r * r} ≈ <b>${ans} cm³</b>.`
  };
}

function gen_scratch_trace(R, arg, ch, tier = 2) {
  const byCh = {
    m4_algo: 'm.4.algo_trace',
    m3_brevet: 'm.3.brevet_algo',
    t6_algo: 't.6.algo_seq',
    t5_algo: 't.5.algo_cond',
    t_prog: 't.4.prog_var_bcl',
    t3_algo: 't.3.algo_brevet'
  };
  const notionId = resolveNotion(ch, byCh, null, 'm.4.algo_trace');

  if (tier === 1) {
    const x0 = R.int(2, 10);
    const a = R.int(1, 6);
    const m = R.int(2, 4);
    const b = R.nz(-5, 8);
    let x = x0;
    const step1 = (x = x + a);
    const step2 = (x = x * m);
    const step3 = (x = x + b);
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Algorithmique & Scratch',
      notionId,
      q: `On exécute ce script Scratch :<br><code>mettre [x] à ${x0}</code><br><code>ajouter ${a} à [x]</code><br><code>mettre [x] à ([x] * ${m})</code><br><code>ajouter ${fmt(b)} à [x]</code><br>Quelle est la valeur finale de la variable <b>x</b> ?`,
      a: step3,
      x: `Trace pas à pas : x = ${x0} → ${step1} → ${step2} → <b>${fmt(step3)}</b>.`
    };
  }

  if (tier === 3) {
    if (arg === 'cond' || R.int(0, 1) === 1) {
      const x0 = R.int(3, 14);
      const s = 8;
      const a = R.int(2, 5);
      const b = R.int(3, 7);
      const c = R.int(1, 5);
      let x = x0;
      const branchTaken = x > s;
      x = branchTaken ? x * 2 - a : x + b;
      const mid = x;
      x = x + c;
      return {
        t: 'num',
        tol: 0,
        p: 2,
        tag: 'Algorithmique & Scratch',
        notionId,
        q: `On exécute le script :<br><code>mettre [x] à ${x0}</code><br><code>si (x &gt; ${s}) alors : mettre [x] à (2 * x − ${a}) sinon : mettre [x] à (x + ${b})</code><br><code>ajouter ${c} à [x]</code><br>Quelle est la valeur finale de <b>x</b> ?`,
        a: x,
        x: `Au départ x = ${x0} ${branchTaken ? `&gt; ${s} (branche ALORS)` : `≤ ${s} (branche SINON)`}, donc x devient ${mid}, puis ${mid} + ${c} = <b>${x}</b>.`
      };
    }
    const N = R.int(3, 4);
    const x0 = R.int(1, 4);
    const d = R.int(2, 3);
    let x = x0;
    let S = 0;
    const steps = [];
    for (let i = 1; i <= N; i++) {
      S += x;
      x += d;
      steps.push(`tour ${i} : S=${S}, x=${x}`);
    }
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Algorithmique & Scratch',
      notionId,
      q: `On exécute le script :<br><code>mettre [x] à ${x0}</code> ; <code>mettre [S] à 0</code><br><code>répéter ${N} fois : [ajouter x à S ; ajouter ${d} à x]</code><br>Quelle est la valeur finale de <b>S</b> ?`,
      a: S,
      x: `Exécution de la boucle (${steps.join(' ; ')}) → S = <b>${S}</b>.`
    };
  }

  if (tier === 4) {
    if (arg === 'geom' || R.int(0, 1) === 1) {
      const n = R.pick([3, 4, 5, 6, 8]);
      const L = R.pick([30, 40, 50, 60, 80]);
      const askAngle = R.int(0, 1) === 1;
      const angle = 360 / n;
      const perim = n * L;
      return askAngle
        ? {
            t: 'num',
            tol: 0,
            u: '°',
            p: 2,
            tag: 'Tracé Scratch',
            notionId,
            q: `Pour tracer un polygone régulier fermé à ${n} côtés avec le stylo Scratch, on utilise :<br><code>répéter ${n} fois : [avancer de ${L} pas ; tourner de α degrés]</code>.<br>Quelle doit être la valeur de l’angle extérieur <b>α</b> ?`,
            a: angle,
            x: `Pour fermer un polygone régulier à ${n} côtés, le lutin tourne au total de 360° : α = 360° ÷ ${n} = <b>${angle}°</b>.`
          }
        : {
            t: 'num',
            tol: 0,
            u: 'pas',
            p: 2,
            tag: 'Tracé Scratch',
            notionId,
            q: `Un script Scratch exécute : <code>répéter ${n} fois : [avancer de ${L} pas ; tourner de ${angle} degrés]</code>. Quel est le périmètre (en pas) de la figure tracée ?`,
            a: perim,
            x: `Le lutin trace ${n} segments de ${L} pas : périmètre = ${n} × ${L} = <b>${perim} pas</b>.`
          };
    }
    const x0 = R.int(-3, 12);
    const a = R.int(2, 7);
    const m = R.int(2, 5);
    const b = R.nz(-8, 8);
    const y = (x0 + a) * m + b;
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Programme de calcul Scratch',
      notionId,
      q: `Un programme Scratch demande un nombre <b>x</b>, calcule <code>(x + ${a}) * ${m} ${b < 0 ? '− ' + Math.abs(b) : '+ ' + b}</code> et affiche le résultat <b>${fmt(y)}</b>. Quel nombre <b>x</b> avait été saisi au départ ?`,
      a: x0,
      x: `On remonte les opérations : (${fmt(y)} ${fmtNextTerm(-b, '')}) ÷ ${m} − ${a} = ${fmt((y - b) / m)} − ${a} = <b>${fmt(x0)}</b>.`
    };
  }

  const N = R.int(3, 5);
  const s0 = R.int(1, 8);
  const k = R.int(2, 6);
  let s = s0;
  const trace = [s];
  for (let i = 0; i < N; i++) {
    s += k;
    trace.push(s);
  }
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Algorithmique & Scratch',
    notionId,
    q: `On exécute ce script Scratch :<br><code>mettre [s] à ${s0}</code><br><code>répéter ${N} fois : [ajouter ${k} à [s]]</code><br>Quelle est la valeur finale de <b>s</b> ?`,
    a: s,
    x: `Trace de la boucle : ${trace.join(' → ')}. Soit ${s0} + ${N} × ${k} = <b>${s}</b>.`
  };
}

/* ================= 6. FOUR NEW 3e PHYSIQUE-CHIMIE GENERATORS ================= */

function gen_ph_poids(R, arg, ch, tier = 2) {
  const byCh = { p3_meca: 'p.3.meca_poids', p3_univ: 'p.3.univ_brevet' };
  const notionId = resolveNotion(ch, byCh, 'p.3.meca_poids', 'p.3.meca_poids');
  if (tier === 1) {
    const m = R.pick([5, 10, 15, 20, 25, 40, 50, 60, 80]);
    const P = roundDec(m * 9.8, 1);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'N',
      p: 1,
      tag: 'Poids et masse',
      notionId,
      q: `Un objet a une masse m = ${m} kg sur Terre (intensité de la pesanteur g<sub>Terre</sub> = 9,8 N/kg). Calcule son poids P.`,
      a: P,
      x: `P = m × g = ${m} × 9,8 = <b>${fmt(P)} N</b>.`
    };
  }
  if (tier === 3) {
    const astre = R.pick([
      ['la Terre', 9.8],
      ['la Lune', 1.6],
      ['Mars', 3.7]
    ]);
    const m = R.pick([12, 15, 25, 40, 60, 75, 80]);
    const P = roundDec(m * astre[1], 1);
    return {
      t: 'num',
      tol: 1e-4,
      u: 'kg',
      p: 2,
      tag: 'Poids et masse',
      notionId,
      q: `Sur ${astre[0]} (g = ${fmt(astre[1])} N/kg), le poids d’un équipement est P = ${fmt(P)} N. Calcule sa masse m en kg.`,
      a: m,
      x: `m = P ÷ g = ${fmt(P)} ÷ ${fmt(astre[1])} = <b>${m} kg</b>.`
    };
  }
  if (tier === 4) {
    const m = R.pick([60, 70, 80, 90, 100, 120]);
    const pTerre = roundDec(m * 9.8, 1);
    if (arg === 'mass' || R.int(0, 1) === 1) {
      return {
        t: 'num',
        tol: 0,
        u: 'kg',
        p: 2,
        tag: 'Invariance de la masse',
        notionId,
        q: `Sur Terre (g<sub>Terre</sub> = 9,8 N/kg), un spationaute équipé a un poids P<sub>Terre</sub> = ${fmt(pTerre)} N. Quelle est sa <b>masse</b> lorsqu’il se trouve sur la Lune (g<sub>Lune</sub> = 1,6 N/kg) ?`,
        a: m,
        x: `Sur Terre : m = P<sub>Terre</sub> ÷ g<sub>Terre</sub> = ${fmt(pTerre)} ÷ 9,8 = ${m} kg. La masse est invariante quel que soit l’astre : m = <b>${m} kg</b>.`
      };
    }
    const pLune = roundDec(m * 1.6, 1);
    return {
      t: 'num',
      tol: 0.051,
      u: 'N',
      p: 2,
      tag: 'Poids et masse',
      notionId,
      q: `Sur Terre (g<sub>Terre</sub> = 9,8 N/kg), un rover a un poids P<sub>Terre</sub> = ${fmt(pTerre)} N. Quel sera son poids P<sub>Lune</sub> sur la Lune (g<sub>Lune</sub> = 1,6 N/kg) ?`,
      a: pLune,
      x: `On calcule d’abord la masse (invariante) : m = ${fmt(pTerre)} ÷ 9,8 = ${m} kg. Puis P<sub>Lune</sub> = ${m} × 1,6 = <b>${fmt(pLune)} N</b>.`
    };
  }
  const mG = R.pick([200, 250, 400, 500, 750, 1200, 1500, 2500]);
  const astre = R.pick([
    ['la Terre', 9.8],
    ['la Lune', 1.6],
    ['Mars', 3.7]
  ]);
  const mKg = roundDec(mG / 1000, 3);
  const P = roundDec(mKg * astre[1], 3);
  return {
    t: 'num',
    tol: 1e-4,
    u: 'N',
    p: 1,
    tag: 'Poids et masse',
    notionId,
    fig: { $fig: 'FORCES_DOI', args: [{ mode: 'forces', p: 'P = ?', r: 'R', quiz: true }] },
    q: `Un objet de masse m = ${mG} g se trouve sur ${astre[0]} (g = ${fmt(astre[1])} N/kg). Calcule son poids P en newtons (N).`,
    a: P,
    x: `On convertit la masse en kilogrammes : m = ${mG} g = ${fmt(mKg)} kg. Puis P = m × g = ${fmt(mKg)} × ${fmt(astre[1])} = <b>${fmt(P)} N</b>.`
  };
}

function gen_ph_ec(R, arg, ch, tier = 2) {
  const byCh = { p3_ener: 'p.3.ener_cinet', p3_univ: 'p.3.univ_brevet' };
  const notionId = resolveNotion(ch, byCh, 'p.3.ener_cinet', 'p.3.ener_cinet');
  if (tier === 1) {
    const m = R.pick([2, 4, 10, 20, 50, 60, 80, 100, 1000]);
    const v = R.pick([2, 3, 4, 5, 6, 8, 10, 12, 15, 20]);
    const ec = 0.5 * m * v * v;
    return {
      t: 'num',
      tol: 0,
      u: 'J',
      p: 1,
      tag: 'Énergie cinétique',
      notionId,
      q: `Un mobile de masse m = ${m} kg se déplace à la vitesse v = ${v} m/s. Calcule son énergie cinétique E<sub>c</sub> en joules (J).`,
      a: ec,
      x: `E<sub>c</sub> = ½ × m × v² = 0,5 × ${m} × ${v}² = <b>${fmt(ec)} J</b>.`
    };
  }
  if (tier === 3) {
    const e1 = R.pick([40, 50, 80, 100, 120, 150, 200]);
    const v1 = R.pick([30, 40, 50]);
    const k = R.pick([2, 3]);
    const e2 = e1 * k * k;
    return {
      t: 'num',
      tol: 0,
      u: 'kJ',
      p: 2,
      tag: 'Énergie cinétique et sécurité routière',
      notionId,
      q: `À la vitesse de ${v1} km/h, une voiture possède une énergie cinétique de ${e1} kJ. Si sa vitesse est multipliée par ${k} (${v1 * k} km/h), quelle devient son énergie cinétique ?`,
      a: e2,
      x: `L’énergie cinétique est proportionnelle au carré de la vitesse : lorsque la vitesse est multipliée par ${k}, E<sub>c</sub> est multipliée par ${k}² = ${k * k}, soit ${e1} × ${k * k} = <b>${e2} kJ</b>.`
    };
  }
  if (tier === 4) {
    if (arg === 'stop' || R.int(0, 1) === 1) {
      const vMs = R.pick([10, 15, 20, 25, 30]);
      const vKmh = Math.round(vMs * 3.6);
      const tR = R.pick([1, 2]);
      const dR = vMs * tR;
      const dF = R.pick([15, 25, 40, 60, 85]);
      const dA = dR + dF;
      return {
        t: 'num',
        tol: 0,
        u: 'm',
        p: 2,
        tag: 'Distance d’arrêt',
        notionId,
        q: `Un véhicule roule à ${vKmh} km/h. Le temps de réaction du conducteur est t<sub>R</sub> = ${tR} s et la distance de freinage vaut D<sub>F</sub> = ${dF} m. Calcule la distance totale d’arrêt D<sub>A</sub> en mètres.`,
        a: dA,
        x: `Conversion : ${vKmh} km/h = ${vKmh} ÷ 3,6 = ${vMs} m/s. Distance de réaction : D<sub>R</sub> = ${vMs} × ${tR} = ${dR} m. Distance d’arrêt : D<sub>A</sub> = ${dR} + ${dF} = <b>${dA} m</b>.`
      };
    }
    const m = R.pick([60, 80, 100, 1000, 1200]);
    const v = R.pick([5, 10, 12, 15, 20, 25]);
    const ec = 0.5 * m * v * v;
    return {
      t: 'num',
      tol: 0,
      u: 'm/s',
      p: 2,
      tag: 'Énergie cinétique',
      notionId,
      q: `Un mobile de masse m = ${m} kg possède une énergie cinétique E<sub>c</sub> = ${fmt(ec)} J. Calcule sa vitesse v en m/s.`,
      a: v,
      x: `E<sub>c</sub> = ½ m v² ⇒ v² = (2 × E<sub>c</sub>) ÷ m = (2 × ${fmt(ec)}) ÷ ${m} = ${v * v}, d’où v = √${v * v} = <b>${v} m/s</b>.`
    };
  }
  const vMs = R.pick([10, 15, 20, 25, 30]);
  const vKmh = Math.round(vMs * 3.6);
  const m = R.pick([800, 1000, 1200, 1400, 1600]);
  const ecKj = (0.5 * m * vMs * vMs) / 1000;
  return {
    t: 'num',
    tol: 0,
    u: 'kJ',
    p: 1,
    tag: 'Énergie cinétique',
    notionId,
    q: `Une voiture de masse m = ${m} kg roule à la vitesse de ${vKmh} km/h. Calcule son énergie cinétique E<sub>c</sub> en kilojoules (kJ).`,
    a: ecKj,
    x: `On convertit la vitesse : v = ${vKmh} ÷ 3,6 = ${vMs} m/s. Puis E<sub>c</sub> = 0,5 × ${m} × ${vMs}² = ${fmt(ecKj * 1000)} J = <b>${fmt(ecKj)} kJ</b>.`
  };
}

function gen_ph_puiss(R, arg, ch, tier = 2) {
  const byCh = { p3_elec: 'p.3.elec_puiss', p3_univ: 'p.3.univ_brevet' };
  if (tier === 1) {
    const U = R.pick([6, 12, 24, 230]);
    const I = R.pick([0.5, 1, 2, 3, 4, 5, 10]);
    const P = roundDec(U * I, 1);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'W',
      p: 1,
      tag: 'Puissance électrique',
      notionId: resolveNotion(ch, byCh, 'p.3.elec_puiss', 'p.3.elec_puiss'),
      q: `Un appareil électrique alimenté sous une tension U = ${U} V est traversé par un courant d’intensité I = ${fmt(I)} A. Calcule sa puissance électrique P.`,
      a: P,
      x: `P = U × I = ${U} × ${fmt(I)} = <b>${fmt(P)} W</b>.`
    };
  }
  if (tier === 3) {
    if (arg === 'kwh' || R.int(0, 1) === 1) {
      const pW = R.pick([1000, 1500, 2000, 2500, 3000]);
      const tMin = R.pick([15, 30, 45, 90]);
      const eKwh = roundDec((pW / 1000) * (tMin / 60), 3);
      return {
        t: 'num',
        tol: 1e-6,
        u: 'kWh',
        p: 2,
        tag: 'Énergie électrique',
        notionId: resolveNotion(ch, byCh, 'p.3.elec_ener', 'p.3.elec_puiss'),
        q: `Un radiateur de puissance P = ${pW} W fonctionne pendant ${tMin} minutes. Calcule l’énergie électrique E consommée en kilowattheures (kWh).`,
        a: eKwh,
        x: `P = ${pW} W = ${fmt(pW / 1000)} kW et t = ${tMin}/60 h = ${fmt(tMin / 60)} h. E = P × t = <b>${fmt(eKwh)} kWh</b>.`
      };
    }
    const P = R.pick([100, 200, 500, 800, 1200, 2000]);
    const tMin = R.pick([2, 5, 10, 15]);
    const eKj = (P * tMin * 60) / 1000;
    return {
      t: 'num',
      tol: 0,
      u: 'kJ',
      p: 2,
      tag: 'Énergie électrique',
      notionId: resolveNotion(ch, byCh, 'p.3.elec_ener', 'p.3.elec_puiss'),
      q: `Une bouilloire de puissance P = ${P} W fonctionne pendant ${tMin} min. Calcule l’énergie électrique consommée en kilojoules (kJ).`,
      a: eKj,
      x: `Durée en secondes : t = ${tMin} × 60 = ${tMin * 60} s. E = P × t = ${P} × ${tMin * 60} = ${fmt(eKj * 1000)} J = <b>${fmt(eKj)} kJ</b>.`
    };
  }
  if (tier === 4) {
    const iMax = R.pick([10, 16, 20]);
    const pMax = 230 * iMax;
    const p1 = R.pick([1200, 1500, 2000, 2200]);
    const p2 = R.pick([800, 1000, 1800, 2100]);
    const pTot = p1 + p2;
    const iTot = roundDec(pTot / 230, 1);
    const trips = pTot > pMax;
    const good = trips
      ? `Oui, car P_totale = ${pTot} W > P_max = ${pMax} W (I ≈ ${fmt(iTot)} A > ${iMax} A)`
      : `Non, car P_totale = ${pTot} W ≤ P_max = ${pMax} W (I ≈ ${fmt(iTot)} A ≤ ${iMax} A)`;
    return qcmOf(
      R,
      `Sur une ligne 230 V protégée par un disjoncteur de ${iMax} A, on branche simultanément deux appareils de puissances ${p1} W et ${p2} W. Le disjoncteur coupe-t-il le circuit ?`,
      good,
      [
        `Oui, car P_totale = ${pTot} W > P_max = ${pMax} W (I ≈ ${fmt(iTot)} A > ${iMax} A)`,
        `Non, car P_totale = ${pTot} W ≤ P_max = ${pMax} W (I ≈ ${fmt(iTot)} A ≤ ${iMax} A)`,
        `Oui, dès que deux appareils fonctionnent en même temps sur 230 V`,
        `Non, car la tension reste fixe à 230 V quelle que soit la puissance`
      ],
      `Puissance maximale supportée : P<sub>max</sub> = 230 × ${iMax} = ${pMax} W. Ici P<sub>totale</sub> = ${p1} + ${p2} = ${pTot} W : <b>${good}</b>.`,
      {
        p: 2,
        tag: 'Sécurité électrique',
        notionId: resolveNotion(ch, byCh, 'p.3.elec_puiss', 'p.3.elec_puiss')
      }
    );
  }
  if (arg === 'ener' || R.int(0, 1) === 1) {
    const pKw = R.pick([0.5, 1, 1.5, 2, 2.5, 3]);
    const tH = R.int(2, 5);
    const eKwh = roundDec(pKw * tH, 2);
    return {
      t: 'num',
      tol: 1e-6,
      u: 'kWh',
      p: 1,
      tag: 'Énergie électrique',
      notionId: resolveNotion(ch, byCh, 'p.3.elec_ener', 'p.3.elec_puiss'),
      q: `Un appareil de puissance P = ${fmt(pKw)} kW fonctionne pendant t = ${tH} h. Calcule l’énergie électrique consommée E en kWh.`,
      a: eKwh,
      x: `E = P × t = ${fmt(pKw)} × ${tH} = <b>${fmt(eKwh)} kWh</b>.`
    };
  }
  const I = R.pick([0.5, 1, 2, 3, 4, 5, 6, 8, 10]);
  const P = Math.round(230 * I);
  return {
    t: 'num',
    tol: 1e-6,
    u: 'A',
    p: 1,
    tag: 'Puissance électrique',
    notionId: resolveNotion(ch, byCh, 'p.3.elec_puiss', 'p.3.elec_puiss'),
    q: `Un appareil électrique de puissance P = ${P} W est branché sur le secteur (U = 230 V). Calcule l’intensité I du courant qui le traverse.`,
    a: I,
    x: `I = P ÷ U = ${P} ÷ 230 = <b>${fmt(I)} A</b>.`
  };
}

function gen_ph_ph_ion(R, arg, ch, tier = 2) {
  const byCh = { p3_atome: 'p.3.ph_acide', p3_react: 'p.3.react_acide', p3_univ: 'p.3.univ_brevet' };
  const IONS = [
    ['Ion chlorure (Cl⁻)', 'Nitrate d’argent : précipité blanc qui noircit à la lumière'],
    ['Ion cuivre II (Cu²⁺)', 'Soude (hydroxyde de sodium) : précipité bleu'],
    ['Ion fer II (Fe²⁺)', 'Soude (hydroxyde de sodium) : précipité vert'],
    ['Ion fer III (Fe³⁺)', 'Soude (hydroxyde de sodium) : précipité rouille (orangé)'],
    ['Ion zinc II (Zn²⁺)', 'Soude (hydroxyde de sodium) : précipité blanc']
  ];

  if (tier === 1) {
    const ph = R.pick([1, 2, 3, 4, 5, 7, 9, 10, 11, 12, 13]);
    const good = ph < 7 ? 'Acide' : ph === 7 ? 'Neutre' : 'Basique';
    return qcmOf(
      R,
      `Une solution aqueuse a un pH égal à ${ph}. Quelle est la nature de cette solution ?`,
      good,
      ['Acide', 'Neutre', 'Basique', 'Impossible à déterminer avec le pH'],
      `pH &lt; 7 : acide ; pH = 7 : neutre ; pH &gt; 7 : basique. Pour pH = ${ph}, la solution est <b>${good.toLowerCase()}</b>.`,
      {
        p: 1,
        tag: 'Échelle de pH',
        notionId: resolveNotion(ch, byCh, 'p.3.ph_acide', 'p.3.ph_acide')
      }
    );
  }
  if (tier === 3) {
    if (arg === 'charge' || R.int(0, 1) === 1) {
      const atom = R.pick([
        ['sodium Na', 11, 'Na⁺', 10, 'perdu 1 électron'],
        ['magnésium Mg', 12, 'Mg²⁺', 10, 'perdu 2 électrons'],
        ['aluminium Al', 13, 'Al³⁺', 10, 'perdu 3 électrons'],
        ['chlore Cl', 17, 'Cl⁻', 18, 'gagné 1 électron'],
        ['fer Fe', 26, 'Fe²⁺', 24, 'perdu 2 électrons'],
        ['fer Fe', 26, 'Fe³⁺', 23, 'perdu 3 électrons'],
        ['cuivre Cu', 29, 'Cu²⁺', 27, 'perdu 2 électrons'],
        ['zinc Zn', 30, 'Zn²⁺', 28, 'perdu 2 électrons']
      ]);
      return {
        t: 'num',
        tol: 0,
        p: 2,
        tag: 'Atomes et ions',
        notionId: resolveNotion(ch, byCh, 'p.3.ions_tests', 'p.3.ph_acide'),
        q: `L’atome de ${atom[0]} possède un numéro atomique Z = ${atom[1]}. Combien d’électrons possède l’ion <b>${atom[2]}</b> ?`,
        a: atom[3],
        x: `L’atome neutre a ${atom[1]} électrons. Pour former l’ion ${atom[2]}, il a ${atom[4]} : il possède donc <b>${atom[3]} électrons</b>.`
      };
    }
    const picked = pickN(R, IONS, 4);
    const chList = R.shuffle(IONS.map((x) => x[1]));
    return {
      t: 'match',
      p: 2,
      tag: 'Tests d’identification des ions',
      notionId: resolveNotion(ch, byCh, 'p.3.ions_tests', 'p.3.ph_acide'),
      q: 'Associe chaque ion à son test d’identification chimique.',
      i: picked,
      ch: chList,
      x: picked.map(([a, b]) => `<b>${a}</b> → ${b}`).join('<br>')
    };
  }
  if (tier === 4) {
    const sol = R.pick([
      [
        'bleu',
        'Chlorure de cuivre II (Cu²⁺ + 2 Cl⁻)',
        ['Sulfate de cuivre II (Cu²⁺ + SO₄²⁻)', 'Chlorure de fer II (Fe²⁺ + 2 Cl⁻)', 'Chlorure de fer III (Fe³⁺ + 3 Cl⁻)']
      ],
      [
        'vert',
        'Chlorure de fer II (Fe²⁺ + 2 Cl⁻)',
        ['Chlorure de fer III (Fe³⁺ + 3 Cl⁻)', 'Chlorure de cuivre II (Cu²⁺ + 2 Cl⁻)', 'Sulfate de fer II (Fe²⁺ + SO₄²⁻)']
      ],
      [
        'rouille (orangé)',
        'Chlorure de fer III (Fe³⁺ + 3 Cl⁻)',
        ['Chlorure de fer II (Fe²⁺ + 2 Cl⁻)', 'Chlorure de cuivre II (Cu²⁺ + 2 Cl⁻)', 'Chlorure de zinc (Zn²⁺ + 2 Cl⁻)']
      ]
    ]);
    return qcmOf(
      R,
      `Une solution inconnue donne un précipité blanc qui noircit à la lumière avec le nitrate d’argent, et un précipité <b>${sol[0]}</b> avec la soude. Quelle est cette solution ?`,
      sol[1],
      sol[2],
      `Le test au nitrate d’argent identifie les ions chlorure Cl⁻, et le précipité ${sol[0]} à la soude identifie le cation métallique : il s’agit de <b>${sol[1]}</b>.`,
      {
        p: 2,
        tag: 'Identification d’une solution ionique',
        notionId: resolveNotion(ch, byCh, 'p.3.ions_tests', 'p.3.ph_acide')
      }
    );
  }
  if (arg === 'dil' || R.int(0, 1) === 1) {
    const isAcid = R.int(0, 1) === 1;
    const phInit = isAcid ? R.pick([2, 3]) : R.pick([11, 12]);
    const good = isAcid
      ? 'Son pH augmente et se rapproche de 7 sans jamais dépasser 7'
      : 'Son pH diminue et se rapproche de 7 sans jamais devenir inférieur à 7';
    return qcmOf(
      R,
      `On dilue fortement avec de l’eau distillée une solution ${isAcid ? 'acide' : 'basique'} de pH = ${phInit}. Comment évolue son pH ?`,
      good,
      [
        'Son pH augmente et se rapproche de 7 sans jamais dépasser 7',
        'Son pH diminue et se rapproche de 7 sans jamais devenir inférieur à 7',
        isAcid ? 'Son pH dépasse 7 et la solution devient basique' : 'Son pH passe sous 7 et la solution devient acide',
        'Son pH reste strictement égal à ' + phInit
      ],
      `Lors d’une dilution à l’eau pure (pH = 7), le pH se rapproche de 7 sans jamais franchir la neutralité : <b>${good}</b>.`,
      {
        p: 1,
        tag: 'Dilution et pH',
        fig: { $fig: 'PH_SCALE', args: [{ quiz: true, val: phInit }] },
        notionId: resolveNotion(ch, byCh, 'p.3.ph_acide', 'p.3.ph_acide')
      }
    );
  }
  const target = R.pick(IONS);
  const bad = IONS.filter((x) => x[0] !== target[0]).map((x) => x[0]);
  return qcmOf(
    R,
    `Quel ion est mis en évidence par le test suivant : « <b>${target[1]}</b> » ?`,
    target[0],
    bad,
    `<b>${target[0]}</b> : ${target[1]}.`,
    {
      p: 1,
      tag: 'Tests d’identification des ions',
      notionId: resolveNotion(ch, byCh, 'p.3.ions_tests', 'p.3.ph_acide')
    }
  );
}

/* ================= 7. THREE NEW TECHNOLOGIE GENERATORS ================= */

function gen_tech_bin(R, arg, ch, tier = 2) {
  const byCh = { t_res: 't.4.res_proto', t3_res_brevet: 't.3.res_ip', t6_algo: 't.6.algo_poste' };
  const notionId = resolveNotion(ch, byCh, 't.4.res_proto', 't.4.res_proto');

  if (tier === 1) {
    if (arg === 'bits' || R.int(0, 1) === 1) {
      const oct = R.pick([2, 3, 4, 5, 8, 10]);
      const bits = oct * 8;
      return {
        t: 'num',
        tol: 0,
        u: 'bits',
        p: 1,
        tag: 'Codage binaire',
        notionId,
        q: `Sachant qu’un octet est composé de 8 bits, combien de bits représentent ${oct} octets ?`,
        a: bits,
        x: `${oct} × 8 = <b>${bits} bits</b>.`
      };
    }
    const n = R.int(3, 15);
    const bin4 = n.toString(2).padStart(4, '0');
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Binaire et décimal',
      notionId,
      q: `Convertis en décimal le nombre binaire sur 4 bits : <code>${bin4}</code><sub>2</sub>`,
      a: n,
      x: `<code>${bin4}</code><sub>2</sub> = <b>${n}</b> en base 10.`
    };
  }

  if (tier === 3) {
    if (arg === 'dec2bin' || R.int(0, 1) === 1) {
      const n = R.int(33, 126);
      const binMin = n.toString(2);
      const bin8 = binMin.padStart(8, '0');
      const binSpaced = `${bin8.slice(0, 4)} ${bin8.slice(4)}`;
      const accepted = [...new Set([bin8, binMin, binSpaced])];
      return {
        t: 'text',
        p: 2,
        tag: 'Conversion décimal → binaire',
        notionId,
        q: `Convertis l’entier décimal <b>${n}</b> en écriture binaire sur un octet (8 bits).`,
        a: accepted,
        x: `En décomposant ${n} en somme de puissances de 2 (128, 64, 32, 16, 8, 4, 2, 1), on obtient <b><code>${bin8}</code></b>.`
      };
    }
    const n = R.int(65, 250);
    const bin8 = n.toString(2).padStart(8, '0');
    return {
      t: 'num',
      tol: 0,
      p: 2,
      tag: 'Octet binaire',
      notionId,
      q: `Convertis en décimal l’octet binaire : <code>${bin8}</code><sub>2</sub>`,
      a: n,
      x: `En additionnant les puissances de 2 correspondant aux bits à 1 dans <code>${bin8}</code>, on obtient <b>${n}</b>.`
    };
  }

  if (tier === 4) {
    if (arg === 'ipv4' || R.int(0, 1) === 1) {
      const a = R.int(1, 250);
      const b = R.int(10, 240);
      const good = `192.168.${a}.${b}`;
      return qcmOf(
        R,
        'Parmi les écritures suivantes, laquelle est une adresse <b>IPv4</b> syntaxiquement valide ?',
        good,
        [`192.168.${a}.278`, `192.168.${a}`, `192.168.${a}.${b}.12`, `310.168.${a}.${b}`],
        `Une adresse IPv4 est formée de 4 octets séparés par des points, chaque octet étant compris entre 0 et 255 : <b>${good}</b>.`,
        {
          p: 2,
          tag: 'Adressage IPv4',
          notionId: resolveNotion(ch, byCh, 't.3.res_ip', 't.4.res_proto')
        }
      );
    }
    const pair = R.pick([
      [10, 8],
      [25, 20],
      [50, 10],
      [100, 40],
      [40, 16]
    ]);
    const [sizeMo, speedMbps] = pair;
    const sec = (sizeMo * 8) / speedMbps;
    return {
      t: 'num',
      tol: 0,
      u: 's',
      p: 2,
      tag: 'Débit réseau',
      notionId,
      q: `On télécharge un fichier de ${sizeMo} Mo sur une connexion de débit constant ${speedMbps} Mbit/s (rappel : 1 octet = 8 bits). Calcule la durée du téléchargement en secondes.`,
      a: sec,
      x: `Taille en mégabits : ${sizeMo} × 8 = ${sizeMo * 8} Mbit. Durée : ${sizeMo * 8} ÷ ${speedMbps} = <b>${sec} s</b>.`
    };
  }

  if (arg === 'storage' || R.int(0, 1) === 1) {
    const G = R.pick([4, 8, 16, 32]);
    const S = R.pick([2, 4, 5, 8, 10]);
    const ans = (G * 1000) / S;
    return {
      t: 'num',
      tol: 0,
      p: 1,
      tag: 'Capacité de stockage',
      notionId,
      q: `Une clé USB a une capacité de ${G} Go (en prenant 1 Go = 1 000 Mo). Combien de photos de ${S} Mo chacune peut-on y stocker au maximum ?`,
      a: ans,
      x: `${G} Go = ${G * 1000} Mo. Nombre de photos : ${G * 1000} ÷ ${S} = <b>${ans}</b>.`
    };
  }
  const n = R.int(17, 62);
  const bin6 = n.toString(2).padStart(6, '0');
  return {
    t: 'num',
    tol: 0,
    p: 1,
    tag: 'Binaire et décimal',
    notionId,
    q: `Convertis en décimal le nombre binaire : <code>${bin6}</code><sub>2</sub>`,
    a: n,
    x: `<code>${bin6}</code><sub>2</sub> = <b>${n}</b> en base 10.`
  };
}

function gen_tech_chaine(R, _arg, ch, tier = 2) {
  const byCh = { t_chaine: 't.4.chaine_info', t5_ener: 't.5.ener_base', t3_sys: 't.3.sys_chaines' };
  const SYSTEMS = [
    {
      name: 'Portail automatique',
      comp: [
        ['Photocellule infrarouge / télécommande', 'Acquérir'],
        ['Carte microcontrôleur', 'Traiter'],
        ['Feu clignotant orange', 'Communiquer'],
        ['Réseau électrique 230 V / batterie', 'Alimenter'],
        ['Relais / contacteur moteur', 'Distribuer'],
        ['Moteur électrique', 'Convertir'],
        [' Crémaillère et pignon', 'Transmettre']
      ],
      conv: ['Moteur électrique', 'Énergie électrique → Énergie mécanique']
    },
    {
      name: 'Vélo à assistance électrique (VAE)',
      comp: [
        ['Capteur de pédalage et de vitesse', 'Acquérir'],
        ['Calculateur électronique embarqué', 'Traiter'],
        ['Écran LCD au guidon', 'Communiquer'],
        ['Batterie lithium-ion', 'Alimenter'],
        ['Variateur électronique de puissance', 'Distribuer'],
        ['Moteur Brushless dans le moyeu', 'Convertir'],
        ['Chaîne, plateau et pignons', 'Transmettre']
      ],
      conv: ['Moteur Brushless', 'Énergie électrique → Énergie mécanique']
    },
    {
      name: 'Serre automatisée connectée',
      comp: [
        ['Capteur de température et d’humidité', 'Acquérir'],
        ['Carte programmable type Arduino', 'Traiter'],
        ['Voyant DEL et écran de contrôle', 'Communiquer'],
        ['Alimentation stabilisée 12 V', 'Alimenter'],
        ['Relais statique / transistor', 'Distribuer'],
        ['Vérin électrique d’ouverture', 'Convertir'],
        ['Bras articulé de la lucarne', 'Transmettre']
      ],
      conv: ['Résistance chauffante de la serre', 'Énergie électrique → Énergie thermique']
    }
  ];

  if (tier === 1) {
    const isInfo = R.int(0, 1) === 1;
    const seq = isInfo
      ? ['Acquérir', 'Traiter', 'Communiquer']
      : ['Alimenter', 'Distribuer', 'Convertir', 'Transmettre'];
    return {
      t: 'order',
      p: 2,
      tag: 'Chaînes fonctionnelles',
      notionId: resolveNotion(ch, byCh, isInfo ? 't.4.chaine_info' : 't.4.chaine_ener', 't.4.chaine_info'),
      q: `Remets dans l’ordre fonctionnel les blocs de la <b>chaîne d’${isInfo ? 'information' : 'énergie'}</b>.`,
      i: seq,
      x: `Ordre fonctionnel de la chaîne d’${isInfo ? 'information' : 'énergie'} : <b>${seq.join(' → ')}</b>.`
    };
  }

  if (tier === 3) {
    const sys = R.pick(SYSTEMS);
    const picked = pickN(R, sys.comp, 4).map(([c, b]) => [c.trim(), b]);
    const chList = R.shuffle([
      'Acquérir',
      'Traiter',
      'Communiquer',
      'Alimenter',
      'Distribuer',
      'Convertir',
      'Transmettre'
    ]);
    return {
      t: 'match',
      p: 2,
      tag: 'Chaînes d’information et d’énergie',
      notionId: resolveNotion(ch, byCh, 't.3.sys_chaines', 't.4.chaine_info'),
      fig: { $fig: 'CHAINE_IE', args: [{ quiz: true }] },
      q: `Dans le système « <b>${sys.name}</b> », associe chaque constituant à sa fonction dans la chaîne fonctionnelle.`,
      i: picked,
      ch: chList,
      x: picked.map(([c, b]) => `<b>${c}</b> → ${b}`).join('<br>')
    };
  }

  if (tier === 4) {
    const item = R.pick([
      ['un moteur électrique', 'Énergie électrique → Énergie mécanique (cinétique)'],
      ['une résistance chauffante', 'Énergie électrique → Énergie thermique'],
      ['un panneau photovoltaïque', 'Énergie lumineuse (solaire) → Énergie électrique'],
      ['une diode électroluminescente (DEL)', 'Énergie électrique → Énergie lumineuse']
    ]);
    return qcmOf(
      R,
      `Au sein du bloc <b>Convertir</b> (ou Alimenter), quelle conversion d’énergie réalise <b>${item[0]}</b> ?`,
      item[1],
      [
        'Énergie électrique → Énergie mécanique (cinétique)',
        'Énergie électrique → Énergie thermique',
        'Énergie lumineuse (solaire) → Énergie électrique',
        'Énergie électrique → Énergie lumineuse',
        'Énergie mécanique → Énergie chimique'
      ],
      `Constituant : ${item[0]} réalise la conversion <b>${item[1]}</b>.`,
      {
        p: 2,
        tag: 'Conversion d’énergie',
        notionId: resolveNotion(ch, byCh, 't.4.chaine_ener', 't.4.chaine_info')
      }
    );
  }

  const sys = R.pick(SYSTEMS);
  const pair = R.pick(sys.comp);
  const compName = pair[0].trim();
  const block = pair[1];
  const allBlocks = ['Acquérir', 'Traiter', 'Communiquer', 'Alimenter', 'Distribuer', 'Convertir', 'Transmettre'];
  const bad = allBlocks.filter((b) => b !== block);
  return qcmOf(
    R,
    `Dans le système « <b>${sys.name}</b> », quelle fonction assure le constituant : <b>${compName}</b> ?`,
    block,
    bad,
    `Dans « ${sys.name} », <b>${compName}</b> assure la fonction <b>${block}</b>.`,
    {
      p: 1,
      tag: 'Chaînes fonctionnelles',
      fig: { $fig: 'CHAINE_IE', args: [{ quiz: true }] },
      notionId: resolveNotion(ch, byCh, 't.4.chaine_info', 't.4.chaine_info')
    }
  );
}

function gen_tech_algo(R, arg, ch, tier = 2) {
  const byCh = {
    t5_algo: 't.5.algo_cond',
    t6_algo: 't.6.algo_seq',
    t_prog: 't.4.prog_cond',
    t3_algo: 't.3.algo_fonct',
    m4_algo: 'm.4.algo_boucle'
  };
  const notionId = resolveNotion(ch, byCh, 't.5.algo_cond', 't.5.algo_cond');

  if (tier === 1) {
    const tSeuil = 19;
    let tVal = R.int(14, 24);
    if (tVal === tSeuil) tVal = 17;
    const isOn = tVal < tSeuil;
    const good = isOn ? 'Le chauffage s’allume' : 'Le chauffage s’éteint';
    return qcmOf(
      R,
      `Règle d’un thermostat : <code>Si Température &lt; ${tSeuil} °C Alors Allumer le chauffage Sinon Éteindre le chauffage</code>.<br>Le capteur mesure <b>${tVal} °C</b>. Que se passe-t-il ?`,
      good,
      [
        'Le chauffage s’allume',
        'Le chauffage s’éteint',
        'L’alarme incendie se déclenche',
        'Le système reste bloqué en erreur'
      ],
      `Comme ${tVal} °C est ${isOn ? '&lt;' : '≥'} ${tSeuil} °C, la condition est ${isOn ? 'vraie (branche ALORS)' : 'fausse (branche SINON)'} : <b>${good}</b>.`,
      { p: 1, tag: 'Structures conditionnelles', notionId }
    );
  }

  if (tier === 3) {
    const t1 = 20;
    const t2 = 50;
    const batt = R.pick([10, 15, 20, 35, 50, 75, 90]);
    const state =
      batt < t1
        ? 'Voyant Rouge (batterie faible)'
        : batt <= t2
          ? 'Voyant Orange (charge moyenne)'
          : 'Voyant Vert (charge suffisante)';
    return qcmOf(
      R,
      `Algorithme d’affichage de batterie :<br><code>Si niveau &lt; ${t1} % Alors Voyant Rouge</code><br><code>Sinon si niveau ≤ ${t2} % Alors Voyant Orange</code><br><code>Sinon Voyant Vert</code>.<br>Quel est l’état affiché pour <b>niveau = ${batt} %</b> ?`,
      state,
      [
        'Voyant Rouge (batterie faible)',
        'Voyant Orange (charge moyenne)',
        'Voyant Vert (charge suffisante)',
        'Voyant Bleu (surcharge)'
      ],
      `Pour niveau = ${batt} % : ${
        batt < t1 ? `${batt} &lt; ${t1}` : batt <= t2 ? `${t1} ≤ ${batt} ≤ ${t2}` : `${batt} &gt; ${t2}`
      } → <b>${state}</b>.`,
      { p: 2, tag: 'Conditions imbriquées', notionId }
    );
  }

  if (tier === 4) {
    if (arg === 'state' || R.int(0, 1) === 1) {
      const initSpots = R.int(2, 5);
      const events = R.pick([
        ['entrée', 'entrée', 'sortie', 'entrée'],
        ['entrée', 'sortie', 'entrée', 'entrée'],
        ['sortie', 'entrée', 'entrée', 'sortie']
      ]);
      let spots = initSpots;
      const trace = [`départ : ${spots}`];
      for (const ev of events) {
        if (ev === 'entrée') {
          if (spots > 0) spots -= 1;
        } else {
          spots += 1;
        }
        trace.push(`${ev} → ${spots}`);
      }
      return {
        t: 'num',
        tol: 0,
        p: 2,
        tag: 'Automate et compteur',
        notionId,
        q: `Un parking automatisé affiche au départ <b>${initSpots} places libres</b> (lorsqu’une voiture entre et que places &gt; 0, places diminue de 1 ; lorsqu’une voiture sort, places augmente de 1).<br>Séquence détectée par les capteurs : <b>${events.join(' → ')}</b>.<br>Combien de places libres affiche le panneau à la fin ?`,
        a: spots,
        x: `Évolution du compteur (${trace.join(' ; ')}) : il reste <b>${spots} places libres</b>.`
      };
    }
    const urgence = R.int(0, 1) === 1;
    const temp = R.pick([18, 28, 32]);
    const pluie = R.int(0, 1) === 1;
    let good;
    if (urgence) {
      good = 'Arrêt immédiat et verrouillage de sécurité';
    } else if (temp > 25 && !pluie) {
      good = 'Ouverture de la lucarne de ventilation';
    } else {
      good = 'Fermeture de la lucarne';
    }
    return qcmOf(
      R,
      `Algorithme d’une serre :<br><code>Si Arret_Urgence = Vrai Alors Arrêt immédiat</code><br><code>Sinon si (Température &gt; 25 °C ET NON Pluie) Alors Ouvrir lucarne</code><br><code>Sinon Fermer lucarne</code>.<br>État des capteurs : <b>Arret_Urgence = ${urgence ? 'Vrai' : 'Faux'}</b>, <b>Température = ${temp} °C</b>, <b>Pluie = ${pluie ? 'Vrai' : 'Faux'}</b>. Quelle action est exécutée ?`,
      good,
      [
        'Arrêt immédiat et verrouillage de sécurité',
        'Ouverture de la lucarne de ventilation',
        'Fermeture de la lucarne',
        'Déclenchement de l’arrosage automatique'
      ],
      `Évaluation logique : Arret_Urgence=${urgence ? 'Vrai' : 'Faux'}, (T &gt; 25 ET NON Pluie)=${temp > 25 && !pluie ? 'Vrai' : 'Faux'} → <b>${good}</b>.`,
      { p: 2, tag: 'Logique booléenne avancée', notionId }
    );
  }

  const badgeOk = R.int(0, 1) === 1;
  const obstacle = R.int(0, 1) === 1;
  const opens = badgeOk && !obstacle;
  const good = opens
    ? 'La barrière s’ouvre car les deux conditions sont réunies'
    : 'La barrière reste fermée car au moins une condition n’est pas vérifiée';
  return qcmOf(
    R,
    `Logique d’accès : <code>Si (Badge_Valide = Vrai ET Obstacle = Faux) Alors Ouvrir barrière Sinon Maintenir fermée</code>.<br>Capteurs : <b>Badge_Valide = ${badgeOk ? 'Vrai' : 'Faux'}</b> et <b>Obstacle = ${obstacle ? 'Vrai' : 'Faux'}</b>. Quel est le comportement du système ?`,
    good,
    [
      'La barrière s’ouvre car les deux conditions sont réunies',
      'La barrière reste fermée car au moins une condition n’est pas vérifiée',
      'La barrière s’ouvre dès qu’une seule condition est vraie (opérateur OU)',
      'Le capteur d’obstacle désactive définitivement le lecteur de badge'
    ],
    `Avec l’opérateur logique <b>ET</b>, il faut Badge_Valide = Vrai ET Obstacle = Faux : ici le résultat est <b>${opens ? 'Vrai' : 'Faux'}</b> (${good}).`,
    { p: 1, tag: 'Logique booléenne (ET / OU)', fig: { $fig: 'ALGO_SYN', args: [{ start: 'Début', cond: 'Badge ET non Obstacle ?', yes: 'Ouvrir barrière', no: 'Rester fermée', quiz: true }] }, notionId }
  );
}

/* ================= 8. BUILT-IN REGISTRATION & PUBLIC API ================= */

const BUILTIN_GEN_MAP = Object.freeze({
  gloss: gen_gloss,
  gldef: gen_gldef,
  tlorder: gen_tlorder,
  tldate: gen_tldate,
  rel_add: gen_rel_add,
  rel_mul: gen_rel_mul,
  rel_prio: gen_rel_prio,
  frac_add: gen_frac_add,
  frac_mul: gen_frac_mul,
  pow_calc: gen_pow_calc,
  pow_rules: gen_pow_rules,
  sci: gen_sci,
  lit_dev: gen_lit_dev,
  lit_dbl: gen_lit_dbl,
  lit_eval: gen_lit_eval,
  eq1: gen_eq1,
  eq2: gen_eq2,
  pyth_hyp: gen_pyth_hyp,
  pyth_side: gen_pyth_side,
  pyth_rec: gen_pyth_rec,
  sqrt_enc: gen_sqrt_enc,
  prop4: gen_prop4,
  pct: gen_pct,
  dur: gen_dur,
  speed: gen_speed,
  stat_mean: gen_stat_mean,
  stat_med: gen_stat_med,
  stat_et: gen_stat_et,
  proba: gen_proba,
  vol: gen_vol,
  thales: gen_thales,
  ph_conv: gen_ph_conv,
  ph_deriv: gen_ph_deriv,
  ph_tension: gen_ph_tension,
  ph_ohm: gen_ph_ohm,
  ph_rho: gen_ph_rho,
  ph_light: gen_ph_light,
  dec_op: gen_dec_op,
  frac_cmp: gen_frac_cmp,
  angle_tri: gen_angle_tri,
  area_fig: gen_area_fig,
  arith_pgcd_prime: gen_arith_pgcd_prime,
  lit_id_rem: gen_lit_id_rem,
  lit_fact: gen_lit_fact,
  fonct_img_ant: gen_fonct_img_ant,
  fonct_aff: gen_fonct_aff,
  trigo_calc: gen_trigo_calc,
  proba_2step: gen_proba_2step,
  vol_sphere_scale: gen_vol_sphere_scale,
  scratch_trace: gen_scratch_trace,
  ph_poids: gen_ph_poids,
  ph_ec: gen_ph_ec,
  ph_puiss: gen_ph_puiss,
  ph_ph_ion: gen_ph_ph_ion,
  tech_bin: gen_tech_bin,
  tech_chaine: gen_tech_chaine,
  tech_algo: gen_tech_algo
});

function registerGenerator(name, fn) {
  if (typeof name !== 'string' || typeof fn !== 'function') return false;
  const key = name.trim();
  if (!key || key.includes(':') || FORBIDDEN_KEYS.has(key)) return false;
  REGISTRY.set(key, fn);
  return true;
}

function registerGenerators(map) {
  if (!map || typeof map !== 'object') return 0;
  let count = 0;
  if (map instanceof Map) {
    for (const [k, v] of map.entries()) {
      if (registerGenerator(k, v)) count += 1;
    }
    return count;
  }
  for (const k of Object.keys(map)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    if (registerGenerator(k, map[k])) count += 1;
  }
  return count;
}

function unregisterGenerator(name) {
  if (typeof name !== 'string') return false;
  const key = name.trim();
  if (!key || FORBIDDEN_KEYS.has(key)) return false;
  return REGISTRY.delete(key);
}

function hasGenerator(specOrName) {
  const { name } = parseSpec(specOrName);
  if (!name || FORBIDDEN_KEYS.has(name)) return false;
  return REGISTRY.has(name);
}

function listGenerators() {
  return Array.from(REGISTRY.keys()).sort();
}

function generateQuestion(spec, rng, ch = null, tier = 2) {
  const { name, arg } = parseSpec(spec);
  if (!name || FORBIDDEN_KEYS.has(name) || !REGISTRY.has(name)) return null;
  const fn = REGISTRY.get(name);
  if (typeof fn !== 'function') return null;

  const safeTier = clampTier(tier);
  const safeCh = ch && typeof ch === 'object' ? ch : null;
  const fallbackSeedStr = `${name}|${arg ?? ''}|${safeCh?.id ?? ''}|${safeTier}`;
  const R = resolveRng(rng, fallbackSeedStr);

  let raw;
  try {
    raw = fn(R, arg, safeCh, safeTier);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;

  const fallbackNotionId = resolveFallbackNotionId(name, raw, safeCh);
  const chNotions = cleanNotionsList(safeCh?.notions);
  let explicitNotion =
    typeof raw.notionId === 'string' && raw.notionId.trim() ? raw.notionId.trim() : null;
  if (explicitNotion && chNotions && !chNotions.includes(explicitNotion)) {
    explicitNotion = fallbackNotionId;
  }

  const payload = Object.assign({}, raw, {
    tier: safeTier,
    gen: name,
    notionId: explicitNotion || fallbackNotionId,
    tol: raw.tol !== undefined ? raw.tol : (raw.irr ? 0 : undefined)
  });
  return normalizeQuestion(payload, fallbackNotionId);
}

const genQ = generateQuestion;

// Initialize all 57 built-in procedural generators
registerGenerators(BUILTIN_GEN_MAP);

export { BUILTIN_GENERATORS, GEN_NOTION_CANDIDATES, roundDec, isMidpointAmbiguous, fmtLinear, fmtQuad, parseSpec, clampTier, resolveRng, registerGenerator, registerGenerators, unregisterGenerator, hasGenerator, listGenerators, generateQuestion, genQ };
