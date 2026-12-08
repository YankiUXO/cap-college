import { describe, expect, it } from 'vitest';
import { createContentIndex } from '../../src/core/content-index';
import { createEmptyDatabase } from '../../src/storage/db';
import { reviewFsrsItem, selectDueItems } from '../../src/engines/fsrs';
import {
  getInitialPhase,
  requiresConfidenceCalibration,
  canSkipToDirectTest,
} from '../../src/engines/card-flow';
import {
  buildDailySession,
  buildRound2Session,
  updateSoftStreak,
} from '../../src/engines/session-orchestrator';
import { searchHomeworkBlockers } from '../../src/engines/blocker-triage';
import { computeParentDigest, renderParentPrintableHtml } from '../../src/engines/parent-analytics';

describe('M3 — Invisible Pedagogical Engines (FSRS, Card Flow, Orchestrator, Blocker, Parent 30s)', () => {
  const index = createContentIndex();

  it('couples FSRS with confidence calibration (overconfidence alert, lucky guess guard, daily cap)', () => {
    const oc = reviewFsrsItem(null, 'm_pyth:m0', 'method', { correct: false, confidence: 'sure' }, '2026-12-06');
    expect(oc.isOverconfident).toBe(true);
    expect(oc.nextState.overconfidenceCount).toBe(1);
    expect(oc.nextState.scheduledDays).toBe(1);

    const lucky = reviewFsrsItem(null, 'm_pyth:m1', 'method', { correct: true, confidence: 'guess' }, '2026-12-06');
    expect(lucky.isLuckyGuess).toBe(true);
    expect(lucky.nextState.state).toBe('learning');
    expect(lucky.nextState.stability).toBeLessThanOrEqual(1.5);

    const solid = reviewFsrsItem(null, 'm_pyth:m2', 'method', { correct: true, confidence: 'sure' }, '2026-12-06');
    expect(solid.nextState.state).toBe('review');
    expect(solid.nextState.scheduledDays).toBeGreaterThanOrEqual(2);

    // Daily review cap prevents backlog mountains
    const manyDue: Record<string, typeof oc.nextState> = {};
    for (let i = 0; i < 30; i += 1) {
      manyDue[`item_${i}`] = { ...oc.nextState, id: `item_${i}`, dueDate: '2026-12-01' };
    }
    const capped = selectDueItems(manyDue, '2026-12-06', 10);
    expect(capped).toHaveLength(10);
  });

  it('enforces card-flow calibration & skip-to-test invariants', () => {
    expect(getInitialPhase(undefined)).toBe('amorce');
    expect(requiresConfidenceCalibration('autonomy')).toBe(true);
    expect(requiresConfidenceCalibration('flashcard_recall')).toBe(true);
    expect(requiresConfidenceCalibration('amorce')).toBe(false);
    expect(requiresConfidenceCalibration('worked_example')).toBe(false);
    expect(requiresConfidenceCalibration('fading')).toBe(false);
    expect(requiresConfidenceCalibration('paper_pencil')).toBe(false);
    expect(canSkipToDirectTest('amorce')).toBe(true);
    expect(canSkipToDirectTest('autonomy')).toBe(false);
  });

  it('builds interleaved 8-10 card daily sessions honoring exam chapterIds, notebook toggle, zero cold flashcards, and Round 2 without duplicates', () => {
    const db = createEmptyDatabase(1000);
    db.exams['ex_phys'] = {
      id: 'ex_phys',
      subjectId: 'phys',
      title: 'DS Électricité',
      examDate: '2026-12-09',
      chapterIds: ['p_tens'],
      createdAt: 1000,
      updatedAt: 1000,
    };

    const sessWithNotebook = buildDailySession(db, index, {
      todayIso: '2026-12-06',
      hasNotebook: true,
      seed: 'test-session-1',
    });
    expect(sessWithNotebook.cards.length).toBeGreaterThanOrEqual(8);
    expect(sessWithNotebook.cards.length).toBeLessThanOrEqual(10);
    expect(sessWithNotebook.subjectsIncluded.length).toBeGreaterThanOrEqual(2);
    expect(sessWithNotebook.cards[0]?.chapterId).toBe('p_tens');
    expect(sessWithNotebook.cards.some((c) => c.phase === 'paper_pencil')).toBe(true);
    // Hard invariant: ZERO flashcard_recall on unseen notions
    expect(sessWithNotebook.cards.some((c) => c.phase === 'flashcard_recall')).toBe(false);

    const sessNoNotebook = buildDailySession(db, index, {
      todayIso: '2026-12-06',
      hasNotebook: false,
      seed: 'test-session-1',
    });
    expect(sessNoNotebook.cards.some((c) => c.phase === 'paper_pencil')).toBe(false);

    const round2 = buildRound2Session(db, index, sessWithNotebook.cards, {
      todayIso: '2026-12-06',
      hasNotebook: false,
    });
    expect(round2.cards.length).toBeGreaterThanOrEqual(4);
    expect(round2.cards.length).toBeLessThanOrEqual(5);
    const r1Ids = new Set(sessWithNotebook.cards.map((c) => c.id));
    for (const c of round2.cards) {
      expect(r1Ids.has(c.id)).toBe(false);
    }
  });

  it('enforces soft streak never increments at 0 completed cards and absorbs 1 grace day per week', () => {
    const base = createEmptyDatabase().streak;
    expect(updateSoftStreak(base, '2026-12-06', 0).current).toBe(0);
    const day1 = updateSoftStreak(base, '2026-12-07', 4);
    expect(day1.current).toBe(1);
    const day2 = updateSoftStreak(day1, '2026-12-08', 3);
    expect(day2.current).toBe(2);
    // Skip 1 day (Dec 9) -> Dec 10 uses 1 grace day
    const day4 = updateSoftStreak(day2, '2026-12-10', 2);
    expect(day4.current).toBe(3);
    expect(day4.graceDaysUsedThisWeek).toBe(1);
  });

  it('triages homework blockers offline and builds 30s Parent Digest + standalone printable HTML', () => {
    const blockers = searchHomeworkBlockers('Pythagore', index);
    expect(blockers.length).toBeGreaterThan(0);
    expect(blockers[0]?.methodText.length).toBeGreaterThan(5);
    expect(blockers[0]?.socraticContext.chapterTitle.toLowerCase()).toContain('pythagore');

    const db = createEmptyDatabase(1000);
    db.calibrations.push({
      id: 'cal_1',
      timestamp: 2000,
      date: '2026-12-06',
      subjectId: 'maths',
      chapterId: 'm_pyth',
      notionId: 'm.4.pyth_hyp',
      confidence: 'sure',
      correct: false,
      isOverconfident: true,
      isLuckyGuess: false,
      updatedAt: 2000,
    });
    db.notions['m.4.pyth_hyp'] = {
      notionId: 'm.4.pyth_hyp',
      chapterId: 'm_pyth',
      subjectId: 'maths',
      seen: true,
      attempts: 3,
      correct: 2,
      currentTier: 2,
      masteryScore: 68,
      lastSeenDate: '2026-12-06',
      updatedAt: 2000,
    };

    const digestEarly = computeParentDigest(db, index, '2026-12-06');
    expect(digestEarly.overconfidenceAlerts).toHaveLength(1);
    expect(digestEarly.humanHelpPoints.length).toBeGreaterThan(0);
    expect(digestEarly.estimatedScore20).toBeNull();
    expect(digestEarly.gradedAttempts).toBe(3);
    expect(digestEarly.sampleCount).toBe(3);
    expect(digestEarly.accuracyPercent).toBe(67);

    const earlyHtml = renderParentPrintableHtml(digestEarly, 'Léo');
    expect(earlyHtml).toContain('Bilan Parents — Cap 4e');
    expect(earlyHtml).toContain('En calibrage (3/10)');
    expect(earlyHtml).not.toContain('/ 20');
    expect(earlyHtml).not.toMatch(/https?:\/\//i);

    // Reach minimum calibration threshold (>= 10 graded attempts) -> calibrated /20 score
    db.notions['m.4.pyth_hyp'] = {
      ...db.notions['m.4.pyth_hyp']!,
      attempts: 10,
      correct: 8,
      masteryScore: 76,
    };

    const digestCalibrated = computeParentDigest(db, index, '2026-12-06');
    expect(digestCalibrated.overconfidenceAlerts).toHaveLength(1);
    expect(digestCalibrated.humanHelpPoints.length).toBeGreaterThan(0);
    expect(digestCalibrated.estimatedScore20).toBe(16);

    const html = renderParentPrintableHtml(digestCalibrated, 'Léo');
    expect(html).toContain('Bilan Parents — Cap 4e');
    expect(html).toContain('/ 20');
    expect(html).not.toMatch(/https?:\/\//i);
  });
});
