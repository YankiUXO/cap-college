import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { createContentIndex } from '../../src/core/content-index';
import { normalizeQuestion, prepareQuestion, questionPoints } from '../../src/core/grading';
import type { SubjectId } from '../../src/core/types';
import {
  applyCardOutcomeToNotion,
  getInitialPhase,
  requiresConfidenceCalibration,
} from '../../src/engines/card-flow';
import { generateCanonicalQuestion, listGenerators } from '../../src/engines/generators';
import {
  PARENT_SUBJECT_ORDER,
  computeParentDigest,
  renderParentPrintableHtml,
} from '../../src/engines/parent-analytics';
import {
  cleanHintText,
  extractFirstCompleteSentence,
  getGeneratorProgressiveHints,
  hintLeaksAnswer,
  resolveProgressiveHints,
} from '../../src/engines/progressive-hints';
import {
  buildDailySession,
  buildGuidedFallbackCardsForCard,
  buildRound2Session,
  isBridge5eChapter,
} from '../../src/engines/session-orchestrator';
import * as dbStorage from '../../src/storage/db';
import {
  DB_VERSION,
  createEmptyDatabase,
  dbToSyncPayload,
  flushPendingSaves,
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
import { AppProvider, useApp } from '../../src/ui/state/AppContext';
import { HomeView } from '../../src/ui/home/HomeView';
import { ParentView } from '../../src/ui/parent/ParentView';
import { ProgressView } from '../../src/ui/progress/ProgressView';
import { SessionPlayer } from '../../src/ui/session/SessionPlayer';
import { SettingsView } from '../../src/ui/settings/SettingsView';
import meta4e from '../../src/data/grades/4e/meta.json';

const DAILY_SCORE20_REGEX = /(?:\/\s*20\b|\bsur\s*20\b)/i;
const sharedIndex = createContentIndex();

function hasBalancedDelimiters(text: string): boolean {
  let parenDepth = 0;
  let guillemetDepth = 0;
  for (const ch of text) {
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') {
      parenDepth -= 1;
      if (parenDepth < 0) return false;
    } else if (ch === '«') guillemetDepth += 1;
    else if (ch === '»') {
      guillemetDepth -= 1;
      if (guillemetDepth < 0) return false;
    }
  }
  return parenDepth === 0 && guillemetDepth === 0;
}

describe('M5 — Vague 3: Parcours Bon Élève / Défi, Progressive Hints, Effort Unification & Final Lock (F27–F30)', () => {
  beforeEach(async () => {
    await flushPendingSaves();
    resetMemoryFallback();
    window.location.hash = '#/';
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(async () => {
    cleanup();
    await flushPendingSaves();
    vi.restoreAllMocks();
  });

  // =========================================================================
  // F27 — Study Pace, Persistence, Sync, Positioning Test & Tier 3–4 Acceleration
  // =========================================================================
  describe('F27 — Parcours Bon Élève / Défi: studyPace, Positioning Test & Fast Tier 3–4 Progression', () => {
    it('persists studyPace in IndexedDB (DB_VERSION=1) and round-trips cleanly through CAP4E1: sync & merge', async () => {
      expect(DB_VERSION).toBe(1);
      const dbA = createEmptyDatabase(1000);
      expect(dbA.settings.studyPace).toBe('standard');

      dbA.settings.studyPace = 'fast';
      dbA.settings.updatedAt = 2000;
      await saveDatabase(dbA);
      resetMemoryFallback();

      const reloaded = await loadDatabase();
      expect(reloaded.settings.studyPace).toBe('fast');

      // Encode -> decode -> merge onto fresh device B
      const code = encodeSyncCode(dbToSyncPayload(reloaded, 3000));
      const decoded = decodeSyncCode(code);
      expect(decoded.settings.studyPace).toBe('fast');

      const dbB = createEmptyDatabase(1500);
      expect(dbB.settings.studyPace).toBe('standard');
      const mergedDb = applySyncPayloadToDb(dbB, decoded);
      expect(mergedDb.settings.studyPace).toBe('fast');

      // Tie-break determinism on equal updatedAt
      const p1 = dbToSyncPayload(createEmptyDatabase(5000), 5000);
      const p2 = dbToSyncPayload(createEmptyDatabase(5000), 5000);
      p1.settings.studyPace = 'standard';
      p2.settings.studyPace = 'fast';
      expect(mergeSyncPayloads(p1, p2).settings.studyPace).toBe('fast');
      expect(mergeSyncPayloads(p2, p1).settings.studyPace).toBe('fast');
    });

    it('starts unseen notions directly in autonomy positioning test in fast pace, accelerates to Tier 3–4 on win, and falls back to guided on failure', () => {
      // Standard vs fast initial phase on unseen notion
      expect(getInitialPhase(undefined, 'standard')).toBe('amorce');
      expect(getInitialPhase(undefined, 'fast')).toBe('autonomy');

      // Confidence calibration hard invariant preserved
      expect(requiresConfidenceCalibration('autonomy')).toBe(true);
      expect(requiresConfidenceCalibration('amorce')).toBe(false);

      // Positioning win in fast pace -> jumps directly to mastery >= 60 and Tier 3; next win reaches Tier 4!
      const afterWin1 = applyCardOutcomeToNotion(
        undefined,
        {
          notionId: 'm.4.pyth_hyp',
          chapterId: 'm_pyth',
          subjectId: 'maths',
          phase: 'autonomy',
          correct: true,
          pace: 'fast',
        },
        '2026-12-10',
        2000,
      );
      expect(afterWin1.seen).toBe(true);
      expect(afterWin1.masteryScore).toBeGreaterThanOrEqual(60);
      expect(afterWin1.currentTier).toBe(3);

      const afterWin2 = applyCardOutcomeToNotion(
        afterWin1,
        {
          notionId: 'm.4.pyth_hyp',
          chapterId: 'm_pyth',
          subjectId: 'maths',
          phase: 'autonomy',
          correct: true,
          pace: 'fast',
        },
        '2026-12-10',
        3000,
      );
      expect(afterWin2.currentTier).toBe(4);
      expect(afterWin2.masteryScore).toBeGreaterThanOrEqual(82);

      // Positioning failure on unseen notion -> drops back to guided phase (`amorce`)
      const afterFail = applyCardOutcomeToNotion(
        undefined,
        {
          notionId: 'm.4.pyth_rec',
          chapterId: 'm_pyth',
          subjectId: 'maths',
          phase: 'autonomy',
          correct: false,
          pace: 'fast',
        },
        '2026-12-10',
        4000,
      );
      expect(afterFail.masteryScore).toBeLessThan(45);
      expect(getInitialPhase(afterFail, 'fast')).toBe('amorce');
    });

    it('builds fast-pace sessions starting in autonomy with zero cold flashcards, Tier 3–4 follow-ups, and guided fallback cards on failure', () => {
      const db = createEmptyDatabase(1000);
      db.settings.studyPace = 'fast';

      const fastScoped = buildDailySession(db, sharedIndex, {
        todayIso: '2026-12-10',
        scopeChapterId: 'm_pyth',
        hasNotebook: false,
        studyPace: 'fast',
        seed: 'fast-m_pyth',
      });
      expect(fastScoped.cards.length).toBeGreaterThanOrEqual(2);
      expect(fastScoped.cards[0]?.phase).toBe('autonomy');
      expect(fastScoped.cards[0]?.isPositioningTest).toBe(true);
      // Hard invariant: ZERO flashcard_recall on unseen notions even in fast mode
      expect(fastScoped.cards.some((c) => c.phase === 'flashcard_recall')).toBe(false);
      // Fast follow-up reaches Tier 3+
      expect(fastScoped.cards.some((c) => (c.question?.tier ?? 1) >= 3)).toBe(true);

      // Inline guided fallback builder produces worked_example (+ fading)
      const fallbackCards = buildGuidedFallbackCardsForCard(
        fastScoped.cards[0]!,
        sharedIndex,
        new Set(fastScoped.cards.map((c) => c.id)),
      );
      expect(fallbackCards.length).toBeGreaterThanOrEqual(1);
      expect(fallbackCards[0]?.phase).toBe('worked_example');

      // Standard pace on the same unseen chapter still starts in guided amorce
      const stdScoped = buildDailySession(db, sharedIndex, {
        todayIso: '2026-12-10',
        scopeChapterId: 'm_pyth',
        hasNotebook: false,
        studyPace: 'standard',
        seed: 'std-m_pyth',
      });
      expect(stdScoped.cards[0]?.phase).toBe('amorce');

      // Round 2 in fast pace serves Tier 3+ questions
      const r2Fast = buildRound2Session(db, sharedIndex, fastScoped.cards, {
        todayIso: '2026-12-10',
        studyPace: 'fast',
        seed: 'r2-fast',
      });
      expect(r2Fast.cards.length).toBeGreaterThanOrEqual(4);
      expect(r2Fast.cards.some((c) => (c.question?.tier ?? 1) >= 3)).toBe(true);
    });

    it('renders interactive settings-rhythm-select and home-rhythm-toggle with persistence and ZERO /20 in HomeView', async () => {
      await saveDatabase(createEmptyDatabase(1000));
      resetMemoryFallback();

      const Harness: React.FC = () => {
        const { ready } = useApp();
        if (!ready) return React.createElement('div', null, 'loading');
        return React.createElement(
          'div',
          null,
          React.createElement(SettingsView),
          React.createElement(HomeView),
        );
      };

      const { container } = render(React.createElement(AppProvider, null, React.createElement(Harness)));
      await waitFor(() => expect(screen.getByTestId('settings-rhythm-select')).toBeTruthy());

      const select = screen.getByTestId('settings-rhythm-select') as HTMLSelectElement;
      const homeToggle = screen.getByTestId('home-rhythm-toggle');

      expect(select.value).toBe('standard');
      expect(homeToggle.getAttribute('aria-pressed')).toBe('false');

      // Switch to fast via SettingsView
      fireEvent.change(select, { target: { value: 'fast' } });
      await waitFor(() => expect(homeToggle.getAttribute('aria-pressed')).toBe('true'));
      expect(homeToggle.textContent).toMatch(/rapide|d[ée]fi/i);

      // Toggle back to standard via HomeView interactive pill
      fireEvent.click(homeToggle);
      await waitFor(() => expect(homeToggle.getAttribute('aria-pressed')).toBe('false'));
      expect(select.value).toBe('standard');

      // Toggle back to fast via HomeView interactive pill
      fireEvent.click(homeToggle);
      await waitFor(() => expect(homeToggle.getAttribute('aria-pressed')).toBe('true'));

      // HomeView itself has ZERO /20
      expect(container.textContent).not.toMatch(DAILY_SCORE20_REGEX);
    }, 15000);
  });

  // =========================================================================
  // F28 — Mode Défi Transversal & 2-Level Progressive Hints
  // =========================================================================
  describe('F28 — Mode Défi Transversal & 2-Level Progressive Hints', () => {
    it('forwards hints and singular hint alias through normalizeQuestion, prepareQuestion, and Tier 3–4 procedural generators', () => {
      const n1 = normalizeQuestion({
        type: 'num',
        prompt: 'Calcule x',
        answer: 5,
        explanation: 'Explication',
        hints: ['  Indice 1 méthode  ', 'Indice 2 formule'],
        tier: 3,
      });
      expect(n1.hints).toEqual(['Indice 1 méthode', 'Indice 2 formule']);

      const p1 = prepareQuestion({
        type: 'qcm',
        prompt: 'Choix ?',
        opts: ['A', 'B'],
        answer: 0,
        explanation: 'Explication',
        hint: 'Indice unique',
        tier: 3,
      });
      expect(p1.hints).toEqual(['Indice unique']);

      // Procedural generator at Tier 3 produces 2 distinct hints
      const pythCh = sharedIndex.getChapter('m_pyth');
      const genQ = generateCanonicalQuestion('pyth_hyp', pythCh, 3, 'seed-hint-3');
      expect(genQ).not.toBeNull();
      expect(genQ!.hints?.length).toBe(2);
      expect(genQ!.hints![0]).not.toBe(genQ!.hints![1]);

      // Resolver guarantees 2 non-leaking hints even for bare Tier 3 question
      const resolved = resolveProgressiveHints(
        {
          type: 'num',
          answer: 42,
          tier: 3,
          subjectId: 'maths',
          notionId: 'm.4.pyth_hyp',
        },
        { chapter: pythCh, ensureTwoLevels: true },
      );
      expect(resolved).toHaveLength(2);
      expect(resolved[0]!.length).toBeGreaterThanOrEqual(8);
      expect(resolved[1]!.length).toBeGreaterThanOrEqual(8);
      expect(resolved[0]).not.toBe(resolved[1]);
    });

    it('builds transversal Mode Défi session across >=3 subjects with Tier 3–4 cards and 2-level hints', () => {
      const db = createEmptyDatabase(1000);
      const defiSession = buildDailySession(db, sharedIndex, {
        todayIso: '2026-12-10',
        mode: 'challenge',
        studyPace: 'fast',
        seed: 'defi-transversal-1',
      });

      expect(defiSession.mode).toBe('challenge');
      expect(defiSession.cards.length).toBeGreaterThanOrEqual(6);
      expect(defiSession.subjectsIncluded.length).toBeGreaterThanOrEqual(4);

      for (const card of defiSession.cards) {
        expect(card.phase).toBe('autonomy');
        expect(card.isChallenge).toBe(true);
        expect(card.question).toBeDefined();
        expect(card.question!.tier).toBeGreaterThanOrEqual(3);
        expect(card.question!.hints?.length).toBe(2);
        expect(card.question!.hints![0]).not.toBe(card.question!.hints![1]);
      }
    });

    it('launches Mode Défi from HomeView, displays card-defi-badge + 2-level hints, resets hints on card change, and keeps ZERO /20', async () => {
      await saveDatabase(createEmptyDatabase(1000));
      resetMemoryFallback();

      let ctxRef: ReturnType<typeof useApp> | null = null;
      const Harness: React.FC = () => {
        ctxRef = useApp();
        if (!ctxRef.ready) return React.createElement('div', null, 'loading');
        return ctxRef.route === '#/session'
          ? React.createElement(SessionPlayer)
          : React.createElement(HomeView);
      };

      const { container } = render(React.createElement(AppProvider, null, React.createElement(Harness)));
      await waitFor(() => expect(screen.getByTestId('home-challenge-btn')).toBeTruthy());

      fireEvent.click(screen.getByTestId('home-challenge-btn'));
      await waitFor(() => expect(screen.getByTestId('session-player')).toBeTruthy());

      // Badge visible
      expect(screen.getByTestId('card-defi-badge')).toBeTruthy();

      // Click 1 -> Indice 1/2 revealed
      const hintBtn = screen.getByTestId('card-hint-btn') as HTMLButtonElement;
      expect(hintBtn.disabled).toBe(false);
      fireEvent.click(hintBtn);

      const hintBox = screen.getByTestId('card-hint-box');
      const level1Text = hintBox.textContent ?? '';
      expect(level1Text.length).toBeGreaterThanOrEqual(8);
      expect(level1Text).toContain('Indice 1/2');

      // Click 2 -> Indice 2/2 revealed & button disabled
      expect(hintBtn.disabled).toBe(false);
      fireEvent.click(hintBtn);

      const level2Text = hintBox.textContent ?? '';
      expect(level2Text).not.toBe(level1Text);
      expect(level2Text).toContain('Indice 2/2');
      expect(hintBtn.disabled).toBe(true);

      // Advance to card 2 -> hints cleanly reset (hint box hidden, button enabled again)
      act(() => {
        ctxRef!.advanceSessionCard();
      });
      await waitFor(() => expect(screen.queryByTestId('card-hint-box')).toBeNull());
      const nextHintBtn = screen.getByTestId('card-hint-btn') as HTMLButtonElement;
      expect(nextHintBtn.disabled).toBe(false);

      // ZERO /20 in SessionPlayer
      expect(container.textContent).not.toMatch(DAILY_SCORE20_REGEX);
    }, 15000);
  });

  // =========================================================================
  // F29 — Effort Unification, ProgressView Summaries & Parent 8-Subject Breakdown
  // =========================================================================
  describe('F29 — Effort Unification (Streak, ProgressView ZERO /20, ParentView 8-Subject Breakdown & HTML)', () => {
    it('feeds db.streak from both recordControleBlanc and mutateLangDb (net ok+ko increase & countActivity)', async () => {
      // 1. Contrôle blanc updates streak
      await saveDatabase(createEmptyDatabase(1000));
      resetMemoryFallback();
      let ctxA: ReturnType<typeof useApp> | null = null;
      const ProbeA: React.FC = () => {
        ctxA = useApp();
        return React.createElement('div', { 'data-testid': 'streak-a' }, String(ctxA.db.streak.current));
      };
      render(React.createElement(AppProvider, null, React.createElement(ProbeA)));
      await waitFor(() => expect(ctxA?.ready).toBe(true));
      expect(ctxA!.db.streak.current).toBe(0);

      act(() => {
        ctxA!.recordControleBlanc({
          dstId: 'p_int:dst3',
          chapterId: 'p_int',
          subjectId: 'phys',
          title: 'Contrôle Intensité',
          date: '2026-12-10',
          score20: 16.5,
          earned: 16.5,
          total: 20,
        });
      });
      await waitFor(() => expect(screen.getByTestId('streak-a').textContent).toBe('1'));
      cleanup();
      await flushPendingSaves();

      // 2. Language Ateliers mutateLangDb updates streak on ok+ko increase
      await saveDatabase(createEmptyDatabase(2000));
      resetMemoryFallback();
      let ctxB: ReturnType<typeof useApp> | null = null;
      const ProbeB: React.FC = () => {
        ctxB = useApp();
        return React.createElement('div', { 'data-testid': 'streak-b' }, String(ctxB.db.streak.current));
      };
      render(React.createElement(AppProvider, null, React.createElement(ProbeB)));
      await waitFor(() => expect(ctxB?.ready).toBe(true));
      expect(ctxB!.db.streak.current).toBe(0);

      act(() => {
        ctxB!.mutateLangDb((draft) => {
          draft.langSRS.grammar['en_pres'] = { ok: 1, ko: 0, score: 100 };
        });
      });
      await waitFor(() => expect(screen.getByTestId('streak-b').textContent).toBe('1'));
      cleanup();
      await flushPendingSaves();

      // 3. Language Ateliers mutateLangDb updates streak with explicit countActivity: true (e.g. Audio)
      await saveDatabase(createEmptyDatabase(3000));
      resetMemoryFallback();
      let ctxC: ReturnType<typeof useApp> | null = null;
      const ProbeC: React.FC = () => {
        ctxC = useApp();
        return React.createElement('div', { 'data-testid': 'streak-c' }, String(ctxC.db.streak.current));
      };
      render(React.createElement(AppProvider, null, React.createElement(ProbeC)));
      await waitFor(() => expect(ctxC?.ready).toBe(true));
      act(() => {
        ctxC!.mutateLangDb(() => {}, { countActivity: true });
      });
      await waitFor(() => expect(screen.getByTestId('streak-c').textContent).toBe('1'));
      await flushPendingSaves();
    }, 15000);

    it('renders ProgressView DST & Lang summaries with STRICT ZERO /20, and ParentView 8-subject breakdown + HTML export', async () => {
      const db = createEmptyDatabase(1000);
      db.streak = {
        current: 3,
        best: 4,
        lastActiveDate: '2026-12-10',
        graceDaysUsedThisWeek: 0,
        graceWeekStart: '2026-12-07',
        updatedAt: 2000,
      };
      db.controleBlancResults.push(
        {
          id: 'cb_1',
          dstId: 'p_int:dst3',
          chapterId: 'p_int',
          subjectId: 'phys',
          title: 'Contrôle Intensité',
          date: '2026-12-10',
          score20: 15.5,
          earned: 15.5,
          total: 20,
          updatedAt: 2000,
        },
        {
          id: 'cb_2',
          dstId: 'a_kill_rumours_202611:dst0',
          chapterId: 'a_kill_rumours_202611',
          subjectId: 'en',
          title: 'Kill the rumours',
          date: '2026-12-10',
          score20: 17.0,
          earned: 17.0,
          total: 20,
          updatedAt: 2100,
        },
      );
      db.langSRS.enIrr['be'] = {
        box: 4,
        nextReview: '2026-12-20',
        ok: 5,
        ko: 0,
        lastReview: '2026-12-10',
      };
      db.langSRS.vocab.es['casa'] = {
        box: 3,
        nextReview: '2026-12-18',
        ok: 2,
        ko: 1,
        lastReview: '2026-12-10',
      };
      db.langSRS.grammar['en_past'] = { ok: 4, ko: 1, score: 80 };
      db.langStats.conj.fr['etre|imparfait'] = { ok: 3, ko: 0 };

      // 1. Analytics digest verification
      const digest = computeParentDigest(db, sharedIndex, '2026-12-10');
      expect(digest.activeDays7).toBeGreaterThanOrEqual(1);
      expect(digest.subjectBreakdown).toHaveLength(8);
      expect(digest.subjectBreakdown.map((s) => s.subjectId)).toEqual([...PARENT_SUBJECT_ORDER]);
      const physSub = digest.subjectBreakdown.find((s) => s.subjectId === 'phys');
      expect(physSub?.bestDstScore20).toBe(15.5);
      expect(physSub?.controleBlancCount).toBe(1);
      expect(digest.languageSummary.totalExercises).toBe(16);
      expect(digest.languageSummary.enIrrMastered).toBe(1);

      // Printable HTML includes 8-subject breakdown, Ateliers/DST summary, and /20
      const html = renderParentPrintableHtml(digest, 'Camille');
      expect(html).toContain('Mathématiques');
      expect(html).toContain('Physique-Chimie');
      expect(html).toContain('Technologie');
      expect(html).toContain('15.5 / 20');
      expect(html).toContain('Ateliers Langues');
      expect(html).not.toMatch(/https?:\/\//i);

      // Uncalibrated printable HTML still suppresses /20 completely!
      const emptyDigest = computeParentDigest(createEmptyDatabase(1000), sharedIndex, '2026-12-10');
      const uncalHtml = renderParentPrintableHtml(emptyDigest, 'Camille');
      expect(uncalHtml).not.toMatch(DAILY_SCORE20_REGEX);

      // 2. Render ProgressView & ParentView via real AppProvider
      await saveDatabase(db);
      resetMemoryFallback();

      const Harness: React.FC = () => {
        const { ready } = useApp();
        if (!ready) return React.createElement('div', null, 'loading');
        return React.createElement(
          'div',
          null,
          React.createElement(ProgressView),
          React.createElement(ParentView),
        );
      };

      render(React.createElement(AppProvider, null, React.createElement(Harness)));
      await waitFor(() => expect(screen.getByTestId('progress-dst-summary')).toBeTruthy());

      // ProgressView assertions: populated summaries + STRICT ZERO /20
      const progressView = screen.getByTestId('progress-view');
      expect(screen.getByTestId('progress-dst-summary').textContent).toContain('2 sujets réalisés');
      expect(screen.getByTestId('progress-lang-summary').textContent).toContain('16 exercices');
      expect(progressView.textContent).not.toMatch(DAILY_SCORE20_REGEX);

      // ParentView assertions: all 8 subject cards + Ateliers/DST summary
      expect(screen.getByTestId('parent-subject-breakdown')).toBeTruthy();
      for (const sid of PARENT_SUBJECT_ORDER) {
        expect(screen.getByTestId(`parent-subject-card-${sid}`)).toBeTruthy();
      }
      expect(screen.getByTestId('parent-subject-card-phys').textContent).toContain('15.5 / 20');
      expect(screen.getByTestId('parent-subject-card-en').textContent).toContain('17.0 / 20');
      const summaryText = screen.getByTestId('parent-ateliers-dst-summary').textContent ?? '';
      expect(summaryText).toMatch(/contr[ôo]le/i);
      expect(summaryText).toMatch(/atelier.*langue/i);
    }, 15000);
  });

  // =========================================================================
  // F30 — Final Curriculum Lock, Metadata Sync & README
  // =========================================================================
  describe('F30 — Final Curriculum Lock (98 DSTs, 20 pts, 56/56 4e chapters, Audio, Hints, meta.json, README)', () => {
    it('enforces exact 98-DST lock across all 8 subjects, >=10 Q each, 20 pts scale, 56/56 pure-4e coverage, EN/ES audio, and strict quality on all 196 Tier 3–4 static hints', () => {
      const chapters = sharedIndex.getChapters({ level: '4e' });
      const allDsts = chapters.flatMap((c) => c.dsts);

      // 1. Exact total & per-subject DST counts
      const expectedBySub: Record<SubjectId, number> = {
        maths: 26,
        phys: 12,
        svt: 10,
        tech: 6,
        fr: 12,
        hg: 14,
        en: 10,
        es: 8,
      };
      expect(allDsts).toHaveLength(98);

      for (const [sid, expected] of Object.entries(expectedBySub) as [SubjectId, number][]) {
        const subDsts = allDsts.filter((d) => d.subjectId === sid);
        expect(subDsts.length, `subject ${sid}`).toBe(expected);
      }

      // 2. Zero DST < 10 questions & 98/98 sum to 20 pts
      for (const dst of allDsts) {
        expect(dst.questions.length, `${dst.id} question count`).toBeGreaterThanOrEqual(10);
        const totalPts = dst.questions.reduce((acc, q) => acc + questionPoints(q), 0);
        expect(totalPts, `${dst.id} total points`).toBeCloseTo(20, 5);
      }

      // 3. 100% of all 59 pure-4e chapters covered (direct chapterId OR notion overlap with a DST)
      const pure4eChapters = chapters.filter((c) => !isBridge5eChapter(c));
      expect(pure4eChapters).toHaveLength(59);
      const coveredNotionIds = new Set(
        allDsts.flatMap((d) => d.questions.map((q) => q.notionId)),
      );
      for (const ch of pure4eChapters) {
        const directDst = allDsts.some((d) => d.chapterId === ch.id);
        const notionOverlap = ch.notions.some((nid) => coveredNotionIds.has(nid));
        expect(
          directDst || notionOverlap,
          `Pure-4e chapter ${ch.id} must be covered by at least one DST`,
        ).toBe(true);
      }

      // 4. Audio coverage: 10/10 EN DSTs have en-GB audio; 8/8 ES DSTs have es-ES audio
      const enDsts = allDsts.filter((d) => d.subjectId === 'en');
      expect(enDsts).toHaveLength(10);
      for (const dst of enDsts) {
        expect(
          dst.questions.some((q) => q.audio?.lang === 'en' && q.audio.locale === 'en-GB'),
          `EN DST ${dst.id} must have en-GB audio`,
        ).toBe(true);
      }

      const esDsts = allDsts.filter((d) => d.subjectId === 'es');
      expect(esDsts).toHaveLength(8);
      for (const dst of esDsts) {
        expect(
          dst.questions.some((q) => q.audio?.lang === 'es' && q.audio.locale === 'es-ES'),
          `ES DST ${dst.id} must have es-ES audio`,
        ).toBe(true);
      }

      // 5. All 196 Tier 3–4 static questions carry genuine, complete, non-leaking 2-level progressive hints
      const staticT34 = chapters.flatMap((c) => c.questions.filter((q) => q.tier >= 3));
      expect(staticT34.length).toBe(196);
      const CORRUPTED_FORMULA_RE =
        /\b1012\b|\(10a\)b|10a[+−-]b|\bmmax\b|\bmréactifs\b|\bmproduits\b|\bLfinale\b|\bLinitiale\b/;
      const BOILERPLATE_PREFIX_RE =
        /^(?:Piste méthode\s*:|Étape clé\s*:|Repère du cours\s*:|Point de vigilance\s*:)/;
      const HTML_TAG_RE = /<\/?[a-z][^>]*>/i;

      for (const q of staticT34) {
        expect(Array.isArray(q.hints) && q.hints.length === 2, `${q.id} hints count`).toBe(true);
        const [h0, h1] = q.hints!;
        expect(h0!.trim().length, `${q.id} h0 min len`).toBeGreaterThanOrEqual(12);
        expect(h1!.trim().length, `${q.id} h1 min len`).toBeGreaterThanOrEqual(12);
        expect(h0!.length, `${q.id} h0 max len`).toBeLessThanOrEqual(170);
        expect(h1!.length, `${q.id} h1 max len`).toBeLessThanOrEqual(170);
        expect(h0, `${q.id} distinct hints`).not.toBe(h1);

        for (const [idx, h] of [h0!, h1!].entries()) {
          const tag = `${q.id}[${idx}]`;
          expect(h.endsWith('…') || h.endsWith('...'), `${tag} trailing ellipsis: ${h}`).toBe(false);
          expect(hasBalancedDelimiters(h), `${tag} unbalanced delimiters: ${h}`).toBe(true);
          expect(/:\s*\d+\.$/.test(h) || /\(ex\.\s*$/i.test(h), `${tag} stub: ${h}`).toBe(false);
          expect(HTML_TAG_RE.test(h), `${tag} raw HTML: ${h}`).toBe(false);
          expect(/\b(?:undefined|NaN)\b|[⟦⟧]/.test(h), `${tag} bad token: ${h}`).toBe(false);
          expect(CORRUPTED_FORMULA_RE.test(h), `${tag} corrupted formula: ${h}`).toBe(false);
          expect(BOILERPLATE_PREFIX_RE.test(h), `${tag} boilerplate prefix: ${h}`).toBe(false);
          expect(hintLeaksAnswer(q, h), `${tag} leaks answer (${String(q.answer)}): ${h}`).toBe(
            false,
          );
        }
      }

      // 6. meta.json matches final curriculum totals
      const staticCount = chapters.reduce((s, c) => s + c.questions.length, 0);
      const dstQCount = allDsts.reduce((s, d) => s + d.questions.length, 0);
      expect(meta4e.counts.dsts).toBe(98);
      expect(meta4e.counts.staticQuestions).toBe(staticCount);
      expect(meta4e.counts.dstQuestions).toBe(dstQCount);
      expect(meta4e.counts.totalQuestions).toBe(staticCount + dstQCount);

      // 7. README.md reflects 98 Contrôles Blancs & Vague 2/3 upgrades
      const readme = fs.readFileSync(path.resolve(process.cwd(), 'README.md'), 'utf8');
      expect(readme).toContain('98');
      expect(readme).not.toContain('47 DST/IE');
      expect(readme).not.toContain('33 DST/IE');
      expect(readme).toMatch(/Mode Défi/i);
      expect(readme).toMatch(/indices progressifs/i);
    });
  });

  // =========================================================================
  // M5 Hardening Regressions — 69 Generators, Progressive Hints, Analytics & Sync
  // =========================================================================
  describe('M5 Hardening Regressions — Generators (69/69), Progressive Hints, Corrupted Analytics & Sync Guards', () => {
    it('maps all 69/69 registered generators with clean hints, covers vocab/frval, preserves Unicode sup/sub, avoids list stubs, and detects leaks across all 8 question types', () => {
      const allGens = listGenerators();
      expect(allGens).toHaveLength(69);

      for (const g of allGens) {
        const pair = getGeneratorProgressiveHints(g);
        expect(pair, `generator ${g} must have 2 progressive hints`).toBeDefined();
        const [h0, h1] = pair!;
        expect(h0.trim().length, `${g}[0]`).toBeGreaterThanOrEqual(12);
        expect(h1.trim().length, `${g}[1]`).toBeGreaterThanOrEqual(12);
        expect(h0, `${g} distinct`).not.toBe(h1);
        for (const h of [h0, h1]) {
          expect(hasBalancedDelimiters(h), `${g} balanced: ${h}`).toBe(true);
          expect(h.endsWith('…'), `${g} no ellipsis: ${h}`).toBe(false);
          expect(h, `${g} no typo Distigue`).not.toContain('Distigue');
        }
      }

      // vocab generator produces 2 hints at Tier 3
      const enVocab = generateCanonicalQuestion(
        'vocab:en.School',
        sharedIndex.getChapter('a_pres'),
        3,
        'v-en',
      );
      expect(enVocab?.hints?.length).toBe(2);
      const esVocab = generateCanonicalQuestion(
        'vocab:es.Escuela',
        sharedIndex.getChapter('e_ser'),
        3,
        'v-es',
      );
      expect(esVocab?.hints?.length).toBe(2);

      // frval hints never leak generated frval answers
      const frCh = sharedIndex.getChapter('f_conj');
      for (let i = 0; i < 20; i += 1) {
        const q = generateCanonicalQuestion('frval', frCh, 3, `frval-seed-${i}`);
        if (q && q.hints) {
          for (const h of q.hints) {
            expect(hintLeaksAnswer(q, h), `frval seed ${i} leaked: ${h}`).toBe(false);
          }
        }
      }

      // cleanHintText preserves Unicode superscripts and subscripts cleanly
      expect(cleanHintText('9,46 × 10<sup>12</sup> km et (10<sup>a</sup>)<sup>b</sup>')).toBe(
        '9,46 × 10¹² km et (10ᵃ)ᵇ',
      );
      expect(cleanHintText('I<sub>1</sub> + I<sub>2</sub> et m<sub>réactifs</sub> = m<sub>produits</sub>')).toBe(
        'I₁ + I₂ et m_réactifs = m_produits',
      );

      // resolveProgressiveHints on synthetic method with HTML sup/sub and numbered list avoids `: 1.` stubs
      const resolved = resolveProgressiveHints(
        {
          type: 'num',
          answer: 999,
          tier: 3,
          subjectId: 'phys',
          notionId: 'p.4.test',
        },
        {
          method: {
            id: 'test:m0',
            chapterId: 'p_sig',
            subjectId: 'phys',
            notionId: 'p.4.test',
            ifAsked: 'Convertir une distance avec 10<sup>12</sup> km et m<sub>réactifs</sub>',
            method:
              'Nommer les 3 pôles: 1. Europe. 2. Afrique. Appliquer (10<sup>a</sup>)<sup>b</sup> sans erreur.',
            trap: '',
          },
          ensureTwoLevels: true,
        },
      );
      expect(resolved).toHaveLength(2);
      expect(resolved[0]).toContain('10¹²');
      expect(resolved[0]).toContain('m_réactifs');
      expect(resolved[1]).not.toMatch(/:\s*\d+\.$/);
      expect(hasBalancedDelimiters(resolved[0]!)).toBe(true);
      expect(hasBalancedDelimiters(resolved[1]!)).toBe(true);

      // Does NOT blindly fall back to methods[0] when notionId doesn't match in a multi-method chapter
      const multiMethodChapter = sharedIndex.getChapter('m4_grandeurs')!;
      const noBlindFallback = resolveProgressiveHints(
        {
          type: 'num',
          answer: 12.5,
          tier: 3,
          subjectId: 'maths',
          notionId: 'm.4.unmatched_notion',
        },
        { chapter: multiMethodChapter, ensureTwoLevels: true },
      );
      expect(noBlindFallback).toHaveLength(2);
      expect(noBlindFallback[0]).not.toContain('Piste méthode :');

      // Direct hintLeaksAnswer unit checks across all 8 graded question types
      expect(
        hintLeaksAnswer(
          { type: 'qcm', opts: ['Pythagore', 'Thalès'], answer: 0 },
          'Utilise le théorème de Pythagore.',
        ),
      ).toBe(true);
      expect(
        hintLeaksAnswer(
          { type: 'qcm', opts: ['Pythagore', 'Thalès'], answer: 0 },
          'Compare le carré de l’hypoténuse à la somme des carrés des deux autres côtés.',
        ),
      ).toBe(false);

      // Short French stopword ("de") does not false-positive in normal prose, but flags explicit quote/arrow
      expect(
        hintLeaksAnswer(
          { type: 'text', answer: ['de'] },
          'Choisis la préposition de comparaison devant un nombre.',
        ),
      ).toBe(false);
      expect(
        hintLeaksAnswer(
          { type: 'text', answer: ['de'] },
          'Devant un nombre on utilise « de » après más.',
        ),
      ).toBe(true);
      // Short non-stopword ("por") is detected on word boundary
      expect(
        hintLeaksAnswer(
          { type: 'text', answer: 'por' },
          'Pour exprimer la cause, utilise por.',
        ),
      ).toBe(true);

      expect(hintLeaksAnswer({ type: 'num', answer: 42 }, 'Le résultat attendu vaut 42 cm.')).toBe(
        true,
      );
      expect(hintLeaksAnswer({ type: 'num', answer: 42 }, 'Divise par 2 puis vérifie l’unité.')).toBe(
        false,
      );

      expect(
        hintLeaksAnswer(
          { type: 'multi', opts: ['Moteur', 'Batterie', 'Lampe'], answer: [0, 2] },
          'Pense à la lampe dans ce circuit.',
        ),
      ).toBe(true);
      expect(
        hintLeaksAnswer(
          { type: 'multi', opts: ['Moteur', 'Batterie', 'Lampe'], answer: [0, 2] },
          'Identifie les convertisseurs d’énergie.',
        ),
      ).toBe(false);

      expect(
        hintLeaksAnswer(
          {
            type: 'match',
            items: [
              ['Capteur', 'Acquérir'],
              ['Moteur', 'Convertir'],
            ],
            answer: ['Acquérir', 'Convertir'],
          },
          'Un capteur sert à acquérir une grandeur physique.',
        ),
      ).toBe(true);
      expect(
        hintLeaksAnswer(
          {
            type: 'match',
            items: [
              ['Capteur', 'Acquérir'],
              ['Moteur', 'Convertir'],
            ],
            answer: ['Acquérir', 'Convertir'],
          },
          'Associe chaque composant à sa fonction technique dans la chaîne.',
        ),
      ).toBe(false);

      expect(
        hintLeaksAnswer(
          {
            type: 'order',
            items: ['Bouche', 'Œsophage', 'Estomac', 'Intestin'],
            answer: [0, 1, 2, 3],
          },
          'Le trajet commence par la bouche puis descend vers l’estomac.',
        ),
      ).toBe(true);
      expect(
        hintLeaksAnswer(
          {
            type: 'order',
            items: ['Bouche', 'Œsophage', 'Estomac', 'Intestin'],
            answer: [0, 1, 2, 3],
          },
          'Suis le trajet mécanique et chimique du tube digestif de haut en bas.',
        ),
      ).toBe(false);

      expect(
        hintLeaksAnswer({ type: 'tf', answer: 1 }, 'Cette affirmation est fausse car la masse est invariable.'),
      ).toBe(true);
      expect(
        hintLeaksAnswer({ type: 'tf', answer: 1 }, 'Compare la définition de la masse et du poids.'),
      ).toBe(false);

      expect(
        hintLeaksAnswer(
          {
            type: 'cloze',
            answer: null,
            gaps: { '1': { answer: ['since'] }, '2': { answer: ['for'] } },
          },
          'Ici le point de départ impose since.',
        ),
      ).toBe(true);
      expect(
        hintLeaksAnswer(
          {
            type: 'cloze',
            answer: null,
            gaps: { '1': { answer: ['since'] }, '2': { answer: ['for'] } },
          },
          'Distingue un point de départ précis d’une durée totale.',
        ),
      ).toBe(false);
    });

    it('hardens parent-analytics against corrupted/undefined dates, same-day ISO timestamps, out-of-range score20, NaN langSRS, unknown subjectId, and XSS payloads', () => {
      const db = createEmptyDatabase(1000);
      // Same-day YYYY-MM-DD + full ISO timestamp + undefined date + invalid date
      db.sessions = [
        {
          id: 's1',
          date: '2026-12-10',
          startedAt: 1000,
          completedAt: 1500,
          round: 1,
          hasNotebook: false,
          methodsSolidified: [],
          updatedAt: 1000,
          cards: [
            {
              cardId: 'c1',
              phase: 'autonomy',
              subjectId: 'maths',
              chapterId: 'm_pyth',
              notionId: 'm.4.pyth_hyp',
              correct: true,
              durationSec: Number.NaN,
            },
          ],
        },
        {
          id: 's2',
          date: '2026-12-10T15:30:00.000Z',
          startedAt: 2000,
          completedAt: 2500,
          round: 1,
          hasNotebook: false,
          methodsSolidified: [],
          updatedAt: 2000,
          cards: [
            {
              cardId: 'c2',
              phase: 'autonomy',
              subjectId: 'maths',
              chapterId: 'm_pyth',
              notionId: 'm.4.pyth_hyp',
              correct: true,
              durationSec: 60,
            },
          ],
        },
        {
          id: 's3',
          date: undefined as unknown as string,
          startedAt: 3000,
          completedAt: 3500,
          round: 1,
          hasNotebook: false,
          methodsSolidified: [],
          updatedAt: 3000,
          cards: [
            {
              cardId: 'c3',
              phase: 'autonomy',
              subjectId: 'maths',
              chapterId: 'm_pyth',
              notionId: 'm.4.pyth_hyp',
              correct: true,
              durationSec: 60,
            },
          ],
        },
      ];

      // Corrupted ControleBlancResults: undefined date with tied updatedAt, out-of-range scores, NaN/Infinity, XSS title
      db.controleBlancResults = [
        {
          id: 'cb1',
          dstId: 'm_pyth:dst0',
          chapterId: 'm_pyth',
          subjectId: 'maths',
          title: '<script>alert(1)</script> DST 1',
          date: undefined as unknown as string,
          score20: 99,
          earned: 99,
          total: 20,
          updatedAt: 5000,
        },
        {
          id: 'cb2',
          dstId: 'p_int:dst3',
          chapterId: 'p_int',
          subjectId: 'phys',
          title: '<img src=x onerror=alert(1)> DST 2',
          date: '2026-12-10T18:00:00Z',
          score20: -5,
          earned: -5,
          total: 20,
          updatedAt: 5000,
        },
        {
          id: 'cb3',
          dstId: 'p_int:dst4',
          chapterId: 'p_int',
          subjectId: 'phys',
          title: 'NaN score',
          date: 'not-a-date-at-all',
          score20: Number.NaN,
          earned: 0,
          total: 20,
          updatedAt: 5000,
        },
        {
          id: 'cb4',
          dstId: 'p_int:dst5',
          chapterId: 'p_int',
          subjectId: 'phys',
          title: 'Inf score',
          date: '2026-12-10',
          score20: Number.POSITIVE_INFINITY,
          earned: 0,
          total: 20,
          updatedAt: 5000,
        },
      ];

      // NaN/undefined in langSRS and langStats
      db.langSRS.enIrr['be'] = {
        box: Number.NaN,
        nextReview: 'not-a-date-at-all',
        ok: Number.NaN,
        ko: undefined as unknown as number,
        lastReview: 'not-a-date-at-all',
      };
      db.langSRS.grammar['r1'] = { ok: 3, ko: Number.NaN, score: 100 };
      db.langStats.conj.fr['etre|present'] = {
        ok: Number.NaN,
        ko: 2,
        lastKo: '2026-12-10T09:15:00Z',
      };

      // Unknown subjectId + XSS in notion/calibration
      db.notions['latin.1'] = {
        notionId: 'latin.1',
        chapterId: '<svg/onload=alert(1)>',
        subjectId: 'latin' as unknown as SubjectId,
        seen: true,
        attempts: 3,
        correct: 1,
        currentTier: 1,
        masteryScore: 20,
        lastSeenDate: '2026-12-10',
        updatedAt: 1000,
      };

      const digest = computeParentDigest(db, sharedIndex, '2026-12-10');
      expect(digest.activeDays7).toBe(1);
      expect(digest.activeDays7).toBeLessThanOrEqual(7);
      expect(Number.isFinite(digest.languageSummary.totalExercises)).toBe(true);
      expect(digest.languageSummary.totalExercises).toBe(5);
      for (const cb of digest.recentControleBlancs) {
        expect(cb.score20).toBeGreaterThanOrEqual(0);
        expect(cb.score20).toBeLessThanOrEqual(20);
      }

      const html = renderParentPrintableHtml(digest, '<script>alert("xss")</script>');
      expect(html).toContain('&lt;script&gt;');
      expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(html).toContain('&lt;svg/onload=alert(1)&gt;');
      expect(html).not.toContain('<script');
      expect(html).not.toContain('<img');
      expect(html).not.toContain('<svg');
      const parsedDoc = new DOMParser().parseFromString(html, 'text/html');
      expect(parsedDoc.querySelectorAll('script, img, svg')).toHaveLength(0);
      expect(html).not.toContain('undefined');
      expect(html).not.toContain('NaN');
      expect(html).not.toContain('99.0 / 20');
      expect(html).not.toContain('-5.0 / 20');

      // Invalid date string ('not-a-date-at-all') must NOT be counted as 2026-01-01 when todayIso is 2026-01-03!
      const badDateDb = createEmptyDatabase(1000);
      badDateDb.streak = {
        current: 1,
        best: 1,
        lastActiveDate: 'not-a-date-at-all',
        graceDaysUsedThisWeek: 0,
        graceWeekStart: '2026-01-01',
        updatedAt: 1000,
      };
      badDateDb.langSRS.enIrr['go'] = {
        box: 1,
        nextReview: 'not-a-date-at-all',
        ok: 1,
        ko: 0,
        lastReview: 'not-a-date-at-all',
      };
      const badDateDigest = computeParentDigest(badDateDb, sharedIndex, '2026-01-03');
      expect(badDateDigest.activeDays7).toBe(0);
      expect(renderParentPrintableHtml(badDateDigest, 'Élève')).not.toMatch(DAILY_SCORE20_REGEX);
    });

    it('guards sync.ts against non-numeric settings.updatedAt in both validateSyncPayload and direct mergeSyncPayloads', () => {
      const localDb = createEmptyDatabase(1000);
      localDb.settings.studyPace = 'standard';
      localDb.settings.theme = 'dark';
      localDb.settings.updatedAt = 2000;

      for (const badTs of ['not-a-number', Number.NaN, null, -5]) {
        const rawRemote = {
          version: 1,
          exportedAt: 'invalid',
          deviceId: 'remote-dev',
          profile: { firstName: 'Alex', grade: '4e', updatedAt: badTs },
          settings: {
            studyPace: 'fast',
            theme: 'light',
            updatedAt: badTs,
          },
          streak: { current: 0, best: 0, graceDaysUsedThisWeek: 0, updatedAt: badTs },
        };
        const validated = validateSyncPayload(rawRemote);
        expect(validated.settings.updatedAt).toBe(0);
        expect(validated.profile.updatedAt).toBe(0);
        expect(validated.streak.updatedAt).toBe(0);

        const applied = applySyncPayloadToDb(localDb, validated);
        expect(applied.settings.studyPace).toBe('standard');
        expect(applied.settings.theme).toBe('dark');
        expect(applied.settings.updatedAt).toBe(2000);
      }

      // Direct unvalidated mergeSyncPayloads call with corrupted non-numeric updatedAt
      const localPayload = dbToSyncPayload(localDb, 2000);
      const corruptedRemote = dbToSyncPayload(createEmptyDatabase(1000), 1000);
      corruptedRemote.settings.studyPace = 'fast';
      corruptedRemote.settings.theme = 'light';
      corruptedRemote.settings.updatedAt = 'not-a-number' as unknown as number;

      const merged = mergeSyncPayloads(localPayload, corruptedRemote);
      expect(merged.settings.studyPace).toBe('standard');
      expect(merged.settings.theme).toBe('dark');
      expect(merged.settings.updatedAt).toBe(2000);

      // Direct mergeSyncPayloads & applySyncPayloadToDb with invalid remote settings.theme & newer updatedAt
      const badThemes: unknown[] = [
        'neon',
        'auto',
        '',
        null,
        undefined,
        123,
        '__proto__',
        {},
        ['dark'],
      ];
      for (const badTheme of badThemes) {
        const remoteBadTheme = dbToSyncPayload(createEmptyDatabase(5000), 5000);
        remoteBadTheme.settings.updatedAt = 5000;
        remoteBadTheme.settings.studyPace = 'fast';
        (remoteBadTheme.settings as unknown as Record<string, unknown>).theme = badTheme;

        const mergedBad = mergeSyncPayloads(localPayload, remoteBadTheme);
        expect(mergedBad.settings.theme, `badTheme=${String(badTheme)}`).toBe('dark');
        expect(mergedBad.settings.studyPace).toBe('fast');

        const appliedBad = applySyncPayloadToDb(localDb, remoteBadTheme);
        expect(appliedBad.settings.theme, `apply badTheme=${String(badTheme)}`).toBe('dark');
      }

      // Valid remote theme ('system') with newer updatedAt still wins
      const remoteValidTheme = dbToSyncPayload(createEmptyDatabase(6000), 6000);
      remoteValidTheme.settings.updatedAt = 6000;
      remoteValidTheme.settings.theme = 'system';
      expect(mergeSyncPayloads(localPayload, remoteValidTheme).settings.theme).toBe('system');
    });

    it('keeps tech_chaine Tier 3 & Tier 4 hints leak-free with zero fallback drops or ellipsis across 100 seeds, and drops boilerplate method prefixes', () => {
      const techCh = sharedIndex.getChapter('t_chaine');
      expect(techCh).toBeTruthy();

      const bankPair = getGeneratorProgressiveHints('tech_chaine');
      expect(bankPair).toBeDefined();

      for (const tier of [3, 4] as const) {
        for (let i = 0; i < 50; i += 1) {
          const q = generateCanonicalQuestion('tech_chaine', techCh, tier, `tc-t${tier}-${i}`);
          expect(q, `tech_chaine T${tier} seed ${i}`).not.toBeNull();
          expect(q!.hints).toHaveLength(2);
          for (const h of q!.hints!) {
            expect(hintLeaksAnswer(q!, h), `T${tier} seed ${i} leaked: ${h}`).toBe(false);
            expect(h.endsWith('…') || h.endsWith('...'), `T${tier} seed ${i} ellipsis: ${h}`).toBe(
              false,
            );
          }

          const resolved = resolveProgressiveHints(q!, {
            chapter: techCh,
            ensureTwoLevels: true,
          });
          expect(resolved).toEqual(q!.hints);
          for (const rh of resolved) {
            expect(rh).not.toMatch(/^(?:Piste méthode|Attention au piège|Étape clé)\s*:/);
            expect(rh.endsWith('…')).toBe(false);
          }
        }
      }

      // Method-fallback hints never emit redundant prefixes (SessionPlayer already renders "Indice X/Y :")
      const fallback = resolveProgressiveHints(
        {
          type: 'num',
          answer: 777,
          tier: 3,
          subjectId: 'maths',
          notionId: 'm.4.custom_probe',
        },
        {
          method: {
            id: 'probe:m0',
            chapterId: 'm_pyth',
            subjectId: 'maths',
            notionId: 'm.4.custom_probe',
            ifAsked: 'Calculer une longueur manquante dans un triangle rectangle',
            method: 'Identifie d’abord le côté opposé à l’angle droit avant d’appliquer la formule.',
            trap: 'Ne confonds pas l’hypoténuse avec un côté de l’angle droit.',
          },
          ensureTwoLevels: true,
        },
      );
      expect(fallback).toHaveLength(2);
      for (const h of fallback) {
        expect(h).not.toMatch(/^(?:Piste méthode|Attention au piège|Étape clé)\s*:/);
      }
    });

    it('handles db.notions=undefined with an active exam and missing chapterId without throwing or leaking "undefined" in parent-analytics', () => {
      // 1. db.notions === undefined with an active exam must not throw
      const noNotionsDb = createEmptyDatabase(1000);
      noNotionsDb.exams['ex_rel'] = {
        id: 'ex_rel',
        subjectId: 'maths',
        title: 'DS Nombres relatifs',
        examDate: '2026-12-15',
        chapterIds: ['m_rel'],
        archived: false,
        createdAt: 1000,
        updatedAt: 1000,
      };
      (noNotionsDb as unknown as { notions: unknown }).notions = undefined;

      const digestNoNotions = computeParentDigest(noNotionsDb, sharedIndex, '2026-12-10');
      expect(digestNoNotions.examReadiness).toHaveLength(1);
      expect(digestNoNotions.examReadiness[0]?.readinessPct).toBe(0);
      const htmlNoNotions = renderParentPrintableHtml(digestNoNotions, 'Élève');
      expect(htmlNoNotions).not.toContain('undefined');

      // 2. Unknown notion & overconfident calibration with chapterId = undefined must not leak "undefined"
      const missingChDb = createEmptyDatabase(1000);
      missingChDb.notions['bad_n2'] = {
        notionId: 'bad_n2',
        chapterId: undefined as unknown as string,
        subjectId: 'toString' as unknown as SubjectId,
        seen: true,
        attempts: 2,
        correct: 0,
        currentTier: 1,
        masteryScore: 5,
        lastSeenDate: '2026-12-10',
        updatedAt: 1000,
      };
      missingChDb.calibrations.push({
        id: 'cal_missing_ch',
        date: '2026-12-10',
        timestamp: 1000,
        subjectId: 'maths',
        chapterId: undefined as unknown as string,
        notionId: '',
        confidence: 'sure',
        correct: false,
        isOverconfident: true,
        isLuckyGuess: false,
        updatedAt: 1000,
      });

      const digestMissingCh = computeParentDigest(missingChDb, sharedIndex, '2026-12-10');
      for (const hp of digestMissingCh.humanHelpPoints) {
        expect(hp.title).not.toContain('undefined');
      }
      for (const oc of digestMissingCh.overconfidenceAlerts) {
        expect(oc.label).not.toContain('undefined');
        expect(oc.label).toBe('Notion');
      }
      const htmlMissingCh = renderParentPrintableHtml(digestMissingCh, 'Élève');
      expect(htmlMissingCh).not.toContain('undefined');
    });

    it('splits French accented sentence endings cleanly and emits zero ellipsis truncations or double-colons across all 262 curriculum methods in Case B (ifAsked="")', () => {
      expect(
        extractFirstCompleteSentence(
          'Appliquer Pythagore avant de passer à la racine carrée. Ex. : hypoténuse DF = 13 cm.',
        ),
      ).toBe('Appliquer Pythagore avant de passer à la racine carrée.');

      expect(
        extractFirstCompleteSentence(
          'Passer aux racines: n < √a < n + 1. Ex. : comme 8² = 64 < 70 < 81 = 9², on encadre 8 < √70 < 9.',
        ),
      ).toBe('Passer aux racines: n < √a < n + 1.');

      let checkedMethods = 0;
      for (const ch of sharedIndex.getChapters()) {
        for (const method of ch.synth.methods) {
          checkedMethods += 1;
          const resolved = resolveProgressiveHints(
            {
              type: 'num',
              answer: 999999,
              tier: 3,
              subjectId: ch.subjectId,
              notionId: method.notionId || ch.defaultNotion,
            },
            {
              chapter: ch,
              method: { ...method, ifAsked: '' },
              ensureTwoLevels: true,
            },
          );
          expect(resolved, `${method.id} hint count`).toHaveLength(2);
          for (const h of resolved) {
            expect(h.endsWith('…') || h.endsWith('...'), `${method.id} truncated: ${h}`).toBe(
              false,
            );
            expect(h, `${method.id} double-colon: ${h}`).not.toMatch(
              /^(?:Piste méthode|Attention au piège|Étape clé)\s*:/,
            );
          }
        }
      }
      expect(checkedMethods).toBeGreaterThanOrEqual(271);
    });

    it('renders ProgressView and runs buildDailySession cleanly with db.notions=undefined and ZERO /20', async () => {
      const noNotionsDb = createEmptyDatabase(1000);
      noNotionsDb.exams['ex_rel_undef'] = {
        id: 'ex_rel_undef',
        subjectId: 'maths',
        title: 'DS Relatifs',
        examDate: '2026-12-15',
        chapterIds: ['m_rel'],
        archived: false,
        createdAt: 1000,
        updatedAt: 1000,
      };
      noNotionsDb.controleBlancResults.push({
        id: 'cb_undef_1',
        dstId: 'm_rel:dst0',
        chapterId: 'm_rel',
        subjectId: 'maths',
        title: 'DST Relatifs',
        date: '2026-12-10',
        score20: 18.5,
        earned: 18.5,
        total: 20,
        updatedAt: 1000,
      });
      (noNotionsDb as unknown as { notions: unknown }).notions = undefined;

      const daily = buildDailySession(noNotionsDb, sharedIndex, {
        todayIso: '2026-12-10',
        studyPace: 'fast',
      });
      expect(daily.cards.length).toBeGreaterThanOrEqual(8);

      const round2 = buildRound2Session(noNotionsDb, sharedIndex, daily.cards, {
        todayIso: '2026-12-10',
        studyPace: 'fast',
      });
      expect(round2.cards.length).toBeGreaterThanOrEqual(4);

      vi.spyOn(dbStorage, 'loadDatabase').mockResolvedValueOnce(noNotionsDb);

      const Harness: React.FC = () => {
        const { ready } = useApp();
        if (!ready) return React.createElement('div', null, 'loading');
        return React.createElement(ProgressView);
      };

      render(React.createElement(AppProvider, null, React.createElement(Harness)));
      await waitFor(() => expect(screen.getByTestId('progress-view')).toBeTruthy());

      const progressView = screen.getByTestId('progress-view');
      expect(screen.getByTestId('progress-dst-summary').textContent).toContain('1 sujet réalisé');
      expect(screen.getByTestId('progress-exam-readiness').textContent).toContain('DS Relatifs');
      expect(progressView.textContent).not.toMatch(DAILY_SCORE20_REGEX);
    });
  });
});
