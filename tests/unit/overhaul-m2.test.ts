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
  const btns = within(view).getAllByRole('button', { name });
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

    expect(getAudioComprehensionDrills('en')).toHaveLength(6);
    expect(getAudioComprehensionDrills('es')).toHaveLength(6);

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
    expect(getWritingPrompts('fr')).toHaveLength(5);
    expect(getWritingPrompts('en')).toHaveLength(4);
    expect(getWritingPrompts('es')).toHaveLength(3);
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

  it('F13: Irregular verbs drill avoids F1 slice, persists to IDB without mid-series reshuffle, exposes 115-verb table, and guards ES/FR', async () => {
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

    // Guard on ES and FR (0 drill text inputs)
    fireEvent.click(getLangButton(/espagnol/i));
    expect(within(screen.getByRole('tabpanel')).queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.getByRole('tabpanel').textContent).toMatch(/spécifique à l'anglais/i);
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

  it('F15: Vocab renders non-empty cards with independent single-card reveal, persists SRS, exposes Faux-amis & FR Connecteurs', async () => {
    await renderAteliersView();
    fireEvent.click(screen.getByTestId('lang-tab-vocab'));

    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).not.toContain('undefined');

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

    // Faux-amis sub-mode
    fireEvent.click(within(panel).getByRole('tab', { name: /faux-amis/i }));
    expect(panel.textContent).toMatch(/faux-ami|signifie réellement/i);

    // Switch to FR -> defaults directly to Connecteurs logiques (38 FR connectors, no EN fallback)
    fireEvent.click(getLangButton(/français/i));
    const frPanel = screen.getByRole('tabpanel');
    expect(frPanel.textContent).toMatch(/Fiches par fonction \(38\)/i);
    expect(frPanel.textContent).toMatch(/tout d'abord|cependant|par conséquent/i);

    // Clicking SRS tab under FR shows guard
    fireEvent.click(within(frPanel).getByRole('tab', { name: /vocabulaire srs/i }));
    expect(frPanel.textContent).toMatch(/Disponible en anglais et en espagnol/i);
  });

  it('F16: Conjugation guards EN, accepts bare & pronoun+verb in FR, renders HTML memos via RichText, Valeurs des temps, live heatmap, and clean ES switch', async () => {
    await renderAteliersView();
    fireEvent.click(screen.getByTestId('lang-tab-conjugation'));

    // EN guard: 0 drill text inputs, no "Conjugue «"
    const enPanel = screen.getByRole('tabpanel');
    expect(within(enPanel).queryAllByRole('textbox')).toHaveLength(0);
    expect(enPanel.textContent).not.toMatch(/Conjugue\s*«/i);

    // Click "Passer en Français" from guard panel
    fireEvent.click(within(enPanel).getByRole('button', { name: /passer en.*français/i }));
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
      const m = prompt.match(/Conjugue\s+«\s*([^»]+?)\s*».*?:\s*([^\s_]+(?:\s*\/\s*[^\s_]+)*)\s+___/i);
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

    // Heatmap reflects live stats
    fireEvent.click(within(frPanel).getByRole('tab', { name: /carte de maîtrise/i }));
    expect(frPanel.textContent).toMatch(/Carte de maîtrise \(Heatmap\)/i);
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
  });

  it('F17: Audio defaults to 4e, applies 0.75x speed, honors dual-mode hasVoice/!hasVoice transcript + onVoicesChanged + stopSpeech, exposes Dictée & guards FR', async () => {
    const mock = createMockSpeechProvider({ voices: [] });
    setSpeechProvider(mock.provider);
    resetSpeechCache();

    const { unmount } = await renderAteliersView();

    // Default tab is audio, default lang is en, default level is 4e -> Science Museum (never 6e!)
    const panel = screen.getByRole('tabpanel');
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

    // Switch to ES -> defaults to 4e Recuerdos de Valencia & calls stopSpeech
    const cancelCountBefore = mock.cancelSpy.mock.calls.length;
    fireEvent.click(getLangButton(/espagnol/i));
    expect(mock.cancelSpy.mock.calls.length).toBeGreaterThan(cancelCountBefore);
    expect(screen.getByRole('tabpanel').textContent).toMatch(/Recuerdos de Valencia/i);

    // Switch to Dictée audio
    fireEvent.click(within(screen.getByRole('tabpanel')).getByRole('tab', { name: /dictée audio/i }));
    expect(within(screen.getByRole('tabpanel')).getAllByTestId('audio-play-btn').length).toBeGreaterThan(0);

    // Switch to FR -> explicit guard (no silent EN fallback)
    fireEvent.click(getLangButton(/français/i));
    expect(screen.getByRole('tabpanel').textContent).toMatch(/Disponible en anglais et en espagnol/i);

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

    // Multi-prompt selector has >= 2 prompts
    const promptSelect = within(panel).getByRole('combobox', { name: /choisir un sujet/i });
    expect(promptSelect.querySelectorAll('option').length).toBeGreaterThanOrEqual(4);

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

    // Vocab empty & whitespace
    fireEvent.click(screen.getByTestId('lang-tab-vocab'));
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
});
