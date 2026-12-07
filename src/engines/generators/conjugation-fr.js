import { getLanguageBank } from '../../data/registry';
import { normalizeText } from '../../core/grading';

function getLanguageData() {
  return getLanguageBank();
}

/**
 * French 11-tense conjugation engine (`conjugation-fr.js`).
 * Pure, deterministic, zero-M4-dependency ESM module adhering to the strict immutable ESM subset.
 */



const FR_TENSES = Object.freeze([
  Object.freeze({
    id: 'present',
    label: "Présent de l'indicatif",
    group: 'Indicatif (simple)',
    description: 'Action actuelle, vérité générale, habitude ou narration vive.'
  }),
  Object.freeze({
    id: 'imparfait',
    label: 'Imparfait',
    group: 'Indicatif (simple)',
    description: "Description, habitude ou arrière-plan d'un récit au passé."
  }),
  Object.freeze({
    id: 'futur',
    label: 'Futur simple',
    group: 'Indicatif (simple)',
    description: 'Action à venir, prévision ou ordre atténué.'
  }),
  Object.freeze({
    id: 'passe_compose',
    label: 'Passé composé',
    group: 'Indicatif (composé)',
    description: 'Action passée achevée ou antérieure au présent.'
  }),
  Object.freeze({
    id: 'plus_que_parfait',
    label: 'Plus-que-parfait',
    group: 'Indicatif (composé)',
    description: 'Action antérieure à une autre action passée.'
  }),
  Object.freeze({
    id: 'passe_simple',
    label: 'Passé simple',
    group: 'Indicatif (simple)',
    description: 'Action ponctuelle, soudaine ou de premier plan dans le récit littéraire.'
  }),
  Object.freeze({
    id: 'futur_anterieur',
    label: 'Futur antérieur',
    group: 'Indicatif (composé)',
    description: 'Action future achevée avant une autre action future.'
  }),
  Object.freeze({
    id: 'conditionnel',
    label: 'Conditionnel présent',
    group: 'Conditionnel',
    description: 'Hypothèse, politesse/atténuation ou futur dans le passé.'
  }),
  Object.freeze({
    id: 'conditionnel_passe',
    label: 'Conditionnel passé',
    group: 'Conditionnel',
    description: 'Regret, reproche, fait incertain ou irréel du passé.'
  }),
  Object.freeze({
    id: 'subjonctif',
    label: 'Subjonctif présent',
    group: 'Subjonctif',
    description: 'Souhait, doute, obligation, sentiment ou but (après que).'
  }),
  Object.freeze({
    id: 'imperatif',
    label: 'Impératif présent',
    group: 'Impératif',
    description: 'Ordre, conseil ou défense (3 personnes : tu, nous, vous, sans pronom sujet).'
  })
]);

const FR_PRONOUNS = Object.freeze([
  'je',
  'tu',
  'il/elle/on',
  'nous',
  'vous',
  'ils/elles'
]);

const FR_IMPERATIVE_PERSONS = Object.freeze(['tu', 'nous', 'vous']);

const VALID_FR_TENSE_IDS = new Set(FR_TENSES.map((t) => t.id));
const FR_REFL_CLITICS = Object.freeze(['me', 'te', 'se', 'nous', 'vous', 'se']);
const FR_VOWEL_RE = /^[aeiouyàâäéèêëîïôöùûüœæ]/i;
const FR_H_RE = /^h/i;

const ASPIRATED_H_FALLBACK = new Set([
  'hair',
  'hurler',
  'hasarder',
  'hater',
  'hausser',
  'heurter',
  'hisser',
  'hocher',
  'honnir',
  'huer',
  'harceler',
  'hacher',
  'hanter',
  'herisser',
  'humer'
]);

const FR_AUX_FORMS = Object.freeze({
  avoir: Object.freeze({
    present: Object.freeze(['ai', 'as', 'a', 'avons', 'avez', 'ont']),
    imparfait: Object.freeze(['avais', 'avais', 'avait', 'avions', 'aviez', 'avaient']),
    futur: Object.freeze(['aurai', 'auras', 'aura', 'aurons', 'aurez', 'auront']),
    conditionnel: Object.freeze(['aurais', 'aurais', 'aurait', 'aurions', 'auriez', 'auraient'])
  }),
  etre: Object.freeze({
    present: Object.freeze(['suis', 'es', 'est', 'sommes', 'êtes', 'sont']),
    imparfait: Object.freeze(['étais', 'étais', 'était', 'étions', 'étiez', 'étaient']),
    futur: Object.freeze(['serai', 'seras', 'sera', 'serons', 'serez', 'seront']),
    conditionnel: Object.freeze(['serais', 'serais', 'serait', 'serions', 'seriez', 'seraient'])
  })
});

const COMPOUND_AUX_TENSE_MAP = Object.freeze({
  passe_compose: 'present',
  plus_que_parfait: 'imparfait',
  futur_anterieur: 'futur',
  conditionnel_passe: 'conditionnel'
});

const frVerbIndexCache = new WeakMap();

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function resolveFrData(data) {
  if (data !== undefined && data !== null) {
    if (isPlainObject(data)) {
      if (Array.isArray(data.verbs)) return data;
      if (isPlainObject(data.conjugationFr) && Array.isArray(data.conjugationFr.verbs)) {
        return data.conjugationFr;
      }
    }
    return null;
  }
  const globalLang = getLanguageData();
  if (isPlainObject(globalLang) && isPlainObject(globalLang.conjugationFr)) {
    return globalLang.conjugationFr;
  }
  return null;
}

function getVerbLookupMap(verbs) {
  let map = frVerbIndexCache.get(verbs);
  if (map) return map;
  map = new Map();
  for (const v of verbs) {
    if (!isPlainObject(v)) continue;
    if (typeof v.id === 'string' && v.id) {
      const idKey = v.id.trim().toLowerCase();
      map.set(idKey, v);
      map.set(normalizeText(idKey), v);
    }
    if (typeof v.inf === 'string' && v.inf) {
      const infRaw = v.inf.trim().toLowerCase();
      const infStraight = infRaw.replace(/[’‘`´ʼ]/g, "'");
      map.set(infRaw, v);
      map.set(infStraight, v);
      map.set(normalizeText(infStraight), v);
    }
  }
  frVerbIndexCache.set(verbs, map);
  return map;
}

/**
 * List all French verbs from the provided dataset (or global content index fallback).
 */
function listFrVerbs(data) {
  const resolved = resolveFrData(data);
  if (!resolved || !Array.isArray(resolved.verbs)) return [];
  return resolved.verbs.map((v) => ({ ...v }));
}

/**
 * Resolve a French verb descriptor by object, `inf`, `id`, or accent-normalized key.
 */
function getFrVerb(verb, data) {
  if (isPlainObject(verb) && typeof verb.inf === 'string') {
    return verb;
  }
  if (typeof verb !== 'string' || !verb.trim()) return null;
  const resolved = resolveFrData(data);
  if (!resolved || !Array.isArray(resolved.verbs)) return null;
  const map = getVerbLookupMap(resolved.verbs);
  const raw = verb.trim().toLowerCase();
  const straight = raw.replace(/[’‘`´ʼ]/g, "'");
  return map.get(raw) || map.get(straight) || map.get(normalizeText(straight)) || null;
}

function shouldElideFr(rawForm, aspiratedH = false) {
  const s = String(rawForm ?? '').trim();
  if (!s) return false;
  if (FR_VOWEL_RE.test(s)) return true;
  if (FR_H_RE.test(s)) return !aspiratedH;
  return false;
}

function resolveAspiratedH(verb, data) {
  if (isPlainObject(verb)) {
    return Boolean(verb.aspiratedH);
  }
  if (typeof verb === 'string' && verb.trim()) {
    const found = getFrVerb(verb, data);
    if (found) return Boolean(found.aspiratedH);
    return ASPIRATED_H_FALLBACK.has(normalizeText(verb));
  }
  return false;
}

/**
 * Compute the exact French subject pronoun (with elision `j'` vs `je` for aspirated-h verbs,
 * `que `/`qu'` prefix for `subjonctif`, and `""` for `imperatif`).
 */
function frPronoun(personIdx, form = '', verb = null, tense = null) {
  if (tense === 'imperatif') return '';
  if (!Number.isInteger(personIdx) || personIdx < 0 || personIdx >= FR_PRONOUNS.length) {
    return '';
  }
  const aspiratedH = resolveAspiratedH(verb);
  let pron = FR_PRONOUNS[personIdx];
  if (personIdx === 0 && shouldElideFr(form, aspiratedH)) {
    pron = "j'";
  }
  if (tense === 'subjonctif') {
    if (FR_VOWEL_RE.test(pron)) {
      return `qu'${pron}`;
    }
    return `que ${pron}`;
  }
  return pron;
}

function baseInf(v) {
  const inf = String(v.inf || '').trim();
  if (!v.pronominal) return inf;
  return inf.replace(/^(?:se\s+|s['’])/i, '');
}

function fixGroup1Stem(stem, ending) {
  if (stem.endsWith('g') && /^[aoâ]/.test(ending)) {
    return `${stem}e${ending}`;
  }
  if (stem.endsWith('c') && /^[aoâ]/.test(ending)) {
    return `${stem.slice(0, -1)}ç${ending}`;
  }
  return `${stem}${ending}`;
}

function attachFrReflexive(personIdx, rawForm, aspiratedH = false) {
  const clitic = FR_REFL_CLITICS[personIdx];
  if (personIdx === 3 || personIdx === 4) {
    return `${clitic} ${rawForm}`;
  }
  if (shouldElideFr(rawForm, aspiratedH)) {
    return `${clitic[0]}'${rawForm}`;
  }
  return `${clitic} ${rawForm}`;
}

function computeRawPresent(v) {
  if (Array.isArray(v.pres) && v.pres.length === 6) {
    return v.pres.slice();
  }
  const bInf = baseInf(v);
  const st = bInf.slice(0, -2);
  if (v.group === 2) {
    return ['is', 'is', 'it', 'issons', 'issez', 'issent'].map((e) => st + e);
  }
  return ['e', 'es', 'e', 'ons', 'ez', 'ent'].map((e) => fixGroup1Stem(st, e));
}

function computeImpStem(v, rawPres) {
  if (typeof v.impStem === 'string' && v.impStem) {
    return v.impStem;
  }
  return rawPres[3].replace(/ons$/, '');
}

function computeRawImparfait(v, rawPres) {
  const impStem = computeImpStem(v, rawPres);
  const impStemBeforeI = impStem.replace(/ge$/, 'g').replace(/ç$/, 'c');
  return ['ais', 'ais', 'ait', 'ions', 'iez', 'aient'].map((e) =>
    (e[0] === 'i' ? impStemBeforeI : impStem) + e
  );
}

function computeFutStem(v) {
  if (typeof v.futStem === 'string' && v.futStem) {
    return v.futStem;
  }
  return baseInf(v).replace(/re$/, 'r');
}

function computeRawPasseSimple(v) {
  if (Array.isArray(v.ps)) {
    if (v.ps.length === 6) {
      return v.ps.slice();
    }
    const [st, ty] = v.ps;
    if (ty === 'a') {
      return ['ai', 'as', 'a', 'âmes', 'âtes', 'èrent'].map((e) => fixGroup1Stem(st, e));
    }
    if (ty === 'i') {
      return ['is', 'is', 'it', 'îmes', 'îtes', 'irent'].map((e) => st + e);
    }
    if (ty === 'u') {
      return ['us', 'us', 'ut', 'ûmes', 'ûtes', 'urent'].map((e) => st + e);
    }
    if (ty === 'in') {
      return ['ins', 'ins', 'int', 'înmes', 'întes', 'inrent'].map((e) => st + e);
    }
  }
  const bInf = baseInf(v);
  const st = bInf.slice(0, -2);
  if (v.group === 2) {
    return ['is', 'is', 'it', 'îmes', 'îtes', 'irent'].map((e) => st + e);
  }
  return ['ai', 'as', 'a', 'âmes', 'âtes', 'èrent'].map((e) => fixGroup1Stem(st, e));
}

function computeRawSubjonctif(v, rawPres) {
  if (Array.isArray(v.subj) && v.subj.length === 6) {
    return v.subj.slice();
  }
  const s3 = rawPres[5].replace(/ent$/, '');
  const impStem = computeImpStem(v, rawPres);
  const s1 = impStem.replace(/ge$/, 'g').replace(/ç$/, 'c');
  return [`${s3}e`, `${s3}es`, `${s3}e`, `${s1}ions`, `${s1}iez`, `${s3}ent`];
}

function computeParticiple(v) {
  if (typeof v.pp === 'string' && v.pp) return v.pp;
  const st = baseInf(v).slice(0, -2);
  return v.group === 2 ? `${st}i` : `${st}é`;
}

function pluralizeParticipleMasc(pp) {
  if (pp.endsWith('s') || pp.endsWith('x')) return pp;
  return `${pp}s`;
}

/**
 * Return the full paradigm array for `(verb, tense)` (6 strings for standard tenses,
 * 3 strings `[tu, nous, vous]` for `imperatif`), or `null` if unknown or defective.
 */
function conjugateFrFull(verb, tense, data) {
  if (typeof tense !== 'string' || !VALID_FR_TENSE_IDS.has(tense)) {
    return null;
  }
  const v = getFrVerb(verb, data);
  if (!v) return null;

  const isPron = Boolean(v.pronominal);
  const aspH = Boolean(v.aspiratedH);
  const wrapSimple = (forms) =>
    isPron ? forms.map((f, i) => attachFrReflexive(i, f, aspH)) : forms;

  if (tense === 'imperatif') {
    if (v.imper === null) return null;
    if (Array.isArray(v.imper) && v.imper.length === 3) {
      return v.imper.slice();
    }
    const rawPres = computeRawPresent(v);
    const tuForm =
      v.group === 1 && rawPres[1].endsWith('s') ? rawPres[1].slice(0, -1) : rawPres[1];
    const baseForms = [tuForm, rawPres[3], rawPres[4]];
    if (isPron) {
      return [`${baseForms[0]}-toi`, `${baseForms[1]}-nous`, `${baseForms[2]}-vous`];
    }
    return baseForms;
  }

  const rawPres = computeRawPresent(v);

  if (tense === 'present') {
    return wrapSimple(rawPres);
  }
  if (tense === 'imparfait') {
    return wrapSimple(computeRawImparfait(v, rawPres));
  }
  if (tense === 'futur') {
    const fStem = computeFutStem(v);
    return wrapSimple(['ai', 'as', 'a', 'ons', 'ez', 'ont'].map((e) => fStem + e));
  }
  if (tense === 'conditionnel') {
    const fStem = computeFutStem(v);
    return wrapSimple(['ais', 'ais', 'ait', 'ions', 'iez', 'aient'].map((e) => fStem + e));
  }
  if (tense === 'passe_simple') {
    return wrapSimple(computeRawPasseSimple(v));
  }
  if (tense === 'subjonctif') {
    return wrapSimple(computeRawSubjonctif(v, rawPres));
  }

  const auxTense = COMPOUND_AUX_TENSE_MAP[tense];
  if (auxTense) {
    const usesEtre = v.aux === 'être' || isPron;
    const auxTable = usesEtre ? FR_AUX_FORMS.etre[auxTense] : FR_AUX_FORMS.avoir[auxTense];
    const pp = computeParticiple(v);
    const ppPlural = usesEtre ? pluralizeParticipleMasc(pp) : pp;
    const rawCompound = auxTable.map((auxForm, idx) =>
      `${auxForm} ${idx >= 3 ? ppPlural : pp}`
    );
    return isPron
      ? rawCompound.map((f, idx) => attachFrReflexive(idx, f, false))
      : rawCompound;
  }

  return null;
}

/**
 * Conjugate a single person (`0..5` for standard tenses, `0..2` for `imperatif`)
 * or return `null` if out of range / defective / unknown.
 */
function conjugateFr(verb, tense, personIdx, data) {
  if (!Number.isInteger(personIdx) || personIdx < 0) return null;
  const forms = conjugateFrFull(verb, tense, data);
  if (!Array.isArray(forms) || personIdx >= forms.length) return null;
  return forms[personIdx];
}

/**
 * Return all accepted gender/number agreement forms for `(verb, tense, personIdx)`.
 * Particularly useful for `être` and pronominal compound tenses (`suis allé` / `suis allée`,
 * `nous sommes assis` / `nous sommes assises` without double-s `*assiss`).
 */
function frAcceptableForms(verb, tense, personIdx, data) {
  const canonical = conjugateFr(verb, tense, personIdx, data);
  if (canonical === null) return [];
  const v = getFrVerb(verb, data);
  if (!v) return [canonical];

  const auxTense = COMPOUND_AUX_TENSE_MAP[tense];
  const isPron = Boolean(v.pronominal);
  const usesEtre = v.aux === 'être' || isPron;
  if (!auxTense || !usesEtre) {
    return [canonical];
  }

  const auxForm = FR_AUX_FORMS.etre[auxTense][personIdx];
  const ppMascSg = computeParticiple(v);
  const ppFemSg = `${ppMascSg}e`;
  const ppMascPl = pluralizeParticipleMasc(ppMascSg);
  const ppFemPl = `${ppFemSg}s`;

  let candidatePPs;
  if (personIdx < 3) {
    candidatePPs = [ppMascSg, ppFemSg];
  } else if (personIdx === 4) {
    // `vous` can be plural or polite singular
    candidatePPs = [ppMascPl, ppFemPl, ppMascSg, ppFemSg];
  } else {
    candidatePPs = [ppMascPl, ppFemPl];
  }

  const out = [];
  const seen = new Set();
  for (const ppVariant of candidatePPs) {
    const raw = `${auxForm} ${ppVariant}`;
    const full = isPron ? attachFrReflexive(personIdx, raw, false) : raw;
    if (!seen.has(full)) {
      seen.add(full);
      out.push(full);
    }
  }
  return out;
}

export { FR_TENSES, FR_PRONOUNS, FR_IMPERATIVE_PERSONS, listFrVerbs, getFrVerb, frPronoun, conjugateFrFull, conjugateFr, frAcceptableForms };
