import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { createContentIndex } from '../../src/core/content-index';
import type { ExamPlan, InteractiveLabDescriptor } from '../../src/core/types';
import { createEmptyDatabase, type AppDatabase } from '../../src/storage/db';
import {
  computeExamReadiness,
  SOLID_MASTERY_THRESHOLD,
} from '../../src/engines/exam-readiness';
import {
  computeParentDigest,
  MIN_ESTIMATE_ATTEMPTS,
  renderParentPrintableHtml,
} from '../../src/engines/parent-analytics';
import { isoToday } from '../../src/engines/fsrs';
import {
  computeLaboPythagoreLayout,
  InteractiveLabWidget,
  shuffleTokensDeterministically,
} from '../../src/ui/widgets/InteractiveLabWidget';

// Controllable mock for AppContext when rendering HomeView / ProgressView / ParentView
const mockNavigate = vi.fn();
const mockLaunchDailySession = vi.fn();
const mockToggleNotebook = vi.fn();
const mockAddExam = vi.fn();
const mockDeleteExam = vi.fn();
const mockSetParentUnlocked = vi.fn();
const mockUpdateSettings = vi.fn();

const sharedIndex = createContentIndex();
let activeMockDb: AppDatabase = createEmptyDatabase(1000);

vi.mock('../../src/ui/state/AppContext', () => ({
  useApp: () => ({
    ready: true,
    isOffline: false,
    route: '#/',
    navigate: mockNavigate,
    db: activeMockDb,
    contentIndex: sharedIndex,
    previewSession: {
      id: 'preview_1',
      date: isoToday(),
      cards: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
      estimatedMinutes: 10,
      subjectsIncluded: ['maths', 'fr'],
      hasPaperPencil: true,
    },
    activeSession: null,
    parentUnlocked: true,
    setParentUnlocked: mockSetParentUnlocked,
    launchDailySession: mockLaunchDailySession,
    launchRound2: vi.fn(),
    recordCardCompletion: vi.fn(),
    advanceSessionCard: vi.fn(),
    replaceCurrentCardWithDirectTest: vi.fn(),
    quitSession: vi.fn(),
    addExam: mockAddExam,
    deleteExam: mockDeleteExam,
    updateSettings: mockUpdateSettings,
    toggleNotebook: mockToggleNotebook,
    recordControleBlanc: vi.fn(),
    openControleBlanc: vi.fn(),
    pendingControleBlanc: null,
    consumeControleBlancLaunch: vi.fn(() => null),
    mutateLangDb: vi.fn(),
    applyRemoteSync: vi.fn(),
    importLegacyJson: vi.fn(),
    importPackJson: vi.fn(),
    getSyncPayload: vi.fn(),
  }),
}));

import { HomeView } from '../../src/ui/home/HomeView';
import {
  ExamModal,
  getFocusableElements,
  useDialogA11y,
} from '../../src/ui/home/ExamModal';
import { BlockerDrawer } from '../../src/ui/home/BlockerDrawer';
import { AppShell } from '../../src/ui/layout/AppShell';
import { ProgressView } from '../../src/ui/progress/ProgressView';
import { ParentView } from '../../src/ui/parent/ParentView';

const DAILY_SCORE20_REGEX = /(?:\/\s*20\b|\bsur\s*20\b)/i;
const ENGLISH_DECIMAL_REGEX = /\b\d+\.\d+\b/;

afterEach(() => {
  cleanup();
  mockNavigate.mockReset();
  mockLaunchDailySession.mockReset();
  mockToggleNotebook.mockReset();
  mockAddExam.mockReset();
  mockDeleteExam.mockReset();
});

// ===========================================================================
// F24 — Interactive SVG Labs (Pythagore, Affine, Ohm, Circuit, SchemaSvt, CarteReperes)
// ===========================================================================

describe('F24 — Interactive SVG Labs', () => {
  it('LaboPythagore renders dynamic inline SVG triangle, updates on slider change, supports cos mode, and uses French commas only', () => {
    const { container, rerender } = render(
      React.createElement(InteractiveLabWidget, {
        descriptor: { id: 'labo_pythagore', a: 6, b: 8, mode: 'pyth' },
      }),
    );

    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBeTruthy();
    expect(svg?.innerHTML).not.toMatch(/https?:\/\//i);

    const polygonBefore = container.querySelector('polygon')?.getAttribute('points');
    expect(polygonBefore).toBeTruthy();
    expect(container.textContent).toContain('10,00 cm');
    expect(container.textContent).toContain('0,800');
    expect(container.textContent).toContain('36,9°');
    expect(container.textContent).not.toMatch(ENGLISH_DECIMAL_REGEX);
    expect(container.textContent).not.toMatch(DAILY_SCORE20_REGEX);

    const sliders = container.querySelectorAll<HTMLInputElement>('input[type="range"]');
    expect(sliders).toHaveLength(2);
    fireEvent.change(sliders[0]!, { target: { value: '5' } });
    const polygonAfter = container.querySelector('polygon')?.getAttribute('points');
    expect(polygonAfter).not.toBe(polygonBefore);
    expect(container.textContent).not.toMatch(ENGLISH_DECIMAL_REGEX);

    // Cosinus mode highlights adjacent AC & hypotenuse BC with legend
    rerender(
      React.createElement(InteractiveLabWidget, {
        descriptor: { id: 'labo_pythagore', a: 6, b: 3, mode: 'cos' },
      }),
    );
    expect(container.textContent).toContain('Cosinus');
    expect(container.textContent).toContain('Adjacent (AC)');
    expect(container.textContent).toContain('Hypoténuse (BC)');
    expect(container.textContent).not.toMatch(ENGLISH_DECIMAL_REGEX);
  });

  it('LaboAffine renders SVG Cartesian grid, line, and out-of-window note when |y| > 6', () => {
    const { container } = render(
      React.createElement(InteractiveLabWidget, {
        descriptor: { id: 'labo_affine', a: 2, b: 1, mode: 'affine' },
      }),
    );

    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.querySelector('clipPath')).not.toBeNull();
    // Default x=3, a=2, b=1 -> y=7 > 6 -> out-of-window note
    expect(container.textContent).toContain('hors fenêtre graphique');

    // Move x to 1 -> y = 3 (inside [-6, 6])
    const sliders = container.querySelectorAll<HTMLInputElement>('input[type="range"]');
    fireEvent.change(sliders[2]!, { target: { value: '1' } });
    expect(container.textContent).toContain('(1 ; 3)');
    expect(container.textContent).not.toContain('hors fenêtre graphique');
    expect(container.textContent).not.toMatch(ENGLISH_DECIMAL_REGEX);
  });

  it('LaboOhm renders circuit + U=f(I) SVG and formats I and P with French commas', () => {
    const { container } = render(
      React.createElement(InteractiveLabWidget, {
        descriptor: { id: 'labo_ohm', mode: 'ohm' },
      }),
    );

    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(container.textContent).toContain('Caractéristique U = f(I)');
    expect(container.textContent).toContain('0,120 A');
    expect(container.textContent).toContain('120 mA');
    expect(container.textContent).toContain('1,44 W');
    expect(container.textContent).not.toMatch(ENGLISH_DECIMAL_REGEX);

    const sliders = container.querySelectorAll<HTMLInputElement>('input[type="range"]');
    fireEvent.change(sliders[0]!, { target: { value: '24' } });
    expect(container.textContent).toContain('0,240 A');
    expect(container.textContent).not.toMatch(ENGLISH_DECIMAL_REGEX);
  });

  it('LaboCircuit supports Série/Dérivation SVG, voltage slider, switch K toggle, and lamp L₁ fault physics', () => {
    const { container, getByRole } = render(
      React.createElement(InteractiveLabWidget, { descriptor: { id: 'labo' } }),
    );

    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.textContent).toContain('0,30 A');
    expect(container.textContent).not.toMatch(ENGLISH_DECIMAL_REGEX);

    // Adjust generator voltage to 24 V -> 0,60 A in series
    const slider = container.querySelector<HTMLInputElement>('input[type="range"]');
    expect(slider).not.toBeNull();
    fireEvent.change(slider!, { target: { value: '24' } });
    expect(container.textContent).toContain('0,60 A');

    // Break lamp L1 in series -> both L1 & L2 off, current drops to 0,00 A
    fireEvent.click(getByRole('button', { name: /Lampe L₁/i }));
    expect(container.textContent).toContain('0,00 A');
    expect(container.textContent).toContain('L₂ s’éteint'.replace('’', "'"));

    // Switch to Dérivation -> L2 stays lit independently!
    fireEvent.click(getByRole('button', { name: /Dérivation/i }));
    expect(container.textContent).toContain('L₂ reste allumée');
    expect(container.textContent).toContain('1,20 A');

    // Open switch K -> all current drops to 0,00 A
    fireEvent.click(getByRole('button', { name: /Interrupteur K/i }));
    expect(container.textContent).toContain('I_G = 0,00 A');
    expect(container.textContent).not.toMatch(ENGLISH_DECIMAL_REGEX);
  });

  it('LaboSchemaSvt renders dedicated SVG diagrams + clickable hotspots for alveole, tectonique, arc_reflexe, and custom zones', () => {
    const schemas = ['alveole', 'tectonique', 'arc_reflexe'] as const;
    for (const schema of schemas) {
      const { container, unmount } = render(
        React.createElement(InteractiveLabWidget, {
          descriptor: { id: 'labo_schema_svt', schema },
        }),
      );
      const svg = container.querySelector('svg');
      expect(svg).not.toBeNull();
      const hotspots = svg!.querySelectorAll('[role="button"]');
      expect(hotspots).toHaveLength(5);

      // Clicking SVG hotspot #3 updates detail card
      fireEvent.click(hotspots[2]!);
      if (schema === 'alveole') {
        expect(container.textContent).toContain('Paroi très fine');
      } else if (schema === 'tectonique') {
        expect(container.textContent).toContain('Fosse de subduction');
      } else {
        expect(container.textContent).toContain('Centres nerveux');
      }
      unmount();
    }

    // Custom descriptor.zones with (x, y) coordinates
    const { container } = render(
      React.createElement(InteractiveLabWidget, {
        descriptor: {
          id: 'labo_schema_svt',
          title: 'Schéma personnalisé',
          zones: [
            { n: 1, x: 25, y: 30, name: 'Zone Alpha', desc: 'Description Alpha' },
            { n: 2, x: 70, y: 65, name: 'Zone Bêta', desc: 'Description Bêta' },
          ],
        },
      }),
    );
    const hotspots = container.querySelectorAll('svg [role="button"]');
    expect(hotspots).toHaveLength(2);
    fireEvent.click(hotspots[1]!);
    expect(container.textContent).toContain('Description Bêta');
  });

  it('LaboCarteReperes renders dedicated monde (7 maritime markers), france, ue, and europe maps with interactive SVG markers', () => {
    const { container, rerender } = render(
      React.createElement(InteractiveLabWidget, {
        descriptor: { id: 'labo_carte_reperes', map: 'monde' },
      }),
    );

    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    const markers = svg!.querySelectorAll('[role="button"]');
    expect(markers).toHaveLength(7);

    const text = container.textContent ?? '';
    expect(text).toContain('Canal de Panama');
    expect(text).toContain('Northern Range');
    expect(text).toContain('Gibraltar');
    expect(text).toContain('Suez');
    expect(text).toContain('Ormuz');
    expect(text).toContain('Malacca');
    expect(text).toContain('Shanghai');

    // Click SVG marker 6 (Malacca) -> updates explanation card
    fireEvent.click(markers[5]!);
    expect(container.textContent).toContain('Singapour');

    // France map
    rerender(
      React.createElement(InteractiveLabWidget, {
        descriptor: { id: 'labo_carte_reperes', map: 'france' },
      }),
    );
    expect(container.textContent).toContain('Marseille-Fos');

    // UE / Europe map alias
    rerender(
      React.createElement(InteractiveLabWidget, {
        descriptor: { id: 'labo_carte_reperes', map: 'ue' },
      }),
    );
    expect(container.textContent).toContain('Mégalopole européenne');

    rerender(
      React.createElement(InteractiveLabWidget, {
        descriptor: {
          id: 'labo_carte_reperes',
          map: 'europe' as unknown as 'ue',
        },
      }),
    );
    expect(container.textContent).toContain('Mégalopole européenne');
  });
});

// ===========================================================================
// F25 — Chemistry Balancer & Multi-Item French, Language, & Timeline Labs
// ===========================================================================

describe('F25 — Chemistry Balancer & Multi-Item Labs', () => {
  it('LaboChimie in tab="eq" has ZERO pH slider/text, balances methane 1,2,1,2, shows GCD tip, and switches reactions; tab="ph" keeps pH slider', () => {
    const { container, getByRole, rerender } = render(
      React.createElement(InteractiveLabWidget, {
        descriptor: { id: 'labo_chimie', tab: 'eq', eq: 'methane' },
      }),
    );

    expect(container.querySelectorAll('input[type="range"]')).toHaveLength(0);
    expect(container.textContent).not.toMatch(/\bpH\b/i);
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.textContent).toContain('Pas encore équilibrée');

    // Balance CH4 + 2 O2 -> CO2 + 2 H2O
    fireEvent.click(getByRole('button', { name: 'Augmenter le coefficient de O₂' }));
    fireEvent.click(getByRole('button', { name: 'Augmenter le coefficient de H₂O' }));
    expect(container.textContent).toContain('Équation équilibrée');
    expect(container.textContent).not.toContain('simplifier');

    // Multiply all coefficients by 2 -> [2, 4, 2, 4] triggers GCD simplification tip
    fireEvent.click(getByRole('button', { name: 'Augmenter le coefficient de CH₄' }));
    fireEvent.click(getByRole('button', { name: 'Augmenter le coefficient de O₂' }));
    fireEvent.click(getByRole('button', { name: 'Augmenter le coefficient de O₂' }));
    fireEvent.click(getByRole('button', { name: 'Augmenter le coefficient de CO₂' }));
    fireEvent.click(getByRole('button', { name: 'Augmenter le coefficient de H₂O' }));
    fireEvent.click(getByRole('button', { name: 'Augmenter le coefficient de H₂O' }));
    expect(container.textContent).toContain('divisant par 2');

    // Hint toggle & idempotent Reset
    fireEvent.click(getByRole('button', { name: /Indice/i }));
    expect(container.textContent).toContain('Commence par C');
    fireEvent.click(getByRole('button', { name: /Réinitialiser/i }));
    fireEvent.click(getByRole('button', { name: /Réinitialiser/i }));
    expect(container.textContent).toContain('Pas encore équilibrée');

    // Switch reaction to carbone
    fireEvent.click(getByRole('button', { name: 'Combustion du carbone' }));
    expect(container.textContent).toContain('2 C + O₂ → CO₂');

    // tab='ph' shows pH slider + SVG scale
    rerender(
      React.createElement(InteractiveLabWidget, {
        descriptor: { id: 'labo_chimie', tab: 'ph' },
      }),
    );
    expect(container.querySelectorAll('input[type="range"]')).toHaveLength(1);
    expect(container.textContent).toContain('pH mesuré');
  });

  it('LaboSyntaxe navigates cleanly across differing group counts (5 -> 4 groups) and supports quiz mode', () => {
    const ch = sharedIndex.getChapter('f_gram');
    const syntaxeWidget = ch?.lesson
      .map((b) => b.widget)
      .find((w): w is Extract<InteractiveLabDescriptor, { id: 'labo_syntaxe' }> => w?.id === 'labo_syntaxe');
    expect(syntaxeWidget).toBeDefined();

    const { container, getByRole } = render(
      React.createElement(InteractiveLabWidget, { descriptor: syntaxeWidget! }),
    );

    expect(container.textContent).toContain('Phrase 1 / 2');
    // Select 5th group (index 4) on sentence 1
    fireEvent.click(getByRole('button', { name: 'avec méthode.' }));
    expect(container.textContent).toContain('CC de manière');

    // Navigate to sentence 2 (only 4 groups) -> must reset selectedIdx safely without crash
    fireEvent.click(getByRole('button', { name: /Suivante/i }));
    expect(container.textContent).toContain('Phrase 2 / 2');
    expect(container.textContent).toContain('Cette nouvelle');
    expect(container.textContent).toContain('Attribut du sujet'.length > 0 ? 'Sujet' : '');

    // Quiz mode with deduplicated scoring
    fireEvent.click(getByRole('button', { name: /Mode quiz/i }));
    fireEvent.click(getByRole('button', { name: 'Sujet' }));
    expect(container.textContent).toContain('Mode quiz (1 / 9)');
    // Clicking same correct answer again must NOT double count
    fireEvent.click(getByRole('button', { name: 'Sujet' }));
    expect(container.textContent).toContain('Mode quiz (1 / 9)');
  });

  it('LaboReecriture navigates all items, toggles hint, guards empty submit, and grades with accent tolerance', () => {
    const ch = sharedIndex.getChapter('f_conj');
    const reecWidget = ch?.lesson
      .map((b) => b.widget)
      .find((w): w is Extract<InteractiveLabDescriptor, { id: 'labo_reecriture' }> => w?.id === 'labo_reecriture');
    expect(reecWidget).toBeDefined();

    const { container, getByRole, getByPlaceholderText } = render(
      React.createElement(InteractiveLabWidget, { descriptor: reecWidget! }),
    );

    expect(container.textContent).toContain('Phrase 1 / 2');

    // Empty submit must NOT leak expected answer
    fireEvent.click(getByRole('button', { name: 'Vérifier' }));
    expect(container.textContent).toContain('Écris ta réécriture');
    expect(container.textContent).not.toContain('Attendu :');

    // Hint toggle renders task.hint
    fireEvent.click(getByRole('button', { name: /Indice/i }));
    expect(container.textContent).toContain('invariable');

    // Accentless answer accepted with tip
    const input = getByPlaceholderText('Tape ta réécriture...');
    fireEvent.change(input, {
      target: { value: 'Elles etaient arrivees tot et avaient ouvert leurs cahiers bleus' },
    });
    fireEvent.click(getByRole('button', { name: 'Vérifier' }));
    expect(container.textContent).toContain('✓ Correct !');
    expect(container.textContent).toContain('Score : 1 / 2');

    // Navigate to item 2
    fireEvent.click(getByRole('button', { name: /Suivante/i }));
    expect(container.textContent).toContain('Phrase 2 / 2');
    expect(container.textContent).toContain('Nous marchions vite');
  });

  it('LaboLangBuilder shuffles non-alphabetically, consumes tokens by index (duplicate-word safe), and navigates all 3 tasks', () => {
    // Deterministic shuffle check across duplicate & real 4e sentences
    const target = ['I', 'was', 'sleeping', 'when', 'the', 'phone', 'rang.'];
    const shuffled = shuffleTokensDeterministically(target, 'en|0');
    expect(shuffled).not.toEqual(target);
    expect(shuffled).not.toEqual(target.slice().sort());
    expect(shuffled.slice().sort()).toEqual(target.slice().sort());

    // Duplicate-word safe consumption test
    const { container, getByTestId, getByRole } = render(
      React.createElement(InteractiveLabWidget, {
        descriptor: {
          id: 'labo_lang_builder',
          lang: 'en',
          tasks: [
            { target: ['the', 'cat', 'saw', 'the', 'dog.'], fr: 'Le chat a vu le chien.' },
            { target: ['Where', 'did', 'you', 'go', 'yesterday?'], fr: 'Où es-tu allé hier ?' },
            { target: ['They', 'were', 'playing', 'outside.'], fr: 'Ils jouaient dehors.' },
          ],
        },
      }),
    );

    expect(container.textContent).toContain('Phrase 1 / 3');
    const pool = getByTestId('lab-builder-pool');
    const built = getByTestId('lab-builder-built');

    const theButtons = within(pool).getAllByRole('button', { name: 'the' });
    expect(theButtons).toHaveLength(2);

    // Click first 'the' -> only 1 'the' remains in pool, 1 in built
    fireEvent.click(theButtons[0]!);
    expect(within(pool).getAllByRole('button', { name: 'the' })).toHaveLength(1);
    expect(within(built).getAllByRole('button', { name: 'the' })).toHaveLength(1);

    // Click built 'the' -> returns to pool (back to 2 'the' in pool)
    fireEvent.click(within(built).getByRole('button', { name: 'the' }));
    expect(within(pool).getAllByRole('button', { name: 'the' })).toHaveLength(2);

    // Build exact sentence -> Score 1 / 3
    for (const word of ['the', 'cat', 'saw', 'the', 'dog.']) {
      const btn = within(pool).getAllByRole('button', { name: word })[0]!;
      fireEvent.click(btn);
    }
    expect(container.textContent).toContain('✓ Phrase correcte !');
    expect(container.textContent).toContain('Score : 1 / 3');

    // Navigate to tasks 2 & 3
    fireEvent.click(getByRole('button', { name: /Suivante/i }));
    expect(container.textContent).toContain('Phrase 2 / 3');
    fireEvent.click(getByRole('button', { name: /Suivante/i }));
    expect(container.textContent).toContain('Phrase 3 / 3');
  });

  it('LaboLangChoice renders Spanish por_para with zero English for/since bleed, English for_since, custom items, and multi-item scoring', () => {
    const { container, getByRole, rerender } = render(
      React.createElement(InteractiveLabWidget, {
        descriptor: { id: 'labo_lang_choice', lang: 'es', topic: 'por_para' },
      }),
    );

    expect(container.textContent).toContain('POR ou PARA');
    expect(container.textContent).toContain('Phrase 1 / 6');
    expect(container.textContent).not.toMatch(/\b(?:for|since)\b/i);

    fireEvent.click(getByRole('button', { name: 'para' }));
    expect(container.textContent).toContain('✓ Exact !');
    expect(container.textContent).toContain('Score : 1 / 6');

    fireEvent.click(getByRole('button', { name: /Suivante/i }));
    expect(container.textContent).toContain('Phrase 2 / 6');

    // Switch descriptor to English for_since -> clean state reset!
    rerender(
      React.createElement(InteractiveLabWidget, {
        descriptor: { id: 'labo_lang_choice', lang: 'en', topic: 'for_since' },
      }),
    );
    expect(container.textContent).toContain('FOR ou SINCE');
    expect(container.textContent).toContain('Phrase 1 / 6');
    expect(container.textContent).toContain('Score : 0 / 6');

    // Custom items[] support
    rerender(
      React.createElement(InteractiveLabWidget, {
        descriptor: {
          id: 'labo_lang_choice',
          title: 'Custom Test',
          items: [
            { before: 'A', after: 'B', opts: ['opt1', 'opt2'], ans: 0, rule: 'Rule 1' },
          ],
        },
      }),
    );
    expect(container.textContent).toContain('Custom Test');
    expect(container.textContent).toContain('Phrase 1 / 1');
  });

  it('LaboFrise renders ALL 13 items of h_rev without truncation, preserves ord chronology for h_rep, and supports Quiz chronologique', () => {
    const hRev = sharedIndex.getChapter('h_rev');
    const revFrise = hRev?.lesson
      .map((b) => b.widget)
      .find((w): w is Extract<InteractiveLabDescriptor, { id: 'labo_frise' }> => w?.id === 'labo_frise');
    expect(revFrise).toBeDefined();
    expect(revFrise!.items).toHaveLength(13);

    const { container, getByRole, rerender } = render(
      React.createElement(InteractiveLabWidget, { descriptor: revFrise! }),
    );

    expect(container.textContent).toContain('13 repères');
    // Reveal all dates and verify last item (1815 Waterloo) is present (no .slice(0, 6)!)
    fireEvent.click(getByRole('button', { name: /Révéler toutes les dates/i }));
    expect(container.textContent).toContain('1815');
    expect(container.textContent).toContain('5 mai 1789');
    expect(container.textContent).not.toMatch(DAILY_SCORE20_REGEX);

    // Switch to h_rep and check ord ordering ("1894-1906" before "1898")
    const hRep = sharedIndex.getChapter('h_rep');
    const repFrise = hRep?.lesson
      .map((b) => b.widget)
      .find((w): w is Extract<InteractiveLabDescriptor, { id: 'labo_frise' }> => w?.id === 'labo_frise');
    expect(repFrise).toBeDefined();

    rerender(React.createElement(InteractiveLabWidget, { descriptor: repFrise! }));
    fireEvent.click(getByRole('button', { name: /Révéler toutes les dates/i }));
    const fullText = container.textContent ?? '';
    expect(fullText.indexOf('1894-1906')).toBeGreaterThan(-1);
    expect(fullText.indexOf('1898')).toBeGreaterThan(fullText.indexOf('1894-1906'));

    // Enter Quiz chronologique mode
    fireEvent.click(getByRole('button', { name: 'Quiz chronologique' }));
    const poolButtons = Array.from(container.querySelectorAll('button')).filter((b) =>
      (b.textContent ?? '').startsWith('+ '),
    );
    expect(poolButtons).toHaveLength(5);
    for (const btn of poolButtons) {
      fireEvent.click(btn);
    }
    fireEvent.click(getByRole('button', { name: /Vérifier l'ordre/i }));
    expect(container.textContent).toMatch(/Score\s*:\s*\d+\s*\/\s*5/);
    expect(container.textContent).not.toMatch(DAILY_SCORE20_REGEX);
  });

  it('Enforces ZERO /20 text across all 16 lab widget descriptors', () => {
    const allDescriptors: InteractiveLabDescriptor[] = [
      { id: 'labo' },
      { id: 'labo_binaire' },
      { id: 'labo_genetique' },
      { id: 'labo_effort' },
      { id: 'labo_pythagore', a: 4, b: 3, mode: 'pyth' },
      { id: 'labo_affine', a: 2, b: 1, mode: 'affine' },
      { id: 'labo_synoptique', scenario: 'eclairage' },
      { id: 'labo_ohm', mode: 'ohm' },
      { id: 'labo_chimie', tab: 'eq', eq: 'methane' },
      { id: 'labo_schema_svt', schema: 'tectonique' },
      { id: 'labo_carte_reperes', map: 'monde' },
      { id: 'labo_frise' },
      { id: 'labo_syntaxe' },
      { id: 'labo_reecriture' },
      { id: 'labo_lang_builder', lang: 'en' },
      { id: 'labo_lang_choice', lang: 'es', topic: 'por_para' },
    ];
    for (const descriptor of allDescriptors) {
      const { container, unmount } = render(
        React.createElement(InteractiveLabWidget, { descriptor }),
      );
      expect(container.textContent).not.toMatch(DAILY_SCORE20_REGEX);
      expect(container.textContent).not.toMatch(/\b(?:NaN|Infinity|undefined)\b/);
      unmount();
    }
  });
});

// ===========================================================================
// F26 — Unified Exam Readiness % across HomeView, ProgressView, and ParentView
// ===========================================================================

describe('F26 — Unified Exam Readiness %', () => {
  it('handles 0 chapters, unknown chapters, shared-notion deduplication, and monotonic 0 -> 100%', () => {
    const db = createEmptyDatabase(1000);
    const emptyExam: ExamPlan = {
      id: 'ex_empty',
      subjectId: 'maths',
      title: 'Vide',
      examDate: '2099-01-10',
      chapterIds: [],
      createdAt: 1000,
      updatedAt: 1000,
    };
    expect(computeExamReadiness(emptyExam, db, sharedIndex)).toEqual({
      percent: 0,
      solidCount: 0,
      seenCount: 0,
      totalNotions: 0,
      averageMastery: 0,
    });

    const unknownExam: ExamPlan = {
      ...emptyExam,
      id: 'ex_unknown',
      chapterIds: ['does_not_exist'],
    };
    expect(computeExamReadiness(unknownExam, db, sharedIndex).percent).toBe(0);

    // Deduplication check: duplicate chapterIds & shared notions across m_5e + m4_annales_dst
    const multiExam: ExamPlan = {
      id: 'ex_multi',
      subjectId: 'maths',
      title: 'DS Maths',
      examDate: '2099-01-10',
      chapterIds: ['m_pyth', 'm_pyth'],
      createdAt: 1000,
      updatedAt: 1000,
    };
    const chPyth = sharedIndex.getChapter('m_pyth')!;
    const r0 = computeExamReadiness(multiExam, db, sharedIndex);
    expect(r0.totalNotions).toBe(new Set(chPyth.notions).size);
    expect(r0.percent).toBe(0);

    // Raise mastery monotonically
    const firstNotion = chPyth.notions[0]!;
    db.notions[firstNotion] = {
      notionId: firstNotion,
      chapterId: 'm_pyth',
      subjectId: 'maths',
      seen: true,
      attempts: 4,
      correct: 3,
      currentTier: 2,
      masteryScore: SOLID_MASTERY_THRESHOLD,
      lastSeenDate: isoToday(),
      updatedAt: 2000,
    };
    const rPartial = computeExamReadiness(multiExam, db, sharedIndex);
    expect(rPartial.percent).toBeGreaterThan(0);
    expect(rPartial.percent).toBeLessThan(100);
    expect(rPartial.solidCount).toBe(1);

    for (const nid of chPyth.notions) {
      db.notions[nid] = {
        notionId: nid,
        chapterId: 'm_pyth',
        subjectId: 'maths',
        seen: true,
        attempts: 5,
        correct: 5,
        currentTier: 3,
        masteryScore: 100,
        lastSeenDate: isoToday(),
        updatedAt: 3000,
      };
    }
    const rFull = computeExamReadiness(multiExam, db, sharedIndex);
    expect(rFull.percent).toBe(100);
    expect(rFull.solidCount).toBe(rFull.totalNotions);
  });

  it('displays the exact same readiness integer % across HomeView, ProgressView, and ParentView', () => {
    const db = createEmptyDatabase(1000);
    const chPyth = sharedIndex.getChapter('m_pyth')!;
    const exam: ExamPlan = {
      id: 'ex_sync',
      subjectId: 'maths',
      title: 'DS Pythagore Unifié',
      examDate: isoToday(),
      chapterIds: ['m_pyth'],
      createdAt: 1000,
      updatedAt: 1000,
    };
    db.exams[exam.id] = exam;
    const firstNotion = chPyth.notions[0]!;
    db.notions[firstNotion] = {
      notionId: firstNotion,
      chapterId: 'm_pyth',
      subjectId: 'maths',
      seen: true,
      attempts: 5,
      correct: 4,
      currentTier: 2,
      masteryScore: 75,
      lastSeenDate: isoToday(),
      updatedAt: 2000,
    };

    activeMockDb = db;
    const expectedPct = computeExamReadiness(exam, db, sharedIndex).percent;
    expect(expectedPct).toBeGreaterThan(0);
    expect(expectedPct).toBeLessThan(100);

    const homeRender = render(React.createElement(HomeView));
    expect(homeRender.getByTestId('home-upcoming-exams').textContent).toContain(
      `Préparation : ${expectedPct} %`,
    );
    homeRender.unmount();

    const progressRender = render(React.createElement(ProgressView));
    expect(progressRender.getByTestId('progress-exam-readiness').textContent).toContain(
      `${expectedPct} % prêt`,
    );
    progressRender.unmount();

    const parentRender = render(React.createElement(ParentView));
    expect(parentRender.getByTestId('parent-exam-readiness').textContent).toContain(
      `${expectedPct} % prêt`,
    );
    parentRender.unmount();
  });
});

// ===========================================================================
// F27 — Parent /20 Calibration Threshold & Accuracy vs Coverage Separation
// ===========================================================================

describe('F27 — Parent /20 Score Calibration & Accuracy/Coverage Separation', () => {
  function seedAttempts(attempts: number, correct: number, cbScores: number[] = []): AppDatabase {
    const db = createEmptyDatabase(1000);
    if (attempts > 0) {
      db.notions['m.4.pyth_hyp'] = {
        notionId: 'm.4.pyth_hyp',
        chapterId: 'm_pyth',
        subjectId: 'maths',
        seen: true,
        attempts,
        correct,
        currentTier: 2,
        masteryScore: Math.round((correct / attempts) * 100),
        lastSeenDate: '2026-12-06',
        updatedAt: 2000,
      };
    }
    cbScores.forEach((score20, i) => {
      db.controleBlancResults.push({
        id: `cb_${i}`,
        subjectId: 'maths',
        chapterId: 'm_pyth',
        dstId: `dst_${i}`,
        title: `DST ${i}`,
        date: '2026-12-06',
        score20,
        earned: score20,
        total: 20,
        updatedAt: 2500 + i,
      });
    });
    return db;
  }

  it('enforces the full calibration threshold matrix (0, 1, 9, 10@100%, 10@0%, 0+CB, 5+CB, 10+CB)', () => {
    expect(MIN_ESTIMATE_ATTEMPTS).toBe(10);

    // 0 attempts, 0 CB -> null
    const d0 = computeParentDigest(seedAttempts(0, 0), sharedIndex, '2026-12-06');
    expect(d0.estimatedScore20).toBeNull();
    expect(d0.accuracyPercent).toBeNull();
    expect(d0.coveragePercent).toBe(0);

    // 1 attempt (1/1) -> null (no more 2.0/20!)
    const d1 = computeParentDigest(seedAttempts(1, 1), sharedIndex, '2026-12-06');
    expect(d1.estimatedScore20).toBeNull();
    expect(d1.accuracyPercent).toBe(100);
    expect(d1.coveragePercent).toBeLessThan(5);

    // 9 attempts (9/9) -> null
    const d9 = computeParentDigest(seedAttempts(9, 9), sharedIndex, '2026-12-06');
    expect(d9.estimatedScore20).toBeNull();
    expect(d9.gradedAttempts).toBe(9);

    // 10 attempts (10/10) -> 20.0 (accuracy 100%, coverage still low and independent)
    const d10Full = computeParentDigest(seedAttempts(10, 10), sharedIndex, '2026-12-06');
    expect(d10Full.estimatedScore20).toBe(20);
    expect(d10Full.accuracyPercent).toBe(100);
    expect(d10Full.coveragePercent).toBeLessThan(5);

    // 10 attempts (0/10) -> 0.0
    const d10Zero = computeParentDigest(seedAttempts(10, 0), sharedIndex, '2026-12-06');
    expect(d10Zero.estimatedScore20).toBe(0);
    expect(d10Zero.accuracyPercent).toBe(0);

    // 0 attempts + 1 CB @ 15/20 -> 15.0
    const d0Cb = computeParentDigest(seedAttempts(0, 0, [15]), sharedIndex, '2026-12-06');
    expect(d0Cb.estimatedScore20).toBe(15);

    // 5 attempts + 1 CB @ 15/20 -> 15.0 (under-sampled practice ignored)
    const d5Cb = computeParentDigest(seedAttempts(5, 2, [15]), sharedIndex, '2026-12-06');
    expect(d5Cb.estimatedScore20).toBe(15);

    // 10 attempts (10/10 -> 20) + 1 CB @ 15/20 -> 0.4 * 20 + 0.6 * 15 = 17.0
    const d10Cb = computeParentDigest(seedAttempts(10, 10, [15]), sharedIndex, '2026-12-06');
    expect(d10Cb.estimatedScore20).toBe(17);
  });

  it('ParentView suppresses /20 when uncalibrated, shows (X/10) + separate accuracy/coverage cards, and displays XX.X / 20 when calibrated', () => {
    // Uncalibrated state: 4 attempts (3/4 = 75%), 0 CB
    activeMockDb = seedAttempts(4, 3);
    const uncalRender = render(React.createElement(ParentView));
    const scoreBox = uncalRender.getByTestId('parent-score20-estimate');
    expect(scoreBox.textContent).not.toMatch(DAILY_SCORE20_REGEX);
    expect(scoreBox.textContent).toContain('(4/10)');
    expect(uncalRender.getByTestId('parent-accuracy-rate').textContent).toContain('75 %');
    expect(uncalRender.getByTestId('parent-coverage-rate').textContent).toContain('notions de 4e');
    uncalRender.unmount();

    // Printable HTML also suppresses /20 when uncalibrated
    const htmlUncal = renderParentPrintableHtml(
      computeParentDigest(activeMockDb, sharedIndex, '2026-12-06'),
      'Léo',
    );
    expect(htmlUncal).not.toMatch(DAILY_SCORE20_REGEX);
    expect(htmlUncal).toContain('En calibrage (4/10)');

    // Calibrated state: 10 attempts (8/10 -> 16.0 / 20)
    activeMockDb = seedAttempts(10, 8);
    const calRender = render(React.createElement(ParentView));
    expect(calRender.getByTestId('parent-score20-estimate').textContent).toContain('16.0 / 20');
    expect(calRender.getByTestId('parent-accuracy-rate').textContent).toContain('80 %');
    calRender.unmount();
  });
});

// ===========================================================================
// F28 — Direct Home Shortcuts & Micro-Polish
// ===========================================================================

describe('F28 — HomeView Direct Shortcuts & Micro-Polish', () => {
  it('navigates to #/langues and #/controle-blanc, uses 30\u00A0s non-breaking space, and keeps ZERO /20 in HomeView and ProgressView', () => {
    activeMockDb = createEmptyDatabase(1000);
    const { container, getByTestId, unmount } = render(React.createElement(HomeView));

    expect(container.textContent).not.toMatch(DAILY_SCORE20_REGEX);
    expect(getByTestId('home-blocker-shortcut').textContent).toContain('30\u00A0s');

    fireEvent.click(getByTestId('home-open-langues'));
    expect(mockNavigate).toHaveBeenCalledWith('#/langues');

    fireEvent.click(getByTestId('home-open-controle-blanc'));
    expect(mockNavigate).toHaveBeenCalledWith('#/controle-blanc');
    unmount();

    const prog = render(React.createElement(ProgressView));
    expect(prog.container.textContent).not.toMatch(DAILY_SCORE20_REGEX);
    prog.unmount();
  });
});

// ===========================================================================
// M1C F04 — LaboPythagore SVG Non-Overlap & Adaptive Bounds
// ===========================================================================

interface BBox {
  id: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function estimateSvgTextBBox(
  id: string,
  text: string,
  x: number,
  y: number,
  anchor: 'start' | 'middle' | 'end',
  fs: number,
): BBox {
  let width = 0;
  for (const ch of text) {
    if ('MWm'.includes(ch)) width += 0.92 * fs;
    else if (ch >= 'A' && ch <= 'Z') width += 0.74 * fs;
    else if ((ch >= '0' && ch <= '9') || ch === '=' || ch === '≈' || ch === '°') width += 0.66 * fs;
    else if ('ilI1.,'.includes(ch)) width += 0.42 * fs;
    else if (' ()-'.includes(ch)) width += 0.38 * fs;
    else width += 0.62 * fs;
  }
  width = Math.max(width, 0.62 * fs * text.length);

  let x0 = x;
  let x1 = x + width;
  if (anchor === 'middle') {
    x0 = x - width / 2;
    x1 = x + width / 2;
  } else if (anchor === 'end') {
    x0 = x - width;
    x1 = x;
  }
  return {
    id,
    x0,
    x1,
    y0: y - 0.95 * fs,
    y1: y + 0.3 * fs,
  };
}

function boxesOverlap(a: BBox, b: BBox): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

function distPointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p3y - p1y) * (p2x - p1x) - (p2y - p1y) * (p3x - p1x);
  const d1 = ccw(ax, ay, bx, by, cx, cy);
  const d2 = ccw(ax, ay, bx, by, dx, dy);
  const d3 = ccw(cx, cy, dx, dy, ax, ay);
  const d4 = ccw(cx, cy, dx, dy, bx, by);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

function boxToSegmentDistance(
  box: BBox,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const inside = (x: number, y: number) =>
    x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
  if (inside(x1, y1) || inside(x2, y2)) return 0;

  const edges: [number, number, number, number][] = [
    [box.x0, box.y0, box.x1, box.y0],
    [box.x1, box.y0, box.x1, box.y1],
    [box.x1, box.y1, box.x0, box.y1],
    [box.x0, box.y1, box.x0, box.y0],
  ];
  for (const [ex1, ey1, ex2, ey2] of edges) {
    if (segmentsIntersect(x1, y1, x2, y2, ex1, ey1, ex2, ey2)) return 0;
  }

  const corners: [number, number][] = [
    [box.x0, box.y0],
    [box.x1, box.y0],
    [box.x1, box.y1],
    [box.x0, box.y1],
  ];
  let best = Infinity;
  for (const [cx, cy] of corners) {
    best = Math.min(best, distPointToSegment(cx, cy, x1, y1, x2, y2));
  }
  for (const [ex1, ey1, ex2, ey2] of edges) {
    best = Math.min(
      best,
      distPointToSegment(x1, y1, ex1, ey1, ex2, ey2),
      distPointToSegment(x2, y2, ex1, ey1, ex2, ey2),
    );
  }
  return best;
}

function distPointToBox(px: number, py: number, box: BBox): number {
  const dx = Math.max(box.x0 - px, 0, px - box.x1);
  const dy = Math.max(box.y0 - py, 0, py - box.y1);
  return Math.hypot(dx, dy);
}

describe('M1C F04 — LaboPythagore SVG non-overlap & adaptive bounds', () => {
  it('exhaustively guarantees zero label collisions, viewBox containment, geometry clearance, and slider responsiveness across all 121 pairs × 2 modes', () => {
    const failures: string[] = [];
    let checkedStates = 0;

    for (let a = 2; a <= 12; a += 1) {
      for (let b = 2; b <= 12; b += 1) {
        const layout = computeLaboPythagoreLayout(a, b);
        if (layout.viewWidth !== 320 || layout.viewHeight !== 215) {
          failures.push(`(${a},${b}) invalid viewBox ${layout.viewWidth}x${layout.viewHeight}`);
        }

        const cText = `BC ${Number.isInteger(layout.c) ? '=' : '≈'} ${layout.c.toFixed(2).replace('.', ',')} cm`;
        const angleText = `${layout.angleDeg.toFixed(1).replace('.', ',')}°`;

        for (const isCosMode of [false, true]) {
          checkedStates += 1;
          const boxes: BBox[] = [
            estimateSvgTextBBox('vertexA', 'A', layout.labels.vertexA.x, layout.labels.vertexA.y, layout.labels.vertexA.anchor, 12),
            estimateSvgTextBBox('vertexB', 'B', layout.labels.vertexB.x, layout.labels.vertexB.y, layout.labels.vertexB.anchor, 12),
            estimateSvgTextBBox('vertexC', 'C', layout.labels.vertexC.x, layout.labels.vertexC.y, layout.labels.vertexC.anchor, 12),
            estimateSvgTextBBox('edgeAB', `AB = ${a} cm`, layout.labels.edgeAB.x, layout.labels.edgeAB.y, layout.labels.edgeAB.anchor, 10),
            estimateSvgTextBBox('edgeAC', `AC = ${b} cm`, layout.labels.edgeAC.x, layout.labels.edgeAC.y, layout.labels.edgeAC.anchor, 10),
            estimateSvgTextBBox('edgeBC', cText, layout.labels.edgeBC.x, layout.labels.edgeBC.y, layout.labels.edgeBC.anchor, 10),
            estimateSvgTextBBox('angle', angleText, layout.labels.angle.x, layout.labels.angle.y, layout.labels.angle.anchor, 10),
          ];

          if (isCosMode) {
            boxes.push(
              { id: 'legendDot1', x0: 200, y0: 11, x1: 208, y1: 19 },
              estimateSvgTextBBox('legend1', 'Adjacent (AC)', 212, 18, 'start', 9.5),
              { id: 'legendDot2', x0: 200, y0: 27, x1: 208, y1: 35 },
              estimateSvgTextBBox('legend2', 'Hypoténuse (BC)', 212, 34, 'start', 9.5),
            );
          }

          // 1. Strict containment inside [0, 320] × [0, 215]
          for (const box of boxes) {
            if (box.x0 < 0 || box.y0 < 0 || box.x1 > 320 || box.y1 > 215) {
              failures.push(
                `Out of viewBox (${a},${b}) cos=${isCosMode} ${box.id}: [${box.x0.toFixed(2)}, ${box.y0.toFixed(2)}, ${box.x1.toFixed(2)}, ${box.y1.toFixed(2)}]`,
              );
            }
          }

          // 2. Zero pairwise bounding-box overlaps
          for (let i = 0; i < boxes.length; i += 1) {
            for (let j = i + 1; j < boxes.length; j += 1) {
              const bi = boxes[i]!;
              const bj = boxes[j]!;
              if (boxesOverlap(bi, bj)) {
                failures.push(`Overlap (${a},${b}) cos=${isCosMode}: ${bi.id} vs ${bj.id}`);
              }
            }
          }

          // 3. Zero overlap with triangle edges, right-angle square sq, and angle arc
          const triEdges: [number, number, number, number][] = [
            [layout.ax, layout.ay, layout.bx, layout.by],
            [layout.ax, layout.ay, layout.cx, layout.cy],
            [layout.bx, layout.by, layout.cx, layout.cy],
          ];
          const sqEdges: [number, number, number, number][] = [
            [layout.ax, layout.ay - layout.sq, layout.ax + layout.sq, layout.ay - layout.sq],
            [layout.ax + layout.sq, layout.ay - layout.sq, layout.ax + layout.sq, layout.ay],
          ];
          const angleRad = Math.atan2(a, b);
          for (const box of boxes) {
            for (const [x1, y1, x2, y2] of triEdges) {
              const dist = boxToSegmentDistance(box, x1, y1, x2, y2);
              if (!(dist > 1.75)) {
                failures.push(`Edge clearance (${a},${b}) cos=${isCosMode} ${box.id}: ${dist.toFixed(2)}`);
              }
            }
            for (const [x1, y1, x2, y2] of sqEdges) {
              const dist = boxToSegmentDistance(box, x1, y1, x2, y2);
              if (!(dist > 0.8)) {
                failures.push(`Sq clearance (${a},${b}) cos=${isCosMode} ${box.id}: ${dist.toFixed(2)}`);
              }
            }
            for (let s = 0; s <= 12; s += 1) {
              const theta = (angleRad * s) / 12;
              const px = layout.cx - layout.arcR * Math.cos(theta);
              const py = layout.cy - layout.arcR * Math.sin(theta);
              const dist = distPointToBox(px, py, box);
              if (!(dist > 1.1)) {
                failures.push(`Arc clearance (${a},${b}) cos=${isCosMode} ${box.id} s=${s}: ${dist.toFixed(2)}`);
              }
            }
          }
        }

        // 4. Every ±1 slider step strictly changes triangle vertex coordinates
        if (a < 12) {
          const nextA = computeLaboPythagoreLayout(a + 1, b);
          if (!(nextA.by !== layout.by || nextA.cx !== layout.cx)) {
            failures.push(`Slider +1 a no-op at (${a},${b})`);
          }
        }
        if (b < 12) {
          const nextB = computeLaboPythagoreLayout(a, b + 1);
          if (!(nextB.by !== layout.by || nextB.cx !== layout.cx)) {
            failures.push(`Slider +1 b no-op at (${a},${b})`);
          }
        }
      }
    }

    expect(checkedStates).toBe(242);
    expect(failures).toEqual([]);
  });

  it('renders clean non-overlapping SVG labels in the DOM for audit and extreme pairs', () => {
    const cases: { a: number; b: number; mode: 'pyth' | 'cos' }[] = [
      { a: 4, b: 3, mode: 'pyth' },
      { a: 6, b: 3, mode: 'cos' },
      { a: 2, b: 2, mode: 'pyth' },
      { a: 2, b: 12, mode: 'cos' },
      { a: 12, b: 2, mode: 'cos' },
      { a: 12, b: 12, mode: 'cos' },
    ];

    for (const cfg of cases) {
      const { container, unmount } = render(
        React.createElement(InteractiveLabWidget, {
          descriptor: { id: 'labo_pythagore', a: cfg.a, b: cfg.b, mode: cfg.mode },
        }),
      );

      const svg = container.querySelector('svg');
      expect(svg?.getAttribute('viewBox')).toBe('0 0 320 215');

      const sliders = container.querySelectorAll<HTMLInputElement>('input[type="range"]');
      expect(sliders).toHaveLength(2);
      expect(sliders[0]?.getAttribute('step')).toBe('1');
      expect(sliders[1]?.getAttribute('step')).toBe('1');

      const texts = Array.from(container.querySelectorAll<SVGTextElement>('svg text'));
      expect(texts.length).toBe(cfg.mode === 'cos' ? 9 : 7);

      const renderedBoxes = texts.map((el, idx) => {
        const x = Number(el.getAttribute('x'));
        const y = Number(el.getAttribute('y'));
        const fs = Number(el.getAttribute('font-size') ?? '10');
        const anchor = (el.getAttribute('text-anchor') ?? 'start') as 'start' | 'middle' | 'end';
        const content = (el.textContent ?? '').trim();
        expect(Number.isFinite(x)).toBe(true);
        expect(Number.isFinite(y)).toBe(true);
        return estimateSvgTextBBox(
          el.getAttribute('data-label') ?? `legend-${idx}`,
          content,
          x,
          y,
          anchor,
          fs,
        );
      });

      for (const box of renderedBoxes) {
        expect(box.x0).toBeGreaterThanOrEqual(0);
        expect(box.y0).toBeGreaterThanOrEqual(0);
        expect(box.x1).toBeLessThanOrEqual(320);
        expect(box.y1).toBeLessThanOrEqual(215);
      }
      for (let i = 0; i < renderedBoxes.length; i += 1) {
        for (let j = i + 1; j < renderedBoxes.length; j += 1) {
          expect(boxesOverlap(renderedBoxes[i]!, renderedBoxes[j]!)).toBe(false);
        }
      }

      if (cfg.a === 4 && cfg.b === 3) {
        const angleEl = container.querySelector<SVGTextElement>('text[data-label="angle-c"]');
        const acEl = container.querySelector<SVGTextElement>('text[data-label="edge-ac"]');
        expect(angleEl?.textContent).toBe('53,1°');
        expect(acEl?.textContent).toBe('AC = 3 cm');
        expect(Number(acEl?.getAttribute('y'))).toBe(200);
      }

      expect(container.textContent).not.toMatch(ENGLISH_DECIMAL_REGEX);
      expect(container.textContent).not.toMatch(DAILY_SCORE20_REGEX);
      unmount();
    }
  });

  it('sanitizes NaN / Infinity / out-of-range inputs in both LaboPythagore and computeLaboPythagoreLayout', () => {
    const malformedInputs: [number, number][] = [
      [Number.NaN, 4],
      [3, Number.NaN],
      [Number.POSITIVE_INFINITY, 4],
      [Number.NEGATIVE_INFINITY, 4],
      [undefined as unknown as number, 4],
      [0, 4],
      [-5, 4],
      [99, 4],
      [4.7, 3.2],
    ];

    for (const [inA, inB] of malformedInputs) {
      const layout = computeLaboPythagoreLayout(inA, inB);
      const numericFields = [
        layout.viewWidth,
        layout.viewHeight,
        layout.unit,
        layout.triW,
        layout.triH,
        layout.c,
        layout.cosAngle,
        layout.angleDeg,
        layout.ax,
        layout.ay,
        layout.bx,
        layout.by,
        layout.cx,
        layout.cy,
        layout.sq,
        layout.arcR,
        layout.arcStartX,
        layout.arcStartY,
        layout.arcEndX,
        layout.arcEndY,
      ];
      expect(numericFields.every((n) => Number.isFinite(n))).toBe(true);

      const effA = Math.max(2, Math.min(12, typeof inA === 'number' && Number.isFinite(inA) ? inA : 3));
      const effB = Math.max(2, Math.min(12, typeof inB === 'number' && Number.isFinite(inB) ? inB : 4));
      const cText = `BC ${Number.isInteger(layout.c) ? '=' : '≈'} ${layout.c.toFixed(2).replace('.', ',')} cm`;
      const angleText = `${layout.angleDeg.toFixed(1).replace('.', ',')}°`;
      const boxes: BBox[] = [
        estimateSvgTextBBox('vertexA', 'A', layout.labels.vertexA.x, layout.labels.vertexA.y, layout.labels.vertexA.anchor, 12),
        estimateSvgTextBBox('vertexB', 'B', layout.labels.vertexB.x, layout.labels.vertexB.y, layout.labels.vertexB.anchor, 12),
        estimateSvgTextBBox('vertexC', 'C', layout.labels.vertexC.x, layout.labels.vertexC.y, layout.labels.vertexC.anchor, 12),
        estimateSvgTextBBox('edgeAB', `AB = ${effA} cm`, layout.labels.edgeAB.x, layout.labels.edgeAB.y, layout.labels.edgeAB.anchor, 10),
        estimateSvgTextBBox('edgeAC', `AC = ${effB} cm`, layout.labels.edgeAC.x, layout.labels.edgeAC.y, layout.labels.edgeAC.anchor, 10),
        estimateSvgTextBBox('edgeBC', cText, layout.labels.edgeBC.x, layout.labels.edgeBC.y, layout.labels.edgeBC.anchor, 10),
        estimateSvgTextBBox('angle', angleText, layout.labels.angle.x, layout.labels.angle.y, layout.labels.angle.anchor, 10),
      ];

      for (const box of boxes) {
        expect(Number.isFinite(box.x0) && Number.isFinite(box.y0)).toBe(true);
        expect(Number.isFinite(box.x1) && Number.isFinite(box.y1)).toBe(true);
        expect(box.x0).toBeGreaterThanOrEqual(0);
        expect(box.y0).toBeGreaterThanOrEqual(0);
        expect(box.x1).toBeLessThanOrEqual(320);
        expect(box.y1).toBeLessThanOrEqual(215);
      }
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          expect(boxesOverlap(boxes[i]!, boxes[j]!)).toBe(false);
        }
      }
    }

    const { container, unmount } = render(
      React.createElement(InteractiveLabWidget, {
        descriptor: { id: 'labo_pythagore', a: Number.NaN, b: Number.NaN, mode: 'cos' },
      }),
    );

    const svg = container.querySelector('svg');
    expect(svg).toBeTruthy();
    const polygon = svg?.querySelector('polygon');
    expect(polygon?.getAttribute('points')).toBeTruthy();
    expect(polygon?.getAttribute('points')).not.toContain('NaN');

    for (const path of Array.from(svg?.querySelectorAll('path') ?? [])) {
      expect(path.getAttribute('d')).not.toContain('NaN');
    }
    for (const line of Array.from(svg?.querySelectorAll('line') ?? [])) {
      for (const attr of ['x1', 'y1', 'x2', 'y2'] as const) {
        const val = Number(line.getAttribute(attr));
        expect(Number.isFinite(val)).toBe(true);
      }
    }
    for (const text of Array.from(svg?.querySelectorAll('text') ?? [])) {
      expect(Number.isFinite(Number(text.getAttribute('x')))).toBe(true);
      expect(Number.isFinite(Number(text.getAttribute('y')))).toBe(true);
    }
    expect(container.textContent).not.toContain('NaN');
    unmount();
  });
});

// ===========================================================================
// M1C F08 — ExamModal, BlockerDrawer & useDialogA11y
// ===========================================================================

describe('M1C F08 — ExamModal & BlockerDrawer Escape, Backdrop, Focus Trap & Restoration', () => {
  it('ExamModal handles initial focus, latest onClose without focus steal, Escape, backdrop click, drag-select safety, Tab/Shift+Tab trap, and focus restoration', () => {
    activeMockDb = createEmptyDatabase(1000);
    const onClose1 = vi.fn();
    const onClose2 = vi.fn();

    const Harness: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) =>
      React.createElement(
        'div',
        null,
        React.createElement('button', { type: 'button', 'data-testid': 'opener-btn' }, 'Ouvrir'),
        React.createElement(ExamModal, { open, onClose }),
      );

    const { getByTestId, rerender, unmount } = render(
      React.createElement(Harness, { open: false, onClose: onClose1 }),
    );
    const opener = getByTestId('opener-btn');
    opener.focus();
    expect(document.activeElement).toBe(opener);

    // Escape while closed is a no-op
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose1).not.toHaveBeenCalled();

    // Open -> initial focus moves to exam-subject-select
    rerender(React.createElement(Harness, { open: true, onClose: onClose1 }));
    const subjectSelect = getByTestId('exam-subject-select');
    const titleInput = getByTestId('exam-title-input');
    const panel = getByTestId('exam-modal');
    const backdrop = getByTestId('exam-modal-backdrop');
    expect(document.activeElement).toBe(subjectSelect);

    // Move focus to title input, swap onClose prop -> focus is NOT stolen, Escape invokes latest onClose
    titleInput.focus();
    rerender(React.createElement(Harness, { open: true, onClose: onClose2 }));
    expect(document.activeElement).toBe(titleInput);

    // Escape while IME composing is ignored
    const composingEvt = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
      isComposing: true,
    });
    document.dispatchEvent(composingEvt);
    expect(onClose2).not.toHaveBeenCalled();

    // Real Escape calls latest onClose with preventDefault
    const escEvt = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(escEvt);
    expect(escEvt.defaultPrevented).toBe(true);
    expect(onClose1).not.toHaveBeenCalled();
    expect(onClose2).toHaveBeenCalledTimes(1);

    // Clicking inside panel or descendant does NOT close
    fireEvent.click(panel);
    fireEvent.click(titleInput);
    expect(onClose2).toHaveBeenCalledTimes(1);

    // Drag-select starting inside panel and releasing on backdrop does NOT close
    fireEvent.mouseDown(titleInput);
    fireEvent.click(backdrop);
    expect(onClose2).toHaveBeenCalledTimes(1);

    // Direct backdrop click closes
    fireEvent.click(backdrop);
    expect(onClose2).toHaveBeenCalledTimes(2);

    // Focus trap (Tab / Shift+Tab)
    const focusables = getFocusableElements(panel);
    expect(focusables.length).toBeGreaterThanOrEqual(7);
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    expect(first.getAttribute('aria-label')).toBe('Fermer');
    expect(last.getAttribute('data-testid')).toBe('exam-submit-btn');

    // Tab on last -> wraps to first
    last.focus();
    const tabLastEvt = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(tabLastEvt);
    expect(tabLastEvt.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    // Shift+Tab on first -> wraps to last
    const shiftTabFirstEvt = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(shiftTabFirstEvt);
    expect(shiftTabFirstEvt.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);

    // Tab on middle element -> not prevented
    const middle = getByTestId('exam-date-input');
    middle.focus();
    const tabMidEvt = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(tabMidEvt);
    expect(tabMidEvt.defaultPrevented).toBe(false);

    // Closing restores focus to opener
    rerender(React.createElement(Harness, { open: false, onClose: onClose2 }));
    expect(document.activeElement).toBe(opener);

    // Reopening focuses subjectSelect again, and unmount restores focus & cleans listener
    rerender(React.createElement(Harness, { open: true, onClose: onClose2 }));
    expect(document.activeElement).toBe(getByTestId('exam-subject-select'));
    unmount();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose2).toHaveBeenCalledTimes(2);
  });

  it('BlockerDrawer handles initial focus on open/reopen, focus restoration without autoFocus clobber, Escape, backdrop, closed <details>, and 0-result Tab wrap', () => {
    activeMockDb = createEmptyDatabase(1000);
    const onClose = vi.fn();

    const Harness: React.FC<{ open: boolean }> = ({ open }) =>
      React.createElement(
        'div',
        null,
        React.createElement('button', { type: 'button', 'data-testid': 'blocker-opener' }, 'Aide'),
        React.createElement(BlockerDrawer, { open, onClose }),
      );

    const { getByTestId, rerender } = render(React.createElement(Harness, { open: false }));
    const opener = getByTestId('blocker-opener');
    opener.focus();

    // Open -> initial focus moves to blocker-search-input
    rerender(React.createElement(Harness, { open: true }));
    const searchInput = getByTestId('blocker-search-input');
    const panel = getByTestId('blocker-drawer');
    const backdrop = getByTestId('blocker-drawer-backdrop');
    expect(document.activeElement).toBe(searchInput);

    // Escape closes
    const escEvt = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(escEvt);
    expect(escEvt.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Inner click & drag-out do NOT close; direct backdrop click DOES close
    fireEvent.click(panel);
    fireEvent.mouseDown(searchInput);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);

    // Closed <details> keeps <summary> focusable while excluding any inner closed-details body
    const summaries = Array.from(panel.querySelectorAll('details > summary'));
    if (summaries.length > 0) {
      const focusablesWithResults = getFocusableElements(panel);
      expect(focusablesWithResults).toContain(summaries[0]);
    }

    // Filter to 0 results -> focus trap cleanly wraps between close button and search input
    fireEvent.change(searchInput, { target: { value: 'zzzzzz_aucun_resultat_xyz' } });
    const focusablesEmpty = getFocusableElements(panel);
    expect(focusablesEmpty).toHaveLength(2);
    expect(focusablesEmpty[1]).toBe(searchInput);

    searchInput.focus();
    const tabWrap = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(tabWrap);
    expect(tabWrap.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(focusablesEmpty[0]);

    const shiftWrap = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(shiftWrap);
    expect(shiftWrap.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(searchInput);

    // Close -> restores focus to opener (proving commit-phase autoFocus removal fixed restoration)
    rerender(React.createElement(Harness, { open: false }));
    expect(document.activeElement).toBe(opener);

    // Reopen -> focuses blocker-search-input again
    rerender(React.createElement(Harness, { open: true }));
    expect(document.activeElement).toBe(getByTestId('blocker-search-input'));
  });

  it('useDialogA11y & getFocusableElements handle 0/1 focusables, disabled/hidden/closed-details filtering, outside focus, Ctrl+Tab, and detached opener safely', () => {
    const onClose = vi.fn();

    const EdgeDialog: React.FC<{ open: boolean; mode: 'zero' | 'one' | 'mixed' }> = ({
      open,
      mode,
    }) => {
      const panelRef = React.useRef<HTMLDivElement>(null);
      const { backdropProps } = useDialogA11y({ open, onClose, panelRef });
      if (!open) return null;
      return React.createElement(
        'div',
        { role: 'dialog', 'aria-modal': 'true', ...backdropProps },
        React.createElement(
          'div',
          { ref: panelRef, tabIndex: -1, 'data-testid': 'edge-panel' },
          mode === 'zero' && React.createElement('p', null, 'Aucun bouton'),
          mode === 'one' &&
            React.createElement('button', { type: 'button', 'data-testid': 'only-btn' }, 'Seul'),
          mode === 'mixed' &&
            React.createElement(
              React.Fragment,
              null,
              React.createElement('button', { type: 'button', 'data-testid': 'ok-1' }, 'OK 1'),
              React.createElement('button', { type: 'button', disabled: true }, 'Disabled'),
              React.createElement('button', { type: 'button', hidden: true }, 'Hidden'),
              React.createElement(
                'button',
                { type: 'button', style: { display: 'none' } },
                'Display None',
              ),
              React.createElement('button', { type: 'button', tabIndex: -1 }, 'Neg Tab'),
              React.createElement(
                'fieldset',
                { disabled: true },
                React.createElement(
                  'legend',
                  null,
                  React.createElement(
                    'button',
                    { type: 'button', 'data-testid': 'legend-btn' },
                    'Legend',
                  ),
                ),
                React.createElement('button', { type: 'button' }, 'Fieldset Disabled'),
              ),
              React.createElement(
                'details',
                null,
                React.createElement('summary', { 'data-testid': 'details-summary' }, 'Résumé'),
                React.createElement('button', { type: 'button' }, 'Inside Closed Details'),
              ),
              React.createElement('button', { type: 'button', 'data-testid': 'ok-2' }, 'OK 2'),
            ),
        ),
      );
    };

    // 0 focusable elements -> focuses panel and traps Tab / Shift+Tab on panel
    const zeroRender = render(React.createElement(EdgeDialog, { open: true, mode: 'zero' }));
    const zeroPanel = zeroRender.getByTestId('edge-panel');
    expect(document.activeElement).toBe(zeroPanel);
    const tab0 = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(tab0);
    expect(tab0.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(zeroPanel);
    zeroRender.unmount();

    // 1 focusable element -> traps Tab / Shift+Tab on that single button
    const oneRender = render(React.createElement(EdgeDialog, { open: true, mode: 'one' }));
    const onlyBtn = oneRender.getByTestId('only-btn');
    expect(document.activeElement).toBe(onlyBtn);
    const tab1 = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(tab1);
    expect(tab1.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(onlyBtn);
    oneRender.unmount();

    // Mixed filtering + outside focus + Ctrl+Tab + detached opener safety
    const detachedOpener = document.createElement('button');
    document.body.appendChild(detachedOpener);
    detachedOpener.focus();

    const mixedRender = render(React.createElement(EdgeDialog, { open: true, mode: 'mixed' }));
    const mixedPanel = mixedRender.getByTestId('edge-panel');
    const found = getFocusableElements(mixedPanel).map((el) => el.getAttribute('data-testid'));
    expect(found).toEqual(['ok-1', 'legend-btn', 'details-summary', 'ok-2']);

    // Ctrl+Tab is NOT intercepted
    const ctrlTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(ctrlTab);
    expect(ctrlTab.defaultPrevented).toBe(false);

    // Focus on panel itself -> Tab goes to first, Shift+Tab goes to last
    mixedPanel.focus();
    const tabFromPanel = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(tabFromPanel);
    expect(document.activeElement).toBe(mixedRender.getByTestId('ok-1'));

    mixedPanel.focus();
    const shiftTabFromPanel = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(shiftTabFromPanel);
    expect(document.activeElement).toBe(mixedRender.getByTestId('ok-2'));

    // Detach opener before unmount -> cleanup safely skips focus without throwing
    detachedOpener.remove();
    expect(() => mixedRender.unmount()).not.toThrow();
  });
});

// ===========================================================================
// M1C F11 — ProgressView ExamModal CTA & 390px Mobile Polish
// ===========================================================================

describe('M1C F11 — ProgressView ExamModal CTA & 390px Mobile Polish', () => {
  it('ProgressView empty state renders exactly one progress-add-exam-btn, opens/closes ExamModal, and preserves ZERO /20', () => {
    activeMockDb = createEmptyDatabase(1000);
    const { container, getAllByTestId, getByTestId, queryByTestId } = render(
      React.createElement(ProgressView),
    );

    const btns = getAllByTestId('progress-add-exam-btn');
    expect(btns).toHaveLength(1);
    expect(container.textContent).toContain('Aucun contrôle planifié');
    expect(container.textContent).not.toMatch(DAILY_SCORE20_REGEX);

    btns[0]!.focus();
    fireEvent.click(btns[0]!);
    expect(getByTestId('exam-modal')).toBeTruthy();
    expect(container.textContent).not.toMatch(DAILY_SCORE20_REGEX);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(queryByTestId('exam-modal')).toBeNull();
    expect(document.activeElement).toBe(btns[0]);
  });

  it('ProgressView populated state still renders exactly one progress-add-exam-btn in header and keeps ZERO /20', () => {
    const db = createEmptyDatabase(1000);
    const exam: ExamPlan = {
      id: 'ex_prog_cta',
      subjectId: 'maths',
      title: 'DS Pythagore',
      examDate: '2026-12-20',
      chapterIds: ['m_pyth'],
      createdAt: 1000,
      updatedAt: 1000,
    };
    db.exams[exam.id] = exam;
    activeMockDb = db;

    const { container, getAllByTestId, getByTestId } = render(React.createElement(ProgressView));
    const btns = getAllByTestId('progress-add-exam-btn');
    expect(btns).toHaveLength(1);
    expect(container.textContent).not.toMatch(DAILY_SCORE20_REGEX);

    fireEvent.click(btns[0]!);
    expect(getByTestId('exam-modal')).toBeTruthy();
    expect(container.textContent).not.toMatch(DAILY_SCORE20_REGEX);
  });

  it('AppShell and HomeView apply 390px mobile polish, preserve all nav testids, and keep ZERO /20', () => {
    activeMockDb = createEmptyDatabase(1000);
    const shell = render(
      React.createElement(AppShell, null, React.createElement(HomeView)),
    );

    expect(shell.getByTestId('app-shell')).toBeTruthy();
    expect(shell.getByTestId('mobile-bottom-nav')).toBeTruthy();
    expect(shell.getAllByTestId('nav-session')).toHaveLength(2);
    expect(shell.getAllByTestId('nav-explorer')).toHaveLength(2);
    expect(shell.getAllByTestId('nav-progress')).toHaveLength(2);
    expect(shell.getByTestId('nav-parent')).toBeTruthy();
    expect(shell.getByTestId('nav-settings')).toBeTruthy();

    const subtitle = shell.getByText('Compagnon hors-ligne');
    expect(subtitle.className).toContain('hidden');
    expect(subtitle.className).toContain('sm:block');

    const launchBtn = shell.getByTestId('home-launch-btn');
    expect(launchBtn.className).toContain('whitespace-nowrap');
    expect(launchBtn.className).toContain('px-4');

    const notebookBtn = shell.getByTestId('home-notebook-toggle');
    expect(notebookBtn.className).toContain('whitespace-nowrap');
    expect(notebookBtn.className).toContain('shrink-0');

    expect(shell.container.textContent).not.toMatch(DAILY_SCORE20_REGEX);
    shell.unmount();
  });

  it('HomeView priority exam pill uses inline-block (not inline-flex/flex) with truncate so CSS ellipsis renders natively', () => {
    const db = createEmptyDatabase(1000);
    const futureDate = new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10);
    const exam: ExamPlan = {
      id: 'ex_home_pill',
      subjectId: 'maths',
      title: 'Contrôle de Mathématiques — Théorème de Pythagore et Cosinus',
      examDate: futureDate,
      chapterIds: ['m_pyth'],
      createdAt: 1000,
      updatedAt: 1000,
    };
    db.exams[exam.id] = exam;
    activeMockDb = db;

    const { getByText, unmount } = render(React.createElement(HomeView));
    const pill = getByText(`Priorité : ${exam.title}`);
    const classes = pill.className.split(/\s+/);
    expect(classes).toContain('inline-block');
    expect(classes).toContain('truncate');
    expect(classes).toContain('max-w-full');
    expect(classes).not.toContain('inline-flex');
    expect(classes).not.toContain('flex');
    unmount();
  });
});
