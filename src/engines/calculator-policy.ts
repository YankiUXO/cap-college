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
const PYTHAGOREAN_TRIPLES: ReadonlyArray<readonly [number, number, number]> = [
  [3, 4, 5],
  [5, 12, 13],
  [6, 8, 10],
  [8, 15, 17],
  [9, 12, 15],
  [12, 16, 20],
];

function parseNumericAnswer(ans: unknown): number | null {
  if (typeof ans === 'number' && Number.isFinite(ans)) return ans;
  if (typeof ans === 'string') {
    const trimmed = ans.trim();
    const fracMatch = /^([+-]?\d+(?:[.,]\d+)?)\s*\/\s*([+-]?\d+(?:[.,]\d+)?)$/.exec(trimmed);
    if (fracMatch && fracMatch[1] && fracMatch[2]) {
      const num = Number(fracMatch[1].replace(',', '.'));
      const den = Number(fracMatch[2].replace(',', '.'));
      if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
        return num / den;
      }
    }
    const cleaned = trimmed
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

function isCleanTenth(val: number): boolean {
  const scaled = Math.abs(val) * 10;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

function extractNumbers(text: string): number[] {
  // Normalize thousands separators like "1 600" or "4 500" before scanning
  const normalized = text.replace(/(\d)\s+(\d{3})\b/g, '$1$2');
  const matches = normalized.match(/\d+(?:[.,]\d+)?/g) ?? [];
  return matches
    .map((m) => Number(m.replace(',', '.')))
    .filter((n) => Number.isFinite(n));
}

function isClassicPythagoreanTriple(nums: readonly number[], ansNum: number | null): boolean {
  if (ansNum === null || !Number.isInteger(ansNum) || ansNum <= 0) return false;
  const roundedAns = Math.round(ansNum);
  for (const [a, b, c] of PYTHAGOREAN_TRIPLES) {
    if (roundedAns === c && nums.includes(a) && nums.includes(b)) return true;
    if (roundedAns === a && nums.includes(b) && nums.includes(c)) return true;
    if (roundedAns === b && nums.includes(a) && nums.includes(c)) return true;
  }
  return false;
}

export type CalculatorPolicyQuestionInput = Pick<
  CanonicalQuestion,
  'subjectId' | 'type' | 'prompt' | 'answer' | 'tag' | 'calculator' | 'unit'
> & {
  id?: string | null;
  chapterId?: string | null;
  notionId?: string | null;
  context?: string | null;
  section?: string | null;
  opts?: readonly string[] | null;
  activeSectionRule?: 'allowed' | 'forbidden' | null;
};

/**
 * Resolves per-question calculator directives ("sans calculatrice" / "calculatrice autorisée")
 * declared in a DST header (`title`, `desc`) and its ordered `q.section` headers.
 */
export function resolveDstQuestionSectionRules(dst: {
  title?: string;
  desc?: string;
  questions: readonly { section?: string }[];
}): Array<'allowed' | 'forbidden' | null> {
  const header = stripHtml(`${dst.title ?? ''} ${dst.desc ?? ''}`).toLowerCase();
  const hasForbiddenHeader = /calculatrice\s+interdite|sans\s+calculatrice|partie\s+sans/i.test(
    header,
  );
  const hasAllowedHeader = /calculatrice\s+autoris[eé]e|avec\s+calculatrice/i.test(header);

  let currentRule: 'allowed' | 'forbidden' | null = null;
  if (hasForbiddenHeader && !hasAllowedHeader) {
    currentRule = 'forbidden';
  } else if (hasAllowedHeader && !hasForbiddenHeader) {
    currentRule = 'allowed';
  }

  return dst.questions.map((q) => {
    const sec = stripHtml(q.section ?? '').toLowerCase();
    if (sec) {
      if (/sans\s+calculatrice|calculatrice\s+interdite/i.test(sec)) {
        currentRule = 'forbidden';
      } else if (
        /calculatrice\s+autoris[eé]e|avec\s+calculatrice|\(\s*calculatrice\s*\)/i.test(sec)
      ) {
        currentRule = 'allowed';
      }
    }
    return currentRule;
  });
}

function hasRealMathOperatorOrSymbol(text: string): boolean {
  // Ignore French hyphens inside words (éco-conception, court-circuit, peut-on)
  if (/[=+×÷*/^√π−]/.test(text)) return true;
  if (/(?:^|[\s(])-\s*\d/.test(text)) return true;
  if (/(?:[\d)a-zA-Z])\s+-\s+[\d(a-zA-Z]/.test(text)) return true;
  if (/²|³|10\^|10[−-]\d/.test(text)) return true;
  return false;
}

function stripSignLabels(text: string): string {
  return text.replace(
    /(?:borne|p[oô]le|[eé]lectrode|charge|ion|cation|anion)\s*(?:positive|n[eé]gative)?\s*\(?\s*[+−-]\s*\)?/gi,
    ' ',
  );
}

function optionHasQuantitativeContent(optsPlain: readonly string[]): boolean {
  const joined = stripSignLabels(optsPlain.join(' ')).trim();
  if (!joined) return false;
  if (/\d/.test(joined)) return true;
  if (/[=+×÷*/^√π−²³]/.test(joined)) return true;
  if (/\b(?:n[eé]gatif|positif|nul)\b/i.test(joined) && optsPlain.length >= 2) return true;
  return false;
}

/**
 * Strict gate: returns true ONLY if answering this question genuinely involves a calculation,
 * algebraic manipulation, unit/base conversion, or numeric estimation.
 */
function hasActualCalculation(
  question: CalculatorPolicyQuestionInput,
  plainPrompt: string,
  plainContext: string,
  optsPlain: readonly string[],
): boolean {
  const tagLower = (question.tag ?? '').toLowerCase();
  const idLower = (question.id ?? '').toLowerCase();
  const promptLower = plainPrompt.toLowerCase();
  const fullText = plainContext ? `${plainContext} ${plainPrompt}` : plainPrompt;
  const fullLower = fullText.toLowerCase();
  const optsJoined = stripSignLabels(optsPlain.join(' '));

  if (
    tagLower.includes('vocabulaire') ||
    tagLower.includes('définition') ||
    tagLower.includes('chronologie') ||
    idLower.includes('gloss') ||
    idLower.includes('gldef')
  ) {
    return false;
  }

  if (question.type === 'match' || question.type === 'order' || question.type === 'essay') {
    return false;
  }

  // Pure fact / constant / diagram-counting recall (even if type === 'num' or 'text')
  if (
    /^(?:de\s+combien\s+de\s+bits\s+est\s+compos[eé]|combien\s+de\s+bits\s+(?:compose|contient|dans)\s+un\s+octet)/i.test(
      promptLower,
    ) ||
    /^combien\s+(?:de\s+)?(?:c[oô]t[eé]s|faces|sommets|ar[eê]tes|bornes|boucles|n[œo]uds)\s+(?:poss[eè]de|compte|a|comporte)\b/i.test(
      promptLower,
    ) ||
    /^observe\s+le\s+mod[eè]le\s+(?:atomique|de\s+l['’]atome).*combien\s+d['’][eé]lectrons/i.test(
      promptLower,
    ) ||
    /^combien\s+d['’]atomes\s+(?:d['’]hydrog[eè]ne|d['’]oxyg[eè]ne|dans\s+une\s+mol[eé]cule|contient\s+une\s+mol[eé]cule)/i.test(
      promptLower,
    )
  ) {
    return false;
  }

  // Explicit numeric input questions (apart from pure atom/fact counts filtered above) require calculation
  if (question.type === 'num') {
    return true;
  }

  // Purely conceptual / structural / qualitative patterns common across STEM
  const purelyConceptualPrompt =
    /^(?:avec\s+quel\s+appareil|comment\s+(?:branche|d[eé]montrer|appelle|sont\s+mont[eé]es)|qu['’]est-ce\s+qu|\bpourquoi\b|de\s+quelles?\s+figures?\b|quel(?:le)?\s+(?:nom|sigle|appareil|r[oô]le|gaz|composant|c[oô]t[eé]\s+homologue|calibre|unit[eé]\b|diff[eé]rence|fili[eè]re|formule\s+exprime|relation\s+traduit|caract[eé]ristique\s+d[eé]finit|phrase\s+distingue|figure\s+g[eé]om[eé]trique|indicateur\s+repr[eé]sente|est\s+la\s+vitesse\s+de\s+la\s+lumi[eè]re|est\s+l['’][eé]quation\s+[eé]quilibr[eé]e|[eé]criture\s+est\s+correcte)|nature\s+du\s+triangle|coordonn[eé]es\s+du\s+point|sa\s+latitude\s+est|que\s+(?:s['’]est-il\s+pass[eé]|risque-t-il|signifie|peut-on\s+affirmer\s+sur\s+le\s+quadrilat[eè]re)|l['’][eé]galit[eé]\s+de\s+pythagore\s+s['’][eé]crit|thal[eè]s\s+s['’]applique\s+si|abcd\s+est\s+un\s+parall[eé]logramme.*que\s+vaut\s+cd|observe\s+le\s+codage|peut-on\s+affirmer\s+qu['’]ils\s+sont\s+[eé]gaux|parmi\s+(?:ces|les).*adresse\s+ipv4|dans\s+quel\s+circuit\b|dans\s+un\s+circuit\s+en\s+(?:s[eé]rie|d[eé]rivation)|comment\s+s['’]appelle|un\s+courriel\s+urgent|coche\s+toutes\s+les\s+affirmations|parmi\s+les\s+(?:situations|affirmations|propri[eé]t[eé]s)\s+suivantes|le\s+voltm[eè]tre\s+se\s+branche|l['’]amp[eè]rem[eè]tre\s+(?:se\s+branche|affiche)|sens\s+conventionnel)/i.test(
      promptLower,
    );
  if (purelyConceptualPrompt) {
    return false;
  }

  // 1. Technologie: only binary conversions, download time/storage, power/efficiency/energy,
  //    or Scratch arithmetic calculations. All logic/flowchart/network-syntax/CdCF/affirmations are hidden.
  if (question.subjectId === 'tech') {
    if (
      /affirmations\s+exactes|organigramme|condition|logique|bool[eé]enne|ip[v]?4|invalide/i.test(
        promptLower,
      )
    ) {
      return false;
    }
    const isBinaryConv =
      /\b(binaire|octet\s+binaire|base\s+2|en\s+d[eé]cimal|sur\s+8\s+bits)\b/i.test(fullLower) &&
      /\b[01]{4,8}\b/.test(`${fullText} ${optsJoined}`);
    const isTechCompute =
      /\b(?:t[eé]l[eé]charg|dur[eé]e\s+de\s+transfert|temps\s+de\s+t[eé]l[eé]charg|rendement\s+[eé]nerg[eé]tique\s*=|[eé]nergie\s+utile|puissance\s*=|convertis?|angle\s+ext[eé]rieur|tourner\s+de\s*\(\s*\?\s*\))\b/i.test(
        promptLower,
      ) ||
      (/variable\s+\[score\]\s+vaut\s+actuellement\s+\d+.*que\s+vaut/i.test(promptLower) &&
        /ajouter/i.test(promptLower));
    return isBinaryConv || isTechCompute;
  }

  // 2. Physique-Chimie (non-num): only if actual numeric/unit calculation or quantitative comparison
  if (question.subjectId === 'phys') {
    // Reject qualitative circuit, relative motion, force description, or constant/graph recall questions
    if (
      /\bpourquoi\b|que\s+se\s+passe-t-il|que\s+risque|que\s+signifie|cela\s+signifie|affiche\s+(?:ceci|«)|sens\s+conventionnel|que\s+s['’]est-il\s+pass[eé]|surintensit[eé]|surtension|sous-tension|se\s+propager\s+dans\s+le\s+vide|m[eê]me\s+vitesse\s+constante|c[oô]te\s+[àa]\s+c[oô]te|combien\s+d['’]objets\s+interagissent|repose\s+immobile\s+en\s+[eé]quilibre|d[eé]vi[eé]e.*aimant|caract[eé]ristique\s+u\s*=\s*f\(i\)|chargeur.*intensit[eé]\s+maximale|calibre\s+faut-il\s+choisir|fois\s+plus\s+(?:petite|grande)/i.test(
        promptLower,
      )
    ) {
      return false;
    }

    if (question.type === 'qcm' || question.type === 'multi') {
      if (!optionHasQuantitativeContent(optsPlain)) {
        return false;
      }
      const hasCalcCue =
        /[=+×÷*/^√]|calcul|converti|vaut|arrondi|masse\s+volumique|loi\s+d['’]ohm|vitesse\s+moyenne|dur[eé]e|fr[eé]quence|p[eé]riode|\bflotte\b|\bcoule\b/i.test(
          `${fullLower} ${optsJoined}`,
        );
      return hasCalcCue;
    }

    // tf / text / cloze in phys
    const hasExplicitComputation =
      /[=+×÷*/^√]|calcul|converti/i.test(promptLower) &&
      extractNumbers(fullText).length >= 2;
    return hasExplicitComputation;
  }

  // 3. Mathématiques (non-num):
  if (
    /peut\s+parfois\s+[eê]tre\s+[eé]gal\s+[àa]\s+1[.,]2|une\s+probabilit[eé]\s+peut-elle\s+valoir|si\s+l['’][eé]l[eè]ve\s+qui\s+avait\s+la\s+meilleure\s+note|retrouve\s+exactement\s+son\s+prix\s+de\s+d[eé]part|si\s+un\s+script\s+contient\s+si\s+<|les\s+longueurs\s+des\s+ar[eê]tes\s+sont\s+divis[eé]es|volume\s+de\s+glace\s+est-il\s+proportionnel|pour\s+tous\s+nombres\s+positifs.*√\(a\s*\+\s*b\)|dans\s+le\s+triangle.*l['’][eé]galit[eé]\s+de\s+pythagore\s+s['’][eé]crit|dans\s+un\s+tableur.*quelle\s+formule\s+calcule|quelle\s+expression\s+donne\s+le\s+prix|un\s+nanom[eè]tre\s+vaut|m[eé]diane\s+d['’]un\s+devoir\s+est\s+[eé]gale|quel\s+indicateur|on\s+compare\s+deux\s+triangles|image\s+de\s+f['’]?\s+par\s+la\s+translation|d[eé]bordement\s*\?/i.test(
      promptLower,
    )
  ) {
    return false;
  }

  if (question.type === 'qcm' || question.type === 'multi') {
    if (optionHasQuantitativeContent(optsPlain)) {
      const allOptionsAreCoordinates =
        optsPlain.length >= 2 &&
        optsPlain.every((o) => /^\(\s*-?\d+(?:\s*;\s*-?\d+){1,2}\s*\)$/.test(o));
      if (allOptionsAreCoordinates) return false;
      return true;
    }
    const hasCalculatedConclusion =
      /\b(?:signe\s+du|signe\s+de|est-il\s+rectangle|est-il\s+vertical|am\/ab|an\/ac|a-t-il\s+raison|sont-elles\s+[eé]gales)\b/i.test(
        promptLower,
      ) && extractNumbers(fullText).length >= 2;
    return hasCalculatedConclusion;
  }

  // tf / text / cloze in maths
  const nums = extractNumbers(fullText);
  if (
    hasRealMathOperatorOrSymbol(stripSignLabels(fullText)) &&
    (nums.length >= 1 || /\bx\b|\by\b|\ba\b|\bb\b/i.test(plainPrompt))
  ) {
    return true;
  }
  if (
    /\b(?:calcul|résou|combien|encadre|simplifie|développe|factorise|convertis?|arrondi|exprime\s+l['’]expression|valeur\s+exacte|vitesse|pourcentage)\b/i.test(
      promptLower,
    ) &&
    nums.length >= 1
  ) {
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
  // Temps 0: explicit question override
  if (question.calculator === 'hidden') {
    return { mode: 'hidden', reason: '' };
  }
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

  // Temps 0b: non-STEM subjects never show calculator chrome
  if (!CALC_SUBJECTS.has(question.subjectId)) {
    return { mode: 'hidden', reason: '' };
  }

  const plainPrompt = stripHtml(question.prompt || '').replace(/\s+/g, ' ').trim();
  const plainContext = stripHtml(question.context || '').replace(/\s+/g, ' ').trim();
  const optsPlain = (question.opts ?? []).map((o) =>
    stripHtml(o || '').replace(/\s+/g, ' ').trim(),
  );

  // Temps 1: strict gate — hide calculator completely if there is no actual calculation
  if (!hasActualCalculation(question, plainPrompt, plainContext, optsPlain)) {
    return { mode: 'hidden', reason: '' };
  }

  const fullText = plainContext ? `${plainContext} ${plainPrompt}` : plainPrompt;
  const lower = fullText.toLowerCase();
  const promptLower = plainPrompt.toLowerCase();
  const tagLower = (question.tag ?? '').toLowerCase();
  const notionLower = (question.notionId ?? '').toLowerCase();
  const idLower = (question.id ?? '').toLowerCase();
  const ansNum = parseNumericAnswer(question.answer);
  const nums = extractNumbers(fullText);
  const promptNums = extractNumbers(plainPrompt);

  // Temps 2: Explicit DST / section directive (e.g. "1re partie sans calculatrice" / "2e partie avec")
  if (question.activeSectionRule === 'forbidden') {
    return {
      mode: 'forbidden',
      reason: 'Partie sans calculatrice du contrôle — calcul mental / posé.',
    };
  }
  if (question.activeSectionRule === 'allowed') {
    return {
      mode: 'allowed',
      reason: 'Calculatrice collège autorisée sur cette partie du contrôle.',
    };
  }

  // Temps 3: Fine STEM calibration

  // 0. Mental square root encadrement MUST run before "environ" or non-integer checks
  if (
    (/√|racine\s+carr[eé]e/.test(lower) &&
      /encadr|entre\s+(?:quels\s+)?(?:deux\s+)?entiers|carr[eé]\s+parfait|compris\s+entre/.test(
        lower,
      )) ||
    idLower.includes('sqrt_enc')
  ) {
    return {
      mode: 'forbidden',
      reason: 'Encadrement par des carrés parfaits — calcul mental sans calculatrice.',
    };
  }

  // 0b. Explicitly mental-math algebraic/scientific-notation/relatives/fractions/equations domains
  //     (when NOT explicitly asking for rounding/calculatrice, e.g. "0,000 01 m en notation scientifique")
  const explicitRoundingOrCalc =
    /\bcalculatrice\b|arrondi|au\s+(?:dix|cent|milli)[i]?[eè]me|valeur\s+approch[eé]e|[àa]\s+0[.,]0*1\s+pr[eè]s/.test(
      lower,
    );

  if (
    !explicitRoundingOrCalc &&
    (question.chapterId === 'm_rel' ||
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
      notionLower.includes('eq'))
  ) {
    const hasHardDecimals = nums.filter((n) => !Number.isInteger(n)).length >= 2;
    if (
      hasHardDecimals &&
      ansNum !== null &&
      !isSimpleFractionOrHalfQuarter(ansNum) &&
      !isCleanTenth(ansNum) &&
      !/notation\s+scientifique|écriture\s+scientifique/i.test(lower)
    ) {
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

  // 1. Explicit rounding / approximation / calculator cue in prompt or context
  if (explicitRoundingOrCalc || /\benviron\b/.test(lower)) {
    return {
      mode: 'allowed',
      reason: 'Calcul approché ou arrondi — calculatrice collège autorisée.',
    };
  }

  // 2. Trigonometry (cos / arccos / right triangle with angle in degrees)
  if (
    /\b(cos|arccos|cosinus|trigonom[eé]trie)\b/.test(lower) ||
    question.chapterId === 'm4_cosinus' ||
    idLower.includes('trigo') ||
    (/°/.test(lower) && /hypot[eé]nuse|adjacent|rectangle/.test(lower))
  ) {
    if (
      /\b60\s*°/.test(lower) &&
      ansNum !== null &&
      isSimpleFractionOrHalfQuarter(ansNum)
    ) {
      return {
        mode: 'forbidden',
        reason: 'Valeur remarquable cos(60°) = 0,5 — calcul mental sans calculatrice.',
      };
    }
    if (nums.length >= 1) {
      return {
        mode: 'allowed',
        reason: 'Calcul trigonométrique (cos / arccos) — calculatrice autorisée.',
      };
    }
    return { mode: 'hidden', reason: '' };
  }

  // 3. Formulas involving π (cones, spheres, cylinders, circles) — avoid matching "pièce" via \bpi\b
  if (
    /π|(?<![\p{L}])pi(?![\p{L}])|c[oô]ne|sph[eè]re|cylindre|boule|disque/u.test(lower) &&
    nums.length >= 1 &&
    !/en\s+fonction\s+de\s+π|valeur\s+exacte|masse\s+volumique/i.test(lower)
  ) {
    return {
      mode: 'allowed',
      reason: 'Calcul avec π — calculatrice collège autorisée.',
    };
  }

  // 4. Square roots & Pythagoras: mental math for perfect squares <= 15^2 and classic triples
  if (
    /√|racine\s+carr[eé]e|pythagore|hypot[eé]nuse/.test(lower) ||
    idLower.includes('pyth') ||
    idLower.includes('sqrt')
  ) {
    const sqrtMatch = /√\s*(\d+)/.exec(fullText);
    if (sqrtMatch && sqrtMatch[1] && PERFECT_SQUARES_UP_TO_15.has(Number(sqrtMatch[1]))) {
      return {
        mode: 'forbidden',
        reason: 'Carré parfait ≤ 15² — calcul mental sans calculatrice.',
      };
    }
    if (isClassicPythagoreanTriple(nums, ansNum)) {
      return {
        mode: 'forbidden',
        reason: 'Triplet pythagoricien classique — calcul mental sans calculatrice.',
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
    if (ansNum !== null && Number.isInteger(ansNum) && Math.abs(ansNum) <= 20) {
      return {
        mode: 'forbidden',
        reason: 'Carré parfait / triplet pythagoricien simple — sans calculatrice.',
      };
    }
  }

  // 5. Percentages: coefficient multiplicateur (1 ± p/100) and usual percentages stay mental; others allowed
  const pctMatch = /(\d+(?:[.,]\d+)?)\s*%/.exec(fullText);
  if (pctMatch && pctMatch[1]) {
    if (/coefficient\s+multiplicateur|revient\s+[àa]\s+(?:le\s+)?multiplier\s+par/i.test(promptLower)) {
      return {
        mode: 'forbidden',
        reason: 'Coefficient multiplicateur (1 ± t/100) — calcul mental sans calculatrice.',
      };
    }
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
  if (/pourcentage|taux\s+d['’]évolution/i.test(promptLower)) {
    return {
      mode: 'allowed',
      reason: 'Calcul de pourcentage — calculatrice collège autorisée.',
    };
  }

  // 6. Technologie calculations
  if (question.subjectId === 'tech') {
    const isBinaryConv =
      /\b(binaire|octet|base\s+2|en\s+d[eé]cimal)\b/i.test(lower) && /\b[01]{4,8}\b/.test(fullText);
    if (isBinaryConv) {
      return {
        mode: 'forbidden',
        reason: 'Conversion binaire ↔ décimal (poids 128..1) — calcul mental sans calculatrice.',
      };
    }
    const hasDecimals = nums.some((n) => !Number.isInteger(n));
    const hasHardAnswer =
      ansNum !== null && !Number.isInteger(ansNum) && !isSimpleFractionOrHalfQuarter(ansNum);
    if (
      hasDecimals ||
      hasHardAnswer ||
      /rendement|puissance\s+[eé]lectrique|watt|kwh|wh\b/i.test(lower)
    ) {
      return {
        mode: 'allowed',
        reason: 'Calcul scientifique / énergétique — calculatrice collège autorisée.',
      };
    }
    return {
      mode: 'forbidden',
      reason: 'Calcul direct (× 8, ÷, 360° ÷ N) — sans calculatrice.',
    };
  }

  // 7. Physique-Chimie calculations
  if (question.subjectId === 'phys') {
    const hasDecimals = nums.some((n) => !Number.isInteger(n));
    const hasLargeNums = nums.some((n) => n >= 100);
    const hasHardAnswer = ansNum !== null && !isSimpleFractionOrHalfQuarter(ansNum);

    if (
      /converti|en\s+(?:mA|A|V|mV|km|m|kg|g)\b/i.test(promptLower) &&
      !/km\/h|m\/s|g\/cm/.test(lower) &&
      promptNums.length <= 1
    ) {
      return {
        mode: 'forbidden',
        reason: 'Conversion d’unités par 1000 — calcul mental sans calculatrice.',
      };
    }

    if (!hasDecimals && nums.every((n) => n <= 100) && (ansNum === null || Number.isInteger(ansNum))) {
      return {
        mode: 'forbidden',
        reason: 'Calcul direct — sans calculatrice.',
      };
    }

    if (
      hasDecimals ||
      hasHardAnswer ||
      (hasLargeNums && nums.length >= 2) ||
      /ohm|masse\s+volumique|9[.,]8|300\s*000|340\s*m\/s|km\/h|m\/s|vitesse|fr[eé]quence|puissance/.test(
        lower,
      )
    ) {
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

  // 8. General Maths (stats, probas, Thales, proportionality, speed, volumes, scale)
  const decimalNums = nums.filter((n) => !Number.isInteger(n));
  const largeNums = nums.filter((n) => n >= 25);
  if (
    decimalNums.length >= 2 ||
    (decimalNums.length >= 1 && largeNums.length >= 1) ||
    (ansNum !== null && !isSimpleFractionOrHalfQuarter(ansNum) && !isCleanTenth(ansNum)) ||
    (nums.length >= 5 && /moyenne|effectif|fr[eé]quence/.test(lower)) ||
    (/volume|thal[eè]s|vitesse|[eé]chelle|dur[eé]e/.test(lower) &&
      (decimalNums.length >= 1 || largeNums.length >= 2))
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
