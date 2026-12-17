import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../src/data/grades/4e');

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, relPath), 'utf8'));
}

function writeJson(relPath, obj) {
  fs.writeFileSync(path.join(DATA_DIR, relPath), JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

function countSvgAstInValue(val) {
  let count = 0;
  if (!val || typeof val !== 'object') return 0;
  if (Array.isArray(val)) {
    for (const item of val) count += countSvgAstInValue(item);
    return count;
  }
  if (typeof val.$fig === 'string') return 1;
  for (const v of Object.values(val)) count += countSvgAstInValue(v);
  return count;
}

function ensureWidget(chapter, widgetDescriptor, preferredBlockIndex = 0) {
  if (!Array.isArray(chapter.lesson) || chapter.lesson.length === 0) return;
  const alreadyHas = chapter.lesson.some(
    (b) => b.widget && b.widget.id === widgetDescriptor.id && JSON.stringify(b.widget) === JSON.stringify(widgetDescriptor),
  );
  if (alreadyHas) return;
  // Find first lesson block without a widget, starting near preferredBlockIndex
  const idx =
    chapter.lesson[preferredBlockIndex] && !chapter.lesson[preferredBlockIndex].widget
      ? preferredBlockIndex
      : chapter.lesson.findIndex((b) => !b.widget);
  if (idx >= 0) {
    chapter.lesson[idx].widget = widgetDescriptor;
  } else {
    chapter.lesson[0].widget = widgetDescriptor;
  }
}

function appendRigorousBlockIfMissing(chapter, block) {
  if (!Array.isArray(chapter.lesson)) chapter.lesson = [];
  if (chapter.lesson.some((b) => b.heading === block.heading)) return;
  chapter.lesson.push(block);
}

// ---------------------------------------------------------------------------
// 1. Load datasets
// ---------------------------------------------------------------------------
const mathsPack = readJson('maths.json');
const frPack = readJson('fr.json');
const physPack = readJson('phys.json');
const svtPack = readJson('svt.json');
const hgPack = readJson('hg.json');
const enPack = readJson('en.json');
const esPack = readJson('es.json');
const techPack = readJson('tech.json');
const notions = readJson('notions.json');
const fading = readJson('enrichment/fading.json');
const paperPencil = readJson('enrichment/paper-pencil.json');
const meta = readJson('meta.json');

// ---------------------------------------------------------------------------
// 2. Maths Chapter Splits (m_rel -> m_rel + m_frac, m_lit -> m_lit + m_eq, m_stat -> m_stat + m_proba)
// ---------------------------------------------------------------------------

function splitMathsChapters() {
  const chs = mathsPack.chapters;

  // --- A. Split m_rel -> m_rel (Relatifs) + m_frac (Fractions) ---
  if (!chs.some((c) => c.id === 'm_frac')) {
    const mRelIdx = chs.findIndex((c) => c.id === 'm_rel');
    const orig = structuredClone(chs[mRelIdx]);

    const fracQuestions = orig.questions
      .filter((q) => q.notionId === 'm.4.frac_ops' || /fraction|inverse|quotient|dénominateur/i.test(q.prompt))
      .map((q) => ({ ...q, chapterId: 'm_frac', notionId: 'm.4.frac_ops' }));
    const fracQIds = new Set(fracQuestions.map((q) => q.id));
    const relQuestions = orig.questions.filter((q) => !fracQIds.has(q.id));

    const relExamples = orig.workedExamples.filter((w) => w.lessonIndex <= 2);
    const fracExamples = orig.workedExamples
      .filter((w) => w.lessonIndex >= 3)
      .map((w, i) => ({
        ...w,
        id: `m_frac:ex${i}`,
        chapterId: 'm_frac',
        lessonIndex: Math.max(0, w.lessonIndex - 3),
      }));

    const mRel = {
      ...orig,
      title: 'Nombres relatifs : opérations et priorités',
      theme: 'Nombres et calculs',
      notions: ['m.4.rel_add_sub', 'm.4.rel_mul_div', 'm.4.rel_prio'],
      defaultNotion: 'm.4.rel_add_sub',
      gen: ['rel_add', 'rel_mul', 'rel_prio'],
      lesson: [
        ...orig.lesson.slice(0, 3),
        {
          heading: 'Démonstration de la règle des signes, cas particuliers et rédaction DST',
          html: `<div class="law"><b>Pourquoi (−) × (−) = (+) ?</b> Par distributivité : (−3) × [5 + (−5)] = (−3) × 0 = 0. Or (−3) × 5 = −15, donc (−3) × (−5) doit compenser −15 et vaut nécessairement <b>+15</b>.</div>
<p><b>Cas particuliers à maîtriser en 4e :</b></p>
<ul>
  <li><b>Signe « − » devant une parenthèse</b> : −(−7) = +7 et −(3 − 8) = −(−5) = +5.</li>
  <li><b>Produit de plusieurs facteurs</b> : compte le nombre de facteurs négatifs (pair → positif ; impair → négatif).</li>
  <li><b>Piège des carrés</b> : (−5)<sup>2</sup> = +25 mais −5<sup>2</sup> = −(5 × 5) = −25 !</li>
</ul>
<div class="ok"><b>Rédaction attendue au contrôle :</b> une seule égalité par ligne, en soulignant l’opération prioritaire à chaque étape :<br>A = −4 + 3 × (−6) = −4 + (−18) = <b>−22</b>.</div>`,
          checkpoint: {
            question: 'Que vaut l’expression −3² + (−3)² ?',
            options: ['0', '18', '−18'],
            answer: 0,
            explanation: '−3² = −(3×3) = −9, tandis que (−3)² = (−3)×(−3) = +9. Leur somme vaut −9 + 9 = 0.',
          },
        },
      ],
      workedExamples: relExamples,
      questions: relQuestions,
      synth: {
        ...orig.synth,
        rules: [
          orig.synth.rules[0],
          orig.synth.rules[1],
          {
            kind: 'rule',
            title: 'Priorités opératoires',
            body: '1. Parenthèses les plus intérieures · 2. Puissances · 3. Multiplications et divisions (de gauche à droite) · 4. Additions et soustractions.',
          },
          {
            kind: 'repere',
            title: 'Signe d’un produit à plusieurs facteurs',
            body: 'Nombre <b>pair</b> de facteurs négatifs → <b>+</b> · Nombre <b>impair</b> de facteurs négatifs → <b>−</b>.',
          },
        ],
        methods: [
          orig.synth.methods[0],
          {
            id: 'm_rel:m1',
            chapterId: 'm_rel',
            subjectId: 'maths',
            notionId: 'm.4.rel_add_sub',
            ifAsked: 'Additionner ou soustraire plusieurs nombres relatifs',
            method: '1. Transformer chaque soustraction en addition de l’opposé.<br>2. Regrouper les positifs ensemble et les négatifs ensemble.<br>3. Conclure avec le signe du groupe le plus grand en distance à zéro.',
            trap: 'Ne pas appliquer la règle des signes « moins par moins égale plus » à une addition : (−5) + (−3) = −8, pas +8 !',
          },
          {
            id: 'm_rel:m2',
            chapterId: 'm_rel',
            subjectId: 'maths',
            notionId: 'm.4.rel_mul_div',
            ifAsked: 'Déterminer rapidement le signe d’un produit ou quotient complexe',
            method: '1. Compter uniquement les facteurs négatifs.<br>2. Écrire le signe global devant le calcul.<br>3. Multiplier ou diviser ensuite les distances à zéro.',
            trap: 'Confondre (−4)² = +16 et −4² = −16.',
          },
          {
            id: 'm_rel:m3',
            chapterId: 'm_rel',
            subjectId: 'maths',
            notionId: 'm.4.rel_prio',
            ifAsked: 'Rédiger un enchaînement d’opérations au DST',
            method: '1. Repérer les parenthèses et les produits prioritaires.<br>2. Recopier les termes non calculés à leur place exacte sur chaque ligne.<br>3. Vérifier le signe final par ordre de grandeur.',
            trap: 'Effectuer une addition avant une multiplication placée à sa droite (ex. 5 − 2 × 3 ≠ 3 × 3).',
          },
        ],
      },
    };

    const mFrac = {
      ...structuredClone(orig),
      id: 'm_frac',
      title: 'Fractions : opérations, simplification et problèmes',
      theme: 'Nombres et calculs',
      notions: ['m.4.frac_ops'],
      defaultNotion: 'm.4.frac_ops',
      tagToNotion: { Fractions: 'm.4.frac_ops' },
      gen: ['frac_add', 'frac_mul', 'frac_cmp'],
      lesson: [
        ...orig.lesson.slice(3),
        {
          heading: 'Simplification irréductible, signe négatif et rédaction au contrôle',
          html: `<div class="law"><b>Fractions égales et simplification :</b> Pour tous entiers a, b ≠ 0 et k ≠ 0, <span class="frac"><span>a × k</span><span>b × k</span></span> = <span class="frac"><span>a</span><span>b</span></span>. Une fraction est <b>irréductible</b> lorsque le numérateur et le dénominateur n’ont aucun diviseur commun autre que 1.</div>
<div class="warn"><b>Cas particuliers et pièges classiques :</b>
<ul>
  <li><b>Zéro n’a pas d’inverse</b> : on ne peut jamais diviser par 0.</li>
  <li><b>Signe « − »</b> : <span class="frac"><span>−a</span><span>b</span></span> = <span class="frac"><span>a</span><span>−b</span></span> = −<span class="frac"><span>a</span><span>b</span></span>, mais <span class="frac"><span>−a</span><span>−b</span></span> = +<span class="frac"><span>a</span><span>b</span></span>.</li>
  <li><b>Simplifier AVANT de multiplier</b> évite les grands nombres et les erreurs de calcul mental !</li>
</ul></div>
<div class="ok"><b>Rédaction DST :</b> <span class="frac"><span>3</span><span>4</span></span> ÷ <span class="frac"><span>−9</span><span>8</span></span> = <span class="frac"><span>3</span><span>4</span></span> × <span class="frac"><span>8</span><span>−9</span></span> = −<span class="frac"><span>3 × 4 × 2</span><span>4 × 3 × 3</span></span> = <b>−<span class="frac"><span>2</span><span>3</span></span></b>.</div>`,
          checkpoint: {
            question: 'Pour diviser une fraction par −3/5, on multiplie cette fraction par :',
            options: ['−5/3', '3/5', '+5/3'],
            answer: 0,
            explanation: 'L’inverse de −3/5 garde le même signe négatif et échange numérateur et dénominateur : −5/3.',
          },
        },
      ],
      workedExamples: fracExamples,
      questions: fracQuestions,
      dsts: [],
      synth: {
        rules: [
          orig.synth.rules[2],
          orig.synth.rules[3],
          {
            kind: 'rule',
            title: 'Mettre au même dénominateur (+ et −)',
            body: 'On ne peut additionner ou soustraire que des parts de même taille : on choisit le plus petit multiple commun (PPCM) des dénominateurs.',
          },
          {
            kind: 'formula',
            title: 'Division de fractions',
            body: 'Diviser par un nombre non nul revient à multiplier par son <b>inverse</b> : (a/b) ÷ (c/d) = (a/b) × (d/c).',
          },
        ],
        methods: [
          {
            ...orig.synth.methods[1],
            id: 'm_frac:m0',
            chapterId: 'm_frac',
            notionId: 'm.4.frac_ops',
            workedExampleId: fracExamples[0]?.id,
          },
          {
            ...orig.synth.methods[2],
            id: 'm_frac:m1',
            chapterId: 'm_frac',
            notionId: 'm.4.frac_ops',
            workedExampleId: fracExamples[1]?.id,
          },
          {
            ...orig.synth.methods[3],
            id: 'm_frac:m2',
            chapterId: 'm_frac',
            notionId: 'm.4.frac_ops',
          },
          {
            id: 'm_frac:m3',
            chapterId: 'm_frac',
            subjectId: 'maths',
            notionId: 'm.4.frac_ops',
            ifAsked: 'Simplifier une fraction complexe jusqu’à sa forme irréductible',
            method: '1. Gérer le signe global en premier.<br>2. Décomposer numérateur et dénominateur en produits de petits facteurs (2, 3, 5, 7…).<br>3. Barrer les facteurs communs et vérifier qu’il n’en reste plus.',
            trap: 'Ne jamais « barrer » un terme dans une addition : (3 + 5)/3 ≠ 5 ! On ne simplifie que des facteurs d’un produit.',
          },
        ],
        fig: orig.synth.fig,
      },
    };

    chs.splice(mRelIdx, 1, mRel, mFrac);

    // Remap m.4.frac_ops in notions.json
    for (const n of notions) {
      if (n.id === 'm.4.frac_ops') n.chapterId = 'm_frac';
    }
  }

  // --- B. Split m_lit -> m_lit (Calcul littéral) + m_eq (Équations) ---
  if (!chs.some((c) => c.id === 'm_eq')) {
    const mLitIdx = chs.findIndex((c) => c.id === 'm_lit');
    const orig = structuredClone(chs[mLitIdx]);

    const eqQuestions = orig.questions
      .filter(
        (q) =>
          q.notionId === 'm.4.lit_eq' ||
          q.notionId === 'm.4.lit_prob' ||
          /équation|résoudre|solution/i.test(q.prompt),
      )
      .map((q) => ({
        ...q,
        chapterId: 'm_eq',
        notionId: q.notionId === 'm.4.lit_prob' ? 'm.4.lit_prob' : 'm.4.lit_eq',
      }));
    const eqQIds = new Set(eqQuestions.map((q) => q.id));
    const litQuestions = orig.questions.filter((q) => !eqQIds.has(q.id));

    const litExamples = orig.workedExamples.filter((w) => w.lessonIndex <= 3);
    const eqExamples = orig.workedExamples
      .filter((w) => w.lessonIndex >= 4)
      .map((w, i) => ({
        ...w,
        id: `m_eq:ex${i}`,
        chapterId: 'm_eq',
        lessonIndex: Math.max(0, w.lessonIndex - 4),
      }));

    const mLit = {
      ...orig,
      title: 'Calcul littéral : développer, réduire et factoriser',
      theme: 'Nombres et calculs',
      notions: ['m.4.lit_red_dev', 'm.4.lit_fact'],
      defaultNotion: 'm.4.lit_red_dev',
      gen: ['lit_dev', 'lit_dbl', 'lit_eval', 'lit_fact'],
      lesson: [
        ...orig.lesson.slice(0, 4),
        {
          heading: 'Preuves algébriques, double distributivité et pièges de signes',
          html: `<div class="law"><b>Double distributivité :</b> Pour tous nombres a, b, c, d :<br><b>(a + b)(c + d) = ac + ad + bc + bd</b>. On trace mentalement 4 flèches et on réduit ensuite les termes en x², en x et constants.</div>
<div class="warn"><b>Attention aux 3 erreurs les plus fréquentes en 4e :</b>
<ul>
  <li><b>Confondre somme et produit</b> : x + x = 2x mais x × x = x².</li>
  <li><b>Signe « − » devant une parenthèse</b> : 5 − (2x − 3) = 5 − 2x <b>+ 3</b> = 8 − 2x.</li>
  <li><b>Tester un exemple ne prouve pas</b> : pour prouver qu’une égalité est toujours vraie, on développe et réduit chaque membre avec la lettre x ; un seul contre-exemple suffit par contre à prouver qu’elle est fausse !</li>
</ul></div>`,
          checkpoint: {
            question: 'Quelle est la forme développée et réduite de 5 − 2(x − 3) ?',
            options: ['11 − 2x', '−1 − 2x', '3x − 9'],
            answer: 0,
            explanation: '−2 × x = −2x et −2 × (−3) = +6, donc 5 − 2x + 6 = 11 − 2x.',
          },
        },
      ],
      workedExamples: litExamples,
      questions: litQuestions,
      synth: {
        ...orig.synth,
        rules: [
          orig.synth.rules[0],
          orig.synth.rules[1],
          orig.synth.rules[3],
          {
            kind: 'rule',
            title: 'Factoriser par facteur commun',
            body: 'ka + kb = k(a + b). Si le facteur commun apparaît seul, on fait apparaître « × 1 » : 4x + 4 = 4(x + 1).',
          },
        ],
        methods: [
          orig.synth.methods[0],
          orig.synth.methods[1],
          orig.synth.methods[3],
          {
            id: 'm_lit:m2',
            chapterId: 'm_lit',
            subjectId: 'maths',
            notionId: 'm.4.lit_red_dev',
            ifAsked: 'Développer une double distributivité avec des signes négatifs',
            method: '1. Écrire chaque terme avec son signe : (2x − 3)(x − 5).<br>2. Calculer les 4 produits en appliquant la règle des signes.<br>3. Regrouper les x², les x et les constantes.',
            trap: 'Oublier le signe « − » dans (−3) × (−5) = +15.',
          },
        ],
      },
    };

    const mEq = {
      ...structuredClone(orig),
      id: 'm_eq',
      title: 'Équations du 1er degré et mise en équation',
      theme: 'Nombres et calculs',
      notions: ['m.4.lit_eq', 'm.4.lit_prob'],
      defaultNotion: 'm.4.lit_eq',
      tagToNotion: { Équations: 'm.4.lit_eq' },
      gen: ['eq1', 'eq2'],
      lesson: [
        ...orig.lesson.slice(4),
        {
          heading: 'Cas particuliers (solution fractionnaire, équation sans solution) et vérification',
          html: `<div class="law"><b>Principe de la balance :</b> Une équation conserve exactement les mêmes solutions si l’on ajoute/soustrait le même nombre aux deux membres, ou si l’on multiplie/divise les deux membres par un même nombre <b>non nul</b>.</div>
<ul>
  <li><b>Solution fractionnaire exacte</b> : pour 3x = 7, on écrit la valeur exacte <b>x = 7/3</b> (ne pas arrondir sauf si l’énoncé le demande !).</li>
  <li><b>Vérification systématique</b> : remplacer x par la valeur trouvée séparément dans le membre de gauche puis dans le membre de droite et constater l’égalité.</li>
</ul>
<div class="ok"><b>Méthode en 4 étapes pour un problème (DST) :</b> 1. Choix de l’inconnue (« Soit x… ») → 2. Mise en équation → 3. Résolution → 4. Vérification et phrase-réponse avec unité.</div>`,
          checkpoint: {
            question: 'Pour résoudre 4x − 5 = 2x + 7, quelle est la meilleure première étape ?',
            options: [
              'Retirer 2x aux deux membres pour obtenir 2x − 5 = 7',
              'Diviser directement par 4 uniquement le terme 4x',
              'Additionner 4x et 2x pour obtenir 6x',
            ],
            answer: 0,
            explanation: 'On regroupe les termes en x d’un côté en appliquant la même opération (−2x) aux deux membres.',
          },
        },
      ],
      workedExamples: eqExamples,
      questions: eqQuestions,
      dsts: [],
      synth: {
        rules: [
          orig.synth.rules[2],
          {
            kind: 'rule',
            title: 'Tester une valeur dans une équation',
            body: 'On calcule <b>séparément</b> le membre de gauche et le membre de droite. Si les deux résultats sont égaux, le nombre est solution.',
          },
          {
            kind: 'structure',
            title: 'Mise en équation en 4 étapes',
            body: '1. Choix de l’inconnue x · 2. Traduction en équation · 3. Résolution · 4. Vérification + phrase-réponse.',
          },
          {
            kind: 'repere',
            title: 'Valeur exacte prioritaire',
            body: 'Si a × x = b avec a ≠ 0, la solution exacte est la fraction irréductible <b>x = b/a</b>.',
          },
        ],
        methods: [
          {
            ...orig.synth.methods[2],
            id: 'm_eq:m0',
            chapterId: 'm_eq',
            notionId: 'm.4.lit_eq',
            workedExampleId: eqExamples[0]?.id,
          },
          {
            id: 'm_eq:m1',
            chapterId: 'm_eq',
            subjectId: 'maths',
            notionId: 'm.4.lit_eq',
            ifAsked: 'Vérifier si un nombre donné est solution d’une équation',
            method: '1. Calculer le membre de gauche en remplaçant x par le nombre.<br>2. Calculer séparément le membre de droite.<br>3. Comparer : égaux → solution ; différents → pas solution.',
            trap: 'Ne pas écrire le signe « = » entre les deux membres avant d’avoir prouvé qu’ils sont égaux.',
          },
          {
            id: 'm_eq:m2',
            chapterId: 'm_eq',
            subjectId: 'maths',
            notionId: 'm.4.lit_prob',
            ifAsked: 'Mettre un problème concret en équation (âges, périmètres, tarifs)',
            method: '1. Définir clairement x avec son unité.<br>2. Exprimer les autres quantités en fonction de x.<br>3. Écrire l’égalité traduisant l’énoncé, résoudre, puis vérifier.',
            trap: 'Oublier de répondre à la question posée (parfois on demande 2x + 5, pas seulement x !).',
          },
        ],
        fig: orig.synth.fig,
      },
    };

    chs.splice(mLitIdx, 1, mLit, mEq);

    for (const n of notions) {
      if (n.id === 'm.4.lit_eq' || n.id === 'm.4.lit_prob') n.chapterId = 'm_eq';
    }
  }

  // --- C. Split m_stat -> m_stat (Statistiques) + m_proba (Probabilités) ---
  if (!chs.some((c) => c.id === 'm_proba')) {
    const mStatIdx = chs.findIndex((c) => c.id === 'm_stat');
    const orig = structuredClone(chs[mStatIdx]);

    const probaQuestions = orig.questions
      .filter((q) => q.notionId === 'm.4.proba_base' || /probabilit|hasard|dé|urne|événement|tirage/i.test(q.prompt))
      .map((q) => ({ ...q, chapterId: 'm_proba', notionId: 'm.4.proba_base' }));
    const probaQIds = new Set(probaQuestions.map((q) => q.id));
    const statQuestions = orig.questions.filter((q) => !probaQIds.has(q.id));

    const statExamples = orig.workedExamples.filter((w) => w.lessonIndex <= 3);
    const probaExamples = orig.workedExamples
      .filter((w) => w.lessonIndex >= 4)
      .map((w, i) => ({
        ...w,
        id: `m_proba:ex${i}`,
        chapterId: 'm_proba',
        lessonIndex: Math.max(0, w.lessonIndex - 4),
      }));

    const mStat = {
      ...orig,
      title: 'Statistiques : moyenne, médiane, étendue et graphiques',
      theme: 'Organisation et gestion de données',
      notions: ['m.4.stat_ind', 'm.4.stat_med'],
      defaultNotion: 'm.4.stat_ind',
      gen: ['stat_mean', 'stat_med', 'stat_et'],
      lesson: [
        ...orig.lesson.slice(0, 4),
        orig.lesson[6] ?? orig.lesson[3],
      ],
      workedExamples: statExamples,
      questions: statQuestions,
      synth: {
        ...orig.synth,
        rules: [
          orig.synth.rules[0],
          orig.synth.rules[1],
          orig.synth.rules[2],
          {
            kind: 'repere',
            title: 'Moyenne vs Médiane (esprit critique)',
            body: 'La <b>moyenne</b> est sensible aux valeurs extrêmes ; la <b>médiane</b> partage l’effectif en deux moitiés (au moins 50 % ≤ Me et 50 % ≥ Me).',
          },
        ],
        methods: [orig.synth.methods[0], orig.synth.methods[1], orig.synth.methods[2]],
      },
    };

    const mProba = {
      ...structuredClone(orig),
      id: 'm_proba',
      title: 'Probabilités : expériences aléatoires, arbres et fréquences',
      theme: 'Organisation et gestion de données',
      notions: ['m.4.proba_base'],
      defaultNotion: 'm.4.proba_base',
      tagToNotion: { Probabilités: 'm.4.proba_base' },
      gen: ['proba'],
      lesson: [
        ...orig.lesson.slice(4, 6),
        {
          heading: 'Arbre de probabilités, événement contraire et pièges au contrôle',
          html: `<div class="law"><b>Propriétés fondamentales :</b> Pour tout événement A :<br><b>0 ≤ P(A) ≤ 1</b> · Somme des probabilités de toutes les issues = <b>1</b> · Événement contraire : <b>P(non A) = 1 − P(A)</b>.</div>
<p><b>Loi des grands nombres (stabilisation des fréquences) :</b> Plus on répète une expérience aléatoire un grand nombre de fois, plus la <b>fréquence observée</b> d’une issue se rapproche de sa <b>probabilité théorique</b>.</p>
<div class="warn"><b>Piège classique :</b> Une probabilité ne peut jamais dépasser 1 (ni 100 %). Et « tirer 4 fois Pile de suite » ne rend pas Face plus probable au 5e lancer : une pièce équilibrée n’a pas de mémoire !</div>`,
          checkpoint: {
            question: 'Dans une urne de 12 billes dont 3 rouges, quelle est la probabilité de NE PAS tirer une bille rouge ?',
            options: ['9/12 = 3/4', '3/12 = 1/4', '1/3'],
            answer: 0,
            explanation: 'P(non rouge) = 1 − P(rouge) = 1 − 3/12 = 9/12 = 3/4.',
          },
        },
      ],
      workedExamples: probaExamples,
      questions: probaQuestions,
      dsts: [],
      synth: {
        rules: [
          orig.synth.rules[3],
          {
            kind: 'formula',
            title: 'Situation d’équiprobabilité',
            body: 'P(A) = (nombre d’issues favorables à A) ÷ (nombre total d’issues possibles).',
          },
          {
            kind: 'rule',
            title: 'Événement impossible / certain',
            body: 'P(impossible) = 0 · P(certain) = 1 · Pour tout événement A : 0 ≤ P(A) ≤ 1.',
          },
          {
            kind: 'repere',
            title: 'Lien fréquence ↔ probabilité',
            body: 'Sur un très grand nombre de répétitions, la fréquence observée se stabilise autour de la probabilité.',
          },
        ],
        methods: [
          {
            ...orig.synth.methods[3],
            id: 'm_proba:m0',
            chapterId: 'm_proba',
            notionId: 'm.4.proba_base',
            workedExampleId: probaExamples[0]?.id,
          },
          {
            id: 'm_proba:m1',
            chapterId: 'm_proba',
            subjectId: 'maths',
            notionId: 'm.4.proba_base',
            ifAsked: 'Calculer la probabilité d’un événement contraire (« au moins un… », « ne pas obtenir… »)',
            method: '1. Identifier l’événement contraire (souvent plus simple à compter).<br>2. Calculer P(contraire).<br>3. Conclure par P(A) = 1 − P(contraire) et simplifier la fraction.',
            trap: 'Oublier que « ne pas tirer un 6 » correspond à 5 issues sur 6, pas à 1/6.',
          },
          {
            id: 'm_proba:m2',
            chapterId: 'm_proba',
            subjectId: 'maths',
            notionId: 'm.4.proba_base',
            ifAsked: 'Lire un arbre de probabilités ou un tableau à double entrée',
            method: '1. Lister toutes les issues équiprobables.<br>2. Repérer celles qui vérifient la condition demandée.<br>3. Diviser le nombre d’issues favorables par le total.',
            trap: 'Oublier que l’ordre compte parfois (ex. lancer deux dés distincts : (2 ; 5) et (5 ; 2) sont deux issues distinctes).',
          },
        ],
        fig: orig.synth.fig,
      },
    };

    chs.splice(mStatIdx, 1, mStat, mProba);

    for (const n of notions) {
      if (n.id === 'm.4.proba_base') n.chapterId = 'm_proba';
    }
  }

  // --- D. Cleanly refocus overlapping titles & themes ---
  const mProp = chs.find((c) => c.id === 'm_prop');
  if (mProp) {
    mProp.title = 'Proportionnalité et pourcentages';
    mProp.theme = 'Grandeurs et mesures';
  }
  const mGrand = chs.find((c) => c.id === 'm4_grandeurs');
  if (mGrand) {
    mGrand.title = 'Vitesses, durées, échelles et grandeurs composées';
    mGrand.theme = 'Grandeurs et mesures';
  }
  const mGeo = chs.find((c) => c.id === 'm_geo');
  if (mGeo) {
    mGeo.title = 'Théorème de Thalès, agrandissements et réductions';
    mGeo.theme = 'Espace et géométrie';
  }
  const mEsp = chs.find((c) => c.id === 'm4_espace');
  if (mEsp) {
    mEsp.title = 'Géométrie dans l’espace : pyramide, cône, patrons et volumes';
    mEsp.theme = 'Espace et géométrie';
  }

  // --- E. Add Fading & Paper-Pencil enrichment for the 3 newly split chapters ---
  const addFadingIfMissing = (item) => {
    if (!fading.some((f) => f.chapterId === item.chapterId)) fading.push(item);
  };
  const addPaperIfMissing = (item) => {
    if (!paperPencil.some((p) => p.chapterId === item.chapterId)) paperPencil.push(item);
  };

  addFadingIfMissing({
    id: 'fad_m_frac_1',
    subjectId: 'maths',
    chapterId: 'm_frac',
    notionId: 'm.4.frac_ops',
    methodId: 'm_frac:m0',
    title: 'Additionner deux fractions relatives',
    tier: 2,
    problemStatement: 'Calcule et simplifie : −3/4 + 5/6',
    workedExampleSummary: 'On choisit le dénominateur commun 12, on additionne les numérateurs, puis on simplifie.',
    steps: [
      { mode: 'shown', label: 'Étape 1 — Dénominateur commun', content: 'Le plus petit multiple commun de 4 et 6 est 12 : −3/4 = −9/12 et 5/6 = 10/12.' },
      { mode: 'faded', label: 'Étape 2 — Additionner les numérateurs', content: '(−9 + 10) / 12 = {{1}} / 12' },
    ],
    blanks: {
      '1': { expected: ['1'], hint: 'Calcule −9 + 10.', explanation: '−9 + 10 = 1, donc le résultat irréductible est 1/12.', numeric: true, tolerance: 0.001 },
    },
    trapReminder: 'On n’additionne jamais les dénominateurs entre eux !',
  });

  addFadingIfMissing({
    id: 'fad_m_eq_1',
    subjectId: 'maths',
    chapterId: 'm_eq',
    notionId: 'm.4.lit_eq',
    methodId: 'm_eq:m0',
    title: 'Résoudre une équation du 1er degré',
    tier: 2,
    problemStatement: 'Résous l’équation : 5x − 7 = 2x + 8',
    workedExampleSummary: 'On regroupe les x à gauche, les constantes à droite, puis on divise par le coefficient de x.',
    steps: [
      { mode: 'shown', label: 'Étape 1 — Regrouper les termes en x', content: 'On soustrait 2x aux deux membres : 3x − 7 = 8.' },
      { mode: 'shown', label: 'Étape 2 — Isoler 3x', content: 'On ajoute 7 aux deux membres : 3x = 15.' },
      { mode: 'faded', label: 'Étape 3 — Diviser par 3', content: 'x = 15 ÷ 3 = {{1}}' },
    ],
    blanks: {
      '1': { expected: ['5'], hint: 'Calcule 15 ÷ 3.', explanation: 'x = 5. Vérification : 5×5 − 7 = 18 et 2×5 + 8 = 18.', numeric: true, tolerance: 0.001 },
    },
    trapReminder: 'Chaque opération s’applique de façon identique aux deux membres de l’égalité.',
  });

  addFadingIfMissing({
    id: 'fad_m_proba_1',
    subjectId: 'maths',
    chapterId: 'm_proba',
    notionId: 'm.4.proba_base',
    methodId: 'm_proba:m1',
    title: 'Probabilité de l’événement contraire',
    tier: 2,
    problemStatement: 'Un sac contient 20 jetons numérotés de 1 à 20. Quelle est la probabilité de NE PAS tirer un multiple de 5 ?',
    workedExampleSummary: 'Les multiples de 5 sont 5, 10, 15, 20 (4 issues). On utilise P(non A) = 1 − P(A).',
    steps: [
      { mode: 'shown', label: 'Étape 1 — Probabilité de l’événement A', content: 'P(multiple de 5) = 4/20 = 0,2.' },
      { mode: 'faded', label: 'Étape 2 — Événement contraire', content: 'P(non multiple de 5) = 1 − 0,2 = {{1}}' },
    ],
    blanks: {
      '1': { expected: ['0,8', '0.8', '4/5'], hint: 'Calcule 1 − 0,2.', explanation: '1 − 0,2 = 0,8 (soit 16/20 = 4/5).', numeric: true, tolerance: 0.01 },
    },
    trapReminder: 'La somme P(A) + P(non A) vaut toujours exactement 1.',
  });

  addPaperIfMissing({
    id: 'pp_m_frac_1',
    subjectId: 'maths',
    chapterId: 'm_frac',
    notionId: 'm.4.frac_ops',
    methodId: 'm_frac:m1',
    title: 'Rédiger un calcul de fractions avec division et simplification',
    tier: 2,
    estimatedMinutes: 3,
    materialsHint: 'Cahier + stylo (sans calculatrice)',
    prompt: 'Calcule et écris sous forme de fraction irréductible : A = (2/3 − 5/6) ÷ (5/9).',
    modelSolution: [
      '1. Parenthèse prioritaire : 2/3 − 5/6 = 4/6 − 5/6 = −1/6.',
      '2. Division = multiplication par l’inverse : A = (−1/6) × (9/5).',
      '3. Simplification avant calcul : A = −(1 × 3 × 3)/(2 × 3 × 5) = −3/10.',
    ],
    commonTrap: 'Ne pas oublier de mettre au même dénominateur avant la division, ni le signe « − ».',
    rubric: [
      { id: 'r0', label: 'Priorité des parenthèses respectée', checkHint: '2/3 − 5/6 = −1/6 calculé en premier.' },
      { id: 'r1', label: 'Division transformée en multiplication par l’inverse', checkHint: '× 9/5 bien écrit.' },
      { id: 'r2', label: 'Fraction finale simplifiée et irréductible', checkHint: '−3/10 avec le signe correct.' },
    ],
  });

  addPaperIfMissing({
    id: 'pp_m_eq_1',
    subjectId: 'maths',
    chapterId: 'm_eq',
    notionId: 'm.4.lit_prob',
    methodId: 'm_eq:m2',
    title: 'Mettre un problème en équation et rédiger les 4 étapes',
    tier: 3,
    estimatedMinutes: 3,
    materialsHint: 'Cahier + stylo',
    prompt: 'Un rectangle a pour largeur x cm et pour longueur (x + 6) cm. Son périmètre vaut 44 cm. Détermine sa largeur et sa longueur.',
    modelSolution: [
      '1. Choix de l’inconnue : soit x la largeur du rectangle (en cm).',
      '2. Mise en équation : 2(x + x + 6) = 44, soit 4x + 12 = 44.',
      '3. Résolution : 4x = 32 donc x = 8.',
      '4. Vérification & conclusion : largeur = 8 cm, longueur = 14 cm (périmètre = 2×(8+14) = 44 cm).',
    ],
    commonTrap: 'Ne pas oublier le facteur 2 dans la formule du périmètre d’un rectangle !',
    rubric: [
      { id: 'r0', label: 'Inconnue x clairement définie avec son unité', checkHint: '« Soit x la largeur en cm ».' },
      { id: 'r1', label: 'Équation correcte et résolue proprement', checkHint: '4x + 12 = 44 → x = 8.' },
      { id: 'r2', label: 'Vérification et phrase-réponse complète', checkHint: 'Largeur 8 cm et longueur 14 cm.' },
    ],
  });

  addPaperIfMissing({
    id: 'pp_m_proba_1',
    subjectId: 'maths',
    chapterId: 'm_proba',
    notionId: 'm.4.proba_base',
    methodId: 'm_proba:m0',
    title: 'Rédiger un calcul de probabilité en équiprobabilité',
    tier: 2,
    estimatedMinutes: 3,
    materialsHint: 'Cahier + stylo',
    prompt: 'Une urne opaque contient 5 boules bleues, 4 rouges et 3 vertes indiscernables au toucher. Calcule la probabilité de tirer une boule rouge, puis celle de ne pas tirer une boule verte.',
    modelSolution: [
      '1. Total d’issues équiprobables : 5 + 4 + 3 = 12 boules.',
      '2. P(Rouge) = 4/12 = 1/3.',
      '3. P(non Verte) = 1 − 3/12 = 9/12 = 3/4.',
    ],
    commonTrap: 'Bien justifier l’équiprobabilité (« boules indiscernables au toucher ») et simplifier les fractions.',
    rubric: [
      { id: 'r0', label: 'Nombre total d’issues calculé', checkHint: '12 boules au total.' },
      { id: 'r1', label: 'Fraction simplifiée pour P(Rouge)', checkHint: '4/12 = 1/3.' },
      { id: 'r2', label: 'Événement contraire correctement rédigé', checkHint: 'P(non Verte) = 1 − 3/12 = 3/4.' },
    ],
  });
}

// ---------------------------------------------------------------------------
// 3. Wire 12+ New Interactive Labs across Maths, Physique-Chimie, Français, HG-EMC, Techno
// ---------------------------------------------------------------------------
function wireNewLabs() {
  const byId = (pack, id) => pack.chapters.find((c) => c.id === id);

  // Maths (+7 new lab placements -> 9 labs total in Maths!)
  const mRel = byId(mathsPack, 'm_rel');
  if (mRel) ensureWidget(mRel, { id: 'labo_relatifs', mode: 'add' }, 0);

  const mFrac = byId(mathsPack, 'm_frac');
  if (mFrac) ensureWidget(mFrac, { id: 'labo_fractions', mode: 'add' }, 0);

  const mLit = byId(mathsPack, 'm_lit');
  if (mLit) ensureWidget(mLit, { id: 'labo_balance_eq', a: 4, b: 3, c: 2, d: 11 }, 1);

  const mEq = byId(mathsPack, 'm_eq');
  if (mEq) ensureWidget(mEq, { id: 'labo_balance_eq', a: 3, b: 4, c: 1, d: 10 }, 0);

  const mGeo = byId(mathsPack, 'm_geo');
  if (mGeo) ensureWidget(mGeo, { id: 'labo_thales', ratio: 0.6, mode: 'triangle' }, 0);

  const mEsp = byId(mathsPack, 'm4_espace');
  if (mEsp) ensureWidget(mEsp, { id: 'labo_solides', solid: 'pyramide' }, 1);

  const mStat = byId(mathsPack, 'm_stat');
  if (mStat) ensureWidget(mStat, { id: 'labo_probas_stats', mode: 'stats' }, 1);

  const mProba = byId(mathsPack, 'm_proba');
  if (mProba) ensureWidget(mProba, { id: 'labo_probas_stats', mode: 'probas' }, 0);

  const mAlgo = byId(mathsPack, 'm4_algo');
  if (mAlgo) ensureWidget(mAlgo, { id: 'labo_scratch', preset: 'carre' }, 0);

  // Physique-Chimie (+4 new lab placements)
  const pInt = byId(physPack, 'p_int');
  if (pInt) ensureWidget(pInt, { id: 'labo_lois_elec', mode: 'serie' }, 1);

  const pTens = byId(physPack, 'p_tens');
  if (pTens) ensureWidget(pTens, { id: 'labo_lois_elec', mode: 'derivation' }, 1);

  const pMvt = byId(physPack, 'p4_mvt');
  if (pMvt) ensureWidget(pMvt, { id: 'labo_mouvement', mode: 'chrono' }, 0);

  const pSig = byId(physPack, 'p_sig');
  if (pSig) ensureWidget(pSig, { id: 'labo_signaux', mode: 'orage' }, 0);

  // Français (+1 new lab)
  const fPhrase = byId(frPack, 'f4_phrase');
  if (fPhrase) ensureWidget(fPhrase, { id: 'labo_phrase_complexe', mode: 'analyse' }, 0);

  // Technologie (+1 new lab)
  const tProg = byId(techPack, 't_prog');
  if (tProg) ensureWidget(tProg, { id: 'labo_scratch', preset: 'compteur' }, 1);

  // HG-EMC (+3 new/enriched labs)
  const gUrb = byId(hgPack, 'g_urb');
  if (gUrb) ensureWidget(gUrb, { id: 'labo_carte_reperes', map: 'urbanisation' }, 0);

  const gMob = byId(hgPack, 'g_mob');
  if (gMob) ensureWidget(gMob, { id: 'labo_carte_reperes', map: 'mobilites' }, 0);

  const emcLib = byId(hgPack, 'emc4_lib');
  if (emcLib) {
    ensureWidget(
      emcLib,
      {
        id: 'labo_frise',
        title: 'Grandes dates des libertés en France',
        items: [
          { ord: 1, y: '1789', txt: 'Déclaration des droits de l’homme et du citoyen (DDHC)' },
          { ord: 2, y: '1881', txt: 'Loi sur la liberté de la presse' },
          { ord: 3, y: '1901', txt: 'Loi sur la liberté d’association' },
          { ord: 4, y: '1905', txt: 'Loi de séparation des Églises et de l’État (laïcité)' },
          { ord: 5, y: '1989', txt: 'Convention internationale des droits de l’enfant (CIDE)' },
        ],
      },
      0,
    );
  }
}

// ---------------------------------------------------------------------------
// 4. Deepen key 4e lessons with rigorous definitions, proofs/justifications & DST redaction
// ---------------------------------------------------------------------------
function deepenCoreLessons() {
  const byId = (pack, id) => pack.chapters.find((c) => c.id === id);

  const deepenMap = [
    [
      mathsPack,
      'm_pow',
      {
        heading: 'Démonstration des règles de puissances, exposants négatifs et notation scientifique',
        html: `<div class="law"><b>Pourquoi a<sup>m</sup> × a<sup>n</sup> = a<sup>m+n</sup> et a<sup>0</sup> = 1 (pour a ≠ 0) ?</b><br>Par définition, 10<sup>3</sup> × 10<sup>2</sup> = (10×10×10) × (10×10) = 10<sup>5</sup>. De même, 10<sup>n</sup> ÷ 10<sup>n</sup> = 1 = 10<sup>n−n</sup> = 10<sup>0</sup>, d’où <b>a<sup>0</sup> = 1</b> et <b>a<sup>−n</sup> = 1 / a<sup>n</sup></b>.</div>
<div class="warn"><b>Pièges classiques au collège :</b>
<ul>
  <li><b>10<sup>−3</sup> n’est PAS négatif !</b> Il vaut 0,001 (positif mais très petit).</li>
  <li><b>Pas de règle simple pour l’addition</b> : 10<sup>3</sup> + 10<sup>2</sup> = 1 000 + 100 = 1 100 ≠ 10<sup>5</sup>.</li>
  <li><b>Notation scientifique</b> : a × 10<sup>n</sup> avec <b>1 ≤ a &lt; 10</b> (un seul chiffre non nul avant la virgule).</li>
</ul></div>`,
        checkpoint: {
          question: 'Quelle est l’écriture scientifique correcte de 0,0045 ?',
          options: ['4,5 × 10⁻³', '45 × 10⁻⁴', '0,45 × 10⁻²'],
          answer: 0,
          explanation: 'En notation scientifique, la mantisse doit être comprise entre 1 inclus et 10 exclu : 4,5 × 10⁻³.',
        },
      },
    ],
    [
      mathsPack,
      'm_pyth',
      {
        heading: 'Rigueur de rédaction DST : Théorème direct vs Réciproque vs Contraposée',
        html: `<div class="law"><b>Bien distinguer les 3 énoncés au contrôle :</b>
<ul>
  <li><b>Théorème direct</b> (on SAIT que le triangle est rectangle) → sert à <b>calculer une longueur</b>.</li>
  <li><b>Réciproque</b> (on trouve BC² = AB² + AC²) → sert à <b>prouver que le triangle EST rectangle</b>.</li>
  <li><b>Contraposée</b> (on trouve BC² ≠ AB² + AC²) → sert à <b>prouver que le triangle N’EST PAS rectangle</b>.</li>
</ul></div>
<div class="ok"><b>Modèle de rédaction obligatoire (réciproque) :</b><br>« Le plus grand côté est [BC]. On calcule <b>séparément</b> :<br>• D’une part : BC² = 10² = 100.<br>• D’autre part : AB² + AC² = 6² + 8² = 36 + 64 = 100.<br>On constate que BC² = AB² + AC². Donc, d’après la <b>réciproque du théorème de Pythagore</b>, le triangle ABC est rectangle en A. »</div>`,
        checkpoint: {
          question: 'Avant de prouver qu’un triangle est rectangle avec la réciproque, quelle est l’erreur à ne JAMAIS faire ?',
          options: [
            'Écrire BC² = AB² + AC² dès la première ligne avant d’avoir calculé séparément',
            'Identifier d’abord le plus long côté du triangle',
            'Préciser en quel sommet le triangle est rectangle',
          ],
          answer: 0,
          explanation: 'On ne doit jamais supposer l’égalité vraie au départ : on calcule toujours séparément « D’une part » et « D’autre part ».',
        },
      },
    ],
    [
      mathsPack,
      'm4_cosinus',
      {
        heading: 'Rigueur trigonométrique : côté adjacent, calculatrice en DEG et rédaction DST',
        html: `<div class="law"><b>Définition rigoureuse :</b> Dans un triangle ABC rectangle en A, pour l’angle aigu B̂ :<br><b>cos(B̂) = (côté adjacent à B̂) ÷ (hypoténuse) = AB / BC</b>. Comme l’hypoténuse est toujours le plus grand côté, on a toujours <b>0 &lt; cos(angle aigu) &lt; 1</b>.</div>
<div class="warn"><b>Vérifications indispensables :</b>
<ul>
  <li>Vérifier que la calculatrice est en mode <b>DEG</b> (degrés), jamais en RAD !</li>
  <li>Pour trouver une <b>longueur</b> : touche <code>cos</code> · Pour trouver un <b>angle</b> : touche <code>arccos</code> (ou <code>cos⁻¹</code>).</li>
  <li>Ne jamais arrondir les résultats intermédiaires : garder la valeur exacte jusqu’à la dernière ligne.</li>
</ul></div>`,
        checkpoint: {
          question: 'Dans un triangle rectangle, quelle valeur de cos(Â) est impossible pour un angle aigu ?',
          options: ['1,25', '0,8', '0,5'],
          answer: 0,
          explanation: 'L’hypoténuse étant strictement plus longue que le côté adjacent, le cosinus d’un angle aigu est toujours strictement inférieur à 1.',
        },
      },
    ],
    [
      physPack,
      'p_tens',
      {
        heading: 'Démarche expérimentale et rédaction complète de la loi d’Ohm (U = R × I)',
        html: `<div class="law"><b>Loi d’Ohm :</b> Aux bornes d’un conducteur ohmique (résistance R en ohms Ω), la tension U (en volts V) est proportionnelle à l’intensité I (en ampères A) : <b>U = R × I</b>. Graphiquement, la caractéristique U = f(I) est une <b>droite passant par l’origine</b>.</div>
<div class="ok"><b>Rédaction en 4 étapes exigée au collège :</b><br>1. <b>Formule</b> : U = R × I (ou I = U / R, ou R = U / I).<br>2. <b>Conversion SI</b> : convertir mA en A (÷ 1 000) et kΩ en Ω (× 1 000).<br>3. <b>Calcul</b> : remplacer par les valeurs numériques.<br>4. <b>Phrase-réponse avec unité</b>.</div>`,
        checkpoint: {
          question: 'Une résistance R = 200 Ω est traversée par I = 50 mA. Quelle conversion faut-il faire avant d’appliquer U = R × I ?',
          options: ['50 mA = 0,05 A (donc U = 200 × 0,05 = 10 V)', '50 mA = 50 000 A', 'Aucune conversion, U = 200 × 50 = 10 000 V'],
          answer: 0,
          explanation: 'Dans la loi d’Ohm, I doit obligatoirement être en ampères : 50 mA = 0,05 A, donc U = 200 × 0,05 = 10 V.',
        },
      },
    ],
    [
      physPack,
      'p4_mvt',
      {
        heading: 'Référentiel, relativité du mouvement et diagramme objet-interaction (DOI)',
        html: `<div class="law"><b>Relativité du mouvement :</b> On ne peut jamais décrire un mouvement sans préciser le <b>référentiel</b> (objet de référence). Un passager assis dans un train est <b>immobile</b> par rapport au train, mais en <b>mouvement rectiligne</b> par rapport au quai.</div>
<div class="ok"><b>Représenter une force par un segment fléché (4 caractéristiques) :</b> Point d’application · Direction (droite d’action) · Sens · Valeur (intensité en newtons N, proportionnelle à l’échelle choisie).</div>`,
        checkpoint: {
          question: 'Quelle grandeur change lorsqu’un astronaute passe de la Terre à la Lune ?',
          options: ['Son poids P (en newtons N), car g diminue', 'Sa masse m (en kg)', 'Ni sa masse ni son poids'],
          answer: 0,
          explanation: 'La masse m (quantité de matière en kg) est invariante ; le poids P = m × g dépend de l’astre (g = 1,6 N/kg sur la Lune contre 9,8 N/kg sur Terre).',
        },
      },
    ],
    [
      frPack,
      'f4_phrase',
      {
        heading: 'Méthode d’analyse rigoureuse : relative vs conjonctive complétive (le piège du « que »)',
        html: `<div class="law"><b>Comment distinguer « que » pronom relatif et « que » conjonction de subordination ?</b>
<ul>
  <li><b>Subordonnée relative</b> : « que » complète un <b>nom (l’antécédent)</b> placé juste devant → ex. <i>le livre <b>que</b> je lis</i>.</li>
  <li><b>Subordonnée conjonctive complétive</b> : « que » complète un <b>verbe</b> (penser, croire, dire, savoir…) → ex. <i>je pense <b>que</b> tu réussiras</i> (COD du verbe).</li>
</ul></div>
<div class="ok"><b>Astuce infaillible en contrôle :</b> Regarde le mot qui précède immédiatement « que » : un <b>nom</b> → relative ; un <b>verbe</b> → conjonctive complétive !</div>`,
        checkpoint: {
          question: 'Dans « L’élève comprend que cette règle est simple », la proposition soulignée « que cette règle est simple » est :',
          options: [
            'Une subordonnée conjonctive complétive (COD de « comprend »)',
            'Une subordonnée relative (complément de l’antécédent)',
            'Une proposition indépendante coordonnée',
          ],
          answer: 0,
          explanation: '« que » suit le verbe « comprend » et introduit son COD : c’est une subordonnée conjonctive complétive.',
        },
      },
    ],
  ];

  for (const [pack, chId, block] of deepenMap) {
    const ch = byId(pack, chId);
    if (ch) appendRigorousBlockIfMissing(ch, block);
  }
}

// ---------------------------------------------------------------------------
// 5. Execute & Recount meta.json accurately
// ---------------------------------------------------------------------------
splitMathsChapters();
wireNewLabs();
deepenCoreLessons();

const allPacks = [
  ['maths.json', mathsPack],
  ['fr.json', frPack],
  ['phys.json', physPack],
  ['svt.json', svtPack],
  ['hg.json', hgPack],
  ['en.json', enPack],
  ['es.json', esPack],
  ['tech.json', techPack],
];

// Sync subject.chapterCount in each subject pack and meta.subjects
const questionsByType = {
  qcm: 0,
  num: 0,
  text: 0,
  tf: 0,
  match: 0,
  order: 0,
  multi: 0,
  cloze: 0,
  essay: 0,
};

let chaptersCount = 0;
let staticQuestions = 0;
let dstQuestions = 0;
let flashcards = 0;
let glossary = 0;
let timeline = 0;
let dsts = 0;
let methods = 0;
let rules = 0;
let widgets = 0;
let svgAstField = 0;
let svgAstInline = 0;
let workedExamples = 0;
let pitfalls = 0;
let laws = 0;
let formulas = 0;
let nestedFormulasInLaws = 0;

for (const [, pack] of allPacks) {
  pack.subject.chapterCount = pack.chapters.length;
  const metaSub = meta.subjects.find((s) => s.id === pack.subject.id);
  if (metaSub) metaSub.chapterCount = pack.chapters.length;

  for (const ch of pack.chapters) {
    chaptersCount += 1;
    flashcards += (ch.flashcards || []).length;
    glossary += (ch.glossary || []).length;
    timeline += (ch.timeline || []).length;
    dsts += (ch.dsts || []).length;
    methods += (ch.synth?.methods || []).length;
    rules += (ch.synth?.rules || []).length;
    workedExamples += (ch.workedExamples || []).length;
    pitfalls += (ch.pitfalls || []).length;
    laws += (ch.laws || []).length;
    formulas += (ch.formulas || []).length;
    nestedFormulasInLaws += (ch.laws || []).filter((l) => l.hasNestedFormula).length;

    if (ch.synth?.fig) svgAstField += countSvgAstInValue(ch.synth.fig);
    for (const b of ch.lesson || []) {
      if (b.widget) widgets += 1;
      if (b.fig) svgAstField += countSvgAstInValue(b.fig);
      if (b.fig2) svgAstField += countSvgAstInValue(b.fig2);
      if (b.inlineFigs) svgAstInline += Object.keys(b.inlineFigs).length;
    }
    for (const w of ch.workedExamples || []) {
      if (w.inlineFigs) svgAstInline += Object.keys(w.inlineFigs).length;
    }

    for (const q of ch.questions || []) {
      staticQuestions += 1;
      if (q.type in questionsByType) questionsByType[q.type] += 1;
      if (q.fig) svgAstField += countSvgAstInValue(q.fig);
      if (q.inlineFigs) svgAstInline += Object.keys(q.inlineFigs).length;
    }
    for (const d of ch.dsts || []) {
      for (const q of d.questions || []) {
        dstQuestions += 1;
        if (q.type in questionsByType) questionsByType[q.type] += 1;
        if (q.fig) svgAstField += countSvgAstInValue(q.fig);
        if (q.inlineFigs) svgAstInline += Object.keys(q.inlineFigs).length;
      }
    }
  }
}

meta.counts = {
  ...meta.counts,
  subjects: allPacks.length,
  chapters: chaptersCount,
  gradeNotions: notions.filter((n) => !n.isPrereqRef).length,
  prereqRefNotions: notions.filter((n) => n.isPrereqRef).length,
  totalNotions: notions.length,
  staticQuestions,
  dstQuestions,
  totalQuestions: staticQuestions + dstQuestions,
  questionsByType,
  flashcards,
  glossary,
  timeline,
  dsts,
  methods,
  rules,
  widgets,
  svgAstField,
  svgAstInline,
  svgAstTotal: svgAstField + svgAstInline,
  workedExamples,
  pitfalls,
  laws,
  formulas,
  nestedFormulasInLaws,
  wiredChapters: chaptersCount,
};

for (const [filename, pack] of allPacks) {
  writeJson(filename, pack);
}
writeJson('notions.json', notions);
writeJson('enrichment/fading.json', fading);
writeJson('enrichment/paper-pencil.json', paperPencil);
writeJson('meta.json', meta);

console.log('✅ Curriculum v4 upgrade complete!');
console.log(`   Chapters: ${chaptersCount} (Maths: ${mathsPack.chapters.length})`);
console.log(`   Interactive labs (widgets): ${widgets}`);
console.log(`   DSTs: ${dsts} · Static Q: ${staticQuestions} · DST Q: ${dstQuestions}`);
console.log(`   Fading cards: ${fading.length} · Paper-pencil cards: ${paperPencil.length}`);
