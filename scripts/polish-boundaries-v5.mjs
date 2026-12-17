#!/usr/bin/env node
/**
 * Cap 4e — Polish Pass V5 (Part 1):
 * Strict cross-chapter boundary cleanup & dedicated enrichment across the 5 Maths pairs:
 *   1. m_rel <-> m_frac
 *   2. m_lit <-> m_eq
 *   3. m_stat <-> m_proba
 *   4. m_geo <-> m4_espace
 *   5. m_prop <-> m4_grandeurs
 * Plus exact recomputation of notions.json, enrichment refs, and meta.json totals.
 */
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve('src/data/grades/4e');
const mathsPath = path.join(DATA_DIR, 'maths.json');
const notionsPath = path.join(DATA_DIR, 'notions.json');
const fadingPath = path.join(DATA_DIR, 'enrichment/fading.json');
const ppPath = path.join(DATA_DIR, 'enrichment/paper-pencil.json');
const metaPath = path.join(DATA_DIR, 'meta.json');

const maths = JSON.parse(fs.readFileSync(mathsPath, 'utf8'));
const notionsDoc = JSON.parse(fs.readFileSync(notionsPath, 'utf8'));
const notionsArr = Array.isArray(notionsDoc) ? notionsDoc : notionsDoc.notions;
const fadingDoc = JSON.parse(fs.readFileSync(fadingPath, 'utf8'));
const fadingArr = Array.isArray(fadingDoc) ? fadingDoc : (fadingDoc.cards || fadingDoc.items);
const ppDoc = JSON.parse(fs.readFileSync(ppPath, 'utf8'));
const ppArr = Array.isArray(ppDoc) ? ppDoc : (ppDoc.cards || ppDoc.items);

const byId = new Map(maths.chapters.map((c) => [c.id, c]));
const getCh = (id) => {
  const c = byId.get(id);
  if (!c) throw new Error(`Missing chapter: ${id}`);
  return c;
};

/* ============================================================================
 * 1. m_rel <-> m_frac : 100% strict separation
 * ========================================================================== */
{
  const mRel = getCh('m_rel');
  const mFrac = getCh('m_frac');

  // m_rel keeps NL (-8 °C .. +5 °C)
  mRel.flashcards = [
    ['Comment additionner deux nombres relatifs de même signe ?', 'On garde le signe commun et on additionne les distances à zéro. Ex. : (−4) + (−7) = −11.'],
    ['Comment additionner deux nombres relatifs de signes contraires ?', 'On prend le signe du nombre ayant la plus grande distance à zéro et on soustrait les distances à zéro. Ex. : (−9) + (+4) = −5.'],
    ['Quelle est la règle pour soustraire un nombre relatif ?', 'Soustraire un nombre relatif revient à ajouter son opposé : a − b = a + (−b). Ex. : −3 − (−8) = −3 + 8 = +5.'],
    ['Quelle différence entre (−4) + (−5) et (−4) × (−5) ?', '(−4) + (−5) = −9 (addition de deux négatifs → négatif), mais (−4) × (−5) = +20 (produit de deux négatifs → positif).'],
    ['Comment trouver le signe d’un produit de plusieurs facteurs non nuls ?', 'On compte le nombre de facteurs négatifs : pair → produit positif ; impair → produit négatif.'],
    ['Signe d’un produit de 5 facteurs négatifs et 3 facteurs positifs ?', 'Négatif, car 5 est un nombre impair (les facteurs positifs ne changent jamais le signe).'],
    ['Calculer 5 − 3 × (2 − 6) en respectant les priorités.', 'Parenthèses : 2 − 6 = −4. Multiplication : −3 × (−4) = +12. Somme : 5 + 12 = 17.'],
    ['Quel est l’opposé de −7 ? Et celui de 0 ?', 'L’opposé de −7 est +7 (leur somme vaut 0). L’opposé de 0 est 0 lui-même.'],
    ['Écart entre le sommet de l’Everest (+8 849 m) et la mer Morte (−430 m) ?', '8 849 − (−430) = 8 849 + 430 = 9 279 m.'],
    ['Que vaut (−2)³ et quelle différence avec −2² ?', '(−2)³ = (−2)×(−2)×(−2) = −8 ; attention : −2² = −(2×2) = −4 alors que (−2)² = +4.'],
  ];
  mRel.glossary = [
    ['Nombre relatif', 'Nombre muni d’un signe « + » (positif) ou « − » (négatif). Zéro est à la fois positif et négatif.'],
    ['Distance à zéro', 'Valeur numérique d’un nombre relatif sans son signe (toujours positive). Ex. : la distance à zéro de −7 est 7.'],
    ['Opposé', 'Deux nombres sont opposés si leur somme vaut 0 : ils ont la même distance à zéro mais des signes contraires (ex. : −5 et +5).'],
    ['Somme algébrique', 'Suite d’additions et de soustractions de nombres relatifs qu’on peut réécrire comme une somme d’opposés.'],
    ['Règle des signes', 'En multiplication et division : même signe → résultat positif (+) ; signes contraires → résultat négatif (−).'],
    ['Produit', 'Résultat d’une multiplication entre des facteurs.'],
    ['Quotient', 'Résultat d’une division : dividende ÷ diviseur (diviseur non nul).'],
    ['Priorités opératoires', 'Ordre obligatoire d’un calcul : 1. Parenthèses, 2. Puissances, 3. Multiplications et divisions (de gauche à droite), 4. Additions et soustractions.'],
  ];
  mRel.pitfalls = [
    { id: 'm_rel:pit0', html: '<b>Piège n°1 :</b> Confondre la règle de l’addition et celle de la multiplication : (−4) + (−5) = <b>−9</b>, alors que (−4) × (−5) = <b>+20</b>.' },
    { id: 'm_rel:pit1', html: '<b>Piège n°2 :</b> Oublier les priorités opératoires dans 5 − 3 × (−4) : on ne fait JAMAIS 5 − 3 = 2 en premier !' },
    { id: 'm_rel:pit2', html: '<b>Piège n°3 :</b> Calculer un écart de températures en soustrayant sans parenthèses : entre −6 °C et +4 °C, l’écart est 4 − (−6) = 4 + 6 = <b>10 °C</b> (et non −2 °C).' },
  ];
  mRel.laws = [
    { id: 'm_rel:law0', html: '<b>Addition de relatifs :</b> même signe → on garde le signe et on additionne les distances à zéro ; signes contraires → signe du plus grand et différence des distances.' },
    { id: 'm_rel:law1', html: '<b>Soustraction :</b> soustraire un relatif revient à ajouter son opposé : a − b = a + (−b).' },
    { id: 'm_rel:law2', html: '<b>Produit & Quotient :</b> signe « + » si nombre pair de facteurs négatifs, signe « − » si nombre impair.' },
  ];
  mRel.formulas = [
    { id: 'm_rel:form0', html: 'a − (−b) = a + b &nbsp;|&nbsp; (−a) × (−b) = +ab &nbsp;|&nbsp; (−a) ÷ b = −(a ÷ b)' },
  ];

  // m_frac gets its OWN dedicated synth.fig (FLOW for fraction operations), clean methods, flashcards, glossary, pitfalls, laws, formulas
  mFrac.synth.fig = {
    $fig: 'FLOW',
    args: [
      720,
      205,
      [
        ['T', 360, 34, 'Opérations sur les fractions a/b et c/d', '#2563eb'],
        ['AS', 120, 146, '+ ou −\nMême dénominateur\npuis num. ± num.', '#059669'],
        ['M', 360, 146, '× (multiplier)\nSimplifier AVANT\npuis (a×c)/(b×d)', '#7c3aed'],
        ['D', 600, 146, '÷ (diviser)\n× l’INVERSE\n(a/b) × (d/c)', '#d97706'],
      ],
      [
        ['T', 'AS', 'même part'],
        ['T', 'M', 'direct'],
        ['T', 'D', 'retourner la 2e'],
      ],
    ],
  };
  const fracM2 = mFrac.synth.methods.find((m) => m.id === 'm_frac:m2');
  if (fracM2) {
    fracM2.ifAsked = 'Calculer une fraction d’une quantité ou enchaîner des opérations sur fractions';
    fracM2.method = '« Prendre les a/b d’une quantité Q » signifie <b>multiplier</b> : (a/b) × Q. Dans un enchaînement (ex. 1 − 3/4 ÷ 9/8), on respecte toujours les priorités : × et ÷ avant + et −.<br><i>Ex. : les 3/4 de 200 g valent (3/4) × 200 = 150 g ; les 2/5 de 30 élèves valent 12 élèves.</i>';
    fracM2.trap = 'Dans 1 − 3/4 × 2/3, ne jamais calculer 1 − 3/4 en premier : la multiplication est prioritaire !';
  }
  mFrac.flashcards = [
    ['Que signifie un grand trait de fraction dans un calcul comme (12 − 4) / (2 + 2) ?', 'Un grand trait de fraction joue le rôle de parenthèses invisibles autour du numérateur et du dénominateur : (12 − 4) ÷ (2 + 2) = 8 ÷ 4 = 2.'],
    ['Donner l’opposé et l’inverse de −2/7.', 'Opposé : +2/7 (la somme vaut 0). Inverse : −7/2 (le produit vaut +1 : l’inverse garde le même signe !).'],
    ['Le nombre 0 a-t-il un inverse ? Pourquoi ?', 'Non ! Aucun nombre multiplié par 0 ne peut donner 1 (et on ne divise jamais par 0).'],
    ['Comment additionner −5/6 + 7/9 ?', 'Dénominateur commun 18 : −15/18 + 14/18 = −1/18.'],
    ['Comment calculer (2/5) ÷ (−3/4) ?', 'On multiplie par l’inverse de la seconde fraction : (2/5) × (−4/3) = −8/15.'],
    ['Quelle astuce appliquer AVANT d’effectuer 14/15 × 25/21 ?', 'Décomposer pour simplifier avant de multiplier : (2×7)/(3×5) × (5×5)/(3×7) = (2×5)/(3×3) = 10/9.'],
    ['Calculer 1 − 3/4 × 2/3 en respectant les priorités.', 'Multiplication prioritaire : 3/4 × 2/3 = 2/4 = 1/2. Puis 1 − 1/2 = 1/2.'],
    ['Traduire et calculer « les 3/4 de 200 g ».', '« De » se traduit par × : (3/4) × 200 = 600 ÷ 4 = 150 g.'],
    ['Comment vérifier que deux fractions a/b et c/d sont égales ?', 'Par les produits en croix : a/b = c/d si et seulement si a × d = b × c (avec b ≠ 0 et d ≠ 0).'],
    ['Pourquoi a-t-on le droit de simplifier (3×5)/(3×7) mais PAS (3+5)/(3+7) ?', 'On ne peut diviser numérateur et dénominateur que par un FACTEUR commun (dans un produit), jamais par un terme d’une addition !'],
  ];
  mFrac.glossary = [
    ['Numérateur', 'Nombre placé au-dessus du trait de fraction : il indique combien de parts on prend.'],
    ['Dénominateur', 'Nombre non nul placé sous le trait de fraction : il indique en combien de parts égales l’unité est découpée.'],
    ['Dénominateur commun', 'Multiple commun (souvent le plus petit) aux deux dénominateurs, indispensable pour additionner ou soustraire des fractions.'],
    ['Inverse', 'Deux nombres non nuls sont inverses si leur produit vaut 1. L’inverse de a/b est b/a (même signe).'],
    ['Fraction irréductible', 'Fraction qui ne peut plus être simplifiée : son numérateur et son dénominateur n’ont plus aucun diviseur commun autre que 1.'],
    ['Simplifier une fraction', 'Diviser le numérateur et le dénominateur par un même diviseur commun non nul sans changer la valeur de la fraction.'],
    ['Égalité des produits en croix', 'a/b = c/d ⇔ a × d = b × c (pour b ≠ 0 et d ≠ 0).'],
    ['Quotient de fractions', 'Diviser par une fraction non nulle revient à multiplier par son inverse : (a/b) ÷ (c/d) = (a/b) × (d/c).'],
  ];
  mFrac.pitfalls = [
    { id: 'm_frac:pit0', html: '<b>Piège n°1 :</b> Ne JAMAIS additionner les dénominateurs entre eux : 1/2 + 1/3 ≠ 2/5 (on met au dénominateur 6 → 3/6 + 2/6 = <b>5/6</b>).' },
    { id: 'm_frac:pit1', html: '<b>Piège n°2 :</b> Confondre <b>opposé</b> et <b>inverse</b> : l’inverse de −2/7 est <b>−7/2</b> (on garde le signe « − » !).' },
    { id: 'm_frac:pit2', html: '<b>Piège n°3 :</b> Simplifier dans une somme : (3 + 5)/3 ≠ 5 ! On ne barre un nombre que s’il multiplie TOUT le numérateur et TOUT le dénominateur.' },
  ];
  mFrac.laws = [
    { id: 'm_frac:law0', html: '<b>Addition / Soustraction :</b> on met au même dénominateur, puis on additionne ou soustrait uniquement les numérateurs.' },
    { id: 'm_frac:law1', html: '<b>Multiplication :</b> on multiplie les numérateurs entre eux et les dénominateurs entre eux, en simplifiant avant si possible.' },
    { id: 'm_frac:law2', html: '<b>Division :</b> diviser par un nombre non nul revient à multiplier par son inverse.' },
  ];
  mFrac.formulas = [
    { id: 'm_frac:form0', html: 'a/c + b/c = (a + b)/c &nbsp;|&nbsp; (a/b) × (c/d) = (a×c)/(b×d) &nbsp;|&nbsp; (a/b) ÷ (c/d) = (a/b) × (d/c)' },
  ];
}

/* ============================================================================
 * 2. m_lit <-> m_eq : 100% strict separation
 * ========================================================================== */
{
  const mLit = getCh('m_lit');
  const mEq = getCh('m_eq');

  // Dedicated synth.fig for m_lit (not equation CHAIN!)
  mLit.synth.fig = {
    $fig: 'FLOW',
    args: [
      720,
      205,
      [
        ['E', 360, 34, 'Transformer une expression littérale', '#2563eb'],
        ['D', 120, 146, 'Développer\nk(a + b) = ka + kb\nProduit → Somme', '#059669'],
        ['R', 360, 146, 'Réduire\nRegrouper par famille\n(x², x, constantes)', '#7c3aed'],
        ['F', 600, 146, 'Factoriser\nka + kb = k(a + b)\nSomme → Produit', '#d97706'],
      ],
      [
        ['E', 'D', 'ouvrir ( )'],
        ['E', 'R', 'simplifier'],
        ['E', 'F', 'facteur commun'],
      ],
    ],
  };

  // Move the 3 purely literal questions from m_eq back to m_lit
  const litIdsToMove = new Set(['m_lit:q8', 'm_lit:q9', 'm_lit:q15']);
  const movedQs = mEq.questions.filter((q) => litIdsToMove.has(q.id));
  mEq.questions = mEq.questions.filter((q) => !litIdsToMove.has(q.id));
  for (const q of movedQs) {
    q.chapterId = 'm_lit';
    q.notionId = 'm.4.lit_red_dev';
    if (!mLit.questions.some((x) => x.id === q.id)) {
      mLit.questions.push(q);
    }
  }

  mLit.flashcards = [
    ['Réduire 3x + 5 − 7x + 2.', 'On regroupe les familles : (3x − 7x) + (5 + 2) = −4x + 7.'],
    ['Supprimer les parenthèses et réduire : 5 − (2x − 4).', 'Signe « − » devant la parenthèse → on change tous les signes dedans : 5 − 2x + 4 = −2x + 9.'],
    ['Développer −3(2x − 5).', '(−3)×2x + (−3)×(−5) = −6x + 15.'],
    ['Énoncer la double distributivité (a + b)(c + d).', '(a + b)(c + d) = ac + ad + bc + bd (4 produits puis on réduit).'],
    ['Développer et réduire (x + 2)(x − 3).', 'x² − 3x + 2x − 6 = x² − x − 6.'],
    ['(x + 3)² = x² + 9 : vrai ou faux ?', 'FAUX ! (x + 3)² = (x + 3)(x + 3) = x² + 6x + 9. Contre-exemple pour x = 1 : 4² = 16 ≠ 10.'],
    ['Factoriser 5x² − 15x.', 'Facteur commun 5x : 5x × x − 5x × 3 = 5x(x − 3).'],
    ['Calculer 2x² − 3x + 1 pour x = −2.', '2×(−2)² − 3×(−2) + 1 = 2×4 + 6 + 1 = 15 (parenthèses obligatoires autour de −2 !).'],
    ['Comment prouver que la somme de 3 entiers consécutifs est toujours un multiple de 3 ?', 'On appelle n le premier entier : n + (n + 1) + (n + 2) = 3n + 3 = 3(n + 1), qui est bien un multiple de 3 pour tout entier n.'],
    ['Quelle différence entre développer et factoriser ?', 'Développer transforme un produit en somme ; factoriser est l’opération inverse (transformer une somme en produit).'],
  ];
  mLit.glossary = [
    ['Expression littérale', 'Expression mathématique contenant une ou plusieurs lettres (variables) qui représentent des nombres quelconques.'],
    ['Réduire', 'Écrire une somme algébrique avec le moins de termes possible en regroupant les termes de même famille (x², x, constantes).'],
    ['Développer', 'Transformer un produit en une somme ou une différence grâce à la distributivité.'],
    ['Factoriser', 'Transformer une somme ou une différence en un produit en mettant un facteur commun en évidence.'],
    ['Distributivité', 'Propriété fondamentale : k(a + b) = ka + kb, et en double distributivité (a + b)(c + d) = ac + ad + bc + bd.'],
    ['Coefficient', 'Nombre qui multiplie une lettre dans un terme (ex. : dans −7x, le coefficient est −7).'],
    ['Contre-exemple', 'Une seule valeur numérique qui rend une égalité fausse suffit à prouver qu’elle n’est pas vraie pour tout x.'],
    ['Programme de calcul', 'Suite d’opérations appliquée à un nombre choisi au départ, qu’on modélise en choisissant la lettre x.'],
  ];
  mLit.pitfalls = [
    { id: 'm_lit:pit0', html: '<b>Piège n°1 :</b> Ne jamais additionner des familles différentes : <b>3x + 2 ≠ 5x</b> et <b>x² + x ≠ x³</b> !' },
    { id: 'm_lit:pit1', html: '<b>Piège n°2 :</b> Oublier de changer le 2ᵉ signe derrière un « − » : 5 − (2x − 4) = 5 − 2x <b>+ 4</b> (et non − 4).' },
    { id: 'm_lit:pit2', html: '<b>Piège n°3 :</b> Écrire (x + 3)² = x² + 9 : le double produit 6x disparaît ! Toujours développer (x + 3)(x + 3).' },
  ];
  mLit.laws = [
    { id: 'm_lit:law0', html: '<b>Distributivité simple :</b> k(a + b) = ka + kb et k(a − b) = ka − kb.' },
    { id: 'm_lit:law1', html: '<b>Double distributivité :</b> (a + b)(c + d) = ac + ad + bc + bd.' },
    { id: 'm_lit:law2', html: '<b>Factorisation :</b> ka + kb = k(a + b) — vérifier en redéveloppant mentalement.' },
  ];
  mLit.formulas = [
    { id: 'm_lit:form0', html: 'k(a + b) = ka + kb &nbsp;|&nbsp; (a + b)(c + d) = ac + ad + bc + bd' },
  ];

  // m_eq keeps its CHAIN synth.fig and gets 100% equation-focused flashcards, glossary, pitfalls, laws, formulas
  mEq.flashcards = [
    ['Quelles opérations conserve-t-on le droit de faire sur une équation sans changer ses solutions ?', '1. Ajouter ou soustraire un même nombre aux deux membres. 2. Multiplier ou diviser les deux membres par un même nombre NON NUL.'],
    ['Résoudre 5x − 3 = 2x + 9 étape par étape.', '5x − 2x = 9 + 3 → 3x = 12 → x = 12 ÷ 3 = 4. Vérification : 5(4)−3 = 17 et 2(4)+9 = 17.'],
    ['Comment vérifier si x = −2 est solution de 3x + 1 = x − 3 ?', 'On calcule chaque membre SÉPARÉMENT : gauche = 3(−2)+1 = −5 ; droite = −2−3 = −5. Ils sont égaux, donc −2 est bien solution.'],
    ['Résoudre −4x = 12 : quel est le piège classique ?', 'On divise par −4 (et non on ajoute 4 !) : x = 12 ÷ (−4) = −3.'],
    ['Résoudre 3x = 7 : faut-il donner une valeur approchée ?', 'Non ! Sauf consigne contraire, on garde la valeur exacte sous forme de fraction irréductible : x = 7/3.'],
    ['Quelles sont les 4 étapes officielles d’une mise en équation au contrôle ?', '1. Choix de l’inconnue (« Soit x… »). 2. Mise en équation. 3. Résolution. 4. Vérification et phrase-réponse avec unité.'],
    ['Formule A : 30 + 4x ; Formule B : 10x. Pour combien de séances paient-elles le même prix ?', '30 + 4x = 10x → 30 = 6x → x = 5 séances (les deux formules coûtent alors 50 €).'],
    ['Résoudre 2(x − 3) = x + 4.', 'On développe d’abord : 2x − 6 = x + 4 → 2x − x = 4 + 6 → x = 10.'],
    ['Quelle différence entre une identité (vraie pour tout x) et une équation ?', 'Une équation n’est vraie que pour certaines valeurs particulières de l’inconnue (les solutions) qu’il faut déterminer.'],
  ];
  mEq.glossary = [
    ['Équation', 'Égalité contenant une ou plusieurs lettres appelées inconnues, qui n’est vérifiée que pour certaines valeurs.'],
    ['Inconnue', 'Nombre cherché, généralement noté x, dont on veut déterminer la valeur.'],
    ['Membre', 'Expression située à gauche (membre de gauche) ou à droite (membre de droite) du signe « = ».'],
    ['Solution', 'Valeur de l’inconnue pour laquelle le membre de gauche et le membre de droite sont égaux.'],
    ['Résoudre une équation', 'Trouver toutes les solutions de l’équation en isolant l’inconnue par opérations équivalentes.'],
    ['Balance d’équilibre', 'Image mentale d’une équation : toute opération appliquée au plateau de gauche doit aussi être appliquée au plateau de droite.'],
    ['Vérification par substitution', 'Dernière étape obligatoire consistant à remplacer x par la valeur trouvée dans les deux membres initiaux pour contrôler l’égalité.'],
  ];
  mEq.pitfalls = [
    { id: 'm_eq:pit0', html: '<b>Piège n°1 :</b> Écrire plusieurs signes « = » sur la même ligne (ex. 3x + 2 = 11 = 3x = 9). Toujours écrire <b>une équation par ligne</b> !' },
    { id: 'm_eq:pit1', html: '<b>Piège n°2 :</b> Dans −2x = 10, passer −2 en +2 alors qu’il multiplie x : il faut <b>diviser par −2</b> → x = −5.' },
    { id: 'm_eq:pit2', html: '<b>Piège n°3 :</b> En mise en équation, oublier de définir l’inconnue (« Soit x… ») ou oublier la phrase de conclusion avec l’unité.' },
  ];
  mEq.laws = [
    { id: 'm_eq:law0', html: '<b>Équivalence par addition/soustraction :</b> a = b ⇔ a + c = b + c.' },
    { id: 'm_eq:law1', html: '<b>Équivalence par multiplication/division :</b> pour k ≠ 0, a = b ⇔ k×a = k×b et a ÷ k = b ÷ k.' },
    { id: 'm_eq:law2', html: '<b>Contrôle final :</b> toujours substituer la solution trouvée dans l’équation de départ.' },
  ];
  mEq.formulas = [
    { id: 'm_eq:form0', html: 'ax + b = c &nbsp;⇒&nbsp; ax = c − b &nbsp;⇒&nbsp; x = (c − b) / a &nbsp;(a ≠ 0)' },
  ];
}

/* ============================================================================
 * 3. m_stat <-> m_proba : 100% strict separation
 * ========================================================================== */
{
  const mStat = getCh('m_stat');
  const mProba = getCh('m_proba');

  mStat.synth.fig = {
    $fig: 'FLOW',
    args: [
      720,
      205,
      [
        ['S', 360, 34, 'Analyser une série statistique (N valeurs)', '#2563eb'],
        ['M', 120, 146, 'Moyenne pondérée\nΣ(xᵢ × nᵢ) ÷ N\nSensible aux extrêmes', '#059669'],
        ['ME', 360, 146, 'Médiane Me\nTRIER D’ABORD !\n50 % ≤ Me ≤ 50 %', '#7c3aed'],
        ['E', 600, 146, 'Étendue E\nx_max − x_min\nMesure la dispersion', '#d97706'],
      ],
      [
        ['S', 'M', 'centre global'],
        ['S', 'ME', 'coupe en 2'],
        ['S', 'E', 'écart total'],
      ],
    ],
  };
  mStat.flashcards = [
    ['Sur 25 élèves, 10 font du sport en club : quelle est la fréquence (décimale et en %) ?', 'f = 10 ÷ 25 = 0,4, soit 40 %.'],
    ['Dans un groupe, 3 élèves ont 12, 5 ont 14 et 2 ont 9. Quelle est la moyenne pondérée ?', '(3×12 + 5×14 + 2×9) ÷ (3 + 5 + 2) = (36 + 70 + 18) ÷ 10 = 124 ÷ 10 = 12,4.'],
    ['Comment estimer la moyenne quand les données sont regroupées en classes (ex. [10 ; 20[) ?', 'On remplace chaque classe par son centre (ici 15), puis on calcule la moyenne pondérée par les effectifs.'],
    ['Quelle est la toute première étape obligatoire avant de chercher une médiane ?', 'Trier TOUTES les valeurs dans l’ordre croissant (sans oublier les répétitions !).'],
    ['Déterminer la médiane de la série : 3 ; 8 ; 5 ; 12 ; 7 ; 10.', 'Tri : 3 ; 5 ; 7 ; 8 ; 10 ; 12 (N = 6 pair). Moyenne des 3ᵉ et 4ᵉ valeurs : (7 + 8) ÷ 2 = 7,5.'],
    ['Quelle phrase officielle permet d’interpréter une médiane Me = 11,5 ?', '« Au moins 50 % des valeurs sont inférieures ou égales à 11,5 et au moins 50 % sont supérieures ou égales à 11,5. »'],
    ['Calculer l’étendue des températures : −2 °C ; 3 °C ; 5 °C ; 11 °C.', 'E = x_max − x_min = 11 − (−2) = 13 °C.'],
    ['Salaires : 1 800 ; 1 900 ; 2 000 ; 2 100 ; 12 000 €. Pourquoi la médiane est-elle plus représentative que la moyenne ?', 'La moyenne (3 960 €) est tirée vers le haut par le salaire extrême (12 000 €), alors que la médiane (2 000 €) reflète le salaire typique.'],
    ['Combien vaut toujours la somme de toutes les fréquences d’une série statistique ?', '1 (ou 100 % si elles sont exprimées en pourcentages).'],
  ];
  mStat.glossary = [
    ['Population', 'Ensemble des individus ou objets étudiés lors d’une enquête statistique.'],
    ['Caractère', 'Propriété mesurée ou observée sur chaque individu (ex. : note, taille, sport pratiqué).'],
    ['Effectif', 'Nombre d’individus correspondant à une valeur donnée (effectif total noté N).'],
    ['Fréquence', 'Quotient f = effectif ÷ effectif total, toujours compris entre 0 et 1 (ou 0 % et 100 %).'],
    ['Moyenne pondérée', 'Somme des produits (valeur × effectif) divisée par l’effectif total N.'],
    ['Médiane', 'Valeur qui partage une série ordonnée en deux groupes de même effectif (50 % en dessous, 50 % au-dessus).'],
    ['Étendue', 'Différence entre la plus grande et la plus petite valeur de la série : E = x_max − x_min.'],
  ];
  mStat.pitfalls = [
    { id: 'm_stat:pit0', html: '<b>Piège n°1 :</b> Chercher la médiane sur une série <b>non triée</b> ! Le tri par ordre croissant est TOUJOURS la première étape.' },
    { id: 'm_stat:pit1', html: '<b>Piège n°2 :</b> Diviser la moyenne pondérée par le nombre de colonnes au lieu de l’<b>effectif total N</b>.' },
    { id: 'm_stat:pit2', html: '<b>Piège n°3 :</b> Oublier le signe « − » dans l’étendue avec des négatifs : entre −4 °C et 6 °C, E = 6 − (−4) = <b>10 °C</b>.' },
  ];
  mStat.laws = [
    { id: 'm_stat:law0', html: '<b>Somme des fréquences :</b> la somme de toutes les fréquences d’une série vaut toujours 1 (ou 100 %).' },
    { id: 'm_stat:law1', html: '<b>Médiane (N impair vs pair) :</b> N impair → valeur de rang (N+1)/2 ; N pair → moyenne des rangs N/2 et N/2 + 1.' },
    { id: 'm_stat:law2', html: '<b>Esprit critique :</b> la moyenne résume la valeur globale, la médiane résiste aux valeurs extrêmes, l’étendue mesure la dispersion.' },
  ];
  mStat.formulas = [
    { id: 'm_stat:form0', html: 'fᵢ = nᵢ / N &nbsp;|&nbsp; <span style="text-decoration:overline">x</span> = (x₁n₁ + … + xₚnₚ) / N &nbsp;|&nbsp; E = x_max − x_min' },
  ];

  mProba.synth.fig = {
    $fig: 'FLOW',
    args: [
      720,
      205,
      [
        ['P', 360, 34, 'Probabilité d’un événement : toujours 0 ≤ P(A) ≤ 1', '#2563eb'],
        ['E', 125, 146, 'Équiprobabilité\nP(A) = cas favorables\n÷ issues totales', '#059669'],
        ['C', 360, 146, 'Événement contraire\nP(non A) = 1 − P(A)\n(« au moins un… »)', '#7c3aed'],
        ['F', 595, 146, 'Loi des grands nombres\nFréquence observée\n→ Probabilité théorique', '#d97706'],
      ],
      [
        ['P', 'E', 'issues égales'],
        ['P', 'C', 'complément à 1'],
        ['P', 'F', 'répétitions'],
      ],
    ],
  };
  mProba.flashcards = [
    ['Entre quels nombres se situe toujours une probabilité ? Que valent les deux extrêmes ?', 'Toujours entre 0 et 1 : P = 0 pour un événement impossible, P = 1 pour un événement certain.'],
    ['Si P(A) = 0,35, comment calculer la probabilité de l’événement contraire Ā (« non A ») ?', 'P(Ā) = 1 − P(A) = 1 − 0,35 = 0,65.'],
    ['On lance un dé équilibré à 6 faces : probabilité d’obtenir un multiple de 3 ?', 'Issues favorables : {3 ; 6} → 2 issues sur 6, soit P = 2/6 = 1/3.'],
    ['Probabilité de tirer un as dans un jeu de 32 cartes ? Et de ne PAS tirer un as ?', 'P(as) = 4/32 = 1/8 = 0,125. P(non as) = 1 − 1/8 = 7/8 = 0,875.'],
    ['Que signifie « situation d’équiprobabilité » ?', 'Toutes les issues élémentaires ont exactement la même chance de se produire (ex. : dé non truqué, boules indiscernables au toucher).'],
    ['On lance une pièce équilibrée 10 fois et on obtient 7 fois Pile. La pièce est-elle truquée ?', 'Non ! Sur un petit nombre d’essais, la fréquence fluctue. La fréquence ne se stabilise près de 0,5 que pour un très grand nombre de lancers.'],
    ['Deux événements incompatibles A et B vérifient P(A) = 0,2 et P(B) = 0,5. Que vaut P(A ou B) ?', 'Comme A et B ne peuvent pas arriver en même temps : P(A ou B) = P(A) + P(B) = 0,7.'],
    ['Une urne contient 3 boules rouges, 5 bleues et 2 vertes. Probabilité de tirer une boule NON rouge ?', 'Total = 10 boules. P(non rouge) = 1 − 3/10 = 7/10 = 0,7.'],
  ];
  mProba.glossary = [
    ['Expérience aléatoire', 'Expérience dont on connaît toutes les issues possibles sans pouvoir prévoir avec certitude laquelle se produira.'],
    ['Issue', 'Résultat élémentaire possible d’une expérience aléatoire (ex. : obtenir « 4 » avec un dé).'],
    ['Événement', 'Ensemble constitué d’une ou plusieurs issues (ex. : « obtenir un nombre pair » = {2 ; 4 ; 6}).'],
    ['Équiprobabilité', 'Situation dans laquelle toutes les issues ont la même probabilité de se réaliser.'],
    ['Événement impossible / certain', 'Impossible : ne peut jamais se réaliser (P = 0). Certain : se réalise à coup sûr (P = 1).'],
    ['Événement contraire', 'Événement noté Ā (« non A ») qui se réalise quand A ne se réalise pas : P(Ā) = 1 − P(A).'],
    ['Événements incompatibles', 'Deux événements qui ne peuvent pas se réaliser en même temps (aucune issue commune).'],
    ['Stabilisation des fréquences', 'Lorsque l’on répète un très grand nombre de fois une expérience, la fréquence observée se rapproche de la probabilité théorique.'],
  ];
  mProba.pitfalls = [
    { id: 'm_proba:pit0', html: '<b>Piège n°1 :</b> Trouver une probabilité <b>supérieure à 1</b> (ou négative) : si tu obtiens 1,4 ou −0,2, c’est forcément faux !' },
    { id: 'm_proba:pit1', html: '<b>Piège n°2 :</b> Croire qu’après 4 « Pile » de suite, « Face » a plus de chances de sortir : la pièce n’a <b>pas de mémoire</b>.' },
    { id: 'm_proba:pit2', html: '<b>Piège n°3 :</b> Utiliser la formule « favorables ÷ total » sur un dé truqué ou des secteurs inégaux sans vérifier l’équiprobabilité.' },
  ];
  mProba.laws = [
    { id: 'm_proba:law0', html: '<b>Encadrement :</b> pour tout événement A, 0 ≤ P(A) ≤ 1 (et la somme des probabilités de toutes les issues vaut 1).' },
    { id: 'm_proba:law1', html: '<b>Événement contraire :</b> P(<span style="text-decoration:overline">A</span>) = 1 − P(A).' },
    { id: 'm_proba:law2', html: '<b>Équiprobabilité :</b> P(A) = (nombre d’issues favorables à A) ÷ (nombre total d’issues).' },
  ];
  mProba.formulas = [
    { id: 'm_proba:form0', html: '0 ≤ P(A) ≤ 1 &nbsp;|&nbsp; P(<span style="text-decoration:overline">A</span>) = 1 − P(A) &nbsp;|&nbsp; P(A) = n_fav / n_total' },
  ];
}

/* ============================================================================
 * 4. m_geo (100% Thalès + Agrandissements/Réductions) <-> m4_espace (100% Solides/Volumes/Conversions/Repérage)
 * ========================================================================== */
{
  const mGeo = getCh('m_geo');
  const mEsp = getCh('m4_espace');

  // Update notion m.4.geo_vol_conv -> m4_espace
  const volConvNotion = notionsArr.find((n) => n.id === 'm.4.geo_vol_conv');
  if (volConvNotion) volConvNotion.chapterId = 'm4_espace';
  mGeo.notions = ['m.4.thales_tri', 'm.4.geo_agrand'];
  if (!mEsp.notions.includes('m.4.geo_vol_conv')) {
    mEsp.notions.push('m.4.geo_vol_conv');
  }

  // Move volume/pyramide/cone questions from m_geo to m4_espace
  const volQs = mGeo.questions.filter((q) => q.notionId === 'm.4.geo_vol_conv');
  mGeo.questions = mGeo.questions.filter((q) => q.notionId !== 'm.4.geo_vol_conv');
  for (const q of volQs) {
    q.chapterId = 'm4_espace';
    if (!mEsp.questions.some((x) => x.id === q.id)) {
      mEsp.questions.push(q);
    }
  }
  // Ensure m_geo only uses 'thales' generator (not 'vol')
  mGeo.gen = mGeo.gen.filter((g) => g !== 'vol');
  if (!mGeo.gen.includes('thales')) mGeo.gen.push('thales');

  // Remove pyramide/cone/volumes lesson blocks from m_geo (keep Thalès + Agrandissement/Réduction + Synthèse)
  mGeo.lesson = mGeo.lesson.filter(
    (b) => !/pyramide|c[ôo]ne|conversions de volumes/i.test(b.heading),
  );
  // Keep workedExamples in m_geo focused on Thalès / agrandissement (drop pyramid/cone/litre examples)
  mGeo.workedExamples = mGeo.workedExamples.filter(
    (w) => !/pyramide|c[ôo]ne|cornet|louvre|dm³|litres/i.test(w.html),
  );

  // Clean m_geo synth (dedicated synth.fig + Thalès/Agrandissement methods & rules)
  mGeo.synth.fig = {
    $fig: 'FLOW',
    args: [
      720,
      205,
      [
        ['T', 360, 34, 'Triangles emboîtés & proportionnalité des longueurs', '#2563eb'],
        ['TH', 180, 146, 'Théorème de Thalès\nSi (MN) // (BC) alors\nAM/AB = AN/AC = MN/BC', '#059669'],
        ['AR', 540, 146, 'Rapport k (agrand. / réduc.)\nLongueurs × k · Angles =\nAires × k² · Volumes × k³', '#7c3aed'],
      ],
      [
        ['T', 'TH', 'parallèles → longueur'],
        ['T', 'AR', 'échelle k'],
      ],
    ],
  };
  mGeo.synth.methods = [
    {
      id: 'm_geo:m0',
      chapterId: 'm_geo',
      subjectId: 'maths',
      notionId: 'm.4.thales_tri',
      ifAsked: 'Calculer une longueur manquante avec le théorème de Thalès',
      method: '1. Citer les hypothèses : les points A, M, B et A, N, C sont alignés et <b>(MN) // (BC)</b>.<br>2. Écrire les 3 rapports égaux en partant toujours du sommet commun A : <b>AM / AB = AN / AC = MN / BC</b>.<br>3. Remplacer par les valeurs connues et appliquer le produit en croix.',
      trap: 'Utiliser la longueur totale AB = AM + MB (jamais le morceau MB seul au dénominateur !).',
    },
    {
      id: 'm_geo:m1',
      chapterId: 'm_geo',
      subjectId: 'maths',
      notionId: 'm.4.geo_agrand',
      ifAsked: 'Déterminer une longueur, une aire ou un volume après agrandissement ou réduction de rapport k',
      method: 'Identifier le rapport <b>k = longueur image ÷ longueur initiale</b> (agrandissement si k > 1, réduction si 0 < k < 1). Multiplier les longueurs par <b>k</b>, les aires par <b>k²</b> et les volumes par <b>k³</b> ; les angles ne changent jamais.',
      trap: 'Oublier d’élever k au carré pour les aires (× k²) ou au cube pour les volumes (× k³) !',
    },
    {
      id: 'm_geo:m2',
      chapterId: 'm_geo',
      subjectId: 'maths',
      notionId: 'm.4.thales_tri',
      ifAsked: 'Prouver que deux droites sont parallèles avant d’appliquer Thalès',
      method: 'Si deux droites sont perpendiculaires à une même troisième droite (ex. deux poteaux verticaux perpendiculaires au sol), alors elles sont parallèles : on peut ensuite appliquer Thalès.',
      trap: 'Ne jamais écrire les rapports de Thalès sans avoir d’abord justifié le parallélisme.',
    },
  ];
  mGeo.synth.rules = [
    {
      kind: 'rule',
      title: 'Théorème de Thalès dans le triangle',
      body: 'Dans un triangle ABC, si M ∈ [AB], N ∈ [AC] et <b>(MN) // (BC)</b>, alors <b>AM / AB = AN / AC = MN / BC</b>.',
    },
    {
      kind: 'formula',
      title: 'Agrandissement et réduction de rapport k',
      body: 'Longueurs multipliées par <b>k</b> · Aires multipliées par <b>k²</b> · Volumes multipliés par <b>k³</b> · Mesures d’angles <b>conservées</b>.',
    },
    {
      kind: 'repere',
      title: 'Reconnaître agrandissement vs réduction',
      body: 'Si <b>k > 1</b> : agrandissement. Si <b>0 < k < 1</b> : réduction. Si <b>k = 1</b> : reproduction à l’identique.',
    },
  ];
  mGeo.flashcards = [
    ['Quelles sont les hypothèses obligatoires et l’égalité du théorème de Thalès dans le triangle ABC ?', 'M ∈ [AB], N ∈ [AC] et (MN) // (BC) ⇒ AM/AB = AN/AC = MN/BC.'],
    ['Comment prouver que (MN) // (BC) avant Thalès si l’énoncé ne le dit pas directement ?', 'Vérifier si (MN) et (BC) sont toutes deux perpendiculaires à une même droite (ex. deux verticales sur le sol horizontal).'],
    ['Dans ABC avec (MN) // (BC), on donne AM = 3 cm, MB = 6 cm et BC = 12 cm. Calculer MN.', 'Attention : AB = AM + MB = 3 + 6 = 9 cm ! Donc MN/12 = 3/9 = 1/3 ⇒ MN = 4 cm.'],
    ['Un bâton de 1,5 m projette une ombre de 2 m au moment où un arbre projette une ombre de 10 m. Hauteur de l’arbre ?', 'Rayons parallèles ⇒ H / 1,5 = 10 / 2 = 5 ⇒ H = 7,5 m.'],
    ['Quel est l’effet d’une réduction de rapport k = 1/3 sur les longueurs, les angles, les aires et les volumes ?', 'Longueurs × 1/3 ; angles inchangés ; aires × (1/3)² = 1/9 ; volumes × (1/3)³ = 1/27.'],
    ['On double la longueur et la largeur d’une photo (k = 2). Par combien son aire est-elle multipliée ?', 'Par k² = 2² = 4 (et non par 2 !).'],
    ['Un solide de volume 120 cm³ subit une réduction de rapport k = 1/2. Nouveau volume ?', 'V’ = 120 × (1/2)³ = 120 ÷ 8 = 15 cm³.'],
    ['Dans une réduction de rapport k = 0,4, un angle de 50° devient-il 20° ?', 'Non ! Un agrandissement ou une réduction conserve toujours les mesures des angles : il reste égal à 50°.'],
  ];
  mGeo.glossary = [
    ['Théorème de Thalès', 'Propriété permettant de calculer des longueurs dans un triangle coupé par une parallèle à l’un de ses côtés.'],
    ['Triangles semblables', 'Triangles ayant les mêmes angles deux à deux et des côtés proportionnels (comme AMN et ABC dans Thalès).'],
    ['Agrandissement', 'Transformation qui multiplie toutes les longueurs par un rapport k > 1 en conservant les angles.'],
    ['Réduction', 'Transformation qui multiplie toutes les longueurs par un rapport 0 < k < 1 en conservant les angles.'],
    ['Rapport d’homothétie / d’échelle k', 'Quotient k = longueur finale ÷ longueur initiale, positif et sans unité.'],
    ['Conservation des angles', 'Propriété clé : agrandir ou réduire une figure ne modifie jamais les mesures de ses angles.'],
  ];
  mGeo.pitfalls = [
    { id: 'm_geo:pit0', html: '<b>Piège n°1 :</b> Écrire AM/MB au lieu de <b>AM/AB</b> ! Les deux triangles de Thalès sont le petit (AMN) et le grand (ABC), donc toujours AB = AM + MB.' },
    { id: 'm_geo:pit1', html: '<b>Piège n°2 :</b> Multiplier les aires par k au lieu de <b>k²</b>, ou les volumes par k au lieu de <b>k³</b>.' },
    { id: 'm_geo:pit2', html: '<b>Piège n°3 :</b> Croire que les angles grandissent quand on agrandit une figure : un angle droit reste toujours 90° !' },
  ];
}

/* ============================================================================
 * 5. m_prop (100% Proportionnalité + Pourcentages + CM) <-> m4_grandeurs (100% Vitesses + Durées + Échelles + Grandeurs composées)
 * ========================================================================== */
{
  const mProp = getCh('m_prop');
  const mGrand = getCh('m4_grandeurs');

  // Re-anchor notions cleanly
  const setNotionChapter = (nid, cid) => {
    const n = notionsArr.find((x) => x.id === nid);
    if (n) n.chapterId = cid;
  };
  setNotionChapter('m.4.prop_4e', 'm_prop');
  setNotionChapter('m.4.prop_pct', 'm_prop');
  setNotionChapter('m.4.grand_evol', 'm_prop');
  setNotionChapter('m.4.prop_dur', 'm4_grandeurs');
  setNotionChapter('m.4.prop_vit', 'm4_grandeurs');
  setNotionChapter('m.4.grand_ech', 'm4_grandeurs');
  setNotionChapter('m.4.grand_comp', 'm4_grandeurs');

  mProp.notions = ['m.4.prop_4e', 'm.4.prop_pct', 'm.4.grand_evol'];
  mGrand.notions = ['m.4.prop_dur', 'm.4.prop_vit', 'm.4.grand_ech', 'm.4.grand_comp'];

  // Move speed/dur/scale questions from m_prop -> m4_grandeurs, and pct/evol/prop4 questions from m4_grandeurs -> m_prop
  const propMoveToGrand = mProp.questions.filter(
    (q) =>
      q.notionId === 'm.4.prop_dur' ||
      q.notionId === 'm.4.prop_vit' ||
      /échelle|carte/i.test(q.prompt),
  );
  const propMoveIds = new Set(propMoveToGrand.map((q) => q.id));
  mProp.questions = mProp.questions.filter((q) => !propMoveIds.has(q.id));

  const grandMoveToProp = mGrand.questions.filter(
    (q) =>
      q.notionId === 'm.4.prop_4e' ||
      q.notionId === 'm.4.prop_pct' ||
      q.notionId === 'm.4.grand_evol',
  );
  const grandMoveIds = new Set(grandMoveToProp.map((q) => q.id));
  mGrand.questions = mGrand.questions.filter((q) => !grandMoveIds.has(q.id));

  for (const q of propMoveToGrand) {
    q.chapterId = 'm4_grandeurs';
    if (/échelle|carte/i.test(q.prompt)) q.notionId = 'm.4.grand_ech';
    if (!mGrand.questions.some((x) => x.id === q.id)) mGrand.questions.push(q);
  }
  for (const q of grandMoveToProp) {
    q.chapterId = 'm_prop';
    if (!mProp.questions.some((x) => x.id === q.id)) mProp.questions.push(q);
  }

  mProp.gen = ['prop4', 'pct'];
  mGrand.gen = ['dur', 'speed'];

  // Swap synth.fig: CM flow belongs to m_prop, dedicated Grandeurs flow belongs to m4_grandeurs
  const cmFig = mGrand.synth.fig;
  if (cmFig) mProp.synth.fig = cmFig;
  mGrand.synth.fig = {
    $fig: 'FLOW',
    args: [
      720,
      205,
      [
        ['G', 360, 34, 'Grandeurs composées, vitesses, durées & échelles', '#2563eb'],
        ['V', 120, 146, 'Vitesse & Durées\nv = d ÷ t · ×3,6\n1 h = 60 min', '#059669'],
        ['E', 360, 146, 'Échelle 1 / N\nd_plan ÷ d_réelle\n(même unité !)', '#7c3aed'],
        ['C', 600, 146, 'Quotients & Produits\nρ = m/V · Débit V/t\nÉnergie E = P × t', '#d97706'],
      ],
      [
        ['G', 'V', 'mouvement'],
        ['G', 'E', 'cartes & plans'],
        ['G', 'C', 'physique & conso'],
      ],
    ],
  };

  // Filter lesson blocks cleanly between m_prop and m4_grandeurs
  mProp.lesson = mProp.lesson.filter(
    (b) => !/vitesse|dur[ée]es|sexag[ée]simal|[ée]chelle/i.test(b.heading),
  );
  mGrand.lesson = mGrand.lesson.filter(
    (b) => !/pourcentage|coefficient multiplicateur|bijouterie/i.test(b.heading),
  );

  // Clean methods, rules, flashcards & glossary for m_prop
  mProp.synth.methods = [
    {
      id: 'm_prop:m0',
      chapterId: 'm_prop',
      subjectId: 'maths',
      notionId: 'm.4.prop_4e',
      ifAsked: 'Calculer une quatrième proportionnelle (produit en croix) ou reconnaître la proportionnalité sur un graphique',
      method: 'Dans un tableau de proportionnalité, on utilise le <b>produit en croix</b> : x = (b × c) ÷ a. Sur un graphique, une situation est proportionnelle si et seulement si tous les points sont <b>alignés avec l’origine (0 ; 0)</b>.',
      trap: 'Des points alignés sur une droite qui ne passe PAS par l’origine (0 ; 0) ne représentent pas une proportionnalité !',
    },
    {
      id: 'm_prop:m1',
      chapterId: 'm_prop',
      subjectId: 'maths',
      notionId: 'm.4.prop_pct',
      ifAsked: 'Appliquer une hausse ou une baisse en pourcentage (coefficient multiplicateur)',
      method: 'Augmenter de t % revient à multiplier par <b>CM = 1 + t/100</b>. Baisser de t % revient à multiplier par <b>CM = 1 − t/100</b>.<br><i>Ex. : +15 % → × 1,15 ; −20 % → × 0,80.</i>',
      trap: 'Deux évolutions successives se MULTIPLIENT (× CM₁ × CM₂) et ne s’additionnent jamais : −20 % puis +20 % donne × 0,80 × 1,20 = × 0,96 (−4 %).',
    },
    {
      id: 'm_prop:m2',
      chapterId: 'm_prop',
      subjectId: 'maths',
      notionId: 'm.4.grand_evol',
      ifAsked: 'Retrouver un prix initial avant remise/hausse ou calculer un taux d’évolution',
      method: 'Pour retrouver la valeur initiale, on <b>divise</b> par le coefficient multiplicateur : <b>V_initiale = V_finale ÷ CM</b>. Pour trouver un taux d’évolution : <b>t = (V_finale − V_initiale) ÷ V_initiale × 100</b>.',
      trap: 'Pour annuler une baisse de 20 %, on divise par 0,80 (on n’ajoute JAMAIS 20 % au prix soldé !).',
    },
  ];
  mProp.synth.rules = [
    { kind: 'rule', title: 'Reconnaissance graphique & produit en croix', body: 'Proportionnalité ⇔ points <b>alignés avec l’origine (0 ; 0)</b>. Quatrième proportionnelle : <b>x = (b × c) ÷ a</b>.' },
    { kind: 'formula', title: 'Coefficients multiplicateurs (CM)', body: 'Hausse de t % : <b>× (1 + t/100)</b> · Baisse de t % : <b>× (1 − t/100)</b>.' },
    { kind: 'rule', title: 'Évolutions successives & retour à l’initial', body: 'Évolutions successives : <b>CM_global = CM₁ × CM₂</b>. Retour à l’initial : <b>V_init = V_fin ÷ CM</b>.' },
  ];
  mProp.flashcards = [
    ['Comment reconnaître graphiquement une situation de proportionnalité ?', 'Les points sont alignés sur une droite passant par l’origine O(0 ; 0).'],
    ['3 kg de pommes coûtent 7,50 €. Combien coûtent 5 kg ?', 'Produit en croix (ou prix unitaire 2,50 €/kg) : 5 × 7,50 ÷ 3 = 12,50 €.'],
    ['Par quel coefficient multiplie-t-on un prix pour l’augmenter de 15 % ? Pour le baisser de 20 % ?', 'Hausse +15 % → × 1,15. Baisse −20 % → × 0,80.'],
    ['Un prix de 100 € baisse de 20 %, puis augmente de 20 %. Revient-il à 100 € ?', 'Non ! 100 × 0,80 × 1,20 = 96 € (baisse globale de 4 %).'],
    ['Un article coûte 60 € TTC avec une TVA de 20 %. Comment retrouver le prix HT ?', 'On divise par 1,20 : 60 ÷ 1,20 = 50 € HT (ne jamais retirer 20 % de 60 € !).'],
    ['Après une remise de 20 %, une bague coûte 78,40 €. Quel était son prix initial ?', 'V_init = 78,40 ÷ 0,80 = 98 €.'],
    ['Un pendentif passe de 28 € à 21 €. Quel est le pourcentage de remise ?', '(21 − 28) ÷ 28 = −7 ÷ 28 = −0,25, soit une baisse de 25 %.'],
    ['Un prix subit deux hausses successives de +20 %. Quelle est la hausse globale ?', '1,20 × 1,20 = 1,44, soit +44 % (et non +40 % !).'],
  ];
  mProp.glossary = [
    ['Coefficient de proportionnalité', 'Nombre constant par lequel on multiplie la 1ʳᵉ ligne d’un tableau pour obtenir la 2ᵉ ligne.'],
    ['Quatrième proportionnelle', 'Quatrième nombre manquant dans un tableau de proportionnalité à 4 cases, trouvé par produit en croix.'],
    ['Produit en croix', 'Dans un tableau de proportionnalité (a, b / c, x), on a a × x = b × c, donc x = (b × c) ÷ a.'],
    ['Pourcentage', 'Fraction de dénominateur 100 : p % d’une quantité Q vaut (p/100) × Q.'],
    ['Coefficient multiplicateur', 'Nombre CM = 1 ± t/100 par lequel on multiplie une valeur pour appliquer directement une hausse ou une baisse.'],
    ['Taux d’évolution', 'Variation relative exprimée en % : t = (V_finale − V_initiale) ÷ V_initiale × 100.'],
    ['Évolutions successives', 'Enchaînement de plusieurs hausses/baisses : le coefficient global est le PRODUIT des coefficients multiplicateurs.'],
  ];

  // Clean methods, rules, flashcards & glossary for m4_grandeurs
  mGrand.synth.methods = [
    {
      id: 'm4_grandeurs:m0',
      chapterId: 'm4_grandeurs',
      subjectId: 'maths',
      notionId: 'm.4.prop_vit',
      ifAsked: 'Calculer une vitesse, une distance ou une durée et convertir km/h ↔ m/s',
      method: 'Utiliser <b>v = d ÷ t</b> (donc d = v × t et t = d ÷ v) en convertissant d’abord les durées en heures décimales (ex. 1 h 30 min = 1,5 h). Passerelle : <b>m/s × 3,6 = km/h</b> et <b>km/h ÷ 3,6 = m/s</b>.',
      trap: 'Ne jamais écrire 1 h 30 = 1,30 h ! 30 min = 30 ÷ 60 = 0,5 h, donc 1 h 30 = 1,5 h.',
    },
    {
      id: 'm4_grandeurs:m1',
      chapterId: 'm4_grandeurs',
      subjectId: 'maths',
      notionId: 'm.4.prop_dur',
      ifAsked: 'Convertir une durée entre heures-minutes (base 60) et heures décimales (base 10)',
      method: 'Heures-minutes → décimal : on divise les minutes par 60 (2 h 45 min = 2 + 45/60 = 2,75 h). Décimal → heures-minutes : on multiplie la partie décimale par 60 (2,4 h = 2 h + 0,4×60 min = 2 h 24 min).',
      trap: 'Oublier que 1 heure contient 60 minutes (et non 100 minutes !).',
    },
    {
      id: 'm4_grandeurs:m2',
      chapterId: 'm4_grandeurs',
      subjectId: 'maths',
      notionId: 'm.4.grand_ech',
      ifAsked: 'Exploiter une échelle de carte ou de plan 1 / N',
      method: '<b>Échelle = distance sur le plan ÷ distance réelle</b> exprimées dans la <b>MÊME UNITÉ</b>. Sur une carte au 1/25 000, 1 cm représente 25 000 cm = 250 m.',
      trap: 'Mélanger cm sur le plan et km en réalité sans convertir dans la même unité !',
    },
    {
      id: 'm4_grandeurs:m3',
      chapterId: 'm4_grandeurs',
      subjectId: 'maths',
      notionId: 'm.4.grand_comp',
      ifAsked: 'Calculer une grandeur quotient (débit, masse volumique) ou produit (énergie en kWh)',
      method: '<b>Grandeur quotient :</b> on divise deux grandeurs (masse volumique ρ = m ÷ V, débit D = V ÷ t). <b>Grandeur produit :</b> on multiplie deux grandeurs (énergie E = P × t avec P en kW et t en h → E en kWh).',
      trap: 'Pour E en kWh, bien convertir la puissance de W en kW (÷ 1 000) et le temps en heures décimales !',
    },
  ];
  mGrand.synth.rules = [
    { kind: 'formula', title: 'Vitesse moyenne & passerelle 3,6', body: '<b>v = d ÷ t</b> · d = v × t · t = d ÷ v. Conversion : <b>1 m/s = 3,6 km/h</b>.' },
    { kind: 'rule', title: 'Conversions de durées (base 60)', body: '<b>1 h = 60 min = 3 600 s</b>. Ex. : 15 min = 0,25 h ; 30 min = 0,5 h ; 45 min = 0,75 h.' },
    { kind: 'formula', title: 'Échelle d’une carte ou d’un plan', body: '<b>e = d_plan ÷ d_réelle</b> (dans la même unité). Réduction si e < 1, agrandissement si e > 1.' },
    { kind: 'formula', title: 'Grandeurs quotients vs produits', body: 'Quotients : <b>ρ = m ÷ V</b> (kg/m³), <b>D = V ÷ t</b> (L/s). Produits : <b>E = P × t</b> (kWh).' },
  ];
  mGrand.flashcards = [
    ['Convertir 2 h 45 min en heures décimales.', '2 + 45 ÷ 60 = 2,75 h.'],
    ['Convertir 2,4 h en heures et minutes.', '2 h + (0,4 × 60) min = 2 h 24 min.'],
    ['Un TGV parcourt 450 km en 1 h 30 min. Quelle est sa vitesse moyenne ?', '1 h 30 = 1,5 h → v = 450 ÷ 1,5 = 300 km/h.'],
    ['Comment passer des m/s aux km/h et pourquoi le facteur vaut-il 3,6 ?', 'On multiplie par 3,6 car 1 m/s = 3 600 m/h = 3,6 km/h. Ex. : 20 m/s = 72 km/h.'],
    ['Sur une carte à l’échelle 1/25 000, quelle distance réelle représentent 4 cm ?', '4 × 25 000 cm = 100 000 cm = 1 000 m = 1 km.'],
    ['Comment savoir à partir d’une échelle si c’est une réduction ou un agrandissement ?', 'Échelle < 1 (ex. 1/400 000) : réduction. Échelle > 1 (ex. × 50 au microscope) : agrandissement.'],
    ['Un four de puissance 3 500 W chauffe pendant 1 h 30 min. Quelle énergie consomme-t-il en kWh ?', 'P = 3,5 kW et t = 1,5 h → E = 3,5 × 1,5 = 5,25 kWh.'],
    ['Le bois de sapin a une masse volumique de 450 kg/m³. Masse d’une poutre de 0,2 m³ ?', 'm = ρ × V = 450 × 0,2 = 90 kg.'],
    ['Une pompe a un débit de 0,04 m³/min. Quel volume en litres débite-t-elle en 5 min ?', '0,04 m³ = 40 L/min → en 5 min : 40 × 5 = 200 L.'],
  ];
  mGrand.glossary = [
    ['Vitesse moyenne', 'Grandeur quotient reliant distance parcourue et durée : v = d ÷ t (en km/h ou m/s).'],
    ['Heure décimale', 'Durée exprimée en heures avec virgule (base 10) : 1 h 30 min = 1,5 h.'],
    ['Système sexagésimal', 'Système de mesure du temps en base 60 : 1 h = 60 min et 1 min = 60 s.'],
    ['Échelle', 'Quotient (distance sur le dessin) ÷ (distance réelle) dans la même unité.'],
    ['Grandeur quotient', 'Grandeur obtenue en divisant deux grandeurs : vitesse (km/h), débit (L/min), masse volumique (kg/m³).'],
    ['Grandeur produit', 'Grandeur obtenue en multipliant deux grandeurs : aire (m²), énergie électrique (kWh).'],
    ['Masse volumique', 'Quotient ρ = masse ÷ volume, caractérisant la densité d’un matériau.'],
    ['Débit volumique', 'Quotient D = volume ÷ temps mesurant la quantité de fluide qui s’écoule par unité de temps.'],
  ];
}

// Re-index ALL Maths methods sequentially (${ch.id}:m${idx}) and verify workedExampleId & notionId
for (const ch of maths.chapters) {
  const weIds = new Set((ch.workedExamples || []).map((w) => w.id));
  const notionSet = new Set(ch.notions || []);
  (ch.synth?.methods || []).forEach((m, idx) => {
    m.id = `${ch.id}:m${idx}`;
    m.chapterId = ch.id;
    m.subjectId = 'maths';
    if (m.workedExampleId && !weIds.has(m.workedExampleId)) {
      delete m.workedExampleId;
    }
    if (m.notionId && !notionSet.has(m.notionId)) {
      m.notionId = ch.defaultNotion;
    }
  });
}

// Sync fading.json and paper-pencil.json notionId/methodId for moved notions
const chMap = new Map(maths.chapters.map((c) => [c.id, c]));
for (const list of [fadingArr, ppArr]) {
  for (const item of list) {
    if (item.subjectId !== 'maths') continue;
    const ch = chMap.get(item.chapterId);
    if (!ch) continue;
    if (!ch.notions.includes(item.notionId)) {
      item.notionId = ch.defaultNotion;
    }
    const validM = (ch.synth?.methods || []).some((m) => m.id === item.methodId);
    if (!validM && ch.synth?.methods?.[0]) {
      item.methodId = ch.synth.methods[0].id;
    }
  }
}

// Write maths.json, notions.json, fading.json, paper-pencil.json
fs.writeFileSync(mathsPath, JSON.stringify(maths, null, 2) + '\n');
fs.writeFileSync(notionsPath, JSON.stringify(notionsDoc, null, 2) + '\n');
fs.writeFileSync(fadingPath, JSON.stringify(fadingDoc, null, 2) + '\n');
fs.writeFileSync(ppPath, JSON.stringify(ppDoc, null, 2) + '\n');

// Recompute meta.json exact sub-collection counts across all 8 subjects
const subjects = ['maths', 'fr', 'phys', 'svt', 'hg', 'en', 'es', 'tech'];
let totalChapters = 0;
let totalQuestions = 0;
let totalFlashcards = 0;
let totalGlossary = 0;
let totalTimeline = 0;
let totalDsts = 0;
let totalWidgets = 0;
let totalMethods = 0;
let totalRules = 0;
let totalWorkedExamples = 0;
let totalPitfalls = 0;
let totalLaws = 0;
let totalFormulas = 0;
let totalLessonBlocks = 0;

for (const s of subjects) {
  const d = JSON.parse(fs.readFileSync(path.join(DATA_DIR, `${s}.json`), 'utf8'));
  totalChapters += d.chapters.length;
  for (const ch of d.chapters) {
    totalQuestions += (ch.questions || []).length;
    totalFlashcards += (ch.flashcards || []).length;
    totalGlossary += (ch.glossary || []).length;
    totalTimeline += (ch.timeline || []).length;
    totalDsts += (ch.dsts || []).length;
    totalLessonBlocks += (ch.lesson || []).length;
    totalWidgets += (ch.lesson || []).filter((b) => Boolean(b.widget)).length;
    totalMethods += (ch.synth?.methods || []).length;
    totalRules += (ch.synth?.rules || []).length;
    totalWorkedExamples += (ch.workedExamples || []).length;
    totalPitfalls += (ch.pitfalls || []).length;
    totalLaws += (ch.laws || []).length;
    totalFormulas += (ch.formulas || []).length;
  }
}

const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
if (meta.counts) {
  meta.counts.chapters = totalChapters;
  meta.counts.questions = totalQuestions;
  meta.counts.flashcards = totalFlashcards;
  meta.counts.glossary = totalGlossary;
  meta.counts.timeline = totalTimeline;
  meta.counts.dsts = totalDsts;
  meta.counts.widgets = totalWidgets;
  meta.counts.methods = totalMethods;
  meta.counts.rules = totalRules;
  meta.counts.workedExamples = totalWorkedExamples;
  meta.counts.pitfalls = totalPitfalls;
  meta.counts.laws = totalLaws;
  meta.counts.formulas = totalFormulas;
  meta.counts.lessonBlocks = totalLessonBlocks;
}
fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n');

console.log('Polish Boundaries V5 complete:', {
  totalChapters,
  totalQuestions,
  totalFlashcards,
  totalGlossary,
  totalDsts,
  totalWidgets,
  totalMethods,
  totalRules,
});
