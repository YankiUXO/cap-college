import 'fake-indexeddb/auto';
import React from 'react';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createContentIndex } from '../../src/core/content-index';
import type { Chapter, GradePack, SvgAstNode } from '../../src/core/types';
import {
  createEmptyDatabase,
  loadDatabase,
  resetMemoryFallback,
  saveDatabase,
} from '../../src/storage/db';
import {
  buildDailySession,
  buildRound2Session,
  isBridge5eChapter,
  normalizeQuestionPrompt,
  pickFreshDirectTestQuestion,
  resolveWorkedExampleForMethod,
} from '../../src/engines/session-orchestrator';
import type { AtomicSessionCard } from '../../src/engines/session-orchestrator';
import { searchHomeworkBlockers } from '../../src/engines/blocker-triage';
import { RichText } from '../../src/ui/components/RichText';
import { AppProvider, useApp } from '../../src/ui/state/AppContext';
import { BlockerDrawer } from '../../src/ui/home/BlockerDrawer';

import { getGradePack } from '../../src/data/registry';

function makeSyntheticGradePack(
  chapters: Chapter[],
  notions: GradePack['notions'] = [],
): GradePack {
  const base = structuredClone(getGradePack('4e'));
  for (const sid of Object.keys(base.subjects) as Chapter['subjectId'][]) {
    base.subjects[sid].chapters = chapters.filter((c) => c.subjectId === sid);
    base.subjects[sid].subject.chapterCount = base.subjects[sid].chapters.length;
  }
  base.notions = notions;
  base.enrichment = { fading: [], paperPencil: [] };
  return base;
}

function makeBaseChapter(overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: 'syn_ch',
    subjectId: 'maths',
    level: '4e',
    title: 'Chapitre synthétique',
    theme: 'Nombres',
    defaultNotion: 'syn.n0',
    notions: ['syn.n0'],
    tagToNotion: {},
    keys: ['Formule clé : 10<sup>8</sup>'],
    lesson: [
      { heading: 'Partie 1', html: '<p>Cours 1</p>' },
      {
        heading: 'Partie 2',
        html: '<p>Cours 2</p>',
        fig: { $fig: 'TRI', args: [3, 4, 5, 'A', 'B', 'C'] },
      },
    ],
    workedExamples: [],
    pitfalls: [],
    laws: [],
    formulas: [],
    synth: {
      rules: [],
      methods: [],
    },
    glossary: [],
    flashcards: [],
    timeline: [],
    questions: [],
    dsts: [],
    gen: [],
    ngen: 0,
    ...overrides,
  };
}

describe('M1a — F06 RichText (inline span, inlineFigs, unique SVG IDs, XSS)', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders as="span" inline inside headings without nesting <div>, preserving <sup>/<sub>/<b>/<i>/<code> and stripping XSS', () => {
    const { container } = render(
      React.createElement(
        'h3',
        null,
        React.createElement(RichText, {
          as: 'span',
          html: 'Formule <b>clé</b> : 3 × 10<sup>8</sup> &gt; U<sub>R</sub> et <i><code>x</code></i><script>window.__xss=1</script><img src=x onerror="alert(1)">',
        }),
      ),
    );
    const h3 = container.querySelector('h3');
    expect(h3).not.toBeNull();
    expect(h3!.querySelector('div')).toBeNull();
    expect(h3!.querySelector('span.cap-richtext-inline')).not.toBeNull();
    expect(h3!.querySelector('sup')?.textContent).toBe('8');
    expect(h3!.querySelector('sub')?.textContent).toBe('R');
    expect(h3!.querySelector('b')?.textContent).toBe('clé');
    expect(h3!.querySelector('i')?.textContent).toBe('x');
    expect(h3!.querySelector('code')?.textContent).toBe('x');
    expect(h3!.querySelector('script')).toBeNull();
    expect(h3!.querySelector('img')).toBeNull();
  });

  it('expands [[FIG:<id>]] through sanitizeRichText with unique disjoint SVG IDs across multiple instances and duplicate tokens', () => {
    // FLOW AST renders <defs><marker id="..."> so ID uniqueness is genuinely exercised
    const flowFig: SvgAstNode = {
      $fig: 'FLOW',
      args: [['Étape 1', 'Étape 2']],
    };
    const inlineFigs: Record<string, SvgAstNode> = {
      f1: flowFig,
    };

    const { container } = render(
      React.createElement(
        'div',
        null,
        React.createElement(RichText, {
          html: '<p>Premier : [[FIG:f1]] et doublon : [[FIG:f1]] et interdit : [[FIG:__proto__]]</p>',
          inlineFigs,
        }),
        React.createElement(RichText, {
          html: '<p>Seconde instance : [[FIG:f1]]</p>',
          inlineFigs,
        }),
      ),
    );

    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBe(3);

    const idElements = [...container.querySelectorAll('svg [id]')];
    expect(idElements.length).toBeGreaterThanOrEqual(3);
    const ids = idElements.map((el) => el.getAttribute('id')!);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('wraps block <div class="fig"> figures in <div> rather than invalid HTML5 <span><div> nesting', () => {
    // GRAPH returns `<div class="fig"><svg ...>...</svg></div>`
    const graphFig: SvgAstNode = {
      $fig: 'GRAPH',
      args: [[{ fn: 'x', label: 'f(x)=x' }], { xmin: -2, xmax: 2, ymin: -2, ymax: 2 }],
    };
    const { container } = render(
      React.createElement(RichText, {
        html: '<p>Observation :</p>[[FIG:g1]]',
        inlineFigs: { g1: graphFig },
      }),
    );
    expect(container.querySelector('span div.fig')).toBeNull();
    expect(container.querySelector('div.cap-svg-box div.fig svg')).not.toBeNull();
  });
});

describe('M1a — F07 & F11 AppContext (navigate scroll reset & mutateLangDb persistence)', () => {
  beforeEach(() => {
    resetMemoryFallback();
    window.location.hash = '#/';
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('resets scroll to top on navigate() and hashchange with safe fallback', async () => {
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    let ctxRef: ReturnType<typeof useApp> | null = null;
    const Probe: React.FC = () => {
      ctxRef = useApp();
      return React.createElement('div', { 'data-testid': 'probe-route' }, ctxRef.route);
    };

    render(React.createElement(AppProvider, null, React.createElement(Probe)));
    await waitFor(() => expect(ctxRef?.ready).toBe(true));

    scrollSpy.mockClear();
    act(() => {
      ctxRef!.navigate('#/explorer');
    });

    expect(screen.getByTestId('probe-route').textContent).toBe('#/explorer');
    expect(scrollSpy).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });

    // Verify fallback to scrollTo(0, 0) when options signature throws
    scrollSpy.mockReset();
    scrollSpy.mockImplementation((arg1: unknown) => {
      if (typeof arg1 === 'object') {
        throw new TypeError('instant unsupported');
      }
    });
    act(() => {
      ctxRef!.navigate('#/progress');
    });
    expect(scrollSpy).toHaveBeenCalledWith(0, 0);
  });

  it('mutates and persists langSRS/langStats via mutateLangDb without mutating prior state references', async () => {
    await saveDatabase(createEmptyDatabase(1000));
    resetMemoryFallback();

    let ctxRef: ReturnType<typeof useApp> | null = null;
    const Probe: React.FC = () => {
      ctxRef = useApp();
      return React.createElement(
        'div',
        { 'data-testid': 'probe-box' },
        String(ctxRef.db.langSRS.enIrr['be']?.box ?? 0),
      );
    };

    render(React.createElement(AppProvider, null, React.createElement(Probe)));
    await waitFor(() => expect(ctxRef?.ready).toBe(true));

    const prevDbRef = ctxRef!.db;
    const prevEnIrrRef = prevDbRef.langSRS.enIrr;

    act(() => {
      ctxRef!.mutateLangDb((draft) => {
        draft.langSRS.enIrr['be'] = {
          box: 99, // should be clamped to 5 by normalizeLangSRS
          nextReview: '2026-12-20',
          ok: 4,
          ko: 0,
          lastReview: '2026-12-06',
        };
        draft.langStats.conj.fr['etre|present'] = { ok: 3, ko: 1, lastKo: '2026-12-05' };
      });
    });

    await waitFor(() => expect(screen.getByTestId('probe-box').textContent).toBe('5'));
    // Immutability check: previous state object untouched
    expect(prevEnIrrRef['be']).toBeUndefined();
    expect(ctxRef!.db).not.toBe(prevDbRef);
    expect(ctxRef!.db.langSRS.enIrr['be']?.box).toBe(5);
    expect(ctxRef!.db.langStats.conj.fr['etre|present']).toEqual({
      ok: 3,
      ko: 1,
      lastKo: '2026-12-05',
    });

    // Persisted into IndexedDB
    await waitFor(async () => {
      resetMemoryFallback();
      const reloaded = await loadDatabase();
      expect(reloaded.langSRS.enIrr['be']?.box).toBe(5);
      expect(reloaded.langStats.conj.fr['etre|present']?.ok).toBe(3);
    });
  });

  it('avoids ID and normalized prompt collisions across consecutive replaceCurrentCardWithDirectTest skips (F06)', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    await saveDatabase(createEmptyDatabase(1000));
    resetMemoryFallback();

    let ctxRef: ReturnType<typeof useApp> | null = null;
    const Probe: React.FC = () => {
      ctxRef = useApp();
      return React.createElement(
        'div',
        { 'data-testid': 'probe-idx' },
        String(ctxRef.activeSession?.currentIndex ?? -1),
      );
    };

    render(React.createElement(AppProvider, null, React.createElement(Probe)));
    await waitFor(() => expect(ctxRef?.ready).toBe(true));

    act(() => {
      ctxRef!.launchDailySession({
        scopeChapterId: 'm_rel',
        studyPace: 'standard',
        mode: 'daily',
      });
    });

    await waitFor(() => expect(ctxRef?.activeSession?.built.cards.length).toBeGreaterThanOrEqual(2));

    const card0Original = ctxRef!.activeSession!.built.cards[0]!;
    expect(card0Original.phase).toBe('amorce');
    const originalCard0Id = card0Original.question?.id;
    const originalCard0Prompt = normalizeQuestionPrompt(card0Original.question?.prompt);

    // Skip Card 0 (amorce) -> direct test
    act(() => {
      ctxRef!.replaceCurrentCardWithDirectTest(card0Original);
    });

    const afterSkip0 = ctxRef!.activeSession!.built.cards;
    const replaced0 = afterSkip0[0]!;
    expect(replaced0.phase).toBe('autonomy');
    expect(replaced0.directTestQuestion).toBeUndefined();
    expect(replaced0.question).toBeDefined();
    expect(replaced0.question!.id).not.toBe(originalCard0Id);
    expect(normalizeQuestionPrompt(replaced0.question!.prompt)).not.toBe(originalCard0Prompt);
    for (let i = 1; i < afterSkip0.length; i += 1) {
      const otherQ = afterSkip0[i]?.question;
      if (!otherQ) continue;
      expect(replaced0.question!.id).not.toBe(otherQ.id);
      expect(normalizeQuestionPrompt(replaced0.question!.prompt)).not.toBe(
        normalizeQuestionPrompt(otherQ.prompt),
      );
    }

    // Advance to Card 1 (worked_example) and skip it too -> must not collide with Card 0 or any other card
    act(() => {
      ctxRef!.advanceSessionCard();
    });
    await waitFor(() => expect(ctxRef?.activeSession?.currentIndex).toBe(1));

    const card1Original = ctxRef!.activeSession!.built.cards[1]!;
    expect(card1Original.phase).toBe('worked_example');

    act(() => {
      ctxRef!.replaceCurrentCardWithDirectTest(card1Original);
    });

    const afterSkip1 = ctxRef!.activeSession!.built.cards;
    const replaced1 = afterSkip1[1]!;
    expect(replaced1.phase).toBe('autonomy');
    expect(replaced1.directTestQuestion).toBeUndefined();
    expect(replaced1.question).toBeDefined();
    for (let i = 0; i < afterSkip1.length; i += 1) {
      if (i === 1) continue;
      const otherQ = afterSkip1[i]?.question;
      if (!otherQ) continue;
      expect(replaced1.question!.id).not.toBe(otherQ.id);
      expect(normalizeQuestionPrompt(replaced1.question!.prompt)).not.toBe(
        normalizeQuestionPrompt(otherQ.prompt),
      );
    }
  });
});

describe('M1a — F09 & F06 Session Orchestrator (4e-first, mini-blocks, targeting, HTML, concrete paper-pencil)', () => {
  const index = createContentIndex();

  it('starts on pure-4e chapters before *_5e bridge chapters by default, supports include5eReview, falls back when all 4e seen, and honors explicit *_5e scope', () => {
    const freshDb = createEmptyDatabase(1000);
    const r1 = buildDailySession(freshDb, index, {
      todayIso: '2026-12-06',
      hasNotebook: true,
      seed: 'fresh-4e-first',
    });
    expect(r1.cards.every((c) => !isBridge5eChapter({ id: c.chapterId }))).toBe(true);

    const r2 = buildRound2Session(freshDb, index, r1.cards, {
      todayIso: '2026-12-06',
      hasNotebook: false,
      seed: 'fresh-4e-r2',
    });
    expect(r2.cards.every((c) => !isBridge5eChapter({ id: c.chapterId }))).toBe(true);

    // include5eReview: true makes *_5e chapters eligible first
    const with5e = buildDailySession(freshDb, index, {
      todayIso: '2026-12-06',
      hasNotebook: true,
      include5eReview: true,
      seed: 'include-5e',
    });
    expect(with5e.cards.some((c) => isBridge5eChapter({ id: c.chapterId }))).toBe(true);

    // Marking all pure-4e maths chapters seen causes fallback to m_5e
    const all4eMathsSeenDb = createEmptyDatabase(1000);
    for (const ch of index.getChapters({ subjectId: 'maths' })) {
      if (!isBridge5eChapter(ch)) {
        all4eMathsSeenDb.notions[ch.defaultNotion] = {
          notionId: ch.defaultNotion,
          chapterId: ch.id,
          subjectId: 'maths',
          seen: true,
          attempts: 3,
          correct: 3,
          currentTier: 2,
          masteryScore: 80,
          lastSeenDate: '2026-12-05',
          updatedAt: 1000,
        };
      }
    }
    const fallbackSess = buildDailySession(all4eMathsSeenDb, index, {
      todayIso: '2026-12-06',
      hasNotebook: false,
      seed: 'fallback-m5e',
    });
    expect(fallbackSess.cards[0]?.chapterId).toBe('m_5e');

    // Explicit scopeChapterId: 'm_5e' always honored even when include5eReview is false
    const scoped5e = buildDailySession(freshDb, index, {
      todayIso: '2026-12-06',
      scopeChapterId: 'm_5e',
      include5eReview: false,
    });
    expect(scoped5e.cards[0]?.chapterId).toBe('m_5e');
  });

  it('interleaves daily sessions in coherent mini-blocks where every included subject gets interactive practice after worked_example and >=1 autonomy card exists', () => {
    const db = createEmptyDatabase(1000);
    // Schedule p_tens (which has a curated fading card) as exam chapter
    db.exams['ex_phys'] = {
      id: 'ex_phys',
      subjectId: 'phys',
      title: 'DS Tension',
      examDate: '2026-12-09',
      chapterIds: ['p_tens'],
      createdAt: 1000,
      updatedAt: 1000,
    };

    const sessWithNb = buildDailySession(db, index, {
      todayIso: '2026-12-06',
      hasNotebook: true,
      seed: 'miniblock-1',
    });
    expect(sessWithNb.cards.length).toBeGreaterThanOrEqual(12);
    expect(sessWithNb.cards.length).toBeLessThanOrEqual(20);
    expect(sessWithNb.cards[0]?.chapterId).toBe('p_tens');
    expect(sessWithNb.subjectsIncluded.length).toBeGreaterThanOrEqual(3);
    expect(sessWithNb.cards.some((c) => c.phase === 'paper_pencil')).toBe(true);
    expect(sessWithNb.cards.some((c) => c.phase === 'autonomy')).toBe(true);
    expect(sessWithNb.cards.some((c) => c.phase === 'revision_sheet')).toBe(true);
    expect(sessWithNb.cards.some((c) => c.phase === 'flashcard_recall')).toBe(false);

    // 3-Act structure: Act 1 warmup -> Act 2 coherent chapter mini-blocks -> Act 3 transfer/challenge
    const actsPresent = new Set(sessWithNb.cards.map((c) => c.act));
    expect(actsPresent.has(1)).toBe(true);
    expect(actsPresent.has(2)).toBe(true);
    const act2Cards = sessWithNb.cards.filter((c) => c.act === 2);
    expect(act2Cards.length).toBeGreaterThanOrEqual(6);
    // Act 2 groups consecutive cards per chapter (at least one contiguous pair of same chapter)
    const hasContiguousChapterBlock = act2Cards.some(
      (c, i) => i > 0 && act2Cards[i - 1]?.chapterId === c.chapterId,
    );
    expect(hasContiguousChapterBlock).toBe(true);

    // Every included subject with a worked_example MUST have interactive practice (fading/autonomy) AFTER it
    for (const sid of sessWithNb.subjectsIncluded) {
      const subCards = sessWithNb.cards.filter((c) => c.subjectId === sid);
      const workedIdx = subCards.findIndex((c) => c.phase === 'worked_example');
      if (workedIdx >= 0) {
        const hasPracticeAfterWorked = subCards
          .slice(workedIdx + 1)
          .some((c) => c.phase === 'fading' || c.phase === 'autonomy');
        expect(hasPracticeAfterWorked).toBe(true);
      } else {
        expect(subCards.some((c) => c.phase === 'fading' || c.phase === 'autonomy')).toBe(true);
      }
    }

    // Without notebook: 0 paper_pencil, still 12..20 cards for default 25-min session and >=1 autonomy
    const sessNoNb = buildDailySession(db, index, {
      todayIso: '2026-12-06',
      hasNotebook: false,
      seed: 'miniblock-1',
    });
    expect(sessNoNb.cards.length).toBeGreaterThanOrEqual(12);
    expect(sessNoNb.cards.length).toBeLessThanOrEqual(20);
    expect(sessNoNb.cards.some((c) => c.phase === 'paper_pencil')).toBe(false);
    expect(sessNoNb.cards.some((c) => c.phase === 'autonomy')).toBe(true);
  });

  it('preserves HTML (<sup>/<sub>/<b>) in buildWorkedExamplePayload and avoids blind ch.synth.fig attachment', () => {
    const db = createEmptyDatabase(1000);
    const powM0Sess = buildDailySession(db, index, {
      scopeChapterId: 'm_pow',
      scopeMethodId: 'm_pow:m0',
    });
    const powM0Worked = powM0Sess.cards.find((c) => c.phase === 'worked_example')?.workedExample;
    expect(powM0Worked).toBeDefined();
    expect(powM0Worked!.methodSteps).toMatch(/<sup>|<b>/i);

    const powM2Sess = buildDailySession(db, index, {
      scopeChapterId: 'm_pow',
      scopeMethodId: 'm_pow:m2',
    });
    const powM2Worked = powM2Sess.cards.find((c) => c.phase === 'worked_example')?.workedExample;
    expect(powM2Worked).toBeDefined();
    expect(powM2Worked!.trap).toContain('<sup>');
    expect(powM2Worked!.trap).not.toContain('108');

    const tensSess = buildDailySession(db, index, {
      scopeChapterId: 'p_tens',
      scopeMethodId: 'p_tens:m3',
    });
    const tensWorked = tensSess.cards.find((c) => c.phase === 'worked_example')?.workedExample;
    expect(tensWorked).toBeDefined();
    expect(tensWorked!.methodSteps).toContain('<sub>');

    // Real p_5e:m0 ("corps pur") must NOT blindly inherit the density BARS ch.synth.fig
    const p5eSess = buildDailySession(db, index, {
      scopeChapterId: 'p_5e',
      scopeMethodId: 'p_5e:m0',
    });
    const p5eWorked = p5eSess.cards.find((c) => c.phase === 'worked_example')?.workedExample;
    expect(p5eWorked).toBeDefined();
    expect(p5eWorked!.fig).toBeUndefined();

    // Synthetic 2-method chapter with explicit workedExampleId + lesson[1].fig vs no lesson fig
    const synCh = makeBaseChapter({
      id: 'syn_fig_ch',
      workedExamples: [
        {
          id: 'ex0',
          chapterId: 'syn_fig_ch',
          lessonIndex: 0,
          heading: 'Exemple zéro',
          html: '<p>Solution zéro</p>',
          kind: 'worked_example',
        },
        {
          id: 'ex1',
          chapterId: 'syn_fig_ch',
          lessonIndex: 1,
          heading: 'Exemple un',
          html: '<p>Solution un</p>',
          kind: 'worked_example',
        },
      ],
      synth: {
        fig: { $fig: 'BARS', args: [['A', 1]] },
        rules: [],
        methods: [
          {
            id: 'syn_fig_ch:m0',
            chapterId: 'syn_fig_ch',
            subjectId: 'maths',
            workedExampleId: 'ex0',
            ifAsked: 'Méthode sans figure',
            method: 'Étape <b>A</b>',
            trap: 'Piège A',
          },
          {
            id: 'syn_fig_ch:m1',
            chapterId: 'syn_fig_ch',
            subjectId: 'maths',
            workedExampleId: 'ex1',
            ifAsked: 'Méthode avec triangle',
            method: 'Étape <b>B</b>',
            trap: 'Piège B',
          },
        ],
      },
    });
    expect(resolveWorkedExampleForMethod(synCh, synCh.synth.methods[1])?.id).toBe('ex1');
    const synIdx = createContentIndex({ gradePack: makeSyntheticGradePack([synCh]) });
    const s0 = buildDailySession(db, synIdx, {
      scopeChapterId: 'syn_fig_ch',
      scopeMethodId: 'syn_fig_ch:m0',
    });
    const s1 = buildDailySession(db, synIdx, {
      scopeChapterId: 'syn_fig_ch',
      scopeMethodId: 'syn_fig_ch:m1',
    });
    // m0 -> ex0 (lesson[0] has no fig, 2 methods -> MUST NOT attach synth.fig BARS)
    expect(s0.cards.find((c) => c.phase === 'worked_example')?.workedExample?.exampleHtml).toContain(
      'Solution zéro',
    );
    expect(s0.cards.find((c) => c.phase === 'worked_example')?.workedExample?.fig).toBeUndefined();
    // m1 -> ex1 (lesson[1] has TRI fig -> attaches TRI, NOT BARS)
    expect(s1.cards.find((c) => c.phase === 'worked_example')?.workedExample?.exampleHtml).toContain(
      'Solution un',
    );
    expect(s1.cards.find((c) => c.phase === 'worked_example')?.workedExample?.fig?.$fig).toBe('TRI');
  });

  it('targets questions by scopeMethodId and explicit method.notionId', () => {
    const db = createEmptyDatabase(1000);
    const pythRec = buildDailySession(db, index, {
      scopeChapterId: 'm_pyth',
      scopeMethodId: 'm_pyth:m2',
      seed: 'pyth-rec',
    });
    const pythRecQs = pythRec.cards.map((c) => c.question).filter(Boolean);
    expect(pythRecQs.length).toBeGreaterThanOrEqual(1);
    expect(pythRecQs.some((q) => q!.notionId === 'm.4.pyth_rec')).toBe(true);
    expect(
      pythRec.cards.find((c) => c.phase === 'worked_example')?.workedExample?.exampleHtml.toLowerCase(),
    ).toContain('réciproque');

    const pythSqrt = buildDailySession(db, index, {
      scopeChapterId: 'm_pyth',
      scopeMethodId: 'm_pyth:m3',
      seed: 'pyth-sqrt',
    });
    const pythSqrtQs = pythSqrt.cards.map((c) => c.question).filter(Boolean);
    expect(pythSqrtQs.some((q) => q!.notionId === 'm.4.pyth_sqrt')).toBe(true);

    // Explicit method.notionId on synthetic chapter picks 100% matching notion questions
    const synCh = makeBaseChapter({
      id: 'syn_target',
      defaultNotion: 'syn.n0',
      notions: ['syn.n0', 'syn.n1'],
      synth: {
        rules: [],
        methods: [
          {
            id: 'syn_target:m0',
            chapterId: 'syn_target',
            subjectId: 'maths',
            notionId: 'syn.n0',
            ifAsked: 'Notion 0',
            method: 'Méthode 0',
            trap: 'Piège 0',
          },
          {
            id: 'syn_target:m1',
            chapterId: 'syn_target',
            subjectId: 'maths',
            notionId: 'syn.n1',
            ifAsked: 'Notion 1',
            method: 'Méthode 1',
            trap: 'Piège 1',
          },
        ],
      },
      questions: [
        {
          id: 'q_n0_a',
          type: 'num',
          prompt: 'Q n0 A',
          answer: 1,
          explanation: 'Exp 0',
          tier: 1,
          notionId: 'syn.n0',
          chapterId: 'syn_target',
          subjectId: 'maths',
        },
        {
          id: 'q_n1_a',
          type: 'num',
          prompt: 'Q n1 A',
          answer: 2,
          explanation: 'Exp 1a',
          tier: 1,
          notionId: 'syn.n1',
          chapterId: 'syn_target',
          subjectId: 'maths',
        },
        {
          id: 'q_n1_b',
          type: 'num',
          prompt: 'Q n1 B',
          answer: 3,
          explanation: 'Exp 1b',
          tier: 2,
          notionId: 'syn.n1',
          chapterId: 'syn_target',
          subjectId: 'maths',
        },
        {
          id: 'q_n1_c',
          type: 'num',
          prompt: 'Q n1 C',
          answer: 4,
          explanation: 'Exp 1c',
          tier: 2,
          notionId: 'syn.n1',
          chapterId: 'syn_target',
          subjectId: 'maths',
        },
      ],
    });
    const synIdx = createContentIndex({ gradePack: makeSyntheticGradePack([synCh]) });
    const targeted = buildDailySession(db, synIdx, {
      scopeChapterId: 'syn_target',
      scopeMethodId: 'syn_target:m1',
      hasNotebook: false,
      seed: 'target-n1',
    });
    const qs = targeted.cards.map((c) => c.question).filter(Boolean);
    expect(qs.length).toBeGreaterThanOrEqual(2);
    expect(qs.every((q) => q!.notionId === 'syn.n1')).toBe(true);
  });

  it('produces concrete exercises in makeSyntheticPaperPencil (never generic placeholder) and handles empty chapters safely', () => {
    const db = createEmptyDatabase(1000);
    for (const chId of ['m_rel', 'a_pres', 'm4_annales_dst']) {
      const sess = buildDailySession(db, index, {
        scopeChapterId: chId,
        hasNotebook: true,
        seed: `pp-${chId}`,
      });
      const pp = sess.cards.find((c) => c.phase === 'paper_pencil')?.paperPencilCard;
      expect(pp).toBeDefined();
      expect(pp!.prompt).not.toContain('puis applique-la sur un exemple');
      expect(pp!.prompt.length).toBeGreaterThan(25);
      expect(pp!.modelSolution.length).toBe(3);
      expect(pp!.rubric).toHaveLength(3);
    }

    // Synthetic completely empty chapter (0 questions, 0 gen, 0 workedExamples, 0 flashcards) must not throw
    const emptyCh = makeBaseChapter({
      id: 'syn_empty',
      keys: [],
      lesson: [],
      workedExamples: [],
      flashcards: [],
      questions: [],
      gen: [],
      synth: { rules: [], methods: [] },
    });
    const emptyIdx = createContentIndex({ gradePack: makeSyntheticGradePack([emptyCh]) });
    const emptySess = buildDailySession(db, emptyIdx, {
      scopeChapterId: 'syn_empty',
      hasNotebook: true,
    });
    const emptyPp = emptySess.cards.find((c) => c.phase === 'paper_pencil')?.paperPencilCard;
    expect(emptyPp).toBeDefined();
    expect(emptyPp!.rubric).toHaveLength(3);
  });

  it('uses index.getFadingCards() and index.getPaperPencilCards() instead of hardcoded 4e enrichment', () => {
    const db = createEmptyDatabase(1000);
    const clonedPack = structuredClone(getGradePack('4e'));
    clonedPack.enrichment.fading = clonedPack.enrichment.fading.filter(
      (f) => f.chapterId !== 'm_rel',
    );
    clonedPack.enrichment.paperPencil = clonedPack.enrichment.paperPencil.filter(
      (p) => p.chapterId !== 'm_rel',
    );
    const existingFadingIds = new Set(clonedPack.enrichment.fading.map((f) => f.chapterId));
    for (const subPack of Object.values(clonedPack.subjects)) {
      for (const ch of subPack.chapters) {
        if (!existingFadingIds.has(ch.id)) {
          clonedPack.enrichment.fading.push({
            id: `fad_syn_${ch.id}`,
            subjectId: ch.subjectId,
            chapterId: ch.id,
            notionId: ch.defaultNotion,
            methodId: ch.synth.methods[0]?.id ?? `${ch.id}:m0`,
            title: `Fading ${ch.id}`,
            tier: 1,
            problemStatement: 'Complète étape par étape',
            workedExampleSummary: 'Résumé',
            steps: [{ mode: 'faded', label: 'Étape 1', content: 'Réponse : {{1}}' }],
            blanks: {
              '1': { expected: 'ok', hint: 'ok', explanation: 'Explication' },
            },
            trapReminder: 'Vérifie ton résultat',
          });
        }
      }
    }
    clonedPack.enrichment.paperPencil.push({
      id: 'pp_syn_m_rel',
      subjectId: 'maths',
      chapterId: 'm_rel',
      notionId: 'm.4.rel_signe',
      methodId: 'm_rel:m0',
      title: 'Cahier synthétique m_rel',
      tier: 2,
      estimatedMinutes: 3,
      materialsHint: 'Cahier + stylo',
      prompt: 'Calcule (-3) x (-4) sur ton cahier.',
      modelSolution: ['Règle des signes : (-) x (-) = (+)', '3 x 4 = 12', 'Résultat : +12'],
      commonTrap: 'Ne pas oublier le signe',
      rubric: [
        { id: 'r0', label: 'Signe', checkHint: 'Positif' },
        { id: 'r1', label: 'Calcul', checkHint: '12' },
        { id: 'r2', label: 'Conclusion', checkHint: '+12' },
      ],
    });
    const synIdx65 = createContentIndex({ gradePack: clonedPack });
    const sess = buildDailySession(db, synIdx65, {
      todayIso: '2026-12-06',
      hasNotebook: true,
      seed: 'm5_65_fading',
    });
    // m_rel has no fading/paper-pencil card in raw 4e, so finding them proves index enrichment is used
    const mRelCards = sess.cards.filter((c) => c.chapterId === 'm_rel');
    expect(mRelCards.some((c) => c.phase === 'fading' && c.fadingCard?.id === 'fad_syn_m_rel')).toBe(
      true,
    );
    expect(
      mRelCards.some(
        (c) => c.phase === 'paper_pencil' && c.paperPencilCard?.id === 'pp_syn_m_rel',
      ),
    ).toBe(true);
  });

  it('retains all 3 priority chapters for 3-subject active exams and 3-subject due FSRS queues while interleaving same-subject exams', () => {
    // 1. 3-subject active exam
    const examDb = createEmptyDatabase(1000);
    examDb.exams['ex_3sub'] = {
      id: 'ex_3sub',
      subjectId: 'maths',
      title: 'Brevet blanc 3 matières',
      examDate: '2026-10-18',
      chapterIds: ['m_pyth', 'f_conj', 'p_tens'],
      createdAt: 1000,
      updatedAt: 1000,
    };
    const examSess = buildDailySession(examDb, index, {
      todayIso: '2026-10-15',
      hasNotebook: true,
      seed: 'ex3sub',
    });
    const examChs = new Set(examSess.cards.map((c) => c.chapterId));
    expect(examChs.has('m_pyth')).toBe(true);
    expect(examChs.has('f_conj')).toBe(true);
    expect(examChs.has('p_tens')).toBe(true);

    // 2. 3-subject due FSRS reviews
    const fsrsDb = createEmptyDatabase(1000);
    for (const chId of ['m_pyth', 'p_tens', 's_geo']) {
      fsrsDb.fsrs[`${chId}:m0`] = {
        id: `${chId}:m0`,
        kind: 'method',
        stability: 2,
        difficulty: 5,
        elapsedDays: 5,
        scheduledDays: 2,
        reps: 2,
        lapses: 0,
        state: 'review',
        dueDate: '2026-10-12',
        overconfidenceCount: 0,
        updatedAt: 1000,
      };
    }
    const fsrsSess = buildDailySession(fsrsDb, index, {
      todayIso: '2026-10-15',
      hasNotebook: true,
      seed: 'fsrs3sub',
    });
    const fsrsChs = new Set(fsrsSess.cards.map((c) => c.chapterId));
    expect(fsrsChs.has('m_pyth')).toBe(true);
    expect(fsrsChs.has('p_tens')).toBe(true);
    expect(fsrsChs.has('s_geo')).toBe(true);

    // 3. Same-subject 3-chapter exam still interleaves a secondary subject
    const sameSubDb = createEmptyDatabase(1000);
    sameSubDb.exams['ex_maths'] = {
      id: 'ex_maths',
      subjectId: 'maths',
      title: 'DS Maths',
      examDate: '2026-10-18',
      chapterIds: ['m_rel', 'm_pyth', 'm_pow'],
      createdAt: 1000,
      updatedAt: 1000,
    };
    const sameSubSess = buildDailySession(sameSubDb, index, {
      todayIso: '2026-10-15',
      hasNotebook: true,
      seed: 'exSameSub',
    });
    expect(sameSubSess.subjectsIncluded.length).toBeGreaterThanOrEqual(2);
    expect(sameSubSess.cards.some((c) => c.chapterId === 'm_rel')).toBe(true);
    expect(sameSubSess.cards.some((c) => c.chapterId === 'm_pyth')).toBe(true);
  });

  it('never lets wrong-notion generator fallback shadow exact staticByNotion questions when targetNotionId is set', () => {
    const db = createEmptyDatabase(1000);
    const clonedPack = structuredClone(getGradePack('4e'));
    const pTens = clonedPack.subjects.phys.chapters.find((c) => c.id === 'p_tens')!;
    pTens.synth.methods[0]!.notionId = 'p.4.tens_mes';
    pTens.synth.methods[1]!.notionId = 'p.4.tens_lois';
    const mLit = clonedPack.subjects.maths.chapters.find((c) => c.id === 'm_lit')!;
    const mEq = clonedPack.subjects.maths.chapters.find((c) => c.id === 'm_eq')!;
    mEq.synth.methods[0]!.notionId = 'm.4.lit_prob';

    const idx = createContentIndex({ gradePack: clonedPack });

    for (const [chId, methodId, expectedNotion] of [
      ['p_tens', 'p_tens:m0', 'p.4.tens_mes'],
      ['p_tens', 'p_tens:m1', 'p.4.tens_lois'],
      ['m_eq', 'm_eq:m0', 'm.4.lit_prob'],
    ] as const) {
      for (let i = 0; i < 10; i += 1) {
        const sess = buildDailySession(db, idx, {
          scopeChapterId: chId,
          scopeMethodId: methodId,
          hasNotebook: false,
          seed: `exact-notion-${chId}-${i}`,
        });
        const autoCards = sess.cards.filter((c) => c.phase === 'autonomy' && c.question);
        expect(autoCards.length).toBeGreaterThanOrEqual(1);
        for (const card of autoCards) {
          expect(card.question!.notionId).toBe(expectedNotion);
        }
      }
    }
  });

  it('prevents directTestQ from starving autoQ on 2-question chapters and falls back to fading on 1-question chapters', () => {
    const db = createEmptyDatabase(1000);

    // Case A: 3 subjects × 2 static questions (0 gen, 0 flashcards) -> every subject gets autonomy after worked_example
    const makeTwoQChapter = (id: string, subjectId: Chapter['subjectId']): Chapter =>
      makeBaseChapter({
        id,
        subjectId,
        defaultNotion: `${id}.n0`,
        notions: [`${id}.n0`],
        questions: [
          {
            id: `${id}_q1`,
            type: 'num',
            prompt: `Q1 ${id}`,
            answer: 1,
            explanation: 'E1',
            tier: 1,
            notionId: `${id}.n0`,
            chapterId: id,
            subjectId,
          },
          {
            id: `${id}_q2`,
            type: 'num',
            prompt: `Q2 ${id}`,
            answer: 2,
            explanation: 'E2',
            tier: 2,
            notionId: `${id}.n0`,
            chapterId: id,
            subjectId,
          },
        ],
      });

    const lowIdx = createContentIndex({
      gradePack: makeSyntheticGradePack([
        makeTwoQChapter('low_a', 'maths'),
        makeTwoQChapter('low_b', 'fr'),
        makeTwoQChapter('low_c', 'phys'),
      ]),
    });
    const lowSess = buildDailySession(db, lowIdx, {
      todayIso: '2026-12-06',
      hasNotebook: true,
      seed: 'low-2q',
    });
    for (const sid of ['maths', 'fr', 'phys'] as const) {
      const subCards = lowSess.cards.filter((c) => c.subjectId === sid);
      const workedIdx = subCards.findIndex((c) => c.phase === 'worked_example');
      expect(workedIdx).toBeGreaterThanOrEqual(0);
      expect(subCards.slice(workedIdx + 1).some((c) => c.phase === 'autonomy')).toBe(true);
    }

    // Case B: 3 chapters with 1 static question (0 gen, 0 flashcards) + real fading cards -> ALL 3 get fading after worked_example
    const clonedPack = structuredClone(getGradePack('4e'));
    const keepIds = new Set(['m_pyth', 'f_conj', 'p_tens']);
    for (const subPack of Object.values(clonedPack.subjects)) {
      subPack.chapters = subPack.chapters
        .filter((c) => keepIds.has(c.id))
        .map((c) => ({
          ...c,
          questions: c.questions.slice(0, 1),
          gen: [],
          flashcards: [],
        }));
      subPack.subject.chapterCount = subPack.chapters.length;
    }
    const oneQIdx = createContentIndex({ gradePack: clonedPack });
    const oneQSess = buildDailySession(db, oneQIdx, {
      todayIso: '2026-12-06',
      hasNotebook: true,
      seed: 'one-q-fading',
    });
    for (const sid of ['maths', 'fr', 'phys'] as const) {
      const subCards = oneQSess.cards.filter((c) => c.subjectId === sid);
      const workedIdx = subCards.findIndex((c) => c.phase === 'worked_example');
      expect(workedIdx).toBeGreaterThanOrEqual(0);
      expect(subCards.slice(workedIdx + 1).some((c) => c.phase === 'fading')).toBe(true);
    }
  });

  it('guards excludeCardIds in buildRound2Session extra loop and fills 4 cards on 1-subject 2-chapter packs', () => {
    const db = createEmptyDatabase(1000);
    const r1 = buildDailySession(db, index, {
      todayIso: '2026-10-15',
      hasNotebook: true,
      seed: 'r2coll',
    });
    const probeR2 = buildRound2Session(db, index, r1.cards, {
      todayIso: '2026-10-15',
      seed: 'r2coll:r2',
    });
    const extraId = probeR2.cards.find((c) => c.id.startsWith('r2_extra_'))?.id;
    expect(extraId).toBeDefined();

    const guardedR2 = buildRound2Session(db, index, r1.cards, {
      todayIso: '2026-10-15',
      seed: 'r2coll:r2',
      excludeCardIds: new Set([extraId!]),
    });
    expect(guardedR2.cards.some((c) => c.id === extraId)).toBe(false);
    expect(new Set(guardedR2.cards.map((c) => c.id)).size).toBe(guardedR2.cards.length);

    // 1-subject 2-chapter synthetic pack with 10 questions per chapter -> Round 2 yields 4 cards
    const makeTenQChapter = (id: string): Chapter =>
      makeBaseChapter({
        id,
        subjectId: 'maths',
        defaultNotion: `${id}.n0`,
        notions: [`${id}.n0`],
        questions: Array.from({ length: 10 }, (_, idx) => ({
          id: `${id}_q${idx}`,
          type: 'num' as const,
          prompt: `Q ${id} ${idx}`,
          answer: idx + 1,
          explanation: 'Exp',
          tier: 2 as const,
          notionId: `${id}.n0`,
          chapterId: id,
          subjectId: 'maths' as const,
        })),
      });
    const smallIdx = createContentIndex({
      gradePack: makeSyntheticGradePack([makeTenQChapter('c1'), makeTenQChapter('c2')]),
    });
    const smallR1 = buildDailySession(db, smallIdx, {
      todayIso: '2026-10-15',
      hasNotebook: false,
      seed: 'small-1sub',
    });
    const smallR2 = buildRound2Session(db, smallIdx, smallR1.cards, {
      todayIso: '2026-10-15',
      seed: 'small-1sub:r2',
    });
    expect(smallR2.cards.length).toBeGreaterThanOrEqual(4);
    expect(smallR2.cards.length).toBeLessThanOrEqual(5);
    expect(new Set(smallR2.cards.map((c) => c.id)).size).toBe(smallR2.cards.length);
  });

  it('falls back to a full multi-subject daily session when scopeChapterId is invalid', () => {
    const db = createEmptyDatabase(1000);
    const sess = buildDailySession(db, index, {
      todayIso: '2026-10-15',
      scopeChapterId: 'does_not_exist',
      hasNotebook: true,
      seed: 'inv1',
    });
    expect(sess.cards.length).toBeGreaterThanOrEqual(12);
    expect(sess.cards.length).toBeLessThanOrEqual(20);
    expect(sess.subjectsIncluded.length).toBeGreaterThanOrEqual(2);
  });

  it('normalizes question prompts accurately while preserving exponent/subscript distinctions and math inequalities (F06)', () => {
    expect(normalizeQuestionPrompt(null)).toBe('');
    expect(normalizeQuestionPrompt(undefined)).toBe('');
    expect(normalizeQuestionPrompt('Calcule 10<sup>2</sup>')).not.toBe(
      normalizeQuestionPrompt('Calcule 10<sup>3</sup>'),
    );
    expect(normalizeQuestionPrompt('Calcule 10<sup>2</sup>')).not.toBe(
      normalizeQuestionPrompt('Calcule 102'),
    );
    expect(normalizeQuestionPrompt('Tension U<sub>R</sub>')).not.toBe(
      normalizeQuestionPrompt('Tension U<sub>L</sub>'),
    );
    expect(normalizeQuestionPrompt('<i>Le Horla</i> — L’auteur\u00a0:\u202fMaupassant')).toBe(
      normalizeQuestionPrompt("le horla - l'auteur : maupassant"),
    );
    expect(normalizeQuestionPrompt('Calcule 5 − 3')).toBe(
      normalizeQuestionPrompt('Calcule   5 - 3'),
    );
    expect(normalizeQuestionPrompt('Vérifie si x < 3 et y > 2')).toBe('vérifie si x < 3 et y > 2');
  });

  it('assigns non-repeating directTestQuestion across 3-Q/4-Q synthetic chapters and real generator-backed chapters (F06)', () => {
    const db = createEmptyDatabase(1000);

    const makeNQChapter = (id: string, count: number): Chapter =>
      makeBaseChapter({
        id,
        subjectId: 'maths',
        defaultNotion: `${id}.n0`,
        notions: [`${id}.n0`],
        questions: Array.from({ length: count }, (_, idx) => ({
          id: `${id}_q${idx + 1}`,
          type: 'num' as const,
          prompt: `Question ${idx + 1} sur ${id}`,
          answer: idx + 1,
          explanation: `Explication ${idx + 1}`,
          tier: (idx === 0 ? 1 : 2) as 1 | 2,
          notionId: `${id}.n0`,
          chapterId: id,
          subjectId: 'maths' as const,
        })),
      });

    // 4-Q synthetic chapter -> amorce.question, autonomy.question, amorce.directTestQuestion, worked.directTestQuestion are 4 distinct IDs & prompts
    const fourIdx = createContentIndex({
      gradePack: makeSyntheticGradePack([makeNQChapter('four_q', 4)]),
    });
    const fourSess = buildDailySession(db, fourIdx, {
      todayIso: '2026-12-06',
      scopeChapterId: 'four_q',
      hasNotebook: false,
      seed: 'f06-4q',
    });
    const amorce4 = fourSess.cards.find((c) => c.phase === 'amorce');
    const worked4 = fourSess.cards.find((c) => c.phase === 'worked_example');
    const auto4 = fourSess.cards.find((c) => c.phase === 'autonomy');
    expect(amorce4?.question).toBeDefined();
    expect(auto4?.question).toBeDefined();
    expect(amorce4?.directTestQuestion).toBeDefined();
    expect(worked4?.directTestQuestion).toBeDefined();
    const fourQs = [
      amorce4!.question!,
      auto4!.question!,
      amorce4!.directTestQuestion!,
      worked4!.directTestQuestion!,
    ];
    expect(new Set(fourQs.map((q) => q.id)).size).toBe(4);
    expect(new Set(fourQs.map((q) => normalizeQuestionPrompt(q.prompt))).size).toBe(4);

    // 3-Q synthetic chapter -> amorce.directTestQuestion collides with neither amorce nor autonomy, and autonomy is preserved
    const threeIdx = createContentIndex({
      gradePack: makeSyntheticGradePack([makeNQChapter('three_q', 3)]),
    });
    const threeSess = buildDailySession(db, threeIdx, {
      todayIso: '2026-12-06',
      scopeChapterId: 'three_q',
      hasNotebook: false,
      seed: 'f06-3q',
    });
    const amorce3 = threeSess.cards.find((c) => c.phase === 'amorce');
    const auto3 = threeSess.cards.find((c) => c.phase === 'autonomy');
    expect(amorce3?.question).toBeDefined();
    expect(auto3?.question).toBeDefined();
    expect(amorce3?.directTestQuestion).toBeDefined();
    expect(amorce3!.directTestQuestion!.id).not.toBe(amorce3!.question!.id);
    expect(amorce3!.directTestQuestion!.id).not.toBe(auto3!.question!.id);
    expect(normalizeQuestionPrompt(amorce3!.directTestQuestion!.prompt)).not.toBe(
      normalizeQuestionPrompt(amorce3!.question!.prompt),
    );
    expect(normalizeQuestionPrompt(amorce3!.directTestQuestion!.prompt)).not.toBe(
      normalizeQuestionPrompt(auto3!.question!.prompt),
    );

    // Real generator-backed chapters across multiple seeds: no directTestQuestion repeats any scheduled card's ID or prompt
    for (const chId of ['m_rel', 'm_pow', 'p_tens', 'g_urb', 'f_conj']) {
      for (const seed of ['s1', 's2', 's3']) {
        const sess = buildDailySession(db, index, {
          todayIso: '2026-12-06',
          scopeChapterId: chId,
          hasNotebook: false,
          seed: `f06-${chId}-${seed}`,
        });
        const scheduledIds = new Set(
          sess.cards.map((c) => c.question?.id).filter((id): id is string => Boolean(id)),
        );
        const scheduledPrompts = new Set(
          sess.cards
            .map((c) => normalizeQuestionPrompt(c.question?.prompt))
            .filter((p): p is string => Boolean(p)),
        );
        const seenDirectIds = new Set<string>();
        const seenDirectPrompts = new Set<string>();
        for (const card of sess.cards) {
          if (!card.directTestQuestion) continue;
          const dq = card.directTestQuestion;
          const norm = normalizeQuestionPrompt(dq.prompt);
          expect(scheduledIds.has(dq.id)).toBe(false);
          expect(scheduledPrompts.has(norm)).toBe(false);
          expect(seenDirectIds.has(dq.id)).toBe(false);
          expect(seenDirectPrompts.has(norm)).toBe(false);
          seenDirectIds.add(dq.id);
          seenDirectPrompts.add(norm);
        }
      }
    }
  });

  it('recovers from ID collision, normalized prompt collision, fixed-prompt gloss generator, and 1-Q exhaustion in pickFreshDirectTestQuestion (F06)', () => {
    const chStatic = makeBaseChapter({
      id: 'coll_ch',
      subjectId: 'maths',
      defaultNotion: 'coll.n0',
      notions: ['coll.n0'],
      questions: [
        {
          id: 'q1',
          type: 'num',
          prompt: 'Calcule 2 + 2',
          answer: 4,
          explanation: '4',
          tier: 1,
          notionId: 'coll.n0',
          chapterId: 'coll_ch',
          subjectId: 'maths',
        },
        {
          id: 'q2',
          type: 'num',
          prompt: 'Calcule 3 × 5',
          answer: 15,
          explanation: '15',
          tier: 2,
          notionId: 'coll.n0',
          chapterId: 'coll_ch',
          subjectId: 'maths',
        },
        {
          id: 'q3',
          type: 'num',
          prompt: 'Calcule 7 + 8',
          answer: 15,
          explanation: '15',
          tier: 2,
          notionId: 'coll.n0',
          chapterId: 'coll_ch',
          subjectId: 'maths',
        },
      ],
    });

    const baseCard: AtomicSessionCard = {
      id: 'amorce_coll_0',
      phase: 'amorce',
      subjectId: 'maths',
      subjectName: 'Mathématiques',
      chapterId: 'coll_ch',
      chapterTitle: 'Test',
      notionId: 'coll.n0',
      estimatedSec: 60,
      question: chStatic.questions[0],
      // Collides by ID with card 1
      directTestQuestion: chStatic.questions[1],
    };
    const autoCard: AtomicSessionCard = {
      id: 'auto_coll_1',
      phase: 'autonomy',
      subjectId: 'maths',
      subjectName: 'Mathématiques',
      chapterId: 'coll_ch',
      chapterTitle: 'Test',
      notionId: 'coll.n0',
      estimatedSec: 75,
      question: chStatic.questions[1],
    };

    // Case 1a: ID collision -> picks q3
    const freshById = pickFreshDirectTestQuestion(baseCard, [baseCard, autoCard], 0, chStatic, 'seed-id');
    expect(freshById?.id).toBe('q3');

    // Case 1b: Normalized prompt collision (different generated ID, same prompt with extra whitespace/casing) -> picks q3
    const promptCollidingCard: AtomicSessionCard = {
      ...baseCard,
      directTestQuestion: {
        ...chStatic.questions[1]!,
        id: 'gen_coll_ch_999',
        prompt: '  CALCULE   3 × 5  ',
      },
    };
    const freshByPrompt = pickFreshDirectTestQuestion(
      promptCollidingCard,
      [promptCollidingCard, autoCard],
      0,
      chStatic,
      'seed-prompt',
    );
    expect(freshByPrompt?.id).toBe('q3');

    // Case 2: Fixed-prompt `gloss` generator already used -> retries boundedly and falls through to unused static question
    const glossChapter = makeBaseChapter({
      id: 'gloss_ch',
      subjectId: 'hg',
      defaultNotion: 'gloss.n0',
      notions: ['gloss.n0'],
      gen: ['gloss'],
      glossary: [
        ['Métropole', 'Grande ville concentrant fonctions de commandement'],
        ['Périurbanisation', 'Étalement urbain autour des villes'],
        ['Bidonville', 'Quartier d’habitat précaire'],
        ['Mégalopole', 'Vaste région urbaine continue'],
      ],
      questions: [
        {
          id: 'gq1',
          type: 'text',
          prompt: 'Associe chaque notion à sa définition.',
          answer: 'a',
          explanation: 'e',
          tier: 2,
          notionId: 'gloss.n0',
          chapterId: 'gloss_ch',
          subjectId: 'hg',
        },
        {
          id: 'gq2',
          type: 'text',
          prompt: 'Quelle ville mondiale domine l’Amérique du Nord ?',
          answer: 'New York',
          explanation: 'New York',
          tier: 2,
          notionId: 'gloss.n0',
          chapterId: 'gloss_ch',
          subjectId: 'hg',
        },
      ],
    });
    const glossCard: AtomicSessionCard = {
      id: 'amorce_gloss_0',
      phase: 'amorce',
      subjectId: 'hg',
      subjectName: 'Histoire-Géo & EMC',
      chapterId: 'gloss_ch',
      chapterTitle: 'Glossaire',
      notionId: 'gloss.n0',
      estimatedSec: 60,
      question: glossChapter.questions[0],
      directTestQuestion: {
        ...glossChapter.questions[0]!,
        id: 'gen_gloss_dup',
      },
    };
    const freshGloss = pickFreshDirectTestQuestion(glossCard, [glossCard], 0, glossChapter, 'seed-gloss');
    expect(freshGloss?.id).toBe('gq2');

    // Case 3: Exhausted 1-Q chapter -> falls back gracefully without returning undefined or throwing
    const oneQCh = makeBaseChapter({
      id: 'one_q',
      subjectId: 'maths',
      defaultNotion: 'one.n0',
      notions: ['one.n0'],
      questions: [chStatic.questions[0]!],
    });
    const oneCard: AtomicSessionCard = {
      id: 'amorce_one_0',
      phase: 'amorce',
      subjectId: 'maths',
      subjectName: 'Mathématiques',
      chapterId: 'one_q',
      chapterTitle: '1Q',
      notionId: 'one.n0',
      estimatedSec: 60,
      question: oneQCh.questions[0],
    };
    const fallbackOne = pickFreshDirectTestQuestion(oneCard, [oneCard], 0, oneQCh, 'seed-1q');
    expect(fallbackOne?.id).toBe('q1');
  });

  it('accepts F12-schema additive BuildSessionOptions (scopeNotionIds, studyPace, mode) without breaking session generation', () => {
    const db = createEmptyDatabase(1000);
    const sessRem = buildDailySession(db, index, {
      todayIso: '2026-12-06',
      scopeChapterId: 'm_pyth',
      scopeNotionIds: ['m.4.pyth_hyp'],
      studyPace: 'fast',
      mode: 'remediation',
      seed: 'f12-opts-1',
    });
    expect(sessRem.cards.length).toBeGreaterThanOrEqual(1);

    const sessChallenge = buildDailySession(db, index, {
      todayIso: '2026-12-06',
      studyPace: 'standard',
      mode: 'challenge',
      seed: 'f12-opts-2',
    });
    expect(sessChallenge.cards.length).toBeGreaterThanOrEqual(8);
  });
});

describe('M1a — F10 & F06 Blocker Triage & BlockerDrawer', () => {
  const index = createContentIndex();

  afterEach(() => {
    cleanup();
  });

  it('preserves HTML in blocker results while keeping socraticContext strictly plain text, and resolves structured prereqs including 5e bridges & hg subDomain disambiguation', () => {
    const powResults = searchHomeworkBlockers('puissances', index);
    expect(powResults.length).toBeGreaterThan(0);
    const withSup = powResults.find((r) => /<sup>/i.test(r.methodText) || /<sup>/i.test(r.trapText));
    expect(withSup).toBeDefined();
    // Socratic prompt fields remain strictly plain text (no raw HTML tags)
    expect(withSup!.socraticContext.methodSteps).not.toMatch(/<\/?[a-z]/i);
    expect(withSup!.socraticContext.commonTrap).not.toMatch(/<\/?[a-z]/i);
    // Direct 4e prereq on m_pow -> m_rel
    const mPowRes = powResults.find((r) => r.chapterId === 'm_pow');
    expect(mPowRes?.prereqs.some((p) => p.chapterId === 'm_rel' && p.subjectId === 'maths')).toBe(
      true,
    );
    expect(mPowRes?.prereqLabels.length).toBeGreaterThan(0);

    // Pythagore: m.6.fig_tri_rect (chapterId 'm6_fig' absent in 4e) resolves to bridge 'm_5e'
    const pythResults = searchHomeworkBlockers('Pythagore', index);
    const pythFirst = pythResults[0]!;
    expect(pythFirst.prereqs.some((p) => p.chapterId === 'm_5e')).toBe(true);
    expect(pythFirst.prereqs.some((p) => p.chapterId === 'm_pyth')).toBe(true);
    expect(pythFirst.prereqLabels.length).toBe(pythFirst.prereqs.length);

    // hg bridge disambiguation: g_urb -> g_5e (geo), h_xviii -> h_5e (hist)
    const geoRes = searchHomeworkBlockers('urbanisation', index).find((r) => r.chapterId === 'g_urb');
    expect(geoRes).toBeDefined();
    expect(geoRes!.prereqs.length).toBeGreaterThan(0);
    expect(geoRes!.prereqs.every((p) => p.chapterId === 'g_5e')).toBe(true);

    const histRes = searchHomeworkBlockers('Lumières', index).find((r) => r.chapterId === 'h_xviii');
    expect(histRes).toBeDefined();
    expect(histRes!.prereqs.length).toBeGreaterThan(0);
    expect(histRes!.prereqs.every((p) => p.chapterId === 'h_5e')).toBe(true);

    // Raw HTML / XSS in user query MUST be stripped from socraticContext.studentQuestion
    const xssPyth = searchHomeworkBlockers('<img src=x onerror=1> pythagore', index);
    expect(xssPyth.length).toBeGreaterThan(0);
    for (const r of xssPyth) {
      expect(r.socraticContext.studentQuestion).toBe('pythagore');
      expect(r.socraticContext.studentQuestion).not.toMatch(/<\/?[a-z]/i);
    }
    const htmlTens = searchHomeworkBlockers('<b>tension</b>', index);
    expect(htmlTens.length).toBeGreaterThan(0);
    for (const r of htmlTens) {
      expect(r.socraticContext.studentQuestion).toBe('tension');
      expect(r.socraticContext.studentQuestion).not.toMatch(/<\/?[a-z]/i);
    }
  });

  it('strips entity-encoded HTML tags deeply in queries & socraticContext while preserving math inequalities', () => {
    // Dropped-content entity-encoded tag must strip to "" and never match bogus tokens in normQuery
    expect(searchHomeworkBlockers('&lt;style&gt;style&lt;/style&gt;', index)).toEqual([]);

    // Entity-encoded HTML tags (named, decimal, hex, double-encoded, with attributes, dropped content)
    const encodedCases: Array<[string, string]> = [
      ['&lt;b&gt;tension&lt;/b&gt;', 'tension'],
      ['&lt;i&gt;pythagore&lt;/i&gt;', 'pythagore'],
      ['&lt;a&gt;fraction&lt;/a&gt;', 'fraction'],
      ['&lt;a on=1&gt; tension', 'tension'],
      ['&#60;b&#62;tension&#60;/b&#62;', 'tension'],
      ['&#x3c;b&#x3e;tension&#x3c;/b&#x3e;', 'tension'],
      ['&amp;lt;b&amp;gt;tension&amp;lt;/b&amp;gt;', 'tension'],
      ['&lt;style&gt;style&lt;/style&gt; tension', 'tension'],
    ];

    for (const [query, expected] of encodedCases) {
      const res = searchHomeworkBlockers(query, index, { limit: 10 });
      expect(res.length).toBeGreaterThan(0);
      for (const r of res) {
        expect(r.socraticContext.studentQuestion).toBe(expected);
        expect(r.socraticContext.studentQuestion).not.toMatch(/<\/?[a-z]/i);
      }
    }

    // Math inequalities (raw and entity-encoded) must remain intact
    const synCh = makeBaseChapter({
      id: 'syn_ineq',
      title: 'Inégalités &lt;b&gt;encodées&lt;/b&gt; x &lt; 3 &amp; y &gt; 2',
      defaultNotion: 'syn.ineq',
      notions: ['syn.ineq'],
      synth: {
        rules: [],
        methods: [
          {
            id: 'syn_ineq:m0',
            chapterId: 'syn_ineq',
            subjectId: 'maths',
            notionId: 'syn.ineq',
            ifAsked: 'Comparer &lt;i&gt;x &lt; 3 &amp; y &gt; 2&lt;/i&gt;',
            method: 'Vérifier x &lt; 3 &amp; y &gt; 2 et &lt;b&gt;conclure&lt;/b&gt;',
            trap: '&lt;style&gt;evil&lt;/style&gt;Attention aux signes',
          },
        ],
      },
    });
    const synIdx = createContentIndex({ gradePack: makeSyntheticGradePack([synCh]) });

    const rawIneq = searchHomeworkBlockers('x < 3 & y > 2', synIdx);
    expect(rawIneq).toHaveLength(1);
    expect(rawIneq[0]!.socraticContext.studentQuestion).toBe('x < 3 & y > 2');

    const encodedIneq = searchHomeworkBlockers('x &lt; 3 &amp; y &gt; 2', synIdx);
    expect(encodedIneq).toHaveLength(1);
    expect(encodedIneq[0]!.socraticContext.studentQuestion).toBe('x < 3 & y > 2');

    // Entity-encoded tags in chapter/method fields are also stripped in socraticContext while preserving inequalities
    const ctx = encodedIneq[0]!.socraticContext;
    expect(ctx.chapterTitle).toBe('Inégalités encodées x < 3 & y > 2');
    expect(ctx.methodIfAsked).toBe('Comparer x < 3 & y > 2');
    expect(ctx.methodSteps).toBe('Vérifier x < 3 & y > 2 et conclure');
    expect(ctx.commonTrap).toBe('Attention aux signes');
    for (const field of [
      ctx.chapterTitle,
      ctx.methodIfAsked,
      ctx.methodSteps,
      ctx.commonTrap,
      ctx.studentQuestion,
    ]) {
      expect(field).not.toMatch(/<\/?[a-z]/i);
    }
  });

  it('resolves explicit method.workedExampleId and filters unresolvable prereqs gracefully on synthetic index', () => {
    const synCh = makeBaseChapter({
      id: 'syn_blocker',
      title: 'Optique synthétique',
      defaultNotion: 'syn.opt',
      notions: ['syn.opt'],
      workedExamples: [
        {
          id: 'we_0',
          chapterId: 'syn_blocker',
          lessonIndex: 0,
          heading: 'Premier exemple',
          html: '<p>Premier exemple HTML</p>',
          kind: 'worked_example',
        },
        {
          id: 'we_1',
          chapterId: 'syn_blocker',
          lessonIndex: 1,
          heading: 'Second exemple',
          html: '<p>Second exemple ciblé HTML</p>',
          kind: 'worked_example',
        },
      ],
      synth: {
        rules: [],
        methods: [
          {
            id: 'syn_blocker:m0',
            chapterId: 'syn_blocker',
            subjectId: 'maths',
            notionId: 'syn.opt',
            workedExampleId: 'we_1',
            ifAsked: 'Calculer une distance <b>focale</b>',
            method: 'Appliquer 10<sup>2</sup>',
            trap: 'Ne pas oublier l’unité',
          },
        ],
      },
    });
    const synPack = makeSyntheticGradePack(
      [synCh],
      [
        {
          id: 'syn.opt',
          subjectId: 'maths',
          level: '4e',
          chapterId: 'syn_blocker',
          label: 'Optique',
          prereqs: ['syn.missing_prereq'],
          isPrereqRef: false,
        },
        {
          id: 'syn.missing_prereq',
          subjectId: 'maths',
          level: '5e',
          chapterId: 'nonexistent_ch',
          label: 'Prérequis introuvable',
          prereqs: [],
          isPrereqRef: true,
        },
      ],
    );
    const synIdx = createContentIndex({ gradePack: synPack });
    const results = searchHomeworkBlockers('focale', synIdx);
    expect(results).toHaveLength(1);
    expect(results[0]!.workedExampleHtml).toContain('Second exemple ciblé HTML');
    // Unresolvable prereq (no chapter and no *_5e bridge in synthetic index) is filtered from clickable prereqs
    expect(results[0]!.prereqs).toEqual([]);
    // Yet prereqLabels retains the label for backward compatibility
    expect(results[0]!.prereqLabels).toEqual(['Prérequis introuvable']);
  });

  it('renders RichText <sup> in BlockerDrawer, exposes clickable blocker-prereq-btn, and preserves all 8 legacy data-testids', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    resetMemoryFallback();
    await saveDatabase(createEmptyDatabase(1000));
    window.location.hash = '#/';

    const onClose = vi.fn();
    let appCtx: ReturnType<typeof useApp> | null = null;
    const Harness: React.FC = () => {
      appCtx = useApp();
      return React.createElement(BlockerDrawer, { open: true, onClose });
    };

    render(React.createElement(AppProvider, null, React.createElement(Harness)));
    await waitFor(() => expect(appCtx?.ready).toBe(true));

    expect(screen.getByTestId('blocker-drawer')).toBeTruthy();
    const searchInput = screen.getByTestId('blocker-search-input');

    // Search "puissances" -> actual <sup> elements rendered inside blocker-result-card (no literal "<sup>" text)
    fireEvent.change(searchInput, { target: { value: 'puissances' } });
    const cards = screen.getAllByTestId('blocker-result-card');
    expect(cards.length).toBeGreaterThan(0);
    const methodBoxes = screen.getAllByTestId('blocker-method-text');
    expect(methodBoxes.length).toBeGreaterThan(0);
    expect(
      cards.some((card) => card.querySelector('sup') !== null),
    ).toBe(true);
    expect(cards[0]!.textContent).not.toContain('<sup>');

    // Verify socratic prompt box & copy button testids work
    const socraticBtn = screen.getAllByTestId('blocker-socratic-btn')[0]!;
    fireEvent.click(socraticBtn);
    const promptBox = screen.getByTestId('socratic-prompt-box') as HTMLTextAreaElement;
    expect(promptBox.value).not.toMatch(/<\/?[a-z]/i);
    expect(screen.getByTestId('socratic-copy-btn')).toBeTruthy();
    expect(screen.getAllByTestId('blocker-practice-btn').length).toBeGreaterThan(0);

    // Search "Pythagore" -> clickable blocker-prereq-btn closes drawer and launches scoped session
    fireEvent.change(searchInput, { target: { value: 'Pythagore' } });
    const prereqBtns = screen.getAllByTestId('blocker-prereq-btn');
    expect(prereqBtns.length).toBeGreaterThan(0);
    const firstPrereqChapterId = prereqBtns[0]!.getAttribute('data-chapter-id');
    expect(firstPrereqChapterId).toBeTruthy();

    fireEvent.click(prereqBtns[0]!);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(appCtx!.route).toBe('#/session');
    expect(appCtx!.activeSession?.built.cards[0]?.chapterId).toBe(firstPrereqChapterId);
  });
});
