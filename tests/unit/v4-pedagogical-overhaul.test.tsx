import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createContentIndex } from '../../src/core/content-index';
import type { InteractiveLabDescriptor } from '../../src/core/types';
import { getGradePack } from '../../src/data/registry';
import { resolveCalculatorPolicy } from '../../src/engines/calculator-policy';
import { requiresConfidenceCalibration } from '../../src/engines/card-flow';
import { resolveDraftingSteps } from '../../src/engines/drafting-skeletons';
import { buildProgressiveCourseSteps } from '../../src/engines/lesson-checkpoints';
import { buildDailySession } from '../../src/engines/session-orchestrator';
import { renderSvgAst } from '../../src/engines/svg-builders';
import {
  createEmptyDatabase,
  migrateSplitChaptersInDb,
  resetMemoryFallback,
} from '../../src/storage/db';
import { SvgFigure } from '../../src/ui/components/SvgFigure';
import { ExplorerView } from '../../src/ui/explorer/ExplorerView';
import { ParentView } from '../../src/ui/parent/ParentView';
import { AppProvider } from '../../src/ui/state/AppContext';
import {
  CollegeCalculator,
  evaluateCollegeExpression,
} from '../../src/ui/widgets/CollegeCalculator';
import { InteractiveLabWidget } from '../../src/ui/widgets/InteractiveLabWidget';

describe('Cap 4e Pedagogical Overhaul — Waves 1 to 5', () => {
  beforeEach(() => {
    resetMemoryFallback();
  });

  afterEach(() => {
    cleanup();
  });

  describe('Wave 1 — 2-View Progressive Course, Micro-Checkpoints, Fiche de révision & Class Status', () => {
    it('opens chapters directly on Comprendre le cours with progressive steps, micro-checkpoints, Fiche de révision, and class status controls', async () => {
      render(React.createElement(AppProvider, null, React.createElement(ExplorerView)));
      await waitFor(() => expect(screen.getByTestId('explorer-view')).toBeTruthy());

      // Dedicated shelves exist for 5e reviews and Annales
      expect(screen.getByTestId('explorer-5e-shelf')).toBeTruthy();
      expect(screen.getByTestId('explorer-annales-shelf')).toBeTruthy();

      // Open m_pyth
      const pythCard = screen
        .getAllByTestId('explorer-chapter-card')
        .find((el) => el.getAttribute('data-chapter-id') === 'm_pyth');
      expect(pythCard).toBeTruthy();
      fireEvent.click(pythCard!);

      // Only 2 primary tabs, with "Comprendre le cours" selected by default
      const tabCours = screen.getByTestId('explorer-tab-cours');
      const tabFiche = screen.getByTestId('explorer-tab-fiche');
      expect(tabCours.getAttribute('aria-selected')).toBe('true');
      expect(tabFiche.getAttribute('aria-selected')).toBe('false');

      // Micro-checkpoint is visible inside open step 1 and gives feedback on click
      const cp = screen.getAllByTestId('lesson-checkpoint')[0]!;
      expect(cp).toBeTruthy();
      fireEvent.click(within(cp).getByTestId('lesson-checkpoint-opt-0'));
      expect(within(cp).getByTestId('lesson-checkpoint-feedback')).toBeTruthy();

      // Class status toggle works
      const currentBtn = screen.getByTestId('explorer-status-btn-current');
      fireEvent.click(currentBtn);
      await waitFor(() => expect(currentBtn.getAttribute('aria-pressed')).toBe('true'));

      // Switch to Fiche de révision
      fireEvent.click(tabFiche);
      expect(tabFiche.getAttribute('aria-selected')).toBe('true');
      expect(screen.getByTestId('explorer-revision-sheet')).toBeTruthy();
      expect(screen.getByTestId('explorer-print-fiche-btn')).toBeTruthy();
      expect(screen.getByTestId('explorer-synth-rules')).toBeTruthy();
      expect(screen.getByTestId('explorer-fiche-pitfalls')).toBeTruthy();
    });

    it('lets parents toggle chapter class status in ParentView', async () => {
      render(React.createElement(AppProvider, null, React.createElement(ParentView)));
      await waitFor(() => expect(screen.getByTestId('parent-chapter-status-section')).toBeTruthy());

      const doneBtn = screen.getByTestId('parent-status-m_pyth-done');
      fireEvent.click(doneBtn);
      await waitFor(() => expect(doneBtn.getAttribute('aria-pressed')).toBe('true'));
    });

    it('maps methods, worked examples, and checkpoints onto progressive steps', () => {
      const idx = createContentIndex();
      const ch = idx.getChapter('m_pyth')!;
      const course = buildProgressiveCourseSteps(ch);
      expect(course.steps.length).toBeGreaterThanOrEqual(5);
      expect(course.steps.some((s) => s.checkpoint !== null)).toBe(true);
    });
  });

  describe('Wave 2 — Automatic Calculator Policy & Zero-Eval Collège Calculator', () => {
    it('enforces rigorous mental math vs automatic collège calculator rules', () => {
      // Mental math forbidden cases
      expect(
        resolveCalculatorPolicy({
          subjectId: 'maths',
          chapterId: 'm_rel',
          type: 'num',
          prompt: 'Calcule (−7) × (−6)',
          answer: 42,
        }).mode,
      ).toBe('forbidden');

      expect(
        resolveCalculatorPolicy({
          subjectId: 'maths',
          chapterId: 'm_pyth',
          type: 'num',
          prompt: 'Calcule √144',
          answer: 12,
        }).mode,
      ).toBe('forbidden');

      expect(
        resolveCalculatorPolicy({
          subjectId: 'maths',
          chapterId: 'm_prop',
          type: 'num',
          prompt: 'Calcule 25 % de 80 €',
          answer: 20,
        }).mode,
      ).toBe('forbidden');

      // Calculator allowed cases
      expect(
        resolveCalculatorPolicy({
          subjectId: 'maths',
          chapterId: 'm4_cosinus',
          type: 'num',
          prompt: 'Calcule AB = 8 × cos(34°) au dixième près.',
          answer: 6.6,
        }).mode,
      ).toBe('allowed');

      expect(
        resolveCalculatorPolicy({
          subjectId: 'maths',
          chapterId: 'm_pyth',
          type: 'num',
          prompt: 'Dans un triangle rectangle, AB = 5 cm et AC = 7 cm. Calcule BC (arrondi au dixième).',
          answer: 8.6,
        }).mode,
      ).toBe('allowed');

      expect(
        resolveCalculatorPolicy({
          subjectId: 'phys',
          chapterId: 'p_tens',
          type: 'num',
          prompt: 'Calcule I avec U = 12 V et R = 47 Ω (loi d’Ohm).',
          answer: 0.26,
        }).mode,
      ).toBe('allowed');

      // Non-calculation subjects stay hidden
      expect(
        resolveCalculatorPolicy({
          subjectId: 'fr',
          chapterId: 'f_gram',
          type: 'qcm',
          prompt: 'Quelle est la fonction du groupe souligné ?',
          answer: 0,
        }).mode,
      ).toBe('hidden');
    });

    it('evaluates scientific collège expressions in DEG mode without eval', () => {
      expect(evaluateCollegeExpression('√(49) + 3²')).toEqual({ ok: true, value: 16, formatted: '16' });
      expect(evaluateCollegeExpression('cos(60)')).toMatchObject({ ok: true, formatted: '0,5' });
      expect(evaluateCollegeExpression('arccos(0,5)')).toMatchObject({ ok: true, formatted: '60' });
      expect(evaluateCollegeExpression('12,5 × 4')).toEqual({ ok: true, value: 50, formatted: '50' });
      expect(evaluateCollegeExpression('10 ÷ 0').ok).toBe(false);
    });

    it('renders interactive CollegeCalculator and inserts formatted result', () => {
      const onInsert = vi.fn();
      const onClose = vi.fn();
      render(
        React.createElement(CollegeCalculator, {
          open: true,
          onClose,
          onInsertResult: onInsert,
        }),
      );
      const input = screen.getByTestId('college-calculator-input');
      fireEvent.change(input, { target: { value: '√(81) + 2,5' } });
      fireEvent.click(screen.getByTestId('college-calculator-equals'));
      expect(screen.getByTestId('college-calculator-result').textContent).toContain('11,5');
      fireEvent.click(screen.getByTestId('college-calculator-insert'));
      expect(onInsert).toHaveBeenCalledWith('11,5');
    });
  });

  describe('Wave 3 — 25-Min 3-Act Sessions, Revision Sheet Cards & Guided Drafting', () => {
    it('builds a ~25 min 3-Act session by default with revision_sheet cards, Act 3 drafting skeletons, and chapterStatus priority', () => {
      const idx = createContentIndex();
      const db = createEmptyDatabase(1000);
      db.settings.chapterStatus = {
        m_frac: 'current',
        p_tens: 'current',
        f4_phrase: 'done',
        m4_espace: 'upcoming',
      };

      const sess25 = buildDailySession(db, idx, {
        todayIso: '2026-12-17',
        hasNotebook: true,
        seed: 'wave3-25min',
      });

      expect(sess25.targetDurationMinutes).toBe(25);
      expect(sess25.estimatedMinutes).toBeGreaterThanOrEqual(20);
      expect(sess25.estimatedMinutes).toBeLessThanOrEqual(30);
      expect(sess25.cards.length).toBeGreaterThanOrEqual(16);
      expect(sess25.cards.length).toBeLessThanOrEqual(20);
      expect(sess25.cards.some((c) => c.act === 1)).toBe(true);
      expect(sess25.cards.some((c) => c.act === 2)).toBe(true);
      expect(sess25.cards.some((c) => c.act === 3)).toBe(true);

      // Interleaved revision_sheet cards with zero confidence calibration
      const revCards = sess25.cards.filter((c) => c.phase === 'revision_sheet');
      expect(revCards.length).toBeGreaterThanOrEqual(2);
      expect(requiresConfidenceCalibration('revision_sheet')).toBe(false);

      // Act 3 transfer cards carry guided drafting skeletons
      const act3Cards = sess25.cards.filter((c) => c.act === 3);
      expect(act3Cards.length).toBeGreaterThanOrEqual(2);
      expect(act3Cards.every((c) => (c.question?.draftingSteps?.length ?? 0) >= 3)).toBe(true);

      // Upcoming chapter m4_espace is not scheduled while current/done chapters exist
      expect(sess25.cards.some((c) => c.chapterId === 'm4_espace')).toBe(false);

      // 15 min vs 35 min scaling works cleanly
      const sess15 = buildDailySession(db, idx, {
        todayIso: '2026-12-17',
        durationMinutes: 15,
        seed: 'wave3-15min',
      });
      const sess35 = buildDailySession(db, idx, {
        todayIso: '2026-12-17',
        durationMinutes: 35,
        seed: 'wave3-35min',
      });
      expect(sess15.cards.length).toBeLessThan(sess25.cards.length);
      expect(sess35.cards.length).toBeGreaterThan(sess25.cards.length);
    });

    it('generates domain-tailored guided drafting skeletons', () => {
      const geomSteps = resolveDraftingSteps({
        subjectId: 'maths',
        chapterId: 'm_pyth',
        prompt: 'Calculer l’hypoténuse BC dans le triangle ABC rectangle en A.',
        tier: 3,
      });
      expect(geomSteps[0]!.label).toContain('On sait que');

      const physSteps = resolveDraftingSteps({
        subjectId: 'phys',
        chapterId: 'p_tens',
        prompt: 'Calculer la tension U aux bornes de la résistance.',
        tier: 3,
      });
      expect(physSteps[0]!.label).toContain('Formule');
    });
  });

  describe('Wave 4 & Wave 5 — Split Chapters, Migration & All 12+ New Interactive Labs', () => {
    it('includes cleanly split Maths chapters (m_frac, m_eq, m_proba) with full enrichment & transparent migration', () => {
      const pack = getGradePack('4e');
      const mathsIds = pack.subjects.maths.chapters.map((c) => c.id);
      expect(mathsIds).toContain('m_rel');
      expect(mathsIds).toContain('m_frac');
      expect(mathsIds).toContain('m_lit');
      expect(mathsIds).toContain('m_eq');
      expect(mathsIds).toContain('m_stat');
      expect(mathsIds).toContain('m_proba');

      // Every chapter has fading & paper-pencil enrichment
      const allChapterIds = Object.values(pack.subjects).flatMap((s) => s.chapters.map((c) => c.id));
      for (const chId of allChapterIds) {
        expect(pack.enrichment.fading.some((f) => f.chapterId === chId), `fading ${chId}`).toBe(true);
        expect(pack.enrichment.paperPencil.some((p) => p.chapterId === chId), `pp ${chId}`).toBe(true);
      }

      // Legacy DB migration remaps split notions & chapterStatus cleanly
      const db = createEmptyDatabase(1000);
      db.notions['m.4.frac_ops'] = {
        notionId: 'm.4.frac_ops',
        chapterId: 'm_rel',
        subjectId: 'maths',
        seen: true,
        attempts: 2,
        correct: 2,
        currentTier: 2,
        masteryScore: 70,
        updatedAt: 1000,
      };
      db.settings.chapterStatus = { m_rel: 'done' };
      migrateSplitChaptersInDb(db);
      expect(db.notions['m.4.frac_ops']!.chapterId).toBe('m_frac');
      expect(db.settings.chapterStatus?.['m_frac']).toBe('done');
    });

    it('renders all 11 new interactive labs + 2 enriched Geography maps cleanly without errors', () => {
      const descriptors: InteractiveLabDescriptor[] = [
        { id: 'labo_relatifs', mode: 'add' },
        { id: 'labo_fractions', mode: 'add' },
        { id: 'labo_balance_eq', a: 3, b: 4, c: 1, d: 10 },
        { id: 'labo_thales', ratio: 0.6, mode: 'triangle' },
        { id: 'labo_solides', solid: 'pyramide' },
        { id: 'labo_probas_stats', mode: 'stats' },
        { id: 'labo_lois_elec', mode: 'serie' },
        { id: 'labo_mouvement', mode: 'chrono' },
        { id: 'labo_signaux', mode: 'orage' },
        { id: 'labo_phrase_complexe', mode: 'analyse' },
        { id: 'labo_scratch', preset: 'carre' },
        { id: 'labo_carte_reperes', map: 'urbanisation' },
        { id: 'labo_carte_reperes', map: 'mobilites' },
      ];

      for (const desc of descriptors) {
        const { container } = render(
          React.createElement(InteractiveLabWidget, { descriptor: desc }),
        );
        expect(container.querySelector(`[data-lab-type="${desc.id}"]`)).not.toBeNull();
        cleanup();
      }
    });
  });

  describe('V5 Polish — Strict Chapter Boundaries, Full-Width Readable SVGs & 59-Chapter Storytelling', () => {
    it('enforces zero duplicate synth.fig, zero duplicate flashcards, and strict separation across all 5 Maths pairs', () => {
      const pack = getGradePack('4e');
      const allChapters = Object.values(pack.subjects).flatMap((s) => s.chapters);
      const byId = new Map(allChapters.map((c) => [c.id, c]));

      // Zero duplicate synth.fig across different chapters
      const figOwners = new Map<string, string[]>();
      const fcOwners = new Map<string, string[]>();
      for (const ch of allChapters) {
        if (ch.synth?.fig) {
          const key = JSON.stringify(ch.synth.fig);
          figOwners.set(key, [...(figOwners.get(key) ?? []), ch.id]);
        }
        for (const [front] of ch.flashcards) {
          const norm = front.replace(/<[^>]+>/g, '').trim().toLowerCase();
          fcOwners.set(norm, [...(fcOwners.get(norm) ?? []), ch.id]);
        }
      }
      expect([...figOwners.values()].filter((ids) => ids.length > 1)).toEqual([]);
      expect([...fcOwners.values()].filter((ids) => ids.length > 1)).toEqual([]);

      // Strict separation checks across the 5 Maths pairs
      const mRel = byId.get('m_rel')!;
      const mFrac = byId.get('m_frac')!;
      const mLit = byId.get('m_lit')!;
      const mEq = byId.get('m_eq')!;
      const mStat = byId.get('m_stat')!;
      const mProba = byId.get('m_proba')!;
      const mGeo = byId.get('m_geo')!;
      const mProp = byId.get('m_prop')!;
      const mGrand = byId.get('m4_grandeurs')!;

      expect(mFrac.synth.fig?.$fig).toBe('FLOW');
      expect(JSON.stringify(mFrac.synth.fig)).not.toContain('°C');
      expect(mRel.flashcards.every(([q]) => !/d[ée]nominateur|irréductible/i.test(q))).toBe(true);
      expect(mFrac.flashcards.every(([q]) => !/Everest|°C/i.test(q))).toBe(true);

      expect(mLit.synth.fig?.$fig).toBe('FLOW');
      expect(JSON.stringify(mLit.synth.fig)).not.toContain('Traduire en équation');
      expect(mEq.synth.fig?.$fig).toBe('CHAIN');

      expect(mStat.synth.fig?.$fig).toBe('FLOW');
      expect(mProba.synth.fig?.$fig).toBe('FLOW');
      expect(mStat.flashcards.every(([q]) => !/probabilit[ée]/i.test(q))).toBe(true);
      expect(mProba.flashcards.every(([q]) => !/m[ée]diane/i.test(q))).toBe(true);

      expect(mGeo.lesson.every((b) => !/pyramide|c[ôo]ne/i.test(b.heading))).toBe(true);
      expect(mProp.lesson.every((b) => !/vitesse|sexag[ée]simal/i.test(b.heading))).toBe(true);
      expect(mGrand.lesson.every((b) => !/bijouterie/i.test(b.heading))).toBe(true);
    });

    it('attaches a non-empty storyHook to 100% of the 59 pure-4e chapters and progressive intuition to Technologie', () => {
      const pack = getGradePack('4e');
      const pure4e = Object.values(pack.subjects)
        .flatMap((s) => s.chapters)
        .filter((c) => !c.id.endsWith('_5e'));
      expect(pure4e.length).toBe(59);
      for (const ch of pure4e) {
        expect(ch.storyHook?.situation.length ?? 0, `storyHook.situation ${ch.id}`).toBeGreaterThan(20);
        expect(ch.storyHook?.question.length ?? 0, `storyHook.question ${ch.id}`).toBeGreaterThan(15);
        expect(ch.storyHook?.goal.length ?? 0, `storyHook.goal ${ch.id}`).toBeGreaterThan(15);
      }

      const tRes = pure4e.find((c) => c.id === 't_res')!;
      expect(tRes.lesson.some((b) => b.html.includes('cap-step-intuition'))).toBe(true);
      expect(tRes.lesson.some((b) => b.html.includes('interrupteur'))).toBe(true);
    });

    it('enforces SVG font-size readability floor (>= 12) and opens/closes SvgFigure lightbox with Escape', () => {
      const pack = getGradePack('4e');
      const mFrac = pack.subjects.maths.chapters.find((c) => c.id === 'm_frac')!;
      const svgHtml = renderSvgAst(mFrac.synth.fig!, { idPrefix: 'v5-test' });
      const sizes = [...svgHtml.matchAll(/font-size=["'](\d+(?:\.\d+)?)["']/g)].map((m) =>
        Number(m[1]),
      );
      expect(sizes.length).toBeGreaterThan(0);
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);

      render(React.createElement(SvgFigure, { fig: mFrac.synth.fig }));
      const zoomBtn = screen.getByTestId('svg-zoom-btn');
      fireEvent.click(zoomBtn);
      expect(screen.getByTestId('svg-lightbox')).toBeTruthy();
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByTestId('svg-lightbox')).toBeNull();
    });
  });
});
