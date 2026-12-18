import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { SubjectId } from '../../src/core/types';
import { getGradePack } from '../../src/data/registry';
import {
  resolveCalculatorPolicy,
  resolveDstQuestionSectionRules,
} from '../../src/engines/calculator-policy';
import { renderSvgAst } from '../../src/engines/svg-builders';
import { CalculatorBadgeBar } from '../../src/ui/widgets/CalculatorBadgeBar';

describe('V6 Deep Polish — Calculator Calibration, Stacked SVGs & Pedagogy', () => {
  afterEach(() => {
    cleanup();
  });

  describe('Calculator gating & DST calibration', () => {
    it('hides calculator badge across 100% of SVT, Français, HG, Anglais & Espagnol questions', () => {
      const pack = getGradePack('4e');
      const nonStemIds: SubjectId[] = ['svt', 'fr', 'hg', 'en', 'es'];

      for (const sid of nonStemIds) {
        const subj = pack.subjects[sid];
        for (const ch of subj.chapters) {
          for (const q of ch.questions ?? []) {
            const res = resolveCalculatorPolicy({
              ...q,
              subjectId: sid,
              chapterId: ch.id,
            });
            expect(res.mode, `${sid} chapter Q ${ch.id}#${q.id}`).toBe('hidden');
          }
          for (const dst of ch.dsts ?? []) {
            const rules = resolveDstQuestionSectionRules(dst);
            dst.questions.forEach((q, idx) => {
              const res = resolveCalculatorPolicy({
                ...q,
                subjectId: sid,
                chapterId: ch.id,
                activeSectionRule: rules[idx] ?? null,
              });
              expect(res.mode, `${sid} DST ${dst.id}#${idx + 1}`).toBe('hidden');
            });
          }
        }
      }
    });

    it('blocks false positives on conceptual STEM questions across Physics, Tech & Maths', () => {
      const pack = getGradePack('4e');
      const findDstQ = (sid: SubjectId, dstId: string, num1Based: number) => {
        for (const ch of pack.subjects[sid].chapters) {
          const dst = ch.dsts?.find((d) => d.id === dstId);
          if (dst) {
            const rules = resolveDstQuestionSectionRules(dst);
            const q = dst.questions[num1Based - 1]!;
            return { ch, dst, q, rule: rules[num1Based - 1] ?? null };
          }
        }
        throw new Error(`Missing ${dstId}#${num1Based}`);
      };

      const conceptualCases: Array<[SubjectId, string, number]> = [
        ['phys', 'p_int:dst0', 3],
        ['phys', 'p_int:dst0', 12],
        ['phys', 'p_int:dst2', 29],
        ['phys', 'p_int:dst4', 1],
        ['phys', 'p_tens:dst1', 6],
        ['maths', 'm_stat:dst0', 5],
        ['maths', 'm4_transfo:dst0', 1],
        ['maths', 'm4_annales_ie:dst13', 6],
        ['maths', 'm4_annales_ie:dst13', 9],
        ['maths', 'm4_annales_ie:dst14', 9],
      ];

      for (const [sid, dstId, qNum] of conceptualCases) {
        const { ch, q, rule } = findDstQ(sid, dstId, qNum);
        const policy = resolveCalculatorPolicy({
          ...q,
          subjectId: sid,
          chapterId: ch.id,
          activeSectionRule: rule,
        });
        expect(policy.mode, `${dstId}#${qNum}`).toBe('hidden');
      }
    });

    it('calibrates allowed vs forbidden accurately on cosinus, density, Pythagoras & DST sections', () => {
      const pack = getGradePack('4e');
      const mAnn = pack.subjects.maths.chapters.find((c) => c.id === 'm4_annales_ie')!;
      const dst13 = mAnn.dsts.find((d) => d.id === 'm4_annales_ie:dst13')!;
      const rules13 = resolveDstQuestionSectionRules(dst13);

      expect(
        resolveCalculatorPolicy({
          ...dst13.questions[0]!,
          subjectId: 'maths',
          chapterId: 'm4_annales_ie',
          activeSectionRule: rules13[0] ?? null,
        }).mode,
      ).toBe('allowed');

      // cos(60°) = 0.5 -> mental math
      for (const idx of [6, 7]) {
        const q = dst13.questions[idx]!;
        expect(
          resolveCalculatorPolicy({
            ...q,
            subjectId: 'maths',
            chapterId: 'm4_annales_ie',
            activeSectionRule: rules13[idx] ?? null,
          }).mode,
        ).toBe('forbidden');
      }

      // Density calculation mentioning "pièce" must NEVER label as "Calcul avec π"
      const pMvt = pack.subjects.phys.chapters.find((c) => c.id === 'p4_mvt')!;
      const pDst2 = pMvt.dsts.find((d) => d.id === 'p4_mvt:dst2')!;
      const densityRes = resolveCalculatorPolicy({
        ...pDst2.questions[4]!,
        subjectId: 'phys',
        chapterId: 'p4_mvt',
      });
      expect(densityRes.mode).toBe('allowed');
      expect(densityRes.reason).not.toContain('π');

      // Pythagoras √31,5 encadrement -> forbidden (mental math)
      const mPyth = pack.subjects.maths.chapters.find((c) => c.id === 'm_pyth')!;
      const sqrtEncQ = mPyth.questions.find((q) => q.prompt.includes('31,5'))!;
      expect(
        resolveCalculatorPolicy({
          ...sqrtEncQ,
          subjectId: 'maths',
          chapterId: 'm_pyth',
        }).mode,
      ).toBe('forbidden');

      // DST section directive parser overrides generic rules ("sans calculatrice" vs "avec calculatrice")
      const sectionRules = resolveDstQuestionSectionRules({
        title: 'Contrôle mixte',
        desc: '',
        questions: [
          { section: 'Partie 1 — Sans calculatrice' },
          {},
          { section: 'Partie 2 — Calculatrice autorisée' },
          {},
        ],
      });
      expect(sectionRules).toEqual(['forbidden', 'forbidden', 'allowed', 'allowed']);
    });

    it('renders nothing in CalculatorBadgeBar when question policy mode is hidden', () => {
      const { container } = render(
        React.createElement(CalculatorBadgeBar, {
          question: {
            subjectId: 'fr',
            type: 'qcm',
            prompt: 'Quelle est la classe grammaticale du mot ?',
            opts: ['Adverbe', 'Nom', 'Verbe'],
            answer: 'Nom',
          },
          questionKey: 'v6-hidden-q',
        }),
      );
      expect(container.firstChild).toBeNull();
    });
  });

  describe('SVG readability & vertical stacking', () => {
    it('removes inline max-width restrictions from wrapV9 and wraps 5-step CHAIN onto 2 rows', () => {
      const html = renderSvgAst(
        {
          $fig: 'CHAIN',
          args: [['Étape 1', 'Étape 2', 'Étape 3', 'Étape 4', 'Étape 5']],
        },
        { idPrefix: 'v6-chain' },
      );
      expect(html).not.toMatch(/style="[^"]*max-width:\s*\d+px/);
      const vb = /viewBox="0 0 (\d+) (\d+)"/.exec(html);
      expect(vb).toBeTruthy();
      const width = Number(vb![1]);
      const height = Number(vb![2]);
      expect(width).toBeLessThanOrEqual(700);
      expect(height).toBeGreaterThanOrEqual(130);
    });

    it('stacks GEOLOGIE volcan, GENETIQUE mitose_meiose, and SYNTAX_LANG es_ser_estar vertically with >=12px fonts', () => {
      const cases = [
        renderSvgAst({ $fig: 'GEOLOGIE', args: [{ mode: 'volcan' }] }, { idPrefix: 'v6-volc' }),
        renderSvgAst(
          { $fig: 'GENETIQUE', args: [{ mode: 'mitose_meiose' }] },
          { idPrefix: 'v6-gen' },
        ),
        renderSvgAst(
          { $fig: 'SYNTAX_LANG', args: [{ mode: 'es_ser_estar' }] },
          { idPrefix: 'v6-es' },
        ),
      ];
      for (const markup of cases) {
        expect(markup).not.toMatch(/style="[^"]*max-width:\s*\d+px/);
        const vb = /viewBox="0 0 (\d+) (\d+)"/.exec(markup);
        expect(vb).toBeTruthy();
        expect(Number(vb![1])).toBeLessThanOrEqual(480);
        expect(Number(vb![2])).toBeGreaterThanOrEqual(280);
        const fontSizes = [...markup.matchAll(/font-size=["'](\d+(?:\.\d+)?)["']/g)].map((m) =>
          Number(m[1]),
        );
        expect(fontSizes.length).toBeGreaterThan(0);
        expect(Math.min(...fontSizes)).toBeGreaterThanOrEqual(12);
      }
    });

    it('splits m4_espace.lesson[3] cone + patron into 2 stacked <svg> blocks instead of 520x240', () => {
      const pack = getGradePack('4e');
      const mEsp = pack.subjects.maths.chapters.find((c) => c.id === 'm4_espace')!;
      const html = mEsp.lesson[3]!.html;
      const svgs = html.match(/<svg\b[^>]*>/g) ?? [];
      expect(svgs.length).toBe(2);
      expect(html).not.toContain('viewBox="0 0 520 240"');
    });
  });

  describe('Pedagogical overhaul & editorial cleanliness', () => {
    it('eliminates broken contractions (l’contrôle) and accidental doubled words across 4e packs', () => {
      const pack = getGradePack('4e');
      for (const subj of Object.values(pack.subjects)) {
        const raw = JSON.stringify(subj);
        expect(raw).not.toMatch(/l['’]contr[oô]le/i);
      }
      const techRaw = JSON.stringify(pack.subjects.tech);
      expect(techRaw).not.toMatch(/\badresse\s+adresse\b/i);
      expect(techRaw).not.toMatch(/\bserveur\s+serveur\b/i);
    });

    it('upgrades Technologie t_res bits & octets lesson and FLOW synth figure', () => {
      const pack = getGradePack('4e');
      const tRes = pack.subjects.tech.chapters.find((c) => c.id === 't_res')!;
      expect(tRes.synth.fig?.$fig).toBe('FLOW');
      const html = tRes.lesson[1]!.html;
      expect(html).toContain('<table class="t">');
      expect(html).toContain('interrupteur');
      expect(html).toContain('ASCII');
      expect(html).toContain('Mbit/s');
      expect(html).toContain('Mo/s');
      expect(html).toContain('00101010');
    });

    it('ensures realigned cap-step-intuition hooks match their actual lesson headings', () => {
      const pack = getGradePack('4e');
      const getStep = (sid: SubjectId, cid: string, idx: number) =>
        pack.subjects[sid].chapters.find((c) => c.id === cid)!.lesson[idx]!.html;

      expect(getStep('phys', 'p_int', 1)).toContain('1 A = 1 000 mA');
      expect(getStep('phys', 'p_tens', 1)).toContain('en dérivation');
      expect(getStep('phys', 'p_mat', 0)).toContain('78 %');
      expect(getStep('phys', 'p_sig', 1)).toContain('300 000 km/s');
      expect(getStep('maths', 'm4_grandeurs', 1)).toContain('1 h 30 min = 1,5 h');
      expect(getStep('maths', 'm4_grandeurs', 2)).toContain('grandeur-produit');
      expect(getStep('svt', 's_geo', 1)).toContain('divergence');
      expect(getStep('es', 'e4_imp_por', 0)).toContain('pretérito imperfecto');
    });
  });
});
