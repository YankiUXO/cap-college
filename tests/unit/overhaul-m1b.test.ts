import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createContentIndex } from '../../src/core/content-index';
import {
  gradeQuestion,
  normalizeQuestion,
  orderClicksToRanks,
  prepareQuestion,
  resolveDisplayOrder,
  type NormalizedQuestion,
} from '../../src/core/grading';
import { resetSpeechCache, setSpeechProvider, type SpeechProvider } from '../../src/core/speech';
import type { CanonicalQuestion, Chapter, DstExam, SvgAstNode } from '../../src/core/types';
import { getGradePack } from '../../src/data/registry';
import type { AtomicSessionCard, BuiltSession } from '../../src/engines/session-orchestrator';
import {
  createEmptyDatabase,
  dbToSyncPayload,
  resetMemoryFallback,
  saveDatabase,
} from '../../src/storage/db';
import { QuestionInput } from '../../src/ui/session/QuestionInput';
import { SessionPlayer } from '../../src/ui/session/SessionPlayer';
import { ControleBlancView } from '../../src/ui/explorer/ControleBlancView';
import { ExplorerView } from '../../src/ui/explorer/ExplorerView';
import { ProgressView } from '../../src/ui/progress/ProgressView';
import { AppProvider, useApp as actualUseApp } from '../../src/ui/state/AppContext';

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

function permutationsOf(arr: number[]): number[][] {
  if (arr.length <= 1) return [arr.slice()];
  const result: number[][] = [];
  for (let i = 0; i < arr.length; i++) {
    const rest = arr.slice(0, i).concat(arr.slice(i + 1));
    for (const sub of permutationsOf(rest)) {
      result.push([arr[i]!, ...sub]);
    }
  }
  return result;
}

function makeMockAppContext(
  overrides: Partial<ReturnType<typeof actualUseApp>> = {},
): ReturnType<typeof actualUseApp> {
  const contentIndex = createContentIndex();
  const db = createEmptyDatabase();
  const emptyBuilt: BuiltSession = {
    id: 'syn_session_1',
    round: 1,
    date: '2026-12-07',
    hasNotebook: true,
    estimatedMinutes: 5,
    cards: [],
    subjectsIncluded: ['maths'],
  };
  return {
    ready: true,
    isOffline: false,
    route: '#/session',
    navigate: vi.fn(),
    db,
    contentIndex,
    previewSession: emptyBuilt,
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
    mutateLangDb: vi.fn(),
    applyRemoteSync: vi.fn(),
    importLegacyJson: vi.fn() as unknown as ReturnType<typeof actualUseApp>['importLegacyJson'],
    importPackJson: vi.fn() as unknown as ReturnType<typeof actualUseApp>['importPackJson'],
    getSyncPayload: vi.fn(() => dbToSyncPayload(db)),
    ...overrides,
  };
}

function makeDragDataTransfer(initial: Record<string, string> = {}) {
  const store: Record<string, string> = { ...initial };
  return {
    effectAllowed: 'all',
    dropEffect: 'move',
    setData: (type: string, val: string) => {
      store[type] = val;
    },
    getData: (type: string) => store[type] ?? '',
  };
}

describe('M1b — Core grading.ts helpers (F01, F02, F04)', () => {
  it('normalizeQuestion and prepareQuestion preserve wordBank cleanly without mutation and are idempotent', () => {
    const originalBank = [' was ', 'were', '', '   ', 'was'];
    const raw: CanonicalQuestion = {
      id: 'en_cloze_bank_1',
      type: 'cloze',
      prompt: 'Complete the story',
      text: 'She {{1}} happy and they {{2}} ready; he {{3}} late.',
      answer: {},
      gaps: {
        '1': { answer: 'was', entry: 'be', explanation: 'Past singular' },
        '2': { answer: 'were', entry: 'be', explanation: 'Past plural' },
        '3': { answer: 'was', explanation: 'Past singular' },
      },
      wordBank: originalBank,
      explanation: 'Be in the past simple',
      tier: 2,
      notionId: 'en.past',
      chapterId: 'a_past',
      subjectId: 'en',
    };

    const norm1 = normalizeQuestion(raw);
    expect(norm1.wordBank).toEqual(['was', 'were', 'was']);
    expect(norm1.wordBank).not.toBe(originalBank);
    expect(originalBank).toEqual([' was ', 'were', '', '   ', 'was']);

    const norm2 = normalizeQuestion(norm1);
    expect(norm2.wordBank).toEqual(norm1.wordBank);

    const prepped = prepareQuestion(raw, 'seed-wb-1');
    expect(prepped.wordBank).toEqual(['was', 'were', 'was']);
    expect(prepped.wordBank).not.toBe(originalBank);

    const emptyBankNorm = normalizeQuestion({ ...raw, wordBank: ['   ', ''] });
    expect(emptyBankNorm.wordBank).toBeUndefined();
  });

  it('F01: prepareQuestion eliminates >85% answer-A bias across all 4e chapter & DST QCMs without mutating opts', () => {
    const pack = getGradePack('4e');
    const chapterQcms: CanonicalQuestion[] = [];
    const dstQcms: CanonicalQuestion[] = [];

    for (const sub of Object.values(pack.subjects)) {
      for (const ch of sub.chapters) {
        for (const q of ch.questions) {
          if (q.type === 'qcm' && Array.isArray(q.opts) && q.opts.length >= 2) {
            chapterQcms.push(q);
          }
        }
        for (const dst of ch.dsts) {
          for (const q of dst.questions) {
            if (q.type === 'qcm' && Array.isArray(q.opts) && q.opts.length >= 2) {
              dstQcms.push(q);
            }
          }
        }
      }
    }

    expect(chapterQcms.length).toBeGreaterThan(300);
    expect(dstQcms.length).toBeGreaterThan(100);

    const checkPool = (pool: CanonicalQuestion[], label: string) => {
      let slotZeroCorrect = 0;
      for (const q of pool) {
        const optsCopy = q.opts!.slice();
        const prepped = prepareQuestion(q);
        expect(q.opts, `${label}:${q.id} opts unmutated`).toEqual(optsCopy);
        expect(Array.isArray(prepped._o)).toBe(true);
        const perm = prepped._o!;
        expect(perm.length).toBe(optsCopy.length);
        expect(new Set(perm).size).toBe(optsCopy.length);
        if (perm[0] === Number(q.answer)) {
          slotZeroCorrect += 1;
        }
      }
      const ratio = slotZeroCorrect / pool.length;
      expect(ratio).toBeGreaterThanOrEqual(0.15);
      expect(ratio).toBeLessThanOrEqual(0.4);
    };

    checkPool(chapterQcms, 'chapter');
    checkPool(dstQcms, 'dst');
  });

  it('F02: orderClicksToRanks grades 100% of all 24 S4 permutations (including 3-cycles & 4-cycles) and all 10 real 4e order questions', () => {
    const items = ['Étape A', 'Étape B', 'Étape C', 'Étape D'];
    const baseQ: CanonicalQuestion = {
      id: 'ord_s4',
      type: 'order',
      prompt: 'Remets dans le bon ordre.',
      items,
      answer: [0, 1, 2, 3],
      explanation: 'Ordre A → B → C → D',
      tier: 2,
      notionId: 'm.ord',
      chapterId: 'm4_algo',
      subjectId: 'maths',
    };

    // Explicit 3-cycle non-involution [1, 2, 0]
    const q3 = normalizeQuestion({
      ...baseQ,
      id: 'ord_3cyc',
      items: ['A', 'B', 'C'],
      answer: [0, 1, 2],
      _o: [1, 2, 0],
    });
    const clicks3 = [0, 1, 2].map((r) => q3._o!.indexOf(r)); // [2, 0, 1]
    expect(clicks3).toEqual([2, 0, 1]);
    expect(orderClicksToRanks(clicks3, 3)).toEqual([1, 2, 0]);
    expect(gradeQuestion(q3, orderClicksToRanks(clicks3, 3)).correct).toBe(true);

    // All 24 permutations of S4 (including 4-cycles like [1, 2, 3, 0])
    for (const perm of permutationsOf([0, 1, 2, 3])) {
      const prepped: NormalizedQuestion = { ...normalizeQuestion(baseQ), _o: perm };
      const chosenDisplayIndices = [0, 1, 2, 3].map((trueRank) => perm.indexOf(trueRank));
      const ranks = orderClicksToRanks(chosenDisplayIndices, 4);
      expect(ranks).toEqual(perm);
      const res = gradeQuestion(prepped, ranks);
      expect(res.correct).toBe(true);
      expect(res.status).toBe('good');
    }

    // All 10 real 4e order questions
    const pack = getGradePack('4e');
    const realOrders: CanonicalQuestion[] = [];
    for (const sub of Object.values(pack.subjects)) {
      for (const ch of sub.chapters) {
        for (const q of ch.questions) {
          if (q.type === 'order') realOrders.push(q);
        }
      }
    }
    expect(realOrders.length).toBeGreaterThanOrEqual(10);
    for (const q of realOrders) {
      const prepped = prepareQuestion(q);
      const perm = resolveDisplayOrder(prepped._o, (prepped.items as string[]).length);
      const clicks = perm.map((_, trueRank) => perm.indexOf(trueRank));
      const ranks = orderClicksToRanks(clicks, perm.length);
      const res = gradeQuestion(prepped, ranks);
      expect(res.correct, `order question ${q.id}`).toBe(true);
    }
  });

  it('orderClicksToRanks & resolveDisplayOrder handle partial, empty, duplicate, OOB, NaN, and invalid perms safely', () => {
    const input = [2, 0];
    expect(orderClicksToRanks(input, 4)).toEqual([1, null, 0, null]);
    expect(input).toEqual([2, 0]);

    expect(orderClicksToRanks([], 4)).toEqual([null, null, null, null]);
    expect(orderClicksToRanks(null, 3)).toEqual([null, null, null]);
    expect(orderClicksToRanks([2, 2, 0], 3)).toEqual([1, null, 0]);
    expect(orderClicksToRanks([-1, 99, 1.5, Number.NaN, 2, 0], 3)).toEqual([1, null, 0]);
    expect(orderClicksToRanks([0, 1], 0)).toEqual([]);
    expect(orderClicksToRanks([0, 1], -3)).toEqual([]);
    expect(orderClicksToRanks([0, 1], Number.NaN)).toEqual([]);

    expect(resolveDisplayOrder([2, 0, 1], 3)).toEqual([2, 0, 1]);
    expect(resolveDisplayOrder([0, 0, 1], 3)).toEqual([0, 1, 2]);
    expect(resolveDisplayOrder([0, 1], 3)).toEqual([0, 1, 2]);
    expect(resolveDisplayOrder(undefined, 3)).toEqual([0, 1, 2]);
    expect(resolveDisplayOrder([0, 1, 2], 0)).toEqual([]);
  });
});

describe('M1b — QuestionInput RTL tests (F01, F02, F04, F06)', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders QCM in _o display order, emits origIdx, grades correctly, and renders inline <sup> without <div>-in-<button>', () => {
    const q: NormalizedQuestion = {
      ...normalizeQuestion({
        id: 'qcm_html_1',
        type: 'qcm',
        prompt: 'Écriture scientifique',
        opts: [
          '47 × 10<sup>−4</sup>',
          '0,47 × 10<sup>−2</sup>',
          '4,7 × 10<sup>−3</sup>',
          '4,7 × 10<sup>3</sup>',
        ],
        answer: 2,
        explanation: 'Un chiffre non nul avant la virgule.',
        tier: 2,
        notionId: 'm.pow',
        chapterId: 'm_pow',
        subjectId: 'maths',
      }),
      _o: [2, 0, 3, 1],
    };

    const onChange = vi.fn();
    const { container } = render(
      React.createElement(QuestionInput, { question: q, value: null, onChange }),
    );

    const opt0 = screen.getByTestId('card-option-0');
    expect(opt0.textContent).toContain('A');
    expect(opt0.querySelector('sup')?.textContent).toBe('−3');
    expect(opt0.querySelector('div')).toBeNull();
    expect(container.querySelectorAll('button div').length).toBe(0);

    fireEvent.click(opt0);
    expect(onChange).toHaveBeenCalledWith(2);
    expect(gradeQuestion(q, 2).correct).toBe(true);
  });

  it('renders multi-select in _o order, preserves data-multi="true", emits sorted origIdx[], and passes gradeQuestion', () => {
    const q: NormalizedQuestion = {
      ...normalizeQuestion({
        id: 'multi_1',
        type: 'multi',
        prompt: 'Choisis les multiples de 3',
        opts: ['9', '10', '15', '14'],
        answer: [0, 2],
        explanation: '9 et 15 sont divisibles par 3.',
        tier: 2,
        notionId: 'm.div',
        chapterId: 'm_arith',
        subjectId: 'maths',
      }),
      _o: [3, 1, 0, 2],
    };

    const Harness = () => {
      const [val, setVal] = React.useState<unknown>([]);
      return React.createElement(
        'div',
        null,
        React.createElement(QuestionInput, { question: q, value: val, onChange: setVal }),
        React.createElement('output', { 'data-testid': 'out' }, JSON.stringify(val)),
      );
    };

    render(React.createElement(Harness));
    expect(screen.getByTestId('card-input-area').getAttribute('data-multi')).toBe('true');

    // displayIdx 2 -> origIdx 0 ('9'), displayIdx 3 -> origIdx 2 ('15')
    fireEvent.click(screen.getByTestId('card-option-3'));
    fireEvent.click(screen.getByTestId('card-option-2'));
    const emitted = JSON.parse(screen.getByTestId('out').textContent || '[]') as number[];
    expect(emitted).toEqual([0, 2]);
    expect(gradeQuestion(q, emitted).correct).toBe(true);
  });

  it('renders match dropdowns from _c and expands inlineFigs on real p_int:d0:q8', () => {
    const index = createContentIndex();
    const ch = index.getChapter('p_int')!;
    const matchQ = ch.dsts[0]!.questions.find((q) => q.type === 'match')!;
    const prepped: NormalizedQuestion = {
      ...prepareQuestion(matchQ, 'match-seed-1'),
      _c: ['Z-choice', 'A-choice', 'M-choice'],
    };

    const { container } = render(
      React.createElement(QuestionInput, {
        question: prepped,
        value: {},
        onChange: vi.fn(),
      }),
    );

    const selects = container.querySelectorAll('select');
    expect(selects.length).toBeGreaterThan(0);
    const optionValues = Array.from(selects[0]!.querySelectorAll('option'))
      .map((o) => o.value)
      .filter(Boolean);
    expect(optionValues).toEqual(['Z-choice', 'A-choice', 'M-choice']);
    expect(container.querySelectorAll('svg').length).toBeGreaterThan(0);
    expect(selects[0]!.getAttribute('aria-label')).not.toContain('[[FIG:');
  });

  it('handles order non-involution _o=[1,2,3,0] with pool toggle, undo, reset, disabled guard, and correct grading', () => {
    const q: NormalizedQuestion = {
      ...normalizeQuestion({
        id: 'ord_ui_1',
        type: 'order',
        prompt: 'Ordonne les 4 étapes',
        items: ['Un', 'Deux', 'Trois', 'Quatre'],
        answer: [0, 1, 2, 3],
        explanation: 'Un → Deux → Trois → Quatre',
        tier: 2,
        notionId: 'm.ord',
        chapterId: 'm4_algo',
        subjectId: 'maths',
      }),
      _o: [1, 2, 3, 0],
    };

    const Harness = ({ disabled = false }: { disabled?: boolean }) => {
      const [val, setVal] = React.useState<unknown>([]);
      return React.createElement(
        'div',
        null,
        React.createElement(QuestionInput, { question: q, value: val, onChange: setVal, disabled }),
        React.createElement('output', { 'data-testid': 'out' }, JSON.stringify(val)),
      );
    };

    const { rerender } = render(React.createElement(Harness));
    // Initially Undo/Reset are NOT mounted (E2E session-driver compatibility)
    expect(screen.queryByTestId('order-undo-btn')).toBeNull();
    expect(screen.queryByTestId('order-reset-btn')).toBeNull();
    expect(screen.getByTestId('order-item-0').textContent).toContain('Deux');
    expect(screen.getByTestId('order-item-3').textContent).toContain('Un');

    // Click true order: Un (3) -> Deux (0) -> Trois (1) -> Quatre (2)
    fireEvent.click(screen.getByTestId('order-item-3'));
    fireEvent.click(screen.getByTestId('order-item-0'));
    fireEvent.click(screen.getByTestId('order-item-1'));
    fireEvent.click(screen.getByTestId('order-item-2'));
    const fullClicks = JSON.parse(screen.getByTestId('out').textContent || '[]') as number[];
    expect(fullClicks).toEqual([3, 0, 1, 2]);
    expect(gradeQuestion(q, orderClicksToRanks(fullClicks, 4)).correct).toBe(true);

    // Undo pops last (2)
    fireEvent.click(screen.getByTestId('order-undo-btn'));
    expect(JSON.parse(screen.getByTestId('out').textContent || '[]')).toEqual([3, 0, 1]);

    // Toggle middle item (0) off -> [3, 1]
    fireEvent.click(screen.getByTestId('order-item-0'));
    expect(JSON.parse(screen.getByTestId('out').textContent || '[]')).toEqual([3, 1]);

    // Reset clears all
    fireEvent.click(screen.getByTestId('order-reset-btn'));
    expect(JSON.parse(screen.getByTestId('out').textContent || '[]')).toEqual([]);
    expect(screen.queryByTestId('order-undo-btn')).toBeNull();

    // Disabled blocks clicks
    rerender(React.createElement(Harness, { disabled: true }));
    fireEvent.click(screen.getByTestId('order-item-3'));
    expect(JSON.parse(screen.getByTestId('out').textContent || '[]')).toEqual([]);
  });

  it('handles cloze wordBank with duplicates, click-to-place, click-to-clear, HTML5 drag-and-drop, keyboard typing, and anti-spoiler cues', () => {
    const q: NormalizedQuestion = prepareQuestion(
      {
        id: 'cloze_wb_ui',
        type: 'cloze',
        prompt: 'Complete the paragraph',
        text: 'Yesterday she {{1}} at school.\nThey {{2}} happy and he {{3}} tired.\nHe {{4}} a bully.',
        answer: {},
        gaps: {
          '1': {
            answer: 'was',
            entry: 'be (singular past tense clue longer than twenty four chars)',
            explanation: 'singular',
          },
          '2': { answer: 'were', entry: 'be', explanation: 'plural' },
          '3': { answer: 'was', explanation: 'singular' },
          '4': { answer: 'bully', entry: 'bully', explanation: 'same as entry' },
        },
        wordBank: ['was', 'was', 'were', 'bully'],
        explanation: 'Past simple review',
        tier: 2,
        notionId: 'en.past',
        chapterId: 'a_past',
        subjectId: 'en',
      },
      'cloze-ui-seed',
    );

    const Harness = () => {
      const [val, setVal] = React.useState<unknown>({});
      return React.createElement(
        'div',
        null,
        React.createElement(QuestionInput, { question: q, value: val, onChange: setVal }),
        React.createElement('output', { 'data-testid': 'out' }, JSON.stringify(val)),
      );
    };

    const { container } = render(React.createElement(Harness));
    expect(screen.getByTestId('cloze-word-bank')).toBeTruthy();

    // Anti-spoiler check: full untruncated cue for gap 1 is visible, but 'bully' cue for gap 4 is hidden!
    expect(container.textContent).toContain(
      '(be (singular past tense clue longer than twenty four chars))',
    );
    expect(container.textContent).not.toContain('(bully)');

    // Duplicate chips: chip 0 ('was') and chip 1 ('was') are independent
    const chip0 = screen.getByTestId('cloze-bank-chip-0') as HTMLButtonElement;
    const chip1 = screen.getByTestId('cloze-bank-chip-1') as HTMLButtonElement;
    const chip2 = screen.getByTestId('cloze-bank-chip-2') as HTMLButtonElement;

    fireEvent.click(chip0);
    expect((screen.getByTestId('cloze-gap-1') as HTMLInputElement).value).toBe('was');
    expect(chip0.disabled).toBe(true);
    expect(chip1.disabled).toBe(false);

    // Click chip 2 ('were') -> advances to next empty gap (gap 2)
    fireEvent.click(chip2);
    expect((screen.getByTestId('cloze-gap-2') as HTMLInputElement).value).toBe('were');
    expect(chip2.disabled).toBe(true);

    // Click-to-clear gap 1 returns chip 0 to available
    fireEvent.click(screen.getByTestId('cloze-clear-1'));
    expect((screen.getByTestId('cloze-gap-1') as HTMLInputElement).value).toBe('');
    expect(chip0.disabled).toBe(false);

    // HTML5 drag-and-drop chip 1 ('was') onto gap 3
    const dt = makeDragDataTransfer();
    fireEvent.dragStart(chip1, { dataTransfer: dt });
    fireEvent.dragOver(screen.getByTestId('cloze-gap-3'), { dataTransfer: dt });
    fireEvent.drop(screen.getByTestId('cloze-gap-3'), { dataTransfer: dt });
    expect((screen.getByTestId('cloze-gap-3') as HTMLInputElement).value).toBe('was');
    expect(chip1.disabled).toBe(true);

    // Direct keyboard typing always enabled & releases replaced chip when overwritten
    fireEvent.change(screen.getByTestId('cloze-gap-3'), { target: { value: 'felt' } });
    expect((screen.getByTestId('cloze-gap-3') as HTMLInputElement).value).toBe('felt');
    expect(chip1.disabled).toBe(false);
  });
});

describe('M1b — SessionPlayer RTL tests (F01, F02, F03, F06, F07, F08)', () => {
  beforeEach(() => {
    mockAppOverride = null;
    window.scrollTo = vi.fn();
  });

  afterEach(() => {
    mockAppOverride = null;
    cleanup();
    vi.restoreAllMocks();
  });

  it('F01 + F03 + F08: memoizes prepareQuestion across interactions, shows RichText expectedDisplay on wrong answer, and computes remaining minutes from estimatedSec', () => {
    const qcmQuestion: CanonicalQuestion = {
      id: 'q_pow_exp',
      type: 'qcm',
      prompt: 'Quelle écriture vaut 0,0047 ?',
      opts: [
        '4,7 × 10<sup>−3</sup>',
        '4,7 × 10<sup>3</sup>',
        '47 × 10<sup>−3</sup>',
        '0,47 × 10<sup>−3</sup>',
      ],
      answer: 0,
      explanation: 'On décale la virgule de 3 rangs vers la droite.',
      tier: 2,
      notionId: 'm.pow.sci',
      chapterId: 'm_pow',
      subjectId: 'maths',
    };

    // 9 cards totaling 585s -> Math.round(585/60) = 10 min (NOT 9*70/60 = 11 min!)
    const cards: AtomicSessionCard[] = [
      {
        id: 'card_auto_1',
        phase: 'autonomy',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_pow',
        chapterTitle: 'Puissances',
        notionId: 'm.pow.sci',
        question: qcmQuestion,
        estimatedSec: 75,
      },
      ...Array.from({ length: 8 }, (_, idx) => ({
        id: `filler_${idx}`,
        phase: 'worked_example' as const,
        subjectId: 'maths' as const,
        subjectName: 'Maths',
        chapterId: 'm_pow',
        chapterTitle: 'Puissances',
        notionId: 'm.pow.sci',
        estimatedSec: idx < 6 ? 60 : 75, // 75 + 6*60 + 2*75 = 585s
      })),
    ];

    const recordCardCompletion = vi.fn();
    mockAppOverride = makeMockAppContext({
      recordCardCompletion,
      activeSession: {
        built: {
          id: 'sess_duration_test',
          round: 1,
          date: '2026-12-07',
          hasNotebook: true,
          estimatedMinutes: 10,
          cards,
          subjectsIncluded: ['maths'],
        },
        currentIndex: 0,
        startedAt: Date.now(),
        completedCards: [],
        finished: false,
      },
    });

    render(React.createElement(SessionPlayer));

    // Exact remaining minutes match HomeView (585s -> ~10 min, NOT ~11 min)
    expect(screen.getByTestId('session-progress-indicator').textContent).toContain(
      '~10 min restantes',
    );
    // Zero /20 invariant
    expect(screen.getByTestId('session-player').textContent).not.toMatch(/\/\s*20/);

    // Capture initial option order before clicking confidence
    const initialLabels = [0, 1, 2, 3].map((i) => screen.getByTestId(`card-option-${i}`).textContent);
    fireEvent.click(screen.getByTestId('confidence-sure'));
    const afterConfidenceLabels = [0, 1, 2, 3].map(
      (i) => screen.getByTestId(`card-option-${i}`).textContent,
    );
    // Options MUST NOT reshuffle mid-card
    expect(afterConfidenceLabels).toEqual(initialLabels);

    // Pick a WRONG option (one NOT containing '4,7 × 10−3')
    const wrongIdx = [0, 1, 2, 3].find((i) => {
      const txt = screen.getByTestId(`card-option-${i}`).textContent ?? '';
      return !txt.includes('4,7 × 10−3');
    })!;
    fireEvent.click(screen.getByTestId(`card-option-${wrongIdx}`));
    fireEvent.click(screen.getByTestId('card-submit-btn'));

    // Feedback shows expectedDisplay with real <sup> element
    const expectedBox = screen.getByTestId('card-expected-answer');
    expect(expectedBox.querySelector('sup')?.textContent).toBe('−3');
    expect(expectedBox.textContent).not.toContain('<sup>');
    expect(recordCardCompletion).toHaveBeenCalledWith(
      expect.objectContaining({ correct: false, confidence: 'sure' }),
    );
  });

  it('F02: SessionPlayer grades order card correctly via orderClicksToRanks and requires full selection before submit', () => {
    const orderQ: CanonicalQuestion = {
      id: 'ord_sess_1',
      type: 'order',
      prompt: 'Range du plus petit au plus grand',
      items: ['10', '20', '30', '40'],
      answer: [0, 1, 2, 3],
      explanation: '10 < 20 < 30 < 40',
      tier: 2,
      notionId: 'm.ord',
      chapterId: 'm4_algo',
      subjectId: 'maths',
    };

    const recordCardCompletion = vi.fn();
    mockAppOverride = makeMockAppContext({
      recordCardCompletion,
      activeSession: {
        built: {
          id: 'sess_order_test',
          round: 1,
          date: '2026-12-07',
          hasNotebook: true,
          estimatedMinutes: 5,
          cards: [
            {
              id: 'card_ord_1',
              phase: 'amorce',
              subjectId: 'maths',
              subjectName: 'Maths',
              chapterId: 'm4_algo',
              chapterTitle: 'Algorithmes',
              notionId: 'm.ord',
              question: orderQ,
              estimatedSec: 60,
            },
          ],
          subjectsIncluded: ['maths'],
        },
        currentIndex: 0,
        startedAt: Date.now(),
        completedCards: [],
        finished: false,
      },
    });

    render(React.createElement(SessionPlayer));
    // Hard invariant: NO confidence group on amorce
    expect(screen.queryByTestId('card-confidence-group')).toBeNull();

    const poolButtons = [0, 1, 2, 3].map((d) => screen.getByTestId(`order-item-${d}`));
    const findBtnByLabel = (lbl: string) =>
      poolButtons.find((btn) => btn.textContent?.includes(lbl))!;

    const submitBtn = screen.getByTestId('card-submit-btn') as HTMLButtonElement;
    // Clicking 1 item keeps submit button disabled
    fireEvent.click(findBtnByLabel('10'));
    expect(submitBtn.disabled).toBe(true);

    // Complete all 4 in true order
    fireEvent.click(findBtnByLabel('20'));
    fireEvent.click(findBtnByLabel('30'));
    fireEvent.click(findBtnByLabel('40'));
    expect(submitBtn.disabled).toBe(false);

    fireEvent.click(submitBtn);
    expect(screen.getByTestId('card-feedback').textContent).toContain('✓ Bien joué !');
    expect(screen.queryByTestId('card-expected-answer')).toBeNull();
    expect(recordCardCompletion).toHaveBeenCalledWith(expect.objectContaining({ correct: true }));
  });

  it('F06 + F07: renders RichText across worked_example, paper_pencil, and recap, and resets scroll on card change AND recap transition', () => {
    const flowFig: SvgAstNode = { $fig: 'FLOW', args: [['Étape A', 'Étape B']] };
    const cards: AtomicSessionCard[] = [
      {
        id: 'we_html',
        phase: 'worked_example',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_pow',
        chapterTitle: 'Puissances',
        notionId: 'm.pow',
        methodId: 'm_pow:m0',
        workedExample: {
          title: 'Puissances de 10',
          ifAsked: 'Comparer 3 × 10<sup>8</sup> et 9,9 × 10<sup>7</sup>',
          methodSteps: 'Écris avec <b>10<sup>n</sup></b> et compare <code>n</code>.',
          exampleHtml: '<p>Exemple : 10<sup>8</sup> &gt; 10<sup>7</sup></p>[[FIG:f1]]',
          inlineFigs: { f1: flowFig },
          trap: 'Ne pas confondre 2<sup>9</sup> et 29.',
        },
        estimatedSec: 60,
      },
      {
        id: 'pp_html',
        phase: 'paper_pencil',
        subjectId: 'phys',
        subjectName: 'Physique',
        chapterId: 'p_tens',
        chapterTitle: 'Tension',
        notionId: 'p.tens',
        paperPencilCard: {
          id: 'pp_1',
          chapterId: 'p_tens',
          subjectId: 'phys',
          notionId: 'p.tens',
          methodId: 'p_tens:m0',
          tier: 2,
          title: 'Calculer U<sub>R</sub> = U<sub>G</sub> − U<sub>DEL</sub>',
          prompt: 'Calcule <b>U<sub>R</sub></b> pour U<sub>G</sub> = 9 V.',
          materialsHint: 'Cahier',
          estimatedMinutes: 3,
          modelSolution: ['Écrire U<sub>R</sub> = U<sub>G</sub> − U<sub>DEL</sub>.'],
          commonTrap: 'Oublier la loi d’additivité sur U<sub>DEL</sub>.',
          rubric: [
            { id: 'r1', label: 'Formule', checkHint: 'Écrire U<sub>R</sub>' },
            { id: 'r2', label: 'Calcul', checkHint: 'Vérifier 9 − 2 = 7' },
            { id: 'r3', label: 'Piège', checkHint: 'Attention à U<sub>DEL</sub>' },
          ],
        },
        estimatedSec: 90,
      },
    ];

    const scrollSpy = vi.fn();
    window.scrollTo = scrollSpy;

    const index = createContentIndex();
    const built: BuiltSession = {
      id: 'sess_html_scroll',
      round: 1,
      date: '2026-12-07',
      hasNotebook: true,
      estimatedMinutes: 5,
      cards,
      subjectsIncluded: ['maths', 'phys'],
    };

    mockAppOverride = makeMockAppContext({
      contentIndex: index,
      activeSession: {
        built,
        currentIndex: 0,
        startedAt: Date.now(),
        completedCards: [],
        finished: false,
      },
    });

    const { rerender, container } = render(React.createElement(SessionPlayer));
    expect(scrollSpy).toHaveBeenCalledTimes(1);

    // Worked example HTML sites
    const wePrompt = screen.getByTestId('card-question-prompt');
    expect(wePrompt.querySelector('sup')?.textContent).toBe('8');
    expect(wePrompt.querySelector('div')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.textContent).not.toContain('<sup>');
    expect(screen.queryByTestId('card-confidence-group')).toBeNull();

    // Advance to Card 2 (paper_pencil)
    mockAppOverride = makeMockAppContext({
      contentIndex: index,
      activeSession: {
        built,
        currentIndex: 1,
        startedAt: Date.now(),
        completedCards: [
          {
            cardId: 'we_html',
            phase: 'worked_example',
            subjectId: 'maths',
            chapterId: 'm_pow',
            notionId: 'm.pow',
            methodId: 'm_pow:m0',
            correct: true,
            durationSec: 20,
          },
        ],
        finished: false,
      },
    });
    rerender(React.createElement(SessionPlayer));
    expect(scrollSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('card-question-prompt').querySelector('sub')?.textContent).toBe('R');

    fireEvent.click(screen.getByTestId('paper-reveal-btn'));
    expect(screen.getByTestId('paper-model-solution').querySelector('sub')?.textContent).toBe('R');
    const rubricBtn = screen.getByTestId('selfcheck-item-0');
    expect(rubricBtn.querySelector('sub')?.textContent).toBe('R');
    expect(rubricBtn.querySelector('div')).toBeNull();
    expect(screen.queryByTestId('card-confidence-group')).toBeNull();

    // Transition to session-recap WITHOUT changing currentIndex (mirrors AppContext.tsx:454!)
    mockAppOverride = makeMockAppContext({
      contentIndex: index,
      activeSession: {
        built,
        currentIndex: 1,
        startedAt: Date.now(),
        completedCards: [
          {
            cardId: 'we_html',
            phase: 'worked_example',
            subjectId: 'maths',
            chapterId: 'm_pow',
            notionId: 'm.pow',
            methodId: 'm_pow:m0',
            correct: true,
            durationSec: 20,
          },
        ],
        finished: true,
      },
    });
    rerender(React.createElement(SessionPlayer));
    expect(scrollSpy).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId('session-recap')).toBeTruthy();
    expect(screen.getByTestId('session-recap').textContent).not.toMatch(/\/\s*20/);
  });

  it('F08: Fading card uses clean placeholder + per-blank hint toggle, and flashcard_recall locks flip until confidence chosen', () => {
    const longHint = 'Utilise la distributivité simple k(a + b) = ka + kb puis réduis soigneusement.';
    const cards: AtomicSessionCard[] = [
      {
        id: 'fade_1',
        phase: 'fading',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_lit',
        chapterTitle: 'Calcul littéral',
        notionId: 'm.lit',
        fadingCard: {
          id: 'fade_test',
          chapterId: 'm_lit',
          subjectId: 'maths',
          notionId: 'm.lit',
          methodId: 'm_lit:m0',
          tier: 2,
          title: 'Développer',
          problemStatement: 'Développe 3(x + 4).',
          steps: [
            { mode: 'shown', label: 'Étape 1', content: 'Identifier le facteur 3.' },
            { mode: 'faded', label: 'Étape 2', content: '3(x + 4) = {{1}}x + {{2}}' },
          ],
          blanks: {
            '1': { expected: '3', numeric: true, hint: longHint, explanation: '3 × x = 3x' },
            '2': {
              expected: '12',
              numeric: true,
              hint: 'Calcule 3 × 4 sans oublier le signe.',
              explanation: '3 × 4 = 12',
            },
          },
          workedExampleSummary: '3(x + 4) = 3x + 12',
          trapReminder: 'Distribue sur les deux termes.',
        },
        estimatedSec: 75,
      },
      {
        id: 'flash_1',
        phase: 'flashcard_recall',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_pow',
        chapterTitle: 'Puissances',
        notionId: 'm.pow',
        flashcard: {
          front: 'Combien vaut 10<sup>0</sup> ?',
          back: '10<sup>0</sup> = 1',
        },
        estimatedSec: 45,
      },
    ];

    const built: BuiltSession = {
      id: 'sess_f08',
      round: 1,
      date: '2026-12-07',
      hasNotebook: true,
      estimatedMinutes: 2,
      cards,
      subjectsIncluded: ['maths'],
    };

    mockAppOverride = makeMockAppContext({
      activeSession: {
        built,
        currentIndex: 0,
        startedAt: Date.now(),
        completedCards: [],
        finished: false,
      },
    });

    const { rerender } = render(React.createElement(SessionPlayer));
    expect(screen.queryByTestId('card-confidence-group')).toBeNull();
    const input1 = screen.getByLabelText('Étape à compléter 1') as HTMLInputElement;
    expect(input1.placeholder).toBe('Nombre...');
    expect(input1.placeholder).not.toContain(longHint.slice(0, 20));

    // Hint hidden initially, revealed in full on click
    expect(screen.queryByTestId('fading-hint-text-1')).toBeNull();
    fireEvent.click(screen.getByTestId('fading-hint-btn-1'));
    expect(screen.getByTestId('fading-hint-text-1').textContent).toContain(longHint);
    fireEvent.click(screen.getByTestId('fading-hint-btn-1'));
    expect(screen.queryByTestId('fading-hint-text-1')).toBeNull();

    // Switch to Card 2 (flashcard_recall)
    const recordCardCompletion = vi.fn();
    mockAppOverride = makeMockAppContext({
      recordCardCompletion,
      activeSession: {
        built,
        currentIndex: 1,
        startedAt: Date.now(),
        completedCards: [],
        finished: false,
      },
    });
    rerender(React.createElement(SessionPlayer));

    // Flip button is DISABLED until confidence is selected
    expect(screen.getByTestId('flashcard-confidence-hint')).toBeTruthy();
    const flipBtn = screen.getByTestId('flashcard-flip-btn') as HTMLButtonElement;
    expect(flipBtn.disabled).toBe(true);

    fireEvent.click(screen.getByTestId('confidence-hesitant'));
    expect(screen.queryByTestId('flashcard-confidence-hint')).toBeNull();
    expect(flipBtn.disabled).toBe(false);

    fireEvent.click(flipBtn);
    expect(screen.getByTestId('flashcard-back')).toBeTruthy();

    fireEvent.click(screen.getByTestId('flashcard-rate-good'));
    expect(recordCardCompletion).toHaveBeenCalledWith(
      expect.objectContaining({ correct: true, confidence: 'hesitant' }),
    );
  });
});

describe('M1b — ControleBlancView RTL tests (F01–F05, F07)', () => {
  beforeEach(() => {
    mockAppOverride = null;
    resetMemoryFallback();
    window.scrollTo = vi.fn();
    resetSpeechCache();
    setSpeechProvider(null);
  });

  afterEach(() => {
    mockAppOverride = null;
    setSpeechProvider(null);
    resetSpeechCache();
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
  });

  it('catalog filters, type="search" input, real Thalès DST sticky fig + context, timer, empty-answer confirm guard, and scroll-to-top', async () => {
    const scrollSpy = vi.fn();
    window.scrollTo = scrollSpy;
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(
      React.createElement(AppProvider, null, React.createElement(ControleBlancView)),
    );

    await waitFor(() => {
      expect(screen.getAllByTestId('controle-blanc-card').length).toBeGreaterThan(20);
    });

    const searchInput = screen.getByTestId('controle-blanc-search') as HTMLInputElement;
    expect(searchInput.type).toBe('search');

    // Filter by subject (Français = 4 DSTs after F30)
    fireEvent.click(screen.getByTestId('controle-blanc-filter-fr'));
    expect(screen.getAllByTestId('controle-blanc-card').length).toBe(4);

    // Reset to all and open m4_annales_dst:dst3 (Thalès with shared context + inline SVG across Q1-Q5)
    fireEvent.click(screen.getByTestId('controle-blanc-filter-all'));
    const thalesCard = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'm4_annales_dst:dst3')!;
    expect(thalesCard).toBeDefined();

    fireEvent.click(thalesCard.querySelector('[data-testid="controle-blanc-start-btn"]')!);
    expect(scrollSpy).toHaveBeenCalled();

    // Renders section headers, question contexts, and sticky shared figure (Q1-Q5)
    expect(screen.getAllByTestId('dst-section-header').length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('dst-question-context').length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('dst-sticky-fig').length).toBeGreaterThan(0);
    expect(screen.getByTestId('controle-blanc-empty-warning')).toBeTruthy();

    // Optional countdown timer
    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId('controle-blanc-timer-toggle'));
    const initialTimer = screen.getByTestId('controle-blanc-timer-display').textContent;
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    const afterTimer = screen.getByTestId('controle-blanc-timer-display').textContent;
    expect(afterTimer).not.toBe(initialTimer);
    vi.useRealTimers();

    // Empty-answer submit: cancel aborts, accept submits and shows score20
    fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('controle-blanc-score20')).toBeNull();

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
    expect(screen.getByTestId('controle-blanc-score20').textContent).toMatch(/\d+\.\d\s*\/\s*20/);
  });

  it('F05: full French essay workflow (source, live word count, interactive rubric pre/post-submit, model/analysis/errors, zero external source.url link)', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(
      React.createElement(AppProvider, null, React.createElement(ControleBlancView)),
    );

    await waitFor(() => {
      expect(screen.getAllByTestId('controle-blanc-card').length).toBeGreaterThan(0);
    });

    const essayCard = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'f_paragraphe_argumente_202611:dst0')!;
    fireEvent.click(essayCard.querySelector('[data-testid="controle-blanc-start-btn"]')!);

    // Singular "1 question" (NOT "1 questions")
    expect(screen.getByTestId('controle-blanc-view').textContent).toContain('1 question');
    expect(screen.getByTestId('controle-blanc-view').textContent).not.toContain('1 questions');

    // Source rendered with no external <a> links
    const sourceBox = screen.getByTestId('essay-source');
    expect(sourceBox.textContent?.length).toBeGreaterThan(50);
    expect(sourceBox.querySelectorAll('a[href^="http"]').length).toBe(0);

    // Live word count updates via countWords + evaluateWordCountStatus (150-220)
    const textarea = screen.getByTestId('card-text-input') as HTMLTextAreaElement;
    const words160 = Array.from({ length: 160 }, (_, i) => `mot${i}`).join(' ');
    fireEvent.change(textarea, { target: { value: words160 } });
    expect(screen.getByTestId('essay-word-count').textContent).toContain('160');

    // Score rubric criteria before submit (4+5+5+3+3 = 20 max -> select 3, 4, 4, 2, 2 = 15/20)
    const selectCrit = (cIdx: number, scoreStr: string) => {
      const group = screen.getByTestId(`essay-rubric-crit-0-${cIdx}`);
      const btn = Array.from(group.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === scoreStr,
      )!;
      fireEvent.click(btn);
    };
    selectCrit(0, '3');
    selectCrit(1, '4');
    selectCrit(2, '4');
    selectCrit(3, '2');
    selectCrit(4, '2');

    fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
    expect(screen.getByTestId('controle-blanc-score20').textContent).toContain('15.0 / 20');
    expect(screen.getByTestId('essay-model')).toBeTruthy();
    expect(screen.getByTestId('essay-analysis')).toBeTruthy();
    expect(screen.getByTestId('essay-errors')).toBeTruthy();

    // Update rubric criterion after submit -> recomputes live score to 16.0 / 20
    selectCrit(0, '4');
    expect(screen.getByTestId('controle-blanc-score20').textContent).toContain('16.0 / 20');
    expect(screen.getAllByText('Enregistrer ma note actualisée').length).toBeGreaterThan(0);
  });

  it('F04: partial cloze credit uses earned += g.earned and displays per-gap feedback', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(
      React.createElement(AppProvider, null, React.createElement(ControleBlancView)),
    );

    await waitFor(() => {
      expect(screen.getAllByTestId('controle-blanc-card').length).toBeGreaterThan(0);
    });

    const clozeCard = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'a_kill_rumours_202611:dst0')!;
    fireEvent.click(clozeCard.querySelector('[data-testid="controle-blanc-start-btn"]')!);

    // Look up actual expected answers for the first half of gaps of a_kill_rumours_202611:dst0
    const idx = createContentIndex();
    const realDst = idx.getChapter('a_kill_rumours_202611')!.dsts[0]!;
    const realCloze = realDst.questions[0]!;
    const allGapEntries = Object.entries(realCloze.gaps ?? {});
    const halfCount = Math.max(1, Math.floor(allGapEntries.length / 2));
    const gapEntries = allGapEntries.slice(0, halfCount);

    for (const [gapId, spec] of gapEntries) {
      const expectedFirst = Array.isArray(spec.answer) ? spec.answer[0]! : spec.answer;
      fireEvent.change(screen.getByTestId(`cloze-gap-${gapId}`), {
        target: { value: expectedFirst },
      });
    }

    fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
    // Partial credit earned > 0 / 20 (previously 0.0 / 20!)
    const scoreText = screen.getByTestId('controle-blanc-score20').textContent ?? '';
    const match = scoreText.match(/(\d+(?:\.\d+)?)\s*\/\s*20/);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeGreaterThan(0);
    const feedback = screen.getByTestId('dst-cloze-gaps-feedback');
    expect(feedback.textContent).toContain(`${halfCount} / ${allGapEntries.length}`);
  });

  it('F02 + F03 + F05: synthetic DST tests order grading, expectedDisplay on wrong QCM, and q.audio playback + !hasVoice auto-transcript', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const spokenCalls: string[] = [];
    const noVoiceProvider: SpeechProvider = {
      isSupported: () => true,
      getVoices: () => [],
      speak: (u) => {
        spokenCalls.push(u.text);
      },
      cancel: vi.fn(),
      createUtterance: (text) => ({
        text,
        lang: 'en-GB',
        rate: 1,
        pitch: 1,
        voice: null,
        onend: null,
        onerror: null,
      }),
    };
    setSpeechProvider(noVoiceProvider);

    const syntheticDst: DstExam = {
      id: 'syn:dst_audio_order',
      chapterId: 'syn_ch',
      subjectId: 'en',
      title: 'Test DST Audio + Order + QCM',
      desc: 'Synthetic test',
      minutes: 15,
      questions: [
        {
          id: 'syn_q_ord',
          type: 'order',
          section: 'Part 1 — Ordering',
          prompt: 'Put in order',
          items: ['First', 'Second', 'Third', 'Fourth'],
          answer: [0, 1, 2, 3],
          explanation: 'First → Second → Third → Fourth',
          points: 2,
          tier: 2,
          notionId: 'syn.n1',
          chapterId: 'syn_ch',
          subjectId: 'en',
        },
        {
          id: 'syn_q_audio_qcm',
          type: 'qcm',
          prompt: 'Listen and choose',
          audio: { text: 'She went to London yesterday.', lang: 'en', locale: 'en-GB' },
          opts: ['10<sup>2</sup>', '10<sup>3</sup>'],
          answer: 0,
          explanation: 'Good choice',
          points: 2,
          tier: 2,
          notionId: 'syn.n2',
          chapterId: 'syn_ch',
          subjectId: 'en',
        },
      ],
    };

    const synChapter: Chapter = {
      id: 'syn_ch',
      subjectId: 'en',
      level: '4e',
      title: 'Synthetic EN',
      theme: 'Tests',
      defaultNotion: 'syn.n1',
      notions: ['syn.n1', 'syn.n2'],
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
      dsts: [syntheticDst],
      gen: [],
      ngen: 0,
    };

    const customIndex = createContentIndex({
      userPacks: [{ id: 'pack_syn', name: 'Syn', chapters: [synChapter] }],
    });
    mockAppOverride = makeMockAppContext({ contentIndex: customIndex });

    render(React.createElement(ControleBlancView));
    const synCard = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'syn:dst_audio_order')!;
    fireEvent.click(synCard.querySelector('[data-testid="controle-blanc-start-btn"]')!);

    // Audio bar auto-expands transcript when !hasVoice and invokes provider.speak on click
    expect(screen.getByTestId('dst-audio-bar')).toBeTruthy();
    expect(screen.getByTestId('dst-audio-transcript').textContent).toContain(
      'She went to London yesterday.',
    );
    fireEvent.click(screen.getByTestId('dst-audio-play-btn'));
    expect(spokenCalls).toEqual(['She went to London yesterday.']);

    // Answer Q1 (order) in true logical order: First -> Second -> Third -> Fourth
    const clickOrderLabel = (lbl: string) => {
      const btn = [0, 1, 2, 3]
        .map((d) => screen.getByTestId(`order-item-${d}`))
        .find((b) => b.textContent?.includes(lbl))!;
      fireEvent.click(btn);
    };
    clickOrderLabel('First');
    clickOrderLabel('Second');
    clickOrderLabel('Third');
    clickOrderLabel('Fourth');

    // Answer Q2 (QCM) WRONG (choose 10^3 instead of 10^2)
    const wrongOpt = [0, 1]
      .map((d) => screen.getByTestId(`card-option-${d}`))
      .find((b) => b.textContent?.includes('103'))!;
    fireEvent.click(wrongOpt);

    fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
    // 2 / 4 pts = 10.0 / 20
    expect(screen.getByTestId('controle-blanc-score20').textContent).toContain('10.0 / 20');
    const expBox = screen.getByTestId('dst-expected-answer');
    expect(expBox.querySelector('sup')?.textContent).toBe('2');
  });

  it('F05 (hasVoice + bare-string audio + 0.75x speed toggle): collapses transcript until toggled, preserves bare-string q.audio, and flips 0.75x to 1x on first click', () => {
    const spokenCalls: { text: string; lang: string; rate: number }[] = [];
    const voiceProvider: SpeechProvider = {
      isSupported: () => true,
      getVoices: () => [
        { name: 'English GB', lang: 'en-GB', voiceURI: 'en-gb', localService: true },
      ],
      speak: (u) => {
        spokenCalls.push({ text: u.text, lang: u.lang, rate: u.rate });
      },
      cancel: vi.fn(),
      createUtterance: (text) => ({
        text,
        lang: 'en-GB',
        rate: 1,
        pitch: 1,
        voice: null,
        onend: null,
        onerror: null,
      }),
    };
    setSpeechProvider(voiceProvider);
    resetSpeechCache();

    const bareAudioQuestion = {
      id: 'syn_q_bare_audio',
      type: 'qcm' as const,
      prompt: 'Bare string audio question',
      audio: 'Listen carefully to the bare string.',
      opts: ['Yes', 'No'],
      answer: 0,
      explanation: 'Yes',
      points: 1,
      tier: 2 as const,
      notionId: 'syn.n3',
      chapterId: 'syn_ch_voice',
      subjectId: 'en' as const,
    } as unknown as CanonicalQuestion;

    const syntheticDst: DstExam = {
      id: 'syn:dst_voice_bare',
      chapterId: 'syn_ch_voice',
      subjectId: 'en',
      title: 'Test DST Voice + Bare Audio',
      desc: 'Voice test',
      minutes: 10,
      questions: [
        {
          id: 'syn_q_obj_audio',
          type: 'qcm',
          prompt: 'Object spec audio question',
          audio: { text: 'She went to London yesterday.', lang: 'en', locale: 'en-GB' },
          opts: ['London', 'Paris'],
          answer: 0,
          explanation: 'London',
          points: 1,
          tier: 2,
          notionId: 'syn.n1',
          chapterId: 'syn_ch_voice',
          subjectId: 'en',
        },
        bareAudioQuestion,
      ],
    };

    const synChapter: Chapter = {
      id: 'syn_ch_voice',
      subjectId: 'en',
      level: '4e',
      title: 'Synthetic Voice EN',
      theme: 'Tests',
      defaultNotion: 'syn.n1',
      notions: ['syn.n1', 'syn.n3'],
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
      dsts: [syntheticDst],
      gen: [],
      ngen: 0,
    };

    const db = createEmptyDatabase();
    db.settings.speechRate = 0.75;
    const customIndex = createContentIndex({
      userPacks: [{ id: 'pack_voice', name: 'Voice', chapters: [synChapter] }],
    });
    mockAppOverride = makeMockAppContext({ db, contentIndex: customIndex });

    render(React.createElement(ControleBlancView));
    const synCard = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'syn:dst_voice_bare')!;
    fireEvent.click(synCard.querySelector('[data-testid="controle-blanc-start-btn"]')!);

    // Both object-spec AND bare-string q.audio survived prepareQuestion and rendered audio bars
    const bars = screen.getAllByTestId('dst-audio-bar');
    expect(bars.length).toBe(2);

    // With hasVoice: true, transcript is collapsed initially and expands on toggle
    expect(screen.queryByTestId('dst-audio-transcript')).toBeNull();
    const toggleBtns = screen.getAllByRole('button', { name: 'Afficher la transcription' });
    fireEvent.click(toggleBtns[0]!);
    expect(screen.getByTestId('dst-audio-transcript').textContent).toContain(
      'She went to London yesterday.',
    );

    // Clicking play speaks the exact text with initial 0.75 rate
    const playBtns = screen.getAllByTestId('dst-audio-play-btn');
    fireEvent.click(playBtns[0]!);
    expect(spokenCalls.map((c) => c.text)).toEqual(['She went to London yesterday.']);
    expect(spokenCalls[0]!.rate).toBe(0.75);

    // Speed toggle starts at 0,75× (from db.settings.speechRate) and flips to 1× on FIRST click
    const speedBtn = bars[0]!.querySelector('button:nth-of-type(2)') as HTMLButtonElement;
    expect(speedBtn.textContent).toContain('0,75×');
    fireEvent.click(speedBtn);
    expect(speedBtn.textContent).toContain('1×');

    // Bare-string Q2 audio also plays cleanly with derived en-GB locale
    fireEvent.click(playBtns[1]!);
    expect(spokenCalls[1]!.text).toBe('Listen carefully to the bare string.');
    expect(spokenCalls[1]!.lang).toBe('en-GB');
  });

  it('F05 (sticky figures on real 4e DSTs): exact grouping on dst5, dst14, dst2, p_int:dst1, and zero false pin on dst13', () => {
    const index = createContentIndex();
    mockAppOverride = makeMockAppContext({ contentIndex: index });
    render(React.createElement(ControleBlancView));

    const openDst = (dstId: string) => {
      const card = screen
        .getAllByTestId('controle-blanc-card')
        .find((el) => el.getAttribute('data-dst-id') === dstId)!;
      fireEvent.click(card.querySelector('[data-testid="controle-blanc-start-btn"]')!);
    };
    const exitToCatalog = () => {
      fireEvent.click(screen.getByRole('button', { name: /← Tous les contrôles blancs/ }));
    };

    // m4_annales_ie:dst5 -> spans Q1–Q3, NEVER degenerate Q1–Q1
    openDst('m4_annales_ie:dst5');
    const dst5Stickies = screen.getAllByTestId('dst-sticky-fig');
    expect(dst5Stickies.length).toBe(1);
    expect(dst5Stickies[0]!.textContent).toContain('Figure partagée (Q1–Q3)');
    expect(dst5Stickies[0]!.textContent).not.toContain('Q1–Q1');
    exitToCatalog();

    // m4_annales_ie:dst14 -> Exercice 5 inline fig spans Q10–Q12
    openDst('m4_annales_ie:dst14');
    const dst14Stickies = screen.getAllByTestId('dst-sticky-fig');
    expect(dst14Stickies.length).toBe(1);
    expect(dst14Stickies[0]!.textContent).toContain('Figure partagée (Q10–Q12)');
    exitToCatalog();

    // m4_annales_dst:dst2 -> Exercice 3 inline graph spans Q7–Q10
    openDst('m4_annales_dst:dst2');
    const dst2Stickies = screen.getAllByTestId('dst-sticky-fig');
    expect(dst2Stickies.length).toBe(1);
    expect(dst2Stickies[0]!.textContent).toContain('Figure partagée (Q7–Q10)');
    exitToCatalog();

    // m4_annales_ie:dst13 -> Q2 (triangle RST) MUST NOT stick over Q3 (triangle OAB)
    openDst('m4_annales_ie:dst13');
    expect(screen.queryAllByTestId('dst-sticky-fig').length).toBe(0);
    exitToCatalog();

    // p_int:dst1 -> ONLY Q16–Q17 (explicit "cette intensité"), NOT Q4 or Q18–Q22
    openDst('p_int:dst1');
    const p1Stickies = screen.getAllByTestId('dst-sticky-fig');
    expect(p1Stickies.length).toBe(1);
    expect(p1Stickies[0]!.textContent).toContain('Figure partagée (Q16–Q17)');
  });

  it('F04 (Recommencer reset): restarting a cloze DST remounts QuestionInput and resets activeGapKey to gap 1', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const clozeDst: DstExam = {
      id: 'syn:dst_cloze_restart',
      chapterId: 'syn_ch_cloze',
      subjectId: 'en',
      title: 'Cloze Restart Test',
      desc: 'Restart reset test',
      minutes: 10,
      questions: [
        {
          id: 'syn_cloze_q1',
          type: 'cloze',
          prompt: 'Fill both blanks',
          text: 'She {{1}} here and they {{2}} happy.',
          answer: {},
          gaps: {
            '1': { answer: 'was', explanation: 'singular' },
            '2': { answer: 'were', explanation: 'plural' },
          },
          wordBank: ['was', 'were'],
          explanation: 'Past simple',
          points: 2,
          tier: 2,
          notionId: 'syn.c1',
          chapterId: 'syn_ch_cloze',
          subjectId: 'en',
        },
      ],
    };

    const synChapter: Chapter = {
      id: 'syn_ch_cloze',
      subjectId: 'en',
      level: '4e',
      title: 'Cloze Chapter',
      theme: 'Tests',
      defaultNotion: 'syn.c1',
      notions: ['syn.c1'],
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
      dsts: [clozeDst],
      gen: [],
      ngen: 0,
    };

    const customIndex = createContentIndex({
      userPacks: [{ id: 'pack_cloze_r', name: 'ClozeR', chapters: [synChapter] }],
    });
    mockAppOverride = makeMockAppContext({ contentIndex: customIndex });

    render(React.createElement(ControleBlancView));
    const card = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'syn:dst_cloze_restart')!;
    fireEvent.click(card.querySelector('[data-testid="controle-blanc-start-btn"]')!);

    // Focus gap 2, submit, then click "Recommencer"
    fireEvent.focus(screen.getByTestId('cloze-gap-2'));
    fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
    fireEvent.click(screen.getByRole('button', { name: 'Recommencer' }));

    // Clicking chip 0 after restart MUST place into gap 1 (NOT stale gap 2)
    fireEvent.click(screen.getByTestId('cloze-bank-chip-0'));
    expect((screen.getByTestId('cloze-gap-1') as HTMLInputElement).value).not.toBe('');
    expect((screen.getByTestId('cloze-gap-2') as HTMLInputElement).value).toBe('');
  });
});

describe('M1b — ExplorerView & ProgressView surgical RichText fixes (F06)', () => {
  beforeEach(() => {
    mockAppOverride = null;
    resetMemoryFallback();
  });

  afterEach(() => {
    mockAppOverride = null;
    cleanup();
  });

  it('ExplorerView renders real <sup> tags in m_pow methods instead of flattening via plainTitle', async () => {
    render(
      React.createElement(AppProvider, null, React.createElement(ExplorerView)),
    );

    await waitFor(() => {
      expect(screen.getByTestId('explorer-view')).toBeTruthy();
    });

    const powCard = screen
      .getAllByTestId('explorer-chapter-card')
      .find((el) => el.getAttribute('data-chapter-id') === 'm_pow')!;
    fireEvent.click(powCard);

    const detail = screen.getByTestId('explorer-chapter-detail');
    expect(detail.querySelectorAll('sup').length).toBeGreaterThan(0);
    expect(detail.textContent).not.toContain('<sup>');
    expect(screen.getAllByTestId('explorer-method-practice-btn').length).toBeGreaterThan(0);
  });

  it('ProgressView renders real <sup> tags in solidified methods unconditionally and preserves zero /20 invariant', () => {
    const db = createEmptyDatabase();
    const supMethodId = 'syn_pow_ch:m0';
    const synPowChapter: Chapter = {
      id: 'syn_pow_ch',
      subjectId: 'maths',
      level: '4e',
      title: 'Puissances de 10',
      theme: 'Nombres',
      defaultNotion: 'syn.pow',
      notions: ['syn.pow'],
      tagToNotion: {},
      keys: [],
      lesson: [],
      workedExamples: [],
      pitfalls: [],
      laws: [],
      formulas: [],
      synth: {
        rules: [],
        methods: [
          {
            id: supMethodId,
            chapterId: 'syn_pow_ch',
            subjectId: 'maths',
            ifAsked: 'Calculer 10<sup>8</sup> × 10<sup>−3</sup>',
            method: 'Additionner les exposants.',
            trap: 'Ne pas multiplier les exposants.',
          },
        ],
      },
      glossary: [],
      flashcards: [],
      timeline: [],
      questions: [],
      dsts: [],
      gen: [],
      ngen: 0,
    };

    const customIndex = createContentIndex({
      userPacks: [{ id: 'pack_sup', name: 'SupPack', chapters: [synPowChapter] }],
    });

    db.fsrs[supMethodId] = {
      id: supMethodId,
      kind: 'method',
      dueDate: '2026-12-10',
      stability: 3,
      difficulty: 4,
      elapsedDays: 1,
      scheduledDays: 3,
      reps: 2,
      lapses: 0,
      state: 'review',
      lastReviewDate: '2026-12-07',
      overconfidenceCount: 0,
      updatedAt: Date.now(),
    };

    mockAppOverride = makeMockAppContext({ db, contentIndex: customIndex });
    render(React.createElement(ProgressView));

    const section = screen.getByTestId('progress-methods-solidified');
    expect(section.querySelectorAll('li').length).toBeGreaterThan(0);
    // Unconditional assertion: real <sup> DOM nodes rendered, never flattened!
    const supNodes = section.querySelectorAll('sup');
    expect(supNodes.length).toBe(2);
    expect(supNodes[0]!.textContent).toBe('8');
    expect(supNodes[1]!.textContent).toBe('−3');
    expect(section.textContent).not.toContain('<sup>');
    // Hard invariant: zero /20 text anywhere in ProgressView
    expect(screen.getByTestId('progress-view').textContent).not.toMatch(/\/\s*20/);
  });
});

describe('M1b — Iteration 2 remediation regressions (grading, QuestionInput, SessionPlayer)', () => {
  afterEach(() => {
    mockAppOverride = null;
    setSpeechProvider(null);
    resetSpeechCache();
    cleanup();
  });

  it('grading.ts normalizes bare-string q.audio and aligns malformed order _o with resolveDisplayOrder', () => {
    const normEn = normalizeQuestion({
      id: 'bare_en',
      type: 'qcm',
      prompt: 'Listen',
      opts: ['A', 'B'],
      answer: 0,
      explanation: 'A',
      subjectId: 'en',
      audio: '  Hello world.  ',
    });
    expect(normEn.audio).toEqual({ text: 'Hello world.', lang: 'en' });

    const normEs = prepareQuestion({
      id: 'bare_es',
      type: 'qcm',
      prompt: 'Escucha',
      opts: ['A', 'B'],
      answer: 0,
      explanation: 'A',
      subjectId: 'es',
      audio: 'Hola amigos.',
    });
    expect(normEs.audio).toEqual({ text: 'Hola amigos.', lang: 'es' });

    // Malformed _o of matching length ([0, 0, 2, 3] and [0, 1, 2, 99]) must fall back to identity [0, 1, 2, 3]
    const baseOrder = normalizeQuestion({
      id: 'ord_malformed',
      type: 'order',
      prompt: 'Order',
      items: ['A', 'B', 'C', 'D'],
      answer: [0, 1, 2, 3],
      explanation: 'A → B → C → D',
      points: 2,
      tier: 2,
      notionId: 'm.ord',
      chapterId: 'm4_algo',
      subjectId: 'maths',
    });
    const dupPermQ: NormalizedQuestion = { ...baseOrder, _o: [0, 0, 2, 3] };
    const oobPermQ: NormalizedQuestion = { ...baseOrder, _o: [0, 1, 2, 99] };

    const gDup = gradeQuestion(dupPermQ, [0, 1, 2, 3]);
    expect(gDup.correct).toBe(true);
    expect(gDup.earned).toBe(2);

    const gOob = gradeQuestion(oobPermQ, [0, 1, 2, 3]);
    expect(gOob.correct).toBe(true);
    expect(gOob.userDisplay).toContain('D (#4)');
    expect(gOob.userDisplay).not.toContain('— (#4)');
  });

  it('QuestionInput: Cloze DnD onto <input> fires onChange strictly ONCE, inlineFigs option has zero button div, and gapless cloze renders gapSpecKeys inputs', () => {
    // 1. Cloze DnD single-fire onto <input>
    const onChangeSpy = vi.fn();
    const clozeQ = prepareQuestion(
      {
        id: 'cloze_dnd_once',
        type: 'cloze',
        prompt: 'Complete',
        text: 'He {{1}} late and she {{2}} ready.',
        answer: {},
        gaps: {
          '1': { answer: 'was', explanation: 'was' },
          '2': { answer: 'was', explanation: 'was' },
        },
        wordBank: ['was', 'were'],
        explanation: 'Past',
        tier: 2,
        notionId: 'en.past',
        chapterId: 'a_past',
        subjectId: 'en',
      },
      'dnd-once',
    );
    const { unmount } = render(
      React.createElement(QuestionInput, {
        question: clozeQ,
        value: {},
        onChange: onChangeSpy,
      }),
    );
    const dt = makeDragDataTransfer();
    fireEvent.dragStart(screen.getByTestId('cloze-bank-chip-0'), { dataTransfer: dt });
    fireEvent.drop(screen.getByTestId('cloze-gap-2'), { dataTransfer: dt });
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    unmount();

    // 2. QCM option with [[FIG:...]] + inlineFigs renders <svg> with ZERO <div> inside <button>
    const figOptQ: NormalizedQuestion = normalizeQuestion({
      id: 'qcm_fig_opt',
      type: 'qcm',
      prompt: 'Choisis le bon schéma',
      opts: ['Schéma [[FIG:f1]]', 'Autre choix'],
      answer: 0,
      inlineFigs: {
        f1: { $fig: 'FLOW', args: [['Entrée', 'Sortie']] } as SvgAstNode,
      },
      explanation: 'Schéma 1',
      tier: 2,
      notionId: 't.flow',
      chapterId: 't_sys',
      subjectId: 'tech',
    });
    const { container: figContainer, unmount: unmountFig } = render(
      React.createElement(QuestionInput, {
        question: figOptQ,
        value: null,
        onChange: vi.fn(),
      }),
    );
    expect(figContainer.querySelectorAll('button svg').length).toBeGreaterThan(0);
    expect(figContainer.querySelectorAll('button div').length).toBe(0);
    unmountFig();

    // 3. Gapless template with non-empty gaps still renders usable per-gap inputs
    const gaplessQ = normalizeQuestion({
      id: 'cloze_gapless',
      type: 'cloze',
      prompt: 'Plain prompt without gap tokens',
      text: 'Plain text without any gap tokens',
      answer: {},
      gaps: {
        '1': { answer: 'hello', entry: 'greeting' },
        '2': { answer: 'world', entry: 'planet' },
      },
      wordBank: ['hello', 'world'],
      explanation: 'Fallback gaps',
      tier: 2,
      notionId: 'en.g',
      chapterId: 'a_past',
      subjectId: 'en',
    });
    render(
      React.createElement(QuestionInput, {
        question: gaplessQ,
        value: {},
        onChange: vi.fn(),
      }),
    );
    expect(screen.getByTestId('cloze-gap-1')).toBeTruthy();
    expect(screen.getByTestId('cloze-gap-2')).toBeTruthy();
  });

  it('SessionPlayer: locks ConfidenceBar after flashcard flip and calls stopSpeech on card advance, pause, and unmount', () => {
    const cancelSpy = vi.fn();
    const provider: SpeechProvider = {
      isSupported: () => true,
      getVoices: () => [{ name: 'EN', lang: 'en-GB', voiceURI: 'en-gb', localService: true }],
      speak: vi.fn(),
      cancel: cancelSpy,
      createUtterance: (text) => ({
        text,
        lang: 'en-GB',
        rate: 1,
        pitch: 1,
        voice: null,
        onend: null,
        onerror: null,
      }),
    };
    setSpeechProvider(provider);
    resetSpeechCache();

    const cards: AtomicSessionCard[] = [
      {
        id: 'flash_lock_1',
        phase: 'flashcard_recall',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_pow',
        chapterTitle: 'Puissances',
        notionId: 'm.pow',
        flashcard: { front: '10<sup>0</sup> = ?', back: '1' },
        estimatedSec: 45,
      },
      {
        id: 'audio_card_2',
        phase: 'autonomy',
        subjectId: 'en',
        subjectName: 'Anglais',
        chapterId: 'a_past',
        chapterTitle: 'Prétérit',
        notionId: 'en.past',
        question: {
          id: 'sp_audio_q',
          type: 'qcm',
          prompt: 'Listen',
          audio: { text: 'He visited York.', lang: 'en', locale: 'en-GB' },
          opts: ['York', 'Bath'],
          answer: 0,
          explanation: 'York',
          tier: 2,
          notionId: 'en.past',
          chapterId: 'a_past',
          subjectId: 'en',
        },
        estimatedSec: 45,
      },
    ];
    const built: BuiltSession = {
      id: 'sess_lock_speech',
      round: 1,
      date: '2026-12-07',
      hasNotebook: true,
      estimatedMinutes: 2,
      cards,
      subjectsIncluded: ['maths', 'en'],
    };

    const recordCardCompletion = vi.fn();
    const quitSession = vi.fn();
    mockAppOverride = makeMockAppContext({
      recordCardCompletion,
      quitSession,
      activeSession: {
        built,
        currentIndex: 0,
        startedAt: Date.now(),
        completedCards: [],
        finished: false,
      },
    });

    const { rerender, unmount } = render(React.createElement(SessionPlayer));
    // Choose 'guess' before flip, then flip
    fireEvent.click(screen.getByTestId('confidence-guess'));
    fireEvent.click(screen.getByTestId('flashcard-flip-btn'));

    // Confidence buttons MUST now be disabled; clicking 'sure' must NOT change recorded confidence
    const sureBtn = screen.getByTestId('confidence-sure') as HTMLButtonElement;
    expect(sureBtn.disabled).toBe(true);
    fireEvent.click(sureBtn);
    fireEvent.click(screen.getByTestId('flashcard-rate-good'));
    expect(recordCardCompletion).toHaveBeenCalledWith(
      expect.objectContaining({ confidence: 'guess' }),
    );

    // Advance to Card 2 -> stopSpeech called on scrollKey change
    cancelSpy.mockClear();
    mockAppOverride = makeMockAppContext({
      recordCardCompletion,
      quitSession,
      activeSession: {
        built,
        currentIndex: 1,
        startedAt: Date.now(),
        completedCards: [],
        finished: false,
      },
    });
    rerender(React.createElement(SessionPlayer));
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    // Clicking Pause (card-quit-btn) stops speech before calling quitSession
    cancelSpy.mockClear();
    fireEvent.click(screen.getByTestId('card-quit-btn'));
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(quitSession).toHaveBeenCalledTimes(1);

    // Unmounting SessionPlayer stops speech
    cancelSpy.mockClear();
    unmount();
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });
});
