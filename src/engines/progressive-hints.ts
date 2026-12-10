import { stripHtml } from '../core/sanitize';
import type { CanonicalQuestion, Chapter, MethodItem, SubjectId } from '../core/types';

/**
 * Domain-specific 2-level progressive hints for procedural generators.
 * Level 1: strategy / method orientation (what to look for).
 * Level 2: formula / key step or classic trap (without leaking the numerical/textual answer).
 */
const GENERATOR_HINT_BANK: Readonly<Record<string, readonly [string, string]>> = {
  // Maths
  rel_add: [
    'Repère d’abord les signes de chaque terme avant de calculer.',
    'Deux nombres de même signe s’additionnent en gardant le signe ; de signes contraires, on soustrait les distances à zéro et on garde le signe du plus grand.',
  ],
  rel_mul: [
    'Détermine le signe du résultat avant de multiplier ou diviser les valeurs absolues.',
    'Règle des signes : un nombre pair de facteurs négatifs donne +, un nombre impair donne −.',
  ],
  rel_prio: [
    'Identifie les priorités opératoires : parenthèses, puis multiplications/divisions, puis additions/soustractions.',
    'Effectue les calculs étape par étape de gauche à droite au même niveau de priorité, sans oublier les signes devant chaque terme.',
  ],
  frac_add: [
    'Pour additionner ou soustraire des fractions, mets-les d’abord au même dénominateur.',
    'Garde le dénominateur commun, additionne ou soustrais les numérateurs, puis simplifie si possible.',
  ],
  frac_mul: [
    'Pour multiplier deux fractions, multiplie numérateurs entre eux et dénominateurs entre eux (pour diviser, multiplie par l’inverse).',
    'Pense à simplifier avant ou après la multiplication pour obtenir une fraction irréductible.',
  ],
  frac_cmp: [
    'Compare les deux fractions en les mettant au même dénominateur ou en comparant à 1.',
    'Attention aux nombres négatifs : plus la distance à zéro est grande, plus le nombre est petit.',
  ],
  pow_calc: [
    'Traduis la puissance en produit répété (ou en inverse si l’exposant est négatif).',
    'Attention aux parenthèses : (−a)² est positif, tandis que −a² garde le signe moins devant.',
  ],
  pow_rules: [
    'Vérifie si les puissances ont la même base ou le même exposant pour choisir la bonne règle.',
    'Rappel : aᵐ × aⁿ = aᵐ⁺ⁿ, aᵐ / aⁿ = aᵐ⁻ⁿ et (aᵐ)ⁿ = aᵐˣⁿ.',
  ],
  sci: [
    'L’écriture scientifique s’écrit a × 10ⁿ avec 1 ≤ a < 10.',
    'Compte de combien de rangs tu déplaces la virgule : décalage vers la gauche → exposant positif, vers la droite → exposant négatif.',
  ],
  lit_dev: [
    'Utilise la distributivité simple k(a + b) = ka + kb en faisant attention au signe de chaque terme.',
    'Développe chaque produit séparément puis réduis les termes de même nature (x², x, constantes).',
  ],
  lit_dbl: [
    'Applique la double distributivité : chaque terme de la première parenthèse multiplie chaque terme de la seconde.',
    'Vérifie bien les signes des 4 produits obtenus, puis regroupe les termes en x², en x et les constantes.',
  ],
  lit_eval: [
    'Remplace chaque lettre par sa valeur numérique en ajoutant des parenthèses autour des nombres négatifs.',
    'Respecte les priorités opératoires : d’abord les puissances, puis les multiplications, enfin les additions/soustractions.',
  ],
  lit_fact: [
    'Cherche un facteur commun (nombre, lettre ou expression) présent dans tous les termes.',
    'Mets ce facteur commun devant une parenthèse, puis vérifie en redéveloppant mentalement.',
  ],
  eq1: [
    'Isole l’inconnue x d’un côté du signe = en appliquant la même opération aux deux membres.',
    'Regroupe d’abord les constantes d’un côté, puis divise par le coefficient de x (et vérifie ta solution).',
  ],
  eq2: [
    'Regroupe tous les termes en x dans le membre de gauche et les nombres seuls dans le membre de droite.',
    'Réduis chaque membre jusqu’à obtenir ax = b, puis divise par a (attention au signe lors du passage de l’autre côté).',
  ],
  pyth_hyp: [
    'Vérifie que le triangle est rectangle et repère l’hypoténuse (le côté opposé à l’angle droit).',
    'Applique hypoténuse² = côté₁² + côté₂², puis n’oublie pas la racine carrée à la fin !',
  ],
  pyth_side: [
    'Repère quel côté est l’hypoténuse : ici tu cherches un côté de l’angle droit, pas l’hypoténuse.',
    'Calcule côté² = hypoténuse² − autre_côté² (soustraction !), puis prends la racine carrée.',
  ],
  pyth_rec: [
    'Identifie d’abord le plus grand côté du triangle : c’est le seul candidat possible pour l’hypoténuse.',
    'Compare séparément (plus grand côté)² et la somme des carrés des deux autres côtés : s’ils sont égaux, le triangle est rectangle (réciproque).',
  ],
  sqrt_enc: [
    'Cherche les deux carrés parfaits consécutifs qui encadrent le nombre sous la racine.',
    'Si n² < x < (n + 1)², alors n < √x < n + 1.',
  ],
  prop4: [
    'Organise les grandeurs dans un tableau de proportionnalité en alignant les mêmes unités.',
    'Utilise le produit en croix ou le coefficient de proportionnalité pour trouver la quatrième proportionnelle.',
  ],
  pct: [
    'Identifie si l’on te demande une part (t % de V) ou une évolution (augmentation / réduction).',
    'Pour une hausse de t %, multiplie par (1 + t/100) ; pour une baisse de t %, multiplie par (1 − t/100).',
  ],
  dur: [
    'Attention : les durées sont en base 60 (1 h = 60 min), pas en base 100 !',
    'Convertis les minutes en fraction d’heure (min ÷ 60) ou convertis tout en minutes avant de calculer.',
  ],
  speed: [
    'Repère les unités demandées (km/h ou m/s) et vérifie la cohérence entre distance et durée.',
    'Formule clé : v = d / t, donc d = v × t et t = d / v (pense aux conversions de minutes en heures décimales).',
  ],
  stat_mean: [
    'Pour une moyenne pondérée, chaque valeur compte autant de fois que son effectif.',
    'Calcule somme(valeur × effectif) puis divise par l’effectif total (pas par le nombre de colonnes !).',
  ],
  stat_med: [
    'Commence toujours par ranger toutes les valeurs dans l’ordre croissant.',
    'Si l’effectif N est impair, la médiane est la valeur centrale ; si N est pair, c’est la moyenne des deux valeurs centrales.',
  ],
  stat_et: [
    'Repère la valeur maximale et la valeur minimale de la série (pas les effectifs !).',
    'Formule : étendue = valeur maximale − valeur minimale.',
  ],
  proba: [
    'Compte le nombre d’issues favorables et le nombre total d’issues équiprobables.',
    'Formule : P(événement) = (nombre de cas favorables) / (nombre de cas possibles), toujours compris entre 0 et 1.',
  ],
  thales: [
    'Vérifie les conditions de Thalès : points alignés dans le même ordre et deux droites parallèles.',
    'Écris l’égalité des trois rapports en partant toujours du sommet commun (petit triangle / grand triangle), puis fais un produit en croix.',
  ],
  trigo_calc: [
    'Dans le triangle rectangle, identifie l’hypoténuse et le côté adjacent à l’angle aigu considéré.',
    'Formule du cosinus : cos(angle) = côté adjacent / hypoténuse (vérifie que ta calculatrice est en degrés).',
  ],
  vol: [
    'Identifie d’abord la nature du solide (prisme/cylindre vs pyramide/cône) pour savoir s’il faut diviser par 3.',
    'Pyramide ou cône : V = (Aire de la base × hauteur) ÷ 3 ; vérifie que toutes les longueurs sont dans la même unité.',
  ],
  vol_sphere_scale: [
    'Repère le coefficient d’agrandissement ou de réduction k (rapport des longueurs).',
    'Attention aux puissances : les longueurs sont multipliées par k, les aires par k² et les volumes par k³.',
  ],
  angle_tri: [
    'Rappelle-toi les propriétés des angles : la somme des angles d’un triangle vaut toujours 180°.',
    'Dans un triangle isocèle, les deux angles à la base sont égaux ; dans un quadrilatère, la somme vaut 360°.',
  ],
  area_fig: [
    'Choisis la bonne formule d’aire selon la figure (rectangle, triangle, parallélogramme ou disque).',
    'Pour un triangle : (base × hauteur) ÷ 2 ; pour un disque : π × r² (ne confonds pas rayon et diamètre !).',
  ],
  scratch_trace: [
    'Suis l’exécution du script bloc par bloc en notant dans un petit tableau la valeur de chaque variable.',
    'Compte précisément le nombre d’itérations de la boucle « répéter » et applique chaque mise à jour dans l’ordre exact.',
  ],
  arith_pgcd_prime: [
    'Décompose chaque entier en produit de facteurs premiers (en testant 2, 3, 5, 7, 11…).',
    'Pour un PGCD, multiplie les facteurs premiers communs affectés de leur plus petit exposant ; un nombre premier n’a que 1 et lui-même comme diviseurs.',
  ],
  dec_op: [
    'Aligne soigneusement les virgules (pour une addition/soustraction) ou repère le décalage de rangs pour ×10, ×100, ×1 000.',
    'Estime un ordre de grandeur avant et après le calcul pour vérifier la position exacte de la virgule.',
  ],
  fonct_aff: [
    'Rappelle la forme d’une fonction affine f(x) = ax + b (ou linéaire f(x) = ax si b = 0) et repère ce qui est donné.',
    'Le coefficient directeur vaut a = (f(x₂) − f(x₁)) / (x₂ − x₁), et l’ordonnée à l’origine b se lit en x = 0.',
  ],
  fonct_img_ant: [
    'Distingue bien l’image (on calcule f(x) en remplaçant x par le nombre donné) de l’antécédent (on résout f(x) = y).',
    'Pour trouver un antécédent, pose l’équation f(x) = valeur cible et isole x étape par étape.',
  ],
  lit_id_rem: [
    'Reconnais la structure de l’expression : carré d’une somme (a + b)², carré d’une différence (a − b)² ou différence de deux carrés a² − b².',
    'Identifie a et b sans oublier le double produit ±2ab dans (a ± b)² = a² ± 2ab + b², et a² − b² = (a − b)(a + b).',
  ],
  proba_2step: [
    'Représente l’expérience à deux épreuves par un arbre de probabilités ou un tableau à double entrée.',
    'Le long d’un chemin de l’arbre, on multiplie les probabilités ; si plusieurs chemins conviennent, on additionne leurs probabilités.',
  ],

  // Physique-Chimie
  ph_conv: [
    'Repère le préfixe de l’unité de départ et de l’unité d’arrivée (milli = 10⁻³, kilo = 10³).',
    '1 A = 1 000 mA et 1 V = 1 000 mV : vérifie si le nombre doit devenir plus grand ou plus petit.',
  ],
  ph_deriv: [
    'Observe si le circuit est en série (une seule boucle) ou en dérivation (plusieurs branches avec des nœuds).',
    'Loi des nœuds en dérivation : I_principale = I₁ + I₂ ; en série, l’intensité est la même partout.',
  ],
  ph_tension: [
    'Identifie le type de circuit : en série les tensions s’ajoutent, en dérivation elles sont égales.',
    'Loi d’additivité en série : U_générateur = U₁ + U₂ ; en dérivation : U_générateur = U₁ = U₂.',
  ],
  ph_ohm: [
    'Identifie les deux grandeurs connues parmi U (V), R (Ω) et I (A), et convertis d’abord les mA en A.',
    'Loi d’Ohm : U = R × I, donc I = U / R et R = U / I.',
  ],
  ph_rho: [
    'Vérifie les unités de masse (g ou kg) et de volume (cm³, mL ou L) avant de diviser.',
    'Formule de la masse volumique : ρ = m / V (attention : 1 mL = 1 cm³ et 1 L = 1 000 mL).',
  ],
  ph_light: [
    'Identifie la vitesse du signal (lumière ≈ 300 000 km/s, son dans l’air ≈ 340 m/s) et harmonise les unités.',
    'Utilise d = v × t (pour un écho/aller-retour, pense à diviser la distance ou le temps par 2 !).',
  ],
  ph_poids: [
    'Ne confonds pas la masse m (en kg, invariable) et le poids P (en N, dépend de l’astre).',
    'Formule : P = m × g (sur Terre, g ≈ 9,8 ou 10 N/kg ; pense à convertir les grammes en kg).',
  ],
  ph_ec: [
    'Vérifie les unités SI avant de calculer : la masse m en kilogrammes (kg) et la vitesse v en mètres par seconde (m/s).',
    'Applique Ec = ½ × m × v² (attention : seul v est au carré, et pense à diviser les km/h par 3,6 pour obtenir des m/s).',
  ],
  ph_ph_ion: [
    'Repère si la question porte sur l’échelle de pH (acide < 7, neutre = 7, basique > 7) ou sur un test de reconnaissance d’ion.',
    'Associe chaque réactif (nitrate d’argent ou soude) à la couleur caractéristique du précipité formé, sans confondre les ions métalliques.',
  ],
  ph_puiss: [
    'Identifie les grandeurs connues parmi puissance P (W), tension U (V), intensité I (A) ou énergie E (J ou Wh) et durée t.',
    'Utilise P = U × I (d’où I = P / U) et E = P × t en veillant à la cohérence des unités (W × s = J ; kW × h = kWh).',
  ],

  // Technologie
  tech_chaine: [
    'Demande-toi d’abord si le constituant gère des signaux et des ordres (chaîne d’information) ou de la puissance physique (chaîne d’énergie).',
    'Suis le flux logique : source d’énergie, pilotage du passage, changement de forme d’énergie, puis transmission mécanique finale.',
  ],
  tech_algo: [
    'Repère les tests conditionnels (Si … Alors … Sinon …) et évalue d’abord si la condition est vraie ou fausse.',
    'Suis uniquement la branche validée par la condition, en mettant à jour les variables étape par étape.',
  ],
  tech_bin: [
    'Écris les puissances de 2 de droite à gauche : 128, 64, 32, 16, 8, 4, 2, 1.',
    'Additionne les puissances de 2 correspondant aux bits égaux à 1 (ou soustrais la plus grande puissance possible pour convertir vers le binaire).',
  ],

  // Français & Langues
  frconj: [
    'Identifie le groupe du verbe, le temps demandé et la personne du sujet.',
    'Vérifie le radical (attention aux irréguliers) puis la terminaison exacte du temps demandé.',
  ],
  frval: [
    'Identifie d’abord le mode et le temps exact du verbe, puis repère les adverbes ou connecteurs qui éclairent le contexte.',
    'Demande-toi quelle nuance apporte ce temps dans la phrase : ancrage chronologique, durée relative, degré de certitude ou intention du locuteur.',
  ],
  frgram: [
    'Distingue bien la nature (classe grammaticale : nom, adjectif, pronom…) de la fonction (rôle dans la phrase : sujet, COD, COI, CC…).',
    'Pose les questions clés autour du verbe (qui fait l’action ? quoi ? à qui ? où/quand/comment ?) pour vérifier la fonction.',
  ],
  connectors: [
    'Repère la relation logique entre les deux idées : cause, conséquence, opposition, but ou addition.',
    'Vérifie quel connecteur exprime précisément cette nuance logique et s’il s’insère grammaticalement dans la phrase.',
  ],
  vocab: [
    'Identifie le thème et la catégorie grammaticale attendue (nom, verbe, adjectif ou expression) à partir du contexte.',
    'Élimine les faux-amis éventuels et vérifie l’orthographe exacte (articles, accents ou prépositions usuelles).',
  ],
  enirr: [
    'Identifie si l’on te demande le prétérit (2e colonne) ou le participe passé (3e colonne).',
    'Relie ce verbe à sa famille sonore (ex. -ew/-own, -ought, i/a/u) pour retrouver la forme exacte.',
  ],
  enirr_ctx: [
    'Repère les marqueurs temporels (yesterday, ago → prétérit ; since, for, already, yet → present perfect).',
    'Avec have/has + participe passé (present perfect), utilise la 3e colonne ; au récit passé daté, utilise le prétérit (2e colonne).',
  ],
  engram: [
    'Repère d’abord le sujet, le marqueur de temps et le type de phrase (affirmative, négative ou interrogative).',
    'Vérifie l’auxiliaire approprié (do/does/did, be, have/has, will, modal) et la forme du verbe qui suit.',
  ],
  en_false_friends: [
    'Méfie-toi de la ressemblance visuelle avec un mot français : relis le contexte de la phrase anglaise.',
    'Cherche le vrai sens anglais dans cette situation concrète plutôt que la traduction littérale.',
  ],
  esconj: [
    'Identifie le groupe du verbe (-ar, -er, -ir), le temps demandé et la personne du sujet.',
    'Vérifie s’il s’agit d’un verbe à diphtongue (e→ie, o→ue) ou d’un irrégulier au radical avant d’ajouter la terminaison.',
  ],
  esgram: [
    'Repère les indices de contexte : identité/caractéristique durable (ser) vs état/localisation (estar), ou cause/moyen (por) vs but/destinataire (para).',
    'Vérifie aussi l’accord en genre et en nombre ainsi que les prépositions obligatoires.',
  ],
  es_false_friends: [
    'Méfie-toi de la ressemblance avec un mot français : appuie-toi sur le sens global de la phrase espagnole.',
    'Recherche la traduction espagnole authentique dans ce contexte plutôt que le calque littéral du français.',
  ],
  tlorder: [
    'Replace chaque événement dans sa grande période historique (XVIIIe siècle, Révolution, Empire, XIXe siècle).',
    'Appuie-toi sur les dates repères majeures (1789, 1804, 1848, 1870) pour ordonner les événements sans hésiter.',
  ],
  tldate: [
    'Situe d’abord le siècle et le régime politique correspondant à cet événement.',
    'Relie l’événement à une date repère proche du chapitre pour retrouver l’année exacte.',
  ],
  gloss: [
    'Relis attentivement la définition pour repérer les mots-clés propres à ce chapitre.',
    'Élimine d’abord les notions qui appartiennent à un autre mécanisme ou une autre famille du cours.',
  ],
  gldef: [
    'Décompose le terme (préfixe, racine, contexte du chapitre) pour retrouver son sens précis.',
    'Compare les propositions en vérifiant quel élément caractéristique distingue vraiment ce terme.',
  ],
};

const SUBJECT_FALLBACK_HINTS: Readonly<Record<SubjectId, readonly [string, string]>> = {
  maths: [
    'Identifie les données chiffrées utiles de l’énoncé et nomme la propriété ou le théorème du chapitre à appliquer.',
    'Pose le calcul ou l’équation étape par étape, puis vérifie l’ordre de grandeur, le signe et l’unité de ton résultat.',
  ],
  phys: [
    'Repère les grandeurs physiques données, leurs unités, et la loi expérimentale du chapitre qui les relie.',
    'Convertis toutes les données dans les bonnes unités avant d’appliquer la relation et vérifie la cohérence du résultat.',
  ],
  svt: [
    'Observe précisément les données, le schéma ou l’expérience décrits dans l’énoncé avant de conclure.',
    'Relie l’observation à la notion biologique ou géologique du chapitre (cause → mécanisme → conséquence).',
  ],
  tech: [
    'Repère la fonction technique attendue et le sous-système concerné (information, énergie, réseau ou programme).',
    'Vérifie le sens de circulation de l’information ou de l’énergie et élimine les réponses incompatibles avec le cahier des charges.',
  ],
  fr: [
    'Relis la phrase ou le passage en repérant le verbe conjugué, les connecteurs et les indices de contexte.',
    'Vérifie la règle de grammaire, de conjugaison ou d’analyse littéraire propre au chapitre avant de trancher.',
  ],
  hg: [
    'Situe d’abord la question dans le temps (période/repère) ou dans l’espace (acteurs, territoires, flux).',
    'Appuie-toi sur les notions clés du chapitre (causes, acteurs majeurs, conséquences) pour écarter les pièges.',
  ],
  en: [
    'Repère les indices de temps, le sujet et le registre de la phrase anglaise avant de choisir.',
    'Vérifie l’auxiliaire, la forme verbale (prétérit, participe passé, -ing) ou le faux-ami éventuel.',
  ],
  es: [
    'Repère le sujet, le marqueur temporel et le sens global de la phrase espagnole.',
    'Vérifie la terminaison verbale, les accords et les distinctions clés du chapitre (ser/estar, por/para, temps du passé).',
  ],
};

const SUP_CHAR_MAP: Readonly<Record<string, string>> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '−': '⁻',
  '(': '⁽',
  ')': '⁾',
  a: 'ᵃ',
  b: 'ᵇ',
  e: 'ᵉ',
  k: 'ᵏ',
  m: 'ᵐ',
  n: 'ⁿ',
  p: 'ᵖ',
  r: 'ʳ',
  s: 'ˢ',
  x: 'ˣ',
};

const SUB_CHAR_MAP: Readonly<Record<string, string>> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '−': '₋',
  i: 'ᵢ',
  n: 'ₙ',
};

function toUnicodeScript(inner: string, map: Readonly<Record<string, string>>): string | null {
  let out = '';
  for (const ch of inner) {
    const mapped = map[ch];
    if (!mapped) return null;
    out += mapped;
  }
  return out;
}

export function cleanHintText(raw: string): string {
  const withScripts = String(raw ?? '')
    .replace(/<sup>([^<]+)<\/sup>/gi, (_m, inner: string) => {
      const trimmed = inner.trim();
      if (!trimmed) return '';
      return toUnicodeScript(trimmed, SUP_CHAR_MAP) ?? `^(${trimmed})`;
    })
    .replace(/<sub>([^<]+)<\/sub>/gi, (_m, inner: string) => {
      const trimmed = inner.trim();
      if (!trimmed) return '';
      return toUnicodeScript(trimmed, SUB_CHAR_MAP) ?? `_${trimmed}`;
    });
  return stripHtml(withScripts).replace(/\s+/g, ' ').trim();
}

const ABBREV_WORD_BEFORE_DOT_RE =
  /(?:^|;\s*)\d{1,2}$|(?<![\p{L}\p{N}_])(?:ex|cf|env|etc|fig|vol|approx|min|max|moy|hab|av|ap|p|n|m|mme|dr|st|ste)$/iu;
const INITIAL_BEFORE_DOT_RE = /(?<![\p{L}\p{N}_])[A-Z]$/u;

function isAbbrevBeforeDot(prefix: string): boolean {
  return ABBREV_WORD_BEFORE_DOT_RE.test(prefix) || INITIAL_BEFORE_DOT_RE.test(prefix);
}

export function extractFirstCompleteSentence(text: string): string {
  let parenDepth = 0;
  let guillemetDepth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === '(') parenDepth += 1;
    else if (ch === ')' && parenDepth > 0) parenDepth -= 1;
    else if (ch === '«') guillemetDepth += 1;
    else if (ch === '»' && guillemetDepth > 0) guillemetDepth -= 1;
    else if ((ch === '.' || ch === '!' || ch === '?') && parenDepth === 0 && guillemetDepth === 0) {
      const next = text[i + 1];
      const atBoundary = next === undefined || /\s/.test(next);
      if (!atBoundary) continue;
      if (ch === '.') {
        const prefix = text.slice(0, i);
        if (isAbbrevBeforeDot(prefix)) continue;
      }
      const candidate = text.slice(0, i + 1).trim();
      if (candidate.length >= 16 && !/:\s*\d+\.$/.test(candidate)) {
        return candidate;
      }
    }
  }
  return text.trim();
}

function closeOrTrimUnbalancedParens(text: string): string {
  let depth = 0;
  let firstUnclosedIdx = -1;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') {
      if (depth === 0) firstUnclosedIdx = i;
      depth += 1;
    } else if (text[i] === ')' && depth > 0) {
      depth -= 1;
      if (depth === 0) firstUnclosedIdx = -1;
    }
  }
  if (depth > 0 && firstUnclosedIdx > 20) {
    return text.slice(0, firstUnclosedIdx).replace(/[\s,;:\-–—]+$/, '').trim();
  }
  return text;
}

function truncateHint(text: string, maxLen = 220): string {
  if (text.length <= maxLen) return text;
  const windowText = text.slice(0, maxLen);
  for (let i = windowText.length - 1; i >= 60; i -= 1) {
    const ch = windowText[i]!;
    if (
      (ch === '.' || ch === '!' || ch === '?') &&
      !isAbbrevBeforeDot(windowText.slice(0, i))
    ) {
      const candidate = closeOrTrimUnbalancedParens(windowText.slice(0, i + 1).trim());
      if (candidate.length >= 40) return candidate;
    }
  }
  const lastSpace = windowText.lastIndexOf(' ');
  const sliced = closeOrTrimUnbalancedParens(
    (lastSpace > 60 ? windowText.slice(0, lastSpace) : windowText).trim(),
  ).replace(/[\s,;:\-–—]+$/, '');
  return `${sliced}…`;
}

export type HintQuestionInput = Pick<
  CanonicalQuestion,
  | 'type'
  | 'answer'
  | 'opts'
  | 'items'
  | 'choices'
  | 'gaps'
  | 'tier'
  | 'subjectId'
  | 'notionId'
  | 'hints'
  | 'hint'
> & { gen?: string };

const FR_SHORT_STOPWORDS = new Set([
  'de',
  'la',
  'le',
  'du',
  'un',
  'en',
  'et',
  'ou',
  'au',
  'à',
  'a',
  'ce',
  'se',
  'ne',
  'sa',
  'ma',
  'ta',
  'il',
  'on',
  'si',
  'ni',
  'par',
  'sur',
  'des',
  'les',
  'une',
  'est',
  'son',
  'ses',
  'aux',
  'qui',
  'que',
  'pas',
]);

const TF_VERDICT_RE =
  /\b(?:c['’]est\s+(?:vrai|faux)|r[ée]ponse\s*[:=]\s*(?:vrai|faux)|affirmation\s+(?:est\s+)?(?:vraie|fausse)|est\s+donc\s+(?:vrai|faux|vraie|fausse))\b/i;

function normLeakText(raw: string): string {
  return cleanHintText(raw)
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesTextToken(normHint: string, rawToken: string): boolean {
  const tok = normLeakText(rawToken);
  if (tok.length < 2) return false;
  const esc = escapeRegex(tok);
  if (tok.length <= 3) {
    if (FR_SHORT_STOPWORDS.has(tok)) {
      const quotedOrArrowed = new RegExp(
        `(?:[«"']\\s*${esc}\\s*[»"']|(?:→|=|más|menos)\\s+${esc}(?![\\p{L}\\p{N}_]))`,
        'u',
      );
      return quotedOrArrowed.test(normHint);
    }
    const bounded = new RegExp(`(?<![\\p{L}\\p{N}_])${esc}(?![\\p{L}\\p{N}_])`, 'u');
    return bounded.test(normHint);
  }
  const bounded = new RegExp(`(?<![\\p{L}\\p{N}_])${esc}(?![\\p{L}\\p{N}_])`, 'u');
  return bounded.test(normHint);
}

function matchesNumericToken(normHint: string, rawNum: string): boolean {
  const clean = normLeakText(rawNum);
  if (clean.length < 2) return false;
  const variants = new Set([clean, clean.replace('.', ','), clean.replace(',', '.')]);
  for (const v of variants) {
    if (!v) continue;
    const esc = escapeRegex(v);
    const re = new RegExp(`(?<![0-9.,])${esc}(?![0-9.,])`);
    if (re.test(normHint)) return true;
  }
  return false;
}

export function answerTokensForLeakCheck(
  q: Pick<CanonicalQuestion, 'type' | 'answer' | 'opts' | 'items' | 'choices' | 'gaps'>,
): string[] {
  const out: string[] = [];
  if (q.type === 'qcm' && Array.isArray(q.opts)) {
    const idx = Number(q.answer);
    if (Number.isInteger(idx) && idx >= 0 && idx < q.opts.length) {
      const opt = normLeakText(q.opts[idx]!);
      if (opt.length >= 2) out.push(opt);
    }
  } else if (q.type === 'multi' && Array.isArray(q.opts) && Array.isArray(q.answer)) {
    for (const rawIdx of q.answer) {
      const idx = Number(rawIdx);
      if (Number.isInteger(idx) && idx >= 0 && idx < q.opts.length) {
        const opt = normLeakText(q.opts[idx]!);
        if (opt.length >= 2) out.push(opt);
      }
    }
  } else if (q.type === 'text') {
    const arr = Array.isArray(q.answer) ? q.answer : [q.answer];
    for (const item of arr) {
      const s = normLeakText(String(item ?? ''));
      if (s.length >= 2) out.push(s);
    }
  } else if (q.type === 'num') {
    const s = normLeakText(String(q.answer ?? ''));
    if (s.length >= 2) out.push(s);
  } else if (q.type === 'cloze' && q.gaps && typeof q.gaps === 'object') {
    for (const gap of Object.values(q.gaps)) {
      if (!gap) continue;
      const answers = Array.isArray(gap.answer) ? gap.answer : [gap.answer];
      for (const a of answers) {
        const s = normLeakText(String(a ?? ''));
        if (s.length >= 2) out.push(s);
      }
    }
  } else if (q.type === 'match') {
    if (Array.isArray(q.items)) {
      for (const item of q.items) {
        if (Array.isArray(item) && typeof item[1] === 'string') {
          const r = normLeakText(item[1]);
          if (r.length >= 3) out.push(r);
        }
      }
    }
    if (Array.isArray(q.answer)) {
      for (const a of q.answer) {
        const r = normLeakText(String(a ?? ''));
        if (r.length >= 3) out.push(r);
      }
    }
  } else if (q.type === 'order' && Array.isArray(q.items)) {
    for (const item of q.items) {
      if (typeof item === 'string') {
        const s = normLeakText(item);
        if (s.length >= 4) out.push(s);
      }
    }
  }
  return [...new Set(out)];
}

/**
 * Checks whether a candidate hint leaks the final answer of any graded question type
 * (`qcm`, `text`, `num`, `multi`, `match`, `order`, `tf`, `cloze`).
 */
export function hintLeaksAnswer(
  q: Pick<CanonicalQuestion, 'type' | 'answer' | 'opts' | 'items' | 'choices' | 'gaps'>,
  hint: string,
): boolean {
  const normHint = normLeakText(hint);
  if (!normHint) return false;

  if (q.type === 'tf') {
    return TF_VERDICT_RE.test(normHint);
  }

  if (q.type === 'num') {
    const s = String(q.answer ?? '').trim();
    return matchesNumericToken(normHint, s);
  }

  if (q.type === 'match') {
    const rightAnswers = new Set<string>();
    if (Array.isArray(q.items)) {
      for (const item of q.items) {
        if (Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string') {
          const left = normLeakText(item[0]);
          const right = normLeakText(item[1]);
          if (right.length >= 4) rightAnswers.add(right);
          if (
            left.length >= 4 &&
            right.length >= 3 &&
            matchesTextToken(normHint, left) &&
            matchesTextToken(normHint, right)
          ) {
            return true;
          }
        }
      }
    }
    if (Array.isArray(q.answer)) {
      for (const a of q.answer) {
        const r = normLeakText(String(a ?? ''));
        if (r.length >= 4) rightAnswers.add(r);
      }
    }
    let matchedRights = 0;
    for (const r of rightAnswers) {
      if (matchesTextToken(normHint, r)) matchedRights += 1;
      if (matchedRights >= 2) return true;
    }
    return false;
  }

  if (q.type === 'order') {
    if (!Array.isArray(q.items)) return false;
    const distinctItems = new Set<string>();
    for (const item of q.items) {
      if (typeof item === 'string') {
        const s = normLeakText(item);
        if (s.length >= 4) distinctItems.add(s);
      }
    }
    let matchedItems = 0;
    for (const item of distinctItems) {
      if (matchesTextToken(normHint, item)) matchedItems += 1;
      if (matchedItems >= 2) return true;
    }
    return false;
  }

  const tokens = answerTokensForLeakCheck(q);
  return tokens.some((tok) => matchesTextToken(normHint, tok));
}

/**
 * Returns domain-specific 2-level progressive hints for a generator spec (e.g. `pyth_hyp`, `frconj:imparfait`).
 */
export function getGeneratorProgressiveHints(spec: string): [string, string] | undefined {
  const cleanSpec = (spec || '').trim();
  if (!cleanSpec) return undefined;
  const baseName = cleanSpec.split(':')[0] ?? cleanSpec;
  const entry = Object.hasOwn(GENERATOR_HINT_BANK, cleanSpec)
    ? GENERATOR_HINT_BANK[cleanSpec]
    : Object.hasOwn(GENERATOR_HINT_BANK, baseName)
      ? GENERATOR_HINT_BANK[baseName]
      : undefined;
  if (!entry) return undefined;
  return [entry[0], entry[1]];
}

/**
 * Resolves up to 2 distinct, progressive, non-leaking hints for a question.
 * - Uses authored `question.hints` / `question.hint` first (filtered against answer leaks when ensuring 2 levels).
 * - For Tier 3–4 or Mode Défi questions (or when `ensureTwoLevels` is true),
 *   synthesizes missing level(s) cleanly from the linked `MethodItem`, chapter cues,
 *   or subject fallback without ever leaking the final answer.
 */
export function resolveProgressiveHints(
  question: HintQuestionInput,
  opts: {
    chapter?: Chapter | null;
    method?: MethodItem | null;
    ensureTwoLevels?: boolean;
  } = {},
): string[] {
  const shouldEnsureTwo = Boolean(opts.ensureTwoLevels || question.tier >= 3);
  const hints: string[] = [];

  const pushUnique = (raw: string | undefined) => {
    if (!raw) return;
    const cleaned = truncateHint(cleanHintText(raw));
    if (cleaned.length < 8) return;
    const norm = cleaned.toLowerCase();
    if (!hints.some((h) => h.toLowerCase() === norm)) {
      hints.push(cleaned);
    }
  };

  const pushSafe = (raw: string | undefined) => {
    if (!raw || hints.length >= 2) return;
    const cleaned = truncateHint(cleanHintText(raw));
    if (cleaned.length < 8) return;
    if (hintLeaksAnswer(question, cleaned)) return;
    pushUnique(cleaned);
  };

  if (Array.isArray(question.hints)) {
    for (const h of question.hints) {
      if (typeof h === 'string') {
        if (shouldEnsureTwo) pushSafe(h);
        else pushUnique(h);
      }
      if (hints.length >= 2) break;
    }
  }
  if (hints.length < 2 && typeof question.hint === 'string') {
    if (shouldEnsureTwo) pushSafe(question.hint);
    else pushUnique(question.hint);
  }

  if (!shouldEnsureTwo || hints.length >= 2) {
    return hints.slice(0, 2);
  }

  // 1. Generator-specific hints if present
  if (question.gen) {
    const genHints = getGeneratorProgressiveHints(question.gen);
    if (genHints) {
      pushSafe(genHints[0]);
      pushSafe(genHints[1]);
    }
  }

  // 2. Method-based progressive cues (strictly aligned with notionId; no blind methods[0] mismatch)
  const methods = opts.chapter?.synth.methods ?? [];
  const method =
    opts.method ??
    methods.find((m) => m.notionId && m.notionId === question.notionId) ??
    (methods.length === 1 || !question.notionId || !methods[0]?.notionId ? methods[0] : undefined);

  if (method && hints.length < 2) {
    if (hints.length === 0 && method.ifAsked) {
      const cleanedAsked = cleanHintText(method.ifAsked);
      if (cleanedAsked) {
        pushSafe(/[.!?]$/.test(cleanedAsked) ? cleanedAsked : `${cleanedAsked}.`);
      }
    }
    if (hints.length < 2 && method.trap) {
      pushSafe(cleanHintText(method.trap));
    }
    if (hints.length < 2 && method.method) {
      let firstSentence = extractFirstCompleteSentence(cleanHintText(method.method));
      if (firstSentence.length > 220) {
        let semiCut = -1;
        for (let i = 0, p = 0, g = 0; i < firstSentence.length && i <= 219; i += 1) {
          const ch = firstSentence[i]!;
          if (ch === '(') p += 1;
          else if (ch === ')' && p > 0) p -= 1;
          else if (ch === '«') g += 1;
          else if (ch === '»' && g > 0) g -= 1;
          else if (ch === ';' && p === 0 && g === 0 && i >= 20) semiCut = i;
        }
        const clause = semiCut > 0 ? firstSentence.slice(0, semiCut).trim() : '';
        firstSentence = clause ? (/[.!?]$/.test(clause) ? clause : `${clause}.`) : '';
      }
      if (firstSentence && firstSentence.length <= 220 && !/:\s*\d+\.$/.test(firstSentence)) {
        pushSafe(firstSentence);
      }
    }
  }

  // 3. Subject-level pedagogical fallback (guaranteed 2 distinct, non-leaking levels)
  const subFallback =
    typeof question.subjectId === 'string' && Object.hasOwn(SUBJECT_FALLBACK_HINTS, question.subjectId)
      ? (SUBJECT_FALLBACK_HINTS[question.subjectId] ?? SUBJECT_FALLBACK_HINTS.maths)
      : SUBJECT_FALLBACK_HINTS.maths;
  pushUnique(subFallback[0]);
  pushUnique(subFallback[1]);

  return hints.slice(0, 2);
}
