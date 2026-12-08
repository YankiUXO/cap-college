import { describe, expect, it } from 'vitest';
import { createRng, hashStr } from '../../src/core/rng';
import { renderSvgAst } from '../../src/engines/svg-builders';
import { getAllSubjectPacks } from '../../src/data/registry';
import {
  ensureGeneratorsRegistered,
  generateCanonicalQuestion,
  listGenerators,
  conjugateFr,
  conjugateEs,
} from '../../src/engines/generators';
import {
  buildAudioDictationDrill,
  buildConjugationDrill,
  buildConnectorsDrill,
  buildGrammarDrill,
  buildIrregularDrill,
  buildValeursDesTempsDrill,
  countWords,
  evaluateWordCountStatus,
  getAudioComprehensionDrills,
  getConnectors,
  getFalseFriendsDrill,
  getGrammarRules,
  getVocabDrill,
  getWritingPrompts,
} from '../../src/engines/language-ateliers.js';

describe('M1c/d — 69 Procedural Generators, Conjugators & 6 Language Ateliers', () => {
  it('registers all 69 built-in + language generators', () => {
    const keys = ensureGeneratorsRegistered();
    expect(keys.length).toBeGreaterThanOrEqual(69);
    expect(listGenerators()).toContain('pyth_hyp');
    expect(listGenerators()).toContain('tech_bin');
    expect(listGenerators()).toContain('frconj');
    expect(listGenerators()).toContain('esconj');
    expect(listGenerators()).toContain('enirr');
  });

  it('generates valid zero-eval questions for every generator spec referenced across all 65 4e chapters', () => {
    const packs = getAllSubjectPacks('4e');
    const rng = createRng(hashStr('m1cd-seed-4e'));
    let generated = 0;
    let astFigCount = 0;

    for (const pack of packs) {
      for (const ch of pack.chapters) {
        for (const spec of ch.gen) {
          const q = generateCanonicalQuestion(spec, ch, 2, rng);
          expect(q, `Generator "${spec}" failed on chapter ${ch.id}`).not.toBeNull();
          if (q) {
            expect(q.prompt.length).toBeGreaterThan(0);
            expect(q.subjectId).toBe(ch.subjectId);
            expect(q.chapterId).toBe(ch.id);
            if (q.fig) {
              astFigCount += 1;
              const svg = renderSvgAst(q.fig);
              expect(svg).toContain('<svg');
            }
            generated += 1;
          }
        }
      }
    }

    expect(generated).toBeGreaterThanOrEqual(100);
    expect(astFigCount).toBeGreaterThan(0);
  });

  it('conjugates French and Spanish verbs accurately', () => {
    expect(conjugateFr('aller', 'present', 0)).toBe('vais');
    expect(conjugateFr('finir', 'imparfait', 3)).toBe('finissions');
    expect(conjugateEs('hablar', 'presente', 0)).toBe('hablo');
    expect(conjugateEs('ser', 'presente', 2)).toBe('es');
  });

  it('builds drills across all 6 language workshops', () => {
    expect(buildIrregularDrill({ count: 5 })).toHaveLength(5);
    const enGrammar = buildGrammarDrill('en', 'all', 5);
    expect(enGrammar).toHaveLength(5);
    expect(enGrammar.every((item) => item.lang === 'en')).toBe(true);
    expect(buildConjugationDrill('fr', { count: 5 }).length).toBeGreaterThan(0);
    expect(buildValeursDesTempsDrill({ count: 5, level: '4e' })).toHaveLength(5);
    expect(getVocabDrill('en', { count: 5 }).length).toBeGreaterThan(0);
    expect(getFalseFriendsDrill('en', 5).length).toBeGreaterThan(0);
    expect(getConnectors('fr')).toHaveLength(38);
    expect(buildConnectorsDrill('fr', 5).length).toBeGreaterThan(0);
    expect(getGrammarRules('en', '4e')).toHaveLength(5);
    expect(getAudioComprehensionDrills('en').length).toBeGreaterThan(0);
    const enDict4e = buildAudioDictationDrill('en', { count: 5, level: '4e' });
    expect(enDict4e.length).toBeGreaterThan(0);
    expect(enDict4e.every((item) => item.level === '4e')).toBe(true);
    expect(getWritingPrompts('fr').length).toBeGreaterThan(0);
    expect(evaluateWordCountStatus(countWords("C'est un paragraphe de test."), 3, 10).status).toBe('ok');
  });
});
