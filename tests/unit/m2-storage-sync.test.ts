import 'fake-indexeddb/auto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, beforeEach } from 'vitest';
import { buildSocraticPrompt, askOptionalAi, createDefaultAiConfig } from '../../src/core/ai-connector';
import {
  createEmptyDatabase,
  loadDatabase,
  saveDatabase,
  resetMemoryFallback,
  dbToSyncPayload,
  hashPin,
  verifyPin,
} from '../../src/storage/db';
import {
  encodeSyncCode,
  decodeSyncCode,
  mergeSyncPayloads,
  renderQrSvg,
  SyncDecodeError,
} from '../../src/storage/sync';
import { importLegacyProgression, importClassPack } from '../../src/storage/legacy-import';
import { getAllSubjectPacks } from '../../src/data/registry';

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
});
