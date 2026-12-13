import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  resetSpeechCache,
  setSpeechProvider,
  type SpeechProvider,
  type SpeechUtteranceLike,
  type SpeechVoiceLike,
} from '../../src/core/speech';
import { conjugateFr } from '../../src/engines/generators';
import {
  buildAudioDictationDrill,
  buildConjugationDrill,
  buildConnectorsDrill,
  buildGrammarDrill,
  buildIrregularDrill,
  buildValeursDesTempsDrill,
  countWords,
  evaluateWordCountStatus,
  explainGrammarError,
  getAudioComprehensionDrills,
  getConjugationHeatmap,
  getConnectors,
  getFalseFriendsDrill,
  getGrammarRules,
  getIrregularVerbs,
  getVocabDrill,
  getWritingPrompts,
  recordConjugationResult,
  recordGrammarResult,
  recordIrregularResult,
  recordVocabResult,
} from '../../src/engines/language-ateliers.js';
import {
  createEmptyDatabase,
  loadDatabase,
  resetMemoryFallback,
  saveDatabase,
} from '../../src/storage/db';
import { LanguageAteliersView } from '../../src/ui/explorer/LanguageAteliersView';
import { AppProvider, useApp } from '../../src/ui/state/AppContext';

function createMockSpeechProvider(options: {
  voices?: SpeechVoiceLike[];
  supported?: boolean;
} = {}): {
  provider: SpeechProvider;
  spoken: { text: string; lang: string; rate: number }[];
  cancelSpy: ReturnType<typeof vi.fn>;
  emitVoices: (nextVoices: SpeechVoiceLike[]) => void;
} {
  let currentVoices: SpeechVoiceLike[] = options.voices ?? [];
  const listeners = new Set<() => void>();
  const spoken: { text: string; lang: string; rate: number }[] = [];
  const cancelSpy = vi.fn();

  const provider: SpeechProvider = {
    isSupported: () => options.supported ?? true,
    getVoices: () => currentVoices,
    createUtterance: (text: string): SpeechUtteranceLike => ({
      text,
      lang: 'en-GB',
      rate: 1,
      pitch: 1,
      voice: null,
      onend: null,
      onerror: null,
    }),
    speak: (req) => {
      spoken.push({ text: req.text, lang: req.lang, rate: req.rate });
      return true;
    },
    cancel: () => {
      cancelSpy();
    },
    onVoicesChanged: (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };

  return {
    provider,
    spoken,
    cancelSpy,
    emitVoices: (nextVoices) => {
      currentVoices = nextVoices;
      for (const cb of listeners) cb();
    },
  };
}

const ReadyGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { ready } = useApp();
  if (!ready) return React.createElement('div', { 'data-testid': 'booting' }, 'loading');
  return React.createElement(React.Fragment, null, children);
};

async function renderAteliersView(): Promise<ReturnType<typeof render>> {
  const rendered = render(
    React.createElement(
      AppProvider,
      null,
      React.createElement(ReadyGate, null, React.createElement(LanguageAteliersView)),
    ),
  );
  await waitFor(() => {
    expect(screen.getByTestId('langues-view')).toBeTruthy();
  });
  return rendered;
}

function getLangButton(name: RegExp): HTMLElement {
  const view = screen.getByTestId('langues-view');
  const switcher = view.querySelector('[aria-label="Choisir la langue"]');
  const scope = switcher instanceof HTMLElement ? switcher : view;
  const btns = within(scope).getAllByRole('button', { name });
  const first = btns[0];
  if (!first) throw new Error(`Language button not found for ${name}`);
  return first;
}

describe('M2 — F12 Engine & TypeScript Contracts (language-ateliers.js + .d.ts)', () => {
  it('supports all 5 irregular verb drill modes, 115-verb filtering, and Leitner SRS progression', () => {
    const all115 = getIrregularVerbs();
    expect(all115).toHaveLength(115);

    const f1Verbs = getIrregularVerbs({ family: 'F1_aaa' });
    expect(f1Verbs).toHaveLength(14);
    expect(getIrregularVerbs({ search: 'ecrire' }).some((v) => v.base === 'write')).toBe(true);

    const infToPast = buildIrregularDrill({ mode: 'inf_to_past', level: '4e', count: 6 });
    expect(infToPast).toHaveLength(6);
    for (const item of infToPast) {
      expect(item.mode).toBe('inf_to_past');
      if (item.mode === 'inf_to_past') {
        expect(item.expected.pretVariants.length).toBeGreaterThan(0);
        expect(item.expected.ppVariants.length).toBeGreaterThan(0);
      }
    }

    expect(buildIrregularDrill({ mode: 'triplet', count: 4 })).toHaveLength(4);
    expect(buildIrregularDrill({ mode: 'context', count: 4 })).toHaveLength(4);
    expect(buildIrregularDrill({ mode: 'family', count: 4 })).toHaveLength(4);
    expect(buildIrregularDrill({ mode: 'reverse', count: 4 })).toHaveLength(4);

    const db = createEmptyDatabase(1000);
    const cardOk = recordIrregularResult(db, 'write', true, '2026-12-08');
    expect(cardOk?.box).toBe(2);
    expect(cardOk?.ok).toBe(1);
    const cardKo = recordIrregularResult(db, 'write', false, '2026-12-08');
    expect(cardKo?.box).toBe(1);
    expect(cardKo?.ko).toBe(1);
  });

  it('enforces positional grammar isolation, boolean tf items, error explanations, and stats', () => {
    const en4eRules = getGrammarRules('en', '4e');
    expect(en4eRules).toHaveLength(5);
    expect(getGrammarRules('es', '4e')).toHaveLength(5);
    expect(getGrammarRules('fr', '4e')).toHaveLength(4);

    const enDrill = buildGrammarDrill('en', 'en_past_simp_cont', 11);
    expect(enDrill.length).toBe(11);
    expect(enDrill.every((ex) => ex.lang === 'en' && ex.ruleId === 'en_past_simp_cont')).toBe(true);
    const tfItems = enDrill.filter((ex) => ex.t === 'tf');
    expect(tfItems.length).toBe(2);
    for (const tf of tfItems) {
      expect(typeof tf.a).toBe('boolean');
      expect(tf.o).toEqual(['Vrai', 'Faux']);
      expect(explainGrammarError(tf, !tf.a).length).toBeGreaterThan(0);
    }

    const db = createEmptyDatabase(1000);
    const stat = recordGrammarResult(db, 'en_past_simp_cont', true);
    expect(stat?.score).toBe(100);
    const stat2 = recordGrammarResult(db, 'en_past_simp_cont', false);
    expect(stat2?.score).toBe(50);
  });

  it('supports vocab SRS, false friends, FR/EN/ES connectors, conjugation heatmap, valeurs des temps, and level-filtered dictation', () => {
    const vocab = getVocabDrill('en', { count: 6, level: '4e', mode: 'fr_to_target' });
    expect(vocab).toHaveLength(6);
    expect(vocab.every((v) => Boolean(v.vocabId) && v.q.length > 0 && v.speakText.length > 0)).toBe(true);

    expect(getFalseFriendsDrill('en', 6)).toHaveLength(6);
    expect(getFalseFriendsDrill('es', 6)).toHaveLength(6);
    expect(getConnectors('fr')).toHaveLength(38);
    expect(getConnectors('en')).toHaveLength(38);
    expect(getConnectors('es')).toHaveLength(38);
    expect(buildConnectorsDrill('fr', 6)).toHaveLength(6);

    const conjFr = buildConjugationDrill('fr', { count: 6, tenses: ['present'] });
    expect(conjFr).toHaveLength(6);
    expect(conjFr.every((c) => c.lang === 'fr' && c.a.length >= 2)).toBe(true);

    const valeurs = buildValeursDesTempsDrill({ count: 6, level: '4e' });
    expect(valeurs).toHaveLength(6);
    expect(valeurs.every((v) => v.level === '4e')).toBe(true);

    const db = createEmptyDatabase(1000);
    recordConjugationResult(db, 'fr', 'etre', 'imparfait', true);
    recordConjugationResult(db, 'fr', 'etre', 'imparfait', false);
    recordVocabResult(db, 'en', vocab[0]!.vocabId, true);
    const hm = getConjugationHeatmap(db, 'fr');
    expect(hm.summary.totalCells).toBe(1);
    expect(hm.summary.overallAccuracy).toBe(50);
    expect(hm.hotspots).toHaveLength(1);

    expect(getAudioComprehensionDrills('en')).toHaveLength(14);
    expect(getAudioComprehensionDrills('es')).toHaveLength(14);

    // Backwards-compatible options.level filtering in buildAudioDictationDrill
    const enDictAll = buildAudioDictationDrill('en', { count: 6, source: 'vocab' });
    expect(enDictAll).toHaveLength(6);
    const enDict4eVocab = buildAudioDictationDrill('en', { count: 6, source: 'vocab', level: '4e' });
    expect(enDict4eVocab).toHaveLength(6);
    expect(enDict4eVocab.every((d) => d.level === '4e')).toBe(true);
    const enDict4eIrr = buildAudioDictationDrill('en', { count: 6, source: 'irregular', level: '4e' });
    expect(enDict4eIrr).toHaveLength(6);
    expect(enDict4eIrr.every((d) => d.level === '4e' && d.source === 'irregular')).toBe(true);
    const esDict4eSent = buildAudioDictationDrill('es', { count: 6, source: 'sentences', level: '4e' });
    expect(esDict4eSent).toHaveLength(6);
    expect(esDict4eSent.every((d) => d.level === '4e' && d.source === 'sentences')).toBe(true);

    // Word count BVA
    expect(countWords("L'agneau boit au-dessous : c'est clair !")).toBe(7);
    expect(evaluateWordCountStatus(0, 150, 220).status).toBe('empty');
    expect(evaluateWordCountStatus(40, 150, 220).status).toBe('under');
    expect(evaluateWordCountStatus(175, 150, 220).status).toBe('ok');
    expect(evaluateWordCountStatus(260, 150, 220).status).toBe('over');
    expect(getWritingPrompts('fr')).toHaveLength(9);
    expect(getWritingPrompts('en')).toHaveLength(9);
    expect(getWritingPrompts('es')).toHaveLength(9);
  });
});

describe('M2 — LanguageAteliersView DOM & Persistence Integration (F13–F18)', () => {
  beforeEach(async () => {
    resetMemoryFallback();
    await saveDatabase(createEmptyDatabase(1000));
    resetMemoryFallback();
    const { provider } = createMockSpeechProvider({ voices: [] });
    setSpeechProvider(provider);
    resetSpeechCache();
  });

  afterEach(() => {
    setSpeechProvider(null);
    resetSpeechCache();
    cleanup();
    vi.restoreAllMocks();
  });

  it('F13: Irregular verbs drill avoids F1 slice, persists to IDB without mid-series reshuffle, exposes 115-verb table, and hides verbs tab on ES/FR with auto-fallback', async () => {
    await renderAteliersView();
    fireEvent.click(screen.getByTestId('lang-tab-verbs'));

    const panel = screen.getByRole('tabpanel');
    const panelText = panel.textContent ?? '';
    expect(panelText).toMatch(/prétérit/i);
    expect(panelText).toMatch(/participe passé/i);

    // Not frozen on F1 invariables
    const f1Slice = ['bet', 'burst', 'cost', 'cut', 'hit', 'hurt', 'let', 'put', 'quit', 'read'];
    const f1Hits = f1Slice.filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(panelText));
    expect(f1Hits.length).toBeLessThan(5);

    const cardsBefore = within(panel).getAllByRole('article');
    expect(cardsBefore.length).toBe(6);
    const firstCardHeadingBefore = cardsBefore[0]!.querySelector('span')?.textContent;

    const firstInputs = within(cardsBefore[0]!).getAllByRole('textbox');
    expect(firstInputs).toHaveLength(2);
    const verifyBtn = within(cardsBefore[0]!).getByRole('button', { name: /vérifier/i });

    // Empty submission guard — must not record
    fireEvent.click(verifyBtn);
    expect(cardsBefore[0]!.textContent).toContain('Écris une réponse avant de vérifier.');

    // Non-empty submission persists to IDB even if incorrect, and does NOT reshuffle active series
    fireEvent.change(firstInputs[0]!, { target: { value: 'went' } });
    fireEvent.change(firstInputs[1]!, { target: { value: 'gone' } });
    fireEvent.click(verifyBtn);

    // Active series did not reshuffle
    const cardsAfter = within(panel).getAllByRole('article');
    expect(cardsAfter[0]!.querySelector('span')?.textContent).toBe(firstCardHeadingBefore);

    // Repeated click does not double-record
    fireEvent.click(verifyBtn);

    await waitFor(async () => {
      resetMemoryFallback();
      const reloaded = await loadDatabase();
      const keys = Object.keys(reloaded.langSRS.enIrr);
      expect(keys.length).toBe(1);
      const card = reloaded.langSRS.enIrr[keys[0]!];
      expect((card?.ok ?? 0) + (card?.ko ?? 0)).toBe(1);
    });

    // Empty intersection (F3_iau + 4e) shows recovery CTA, and switching modes updates inputs cleanly
    const levelSelect = within(panel).getByRole('combobox', { name: /filtrer par niveau/i });
    fireEvent.change(levelSelect, { target: { value: '4e' } });
    const familySelect = within(panel).getByRole('combobox', { name: /filtrer par famille sonore/i });
    fireEvent.change(familySelect, { target: { value: 'F3_iau' } });
    expect(panel.textContent).toMatch(/Aucun verbe irrégulier/i);
    fireEvent.click(within(panel).getByRole('button', { name: /voir tous les niveaux/i }));
    expect(within(panel).getAllByRole('article').length).toBeGreaterThan(0);

    const modeSelect = within(panel).getByRole('combobox', { name: /mode d'entraînement/i });
    fireEvent.change(modeSelect, { target: { value: 'triplet' } });
    expect(within(within(panel).getAllByRole('article')[0]!).getAllByRole('textbox')).toHaveLength(3);

    // Switch to 115-verb reference table
    fireEvent.click(within(panel).getByRole('tab', { name: /tableau des 115 verbes/i }));
    const rows = panel.querySelectorAll('tbody tr');
    expect(rows.length).toBe(115);

    const searchInput = within(panel).getByRole('searchbox', { name: /rechercher un verbe/i });
    fireEvent.change(searchInput, { target: { value: 'write' } });
    expect(panel.querySelectorAll('tbody tr').length).toBe(1);
    expect(panel.textContent).toContain('wrote');
    expect(panel.textContent).toContain('written');

    // F09: Switching to ES/FR hides lang-tab-verbs and auto-falls back to a valid tab (grammar)
    fireEvent.click(getLangButton(/espagnol/i));
    expect(screen.queryByTestId('lang-tab-verbs')).toBeNull();
    expect(screen.getByTestId('lang-tab-conjugation')).toBeTruthy();
    expect(screen.getByTestId('lang-tab-grammar').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('tabpanel').textContent).not.toMatch(/spécifique à l'anglais/i);

    fireEvent.click(getLangButton(/français/i));
    expect(screen.queryByTestId('lang-tab-verbs')).toBeNull();
    expect(screen.getByTestId('lang-tab-grammar').getAttribute('aria-pressed')).toBe('true');
  });

  it('F14: Grammar isolates languages, displays rule lessons, grades boolean TF accurately, persists to IDB, and resets cleanly on lang switch', async () => {
    await renderAteliersView();
    fireEvent.click(screen.getByTestId('lang-tab-grammar'));

    const panel = screen.getByRole('tabpanel');
    const ruleSelect = within(panel).getByRole('combobox', { name: /choisir une règle/i });

    // Select en_past_simp_cont — lesson card opens inline
    fireEvent.change(ruleSelect, { target: { value: 'en_past_simp_cont' } });
    expect(panel.textContent).toMatch(/Formule\s*:/i);
    expect(panel.textContent).toMatch(/Exemples\s*:/i);
    expect(panel.textContent).toMatch(/Piège à éviter\s*:/i);
    expect(panel.textContent).not.toMatch(/ser\s*vs\s*estar|por\s*vs\s*para|voix\s+active/i);

    // Find a Vrai/Faux card (retry Nouvelle série up to 5 times if unlucky random draw)
    let tfCard: HTMLElement | undefined;
    for (let attempt = 0; attempt < 5; attempt++) {
      const articles = within(panel).getAllByRole('article');
      tfCard = articles.find((a) => within(a).queryByRole('button', { name: /^Vrai$/i }) !== null);
      if (tfCard) break;
      fireEvent.click(within(panel).getByRole('button', { name: /nouvelle série/i }));
    }
    expect(tfCard).toBeDefined();

    // Look up ground-truth boolean answer from the rule bank for this exact question
    const rule = getGrammarRules('en', '4e').find((r) => r.id === 'en_past_simp_cont')!;
    const qText = tfCard!.querySelector('p')?.textContent ?? '';
    const matchingEx = rule.exercises.find((e) => e.t === 'tf' && e.q === qText);
    expect(matchingEx).toBeDefined();
    const expectedLabel = matchingEx!.a === true ? /^Vrai$/i : /^Faux$/i;

    fireEvent.click(within(tfCard!).getByRole('button', { name: expectedLabel }));
    expect(tfCard!.textContent).toContain('✓ Correct !');

    // Persisted in IDB
    await waitFor(async () => {
      resetMemoryFallback();
      const reloaded = await loadDatabase();
      expect(reloaded.langSRS.grammar.en_past_simp_cont?.ok).toBe(1);
    });

    // Switch EN -> ES: feedback & non-level aria-pressed buttons must reset cleanly
    fireEvent.click(getLangButton(/espagnol/i));
    const esPanel = screen.getByRole('tabpanel');
    expect(esPanel.textContent).not.toContain('✓ Correct !');
    expect(esPanel.textContent).not.toContain('Attendu :');
    const pressedNonLevel = Array.from(esPanel.querySelectorAll('button[aria-pressed="true"]')).filter(
      (btn) => !/toutes|4e|5e|6e|3e|all/i.test(btn.textContent ?? ''),
    );
    expect(pressedNonLevel).toHaveLength(0);
  });

  it('F15: Vocab renders structured study list first, switches to practice with independent reveal, persists SRS, exposes Faux-amis & FR Connecteurs', async () => {
    await renderAteliersView();
    fireEvent.click(screen.getByTestId('lang-tab-vocab'));

    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).not.toContain('undefined');

    // Step 1: Fiches & Listes renders structured vocabulary immediately
    expect(within(panel).getByTestId('vocab-study-list')).toBeTruthy();

    // Switch to Step 2: S'entraîner
    fireEvent.click(within(panel).getByTestId('vocab-step-practice'));

    const revealBtnsBefore = within(panel).getAllByRole('button', { name: /voir la traduction/i });
    expect(revealBtnsBefore.length).toBeGreaterThanOrEqual(2);

    // Click ONLY the first reveal button — count must decrease by exact 1
    fireEvent.click(revealBtnsBefore[0]!);
    const revealBtnsAfter = within(panel).getAllByRole('button', { name: /voir la traduction/i });
    expect(revealBtnsAfter.length).toBe(revealBtnsBefore.length - 1);

    // Rate SRS card ("✓ Je sais") and verify IDB persistence
    fireEvent.click(within(panel).getByRole('button', { name: /je sais/i }));
    await waitFor(async () => {
      resetMemoryFallback();
      const reloaded = await loadDatabase();
      expect(Object.keys(reloaded.langSRS.vocab.en).length).toBe(1);
    });

    // Faux-amis sub-mode (reference sheet + quiz)
    fireEvent.click(within(panel).getByRole('tab', { name: /faux-amis/i }));
    expect(panel.textContent).toMatch(/faux-ami|signifie réellement/i);

    // Switch to FR -> defaults directly to Connecteurs logiques (38 FR connectors, no EN fallback)
    fireEvent.click(getLangButton(/français/i));
    const frPanel = screen.getByRole('tabpanel');
    expect(frPanel.textContent).toMatch(/Fiches par fonction \(38\)/i);
    expect(frPanel.textContent).toMatch(/tout d'abord|cependant|par conséquent/i);

    // F09: EN/ES-only sub-tabs are hidden under FR; Connecteurs logiques stays active with zero dead-end guard
    expect(within(frPanel).queryByRole('tab', { name: /vocabulaire par thème/i })).toBeNull();
    expect(within(frPanel).queryByRole('tab', { name: /faux-amis/i })).toBeNull();
    const connectorsTab = within(frPanel).getByRole('tab', { name: /connecteurs logiques/i });
    expect(connectorsTab.getAttribute('aria-selected')).toBe('true');
    expect(frPanel.textContent).not.toMatch(/Disponible en anglais et en espagnol/i);
  });

  it('F16: Conjugation hides on EN, accepts bare & pronoun+verb in FR, renders Tables, HTML memos via RichText, Valeurs des temps, live mastery, and clean ES/EN switches', async () => {
    await renderAteliersView();

    // F09: Conjugation tab is hidden on default EN
    expect(screen.queryByTestId('lang-tab-conjugation')).toBeNull();

    // Switch to Français -> lang-tab-conjugation appears
    fireEvent.click(getLangButton(/français/i));
    fireEvent.click(screen.getByTestId('lang-tab-conjugation'));
    const frPanel = screen.getByRole('tabpanel');

    // Tense select includes present
    const tenseSelect = within(frPanel).getByRole('combobox', { name: /filtrer par temps/i });
    expect(tenseSelect.querySelector('option[value="present"]')).not.toBeNull();
    fireEvent.change(tenseSelect, { target: { value: 'present' } });

    // Verify BOTH bare form (card 1) AND pronoun+verb form (card 2) are accepted in DOM
    const frCards = within(frPanel).getAllByRole('article');
    expect(frCards.length).toBeGreaterThanOrEqual(2);

    const resolvePresentForm = (card: HTMLElement): { bare: string; withPronoun: string } => {
      const prompt = card.querySelector('span')?.textContent ?? '';
      const m = prompt.match(/Conjugue\s+«\s*([^»]+?)\s*».*?:\s*([^\s_]+(?:\s*\/\s*[^\s_]+)*)\s*___/i);
      if (!m) throw new Error(`Unexpected FR prompt: ${prompt}`);
      const verb = m[1]!.trim();
      const rawPronoun = m[2]!.trim().toLowerCase();
      const pIdx =
        rawPronoun.startsWith('j')
          ? 0
          : rawPronoun.startsWith('tu')
            ? 1
            : rawPronoun.startsWith('il/') || rawPronoun === 'il' || rawPronoun === 'elle'
              ? 2
              : rawPronoun.startsWith('nous')
                ? 3
                : rawPronoun.startsWith('vous')
                  ? 4
                  : 5;
      const bare = conjugateFr(verb, 'present', pIdx) ?? '';
      const singlePronoun = rawPronoun.split('/')[0]!.trim();
      const withPronoun = singlePronoun.endsWith("'")
        ? `${singlePronoun}${bare}`
        : `${singlePronoun} ${bare}`;
      return { bare, withPronoun };
    };

    const form1 = resolvePresentForm(frCards[0]!);
    fireEvent.change(within(frCards[0]!).getByRole('textbox'), { target: { value: form1.bare } });
    fireEvent.click(within(frCards[0]!).getByRole('button', { name: /vérifier/i }));
    expect(frCards[0]!.textContent).toContain('✓ Correct !');

    const form2 = resolvePresentForm(frCards[1]!);
    fireEvent.change(within(frCards[1]!).getByRole('textbox'), {
      target: { value: form2.withPronoun },
    });
    fireEvent.click(within(frCards[1]!).getByRole('button', { name: /vérifier/i }));
    expect(frCards[1]!.textContent).toContain('✓ Correct !');

    await waitFor(async () => {
      resetMemoryFallback();
      const reloaded = await loadDatabase();
      expect(Object.keys(reloaded.langStats.conj.fr).length).toBeGreaterThanOrEqual(1);
    });

    // Conjugation tables sub-mode
    fireEvent.click(within(frPanel).getByTestId('conj-tab-tables'));
    expect(within(frPanel).getByTestId('conj-tables-view')).toBeTruthy();

    // Suivi de maîtrise reflects live stats
    fireEvent.click(within(frPanel).getByRole('tab', { name: /suivi de maîtrise/i }));
    expect(frPanel.textContent).toMatch(/Suivi de conjugaison/i);
    expect(frPanel.querySelector('table')).not.toBeNull();

    // Memos render sanitized HTML <table> elements via <RichText> (zero raw "<table" text)
    fireEvent.click(within(frPanel).getByRole('tab', { name: /mémos/i }));
    expect(frPanel.querySelectorAll('table').length).toBeGreaterThan(0);
    expect(frPanel.textContent).not.toContain('<table');

    // Valeurs des temps sub-mode
    fireEvent.click(within(frPanel).getByRole('tab', { name: /valeurs des temps/i }));
    expect(frPanel.textContent).toMatch(/Dans\s+(?:la\s+réplique\s+)?«/i);

    // Switch FR -> ES: resets sub-mode back to drill with zero FR tense bleed
    fireEvent.click(getLangButton(/espagnol/i));
    const esPanel = screen.getByRole('tabpanel');
    expect(esPanel.textContent).not.toMatch(/Présent de l'indicatif|Imparfait|Passé composé/i);
    expect(within(esPanel).getAllByRole('textbox').length).toBeGreaterThanOrEqual(1);

    // F09: Switch ES (conjugation) -> EN hides lang-tab-conjugation and auto-falls back to lang-tab-verbs
    fireEvent.click(getLangButton(/anglais/i));
    expect(screen.queryByTestId('lang-tab-conjugation')).toBeNull();
    expect(screen.getByTestId('lang-tab-verbs').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('tabpanel').textContent).not.toMatch(/Conjugue\s*«/i);
  });

  it('F17: Audio defaults to cumulative 6e–4e, supports 4e uniquement, applies 0.75x speed, honors dual-mode hasVoice/!hasVoice transcript + onVoicesChanged + stopSpeech, exposes Dictée & hides audio tab on FR', async () => {
    const mock = createMockSpeechProvider({ voices: [] });
    setSpeechProvider(mock.provider);
    resetSpeechCache();

    const { unmount } = await renderAteliersView();
    fireEvent.click(screen.getByTestId('lang-tab-audio'));

    const panel = screen.getByRole('tabpanel');
    // Filter specifically to 4e uniquement -> Science Museum (never 6e!)
    fireEvent.click(within(panel).getByRole('button', { name: /4e uniquement/i }));
    expect(panel.textContent).toMatch(/Science Museum/i);
    expect(panel.textContent).not.toMatch(/Meeting a New Classmate/i);

    // !hasVoice -> transcript & IPA immediately visible
    expect(screen.getByTestId('audio-transcript')).toBeTruthy();
    expect(screen.getByTestId('audio-ipa').textContent?.trim().length).toBeGreaterThan(2);

    // Select 0,75x speed and click Play -> speakText receives rate 0.75
    fireEvent.click(within(panel).getByRole('button', { name: /0,75×/i }));
    fireEvent.click(screen.getByTestId('audio-play-btn'));
    expect(mock.spoken.length).toBeGreaterThanOrEqual(1);
    expect(mock.spoken[mock.spoken.length - 1]!.rate).toBeCloseTo(0.75, 2);

    // Emit voices via onVoicesChanged -> hasVoice becomes true -> transcript collapses behind toggle!
    act(() => {
      mock.emitVoices([{ name: 'English UK', lang: 'en-GB', voiceURI: 'en-gb-1', localService: true }]);
    });
    expect(screen.queryByTestId('audio-transcript')).toBeNull();
    const toggleBtn = screen.getByTestId('audio-transcript-toggle');
    fireEvent.click(toggleBtn);
    expect(screen.getByTestId('audio-transcript')).toBeTruthy();

    // Switch to ES -> calls stopSpeech and serves Spanish audio drills
    const cancelCountBefore = mock.cancelSpy.mock.calls.length;
    fireEvent.click(getLangButton(/espagnol/i));
    expect(mock.cancelSpy.mock.calls.length).toBeGreaterThan(cancelCountBefore);
    fireEvent.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: /4e uniquement/i }));
    expect(screen.getByRole('tabpanel').textContent).toMatch(/Recuerdos de Valencia/i);

    // Switch to Dictée audio
    fireEvent.click(within(screen.getByRole('tabpanel')).getByRole('tab', { name: /dictée audio/i }));
    expect(within(screen.getByRole('tabpanel')).getAllByTestId('audio-play-btn').length).toBeGreaterThan(0);

    // F09: Switch to FR hides lang-tab-audio and auto-falls back to lang-tab-grammar with zero dead-end guard
    fireEvent.click(getLangButton(/français/i));
    expect(screen.queryByTestId('lang-tab-audio')).toBeNull();
    expect(screen.getByTestId('lang-tab-grammar').getAttribute('aria-pressed')).toBe('true');
    const frFallbackText = screen.getByRole('tabpanel').textContent ?? '';
    expect(frFallbackText).not.toMatch(/Disponible en anglais et en espagnol/i);
    expect(frFallbackText).not.toMatch(/Science Museum|Recuerdos de Valencia/i);

    // Unmount calls stopSpeech
    const cancelsBeforeUnmount = mock.cancelSpy.mock.calls.length;
    unmount();
    expect(mock.cancelSpy.mock.calls.length).toBeGreaterThan(cancelsBeforeUnmount);
  });

  it('F18: Writing exposes multi-prompt La Fontaine source, comprehensionQs, BVA word count 0/40/175/260, connectors, no-/20 rubric, toggleable model & reset', async () => {
    await renderAteliersView();
    fireEvent.click(getLangButton(/français/i));
    fireEvent.click(screen.getByTestId('lang-tab-writing'));

    const panel = screen.getByRole('tabpanel');
    // Default FR 4e prompt: La Fontaine Le Loup et l'Agneau
    expect(panel.textContent).toMatch(/La raison du plus fort/i);
    expect(panel.textContent).toMatch(/Compréhension du texte/i);

    // Multi-prompt selector has >= 8 FR 4e prompts now!
    const promptSelect = within(panel).getByRole('combobox', { name: /choisir un sujet/i });
    expect(promptSelect.querySelectorAll('option').length).toBeGreaterThanOrEqual(8);

    // BVA word count transitions: 0 -> 40 -> 175 -> 260
    const textarea = within(panel).getByRole('textbox', { name: /zone de rédaction/i });
    const badge = screen.getByTestId('writing-word-count');
    expect(badge.textContent).toMatch(/^0 mot/i);

    const makeWords = (n: number) => Array.from({ length: n }, (_, i) => `mot${i + 1}`).join(' ');

    fireEvent.change(textarea, { target: { value: makeWords(40) } });
    expect(badge.textContent).toMatch(/Trop court/i);
    expect(badge.textContent).toContain('40');

    fireEvent.change(textarea, { target: { value: makeWords(175) } });
    expect(badge.textContent).toMatch(/Objectif atteint/i);
    expect(badge.textContent).toContain('175');

    fireEvent.change(textarea, { target: { value: makeWords(260) } });
    expect(badge.textContent).toMatch(/Trop long/i);
    expect(badge.textContent).toContain('260');

    // Clicking a suggested connector chip appends to textarea
    fireEvent.change(textarea, { target: { value: '' } });
    const connectorBtn = within(panel).getAllByRole('button', { name: /^\+\s+/ })[0]!;
    fireEvent.click(connectorBtn);
    expect((textarea as HTMLTextAreaElement).value.trim().length).toBeGreaterThan(0);

    // Interactive rubric updates total points with ZERO literal "/20" anywhere in the view!
    const twoPtBtns = within(panel).getAllByRole('button', { name: /^2 pts$/i });
    fireEvent.click(twoPtBtns[0]!);
    expect(panel.textContent).toContain('Total : 2 pts sur 20');
    expect(screen.getByTestId('langues-view').textContent).not.toMatch(/\/\s*20/);

    // Model is hidden by default, revealed with analysis & errors on toggle
    expect(panel.textContent).not.toContain('Erreurs à éviter');
    fireEvent.click(within(panel).getByRole('button', { name: /voir le corrigé modèle/i }));
    expect(panel.textContent).toContain('Analyse du modèle');
    expect(panel.textContent).toContain('Erreurs à éviter');

    // Switching language resets textarea & model toggle
    fireEvent.click(getLangButton(/anglais/i));
    const enTextarea = within(screen.getByRole('tabpanel')).getByRole('textbox', {
      name: /zone de rédaction/i,
    }) as HTMLTextAreaElement;
    expect(enTextarea.value).toBe('');
    expect(screen.getByRole('tabpanel').textContent).not.toContain('Erreurs à éviter');
  });

  it('Empty/whitespace submission safety across text-input drills never mutates IDB or emits NaN/undefined', async () => {
    await renderAteliersView();

    // Verbs empty & whitespace
    fireEvent.click(screen.getByTestId('lang-tab-verbs'));
    const verbCard = within(screen.getByRole('tabpanel')).getAllByRole('article')[0]!;
    const verbInputs = within(verbCard).getAllByRole('textbox');
    fireEvent.change(verbInputs[0]!, { target: { value: '   ' } });
    fireEvent.change(verbInputs[1]!, { target: { value: '   ' } });
    fireEvent.click(within(verbCard).getByRole('button', { name: /vérifier/i }));
    expect(verbCard.textContent).toContain('Écris une réponse avant de vérifier.');

    // Vocab empty & whitespace (switch to step 2 practice)
    fireEvent.click(screen.getByTestId('lang-tab-vocab'));
    fireEvent.click(within(screen.getByRole('tabpanel')).getByTestId('vocab-step-practice'));
    const vocabCard = within(screen.getByRole('tabpanel')).getAllByRole('article')[0]!;
    const vocabInput = within(vocabCard).getByRole('textbox');
    fireEvent.change(vocabInput, { target: { value: '   ' } });
    fireEvent.click(within(vocabCard).getByRole('button', { name: /vérifier/i }));
    expect(vocabCard.textContent).toContain('Écris une réponse avant de vérifier.');

    // Conjugation (FR) empty & whitespace
    fireEvent.click(getLangButton(/français/i));
    fireEvent.click(screen.getByTestId('lang-tab-conjugation'));
    const conjCard = within(screen.getByRole('tabpanel')).getAllByRole('article')[0]!;
    const conjInput = within(conjCard).getByRole('textbox');
    fireEvent.change(conjInput, { target: { value: '   ' } });
    fireEvent.click(within(conjCard).getByRole('button', { name: /vérifier/i }));
    expect(conjCard.textContent).toContain('Écris une réponse avant de vérifier.');

    // Verify ZERO mutations recorded in IDB and zero NaN/Infinity/undefined rendered
    const viewText = screen.getByTestId('langues-view').textContent ?? '';
    expect(viewText).not.toMatch(/\bNaN\b|\bInfinity\b|\bundefined\b/);
    resetMemoryFallback();
    const reloaded = await loadDatabase();
    expect(Object.keys(reloaded.langSRS.enIrr)).toHaveLength(0);
    expect(Object.keys(reloaded.langSRS.vocab.en)).toHaveLength(0);
    expect(Object.keys(reloaded.langStats.conj.fr)).toHaveLength(0);
  });

  it('F09: Strictly filters visible tabs per active language, auto-falls back on invalid transitions, preserves valid tabs, and filters FR Vocab sub-tabs', async () => {
    await renderAteliersView();
    const view = screen.getByTestId('langues-view');
    const getVisibleTabTestIds = () =>
      Array.from(view.querySelectorAll('[data-testid^="lang-tab-"]')).map((el) =>
        el.getAttribute('data-testid'),
      );

    const expectActiveTab = (activeTestId: string) => {
      const tabButtons = Array.from(view.querySelectorAll('[data-testid^="lang-tab-"]'));
      expect(tabButtons.some((el) => el.getAttribute('data-testid') === activeTestId)).toBe(true);
      for (const el of tabButtons) {
        const isActive = el.getAttribute('data-testid') === activeTestId;
        expect(el.getAttribute('aria-pressed')).toBe(isActive ? 'true' : 'false');
        expect(el.getAttribute('aria-selected')).toBe(isActive ? 'true' : 'false');
      }
    };

    // 1. Exact visible tab list per language + aria-pressed / aria-selected contract (default tab: vocab)
    expect(getVisibleTabTestIds()).toEqual([
      'lang-tab-verbs',
      'lang-tab-grammar',
      'lang-tab-vocab',
      'lang-tab-audio',
      'lang-tab-writing',
    ]);
    expectActiveTab('lang-tab-vocab');

    fireEvent.click(getLangButton(/espagnol/i));
    expect(getVisibleTabTestIds()).toEqual([
      'lang-tab-grammar',
      'lang-tab-conjugation',
      'lang-tab-vocab',
      'lang-tab-audio',
      'lang-tab-writing',
    ]);
    expectActiveTab('lang-tab-vocab');

    fireEvent.click(getLangButton(/français/i));
    expect(getVisibleTabTestIds()).toEqual([
      'lang-tab-grammar',
      'lang-tab-conjugation',
      'lang-tab-vocab',
      'lang-tab-writing',
    ]);
    expectActiveTab('lang-tab-vocab');

    // 2. All 6 invalid cross-language transitions auto-fallback with zero dead-end guard text
    const DEAD_END_REGEX =
      /spécifique à l'anglais|Disponible en anglais et en espagnol|Passer en Français/i;

    // en/verbs -> es => grammar
    fireEvent.click(getLangButton(/anglais/i));
    fireEvent.click(screen.getByTestId('lang-tab-verbs'));
    expectActiveTab('lang-tab-verbs');
    fireEvent.click(getLangButton(/espagnol/i));
    expect(screen.queryByTestId('lang-tab-verbs')).toBeNull();
    expectActiveTab('lang-tab-grammar');
    expect(screen.getByRole('tabpanel').textContent).not.toMatch(DEAD_END_REGEX);

    // en/verbs -> fr => grammar
    fireEvent.click(getLangButton(/anglais/i));
    fireEvent.click(screen.getByTestId('lang-tab-verbs'));
    fireEvent.click(getLangButton(/français/i));
    expect(screen.queryByTestId('lang-tab-verbs')).toBeNull();
    expectActiveTab('lang-tab-grammar');
    expect(screen.getByRole('tabpanel').textContent).not.toMatch(DEAD_END_REGEX);

    // es/conjugation -> en => verbs
    fireEvent.click(getLangButton(/espagnol/i));
    fireEvent.click(screen.getByTestId('lang-tab-conjugation'));
    fireEvent.click(getLangButton(/anglais/i));
    expect(screen.queryByTestId('lang-tab-conjugation')).toBeNull();
    expectActiveTab('lang-tab-verbs');
    expect(screen.getByRole('tabpanel').textContent).not.toMatch(DEAD_END_REGEX);

    // fr/conjugation -> en => verbs
    fireEvent.click(getLangButton(/français/i));
    fireEvent.click(screen.getByTestId('lang-tab-conjugation'));
    fireEvent.click(getLangButton(/anglais/i));
    expect(screen.queryByTestId('lang-tab-conjugation')).toBeNull();
    expectActiveTab('lang-tab-verbs');
    expect(screen.getByRole('tabpanel').textContent).not.toMatch(DEAD_END_REGEX);

    // en/audio -> fr => grammar
    fireEvent.click(screen.getByTestId('lang-tab-audio'));
    fireEvent.click(getLangButton(/français/i));
    expect(screen.queryByTestId('lang-tab-audio')).toBeNull();
    expectActiveTab('lang-tab-grammar');
    expect(screen.getByRole('tabpanel').textContent).not.toMatch(DEAD_END_REGEX);

    // es/audio -> fr => grammar
    fireEvent.click(getLangButton(/espagnol/i));
    fireEvent.click(screen.getByTestId('lang-tab-audio'));
    fireEvent.click(getLangButton(/français/i));
    expect(screen.queryByTestId('lang-tab-audio')).toBeNull();
    expectActiveTab('lang-tab-grammar');
    expect(screen.getByRole('tabpanel').textContent).not.toMatch(DEAD_END_REGEX);

    // 3. Valid cross-language transitions preserve the active tab
    for (const sharedTab of ['lang-tab-grammar', 'lang-tab-vocab', 'lang-tab-writing'] as const) {
      fireEvent.click(getLangButton(/anglais/i));
      fireEvent.click(screen.getByTestId(sharedTab));
      expectActiveTab(sharedTab);
      fireEvent.click(getLangButton(/espagnol/i));
      expectActiveTab(sharedTab);
      fireEvent.click(getLangButton(/français/i));
      expectActiveTab(sharedTab);
      fireEvent.click(getLangButton(/anglais/i));
      expectActiveTab(sharedTab);
    }

    // conjugation preserved across es <-> fr
    fireEvent.click(getLangButton(/espagnol/i));
    fireEvent.click(screen.getByTestId('lang-tab-conjugation'));
    expectActiveTab('lang-tab-conjugation');
    fireEvent.click(getLangButton(/français/i));
    expectActiveTab('lang-tab-conjugation');
    fireEvent.click(getLangButton(/espagnol/i));
    expectActiveTab('lang-tab-conjugation');

    // audio preserved across en <-> es
    fireEvent.click(getLangButton(/anglais/i));
    fireEvent.click(screen.getByTestId('lang-tab-audio'));
    expectActiveTab('lang-tab-audio');
    fireEvent.click(getLangButton(/espagnol/i));
    expectActiveTab('lang-tab-audio');
    fireEvent.click(getLangButton(/anglais/i));
    expectActiveTab('lang-tab-audio');
  }, 15_000);

  it('F09: Batched same-tick tab + language switch never leaves stale raw tab state (both batch orders)', async () => {
    await renderAteliersView();

    const expectTabActive = (activeId: string, inactiveId?: string) => {
      expect(screen.getByTestId(activeId).getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByTestId(activeId).getAttribute('aria-selected')).toBe('true');
      if (inactiveId) {
        expect(screen.getByTestId(inactiveId).getAttribute('aria-pressed')).toBe('false');
        expect(screen.getByTestId(inactiveId).getAttribute('aria-selected')).toBe('false');
      }
    };

    // 1. tab -> lang order: fr:grammar -> same-tick (conjugation, en) -> es lands on grammar
    fireEvent.click(getLangButton(/français/i));
    fireEvent.click(screen.getByTestId('lang-tab-grammar'));
    expectTabActive('lang-tab-grammar');

    const conjBtn = screen.getByTestId('lang-tab-conjugation');
    const enBtn = getLangButton(/anglais/i);
    act(() => {
      conjBtn.click();
      enBtn.click();
    });

    expect(screen.queryByTestId('lang-tab-conjugation')).toBeNull();
    expectTabActive('lang-tab-verbs');

    fireEvent.click(getLangButton(/espagnol/i));
    expectTabActive('lang-tab-grammar', 'lang-tab-conjugation');

    // 2. Reverse lang -> tab order (pair 1): fr:grammar -> same-tick (en, frConj) -> es lands on grammar (NOT conjugation)
    fireEvent.click(getLangButton(/français/i));
    fireEvent.click(screen.getByTestId('lang-tab-grammar'));
    expectTabActive('lang-tab-grammar');

    const enBtn1 = getLangButton(/anglais/i);
    const frConjBtn = screen.getByTestId('lang-tab-conjugation');
    act(() => {
      enBtn1.click();
      frConjBtn.click();
    });
    expect(screen.queryByTestId('lang-tab-conjugation')).toBeNull();
    expectTabActive('lang-tab-grammar');

    fireEvent.click(getLangButton(/espagnol/i));
    expectTabActive('lang-tab-grammar', 'lang-tab-conjugation');

    // 3. Reverse lang -> tab order (pair 2): en:grammar -> same-tick (fr, enVerbs) -> en lands on grammar (NOT verbs)
    fireEvent.click(getLangButton(/anglais/i));
    fireEvent.click(screen.getByTestId('lang-tab-grammar'));
    expectTabActive('lang-tab-grammar');

    const frBtn2 = getLangButton(/français/i);
    const enVerbsBtn = screen.getByTestId('lang-tab-verbs');
    act(() => {
      frBtn2.click();
      enVerbsBtn.click();
    });
    expect(screen.queryByTestId('lang-tab-verbs')).toBeNull();
    expectTabActive('lang-tab-grammar');

    fireEvent.click(getLangButton(/anglais/i));
    expectTabActive('lang-tab-grammar', 'lang-tab-verbs');

    // 4. Reverse lang -> tab order (pair 3): es:grammar -> same-tick (fr, esAudio) -> es lands on grammar (NOT audio)
    fireEvent.click(getLangButton(/espagnol/i));
    fireEvent.click(screen.getByTestId('lang-tab-grammar'));
    expectTabActive('lang-tab-grammar');

    const frBtn3 = getLangButton(/français/i);
    const esAudioBtn = screen.getByTestId('lang-tab-audio');
    act(() => {
      frBtn3.click();
      esAudioBtn.click();
    });
    expect(screen.queryByTestId('lang-tab-audio')).toBeNull();
    expectTabActive('lang-tab-grammar');

    fireEvent.click(getLangButton(/espagnol/i));
    expectTabActive('lang-tab-grammar', 'lang-tab-audio');
  });

  it('F09: VocabAtelierTab hides FR dead-end sub-tabs (Vocab/Custom/Faux-amis) and auto-switches to Connecteurs logiques', async () => {
    await renderAteliersView();
    const DEAD_END_REGEX =
      /spécifique à l'anglais|Disponible en anglais et en espagnol|Passer en Français/i;

    fireEvent.click(screen.getByTestId('lang-tab-vocab'));
    const enVocabPanel = screen.getByRole('tabpanel');
    expect(
      within(enVocabPanel).getByTestId('vocab-subtab-themes').getAttribute('aria-selected'),
    ).toBe('true');

    // en (vocab) -> fr => Vocab/Custom/Faux-amis hidden, Connecteurs active
    fireEvent.click(getLangButton(/français/i));
    let frVocabPanel = screen.getByRole('tabpanel');
    expect(within(frVocabPanel).queryByTestId('vocab-subtab-themes')).toBeNull();
    expect(within(frVocabPanel).queryByTestId('vocab-subtab-custom')).toBeNull();
    expect(within(frVocabPanel).queryByTestId('vocab-subtab-false-friends')).toBeNull();
    expect(
      within(frVocabPanel).getByRole('tab', { name: /connecteurs logiques/i }).getAttribute('aria-selected'),
    ).toBe('true');
    expect(frVocabPanel.textContent).not.toMatch(DEAD_END_REGEX);

    // es (false_friends) -> fr => auto-switches to Connecteurs, zero dead-end guard
    fireEvent.click(getLangButton(/espagnol/i));
    const esVocabPanel = screen.getByRole('tabpanel');
    fireEvent.click(within(esVocabPanel).getByTestId('vocab-subtab-false-friends'));
    expect(
      within(esVocabPanel).getByTestId('vocab-subtab-false-friends').getAttribute('aria-selected'),
    ).toBe('true');
    fireEvent.click(getLangButton(/français/i));
    frVocabPanel = screen.getByRole('tabpanel');
    expect(within(frVocabPanel).queryByTestId('vocab-subtab-themes')).toBeNull();
    expect(within(frVocabPanel).queryByTestId('vocab-subtab-false-friends')).toBeNull();
    expect(
      within(frVocabPanel).getByRole('tab', { name: /connecteurs logiques/i }).getAttribute('aria-selected'),
    ).toBe('true');
    expect(frVocabPanel.textContent).not.toMatch(DEAD_END_REGEX);

    // fr (connectors) -> en => Vocab/Faux-amis reappear and Vocab is active
    fireEvent.click(getLangButton(/anglais/i));
    const enVocabAgain = screen.getByRole('tabpanel');
    expect(
      within(enVocabAgain).getByTestId('vocab-subtab-themes').getAttribute('aria-selected'),
    ).toBe('true');
    expect(within(enVocabAgain).getByTestId('vocab-subtab-false-friends')).toBeTruthy();
  });
});
