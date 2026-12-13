import { getLanguageBank } from '../data/registry';
import { normalizeText, nrm } from '../core/grading';
import { pick, shuffle } from '../core/rng';
import { FR_TENSES, FR_PRONOUNS, FR_IMPERATIVE_PERSONS, conjugateFr, conjugateFrFull, frAcceptableForms, frPronoun, listFrVerbs } from './generators/conjugation-fr.js';
import { ES_TENSES, ES_PRONOUNS, ES_IMPERATIVE_PERSONS, conjugateEs, conjugateEsFull, esAcceptableForms, listEsVerbs } from './generators/conjugation-es.js';

function getLanguageData() {
  return getLanguageBank();
}

function dayKey(d = new Date()) {
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const dt = d instanceof Date ? d : new Date(d);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(dateStr, days) {
  const [y, m, d] = dayKey(dateStr).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + Number(days || 0)));
  return dt.toISOString().slice(0, 10);
}

function daysBetween(a, b) {
  const [ya, ma, da] = dayKey(a).split('-').map(Number);
  const [yb, mb, db] = dayKey(b).split('-').map(Number);
  const ta = Date.UTC(ya, (ma || 1) - 1, da || 1);
  const tb = Date.UTC(yb, (mb || 1) - 1, db || 1);
  return Math.round((tb - ta) / 86400000);
}

/**
 * Pure orchestration engine for all 6 Special Language Modules (`language-ateliers.js`).
 * - Module 1: English Irregular Verbs (115 verbs, 8 phonetic families, Leitner SRS, 5 drill modes)
 * - Module 2: Active Grammar & Syntax (34 rules across EN/ES/FR, immediate typical-error feedback)
 * - Module 3: Multi-Tense Conjugation (FR 11 tenses + valeurs des temps, ES 10 tenses + error heatmap)
 * - Module 4: Thematic SRS Vocabulary, False Friends & Logical Connectors
 * - Module 5: Local Web Speech Audio Comprehension & Dictation Drills (100% pure, zero DOM calls)
 * - Module 6: Written Expression & Comprehension Workshop + Word Counter
 */





















const LEITNER_INTERVALS = Object.freeze([1, 3, 7, 14, 30]);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_COLLEGE_LEVELS = new Set(['6e', '5e', '4e', '3e']);

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isSafeKey(k) {
  return typeof k === 'string' && k.trim().length > 0 && !FORBIDDEN_KEYS.has(k.trim());
}

function resolveRng(rng) {
  return typeof rng === 'function' ? rng : Math.random;
}

function resolveLangData(langData) {
  if (isPlainObject(langData)) return langData;
  const fallback = getLanguageData();
  return isPlainObject(fallback) ? fallback : {};
}

function resolveTodayKey(today = null) {
  if (today !== null && today !== undefined && today !== '') {
    const k = dayKey(today);
    if (k) return k;
  }
  return dayKey(new Date());
}

function clampBox(raw) {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(1, Math.min(5, Math.trunc(n))) : 1;
}

function safeCount(raw) {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
}

function levelToTier(level) {
  if (level === '6e') return 1;
  if (level === '5e' || level === '4e') return 2;
  if (level === '3e') return 3;
  return 2;
}

function reviewLeitnerCard(card, isCorrect, today = null) {
  const todayStr = resolveTodayKey(today);
  const hasCard = isPlainObject(card);
  const curBox = hasCard ? clampBox(card.box ?? card.srsBox ?? 1) : 1;
  const prevOk = hasCard ? safeCount(card.ok) : 0;
  const prevKo = hasCard ? safeCount(card.ko) : 0;
  const correct = Boolean(isCorrect);
  const box = correct ? Math.min(5, curBox + 1) : 1;
  const ok = correct ? prevOk + 1 : prevOk;
  const ko = correct ? prevKo : prevKo + 1;
  const nextReview = addDays(todayStr, LEITNER_INTERVALS[box - 1]);
  return {
    box,
    nextReview,
    ok,
    ko,
    lastReview: todayStr
  };
}

function isCardDue(card, todayStr) {
  if (!isPlainObject(card)) return true;
  if (!card.nextReview) return true;
  const nr = dayKey(card.nextReview);
  if (!nr) return true;
  return nr <= todayStr;
}

function selectBySrsPriority(items, srsMap, count, rand, todayStr, getId) {
  const maxCount = Number.isFinite(Number(count)) ? Math.max(0, Math.trunc(Number(count))) : 10;
  if (maxCount === 0 || !Array.isArray(items) || items.length === 0) return [];

  const safeMap = isPlainObject(srsMap) ? srsMap : {};
  const dueSeen = [];
  const unseen = [];
  const future = [];

  for (const item of items) {
    const id = getId(item);
    const card = id && isSafeKey(id) && Object.hasOwn(safeMap, id) ? safeMap[id] : null;
    if (isPlainObject(card)) {
      if (isCardDue(card, todayStr)) {
        const nr = dayKey(card.nextReview) || todayStr;
        const overdueDays = daysBetween(nr, todayStr);
        dueSeen.push({
          item,
          box: clampBox(card.box ?? card.srsBox ?? 1),
          overdue: Number.isFinite(overdueDays) ? overdueDays : 0
        });
      } else {
        future.push({
          item,
          box: clampBox(card.box ?? card.srsBox ?? 1),
          nextReview: dayKey(card.nextReview) || '9999-12-31'
        });
      }
    } else {
      unseen.push(item);
    }
  }

  const shuffledDue = shuffle(dueSeen, rand).sort((a, b) => {
    if (b.overdue !== a.overdue) return b.overdue - a.overdue;
    return a.box - b.box;
  });
  const shuffledUnseen = shuffle(unseen, rand);
  const shuffledFuture = shuffle(future, rand).sort((a, b) => {
    if (a.box !== b.box) return a.box - b.box;
    return a.nextReview.localeCompare(b.nextReview);
  });

  return [
    ...shuffledDue.map((x) => x.item),
    ...shuffledUnseen,
    ...shuffledFuture.map((x) => x.item)
  ].slice(0, maxCount);
}

function ensureLangSRS(db) {
  if (!isPlainObject(db)) return null;
  if (!isPlainObject(db.langSRS)) {
    db.langSRS = {};
  }
  if (!isPlainObject(db.langSRS.enIrr)) {
    db.langSRS.enIrr = {};
  }
  if (!isPlainObject(db.langSRS.vocab)) {
    db.langSRS.vocab = {};
  }
  if (!isPlainObject(db.langSRS.vocab.en)) {
    db.langSRS.vocab.en = {};
  }
  if (!isPlainObject(db.langSRS.vocab.es)) {
    db.langSRS.vocab.es = {};
  }
  if (!isPlainObject(db.langSRS.grammar)) {
    db.langSRS.grammar = {};
  }
  return db.langSRS;
}

function ensureLangStats(db) {
  if (!isPlainObject(db)) return null;
  if (!isPlainObject(db.langStats)) {
    db.langStats = {};
  }
  if (!isPlainObject(db.langStats.conj)) {
    db.langStats.conj = {};
  }
  if (!isPlainObject(db.langStats.conj.fr)) {
    db.langStats.conj.fr = {};
  }
  if (!isPlainObject(db.langStats.conj.es)) {
    db.langStats.conj.es = {};
  }
  return db.langStats;
}

function expandSlashVariants(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return [];
  const out = [s];
  const seen = new Set([normalizeText(s)]);
  if (s.includes('/')) {
    for (const part of s.split('/')) {
      const trimmed = part.trim();
      const key = normalizeText(trimmed);
      if (trimmed && !seen.has(key)) {
        seen.add(key);
        out.push(trimmed);
      }
    }
  }
  return out;
}

function matchesLevelFilter(itemLevel, levelFilter) {
  if (!levelFilter || levelFilter === 'all') return true;
  const itemNorm = String(itemLevel || '').trim().toLowerCase();
  if (Array.isArray(levelFilter)) {
    const normSet = new Set(levelFilter.map((l) => String(l).trim().toLowerCase()));
    return normSet.has('all') || normSet.has(itemNorm);
  }
  if (typeof levelFilter === 'string') {
    const clean = levelFilter.trim().toLowerCase();
    if (!clean || clean === 'all') return true;
    if (clean === 'up_to_4e' || clean === '6e-4e') {
      return itemNorm === '6e' || itemNorm === '5e' || itemNorm === '4e';
    }
    if (clean === 'up_to_5e' || clean === '6e-5e') {
      return itemNorm === '6e' || itemNorm === '5e';
    }
    return itemNorm === clean;
  }
  return false;
}

// ============================================================================
// MODULE 1 — ENGLISH IRREGULAR VERBS
// ============================================================================

function resolveIrrDataset(langData) {
  const ld = resolveLangData(langData);
  const ds = ld.enIrregularVerbs || ld.irregularVerbs;
  if (isPlainObject(ds) && Array.isArray(ds.verbs)) {
    return ds;
  }
  if (Array.isArray(ld.verbs)) {
    return ld;
  }
  return { families: [], verbs: [] };
}

/**
 * Filter and enrich the 115 English irregular verbs with Leitner SRS mastery metadata.
 * Non-mutating on both `db` and `langData`.
 */
function getIrregularVerbs(filters = {}, db = null, langData = null) {
  const ds = resolveIrrDataset(langData);
  const verbs = Array.isArray(ds.verbs) ? ds.verbs : [];
  if (verbs.length === 0) return [];

  const families = Array.isArray(ds.families) ? ds.families : [];
  const famMap = new Map();
  for (const f of families) {
    if (isPlainObject(f) && typeof f.id === 'string') {
      famMap.set(f.id, f);
    }
  }

  const opts = isPlainObject(filters) ? filters : {};
  const familyFilter =
    typeof opts.family === 'string' && opts.family.trim() && opts.family.trim().toLowerCase() !== 'all'
      ? opts.family.trim()
      : null;
  const levelFilter = opts.level ?? 'all';
  const searchQuery =
    typeof opts.search === 'string' && opts.search.trim()
      ? normalizeText(opts.search)
      : '';
  const dueOnly = Boolean(opts.dueOnly);
  const todayStr = resolveTodayKey(opts.today);

  let boxFilter = null;
  if (opts.box !== undefined && opts.box !== null && opts.box !== '' && opts.box !== 'all') {
    const parsedBox = Number(opts.box);
    if (!Number.isInteger(parsedBox) || parsedBox < 1 || parsedBox > 5) {
      return [];
    }
    boxFilter = parsedBox;
  }

  const srsMap = isPlainObject(db?.langSRS?.enIrr) ? db.langSRS.enIrr : {};
  const result = [];

  for (const v of verbs) {
    if (!isPlainObject(v) || typeof v.id !== 'string') continue;
    if (familyFilter && v.family !== familyFilter) continue;
    if (!matchesLevelFilter(v.level, levelFilter)) continue;

    const rawCard =
      isSafeKey(v.id) && Object.hasOwn(srsMap, v.id) && isPlainObject(srsMap[v.id])
        ? srsMap[v.id]
        : null;
    const seen = Boolean(rawCard);
    const box = seen ? clampBox(rawCard.box ?? rawCard.srsBox ?? 1) : 1;
    const isDue = isCardDue(rawCard, todayStr);

    if (boxFilter !== null && box !== boxFilter) continue;
    if (dueOnly && !isDue) continue;

    if (searchQuery) {
      const haystack = normalizeText(
        `${v.id} ${v.base || ''} ${v.pret || ''} ${v.pp || ''} ${v.fr || ''} ${v.family || ''}`
      );
      if (!haystack.includes(searchQuery)) continue;
    }

    const fam = famMap.get(v.family);
    result.push({
      ...v,
      ipa: Array.isArray(v.ipa) ? v.ipa.slice() : [],
      familyLabel: fam?.label || v.family || '',
      familyPattern: fam?.pattern || '',
      box,
      seen,
      isDue,
      ok: seen ? safeCount(rawCard.ok) : 0,
      ko: seen ? safeCount(rawCard.ko) : 0,
      nextReview: seen && rawCard.nextReview ? String(rawCard.nextReview) : null,
      lastReview: seen && rawCard.lastReview ? String(rawCard.lastReview) : null,
      srs: seen ? { ...rawCard, box } : null
    });
  }

  return result;
}

function buildPairCombinations(pretVariants, ppVariants) {
  const out = [];
  const seen = new Set();
  for (const p of pretVariants) {
    for (const pp of ppVariants) {
      for (const sep of [' / ', ' ', ', ', ' - ']) {
        const s = `${p}${sep}${pp}`;
        const k = normalizeText(s);
        if (!seen.has(k)) {
          seen.add(k);
          out.push(s);
        }
      }
    }
  }
  return out;
}

function buildTripletCombinations(base, pretVariants, ppVariants) {
  const out = [];
  const seen = new Set();
  for (const p of pretVariants) {
    for (const pp of ppVariants) {
      for (const sep of [' / ', ' ', ', ', ' - ']) {
        const s = `${base}${sep}${p}${sep}${pp}`;
        const k = normalizeText(s);
        if (!seen.has(k)) {
          seen.add(k);
          out.push(s);
        }
      }
    }
  }
  return out;
}

/**
 * Build a progressive drill for English irregular verbs across all 5 modes:
 * `'family'`, `'inf_to_past'`, `'triplet'`, `'reverse'`, `'context'`.
 */
function buildIrregularDrill(options = {}, db = null, rng = Math.random, langData = null) {
  const opts = isPlainObject(options) ? options : {};
  const rand = resolveRng(rng);
  const ds = resolveIrrDataset(langData);
  const allVerbs = Array.isArray(ds.verbs) ? ds.verbs : [];
  if (allVerbs.length === 0) return [];

  const families = Array.isArray(ds.families) ? ds.families : [];
  const famMap = new Map();
  for (const f of families) {
    if (isPlainObject(f) && typeof f.id === 'string') {
      famMap.set(f.id, f);
    }
  }

  const validModes = new Set(['family', 'inf_to_past', 'triplet', 'reverse', 'context']);
  const mode = validModes.has(opts.mode) ? opts.mode : 'inf_to_past';
  const count = opts.count !== undefined ? opts.count : 10;
  const todayStr = resolveTodayKey(opts.today);

  const filtered = getIrregularVerbs(
    {
      family: opts.family ?? 'all',
      level: opts.level ?? 'all',
      box: opts.box ?? 'all',
      today: todayStr
    },
    db,
    langData
  );
  if (filtered.length === 0) return [];

  const srsMap = isPlainObject(db?.langSRS?.enIrr) ? db.langSRS.enIrr : {};
  const selected = selectBySrsPriority(filtered, srsMap, count, rand, todayStr, (v) => v.id);

  return selected.map((v) => {
    const fam = famMap.get(v.family) || {
      id: v.family,
      label: v.family || 'Famille',
      pattern: '',
      tip: ''
    };
    const pretVariants = expandSlashVariants(v.pret);
    const ppVariants = expandSlashVariants(v.pp);
    const spokenTriplet = `${v.base}, ${v.pret.split('/')[0].trim()}, ${v.pp.split('/')[0].trim()}`;
    const baseMeta = {
      mode,
      verbId: v.id,
      base: v.base,
      fr: v.fr,
      family: v.family,
      ipa: Array.isArray(v.ipa) ? v.ipa.slice() : [],
      p: 1,
      tier: levelToTier(v.level),
      notionId: 'en.irregular_verbs',
      speechLang: 'en-GB',
      speakText: spokenTriplet
    };

    if (mode === 'family') {
      const goodLabel = fam.pattern ? `${fam.label} (${fam.pattern})` : fam.label;
      const otherFams = families.filter((f) => f.id !== v.family);
      const distractorFams = shuffle(otherFams, rand).slice(0, 3);
      const rawChoices = [
        goodLabel,
        ...distractorFams.map((f) => (f.pattern ? `${f.label} (${f.pattern})` : f.label))
      ];
      const o = shuffle(rawChoices, rand);
      const a = o.indexOf(goodLabel);
      return {
        ...baseMeta,
        t: 'qcm',
        q: `À quelle famille sonore appartient le verbe irrégulier « ${v.base} » (${v.fr}) ?`,
        o,
        a: a >= 0 ? a : 0,
        x: `${v.base} — ${v.pret} — ${v.pp} (${v.fr}) → ${fam.label}${fam.tip ? ` : ${fam.tip}` : ''}`
      };
    }

    if (mode === 'triplet') {
      return {
        ...baseMeta,
        t: 'text',
        q: `Donne les 3 formes en anglais pour « ${v.fr} » (base / prétérit / participe passé) :`,
        a: buildTripletCombinations(v.base, pretVariants, ppVariants),
        expected: {
          base: v.base,
          pret: v.pret,
          pp: v.pp,
          pretVariants,
          ppVariants
        },
        x: `${v.base} — ${v.pret} — ${v.pp} = ${v.fr}. IPA : ${baseMeta.ipa.join(' · ')}`
      };
    }

    if (mode === 'reverse') {
      const formKind = rand() < 0.5 ? 'pret' : 'pp';
      const shownForm = formKind === 'pret' ? v.pret : v.pp;
      const shownSet = new Set(expandSlashVariants(shownForm).map((s) => normalizeText(s)));
      const goodChoice = `${v.base} (${v.fr})`;
      const safeCandidates = allVerbs.filter((cand) => {
        if (!cand || cand.id === v.id) return false;
        const candForms = [
          ...expandSlashVariants(cand.pret),
          ...expandSlashVariants(cand.pp)
        ].map((s) => normalizeText(s));
        return !candForms.some((cf) => shownSet.has(cf));
      });
      const distractors = shuffle(safeCandidates, rand)
        .slice(0, 3)
        .map((c) => `${c.base} (${c.fr})`);
      const o = shuffle([goodChoice, ...distractors], rand);
      const a = o.indexOf(goodChoice);
      return {
        ...baseMeta,
        t: 'qcm',
        shownForm,
        formKind,
        q: `Quel verbe (base verbale + traduction) a pour ${
          formKind === 'pret' ? 'prétérit' : 'participe passé'
        } « ${shownForm} » ?`,
        o,
        a: a >= 0 ? a : 0,
        x: `« ${shownForm} » vient de ${v.base} (${v.fr}) : ${v.base} — ${v.pret} — ${v.pp}.`
      };
    }

    if (mode === 'context') {
      const tenseForm = rand() < 0.5 ? 'pret' : 'pp';
      const sentence = tenseForm === 'pret' ? v.ctxPret : v.ctxPP;
      let accepted;
      let displayAns;
      if (v.id === 'be' && tenseForm === 'pret') {
        const lowerCtx = String(sentence || '').toLowerCase();
        const isPluralCtx = /\b(?:they|we|you|visitors|students|friends|people)\s+___/.test(
          lowerCtx
        );
        displayAns = isPluralCtx ? 'were' : 'was';
        accepted = [displayAns];
      } else {
        const rawTarget = tenseForm === 'pret' ? v.pret : v.pp;
        accepted = expandSlashVariants(rawTarget);
        displayAns = rawTarget.split('/')[0].trim();
      }
      const completedSentence = String(sentence || '').replace('___', displayAns);
      return {
        ...baseMeta,
        t: 'text',
        tenseForm,
        sentence,
        speakText: completedSentence,
        q: `Complète au ${
          tenseForm === 'pret' ? 'prétérit (past simple)' : 'participe passé (past participle)'
        } avec « ${v.base} » (${v.fr}) : ${sentence}`,
        a: accepted,
        x: `${completedSentence} — ${v.base} / ${v.pret} / ${v.pp} (${v.fr}).`
      };
    }

    // Default: 'inf_to_past'
    return {
      ...baseMeta,
      t: 'text',
      q: `Donne le prétérit et le participe passé de « ${v.base} » (${v.fr}) — format : prétérit / participe passé`,
      a: buildPairCombinations(pretVariants, ppVariants),
      expected: {
        pret: v.pret,
        pp: v.pp,
        pretVariants,
        ppVariants
      },
      x: `${v.base} — ${v.pret} — ${v.pp} (${v.fr}). IPA : ${baseMeta.ipa.join(' · ')}`
    };
  });
}

/**
 * Record an English irregular verb review outcome in `db.langSRS.enIrr[verbId]` (Leitner boxes 1..5).
 */
function recordIrregularResult(db, verbId, isCorrect, today = null) {
  if (!isSafeKey(verbId)) return null;
  const cleanId = verbId.trim();
  const srs = ensureLangSRS(db);
  const prev = srs && Object.hasOwn(srs.enIrr, cleanId) ? srs.enIrr[cleanId] : null;
  const next = reviewLeitnerCard(prev, isCorrect, today);
  if (srs) {
    srs.enIrr[cleanId] = next;
  }
  return next;
}

// ============================================================================
// MODULE 2 — ACTIVE GRAMMAR & SYNTAX (EN, ES, FR)
// ============================================================================

function resolveGrammarRulesArray(langData) {
  const ld = resolveLangData(langData);
  const gr = ld.grammarRules || ld.grammar;
  if (isPlainObject(gr) && Array.isArray(gr.rules)) {
    return gr.rules;
  }
  if (Array.isArray(gr)) {
    return gr;
  }
  if (Array.isArray(ld.rules)) {
    return ld.rules;
  }
  return [];
}

/**
 * Return active grammar rules filtered by language (`'en'|'es'|'fr'|'all'`) and level (`'6e'|'5e'|'4e'|'3e'|'all'`).
 */
function getGrammarRules(lang = 'all', level = 'all', langData = null) {
  const rules = resolveGrammarRulesArray(langData);
  if (rules.length === 0) return [];

  const langNorm = typeof lang === 'string' && lang.trim() ? lang.trim().toLowerCase() : 'all';
  const out = [];

  for (const r of rules) {
    if (!isPlainObject(r) || typeof r.id !== 'string') continue;
    if (langNorm !== 'all' && String(r.lang || '').toLowerCase() !== langNorm) continue;
    if (!matchesLevelFilter(r.level, level)) continue;

    const exs = Array.isArray(r.exercises) ? r.exercises : [];
    out.push({
      ...r,
      examples: Array.isArray(r.examples) ? r.examples.slice() : [],
      exercises: exs.map((ex) => ({
        ...ex,
        ...(Array.isArray(ex.o) ? { o: ex.o.slice() } : {}),
        ...(Array.isArray(ex.a) ? { a: ex.a.slice() } : {}),
        ...(isPlainObject(ex.typicalErrors) ? { typicalErrors: { ...ex.typicalErrors } } : {})
      })),
      exerciseCount: exs.length
    });
  }

  return out;
}

/**
 * Build a targeted grammar drill for a specific `ruleId` or all rules of `lang`.
 */
function buildGrammarDrill(lang, ruleId, count = 8, rng = Math.random, langData = null) {
  const rand = resolveRng(rng);
  const maxCount = Number.isFinite(Number(count)) ? Math.max(0, Math.trunc(Number(count))) : 8;
  if (maxCount === 0) return [];

  const langNorm = typeof lang === 'string' && lang.trim() ? lang.trim().toLowerCase() : 'all';
  const cleanRuleId =
    typeof ruleId === 'string' && ruleId.trim() && ruleId.trim().toLowerCase() !== 'all'
      ? ruleId.trim()
      : null;

  const rules = resolveGrammarRulesArray(langData);
  const candidatePool = [];

  for (const r of rules) {
    if (!isPlainObject(r) || typeof r.id !== 'string') continue;
    if (langNorm !== 'all' && String(r.lang || '').toLowerCase() !== langNorm) continue;
    if (cleanRuleId && r.id !== cleanRuleId) continue;

    const exs = Array.isArray(r.exercises) ? r.exercises : [];
    for (const ex of exs) {
      if (!isPlainObject(ex)) continue;
      candidatePool.push({ rule: r, ex });
    }
  }

  if (candidatePool.length === 0) return [];
  const picked = shuffle(candidatePool, rand).slice(0, maxCount);

  return picked.map(({ rule, ex }) => {
    const type = ex.t || ex.type || 'qcm';
    let o;
    let a = ex.a;

    if (type === 'qcm' && Array.isArray(ex.o) && ex.o.length > 0) {
      const correctIdx = Number.isInteger(ex.a) && ex.a >= 0 && ex.a < ex.o.length ? ex.a : 0;
      const correctText = ex.o[correctIdx];
      o = shuffle(ex.o.slice(), rand);
      const newIdx = o.indexOf(correctText);
      a = newIdx >= 0 ? newIdx : 0;
    } else if (type === 'tf') {
      o = Array.isArray(ex.o) && ex.o.length > 0 ? ex.o.slice() : ['Vrai', 'Faux'];
      a = ex.a;
    } else if (Array.isArray(ex.a)) {
      a = ex.a.slice();
    }

    return {
      t: type,
      q: ex.q || '',
      ...(o !== undefined ? { o } : {}),
      a,
      x: ex.x || '',
      ruleId: rule.id,
      ruleTitle: rule.title || rule.id,
      lang: rule.lang,
      level: rule.level,
      trap: rule.trap || '',
      typicalErrors: isPlainObject(ex.typicalErrors) ? { ...ex.typicalErrors } : {},
      p: 1,
      tier: Number.isInteger(ex.tier) ? ex.tier : levelToTier(rule.level),
      notionId: `${rule.lang}.grammar.${rule.id}`
    };
  });
}

/**
 * Look up an immediate French pedagogical explanation for a student's typical grammar mistake.
 */
function explainGrammarError(exercise, userAnswer) {
  if (!isPlainObject(exercise)) return '';
  const errorsMap = isPlainObject(exercise.typicalErrors) ? exercise.typicalErrors : {};

  let candidateStr = '';
  if (
    (exercise.t === 'qcm' || exercise.type === 'qcm') &&
    (typeof userAnswer === 'number' || /^\d+$/.test(String(userAnswer ?? '').trim()))
  ) {
    const idx = Number(userAnswer);
    const opts = Array.isArray(exercise.o) ? exercise.o : exercise.opts;
    if (Array.isArray(opts) && idx >= 0 && idx < opts.length) {
      candidateStr = String(opts[idx]);
    }
  } else if (typeof userAnswer === 'boolean') {
    candidateStr = String(userAnswer);
  } else if (userAnswer !== null && userAnswer !== undefined) {
    candidateStr = String(userAnswer).trim();
  }

  if (candidateStr) {
    if (Object.hasOwn(errorsMap, candidateStr) && errorsMap[candidateStr]) {
      return errorsMap[candidateStr];
    }
    const candNrm = nrm(candidateStr);
    const candNorm = normalizeText(candidateStr);
    for (const [k, msg] of Object.entries(errorsMap)) {
      if (FORBIDDEN_KEYS.has(k) || !msg) continue;
      if (nrm(k) === candNrm || normalizeText(k) === candNorm) {
        return msg;
      }
    }
  }

  return exercise.x || exercise.exp || exercise.trap || '';
}

/**
 * Record a grammar drill answer in `db.langSRS.grammar[ruleId]` (`{ ok, ko, score }`).
 */
function recordGrammarResult(db, ruleId, isCorrect) {
  if (!isSafeKey(ruleId)) return null;
  const cleanId = ruleId.trim();
  const srs = ensureLangSRS(db);
  const prev = srs && Object.hasOwn(srs.grammar, cleanId) ? srs.grammar[cleanId] : null;
  const ok = safeCount(prev?.ok) + (isCorrect ? 1 : 0);
  const ko = safeCount(prev?.ko) + (isCorrect ? 0 : 1);
  const total = ok + ko;
  const score = total > 0 ? Math.round((ok / total) * 100) : 0;
  const entry = { ok, ko, score };
  if (srs) {
    srs.grammar[cleanId] = entry;
  }
  return entry;
}

// ============================================================================
// MODULE 3 — MULTI-TENSE CONJUGATION (FR & ES) & VALEURS DES TEMPS
// ============================================================================

const FR_TENSE_META_MAP = new Map(FR_TENSES.map((t) => [t.id, t]));
const ES_TENSE_META_MAP = new Map(ES_TENSES.map((t) => [t.id, t]));

function getTenseTier(lang, tenseId) {
  if (lang === 'fr') {
    if (tenseId === 'present' || tenseId === 'imparfait' || tenseId === 'futur') return 1;
    if (tenseId === 'passe_compose' || tenseId === 'imperatif') return 2;
    if (tenseId === 'passe_simple' || tenseId === 'plus_que_parfait' || tenseId === 'conditionnel') {
      return 3;
    }
    return 4;
  }
  if (tenseId === 'presente' || tenseId === 'futuro_proximo') return 1;
  if (tenseId === 'preterito_perfecto' || tenseId === 'indefinido') return 2;
  if (tenseId === 'imperfecto' || tenseId === 'futuro' || tenseId === 'imperativo_af') return 3;
  return 4;
}

function buildFrConjugationAccepted(verbObj, tenseId, personIdx, conjData) {
  const baseForms = frAcceptableForms(verbObj, tenseId, personIdx, conjData);
  const out = [];
  const seen = new Set();
  const add = (str) => {
    const s = String(str ?? '').trim();
    const k = nrm(s);
    if (s && !seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
  };

  const expandFrPronouns = (rawPron) => {
    if (!rawPron) return [];
    const results = [rawPron];
    const subjMatch = /^(que\s+|qu')(.+)$/i.exec(rawPron);
    if (subjMatch) {
      const prefix = subjMatch[1];
      const body = subjMatch[2];
      if (body.includes('/')) {
        for (const p of body.split('/')) {
          const clean = p.trim();
          if (!clean) continue;
          const startsVowel = /^[aeiouhàâéèêëîïôùûüœ]/i.test(clean);
          results.push(startsVowel ? `qu'${clean}` : `que ${clean}`);
        }
      }
      return results;
    }
    if (rawPron.includes('/')) {
      for (const p of rawPron.split('/')) {
        const clean = p.trim();
        if (clean) results.push(clean);
      }
    }
    return results;
  };

  for (const f of baseForms) {
    add(f);
    if (tenseId === 'imperatif') {
      add(`${f} !`);
      continue;
    }
    const pron = frPronoun(personIdx, f, verbObj, null);
    for (const p of expandFrPronouns(pron)) {
      add(p.endsWith("'") ? `${p}${f}` : `${p} ${f}`);
    }
    if (tenseId === 'subjonctif') {
      const subjPron = frPronoun(personIdx, f, verbObj, 'subjonctif');
      for (const sp of expandFrPronouns(subjPron)) {
        add(sp.endsWith("'") ? `${sp}${f}` : `${sp} ${f}`);
      }
    }
  }
  return out;
}

function buildEsConjugationAccepted(verbObj, tenseId, personIdx, conjData) {
  const baseForms = esAcceptableForms(verbObj, tenseId, personIdx, conjData);
  const out = [];
  const seen = new Set();
  const add = (str) => {
    const s = String(str ?? '').trim();
    const k = nrm(s);
    if (s && !seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
  };

  for (const f of baseForms) {
    add(f);
    if (tenseId === 'imperativo_af' || tenseId === 'imperativo_neg') {
      add(`¡${f}!`);
      if (tenseId === 'imperativo_neg' && f.startsWith('no ')) {
        add(f.slice(3).trim());
      }
    } else if (personIdx >= 0 && personIdx < ES_PRONOUNS.length) {
      const rawPron = ES_PRONOUNS[personIdx];
      add(`${rawPron} ${f}`);
      for (const p of rawPron.split('/')) {
        const clean = p.trim();
        if (clean) add(`${clean} ${f}`);
      }
    }
  }
  return out;
}

/**
 * Build a multi-tense conjugation drill for French (`'fr'`) or Spanish (`'es'`).
 * Supports `tenses`, `verbs`, `focusErrors: true` (prioritizing heatmap error hotspots), and skips defective forms.
 */
function buildConjugationDrill(
  lang,
  options = {},
  db = null,
  rng = Math.random,
  langData = null
) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (langNorm !== 'fr' && langNorm !== 'es') return [];

  const opts = isPlainObject(options) ? options : {};
  const rand = resolveRng(rng);
  const maxCount =
    opts.count !== undefined && Number.isFinite(Number(opts.count))
      ? Math.max(0, Math.trunc(Number(opts.count)))
      : 10;
  if (maxCount === 0) return [];

  const ld = resolveLangData(langData);
  const conjData =
    langNorm === 'fr'
      ? ld.conjugationFr || (Array.isArray(ld.verbs) ? ld : null)
      : ld.conjugationEs || (Array.isArray(ld.verbs) ? ld : null);

  const allVerbs = langNorm === 'fr' ? listFrVerbs(conjData) : listEsVerbs(conjData);
  if (allVerbs.length === 0) return [];

  const allTenseMetas = langNorm === 'fr' ? FR_TENSES : ES_TENSES;
  const tenseMetaMap = langNorm === 'fr' ? FR_TENSE_META_MAP : ES_TENSE_META_MAP;

  let activeTenses = allTenseMetas.map((t) => t.id);
  if (Array.isArray(opts.tenses) && opts.tenses.length > 0) {
    const reqSet = new Set(opts.tenses.map((t) => String(t).trim()));
    activeTenses = activeTenses.filter((id) => reqSet.has(id));
    if (activeTenses.length === 0) return [];
  }

  let activeVerbs = allVerbs.filter((v) => matchesLevelFilter(v.level, opts.level ?? 'all'));
  if (Array.isArray(opts.verbs) && opts.verbs.length > 0) {
    const reqVerbs = new Set(opts.verbs.map((x) => normalizeText(x)));
    activeVerbs = activeVerbs.filter(
      (v) => reqVerbs.has(normalizeText(v.id)) || reqVerbs.has(normalizeText(v.inf))
    );
    if (activeVerbs.length === 0) return [];
  }
  if (activeVerbs.length === 0) return [];

  const verbMap = new Map();
  for (const v of activeVerbs) {
    verbMap.set(v.id, v);
    verbMap.set(v.inf, v);
    verbMap.set(normalizeText(v.id), v);
    verbMap.set(normalizeText(v.inf), v);
  }
  const activeTenseSet = new Set(activeTenses);

  const priorityPairs = [];
  if (opts.focusErrors) {
    const heatmap = getConjugationHeatmap(db, langNorm);
    for (const cell of heatmap.hotspots) {
      const matchedVerb =
        verbMap.get(cell.verb) || verbMap.get(normalizeText(cell.verb));
      if (matchedVerb && activeTenseSet.has(cell.tense)) {
        priorityPairs.push({ verbObj: matchedVerb, tenseId: cell.tense, fromErrorFocus: true });
      }
    }
  }

  const generalPairs = [];
  for (const v of activeVerbs) {
    for (const tId of activeTenses) {
      generalPairs.push({ verbObj: v, tenseId: tId, fromErrorFocus: false });
    }
  }
  const shuffledGeneral = shuffle(generalPairs, rand);

  const drill = [];
  const usedComboKeys = new Set();

  const tryCreateItem = (verbObj, tenseId, fromErrorFocus) => {
    const isFr = langNorm === 'fr';
    const isImp =
      (isFr && tenseId === 'imperatif') ||
      (!isFr && (tenseId === 'imperativo_af' || tenseId === 'imperativo_neg'));
    const personCount = isImp ? (isFr ? 3 : 5) : 6;
    const personIndices = shuffle(
      Array.from({ length: personCount }, (_, idx) => idx),
      rand
    );

    for (const personIdx of personIndices) {
      const comboKey = `${verbObj.id}|${tenseId}|${personIdx}`;
      if (usedComboKeys.has(comboKey) && drill.length < generalPairs.length) {
        continue;
      }
      const form = isFr
        ? conjugateFr(verbObj, tenseId, personIdx, conjData)
        : conjugateEs(verbObj, tenseId, personIdx, conjData);
      if (!form) continue;

      usedComboKeys.add(comboKey);
      const tenseMeta = tenseMetaMap.get(tenseId) || { id: tenseId, label: tenseId };
      let pronoun = '';
      let promptCue = '';

      if (isFr) {
        if (tenseId === 'imperatif') {
          pronoun = `(${FR_IMPERATIVE_PERSONS[personIdx]})`;
          promptCue = `${pronoun} ___`;
        } else {
          pronoun = frPronoun(personIdx, form, verbObj, tenseId);
          promptCue = pronoun.endsWith("'") ? `${pronoun}___` : `${pronoun} ___`;
        }
      } else if (tenseId === 'imperativo_af' || tenseId === 'imperativo_neg') {
        pronoun = `(${ES_IMPERATIVE_PERSONS[personIdx]})`;
        promptCue = `${pronoun} ___`;
      } else {
        pronoun = ES_PRONOUNS[personIdx];
        promptCue = `${pronoun} ___`;
      }

      const accepted = isFr
        ? buildFrConjugationAccepted(verbObj, tenseId, personIdx, conjData)
        : buildEsConjugationAccepted(verbObj, tenseId, personIdx, conjData);

      const displayAnswer =
        isFr && tenseId !== 'imperatif'
          ? pronoun.endsWith("'")
            ? `${pronoun}${form}`
            : `${pronoun} ${form}`
          : `${pronoun} ${form}`.trim();

      return {
        t: 'text',
        lang: langNorm,
        verbId: verbObj.id,
        verb: verbObj.inf,
        tense: tenseId,
        tenseLabel: tenseMeta.label,
        personIdx,
        pronoun,
        q: `Conjugue « ${verbObj.inf} » au ${tenseMeta.label} : ${promptCue}`,
        a: accepted,
        expectedForm: form,
        x: `${verbObj.inf} (${tenseMeta.label}) : ${displayAnswer}.`,
        p: 1,
        tier: getTenseTier(langNorm, tenseId),
        notionId: `${langNorm}.conj.${tenseId}`,
        fromErrorFocus
      };
    }
    return null;
  };

  // 1. Draw from error hotspots first when focusErrors === true
  if (priorityPairs.length > 0) {
    let prioIdx = 0;
    let attempts = 0;
    const maxPrioAttempts = maxCount * 4;
    while (drill.length < maxCount && attempts < maxPrioAttempts) {
      const candidate = priorityPairs[prioIdx % priorityPairs.length];
      prioIdx += 1;
      attempts += 1;
      const item = tryCreateItem(candidate.verbObj, candidate.tenseId, true);
      if (item) {
        drill.push(item);
      }
    }
  }

  // 2. Fill remaining slots from shuffled general pool
  let genIdx = 0;
  let attempts = 0;
  const maxGenAttempts = maxCount * 15 + 30;
  while (drill.length < maxCount && shuffledGeneral.length > 0 && attempts < maxGenAttempts) {
    const candidate = shuffledGeneral[genIdx % shuffledGeneral.length];
    genIdx += 1;
    attempts += 1;
    const item = tryCreateItem(candidate.verbObj, candidate.tenseId, candidate.fromErrorFocus);
    if (item) {
      drill.push(item);
    }
  }

  return drill;
}

/**
 * Build a French "Valeurs des temps" contextual QCM drill from `conjugation-fr.json`.
 */
function buildValeursDesTempsDrill(count = 8, rng = Math.random, langData = null) {
  const rand = resolveRng(rng);
  let reqCount = 8;
  let levelFilter = 'all';
  let tenseFilter = null;

  if (isPlainObject(count)) {
    reqCount = count.count !== undefined ? count.count : 8;
    levelFilter = count.level ?? 'all';
    tenseFilter =
      typeof count.tense === 'string' && count.tense.trim() && count.tense.trim() !== 'all'
        ? count.tense.trim()
        : null;
  } else if (count !== undefined) {
    reqCount = count;
  }

  const maxCount = Number.isFinite(Number(reqCount)) ? Math.max(0, Math.trunc(Number(reqCount))) : 8;
  if (maxCount === 0) return [];

  const ld = resolveLangData(langData);
  const conjFr = ld.conjugationFr || ld;
  const rawItems = Array.isArray(conjFr?.valeursDesTemps) ? conjFr.valeursDesTemps : [];
  if (rawItems.length === 0) return [];

  const filtered = rawItems.filter((item) => {
    if (!isPlainObject(item)) return false;
    if (!matchesLevelFilter(item.level, levelFilter)) return false;
    if (tenseFilter && item.tense !== tenseFilter) return false;
    return Array.isArray(item.o) && item.o.length > 0;
  });

  const picked = shuffle(filtered, rand).slice(0, maxCount);
  return picked.map((item) => {
    const origIdx = Number.isInteger(item.a) && item.a >= 0 && item.a < item.o.length ? item.a : 0;
    const correctText = item.o[origIdx];
    const o = shuffle(item.o.slice(), rand);
    const a = o.indexOf(correctText);
    return {
      id: item.id,
      t: 'qcm',
      level: item.level,
      tense: item.tense,
      value: item.value,
      q: item.q,
      o,
      a: a >= 0 ? a : 0,
      x: item.x || '',
      p: 1,
      tier: item.level === '5e' ? 2 : item.level === '3e' ? 4 : 3,
      notionId: `fr.valeurs.${item.tense}`
    };
  });
}

/**
 * Record a conjugation outcome in `db.langStats.conj[lang]["${verb}|${tense}"]` (`{ ok, ko, lastKo? }`).
 */
function recordConjugationResult(db, lang, verb, tense, isCorrect, today = null) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (langNorm !== 'fr' && langNorm !== 'es') return null;
  if (!isSafeKey(verb) || !isSafeKey(tense)) return null;

  const cleanVerb = verb.trim();
  const cleanTense = tense.trim();
  const key = `${cleanVerb}|${cleanTense}`;
  if (!isSafeKey(key)) return null;

  const stats = ensureLangStats(db);
  const langMap = stats ? stats.conj[langNorm] : null;
  const prev = langMap && Object.hasOwn(langMap, key) ? langMap[key] : null;

  const ok = safeCount(prev?.ok) + (isCorrect ? 1 : 0);
  const ko = safeCount(prev?.ko) + (isCorrect ? 0 : 1);
  const todayStr = resolveTodayKey(today);

  const entry = { ok, ko };
  if (!isCorrect) {
    entry.lastKo = todayStr;
  } else if (typeof prev?.lastKo === 'string' && prev.lastKo) {
    entry.lastKo = prev.lastKo;
  }

  if (langMap) {
    langMap[key] = entry;
  }
  return entry;
}

/**
 * Build a structured verb × tense conjugation mastery & error heatmap from `db.langStats.conj[lang]`.
 * Non-mutating on `db`.
 */
function getConjugationHeatmap(db, lang) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  const emptyResult = {
    lang: langNorm,
    verbs: [],
    tenses: [],
    cells: [],
    matrix: {},
    hotspots: [],
    summary: {
      totalCells: 0,
      totalOk: 0,
      totalKo: 0,
      overallAccuracy: null
    }
  };
  if (langNorm !== 'fr' && langNorm !== 'es') return emptyResult;

  const rawMap = db?.langStats?.conj?.[langNorm];
  if (!isPlainObject(rawMap)) return emptyResult;

  const verbSet = new Set();
  const tenseSet = new Set();
  const cells = [];
  const matrix = {};
  let totalOk = 0;
  let totalKo = 0;

  for (const [key, rec] of Object.entries(rawMap)) {
    if (FORBIDDEN_KEYS.has(key) || !isPlainObject(rec)) continue;
    const pipeIdx = key.indexOf('|');
    if (pipeIdx <= 0 || pipeIdx >= key.length - 1) continue;
    const verb = key.slice(0, pipeIdx).trim();
    const tense = key.slice(pipeIdx + 1).trim();
    if (!isSafeKey(verb) || !isSafeKey(tense)) continue;

    const ok = safeCount(rec.ok);
    const ko = safeCount(rec.ko);
    const attempts = ok + ko;
    const accuracy = attempts > 0 ? Math.round((ok / attempts) * 100) : null;
    const errorRate = attempts > 0 ? Math.round((ko / attempts) * 100) : 0;
    const status =
      attempts === 0
        ? 'unseen'
        : accuracy >= 80
          ? 'mastered'
          : accuracy >= 50
            ? 'fragile'
            : 'weak';

    const cell = {
      key: `${verb}|${tense}`,
      verb,
      tense,
      ok,
      ko,
      attempts,
      accuracy,
      errorRate,
      status,
      lastKo: typeof rec.lastKo === 'string' && rec.lastKo ? rec.lastKo : null
    };

    verbSet.add(verb);
    tenseSet.add(tense);
    cells.push(cell);
    if (!Object.hasOwn(matrix, verb)) {
      matrix[verb] = {};
    }
    matrix[verb][tense] = cell;
    totalOk += ok;
    totalKo += ko;
  }

  const hotspots = cells
    .filter((c) => c.ko > 0)
    .sort((a, b) => {
      if (b.ko !== a.ko) return b.ko - a.ko;
      if (b.errorRate !== a.errorRate) return b.errorRate - a.errorRate;
      if (a.lastKo && b.lastKo && a.lastKo !== b.lastKo) {
        return b.lastKo.localeCompare(a.lastKo);
      }
      return a.key.localeCompare(b.key);
    });

  const totalAttempts = totalOk + totalKo;
  return {
    lang: langNorm,
    verbs: Array.from(verbSet).sort((a, b) => a.localeCompare(b)),
    tenses: Array.from(tenseSet),
    cells,
    matrix,
    hotspots,
    summary: {
      totalCells: cells.length,
      totalOk,
      totalKo,
      overallAccuracy: totalAttempts > 0 ? Math.round((totalOk / totalAttempts) * 100) : null
    }
  };
}

/**
 * Return full formatted conjugation tables for a single FR or ES verb across all tenses.
 */
function getConjugationTable(lang, verbId, langData = null) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (langNorm !== 'fr' && langNorm !== 'es') return null;

  const ld = resolveLangData(langData);
  const conjData =
    langNorm === 'fr'
      ? ld.conjugationFr || (Array.isArray(ld.verbs) ? ld : null)
      : ld.conjugationEs || (Array.isArray(ld.verbs) ? ld : null);
  const allVerbs = langNorm === 'fr' ? listFrVerbs(conjData) : listEsVerbs(conjData);
  const targetKey = normalizeText(verbId);
  const verbObj = allVerbs.find(
    (v) => normalizeText(v.id) === targetKey || normalizeText(v.inf) === targetKey
  );
  if (!verbObj) return null;

  const tensesMeta = langNorm === 'fr' ? FR_TENSES : ES_TENSES;
  const tables = [];
  for (const t of tensesMeta) {
    const forms =
      langNorm === 'fr'
        ? conjugateFrFull(verbObj, t.id, conjData)
        : conjugateEsFull(verbObj, t.id, conjData);
    if (!Array.isArray(forms) || forms.length === 0) continue;

    const rows = forms.map((form, i) => {
      if (langNorm === 'fr') {
        if (t.id === 'imperatif') {
          return { pronoun: FR_IMPERATIVE_PERSONS[i] || '', form, full: form };
        }
        const pron = frPronoun(i, form, verbObj, t.id === 'subjonctif' ? 'subjonctif' : null);
        const full = pron.endsWith("'") ? `${pron}${form}` : `${pron} ${form}`.trim();
        return { pronoun: pron, form, full };
      }
      if (t.id === 'imperativo_af' || t.id === 'imperativo_neg') {
        const pron = ES_IMPERATIVE_PERSONS[i] || '';
        return { pronoun: pron, form, full: form };
      }
      const pron = ES_PRONOUNS[i] || '';
      return { pronoun: pron, form, full: `${pron} ${form}`.trim() };
    });

    tables.push({
      tenseId: t.id,
      tenseLabel: t.label,
      group: t.group,
      description: t.description,
      rows
    });
  }

  return {
    lang: langNorm,
    verb: verbObj,
    tables
  };
}

// ============================================================================
// MODULE 4 — SRS VOCABULARY, FALSE FRIENDS & LOGICAL CONNECTORS
// ============================================================================

function resolveVocabDataset(langData) {
  const ld = resolveLangData(langData);
  if (isPlainObject(ld.vocabSrs)) return ld.vocabSrs;
  if (isPlainObject(ld.vocab) && isPlainObject(ld.themes)) return ld;
  return {
    themes: { en: [], es: [] },
    vocab: { en: [], es: [] },
    falseFriends: { en: [], es: [] },
    connectors: { functions: [], fr: [], en: [], es: [] }
  };
}

function getVocabMasteryMeta(card, todayStr = null) {
  const today = resolveTodayKey(todayStr);
  const seen = isPlainObject(card);
  const box = seen ? clampBox(card.box ?? card.srsBox ?? 1) : 1;
  const ok = seen ? safeCount(card.ok) : 0;
  const ko = seen ? safeCount(card.ko) : 0;
  const isDue = isCardDue(card, today);

  if (!seen) {
    return { status: 'new', label: 'Nouveau', shortLabel: 'Nouveau', box: 1, seen: false, isDue: true, ok: 0, ko: 0 };
  }
  if (box >= 5) {
    return { status: 'mastered', label: 'Maîtrisé ✓', shortLabel: 'Maîtrisé', box, seen: true, isDue, ok, ko };
  }
  if (box === 4) {
    return { status: 'almost', label: 'Presque acquis', shortLabel: 'Presque acquis', box, seen: true, isDue, ok, ko };
  }
  if (box === 1 && (ko > 0 || isDue)) {
    return { status: 'review', label: 'À revoir', shortLabel: 'À revoir', box, seen: true, isDue, ok, ko };
  }
  return { status: 'learning', label: 'En cours', shortLabel: 'En cours', box, seen: true, isDue, ok, ko };
}

function getAllVocabWordsForLang(langNorm, db, langData) {
  const vocabSrs = resolveVocabDataset(langData);
  const builtIn = Array.isArray(vocabSrs?.vocab?.[langNorm]) ? vocabSrs.vocab[langNorm] : [];
  const customLists = Array.isArray(db?.langStats?.customVocabLists)
    ? db.langStats.customVocabLists.filter((l) => isPlainObject(l) && l.lang === langNorm)
    : [];

  const customWords = [];
  for (const list of customLists) {
    const themeSlug = `custom:${list.id}`;
    const items = Array.isArray(list.items) ? list.items : [];
    for (const item of items) {
      if (!isPlainObject(item) || typeof item.id !== 'string') continue;
      customWords.push({
        ...item,
        theme: themeSlug,
        level: item.level || '4e',
        pos: item.pos || 'expression',
        isCustom: true,
        customListId: list.id,
        customListTitle: list.title
      });
    }
  }
  return { vocabSrs, builtIn, customLists, allWords: [...builtIn, ...customWords] };
}

function resolveThemeFilterId(langNorm, rawTheme, vocabSrs) {
  if (!rawTheme || typeof rawTheme !== 'string') return null;
  const clean = rawTheme.trim();
  if (!clean || clean.toLowerCase() === 'all') return null;
  if (clean.startsWith('custom:')) return clean;
  const target = normalizeText(clean);

  const themes = Array.isArray(vocabSrs?.themes?.[langNorm]) ? vocabSrs.themes[langNorm] : [];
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
  return clean;
}

function expandVocabTargetAccepted(rawTarget, langNorm, pos) {
  const baseVariants = expandSlashVariants(rawTarget);
  const out = [];
  const seen = new Set();
  const add = (s) => {
    const trimmed = String(s ?? '').trim();
    const k = normalizeText(trimmed);
    if (trimmed && !seen.has(k)) {
      seen.add(k);
      out.push(trimmed);
    }
  };
  for (const v of baseVariants) {
    add(v);
    const stripped =
      langNorm === 'en'
        ? v.replace(/^(?:to|the|a|an)\s+/i, '')
        : v.replace(/^(?:el|la|los|las|un|una|unos|unas)\s+/i, '');
    if (stripped !== v) {
      add(stripped);
    }
  }
  return out;
}

function blankVocabInExample(rawTarget, exampleStr, langNorm) {
  if (typeof rawTarget !== 'string' || typeof exampleStr !== 'string' || !exampleStr.trim()) {
    return null;
  }
  const variants = expandVocabTargetAccepted(rawTarget, langNorm);
  // Try longer variants first so full expressions ("to get up", "a school report") match cleanly
  const sorted = variants
    .map((v) => v.replace(/\s*\([^)]*\)/g, '').trim())
    .filter((v) => v.length >= 2)
    .sort((a, b) => b.length - a.length);

  for (const candidate of sorted) {
    const clean = candidate.replace(/\bone['’]s\b/gi, '(?:my|your|his|her|our|their)');
    const pattern = clean.includes('(?:') ? clean : escapeRegExp(clean);
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${pattern})(?=$|[^\\p{L}\\p{N}])`, 'iu');
    const match = re.exec(exampleStr);
    if (match) {
      const matchedText = match[2];
      const blanked = exampleStr.replace(re, '$1___');
      return { blanked, matchedText };
    }
  }

  // Fallback for regular inflected single verbs/nouns (plural -s/-es, past -ed, -ing)
  for (const candidate of sorted) {
    if (candidate.includes(' ') || candidate.length < 4) continue;
    const stem = candidate.replace(/(?:e|ar|er|ir|arse|erse|irse)$/i, '');
    if (stem.length < 3) continue;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRegExp(stem)}[\\p{L}]{0,5})(?=$|[^\\p{L}\\p{N}])`, 'iu');
    const match = re.exec(exampleStr);
    if (match && match[2].length >= stem.length) {
      const matchedText = match[2];
      const blanked = exampleStr.replace(re, '$1___');
      return { blanked, matchedText };
    }
  }
  return null;
}

/**
 * Return structured vocabulary list for study ("1. Apprendre") with mastery metadata,
 * theme labels, custom lists support, search, and mastery status filtering.
 */
function getVocabList(lang, filters = {}, db = null, langData = null) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (langNorm !== 'en' && langNorm !== 'es') return [];

  const opts = isPlainObject(filters) ? filters : {};
  const { vocabSrs, customLists, allWords } = getAllVocabWordsForLang(langNorm, db, langData);
  const themeMap = new Map();
  for (const t of Array.isArray(vocabSrs?.themes?.[langNorm]) ? vocabSrs.themes[langNorm] : []) {
    if (isPlainObject(t) && typeof t.id === 'string') {
      themeMap.set(t.id, t);
    }
  }
  for (const cl of customLists) {
    themeMap.set(`custom:${cl.id}`, { id: `custom:${cl.id}`, label: cl.title, fr: cl.title });
  }

  const themeId = resolveThemeFilterId(langNorm, opts.theme, vocabSrs);
  const levelFilter = opts.level ?? 'all';
  const masteryFilter =
    typeof opts.mastery === 'string' && opts.mastery.trim()
      ? opts.mastery.trim().toLowerCase()
      : 'all';
  const searchQuery =
    typeof opts.search === 'string' && opts.search.trim() ? normalizeText(opts.search) : '';
  const todayStr = resolveTodayKey(opts.today);
  const srsMap = isPlainObject(db?.langSRS?.vocab?.[langNorm]) ? db.langSRS.vocab[langNorm] : {};
  const speechLang = langNorm === 'en' ? 'en-GB' : 'es-ES';

  const result = [];
  for (const w of allWords) {
    if (!isPlainObject(w) || typeof w.id !== 'string') continue;
    if (themeId && normalizeText(w.theme) !== normalizeText(themeId)) continue;
    // Custom list items bypass built-in level restriction when viewing that specific custom list
    if (!w.isCustom && !matchesLevelFilter(w.level, levelFilter)) continue;

    const rawCard =
      isSafeKey(w.id) && Object.hasOwn(srsMap, w.id) && isPlainObject(srsMap[w.id])
        ? srsMap[w.id]
        : null;
    const mastery = getVocabMasteryMeta(rawCard, todayStr);

    if (masteryFilter === 'review' && mastery.status !== 'review') continue;
    if (masteryFilter === 'new' && mastery.status !== 'new') continue;
    if (masteryFilter === 'learning' && mastery.status !== 'learning' && mastery.status !== 'almost') continue;
    if (masteryFilter === 'mastered' && mastery.status !== 'mastered') continue;
    if (opts.onlyToReview && mastery.status !== 'review' && !(mastery.seen && mastery.ko > 0)) continue;

    if (searchQuery) {
      const hay = normalizeText(`${w.fr || ''} ${w.target || ''} ${w.example || ''} ${w.pos || ''}`);
      if (!hay.includes(searchQuery)) continue;
    }

    const tMeta = themeMap.get(w.theme);
    result.push({
      ...w,
      lang: langNorm,
      themeLabel: tMeta?.label || w.customListTitle || w.theme,
      themeFr: tMeta?.fr || w.customListTitle || w.theme,
      speakText: String(w.target || '').split('/')[0].trim(),
      speechLang,
      masteryStatus: mastery.status,
      masteryLabel: mastery.label,
      box: mastery.box,
      seen: mastery.seen,
      isDue: mastery.isDue,
      ok: mastery.ok,
      ko: mastery.ko
    });
  }
  return result;
}

/**
 * Compute per-theme progress counts (total, mastered, toReview, newCount, progressPct).
 */
function getVocabThemeStats(lang, level = 'up_to_4e', db = null, langData = null) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (langNorm !== 'en' && langNorm !== 'es') return [];

  const { vocabSrs, customLists } = getAllVocabWordsForLang(langNorm, db, langData);
  const builtInThemes = Array.isArray(vocabSrs?.themes?.[langNorm]) ? vocabSrs.themes[langNorm] : [];
  const allList = getVocabList(langNorm, { theme: 'all', level }, db, langData);

  const byTheme = new Map();
  for (const item of allList) {
    const arr = byTheme.get(item.theme) || [];
    arr.push(item);
    byTheme.set(item.theme, arr);
  }

  const summaries = [];
  for (const t of builtInThemes) {
    const items = byTheme.get(t.id) || [];
    const mastered = items.filter((i) => i.masteryStatus === 'mastered' || i.masteryStatus === 'almost').length;
    const toReview = items.filter((i) => i.masteryStatus === 'review').length;
    const newCount = items.filter((i) => i.masteryStatus === 'new').length;
    summaries.push({
      id: t.id,
      label: t.label,
      fr: t.fr,
      isCustom: false,
      total: items.length,
      mastered,
      toReview,
      newCount,
      progressPct: items.length > 0 ? Math.round((mastered / items.length) * 100) : 0
    });
  }
  for (const cl of customLists) {
    const slug = `custom:${cl.id}`;
    const items = byTheme.get(slug) || [];
    const mastered = items.filter((i) => i.masteryStatus === 'mastered' || i.masteryStatus === 'almost').length;
    const toReview = items.filter((i) => i.masteryStatus === 'review').length;
    const newCount = items.filter((i) => i.masteryStatus === 'new').length;
    summaries.push({
      id: slug,
      label: cl.title,
      fr: cl.title,
      isCustom: true,
      customListId: cl.id,
      source: cl.source,
      total: items.length,
      mastered,
      toReview,
      newCount,
      progressPct: items.length > 0 ? Math.round((mastered / items.length) * 100) : 0
    });
  }
  return summaries;
}

/**
 * Return structured False Friends reference list ("1. Fiche des pièges") with optional search filter.
 */
function getFalseFriendsList(lang, filters = {}, langData = null) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (langNorm !== 'en' && langNorm !== 'es') return [];

  const opts = isPlainObject(filters) ? filters : {};
  const vocabSrs = resolveVocabDataset(langData);
  const pool = Array.isArray(vocabSrs?.falseFriends?.[langNorm])
    ? vocabSrs.falseFriends[langNorm]
    : [];
  const searchQuery =
    typeof opts.search === 'string' && opts.search.trim() ? normalizeText(opts.search) : '';
  const speechLang = langNorm === 'en' ? 'en-GB' : 'es-ES';

  return pool
    .filter((ff) => {
      if (!isPlainObject(ff) || typeof ff.id !== 'string') return false;
      if (!searchQuery) return true;
      const hay = normalizeText(
        `${ff.word || ''} ${ff.falseFriendFr || ''} ${ff.realMeaningFr || ''} ${ff.realTranslation || ''} ${ff.trapNote || ''}`
      );
      return hay.includes(searchQuery);
    })
    .map((ff) => ({
      ...ff,
      lang: langNorm,
      speakText: ff.word,
      speechLang
    }));
}

/**
 * Build a thematic vocabulary drill with SRS due-card prioritization.
 * Resolves `theme` by both slug `id` (`"school"`), custom list (`"custom:<id>"`), and v5/M3 `.label`.
 * Supports modes `'fr_to_target'`, `'target_to_fr'`, `'qcm'`, `'qcm_target_to_fr'`,
 * `'qcm_fr_to_target'`, `'context'` (cloze sentence), and `'flashcard'`.
 */
function getVocabDrill(
  lang,
  options = {},
  db = null,
  rng = Math.random,
  langData = null
) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (langNorm !== 'en' && langNorm !== 'es') return [];

  const opts = isPlainObject(options) ? options : {};
  const rand = resolveRng(rng);
  const maxCount =
    opts.count !== undefined && Number.isFinite(Number(opts.count))
      ? Math.max(0, Math.trunc(Number(opts.count)))
      : 10;
  if (maxCount === 0) return [];

  const { vocabSrs, allWords } = getAllVocabWordsForLang(langNorm, db, langData);
  if (allWords.length === 0) return [];

  const themeId = resolveThemeFilterId(langNorm, opts.theme, vocabSrs);
  const levelFilter = opts.level ?? 'all';
  const vocabIdSet =
    Array.isArray(opts.vocabIds) && opts.vocabIds.length > 0
      ? new Set(opts.vocabIds.map((id) => String(id)))
      : null;

  const todayStr = resolveTodayKey(opts.today);
  const srsMap = isPlainObject(db?.langSRS?.vocab?.[langNorm]) ? db.langSRS.vocab[langNorm] : {};

  let filtered = allWords.filter((w) => {
    if (!isPlainObject(w) || typeof w.id !== 'string') return false;
    if (vocabIdSet && !vocabIdSet.has(w.id)) return false;
    if (!vocabIdSet) {
      if (themeId && normalizeText(w.theme) !== normalizeText(themeId)) return false;
      if (!w.isCustom && !matchesLevelFilter(w.level, levelFilter)) return false;
    }
    if (opts.onlyToReview) {
      const rawCard =
        isSafeKey(w.id) && Object.hasOwn(srsMap, w.id) && isPlainObject(srsMap[w.id])
          ? srsMap[w.id]
          : null;
      const m = getVocabMasteryMeta(rawCard, todayStr);
      if (m.status !== 'review' && !(m.seen && m.ko > 0)) return false;
    }
    return true;
  });
  if (filtered.length === 0) return [];

  const selected = selectBySrsPriority(filtered, srsMap, maxCount, rand, todayStr, (w) => w.id);

  const rawMode = typeof opts.mode === 'string' ? opts.mode.trim().toLowerCase() : 'fr_to_target';
  const mode =
    rawMode === 'target_to_fr' ||
    rawMode === 'qcm' ||
    rawMode === 'qcm_target_to_fr' ||
    rawMode === 'qcm_fr_to_target' ||
    rawMode === 'context' ||
    rawMode === 'flashcard'
      ? rawMode
      : 'fr_to_target';

  const langLabel = langNorm === 'en' ? 'anglais' : 'espagnol';
  const speechLang = langNorm === 'en' ? 'en-GB' : 'es-ES';

  return selected.map((w) => {
    const rawCard =
      isSafeKey(w.id) && Object.hasOwn(srsMap, w.id) && isPlainObject(srsMap[w.id])
        ? srsMap[w.id]
        : null;
    const mastery = getVocabMasteryMeta(rawCard, todayStr);
    const baseMeta = {
      vocabId: w.id,
      lang: langNorm,
      mode,
      theme: w.theme,
      level: w.level,
      pos: w.pos || '',
      fr: w.fr || '',
      target: w.target || '',
      example: w.example || '',
      speakText: String(w.target || '').split('/')[0].trim(),
      speechLang,
      srsBox: mastery.box,
      masteryStatus: mastery.status,
      masteryLabel: mastery.label,
      p: 1,
      tier: levelToTier(w.level),
      notionId: `${langNorm}.vocab.${w.theme}`
    };

    if (mode === 'context') {
      const cloze = blankVocabInExample(w.target, w.example, langNorm);
      if (cloze) {
        const accepted = [
          cloze.matchedText,
          ...expandVocabTargetAccepted(w.target, langNorm, w.pos)
        ];
        const uniq = [];
        const seenAcc = new Set();
        for (const ans of accepted) {
          const k = normalizeText(ans);
          if (ans && !seenAcc.has(k)) {
            seenAcc.add(k);
            uniq.push(ans);
          }
        }
        return {
          ...baseMeta,
          t: 'text',
          sentence: cloze.blanked,
          q: `Complète la phrase avec l’équivalent de « ${w.fr} » : ${cloze.blanked}`,
          a: uniq,
          x: `${w.example} — « ${w.target} » = ${w.fr}.`
        };
      }
    }

    if (mode === 'flashcard') {
      return {
        ...baseMeta,
        t: 'text',
        q: `${w.fr}${w.pos ? ` (${w.pos})` : ''}`,
        a: expandVocabTargetAccepted(w.target, langNorm, w.pos),
        x: `${w.fr} = ${w.target}.${w.example ? ` Ex. : ${w.example}` : ''}`
      };
    }

    if (mode === 'target_to_fr') {
      return {
        ...baseMeta,
        t: 'text',
        q: `Traduis en français : « ${w.target} »${w.pos ? ` (${w.pos})` : ''}`,
        a: expandSlashVariants(w.fr),
        x: `${w.target} = ${w.fr}.${w.example ? ` Ex. : ${w.example}` : ''}`
      };
    }

    if (mode === 'qcm' || mode === 'qcm_target_to_fr') {
      const sameThemePool = allWords.filter((other) => other.id !== w.id && other.theme === w.theme);
      const otherPool = allWords.filter((other) => other.id !== w.id && other.theme !== w.theme);
      const candidatePool = [...shuffle(sameThemePool, rand), ...shuffle(otherPool, rand)];
      const good = w.fr;
      const seenNorm = new Set([normalizeText(good)]);
      const distractors = [];
      for (const cand of candidatePool) {
        const k = normalizeText(cand.fr);
        if (cand.fr && !seenNorm.has(k)) {
          seenNorm.add(k);
          distractors.push(cand.fr);
          if (distractors.length === 3) break;
        }
      }
      const o = shuffle([good, ...distractors], rand);
      const a = o.indexOf(good);
      return {
        ...baseMeta,
        t: 'qcm',
        q: `Que signifie « ${w.target} » en français ?`,
        o,
        a: a >= 0 ? a : 0,
        x: `${w.target} = ${w.fr}.${w.example ? ` Ex. : ${w.example}` : ''}`
      };
    }

    if (mode === 'qcm_fr_to_target') {
      const sameThemePool = allWords.filter((other) => other.id !== w.id && other.theme === w.theme);
      const otherPool = allWords.filter((other) => other.id !== w.id && other.theme !== w.theme);
      const candidatePool = [...shuffle(sameThemePool, rand), ...shuffle(otherPool, rand)];
      const good = w.target;
      const seenNorm = new Set([normalizeText(good)]);
      const distractors = [];
      for (const cand of candidatePool) {
        const k = normalizeText(cand.target);
        if (cand.target && !seenNorm.has(k)) {
          seenNorm.add(k);
          distractors.push(cand.target);
          if (distractors.length === 3) break;
        }
      }
      const o = shuffle([good, ...distractors], rand);
      const a = o.indexOf(good);
      return {
        ...baseMeta,
        t: 'qcm',
        q: `Comment dit-on « ${w.fr} » en ${langLabel} ?`,
        o,
        a: a >= 0 ? a : 0,
        x: `${w.fr} = ${w.target}.${w.example ? ` Ex. : ${w.example}` : ''}`
      };
    }

    // Default: 'fr_to_target'
    return {
      ...baseMeta,
      t: 'text',
      q: `Traduis en ${langLabel} : « ${w.fr} »${w.pos ? ` (${w.pos})` : ''}`,
      a: expandVocabTargetAccepted(w.target, langNorm, w.pos),
      x: `${w.fr} = ${w.target}.${w.example ? ` Ex. : ${w.example}` : ''}`
    };
  });
}

/**
 * Record a vocabulary SRS outcome in `db.langSRS.vocab[lang][vocabId]` (Leitner boxes 1..5).
 */
function recordVocabResult(db, lang, vocabId, isCorrect, today = null) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (langNorm !== 'en' && langNorm !== 'es') return null;
  if (!isSafeKey(vocabId)) return null;

  const cleanId = vocabId.trim();
  const srs = ensureLangSRS(db);
  const langMap = srs ? srs.vocab[langNorm] : null;
  const prev = langMap && Object.hasOwn(langMap, cleanId) ? langMap[cleanId] : null;
  const next = reviewLeitnerCard(prev, isCorrect, today);
  if (langMap) {
    langMap[cleanId] = next;
  }
  return next;
}

/**
 * Build a trap-aware False Friends QCM drill for `'en'` or `'es'`.
 */
function getFalseFriendsDrill(lang, count = 8, rng = Math.random, langData = null) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (langNorm !== 'en' && langNorm !== 'es') return [];

  const rand = resolveRng(rng);
  const maxCount = Number.isFinite(Number(count)) ? Math.max(0, Math.trunc(Number(count))) : 8;
  if (maxCount === 0) return [];

  const vocabSrs = resolveVocabDataset(langData);
  const pool = Array.isArray(vocabSrs?.falseFriends?.[langNorm])
    ? vocabSrs.falseFriends[langNorm]
    : [];
  if (pool.length === 0) return [];

  const selected = shuffle(pool, rand).slice(0, maxCount);
  const langLabel = langNorm === 'en' ? 'anglais' : 'espagnol';
  const speechLang = langNorm === 'en' ? 'en-GB' : 'es-ES';

  return selected.map((ff) => {
    const good = ff.realMeaningFr;
    const trap = ff.falseFriendFr;
    const seen = new Set([normalizeText(good)]);
    const rawOpts = [good];

    if (trap && !seen.has(normalizeText(trap))) {
      seen.add(normalizeText(trap));
      rawOpts.push(trap);
    }

    const otherCandidates = shuffle(
      pool.filter((other) => other.id !== ff.id),
      rand
    );
    for (const cand of otherCandidates) {
      if (rawOpts.length >= 4) break;
      const k = normalizeText(cand.realMeaningFr);
      if (cand.realMeaningFr && !seen.has(k)) {
        seen.add(k);
        rawOpts.push(cand.realMeaningFr);
      }
    }

    const o = shuffle(rawOpts, rand);
    const a = o.indexOf(good);

    return {
      id: ff.id,
      t: 'qcm',
      lang: langNorm,
      word: ff.word,
      falseFriendFr: ff.falseFriendFr,
      realMeaningFr: ff.realMeaningFr,
      realTranslation: ff.realTranslation,
      example: ff.example || '',
      trapNote: ff.trapNote || '',
      q: `Attention au faux-ami ! Que signifie réellement « ${ff.word} » (${langLabel}) ?`,
      o,
      a: a >= 0 ? a : 0,
      x: `Faux-ami ! « ${ff.word} » signifie « ${ff.realMeaningFr} » (et NON « ${ff.falseFriendFr} »). ${ff.trapNote || ''} Ex. : ${ff.example || ''}`.trim(),
      speakText: ff.word,
      speechLang,
      p: 1,
      tier: 2,
      notionId: `${langNorm}.false_friends`
    };
  });
}

/**
 * Return logical connectors for `'fr'`, `'en'`, or `'es'`, optionally filtered by rhetorical function (`fnFilter`).
 */
function getConnectors(lang, fnFilter = 'all', langData = null) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (langNorm !== 'fr' && langNorm !== 'en' && langNorm !== 'es') return [];

  const vocabSrs = resolveVocabDataset(langData);
  const connectorsObj = isPlainObject(vocabSrs.connectors) ? vocabSrs.connectors : {};
  const list = Array.isArray(connectorsObj[langNorm]) ? connectorsObj[langNorm] : [];
  if (list.length === 0) return [];

  const fnMap = new Map();
  const functions = Array.isArray(connectorsObj.functions) ? connectorsObj.functions : [];
  for (const f of functions) {
    if (isPlainObject(f) && typeof f.id === 'string') {
      fnMap.set(f.id, f.label || f.id);
    }
  }

  const cleanFn =
    typeof fnFilter === 'string' && fnFilter.trim() && fnFilter.trim().toLowerCase() !== 'all'
      ? fnFilter.trim().toLowerCase()
      : null;

  const out = [];
  for (const c of list) {
    if (!isPlainObject(c)) continue;
    if (cleanFn && String(c.fn || '').toLowerCase() !== cleanFn) continue;
    out.push({
      ...c,
      fnLabel: fnMap.get(c.fn) || c.fn || ''
    });
  }
  return out;
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function blankConnectorInExample(connectorText, exampleStr) {
  if (typeof connectorText !== 'string' || typeof exampleStr !== 'string') return null;
  const cleanText = connectorText.replace(/\s*\([^)]*\)/g, '').trim();
  if (!cleanText || cleanText.includes('...')) return null;

  const branches = cleanText
    .split('/')
    .map((b) => b.trim())
    .filter(Boolean);

  for (const branch of branches) {
    const directRe = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRegExp(branch)})(?=$|[^\\p{L}\\p{N}])`, 'iu');
    if (directRe.test(exampleStr)) {
      return exampleStr.replace(directRe, '$1___');
    }
    if (/que$/i.test(branch)) {
      const stem = branch.slice(0, -3);
      const elidedRe = new RegExp(
        `(^|[^\\p{L}\\p{N}])(${escapeRegExp(stem)}qu['’])(?=[\\p{L}])`,
        'iu'
      );
      if (elidedRe.test(exampleStr)) {
        return exampleStr.replace(elidedRe, '$1___ ');
      }
    }
  }
  return null;
}

/**
 * Build a logical connectors QCM drill for `'fr'`, `'en'`, or `'es'`.
 * Draws distractors strictly from *different* rhetorical functions (`other.fn !== c.fn`)
 * to prevent synonym ambiguity.
 */
function buildConnectorsDrill(lang, count = 8, rng = Math.random, langData = null) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (langNorm !== 'fr' && langNorm !== 'en' && langNorm !== 'es') return [];

  const rand = resolveRng(rng);
  const maxCount = Number.isFinite(Number(count)) ? Math.max(0, Math.trunc(Number(count))) : 8;
  if (maxCount === 0) return [];

  const vocabSrs = resolveVocabDataset(langData);
  const functions = Array.isArray(vocabSrs?.connectors?.functions)
    ? vocabSrs.connectors.functions
    : [];
  const allConnectors = getConnectors(langNorm, 'all', langData);
  if (allConnectors.length === 0) return [];

  const selected = shuffle(allConnectors, rand).slice(0, maxCount);

  return selected.map((c) => {
    const fnLabel = c.fnLabel || c.fn;
    const blanked = blankConnectorInExample(c.text, c.example);

    if (blanked) {
      // Pick 3 distractors from distinct rhetorical functions (other.fn !== c.fn)
      const diffFnPool = shuffle(
        allConnectors.filter((other) => other.fn !== c.fn && other.id !== c.id),
        rand
      );
      const distractors = [];
      const usedFns = new Set([c.fn]);
      const usedTexts = new Set([normalizeText(c.text)]);

      for (const cand of diffFnPool) {
        if (distractors.length >= 3) break;
        const normText = normalizeText(cand.text);
        if (!usedFns.has(cand.fn) && !usedTexts.has(normText)) {
          usedFns.add(cand.fn);
          usedTexts.add(normText);
          distractors.push(cand.text);
        }
      }
      for (const cand of diffFnPool) {
        if (distractors.length >= 3) break;
        const normText = normalizeText(cand.text);
        if (!usedTexts.has(normText)) {
          usedTexts.add(normText);
          distractors.push(cand.text);
        }
      }

      const o = shuffle([c.text, ...distractors], rand);
      const a = o.indexOf(c.text);
      return {
        id: c.id,
        t: 'qcm',
        lang: langNorm,
        fn: c.fn,
        fnLabel,
        connector: c.text,
        example: c.example || '',
        q: `Complète avec le connecteur logique adapté (${fnLabel}) : « ${blanked} »`,
        o,
        a: a >= 0 ? a : 0,
        x: `« ${c.text} » (${fnLabel}${c.fr && langNorm !== 'fr' ? ` — ${c.fr}` : ''}). Ex. : ${c.example || ''}`,
        p: 1,
        tier: levelToTier(c.level),
        notionId: `${langNorm}.connectors`
      };
    }

    // Fallback for multi-part connectors (e.g. "Non seulement... mais encore"): function identification QCM
    const otherFnLabels = shuffle(
      functions.filter((f) => f.id !== c.fn).map((f) => f.label || f.id),
      rand
    ).slice(0, 3);
    const o = shuffle([fnLabel, ...otherFnLabels], rand);
    const a = o.indexOf(fnLabel);

    return {
      id: c.id,
      t: 'qcm',
      lang: langNorm,
      fn: c.fn,
      fnLabel,
      connector: c.text,
      example: c.example || '',
      q: `Quelle est la fonction logique du connecteur « ${c.text} » dans : « ${c.example} » ?`,
      o,
      a: a >= 0 ? a : 0,
      x: `« ${c.text} » exprime : ${fnLabel}.${c.fr && langNorm !== 'fr' ? ` (${c.fr})` : ''} Ex. : ${c.example || ''}`,
      p: 1,
      tier: levelToTier(c.level),
      notionId: `${langNorm}.connectors`
    };
  });
}

// ============================================================================
// MODULE 5 — LOCAL WEB SPEECH AUDIO DRILLS (100% PURE, ZERO DOM CALLS)
// ============================================================================

function resolveWritingDataset(langData) {
  const ld = resolveLangData(langData);
  if (isPlainObject(ld.writingPrompts)) return ld.writingPrompts;
  if (Array.isArray(ld.prompts) || isPlainObject(ld.audioDrills)) return ld;
  return { prompts: [], audioDrills: { en: [], es: [] } };
}

/**
 * Return pure speech-ready audio comprehension passages and QCM questions for `'en'`, `'es'`, or `'all'`.
 * Zero DOM / `window.speechSynthesis` calls.
 */
function getAudioComprehensionDrills(lang = 'all', langData = null) {
  const wp = resolveWritingDataset(langData);
  const audioDrills = isPlainObject(wp.audioDrills) ? wp.audioDrills : {};
  const langNorm = typeof lang === 'string' && lang.trim() ? lang.trim().toLowerCase() : 'all';

  let rawPassages = [];
  if (langNorm === 'en' || langNorm === 'es') {
    rawPassages = Array.isArray(audioDrills[langNorm]) ? audioDrills[langNorm] : [];
  } else if (langNorm === 'all') {
    rawPassages = [
      ...(Array.isArray(audioDrills.en) ? audioDrills.en : []),
      ...(Array.isArray(audioDrills.es) ? audioDrills.es : [])
    ];
  } else {
    return [];
  }

  return rawPassages
    .filter((p) => isPlainObject(p) && typeof p.id === 'string')
    .map((passage) => {
      const pLang = passage.lang === 'es' ? 'es' : 'en';
      const qs = Array.isArray(passage.questions) ? passage.questions : [];
      return {
        ...passage,
        lang: pLang,
        speechLang: pLang === 'en' ? 'en-GB' : 'es-ES',
        speakText: passage.transcript || '',
        recommendedRates: [0.75, 1.0],
        questions: qs.map((q, idx) => ({
          id: `${passage.id}_q${idx + 1}`,
          t: 'qcm',
          q: q.q || '',
          o: Array.isArray(q.o) ? q.o.slice() : [],
          a: Number.isInteger(q.a) ? q.a : 0,
          x: q.x || '',
          p: 1
        }))
      };
    });
}

/**
 * Build a pure speech-ready audio dictation drill for `'en'` or `'es'`
 * (`source: 'vocab' | 'irregular' | 'sentences' | 'mixed'`).
 * Zero DOM / `window.speechSynthesis` calls.
 */
function buildAudioDictationDrill(
  lang,
  options = {},
  db = null,
  rng = Math.random,
  langData = null
) {
  const langNorm = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (langNorm !== 'en' && langNorm !== 'es') return [];

  const opts = isPlainObject(options) ? options : {};
  const rand = resolveRng(rng);
  const maxCount =
    opts.count !== undefined && Number.isFinite(Number(opts.count))
      ? Math.max(0, Math.trunc(Number(opts.count)))
      : 8;
  if (maxCount === 0) return [];

  const rawSource = typeof opts.source === 'string' ? opts.source.trim().toLowerCase() : 'vocab';
  if (rawSource === 'irregular' && langNorm !== 'en') {
    return [];
  }

  const speechLang = langNorm === 'en' ? 'en-GB' : 'es-ES';
  const langLabel = langNorm === 'en' ? 'anglais' : 'espagnol';
  const todayStr = resolveTodayKey(opts.today);
  const levelFilter = opts.level ?? 'all';

  const buildVocabItems = (limit) => {
    const { vocabSrs, allWords } = getAllVocabWordsForLang(langNorm, db, langData);
    const themeId = resolveThemeFilterId(langNorm, opts.theme, vocabSrs);
    const filtered = allWords.filter((w) => {
      if (themeId && normalizeText(w.theme) !== normalizeText(themeId)) return false;
      if (!w.isCustom && !matchesLevelFilter(w.level, levelFilter)) return false;
      return true;
    });
    const srsMap = isPlainObject(db?.langSRS?.vocab?.[langNorm]) ? db.langSRS.vocab[langNorm] : {};
    const picked = selectBySrsPriority(filtered, srsMap, limit, rand, todayStr, (w) => w.id);
    return picked.map((w) => {
      const primaryTarget = String(w.target || '').split('/')[0].trim();
      return {
        id: `dict_${langNorm}_vocab_${w.id}`,
        t: 'text',
        lang: langNorm,
        speechLang,
        source: 'vocab',
        itemId: w.id,
        level: w.level,
        speakText: primaryTarget,
        q: `Écoute l'audio (${langLabel}) puis écris exactement ce que tu entends.`,
        a: expandVocabTargetAccepted(w.target, langNorm, w.pos),
        expected: w.target,
        hintFr: w.fr || '',
        ipaHint: '',
        example: w.example || '',
        x: `${w.target} (${w.fr}).${w.example ? ` Ex. : ${w.example}` : ''}`,
        recommendedRates: [0.75, 1.0],
        p: 1
      };
    });
  };

  const buildIrregularItems = (limit) => {
    if (langNorm !== 'en') return [];
    const verbs = getIrregularVerbs(
      { family: opts.family ?? 'all', level: levelFilter, today: todayStr },
      db,
      langData
    );
    const srsMap = isPlainObject(db?.langSRS?.enIrr) ? db.langSRS.enIrr : {};
    const picked = selectBySrsPriority(verbs, srsMap, limit, rand, todayStr, (v) => v.id);
    return picked.map((v) => {
      const p0 = v.pret.split('/')[0].trim();
      const pp0 = v.pp.split('/')[0].trim();
      const pretVariants = expandSlashVariants(v.pret);
      const ppVariants = expandSlashVariants(v.pp);
      return {
        id: `dict_en_irregular_${v.id}`,
        t: 'text',
        lang: 'en',
        speechLang: 'en-GB',
        source: 'irregular',
        itemId: v.id,
        level: v.level,
        speakText: `${v.base}, ${p0}, ${pp0}`,
        q: "Écoute les 3 formes du verbe irrégulier anglais puis écris-les (base / prétérit / participe passé).",
        a: [v.base, ...buildTripletCombinations(v.base, pretVariants, ppVariants)],
        expected: `${v.base} / ${p0} / ${pp0}`,
        hintFr: v.fr || '',
        ipaHint: Array.isArray(v.ipa) ? v.ipa.join(' · ') : '',
        example: v.ctxPret ? v.ctxPret.replace('___', p0) : '',
        x: `${v.base} — ${v.pret} — ${v.pp} (${v.fr}).`,
        recommendedRates: [0.75, 1.0],
        p: 1
      };
    });
  };

  const buildSentenceItems = (limit) => {
    const { vocabSrs, allWords } = getAllVocabWordsForLang(langNorm, db, langData);
    const themeId = resolveThemeFilterId(langNorm, opts.theme, vocabSrs);
    const withEx = allWords.filter(
      (w) =>
        isPlainObject(w) &&
        typeof w.example === 'string' &&
        w.example.trim() &&
        (w.isCustom || matchesLevelFilter(w.level, levelFilter)) &&
        (!themeId || normalizeText(w.theme) === normalizeText(themeId))
    );
    const picked = shuffle(withEx, rand).slice(0, limit);
    return picked.map((w) => ({
      id: `dict_${langNorm}_sentences_${w.id}`,
      t: 'text',
      lang: langNorm,
      speechLang,
      source: 'sentences',
      itemId: w.id,
      level: w.level,
      speakText: w.example.trim(),
      q: `Écoute la phrase en ${langLabel} puis écris exactement ce que tu entends.`,
      a: [w.example.trim()],
      expected: w.example.trim(),
      hintFr: `${w.fr} (${w.target})`,
      ipaHint: '',
      example: w.example.trim(),
      x: `${w.example.trim()} — Mot-clé : ${w.target} (${w.fr}).`,
      recommendedRates: [0.75, 1.0],
      p: 1
    }));
  };

  if (rawSource === 'irregular') {
    return buildIrregularItems(maxCount);
  }
  if (rawSource === 'sentences') {
    return buildSentenceItems(maxCount);
  }
  if (rawSource === 'mixed') {
    const pool = [
      ...buildVocabItems(maxCount),
      ...buildIrregularItems(maxCount),
      ...buildSentenceItems(maxCount)
    ];
    return shuffle(pool, rand).slice(0, maxCount);
  }
  return buildVocabItems(maxCount);
}

// ============================================================================
// MODULE 6 — WRITTEN EXPRESSION & COMPREHENSION WORKSHOP + WORD COUNTER
// ============================================================================

/**
 * Count words in French, English, or Spanish text using apostrophe-split (French Brevet standard:
 * `l'agneau` = 2 words, `c'est` = 2 words) while keeping hyphenated compounds (`au-dessous`,
 * `peut-être`, `eco-challenge`) as 1 word and ignoring standalone French punctuation (`: ; ! ? « » —`).
 */
function countWords(text) {
  if (typeof text !== 'string') return 0;
  const cleaned = text
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u0027]/g, ' ')
    .trim();
  if (!cleaned) return 0;
  const tokens = cleaned.match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu);
  return tokens ? tokens.length : 0;
}

/**
 * Evaluate live word count against `[min, max]` target bounds.
 */
function evaluateWordCountStatus(count, min, max) {
  const n = Number.isFinite(Number(count)) ? Math.max(0, Math.trunc(Number(count))) : 0;
  let lo = Number.isFinite(Number(min)) ? Math.max(0, Math.trunc(Number(min))) : 0;
  let hi = Number.isFinite(Number(max)) ? Math.max(0, Math.trunc(Number(max))) : Infinity;
  if (lo > hi) {
    [lo, hi] = [hi, lo];
  }

  if (n === 0 && lo > 0) {
    return {
      status: 'empty',
      inRange: false,
      count: 0,
      min: lo,
      max: hi,
      delta: -lo,
      tone: 'neutral',
      label: `0 mot (objectif : ${lo}–${hi} mots)`
    };
  }
  if (n < lo) {
    const diff = lo - n;
    return {
      status: 'under',
      inRange: false,
      count: n,
      min: lo,
      max: hi,
      delta: n - lo,
      tone: 'warn',
      label: `Trop court (${n}/${lo}–${hi} mots : encore ${diff} mot${diff > 1 ? 's' : ''})`
    };
  }
  if (n > hi) {
    const diff = n - hi;
    return {
      status: 'over',
      inRange: false,
      count: n,
      min: lo,
      max: hi,
      delta: n - hi,
      tone: 'warn',
      label: `Trop long (${n}/${lo}–${hi} mots : ${diff} mot${diff > 1 ? 's' : ''} en trop)`
    };
  }
  return {
    status: 'ok',
    inRange: true,
    count: n,
    min: lo,
    max: hi,
    delta: 0,
    tone: 'good',
    label: `Objectif atteint (${n}/${lo}–${hi} mots)`
  };
}

/**
 * Return guided reading & writing prompts filtered by language (`'fr'|'en'|'es'|'all'`) and level (`'4e'|'3e'|'all'`).
 */
function getWritingPrompts(lang = 'all', level = 'all', langData = null) {
  const wp = resolveWritingDataset(langData);
  const prompts = Array.isArray(wp.prompts) ? wp.prompts : [];
  if (prompts.length === 0) return [];

  const langNorm = typeof lang === 'string' && lang.trim() ? lang.trim().toLowerCase() : 'all';
  const out = [];

  for (const p of prompts) {
    if (!isPlainObject(p) || typeof p.id !== 'string') continue;
    if (langNorm !== 'all' && String(p.lang || '').toLowerCase() !== langNorm) continue;
    if (!matchesLevelFilter(p.level, level)) continue;

    const rubric = Array.isArray(p.rubric)
      ? p.rubric.map((r) => ({ ...r }))
      : [];
    const rubricMax = rubric.reduce((acc, r) => acc + (Number(r.max) || 0), 0);

    out.push({
      ...p,
      source: isPlainObject(p.source)
        ? {
            ...p.source,
            lines: Array.isArray(p.source.lines) ? p.source.lines.slice() : []
          }
        : { title: '', lines: [] },
      comprehensionQs: Array.isArray(p.comprehensionQs)
        ? p.comprehensionQs.map((q) => ({
            ...q,
            o: Array.isArray(q.o) ? q.o.slice() : []
          }))
        : [],
      suggestedConnectorFns: Array.isArray(p.suggestedConnectorFns)
        ? p.suggestedConnectorFns.slice()
        : [],
      analysis: Array.isArray(p.analysis) ? p.analysis.slice() : [],
      errors: Array.isArray(p.errors) ? p.errors.slice() : [],
      rubric,
      rubricMax,
      modelWordCount: countWords(p.model || '')
    });
  }

  return out;
}

export { LEITNER_INTERVALS, getIrregularVerbs, buildIrregularDrill, recordIrregularResult, getGrammarRules, buildGrammarDrill, explainGrammarError, recordGrammarResult, buildConjugationDrill, buildValeursDesTempsDrill, recordConjugationResult, getConjugationHeatmap, getConjugationTable, getVocabMasteryMeta, getVocabList, getVocabThemeStats, getVocabDrill, recordVocabResult, getFalseFriendsList, getFalseFriendsDrill, getConnectors, buildConnectorsDrill, getAudioComprehensionDrills, buildAudioDictationDrill, countWords, evaluateWordCountStatus, getWritingPrompts };
