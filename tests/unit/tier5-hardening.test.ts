import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createContentIndex } from '../../src/core/content-index';
import { prepareQuestion } from '../../src/core/grading';
import type { CanonicalQuestion, FsrsCardState } from '../../src/core/types';
import { getInitialPhase } from '../../src/engines/card-flow';
import { applyDstRemediationToDb } from '../../src/engines/dst-remediation';
import { reviewFsrsItem, selectDueItems } from '../../src/engines/fsrs';
import { computeParentDigest } from '../../src/engines/parent-analytics';
import {
  getGeneratorProgressiveHints,
  resolveProgressiveHints,
} from '../../src/engines/progressive-hints';
import { buildDailySession, buildRound2Session } from '../../src/engines/session-orchestrator';
import {
  DB_NAME,
  DB_VERSION,
  PENDING_SETTINGS_KEY,
  createEmptyDatabase,
  dbToSyncPayload,
  flushPendingSaves,
  hashPin,
  loadDatabase,
  resetMemoryFallback,
  saveDatabase,
} from '../../src/storage/db';
import {
  applySyncPayloadToDb,
  decodeSyncCode,
  encodeSyncCode,
  mergeSyncPayloads,
  validateSyncPayload,
} from '../../src/storage/sync';
import { ControleBlancView } from '../../src/ui/explorer/ControleBlancView';
import { LanguageAteliersView } from '../../src/ui/explorer/LanguageAteliersView';
import { ExamModal } from '../../src/ui/home/ExamModal';
import { ProgressView } from '../../src/ui/progress/ProgressView';
import { QuestionInput } from '../../src/ui/session/QuestionInput';
import { SessionPlayer } from '../../src/ui/session/SessionPlayer';
import { AppProvider, useApp } from '../../src/ui/state/AppContext';

const DAILY_SCORE20_REGEX = /(?:\/\s*20\b|\bsur\s*20\b)/i;
const sharedIndex = createContentIndex();

async function resetIdb(): Promise<void> {
  await flushPendingSaves();
  resetMemoryFallback();
  await saveDatabase(createEmptyDatabase());
  await flushPendingSaves();
}

/**
 * Delays ONLY the `onsuccess` callback of the next real `indexedDB.open()` call
 * without mocking `loadDatabase()`, allowing deterministic pre-ready interaction tests
 * against real `fake-indexeddb` storage and journal reconciliation.
 */
function delayNextIdbOpenOnce(): () => void {
  const realOpen = indexedDB.open.bind(indexedDB);
  let releaseOpen: (() => void) | null = null;
  const openSpy = vi.spyOn(indexedDB, 'open').mockImplementation((...args) => {
    openSpy.mockRestore();
    const realReq = realOpen(...args);
    let capturedSuccess: ((ev: Event) => unknown) | null = null;
    let successEvent: Event | null = null;
    let released = false;

    const triggerIfReady = () => {
      if (released && successEvent && capturedSuccess) {
        capturedSuccess.call(realReq, successEvent);
      }
    };

    const origDescriptor =
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(realReq), 'onsuccess') ??
      Object.getOwnPropertyDescriptor(realReq, 'onsuccess');

    Object.defineProperty(realReq, 'onsuccess', {
      configurable: true,
      get() {
        return capturedSuccess;
      },
      set(fn: ((ev: Event) => unknown) | null) {
        capturedSuccess = fn;
        triggerIfReady();
      },
    });

    if (origDescriptor?.set) {
      origDescriptor.set.call(realReq, (ev: Event) => {
        successEvent = ev;
        triggerIfReady();
      });
    } else {
      realReq.addEventListener('success', (ev) => {
        successEvent = ev;
        triggerIfReady();
      });
    }

    releaseOpen = () => {
      released = true;
      triggerIfReady();
    };
    return realReq;
  });

  return () => {
    openSpy.mockRestore();
    if (releaseOpen) {
      releaseOpen();
    }
  };
}

describe('Tier 5 — Adversarial Hardening Regression Suite (F32)', () => {
  beforeEach(async () => {
    vi.useRealTimers();
    window.localStorage.clear();
    window.location.hash = '#/';
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    await resetIdb();
  });

  afterEach(async () => {
    vi.useRealTimers();
    cleanup();
    await flushPendingSaves();
    vi.restoreAllMocks();
  });

  // =========================================================================
  // 1. [HIGH — GAP-1 / Chal2 #1] Essay DST post-submit rubric update
  // =========================================================================
  describe('1. Essay DST post-submit rubric update (in-place upsert, no duplicate ControleBlancResult)', () => {
    it('updates the existing ControleBlancResult in place when saving rubric score, keeping count=1, streak=1, accurate ParentView & ProgressView, and applying essay remediation once', async () => {
      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return React.createElement(
          React.Fragment,
          null,
          React.createElement(ControleBlancView),
          React.createElement(ProgressView),
        );
      };

      render(React.createElement(AppProvider, null, React.createElement(Harness)));

      await waitFor(() => expect(ctx?.ready).toBe(true));

      // Launch Français essay DST f_paragraphe_argumente_202611:dst0
      const dstCard = screen
        .getAllByTestId('controle-blanc-card')
        .find((el) => el.getAttribute('data-dst-id') === 'f_paragraphe_argumente_202611:dst0');
      expect(dstCard).toBeDefined();
      fireEvent.click(within(dstCard!).getByTestId('controle-blanc-start-btn'));

      // Submit before grading essay rubric (normal student flow) -> confirm modal
      fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
      fireEvent.click(screen.getByTestId('controle-blanc-confirm-submit'));

      await waitFor(() => expect(ctx!.db.controleBlancResults.length).toBe(1));
      const initialEntry = ctx!.db.controleBlancResults[0]!;
      expect(initialEntry.dstId).toBe('f_paragraphe_argumente_202611:dst0');
      expect(initialEntry.score20).toBe(0);
      expect(ctx!.db.streak.current).toBe(1);

      // Score all essay rubric criteria to their maximum points
      const scoreButtons = screen
        .getAllByRole('button')
        .filter((btn) => /^\d+(?:,\d+)?$/.test((btn.textContent || '').trim()));
      expect(scoreButtons.length).toBeGreaterThan(0);

      const containers = new Set<HTMLElement>();
      for (const btn of scoreButtons) {
        if (btn.parentElement) containers.add(btn.parentElement);
      }
      for (const container of containers) {
        const btns = within(container)
          .getAllByRole('button')
          .filter((b) => /^\d+(?:,\d+)?$/.test((b.textContent || '').trim()));
        if (btns.length > 0) {
          fireEvent.click(btns[btns.length - 1]!);
        }
      }

      // Click "Enregistrer ma note actualisée"
      const saveBtns = await screen.findAllByRole('button', {
        name: /enregistrer ma note actualisée/i,
      });
      fireEvent.click(saveBtns[0]!);

      await waitFor(() => expect(ctx!.db.controleBlancResults[0]?.score20).toBe(8));
      await flushPendingSaves();

      // Reload from IndexedDB to confirm persisted state
      const persisted = await loadDatabase();
      expect(persisted.controleBlancResults).toHaveLength(1);
      expect(persisted.controleBlancResults[0]!.id).toBe(initialEntry.id);
      expect(persisted.controleBlancResults[0]!.date).toBe(initialEntry.date);
      expect(persisted.controleBlancResults[0]!.score20).toBe(8);
      expect(persisted.streak.current).toBe(1);

      // ParentView analytics: count=1, fr avgDstScore20=8, bestDstScore20=8
      const digest = computeParentDigest(persisted, sharedIndex);
      expect(digest.controleBlancCount).toBe(1);
      const frBreakdown = digest.subjectBreakdown.find((s) => s.subjectId === 'fr');
      expect(frBreakdown?.controleBlancCount).toBe(1);
      expect(frBreakdown?.avgDstScore20).toBe(8);
      expect(frBreakdown?.bestDstScore20).toBe(8);

      // ProgressView: shows "1 sujet réalisé" and zero "/20"
      const progressDstSummary = screen.getByTestId('progress-dst-summary');
      expect(progressDstSummary.textContent).toMatch(/1 sujet réalisé/i);
      expect(progressDstSummary.textContent).not.toMatch(DAILY_SCORE20_REGEX);

      // Lower a rubric criterion and re-save: still 1 record, score lowered, no duplicate essay attempts
      const firstContainer = [...containers][0]!;
      const firstBtns = within(firstContainer)
        .getAllByRole('button')
        .filter((b) => /^\d+(?:,\d+)?$/.test((b.textContent || '').trim()));
      const attemptsBeforeReEdit = Object.values(persisted.notions).reduce(
        (sum, n) => sum + n.attempts,
        0,
      );
      fireEvent.click(firstBtns[0]!); // 0 pts on first criterion
      const saveBtns2 = await screen.findAllByRole('button', {
        name: /enregistrer ma note actualisée/i,
      });
      fireEvent.click(saveBtns2[0]!);

      await waitFor(() => expect(ctx!.db.controleBlancResults[0]!.score20).toBeLessThan(8));
      expect(ctx!.db.controleBlancResults).toHaveLength(1);
      expect(ctx!.db.controleBlancResults[0]!.id).toBe(initialEntry.id);
      const attemptsAfterReEdit = Object.values(ctx!.db.notions).reduce(
        (sum, n) => sum + n.attempts,
        0,
      );
      expect(attemptsAfterReEdit).toBe(attemptsBeforeReEdit);
    }, 15000);
  });

  // =========================================================================
  // 2. [HIGH — Chal2 #2] "Je maîtrise déjà → tester direct" preserves skippedToTest
  // =========================================================================
  describe('2. Direct test skip propagates skippedToTest: true through SessionPlayer to card-flow', () => {
    it('advances masteryScore >= 55, currentTier >= 2, and next initial phase to autonomy when winning a skipped direct test in standard pace', async () => {
      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return React.createElement(SessionPlayer);
      };

      render(React.createElement(AppProvider, null, React.createElement(Harness)));

      await waitFor(() => expect(ctx?.ready).toBe(true));

      act(() => {
        ctx!.launchDailySession({ scopeChapterId: 'm_pyth', studyPace: 'standard' });
      });

      await waitFor(() => expect(ctx!.activeSession).not.toBeNull());
      const skipBtn = await screen.findByTestId('card-skip-to-test-btn');
      fireEvent.click(skipBtn);

      // Replaced card must be flagged isSkippedToTest: true and in autonomy phase
      await waitFor(() => {
        const active = ctx!.activeSession;
        const curr = active?.built.cards[active.currentIndex];
        expect(curr?.isSkippedToTest).toBe(true);
        expect(curr?.phase).toBe('autonomy');
      });

      const active = ctx!.activeSession!;
      const directCard = active.built.cards[active.currentIndex]!;
      const q = directCard.question!;
      const prep = prepareQuestion(q, directCard.id);

      // Provide the canonical correct answer for whatever question type was picked
      if (prep.type === 'qcm' || prep.type === 'tf') {
        const expectedIdx = typeof prep.answer === 'number' ? prep.answer : 0;
        const optBtns = screen.getAllByTestId(/^card-qcm-opt-/);
        fireEvent.click(optBtns[expectedIdx]!);
      } else if (prep.type === 'num' || prep.type === 'text') {
        const input = screen.getByTestId('card-text-input');
        const expectedVal = Array.isArray(prep.answer)
          ? String(prep.answer[0])
          : String(prep.answer ?? '');
        fireEvent.change(input, { target: { value: expectedVal } });
      } else if (prep.type === 'multi') {
        const expectedIndices = Array.isArray(prep.answer) ? (prep.answer as number[]) : [0];
        for (const idx of expectedIndices) {
          fireEvent.click(screen.getByTestId(`card-multi-opt-${idx}`));
        }
      }

      // Autonomy phase requires confidence calibration
      const confSure = screen.queryByTestId('confidence-sure');
      if (confSure) fireEvent.click(confSure);

      fireEvent.click(screen.getByTestId('card-submit-btn'));

      await waitFor(() => expect(ctx!.activeSession?.completedCards.length).toBe(1));
      const completed = ctx!.activeSession!.completedCards[0]!;
      expect(completed.correct).toBe(true);
      expect(completed.skippedToTest).toBe(true);

      const prog = ctx!.db.notions[directCard.notionId];
      expect(prog).toBeDefined();
      expect(prog!.masteryScore).toBeGreaterThanOrEqual(55);
      expect(prog!.currentTier).toBeGreaterThanOrEqual(2);
      expect(getInitialPhase(prog, 'standard')).toBe('autonomy');
    }, 15000);
  });

  // =========================================================================
  // 3. [HIGH — GAP-2] sync.ts null inner entries & Object.prototype keys
  // =========================================================================
  describe('3. sync.ts resilience against null inner entries & Object.prototype keys', () => {
    it('preserves Object.prototype keys (toString, valueOf, hasOwnProperty) cleanly without NaN or dropped exams across encode -> decode -> merge', () => {
      const localDb = createEmptyDatabase(1000);
      const localPayload = dbToSyncPayload(localDb);

      const remoteDb = createEmptyDatabase(2000);
      remoteDb.fsrs['toString'] = {
        id: 'toString',
        kind: 'notion',
        stability: 3,
        difficulty: 5,
        elapsedDays: 1,
        scheduledDays: 3,
        reps: 2,
        lapses: 0,
        state: 'review',
        dueDate: '2026-12-15',
        lastReviewDate: '2026-12-09',
        overconfidenceCount: 0,
        updatedAt: 5000,
      };
      remoteDb.notions['valueOf'] = {
        notionId: 'valueOf',
        chapterId: 'm_pyth',
        subjectId: 'maths',
        seen: true,
        attempts: 3,
        correct: 3,
        currentTier: 2,
        masteryScore: 70,
        lastSeenDate: '2026-12-09',
        updatedAt: 5000,
      };
      remoteDb.exams['hasOwnProperty'] = {
        id: 'hasOwnProperty',
        subjectId: 'maths',
        title: 'DS Pythagore',
        examDate: '2026-12-20',
        chapterIds: ['m_pyth'],
        createdAt: 4000,
        updatedAt: 5000,
      };

      const code = encodeSyncCode(dbToSyncPayload(remoteDb));
      const decoded = decodeSyncCode(code);
      const merged = mergeSyncPayloads(localPayload, decoded);

      expect(Object.hasOwn(merged.fsrs, 'toString')).toBe(true);
      expect(Number.isFinite(merged.fsrs['toString']!.reps)).toBe(true);
      expect(merged.fsrs['toString']!.reps).toBe(2);
      expect(merged.fsrs['toString']!.updatedAt).toBe(5000);

      expect(Object.hasOwn(merged.notions, 'valueOf')).toBe(true);
      expect(Number.isFinite(merged.notions['valueOf']!.attempts)).toBe(true);
      expect(merged.notions['valueOf']!.masteryScore).toBe(70);

      expect(Object.hasOwn(merged.exams, 'hasOwnProperty')).toBe(true);
      expect(merged.exams['hasOwnProperty']!.title).toBe('DS Pythagore');
    });

    it('filters null/non-object entries and FORBIDDEN_KEYS in validateSyncPayload and mergeSyncPayloads without crashing', () => {
      const localPayload = dbToSyncPayload(createEmptyDatabase(1000));
      const hostileRaw = JSON.parse(
        JSON.stringify({
          version: 1,
          exportedAt: 2000,
          deviceId: 'dev_hostile',
          fsrs: { badNull: null, badNum: 42, badArr: [1, 2] },
          notions: { badNull: null, badStr: 'oops' },
          exams: { badNull: null },
          sessions: [null, 123, { noId: true }],
          calibrations: [null, 'bad'],
          packs: [null, {}],
        }),
      );
      Object.defineProperty(hostileRaw.fsrs, 'constructor', {
        value: { polluted: true },
        enumerable: true,
      });

      const validated = validateSyncPayload(hostileRaw);
      expect(Object.keys(validated.fsrs)).toHaveLength(0);
      expect(Object.keys(validated.notions)).toHaveLength(0);
      expect(Object.keys(validated.exams)).toHaveLength(0);
      expect(validated.sessions).toHaveLength(0);
      expect(validated.calibrations).toHaveLength(0);
      expect(validated.packs).toHaveLength(0);

      expect(() => mergeSyncPayloads(localPayload, validated)).not.toThrow();

      // Also verify mergeSyncPayloads itself safely handles unvalidated payloads with null entries
      const unvalidatedDirty = {
        ...localPayload,
        fsrs: { bad: null } as unknown as typeof localPayload.fsrs,
        notions: { bad: null } as unknown as typeof localPayload.notions,
        exams: { bad: null } as unknown as typeof localPayload.exams,
        sessions: [null] as unknown as typeof localPayload.sessions,
        calibrations: [null] as unknown as typeof localPayload.calibrations,
        packs: [null] as unknown as typeof localPayload.packs,
      };
      const mergedDirty = mergeSyncPayloads(localPayload, unvalidatedDirty);
      expect(mergedDirty.sessions).toEqual([]);
      expect(mergedDirty.calibrations).toEqual([]);
      expect(mergedDirty.packs).toEqual([]);
    });
  });

  // =========================================================================
  // 4. [MEDIUM — GAP-3] Corrupted DB resilience in session-orchestrator & parent-analytics
  // =========================================================================
  describe('4. Corrupted DB resilience in session-orchestrator.ts & parent-analytics.ts', () => {
    it('builds daily and round-2 sessions without throwing when db.settings or db.sessions are undefined/null', () => {
      for (const variant of ['settings-undef', 'settings-null', 'sessions-undef', 'sessions-null'] as const) {
        const db = createEmptyDatabase(1000) as unknown as Record<string, unknown>;
        if (variant === 'settings-undef') db['settings'] = undefined;
        if (variant === 'settings-null') db['settings'] = null;
        if (variant === 'sessions-undef') db['sessions'] = undefined;
        if (variant === 'sessions-null') db['sessions'] = null;

        const daily = buildDailySession(
          db as unknown as ReturnType<typeof createEmptyDatabase>,
          sharedIndex,
          { todayIso: '2026-12-10' },
        );
        expect(daily.cards.length).toBeGreaterThan(0);

        const round2 = buildRound2Session(
          db as unknown as ReturnType<typeof createEmptyDatabase>,
          sharedIndex,
          daily.cards,
          { todayIso: '2026-12-10' },
        );
        expect(round2.cards.length).toBeGreaterThan(0);
      }
    });

    it('normalizes missing or corrupted db.streak to safe numeric defaults in computeParentDigest', () => {
      for (const badStreak of [undefined, null, { current: Number.NaN, best: -3, updatedAt: Infinity }]) {
        const db = createEmptyDatabase(1000) as unknown as Record<string, unknown>;
        db['streak'] = badStreak;
        const digest = computeParentDigest(
          db as unknown as ReturnType<typeof createEmptyDatabase>,
          sharedIndex,
          '2026-12-10',
        );
        expect(digest.streak.current).toBe(0);
        expect(digest.streak.best).toBe(0);
        expect(digest.streak.graceDaysUsedThisWeek).toBe(0);
        expect(digest.streak.updatedAt).toBe(0);
      }
    });
  });

  // =========================================================================
  // 5. [MEDIUM — GAP-4] db.ts loadDatabase sanitizes settings.theme & strips FORBIDDEN_KEYS
  // =========================================================================
  describe('5. db.ts loadDatabase sanitizes theme & strips FORBIDDEN_KEYS while keeping DB_VERSION = 1', () => {
    it('sanitizes invalid theme to light and rejects __proto__/constructor/prototype keys from IndexedDB stores', async () => {
      expect(DB_VERSION).toBe(1);

      // Directly inject corrupted rows into IndexedDB
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction(['settings', 'fsrs', 'notions', 'exams'], 'readwrite');
          tx.objectStore('settings').put({
            key: 'userSettings',
            value: { theme: 'neon', studyPace: 'turbo', ai: null },
          });
          tx.objectStore('fsrs').put({ key: '__proto__', value: { polluted: true } });
          tx.objectStore('notions').put({ key: 'constructor', value: { polluted: true } });
          tx.objectStore('notions').put({
            key: 'm.4.pyth_hyp',
            value: {
              notionId: 'm.4.pyth_hyp',
              chapterId: 'm_pyth',
              subjectId: 'maths',
              seen: true,
              attempts: 1,
              correct: 1,
              currentTier: 1,
              masteryScore: 20,
              updatedAt: 1000,
            },
          });
          tx.objectStore('exams').put({ key: 'prototype', value: { polluted: true } });
          tx.oncomplete = () => {
            idb.close();
            resolve();
          };
          tx.onerror = () => {
            idb.close();
            reject(tx.error);
          };
        };
      });

      const loaded = await loadDatabase();
      expect(loaded.settings.theme).toBe('light');
      expect(loaded.settings.studyPace).toBe('standard');
      expect(Object.hasOwn(loaded.fsrs, '__proto__')).toBe(false);
      expect(Object.hasOwn(loaded.notions, 'constructor')).toBe(false);
      expect(Object.hasOwn(loaded.exams, 'prototype')).toBe(false);
      expect(Object.hasOwn(loaded.notions, 'm.4.pyth_hyp')).toBe(true);
    });
  });

  // =========================================================================
  // 6. [LOW-MEDIUM — GAP-5] progressive-hints.ts Object.hasOwn guard
  // =========================================================================
  describe('6. progressive-hints.ts getGeneratorProgressiveHints guards Object.prototype keys', () => {
    it('returns undefined for Object.prototype property names and valid tuple for real generators', () => {
      for (const badKey of ['toString', 'constructor', 'valueOf', '__proto__', 'hasOwnProperty', 'toString:param']) {
        expect(getGeneratorProgressiveHints(badKey)).toBeUndefined();
      }
      const realHints = getGeneratorProgressiveHints('pyth_hyp');
      expect(realHints).toBeDefined();
      expect(realHints).toHaveLength(2);
      expect(typeof realHints![0]).toBe('string');
      expect(typeof realHints![1]).toBe('string');
    });
  });

  // =========================================================================
  // 7. [MEDIUM — Chal2 #3] ControleBlancView countdown timer at 00:00
  // =========================================================================
  describe('7. ControleBlancView countdown timer stops cleanly at 00:00 and restarts on click', () => {
    it('displays "↺ Relancer" when timer expires at "Temps écoulé" and resets & restarts countdown on click', async () => {
      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return React.createElement(ControleBlancView);
      };

      render(React.createElement(AppProvider, null, React.createElement(Harness)));

      await waitFor(() => expect(ctx?.ready).toBe(true));

      const dstCard = screen
        .getAllByTestId('controle-blanc-card')
        .find((el) => el.getAttribute('data-dst-id') === 'p_int:dst3');
      expect(dstCard).toBeDefined();
      fireEvent.click(within(dstCard!).getByTestId('controle-blanc-start-btn'));

      vi.useFakeTimers();
      const toggleBtn = screen.getByTestId('controle-blanc-timer-toggle');
      fireEvent.click(toggleBtn);
      expect(toggleBtn.textContent).toContain('Pause');

      // Advance well past the DST duration (60 min)
      await act(async () => {
        vi.advanceTimersByTime(60 * 60 * 1000 + 2000);
      });

      expect(screen.getByTestId('controle-blanc-timer-display').textContent).toBe('Temps écoulé');
      expect(toggleBtn.textContent).not.toContain('Pause');
      expect(toggleBtn.textContent).toContain('Relancer');

      // Clicking restart resets remainingSec and resumes countdown
      fireEvent.click(toggleBtn);
      expect(screen.getByTestId('controle-blanc-timer-display').textContent).not.toBe('Temps écoulé');
      expect(toggleBtn.textContent).toContain('Pause');

      const displayRightAfterRestart = screen.getByTestId('controle-blanc-timer-display').textContent;
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });
      expect(screen.getByTestId('controle-blanc-timer-display').textContent).not.toBe(
        displayRightAfterRestart,
      );
      vi.useRealTimers();
    }, 15000);
  });

  // =========================================================================
  // 8. [MEDIUM — Chal2 #4] ClozeQuestionInput wordBank used-chip state after reload
  // =========================================================================
  describe('8. ClozeQuestionInput reconstructs used wordBank chip state after draft reload', () => {
    it('keeps already-placed wordBank chip disabled after unmounting, remounting, and restoring a cloze DST draft', async () => {
      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return React.createElement(ControleBlancView);
      };

      const firstRender = render(
        React.createElement(AppProvider, null, React.createElement(Harness)),
      );

      await waitFor(() => expect(ctx?.ready).toBe(true));

      const dstCard = screen
        .getAllByTestId('controle-blanc-card')
        .find((el) => el.getAttribute('data-dst-id') === 'a_kill_rumours_202611:dst0');
      expect(dstCard).toBeDefined();
      fireEvent.click(within(dstCard!).getByTestId('controle-blanc-start-btn'));

      const firstChip = screen.getAllByTestId(/^cloze-bank-chip-/)[0] as HTMLButtonElement;
      const chosenWord = (firstChip.textContent || '').trim();
      expect(chosenWord.length).toBeGreaterThan(0);

      fireEvent.click(firstChip);
      expect(firstChip.disabled).toBe(true);
      expect(firstChip.getAttribute('aria-pressed')).toBe('true');

      // Simulate reload: unmount and remount
      firstRender.unmount();
      ctx = null;

      render(React.createElement(AppProvider, null, React.createElement(Harness)));
      await waitFor(() => expect(ctx?.ready).toBe(true));

      const dstCard2 = screen
        .getAllByTestId('controle-blanc-card')
        .find((el) => el.getAttribute('data-dst-id') === 'a_kill_rumours_202611:dst0');
      fireEvent.click(within(dstCard2!).getByTestId('controle-blanc-start-btn'));

      expect(screen.getByTestId('controle-blanc-draft-badge')).toBeTruthy();
      const restoredGap = screen.getByTestId('cloze-gap-1') as HTMLInputElement;
      expect(restoredGap.value).toBe(chosenWord);

      const matchingChip = screen
        .getAllByTestId(/^cloze-bank-chip-/)
        .find((btn) => (btn.textContent || '').trim() === chosenWord) as HTMLButtonElement;
      expect(matchingChip).toBeDefined();
      expect(matchingChip.disabled).toBe(true);
      expect(matchingChip.getAttribute('aria-pressed')).toBe('true');
    }, 15000);

    it('handles duplicate words in wordBank cleanly via multiset matching on restored values', () => {
      const q = prepareQuestion(
        {
          id: 'dup_cloze_q',
          type: 'cloze',
          prompt: 'Complete:',
          text: '{{1}} cat and {{2}} dog',
          gaps: { '1': { answer: 'the' }, '2': { answer: 'the' } },
          wordBank: ['the', 'cat', 'the'],
          explanation: '',
          tier: 2,
          notionId: 'a.4.pres',
          chapterId: 'a_pres',
          subjectId: 'en',
          points: 2,
        },
        'dup_cloze_seed',
      );
      const onChange = vi.fn();
      const { rerender } = render(
        React.createElement(QuestionInput, {
          question: q,
          value: { '1': 'the', '2': '' },
          onChange,
        }),
      );

      const theChips1 = screen
        .getAllByTestId(/^cloze-bank-chip-/)
        .filter((b) => (b.textContent || '').trim() === 'the') as HTMLButtonElement[];
      expect(theChips1).toHaveLength(2);
      expect(theChips1.filter((b) => b.disabled)).toHaveLength(1);
      expect(theChips1.filter((b) => !b.disabled)).toHaveLength(1);

      // When both gaps are filled with 'the', both chips are disabled
      rerender(
        React.createElement(QuestionInput, {
          question: q,
          value: { '1': 'the', '2': 'the' },
          onChange,
        }),
      );
      const theChips2 = screen
        .getAllByTestId(/^cloze-bank-chip-/)
        .filter((b) => (b.textContent || '').trim() === 'the') as HTMLButtonElement[];
      expect(theChips2.filter((b) => b.disabled)).toHaveLength(2);
    });
  });

  // =========================================================================
  // 9. [MEDIUM — Chal2 #5] AppContext.importPackJson re-import updated custom pack
  // =========================================================================
  describe('9. AppContext.importPackJson allows updating custom packs while still blocking built-in chapters', () => {
    it('imports custom pack v2 over v1 cleanly and still rejects built-in 4e chapters as already_integrated', async () => {
      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return null;
      };

      render(React.createElement(AppProvider, null, React.createElement(Harness)));
      await waitFor(() => expect(ctx?.ready).toBe(true));

      const makePack = (packName: string, chTitle: string) => ({
        name: packName,
        subjects: [
          {
            id: 'maths',
            chapters: [
              {
                id: 'custom_prof_ch1',
                title: chTitle,
                theme: 'Devoir Prof',
                questions: [
                  {
                    id: 'cp_q1',
                    type: 'qcm',
                    prompt: `Question ${chTitle}`,
                    opts: ['A', 'B'],
                    answer: 0,
                    explanation: 'Explication',
                  } satisfies Partial<CanonicalQuestion>,
                ],
              },
            ],
          },
        ],
      });

      let res1: ReturnType<Ctx['importPackJson']> | null = null;
      act(() => {
        res1 = ctx!.importPackJson(makePack('Pack Prof v1', 'Chapitre Prof v1'));
      });
      expect(res1!.ok).toBe(true);
      expect(res1!.status).toBe('imported');
      await waitFor(() =>
        expect(ctx!.contentIndex.getChapter('custom_prof_ch1')?.title).toBe('Chapitre Prof v1'),
      );

      // Re-import updated Pack Prof v2 with the same custom chapter ID
      let res2: ReturnType<Ctx['importPackJson']> | null = null;
      act(() => {
        res2 = ctx!.importPackJson(makePack('Pack Prof v2', 'Chapitre Prof v2'));
      });
      expect(res2!.ok).toBe(true);
      expect(res2!.status).toBe('imported');
      await waitFor(() =>
        expect(ctx!.contentIndex.getChapter('custom_prof_ch1')?.title).toBe('Chapitre Prof v2'),
      );
      expect(ctx!.db.packs).toHaveLength(1);

      // Built-in 4e chapter must still be flagged already_integrated
      let resBuiltIn: ReturnType<Ctx['importPackJson']> | null = null;
      act(() => {
        resBuiltIn = ctx!.importPackJson({
          name: 'Duplicate BuiltIn',
          subjects: [
            {
              id: 'maths',
              chapters: [{ id: 'm_pyth', title: 'Pythagore clone', questions: [] }],
            },
          ],
        });
      });
      expect(resBuiltIn!.ok).toBe(true);
      expect(resBuiltIn!.status).toBe('already_integrated');
      expect(resBuiltIn!.skippedBuiltIn).toBe(1);
    }, 15000);
  });

  // =========================================================================
  // 10. [LOW polish] ExamModal clears validationError & WritingAtelierTab QCM lock + streak
  // =========================================================================
  describe('10. Polish: ExamModal validationError reset & WritingAtelierTab QCM guard + streak activity', () => {
    it('clears stale ExamModal validationError when closed and reopened', async () => {
      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Wrapper: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
        ctx = useApp();
        return React.createElement(ExamModal, { open, onClose });
      };

      const onClose = vi.fn();
      const { rerender } = render(
        React.createElement(
          AppProvider,
          null,
          React.createElement(Wrapper, { open: true, onClose }),
        ),
      );
      await waitFor(() => expect(ctx?.ready).toBe(true));

      // Submit with 0 chapters selected -> validation error appears
      fireEvent.click(screen.getByTestId('exam-submit-btn'));
      expect(screen.getByRole('alert').textContent).toMatch(/au moins un chapitre/i);

      // Close and reopen -> alert must be cleared
      rerender(
        React.createElement(
          AppProvider,
          null,
          React.createElement(Wrapper, { open: false, onClose }),
        ),
      );
      rerender(
        React.createElement(
          AppProvider,
          null,
          React.createElement(Wrapper, { open: true, onClose }),
        ),
      );
      expect(screen.queryByRole('alert')).toBeNull();
    }, 15000);

    it('locks WritingAtelierTab comprehension QCM after first click and increments db.streak via mutateLangDb', async () => {
      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return React.createElement(LanguageAteliersView);
      };

      render(React.createElement(AppProvider, null, React.createElement(Harness)));
      await waitFor(() => expect(ctx?.ready).toBe(true));
      expect(ctx!.db.streak.current).toBe(0);

      fireEvent.click(screen.getByTestId('lang-tab-writing'));

      const compHeading = await screen.findByText(/compréhension du texte/i);
      const compSection = compHeading.parentElement!;
      const firstArticle = compSection.querySelector('article')!;
      const optionButtons = within(firstArticle).getAllByRole('button');
      expect(optionButtons.length).toBeGreaterThanOrEqual(2);

      // First click records choice and increments soft streak
      fireEvent.click(optionButtons[0]!);
      await waitFor(() => expect(ctx!.db.streak.current).toBe(1));
      const feedbackAfterFirst = firstArticle.textContent;

      // Second click on a different option must be ignored (locked)
      fireEvent.click(optionButtons[1]!);
      expect(firstArticle.textContent).toBe(feedbackAfterFirst);
    }, 15000);
  });

  // =========================================================================
  // 11. [HIGH — Rev1 Finding 1] Synchronous pending-settings journal & pre-ready replay
  // =========================================================================
  describe('11. Pending-settings journal & pre-ready mutation replay prevent reload races', () => {
    it('recovers uncommitted theme/pace settings from cap4e_pending_settings_v1 on loadDatabase and clears journal on commit or reset', async () => {
      const base = createEmptyDatabase(1000);
      base.settings.theme = 'light';
      base.settings.studyPace = 'standard';
      base.settings.updatedAt = 1000;
      await saveDatabase(base);
      await flushPendingSaves();
      expect(window.localStorage.getItem(PENDING_SETTINGS_KEY)).toBeNull();

      // Simulate an aborted IDB write on reload where only the synchronous journal survived
      window.localStorage.setItem(
        PENDING_SETTINGS_KEY,
        JSON.stringify({
          ...base.settings,
          theme: 'dark',
          studyPace: 'fast',
          updatedAt: 2000,
        }),
      );

      const recovered = await loadDatabase();
      expect(recovered.settings.theme).toBe('dark');
      expect(recovered.settings.studyPace).toBe('fast');
      expect(recovered.settings.updatedAt).toBe(2000);

      // Committing via saveDatabase clears the pending journal
      await saveDatabase(recovered);
      await flushPendingSaves();
      expect(window.localStorage.getItem(PENDING_SETTINGS_KEY)).toBeNull();

      // A stale journal (updatedAt <= storedSettings.updatedAt) must NOT overwrite newer IDB settings
      window.localStorage.setItem(
        PENDING_SETTINGS_KEY,
        JSON.stringify({
          ...base.settings,
          theme: 'light',
          updatedAt: 1500,
        }),
      );
      const afterStale = await loadDatabase();
      expect(afterStale.settings.theme).toBe('dark');
      expect(window.localStorage.getItem(PENDING_SETTINGS_KEY)).toBeNull();

      // resetMemoryFallback clears any leftover journal for test isolation
      window.localStorage.setItem(
        PENDING_SETTINGS_KEY,
        JSON.stringify({ ...base.settings, theme: 'light', updatedAt: 9999 }),
      );
      resetMemoryFallback();
      expect(window.localStorage.getItem(PENDING_SETTINGS_KEY)).toBeNull();
    });

    it('T5-GAP-1/CHAL2-GAP-1 (real unmocked IDB, hydration completes): pre-ready updateSettings({ theme: dark }) preserves parentPinHash, studyPace, hasNotebook, dailyReviewCap, speechRate, ai, and exams in memory and on disk', async () => {
      const pinHash = hashPin('4321');
      const persisted = createEmptyDatabase(5000);
      persisted.settings = {
        theme: 'light',
        hasNotebook: false,
        dailyReviewCap: 20,
        speechRate: 1.25,
        studyPace: 'fast',
        parentPinHash: pinHash,
        ai: {
          enabled: true,
          provider: 'ollama',
          endpoint: 'http://localhost:11434',
          model: 'llama3',
          apiKey: 'secret-key',
          updatedAt: 5000,
        },
        updatedAt: 5000,
      };
      persisted.exams['ex_keep'] = {
        id: 'ex_keep',
        subjectId: 'maths',
        title: 'DS Pythagore',
        examDate: '2026-12-20',
        chapterIds: ['m_pyth'],
        createdAt: 5000,
        updatedAt: 5000,
      };
      await saveDatabase(persisted);
      await flushPendingSaves();
      resetMemoryFallback();

      const releaseOpen = delayNextIdbOpenOnce();

      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return null;
      };

      const { unmount } = render(
        React.createElement(AppProvider, null, React.createElement(Harness)),
      );
      expect(ctx).not.toBeNull();
      expect(ctx!.ready).toBe(false);

      // User changes ONLY theme before real loadDatabase() resolves
      act(() => {
        ctx!.updateSettings({ theme: 'dark' });
      });
      expect(ctx!.db.settings.theme).toBe('dark');
      const rawJournal = window.localStorage.getItem(PENDING_SETTINGS_KEY);
      expect(rawJournal).not.toBeNull();
      const parsedJournal = JSON.parse(rawJournal!) as { mode?: string; patch?: Record<string, unknown> };
      expect(parsedJournal.mode).toBe('patch');
      expect(parsedJournal.patch).toEqual({ theme: 'dark' });

      // Release real indexedDB.open() and let hydration complete
      act(() => {
        releaseOpen();
      });
      await waitFor(() => expect(ctx?.ready).toBe(true));

      // In-memory state must have theme:'dark' AND all persisted settings intact
      expect(ctx!.db.settings.theme).toBe('dark');
      expect(ctx!.db.settings.parentPinHash).toBe(pinHash);
      expect(ctx!.db.settings.studyPace).toBe('fast');
      expect(ctx!.db.settings.hasNotebook).toBe(false);
      expect(ctx!.db.settings.dailyReviewCap).toBe(20);
      expect(ctx!.db.settings.speechRate).toBe(1.25);
      expect(ctx!.db.settings.ai.enabled).toBe(true);
      expect(ctx!.db.settings.ai.provider).toBe('ollama');
      expect(ctx!.db.settings.ai.apiKey).toBe('secret-key');
      expect(ctx!.db.exams['ex_keep']?.title).toBe('DS Pythagore');

      // Flush to disk IDB, unmount, wipe memory fallback, and reload purely from IDB
      await flushPendingSaves();
      unmount();
      resetMemoryFallback();
      const reloaded = await loadDatabase();
      expect(reloaded.settings.theme).toBe('dark');
      expect(reloaded.settings.parentPinHash).toBe(pinHash);
      expect(reloaded.settings.studyPace).toBe('fast');
      expect(reloaded.settings.hasNotebook).toBe(false);
      expect(reloaded.settings.dailyReviewCap).toBe(20);
      expect(reloaded.settings.speechRate).toBe(1.25);
      expect(reloaded.settings.ai.enabled).toBe(true);
      expect(reloaded.settings.ai.apiKey).toBe('secret-key');
      expect(reloaded.exams['ex_keep']?.title).toBe('DS Pythagore');
    }, 15000);

    it('T5-GAP-1/CHAL2-GAP-1 (real unmocked IDB, immediate pre-ready unmount+reload): patch journal merges consecutive pre-ready patches and preserves all persisted settings', async () => {
      const pinHash = hashPin('4321');
      const persisted = createEmptyDatabase(5000);
      persisted.settings = {
        theme: 'light',
        hasNotebook: false,
        dailyReviewCap: 20,
        speechRate: 1.25,
        studyPace: 'fast',
        parentPinHash: pinHash,
        ai: {
          enabled: true,
          provider: 'ollama',
          endpoint: 'http://localhost:11434',
          model: 'llama3',
          apiKey: 'secret-key',
          updatedAt: 5000,
        },
        updatedAt: 5000,
      };
      await saveDatabase(persisted);
      await flushPendingSaves();
      resetMemoryFallback();

      const releaseOpen = delayNextIdbOpenOnce();

      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return null;
      };

      const { unmount } = render(
        React.createElement(AppProvider, null, React.createElement(Harness)),
      );
      expect(ctx!.ready).toBe(false);

      // Two consecutive pre-ready updates, followed by immediate reload/unmount BEFORE hydration finishes
      act(() => {
        ctx!.updateSettings({ theme: 'dark' });
        ctx!.updateSettings({ dailyReviewCap: 18 });
      });
      unmount();
      releaseOpen();

      // Next boot reads IDB + reconciles patch journal cleanly
      const reloaded = await loadDatabase();
      expect(reloaded.settings.theme).toBe('dark');
      expect(reloaded.settings.dailyReviewCap).toBe(18);
      expect(reloaded.settings.parentPinHash).toBe(pinHash);
      expect(reloaded.settings.studyPace).toBe('fast');
      expect(reloaded.settings.hasNotebook).toBe(false);
      expect(reloaded.settings.speechRate).toBe(1.25);
      expect(reloaded.settings.ai.enabled).toBe(true);
      expect(reloaded.settings.ai.apiKey).toBe('secret-key');
    }, 15000);

    it('post-ready intentional Parent PIN removal (parentPinHash: undefined) persists cleanly across save/reload', async () => {
      const pinHash = hashPin('9876');
      const persisted = createEmptyDatabase(5000);
      persisted.settings.parentPinHash = pinHash;
      persisted.settings.studyPace = 'fast';
      await saveDatabase(persisted);
      await flushPendingSaves();
      resetMemoryFallback();

      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return null;
      };

      const { unmount } = render(
        React.createElement(AppProvider, null, React.createElement(Harness)),
      );
      await waitFor(() => expect(ctx?.ready).toBe(true));
      expect(ctx!.db.settings.parentPinHash).toBe(pinHash);

      act(() => {
        ctx!.updateSettings({ parentPinHash: undefined });
      });
      expect(ctx!.db.settings.parentPinHash).toBeUndefined();

      await flushPendingSaves();
      unmount();
      resetMemoryFallback();

      const reloaded = await loadDatabase();
      expect(reloaded.settings.parentPinHash).toBeUndefined();
      expect(reloaded.settings.studyPace).toBe('fast');
    }, 15000);

    it('CHAL2-GAP-2 (real unmocked IDB): pre-ready toggleNotebook() flips persisted hasNotebook: false -> true', async () => {
      const persisted = createEmptyDatabase(5000);
      persisted.settings.hasNotebook = false;
      persisted.settings.parentPinHash = hashPin('1111');
      await saveDatabase(persisted);
      await flushPendingSaves();
      resetMemoryFallback();

      const releaseOpen = delayNextIdbOpenOnce();

      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return null;
      };

      render(React.createElement(AppProvider, null, React.createElement(Harness)));
      expect(ctx!.ready).toBe(false);

      act(() => {
        ctx!.toggleNotebook();
      });

      act(() => {
        releaseOpen();
      });
      await waitFor(() => expect(ctx?.ready).toBe(true));
      expect(ctx!.db.settings.hasNotebook).toBe(true);
      expect(ctx!.db.settings.parentPinHash).toBe(hashPin('1111'));
    }, 15000);

    it('CHAL2-GAP-3 (real unmocked IDB): pre-ready importLegacyJson() merges onto hydrated DB without wiping persisted exams', async () => {
      const persisted = createEmptyDatabase(5000);
      persisted.exams['ex_keep'] = {
        id: 'ex_keep',
        subjectId: 'maths',
        title: 'DS Pythagore',
        examDate: '2026-12-20',
        chapterIds: ['m_pyth'],
        createdAt: 5000,
        updatedAt: 5000,
      };
      await saveDatabase(persisted);
      await flushPendingSaves();
      resetMemoryFallback();

      const releaseOpen = delayNextIdbOpenOnce();

      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return null;
      };

      render(React.createElement(AppProvider, null, React.createElement(Harness)));
      expect(ctx!.ready).toBe(false);

      act(() => {
        const res = ctx!.importLegacyJson(JSON.stringify({ schemaVersion: 6, progress: {} }));
        expect(res.ok).toBe(true);
      });

      act(() => {
        releaseOpen();
      });
      await waitFor(() => expect(ctx?.ready).toBe(true));
      expect(ctx!.db.exams['ex_keep']?.title).toBe('DS Pythagore');
    }, 15000);
  });

  // =========================================================================
  // 12. [HIGH — Chal1 NEW-GAP-1] sync.ts field validation & session-orchestrator examDate guard
  // =========================================================================
  describe('12. sync.ts rejects malformed empty objects & non-numeric streak, and buildDailySession survives bad exams', () => {
    it('preserves healthy local fsrs/notions/streak with zero NaN and builds daily session cleanly against hostile remote payload', () => {
      const healthyLocal = createEmptyDatabase(5000);
      healthyLocal.fsrs['m.4.pyth_hyp'] = {
        id: 'm.4.pyth_hyp',
        kind: 'notion',
        stability: 6,
        difficulty: 4,
        elapsedDays: 2,
        scheduledDays: 6,
        reps: 5,
        lapses: 1,
        state: 'review',
        dueDate: '2026-12-01',
        lastReviewDate: '2026-11-25',
        overconfidenceCount: 0,
        updatedAt: 5000,
      };
      healthyLocal.notions['m.4.pyth_hyp'] = {
        notionId: 'm.4.pyth_hyp',
        chapterId: 'm_pyth',
        subjectId: 'maths',
        seen: true,
        attempts: 8,
        correct: 7,
        currentTier: 3,
        masteryScore: 85,
        lastSeenDate: '2026-12-09',
        updatedAt: 5000,
      };
      healthyLocal.streak = {
        current: 5,
        best: 12,
        lastActiveDate: '2026-12-09',
        graceDaysUsedThisWeek: 0,
        updatedAt: 5000,
      };

      const hostileRaw = {
        version: 1,
        exportedAt: 9000,
        deviceId: 'dev_hostile_2',
        fsrs: { 'm.4.pyth_hyp': {} },
        notions: { 'm.4.pyth_hyp': {} },
        exams: { ex1: {} },
        streak: {
          current: 'evil',
          best: 'nope',
          lastActiveDate: '2026-12-10',
          updatedAt: 9000,
        },
      };

      const validated = validateSyncPayload(hostileRaw);
      expect(Object.keys(validated.fsrs)).toHaveLength(0);
      expect(Object.keys(validated.notions)).toHaveLength(0);
      expect(Object.keys(validated.exams)).toHaveLength(0);
      expect(validated.streak.current).toBe(0);
      expect(validated.streak.best).toBe(0);

      const code = encodeSyncCode(validated);
      const decoded = decodeSyncCode(code);
      const applied = applySyncPayloadToDb(healthyLocal, decoded);

      expect(applied.fsrs['m.4.pyth_hyp']?.reps).toBe(5);
      expect(Number.isFinite(applied.fsrs['m.4.pyth_hyp']?.lapses)).toBe(true);
      expect(applied.notions['m.4.pyth_hyp']?.attempts).toBe(8);
      expect(applied.notions['m.4.pyth_hyp']?.masteryScore).toBe(85);
      expect(applied.streak.best).toBeGreaterThanOrEqual(12);
      expect(Number.isFinite(applied.streak.current)).toBe(true);
      expect(Object.keys(applied.exams)).toHaveLength(0);

      // Direct unvalidated mergeSyncPayloads must also never inject NaN or empty {}
      const unvalidatedHostile = {
        ...dbToSyncPayload(createEmptyDatabase(9000)),
        fsrs: { 'm.4.pyth_hyp': {} } as unknown as ReturnType<typeof dbToSyncPayload>['fsrs'],
        notions: { 'm.4.pyth_hyp': {} } as unknown as ReturnType<typeof dbToSyncPayload>['notions'],
        exams: { ex1: {} } as unknown as ReturnType<typeof dbToSyncPayload>['exams'],
        streak: {
          current: 'evil',
          best: 'nope',
          lastActiveDate: '2026-12-10',
          updatedAt: 9000,
        } as unknown as ReturnType<typeof dbToSyncPayload>['streak'],
      };
      const mergedDirect = mergeSyncPayloads(dbToSyncPayload(healthyLocal), unvalidatedHostile);
      expect(mergedDirect.fsrs['m.4.pyth_hyp']?.reps).toBe(5);
      expect(mergedDirect.notions['m.4.pyth_hyp']?.masteryScore).toBe(85);
      expect(mergedDirect.streak.best).toBeGreaterThanOrEqual(12);
      expect(Object.keys(mergedDirect.exams)).toHaveLength(0);

      // buildDailySession must succeed even if a malformed exam without examDate exists in db.exams
      const corruptedExamDb = structuredClone(applied);
      corruptedExamDb.exams['bad_exam'] = {} as unknown as (typeof corruptedExamDb.exams)[string];
      const session = buildDailySession(corruptedExamDb, sharedIndex, { todayIso: '2026-12-10' });
      expect(session.cards.length).toBeGreaterThan(0);
    });
  });

  // =========================================================================
  // 13. [MEDIUM — Chal1 NEW-GAP-2] db.ts filters primitive rows & array meta
  // =========================================================================
  describe('13. db.ts filters primitive rows in sessions/calibrations/packs and rejects array meta rows', () => {
    it('strips array profile/streak and primitive store rows so saveDatabase never drops calibrations or packs', async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction(['meta', 'sessions', 'calibrations', 'packs'], 'readwrite');
          tx.objectStore('meta').put({ key: 'profile', value: ['array-not-object'] });
          tx.objectStore('meta').put({ key: 'streak', value: ['array-not-object'] });
          tx.objectStore('sessions').put({ key: 's_corrupt', value: 12345 });
          tx.objectStore('calibrations').put({ key: 'c_prim', value: 'bad' });
          tx.objectStore('packs').put({ key: 'p_prim', value: true });
          tx.oncomplete = () => {
            idb.close();
            resolve();
          };
          tx.onerror = () => {
            idb.close();
            reject(tx.error);
          };
        };
      });

      const loaded = await loadDatabase();
      expect(Object.hasOwn(loaded.profile, '0')).toBe(false);
      expect(Object.hasOwn(loaded.streak, '0')).toBe(false);
      expect(loaded.sessions).toHaveLength(0);
      expect(loaded.calibrations).toHaveLength(0);
      expect(loaded.packs).toHaveLength(0);

      // Append valid calibration + valid pack (and even a stray primitive session in memory)
      loaded.calibrations.push({
        id: 'cal_ok_1',
        timestamp: 2000,
        date: '2026-12-10',
        subjectId: 'maths',
        chapterId: 'm_pyth',
        notionId: 'm.4.pyth_hyp',
        confidence: 'sure',
        correct: true,
        isOverconfident: false,
        isLuckyGuess: false,
        updatedAt: 2000,
      });
      loaded.packs.push({
        id: 'pack_ok_1',
        name: 'Pack Test',
        importedAt: 2000,
        chapters: [],
        updatedAt: 2000,
      });
      (loaded.sessions as unknown[]).push(12345);

      await saveDatabase(loaded);
      await flushPendingSaves();
      resetMemoryFallback();

      const reloaded = await loadDatabase();
      expect(reloaded.calibrations).toHaveLength(1);
      expect(reloaded.calibrations[0]!.id).toBe('cal_ok_1');
      expect(reloaded.packs).toHaveLength(1);
      expect(reloaded.packs[0]!.id).toBe('pack_ok_1');
      expect(reloaded.sessions).toHaveLength(0);
    });
  });

  // =========================================================================
  // 14. [LOW-MEDIUM — Chal1 NEW-GAP-3] applyDstRemediationToDb & dbToSyncPayload null guards
  // =========================================================================
  describe('14. applyDstRemediationToDb and dbToSyncPayload survive undefined/null maps and settings', () => {
    it('initializes missing notions/fsrs in applyDstRemediationToDb and missing settings in dbToSyncPayload', () => {
      for (const badVal of [undefined, null] as const) {
        const badRemDb = createEmptyDatabase(1000) as unknown as Record<string, unknown>;
        badRemDb['notions'] = badVal;
        badRemDb['fsrs'] = badVal;

        const remediated = applyDstRemediationToDb(
          badRemDb as unknown as ReturnType<typeof createEmptyDatabase>,
          {
            outcomes: [
              {
                notionId: 'm.4.pyth_hyp',
                chapterId: 'm_pyth',
                subjectId: 'maths',
                earned: 0,
                maxPts: 2,
                status: 'bad',
                answered: true,
              },
            ],
            failedNotionIds: ['m.4.pyth_hyp'],
          },
          '2026-12-10',
          2000,
        );
        expect(remediated.notions['m.4.pyth_hyp']?.attempts).toBe(1);
        expect(remediated.fsrs['m.4.pyth_hyp']?.lapses).toBe(1);

        const badSyncDb = createEmptyDatabase(1000) as unknown as Record<string, unknown>;
        badSyncDb['settings'] = badVal;
        const payload = dbToSyncPayload(
          badSyncDb as unknown as ReturnType<typeof createEmptyDatabase>,
          3000,
        );
        expect(payload.settings.theme).toBe('light');
        expect(payload.settings.studyPace).toBe('standard');
        expect(payload.settings.ai.apiKey).toBe('');
      }
    });
  });

  // =========================================================================
  // 15. [LOW-MEDIUM — Chal1 NEW-GAP-4 & Caveat] resolveProgressiveHints subjectId guard + same-ms rubric lowering
  // =========================================================================
  describe('15. resolveProgressiveHints guards Object.prototype subjectId & same-ms rubric lowering wins LWW', () => {
    it('returns 2 non-empty fallback hints when subjectId is an Object.prototype property name', () => {
      for (const protoKey of ['toString', 'constructor', 'valueOf', '__proto__']) {
        const hints = resolveProgressiveHints(
          {
            tier: 3,
            type: 'num',
            notionId: 'm.4.pyth_hyp',
            answer: 4,
            subjectId: protoKey as unknown as CanonicalQuestion['subjectId'],
            gen: protoKey,
          },
          { ensureTwoLevels: true },
        );
        expect(hints).toHaveLength(2);
        expect(hints[0]!.length).toBeGreaterThan(8);
        expect(hints[1]!.length).toBeGreaterThan(8);
      }
    });

    it('increments updatedAt monotonically on same-millisecond rubric score lowering so sync LWW keeps the lowered score', async () => {
      const frozenNow = 1_700_000_000_000;
      vi.spyOn(Date, 'now').mockReturnValue(frozenNow);

      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return null;
      };

      render(React.createElement(AppProvider, null, React.createElement(Harness)));
      await waitFor(() => expect(ctx?.ready).toBe(true));

      act(() => {
        ctx!.recordControleBlanc({
          id: 'cb_same_ms',
          dstId: 'f_paragraphe_argumente_202611:dst0',
          chapterId: 'f_paragraphe_argumente_202611',
          subjectId: 'fr',
          title: 'DST Essai',
          date: '2026-12-10',
          score20: 14,
          earned: 14,
          total: 20,
        });
      });
      const olderSnapshot = dbToSyncPayload(ctx!.db, frozenNow);

      // Lower score in the exact same millisecond
      act(() => {
        ctx!.recordControleBlanc({
          id: 'cb_same_ms',
          dstId: 'f_paragraphe_argumente_202611:dst0',
          chapterId: 'f_paragraphe_argumente_202611',
          subjectId: 'fr',
          title: 'DST Essai',
          date: '2026-12-10',
          score20: 6,
          earned: 6,
          total: 20,
        });
      });
      const newerSnapshot = dbToSyncPayload(ctx!.db, frozenNow);

      expect(ctx!.db.controleBlancResults).toHaveLength(1);
      expect(ctx!.db.controleBlancResults[0]!.score20).toBe(6);
      expect(ctx!.db.controleBlancResults[0]!.updatedAt).toBe(frozenNow + 1);

      const merged = mergeSyncPayloads(olderSnapshot, newerSnapshot);
      expect(merged.controleBlancResults).toHaveLength(1);
      expect(merged.controleBlancResults![0]!.score20).toBe(6);
    }, 15000);
  });

  // =========================================================================
  // 16. [HIGH — Chal1 T5-GAP-2] Pack chapters array validation across sync, db & AppProvider
  // =========================================================================
  describe('16. T5-GAP-2: packs missing chapters array are rejected across sync/db and AppProvider mounts cleanly', () => {
    it('rejects malformed packs lacking chapters array in sync & IDB and mounts AppProvider without crashing', async () => {
      const hostileRaw = {
        version: 1,
        exportedAt: 999999,
        deviceId: 'dev_hostile_pack',
        packs: [
          { id: 'pack_no_chapters', name: 'Hostile Pack' },
          { id: 'pack_bad_chapters', name: 'Bad Pack', chapters: 'not-an-array' },
        ],
      };

      const validated = validateSyncPayload(hostileRaw);
      expect(validated.packs).toHaveLength(0);

      const code = encodeSyncCode(validated);
      const decoded = decodeSyncCode(code);
      const applied = applySyncPayloadToDb(createEmptyDatabase(1000), decoded);
      expect(applied.packs).toHaveLength(0);

      // Even if a hostile pack is passed directly to mergeSyncPayloads or raw IDB, it is rejected
      const directMerged = mergeSyncPayloads(dbToSyncPayload(createEmptyDatabase(1000)), {
        ...dbToSyncPayload(createEmptyDatabase(2000)),
        packs: [
          { id: 'pack_no_chapters', name: 'Hostile Pack' },
        ] as unknown as ReturnType<typeof dbToSyncPayload>['packs'],
      });
      expect(directMerged.packs).toHaveLength(0);

      // Inject malformed pack directly into raw IDB store
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction(['packs'], 'readwrite');
          tx.objectStore('packs').put({
            key: 'pack_no_chapters',
            value: { id: 'pack_no_chapters', name: 'Hostile Pack' },
          });
          tx.oncomplete = () => {
            idb.close();
            resolve();
          };
          tx.onerror = () => {
            idb.close();
            reject(tx.error);
          };
        };
      });
      resetMemoryFallback();

      type Ctx = ReturnType<typeof useApp>;
      let ctx: Ctx | null = null;
      const Harness: React.FC = () => {
        ctx = useApp();
        return null;
      };

      render(React.createElement(AppProvider, null, React.createElement(Harness)));
      await waitFor(() => expect(ctx?.ready).toBe(true));
      expect(ctx!.db.packs).toHaveLength(0);
    }, 15000);
  });

  // =========================================================================
  // 17. [MEDIUM — Chal1 T5-GAP-3] sync.ts settings/streak sanitization & fsrs.ts selectDueItems cap guard
  // =========================================================================
  describe('17. T5-GAP-3: sync.ts normalizes all settings fields, preserves local streak on non-numeric remote current, and survives null settings/profile', () => {
    it('normalizes hostile settings fields, preserves due FSRS reviews and healthy local streak.current, and handles null settings/profile in direct mergeSyncPayloads', () => {
      const healthyLocal = createEmptyDatabase(5000);
      healthyLocal.fsrs['m.4.pyth_hyp'] = {
        id: 'm.4.pyth_hyp',
        kind: 'notion',
        stability: 6,
        difficulty: 4,
        elapsedDays: 2,
        scheduledDays: 6,
        reps: 5,
        lapses: 1,
        state: 'review',
        dueDate: '2026-12-01',
        lastReviewDate: '2026-11-25',
        overconfidenceCount: 0,
        updatedAt: 5000,
      };
      healthyLocal.streak = {
        current: 5,
        best: 12,
        lastActiveDate: '2026-12-09',
        graceDaysUsedThisWeek: 0,
        updatedAt: 5000,
      };

      const hostileRaw = {
        version: 1,
        exportedAt: 999999,
        deviceId: 'dev_hostile_settings',
        settings: {
          theme: 'neon',
          studyPace: 'hyper',
          dailyReviewCap: 'evil',
          speechRate: -5,
          hasNotebook: 'yes',
          ai: { enabled: 'nope', provider: 'bad', apiKey: 'should-not-leak' },
          updatedAt: 999999,
        },
        streak: {
          current: 'evil',
          best: 'nope',
          lastActiveDate: '2026-12-10',
          updatedAt: 999999,
        },
      };

      const validated = validateSyncPayload(hostileRaw);
      expect(validated.settings.dailyReviewCap).toBe(12);
      expect(validated.settings.speechRate).toBe(1);
      expect(validated.settings.hasNotebook).toBe(true);
      expect(validated.settings.ai.apiKey).toBe('');

      const code = encodeSyncCode(validated);
      const decoded = decodeSyncCode(code);
      const applied = applySyncPayloadToDb(healthyLocal, decoded);

      expect(applied.settings.dailyReviewCap).toBe(12);
      expect(applied.settings.speechRate).toBe(1);
      expect(applied.settings.hasNotebook).toBe(true);
      expect(selectDueItems(applied.fsrs, '2026-12-10', applied.settings.dailyReviewCap)).toHaveLength(1);
      // Direct defense-in-depth in selectDueItems against non-finite cap
      expect(
        selectDueItems(applied.fsrs, '2026-12-10', 'evil' as unknown as number),
      ).toHaveLength(1);
      expect(applied.streak.current).toBe(5);
      expect(applied.streak.best).toBe(12);

      // Direct mergeSyncPayloads with null settings and null profile must NOT throw
      const localPayload = dbToSyncPayload(healthyLocal, 5000);
      const nullRemote = {
        ...dbToSyncPayload(createEmptyDatabase(9000), 9000),
        settings: null as unknown as ReturnType<typeof dbToSyncPayload>['settings'],
        profile: null as unknown as ReturnType<typeof dbToSyncPayload>['profile'],
      };
      const mergedNull = mergeSyncPayloads(localPayload, nullRemote);
      expect(mergedNull.settings.dailyReviewCap).toBe(12);
      expect(mergedNull.profile.displayName).toBe(healthyLocal.profile.displayName);
    });
  });

  // =========================================================================
  // 18. [MEDIUM — Chal1 T5-GAP-4] Empty {} IDB fsrs/notions/exams rejection & fsrs.ts safe date guard
  // =========================================================================
  describe('18. T5-GAP-4: empty {} IDB rows are rejected on hydration and reviewFsrsItem never throws RangeError', () => {
    it('rejects {} rows in IDB fsrs/notions/exams and survives direct reviewFsrsItem({}) without RangeError', async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction(['fsrs', 'notions', 'exams'], 'readwrite');
          tx.objectStore('fsrs').put({ key: 'm.4.pyth_hyp', value: {} });
          tx.objectStore('notions').put({ key: 'm.4.pyth_hyp', value: {} });
          tx.objectStore('exams').put({ key: 'ex_empty', value: {} });
          tx.oncomplete = () => {
            idb.close();
            resolve();
          };
          tx.onerror = () => {
            idb.close();
            reject(tx.error);
          };
        };
      });
      resetMemoryFallback();

      const loaded = await loadDatabase();
      expect(Object.keys(loaded.fsrs)).toHaveLength(0);
      expect(Object.keys(loaded.notions)).toHaveLength(0);
      expect(Object.keys(loaded.exams)).toHaveLength(0);

      const remediated = applyDstRemediationToDb(
        loaded,
        {
          outcomes: [
            {
              notionId: 'm.4.pyth_hyp',
              chapterId: 'm_pyth',
              subjectId: 'maths',
              earned: 0,
              maxPts: 2,
              status: 'bad',
              answered: true,
            },
          ],
          failedNotionIds: ['m.4.pyth_hyp'],
        },
        '2026-12-10',
        2000,
      );
      expect(Number.isFinite(remediated.fsrs['m.4.pyth_hyp']?.stability)).toBe(true);
      expect(remediated.fsrs['m.4.pyth_hyp']?.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(remediated.fsrs['m.4.pyth_hyp']?.lapses).toBe(1);

      // Direct defense-in-depth: malformed {} passed directly to reviewFsrsItem never throws RangeError
      const directResult = reviewFsrsItem(
        {} as unknown as FsrsCardState,
        'm.4.pyth_hyp',
        'notion',
        { correct: false, confidence: 'hesitant' },
        '2026-12-10',
        2000,
      );
      expect(Number.isFinite(directResult.nextState.stability)).toBe(true);
      expect(Number.isFinite(directResult.nextState.difficulty)).toBe(true);
      expect(directResult.nextState.scheduledDays).toBeGreaterThanOrEqual(1);
      expect(directResult.nextState.dueDate).toBe('2026-12-11');
      expect(directResult.nextState.lapses).toBe(1);
    });
  });
});
