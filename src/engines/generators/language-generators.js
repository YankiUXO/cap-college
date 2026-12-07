import { getLanguageBank } from '../../data/registry';
import { normalizeText } from '../../core/grading';
import { createRng, pick, shuffle } from '../../core/rng';
import { FR_TENSES, FR_IMPERATIVE_PERSONS, conjugateFr, conjugateFrFull, frAcceptableForms, frPronoun, listFrVerbs } from './conjugation-fr.js';
import { ES_TENSES, ES_PRONOUNS, ES_IMPERATIVE_PERSONS, conjugateEs, conjugateEsFull, esAcceptableForms, listEsVerbs } from './conjugation-es.js';

function getLanguageData() {
  return getLanguageBank();
}

/**
 * Multi-tier (Tiers 1–4) language question generators (`language-generators.js`).
 * Exports all 12 canonical language generators (`LANGUAGE_GENERATORS`) and
 * `registerLanguageGenerators(registerFn, langDataProvider)`.
 * Pure, deterministic, zero-M4-dependency ESM module adhering to the strict immutable ESM subset.
 */






















const FR_TENSE_MAP = new Map(FR_TENSES.map((t) => [t.id, t]));
const ES_TENSE_MAP = new Map(ES_TENSES.map((t) => [t.id, t]));

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function clampTier(rawTier) {
  if (rawTier === null || rawTier === undefined || rawTier === '') return 2;
  const n = Number(rawTier);
  if (!Number.isFinite(n)) return 2;
  return Math.max(1, Math.min(4, Math.trunc(n)));
}

function ensureRng(R) {
  if (typeof R === 'function') {
    if (
      typeof R.int === 'function' &&
      typeof R.pick === 'function' &&
      typeof R.shuffle === 'function'
    ) {
      return R;
    }
    const intFn = (min, max) => {
      let lo = Math.trunc(min);
      let hi = Math.trunc(max);
      if (lo > hi) [lo, hi] = [hi, lo];
      return lo + Math.floor(R() * (hi - lo + 1));
    };
    const pickFn = (arr) => pick(arr, R);
    const shuffleFn = (arr) => shuffle(arr, R);
    return {
      next: R,
      int: intFn,
      pick: pickFn,
      shuffle: shuffleFn
    };
  }
  if (
    isPlainObject(R) &&
    typeof R.int === 'function' &&
    typeof R.pick === 'function' &&
    typeof R.shuffle === 'function'
  ) {
    return R;
  }
  return createRng(1);
}

function resolveLangData(langData) {
  if (isPlainObject(langData)) return langData;
  const fallback = getLanguageData();
  return isPlainObject(fallback) ? fallback : {};
}

function resolveNotionId(ch, fallbackNotion, tag = null) {
  if (isPlainObject(ch)) {
    if (tag && isPlainObject(ch.tagToNotion) && typeof ch.tagToNotion[tag] === 'string') {
      return ch.tagToNotion[tag];
    }
    if (typeof ch.defaultNotion === 'string' && ch.defaultNotion.trim()) {
      return ch.defaultNotion.trim();
    }
    if (Array.isArray(ch.notions) && typeof ch.notions[0] === 'string' && ch.notions[0].trim()) {
      return ch.notions[0].trim();
    }
  }
  return fallbackNotion;
}

function splitAlts(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return [];
  const out = [];
  const seen = new Set();
  const add = (val) => {
    const trimmed = String(val ?? '').trim();
    const k = normalizeText(trimmed);
    if (trimmed && !seen.has(k)) {
      seen.add(k);
      out.push(trimmed);
    }
  };
  add(s);
  if (s.includes('/')) {
    for (const part of s.split('/')) {
      add(part);
    }
  }
  return out;
}

function filterByTierLevels(items, tier, getLevel) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const preferredLevels =
    tier === 1
      ? ['6e', '5e']
      : tier === 2
        ? ['6e', '5e', '4e']
        : tier === 3
          ? ['4e', '3e']
          : ['3e', '4e'];

  const exactPreferred =
    tier === 4
      ? items.filter((it) => getLevel(it) === '3e')
      : tier === 1
        ? items.filter((it) => getLevel(it) === '6e' || getLevel(it) === '5e')
        : [];
  if (exactPreferred.length > 0) return exactPreferred;

  const prefSet = new Set(preferredLevels);
  const matched = items.filter((it) => prefSet.has(getLevel(it)));
  return matched.length > 0 ? matched : items;
}

function buildQcm(rng, { q, good, distractors, x, tag, tier, notionId, gen, p = 1 }) {
  const cleanGood = String(good ?? '').trim();
  const seen = new Set([normalizeText(cleanGood)]);
  const chosenDistractors = [];

  for (const d of distractors) {
    if (chosenDistractors.length >= 3) break;
    const s = String(d ?? '').trim();
    const k = normalizeText(s);
    if (s && !seen.has(k)) {
      seen.add(k);
      chosenDistractors.push(s);
    }
  }

  const rawOptions = [cleanGood, ...chosenDistractors];
  const o = rng.shuffle(rawOptions);
  const a = o.indexOf(cleanGood);

  return {
    t: 'qcm',
    q,
    o,
    a: a >= 0 ? a : 0,
    x,
    p,
    tag,
    tier,
    notionId,
    gen
  };
}

// ============================================================================
// 1. `frconj` — French Multi-Tense Conjugation Generator (11 Tenses)
// ============================================================================

function frconj(R, arg, ch, tier = 2, langData = null) {
  const rng = ensureRng(R);
  const t = clampTier(tier);
  const ld = resolveLangData(langData);
  const conjData = isPlainObject(ld.conjugationFr) ? ld.conjugationFr : {};
  const verbs = listFrVerbs(conjData);
  if (verbs.length === 0) return null;

  let candidateTenses = [];
  if (typeof arg === 'string' && arg.trim()) {
    candidateTenses = arg
      .split(',')
      .map((s) => s.trim())
      .filter((id) => FR_TENSE_MAP.has(id));
  }
  if (candidateTenses.length === 0) {
    candidateTenses =
      t === 1
        ? ['present', 'imparfait', 'futur']
        : t === 2
          ? ['present', 'imparfait', 'futur', 'passe_compose']
          : t === 3
            ? ['passe_simple', 'plus_que_parfait', 'conditionnel', 'imperatif']
            : ['passe_simple', 'subjonctif', 'conditionnel_passe', 'futur_anterieur'];
  }

  let verbPool;
  if (t === 1) {
    verbPool = verbs.filter((v) => (v.group === 1 || v.group === 2) && !v.pronominal);
  } else if (t === 2) {
    verbPool = verbs.filter((v) => v.level === '6e' || v.level === '5e' || v.level === '4e');
  } else if (t === 3) {
    verbPool = verbs.filter(
      (v) => v.group === 3 || Boolean(v.stemRule) || Boolean(v.pronominal) || Boolean(v.aspiratedH)
    );
  } else {
    verbPool = verbs.filter(
      (v) =>
        (v.group === 3 || Boolean(v.pronominal) || Boolean(v.aspiratedH)) &&
        (v.level === '3e' || v.level === '4e')
    );
  }
  if (verbPool.length === 0) verbPool = verbs;

  let chosenVerb = null;
  let chosenTense = null;
  let paradigm = null;

  const shuffledVerbs = rng.shuffle(verbPool);
  for (const v of shuffledVerbs) {
    const tId = rng.pick(candidateTenses);
    const full = conjugateFrFull(v, tId, conjData);
    if (Array.isArray(full) && full.length > 0) {
      chosenVerb = v;
      chosenTense = tId;
      paradigm = full;
      break;
    }
  }
  if (!chosenVerb || !chosenTense || !paradigm) return null;

  const tenseMeta = FR_TENSE_MAP.get(chosenTense) || { id: chosenTense, label: chosenTense };
  const isImp = chosenTense === 'imperatif';
  const personIdx =
    t === 4 && !isImp ? rng.pick([0, 3, 4, 5]) : rng.int(0, paradigm.length - 1);
  const form = paradigm[personIdx];
  const pre = isImp
    ? `(${FR_IMPERATIVE_PERSONS[personIdx]})`
    : frPronoun(personIdx, form, chosenVerb, chosenTense);

  const tag = `Conjugaison : ${tenseMeta.label}`;
  const notionId = resolveNotionId(ch, `fr.conj.${chosenTense}`, tag);
  const displayFull = isImp
    ? `${form} ${pre}`
    : pre.endsWith("'")
      ? `${pre}${form}`
      : `${pre} ${form}`;
  const x = `${displayFull.replace(form, `<b>${form}</b>`)} — verbe <i>${chosenVerb.inf}</i> (${tenseMeta.label.toLowerCase()}).`;

  if (t === 1) {
    const otherForms = [];
    for (let i = 0; i < paradigm.length; i++) {
      if (i !== personIdx) otherForms.push(paradigm[i]);
    }
    for (const altTense of ['present', 'imparfait', 'futur', 'passe_compose']) {
      if (altTense === chosenTense) continue;
      const altFull = conjugateFrFull(chosenVerb, altTense, conjData);
      if (Array.isArray(altFull)) {
        otherForms.push(...altFull);
      }
    }
    const qcm = buildQcm(rng, {
      q: `Choisis la forme correcte de <b>${chosenVerb.inf}</b> au <b>${tenseMeta.label.toLowerCase()}</b> pour <b>${pre}</b> :`,
      good: form,
      distractors: rng.shuffle(otherForms),
      x,
      tag,
      tier: 1,
      notionId,
      gen: 'frconj',
      p: 1
    });
    return { ...qcm, pre };
  }

  const baseAccepted = frAcceptableForms(chosenVerb, chosenTense, personIdx, conjData);
  const accepted = [];
  const seen = new Set();
  for (const f of baseAccepted) {
    for (const cand of [
      f,
      !isImp && pre ? (pre.endsWith("'") ? `${pre}${f}` : `${pre} ${f}`) : ''
    ]) {
      const s = cand.trim();
      const k = normalizeText(s);
      if (s && !seen.has(k)) {
        seen.add(k);
        accepted.push(s);
      }
    }
  }

  return {
    t: 'text',
    tag,
    q: `Conjugue <b>${chosenVerb.inf}</b> au <b>${tenseMeta.label.toLowerCase()}</b> :`,
    pre,
    a: accepted,
    x,
    p: t === 4 ? 2 : 1,
    tier: t,
    notionId,
    gen: 'frconj'
  };
}

// ============================================================================
// 2. `esconj` — Spanish Multi-Tense Conjugation Generator (10 Tenses)
// ============================================================================

function esconj(R, arg, ch, tier = 2, langData = null) {
  const rng = ensureRng(R);
  const t = clampTier(tier);
  const ld = resolveLangData(langData);
  const conjData = isPlainObject(ld.conjugationEs) ? ld.conjugationEs : {};
  const verbs = listEsVerbs(conjData);
  if (verbs.length === 0) return null;

  let candidateTenses = [];
  if (typeof arg === 'string' && arg.trim()) {
    candidateTenses = arg
      .split(',')
      .map((s) => s.trim())
      .filter((id) => ES_TENSE_MAP.has(id));
  }
  if (candidateTenses.length === 0) {
    candidateTenses =
      t === 1
        ? ['presente', 'futuro_proximo']
        : t === 2
          ? ['presente', 'indefinido', 'preterito_perfecto']
          : t === 3
            ? ['imperfecto', 'indefinido', 'futuro', 'imperativo_af']
            : ['subjuntivo', 'condicional', 'imperativo_neg', 'indefinido'];
  }

  let verbPool;
  if (t === 1) {
    verbPool = verbs.filter(
      (v) => !v.stemChange && !v.ortho && !v.reflexive && !v.pres && !v.pret && !v.futStem
    );
  } else if (t === 2) {
    verbPool = verbs.filter((v) => v.level === '6e' || v.level === '5e' || v.level === '4e');
  } else if (t === 3) {
    verbPool = verbs.filter(
      (v) =>
        Boolean(v.stemChange) ||
        Boolean(v.ortho) ||
        Boolean(v.reflexive) ||
        Boolean(v.pres) ||
        Boolean(v.pretStem)
    );
  } else {
    verbPool = verbs.filter(
      (v) =>
        Boolean(v.pres) ||
        Boolean(v.pret) ||
        Boolean(v.pretStem) ||
        Boolean(v.futStem) ||
        Boolean(v.subj) ||
        Boolean(v.reflexive)
    );
  }
  if (verbPool.length === 0) verbPool = verbs;

  let chosenVerb = null;
  let chosenTense = null;
  let paradigm = null;

  for (const v of rng.shuffle(verbPool)) {
    const tId = rng.pick(candidateTenses);
    const full = conjugateEsFull(v, tId, conjData);
    if (Array.isArray(full) && full.length > 0) {
      chosenVerb = v;
      chosenTense = tId;
      paradigm = full;
      break;
    }
  }
  if (!chosenVerb || !chosenTense || !paradigm) return null;

  const tenseMeta = ES_TENSE_MAP.get(chosenTense) || { id: chosenTense, label: chosenTense };
  const isImp = chosenTense === 'imperativo_af' || chosenTense === 'imperativo_neg';
  const personIdx = rng.int(0, paradigm.length - 1);
  const form = paradigm[personIdx];
  const pre = isImp ? `(${ES_IMPERATIVE_PERSONS[personIdx]})` : ES_PRONOUNS[personIdx];

  const tag = `Conjugación : ${tenseMeta.label}`;
  const notionId = resolveNotionId(ch, `es.conj.${chosenTense}`, tag);
  const x = `${pre} <b>${form}</b> — <i>${chosenVerb.inf}</i> (${chosenVerb.fr || ''}) au ${tenseMeta.label.toLowerCase()}.`;

  if (t === 1) {
    const otherForms = [];
    for (let i = 0; i < paradigm.length; i++) {
      if (i !== personIdx) otherForms.push(paradigm[i]);
    }
    for (const altTense of ['presente', 'indefinido', 'imperfecto', 'futuro']) {
      if (altTense === chosenTense) continue;
      const altFull = conjugateEsFull(chosenVerb, altTense, conjData);
      if (Array.isArray(altFull)) {
        otherForms.push(...altFull);
      }
    }
    const qcm = buildQcm(rng, {
      q: `Choisis la forme correcte de <b>${chosenVerb.inf}</b> (${chosenVerb.fr || ''}) — <b>${tenseMeta.label}</b> pour <b>${pre}</b> :`,
      good: form,
      distractors: rng.shuffle(otherForms),
      x,
      tag,
      tier: 1,
      notionId,
      gen: 'esconj',
      p: 1
    });
    return { ...qcm, pre };
  }

  const baseAccepted = esAcceptableForms(chosenVerb, chosenTense, personIdx, conjData);
  const accepted = [];
  const seen = new Set();
  for (const f of baseAccepted) {
    const leadPron = isImp ? '' : pre.split('/')[0];
    for (const cand of [f, leadPron ? `${leadPron} ${f}` : '']) {
      const s = cand.trim();
      const k = normalizeText(s);
      if (s && !seen.has(k)) {
        seen.add(k);
        accepted.push(s);
      }
    }
  }

  return {
    t: 'text',
    tag,
    q: `Conjugue <b>${chosenVerb.inf}</b> (${chosenVerb.fr || ''}) — <b>${tenseMeta.label}</b> :`,
    pre,
    a: accepted,
    x,
    p: t === 4 ? 2 : 1,
    tier: t,
    notionId,
    gen: 'esconj'
  };
}

// ============================================================================
// 3. `enirr` — English Irregular Verbs Generator
// ============================================================================

function resolveEnIrrVerbs(ld) {
  const ds = ld.enIrregularVerbs || ld.irregularVerbs;
  if (isPlainObject(ds) && Array.isArray(ds.verbs) && ds.verbs.length > 0) {
    return ds.verbs;
  }
  const legacy = ld.bases?.en?.irregular;
  if (Array.isArray(legacy) && legacy.length > 0) {
    return legacy.map((row) => ({
      id: String(row[0] || '').toLowerCase(),
      base: row[0],
      pret: row[1],
      pp: row[2],
      fr: row[3],
      family: 'F8_core_mix',
      level: '4e'
    }));
  }
  return [];
}

function enirr(R, arg, ch, tier = 2, langData = null) {
  const rng = ensureRng(R);
  const t = clampTier(tier);
  const ld = resolveLangData(langData);
  const allVerbs = resolveEnIrrVerbs(ld);
  if (allVerbs.length === 0) return null;

  const cleanArg = typeof arg === 'string' ? arg.trim() : '';
  let pool = allVerbs;
  if (/^F[1-8]_/i.test(cleanArg)) {
    const byFam = allVerbs.filter((v) => v.family === cleanArg);
    if (byFam.length > 0) pool = byFam;
  }
  pool = filterByTierLevels(pool, t, (v) => v.level || '4e');

  const v = rng.pick(pool);
  if (!v) return null;

  const tag = 'Verbes irréguliers';
  const notionId = resolveNotionId(ch, 'en.irregular_verbs', tag);

  // If Tier 4 and no explicit single-form 'pret'/'pp' arg, ask full preterit + past participle pair
  if (t === 4 && cleanArg !== 'pret' && cleanArg !== 'pp') {
    const pretAlts = splitAlts(v.pret);
    const ppAlts = splitAlts(v.pp);
    const accepted = [];
    const seen = new Set();
    for (const p1 of pretAlts) {
      for (const p2 of ppAlts) {
        for (const sep of [' / ', ' ', ', ', ' - ']) {
          const s = `${p1}${sep}${p2}`;
          const k = normalizeText(s);
          if (!seen.has(k)) {
            seen.add(k);
            accepted.push(s);
          }
        }
      }
    }
    return {
      t: 'text',
      tag,
      q: `<b>${v.base}</b> (${v.fr}) — donne le <b>prétérit et le participe passé</b> (format : prétérit / participe passé) :`,
      a: accepted,
      x: `${v.base} – <b>${v.pret}</b> – <b>${v.pp}</b> : ${v.fr}`,
      p: 2,
      tier: 4,
      notionId,
      gen: 'enirr'
    };
  }

  const askKind =
    cleanArg === 'pp' ? 'pp' : cleanArg === 'pret' ? 'pret' : rng.int(1, 2) === 1 ? 'pret' : 'pp';
  const askLabel = askKind === 'pret' ? 'prétérit' : 'participe passé';
  const targetForm = askKind === 'pret' ? v.pret : v.pp;
  const otherForm = askKind === 'pret' ? v.pp : v.pret;
  const x = `${v.base} – <b>${v.pret}</b> – <b>${v.pp}</b> : ${v.fr}`;

  if (t === 1) {
    const distractors = [
      `${v.base}ed`,
      otherForm,
      ...rng.shuffle(allVerbs.filter((o) => o.id !== v.id)).map((o) => (askKind === 'pret' ? o.pret : o.pp))
    ];
    return buildQcm(rng, {
      q: `Quel est le <b>${askLabel}</b> du verbe irrégulier <b>${v.base}</b> (${v.fr}) ?`,
      good: targetForm,
      distractors,
      x,
      tag,
      tier: 1,
      notionId,
      gen: 'enirr',
      p: 1
    });
  }

  return {
    t: 'text',
    tag,
    q: `<b>${v.base}</b> (${v.fr}) — donne le <b>${askLabel}</b> :`,
    a: splitAlts(targetForm),
    x,
    p: t === 4 ? 2 : 1,
    tier: t,
    notionId,
    gen: 'enirr'
  };
}

// ============================================================================
// 4. `enirr_ctx` — English Irregular Verbs in Sentence Context Generator
// ============================================================================

function enirr_ctx(R, arg, ch, tier = 2, langData = null) {
  const rng = ensureRng(R);
  const t = clampTier(tier);
  const ld = resolveLangData(langData);
  const ds = ld.enIrregularVerbs || ld.irregularVerbs;
  const allVerbs =
    isPlainObject(ds) && Array.isArray(ds.verbs)
      ? ds.verbs.filter((v) => v && v.ctxPret && v.ctxPP)
      : [];
  if (allVerbs.length === 0) return null;

  const cleanArg = typeof arg === 'string' ? arg.trim() : '';
  let pool = allVerbs;
  if (/^F[1-8]_/i.test(cleanArg)) {
    const byFam = allVerbs.filter((v) => v.family === cleanArg);
    if (byFam.length > 0) pool = byFam;
  }
  pool = filterByTierLevels(pool, t, (v) => v.level || '4e');

  const v = rng.pick(pool);
  if (!v) return null;

  const askKind =
    cleanArg === 'pp' ? 'pp' : cleanArg === 'pret' ? 'pret' : rng.int(1, 2) === 1 ? 'pret' : 'pp';
  const sentence = askKind === 'pret' ? v.ctxPret : v.ctxPP;
  const rawTarget = askKind === 'pret' ? v.pret : v.pp;

  let accepted;
  let primaryAns;
  if (v.id === 'be' && askKind === 'pret') {
    const isPlural = /\b(?:they|we|you|visitors|students|friends|people)\s+___/i.test(sentence);
    primaryAns = isPlural ? 'were' : 'was';
    accepted = [primaryAns];
  } else {
    accepted = splitAlts(rawTarget);
    primaryAns = rawTarget.split('/')[0].trim();
  }

  const tag = 'Verbes irréguliers en contexte';
  const notionId = resolveNotionId(ch, 'en.irregular_verbs', tag);
  const completed = sentence.replace('___', `<b>${primaryAns}</b>`);
  const x = `${completed} — <i>${v.base} – ${v.pret} – ${v.pp}</i> (${v.fr}).`;

  if (t === 1) {
    const otherForm = askKind === 'pret' ? v.pp : v.pret;
    const distractors = [
      v.base,
      `${v.base}ed`,
      otherForm.split('/')[0].trim(),
      ...rng.shuffle(allVerbs.filter((o) => o.id !== v.id)).map((o) => o.pret.split('/')[0].trim())
    ];
    return buildQcm(rng, {
      q: `Complète la phrase avec la forme correcte de <b>${v.base}</b> (${v.fr}) :<br>« ${sentence} »`,
      good: primaryAns,
      distractors,
      x,
      tag,
      tier: 1,
      notionId,
      gen: 'enirr_ctx',
      p: 1
    });
  }

  const cue =
    t === 2
      ? `avec <b>${v.base}</b> (${v.fr}) au <b>${
          askKind === 'pret' ? 'prétérit' : 'participe passé'
        }</b>`
      : t === 3
        ? `avec le verbe <b>${v.base}</b> au temps qui convient`
        : `avec le verbe anglais signifiant « <b>${v.fr}</b> » conjugué au temps qui convient`;

  return {
    t: 'text',
    tag,
    q: `Complète la phrase ${cue} :<br>« ${sentence} »`,
    a: accepted,
    x,
    p: t === 4 ? 2 : 1,
    tier: t,
    notionId,
    gen: 'enirr_ctx'
  };
}

// ============================================================================
// 5. `vocab` — Thematic Vocabulary Generator (EN 14 Themes & ES 13 Themes)
// ============================================================================

function resolveVocabThemeId(lang, rawTheme, vocabSrs) {
  if (!rawTheme || typeof rawTheme !== 'string') return null;
  const clean = rawTheme.trim();
  if (!clean || clean.toLowerCase() === 'all') return null;
  const target = normalizeText(clean);

  const themes = Array.isArray(vocabSrs?.themes?.[lang]) ? vocabSrs.themes[lang] : [];
  for (const t of themes) {
    if (!isPlainObject(t)) continue;
    if (
      normalizeText(t.id) === target ||
      normalizeText(t.label) === target ||
      normalizeText(t.fr) === target
    ) {
      return t.id;
    }
  }

  const words = Array.isArray(vocabSrs?.vocab?.[lang]) ? vocabSrs.vocab[lang] : [];
  for (const w of words) {
    if (isPlainObject(w) && normalizeText(w.theme) === target) {
      return w.theme;
    }
  }
  return null;
}

function buildVocabAccepted(rawTarget, lang) {
  const baseVariants = splitAlts(rawTarget);
  const out = [];
  const seen = new Set();
  const add = (val) => {
    const s = String(val ?? '').trim();
    const k = normalizeText(s);
    if (s && !seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
  };

  for (const v of baseVariants) {
    add(v);
    const stripped =
      lang === 'en'
        ? v.replace(/^(?:to|the|a|an)\s+/i, '')
        : v.replace(/^(?:el|la|los|las|un|una)\s+/i, '');
    if (stripped !== v) {
      add(stripped);
    }
  }
  return out;
}

function vocab(R, arg, ch, tier = 2, langData = null) {
  const rng = ensureRng(R);
  const t = clampTier(tier);
  const ld = resolveLangData(langData);

  const rawArg = typeof arg === 'string' && arg.trim() ? arg.trim() : 'en';
  const dotIdx = rawArg.indexOf('.');
  const lgRaw = (dotIdx === -1 ? rawArg : rawArg.slice(0, dotIdx)).trim().toLowerCase();
  const lang = lgRaw === 'es' ? 'es' : 'en';
  const rawTheme = dotIdx === -1 ? '' : rawArg.slice(dotIdx + 1).trim();

  const vocabSrs = isPlainObject(ld.vocabSrs) ? ld.vocabSrs : null;
  let allWords = Array.isArray(vocabSrs?.vocab?.[lang]) ? vocabSrs.vocab[lang] : [];
  let themePool = [];

  if (allWords.length > 0) {
    const resolvedThemeId = resolveVocabThemeId(lang, rawTheme, vocabSrs);
    if (resolvedThemeId) {
      themePool = allWords.filter((w) => w && w.theme === resolvedThemeId);
    }
    if (themePool.length === 0) {
      themePool = allWords;
    }
  } else {
    // Legacy v5 fallback (`bases[lang].vocab`)
    const legacyVocab = ld.bases?.[lang]?.vocab;
    if (isPlainObject(legacyVocab)) {
      const themeKeys = Object.keys(legacyVocab);
      let matchedKey = themeKeys.find(
        (k) => k === rawTheme || normalizeText(k) === normalizeText(rawTheme)
      );
      if (!matchedKey && themeKeys.length > 0) {
        matchedKey = rng.pick(themeKeys);
      }
      const rows = matchedKey && Array.isArray(legacyVocab[matchedKey]) ? legacyVocab[matchedKey] : [];
      themePool = rows.map((pair, idx) => ({
        id: `${lang}_legacy_${idx}`,
        fr: pair[0],
        target: pair[1],
        example: '',
        theme: matchedKey || 'general',
        level: '4e'
      }));
      allWords = themePool;
    }
  }

  if (themePool.length === 0) return null;

  const tieredPool = filterByTierLevels(themePool, t, (w) => w.level || '4e');
  const w = rng.pick(tieredPool);
  if (!w) return null;

  const langLabel = lang === 'en' ? 'anglais' : 'espagnol';
  const tag = 'Vocabulaire';
  const notionId = resolveNotionId(ch, `${lang}.vocab.${w.theme || 'general'}`, tag);
  const x = `${w.fr} = <b>${w.target}</b>${w.example ? ` — <i>${w.example}</i>` : ''}`;

  if (t === 1) {
    const distractorCandidates = [
      ...rng.shuffle(themePool.filter((other) => other.id !== w.id)),
      ...rng.shuffle(allWords.filter((other) => other.id !== w.id))
    ].map((other) => other.target);

    return buildQcm(rng, {
      q: `Comment dit-on <b>« ${w.fr} »</b> en ${langLabel} ?`,
      good: w.target,
      distractors: distractorCandidates,
      x,
      tag,
      tier: 1,
      notionId,
      gen: 'vocab',
      p: 1
    });
  }

  return {
    t: 'text',
    tag,
    q: `Traduis en ${langLabel} : <b>${w.fr}</b>`,
    a: buildVocabAccepted(w.target, lang),
    x,
    p: t === 4 ? 2 : 1,
    tier: t,
    notionId,
    gen: 'vocab'
  };
}

// ============================================================================
// 6, 7, 8. `engram`, `esgram`, `frgram` — Active Grammar & Syntax Generators
// ============================================================================

function buildGrammarQuestionForLang(lang, genName, R, arg, ch, tier = 2, langData = null) {
  const rng = ensureRng(R);
  const t = clampTier(tier);
  const ld = resolveLangData(langData);
  const gr = ld.grammarRules || ld.grammar;
  const allRules = isPlainObject(gr) && Array.isArray(gr.rules) ? gr.rules : [];
  const langRules = allRules.filter((r) => isPlainObject(r) && r.lang === lang);
  if (langRules.length === 0) return null;

  const cleanArg = typeof arg === 'string' ? arg.trim() : '';
  let candidateRules = langRules;

  if (cleanArg) {
    const argParts = cleanArg.split(',').map((s) => s.trim()).filter(Boolean);
    const byId = langRules.filter((r) => argParts.includes(r.id));
    if (byId.length > 0) {
      candidateRules = byId;
    } else {
      const byLevel = langRules.filter((r) =>
        argParts.some((p) => p.toLowerCase() === String(r.level || '').toLowerCase())
      );
      if (byLevel.length > 0) candidateRules = byLevel;
    }
  } else if (isPlainObject(ch) && typeof ch.level === 'string') {
    const chLevel = ch.level.trim().toLowerCase();
    const byChLevel = langRules.filter((r) => String(r.level || '').toLowerCase() === chLevel);
    if (byChLevel.length > 0) {
      candidateRules = byChLevel;
    }
  }

  const allPairs = [];
  for (const rule of candidateRules) {
    const exs = Array.isArray(rule.exercises) ? rule.exercises : [];
    for (const ex of exs) {
      if (isPlainObject(ex)) {
        allPairs.push({ rule, ex });
      }
    }
  }
  if (allPairs.length === 0) return null;

  let tierPairs = allPairs.filter((p) => Number(p.ex.tier) === t);
  if (tierPairs.length === 0) {
    tierPairs = allPairs.filter((p) => Math.abs((Number(p.ex.tier) || 2) - t) <= 1);
  }
  if (tierPairs.length === 0) {
    tierPairs = allPairs;
  }

  const picked = rng.pick(tierPairs);
  if (!picked) return null;

  const { rule, ex } = picked;
  const type = ex.t || ex.type || 'qcm';
  const tag = `Grammaire : ${rule.title || rule.id}`;
  const notionId = resolveNotionId(ch, `${lang}.grammar.${rule.id}`, tag);
  const x = `${ex.x || ''}${rule.trap ? ` ⚠️ ${rule.trap}` : ''}`.trim();
  const typicalErrors = isPlainObject(ex.typicalErrors) ? { ...ex.typicalErrors } : undefined;

  if (type === 'qcm' && Array.isArray(ex.o) && ex.o.length > 0) {
    const origIdx = Number.isInteger(ex.a) && ex.a >= 0 && ex.a < ex.o.length ? ex.a : 0;
    const goodText = ex.o[origIdx];
    const o = rng.shuffle(ex.o.slice());
    const a = o.indexOf(goodText);
    return {
      t: 'qcm',
      tag,
      q: ex.q,
      o,
      a: a >= 0 ? a : 0,
      x,
      p: t === 4 ? 2 : 1,
      tier: t,
      notionId,
      gen: genName,
      ruleId: rule.id,
      ...(typicalErrors ? { typicalErrors } : {})
    };
  }

  if (type === 'tf') {
    const a = ex.a === true || ex.a === 0 ? 0 : 1;
    return {
      t: 'tf',
      tag,
      q: ex.q,
      o: ['Vrai', 'Faux'],
      a,
      x,
      p: 1,
      tier: t,
      notionId,
      gen: genName,
      ruleId: rule.id,
      ...(typicalErrors ? { typicalErrors } : {})
    };
  }

  const accepted = Array.isArray(ex.a)
    ? ex.a.map((s) => String(s ?? '').trim()).filter(Boolean)
    : ex.a !== undefined && ex.a !== null
      ? [String(ex.a).trim()]
      : [];

  return {
    t: 'text',
    tag,
    q: ex.q,
    a: accepted,
    x,
    p: t === 4 ? 2 : 1,
    tier: t,
    notionId,
    gen: genName,
    ruleId: rule.id,
    ...(typicalErrors ? { typicalErrors } : {})
  };
}

function engram(R, arg, ch, tier = 2, langData = null) {
  return buildGrammarQuestionForLang('en', 'engram', R, arg, ch, tier, langData);
}

function esgram(R, arg, ch, tier = 2, langData = null) {
  return buildGrammarQuestionForLang('es', 'esgram', R, arg, ch, tier, langData);
}

function frgram(R, arg, ch, tier = 2, langData = null) {
  return buildGrammarQuestionForLang('fr', 'frgram', R, arg, ch, tier, langData);
}

// ============================================================================
// 9. `frval` — French "Valeurs des temps" Generator
// ============================================================================

function frval(R, arg, ch, tier = 2, langData = null) {
  const rng = ensureRng(R);
  const t = clampTier(tier);
  const ld = resolveLangData(langData);
  const rawItems = Array.isArray(ld.conjugationFr?.valeursDesTemps)
    ? ld.conjugationFr.valeursDesTemps.filter(
        (it) => isPlainObject(it) && Array.isArray(it.o) && it.o.length > 0
      )
    : [];
  if (rawItems.length === 0) return null;

  let pool = rawItems;
  if (typeof arg === 'string' && arg.trim()) {
    const parts = arg.split(',').map((s) => s.trim()).filter(Boolean);
    const byTenseOrLevel = rawItems.filter(
      (it) => parts.includes(it.tense) || parts.includes(it.level)
    );
    if (byTenseOrLevel.length > 0) {
      pool = byTenseOrLevel;
    }
  }

  let tieredPool;
  if (t === 1) {
    const coreTenses = new Set(['present', 'imparfait', 'futur', 'passe_compose']);
    tieredPool = pool.filter((it) => it.level === '5e' && coreTenses.has(it.tense));
  } else if (t === 2) {
    tieredPool = pool.filter((it) => it.level === '5e' || it.level === '4e');
  } else if (t === 3) {
    tieredPool = pool.filter((it) => it.level === '4e' || it.level === '3e');
  } else {
    tieredPool = pool.filter((it) => it.level === '3e');
  }
  if (tieredPool.length === 0) tieredPool = pool;

  const item = rng.pick(tieredPool);
  if (!item) return null;

  const origIdx = Number.isInteger(item.a) && item.a >= 0 && item.a < item.o.length ? item.a : 0;
  const goodText = item.o[origIdx];
  const o = rng.shuffle(item.o.slice());
  const a = o.indexOf(goodText);

  const tag = 'Valeurs des temps';
  const notionId = resolveNotionId(ch, `fr.valeurs.${item.tense}`, tag);

  return {
    t: 'qcm',
    tag,
    q: item.q,
    o,
    a: a >= 0 ? a : 0,
    x: item.x || '',
    p: t === 4 ? 2 : 1,
    tier: t,
    notionId,
    gen: 'frval'
  };
}

// ============================================================================
// 10 & 11. `en_false_friends` & `es_false_friends` — False Friends Generators
// ============================================================================

function splitRealTranslationAccepted(rawTranslation, lang) {
  const s = String(rawTranslation ?? '').trim();
  if (!s) return [];
  const parts = s.split(/[\/,;]/).map((p) => p.trim()).filter(Boolean);
  const out = [];
  const seen = new Set();
  const add = (val) => {
    const trimmed = String(val ?? '').trim();
    const k = normalizeText(trimmed);
    if (trimmed && !seen.has(k)) {
      seen.add(k);
      out.push(trimmed);
    }
  };
  add(s);
  for (const p of parts) {
    add(p);
    const stripped =
      lang === 'en'
        ? p.replace(/^(?:to|the|a|an)\s+/i, '')
        : p.replace(/^(?:el|la|los|las|un|una)\s+/i, '');
    if (stripped !== p) add(stripped);
  }
  return out;
}

function buildFalseFriendQuestion(lang, genName, R, ch, tier = 2, langData = null) {
  const rng = ensureRng(R);
  const t = clampTier(tier);
  const ld = resolveLangData(langData);
  const pool = Array.isArray(ld.vocabSrs?.falseFriends?.[lang])
    ? ld.vocabSrs.falseFriends[lang].filter((it) => isPlainObject(it) && it.word)
    : [];
  if (pool.length === 0) return null;

  const item = rng.pick(pool);
  if (!item) return null;

  const langLabel = lang === 'en' ? 'anglais' : 'espagnol';
  const tag = `Faux-amis (${langLabel})`;
  const notionId = resolveNotionId(ch, `${lang}.false_friends`, tag);
  const x = `Piège faux-ami : <b>${item.word}</b> signifie « <b>${item.realMeaningFr}</b> » (et NON « ${item.falseFriendFr} », qui se dit <b>${item.realTranslation}</b>). ${item.trapNote || ''} Ex. : <i>${item.example || ''}</i>`.trim();

  if (t === 4) {
    return {
      t: 'text',
      tag,
      q: `Ne tombe pas dans le faux-ami « <b>${item.word}</b> » ! Comment traduit-on réellement <b>« ${item.falseFriendFr} »</b> en ${langLabel} ?`,
      a: splitRealTranslationAccepted(item.realTranslation, lang),
      x,
      p: 2,
      tier: 4,
      notionId,
      gen: genName
    };
  }

  if (t === 3) {
    const others = rng
      .shuffle(pool.filter((o) => o.id !== item.id))
      .map((o) => o.realTranslation);
    return buildQcm(rng, {
      q: `Comment traduit-on le mot français <b>« ${item.falseFriendFr} »</b> en ${langLabel} (sans tomber dans le faux-ami « ${item.word} ») ?`,
      good: item.realTranslation,
      distractors: [item.word, ...others],
      x,
      tag,
      tier: 3,
      notionId,
      gen: genName,
      p: 1
    });
  }

  const others = rng
    .shuffle(pool.filter((o) => o.id !== item.id))
    .map((o) => o.realMeaningFr);
  const qPrompt =
    t === 1
      ? `Attention au faux-ami ! Que signifie réellement le mot ${langLabel} <b>« ${item.word} »</b> ?`
      : `Dans la phrase « <i>${item.example || item.word}</i> », que signifie <b>${item.word}</b> ?`;

  return buildQcm(rng, {
    q: qPrompt,
    good: item.realMeaningFr,
    distractors: [item.falseFriendFr, ...others],
    x,
    tag,
    tier: t,
    notionId,
    gen: genName,
    p: 1
  });
}

function en_false_friends(R, arg, ch, tier = 2, langData = null) {
  return buildFalseFriendQuestion('en', 'en_false_friends', R, ch, tier, langData);
}

function es_false_friends(R, arg, ch, tier = 2, langData = null) {
  return buildFalseFriendQuestion('es', 'es_false_friends', R, ch, tier, langData);
}

// ============================================================================
// 12. `connectors` — Logical Connectors Generator (FR, EN, ES)
// ============================================================================

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function maskConnectorInSentence(connectorText, exampleStr) {
  if (typeof connectorText !== 'string' || typeof exampleStr !== 'string') return null;
  const cleanText = connectorText.replace(/\s*\([^)]*\)/g, '').trim();
  if (!cleanText || cleanText.includes('...')) return null;

  const branches = cleanText.split('/').map((b) => b.trim()).filter(Boolean);
  for (const branch of branches) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRegex(branch)})(?=$|[^\\p{L}\\p{N}])`, 'iu');
    if (re.test(exampleStr)) {
      return exampleStr.replace(re, '$1___');
    }
    if (/que$/i.test(branch)) {
      const stem = branch.slice(0, -3);
      const elidedRe = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRegex(stem)}qu['’])(?=[\\p{L}])`, 'iu');
      if (elidedRe.test(exampleStr)) {
        return exampleStr.replace(elidedRe, '$1___ ');
      }
    }
  }
  return null;
}

function connectors(R, arg, ch, tier = 2, langData = null) {
  const rng = ensureRng(R);
  const t = clampTier(tier);
  const ld = resolveLangData(langData);
  const connData = ld.vocabSrs?.connectors;
  if (!isPlainObject(connData)) return null;

  let lang = 'fr';
  let fnFilter = null;
  if (typeof arg === 'string' && arg.trim()) {
    const parts = arg.trim().toLowerCase().split('.');
    if (parts[0] === 'fr' || parts[0] === 'en' || parts[0] === 'es') {
      lang = parts[0];
      if (parts[1]) fnFilter = parts[1];
    } else {
      fnFilter = parts[0];
    }
  } else if (isPlainObject(ch)) {
    const sid = String(ch.sid || ch.subjectId || '').toLowerCase();
    if (sid === 'en' || sid === 'es' || sid === 'fr') {
      lang = sid;
    }
  }

  const allList = Array.isArray(connData[lang]) ? connData[lang] : [];
  if (allList.length === 0) return null;

  const functions = Array.isArray(connData.functions) ? connData.functions : [];
  const fnLabelMap = new Map(functions.map((f) => [f.id, f.label || f.id]));

  let pool = fnFilter ? allList.filter((c) => c && c.fn === fnFilter) : allList;
  if (pool.length === 0) pool = allList;
  pool = filterByTierLevels(pool, t, (c) => c.level || '4e');

  const c = rng.pick(pool);
  if (!c) return null;

  const fnLabel = fnLabelMap.get(c.fn) || c.fn;
  const langLabel = lang === 'en' ? 'anglais' : lang === 'es' ? 'espagnol' : 'français';
  const tag = `Connecteurs logiques (${langLabel})`;
  const notionId = resolveNotionId(ch, `${lang}.connectors`, tag);
  const x = `<b>${c.text}</b> (${fnLabel}${c.fr && lang !== 'fr' ? ` — ${c.fr}` : ''}). Ex. : <i>${c.example || ''}</i>`;

  if (t === 1) {
    const otherFnLabels = rng
      .shuffle(functions.filter((f) => f.id !== c.fn))
      .map((f) => f.label || f.id);
    return buildQcm(rng, {
      q: `Quelle fonction logique exprime le connecteur <b>« ${c.text} »</b>${
        c.fr && lang !== 'fr' ? ` (${c.fr})` : ''
      } ?`,
      good: fnLabel,
      distractors: otherFnLabels,
      x,
      tag,
      tier: 1,
      notionId,
      gen: 'connectors',
      p: 1
    });
  }

  const diffFnConnectors = rng
    .shuffle(allList.filter((other) => other.fn !== c.fn && other.id !== c.id))
    .map((other) => other.text);

  if (t === 2) {
    const blanked = maskConnectorInSentence(c.text, c.example);
    if (blanked) {
      return buildQcm(rng, {
        q: `Complète avec le connecteur logique exprimant <b>${fnLabel.toLowerCase()}</b> :<br>« ${blanked} »`,
        good: c.text,
        distractors: diffFnConnectors,
        x,
        tag,
        tier: 2,
        notionId,
        gen: 'connectors',
        p: 1
      });
    }
    return buildQcm(rng, {
      q: `Quel connecteur exprime <b>${fnLabel.toLowerCase()}</b> ?`,
      good: c.text,
      distractors: diffFnConnectors,
      x,
      tag,
      tier: 2,
      notionId,
      gen: 'connectors',
      p: 1
    });
  }

  if (t === 3) {
    if (lang !== 'fr' && c.fr) {
      return buildQcm(rng, {
        q: `Quel connecteur ${langLabel} signifie <b>« ${c.fr} »</b> (${fnLabel.toLowerCase()}) ?`,
        good: c.text,
        distractors: diffFnConnectors,
        x,
        tag,
        tier: 3,
        notionId,
        gen: 'connectors',
        p: 1
      });
    }
    const blanked = maskConnectorInSentence(c.text, c.example);
    return buildQcm(rng, {
      q: blanked
        ? `Choisis le connecteur logique adapté (${fnLabel.toLowerCase()}) :<br>« ${blanked} »`
        : `Choisis le connecteur logique exprimant <b>${fnLabel.toLowerCase()}</b> :`,
      good: c.text,
      distractors: diffFnConnectors,
      x,
      tag,
      tier: 3,
      notionId,
      gen: 'connectors',
      p: 1
    });
  }

  // Tier 4: active text production
  const sameFnConnectors = allList.filter((other) => other.fn === c.fn);
  const accepted = [];
  const seen = new Set();
  const addAcc = (val) => {
    const clean = String(val ?? '')
      .replace(/\s*\([^)]*\)/g, '')
      .trim();
    for (const part of splitAlts(clean)) {
      const k = normalizeText(part);
      if (part && !seen.has(k)) {
        seen.add(k);
        accepted.push(part);
      }
    }
  };
  addAcc(c.text);
  for (const syn of sameFnConnectors) {
    addAcc(syn.text);
  }

  const blanked = maskConnectorInSentence(c.text, c.example);
  const qPrompt =
    lang !== 'fr' && c.fr
      ? `Donne un connecteur logique en ${langLabel} pour exprimer <b>${fnLabel.toLowerCase()}</b> (équivalent de « <b>${c.fr}</b> ») :`
      : blanked
        ? `Complète avec un connecteur logique exprimant <b>${fnLabel.toLowerCase()}</b> :<br>« ${blanked} »`
        : `Donne un connecteur logique en français exprimant <b>${fnLabel.toLowerCase()}</b> :`;

  return {
    t: 'text',
    tag,
    q: qPrompt,
    a: accepted,
    x,
    p: 2,
    tier: 4,
    notionId,
    gen: 'connectors'
  };
}

// ============================================================================
// REGISTRY & BOOTSTRAP WIRING
// ============================================================================

const LANGUAGE_GENERATORS = Object.freeze({
  frconj,
  esconj,
  enirr,
  enirr_ctx,
  vocab,
  engram,
  esgram,
  frgram,
  frval,
  en_false_friends,
  es_false_friends,
  connectors
});

/**
 * Register all 12 canonical language generators into M4's generator registry.
 * Accepts either a `(name, fn)` function or an object exposing `.registerGenerator(name, fn)`.
 */
function registerLanguageGenerators(registerFn, langDataProvider = null) {
  const registrar =
    typeof registerFn === 'function'
      ? registerFn
      : isPlainObject(registerFn) && typeof registerFn.registerGenerator === 'function'
        ? (name, fn) => registerFn.registerGenerator(name, fn)
        : null;

  if (!registrar) return [];

  const resolveProviderData = (explicitData) => {
    if (isPlainObject(explicitData)) return explicitData;
    if (typeof langDataProvider === 'function') {
      const provided = langDataProvider();
      if (isPlainObject(provided)) return provided;
    } else if (isPlainObject(langDataProvider)) {
      return langDataProvider;
    }
    return getLanguageData();
  };

  const registeredKeys = [];
  for (const [name, genFn] of Object.entries(LANGUAGE_GENERATORS)) {
    const wrapped = (R, arg, ch, tier = 2, explicitData = null) =>
      genFn(R, arg, ch, tier, resolveProviderData(explicitData));
    registrar(name, wrapped);
    registeredKeys.push(name);
  }
  return registeredKeys;
}

export { frconj, esconj, enirr, enirr_ctx, vocab, engram, esgram, frgram, frval, en_false_friends, es_false_friends, connectors, LANGUAGE_GENERATORS, registerLanguageGenerators };
