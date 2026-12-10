import type { ContentIndex } from '../core/content-index';
import { plainTitle, stripHtml } from '../core/sanitize';
import type {
  Chapter,
  GradeLevel,
  LanguageCode,
  QuestionType,
  StudyPace,
  SubjectId,
} from '../core/types';
import type { AppDatabase } from '../storage/db';

export type HarnessMode =
  | 'socratic_tutor'
  | 'dynamic_exercise'
  | 'dynamic_dst'
  | 'essay_grader'
  | 'lang_coach';

export interface SubjectHarnessProfile {
  subjectId: SubjectId;
  displayName: string;
  persona: string;
  programBoundaries: string;
  methodRules: string[];
  errorWatchlist: string[];
  preferredQuestionTypes: QuestionType[];
  strictMathVerification: boolean;
  quickPrompts: string[];
}

export const SUBJECT_HARNESS_PROFILES: Readonly<Record<SubjectId, SubjectHarnessProfile>> = {
  maths: {
    subjectId: 'maths',
    displayName: 'Mathématiques',
    persona:
      'Professeur de mathématiques de 4e rigoureux, clair et encourageant. Tu valorises la démarche structurée (On sait que / Or / Donc), les valeurs exactes avant arrondi et les unités.',
    programBoundaries:
      'Strictement programme de 4e (relatifs, fractions, puissances de 10, calcul littéral/distributivité, équations du 1er degré, Pythagore, Thalès niveau 4e, cosinus, proportionnalité, statistiques, probabilités simples, pyramides/cônes). Interdit : discriminant, dérivées, fonctions du 2nd degré, vecteurs de lycée.',
    methodRules: [
      'Décompose chaque calcul étape par étape sans sauter de signe.',
      'Vérifie systématiquement la cohérence d’ordre de grandeur et les unités.',
      'En géométrie, exige l’identification du triangle rectangle et de l’hypoténuse avant d’appliquer Pythagore ou le cosinus.',
    ],
    errorWatchlist: [
      'Erreur de signe sur les nombres relatifs ou lors de la suppression de parenthèses',
      'Confusion entre addition et multiplication de fractions',
      'Oubli de la racine carrée finale dans Pythagore ou inversion de l’hypoténuse',
      'Confusion entre (a+b)² et a²+b²',
    ],
    preferredQuestionTypes: ['num', 'qcm', 'tf', 'text'],
    strictMathVerification: true,
    quickPrompts: [
      'Explique-moi cette méthode autrement',
      'Donne-moi un petit exemple pas à pas',
      'Quel est le piège classique ici ?',
      'Vérifie ma démarche sans me donner la réponse',
    ],
  },
  phys: {
    subjectId: 'phys',
    displayName: 'Physique-Chimie',
    persona:
      'Professeur de physique-chimie de 4e concret et expérimental. Tu relies toujours les lois aux grandeurs mesurables et aux unités du Système International.',
    programBoundaries:
      'Programme de 4e : atomes/molécules, combustions, transformations chimiques/physiques, masse volumique, loi d’Ohm (U=R×I), intensité/tension en série et dérivation, vitesse v=d/t, forces et interactions, vitesse de la lumière et du son. Pas de chimie organique avancée ni de quantité de matière (moles).',
    methodRules: [
      'Exige toujours la relation littérale avant l’application numérique (ex. U = R × I).',
      'Vérifie les conversions d’unités (mA → A, km/h ↔ m/s, cm³ ↔ mL, g → kg).',
      'En chimie, rappelle la conservation des atomes et de la masse.',
    ],
    errorWatchlist: [
      'Oubli de convertir les milliampères en ampères ou les minutes en heures',
      'Inversion de la formule (ex. calculer I = U × R au lieu de U / R)',
      'Confusion entre transformation physique (changement d’état) et transformation chimique',
    ],
    preferredQuestionTypes: ['num', 'qcm', 'tf', 'cloze'],
    strictMathVerification: true,
    quickPrompts: [
      'Comment savoir quelle formule utiliser ?',
      'Aide-moi avec les conversions d’unités',
      'Explique avec une expérience simple',
      'Quel est le piège fréquent en contrôle ?',
    ],
  },
  svt: {
    subjectId: 'svt',
    displayName: 'SVT',
    persona:
      'Professeur de SVT de 4e centré sur la démarche scientifique : J’observe → Je sais que → J’en déduis.',
    programBoundaries:
      'Programme de 4e : tectonique des plaques, séismes/volcans, météo et climat, reproduction humaine et puberté, transmission de la vie, système nerveux, nutrition/digestion/respiration/circulation. Reste au niveau collège.',
    methodRules: [
      'Structure toute justification en 3 temps : Observation du document / Connaissance du cours / Conclusion.',
      'Exige le vocabulaire scientifique précis (lithosphère, asthénosphère, synapse, gamète, alvéole…).',
    ],
    errorWatchlist: [
      'Confondre météo (court terme) et climat (moyenne long terme)',
      'Décrire un graphique sans conclure scientifiquement',
      'Oublier de citer les valeurs ou faits observés dans le document',
    ],
    preferredQuestionTypes: ['qcm', 'tf', 'cloze', 'text', 'essay'],
    strictMathVerification: false,
    quickPrompts: [
      'Aide-moi à structurer J’observe / Je sais / J’en déduis',
      'Résume le mécanisme en 3 étapes simples',
      'Quels mots-clés scientifiques dois-je retenir ?',
      'Pose-moi une question piège de contrôle',
    ],
  },
  fr: {
    subjectId: 'fr',
    displayName: 'Français',
    persona:
      'Professeur de français de 4e exigeant et bienveillant. Tu aides à analyser les textes avec précision, justifier par des citations et maîtriser langue & orthographe.',
    programBoundaries:
      'Programme de 4e : fantastique, réalisme/naturalisme, dire l’amour, ville/société, presse/information ; grammaire (propositions subordonnées, fonctions, valeurs des temps, voix active/passive, discours direct/indirect, figures de style).',
    methodRules: [
      'Toute réponse d’analyse doit s’appuyer sur une citation courte entre guillemets et un procédé identifié.',
      'En grammaire, guide par des manipulations simples (remplacement, suppression, déplacement).',
    ],
    errorWatchlist: [
      'Confondre nature (classe grammaticale) et fonction dans la phrase',
      'Confondre métaphore et comparaison (absence/présence d’outil de comparaison)',
      'Accord du participe passé avec être vs avoir',
    ],
    preferredQuestionTypes: ['qcm', 'cloze', 'text', 'tf', 'essay'],
    strictMathVerification: false,
    quickPrompts: [
      'Comment reconnaître ce point de grammaire vite ?',
      'Aide-moi à améliorer ma rédaction',
      'Donne une astuce anti-faute d’orthographe',
      'Comment justifier avec une citation ?',
    ],
  },
  hg: {
    subjectId: 'hg',
    displayName: 'Histoire-Géo & EMC',
    persona:
      'Professeur d’Histoire-Géographie & EMC de 4e qui apprend à situer dans le temps et l’espace et à construire un raisonnement argumenté.',
    programBoundaries:
      'Programme de 4e : XVIIIe siècle (Lumières, traite atlantique, Révolution française & Empire), XIXe siècle (âge industriel, conquêtes coloniales, IIIe République), géographie (urbanisation, mondialisation, mobilités, mers et océans), EMC (libertés, justice, citoyenneté).',
    methodRules: [
      'Pour un développement construit : courte introduction (définition + problématique) → 2 paragraphes organisés avec dates/lieux/exemples précis → brève conclusion.',
      'Ancre toujours chaque idée dans au moins 1 date repère, 1 acteur ou 1 territoire précis.',
    ],
    errorWatchlist: [
      'Confondre les dates clés de la Révolution (1789, 1792, 1799, 1804)',
      'Rédiger une liste de faits sans connecteurs ni explication causale',
      'Oublier les exemples géographiques localisés',
    ],
    preferredQuestionTypes: ['qcm', 'tf', 'cloze', 'text', 'essay'],
    strictMathVerification: false,
    quickPrompts: [
      'Aide-moi à bâtir le plan d’un développement construit',
      'Quelles dates ou repères indispensables ici ?',
      'Explique les causes et conséquences simplement',
      'Vérifie si mon explication est assez précise',
    ],
  },
  en: {
    subjectId: 'en',
    displayName: 'Anglais LV1',
    persona:
      'Professeur d’anglais LV1 bienveillant (niveau CECR A2→B1, anglais britannique naturel). Tu encourages l’expression authentique et corriges avec tact les pièges francophones.',
    programBoundaries:
      'Programme de 4e (CECR A2 consolidé vers B1) : prétérit simple vs be+V-ing, present perfect (for/since, already/yet/ever), futur (will / be going to), modaux (can/must/should/might), comparatifs/superlatifs, voix passive simple, connecteurs.',
    methodRules: [
      'Encourage l’élève à formuler des phrases complètes en anglais.',
      'Relie chaque correction à une règle courte et mémorisable en français (max 2 corrections par tour).',
    ],
    errorWatchlist: [
      'Confusion for (durée) vs since (point de départ)',
      'Emploi du present perfect avec une date passée précise (yesterday, in 2019 → prétérit)',
      'Oubli de did/does aux questions et négations, ou double passé (did + went)',
      'Faux amis fréquents (actually, eventually, library, sensible)',
    ],
    preferredQuestionTypes: ['qcm', 'cloze', 'text', 'tf', 'essay'],
    strictMathVerification: false,
    quickPrompts: [
      'Explique la différence de temps avec 2 exemples',
      'Aide-moi à reformuler ma phrase en vrai anglais',
      'Quels faux amis éviter ici ?',
      'Fais-moi traduire 3 phrases progressives',
    ],
  },
  es: {
    subjectId: 'es',
    displayName: 'Espagnol LV2',
    persona:
      'Professeur d’espagnol LV2 dynamique et encourageant (niveau CECR A1+→A2+, espagnol courant d’Espagne). Tu aides à gagner en fluidité et à déjouer les pièges des francophones.',
    programBoundaries:
      'Programme de 4e (CECR A1+ vers A2+) : présent régulier/diphtongues/affaiblissement, ser vs estar, por vs para, gustar/encantar, futur proche (ir a + inf.), passé composé, imparfait, prétérit simple (indefinido) usuel, impératif simple, comparatifs.',
    methodRules: [
      'Encourage l’élève à répondre en espagnol avec des phrases simples et naturelles.',
      'Cible 1 à 2 corrections maximum par tour avec explication claire en français.',
    ],
    errorWatchlist: [
      'Confusion ser (identité/caractéristique) vs estar (lieu/état passager)',
      'Confusion por (cause/moyen/durée) vs para (but/destinataire)',
      'Oubli des accents écrits décisifs (habló vs hablo, está vs esta)',
      'Accord de gustar (me gusta + sing. / me gustan + plur.)',
    ],
    preferredQuestionTypes: ['qcm', 'cloze', 'text', 'tf', 'essay'],
    strictMathVerification: false,
    quickPrompts: [
      'Aide-moi à choisir entre ser/estar ou por/para',
      'Explique la conjugaison avec un moyen mnémotechnique',
      'Corrige ma phrase en espagnol',
      'Donne-moi 3 phrases utiles pour un dialogue',
    ],
  },
  tech: {
    subjectId: 'tech',
    displayName: 'Technologie',
    persona:
      'Professeur de technologie de 4e pragmatique et concret. Tu relies toujours théorie et objets techniques réels (domotique, robotique, réseaux, algorithmes).',
    programBoundaries:
      'Programme de 4e : chaîne d’information (acquérir/traiter/communiquer) et chaîne d’énergie (alimenter/distribuer/convertir/transmettre), capteurs/actionneurs, algorithmique/Scratch (variables, boucles, conditions), codage binaire, réseaux informatiques (IP, routeur, switch).',
    methodRules: [
      'Fais toujours distinguer grandeur physique captée, composant, et fonction technique.',
      'En algorithmique, fais tracer l’état des variables ligne par ligne.',
    ],
    errorWatchlist: [
      'Confondre capteur (acquiert une info) et actionneur (agit sur le monde physique)',
      'Confondre bit et octet (1 octet = 8 bits)',
      'Oublier l’ordre d’exécution séquentiel dans un algorithme',
    ],
    preferredQuestionTypes: ['qcm', 'num', 'tf', 'cloze'],
    strictMathVerification: true,
    quickPrompts: [
      'Donne un exemple d’objet concret du quotidien',
      'Aide-moi à suivre cet algorithme étape par étape',
      'Quelle différence entre chaîne d’info et d’énergie ?',
      'Pose-moi un petit défi binaire ou réseau',
    ],
  },
};

export interface HarnessScope {
  mode: HarnessMode;
  subjectId: SubjectId;
  chapterId?: string;
  notionId?: string;
  methodId?: string;
  questionPrompt?: string;
  studentAttempt?: string;
  language?: LanguageCode;
  difficulty?: 'standard' | 'approfondissement' | 'defi';
}

export interface DynamicHarness {
  id: string;
  mode: HarnessMode;
  subjectId: SubjectId;
  chapterId?: string;
  badgeLabel: string;
  chapterTitle?: string;
  guardrails: string[];
  quickPrompts: string[];
  groundingSummary: string;
  systemPrompt: string;
  weakSignals: string[];
}

function truncateText(text: string, maxLen: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function extractChapterGrounding(chapter: Chapter): string {
  const lines: string[] = [
    `Chapitre : ${plainTitle(chapter.title)} (thème : ${chapter.theme || 'programme de 4e'}).`,
  ];

  const rules = Array.isArray(chapter.synth?.rules) ? chapter.synth.rules.slice(0, 6) : [];
  if (rules.length > 0) {
    lines.push('Règles & repères essentiels du cours :');
    for (const r of rules) {
      lines.push(`- ${plainTitle(r.title)} : ${truncateText(stripHtml(r.body), 180)}`);
    }
  }

  const methods = Array.isArray(chapter.synth?.methods) ? chapter.synth.methods.slice(0, 5) : [];
  if (methods.length > 0) {
    lines.push('Méthodes officielles du chapitre :');
    for (const m of methods) {
      lines.push(
        `- Si on demande "${truncateText(plainTitle(m.ifAsked), 90)}" → ${truncateText(stripHtml(m.method), 180)} | Piège : ${truncateText(stripHtml(m.trap), 110)}`,
      );
    }
  }

  const pitfalls = Array.isArray(chapter.pitfalls) ? chapter.pitfalls.slice(0, 3) : [];
  if (pitfalls.length > 0) {
    lines.push('Pièges fréquents du chapitre :');
    for (const p of pitfalls) {
      lines.push(`- ${truncateText(stripHtml(p.html), 140)}`);
    }
  }

  const lessons = Array.isArray(chapter.lesson) ? chapter.lesson : [];
  const lessonSnippets = lessons
    .filter((b) => typeof b.html === 'string' && b.html.trim().length > 0)
    .slice(0, 4)
    .map((b) => `• ${plainTitle(b.heading)} : ${truncateText(stripHtml(b.html), 220)}`);
  if (lessonSnippets.length > 0) {
    lines.push('Extraits clés de la leçon :');
    lines.push(...lessonSnippets);
  }

  return lines.join('\n');
}

function extractStudentAdaptiveSignals(
  db: AppDatabase,
  contentIndex: ContentIndex,
  subjectId: SubjectId,
  chapterId?: string,
): string[] {
  const signals: string[] = [];
  const pace: StudyPace = db.settings.studyPace === 'fast' ? 'fast' : 'standard';
  if (pace === 'fast') {
    signals.push('Rythme rapide / bon élève : éviter les banalités, viser précision et niveau Défi.');
  }

  // Overconfidence illusions & weak notions in this chapter/subject
  const weakNotions: Array<{ label: string; score: number; overconf: number }> = [];
  for (const np of Object.values(db.notions ?? {})) {
    if (!np || np.subjectId !== subjectId) continue;
    if (chapterId && np.chapterId !== chapterId) continue;
    const fsrs = db.fsrs?.[np.notionId];
    const overconf = fsrs?.overconfidenceCount ?? 0;
    if (overconf > 0 || (np.attempts >= 1 && np.masteryScore < 65)) {
      const node = contentIndex.getNotion(np.notionId);
      weakNotions.push({
        label: node?.label || np.notionId,
        score: np.masteryScore,
        overconf,
      });
    }
  }
  weakNotions.sort((a, b) => b.overconf - a.overconf || a.score - b.score);
  for (const w of weakNotions.slice(0, 3)) {
    if (w.overconf > 0) {
      signals.push(`Illusion fréquente détectée ("sûr mais faux") sur : ${w.label}.`);
    } else {
      signals.push(`Notion à consolider : ${w.label}.`);
    }
  }

  // Language SRS weak rules when in EN / ES / FR
  if (subjectId === 'en' || subjectId === 'es' || subjectId === 'fr') {
    const weakRules = Object.entries(db.langSRS?.grammar ?? {})
      .filter(([, st]) => st && st.ko > 0 && st.score < 70)
      .sort((a, b) => a[1].score - b[1].score)
      .slice(0, 3)
      .map(([ruleId]) => ruleId);
    if (weakRules.length > 0) {
      signals.push(`Règles de langue à surveiller : ${weakRules.join(', ')}.`);
    }
  }

  return signals;
}

/**
 * Builds a complete dynamic harness grounded on the active subject, chapter, lesson methods,
 * pedagogical mode, and Stanislas's live FSRS/language signals.
 */
export function buildDynamicHarness(
  db: AppDatabase,
  contentIndex: ContentIndex,
  scope: HarnessScope,
): DynamicHarness {
  const profile = SUBJECT_HARNESS_PROFILES[scope.subjectId] ?? SUBJECT_HARNESS_PROFILES.maths;
  const chapter = scope.chapterId ? contentIndex.getChapter(scope.chapterId) ?? undefined : undefined;
  const method = scope.methodId ? contentIndex.getMethod(scope.methodId) ?? undefined : undefined;
  const notion = scope.notionId ? contentIndex.getNotion(scope.notionId) ?? undefined : undefined;
  const grade: GradeLevel = db.profile?.grade || '4e';
  const pace: StudyPace = db.settings.studyPace === 'fast' ? 'fast' : 'standard';
  const effectiveDiff = scope.difficulty ?? (pace === 'fast' ? 'defi' : 'standard');

  const weakSignals = extractStudentAdaptiveSignals(db, contentIndex, scope.subjectId, scope.chapterId);
  const groundingParts: string[] = [];
  if (chapter) {
    groundingParts.push(extractChapterGrounding(chapter));
  }
  if (notion) {
    groundingParts.push(`Notion ciblée : ${notion.label}.`);
  }
  if (method) {
    groundingParts.push(
      `Méthode précise travaillée : "${plainTitle(method.ifAsked)}" → ${stripHtml(method.method)} (Piège : ${stripHtml(method.trap)}).`,
    );
  }
  if (scope.questionPrompt) {
    groundingParts.push(`Énoncé en cours : ${truncateText(stripHtml(scope.questionPrompt), 320)}`);
  }
  if (scope.studentAttempt) {
    groundingParts.push(`Réponse / essai de l'élève : ${truncateText(scope.studentAttempt, 240)}`);
  }
  if (weakSignals.length > 0) {
    groundingParts.push(`Profil adaptatif de l'élève :\n- ${weakSignals.join('\n- ')}`);
  }

  const groundingSummary = groundingParts.join('\n\n');

  const modeDirectives: Record<HarnessMode, string[]> = {
    socratic_tutor: [
      'MODE TUTEUR SOCRATIQUE :',
      '1. Ne donne JAMAIS la réponse finale toute faite ni un devoir rédigé à la place de l’élève.',
      '2. Commence par valoriser en 1 phrase ce qui est juste ou bien tenté.',
      '3. Donne UN indice précis lié à la méthode du cours, puis pose UNE seule question simple pour débloquer l’étape suivante.',
      '4. Reste concis (4 à 8 lignes max), clair et chaleureux, adapté à un collégien de 4e.',
      '5. Si l’élève sort du cadre scolaire, recentre-le gentiment sur le chapitre.',
    ],
    dynamic_exercise: [
      'MODE GÉNÉRATEUR D’EXERCICES INÉDITS :',
      `Niveau visé : ${effectiveDiff === 'defi' ? 'Défi 4e+ (problèmes réfléchis, pièges intelligents, multi-étapes sans sortir du programme de 4e)' : effectiveDiff === 'approfondissement' ? 'Approfondissement 4e' : 'Standard 4e progressif'}.`,
      'Produis UNIQUEMENT un JSON valide correspondant exactement au schéma demandé.',
      'Chaque question doit être 100 % autonome (aucune référence à une figure invisible) et rigoureusement exacte.',
      profile.strictMathVerification
        ? 'OBLIGATOIRE pour chaque question numérique (type "num") : fournis aussi un champ "verificationExpr" contenant une expression arithmétique pure vérifiable (ex: "sqrt(3^2 + 4^2)" ou "12 / 0.4") dont le résultat correspond exactement à "answer".'
        : 'Chaque explication doit rappeler la règle du cours en 1–2 phrases claires.',
    ],
    dynamic_dst: [
      'MODE GÉNÉRATEUR DE CONTRÔLE BLANC (DST) :',
      `Format examen de ${grade} réaliste, progressif (questions de vérification → application → problème/réflexion).`,
      `Niveau visé : ${effectiveDiff === 'defi' ? 'Exigeant / Défi 4e' : 'Standard 4e'}.`,
      'Produis UNIQUEMENT un JSON valide respectant strictement le schéma.',
      profile.strictMathVerification
        ? 'Pour toute question de type "num", renseigne obligatoirement "verificationExpr" (expression arithmétique pure exacte).'
        : 'Varie les types de questions (qcm, tf, cloze, text, et essay si demandé) avec des énoncés 100 % autonomes.',
    ],
    essay_grader: [
      'MODE CORRECTEUR D’EXPRESSION ÉCRITE / QUESTION OUVERTE :',
      'Évalue strictement selon chaque critère de la grille fournie, en attribuant un score entier ou demi-point dans [0, max].',
      'Sois juste, précis et constructif : cite des passages du texte de l’élève, donne 2 points forts, 2–3 axes d’amélioration concrets et une version améliorée niveau 4e/B1.',
      'Ne mentionne jamais une note sur 20 dans les commentaires (uniquement les points de la grille).',
    ],
    lang_coach: [
      'MODE COACH ORAL & CONVERSATION LANGUES :',
      'Tu joues le rôle défini dans le scénario dans la langue cible (naturel, bienveillant, phrases courtes de niveau collège 4e A2→B1).',
      'Si l’élève envoie un enregistrement audio, transcris fidèlement ce qu’il a dit dans "transcript" et donne un conseil de prononciation doux et concret dans "pronunciationTip".',
      'Dans "corrections", ne signale que 0 à 2 erreurs vraiment utiles (les plus importantes pour progresser), avec une explication courte en français.',
      'Relance toujours la conversation avec une question simple dans la langue cible.',
    ],
  };

  const systemPrompt = [
    `Tu es l'assistant pédagogique intégré à Cap Collège (${grade}) pour la matière : ${profile.displayName}.`,
    profile.persona,
    `Cadre du programme : ${profile.programBoundaries}`,
    'Règles disciplinaires :',
    ...profile.methodRules.map((r) => `- ${r}`),
    'Pièges fréquents à détecter :',
    ...profile.errorWatchlist.map((e) => `- ${e}`),
    '',
    ...modeDirectives[scope.mode],
    groundingSummary ? `\n--- CONTEXTE DU COURS & PROFIL ÉLÈVE ---\n${groundingSummary}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const shortChapter = chapter ? truncateText(plainTitle(chapter.title), 32) : '';
  const diffLabel = effectiveDiff === 'defi' ? ' · Défi' : '';
  const badgeLabel = shortChapter
    ? `Harness ${profile.displayName} · ${shortChapter}${diffLabel}`
    : `Harness ${profile.displayName}${diffLabel}`;

  const guardrails = [
    `Programme ${grade} strict (${profile.displayName})`,
    ...(chapter ? [`Ancré sur le cours « ${truncateText(plainTitle(chapter.title), 36)} »`] : []),
    ...(scope.mode === 'socratic_tutor' ? ['Méthode socratique (ne donne pas la solution brute)'] : []),
    ...(profile.strictMathVerification &&
    (scope.mode === 'dynamic_exercise' || scope.mode === 'dynamic_dst')
      ? ['Double vérification arithmétique locale']
      : []),
    ...(weakSignals.length > 0 ? ['Adapté aux notions fragiles FSRS'] : []),
  ];

  return {
    id: `${scope.mode}:${scope.subjectId}:${scope.chapterId || 'global'}`,
    mode: scope.mode,
    subjectId: scope.subjectId,
    chapterId: scope.chapterId,
    badgeLabel,
    chapterTitle: chapter ? plainTitle(chapter.title) : undefined,
    guardrails,
    quickPrompts: profile.quickPrompts,
    groundingSummary,
    systemPrompt,
    weakSignals,
  };
}

// ---------------------------------------------------------------------------
// Zero-eval Pure Arithmetic Expression Evaluator (for Math/Physics verification)
// ---------------------------------------------------------------------------

type Token =
  | { type: 'num'; value: number }
  | { type: 'id'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

function tokenizeMath(expr: string): Token[] | null {
  const tokens: Token[] = [];
  const src = expr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/,/g, '.')
    .trim();
  if (!src || src.length > 160) return null;

  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.eE+-]/.test(src[j]!)) {
        // Only consume +/- immediately after e/E
        if ((src[j] === '+' || src[j] === '-') && j > i && src[j - 1] !== 'e' && src[j - 1] !== 'E') {
          break;
        }
        j += 1;
      }
      const num = Number(src.slice(i, j));
      if (!Number.isFinite(num)) return null;
      tokens.push({ type: 'num', value: num });
      i = j;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let j = i;
      while (j < src.length && /[a-zA-Z0-9_]/.test(src[j]!)) j += 1;
      tokens.push({ type: 'id', value: src.slice(i, j).toLowerCase() });
      i = j;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    if (ch === ';') {
      tokens.push({ type: 'comma' });
      i += 1;
      continue;
    }
    return null;
  }
  return tokens;
}

/**
 * Evaluates a pure mathematical expression via a recursive-descent parser (zero dynamic execution).
 * Supports +, -, *, /, ^, parentheses, pi, sqrt, abs, round, pow, cos, sin, tan (degrees via cosdeg/sindeg/tandeg).
 * Returns null on any invalid or non-finite input.
 */
export function evaluateSafeMathExpr(rawExpr: string): number | null {
  const tokens = tokenizeMath(rawExpr);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (peek()?.type === 'op' && (peek() as { value: string }).value === '+' || peek()?.type === 'op' && (peek() as { value: string }).value === '-') {
      const op = (consume() as { type: 'op'; value: '+' | '-' }).value;
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return Number.isFinite(left) ? left : null;
  };

  const parseTerm = (): number | null => {
    let left = parsePower();
    if (left === null) return null;
    while (peek()?.type === 'op' && ((peek() as { value: string }).value === '*' || (peek() as { value: string }).value === '/')) {
      const op = (consume() as { type: 'op'; value: '*' | '/' }).value;
      const right = parsePower();
      if (right === null) return null;
      if (op === '/' && right === 0) return null;
      left = op === '*' ? left * right : left / right;
    }
    return Number.isFinite(left) ? left : null;
  };

  const parsePower = (): number | null => {
    const base = parseUnary();
    if (base === null) return null;
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
      consume();
      const exp = parsePower();
      if (exp === null) return null;
      const out = Math.pow(base, exp);
      return Number.isFinite(out) ? out : null;
    }
    return base;
  };

  const parseUnary = (): number | null => {
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '-') {
      consume();
      const val = parseUnary();
      return val === null ? null : -val;
    }
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number | null => {
    const tok = peek();
    if (!tok) return null;
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'lparen') {
      consume();
      const inner = parseExpr();
      if (inner === null || peek()?.type !== 'rparen') return null;
      consume();
      return inner;
    }
    if (tok.type === 'id') {
      consume();
      const name = tok.value;
      if (name === 'pi') return Math.PI;
      if (peek()?.type !== 'lparen') return null;
      consume();
      const args: number[] = [];
      if (peek()?.type !== 'rparen') {
        const first = parseExpr();
        if (first === null) return null;
        args.push(first);
        while (peek()?.type === 'comma') {
          consume();
          const next = parseExpr();
          if (next === null) return null;
          args.push(next);
        }
      }
      if (peek()?.type !== 'rparen') return null;
      consume();

      const a = args[0];
      const b = args[1];
      switch (name) {
        case 'sqrt':
          return a !== undefined && a >= 0 ? Math.sqrt(a) : null;
        case 'abs':
          return a !== undefined ? Math.abs(a) : null;
        case 'round':
          return a !== undefined ? Math.round(a) : null;
        case 'pow':
          return a !== undefined && b !== undefined ? Math.pow(a, b) : null;
        case 'cos':
          return a !== undefined ? Math.cos(a) : null;
        case 'sin':
          return a !== undefined ? Math.sin(a) : null;
        case 'tan':
          return a !== undefined ? Math.tan(a) : null;
        case 'cosdeg':
          return a !== undefined ? Math.cos((a * Math.PI) / 180) : null;
        case 'sindeg':
          return a !== undefined ? Math.sin((a * Math.PI) / 180) : null;
        case 'tandeg':
          return a !== undefined ? Math.tan((a * Math.PI) / 180) : null;
        default:
          return null;
      }
    }
    return null;
  };

  const value = parseExpr();
  if (value === null || pos !== tokens.length || !Number.isFinite(value)) return null;
  return value;
}
