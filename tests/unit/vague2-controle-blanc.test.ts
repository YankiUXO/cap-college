import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createContentIndex } from '../../src/core/content-index';
import { gradeQuestion, prepareQuestion, questionPoints } from '../../src/core/grading';
import type { Chapter, DstExam } from '../../src/core/types';
import {
  GENERATED_DST_FORMATS,
  allocateHalfPoints,
  generateOnTheFlyDst,
  isGeneratedDstId,
} from '../../src/engines/dst-generator';
import {
  MAX_REMEDIATION_NOTIONS,
  applyDstRemediationToDb,
  computeDstRemediation,
  pickRemediationNotionIds,
  type DstQuestionOutcome,
} from '../../src/engines/dst-remediation';
import { computeParentDigest } from '../../src/engines/parent-analytics';
import {
  buildDailySession,
  normalizeQuestionPrompt,
} from '../../src/engines/session-orchestrator';
import {
  createEmptyDatabase,
  dbToSyncPayload,
  resetMemoryFallback,
} from '../../src/storage/db';
import {
  DST_DRAFT_PREFIX,
  MAX_GENERATED_DRAFTS,
  clearDstDraft,
  isDraftCompatible,
  listDstDrafts,
  loadDstDraft,
  parseDstDraft,
  saveDstDraft,
  type DraftStorage,
  type DstDraft,
} from '../../src/storage/dst-draft';
import { ControleBlancView } from '../../src/ui/explorer/ControleBlancView';
import { ExplorerView } from '../../src/ui/explorer/ExplorerView';
import { useApp as actualUseApp } from '../../src/ui/state/AppContext';

let mockAppOverride: ReturnType<typeof actualUseApp> | null = null;

vi.mock('../../src/ui/state/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ui/state/AppContext')>();
  return {
    ...actual,
    useApp: () => {
      if (mockAppOverride) return mockAppOverride;
      return actual.useApp();
    },
  };
});

const sharedIndex = createContentIndex();
const DAILY_SCORE20_REGEX = /(?:\/\s*20\b|\bsur\s*20\b)/i;

function makeMockAppContext(
  overrides: Partial<ReturnType<typeof actualUseApp>> = {},
): ReturnType<typeof actualUseApp> {
  const contentIndex = overrides.contentIndex ?? sharedIndex;
  const db = overrides.db ?? createEmptyDatabase();
  return {
    ready: true,
    isOffline: false,
    route: '#/controle-blanc',
    navigate: vi.fn(),
    db,
    contentIndex,
    previewSession: {
      id: 'preview_v2',
      round: 1,
      date: '2026-12-09',
      hasNotebook: true,
      estimatedMinutes: 8,
      cards: [],
      subjectsIncluded: ['maths'],
    },
    activeSession: null,
    parentUnlocked: false,
    setParentUnlocked: vi.fn(),
    launchDailySession: vi.fn(),
    launchRound2: vi.fn(),
    recordCardCompletion: vi.fn(),
    advanceSessionCard: vi.fn(),
    replaceCurrentCardWithDirectTest: vi.fn(),
    quitSession: vi.fn(),
    addExam: vi.fn() as unknown as ReturnType<typeof actualUseApp>['addExam'],
    deleteExam: vi.fn(),
    updateSettings: vi.fn(),
    toggleNotebook: vi.fn(),
    recordControleBlanc: vi.fn(),
    openControleBlanc: vi.fn(),
    pendingControleBlanc: null,
    consumeControleBlancLaunch: vi.fn(() => null),
    mutateLangDb: vi.fn(),
    applyRemoteSync: vi.fn(),
    importLegacyJson: vi.fn() as unknown as ReturnType<typeof actualUseApp>['importLegacyJson'],
    importPackJson: vi.fn() as unknown as ReturnType<typeof actualUseApp>['importPackJson'],
    getSyncPayload: vi.fn(() => dbToSyncPayload(db)),
    ...overrides,
  };
}

function createMemoryStorage(maxItems = Number.POSITIVE_INFINITY): DraftStorage & {
  raw: Map<string, string>;
} {
  const raw = new Map<string, string>();
  return {
    raw,
    get length() {
      return raw.size;
    },
    key(index: number) {
      return Array.from(raw.keys())[index] ?? null;
    },
    getItem(key: string) {
      return raw.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (!raw.has(key) && raw.size >= maxItems) {
        throw new Error('QuotaExceededError');
      }
      raw.set(key, value);
    },
    removeItem(key: string) {
      raw.delete(key);
    },
  };
}

function makeSampleDraft(overrides: Partial<DstDraft> = {}): DstDraft {
  return {
    v: 1,
    dstId: 'p_int:dst3',
    title: 'Contrôle Physique',
    subjectId: 'phys',
    chapterId: 'p_int',
    attemptSeed: 'seed-1',
    questionIds: ['q0', 'q1', 'q2'],
    answers: { 0: 1, 1: '42' },
    essayRubricScores: {},
    answeredCount: 2,
    totalQuestions: 3,
    remainingSec: 900,
    timerEnabled: true,
    savedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('M2 F14 — DST draft storage (src/storage/dst-draft.ts)', () => {
  it('saves, loads, lists (newest first), checks compatibility, and clears drafts cleanly', () => {
    const store = createMemoryStorage();
    const d1 = makeSampleDraft({ dstId: 'dst:a', savedAt: 100 });
    const d2 = makeSampleDraft({ dstId: 'dst:b', savedAt: 500 });

    expect(saveDstDraft(d1, store)).toBe(true);
    expect(saveDstDraft(d2, store)).toBe(true);

    const loaded = loadDstDraft('dst:a', store);
    expect(loaded).not.toBeNull();
    expect(loaded?.answers).toEqual({ 0: 1, 1: '42' });
    expect(loaded?.attemptSeed).toBe('seed-1');
    expect(loaded?.timerEnabled).toBe(true);

    const listed = listDstDrafts(store);
    expect(listed.map((d) => d.dstId)).toEqual(['dst:b', 'dst:a']);

    expect(
      isDraftCompatible(loaded!, {
        id: 'dst:a',
        questions: [{ id: 'q0' }, { id: 'q1' }, { id: 'q2' }] as DstExam['questions'],
      }),
    ).toBe(true);
    expect(
      isDraftCompatible(loaded!, {
        id: 'dst:a',
        questions: [{ id: 'q0' }, { id: 'q_changed' }, { id: 'q2' }] as DstExam['questions'],
      }),
    ).toBe(false);

    clearDstDraft('dst:a', store);
    expect(loadDstDraft('dst:a', store)).toBeNull();
    expect(listDstDrafts(store).map((d) => d.dstId)).toEqual(['dst:b']);
  });

  it('auto-cleans corrupted JSON and malformed payloads without throwing', () => {
    const store = createMemoryStorage();
    store.setItem(`${DST_DRAFT_PREFIX}bad_json`, '{broken json');
    store.setItem(`${DST_DRAFT_PREFIX}bad_ver`, JSON.stringify({ v: 99, dstId: 'bad_ver' }));
    store.setItem(
      `${DST_DRAFT_PREFIX}bad_gen`,
      JSON.stringify({
        v: 1,
        dstId: 'bad_gen',
        attemptSeed: 's',
        questionIds: ['q0'],
        answers: {},
        essayRubricScores: {},
        answeredCount: 0,
        totalQuestions: 1,
        savedAt: 10,
        generatedDst: { invalid: true },
      }),
    );

    expect(loadDstDraft('bad_json', store)).toBeNull();
    expect(loadDstDraft('bad_ver', store)).toBeNull();
    expect(loadDstDraft('bad_gen', store)).toBeNull();
    expect(store.raw.size).toBe(0);
  });

  it('prunes oldest generated drafts beyond MAX_GENERATED_DRAFTS and recovers from quota errors', () => {
    const store = createMemoryStorage();
    const ch = sharedIndex.getChapter('m_pyth')!;
    for (let i = 0; i < MAX_GENERATED_DRAFTS + 2; i += 1) {
      const dst = generateOnTheFlyDst(ch, {
        format: 'court',
        seed: `prune-${i}`,
        index: sharedIndex,
      });
      saveDstDraft(
        makeSampleDraft({
          dstId: dst.id,
          questionIds: dst.questions.map((q) => q.id),
          totalQuestions: dst.questions.length,
          savedAt: 1000 + i * 10,
          generatedDst: dst,
        }),
        store,
      );
    }
    const genDrafts = listDstDrafts(store).filter((d) => d.generatedDst);
    expect(genDrafts.length).toBeLessThanOrEqual(MAX_GENERATED_DRAFTS);

    // Quota error recovery: when full with a generated draft, saving a static draft prunes generated draft and succeeds
    const tightStore = createMemoryStorage(1);
    const genDst = generateOnTheFlyDst(ch, {
      format: 'court',
      seed: 'tight-1',
      index: sharedIndex,
    });
    expect(
      saveDstDraft(
        makeSampleDraft({
          dstId: genDst.id,
          generatedDst: genDst,
          savedAt: 100,
        }),
        tightStore,
      ),
    ).toBe(true);
    expect(saveDstDraft(makeSampleDraft({ dstId: 'p_int:dst3', savedAt: 200 }), tightStore)).toBe(
      true,
    );
    expect(loadDstDraft('p_int:dst3', tightStore)).not.toBeNull();
  });

  it('rejects corrupted generatedDst.questions, mismatched ids, and avoids Number(null)/Number("") coercion', () => {
    // Corrupted generatedDst with null question entry or mismatched id must be rejected
    expect(
      parseDstDraft({
        v: 1,
        dstId: 'gen:nullq:1',
        attemptSeed: 'seed-1',
        questionIds: ['q0'],
        generatedDst: {
          id: 'gen:nullq:1',
          title: 'Corrupt',
          chapterId: 'm_pyth',
          subjectId: 'maths',
          questions: [null],
        },
      }),
    ).toBeNull();

    expect(
      parseDstDraft({
        v: 1,
        dstId: 'gen:expected:1',
        attemptSeed: 'seed-1',
        questionIds: ['q0'],
        generatedDst: {
          id: 'gen:DIFFERENT:1',
          title: 'Mismatch',
          chapterId: 'm_pyth',
          subjectId: 'maths',
          questions: [{ id: 'q0' }],
        },
      }),
    ).toBeNull();

    expect(
      parseDstDraft({
        v: 1,
        dstId: 'gen:notitle:1',
        attemptSeed: 'seed-1',
        questionIds: ['q0'],
        generatedDst: {
          id: 'gen:notitle:1',
          chapterId: 'm_pyth',
          subjectId: 'maths',
          questions: [{ id: 'q0' }],
        },
      }),
    ).toBeNull();

    // isDraftCompatible must never throw on malformed question entries
    const sample = makeSampleDraft({ dstId: 'gen:nullq:1', questionIds: ['q0'] });
    expect(
      isDraftCompatible(sample, {
        id: 'gen:nullq:1',
        questions: [null as unknown as DstExam['questions'][number]],
      }),
    ).toBe(false);

    // remainingSec: null, totalQuestions: null, blank/whitespace keys must NOT coerce to 0
    const parsed = parseDstDraft({
      v: 1,
      dstId: 'd1',
      attemptSeed: 's1',
      questionIds: ['q0', 'q1', 'q2'],
      remainingSec: null,
      totalQuestions: null,
      answeredCount: null,
      savedAt: null,
      answers: { '': 'emptyKeyOverwrite', '   ': 'spaceKey', '1': 'real1' },
      essayRubricScores: { '': { '': 5 }, '   ': { '0': 2 }, '1': { '0': 3 } },
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.remainingSec).toBeUndefined();
    expect(parsed?.totalQuestions).toBe(3);
    expect(parsed?.answeredCount).toBe(0);
    expect(parsed?.savedAt).toBe(0);
    expect(parsed?.answers).toEqual({ 1: 'real1' });
    expect(parsed?.essayRubricScores).toEqual({ 1: { 0: 3 } });
  });
});

describe('M2 F18 — On-the-fly chapter DST generator (src/engines/dst-generator.ts)', () => {
  it('allocateHalfPoints distributes exact 20 pts with 0.5 pt minimum and rejects invalid totals or >40 questions', () => {
    for (const count of [1, 5, 10, 12, 16, 20, 40]) {
      const weights = Array.from({ length: count }, (_, i) => (i % 4) + 1);
      const pts = allocateHalfPoints(weights, 20);
      expect(pts).toHaveLength(count);
      const sum = Math.round(pts.reduce((a, b) => a + b, 0) * 100) / 100;
      expect(sum).toBe(20);
      for (const p of pts) {
        expect(p).toBeGreaterThanOrEqual(0.5);
        expect(Number.isInteger(p * 2)).toBe(true);
      }
    }
    expect(() => allocateHalfPoints(Array(41).fill(1), 20)).toThrow();
    expect(() => allocateHalfPoints([1, 2, 3], Number.NaN)).toThrow();
    expect(() => allocateHalfPoints([1, 2, 3], Number.POSITIVE_INFINITY)).toThrow();
    expect(() => allocateHalfPoints([1, 2, 3], 0)).toThrow();
  });

  it(
    'generates valid Court (10-12 Q, 15-20 min) and Bilan (16-20 Q, 40-45 min) 20-pt DSTs across ALL 56 pure-4e chapters',
    () => {
      const pure4eChapters = sharedIndex
        .getChapters({ level: '4e' })
        .filter((c) => !/_5e$/.test(c.id));
      expect(pure4eChapters.length).toBeGreaterThanOrEqual(50);

      for (const ch of pure4eChapters) {
        for (const format of ['court', 'bilan'] as const) {
          const spec = GENERATED_DST_FORMATS[format];
          const dst = generateOnTheFlyDst(ch, {
            format,
            seed: `audit-${ch.id}-${format}`,
            index: sharedIndex,
          });

          expect(isGeneratedDstId(dst.id)).toBe(true);
          expect(dst.isGenerated).toBe(true);
          expect(dst.format).toBe(format);
          expect(dst.chapterId).toBe(ch.id);
          expect(dst.subjectId).toBe(ch.subjectId);
          expect(dst.minutes).toBeGreaterThanOrEqual(spec.minMinutes);
          expect(dst.minutes).toBeLessThanOrEqual(spec.maxMinutes);
          expect(
            dst.questions.length,
            `${ch.id} (${format}) question count`,
          ).toBeGreaterThanOrEqual(spec.minQ);
          expect(
            dst.questions.length,
            `${ch.id} (${format}) question count`,
          ).toBeLessThanOrEqual(spec.maxQ);

          const totalPts =
            Math.round(dst.questions.reduce((acc, q) => acc + questionPoints(q), 0) * 100) / 100;
          expect(totalPts, `${ch.id} (${format}) total points`).toBe(20);

          const seenPrompts = new Set<string>();
          for (const q of dst.questions) {
            expect(q.type).not.toBe('essay');
            const nNode = sharedIndex.getNotion(q.notionId);
            expect(nNode, `${ch.id}:${q.id} valid notion ${q.notionId}`).not.toBeNull();
            expect(nNode?.isPrereqRef).toBe(false);
            const norm = normalizeQuestionPrompt(
              q.type === 'cloze' && q.text ? `${q.prompt} ${q.text}` : q.prompt,
            );
            if (norm) {
              expect(seenPrompts.has(norm), `Duplicate prompt in ${ch.id} (${format})`).toBe(false);
              seenPrompts.add(norm);
            }
          }
        }
      }
    },
    15_000,
  );
});

describe('M2 F17 — Remediation engine & scopeNotionIds session assembly', () => {
  it('computes per-notion recap sorted weakest-first, excludes pending essays, and injects errors into db.fsrs & db.notions', () => {
    const outcomes: DstQuestionOutcome[] = [
      {
        notionId: 'm4.pyth.direct',
        chapterId: 'm_pyth',
        subjectId: 'maths',
        earned: 4,
        maxPts: 4,
        status: 'good',
        answered: true,
      },
      {
        notionId: 'm4.pyth.reciproque',
        chapterId: 'm_pyth',
        subjectId: 'maths',
        earned: 1,
        maxPts: 4,
        status: 'bad',
        answered: true,
      },
      {
        notionId: 'm4.pyth.ident',
        chapterId: 'm_pyth',
        subjectId: 'maths',
        earned: 2,
        maxPts: 3,
        status: 'part',
        answered: true,
      },
      {
        notionId: 'f4.essay.pending',
        chapterId: 'f_recit',
        subjectId: 'fr',
        earned: 0,
        maxPts: 8,
        status: 'pending',
        answered: false,
      },
    ];

    const summary = computeDstRemediation(outcomes, {
      resolveLabel: (id) => sharedIndex.getNotion(id)?.label,
    });

    // Pending essay excluded
    expect(summary.entries.map((e) => e.notionId)).toEqual([
      'm4.pyth.reciproque',
      'm4.pyth.ident',
      'm4.pyth.direct',
    ]);
    expect(summary.entries[0]!.status).toBe('a_revoir');
    expect(summary.entries[1]!.status).toBe('fragile');
    expect(summary.entries[2]!.status).toBe('acquis');
    expect(summary.failedNotionIds).toEqual(['m4.pyth.reciproque', 'm4.pyth.ident']);
    expect(summary.strongNotionIds).toEqual(['m4.pyth.direct']);
    expect(pickRemediationNotionIds(summary).length).toBeLessThanOrEqual(MAX_REMEDIATION_NOTIONS);
    expect(pickRemediationNotionIds(summary, Number.NaN)).toEqual([
      'm4.pyth.reciproque',
      'm4.pyth.ident',
    ]);

    const dbBefore = createEmptyDatabase(1000);
    const dbAfter = applyDstRemediationToDb(dbBefore, summary, '2026-12-09', 2000);

    // Pure: original DB untouched
    expect(Object.keys(dbBefore.notions)).toHaveLength(0);
    expect(Object.keys(dbBefore.fsrs)).toHaveLength(0);

    // Every graded notion recorded in db.notions
    expect(dbAfter.notions['m4.pyth.direct']?.attempts).toBe(1);
    expect(dbAfter.notions['m4.pyth.direct']?.correct).toBe(1);
    expect(dbAfter.notions['m4.pyth.reciproque']?.attempts).toBe(1);
    expect(dbAfter.notions['m4.pyth.reciproque']?.correct).toBe(0);

    // Failed notions injected into db.fsrs with lapses >= 1; strong notion NOT lapsed
    expect(dbAfter.fsrs['m4.pyth.reciproque']).toBeDefined();
    expect(dbAfter.fsrs['m4.pyth.reciproque']!.lapses).toBeGreaterThanOrEqual(1);
    expect(dbAfter.fsrs['m4.pyth.ident']).toBeDefined();
    expect(dbAfter.fsrs['m4.pyth.direct']).toBeUndefined();

    // Rounding consistency: 3.98 / 5 rounds to 0.8 and classifies as 'acquis'
    const roundedSummary = computeDstRemediation([
      {
        notionId: 'm.4.round_edge',
        chapterId: 'm_pyth',
        subjectId: 'maths',
        earned: 3.98,
        maxPts: 5,
        status: 'part',
        answered: true,
      },
    ]);
    expect(roundedSummary.entries[0]?.ratio).toBe(0.8);
    expect(roundedSummary.entries[0]?.status).toBe('acquis');
  });

  it('safely ignores prototype-key notionIds without throwing or polluting Object.prototype', () => {
    const protoIds = ['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__', 'prototype'];
    const outcomes: DstQuestionOutcome[] = protoIds.map((notionId) => ({
      notionId,
      chapterId: 'm_pyth',
      subjectId: 'maths',
      earned: 0,
      maxPts: 2,
      status: 'bad',
      answered: true,
    }));

    const computed = computeDstRemediation(outcomes);
    expect(computed.entries).toHaveLength(0);
    expect(computed.failedNotionIds).toHaveLength(0);

    const dbBefore = createEmptyDatabase(1000);
    const dbAfter = applyDstRemediationToDb(
      dbBefore,
      { outcomes, failedNotionIds: protoIds },
      '2026-12-09',
      2000,
    );

    expect(Object.keys(dbAfter.notions)).toHaveLength(0);
    expect(Object.keys(dbAfter.fsrs)).toHaveLength(0);
    for (const key of protoIds) {
      expect(Object.hasOwn(dbAfter.notions, key)).toBe(false);
      expect(Object.hasOwn(dbAfter.fsrs, key)).toBe(false);
    }
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('records >=80% partial-credit cloze (5/6 on a_kill_rumours_202611:d0:q0) as correct: 1 with zero ParentView fragile alert', () => {
    const ch = sharedIndex.getChapter('a_kill_rumours_202611')!;
    const rawQ = ch.dsts[0]!.questions[0]!;
    expect(rawQ.id).toBe('a_kill_rumours_202611:d0:q0');
    const prepared = prepareQuestion(rawQ, 'cloze-5-of-6');

    const grade = gradeQuestion(prepared, {
      '1': 'rumour',
      '2': 'bully',
      '3': 'bystander',
      '4': 'hurt',
      '5': 'upstander',
      '6': 'wrongword',
    });
    expect(grade.status).toBe('part');
    expect(grade.earned).toBe(5);
    expect(grade.maxPts).toBe(6);

    const summary = computeDstRemediation([
      {
        notionId: rawQ.notionId,
        chapterId: rawQ.chapterId,
        subjectId: rawQ.subjectId,
        earned: grade.earned,
        maxPts: grade.maxPts,
        status: grade.status,
        answered: true,
      },
    ]);
    expect(summary.entries[0]?.status).toBe('acquis');
    expect(summary.failedNotionIds).toEqual([]);

    const dbAfter = applyDstRemediationToDb(createEmptyDatabase(1000), summary, '2026-12-09', 2000);
    const notionProg = dbAfter.notions[rawQ.notionId];
    expect(notionProg?.attempts).toBe(1);
    expect(notionProg?.correct).toBe(1);

    const digest = computeParentDigest(dbAfter, sharedIndex, '2026-12-09');
    const fragileAlerts = digest.humanHelpPoints.filter(
      (v) => v.notionId === rawQ.notionId && /fragile/i.test(v.reason),
    );
    expect(fragileAlerts).toHaveLength(0);
  });

  it('buildDailySession honors scopeNotionIds with 4-6 autonomy remediation cards and zero /20 text', () => {
    const db = createEmptyDatabase(1000);
    const pyth = sharedIndex.getChapter('m_pyth')!;
    const targetNotions = pyth.notions.slice(0, 2);

    const session = buildDailySession(db, sharedIndex, {
      todayIso: '2026-12-09',
      seed: 'remed-test-1',
      scopeNotionIds: [...targetNotions, 'unknown.notion.xyz'],
      mode: 'remediation',
    });

    expect(session.cards.length).toBeGreaterThanOrEqual(4);
    expect(session.cards.length).toBeLessThanOrEqual(6);
    for (const card of session.cards) {
      expect(card.phase).toBe('autonomy');
      expect(card.chapterId).toBe('m_pyth');
      expect(card.reasonTag).toBe('Réviser mes erreurs');
      expect(card.reasonTag).not.toMatch(DAILY_SCORE20_REGEX);
    }
  });
});

describe('M2 F13-F18 — ControleBlancView & ExplorerView UI integration', () => {
  beforeEach(() => {
    mockAppOverride = null;
    resetMemoryFallback();
    window.localStorage.clear();
    window.scrollTo = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    mockAppOverride = null;
    window.localStorage.clear();
    cleanup();
    vi.restoreAllMocks();
  });

  it(
    'F13 + F14: Sticky HUD, answered counter, Q1..QN nav, draft auto-save/restore across remount, Escape modal cancel, and clear draft on submit',
    () => {
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const scrollIntoViewMock = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoViewMock;
      const recordControleBlanc = vi.fn();
      mockAppOverride = makeMockAppContext({ recordControleBlanc });

      const { unmount } = render(React.createElement(ControleBlancView));
      expect(screen.getAllByTestId('controle-blanc-card').length).toBeGreaterThan(20);

      const card = screen
        .getAllByTestId('controle-blanc-card')
        .find((el) => el.getAttribute('data-dst-id') === 'p_int:dst3')!;
      fireEvent.click(within(card).getByTestId('controle-blanc-start-btn'));

      // F13: Sticky HUD, answered count 0 / N, Q1..QN grid
      expect(screen.getByTestId('controle-blanc-sticky-hud')).toBeTruthy();
      const totalQ = screen.getAllByTestId('card-input-area').length;
      expect(totalQ).toBeGreaterThanOrEqual(10);
      expect(screen.getByTestId('controle-blanc-answered-count').textContent).toMatch(
        new RegExp(`0\\s*/\\s*${totalQ}`),
      );
      const q0Nav = screen.getByTestId('controle-blanc-qnav-item-0');
      expect(q0Nav.getAttribute('data-answered')).toBe('false');

      // Click Q5 nav -> smooth scroll to #dst-q-4
      fireEvent.click(screen.getByTestId('controle-blanc-qnav-item-4'));
      expect(scrollIntoViewMock).toHaveBeenCalled();

      // Answer Q1 -> counter updates to 1 / N and Q1 nav reflects answered state
      const q0Area = screen.getAllByTestId('card-input-area')[0]!;
      const firstOption = q0Area.querySelector('[data-testid^="card-option-"]');
      const firstInput = q0Area.querySelector('input[data-testid="card-text-input"]');
      if (firstOption) fireEvent.click(firstOption);
      else if (firstInput) fireEvent.change(firstInput, { target: { value: '12' } });

      expect(screen.getByTestId('controle-blanc-answered-count').textContent).toMatch(
        new RegExp(`1\\s*/\\s*${totalQ}`),
      );
      expect(screen.getByTestId('controle-blanc-qnav-item-0').getAttribute('data-answered')).toBe(
        'true',
      );
      expect(loadDstDraft('p_int:dst3')).not.toBeNull();

      // F14: Simulate reload (unmount + remount) -> catalog shows draft pill, reopening restores badge & 1 / N
      unmount();
      render(React.createElement(ControleBlancView));
      expect(screen.getAllByTestId('controle-blanc-card').length).toBeGreaterThan(20);

      const cardReloaded = screen
        .getAllByTestId('controle-blanc-card')
        .find((el) => el.getAttribute('data-dst-id') === 'p_int:dst3')!;
      expect(cardReloaded.textContent).toContain('Brouillon en cours');
      fireEvent.click(within(cardReloaded).getByTestId('controle-blanc-start-btn'));

      expect(screen.getByTestId('controle-blanc-draft-badge')).toBeTruthy();
      expect(screen.getByTestId('controle-blanc-answered-count').textContent).toMatch(
        new RegExp(`1\\s*/\\s*${totalQ}`),
      );

      // F14: Custom confirm modal (ZERO window.confirm), Escape dismisses, confirm submits & clears draft
      fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(screen.getByTestId('controle-blanc-confirm-modal')).toBeTruthy();

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByTestId('controle-blanc-confirm-modal')).toBeNull();

      fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
      const confirmBtn = screen.getByTestId('controle-blanc-confirm-submit');
      expect(confirmBtn.textContent).toMatch(/corriger quand m[êe]me/i);
      fireEvent.click(confirmBtn);

      expect(screen.getByTestId('controle-blanc-score20')).toBeTruthy();
      expect(loadDstDraft('p_int:dst3')).toBeNull();
      expect(recordControleBlanc).toHaveBeenCalledTimes(1);
      expect(confirmSpy).not.toHaveBeenCalled();
    },
    15_000,
  );

  it('F15: prototype-safe history badges, status/format filters, and q.source unlocked on non-essay QCM', () => {
    const db = createEmptyDatabase(1000);
    db.controleBlancResults.push(
      {
        id: 'cb_proto',
        dstId: '__proto__',
        chapterId: 'p_int',
        subjectId: 'phys',
        title: 'Proto guard',
        date: '2026-12-09',
        score20: 19,
        earned: 19,
        total: 20,
        updatedAt: 1000,
      },
      {
        id: 'cb_1',
        dstId: 'syn_src:dst0',
        chapterId: 'syn_src',
        subjectId: 'fr',
        title: 'Sujet avec document QCM',
        date: '2026-12-09',
        score20: 16.5,
        earned: 16.5,
        total: 20,
        updatedAt: 1001,
      },
    );

    const synDst: DstExam = {
      id: 'syn_src:dst0',
      chapterId: 'syn_src',
      subjectId: 'fr',
      title: 'Sujet avec document QCM',
      desc: 'Test source non-essay',
      minutes: 15,
      format: 'court',
      questions: [
        {
          id: 'syn_src_q0',
          type: 'qcm',
          prompt: 'Quel est le thème du document ?',
          source: {
            title: 'Extrait historique',
            author: 'Auteur Test',
            lines: ['Ligne 1 du document de compréhension.'],
          },
          opts: ['La liberté', 'Le commerce'],
          answer: 0,
          explanation: 'Le texte porte sur la liberté.',
          points: 20,
          tier: 2,
          notionId: 'syn.n1',
          chapterId: 'syn_src',
          subjectId: 'fr',
        },
      ],
    };

    const synChapter: Chapter = {
      id: 'syn_src',
      subjectId: 'fr',
      level: '4e',
      title: 'Chapitre Source',
      theme: 'Test',
      defaultNotion: 'syn.n1',
      notions: ['syn.n1'],
      tagToNotion: {},
      keys: [],
      lesson: [],
      workedExamples: [],
      pitfalls: [],
      laws: [],
      formulas: [],
      synth: { rules: [], methods: [] },
      glossary: [],
      flashcards: [],
      timeline: [],
      questions: [],
      dsts: [synDst],
      gen: [],
      ngen: 0,
    };

    const customIndex = createContentIndex({
      userPacks: [{ id: 'pack_src', name: 'Pack Source', chapters: [synChapter] }],
    });
    mockAppOverride = makeMockAppContext({ db, contentIndex: customIndex });

    const { container } = render(React.createElement(ControleBlancView));

    // History badge on completed DST
    const doneCard = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'syn_src:dst0')!;
    const badge = within(doneCard).getByTestId('controle-blanc-history-badge');
    expect(badge.textContent).toMatch(/fait/i);
    expect(badge.textContent).toContain('16,5/20');

    // Status filter: done -> only syn_src:dst0
    fireEvent.click(screen.getByTestId('controle-blanc-status-done'));
    expect(screen.getAllByTestId('controle-blanc-card')).toHaveLength(1);

    // Status filter: todo -> excludes syn_src:dst0
    fireEvent.click(screen.getByTestId('controle-blanc-status-todo'));
    expect(
      screen
        .getAllByTestId('controle-blanc-card')
        .some((el) => el.getAttribute('data-dst-id') === 'syn_src:dst0'),
    ).toBe(false);

    // Format filters: court + bilan = all
    fireEvent.click(screen.getByTestId('controle-blanc-status-all'));
    const allCount = screen.getAllByTestId('controle-blanc-card').length;
    fireEvent.click(screen.getByTestId('controle-blanc-format-court'));
    const courtCount = screen.getAllByTestId('controle-blanc-card').length;
    fireEvent.click(screen.getByTestId('controle-blanc-format-bilan'));
    const bilanCount = screen.getAllByTestId('controle-blanc-card').length;
    expect(courtCount + bilanCount).toBe(allCount);

    // Unlock q.source on non-essay QCM
    fireEvent.click(screen.getByTestId('controle-blanc-format-all'));
    const srcCard = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'syn_src:dst0')!;
    fireEvent.click(within(srcCard).getByTestId('controle-blanc-start-btn'));
    const sourceBox = screen.getByTestId('essay-source');
    expect(sourceBox.textContent).toContain('Extrait historique');
    expect(container.querySelector('textarea')).toBeNull();
  });

  it('F16: ExplorerView shows linked DSTs (direct & notion overlap), keeps zero /20, and triggers openControleBlanc', () => {
    const openControleBlanc = vi.fn();
    const db = createEmptyDatabase(1000);
    db.controleBlancResults.push({
      id: 'cb_geo',
      dstId: 's_geo:dst0',
      chapterId: 's_geo',
      subjectId: 'svt',
      title: 'Géodynamique',
      date: '2026-12-09',
      score20: 15,
      earned: 15,
      total: 20,
      updatedAt: 1000,
    });
    mockAppOverride = makeMockAppContext({ db, route: '#/explorer', openControleBlanc });

    render(React.createElement(ExplorerView));
    fireEvent.click(screen.getByTestId('explorer-subject-svt'));
    const geoCard = screen
      .getAllByTestId('explorer-chapter-card')
      .find((el) => el.getAttribute('data-chapter-id') === 's_geo')!;
    fireEvent.click(geoCard);

    const detail = screen.getByTestId('explorer-chapter-detail');
    expect(detail.textContent).not.toMatch(DAILY_SCORE20_REGEX);

    const linked = within(detail).getByTestId('explorer-linked-dsts');
    const launchBtn = within(linked).getAllByTestId('explorer-launch-dst-btn')[0]!;
    fireEvent.click(launchBtn);
    expect(openControleBlanc).toHaveBeenCalledWith({
      dstId: launchBtn.getAttribute('data-dst-id'),
    });

    fireEvent.click(within(linked).getByTestId('explorer-generate-dst-btn'));
    expect(openControleBlanc).toHaveBeenCalledWith({
      generateChapterId: 's_geo',
      generateFormat: 'court',
    });
  });

  it(
    'F17 + F18: Generator card launches 20-pt DST, generated draft survives reload, and post-submit remediation launches targeted mini-session',
    () => {
      const launchDailySession = vi.fn();
      const recordControleBlanc = vi.fn();
      mockAppOverride = makeMockAppContext({ launchDailySession, recordControleBlanc });

      const { unmount } = render(React.createElement(ControleBlancView));
      const genCard = screen.getByTestId('controle-blanc-generator-card');
      const selects = within(genCard).getAllByRole('combobox');
      fireEvent.change(selects[0]!, { target: { value: 'maths' } });
      fireEvent.change(selects[1]!, { target: { value: 'm_pyth' } });
      fireEvent.click(within(genCard).getByTestId('controle-blanc-generate-btn'));

      const totalQ = screen.getAllByTestId('card-input-area').length;
      expect(totalQ).toBeGreaterThanOrEqual(10);
      expect(totalQ).toBeLessThanOrEqual(12);

      // Answer Q1 so generated draft is saved
      const q0 = screen.getAllByTestId('card-input-area')[0]!;
      const opt = q0.querySelector('[data-testid^="card-option-"]');
      const inp = q0.querySelector('input[data-testid="card-text-input"]');
      if (opt) fireEvent.click(opt);
      else if (inp) fireEvent.change(inp, { target: { value: '999999' } });

      // Unmount + remount -> generated draft banner offers Resume CTA
      unmount();
      render(React.createElement(ControleBlancView));
      const resumeBtn = screen.getByRole('button', { name: /reprendre le brouillon/i });
      fireEvent.click(resumeBtn);

      expect(screen.getByTestId('controle-blanc-draft-badge')).toBeTruthy();
      expect(screen.getByTestId('controle-blanc-answered-count').textContent).toMatch(
        new RegExp(`1\\s*/\\s*${totalQ}`),
      );

      // Submit -> recap & remediation CTA appear, recordControleBlanc called with remediation summary
      fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
      fireEvent.click(screen.getByTestId('controle-blanc-confirm-submit'));

      expect(recordControleBlanc).toHaveBeenCalledTimes(1);
      const [, passedRem] = recordControleBlanc.mock.calls[0]!;
      expect(passedRem?.failedNotionIds?.length).toBeGreaterThan(0);

      expect(screen.getByTestId('controle-blanc-notion-recap')).toBeTruthy();
      fireEvent.click(screen.getByTestId('controle-blanc-remediate-btn'));
      expect(launchDailySession).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'remediation',
          scopeNotionIds: expect.arrayContaining([passedRem.failedNotionIds[0]]),
        }),
      );
    },
    15_000,
  );

  it('Transversal DST (m4_annales_ie:dst5) resolves canonical chapterId m_pyth for m.4.pyth_rec', () => {
    const recordControleBlanc = vi.fn();
    mockAppOverride = makeMockAppContext({ recordControleBlanc });

    render(React.createElement(ControleBlancView));
    const card = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'm4_annales_ie:dst5')!;
    fireEvent.click(within(card).getByTestId('controle-blanc-start-btn'));

    fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
    fireEvent.click(screen.getByTestId('controle-blanc-confirm-submit'));

    expect(recordControleBlanc).toHaveBeenCalledTimes(1);
    const [, passedRem] = recordControleBlanc.mock.calls[0]!;
    const pythRecEntry = passedRem.entries.find(
      (e: { notionId: string }) => e.notionId === 'm.4.pyth_rec',
    );
    expect(pythRecEntry).toBeDefined();
    expect(pythRecEntry.chapterId).toBe('m_pyth');
    expect(pythRecEntry.subjectId).toBe('maths');

    const dbAfter = applyDstRemediationToDb(createEmptyDatabase(1000), passedRem, '2026-12-09');
    expect(dbAfter.notions['m.4.pyth_rec']?.chapterId).toBe('m_pyth');
  });

  it('Same-tick double-click on submit calls recordControleBlanc exactly once', () => {
    const synDst: DstExam = {
      id: 'syn_dbl:dst0',
      chapterId: 'syn_dbl',
      subjectId: 'maths',
      title: 'Test double-clic',
      desc: 'Test double-submit guard',
      minutes: 15,
      format: 'court',
      questions: [
        {
          id: 'syn_dbl_q0',
          type: 'num',
          prompt: 'Combien vaut 2 + 2 ?',
          answer: 4,
          explanation: '2 + 2 = 4.',
          points: 20,
          tier: 1,
          notionId: 'm.4.pyth_rec',
          chapterId: 'm_pyth',
          subjectId: 'maths',
        },
      ],
    };
    const synChapter: Chapter = {
      id: 'syn_dbl',
      subjectId: 'maths',
      level: '4e',
      title: 'Chapitre Double-Clic',
      theme: 'Test',
      defaultNotion: 'm.4.pyth_rec',
      notions: ['m.4.pyth_rec'],
      tagToNotion: {},
      keys: [],
      lesson: [],
      workedExamples: [],
      pitfalls: [],
      laws: [],
      formulas: [],
      synth: { rules: [], methods: [] },
      glossary: [],
      flashcards: [],
      timeline: [],
      questions: [],
      dsts: [synDst],
      gen: [],
      ngen: 0,
    };
    const customIndex = createContentIndex({
      userPacks: [{ id: 'pack_dbl', name: 'Pack Double', chapters: [synChapter] }],
    });
    const recordControleBlanc = vi.fn();
    mockAppOverride = makeMockAppContext({ contentIndex: customIndex, recordControleBlanc });

    render(React.createElement(ControleBlancView));
    const card = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'syn_dbl:dst0')!;
    fireEvent.click(within(card).getByTestId('controle-blanc-start-btn'));

    // Answer the only question so direct submit triggers executeSubmit immediately
    const input = screen.getByTestId('card-text-input');
    fireEvent.change(input, { target: { value: '4' } });

    const submitBtn = screen.getByTestId('controle-blanc-submit-btn');
    act(() => {
      submitBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      submitBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(recordControleBlanc).toHaveBeenCalledTimes(1);

    // Also test same-tick double-click on confirm modal submit button
    fireEvent.click(screen.getByRole('button', { name: /tous les contrôles blancs/i }));
    const card2 = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'syn_dbl:dst0')!;
    fireEvent.click(within(card2).getByTestId('controle-blanc-start-btn'));
    fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
    const confirmSubmitBtn = screen.getByTestId('controle-blanc-confirm-submit');
    act(() => {
      confirmSubmitBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      confirmSubmitBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(recordControleBlanc).toHaveBeenCalledTimes(2);
  });

  it('Clearing all answers in a restored draft deletes the draft from localStorage and does not resurrect on reopen', () => {
    const synDst: DstExam = {
      id: 'syn_clear:dst0',
      chapterId: 'syn_clear',
      subjectId: 'maths',
      title: 'Test effacement brouillon',
      desc: 'Test clearing restored answers',
      minutes: 15,
      format: 'court',
      questions: [
        {
          id: 'syn_clear_q0',
          type: 'num',
          prompt: 'Valeur de x ?',
          answer: 42,
          explanation: '42.',
          points: 10,
          tier: 1,
          notionId: 'm.4.pyth_rec',
          chapterId: 'm_pyth',
          subjectId: 'maths',
        },
        {
          id: 'syn_clear_q1',
          type: 'num',
          prompt: 'Valeur de y ?',
          answer: 10,
          explanation: '10.',
          points: 10,
          tier: 1,
          notionId: 'm.4.pyth_rec',
          chapterId: 'm_pyth',
          subjectId: 'maths',
        },
      ],
    };
    const synChapter: Chapter = {
      id: 'syn_clear',
      subjectId: 'maths',
      level: '4e',
      title: 'Chapitre Effacement',
      theme: 'Test',
      defaultNotion: 'm.4.pyth_rec',
      notions: ['m.4.pyth_rec'],
      tagToNotion: {},
      keys: [],
      lesson: [],
      workedExamples: [],
      pitfalls: [],
      laws: [],
      formulas: [],
      synth: { rules: [], methods: [] },
      glossary: [],
      flashcards: [],
      timeline: [],
      questions: [],
      dsts: [synDst],
      gen: [],
      ngen: 0,
    };
    const customIndex = createContentIndex({
      userPacks: [{ id: 'pack_clear', name: 'Pack Clear', chapters: [synChapter] }],
    });
    mockAppOverride = makeMockAppContext({ contentIndex: customIndex });

    const { unmount } = render(React.createElement(ControleBlancView));
    const card = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'syn_clear:dst0')!;
    fireEvent.click(within(card).getByTestId('controle-blanc-start-btn'));

    const q0Input = screen.getAllByTestId('card-text-input')[0]!;
    fireEvent.change(q0Input, { target: { value: '42' } });
    expect(loadDstDraft('syn_clear:dst0')?.answeredCount).toBe(1);

    // Reload and reopen (draftRestored === true)
    unmount();
    render(React.createElement(ControleBlancView));
    const card2 = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'syn_clear:dst0')!;
    fireEvent.click(within(card2).getByTestId('controle-blanc-start-btn'));
    expect(screen.getByTestId('controle-blanc-draft-badge')).toBeTruthy();

    // Erase Q1 back to empty -> draft must be cleared from localStorage
    const restoredInput = screen.getAllByTestId('card-text-input')[0] as HTMLInputElement;
    expect(restoredInput.value).toBe('42');
    fireEvent.change(restoredInput, { target: { value: '' } });

    expect(loadDstDraft('syn_clear:dst0')).toBeNull();
    expect(screen.queryByTestId('controle-blanc-draft-badge')).toBeNull();

    // Exit to catalog and reopen -> must NOT resurrect '42'
    fireEvent.click(screen.getByRole('button', { name: /tous les contrôles blancs/i }));
    const card3 = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'syn_clear:dst0')!;
    expect(card3.textContent).not.toContain('Brouillon en cours');
    fireEvent.click(within(card3).getByTestId('controle-blanc-start-btn'));
    expect((screen.getAllByTestId('card-text-input')[0] as HTMLInputElement).value).toBe('');
  });

  it('Pausing countdown timer (and exiting while running) persists elapsed remainingSec into localStorage', () => {
    vi.useFakeTimers();
    const synDst: DstExam = {
      id: 'syn_timer:dst0',
      chapterId: 'syn_timer',
      subjectId: 'maths',
      title: 'Test chrono brouillon',
      desc: 'Test timer persistence',
      minutes: 20,
      format: 'court',
      questions: [
        {
          id: 'syn_timer_q0',
          type: 'num',
          prompt: 'Valeur de x ?',
          answer: 7,
          explanation: '7.',
          points: 20,
          tier: 1,
          notionId: 'm.4.pyth_rec',
          chapterId: 'm_pyth',
          subjectId: 'maths',
        },
      ],
    };
    const synChapter: Chapter = {
      id: 'syn_timer',
      subjectId: 'maths',
      level: '4e',
      title: 'Chapitre Chrono',
      theme: 'Test',
      defaultNotion: 'm.4.pyth_rec',
      notions: ['m.4.pyth_rec'],
      tagToNotion: {},
      keys: [],
      lesson: [],
      workedExamples: [],
      pitfalls: [],
      laws: [],
      formulas: [],
      synth: { rules: [], methods: [] },
      glossary: [],
      flashcards: [],
      timeline: [],
      questions: [],
      dsts: [synDst],
      gen: [],
      ngen: 0,
    };
    const customIndex = createContentIndex({
      userPacks: [{ id: 'pack_timer', name: 'Pack Timer', chapters: [synChapter] }],
    });
    mockAppOverride = makeMockAppContext({ contentIndex: customIndex });

    render(React.createElement(ControleBlancView));
    const card = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'syn_timer:dst0')!;
    fireEvent.click(within(card).getByTestId('controle-blanc-start-btn'));

    // Answer Q1 so draft is active
    fireEvent.change(screen.getByTestId('card-text-input'), { target: { value: '7' } });

    // Start 20-min timer (1200s), advance 65s -> 1135s, then pause
    fireEvent.click(screen.getByTestId('controle-blanc-timer-toggle'));
    act(() => {
      vi.advanceTimersByTime(65_000);
    });
    expect(screen.getByTestId('controle-blanc-timer-display').textContent).toBe('18:55');

    fireEvent.click(screen.getByTestId('controle-blanc-timer-toggle'));
    expect(loadDstDraft('syn_timer:dst0')?.remainingSec).toBe(1135);

    // Resume for 10 more seconds -> 1125s, then exit directly without pausing
    fireEvent.click(screen.getByTestId('controle-blanc-timer-toggle'));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByTestId('controle-blanc-timer-display').textContent).toBe('18:45');
    fireEvent.click(screen.getByRole('button', { name: /tous les contrôles blancs/i }));
    expect(loadDstDraft('syn_timer:dst0')?.remainingSec).toBe(1125);
  });

  it('Ignores non-finite score20 (NaN) in catalog history badge and displays finite best score', () => {
    const db = createEmptyDatabase(1000);
    db.controleBlancResults.push(
      {
        id: 'cb_valid',
        dstId: 'p_int:dst3',
        chapterId: 'p_int',
        subjectId: 'phys',
        title: 'Physique',
        date: '2026-12-08',
        score20: 14.5,
        earned: 14.5,
        total: 20,
        updatedAt: 1000,
      },
      {
        id: 'cb_nan',
        dstId: 'p_int:dst3',
        chapterId: 'p_int',
        subjectId: 'phys',
        title: 'Physique',
        date: '2026-12-09',
        score20: Number.NaN,
        earned: 0,
        total: 20,
        updatedAt: 1001,
      },
    );
    mockAppOverride = makeMockAppContext({ db });

    render(React.createElement(ControleBlancView));
    const card = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'p_int:dst3')!;
    const badge = within(card).getByTestId('controle-blanc-history-badge');
    expect(badge.textContent).toContain('14,5/20');
    expect(badge.textContent).not.toContain('NaN');
  });
});
