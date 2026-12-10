import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createContentIndex } from '../../src/core/content-index';
import type { Chapter, GradePack, MethodItem } from '../../src/core/types';
import { getGradePack } from '../../src/data/registry';
import type { BuiltSession } from '../../src/engines/session-orchestrator';
import { createEmptyDatabase, dbToSyncPayload, resetMemoryFallback } from '../../src/storage/db';
import { ExplorerView } from '../../src/ui/explorer/ExplorerView';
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

function makeMockAppContext(
  overrides: Partial<ReturnType<typeof actualUseApp>> = {},
): ReturnType<typeof actualUseApp> {
  const contentIndex = createContentIndex();
  const db = createEmptyDatabase();
  const emptyBuilt: BuiltSession = {
    id: 'syn_m3_session',
    round: 1,
    date: '2026-12-08',
    hasNotebook: true,
    estimatedMinutes: 5,
    cards: [],
    subjectsIncluded: ['maths'],
  };
  return {
    ready: true,
    isOffline: false,
    route: '#/explorer',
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

function makeSyntheticGradePackWithChapter(ch: Chapter): GradePack {
  const base = getGradePack('4e');
  return {
    ...base,
    subjects: {
      ...base.subjects,
      maths: {
        ...base.subjects.maths,
        chapters: [ch],
      },
    },
  };
}

function openChapterCard(chapterId: string): HTMLElement {
  const card = screen
    .getAllByTestId('explorer-chapter-card')
    .find((el) => el.getAttribute('data-chapter-id') === chapterId);
  expect(card).toBeTruthy();
  fireEvent.click(card!);
  return screen.getByTestId('explorer-chapter-detail');
}

describe('M3a — content-index.ts workedExampleId & notionId forwarding', () => {
  it('forwards and trims valid notionId and workedExampleId across getMethod, getMethods, and getMethodsForChapter while rejecting forbidden/blank keys', () => {
    const methods: MethodItem[] = [
      {
        id: 'syn_idx:m0',
        chapterId: 'syn_idx',
        subjectId: 'maths',
        notionId: '  m4.pyth.direct  ',
        workedExampleId: '  syn_idx:ex0  ',
        ifAsked: 'Calculer une hypoténuse',
        method: 'Appliquer a² + b² = c².',
        trap: 'Ne pas oublier la racine carrée.',
      },
      {
        id: 'syn_idx:m1',
        chapterId: 'syn_idx',
        subjectId: 'maths',
        notionId: '__proto__',
        workedExampleId: 'constructor',
        ifAsked: 'Test sécurité clés interdites',
        method: 'Doit rejeter __proto__ et constructor.',
        trap: 'Piège sécurité.',
      },
      {
        id: 'syn_idx:m2',
        chapterId: 'syn_idx',
        subjectId: 'maths',
        notionId: '   ',
        workedExampleId: '   ',
        ifAsked: 'Test espaces vides',
        method: 'Doit ignorer les chaînes blanches.',
        trap: 'Piège blanc.',
      },
    ];

    const synChapter: Chapter = {
      id: 'syn_idx',
      subjectId: 'maths',
      level: '4e',
      title: 'Chapitre Index Synthétique',
      theme: 'Géométrie',
      defaultNotion: 'm4.pyth.direct',
      notions: ['m4.pyth.direct'],
      tagToNotion: {},
      keys: [],
      lesson: [{ heading: 'Cours', html: '<p>Contenu</p>' }],
      workedExamples: [
        {
          id: 'syn_idx:ex0',
          kind: 'worked_example',
          chapterId: 'syn_idx',
          lessonIndex: 0,
          heading: 'Exemple lié',
          html: '<p>3<sup>2</sup> + 4<sup>2</sup> = 25</p>',
        },
      ],
      pitfalls: [],
      laws: [],
      formulas: [],
      synth: {
        rules: [{ kind: 'rule', title: 'Règle', body: '<b>Texte</b>' }],
        methods,
      },
      questions: [],
      dsts: [],
      gen: [],
      ngen: 0,
      glossary: [],
      flashcards: [],
      timeline: [],
    };

    const idx = createContentIndex({
      gradePack: makeSyntheticGradePackWithChapter(synChapter),
    });

    const m0 = idx.getMethod('syn_idx:m0');
    expect(m0).not.toBeNull();
    expect(m0?.notionId).toBe('m4.pyth.direct');
    expect(m0?.workedExampleId).toBe('syn_idx:ex0');

    const byNotion = idx.getMethods({ notionId: 'm4.pyth.direct' });
    expect(byNotion).toHaveLength(1);
    expect(byNotion[0]?.id).toBe('syn_idx:m0');
    expect(byNotion[0]?.workedExampleId).toBe('syn_idx:ex0');

    const chMethods = idx.getMethodsForChapter('syn_idx');
    expect(chMethods).toHaveLength(3);
    expect(chMethods[0]?.workedExampleId).toBe('syn_idx:ex0');

    // Forbidden & blank keys must be omitted (not stored)
    const m1 = idx.getMethod('syn_idx:m1');
    expect(m1?.notionId).toBeUndefined();
    expect(m1?.workedExampleId).toBeUndefined();

    const m2 = idx.getMethod('syn_idx:m2');
    expect(m2?.notionId).toBeUndefined();
    expect(m2?.workedExampleId).toBeUndefined();
  });
});

describe('M3a — F19 Semantic Lesson CSS & Dark/Mobile Tokens in src/styles/app.css', () => {
  const cssPath = path.resolve(process.cwd(), 'src/styles/app.css');
  const css = fs.readFileSync(cssPath, 'utf8');

  it('styles all 8 semantic .cap-richtext classes in light and dark modes', () => {
    const requiredSelectors = [
      '.cap-richtext .law',
      '.cap-richtext .ok',
      '.cap-richtext .warn',
      '.cap-richtext .formula',
      '.cap-richtext .table-scroll',
      '.cap-richtext table.t',
      '.cap-richtext .fig',
      '.cap-richtext .symgrid',
    ];
    for (const sel of requiredSelectors) {
      expect(css).toContain(sel);
    }

    // Dark-mode overrides + raw SVG light plate for hardcoded dark ink
    expect(css).toContain('[data-theme="dark"] .cap-richtext .law');
    expect(css).toContain('[data-theme="dark"] .cap-richtext .ok');
    expect(css).toContain('[data-theme="dark"] .cap-richtext .warn');
    expect(css).toContain('[data-theme="dark"] .cap-richtext .law .formula');
    expect(css).toContain('[data-theme="dark"] .cap-richtext > .fig:not(.v9-svg-fig)');
    expect(css).toContain('#F8FAFC');
  });

  it('defines --svg-* tokens in both :root and [data-theme="dark"] and restores Tailwind Preflight rich-text elements', () => {
    const darkIdx = css.indexOf('[data-theme="dark"]');
    expect(darkIdx).toBeGreaterThan(0);
    const lightBlock = css.slice(0, darkIdx);
    const darkBlock = css.slice(darkIdx);

    for (const token of ['--svg-ink:', '--svg-bg:', '--svg-arrow:', '--svg-grid:', '--svg-accent:']) {
      expect(lightBlock).toContain(token);
      expect(darkBlock).toContain(token);
    }

    for (const sel of [
      '.cap-richtext h3',
      '.cap-richtext ul',
      '.cap-richtext ol',
      '.cap-richtext blockquote',
      '.cap-richtext code',
      '.cap-richtext sup',
      '.cap-richtext svg',
    ]) {
      expect(css).toContain(sel);
    }
  });

  it('includes mobile overflow guards for unwrapped tables, .table-scroll, .symgrid, and Explorer 4-tab UI classes', () => {
    expect(css).toMatch(/@media\s*\(max-width:\s*640px\)/);
    expect(css).toMatch(/@media\s*\(max-width:\s*480px\)/);
    expect(css).toContain('.cap-richtext :not(.table-scroll) > table');
    expect(css).toContain('.cap-richtext .table-scroll > table');
    expect(css).toContain('display: table;');
    expect(css).toContain('overflow-x: auto;');

    const explorerClasses = [
      '.cap-explorer-tabs',
      '.cap-explorer-tab',
      '.cap-accordion',
      '.cap-fig-pair',
      '.cap-rule-card',
      '.cap-rule-badge--rule',
      '.cap-rule-badge--structure',
      '.cap-rule-badge--formula',
      '.cap-rule-badge--repere',
      '.cap-method-card',
      '.cap-method-trap',
      '.cap-glossary-chip',
      '.cap-glossary-popover',
      '.cap-flashcard',
      '.cap-timeline',
      '.cap-timeline-bands',
    ];
    for (const cls of explorerClasses) {
      expect(css).toContain(cls);
    }
  });
});

describe('M3a — F20 ExplorerView 4-Tab Exploratory Course UI', () => {
  beforeEach(() => {
    mockAppOverride = null;
    resetMemoryFallback();
  });

  afterEach(() => {
    mockAppOverride = null;
    cleanup();
  });

  it('preserves immediate visibility on chapter open (CTA, SVG, lab, m_pow <sup>, back button first, dynamic DST count, zero IE/Retourner)', async () => {
    render(React.createElement(AppProvider, null, React.createElement(ExplorerView)));

    await waitFor(() => {
      expect(screen.getByTestId('explorer-view')).toBeTruthy();
    });

    // Contrôle Blanc spotlight card uses dynamic DST count and has zero "IE" mention
    const cbSpotlight = screen.getByTestId('explorer-open-controle-blanc');
    expect(cbSpotlight.textContent).toContain('sujets types DST de 4e');
    expect(cbSpotlight.textContent).not.toMatch(/\bIE\b/);
    expect(screen.getByTestId('explorer-view').textContent).not.toContain('/20');

    // Open m_pyth: header CTA, chapter synth.fig SVG, and lab MUST be immediately visible without clicking any inner tab
    const pythDetail = openChapterCard('m_pyth');
    expect(within(pythDetail).getByTestId('explorer-chapter-practice-btn')).toBeTruthy();
    expect(screen.getAllByTestId('explorer-method-practice-btn').length).toBeGreaterThan(1);
    const svgBox = within(pythDetail).getByTestId('card-svg-figure');
    expect(svgBox.querySelector('svg')).not.toBeNull();
    const labBox = within(pythDetail).getByTestId('explorer-lab-container');
    expect(labBox.querySelector('[data-testid="interactive-lab"]')).not.toBeNull();

    // First button inside explorer-chapter-detail MUST be the back button matching /retour/i aria-label
    const firstBtn = pythDetail.querySelector('button');
    expect(firstBtn).not.toBeNull();
    expect(firstBtn?.getAttribute('data-testid')).toBe('explorer-back-btn');
    expect(firstBtn?.getAttribute('aria-label')).toMatch(/retour/i);
    expect(firstBtn?.textContent).toContain('Tous les chapitres');

    // Back button returns to chapter grid
    fireEvent.click(firstBtn!);
    expect(screen.queryByTestId('explorer-chapter-detail')).toBeNull();

    // Open m_pow: <sup> intact immediately on default 'methods' tab (preserves M1b contract)
    const powDetail = openChapterCard('m_pow');
    expect(powDetail.querySelectorAll('sup').length).toBeGreaterThan(0);
    expect(powDetail.textContent).not.toContain('<sup>');
    expect(screen.getAllByTestId('explorer-method-practice-btn').length).toBeGreaterThan(0);

    // Open p_tens: <sub> intact immediately on default 'methods' tab
    fireEvent.click(screen.getByTestId('explorer-back-btn'));
    const tensDetail = openChapterCard('p_tens');
    expect(tensDetail.querySelectorAll('sub').length).toBeGreaterThan(0);
    expect(tensDetail.textContent).not.toContain('<sub>');
  });

  it('exposes accessible 4-tab bar with ARIA attributes and keyboard navigation', async () => {
    render(React.createElement(AppProvider, null, React.createElement(ExplorerView)));
    await waitFor(() => expect(screen.getByTestId('explorer-view')).toBeTruthy());

    openChapterCard('m_pyth');

    const tablist = screen.getByTestId('explorer-chapter-tabs');
    expect(tablist.getAttribute('role')).toBe('tablist');

    const tabMethods = screen.getByTestId('explorer-tab-methods');
    const tabCours = screen.getByTestId('explorer-tab-cours');
    const tabExamples = screen.getByTestId('explorer-tab-examples');
    const tabGlossary = screen.getByTestId('explorer-tab-glossary');

    for (const t of [tabMethods, tabCours, tabExamples, tabGlossary]) {
      expect(t.getAttribute('role')).toBe('tab');
    }

    // Default active tab is 'methods'
    expect(tabMethods.getAttribute('aria-selected')).toBe('true');
    expect(tabCours.getAttribute('aria-selected')).toBe('false');
    expect(screen.getByTestId('explorer-tab-panel').getAttribute('role')).toBe('tabpanel');

    // ArrowRight moves to 'cours'
    fireEvent.keyDown(tabMethods, { key: 'ArrowRight' });
    expect(tabCours.getAttribute('aria-selected')).toBe('true');

    // End moves to 'glossary'
    fireEvent.keyDown(tabCours, { key: 'End' });
    expect(tabGlossary.getAttribute('aria-selected')).toBe('true');

    // ArrowLeft moves to 'examples'
    fireEvent.keyDown(tabGlossary, { key: 'ArrowLeft' });
    expect(tabExamples.getAttribute('aria-selected')).toBe('true');

    // Home moves back to 'methods'
    fireEvent.keyDown(tabExamples, { key: 'Home' });
    expect(tabMethods.getAttribute('aria-selected')).toBe('true');
  });

  it('Tab Comprendre le cours: renders synth.rules (preserving <br> & overline on m_stat), collapsible accordions, b.fig + b.fig2, p_int inlineFigs without [[FIG: leak, and excludes empty widget-only block p_int.lesson[7]', async () => {
    render(React.createElement(AppProvider, null, React.createElement(ExplorerView)));
    await waitFor(() => expect(screen.getByTestId('explorer-view')).toBeTruthy());

    // 1. m_pyth: accordions + toggle all + b.fig & b.fig2
    openChapterCard('m_pyth');
    fireEvent.click(screen.getByTestId('explorer-tab-cours'));

    const pythBlocks = screen.getAllByTestId('explorer-lesson-block');
    expect(pythBlocks.length).toBeGreaterThan(2);

    // Block 0 is open by default, block 1 is collapsed
    const trigger0 = pythBlocks[0]!.querySelector('button')!;
    const trigger1 = pythBlocks[1]!.querySelector('button')!;
    expect(trigger0.getAttribute('aria-expanded')).toBe('true');
    expect(trigger1.getAttribute('aria-expanded')).toBe('false');

    // Toggle block 0 closed and back open
    fireEvent.click(trigger0);
    expect(trigger0.getAttribute('aria-expanded')).toBe('false');

    // "Tout déplier" expands all blocks so fig and fig2 both render
    const toggleAllBtn = screen.getByTestId('explorer-lesson-toggle-all');
    expect(toggleAllBtn.textContent).toContain('Tout déplier');
    fireEvent.click(toggleAllBtn);
    expect(toggleAllBtn.textContent).toContain('Tout replier');

    const pythDetail = screen.getByTestId('explorer-chapter-detail');
    expect(pythDetail.querySelector('[data-testid^="explorer-lesson-fig-"] svg')).not.toBeNull();
    expect(pythDetail.querySelector('[data-testid^="explorer-lesson-fig2-"] svg')).not.toBeNull();

    // "Tout replier" collapses all blocks
    fireEvent.click(toggleAllBtn);
    expect(trigger0.getAttribute('aria-expanded')).toBe('false');
    expect(trigger1.getAttribute('aria-expanded')).toBe('false');

    // 2. p_int: inlineFigs expand to <svg> inside .symgrid with zero [[FIG: leak, and empty lesson[7] excluded
    fireEvent.click(screen.getByTestId('explorer-back-btn'));
    const pIntDetail = openChapterCard('p_int');
    expect(within(pIntDetail).getByTestId('explorer-lab-container')).toBeTruthy();

    fireEvent.click(screen.getByTestId('explorer-tab-cours'));
    const pIntBlocks = screen.getAllByTestId('explorer-lesson-block');
    // p_int has 8 lesson entries in JSON, lesson[7] is empty widget-only => 7 rendered blocks
    expect(pIntBlocks).toHaveLength(7);
    expect(pIntBlocks.some((el) => el.textContent?.includes('Mini-labo'))).toBe(false);

    // Block 0 has .symgrid with 10 inline SVGs ([[FIG:p_int_l0_0..9]])
    const symgrid = pIntDetail.querySelector('.symgrid');
    expect(symgrid).not.toBeNull();
    expect(symgrid!.querySelectorAll('svg').length).toBeGreaterThanOrEqual(10);
    expect(pIntDetail.textContent).not.toContain('[[FIG:');

    // 3. m_stat: synth.rules rendered via <RichText> (as="div") preserving <br> and overline span
    fireEvent.click(screen.getByTestId('explorer-back-btn'));
    openChapterCard('m_stat');
    fireEvent.click(screen.getByTestId('explorer-tab-cours'));

    const rulesBox = screen.getByTestId('explorer-synth-rules');
    const ruleCards = within(rulesBox).getAllByTestId('explorer-synth-rule');
    expect(ruleCards.length).toBeGreaterThanOrEqual(4);
    expect(rulesBox.querySelector('span[style*="overline"]')).not.toBeNull();
    expect(rulesBox.textContent).toContain('Formule');
  });

  it('Tab Méthodes pas à pas: renders <RichText> (<sub> on p_tens), interactive glossary chips, matched workedExampleId preview + jump, and per-method practice CTA', async () => {
    const launchDailySession = vi.fn();

    const synChapter: Chapter = {
      id: 'syn_m3_ch',
      subjectId: 'maths',
      level: '4e',
      title: 'Chapitre Méthodes & Exemples',
      theme: 'Géométrie',
      defaultNotion: 'm4.pyth.direct',
      notions: ['m4.pyth.direct'],
      tagToNotion: {},
      keys: [],
      lesson: [{ heading: 'Cours 1', html: '<p>Cours complet.</p>' }],
      workedExamples: [
        {
          id: 'syn_m3_ch:ex0',
          kind: 'worked_example',
          chapterId: 'syn_m3_ch',
          lessonIndex: 0,
          heading: 'Exemple 1 — Calcul direct',
          html: '<p>BC<sup>2</sup> = 3<sup>2</sup> + 4<sup>2</sup> = 25 donc BC = 5 cm.</p>',
        },
        {
          id: 'syn_m3_ch:ex1',
          kind: 'worked_example',
          chapterId: 'syn_m3_ch',
          lessonIndex: 0,
          heading: 'Exemple 2 — Côté de l’angle droit',
          html: '<p>AC<sup>2</sup> = 13<sup>2</sup> − 5<sup>2</sup> = 144 donc AC = 12 cm.</p>',
        },
      ],
      pitfalls: [],
      laws: [],
      formulas: [],
      synth: {
        rules: [
          { kind: 'rule', title: 'Règle', body: 'Règle<br>ligne 2' },
          { kind: 'structure', title: 'Structure', body: 'Structure <b>clé</b>' },
          { kind: 'formula', title: 'Formule', body: 'a<sup>2</sup> + b<sup>2</sup> = c<sup>2</sup>' },
          { kind: 'repere', title: 'Repère', body: 'Repère important' },
        ],
        methods: [
          {
            id: 'syn_m3_ch:m0',
            chapterId: 'syn_m3_ch',
            subjectId: 'maths',
            notionId: 'm4.pyth.direct',
            workedExampleId: 'syn_m3_ch:ex1',
            ifAsked: 'Calculer un côté avec <b>l’hypoténuse</b> (U<sub>R</sub>)',
            method: '1. Identifier l’hypoténuse.<br>2. Soustraire les carrés : AC<sup>2</sup> = BC<sup>2</sup> − AB<sup>2</sup>.',
            trap: 'Ne pas additionner quand on cherche un côté de l’angle droit.',
          },
        ],
      },
      questions: [],
      dsts: [],
      gen: [],
      ngen: 0,
      glossary: [
        ['Hypoténuse', 'Côté le plus long d’un triangle rectangle, opposé à l’angle droit.'],
        ['Théorème', 'Propriété mathématique démontrée.'],
      ],
      flashcards: [],
      timeline: [],
    };

    mockAppOverride = makeMockAppContext({
      contentIndex: createContentIndex({
        gradePack: makeSyntheticGradePackWithChapter(synChapter),
      }),
      launchDailySession,
    });

    render(React.createElement(ExplorerView));
    const detail = openChapterCard('syn_m3_ch');

    // Verify <sub> and <sup> rendered cleanly
    expect(detail.querySelectorAll('sub').length).toBeGreaterThan(0);
    expect(detail.querySelectorAll('sup').length).toBeGreaterThan(0);

    // Interactive glossary chip matches "Hypoténuse" (and not "Théorème")
    const chips = within(detail).getAllByTestId('explorer-method-glossary-btn');
    expect(chips).toHaveLength(1);
    expect(chips[0]!.textContent).toContain('Hypoténuse');

    // Click chip -> opens popover with exact definition
    fireEvent.click(chips[0]!);
    const popover = within(detail).getByTestId('explorer-method-glossary-popover');
    expect(popover.textContent).toContain('Côté le plus long');
    // Clicking again closes popover
    fireEvent.click(chips[0]!);
    expect(within(detail).queryByTestId('explorer-method-glossary-popover')).toBeNull();

    // Linked workedExampleId preview toggle -> shows syn_m3_ch:ex1 and jumps to Exemples résolus
    const previewToggle = within(detail).getByTestId('explorer-method-example-toggle');
    fireEvent.click(previewToggle);
    const preview = within(detail).getByTestId('explorer-method-worked-example-preview');
    expect(preview.textContent).toContain('Exemple 2 — Côté de l’angle droit');
    expect(preview.querySelectorAll('sup').length).toBeGreaterThan(0);

    // Chapter header CTA passes scopeChapterId only
    const chapterPracticeBtn = within(detail).getByTestId('explorer-chapter-practice-btn');
    fireEvent.click(chapterPracticeBtn);
    expect(launchDailySession).toHaveBeenCalledWith({
      scopeChapterId: 'syn_m3_ch',
    });

    // Per-method practice CTA passes both scopeChapterId and scopeMethodId
    const practiceBtns = within(detail).getAllByTestId('explorer-method-practice-btn');
    expect(practiceBtns).toHaveLength(1);
    fireEvent.click(practiceBtns[0]!);
    expect(launchDailySession).toHaveBeenCalledWith({
      scopeChapterId: 'syn_m3_ch',
      scopeMethodId: 'syn_m3_ch:m0',
    });

    // Jump to Exemples résolus highlights ex1
    fireEvent.click(within(detail).getByTestId('explorer-method-open-example-btn'));
    expect(screen.getByTestId('explorer-tab-examples').getAttribute('aria-selected')).toBe('true');
    const exCards = screen.getAllByTestId('explorer-worked-example');
    expect(exCards).toHaveLength(2);
    const ex1Card = exCards.find((el) => el.getAttribute('data-example-id') === 'syn_m3_ch:ex1');
    expect(ex1Card?.textContent).toContain('Exemple lié');

    // All 4 rule kinds rendered with badges on Comprendre le cours tab
    fireEvent.click(screen.getByTestId('explorer-tab-cours'));
    const rulesContainer = screen.getByTestId('explorer-synth-rules');
    expect(rulesContainer.textContent).toContain('Règle');
    expect(rulesContainer.textContent).toContain('Structure');
    expect(rulesContainer.textContent).toContain('Formule');
    expect(rulesContainer.textContent).toContain('Repère');
    expect(rulesContainer.querySelector('br')).not.toBeNull();
  });

  it('Tab Exemples résolus: renders ALL 7 examples on m_pyth, ALL 6 on m_rel (no .slice(0, 3)), and graceful empty state on f_paragraphe_argumente_202611', async () => {
    render(React.createElement(AppProvider, null, React.createElement(ExplorerView)));
    await waitFor(() => expect(screen.getByTestId('explorer-view')).toBeTruthy());

    // m_pyth has 7 worked examples
    openChapterCard('m_pyth');
    fireEvent.click(screen.getByTestId('explorer-tab-examples'));
    expect(screen.getAllByTestId('explorer-worked-example')).toHaveLength(7);

    // m_rel has 6 worked examples
    fireEvent.click(screen.getByTestId('explorer-back-btn'));
    openChapterCard('m_rel');
    fireEvent.click(screen.getByTestId('explorer-tab-examples'));
    expect(screen.getAllByTestId('explorer-worked-example')).toHaveLength(6);

    // f_paragraphe_argumente_202611 currently has 0 worked examples -> clean empty state (or rendered examples if M3b adds them)
    fireEvent.click(screen.getByTestId('explorer-back-btn'));
    openChapterCard('f_paragraphe_argumente_202611');
    fireEvent.click(screen.getByTestId('explorer-tab-examples'));
    const pack = getGradePack('4e');
    const frChap = Object.values(pack.subjects)
      .flatMap((s) => s.chapters)
      .find((c) => c.id === 'f_paragraphe_argumente_202611');
    if (frChap && frChap.workedExamples.length === 0) {
      expect(screen.getByTestId('explorer-examples-empty')).toBeTruthy();
    } else {
      expect(screen.getAllByTestId('explorer-worked-example').length).toBe(
        frChap?.workedExamples.length ?? 0,
      );
    }
  });

  it('Tab Glossaire & Repères: live search filtering + empty state, HTML flip flashcards (zero "Retourner"), h_rev 13-date timeline + bands, and full state reset on chapter switch', async () => {
    render(React.createElement(AppProvider, null, React.createElement(ExplorerView)));
    await waitFor(() => expect(screen.getByTestId('explorer-view')).toBeTruthy());

    // 1. Open m_pow -> Glossaire & Repères: test HTML flashcards & zero "Retourner" trap
    openChapterCard('m_pow');
    fireEvent.click(screen.getByTestId('explorer-tab-glossary'));

    const flashSection = screen.getByTestId('explorer-flashcards-section');
    const flashCards = within(flashSection).getAllByTestId('explorer-flashcard-item');
    expect(flashCards.length).toBeGreaterThan(0);
    // HTML rendered as real <sup>/<b> tags on flashcards
    expect(flashSection.querySelectorAll('sup').length).toBeGreaterThan(0);
    expect(flashSection.textContent).not.toContain('<sup>');

    // No button inside explorer-chapter-detail (except back btn) may say "Retourner" or have "retour" aria-label
    const detail = screen.getByTestId('explorer-chapter-detail');
    const allButtons = Array.from(detail.querySelectorAll('button'));
    for (const btn of allButtons) {
      if (btn.getAttribute('data-testid') === 'explorer-back-btn') continue;
      expect(btn.textContent ?? '').not.toMatch(/retourner/i);
      expect(btn.getAttribute('aria-label') ?? '').not.toMatch(/retour|fermer|close|back/i);
    }

    // Independent flip on card 0 only
    expect(flashCards[0]!.getAttribute('aria-pressed')).toBe('false');
    expect(flashCards[1]!.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(flashCards[0]!);
    expect(flashCards[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(flashCards[0]!.getAttribute('data-flipped')).toBe('true');
    expect(flashCards[1]!.getAttribute('aria-pressed')).toBe('false');

    // Bulk toggle reveals all then hides all
    const bulkBtn = screen.getByTestId('explorer-flashcards-toggle-all');
    fireEvent.click(bulkBtn);
    expect(flashCards.every((c) => c.getAttribute('aria-pressed') === 'true')).toBe(true);
    expect(bulkBtn.textContent).toContain('Tout masquer');
    fireEvent.click(bulkBtn);
    expect(flashCards.every((c) => c.getAttribute('aria-pressed') === 'false')).toBe(true);

    // 2. Glossary search live filter & empty state on m_pyth
    fireEvent.click(screen.getByTestId('explorer-back-btn'));
    openChapterCard('m_pyth');
    fireEvent.click(screen.getByTestId('explorer-tab-glossary'));

    const allTerms = screen.getAllByTestId('explorer-glossary-item');
    expect(allTerms.length).toBeGreaterThan(3);

    const searchInput = screen.getByTestId('explorer-glossary-search');
    fireEvent.change(searchInput, { target: { value: 'hypotenuse' } });
    const filteredTerms = screen.getAllByTestId('explorer-glossary-item');
    expect(filteredTerms.length).toBeGreaterThanOrEqual(1);
    expect(filteredTerms.length).toBeLessThan(allTerms.length);

    fireEvent.change(searchInput, { target: { value: 'zzzz_terme_inexistant_xyz' } });
    expect(screen.queryAllByTestId('explorer-glossary-item')).toHaveLength(0);
    expect(screen.getByTestId('explorer-glossary-empty')).toBeTruthy();

    // Flip a flashcard on m_pyth before switching chapter to verify state reset
    const pythFlash = screen.getAllByTestId('explorer-flashcard-item')[0]!;
    fireEvent.click(pythFlash);
    expect(pythFlash.getAttribute('aria-pressed')).toBe('true');

    // 3. Switch to h_rev: state MUST reset to 'methods' tab, empty glossary search, unflipped flashcards
    fireEvent.click(screen.getByTestId('explorer-back-btn'));
    openChapterCard('h_rev');
    expect(screen.getByTestId('explorer-tab-methods').getAttribute('aria-selected')).toBe('true');

    // Open Glossaire & Repères on h_rev -> 13 timeline entries + period bands, clean reset search & flashcards
    fireEvent.click(screen.getByTestId('explorer-tab-glossary'));
    expect((screen.getByTestId('explorer-glossary-search') as HTMLInputElement).value).toBe('');
    expect(
      screen.getAllByTestId('explorer-flashcard-item')[0]!.getAttribute('aria-pressed'),
    ).toBe('false');

    const timelineSection = screen.getByTestId('explorer-timeline-section');
    expect(within(timelineSection).getAllByTestId('explorer-timeline-item')).toHaveLength(13);
    expect(within(timelineSection).getByTestId('explorer-timeline-bands')).toBeTruthy();
    expect(timelineSection.textContent).toContain('1789');
  });

  it('F10: Declutters top catalog chrome when a chapter is open and restores search/subject filters on back', async () => {
    render(React.createElement(AppProvider, null, React.createElement(ExplorerView)));
    await waitFor(() => expect(screen.getByTestId('explorer-view')).toBeTruthy());

    // Initial catalog state shows header banner, spotlight shortcuts, search input, and 8 subject buttons
    expect(screen.getByRole('heading', { name: 'Explorer la 4e' })).toBeTruthy();
    expect(screen.getByTestId('explorer-open-langues')).toBeTruthy();
    expect(screen.getByTestId('explorer-open-controle-blanc')).toBeTruthy();
    const searchInput = screen.getByPlaceholderText(/Rechercher un chapitre/i) as HTMLInputElement;
    expect(searchInput).toBeTruthy();
    const mathsSubjectBtn = screen.getByTestId('explorer-subject-maths');
    expect(mathsSubjectBtn).toBeTruthy();
    expect(
      screen.getByTestId('explorer-view').querySelectorAll('[data-testid^="explorer-subject-"]')
        .length,
    ).toBe(8);

    // Filter by Maths + search "pythagore", then open m_pyth
    fireEvent.click(mathsSubjectBtn);
    expect(mathsSubjectBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.change(searchInput, { target: { value: 'pythagore' } });
    openChapterCard('m_pyth');

    // Catalog chrome is hidden while chapter detail is open
    expect(screen.getByTestId('explorer-chapter-detail')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Explorer la 4e' })).toBeNull();
    expect(screen.queryByTestId('explorer-open-langues')).toBeNull();
    expect(screen.queryByTestId('explorer-open-controle-blanc')).toBeNull();
    expect(screen.queryByPlaceholderText(/Rechercher un chapitre/i)).toBeNull();
    expect(screen.queryByTestId('explorer-subject-maths')).toBeNull();

    // Clicking back restores top catalog chrome with preserved search query and active subject
    fireEvent.click(screen.getByTestId('explorer-back-btn'));
    expect(screen.queryByTestId('explorer-chapter-detail')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Explorer la 4e' })).toBeTruthy();
    expect(screen.getByTestId('explorer-open-langues')).toBeTruthy();
    expect(screen.getByTestId('explorer-open-controle-blanc')).toBeTruthy();
    expect(
      (screen.getByPlaceholderText(/Rechercher un chapitre/i) as HTMLInputElement).value,
    ).toBe('pythagore');
    expect(screen.getByTestId('explorer-subject-maths').getAttribute('aria-pressed')).toBe('true');
  });

  it('F10: Renders compact mobile (sm:hidden) and full desktop (hidden sm:inline) tab labels matching EXPLORER_TAB_* regexes', async () => {
    render(React.createElement(AppProvider, null, React.createElement(ExplorerView)));
    await waitFor(() => expect(screen.getByTestId('explorer-view')).toBeTruthy());

    openChapterCard('m_pyth');

    const expectedTabs = [
      {
        testId: 'explorer-tab-methods',
        shortLabel: 'Méthodes',
        fullLabel: 'Méthodes pas à pas',
        regex: /m[ée]thodes?/i,
      },
      {
        testId: 'explorer-tab-cours',
        shortLabel: 'Cours',
        fullLabel: 'Comprendre le cours',
        regex: /comprendre|cours|le[çc]on/i,
      },
      {
        testId: 'explorer-tab-examples',
        shortLabel: 'Exemples',
        fullLabel: 'Exemples résolus',
        regex: /exemples?/i,
      },
      {
        testId: 'explorer-tab-glossary',
        shortLabel: 'Glossaire',
        fullLabel: 'Glossaire & Repères',
        regex: /glossaire|rep[èe]res|lexique|d[ée]finitions|flashcards/i,
      },
    ] as const;

    for (const item of expectedTabs) {
      const tabBtn = screen.getByTestId(item.testId);
      const mobileSpan = tabBtn.querySelector('span.sm\\:hidden');
      const desktopSpan = tabBtn.querySelector('span.hidden.sm\\:inline');
      expect(mobileSpan).not.toBeNull();
      expect(desktopSpan).not.toBeNull();
      expect(mobileSpan?.textContent?.trim()).toBe(item.shortLabel);
      expect(desktopSpan?.textContent?.trim()).toBe(item.fullLabel);
      expect(mobileSpan?.textContent ?? '').toMatch(item.regex);
      expect(desktopSpan?.textContent ?? '').toMatch(item.regex);
    }
  });

  it('F10: Harmonizes chapter header pills with Glossaire & Repères tab badge count and handles singular/plural', async () => {
    render(React.createElement(AppProvider, null, React.createElement(ExplorerView)));
    await waitFor(() => expect(screen.getByTestId('explorer-view')).toBeTruthy());

    // m_pyth: 10 glossary + 14 flashcards = 24
    openChapterCard('m_pyth');
    const pythTabCount = screen
      .getByTestId('explorer-tab-glossary')
      .querySelector('.cap-explorer-tab-count')
      ?.textContent?.trim();
    const pythGlossaryPill = screen.getByTestId('explorer-header-glossary-pill');
    expect(pythTabCount).toBe('24');
    expect(pythGlossaryPill.textContent).toContain('24 termes & repères');
    expect(pythGlossaryPill.textContent).not.toMatch(/\b10 termes\b/);

    // h_rev: 10 glossary + 13 flashcards + 13 timeline = 36, and 1 worked example (singular)
    fireEvent.click(screen.getByTestId('explorer-back-btn'));
    openChapterCard('h_rev');
    const revTabCount = screen
      .getByTestId('explorer-tab-glossary')
      .querySelector('.cap-explorer-tab-count')
      ?.textContent?.trim();
    const revGlossaryPill = screen.getByTestId('explorer-header-glossary-pill');
    expect(revTabCount).toBe('36');
    expect(revGlossaryPill.textContent).toContain('36 termes & repères');
    expect(revGlossaryPill.textContent).not.toMatch(/\b10 termes\b/);
    expect(screen.getByTestId('explorer-header-pills').textContent).toContain('1 exemple');
    expect(screen.getByTestId('explorer-header-pills').textContent).not.toContain('1 exemples');
  });

  it('F10: Deduplicates explorer-chapter-practice-btn vs explorer-method-practice-btn and handles 0-method chapter gracefully', async () => {
    render(React.createElement(AppProvider, null, React.createElement(ExplorerView)));
    await waitFor(() => expect(screen.getByTestId('explorer-view')).toBeTruthy());

    // Real curriculum chapter m_pyth: 1 chapter CTA + 4 method CTAs
    const pythDetail = openChapterCard('m_pyth');
    expect(within(pythDetail).getAllByTestId('explorer-chapter-practice-btn')).toHaveLength(1);
    expect(within(pythDetail).getAllByTestId('explorer-method-practice-btn')).toHaveLength(4);
    cleanup();

    // Synthetic 0-method chapter: chapter CTA still launches whole-chapter practice, 0 method CTAs
    const launchDailySession = vi.fn();
    const zeroMethodChapter: Chapter = {
      id: 'syn_zero_methods',
      subjectId: 'maths',
      level: '4e',
      title: 'Chapitre sans méthodes',
      theme: 'Test',
      defaultNotion: 'm4.pyth.direct',
      notions: ['m4.pyth.direct'],
      tagToNotion: {},
      keys: [],
      lesson: [{ heading: 'Cours unique', html: '<p>Contenu unique.</p>' }],
      workedExamples: [],
      pitfalls: [],
      laws: [],
      formulas: [],
      synth: { rules: [], methods: [] },
      questions: [],
      dsts: [],
      gen: [],
      ngen: 0,
      glossary: [['Terme unique', 'Définition unique.']],
      flashcards: [],
      timeline: [],
    };

    mockAppOverride = makeMockAppContext({
      contentIndex: createContentIndex({
        gradePack: makeSyntheticGradePackWithChapter(zeroMethodChapter),
      }),
      launchDailySession,
    });

    render(React.createElement(ExplorerView));
    const detail = openChapterCard('syn_zero_methods');
    expect(within(detail).getAllByTestId('explorer-chapter-practice-btn')).toHaveLength(1);
    expect(within(detail).queryAllByTestId('explorer-method-practice-btn')).toHaveLength(0);
    expect(detail.textContent).toContain('Aucune méthode répertoriée pour ce chapitre.');
    expect(within(detail).getByTestId('explorer-header-glossary-pill').textContent).toContain(
      '1 terme',
    );
    expect(within(detail).getByTestId('explorer-header-pills').textContent).toContain(
      '1 partie de cours',
    );

    fireEvent.click(within(detail).getByTestId('explorer-chapter-practice-btn'));
    expect(launchDailySession).toHaveBeenCalledWith({
      scopeChapterId: 'syn_zero_methods',
    });
  });
});
