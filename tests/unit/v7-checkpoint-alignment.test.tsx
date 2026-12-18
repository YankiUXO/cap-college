import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { sanitizeRichText, stripHtml } from '../../src/core/sanitize';
import type { Chapter } from '../../src/core/types';
import { getGradePack } from '../../src/data/registry';
import { buildProgressiveCourseSteps } from '../../src/engines/lesson-checkpoints';
import { resetMemoryFallback } from '../../src/storage/db';
import { ExplorerView } from '../../src/ui/explorer/ExplorerView';
import { AppProvider } from '../../src/ui/state/AppContext';

function normalizeFold(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

describe('V7 — 1-to-1 Lesson Verification Checkpoints & Engine Alignment', () => {
  beforeEach(() => {
    resetMemoryFallback();
  });

  afterEach(() => {
    cleanup();
  });

  describe('4e Curriculum Explicit Checkpoint Integrity (452 visible steps)', () => {
    it('provides valid, unique, balanced explicit checkpoints on all 452 visible blocks (p_int[7] excluded)', () => {
      const pack = getGradePack('4e');
      let visibleCount = 0;
      const answerCounts = new Map<number, number>();

      for (const subj of Object.values(pack.subjects)) {
        for (const ch of subj.chapters) {
          ch.lesson.forEach((block, rawIdx) => {
            const isVisible =
              Boolean(block.html && block.html.trim().length > 0) ||
              Boolean(block.fig) ||
              Boolean(block.fig2);

            if (!isVisible) {
              expect(ch.id).toBe('p_int');
              expect(rawIdx).toBe(7);
              expect(block.checkpoint).toBeUndefined();
              return;
            }

            visibleCount += 1;
            const cp = block.checkpoint;
            expect(cp, `${ch.id}::${rawIdx} missing checkpoint`).toBeDefined();
            expect(cp!.question.trim().length).toBeGreaterThanOrEqual(15);
            expect(cp!.options.length).toBeGreaterThanOrEqual(3);
            expect(cp!.options.length).toBeLessThanOrEqual(4);
            expect(Number.isInteger(cp!.answer)).toBe(true);
            expect(cp!.answer).toBeGreaterThanOrEqual(0);
            expect(cp!.answer).toBeLessThan(cp!.options.length);
            expect(cp!.explanation.trim().length).toBeGreaterThanOrEqual(20);

            const normalizedOpts = cp!.options.map((o) => normalizeFold(o.trim()));
            expect(normalizedOpts.every((o) => o.length > 0)).toBe(true);
            expect(new Set(normalizedOpts).size).toBe(cp!.options.length);

            for (const textField of [cp!.question, cp!.explanation, ...cp!.options]) {
              const sanitized = sanitizeRichText(textField);
              const plainIn = stripHtml(textField).replace(/\s+/g, ' ').trim();
              const plainOut = stripHtml(sanitized).replace(/\s+/g, ' ').trim();
              expect(plainOut.length).toBe(plainIn.length);
            }

            answerCounts.set(cp!.answer, (answerCounts.get(cp!.answer) ?? 0) + 1);
          });
        }
      }

      expect(visibleCount).toBe(452);
      for (const idx of [0, 1, 2]) {
        const ratio = (answerCounts.get(idx) ?? 0) / visibleCount;
        expect(ratio).toBeGreaterThanOrEqual(0.2);
      }
    });

    it('aligns every step strictly to its theoretical notion across notorious chapters', () => {
      const pack = getGradePack('4e');
      const getStepCp = (subjId: keyof typeof pack.subjects, chapterId: string, idx: number) => {
        const ch = pack.subjects[subjId].chapters.find((c) => c.id === chapterId)!;
        return ch.lesson[idx]!.checkpoint!;
      };

      // tech/t_res Steps 1..5
      expect(getStepCp('tech', 't_res', 0).question).toMatch(/réseau local|routeur|switch/i);
      expect(getStepCp('tech', 't_res', 1).question).toMatch(/IPv4|octet|Mo\/s|Mbit\/s/i);
      expect(getStepCp('tech', 't_res', 2).question).toMatch(/DNS|HTTPS|navigateur/i);
      expect(getStepCp('tech', 't_res', 3).question).toMatch(/phishing|2FA|mot de passe|compte/i);
      expect(getStepCp('tech', 't_res', 4).question).toMatch(/cloud|data centers|sobriété/i);

      // tech/t_prog Steps 2..5 (indices 1..4)
      expect(getStepCp('tech', 't_prog', 1).question).toMatch(/variable|table de trace|score/i);
      expect(getStepCp('tech', 't_prog', 2).question).toMatch(/Si\b.*Sinon|NON|ET/i);
      expect(getStepCp('tech', 't_prog', 3).question).toMatch(/boucle|répéter/i);
      expect(getStepCp('tech', 't_prog', 4).question).toMatch(/Scratch|360°|pentagone/i);

      // phys/p_tens Steps 1, 2, 3, 6 (indices 0, 1, 2, 5)
      const pTens0 = getStepCp('phys', 'p_tens', 0);
      expect(pTens0.question).toMatch(/tension|volt|pile|interrupteur/i);
      expect(pTens0.question).not.toMatch(/ohm|R\s*=/i);
      expect(getStepCp('phys', 'p_tens', 1).question).toMatch(/voltmètre/i);
      expect(getStepCp('phys', 'p_tens', 2).question).toMatch(/nominale|surtension/i);
      expect(getStepCp('phys', 'p_tens', 5).question).toMatch(/loi d’Ohm|U = f\(I\)|U = R/i);

      // phys/p4_mvt Steps 1, 2 (indices 0, 1) and fixed step 7 (index 6)
      const pMvt0 = getStepCp('phys', 'p4_mvt', 0);
      expect(pMvt0.question).toMatch(/référentiel/i);
      expect(pMvt0.question).not.toMatch(/aimant/i);
      const pMvt1 = getStepCp('phys', 'p4_mvt', 1);
      expect(pMvt1.question).toMatch(/chronophotographie|mouvement/i);
      expect(pMvt1.question).not.toMatch(/force/i);
      const pMvt6 = getStepCp('phys', 'p4_mvt', 6);
      expect(pMvt6.question).toMatch(/référentiel|relativité|train/i);
      expect(pMvt6.question).not.toMatch(/Lune|poids/i);

      // maths/m_eq Step 3 (index 2) fixed & maths/m_pyth Step 4 (index 3)
      const mEq2 = getStepCp('maths', 'm_eq', 2);
      expect(mEq2.question).toMatch(/aucune solution|solution/i);
      expect(mEq2.question).not.toMatch(/4x\s*−\s*5/);
      expect(getStepCp('maths', 'm_pyth', 3).question).toMatch(/côté|hypoténuse/i);

      // svt/s_imm Step 1 (index 0) and en/a4_fut_rel Step 2 (index 1)
      const sImm0 = getStepCp('svt', 's_imm', 0);
      expect(sImm0.question).toMatch(/bactérie|virus|microbiote|micro-organismes/i);
      expect(sImm0.question).not.toMatch(/anticorps/i);
      const enFut1 = getStepCp('en', 'a4_fut_rel', 1);
      expect(enFut1.question).toMatch(/double futur|dès qu|finish|will/i);
      expect(enFut1.question).not.toMatch(/pronom relatif|Lovelace/i);
    });
  });

  describe('Synthetic Runtime Fallback Alignment (lesson-checkpoints engine)', () => {
    it('pairs shuffled QCM/TF/flashcards via global optimal bipartite matching and sets null on unrelated score=0', () => {
      const syntheticChapter: Chapter = {
        id: 'syn_align',
        subjectId: 'tech',
        level: '4e',
        title: 'Test alignement synthétique',
        theme: 'Test',
        notions: ['syn_n1'],
        defaultNotion: 'syn_n1',
        tagToNotion: {},
        src: '',
        lesson: [
          {
            heading: 'Étape 1 : Routeur et réseau local Ethernet',
            html: '<p>Dans un réseau local, le switch relie les ordinateurs et le routeur assure la passerelle vers Internet.</p>',
          },
          {
            heading: 'Étape 2 : Codage binaire en bits et octets',
            html: '<p>Un octet regroupe 8 bits et permet de coder 256 valeurs binaires en mémoire.</p>',
          },
          {
            heading: 'Étape 3 : Sobriété numérique et data centers',
            html: '<p>Les data centers consomment de l’électricité pour héberger le cloud ; garder son appareil plus longtemps réduit cet impact.</p>',
          },
          {
            heading: 'Étape 4 : Chiffrement quantique hypothétique',
            html: '<p>Les photons intriqués transmettent des états quantiques sans rapport avec les questions fournies.</p>',
          },
        ],
        keys: [],
        workedExamples: [
          {
            id: 'syn_we_shared',
            chapterId: 'syn_align',
            kind: 'worked_example',
            heading: 'Exemple résolu bilan',
            html: '<p>Exemple bilan du chapitre.</p>',
            lessonIndex: 2,
          },
        ],
        pitfalls: [],
        laws: [],
        formulas: [],
        flashcards: [
          ['Combien de bits forment un octet ?', '8 bits'],
          ['Quel matériel relie deux réseaux ?', 'Routeur'],
          ['Quelle pratique allonge la vie d’un téléphone ?', 'Réemploi'],
          ['Qu’est-ce qu’un pixel ?', 'Un point d’image'],
        ],
        glossary: [],
        timeline: [],
        synth: {
          rules: [],
          methods: [
            {
              id: 'm_a',
              chapterId: 'syn_align',
              subjectId: 'tech',
              ifAsked: 'Identifier le rôle du routeur dans un réseau local',
              method: 'Vérifier la passerelle IP et le switch.',
              trap: '',
              workedExampleId: 'syn_we_shared',
            },
            {
              id: 'm_b',
              chapterId: 'syn_align',
              subjectId: 'tech',
              ifAsked: 'Convertir un octet de 8 bits en binaire',
              method: 'Additionner les puissances de 2 des 8 bits de l’octet.',
              trap: '',
              workedExampleId: 'syn_we_shared',
            },
          ],
        },
        questions: [
          // Purposely put Step 3's question FIRST so greedy order would misassign it to Step 0
          {
            id: 'q_cloud',
            subjectId: 'tech',
            chapterId: 'syn_align',
            notionId: 'syn_n1',
            tier: 1,
            type: 'tf',
            prompt: 'Les data centers hébergeant le cloud fonctionnent sans consommer d’électricité.',
            answer: false,
            explanation: 'Faux : les serveurs consomment de l’électricité en continu.',
            tag: 'Sobriété et cloud',
          },
          {
            id: 'q_router',
            subjectId: 'tech',
            chapterId: 'syn_align',
            notionId: 'syn_n1',
            tier: 1,
            type: 'qcm',
            prompt: 'Quel équipement relie le réseau local Ethernet à Internet ?',
            opts: ['Le routeur', 'Le clavier', 'Le scanner'],
            answer: 0,
            explanation: 'Le routeur assure la passerelle entre réseau local et Internet.',
            tag: 'Routeur réseau',
          },
          // Purposely unrelated QCM that should NOT match Step 4 ("Chiffrement quantique")
          {
            id: 'q_unrelated',
            subjectId: 'tech',
            chapterId: 'syn_align',
            notionId: 'syn_n1',
            tier: 1,
            type: 'qcm',
            prompt: 'Quelle planète possède des anneaux visibles au télescope ?',
            opts: ['Saturne', 'Vénus', 'Mercure'],
            answer: 0,
            explanation: 'Saturne.',
            tag: 'Astronomie',
          },
        ],
        dsts: [],
        gen: [],
        ngen: 0,
      };

      const res = buildProgressiveCourseSteps(syntheticChapter);
      expect(res.steps).toHaveLength(4);

      // Step 0 -> Routeur QCM (not hijacked by q_cloud placed first)
      expect(res.steps[0]!.checkpoint?.question).toContain('réseau local Ethernet');
      // Step 1 -> Binary flashcard ("8 bits / octet")
      expect(res.steps[1]!.checkpoint?.question.toLowerCase()).toContain('octet');
      // Step 2 -> Data centers TF
      expect(res.steps[2]!.checkpoint?.question).toContain('data centers');
      // Step 3 -> Unrelated question must NOT be forced onto an unmatched step
      expect(res.steps[3]!.checkpoint).toBeNull();

      // Shared workedExampleId does not dump both methods onto step 2; each attaches to its theoretical step
      expect(res.steps[0]!.methods.map((m) => m.id)).toContain('m_a');
      expect(res.steps[1]!.methods.map((m) => m.id)).toContain('m_b');
    });
  });

  describe('ExplorerView UI Integration on tech/t_res', () => {
    it('renders Step 2 verification card anchored with Étape 2 for Bits et octets and shows feedback on click', async () => {
      render(React.createElement(AppProvider, null, React.createElement(ExplorerView)));
      await waitFor(() => expect(screen.getByTestId('explorer-view')).toBeTruthy());

      const tResCard = screen
        .getAllByTestId('explorer-chapter-card')
        .find((el) => el.getAttribute('data-chapter-id') === 't_res');
      expect(tResCard).toBeTruthy();
      fireEvent.click(tResCard!);

      const lessonBlocks = screen.getAllByTestId('explorer-lesson-block');
      expect(lessonBlocks.length).toBe(6);

      const step2Block = lessonBlocks[1]!;
      expect(step2Block.textContent).toContain('Bits et octets');
      const cp = within(step2Block).getByTestId('lesson-checkpoint');
      expect(cp.textContent).toContain('Vérifie que tu as compris — Étape 2');
      expect(cp.textContent).toMatch(/IPv4|octet|Mo\/s|Mbit\/s/i);

      fireEvent.click(within(cp).getByTestId('lesson-checkpoint-opt-3'));
      const feedback = within(cp).getByTestId('lesson-checkpoint-feedback');
      expect(feedback.textContent).toContain('Bravo !');
    });
  });
});
