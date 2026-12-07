import type {
  ConjugationEsBank,
  ConjugationFrBank,
  EnIrregularVerbsBank,
  FadingCard,
  GradeLevel,
  GradeMeta,
  GradePack,
  GrammarRulesBank,
  LanguageBank,
  NotionNode,
  PaperPencilCard,
  SubjectId,
  SubjectPack,
  VocabSrsBank,
  WritingPromptsBank,
} from '../core/types';

import meta4e from './grades/4e/meta.json';
import notions4e from './grades/4e/notions.json';
import maths4e from './grades/4e/maths.json';
import fr4e from './grades/4e/fr.json';
import phys4e from './grades/4e/phys.json';
import svt4e from './grades/4e/svt.json';
import hg4e from './grades/4e/hg.json';
import en4e from './grades/4e/en.json';
import es4e from './grades/4e/es.json';
import tech4e from './grades/4e/tech.json';
import fading4e from './grades/4e/enrichment/fading.json';
import paperPencil4e from './grades/4e/enrichment/paper-pencil.json';

import conjugationFr from './languages/conjugation-fr.json';
import conjugationEs from './languages/conjugation-es.json';
import enIrregularVerbs from './languages/en-irregular-verbs.json';
import grammarRules from './languages/grammar-rules.json';
import vocabSrs from './languages/vocab-srs.json';
import writingPrompts from './languages/writing-prompts.json';

export const SUPPORTED_GRADES: readonly GradeLevel[] = ['6e', '5e', '4e', '3e'];

export const ACTIVE_GRADES: readonly GradeLevel[] = ['4e'];

const BUILTIN_4E_PACK: GradePack = {
  grade: '4e',
  meta: meta4e as unknown as GradeMeta,
  notions: notions4e as unknown as NotionNode[],
  subjects: {
    maths: maths4e as unknown as SubjectPack,
    fr: fr4e as unknown as SubjectPack,
    phys: phys4e as unknown as SubjectPack,
    svt: svt4e as unknown as SubjectPack,
    hg: hg4e as unknown as SubjectPack,
    en: en4e as unknown as SubjectPack,
    es: es4e as unknown as SubjectPack,
    tech: tech4e as unknown as SubjectPack,
  },
  enrichment: {
    fading: fading4e as unknown as FadingCard[],
    paperPencil: paperPencil4e as unknown as PaperPencilCard[],
  },
};

const LANGUAGE_BANK: LanguageBank = {
  conjugationFr: conjugationFr as unknown as ConjugationFrBank,
  conjugationEs: conjugationEs as unknown as ConjugationEsBank,
  enIrregularVerbs: enIrregularVerbs as unknown as EnIrregularVerbsBank,
  grammarRules: grammarRules as unknown as GrammarRulesBank,
  vocabSrs: vocabSrs as unknown as VocabSrsBank,
  writingPrompts: writingPrompts as unknown as WritingPromptsBank,
};

const gradeRegistry = new Map<GradeLevel, GradePack>([['4e', BUILTIN_4E_PACK]]);

export function hasGradePack(grade: GradeLevel): boolean {
  return gradeRegistry.has(grade);
}

export function getRegisteredGrades(): GradeLevel[] {
  return [...gradeRegistry.keys()];
}

export function getGradePack(grade: GradeLevel = '4e'): GradePack {
  const pack = gradeRegistry.get(grade);
  if (!pack) {
    throw new Error(`Grade pack "${grade}" is not registered.`);
  }
  return pack;
}

export function registerGradePack(pack: GradePack): void {
  if (!SUPPORTED_GRADES.includes(pack.grade)) {
    throw new Error(`Unsupported grade level: "${pack.grade}"`);
  }
  gradeRegistry.set(pack.grade, pack);
}

export function unregisterGradePack(grade: GradeLevel): boolean {
  if (grade === '4e') {
    throw new Error('Cannot unregister built-in grade pack "4e".');
  }
  return gradeRegistry.delete(grade);
}

export function getAllSubjectPacks(grade: GradeLevel = '4e'): SubjectPack[] {
  const pack = getGradePack(grade);
  return pack.meta.subjectOrder.map((subjectId: SubjectId) => pack.subjects[subjectId]);
}

export function getLanguageBank(): LanguageBank {
  return LANGUAGE_BANK;
}
