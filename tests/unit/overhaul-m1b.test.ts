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
  questionPoints,
  resolveDisplayOrder,
  score20,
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

let cachedDefaultContentIndex: ReturnType<typeof createContentIndex> | null = null;

function getDefaultContentIndex(): ReturnType<typeof createContentIndex> {
  if (!cachedDefaultContentIndex) {
    cachedDefaultContentIndex = createContentIndex();
  }
  return cachedDefaultContentIndex;
}

function makeMockAppContext(
  overrides: Partial<ReturnType<typeof actualUseApp>> = {},
): ReturnType<typeof actualUseApp> {
  const contentIndex = overrides.contentIndex ?? getDefaultContentIndex();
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
    window.localStorage.clear();
    window.scrollTo = vi.fn();
    resetSpeechCache();
    setSpeechProvider(null);
  });

  afterEach(() => {
    mockAppOverride = null;
    setSpeechProvider(null);
    resetSpeechCache();
    window.localStorage.clear();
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

    // Filter by subject (Français >= 4 DSTs)
    fireEvent.click(screen.getByTestId('controle-blanc-filter-fr'));
    expect(screen.getAllByTestId('controle-blanc-card').length).toBeGreaterThanOrEqual(4);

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

    // Empty-answer submit: F14 in-DOM modal (ZERO window.confirm), cancel aborts, confirm submits
    fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('controle-blanc-confirm-modal')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /continuer/i }));
    expect(screen.queryByTestId('controle-blanc-confirm-modal')).toBeNull();
    expect(screen.queryByTestId('controle-blanc-score20')).toBeNull();

    fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
    fireEvent.click(screen.getByTestId('controle-blanc-confirm-submit'));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('controle-blanc-score20').textContent).toMatch(/\d+\.\d\s*\/\s*20/);
  });

  it('F05: full French essay workflow (source, live word count, interactive rubric pre/post-submit, model/analysis/errors, zero external source.url link)', async () => {

    const { container } = render(
      React.createElement(AppProvider, null, React.createElement(ControleBlancView)),
    );

    await waitFor(() => {
      expect(screen.getAllByTestId('controle-blanc-card').length).toBeGreaterThan(0);
    });

    const essayCard = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'f_paragraphe_argumente_202611:dst0')!;
    fireEvent.click(essayCard.querySelector('[data-testid="controle-blanc-start-btn"]')!);

    const realDst = getDefaultContentIndex().getChapter('f_paragraphe_argumente_202611')!.dsts[0]!;
    const essayIdx = realDst.questions.findIndex((q) => q.type === 'essay');
    expect(essayIdx).toBeGreaterThanOrEqual(0);
    const essayQ = realDst.questions[essayIdx]!;
    const rubric = essayQ.rubric ?? [];
    expect(rubric.length).toBeGreaterThanOrEqual(3);
    const totalDstPts = realDst.questions.reduce((acc, q) => acc + questionPoints(q), 0);
    expect(totalDstPts).toBeGreaterThan(0);

    // Source rendered with no external <a> links
    const sourceBoxes = screen.getAllByTestId('essay-source');
    expect(sourceBoxes.length).toBeGreaterThanOrEqual(1);
    for (const sourceBox of sourceBoxes) {
      expect(sourceBox.textContent?.length).toBeGreaterThan(50);
      expect(sourceBox.querySelectorAll('a[href^="http"]').length).toBe(0);
    }

    // Live word count updates via countWords + evaluateWordCountStatus
    const textarea = container.querySelector(
      'textarea[data-testid="card-text-input"]',
    ) as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();
    const targetWords = Math.max(20, (essayQ.minWords ?? 150) + 10);
    const wordsText = Array.from({ length: targetWords }, (_, i) => `mot${i}`).join(' ');
    fireEvent.change(textarea, { target: { value: wordsText } });
    expect(screen.getByTestId('essay-word-count').textContent).toContain(String(targetWords));

    // Score rubric criteria before submit: pick floor(max) - 1 on each criterion so crit 0 can increase by +1
    const selectCrit = (cIdx: number, scoreStr: string) => {
      const group = screen.getByTestId(`essay-rubric-crit-${essayIdx}-${cIdx}`);
      const btn = Array.from(group.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === scoreStr,
      )!;
      expect(btn, `criterion ${cIdx} button ${scoreStr}`).toBeDefined();
      fireEvent.click(btn);
    };

    let initialSum = 0;
    rubric.forEach((crit, cIdx) => {
      const chosen = Math.max(0, Math.floor(crit.max) - 1);
      initialSum += chosen;
      selectCrit(cIdx, String(chosen));
    });

    const expectedInitialScore = score20(initialSum, totalDstPts);
    fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
    const confirmFr = screen.queryByTestId('controle-blanc-confirm-submit');
    if (confirmFr) fireEvent.click(confirmFr);
    expect(screen.getByTestId('controle-blanc-score20').textContent).toContain(
      `${expectedInitialScore.toFixed(1)} / 20`,
    );
    expect(screen.getByTestId('essay-model')).toBeTruthy();
    expect(screen.getByTestId('essay-analysis')).toBeTruthy();
    expect(screen.getByTestId('essay-errors')).toBeTruthy();

    // Update rubric criterion 0 after submit -> recomputes live score upward
    const firstMax = Math.floor(rubric[0]!.max);
    const firstInitial = Math.max(0, firstMax - 1);
    const updatedSum = initialSum - firstInitial + firstMax;
    const expectedUpdatedScore = score20(updatedSum, totalDstPts);
    expect(expectedUpdatedScore).toBeGreaterThan(expectedInitialScore);
    selectCrit(0, String(firstMax));
    expect(screen.getByTestId('controle-blanc-score20').textContent).toContain(
      `${expectedUpdatedScore.toFixed(1)} / 20`,
    );
    expect(screen.getAllByText('Enregistrer ma note actualisée').length).toBeGreaterThan(0);
  });

  it('F05 synthetic 1-question essay DST: singular "1 question" grammar and exact 15.0 / 20 -> 16.0 / 20 rubric flow', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    const synDst: DstExam = {
      id: 'syn_single_essay:dst0',
      chapterId: 'syn_single_essay',
      subjectId: 'fr',
      title: 'Rédaction synthétique 1 question',
      desc: 'Test synthétique 1 question',
      minutes: 45,
      questions: [
        {
          id: 'syn_single_essay:d0:q0',
          type: 'essay',
          prompt: 'Rédige un paragraphe argumenté sur la liberté de la presse.',
          answer: '',
          points: 20,
          minWords: 150,
          maxWords: 220,
          source: {
            author: 'Émile Zola',
            work: 'Articles de presse',
            text: 'La presse libre éclaire les citoyens et nourrit le débat démocratique dans la cité moderne.',
            url: 'https://example.com/should-not-link',
          },
          rubric: [
            { label: 'Thèse claire', max: 4 },
            { label: 'Arguments pertinents', max: 5 },
            { label: 'Exemples précis', max: 5 },
            { label: 'Connecteurs logiques', max: 3 },
            { label: 'Orthographe et syntaxe', max: 3 },
          ],
          model: 'Modèle complet de paragraphe argumenté démontrant la valeur de la presse libre.',
          analysis: ['Introduction avec thèse explicite', 'Deux arguments illustrés'],
          errors: ['Oublier les connecteurs logiques'],
          explanation: '',
          tier: 3,
          notionId: 'fr.4.gram_phrases',
          chapterId: 'syn_single_essay',
          subjectId: 'fr',
        },
      ],
    };

    const synChapter: Chapter = {
      id: 'syn_single_essay',
      subjectId: 'fr',
      level: '4e',
      title: 'Paragraphe argumenté synthétique',
      theme: 'Tests',
      defaultNotion: 'fr.4.gram_phrases',
      notions: ['fr.4.gram_phrases'],
      tagToNotion: {},
      lesson: [],
      keys: [],
      workedExamples: [],
      pitfalls: [],
      laws: [],
      formulas: [],
      flashcards: [],
      glossary: [],
      timeline: [],
      synth: { rules: [], methods: [] },
      questions: [],
      dsts: [synDst],
      gen: [],
      ngen: 0,
    };

    const customIndex = createContentIndex({
      userPacks: [{ id: 'pack_syn_essay', name: 'Pack Synthétique', chapters: [synChapter] }],
    });
    mockAppOverride = makeMockAppContext({ contentIndex: customIndex });

    const { container } = render(React.createElement(ControleBlancView));
    const synCard = screen
      .getAllByTestId('controle-blanc-card')
      .find((el) => el.getAttribute('data-dst-id') === 'syn_single_essay:dst0')!;
    expect(synCard).toBeDefined();
    // Singular "1 question" on catalog card
    expect(synCard.textContent).toContain('1 question');
    expect(synCard.textContent).not.toContain('1 questions');

    fireEvent.click(synCard.querySelector('[data-testid="controle-blanc-start-btn"]')!);

    // Singular "1 question" in active DST header (NOT "1 questions")
    expect(screen.getByTestId('controle-blanc-view').textContent).toContain('1 question');
    expect(screen.getByTestId('controle-blanc-view').textContent).not.toContain('1 questions');

    // Source box renders without external <a> link even when source.url is provided
    const sourceBox = screen.getByTestId('essay-source');
    expect(sourceBox.querySelectorAll('a[href^="http"]').length).toBe(0);

    const textarea = container.querySelector(
      'textarea[data-testid="card-text-input"]',
    ) as HTMLTextAreaElement;
    const words160 = Array.from({ length: 160 }, (_, i) => `mot${i}`).join(' ');
    fireEvent.change(textarea, { target: { value: words160 } });
    expect(screen.getByTestId('essay-word-count').textContent).toContain('160');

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
    const confirmCloze = screen.queryByTestId('controle-blanc-confirm-submit');
    if (confirmCloze) fireEvent.click(confirmCloze);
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

  it('F05 (sticky figures on real 4e DSTs): exact grouping on dst5, dst14, dst2, p_int:dst1, and zero false pin on dst13', { timeout: 15000 }, () => {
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

    // Focus gap 2, submit via custom modal, then click "Recommencer"
    fireEvent.focus(screen.getByTestId('cloze-gap-2'));
    fireEvent.click(screen.getByTestId('controle-blanc-submit-btn'));
    fireEvent.click(screen.getByTestId('controle-blanc-confirm-submit'));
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

describe('M1B Upgrade — F02 Feedback Dedup, F07 Enter Shortcut & Guards, F03 m_5e Data', () => {
  beforeEach(() => {
    mockAppOverride = null;
    window.scrollTo = vi.fn();
  });

  afterEach(() => {
    mockAppOverride = null;
    cleanup();
    vi.restoreAllMocks();
  });

  function mountSession(
    cards: AtomicSessionCard[],
    opts: {
      currentIndex?: number;
      finished?: boolean;
      recordCardCompletion?: ReturnType<typeof vi.fn>;
      advanceSessionCard?: ReturnType<typeof vi.fn>;
      launchRound2?: ReturnType<typeof vi.fn>;
      quitSession?: ReturnType<typeof vi.fn>;
    } = {},
  ) {
    const recordCardCompletion = opts.recordCardCompletion ?? vi.fn();
    const advanceSessionCard = opts.advanceSessionCard ?? vi.fn();
    const launchRound2 = opts.launchRound2 ?? vi.fn();
    const quitSession = opts.quitSession ?? vi.fn();
    const built: BuiltSession = {
      id: 'sess_m1b_upgrade',
      round: 1,
      date: '2026-12-08',
      hasNotebook: true,
      estimatedMinutes: 5,
      cards,
      subjectsIncluded: ['maths'],
    };
    mockAppOverride = makeMockAppContext({
      recordCardCompletion,
      advanceSessionCard,
      launchRound2,
      quitSession,
      activeSession: {
        built,
        currentIndex: opts.currentIndex ?? 0,
        startedAt: Date.now(),
        completedCards: [],
        finished: opts.finished ?? false,
      },
    });
    const rendered = render(React.createElement(SessionPlayer));
    return { ...rendered, recordCardCompletion, advanceSessionCard, launchRound2, quitSession };
  }

  it('F02: wrong answer without targeted diagnostic renders card-diagnostic once with zero duplicate explanation', () => {
    const explanationText = 'Explication unique de la règle des fractions équivalentes.';
    mountSession([
      {
        id: 'f02_generic_wrong',
        phase: 'amorce',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_frac',
        chapterTitle: 'Fractions',
        notionId: 'm.4.frac',
        question: {
          id: 'q_f02_generic',
          type: 'text',
          prompt: 'Quelle capitale est en France ?',
          answer: 'Paris',
          explanation: explanationText,
          tier: 1,
          notionId: 'm.4.frac',
          chapterId: 'm_frac',
          subjectId: 'maths',
        },
        estimatedSec: 45,
      },
    ]);

    fireEvent.change(screen.getByTestId('card-text-input'), { target: { value: 'Madrid' } });
    fireEvent.click(screen.getByTestId('card-submit-btn'));

    const diag = screen.getByTestId('card-diagnostic');
    expect(diag.textContent).toContain(explanationText);

    const feedbackText = screen.getByTestId('card-feedback').textContent ?? '';
    const occurrences = feedbackText.split(explanationText).length - 1;
    expect(occurrences).toBe(1);
    expect(feedbackText).not.toMatch(/\/20|sur 20/i);
  });

  it('F02: wrong answer WITH distinct targeted diagnostic renders BOTH card-diagnostic and explanation', () => {
    const explanationText = 'Pour multiplier deux nombres de même signe, le résultat est positif.';
    mountSession([
      {
        id: 'f02_distinct_diag',
        phase: 'amorce',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_rel',
        chapterTitle: 'Relatifs',
        notionId: 'm.4.rel_mul_div',
        question: {
          id: 'q_f02_sign',
          type: 'num',
          prompt: 'Calcule (−3) × (−4)',
          answer: 12,
          tolerance: 0,
          explanation: explanationText,
          tier: 1,
          notionId: 'm.4.rel_mul_div',
          chapterId: 'm_rel',
          subjectId: 'maths',
        },
        estimatedSec: 45,
      },
    ]);

    // −12 triggers the sign_error misconception detector (distinct from explanationText)
    fireEvent.change(screen.getByTestId('card-text-input'), { target: { value: '-12' } });
    fireEvent.click(screen.getByTestId('card-submit-btn'));

    const diagText = screen.getByTestId('card-diagnostic').textContent ?? '';
    const feedbackText = screen.getByTestId('card-feedback').textContent ?? '';
    expect(diagText.length).toBeGreaterThan(10);
    expect(diagText).not.toContain(explanationText);
    expect(feedbackText).toContain(explanationText);
  });

  it('F02: HTML/whitespace/punctuation-equivalent diagnostic and explanation are deduplicated cleanly', () => {
    mountSession([
      {
        id: 'f02_html_equiv',
        phase: 'amorce',
        subjectId: 'en',
        subjectName: 'Anglais',
        chapterId: 'a_past',
        chapterTitle: 'Prétérit',
        notionId: 'en.4.past',
        question: {
          id: 'q_f02_html',
          type: 'text',
          prompt: 'Past simple of go',
          answer: 'went',
          explanation: 'Le prétérit de <b>go</b> est <i>went</i>.',
          typicalErrors: {
            goed: '  Le   prétérit de go est went ! ',
          },
          tier: 1,
          notionId: 'en.4.past',
          chapterId: 'a_past',
          subjectId: 'en',
        },
        estimatedSec: 45,
      },
    ]);

    fireEvent.change(screen.getByTestId('card-text-input'), { target: { value: 'goed' } });
    fireEvent.click(screen.getByTestId('card-submit-btn'));

    const diag = screen.getByTestId('card-diagnostic');
    expect(diag.textContent).toContain('went');

    const feedbackText = screen.getByTestId('card-feedback').textContent ?? '';
    const matches = feedbackText.match(/prétérit de go est went/gi) ?? [];
    expect(matches.length).toBe(1);
  });

  it('F02: wrong answer with empty explanation renders fallback diagnostic and ZERO vacuous filler', () => {
    mountSession([
      {
        id: 'f02_empty_exp',
        phase: 'amorce',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_5e',
        chapterTitle: 'Rappels',
        notionId: 'm.4.rappel5e_arith',
        question: {
          id: 'q_f02_empty',
          type: 'text',
          prompt: 'Capitale du Japon ?',
          answer: 'Tokyo',
          explanation: '',
          tier: 1,
          notionId: 'm.4.rappel5e_arith',
          chapterId: 'm_5e',
          subjectId: 'maths',
        },
        estimatedSec: 45,
      },
    ]);

    fireEvent.change(screen.getByTestId('card-text-input'), { target: { value: 'Kyoto' } });
    fireEvent.click(screen.getByTestId('card-submit-btn'));

    const diag = screen.getByTestId('card-diagnostic');
    expect(diag.textContent?.trim().length).toBeGreaterThan(10);
    expect(screen.getByTestId('card-feedback').textContent).not.toContain(
      'Voici le point clé à retenir.',
    );
  });

  it('F02: correct answer renders explanation once without card-diagnostic', () => {
    mountSession([
      {
        id: 'f02_correct',
        phase: 'amorce',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_5e',
        chapterTitle: 'Rappels',
        notionId: 'm.4.rappel5e_arith',
        question: {
          id: 'q_f02_ok',
          type: 'text',
          prompt: '2 + 2 = ?',
          answer: '4',
          explanation: 'Deux plus deux font quatre.',
          tier: 1,
          notionId: 'm.4.rappel5e_arith',
          chapterId: 'm_5e',
          subjectId: 'maths',
        },
        estimatedSec: 45,
      },
    ]);

    fireEvent.change(screen.getByTestId('card-text-input'), { target: { value: '4' } });
    fireEvent.click(screen.getByTestId('card-submit-btn'));

    expect(screen.queryByTestId('card-diagnostic')).toBeNull();
    expect(screen.getByTestId('card-feedback').textContent).toContain('Deux plus deux font quatre.');
  });

  it('F02: wrong answer with whitespace-only explanation falls back to non-empty diagnostic message', () => {
    mountSession([
      {
        id: 'f02_ws_exp',
        phase: 'amorce',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_5e',
        chapterTitle: 'Rappels',
        notionId: 'm.4.rappel5e_arith',
        question: {
          id: 'q_f02_ws_exp',
          type: 'text',
          prompt: 'Capitale du Japon ?',
          answer: 'Tokyo',
          explanation: '   ',
          tier: 1,
          notionId: 'm.4.rappel5e_arith',
          chapterId: 'm_5e',
          subjectId: 'maths',
        },
        estimatedSec: 45,
      },
    ]);

    fireEvent.change(screen.getByTestId('card-text-input'), { target: { value: 'Kyoto' } });
    fireEvent.click(screen.getByTestId('card-submit-btn'));

    const diag = screen.getByTestId('card-diagnostic');
    expect(diag.textContent).toContain('Regarde bien la méthode ci-dessus');
    const bodyText = (diag.textContent ?? '').replace('Diagnostic ciblé', '').trim();
    expect(bodyText.length).toBeGreaterThan(20);
  });

  it('F02: wrong answer with HTML/entity-only explanation falls back to non-empty diagnostic message', () => {
    mountSession([
      {
        id: 'f02_html_empty_exp',
        phase: 'amorce',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_5e',
        chapterTitle: 'Rappels',
        notionId: 'm.4.rappel5e_arith',
        question: {
          id: 'q_f02_html_empty_exp',
          type: 'text',
          prompt: 'Capitale du Japon ?',
          answer: 'Tokyo',
          explanation: '<b>  &nbsp; </b>',
          tier: 1,
          notionId: 'm.4.rappel5e_arith',
          chapterId: 'm_5e',
          subjectId: 'maths',
        },
        estimatedSec: 45,
      },
    ]);

    fireEvent.change(screen.getByTestId('card-text-input'), { target: { value: 'Kyoto' } });
    fireEvent.click(screen.getByTestId('card-submit-btn'));

    const diag = screen.getByTestId('card-diagnostic');
    expect(diag.textContent).toContain('Regarde bien la méthode ci-dessus');
    const bodyText = (diag.textContent ?? '').replace('Diagnostic ciblé', '').trim();
    expect(bodyText.length).toBeGreaterThan(20);
  });

  it('F02: whitespace-only typicalErrors diagnostic does not shadow real explanation and produces zero duplication', () => {
    const realExplanation = 'Paris est la capitale de la France.';
    mountSession([
      {
        id: 'f02_ws_typical',
        phase: 'amorce',
        subjectId: 'hg',
        subjectName: 'Histoire-Géo',
        chapterId: 'g_urb',
        chapterTitle: 'Urbanisation',
        notionId: 'hg.4.urb',
        question: {
          id: 'q_f02_ws_typical',
          type: 'text',
          prompt: 'Capitale de la France ?',
          answer: 'Paris',
          explanation: realExplanation,
          typicalErrors: {
            lyon: '   ',
          },
          tier: 1,
          notionId: 'hg.4.urb',
          chapterId: 'g_urb',
          subjectId: 'hg',
        },
        estimatedSec: 45,
      },
    ]);

    fireEvent.change(screen.getByTestId('card-text-input'), { target: { value: 'Lyon' } });
    fireEvent.click(screen.getByTestId('card-submit-btn'));

    const diag = screen.getByTestId('card-diagnostic');
    expect(diag.textContent).toContain(realExplanation);
    const feedbackText = screen.getByTestId('card-feedback').textContent ?? '';
    expect(feedbackText.split(realExplanation).length - 1).toBe(1);
  });

  it('F02: correct answer with whitespace-only explanation falls back to "Bonne réponse !"', () => {
    mountSession([
      {
        id: 'f02_correct_ws',
        phase: 'amorce',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_5e',
        chapterTitle: 'Rappels',
        notionId: 'm.4.rappel5e_arith',
        question: {
          id: 'q_f02_correct_ws',
          type: 'text',
          prompt: '2 + 2 = ?',
          answer: '4',
          explanation: '   ',
          tier: 1,
          notionId: 'm.4.rappel5e_arith',
          chapterId: 'm_5e',
          subjectId: 'maths',
        },
        estimatedSec: 45,
      },
    ]);

    fireEvent.change(screen.getByTestId('card-text-input'), { target: { value: '4' } });
    fireEvent.click(screen.getByTestId('card-submit-btn'));

    expect(screen.queryByTestId('card-diagnostic')).toBeNull();
    expect(screen.getByTestId('card-feedback').textContent).toContain('Bonne réponse !');
  });

  it('F07: Enter submits then second Enter advances once, with anti-double-submit and anti-double-skip guards', () => {
    const { recordCardCompletion, advanceSessionCard } = mountSession([
      {
        id: 'f07_num_1',
        phase: 'amorce',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_rel',
        chapterTitle: 'Relatifs',
        notionId: 'm.4.rel_add_sub',
        question: {
          id: 'q_f07_num',
          type: 'num',
          prompt: 'Calcule 6 + 4',
          answer: 10,
          tolerance: 0,
          explanation: '6 + 4 = 10',
          tier: 1,
          notionId: 'm.4.rel_add_sub',
          chapterId: 'm_rel',
          subjectId: 'maths',
        },
        estimatedSec: 45,
      },
    ]);

    const input = screen.getByTestId('card-text-input') as HTMLInputElement;
    // Empty input -> Enter is a no-op
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(recordCardCompletion).toHaveBeenCalledTimes(0);

    fireEvent.change(input, { target: { value: '10' } });

    // Rapid duplicate Enter before React commits rerender -> submits strictly ONCE and does NOT advance
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(recordCardCompletion).toHaveBeenCalledTimes(1);
    expect(advanceSessionCard).toHaveBeenCalledTimes(0);
    expect(screen.getByTestId('card-feedback')).toBeTruthy();

    // After feedback renders: Enter advances ONCE; rapid duplicate Enter blocked by advancedCardKeyRef
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(advanceSessionCard).toHaveBeenCalledTimes(1);
  });

  it('F07: Enter respects repeat, isComposing, modifiers, textarea, select, and focused action buttons (zero double-fire)', () => {
    // 1. Modifiers, repeat, isComposing, and focused submit/quit/next buttons on an amorce card
    const { recordCardCompletion, advanceSessionCard, unmount } = mountSession([
      {
        id: 'f07_guards_1',
        phase: 'amorce',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_rel',
        chapterTitle: 'Relatifs',
        notionId: 'm.4.rel_add_sub',
        question: {
          id: 'q_f07_guards',
          type: 'text',
          prompt: 'Symbole du fer ?',
          answer: 'Fe',
          explanation: 'Fe pour ferrum.',
          tier: 1,
          notionId: 'm.4.rel_add_sub',
          chapterId: 'm_rel',
          subjectId: 'maths',
        },
        estimatedSec: 45,
      },
    ]);

    const input = screen.getByTestId('card-text-input');
    fireEvent.change(input, { target: { value: 'Fe' } });

    // Ignored modifiers / repeat / IME
    fireEvent.keyDown(input, { key: 'Enter', repeat: true });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
    fireEvent.keyDown(input, { key: 'Enter', altKey: true });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(recordCardCompletion).toHaveBeenCalledTimes(0);

    // Focused card-quit-btn & card-submit-btn MUST be ignored by the global Enter listener
    const quitBtn = screen.getByTestId('card-quit-btn');
    quitBtn.focus();
    fireEvent.keyDown(quitBtn, { key: 'Enter' });
    expect(recordCardCompletion).toHaveBeenCalledTimes(0);

    const submitBtn = screen.getByTestId('card-submit-btn');
    submitBtn.focus();
    fireEvent.keyDown(submitBtn, { key: 'Enter' });
    expect(recordCardCompletion).toHaveBeenCalledTimes(0);

    // Clicking submit works once, then focused card-next-btn is ignored by global keydown
    fireEvent.click(submitBtn);
    expect(recordCardCompletion).toHaveBeenCalledTimes(1);
    const nextBtn = screen.getByTestId('card-next-btn');
    nextBtn.focus();
    fireEvent.keyDown(nextBtn, { key: 'Enter' });
    expect(advanceSessionCard).toHaveBeenCalledTimes(0);
    unmount();

    // 2. Enabled <textarea> (essay) MUST ignore Enter
    const essayRun = mountSession([
      {
        id: 'f07_essay',
        phase: 'amorce',
        subjectId: 'fr',
        subjectName: 'Français',
        chapterId: 'f_recit',
        chapterTitle: 'Récit',
        notionId: 'fr.4.recit',
        question: {
          id: 'q_f07_essay',
          type: 'essay',
          prompt: 'Rédige deux phrases.',
          answer: '',
          rubric: [{ label: 'Clarté', max: 5 }],
          explanation: 'Bien structurer.',
          tier: 2,
          notionId: 'fr.4.recit',
          chapterId: 'f_recit',
          subjectId: 'fr',
        },
        estimatedSec: 60,
      },
    ]);
    const textarea = screen.getByTestId('card-text-input');
    fireEvent.change(textarea, { target: { value: 'Première phrase.' } });
    textarea.focus();
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(essayRun.recordCardCompletion).toHaveBeenCalledTimes(0);
    essayRun.unmount();

    // 3. Enabled <select> (match) MUST ignore Enter
    const matchRun = mountSession([
      {
        id: 'f07_match',
        phase: 'amorce',
        subjectId: 'phys',
        subjectName: 'Physique',
        chapterId: 'p_tens',
        chapterTitle: 'Tension',
        notionId: 'p.4.tens',
        question: {
          id: 'q_f07_match',
          type: 'match',
          prompt: 'Associe chaque grandeur à son unité.',
          items: [
            ['Tension', 'Volt'],
            ['Intensité', 'Ampère'],
          ],
          answer: ['Volt', 'Ampère'],
          explanation: 'U en V, I en A.',
          tier: 1,
          notionId: 'p.4.tens',
          chapterId: 'p_tens',
          subjectId: 'phys',
        },
        estimatedSec: 45,
      },
    ]);
    const selects = matchRun.container.querySelectorAll('select');
    expect(selects.length).toBe(2);
    fireEvent.change(selects[0]!, { target: { value: 'Volt' } });
    (selects[0] as HTMLSelectElement).focus();
    fireEvent.keyDown(selects[0]!, { key: 'Enter' });
    expect(matchRun.recordCardCompletion).toHaveBeenCalledTimes(0);
    matchRun.unmount();
  });

  it('F07: autonomy requires confidence before Enter submits, and selected confidence button (aria-pressed=true) submits on Enter', () => {
    const { recordCardCompletion } = mountSession([
      {
        id: 'f07_autonomy',
        phase: 'autonomy',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_pow',
        chapterTitle: 'Puissances',
        notionId: 'm.4.pow',
        question: {
          id: 'q_f07_auto',
          type: 'num',
          prompt: 'Calcule 2³',
          answer: 8,
          tolerance: 0,
          explanation: '2 × 2 × 2 = 8',
          tier: 2,
          notionId: 'm.4.pow',
          chapterId: 'm_pow',
          subjectId: 'maths',
        },
        estimatedSec: 45,
      },
    ]);

    const input = screen.getByTestId('card-text-input');
    fireEvent.change(input, { target: { value: '8' } });

    // Missing confidence -> Enter does NOT submit
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(recordCardCompletion).toHaveBeenCalledTimes(0);

    // Unselected confidence button focused -> Enter does NOT submit (native select only)
    const hesitantBtn = screen.getByTestId('confidence-hesitant');
    hesitantBtn.focus();
    fireEvent.keyDown(hesitantBtn, { key: 'Enter' });
    expect(recordCardCompletion).toHaveBeenCalledTimes(0);

    // Click confidence-hesitant -> aria-pressed="true" + retains focus -> Enter submits cleanly!
    fireEvent.click(hesitantBtn);
    expect(hesitantBtn.getAttribute('aria-pressed')).toBe('true');
    hesitantBtn.focus();
    fireEvent.keyDown(hesitantBtn, { key: 'Enter' });
    expect(recordCardCompletion).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('card-feedback')).toBeTruthy();
  });

  it('F07: fading partial vs complete blanks, worked_example single advance, flashcard_recall never auto-rates, recap no-op', () => {
    // 1. Fading card with 2 blanks
    const fadingRun = mountSession([
      {
        id: 'f07_fading',
        phase: 'fading',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_pyth',
        chapterTitle: 'Pythagore',
        notionId: 'm.4.pyth',
        fadingCard: {
          id: 'fade_test',
          chapterId: 'm_pyth',
          subjectId: 'maths',
          notionId: 'm.4.pyth',
          methodId: 'm_pyth:m0',
          title: 'Complète Pythagore',
          tier: 1,
          problemStatement: 'Triangle ABC rectangle en A, AB = 3, AC = 4.',
          steps: [
            { mode: 'shown', label: 'Formule', content: 'BC² = AB² + AC²' },
            { mode: 'faded', label: 'Calcul', content: 'BC² = {{1}} + {{2}}' },
          ],
          blanks: {
            '1': { expected: '9', numeric: true, hint: '3²', explanation: '3² = 9' },
            '2': { expected: '16', numeric: true, hint: '4²', explanation: '4² = 16' },
          },
          workedExampleSummary: 'BC² = 9 + 16 = 25 donc BC = 5.',
          trapReminder: 'Ne pas oublier la racine carrée.',
        },
        estimatedSec: 50,
      },
    ]);
    const blankInputs = fadingRun.container.querySelectorAll('input[type="text"]');
    expect(blankInputs.length).toBe(2);
    // Partial fill -> Enter ignored
    fireEvent.change(blankInputs[0]!, { target: { value: '9' } });
    fireEvent.keyDown(blankInputs[0]!, { key: 'Enter' });
    expect(fadingRun.recordCardCompletion).toHaveBeenCalledTimes(0);
    // Complete fill -> Enter submits -> second Enter advances once
    fireEvent.change(blankInputs[1]!, { target: { value: '16' } });
    fireEvent.keyDown(blankInputs[1]!, { key: 'Enter' });
    expect(fadingRun.recordCardCompletion).toHaveBeenCalledTimes(1);
    expect(fadingRun.advanceSessionCard).toHaveBeenCalledTimes(0);
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(fadingRun.advanceSessionCard).toHaveBeenCalledTimes(1);
    fadingRun.unmount();

    // 2. Worked example card -> Enter continues once, duplicate blocked
    const weRun = mountSession([
      {
        id: 'f07_we',
        phase: 'worked_example',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_5e',
        chapterTitle: 'Rappels',
        notionId: 'm.4.rappel5e_arith',
        workedExample: {
          title: 'Rappels PGCD',
          ifAsked: 'Simplifier une fraction',
          methodSteps: 'Diviser par le PGCD.',
          exampleHtml: '84/126 = 2/3',
          trap: 'Ne pas soustraire.',
        },
        estimatedSec: 40,
      },
    ]);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(weRun.recordCardCompletion).toHaveBeenCalledTimes(1);
    expect(weRun.advanceSessionCard).toHaveBeenCalledTimes(1);
    weRun.unmount();

    // 3. Flashcard recall -> flips only when confidence selected, NEVER auto-rates after flip
    const flashRun = mountSession([
      {
        id: 'f07_flash',
        phase: 'flashcard_recall',
        subjectId: 'maths',
        subjectName: 'Maths',
        chapterId: 'm_pow',
        chapterTitle: 'Puissances',
        notionId: 'm.4.pow',
        flashcard: { front: '10⁰ = ?', back: '1' },
        estimatedSec: 30,
      },
    ]);
    // No confidence -> Enter ignored
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(screen.queryByTestId('flashcard-back')).toBeNull();
    // Select confidence -> Enter flips card
    const sureBtn = screen.getByTestId('confidence-sure');
    fireEvent.click(sureBtn);
    sureBtn.focus();
    fireEvent.keyDown(sureBtn, { key: 'Enter' });
    expect(screen.getByTestId('flashcard-back')).toBeTruthy();
    // Flipped -> Enter MUST NOT auto-rate!
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(flashRun.recordCardCompletion).toHaveBeenCalledTimes(0);
    expect(flashRun.advanceSessionCard).toHaveBeenCalledTimes(0);
    flashRun.unmount();

    // 4. Finished session recap -> Enter is a no-op
    const recapRun = mountSession([], { finished: true });
    expect(screen.getByTestId('session-recap')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(recapRun.launchRound2).toHaveBeenCalledTimes(0);
    expect(recapRun.quitSession).toHaveBeenCalledTimes(0);
    recapRun.unmount();
  });

  it('F03: m_5e methods m0..m3 have topic-appropriate examples and m_5e:m3 links to circle worked example m_5e:ok5', () => {
    const idx = createContentIndex();
    const m5e = idx.getChapter('m_5e');
    expect(m5e).toBeDefined();

    const byId = new Map(m5e!.synth.methods.map((m) => [m.id, m]));
    const m0 = byId.get('m_5e:m0')!;
    const m1 = byId.get('m_5e:m1')!;
    const m2 = byId.get('m_5e:m2')!;
    const m3 = byId.get('m_5e:m3')!;
    expect(m0).toBeDefined();
    expect(m1).toBeDefined();
    expect(m2).toBeDefined();
    expect(m3).toBeDefined();

    // m0: PGCD / irreducible fraction (zero off-topic signed addition −4 + 9)
    expect(m0.method).not.toContain('−4 + 9');
    expect(m0.method).not.toContain('12 − 3 × 2');
    expect(m0.method).toContain('PGCD(84, 126)');
    expect(m0.method).toContain('2/3');
    expect(m0.workedExampleId).toBe('m_5e:ok0');

    // m1: comparing fractions (zero off-topic triangle angles)
    expect(m1.method).not.toContain('180°');
    expect(m1.method).toContain('15/18');
    expect(m1.method).toContain('14/18');
    expect(m1.workedExampleId).toBe('m_5e:ok1');

    // m2: parallel lines via alternate-interior angles (zero off-topic coordinate symmetry)
    expect(m2.method).not.toContain('A(2 ; 3)');
    expect(m2.method).toContain('52°');
    expect(m2.method).toContain('(d₁) // (d₂)');
    expect(m2.workedExampleId).toBe('m_5e:ok3');

    // m3: circle perimeter/area/volume + workedExampleId === 'm_5e:ok5'
    expect(m3.method).not.toContain('(8 × 5) ÷ 2');
    expect(m3.method).toContain('diamètre 10 cm');
    expect(m3.method).toContain('31,4 cm');
    expect(m3.method).toContain('78,5 cm²');
    expect(m3.workedExampleId).toBe('m_5e:ok5');

    const ok5 = m5e!.workedExamples.find((w) => w.id === 'm_5e:ok5');
    expect(ok5).toBeDefined();
    expect(ok5!.lessonIndex).toBe(5);
    expect(ok5!.heading).toContain('Périmètres, aires, volumes');
    expect(ok5!.html).toContain('31,4 cm');
    expect(ok5!.html).toContain('78,5 cm²');
    expect(ok5!.html).toContain('314,2 cm³');
  });
});

