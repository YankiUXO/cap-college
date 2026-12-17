#!/usr/bin/env node
/**
 * Cap 4e — Polish Pass V5 (Part 3):
 * Adds bespoke, vivid `storyHook` ({ situation, question, goal }) to ALL 59 pure-4e chapters
 * across all 8 subjects, adds progressive intuition openers on HG-EMC / EN / ES / remaining FR,
 * and syncs exact meta.json counts.
 */
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve('src/data/grades/4e');

const STORY_HOOKS = {
  // ---- MATHS (16 core + 2 annales = 18) ----
  m_rel: {
    situation: 'En montagne, le thermomètre affiche −8 °C le matin et +5 °C l’après-midi ; en plongée, un sous-marin descend à −430 m. Dès qu’on passe sous zéro, les opérations classiques cachent des pièges de signes.',
    question: 'Comment calculer sans erreur des sommes, produits, quotients et enchaînements avec des nombres positifs et négatifs ?',
    goal: 'Maîtriser la règle des signes, les priorités opératoires et le calcul d’écarts sans calculatrice.',
  },
  m_frac: {
    situation: 'Partager équitablement un budget, adapter une recette pour 5/4 des convives ou enchaîner des réductions : les fractions permettent de garder des valeurs EXACTES là où les décimaux s’arrêtent trop tôt.',
    question: 'Pourquoi faut-il un même dénominateur pour additionner mais pas pour multiplier, et comment diviser par une fraction ?',
    goal: 'Additionner, soustraire, multiplier, diviser et simplifier des fractions relatives jusqu’à la forme irréductible.',
  },
  m_pow: {
    situation: 'La lumière parcourt 300 000 000 m par seconde tandis qu’une bactérie mesure 0,000 002 m. Impossible de compter tous ces zéros à l’œil nu sans se tromper !',
    question: 'Comment écrire, comparer et calculer facilement l’infiniment grand et l’infiniment petit ?',
    goal: 'Utiliser les puissances d’exposant positif ou négatif, les règles de calcul sur 10ⁿ et la notation scientifique.',
  },
  m_lit: {
    situation: 'Un magicien te demande de choisir un nombre, de le doubler, d’ajouter 6 puis de diviser par 2… et devine toujours ton résultat ! Son secret n’est pas la magie, c’est le calcul littéral.',
    question: 'Comment transformer une expression avec des lettres (développer, réduire, factoriser) pour prouver une propriété pour TOUS les nombres ?',
    goal: 'Développer (simple et double distributivité), réduire, factoriser et utiliser un contre-exemple ou une preuve algébrique.',
  },
  m_eq: {
    situation: 'Deux salles de sport proposent des tarifs différents (abonnement + prix par séance) : à partir de combien de séances la formule avec abonnement devient-elle gagnante ?',
    question: 'Comment traduire un problème concret en égalité et isoler l’inconnue x sans jamais casser l’équilibre ?',
    goal: 'Résoudre une équation du 1er degré, rédiger une mise en équation en 4 étapes et vérifier la solution.',
  },
  m_pyth: {
    situation: 'Un menuisier pose une étagère dans un angle, un randonneur calcule la diagonale d’un terrain, un architecte vérifie qu’un mur est d’équerre : tous s’appuient sur le triangle rectangle.',
    question: 'Comment calculer une longueur manquante ou prouver qu’un angle est vraiment droit (ou ne l’est pas) ?',
    goal: 'Rédiger impeccablement le théorème de Pythagore, sa réciproque et sa contraposée, en distinguant valeur exacte √ et arrondi.',
  },
  m_prop: {
    situation: 'Soldes à −30 %, TVA à +20 %, deux réductions qui se cumulent… Les pourcentages du quotidien cachent l’un des pièges mathématiques les plus courants !',
    question: 'Comment reconnaître une vraie proportionnalité et calculer instantanément des évolutions successives ou un prix d’origine ?',
    goal: 'Utiliser le produit en croix, la lecture graphique et les coefficients multiplicateurs CM = 1 ± t/100.',
  },
  m_stat: {
    situation: 'Deux classes ont exactement la même moyenne (12/20) au contrôle, pourtant l’une est très homogène et l’autre est coupée en deux extrêmes ! Un seul nombre ne suffit pas à raconter la vérité.',
    question: 'Comment résumer, comparer et critiquer une série de données avec la moyenne pondérée, la médiane et l’étendue ?',
    goal: 'Calculer fréquences, moyenne pondérée, médiane (série triée) et étendue, et savoir les interpréter avec esprit critique.',
  },
  m_proba: {
    situation: 'Jeux de société, tirages au sort, météo « 70 % de risque de pluie » : le hasard semble imprévisible, pourtant les mathématiques permettent de le mesurer avec une précision redoutable.',
    question: 'Comment calculer exactement les chances qu’un événement se produise — ou ne se produise PAS ?',
    goal: 'Calculer une probabilité en équiprobabilité, utiliser l’événement contraire P(Ā) = 1 − P(A) et relier fréquences et probabilités.',
  },
  m_geo: {
    situation: 'Dans l’Antiquité, Thalès a mesuré la hauteur de la grande pyramide de Khéops en utilisant uniquement l’ombre d’un bâton planté dans le sable !',
    question: 'Comment deux droites parallèles dans un triangle permettent-elles de calculer une distance inaccessible ou l’effet d’une maquette à l’échelle k ?',
    goal: 'Appliquer le théorème de Thalès avec rigueur et calculer longueurs (×k), aires (×k²) et volumes (×k³) lors d’un agrandissement/réduction.',
  },
  m4_quadri: {
    situation: 'Pour construire un cadre bien droit ou vérifier qu’un terrain est un vrai rectangle, mesurer les 4 côtés ne suffit pas toujours : les diagonales révèlent toute la géométrie cachée.',
    question: 'Comment passer du parallélogramme au rectangle, au losange ou au carré en choisissant le bon théorème ?',
    goal: 'Démontrer la nature exacte d’un quadrilatère à partir de ses côtés, angles ou diagonales (rédaction On sait que / Or / Donc).',
  },
  m4_cosinus: {
    situation: 'Une rampe d’accès PMR ne doit pas dépasser un certain angle d’inclinaison ; une échelle posée contre un mur forme un angle de sécurité : ici, on relie directement un angle à deux longueurs.',
    question: 'Comment calculer une longueur ou un angle aigu dans un triangle rectangle quand Pythagore ne suffit plus ?',
    goal: 'Appliquer cos(angle) = adjacent / hypoténuse et la touche arccos de la calculatrice (en mode degrés) avec une rédaction rigoureuse.',
  },
  m4_transfo: {
    situation: 'Un téléphérique glisse le long de son câble sans tourner, un logo est dupliqué à l’identique ou agrandi sur une affiche : la géométrie décrit ces déplacements avec précision.',
    question: 'Comment construire l’image d’une figure par translation et prouver que deux triangles sont égaux ou semblables ?',
    goal: 'Construire une translation et utiliser les cas d’égalité / similitude des triangles pour justifier des longueurs ou des angles.',
  },
  m4_espace: {
    situation: 'Combien de cornets coniques peut-on remplir avec un bac de glace ? Comment découper le carton d’un chapeau pointu ? Comment un GPS situe-t-il un navire sur la Terre ?',
    question: 'Comment calculer les volumes de pyramides et cônes, tracer un patron et se repérer en 3D ou sur le globe ?',
    goal: 'Calculer V = (1/3) × Aire_base × h, convertir m³/dm³/L, déterminer l’angle du patron d’un cône et lire des coordonnées (x, y, z) ou (lat, lon).',
  },
  m4_grandeurs: {
    situation: 'Un TGV file à 300 km/h, un four consomme 3 500 W pendant 1 h 30, une carte est au 1/25 000 : dans la vraie vie, les grandeurs se combinent par quotients ou par produits.',
    question: 'Comment jongler sans erreur entre vitesses (km/h ↔ m/s), durées en base 60, échelles, débits et kilowattheures ?',
    goal: 'Convertir durées et vitesses (×3,6), exploiter une échelle 1/N et calculer débits, masses volumiques et énergies (kWh).',
  },
  m4_algo: {
    situation: 'Un programme Scratch exécute vos blocs à la lettre : si une variable est mal initialisée ou si l’angle de rotation est faux de 10°, toute la figure part de travers !',
    question: 'Comment prévoir avec certitude ce que va afficher ou tracer un script Scratch avant même de cliquer sur le drapeau vert ?',
    goal: 'Tenir une table de trace de variables, décoder boucles/conditions et calculer l’angle extérieur 360° ÷ N d’un polygone régulier.',
  },
  m4_annales_dst: {
    situation: 'Les devoirs sur table bilans mélangent plusieurs notions de l’année sur un même problème concret (comme au Brevet).',
    question: 'Comment mobiliser ensemble calcul, géométrie et rédaction structurée sur un sujet complet ?',
    goal: 'S’entraîner en conditions réelles de DST de 4e sur des sujets officiels corrigés.',
  },
  m4_annales_ie: {
    situation: 'Les contrôles courts ciblent un automatisme précis en 15 à 20 minutes : c’est le meilleur test pour savoir si un chapitre est vraiment acquis.',
    question: 'Suis-je capable de réussir les exercices classiques d’un contrôle court sans hésiter ?',
    goal: 'Valider ses réflexes chapitre par chapitre sur des contrôles courts chronométrés.',
  },

  // ---- FRANÇAIS (7) ----
  f_recit: {
    situation: 'Dans une nouvelle réaliste, tout ressemble au vrai monde ; dans une nouvelle fantastique, un détail étrange fait basculer le lecteur dans le doute : rêve, folie ou surnaturel ?',
    question: 'Par quels procédés un auteur rend-il un récit crédible… puis inquiétant ?',
    goal: 'Distinguer réalisme et fantastique, analyser point de vue (focalisation), cadre spatio-temporel et indices d’étrangeté.',
  },
  f_gram: {
    situation: 'Dans « Le chat regarde la souris » et « La souris regarde le chat », les mots ont la MÊME nature (noms), mais leur rôle dans la phrase est totalement inversé !',
    question: 'Comment ne plus jamais confondre la classe grammaticale (nature) et la fonction d’un mot ou d’un groupe de mots ?',
    goal: 'Identifier à coup sûr classes grammaticales et fonctions (sujet, COD, COI, attribut, compléments circonstanciels, épithète).',
  },
  f_conj: {
    situation: 'Sans les bons temps verbaux et les bons accords du participe passé, un récit perd sa chronologie et multiplie les fautes d’orthographe en dictée et en rédaction.',
    question: 'Comment choisir entre imparfait, passé simple et plus-que-parfait, et accorder sans erreur les participes passés ?',
    goal: 'Maîtriser les valeurs des temps du récit et les règles d’accord du participe passé (être, avoir, sans auxiliaire).',
  },
  f_poe: {
    situation: 'Pourquoi un vers de Hugo ou une réplique de Molière marque-t-il davantage qu’une phrase ordinaire ? Grâce au rythme, aux sonorités et aux images cachées (métaphores, antithèses, hyperboles).',
    question: 'Comment décoder la versification, les figures de style et le comique au théâtre pour enrichir son analyse ?',
    goal: 'Identifier les grandes figures de style, compter les syllabes d’un vers et analyser une scène de théâtre.',
  },
  f_info: {
    situation: 'Chaque jour sur les réseaux sociaux, des informations vérifiées côtoient des rumeurs, des titres pièges et des images truquées.',
    question: 'Comment vérifier la fiabilité d’une source, repérer un angle journalistique et démonter une infox (fake news) ?',
    goal: 'Analyser un article de presse (sources, faits vs opinions, titre/chapô) et exercer son esprit critique face aux médias.',
  },
  f_paragraphe_argumente_202611: {
    situation: 'En devoir de français comme en histoire, donner son avis en deux lignes ne suffit pas : le correcteur attend une démonstration construite qui convainc étape par étape.',
    question: 'Comment structurer un paragraphe argumenté solide avec connecteurs logiques, arguments expliqués et exemples précis ?',
    goal: 'Rédiger un paragraphe argumenté complet et nuancé (Idée → Argument → Exemple → Bilan) en maîtrisant les connecteurs.',
  },
  f4_phrase: {
    situation: 'Pour nuancer une pensée, rapporter les paroles d’un personnage ou mettre en valeur l’objet d’une action, la phrase simple ne suffit plus : on assemble plusieurs propositions.',
    question: 'Comment reconnaître propositions juxtaposées, coordonnées et subordonnées, et passer de la voix active à la voix passive ?',
    goal: 'Analyser la phrase complexe (relatives, complétives, circonstancielles), la voix passive et le discours rapporté.',
  },

  // ---- PHYSIQUE-CHIMIE (5) ----
  p_int: {
    situation: 'Si tu branches trop d’appareils sur la même multiprise à la maison, le disjoncteur saute pour éviter l’incendie ! Tout se joue autour d’une grandeur invisible : l’intensité du courant.',
    question: 'Comment circule l’intensité électrique dans un circuit en série ou en dérivation, et comment la mesurer sans griller l’appareil ?',
    goal: 'Brancher un ampèremètre en série, convertir mA ↔ A et appliquer les lois d’unicité et d’additivité (loi des nœuds).',
  },
  p_tens: {
    situation: 'Une pile plate fournit 4,5 V, une batterie de téléphone 3,7 V, une prise murale 230 V — pourtant une même lampe ne brille pas pareil selon le circuit.',
    question: 'Comment se répartit la tension dans un circuit et comment la loi d’Ohm U = R × I relie-t-elle tension, résistance et intensité ?',
    goal: 'Mesurer une tension au voltmètre (en dérivation), appliquer les lois des tensions et calculer U, R ou I avec la loi d’Ohm.',
  },
  p_mat: {
    situation: 'Quand du carbone brûle dans un barbecue ou que du vinaigre réagit avec du bicarbonate, des gaz apparaissent et la matière semble changer… pourtant la balance indique exactement la même masse !',
    question: 'Comment les atomes se réorganisent-ils lors d’une transformation chimique et comment équilibrer son équation ?',
    goal: 'Distinguer transformation physique vs chimique, écrire les formules de molécules usuelles et ajuster une équation chimique (Lavoisier).',
  },
  p_sig: {
    situation: 'Tu comptes 3 secondes entre l’éclair et le coup de tonnerre : l’orage est à environ 1 km ! La physique des signaux lumineux et sonores sert autant à la météo qu’aux sonars et à l’astronomie.',
    question: 'Comment se propagent la lumière et le son, et comment calculer une distance grâce à leur vitesse ?',
    goal: 'Utiliser v = d / t avec la vitesse du son (340 m/s) et de la lumière (300 000 km/s), l’année-lumière et les échographies/sonars.',
  },
  p4_mvt: {
    situation: 'Une fusée qui décolle, une pomme qui tombe, un satellite qui tourne autour de la Terre : pourquoi les objets accélèrent-ils, ralentissent-ils ou changent-ils de trajectoire ?',
    question: 'Comment décrire rigoureusement un mouvement (référentiel, trajectoire, vitesse) et représenter les forces qui agissent sur un objet ?',
    goal: 'Caractériser un mouvement, tracer un diagramme objet-interactions (DOI) et représenter une force (vecteur, unité N).',
  },

  // ---- SVT (5) ----
  s_geo: {
    situation: 'Pourquoi le Japon et la Californie tremblent-ils régulièrement alors que le centre de la France est calme ? La réponse se cache sous nos pieds, à des dizaines de kilomètres de profondeur.',
    question: 'Comment le mouvement lent des plaques lithosphériques explique-t-il les séismes, les volcans et la formation des montagnes ?',
    goal: 'Expliquer l’origine d’un séisme, comparer volcanisme effusif vs explosif et relier ces phénomènes à la tectonique des plaques.',
  },
  s_rep: {
    situation: 'À l’adolescence, le corps change profondément : l’apparition des caractères sexuels secondaires et la capacité de se reproduire sont orchestrées par un dialogue chimique précis.',
    question: 'Comment les hormones déclenchent-elles la puberté et comment se déroulent la fécondation, la grossesse et la maîtrise de la reproduction ?',
    goal: 'Expliquer le rôle des hormones, le cycle reproducteur, la fécondation et les principes de la contraception et de la protection contre les IST.',
  },
  s_nerf: {
    situation: 'Tu rattrapes un stylo qui tombe en moins d’une demi-seconde : entre l’œil qui voit la chute et la main qui se referme, tout un réseau électrique et chimique s’est activé.',
    question: 'Comment les messages nerveux voyagent-ils des organes sensoriels au cerveau puis aux muscles, et comment les synapses transmettent-elles l’information ?',
    goal: 'Schématiser le trajet du message nerveux, expliquer le fonctionnement d’une synapse et l’effet des perturbations (fatigue, substances).',
  },
  s_imm: {
    situation: 'Une petite coupure au doigt rougit, chauffe et guérit en quelques jours ; un vaccin protège pendant des années : notre organisme possède une armée spécialisée incroyablement efficace.',
    question: 'Comment le corps distingue-t-il les microbes utiles des pathogènes et déclenche-t-il phagocytose, anticorps et mémoire immunitaire ?',
    goal: 'Expliquer barrières naturelles, réaction inflammatoire/phagocytose, action des lymphocytes, antibiotiques vs antiviraux et vaccination.',
  },
  s4_risques: {
    situation: 'Crues éclair, vagues de chaleur, recul des glaciers et érosion de la biodiversité : l’activité humaine modifie aujourd’hui l’équilibre climatique et les écosystèmes.',
    question: 'Quelle différence y a-t-il entre météo et climat, aléa et risque, et comment agir concrètement face au changement climatique ?',
    goal: 'Analyser un risque naturel (Aléa × Enjeux), distinguer météo/climat, expliquer l’effet de serre additionnel et les mesures de prévention.',
  },

  // ---- HISTOIRE-GÉO & EMC (10) ----
  h_xviii: {
    situation: 'Au XVIIIᵉ siècle, les ports européens s’enrichissent grâce au grand commerce maritime et à la traite atlantique, tandis que des philosophes osent remettre en cause le pouvoir absolu du roi.',
    question: 'Comment le commerce triangulaire et les idées des Lumières ont-ils fissuré l’Ancien Régime jusqu’aux révolutions ?',
    goal: 'Expliquer le commerce triangulaire et l’esclavage, les idées clés des Lumières (séparation des pouvoirs, tolérance) et l’Encyclopédie.',
  },
  h_rev: {
    situation: 'En 1789, les sujets du roi deviennent des citoyens ; en 1804, un général corse se couronne Empereur : en 26 ans, la France bascule dans l’époque contemporaine.',
    question: 'Comment la Révolution française et l’Empire ont-ils transformé durablement la France et l’Europe (1789–1815) ?',
    goal: 'Maîtriser les grandes étapes et repères (1789, 1792, Terreur, Code civil 1804, 1815) et expliquer l’héritage politique et social.',
  },
  h_ind: {
    situation: 'En quelques décennies, machines à vapeur, usines, chemin de fer et charbon bouleversent les paysages, font exploser les villes et créent deux nouvelles classes : bourgeoisie et ouvriers.',
    question: 'Comment l’industrialisation transforme-t-elle l’économie, les sociétés et les idées politiques en Europe au XIXᵉ siècle ?',
    goal: 'Analyser les transformations techniques, l’essor urbain, les conditions de vie ouvrières et les grands courants politiques du XIXᵉ siècle.',
  },
  h_col: {
    situation: 'À la fin du XIXᵉ siècle, les puissances européennes se partagent presque toute l’Afrique et une grande partie de l’Asie au nom d’une prétendue « mission civilisatrice ».',
    question: 'Quels sont les ressorts des conquêtes coloniales et comment fonctionnent les sociétés coloniales inégalitaires ?',
    goal: 'Expliquer les motivations économiques/politiques, l’organisation du partage colonial (Berlin 1884–1885) et le statut des colonisés.',
  },
  h_rep: {
    situation: 'Après un siècle d’hésitations entre rois, empereurs et républiques, la IIIᵉ République finit par s’enraciner grâce à l’école gratuite, aux libertés et à des symboles partagés.',
    question: 'Comment la IIIᵉ République s’impose-t-elle durablement malgré les crises (affaire Dreyfus) et fonde-t-elle la laïcité (1905) ?',
    goal: 'Connaître les grandes lois républicaines (lois Ferry, 1881, 1905), les symboles et les grands débats de la IIIᵉ République.',
  },
  g_urb: {
    situation: 'Aujourd’hui, plus d’un humain sur deux vit en ville, et certaines métropoles comme Tokyo, Lagos ou New York dépassent 20 millions d’habitants !',
    question: 'Comment les métropoles concentrent-elles les richesses et transforment-elles les paysages urbains au Nord comme au Sud ?',
    goal: 'Décrire l’organisation d’une métropole (CBD, périphéries, bidonvilles/gentrification) et les défis de la ville durable.',
  },
  g_mob: {
    situation: 'Touristes internationaux, travailleurs qualifiés, étudiants ou réfugiés fuyant les guerres : jamais les êtres humains ne se sont autant déplacés d’un pays à l’autre.',
    question: 'Quelles sont les grandes causes, trajectoires et conséquences des mobilités humaines transnationales aujourd’hui ?',
    goal: 'Distinguer migrations et tourisme international, localiser les grands foyers de départ/accueil et analyser les enjeux des frontières.',
  },
  g_mer: {
    situation: 'Ton smartphone, tes vêtements et l’essentiel de nos matières premières arrivent par porte-conteneurs géants et câbles sous-marins : 80 % du commerce mondial passe par la mer !',
    question: 'Pourquoi les mers et océans sont-ils devenus des espaces stratégiques indispensables mais aussi fragiles et disputés ?',
    goal: 'Expliquer la maritimisation (façades maritimes, détroits, ZIP, ZEE) et les tensions économiques et environnementales en mer.',
  },
  emc4_lib: {
    situation: 'Liberté d’expression sur les réseaux, droit à la vie privée, respect des convictions de chacun : nos libertés sont précieuses mais s’arrêtent là où elles nuisent à autrui.',
    question: 'Comment la loi garantit-elle nos libertés individuelles et collectives tout en protégeant la laïcité et le débat démocratique ?',
    goal: 'Distinguer libertés fondamentales et limites légales (diffamation, cyberharcèlement), expliquer la laïcité et l’information responsable.',
  },
  emc4_just: {
    situation: 'Un conflit de voisinage, un vol de vélo ou un délit grave ne sont pas jugés de la même façon — et un mineur bénéficie d’une justice spécifique centrée sur l’éducation.',
    question: 'Comment fonctionne la justice en France pour garantir un procès équitable et protéger les mineurs ?',
    goal: 'Distinguer justice civile et pénale, connaître les principes (présomption d’innocence, appel) et le rôle du juge des enfants.',
  },

  // ---- ANGLAIS (6) ----
  a_pres: {
    situation: 'En français, « Je joue au tennis » peut vouloir dire « en ce moment même » ou « tous les samedis ». En anglais, c’est IMPOSSIBLE d’utiliser le même temps pour les deux !',
    question: 'Comment choisir instantanément entre Present Simple (habitude/vérité) et Present Continuous (action en cours) ?',
    goal: 'Construire affirmatives, négatives et questions avec do/does vs be + V-ing sans jamais oublier le -s de la 3ᵉ personne.',
  },
  a_past: {
    situation: 'Pour raconter un souvenir ou une enquête policière (« Je marchais dans la rue quand soudain j’ai entendu un cri »), l’anglais combine deux temps du passé très complémentaires.',
    question: 'Quand utiliser le Past Simple (fait daté/terminé) vs le Past Continuous (décor/action interrompue) ?',
    goal: 'Maîtriser les verbes réguliers (-ed) et irréguliers, did/didn’t, was/were + V-ing et l’articulation when / while.',
  },
  a_perf: {
    situation: '« J’habite ici depuis 5 ans » ou « J’ai déjà visité Londres » : en anglais, ces phrases relient le passé au présent et exigent un temps qui n’existe pas tel quel en français.',
    question: 'Comment utiliser le Present Perfect (have/has + V-en) et choisir entre FOR (durée) et SINCE (point de départ) ?',
    goal: 'Distinguer Present Perfect et Past Simple, utiliser already/yet/ever/never et maîtriser for vs since.',
  },
  a_comp: {
    situation: 'Comparer deux villes, désigner le record absolu ou exprimer une règle/un conseil (must, should, can) : des outils indispensables pour argumenter à l’oral comme à l’écrit.',
    question: 'Comment former comparatifs et superlatifs (adjectifs courts vs longs) et nuancer ses phrases avec les modaux ?',
    goal: 'Former sans erreur comparatifs/superlatifs (dont good/bad/far) et employer can, must, mustn’t, have to et should.',
  },
  a_kill_rumours_202611: {
    situation: 'Une rumeur circule au collège ou sur les réseaux : comment raconter l’incident au passé en anglais, interroger les témoins et rétablir les faits avec précision ?',
    question: 'Comment mobiliser le vocabulaire des médias/rumeurs et les temps du passé pour mener une enquête en anglais ?',
    goal: 'Rédiger un récit au passé clair et structuré sur le thème des rumeurs et de l’esprit critique.',
  },
  a4_fut_rel: {
    situation: 'Parler de ses projets (will vs be going to), relier deux phrases avec who/which/where ou mettre l’accent sur un objet grâce au passif : le palier clé de fin de 4e !',
    question: 'Comment exprimer le futur selon l’intention, utiliser les pronoms relatifs et former la voix passive ?',
    goal: 'Distinguer will / going to, choisir who/which/that/where et construire be + participe passé à la voix passive.',
  },

  // ---- ESPAGNOL (5) ----
  e_pres: {
    situation: 'Pour se présenter, parler de sa journée et de ses goûts en espagnol, le présent est la base — mais certains verbes changent leur voyelle (diphtongues) ou ont un « yo » irrégulier.',
    question: 'Comment conjuguer au présent les verbes réguliers (-ar/-er/-ir), à diphtongue (e→ie, o→ue) et les grands irréguliers ?',
    goal: 'Conjuguer avec aisance au présent de l’indicatif et repérer les verbes à diphtongue et affaiblissement.',
  },
  e_ser: {
    situation: 'En français, on n’a qu’un seul verbe « être ». En espagnol, dire « Soy cansado » au lieu de « Estoy cansado » change complètement le sens de ta phrase !',
    question: 'Comment choisir sans hésiter entre SER (identité/durable), ESTAR (lieu/état), HAY (il y a) et construire GUSTAR ?',
    goal: 'Distinguer ser vs estar vs hay en contexte et accorder gustar / encantar avec le sujet réel (gusta / gustan).',
  },
  e_pret: {
    situation: '« Hier je suis allé au cinéma et j’ai vu un film génial » : pour raconter des actions terminées et datées dans le passé, l’espagnol utilise le pretérito indefinido.',
    question: 'Comment former le passé simple espagnol (réguliers et grands irréguliers comme fui, tuve, hice) ?',
    goal: 'Conjuguer et employer le pretérito indefinido avec les marqueurs temporels (ayer, el año pasado, en 1492).',
  },
  e_obl: {
    situation: 'Donner un conseil, exprimer ce qu’il faut faire (tener que / hay que), annoncer ses projets (ir a + infinitif) ou donner une consigne à l’impératif : l’espagnol de l’action !',
    question: 'Comment distinguer obligation personnelle vs impersonnelle, former le futur proche et l’impératif positif ?',
    goal: 'Employer tener que / hay que / deber, construire ir a + infinitif et conjuguer l’impératif courant.',
  },
  e4_imp_por: {
    situation: 'Raconter ses souvenirs d’enfance à l’imparfait, choisir entre por et para (deux façons de dire « pour » !) et comparer : trois clés pour passer au niveau supérieur en 4e.',
    question: 'Comment articuler imparfait et prétérit, choisir entre por et para et former les comparatifs ?',
    goal: 'Conjuguer l’imparfait (dont era, iba, veía), distinguer por (cause/moyen) vs para (but/destinataire) et utiliser más/menos/tan… que/como.',
  },

  // ---- TECHNOLOGIE (3) ----
  t_chaine: {
    situation: 'Un store banne qui se replie tout seul quand le vent se lève ou un portail motorisé qui s’arrête devant un obstacle : comment un tout petit capteur commande-t-il un moteur puissant ?',
    question: 'Comment un système automatisé sépare-t-il son « cerveau » (chaîne d’information) et ses « muscles » (chaîne d’énergie) ?',
    goal: 'Identifier capteurs, traitement, distribution et conversion d’énergie, et calculer puissance (P = U × I) et rendement.',
  },
  t_prog: {
    situation: 'Une machine est ultra-rapide mais ne devine JAMAIS rien d’implicite : pour automatiser une serre ou faire dessiner un polygone à un robot, chaque étape doit être décrite avec une logique implacable.',
    question: 'Comment concevoir un algorithme fiable avec variables, conditions (ET/OU/NON) et boucles — et éviter les bugs classiques en Scratch ?',
    goal: 'Lire un algorigramme, tenir une table de trace, maîtriser les 3 familles de boucles et la règle des 360° ÷ N en Scratch.',
  },
  t_res: {
    situation: 'Quand tu envoies une photo depuis ton smartphone ou un devoir sur l’ENT, un simple fil électrique ou une fibre qui ne connaît que 0 et 1 transporte l’image à l’autre bout du monde en une fraction de seconde.',
    question: 'Comment les bits et octets codent-ils l’information, comment une adresse IP et un routeur la guident-ils, et quel est l’impact réel du « cloud » ?',
    goal: 'Convertir binaire ↔ décimal (octet = 8 bits), lire une IPv4, calculer un débit (Mo/s = Mbit/s ÷ 8) et distinguer Internet vs Web.',
  },
};

const EXTRA_INTUITIONS = {
  f_recit: 'Avant d’analyser un texte littéraire, demande-toi toujours quel effet l’auteur cherche à produire chez toi : te faire croire à la réalité (réalisme) ou te faire douter de ce que tu lis (fantastique) ?',
  f_poe: 'La poésie et le théâtre sont faits pour être entendus à voix haute : repérer les images (figures de style) et le rythme, c’est découvrir la « boîte à outils » qui crée l’émotion ou le rire.',
  f_info: 'Face à une info qui circule en ligne, le bon réflexe de 4e est la règle des 3 questions : Qui parle ? D’où vient la preuve ? Dans quel but ce titre a-t-il été choisi ?',
  h_xviii: 'Imagine l’Europe en 1750 : des navires traversent l’Atlantique chargés de sucre, de café et hélas d’esclaves, tandis que dans les salons on imprime en secret des livres qui réclament la liberté.',
  h_rev: 'En mai 1789, la France est en faillite et le pain manque ; en quelques semaines, le Tiers État renverse des siècles de privilèges. Suivons ce bouleversement étape par étape !',
  h_ind: 'En moins d’un siècle, la machine à vapeur remplace la force musculaire, le train rétrécit les distances et des millions de paysans quittent les campagnes pour les usines.',
  h_col: 'Pourquoi l’Europe du XIXᵉ siècle se lance-t-elle dans la conquête de continents entiers ? Regardons ensemble les intérêts économiques, les rivalités politiques et la réalité vécue par les colonisés.',
  h_rep: 'En 1870, la République est fragile et minoritaire ; trente ans plus tard, elle est solidement ancrée dans chaque commune grâce à la mairie et à l’école publique.',
  g_urb: 'Prends de la hauteur sur n’importe quelle grande ville du monde : un centre d’affaires dense, des quartiers résidentiels qui s’étalent, et des défis géants de transports et de logement.',
  g_mob: 'Chaque année, plus d’un milliard de touristes et des centaines de millions de migrants franchissent des frontières : cartographions qui se déplace, pourquoi, et vers où.',
  g_mer: 'Les océans couvrent 71 % de la planète et sont devenus les autoroutes invisibles de la mondialisation : suivez un porte-conteneurs de Shanghai jusqu’au Havre !',
  emc4_lib: 'La liberté ne signifie pas « faire tout ce qu’on veut » : en démocratie, la loi protège tes droits exactement parce qu’elle fixe les limites qui protègent aussi les autres.',
  emc4_just: 'Pourquoi la justice est-elle symbolisée par une balance et un glaive ? Parce qu’elle doit peser équitablement les preuves et appliquer la loi de manière indépendante.',
  a_pres: 'Astuce mentale immédiate : pose-toi la question « Est-ce que c’est EN TRAIN de se passer sous mes yeux (be + V-ing) ou est-ce une HABITUDE / vérité générale (Present Simple) ? »',
  a_past: 'Visualise un film : le décor continu en arrière-plan utilise was/were + V-ing (Past Continuous), et l’événement soudain qui coupe la scène utilise le Past Simple !',
  a_perf: 'En anglais, dès qu’une action passée a un résultat visible MAINTENANT ou continue jusqu’à aujourd’hui, le pont entre passé et présent s’appelle le Present Perfect.',
  a_comp: 'Avant de comparer en anglais, compte simplement les syllabes de l’adjectif : court (1 syllabe → -er / the -est) ou long (2+ syllabes → more / the most) !',
  a_kill_rumours_202611: 'Lis chaque indice comme un journaliste junior : repère les verbes au passé et le vocabulaire de l’enquête pour distinguer les faits vérifiés des rumeurs.',
  a4_fut_rel: 'Pour choisir le bon futur en anglais, demande-toi si tu décides sur le moment (will) ou si ton plan est déjà prévu d’avance (be going to).',
  e_pres: 'Regarde d’abord la terminaison de l’infinitif (-ar, -er ou -ir) : elle te donne immédiatement toute la famille de terminaisons du présent !',
  e_ser: 'Moyen mnémotechnique infaillible : SER = ce qui définit (identité, origine, métier, heure) ; ESTAR = où l’on est et comment l’on se sent à l’instant T !',
  e_pret: 'Dès que tu repères un repère temporel coupé du présent (ayer, anoche, en 2020), dégaine le pretérito indefinido !',
  e_obl: 'Retiens la différence en un clin d’œil : « hay que » s’adresse à tout le monde en général (« il faut »), alors que « tener que » se conjugue pour une personne précise (« je dois / tu dois »).',
  e4_imp_por: 'Pour ne plus confondre por et para : POR regarde vers la CAUSE ou le chemin parcouru, tandis que PARA pointe vers l’OBJECTIF ou le destinataire !',
};

const subjects = ['maths', 'fr', 'phys', 'svt', 'hg', 'en', 'es', 'tech'];
let hooksApplied = 0;

for (const s of subjects) {
  const filePath = path.join(DATA_DIR, `${s}.json`);
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  for (const ch of data.chapters) {
    const hook = STORY_HOOKS[ch.id];
    if (hook) {
      ch.storyHook = hook;
      hooksApplied += 1;
    }
    const extraIntro = EXTRA_INTUITIONS[ch.id];
    if (extraIntro) {
      const firstContent = (ch.lesson || []).find((b) => b.html && b.html.trim().length > 0);
      if (firstContent && !firstContent.html.includes('cap-step-intuition')) {
        firstContent.html = `<p class="cap-step-intuition"><strong>💡 Pour démarrer :</strong> ${extraIntro}</p>\n${firstContent.html}`;
      }
    }
  }
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n');
}

// Recompute meta.json exact sub-collection counts after all Part 1-3 updates
const metaPath = path.join(DATA_DIR, 'meta.json');
const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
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

console.log('Polish StoryHooks All-59 complete:', {
  hooksApplied,
  totalChapters,
  totalFlashcards,
  totalGlossary,
  totalMethods,
  totalRules,
});
