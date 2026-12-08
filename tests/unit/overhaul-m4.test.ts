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
  InteractiveLabWidget,
  shuffleTokensDeterministically,
} from '../../src/ui/widgets/InteractiveLabWidget';

// Controllable mock for AppContext when rendering HomeView / ProgressView / ParentView
const mockNavigate = vi.fn();
const mockLaunchDailySession = vi.fn();
const mockToggleNotebook = vi.fn();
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
    addExam: vi.fn(),
    deleteExam: mockDeleteExam,
    updateSettings: mockUpdateSettings,
    toggleNotebook: mockToggleNotebook,
    recordControleBlanc: vi.fn(),
    mutateLangDb: vi.fn(),
    applyRemoteSync: vi.fn(),
    importLegacyJson: vi.fn(),
    importPackJson: vi.fn(),
    getSyncPayload: vi.fn(),
  }),
}));

import { HomeView } from '../../src/ui/home/HomeView';
import { ProgressView } from '../../src/ui/progress/ProgressView';
import { ParentView } from '../../src/ui/parent/ParentView';

const DAILY_SCORE20_REGEX = /(?:\/\s*20\b|\bsur\s*20\b)/i;
const ENGLISH_DECIMAL_REGEX = /\b\d+\.\d+\b/;

afterEach(() => {
  cleanup();
  mockNavigate.mockReset();
  mockLaunchDailySession.mockReset();
  mockToggleNotebook.mockReset();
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
