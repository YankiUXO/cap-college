import { stripHtml } from '../core/sanitize';
import type { CanonicalQuestion, Chapter, DraftingStep } from '../core/types';

/**
 * Resolves a guided drafting skeleton ("squelette de rédaction") for complex multi-step
 * problems in 4e (Geometry On sait que/Or/Donc, Physics Formule/Conversion/Calcul/Unité,
 * Equations mise en équation, Français/HG-EMC argumentation).
 */
export function resolveDraftingSteps(
  question: Pick<CanonicalQuestion, 'subjectId' | 'chapterId' | 'prompt' | 'tier' | 'draftingSteps' | 'tag'>,
  chapter?: Chapter,
): DraftingStep[] {
  if (Array.isArray(question.draftingSteps) && question.draftingSteps.length > 0) {
    return question.draftingSteps;
  }

  const text = `${stripHtml(question.prompt || '')} ${question.tag ?? ''} ${chapter?.title ?? ''}`.toLowerCase();

  // Geometry proofs & theorems (Pythagore, Thalès, Cosinus, Parallélogrammes, Triangles)
  if (
    question.subjectId === 'maths' &&
    (/pythagore|hypot[eé]nuse|triangle|thal[eè]s|parall[eè]le|cosinus|angle|quadrilat[eè]re|losange|rectangle/.test(
      text,
    ) ||
      ['m_pyth', 'm_geo', 'm4_cosinus', 'm4_quadri', 'm4_transfo'].includes(question.chapterId))
  ) {
    return [
      {
        label: '1. On sait que… (données & hypothèses)',
        prompt: 'Nomme la figure, l’angle droit ou les droites parallèles, et relève les longueurs connues.',
      },
      {
        label: '2. Or… (théorème ou propriété)',
        prompt: 'Cite le théorème exact utilisé (Pythagore, réciproque, Thalès, cosinus, propriété du parallélogramme).',
      },
      {
        label: '3. Donc… (calcul & phrase-réponse)',
        prompt: 'Écris l’égalité, effectue le calcul puis conclus avec l’unité (et l’arrondi si demandé).',
      },
    ];
  }

  // Equations & Algebra word problems
  if (
    question.subjectId === 'maths' &&
    (/équation|equation|inconnue|exprimer|développer|factoriser|problème/.test(text) ||
      ['m_eq', 'm_lit', 'm_prop', 'm4_grandeurs'].includes(question.chapterId))
  ) {
    return [
      {
        label: '1. Identifier ce qu’on cherche',
        prompt: 'Note les données utiles et choisis la lettre (ex. x) ou la grandeur à calculer.',
      },
      {
        label: '2. Traduire en calcul / équation',
        prompt: 'Écris la relation mathématique (égalité, produit en croix ou expression littérale).',
      },
      {
        label: '3. Résoudre et vérifier',
        prompt: 'Isole l’inconnue ou réduis pas à pas, puis vérifie que la réponse est cohérente.',
      },
    ];
  }

  // Physics-Chemistry & Technology quantitative reasoning
  if (question.subjectId === 'phys' || question.subjectId === 'tech') {
    return [
      {
        label: '1. Formule littérale',
        prompt: 'Écris d’abord la relation entre les grandeurs (ex. U = R × I, v = d / t, P = m × g).',
      },
      {
        label: '2. Conversions en unités SI',
        prompt: 'Vérifie que chaque donnée est dans la bonne unité (A, V, Ω, m, s, kg) avant de calculer.',
      },
      {
        label: '3. Application numérique & unité',
        prompt: 'Remplace par les valeurs, calcule et conclus par une phrase contenant l’unité finale.',
      },
    ];
  }

  // French, HG-EMC, SVT structured explanation
  if (question.subjectId === 'fr' || question.subjectId === 'hg' || question.subjectId === 'svt') {
    return [
      {
        label: '1. Idée directe',
        prompt: 'Réponds directement à la question en une phrase claire qui reprend les mots clés.',
      },
      {
        label: '2. Justification précise',
        prompt: 'Appuie-toi sur une règle, une date/repère ou un fait scientifique précis du cours.',
      },
      {
        label: '3. Exemple ou citation',
        prompt: 'Illustre avec un exemple concret (ou une citation courte) pour prouver ta réponse.',
      },
    ];
  }

  return [
    {
      label: '1. Repérer les données',
      prompt: 'Relis la consigne et repère les informations clés.',
    },
    {
      label: '2. Appliquer la règle du chapitre',
      prompt: 'Mobilise la méthode ou formule vue dans le cours.',
    },
    {
      label: '3. Vérifier la cohérence',
      prompt: 'Relis ta réponse (signe, orthographe, unité) avant de valider.',
    },
  ];
}
