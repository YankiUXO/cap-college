import { getLanguageBank } from '../../data/registry';
import { normalizeText } from '../../core/grading';

function getLanguageData() {
  return getLanguageBank();
}

/**
 * Spanish 10-tense conjugation engine (`conjugation-es.js`).
 * Pure, deterministic, zero-M4-dependency ESM module adhering to the strict immutable ESM subset.
 */



const ES_TENSES = Object.freeze([
  Object.freeze({
    id: 'presente',
    label: 'Presente de indicativo',
    group: 'Indicativo',
    description: 'Action actuelle, habitude ou vérité générale.'
  }),
  Object.freeze({
    id: 'preterito_perfecto',
    label: 'Pretérito perfecto',
    group: 'Indicativo',
    description: 'Passé récent ou lié au présent (hoy, esta semana, ya, nunca) : haber + participe passé.'
  }),
  Object.freeze({
    id: 'imperfecto',
    label: 'Pretérito imperfecto',
    group: 'Indicativo',
    description: 'Description, habitude ou arrière-plan dans le passé (3 seuls irréguliers : ser, ir, ver).'
  }),
  Object.freeze({
    id: 'indefinido',
    label: 'Pretérito indefinido',
    group: 'Indicativo',
    description: 'Action passée ponctuelle et révolue (ayer, el año pasado, en 2020).'
  }),
  Object.freeze({
    id: 'futuro_proximo',
    label: 'Futuro próximo',
    group: 'Perífrasis',
    description: 'Projet proche : ir a + infinitif.'
  }),
  Object.freeze({
    id: 'futuro',
    label: 'Futuro simple',
    group: 'Indicativo',
    description: "Avenir, projet ou hypothèse sur le présent (terminaisons uniques sur l'infinitif ou radical irrégulier)."
  }),
  Object.freeze({
    id: 'condicional',
    label: 'Condicional simple',
    group: 'Indicativo',
    description: 'Hypothèse, politesse, conseil ou futur dans le passé (même radical que le futur).'
  }),
  Object.freeze({
    id: 'imperativo_af',
    label: 'Imperativo afirmativo',
    group: 'Imperativo',
    description: 'Ordre ou conseil positif (5 personnes : tú, usted, nosotros, vosotros, ustedes ; enclise des pronoms).'
  }),
  Object.freeze({
    id: 'imperativo_neg',
    label: 'Imperativo negativo',
    group: 'Imperativo',
    description: 'Défense / interdiction (no + subjonctif présent sur les 5 personnes).'
  }),
  Object.freeze({
    id: 'subjuntivo',
    label: 'Presente de subjuntivo',
    group: 'Subjuntivo',
    description: 'Souhait, doute, conseil, but (para que, querer que, cuando + futur).'
  })
]);

const ES_PRONOUNS = Object.freeze([
  'yo',
  'tú',
  'él/ella/usted',
  'nosotros',
  'vosotros',
  'ellos/ellas/ustedes'
]);

const ES_IMPERATIVE_PERSONS = Object.freeze([
  'tú',
  'usted',
  'nosotros',
  'vosotros',
  'ustedes'
]);

const VALID_ES_TENSE_IDS = new Set(ES_TENSES.map((t) => t.id));
const ES_REFL_CLITICS = Object.freeze(['me', 'te', 'se', 'nos', 'os', 'se']);
const HABER_PRESENTE = Object.freeze(['he', 'has', 'ha', 'hemos', 'habéis', 'han']);
const IR_PRESENTE = Object.freeze(['voy', 'vas', 'va', 'vamos', 'vais', 'van']);

const esVerbIndexCache = new WeakMap();

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function resolveEsData(data) {
  if (data !== undefined && data !== null) {
    if (isPlainObject(data)) {
      if (Array.isArray(data.verbs)) return data;
      if (isPlainObject(data.conjugationEs) && Array.isArray(data.conjugationEs.verbs)) {
        return data.conjugationEs;
      }
    }
    return null;
  }
  const globalLang = getLanguageData();
  if (isPlainObject(globalLang) && isPlainObject(globalLang.conjugationEs)) {
    return globalLang.conjugationEs;
  }
  return null;
}

function getVerbLookupMap(verbs) {
  let map = esVerbIndexCache.get(verbs);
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
      const infKey = v.inf.trim().toLowerCase();
      map.set(infKey, v);
      map.set(normalizeText(infKey), v);
    }
  }
  esVerbIndexCache.set(verbs, map);
  return map;
}

/**
 * List all Spanish verbs from the provided dataset (or global content index fallback).
 */
function listEsVerbs(data) {
  const resolved = resolveEsData(data);
  if (!resolved || !Array.isArray(resolved.verbs)) return [];
  return resolved.verbs.map((v) => ({ ...v }));
}

/**
 * Resolve a Spanish verb descriptor by object, `inf`, `id`, or accent-normalized key.
 */
function getEsVerb(verb, data) {
  if (isPlainObject(verb) && typeof verb.inf === 'string') {
    return verb;
  }
  if (typeof verb !== 'string' || !verb.trim()) return null;
  const resolved = resolveEsData(data);
  if (!resolved || !Array.isArray(resolved.verbs)) return null;
  const map = getVerbLookupMap(resolved.verbs);
  const raw = verb.trim().toLowerCase();
  return map.get(raw) || map.get(normalizeText(raw)) || null;
}

function baseInf(v) {
  const inf = String(v.inf || '').trim();
  return v.reflexive ? inf.replace(/se$/i, '') : inf;
}

function applyStemChange(stem, sc) {
  if (typeof sc !== 'string' || !sc.includes('>')) return stem;
  const [from, to] = sc.split('>');
  if (!from || !to) return stem;
  const idx = stem.lastIndexOf(from);
  if (idx === -1) return stem;
  return `${stem.slice(0, idx)}${to}${stem.slice(idx + from.length)}`;
}

function applyArOrthoBeforeE(stem, ortho) {
  if (ortho === 'car') return stem.replace(/c$/, 'qu');
  if (ortho === 'gar') return stem.replace(/g$/, 'gu');
  if (ortho === 'zar') return stem.replace(/z$/, 'c');
  return stem;
}

function computeRawPresente(v) {
  if (Array.isArray(v.pres) && v.pres.length === 6) {
    return v.pres.slice();
  }
  const bInf = baseInf(v);
  const stem = bInf.slice(0, -2);
  let boot = v.stemChange ? applyStemChange(stem, v.stemChange) : stem;
  if (v.ortho === 'uir') {
    boot = `${boot}y`;
  }
  const endings =
    v.group === 'ar'
      ? ['o', 'as', 'a', 'amos', 'áis', 'an']
      : v.group === 'er'
        ? ['o', 'es', 'e', 'emos', 'éis', 'en']
        : ['o', 'es', 'e', 'imos', 'ís', 'en'];

  const raw = endings.map((e, i) => `${i === 3 || i === 4 ? stem : boot}${e}`);
  if (v.ortho === 'guir') {
    raw[0] = `${boot.replace(/gu$/, 'g')}o`;
  } else if (v.ortho === 'gir') {
    raw[0] = `${boot.replace(/g$/, 'j')}o`;
  }
  if (typeof v.yo === 'string' && v.yo) {
    raw[0] = v.yo;
  }
  return raw;
}

function computeRawImperfecto(v) {
  if (Array.isArray(v.imperf) && v.imperf.length === 6) {
    return v.imperf.slice();
  }
  const stem = baseInf(v).slice(0, -2);
  const endings =
    v.group === 'ar'
      ? ['aba', 'abas', 'aba', 'ábamos', 'abais', 'aban']
      : ['ía', 'ías', 'ía', 'íamos', 'íais', 'ían'];
  return endings.map((e) => `${stem}${e}`);
}

function computeRawIndefinido(v) {
  if (Array.isArray(v.pret) && v.pret.length === 6) {
    return v.pret.slice();
  }
  if (typeof v.pretStem === 'string' && v.pretStem) {
    const thirdPlural = v.pretStem.endsWith('j') ? 'eron' : 'ieron';
    const raw = ['e', 'iste', 'o', 'imos', 'isteis', thirdPlural].map(
      (e) => `${v.pretStem}${e}`
    );
    if (typeof v.pret3s === 'string' && v.pret3s) {
      raw[2] = v.pret3s;
    }
    return raw;
  }

  const stem = baseInf(v).slice(0, -2);
  const endings =
    v.group === 'ar'
      ? ['é', 'aste', 'ó', 'amos', 'asteis', 'aron']
      : ['í', 'iste', 'ió', 'imos', 'isteis', 'ieron'];
  const raw = endings.map((e) => `${stem}${e}`);

  if (v.group === 'ar' && v.ortho) {
    raw[0] = `${applyArOrthoBeforeE(stem, v.ortho)}é`;
  }

  if (v.group === 'ir' && v.stemChange) {
    const raiseRule = v.stemChange === 'o>ue' ? 'o>u' : 'e>i';
    const raisedStem = applyStemChange(stem, raiseRule);
    raw[2] = `${raisedStem}ió`;
    raw[5] = `${raisedStem}ieron`;
  }

  return raw;
}

function computeRawSubjuntivo(v, rawPres) {
  if (Array.isArray(v.subj) && v.subj.length === 6) {
    return v.subj.slice();
  }
  const stem = baseInf(v).slice(0, -2);
  const yoStem = rawPres[0].replace(/o$/, '');
  const bootStem =
    v.group === 'ar' ? applyArOrthoBeforeE(yoStem, v.ortho) : yoStem;

  let nvStem = bootStem;
  if (!v.yo && !v.pres && v.stemChange) {
    if (v.group === 'ir') {
      const raiseRule = v.stemChange === 'o>ue' ? 'o>u' : 'e>i';
      let raised = applyStemChange(stem, raiseRule);
      if (v.ortho === 'guir') {
        raised = raised.replace(/gu$/, 'g');
      } else if (v.ortho === 'gir') {
        raised = raised.replace(/g$/, 'j');
      }
      nvStem = raised;
    } else {
      nvStem = v.group === 'ar' ? applyArOrthoBeforeE(stem, v.ortho) : stem;
    }
  }

  const endings =
    v.group === 'ar'
      ? ['e', 'es', 'e', 'emos', 'éis', 'en']
      : ['a', 'as', 'a', 'amos', 'áis', 'an'];

  return endings.map((e, i) => `${i === 3 || i === 4 ? nvStem : bootStem}${e}`);
}

/**
 * Return the full paradigm array for `(verb, tense)` (6 strings for standard tenses,
 * 5 strings `[tú, usted, nosotros, vosotros, ustedes]` for `imperativo_af` & `imperativo_neg`),
 * or `null` if unknown or defective (`haber` at imperatives).
 */
function conjugateEsFull(verb, tense, data) {
  if (typeof tense !== 'string' || !VALID_ES_TENSE_IDS.has(tense)) {
    return null;
  }
  const v = getEsVerb(verb, data);
  if (!v) return null;

  const isRefl = Boolean(v.reflexive);
  const bInf = baseInf(v);
  const stem = bInf.slice(0, -2);
  const wrapRefl = (forms) =>
    isRefl ? forms.map((f, i) => `${ES_REFL_CLITICS[i]} ${f}`) : forms;

  if (tense === 'imperativo_af') {
    if (v.impAf === null) return null;
    if (Array.isArray(v.impAf) && v.impAf.length === 5) {
      return v.impAf.slice();
    }
    const rawPres = computeRawPresente(v);
    const rawSubj = computeRawSubjuntivo(v, rawPres);
    const tuForm =
      typeof v.impTu === 'string' && v.impTu ? v.impTu : rawPres[2];
    const vosForm = `${bInf.slice(0, -1)}d`;
    return [tuForm, rawSubj[2], rawSubj[3], vosForm, rawSubj[5]];
  }

  if (tense === 'imperativo_neg') {
    if (v.impAf === null) return null;
    const rawPres = computeRawPresente(v);
    const subjWrapped = wrapRefl(computeRawSubjuntivo(v, rawPres));
    return [1, 2, 3, 4, 5].map((i) => `no ${subjWrapped[i]}`);
  }

  const rawPres = computeRawPresente(v);

  if (tense === 'presente') {
    return wrapRefl(rawPres);
  }
  if (tense === 'preterito_perfecto') {
    const pp =
      typeof v.pp === 'string' && v.pp
        ? v.pp
        : `${stem}${v.group === 'ar' ? 'ado' : 'ido'}`;
    return wrapRefl(HABER_PRESENTE.map((aux) => `${aux} ${pp}`));
  }
  if (tense === 'imperfecto') {
    return wrapRefl(computeRawImperfecto(v));
  }
  if (tense === 'indefinido') {
    return wrapRefl(computeRawIndefinido(v));
  }
  if (tense === 'futuro_proximo') {
    return wrapRefl(IR_PRESENTE.map((irForm) => `${irForm} a ${bInf}`));
  }
  if (tense === 'futuro') {
    const fStem =
      typeof v.futStem === 'string' && v.futStem ? v.futStem : bInf;
    return wrapRefl(['é', 'ás', 'á', 'emos', 'éis', 'án'].map((e) => `${fStem}${e}`));
  }
  if (tense === 'condicional') {
    const fStem =
      typeof v.futStem === 'string' && v.futStem ? v.futStem : bInf;
    return wrapRefl(
      ['ía', 'ías', 'ía', 'íamos', 'íais', 'ían'].map((e) => `${fStem}${e}`)
    );
  }
  if (tense === 'subjuntivo') {
    return wrapRefl(computeRawSubjuntivo(v, rawPres));
  }

  return null;
}

/**
 * Conjugate a single person (`0..5` for standard tenses, `0..4` for imperatives)
 * or return `null` if out of range / defective / unknown.
 */
function conjugateEs(verb, tense, personIdx, data) {
  if (!Number.isInteger(personIdx) || personIdx < 0) return null;
  const forms = conjugateEsFull(verb, tense, data);
  if (!Array.isArray(forms) || personIdx >= forms.length) return null;
  return forms[personIdx];
}

/**
 * Return all RAE-accepted forms for `(verb, tense, personIdx)`
 * (includes both proclitic `"me voy a levantar"` and enclitic `"voy a levantarme"`
 * for reflexive verbs in `futuro_proximo`).
 */
function esAcceptableForms(verb, tense, personIdx, data) {
  const canonical = conjugateEs(verb, tense, personIdx, data);
  if (canonical === null) return [];
  const v = getEsVerb(verb, data);
  if (!v) return [canonical];

  if (v.reflexive && tense === 'futuro_proximo') {
    const bInf = baseInf(v);
    const clitic = ES_REFL_CLITICS[personIdx];
    const irForm = IR_PRESENTE[personIdx];
    const enclitic = `${irForm} a ${bInf}${clitic}`;
    return canonical === enclitic ? [canonical] : [canonical, enclitic];
  }

  return [canonical];
}

export { ES_TENSES, ES_PRONOUNS, ES_IMPERATIVE_PERSONS, listEsVerbs, getEsVerb, conjugateEsFull, conjugateEs, esAcceptableForms };
