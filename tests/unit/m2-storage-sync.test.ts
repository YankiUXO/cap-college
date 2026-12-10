import 'fake-indexeddb/auto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, beforeEach } from 'vitest';
import { buildSocraticPrompt, askOptionalAi, createDefaultAiConfig } from '../../src/core/ai-connector';
import { normalizeQuestion, prepareQuestion } from '../../src/core/grading';
import { getDstFormat } from '../../src/core/types';
import type { ControleBlancResult, DstExam } from '../../src/core/types';
import {
  DB_NAME,
  DB_VERSION,
  createEmptyDatabase,
  createEmptyLangSRS,
  createEmptyLangStats,
  loadDatabase,
  saveDatabase,
  resetMemoryFallback,
  dbToSyncPayload,
  normalizeControleBlancResults,
  normalizeLangSRS,
  normalizeLangStats,
  normalizeStudyPace,
  hashPin,
  verifyPin,
} from '../../src/storage/db';
import {
  encodeSyncCode,
  decodeSyncCode,
  validateSyncPayload,
  mergeSyncPayloads,
  applySyncPayloadToDb,
  renderQrSvg,
  SyncDecodeError,
} from '../../src/storage/sync';
import { importLegacyProgression, importClassPack } from '../../src/storage/legacy-import';
import { getAllSubjectPacks } from '../../src/data/registry';
import { recordIrregularResult } from '../../src/engines/language-ateliers.js';

describe('M2 — IndexedDB, Sync JSON/QR, Legacy V5–V10 & Pack Import, AI Connector', () => {
  beforeEach(() => {
    resetMemoryFallback();
  });

  it('persists and reloads state cleanly through IndexedDB + verifies PIN hashing', async () => {
    const db = createEmptyDatabase(1000);
    db.profile.displayName = 'Léo';
    db.settings.parentPinHash = hashPin('1234');
    db.exams['ev1'] = {
      id: 'ev1',
      subjectId: 'maths',
      title: 'DS Pythagore',
      examDate: '2026-12-12',
      chapterIds: ['m_pyth'],
      createdAt: 1000,
      updatedAt: 1000,
    };
    await saveDatabase(db);
    const loaded = await loadDatabase();
    expect(loaded.profile.displayName).toBe('Léo');
    expect(loaded.exams['ev1']?.title).toBe('DS Pythagore');
    expect(verifyPin('1234', loaded.settings.parentPinHash)).toBe(true);
    expect(verifyPin('0000', loaded.settings.parentPinHash)).toBe(false);
  });

  it('encodes/decodes CAP4E1 sync codes, rejects corrupted codes, merges smartly, and renders offline QR SVG', () => {
    const dbA = createEmptyDatabase(1000);
    dbA.fsrs['m_pyth:m0'] = {
      id: 'm_pyth:m0',
      kind: 'method',
      stability: 3,
      difficulty: 5,
      elapsedDays: 1,
      scheduledDays: 3,
      reps: 2,
      lapses: 0,
      state: 'review',
      dueDate: '2026-12-10',
      overconfidenceCount: 1,
      updatedAt: 2000,
    };
    dbA.streak.current = 3;
    dbA.streak.best = 4;
    dbA.streak.lastActiveDate = '2026-12-06';

    const code = encodeSyncCode(dbToSyncPayload(dbA, 2000));
    expect(code.startsWith('CAP4E1:')).toBe(true);
    const decoded = decodeSyncCode(code);
    expect(decoded.fsrs['m_pyth:m0']?.reps).toBe(2);

    expect(() => decodeSyncCode(code + 'X')).toThrow(SyncDecodeError);
    expect(() => decodeSyncCode('INVALID')).toThrow(SyncDecodeError);

    const dbB = createEmptyDatabase(1500);
    dbB.exams['ev_phys'] = {
      id: 'ev_phys',
      subjectId: 'phys',
      title: 'IE Ohm',
      examDate: '2026-12-15',
      chapterIds: ['p_elec'],
      createdAt: 1500,
      updatedAt: 2500,
    };
    const merged = mergeSyncPayloads(dbToSyncPayload(dbA, 2000), dbToSyncPayload(dbB, 2500));
    expect(merged.fsrs['m_pyth:m0']?.reps).toBe(2);
    expect(merged.exams['ev_phys']?.title).toBe('IE Ohm');
    expect(merged.streak.current).toBe(3);

    const svg = renderQrSvg(code);
    expect(svg).toContain('<svg');
    expect(svg).toContain('<rect');
    const withoutXmlNs = svg.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '');
    expect(withoutXmlNs).not.toMatch(/https?:\/\//i);
  });

  it('migrates V6-V10 progression safely and deduplicates Pack_Anglais_Francais_4e.json without XSS/prototype pollution', () => {
    const db = createEmptyDatabase(1000);
    const legacyV9 = {
      schemaVersion: 6,
      mastery: { 'm.4.pyth_hyp': { score: 80, attempts: 4, tier: 3 } },
      flashSRS: { 'm_pyth_0': { box: 3, due: '2026-12-08' } },
      events: [{ id: 'ev_old', date: '2026-12-20', sid: 'maths', chId: 'm_pyth', label: 'DS Maths' }],
      streak: { current: 5, best: 7, lastDate: '2026-12-06' },
    };
    const { db: migrated, result } = importLegacyProgression(db, legacyV9, 3000);
    expect(result.ok).toBe(true);
    expect(result.importedNotions).toBe(1);
    expect(result.importedFsrs).toBeGreaterThanOrEqual(2);
    expect(result.importedExams).toBe(1);
    expect(migrated.streak.current).toBe(5);

    const builtInIds = new Set(
      getAllSubjectPacks('4e').flatMap((p) => p.chapters.map((c) => c.id)),
    );
    const localPackPath = '/home/antigravity/upload/Pack_Anglais_Francais_4e.json';
    const dupPackRaw = existsSync(localPackPath)
      ? JSON.parse(readFileSync(localPackPath, 'utf8'))
      : {
          name: 'Pack Anglais & Français 4e (intégré)',
          chapters: [{ id: 'm_pyth', sid: 'maths', title: 'Théorème de Pythagore' }],
        };
    const packRes = importClassPack(dupPackRaw, builtInIds);
    expect(packRes.ok).toBe(true);
    expect(packRes.status).toBe('already_integrated');

    // Malicious XSS + prototype pollution pack test
    const evilPack = JSON.parse(
      '{"name":"<script>window.__xss=1</script>Evil","__proto__":{"polluted":true},"chapters":[{"id":"custom_ch_1","sid":"maths","title":"<img src=x onerror=alert(1)>Test","lesson":[{"h":"Intro","c":"<p>Safe</p><script>alert(1)</script>"}]}]}',
    );
    const safeRes = importClassPack(evilPack, builtInIds);
    expect(safeRes.ok).toBe(true);
    expect(safeRes.status).toBe('imported');
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(safeRes.pack?.chapters[0]?.lesson[0]?.html).not.toContain('<script');
  });

  it('builds a Socratic prompt locally and refuses network calls when AI connector is disabled', async () => {
    const prompt = buildSocraticPrompt({
      grade: '4e',
      subjectName: 'Mathématiques',
      chapterTitle: 'Théorème de Pythagore',
      methodIfAsked: "Calculer l'hypoténuse",
      methodSteps: 'AB² + AC² = BC² puis racine carrée',
      commonTrap: 'Oublier la racine carrée à la fin',
      studentQuestion: 'Je ne sais pas par où commencer',
    });
    expect(prompt).toContain('NE DONNE PAS la réponse finale');
    expect(prompt).toContain('Théorème de Pythagore');

    const cfg = createDefaultAiConfig();
    await expect(askOptionalAi(prompt, cfg)).rejects.toThrow();
  });

  it('persists and reloads langSRS and langStats in meta store without bumping DB_VERSION', async () => {
    expect(DB_VERSION).toBe(1);
    const db = createEmptyDatabase(2000);
    db.langSRS.enIrr['be'] = {
      box: 3,
      nextReview: '2026-12-13',
      ok: 4,
      ko: 1,
      lastReview: '2026-12-06',
    };
    db.langSRS.vocab.en['v_en_1'] = {
      box: 2,
      nextReview: '2026-12-09',
      ok: 2,
      ko: 0,
      lastReview: '2026-12-06',
    };
    db.langSRS.vocab.es['v_es_1'] = {
      box: 4,
      nextReview: '2026-12-20',
      ok: 5,
      ko: 1,
      lastReview: '2026-12-06',
    };
    db.langSRS.grammar['en_past_simple'] = { ok: 7, ko: 3, score: 70 };
    db.langStats.conj.fr['etre|imparfait'] = { ok: 5, ko: 1, lastKo: '2026-12-05' };
    db.langStats.conj.es['ser|presente'] = { ok: 3, ko: 0 };

    await saveDatabase(db);
    resetMemoryFallback();
    const loaded = await loadDatabase();

    expect(loaded.langSRS.enIrr['be']).toEqual(db.langSRS.enIrr['be']);
    expect(loaded.langSRS.vocab.en['v_en_1']).toEqual(db.langSRS.vocab.en['v_en_1']);
    expect(loaded.langSRS.vocab.es['v_es_1']).toEqual(db.langSRS.vocab.es['v_es_1']);
    expect(loaded.langSRS.grammar['en_past_simple']).toEqual({ ok: 7, ko: 3, score: 70 });
    expect(loaded.langStats.conj.fr['etre|imparfait']).toEqual({
      ok: 5,
      ko: 1,
      lastKo: '2026-12-05',
    });
    expect(loaded.langStats.conj.es['ser|presente']).toEqual({ ok: 3, ko: 0 });
    expect('lastKo' in (loaded.langStats.conj.es['ser|presente'] ?? {})).toBe(false);
  });

  it('defaults missing pre-M1a meta keys and normalizes corrupted langSRS/langStats safely against prototype pollution', async () => {
    const db = createEmptyDatabase(2500);
    await saveDatabase(db);

    // 1. Delete langSRS & langStats directly from meta store to simulate pre-M1a browser
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onsuccess = () => {
        const idb = req.result;
        const tx = idb.transaction(['meta'], 'readwrite');
        const store = tx.objectStore('meta');
        store.delete('langSRS');
        store.delete('langStats');
        tx.oncomplete = () => {
          idb.close();
          resolve();
        };
        tx.onerror = () => {
          idb.close();
          reject(tx.error);
        };
      };
      req.onerror = () => reject(req.error);
    });

    resetMemoryFallback();
    const preM1aLoaded = await loadDatabase();
    expect(preM1aLoaded.langSRS).toEqual(createEmptyLangSRS());
    expect(preM1aLoaded.langStats).toEqual(createEmptyLangStats());

    // 2. Write corrupted & prototype-polluting values into meta store
    const malformedSrs = JSON.parse(
      '{"enIrr":{"badHigh":{"box":99,"ok":-5,"ko":2.9,"nextReview":"bad-date","lastReview":"2026-12-06"},"badLow":{"srsBox":-4,"ok":"NaN","ko":0},"__proto__":{"box":5,"ok":1,"ko":0},"constructor":{"box":5,"ok":1,"ko":0}},"vocab":null,"grammar":{"r1":{"ok":3,"ko":1,"score":999},"prototype":{"ok":1,"ko":0,"score":100}}}',
    );
    const malformedStats = JSON.parse(
      '{"conj":{"fr":{"aller|present":{"ok":-2,"ko":4,"lastKo":"invalid"},"__proto__":{"ok":9,"ko":0}},"es":null}}',
    );

    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onsuccess = () => {
        const idb = req.result;
        const tx = idb.transaction(['meta'], 'readwrite');
        const store = tx.objectStore('meta');
        store.put({ key: 'langSRS', value: malformedSrs });
        store.put({ key: 'langStats', value: malformedStats });
        tx.oncomplete = () => {
          idb.close();
          resolve();
        };
        tx.onerror = () => {
          idb.close();
          reject(tx.error);
        };
      };
      req.onerror = () => reject(req.error);
    });

    resetMemoryFallback();
    const sanitized = await loadDatabase();
    expect(sanitized.langSRS.enIrr['badHigh']).toEqual({
      box: 5,
      ok: 0,
      ko: 2,
      nextReview: '',
      lastReview: '2026-12-06',
    });
    expect(sanitized.langSRS.enIrr['badLow']).toEqual({
      box: 1,
      ok: 0,
      ko: 0,
      nextReview: '',
      lastReview: '',
    });
    expect(Object.hasOwn(sanitized.langSRS.enIrr, '__proto__')).toBe(false);
    expect(Object.hasOwn(sanitized.langSRS.enIrr, 'constructor')).toBe(false);
    expect(sanitized.langSRS.vocab).toEqual({ en: {}, es: {} });
    expect(sanitized.langSRS.grammar['r1']).toEqual({ ok: 3, ko: 1, score: 75 });
    expect(Object.hasOwn(sanitized.langSRS.grammar, 'prototype')).toBe(false);
    expect(sanitized.langStats.conj.fr['aller|present']).toEqual({ ok: 0, ko: 4 });
    expect(sanitized.langStats.conj.es).toEqual({});
    expect(({} as Record<string, unknown>)['box']).toBeUndefined();

    // Direct helper normalization check
    expect(normalizeLangSRS(null)).toEqual(createEmptyLangSRS());
    expect(normalizeLangStats('corrupted')).toEqual(createEmptyLangStats());
  });

  it('syncs langSRS/langStats through CAP4E1 codes, stays backward-compatible with legacy payloads, and merges commutatively & idempotently', () => {
    const dbA = createEmptyDatabase(1000);
    dbA.deviceId = 'dev_A';
    dbA.langSRS.enIrr['go'] = {
      box: 3,
      nextReview: '2026-12-12',
      ok: 3,
      ko: 0,
      lastReview: '2026-12-05',
    };
    dbA.langSRS.enIrr['see'] = {
      box: 2,
      nextReview: '2026-12-09',
      ok: 1,
      ko: 1,
      lastReview: '2026-12-06',
    };
    dbA.langSRS.vocab.en['house'] = {
      box: 2,
      nextReview: '2026-12-09',
      ok: 2,
      ko: 0,
      lastReview: '2026-12-06',
    };
    dbA.langSRS.grammar['g1'] = { ok: 4, ko: 1, score: 80 };
    dbA.langStats.conj.fr['faire|futur'] = { ok: 2, ko: 1, lastKo: '2026-12-04' };
    dbA.langStats.conj.es['tener|presente'] = { ok: 3, ko: 0 };

    const dbB = createEmptyDatabase(1500);
    dbB.deviceId = 'dev_B';
    // Newer-day failure on 'go' (box drops 3 -> 1) MUST win over older-day box 3
    dbB.langSRS.enIrr['go'] = {
      box: 1,
      nextReview: '2026-12-07',
      ok: 2,
      ko: 1,
      lastReview: '2026-12-06',
    };
    // Same-day review on 'see' with higher Leitner box wins
    dbB.langSRS.enIrr['see'] = {
      box: 4,
      nextReview: '2026-12-20',
      ok: 4,
      ko: 1,
      lastReview: '2026-12-06',
    };
    // Disjoint verb only on device B
    dbB.langSRS.enIrr['take'] = {
      box: 2,
      nextReview: '2026-12-09',
      ok: 1,
      ko: 0,
      lastReview: '2026-12-06',
    };
    dbB.langSRS.vocab.es['perro'] = {
      box: 3,
      nextReview: '2026-12-13',
      ok: 3,
      ko: 0,
      lastReview: '2026-12-06',
    };
    dbB.langSRS.grammar['g1'] = { ok: 2, ko: 4, score: 33 };
    dbB.langStats.conj.fr['faire|futur'] = { ok: 5, ko: 2, lastKo: '2026-12-06' };
    dbB.langStats.conj.es['tener|presente'] = { ok: 4, ko: 0 };

    const payloadA = dbToSyncPayload(dbA, 2000);
    const payloadB = dbToSyncPayload(dbB, 2500);

    // Round-trip via CAP4E1 sync code
    const codeA = encodeSyncCode(payloadA);
    const decodedA = decodeSyncCode(codeA);
    expect(decodedA.langSRS).toEqual(payloadA.langSRS);
    expect(decodedA.langStats).toEqual(payloadA.langStats);

    // Legacy payload without langSRS/langStats decodes cleanly and preserves local data
    const legacyRaw = { ...payloadB };
    delete legacyRaw.langSRS;
    delete legacyRaw.langStats;
    const legacyDecoded = decodeSyncCode(encodeSyncCode(legacyRaw));
    expect(legacyDecoded.langSRS).toBeUndefined();
    expect(legacyDecoded.langStats).toBeUndefined();
    const validatedLegacy = validateSyncPayload(legacyRaw);
    expect(validatedLegacy.langSRS).toBeUndefined();
    expect(validatedLegacy.langStats).toBeUndefined();
    const appliedLegacy = applySyncPayloadToDb(dbA, legacyDecoded);
    expect(appliedLegacy.langSRS).toEqual(dbA.langSRS);
    expect(appliedLegacy.langStats).toEqual(dbA.langStats);

    // Commutative & idempotent merge
    const mergedAB = mergeSyncPayloads(payloadA, payloadB);
    const mergedBA = mergeSyncPayloads(payloadB, payloadA);
    const mergedAA = mergeSyncPayloads(payloadA, payloadA);

    expect(mergedAB.langSRS).toEqual(mergedBA.langSRS);
    expect(mergedAB.langStats).toEqual(mergedBA.langStats);
    expect(mergedAA.langSRS).toEqual(payloadA.langSRS);
    expect(mergedAA.langStats).toEqual(payloadA.langStats);

    // Pedagogical tie-breaking verification
    expect(mergedAB.langSRS?.enIrr['go']).toEqual({
      box: 1,
      nextReview: '2026-12-07',
      ok: 3,
      ko: 1,
      lastReview: '2026-12-06',
    });
    expect(mergedAB.langSRS?.enIrr['see']).toEqual({
      box: 4,
      nextReview: '2026-12-20',
      ok: 4,
      ko: 1,
      lastReview: '2026-12-06',
    });
    expect(mergedAB.langSRS?.enIrr['take']?.box).toBe(2);
    expect(mergedAB.langSRS?.vocab.en['house']?.box).toBe(2);
    expect(mergedAB.langSRS?.vocab.es['perro']?.box).toBe(3);
    // grammar: ok=max(4,2)=4, ko=max(1,4)=4 => score=50
    expect(mergedAB.langSRS?.grammar['g1']).toEqual({ ok: 4, ko: 4, score: 50 });
    expect(mergedAB.langStats?.conj.fr['faire|futur']).toEqual({
      ok: 5,
      ko: 2,
      lastKo: '2026-12-06',
    });
    expect(mergedAB.langStats?.conj.es['tener|presente']).toEqual({ ok: 4, ko: 0 });
    expect('lastKo' in (mergedAB.langStats?.conj.es['tener|presente'] ?? {})).toBe(false);

    // applySyncPayloadToDb applies merged language state
    const applied = applySyncPayloadToDb(dbA, payloadB);
    expect(applied.langSRS).toEqual(mergedAB.langSRS);
    expect(applied.langStats).toEqual(mergedAB.langStats);
  });

  it('rejects impossible calendar dates and non-number/non-string numeric inputs (arrays, Symbols) without throwing or sync poisoning', () => {
    const normalized = normalizeLangSRS({
      enIrr: {
        badDates: {
          box: 2,
          ok: 1,
          ko: 0,
          nextReview: '2026-99-99',
          lastReview: '2026-02-30',
        },
        badDatesZero: {
          box: 2,
          ok: 1,
          ko: 0,
          nextReview: '2026-00-00',
          lastReview: '0000-00-00',
        },
        nonLeap: {
          box: 2,
          ok: 1,
          ko: 0,
          nextReview: '2025-02-29',
          lastReview: '1969-12-31',
        },
        leapValid: {
          box: 3,
          ok: 2,
          ko: 0,
          nextReview: '2024-02-29',
          lastReview: '2026-12-07',
        },
        arrayCoercion: {
          box: [4],
          ok: [5],
          ko: [2],
          nextReview: '2026-12-07',
          lastReview: '2026-12-07',
        },
        symbolCard: {
          box: Symbol('box'),
          ok: Symbol('ok'),
          ko: Symbol('ko'),
          nextReview: Symbol('next'),
          lastReview: Symbol('last'),
        },
      },
      grammar: {
        symRule: {
          ok: Symbol('ok'),
          ko: [3],
          score: Symbol('score'),
        },
        arrRule: {
          ok: [],
          ko: true,
          score: [88],
        },
      },
    });

    expect(normalized.enIrr['badDates']).toEqual({
      box: 2,
      ok: 1,
      ko: 0,
      nextReview: '',
      lastReview: '',
    });
    expect(normalized.enIrr['badDatesZero']).toEqual({
      box: 2,
      ok: 1,
      ko: 0,
      nextReview: '',
      lastReview: '',
    });
    expect(normalized.enIrr['nonLeap']).toEqual({
      box: 2,
      ok: 1,
      ko: 0,
      nextReview: '',
      lastReview: '',
    });
    expect(normalized.enIrr['leapValid']).toEqual({
      box: 3,
      ok: 2,
      ko: 0,
      nextReview: '2024-02-29',
      lastReview: '2026-12-07',
    });
    // Arrays and Symbols are strictly rejected (never coerced or throwing TypeError)
    expect(normalized.enIrr['arrayCoercion']).toEqual({
      box: 1,
      ok: 0,
      ko: 0,
      nextReview: '2026-12-07',
      lastReview: '2026-12-07',
    });
    expect(normalized.enIrr['symbolCard']).toEqual({
      box: 1,
      ok: 0,
      ko: 0,
      nextReview: '',
      lastReview: '',
    });
    expect(normalized.grammar['symRule']).toEqual({ ok: 0, ko: 0, score: 0 });
    expect(normalized.grammar['arrRule']).toEqual({ ok: 0, ko: 0, score: 0 });

    const normStats = normalizeLangStats({
      conj: {
        fr: {
          'etre|present': { ok: [2], ko: Symbol('ko'), lastKo: '2026-99-99' },
          'avoir|present': { ok: 3, ko: 1, lastKo: '2024-02-29' },
        },
      },
    });
    expect(normStats.conj.fr['etre|present']).toEqual({ ok: 0, ko: 0 });
    expect(normStats.conj.fr['avoir|present']).toEqual({ ok: 3, ko: 1, lastKo: '2024-02-29' });

    // Poisoned date cannot downgrade a legitimate card during sync merge
    const dbLegit = createEmptyDatabase(1000);
    dbLegit.langSRS.enIrr['be'] = {
      box: 4,
      nextReview: '2026-12-21',
      ok: 3,
      ko: 0,
      lastReview: '2026-12-07',
    };
    const dbCorrupt = createEmptyDatabase(1000);
    dbCorrupt.langSRS.enIrr['be'] = {
      box: 1,
      nextReview: '2026-99-99',
      ok: 0,
      ko: 1,
      lastReview: '2026-99-99',
    };
    const merged = mergeSyncPayloads(dbToSyncPayload(dbLegit), dbToSyncPayload(dbCorrupt));
    expect(merged.langSRS?.enIrr['be']).toEqual({
      box: 4,
      nextReview: '2026-12-21',
      ok: 3,
      ko: 1,
      lastReview: '2026-12-07',
    });
  });

  it('merges langSRS cards associatively across 3 devices using real recordIrregularResult outputs', () => {
    const recordIrr = recordIrregularResult as unknown as (
      db: ReturnType<typeof createEmptyDatabase>,
      verbId: string,
      correct: boolean,
      todayIso?: string,
    ) => unknown;

    const dbA = createEmptyDatabase(1000);
    dbA.deviceId = 'dev_A';
    recordIrr(dbA, 'be', true, '2026-12-07');
    recordIrr(dbA, 'be', true, '2026-12-07');

    const dbB = createEmptyDatabase(1000);
    dbB.deviceId = 'dev_B';
    recordIrr(dbB, 'be', false, '2026-12-07');
    recordIrr(dbB, 'be', false, '2026-12-07');

    const dbC = createEmptyDatabase(1000);
    dbC.deviceId = 'dev_C';
    recordIrr(dbC, 'be', false, '2026-12-07');
    recordIrr(dbC, 'be', false, '2026-12-07');
    recordIrr(dbC, 'be', true, '2026-12-07');

    const pA = dbToSyncPayload(dbA, 2000);
    const pB = dbToSyncPayload(dbB, 2000);
    const pC = dbToSyncPayload(dbC, 2000);

    const leftAssoc = mergeSyncPayloads(mergeSyncPayloads(pA, pB), pC);
    const rightAssoc = mergeSyncPayloads(pA, mergeSyncPayloads(pB, pC));
    const permuted = mergeSyncPayloads(mergeSyncPayloads(pC, pA), pB);

    expect(leftAssoc.langSRS).toEqual(rightAssoc.langSRS);
    expect(leftAssoc.langSRS).toEqual(permuted.langSRS);
    expect(leftAssoc.langSRS?.enIrr['be']).toEqual({
      box: 3,
      nextReview: '2026-12-14',
      ok: 2,
      ko: 2,
      lastReview: '2026-12-07',
    });
  });

  it('normalizes controleBlancResults safely (prototype pollution, malformed items, invalid dates, NaN/Infinity/Symbol/over-total clamping, deterministic dedup & sort)', () => {
    expect(normalizeControleBlancResults(null)).toEqual([]);
    expect(normalizeControleBlancResults(undefined)).toEqual([]);
    expect(normalizeControleBlancResults('bad')).toEqual([]);
    expect(normalizeControleBlancResults({ id: 'x' })).toEqual([]);

    const rawMixed: unknown[] = [
      null,
      42,
      [],
      // Forbidden prototype keys must be dropped
      { id: '__proto__', dstId: 'dst1', score20: 15, earned: 15, total: 20, updatedAt: 1000 },
      { id: 'constructor', dstId: 'dst1', score20: 15, earned: 15, total: 20, updatedAt: 1000 },
      { id: 'prototype', dstId: 'dst1', score20: 15, earned: 15, total: 20, updatedAt: 1000 },
      { id: 'cb_bad_dst', dstId: '__proto__', score20: 15, earned: 15, total: 20, updatedAt: 1000 },
      // Missing / empty id or dstId must be dropped
      { id: '   ', dstId: 'dst1', score20: 10, earned: 10, total: 20, updatedAt: 1000 },
      { id: 'cb_no_dst', dstId: '', score20: 10, earned: 10, total: 20, updatedAt: 1000 },
      { id: Symbol('id'), dstId: 'dst1', score20: 10, earned: 10, total: 20, updatedAt: 1000 },
      // Valid record with numeric clamping, -0 normalization, invalid date & non-string fields
      {
        id: '  cb_clamp  ',
        dstId: '  m_pyth:dst0  ',
        chapterId: Symbol('ch'),
        subjectId: ['maths'],
        title: '  Pythagore  ',
        date: '2026-02-30',
        score20: 27.86,
        earned: 99,
        total: 20,
        updatedAt: 3000.9,
      },
      // NaN / Infinity / Symbol / negative values default safely to 0 without throwing
      {
        id: 'cb_nan',
        dstId: 'f_conj:dst0',
        chapterId: 'f_conj',
        subjectId: 'fr',
        title: 'Conjugaison',
        date: '2024-02-29',
        score20: Number.NaN,
        earned: -0,
        total: Number.POSITIVE_INFINITY,
        updatedAt: Symbol('ts'),
      },
      // Duplicate id: lower updatedAt should lose
      {
        id: 'cb_dup',
        dstId: 'p_tens:dst0',
        chapterId: 'p_tens',
        subjectId: 'phys',
        title: 'Ancien',
        date: '2026-12-01',
        score20: 19,
        earned: 19,
        total: 20,
        updatedAt: 1000,
      },
      {
        id: 'cb_dup',
        dstId: 'p_tens:dst0',
        chapterId: 'p_tens',
        subjectId: 'phys',
        title: 'Récent',
        date: '2026-12-05',
        score20: 14.26,
        earned: 14.25,
        total: 20,
        updatedAt: 2000,
      },
      // Equal updatedAt tie-break: higher score20 wins deterministically
      {
        id: 'cb_tie',
        dstId: 's_geo:dst0',
        chapterId: 's_geo',
        subjectId: 'svt',
        title: 'Tie A',
        date: '2026-12-06',
        score20: 12.5,
        earned: 12.5,
        total: 20,
        updatedAt: 2500,
      },
      {
        id: 'cb_tie',
        dstId: 's_geo:dst0',
        chapterId: 's_geo',
        subjectId: 'svt',
        title: 'Tie B',
        date: '2026-12-06',
        score20: 16.0,
        earned: 16,
        total: 20,
        updatedAt: 2500,
      },
    ];

    const normalized = normalizeControleBlancResults(rawMixed);
    expect(normalized.map((r) => r.id)).toEqual(['cb_nan', 'cb_dup', 'cb_tie', 'cb_clamp']);
    expect(normalized[0]).toEqual({
      id: 'cb_nan',
      dstId: 'f_conj:dst0',
      chapterId: 'f_conj',
      subjectId: 'fr',
      title: 'Conjugaison',
      date: '2024-02-29',
      score20: 0,
      earned: 0,
      total: 0,
      updatedAt: 0,
    });
    expect(Object.is(normalized[0]?.earned, -0)).toBe(false);
    expect(normalized[1]).toEqual({
      id: 'cb_dup',
      dstId: 'p_tens:dst0',
      chapterId: 'p_tens',
      subjectId: 'phys',
      title: 'Récent',
      date: '2026-12-05',
      score20: 14.3,
      earned: 14.25,
      total: 20,
      updatedAt: 2000,
    });
    expect(normalized[2]?.score20).toBe(16);
    expect(normalized[2]?.title).toBe('Tie B');
    expect(normalized[3]).toEqual({
      id: 'cb_clamp',
      dstId: 'm_pyth:dst0',
      chapterId: '',
      subjectId: '',
      title: 'Pythagore',
      date: '',
      score20: 20,
      earned: 20,
      total: 20,
      updatedAt: 3000,
    });
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('persists and sanitizes controleBlancResults and studyPace in IndexedDB while keeping DB_VERSION = 1', async () => {
    expect(DB_VERSION).toBe(1);
    const db = createEmptyDatabase(1000);
    expect(db.settings.studyPace).toBe('standard');

    db.settings.studyPace = 'fast';
    db.controleBlancResults.push(
      {
        id: 'cb_1',
        dstId: 'm_pyth:dst0',
        chapterId: 'm_pyth',
        subjectId: 'maths',
        title: 'DST Pythagore',
        date: '2026-12-07',
        score20: 16.5,
        earned: 16.5,
        total: 20,
        updatedAt: 1500,
      },
      {
        id: '__proto__',
        dstId: 'bad',
        chapterId: 'bad',
        subjectId: 'maths',
        title: 'Malicious',
        date: '2026-12-07',
        score20: 20,
        earned: 20,
        total: 20,
        updatedAt: 9999,
      },
    );

    await saveDatabase(db);
    resetMemoryFallback();
    const reloaded = await loadDatabase();
    expect(reloaded.settings.studyPace).toBe('fast');
    expect(reloaded.controleBlancResults).toHaveLength(1);
    expect(reloaded.controleBlancResults[0]?.id).toBe('cb_1');

    // Corrupt meta.controleBlancResults and settings.studyPace directly in IDB -> loadDatabase sanitizes cleanly
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onsuccess = () => {
        const idb = req.result;
        const tx = idb.transaction(['meta', 'settings'], 'readwrite');
        tx.objectStore('meta').put({
          key: 'controleBlancResults',
          value: [
            {
              id: 'cb_corrupt',
              dstId: 'm_rel:dst0',
              chapterId: 'm_rel',
              subjectId: 'maths',
              title: 'Relatifs',
              date: '2026-99-99',
              score20: 99,
              earned: 50,
              total: 20,
              updatedAt: 2200,
            },
            { id: '', dstId: 'x' },
          ],
        });
        tx.objectStore('settings').put({
          key: 'userSettings',
          value: { ...reloaded.settings, studyPace: 'turbo' },
        });
        tx.oncomplete = () => {
          idb.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    resetMemoryFallback();
    const sanitized = await loadDatabase();
    expect(sanitized.settings.studyPace).toBe('standard');
    expect(sanitized.controleBlancResults).toEqual([
      {
        id: 'cb_corrupt',
        dstId: 'm_rel:dst0',
        chapterId: 'm_rel',
        subjectId: 'maths',
        title: 'Relatifs',
        date: '',
        score20: 20,
        earned: 20,
        total: 20,
        updatedAt: 2200,
      },
    ]);
  });

  it('syncs controleBlancResults and studyPace across devices (CAP4E1/JSON round-trip, legacy compatibility, commutativity, idempotence, 3-device associativity)', () => {
    const mkResult = (overrides: Partial<ControleBlancResult>): ControleBlancResult => ({
      id: 'cb_shared',
      dstId: 'm_pyth:dst0',
      chapterId: 'm_pyth',
      subjectId: 'maths',
      title: 'DST Pythagore',
      date: '2026-12-06',
      score20: 14,
      earned: 14,
      total: 20,
      updatedAt: 2000,
      ...overrides,
    });

    const dbA = createEmptyDatabase(1000);
    dbA.deviceId = 'dev_A';
    dbA.settings.studyPace = 'fast';
    dbA.settings.updatedAt = 2000;
    dbA.controleBlancResults = [
      mkResult({ id: 'cb_a_only', dstId: 'f_conj:dst0', subjectId: 'fr', score20: 15.5, earned: 15.5, updatedAt: 1500 }),
      mkResult({ id: 'cb_shared', score20: 12, earned: 12, updatedAt: 2000 }),
      mkResult({ id: 'cb_tie', score20: 13.5, earned: 13.5, updatedAt: 3000 }),
    ];

    const dbB = createEmptyDatabase(1000);
    dbB.deviceId = 'dev_B';
    dbB.settings.studyPace = 'standard';
    dbB.settings.updatedAt = 1500;
    dbB.controleBlancResults = [
      mkResult({ id: 'cb_b_only', dstId: 'p_tens:dst0', subjectId: 'phys', score20: 17, earned: 17, updatedAt: 1800 }),
      mkResult({ id: 'cb_shared', score20: 18, earned: 18, updatedAt: 2500 }),
      mkResult({ id: 'cb_tie', score20: 16.5, earned: 16.5, updatedAt: 3000 }),
    ];

    const dbC = createEmptyDatabase(1000);
    dbC.deviceId = 'dev_C';
    dbC.settings.studyPace = 'standard';
    dbC.settings.updatedAt = 2600;
    dbC.controleBlancResults = [
      mkResult({ id: 'cb_c_only', dstId: 's_geo:dst0', subjectId: 'svt', score20: 19, earned: 19, updatedAt: 2700 }),
      mkResult({ id: 'cb_tie', score20: 16.5, earned: 17, updatedAt: 3000 }),
    ];

    const pA = dbToSyncPayload(dbA, 3000);
    const pB = dbToSyncPayload(dbB, 3000);
    const pC = dbToSyncPayload(dbC, 3000);

    // CAP4E1 and JSON round-trip
    const decodedCode = decodeSyncCode(encodeSyncCode(pA));
    expect(decodedCode.controleBlancResults).toEqual(pA.controleBlancResults);
    expect(decodedCode.settings.studyPace).toBe('fast');
    const decodedJson = validateSyncPayload(JSON.parse(JSON.stringify(pA)));
    expect(decodedJson.controleBlancResults).toEqual(pA.controleBlancResults);
    expect(decodedJson.settings.studyPace).toBe('fast');

    // Legacy payload omitting controleBlancResults and studyPace
    const legacyRaw = structuredClone(pB) as unknown as Record<string, unknown>;
    delete legacyRaw['controleBlancResults'];
    const legacySettings = { ...(legacyRaw['settings'] as Record<string, unknown>) };
    delete legacySettings['studyPace'];
    legacyRaw['settings'] = legacySettings;

    const validatedLegacy = validateSyncPayload(legacyRaw);
    expect(validatedLegacy.controleBlancResults).toBeUndefined();
    expect(validatedLegacy.settings.studyPace).toBe('standard');

    // Legacy + legacy stays undefined; legacy + modern preserves modern
    expect(mergeSyncPayloads(validatedLegacy, validatedLegacy).controleBlancResults).toBeUndefined();
    expect(mergeSyncPayloads(validatedLegacy, pA).controleBlancResults).toEqual(pA.controleBlancResults);
    expect(mergeSyncPayloads(pA, validatedLegacy).controleBlancResults).toEqual(pA.controleBlancResults);

    // Applying a legacy payload to a local DB preserves local controleBlancResults
    const appliedLegacy = applySyncPayloadToDb(dbA, validatedLegacy);
    expect(appliedLegacy.controleBlancResults).toEqual(normalizeControleBlancResults(dbA.controleBlancResults));

    // Explicit invalid/undefined studyPace in incoming payload defaults safely to 'standard'
    const badPacePayload = validateSyncPayload({
      ...pB,
      settings: { ...pB.settings, studyPace: 'invalid-pace' },
    });
    expect(badPacePayload.settings.studyPace).toBe('standard');
    expect(normalizeStudyPace(undefined)).toBe('standard');
    expect(normalizeStudyPace('fast')).toBe('fast');

    // Commutativity & idempotence
    const mergedAB = mergeSyncPayloads(pA, pB);
    const mergedBA = mergeSyncPayloads(pB, pA);
    const mergedAA = mergeSyncPayloads(pA, pA);
    expect(mergedAB.controleBlancResults).toEqual(mergedBA.controleBlancResults);
    expect(mergedAA.controleBlancResults).toEqual(pA.controleBlancResults);
    expect(mergedAB.settings.studyPace).toBe('fast');
    expect(mergedBA.settings.studyPace).toBe('fast');

    // 3-device associativity (including equal-updatedAt ties & mixed legacy/modern)
    const leftAssoc = mergeSyncPayloads(mergeSyncPayloads(pA, pB), pC);
    const rightAssoc = mergeSyncPayloads(pA, mergeSyncPayloads(pB, pC));
    const permuted = mergeSyncPayloads(mergeSyncPayloads(pC, pA), pB);
    expect(leftAssoc.controleBlancResults).toEqual(rightAssoc.controleBlancResults);
    expect(leftAssoc.controleBlancResults).toEqual(permuted.controleBlancResults);
    expect(leftAssoc.controleBlancResults?.find((r) => r.id === 'cb_shared')?.score20).toBe(18);
    expect(leftAssoc.controleBlancResults?.find((r) => r.id === 'cb_tie')?.earned).toBe(17);
    expect(leftAssoc.settings.studyPace).toBe('standard'); // pC has newest updatedAt = 2600
    expect(rightAssoc.settings.studyPace).toBe('standard');
    expect(permuted.settings.studyPace).toBe('standard');

    // Associativity with legacy payload mixed in
    const legLeft = mergeSyncPayloads(mergeSyncPayloads(validatedLegacy, pA), pB);
    const legRight = mergeSyncPayloads(validatedLegacy, mergeSyncPayloads(pA, pB));
    expect(legLeft.controleBlancResults).toEqual(legRight.controleBlancResults);

    // applySyncPayloadToDb applies merged results cleanly
    const applied = applySyncPayloadToDb(dbA, pB);
    expect(applied.controleBlancResults).toEqual(mergedAB.controleBlancResults);
  });

  it('classifies DstExam formats with getDstFormat and normalizes question hints/hint idempotently', () => {
    const mkQuestions = (n: number): DstExam['questions'] =>
      Array.from({ length: n }, (_, i) => ({
        id: `q_${i}`,
        type: 'num',
        prompt: `Q${i}`,
        answer: i,
        explanation: 'Exp',
        tier: 2,
        notionId: 'm.4.pyth_hyp',
        chapterId: 'm_pyth',
        subjectId: 'maths',
      }));

    // Boundary checks
    expect(getDstFormat({ minutes: 25, questions: mkQuestions(13) })).toBe('court');
    expect(getDstFormat({ minutes: 20, questions: mkQuestions(10) })).toBe('court');
    expect(getDstFormat({ minutes: 26, questions: mkQuestions(13) })).toBe('bilan');
    expect(getDstFormat({ minutes: 25, questions: mkQuestions(14) })).toBe('bilan');
    expect(getDstFormat({ minutes: Number.NaN, questions: mkQuestions(10) })).toBe('bilan');
    // Explicit override always wins
    expect(getDstFormat({ format: 'court', minutes: 55, questions: mkQuestions(20) })).toBe('court');
    expect(getDstFormat({ format: 'bilan', minutes: 15, questions: mkQuestions(10) })).toBe('bilan');

    // normalizeQuestion hints/hint sanitization, deduplication, non-mutation & idempotence
    const rawHints = ['  Commence par repérer l’hypoténuse.  ', '', '   ', 'Commence par repérer l’hypoténuse.', 'Écris AB² + AC² = BC².'];
    const rawQ = {
      id: 'q_hint_1',
      type: 'num' as const,
      prompt: 'Calcule BC.',
      answer: 5,
      explanation: '3² + 4² = 25 donc BC = 5.',
      tier: 3 as const,
      notionId: 'm.4.pyth_hyp',
      hints: rawHints,
      hint: '  Pense à prendre la racine carrée à la fin.  ',
    };
    const norm1 = normalizeQuestion(rawQ);
    expect(norm1.hints).toEqual([
      'Commence par repérer l’hypoténuse.',
      'Écris AB² + AC² = BC².',
      'Pense à prendre la racine carrée à la fin.',
    ]);
    // Input array untouched
    expect(rawHints).toHaveLength(5);
    // Strict idempotence
    expect(normalizeQuestion(norm1)).toEqual(norm1);
    // Propagates through prepareQuestion
    const prep = prepareQuestion(rawQ, 'hint-seed');
    expect(prep.hints).toEqual(norm1.hints);

    // Blank / non-string hints produce undefined (no empty array key)
    const blankNorm = normalizeQuestion({
      id: 'q_hint_blank',
      type: 'num',
      prompt: 'Test',
      answer: 1,
      explanation: 'Exp',
      hints: ['   ', '', null as unknown as string, 42 as unknown as string],
      hint: '   ',
    });
    expect(blankNorm.hints).toBeUndefined();
    expect('hints' in blankNorm).toBe(false);
  });
});
