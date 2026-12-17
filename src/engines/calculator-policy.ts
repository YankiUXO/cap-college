import { stripHtml } from '../core/sanitize';
import type { CanonicalQuestion, SubjectId } from '../core/types';

export type CalculatorMode = 'allowed' | 'forbidden' | 'hidden';

export interface CalculatorPolicyResult {
  mode: CalculatorMode;
  reason: string;
}

const CALC_SUBJECTS = new Set<SubjectId>(['maths', 'phys', 'tech']);
const EASY_PERCENTAGES = new Set([5, 10, 20, 25, 30, 40, 50, 60, 75, 80, 100]);
const PERFECT_SQUARES_UP_TO_15 = new Set(
  Array.from({ length: 16 }, (_, i) => i * i),
);

function parseNumericAnswer(ans: unknown): number | null {
  if (typeof ans === 'number' && Number.isFinite(ans)) return ans;
  if (typeof ans === 'string') {
    const cleaned = ans
      .trim()
      .replace(/\s+/g, '')
      .replace(',', '.')
      .replace(/[^\d.+-]/g, '');
    if (!cleaned || cleaned === '-' || cleaned === '+' || cleaned === '.') return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function isSimpleFractionOrHalfQuarter(val: number): boolean {
  const scaled = Math.abs(val) * 4;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

function extractNumbers(text: string): number[] {
  const matches = text.match(/\d+(?:[.,]\d+)?/g) ?? [];
  return matches
    .map((m) => Number(m.replace(',', '.')))
    .filter((n) => Number.isFinite(n));
}

export type CalculatorPolicyQuestionInput = Pick<
  CanonicalQuestion,
  'subjectId' | 'type' | 'prompt' | 'answer' | 'tag' | 'calculator' | 'unit'
> & {
  id?: string | null;
  chapterId?: string | null;
  notionId?: string | null;
};

function looksPurelyConceptual(
  question: Pick<CalculatorPolicyQuestionInput, 'type' | 'prompt' | 'tag' | 'id' | 'unit'>,
  plainPrompt: string,
): boolean {
  const tagLower = (question.tag ?? '').toLowerCase();
  const idLower = (question.id ?? '').toLowerCase();
  if (
    tagLower.includes('vocabulaire') ||
    tagLower.includes('définition') ||
    tagLower.includes('chronologie') ||
    idLower.includes('gloss') ||
    idLower.includes('gldef')
  ) {
    return true;
  }
  if (question.type === 'match' || question.type === 'order' || question.type === 'essay') {
    return true;
  }
  const hasDigits = /\d/.test(plainPrompt);
  const hasMathOp = /[=+\-×÷*/^√π]|calcul|résou|combien|valeur|vitesse|tension|intensit|résistance|masse|volume|aire|périmètre|pourcentage|puissance|équation|fraction/i.test(
    plainPrompt,
  );
  if (!hasDigits && !hasMathOp && question.type !== 'num') {
    return true;
  }
  return false;
}

/**
 * Automatic calculator policy balancing rigorous mental math with an embedded
 * collège scientific calculator whenever a calculation genuinely requires it.
 */
export function resolveCalculatorPolicy(
  question: CalculatorPolicyQuestionInput,
): CalculatorPolicyResult {
  if (question.calculator === 'allowed') {
    return {
      mode: 'allowed',
      reason: 'Calculatrice collège autorisée sur cette question.',
    };
  }
  if (question.calculator === 'forbidden') {
    return {
      mode: 'forbidden',
      reason: 'Calcul mental exigeant — sans calculatrice.',
    };
  }

  if (!CALC_SUBJECTS.has(question.subjectId)) {
    return { mode: 'hidden', reason: '' };
  }

  const plainPrompt = stripHtml(question.prompt || '');
  if (looksPurelyConceptual(question, plainPrompt)) {
    return { mode: 'hidden', reason: '' };
  }

  const lower = plainPrompt.toLowerCase();
  const tagLower = (question.tag ?? '').toLowerCase();
  const notionLower = (question.notionId ?? '').toLowerCase();
  const idLower = (question.id ?? '').toLowerCase();
  const ansNum = parseNumericAnswer(question.answer);
  const nums = extractNumbers(plainPrompt);

  // 1. Explicit rounding / approximation / calculator cue in prompt
  if (
    /\bcalculatrice\b|arrondi|au\s+(dix|cent|milli)[eè]me|valeur\s+approch[eé]e|[àa]\s+0[.,]1\s+pr[eè]s|[àa]\s+0[.,]01\s+pr[eè]s|\benviron\b/.test(
      lower,
    )
  ) {
    return {
      mode: 'allowed',
      reason: 'Calcul approché ou arrondi — calculatrice collège autorisée.',
    };
  }

  // 2. Trigonometry (cos / arccos)
  if (
    /\b(cos|arccos|cosinus|trigonom[eé]trie)\b/.test(lower) ||
    question.chapterId === 'm4_cosinus' ||
    idLower.includes('trigo')
  ) {
    // Pure definition question like "cos = adjacent / hypoténuse" without numbers stays mental
    if (nums.length >= 1) {
      return {
        mode: 'allowed',
        reason: 'Calcul trigonométrique (cos / arccos) — calculatrice autorisée.',
      };
    }
    return {
      mode: 'forbidden',
      reason: 'Rappel de formule trigonométrique — sans calculatrice.',
    };
  }

  // 3. Formulas involving π (cones, spheres, cylinders, circles)
  if (
    /π|\bpi\b|c[oô]ne|sph[eè]re|cylindre|boule|disque/.test(lower) &&
    nums.length >= 1 &&
    !/en\s+fonction\s+de\s+π|valeur\s+exacte/i.test(lower)
  ) {
    return {
      mode: 'allowed',
      reason: 'Calcul avec π — calculatrice collège autorisée.',
    };
  }

  // 4. Square roots & Pythagoras: mental math for perfect squares <= 15^2 and encadrement,
  // calculator allowed for non-exact square roots!
  if (
    /√|racine\s+carr[eé]e|pythagore|hypot[eé]nuse/.test(lower) ||
    idLower.includes('pyth') ||
    idLower.includes('sqrt')
  ) {
    if (/encadr|entre\s+deux\s+entiers|carr[eé]\s+parfait/.test(lower) || idLower.includes('sqrt_enc')) {
      return {
        mode: 'forbidden',
        reason: 'Encadrement par des carrés parfaits — calcul mental sans calculatrice.',
      };
    }
    // Check if expected numeric answer is a clean integer <= 20 (e.g. 3-4-5, 5-12-13, 6-8-10, 8-15-17)
    if (ansNum !== null && Number.isInteger(ansNum) && Math.abs(ansNum) <= 20) {
      return {
        mode: 'forbidden',
        reason: 'Carré parfait / triplet pythagoricien classique — sans calculatrice.',
      };
    }
    // Check explicit √N where N is a perfect square <= 225
    const sqrtMatch = /√\s*(\d+)/.exec(plainPrompt);
    if (sqrtMatch && sqrtMatch[1] && PERFECT_SQUARES_UP_TO_15.has(Number(sqrtMatch[1]))) {
      return {
        mode: 'forbidden',
        reason: 'Carré parfait ≤ 15² — calcul mental sans calculatrice.',
      };
    }
    if (ansNum !== null && !Number.isInteger(ansNum)) {
      return {
        mode: 'allowed',
        reason: 'Racine carrée non exacte — calculatrice collège autorisée.',
      };
    }
    if (nums.some((n) => !Number.isInteger(n) || n > 15)) {
      return {
        mode: 'allowed',
        reason: 'Calcul de Pythagore complexe — calculatrice collège autorisée.',
      };
    }
  }

  // 5. Explicitly mental-math domains (keep rigorous!)
  if (
    question.chapterId === 'm_rel' ||
    question.chapterId === 'm_frac' ||
    question.chapterId === 'm_pow' ||
    question.chapterId === 'm_lit' ||
    question.chapterId === 'm_eq' ||
    tagLower.includes('relatif') ||
    tagLower.includes('priorit') ||
    tagLower.includes('fraction') ||
    tagLower.includes('puissance') ||
    tagLower.includes('litt') ||
    tagLower.includes('équation') ||
    tagLower.includes('equation') ||
    notionLower.includes('rel_') ||
    notionLower.includes('frac') ||
    notionLower.includes('pow') ||
    notionLower.includes('lit') ||
    notionLower.includes('eq')
  ) {
    // Exception: if a decimal-heavy multi-step word problem slips in with non-trivial decimal answer
    const hasHardDecimals = nums.filter((n) => !Number.isInteger(n)).length >= 2;
    if (hasHardDecimals && ansNum !== null && !isSimpleFractionOrHalfQuarter(ansNum)) {
      return {
        mode: 'allowed',
        reason: 'Calcul décimal complexe — calculatrice collège autorisée.',
      };
    }
    return {
      mode: 'forbidden',
      reason: 'Calcul mental / algébrique exigeant — sans calculatrice.',
    };
  }

  // 6. Percentages: mental for usual percentages (10/20/25/50/75%), calculator for non-round ones
  const pctMatch = /(\d+(?:[.,]\d+)?)\s*%/.exec(plainPrompt);
  if (pctMatch && pctMatch[1]) {
    const pctVal = Number(pctMatch[1].replace(',', '.'));
    if (EASY_PERCENTAGES.has(pctVal) && nums.every((n) => Number.isInteger(n) && n <= 1000)) {
      return {
        mode: 'forbidden',
        reason: 'Pourcentage usuel — calcul mental sans calculatrice.',
      };
    }
    return {
      mode: 'allowed',
      reason: 'Pourcentage non usuel — calculatrice collège autorisée.',
    };
  }

  // 7. Physics & Tech calculations (Ohm, density, weight g=9,8, speed of light, decimal conversions)
  if (question.subjectId === 'phys' || question.subjectId === 'tech') {
    const hasDecimals = nums.some((n) => !Number.isInteger(n));
    const hasLargeNums = nums.some((n) => n >= 100);
    const hasHardAnswer = ansNum !== null && !isSimpleFractionOrHalfQuarter(ansNum);
    if (
      hasDecimals ||
      hasHardAnswer ||
      (hasLargeNums && nums.length >= 2) ||
      /ohm|masse\s+volumique|9[.,]8|300\s*000|340\s*m\/s|vitesse|fr[eé]quence|puissance/.test(lower)
    ) {
      // Keep trivial integer conversions (e.g. 2 A = 2000 mA) mental
      if (/converti|en\s+(mA|A|V|mV|km|m|kg|g)\b/i.test(lower) && !hasHardAnswer && nums.length <= 1) {
        return {
          mode: 'forbidden',
          reason: 'Conversion d’unités — calcul mental sans calculatrice.',
        };
      }
      return {
        mode: 'allowed',
        reason: 'Calcul scientifique / conversion physique — calculatrice collège autorisée.',
      };
    }
    return {
      mode: 'forbidden',
      reason: 'Calcul direct — sans calculatrice.',
    };
  }

  // 8. General Maths (stats, probas, Thales, proportionality, speed, volumes):
  // Allow when decimals / 3+ significant digits / non-simple decimal answer / large multi-step data
  const decimalNums = nums.filter((n) => !Number.isInteger(n));
  const largeNums = nums.filter((n) => n >= 25);
  if (
    decimalNums.length >= 2 ||
    (decimalNums.length >= 1 && largeNums.length >= 1) ||
    (ansNum !== null && !isSimpleFractionOrHalfQuarter(ansNum)) ||
    (nums.length >= 5 && /moyenne|effectif|fr[eé]quence/.test(lower)) ||
    /volume|thal[eè]s|vitesse|échelle/.test(lower) && (decimalNums.length >= 1 || largeNums.length >= 2)
  ) {
    return {
      mode: 'allowed',
      reason: 'Calcul décimal ou multi-étapes — calculatrice collège autorisée.',
    };
  }

  return {
    mode: 'forbidden',
    reason: 'Calcul mental exigeant — sans calculatrice.',
  };
}
