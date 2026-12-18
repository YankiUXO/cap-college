import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../src/data/grades/4e');

const SUBJECT_FILES = [
  'maths.json',
  'phys.json',
  'tech.json',
  'svt.json',
  'fr.json',
  'hg.json',
  'en.json',
  'es.json',
];

function cleanEditorialGlitches(value, isTech = false) {
  if (typeof value === 'string') {
    let out = value
      .replace(/\bde\s+l['’]Contrôle\b/g, 'du Contrôle')
      .replace(/\bde\s+l['’]contrôle\b/g, 'du contrôle')
      .replace(/\bà\s+l['’]Contrôle\b/g, 'au Contrôle')
      .replace(/\bà\s+l['’]contrôle\b/g, 'au contrôle')
      .replace(/\bL['’]Contrôle\b/g, 'Le Contrôle')
      .replace(/\bL['’]contrôle\b/g, 'Le contrôle')
      .replace(/\bl['’]Contrôle\b/g, 'le Contrôle')
      .replace(/\bl['’]contrôle\b/g, 'le contrôle')
      .replace(/\bPourquoi ne attrape-t-on\b/g, 'Pourquoi n’attrape-t-on')
      .replace(/\b3 grandes régimes\b/g, '3 grands régimes')
      .replace(/\bet numérotez l’ordre\b/g, 'et numéroter l’ordre');
    if (isTech) {
      out = out
        .replace(/\badresse\s+adresse\b/gi, 'adresse')
        .replace(/\bserveur\s+serveur\b/gi, 'serveur');
    }
    return out;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cleanEditorialGlitches(item, isTech));
  }
  if (value && typeof value === 'object') {
    const res = {};
    for (const [k, v] of Object.entries(value)) {
      res[k] = cleanEditorialGlitches(v, isTech);
    }
    return res;
  }
  return value;
}

const T_RES_SYNTH_FIG = {
  $fig: 'FLOW',
  args: [
    560,
    260,
    [
      ['b', 130, 58, '1. BIT (0 ou 1)\nInterrupteur OFF / ON', '#2563eb'],
      ['o', 430, 58, '2. OCTET = 8 bits\n256 valeurs (0 à 255)', '#059669'],
      ['u', 130, 200, '3. USAGES CONCRETS\nASCII · Pixel RVB · IPv4', '#7c3aed'],
      ['d', 430, 200, '4. DÉBIT INTERNET\nMbit/s ÷ 8 = Mo/s', '#d97706'],
    ],
    [
      ['b', 'o', '× 8 bits'],
      ['o', 'u', 'code'],
      ['o', 'd', 'transfert'],
    ],
    { bw: 210, bh: 72 },
  ],
};

const T_RES_LESSON_1_HTML = `<p class="cap-step-intuition"><strong>💡 Pour démarrer :</strong> Un câble Ethernet, une puce mémoire ou une fibre optique ne comprennent ni les lettres, ni les sons, ni les couleurs : chaque micro-transistor ne sait faire que comme un minuscule <b>interrupteur</b> — soit le courant/la lumière est coupé (<code>0</code> = OFF), soit il passe (<code>1</code> = ON). Tout ton téléphone repose sur ces milliards de <code>0</code> et de <code>1</code> ultra-rapides.</p>
<p><b>Étape A — Pourquoi tout coder avec des 0 et des 1 ? (Bit, texte, pixel, son) :</b><br>L’unité élémentaire d’information est le <b>bit</b> (<i>binary digit</i> : <code>0</code> ou <code>1</code>). Comme un seul interrupteur ne donne que 2 choix, l’informatique regroupe les bits par paquets de <b>8 bits</b> appelés <b>1 octet</b> (2⁸ = <b>256 combinaisons possibles</b>, de <b>0</b> à <b>255</b>) :<br>• <b>Texte (code ASCII / UTF-8) :</b> chaque caractère a un numéro d’octet — par exemple la lettre majuscule <code>'A'</code> porte le code <b>65</b> (<code>01000001</code>) et <code>'a'</code> le code <b>97</b>.<br>• <b>Image numérique :</b> chaque point de ton écran (<b>pixel</b>) mélange 3 octets — 1 pour le <b>Rouge</b> (0–255), 1 pour le <b>Vert</b> (0–255) et 1 pour le <b>Bleu</b> (0–255), soit plus de 16 millions de couleurs !<br>• <b>Son &amp; vidéo :</b> l’amplitude sonore est mesurée puis enregistrée sous forme de nombres binaires.</p>
<p><b>Étape B — Comparer la Base 10 (humains) et la Base 2 (ordinateurs) :</b><br>En <b>base 10</b>, chaque colonne vers la gauche vaut <b>10 fois plus</b> (unités × 1, dizaines × 10, centaines × 100). En <b>binaire (base 2)</b>, chaque colonne vers la gauche vaut <b>2 fois plus</b> : <b>128 · 64 · 32 · 16 · 8 · 4 · 2 · 1</b>. Pour convertir un octet en décimal, on additionne simplement les poids des colonnes allumées à <code>1</code> :</p>
<table class="t">
  <thead>
    <tr>
      <th>Poids en Base 2</th>
      <th>128</th><th>64</th><th>32</th><th>16</th><th>8</th><th>4</th><th>2</th><th>1</th>
      <th>Valeur &amp; sens concret</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><b>Exemple 1 : <code>00101010</code></b></td>
      <td>0</td><td>0</td><td><b>1</b></td><td>0</td><td><b>1</b></td><td>0</td><td><b>1</b></td><td>0</td>
      <td>32 + 8 + 2 = <b>42</b></td>
    </tr>
    <tr>
      <td><b>Exemple 2 : <code>01000001</code></b></td>
      <td>0</td><td><b>1</b></td><td>0</td><td>0</td><td>0</td><td>0</td><td>0</td><td><b>1</b></td>
      <td>64 + 1 = <b>65</b> → lettre <code>'A'</code> en <b>ASCII</b></td>
    </tr>
    <tr>
      <td><b>Exemple 3 : <code>11000000</code></b></td>
      <td><b>1</b></td><td><b>1</b></td><td>0</td><td>0</td><td>0</td><td>0</td><td>0</td><td>0</td>
      <td>128 + 64 = <b>192</b> → 1<sup>er</sup> octet IPv4 de ta box</td>
    </tr>
  </tbody>
</table>
<p><i>Méthode dans l’autre sens (décimal → binaire) :</i> pour coder <b>192</b>, on prend le plus grand poids ≤ 192 : on allume <b>128</b> (reste 64), puis on allume <b>64</b> (reste 0), et tous les autres bits restent à <code>0</code> → <code>11000000</code>.</p>
<p><b>Étape C — Ordres de grandeur des capacités de stockage (octets) :</b></p>
<table class="t">
  <thead>
    <tr><th>Unité</th><th>Équivalence exacte (système international)</th><th>Exemple du quotidien (13 ans)</th></tr>
  </thead>
  <tbody>
    <tr><td><b>1 bit (b)</b></td><td>0 ou 1 (un choix oui/non)</td><td>État d’un interrupteur logique</td></tr>
    <tr><td><b>1 octet (o)</b></td><td><b>8 bits</b> (valeurs de 0 à 255)</td><td>1 caractère simple (<code>'A'</code>)</td></tr>
    <tr><td><b>1 kilo-octet (Ko)</b></td><td>1 000 octets (10³ o)</td><td>1 court message texte (≈ 2 Ko)</td></tr>
    <tr><td><b>1 méga-octet (Mo)</b></td><td>1 000 Ko = 10⁶ octets</td><td>1 photo smartphone (≈ 3 Mo) ou 1 MP3</td></tr>
    <tr><td><b>1 giga-octet (Go)</b></td><td>1 000 Mo = 10⁹ octets</td><td>1 film HD en streaming (≈ 3 Go)</td></tr>
  </tbody>
</table>
<p><b>Étape D — Adresse IPv4 et le piège classique du débit (<code>Mbit/s</code> vs <code>Mo/s</code>) :</b><br>• Une <b>adresse IPv4</b> (ex. <code>192.168.1.10</code>) aligne <b>4 octets</b> (= 32 bits) séparés par des points. Chaque nombre étant codé sur 1 octet, il est obligatoirement compris entre <b>0</b> (<code>00000000</code>) et <b>255</b> (<code>11111111</code>) : une adresse comme <code>192.168.1.300</code> est impossible ! Les 3 premiers octets (<code>192.168.1</code>) désignent la rue (le réseau local) et le dernier (<code>10</code>) le numéro de maison (la machine).<br>• <b>Attention au piège d’unité :</b> la taille d’un fichier se mesure en <b>octets</b> (<b>Mo</b>), alors que les fournisseurs Internet annoncent les débits en <b>bits par seconde</b> (<b>Mbit/s</b>, 8 fois plus petits). Avec une ligne à <b>80 Mbit/s</b>, tu télécharges au maximum à <b>80 ÷ 8 = 10 Mo/s</b> !</p>
<div class="formula"><b>1 octet = 8 bits</b> (0 à 255) &nbsp;|&nbsp; <b>Débit (Mo/s) = Débit (Mbit/s) ÷ 8</b> &nbsp;|&nbsp; <b>Durée t (s) = Taille (Mo) × 8 ÷ Débit (Mbit/s)</b></div>
<p class="cap-step-transition"><strong>🔗 Vers la suite :</strong> Maintenant que tu sais comment toute donnée devient des suites d’octets adressées en IPv4, comment ton navigateur retrouve-t-il un site comme « wikipedia.org » à l’autre bout de la planète ?</p>`;

const SPLIT_CONE_PATRON_SVG = `<div class="fig"><svg viewBox="0 0 360 245" width="100%" xmlns="http://www.w3.org/2000/svg"><ellipse cx="180" cy="198" rx="92" ry="22" fill="#eff6ff" stroke="#1e3a8a" stroke-width="2"/><polygon points="88,198 180,36 272,198" fill="none" stroke="#1e3a8a" stroke-width="2.2"/><line x1="180" y1="36" x2="180" y2="198" stroke="#64748b" stroke-width="1.8" stroke-dasharray="5 4"/><line x1="180" y1="198" x2="272" y2="198" stroke="#dc2626" stroke-width="2.2"/><text x="180" y="25" font-size="15" text-anchor="middle" fill="#1f2937" font-weight="700" font-family="Segoe UI,Arial,sans-serif">S (sommet)</text><text x="168" y="216" font-size="14" text-anchor="middle" fill="#1f2937" font-weight="700" font-family="Segoe UI,Arial,sans-serif">O</text><text x="284" y="204" font-size="14" text-anchor="middle" fill="#1f2937" font-weight="700" font-family="Segoe UI,Arial,sans-serif">A</text><text x="226" y="191" font-size="13" text-anchor="middle" fill="#dc2626" font-weight="700" font-family="Segoe UI,Arial,sans-serif">r = 3 cm</text><text x="152" y="122" font-size="13" text-anchor="middle" fill="#475569" font-weight="700" font-family="Segoe UI,Arial,sans-serif">h = 4 cm</text><text x="250" y="112" font-size="13" text-anchor="middle" fill="#b91c1c" font-weight="700" font-family="Segoe UI,Arial,sans-serif">SA = 5 cm</text></svg></div>
<div class="fig"><svg viewBox="0 0 380 245" width="100%" xmlns="http://www.w3.org/2000/svg"><path d="M190,118 L286,118 A96,96 0 1 0 112.3,174.4 Z" fill="#dcfce7" stroke="#15803d" stroke-width="2.2"/><path d="M216,118 A26,26 0 1 0 169.0,133.3" fill="none" stroke="#ea580c" stroke-width="2.2"/><text x="184" y="84" font-size="13.5" text-anchor="middle" fill="#ea580c" font-weight="700" font-family="Segoe UI,Arial,sans-serif">α = 216°</text><text x="242" y="135" font-size="13" text-anchor="middle" fill="#b91c1c" font-weight="700" font-family="Segoe UI,Arial,sans-serif">g = 5 cm</text><text x="190" y="230" font-size="13" text-anchor="middle" fill="#334155" font-weight="700" font-family="Segoe UI,Arial,sans-serif">Patron déplié : secteur circulaire de rayon 5 cm, d’angle 216°</text></svg></div>`;

// Realign existing mismatched cap-step-intuition boxes (key: `${chapterId}:${stepIndex}`)
const REALIGN_INTUITIONS = {
  'm_pow:1':
    'Piège numéro 1 des puissances au contrôle : les parenthèses décident si le signe moins est multiplié avec le nombre ou s’il reste dehors ! <code>−3²</code> signifie <code>−(3 × 3) = −9</code>, alors que <code>(−3)²</code> signifie <code>(−3) × (−3) = +9</code>.',
  'm_pow:2':
    'Pourquoi compter des zéros un par un quand les exposants additionnent directement les ordres de grandeur ? Avec les puissances de 10, <code>10ᵃ × 10ᵇ = 10ᵃ⁺ᵇ</code> et <code>10ᵃ / 10ᵇ = 10ᵃ⁻ᵇ</code> : multiplier des millions par des milliards devient une simple addition d’exposants !',
  'm_lit:1':
    'Réduire une expression, c’est ranger ses courses par rayon : on additionne les <code>x²</code> avec les <code>x²</code>, les <code>x</code> avec les <code>x</code> et les nombres seuls entre eux — sans jamais mélanger les familles ! Et devant une parenthèse, un signe <code>−</code> inverse tous les signes à l’intérieur.',
  'm_lit:2':
    '<b>Développer</b> et <b>factoriser</b> sont les deux sens d’un même film : développer <code>k(a + b)</code>, c’est distribuer un ticket à chaque personne du groupe pour supprimer les parenthèses ; factoriser <code>ka + kb</code>, c’est repérer le facteur commun pour remettre en produit.',
  'm_stat:1':
    'Quand 10 élèves d’une classe ont 14/20 et 2 élèves ont 8/20, tu n’additionnes pas juste 14 et 8 : chaque note pèse selon son <b>effectif</b> (son poids). La <b>moyenne pondérée</b> multiplie chaque valeur par son effectif avant de diviser par l’effectif total.',
  'm_proba:1':
    'Sur 10 lancers, une pièce honnête peut tomber 7 fois sur Pile par pur hasard. Mais si tu simules 10 000 lancers sur ordinateur, la fréquence observée se stabilise inexorablement vers <code>1/2 = 0,5</code> : c’est la loi des grands nombres et le principe de l’équiprobabilité.',
  'm_proba:2':
    'Astuce redoutable en DST pour une question du type « calculer la probabilité d’obtenir <b>au moins un</b> succès » : au lieu d’additionner dix cas compliqués, calcule l’événement contraire (zéro succès) et fais <code>1 − P(aucun)</code> grâce à un arbre clair !',
  'm4_espace:0':
    'Avant de calculer le volume d’un solide pointu (pyramide ou cône), il faut maîtriser deux bases solides : l’<b>aire de la base</b> (carré, triangle ou disque) et les conversions d’unités où <b>1 dm³ = 1 L</b> et où chaque saut d’unité de volume coûte 3 rangs de virgule (× 1 000).',
  'm4_espace:1':
    'Imagine une brique (pavé droit) et une pyramide de même base et même hauteur verticale <i>h</i> : tu peux verser exactement <b>3 fois</b> le sable de la pyramide pour remplir le pavé ! C’est l’origine du facteur <b>÷ 3</b> dans <code>V = (A_base × h) ÷ 3</code> pour toute pyramide ou tout cône.',
  'm4_espace:2':
    'Dans les exercices type DST, on découpe souvent une pyramide à l’intérieur d’un cube/pavé (sa hauteur vaut alors une arête perpendiculaire à la base !) ou on transvase un liquide d’un vase conique vers un autre : en comparant leurs volumes exacts, tu prévois s’il y a débordement.',
  'm4_grandeurs:1':
    'Une <b>grandeur-quotient</b> divise toujours deux unités différentes (<code>km ÷ h</code> pour la vitesse, <code>g ÷ cm³</code> pour la masse volumique, <code>L ÷ min</code> pour le débit). Attention au réflexe vital sur les durées : <b>1 h 30 min = 1,5 h</b> et non 1,30 h, car une heure compte 60 minutes !',
  'm4_grandeurs:2':
    'À l’inverse de la vitesse qui divise, une <b>grandeur-produit</b> multiplie deux grandeurs : un radiateur de <code>2 kW</code> allumé <code>3 h</code> consomme <code>2 × 3 = 6 kWh</code> d’énergie, et l’aire d’une pièce multiplie une longueur par une largeur.',
  'p_int:1':
    'Pour éviter toute confusion : l’<b>intensité I</b> est le débit d’électrons qui traverse un fil (en ampères <code>A</code>), comme les litres par seconde dans un tuyau. Avec un milliampèremètre, pense toujours aux conversions : <b>1 A = 1 000 mA</b>.',
  'p_tens:1':
    'Mesurer une <b>tension U</b> (en volts <code>V</code>), c’est mesurer une différence de niveau électrique entre <b>deux points</b> : le voltmètre se branche donc toujours <b>en dérivation</b> (en pont au-dessus du dipôle, borne <code>V</code> du côté <code>+</code> et <code>COM</code> du côté <code>−</code>), en commençant par le plus grand calibre.',
  'p_mat:0':
    'L’air qui t’entoure te semble léger et invisible, pourtant il a une vraie masse (environ <b>1,3 g</b> pour une bouteille d’un litre !) et c’est un mélange précis : environ <b>78 % de diazote (N₂)</b> et <b>21 % de dioxygène (O₂)</b>, le gaz indispensable à la respiration et aux combustions.',
  'p_mat:1':
    'En chimie, une formule comme <code>CO₂</code> ou <code>H₂O</code> est une recette miniature : les lettres indiquent la nature des atomes (Carbone noir, Oxygène rouge, Hydrogène blanc, Azote bleu) et les petits nombres en bas (indices) donnent leur quantité dans une seule molécule.',
  'p_sig:1':
    'Dans le vide et l’air, la lumière file en ligne droite à la vitesse astronomique de <b>300 000 km/s</b> (elle fait 7,5 fois le tour de la Terre en 1 seconde !). Pour mesurer les distances entre étoiles sans aligner vingt zéros, les astrophysiciens utilisent donc une unité de <b>distance</b> : l’<b>année-lumière</b>.',
  'p4_mvt:1':
    'Une <b>chronophotographie</b> fonctionne comme un appareil photo qui prend un cliché à intervalles de temps égaux (ex. toutes les <code>0,1 s</code>) : si les positions s’écartent de plus en plus, l’objet accélère ; si elles se resserrent, il ralentit ; si l’espacement reste constant, le mouvement est uniforme !',
  's_geo:1':
    'Aux frontières des plaques tectoniques, tout s’explique en deux gestes : quand deux plaques s’écartent (<b>divergence</b>), du magma remonte et fabrique du plancher océanique au niveau d’une <b>dorsale</b> ; quand elles se rapprochent (<b>convergence</b>), l’une plonge sous l’autre dans une <b>fosse océanique</b>. Les balises <b>GPS</b> mesurent aujourd’hui ces mouvements de quelques centimètres par an en direct !',
  'e4_imp_por:0':
    'Bonne nouvelle en espagnol : le <b>pretérito imperfecto</b> (imparfait : <i>hablaba, comía</i>) est le temps le plus régulier de toute la langue ! Deux séries de terminaisons (<code>-aba</code> pour <code>-AR</code>, <code>-ía</code> avec accent écrit pour <code>-ER/-IR</code>) et seulement trois verbes irréguliers à retenir : <i>ser, ir, ver</i>.',
};

// Tailored 13-year-old contextual & jargon-decoding hooks for missing conceptual steps
const ADD_INTUITIONS = {
  // --- MATHS ---
  'm_pow:3':
    'Comment un astronome compare-t-il le diamètre du Soleil (<code>1 392 000 000 m</code>) à celui d’un atome (<code>0,000 000 000 1 m</code>) sans se perdre dans les zéros ? La <b>notation scientifique</b> impose un format universel unique : un seul chiffre non nul avant la virgule (entre 1 et 9,999…) multiplié par <code>10ⁿ</code>.',
  'm_pow:4':
    'Un smartphone avec <code>128 Go</code> de mémoire ou un processeur gravé à <code>3 nm</code> (nanomètres) utilisent tous les <b>préfixes scientifiques</b> (kilo = 10³, méga = 10⁶, giga = 10⁹, milli = 10⁻³, micro = 10⁻⁶, nano = 10⁻⁹). Encadrer un nombre entre deux puissances de 10 consécutives donne tout de suite son <b>ordre de grandeur</b>.',
  'm_pow:5':
    'Imagine que tu plies une feuille de papier de 0,1 mm d’épaisseur : au bout de 42 pliages (2⁴²), l’épaisseur dépasse la distance Terre–Lune ! Ce pas illustre comment les puissances modélisent autant les dimensions minuscules du monde cellulaire que les croissances exponentielles.',
  'm_pow:6':
    'En mathématiques, une formule n’est jamais magique : voir pourquoi <code>aᵐ × aⁿ = aᵐ⁺ⁿ</code> et pourquoi <code>a⁻ⁿ = 1 / aⁿ</code> transforme un apprentissage par cœur fragile en logique solide capable de survivre à n’importe quel exercice piège du Brevet.',
  'm_pyth:6':
    'Au contrôle, les trois quarts des points perdus sur Pythagore viennent d’une confusion de sens entre trois phrases : le <b>théorème direct</b> calcule une longueur manquante, la <b>réciproque</b> prouve un angle droit par égalité exacte, et la <b>contraposée</b> prouve qu’il n’y a PAS d’angle droit !',
  'm_stat:2':
    'Si 10 élèves courent un 100 m, la <b>médiane</b> est le temps de la personne placée pile au milieu quand on les range du plus rapide au plus lent : au moins 50 % font moins, au moins 50 % font plus. Les <b>effectifs cumulés croissants (ECC)</b> évitent d’écrire toute la liste à la main.',
  'm_stat:3':
    'Deux classes peuvent avoir exactement la même moyenne de 12/20 : l’une où tous les élèves ont entre 11 et 13 (faible <b>étendue</b>, classe homogène), et l’autre avec des 4 et des 19 (grande étendue, notes dispersées). Savoir lire étendue, moyenne et médiane évite de se faire manipuler par un chiffre isolé.',
  'm4_quadri:1':
    'Dans un exercice de géométrie, on ne devine pas qu’un quadrilatère est un parallélogramme à l’œil nu : on inspecte les <b>codages</b> de l’énoncé pour choisir parmi les <b>5 preuves officielles</b> (diagonales qui se coupent en leur milieu, côtés opposés parallèles ou égaux, ou paire de côtés parallèles ET de même longueur).',
  'm4_quadri:2':
    'Quand l’énoncé t’offre dès la première ligne « ABCD est un parallélogramme », il te donne une véritable boîte à outils gratuite : tu peux aussitôt en déduire des milieux de diagonales, des côtés parallèles ou des longueurs égales pour prouver l’étape suivante.',
  'm4_quadri:3':
    'Rectangle, losange et carré sont des <b>parallélogrammes exigeants</b> : ajoute un seul angle droit (ou des diagonales de même longueur) à un parallélogramme et il devient rectangle ; ajoute deux côtés consécutifs égaux (ou des diagonales perpendiculaires) et il devient losange ; réunis les deux conditions et tu obtiens un carré !',
  'm4_quadri:4':
    'Face à une figure codée, un bon raisonnement dure 10 secondes de tri : cherche d’abord si le codage parle des <b>diagonales</b>, des <b>angles droits</b> ou des <b>longueurs de côtés</b>, puis déroule le chaînon « On sait que → Or → Donc ».',
  'm4_cosinus:2':
    'Dans un triangle rectangle, la formule <code>cos(Â) = Adjacent / Hypoténuse</code> fonctionne exactement comme un tableau à trois cases : selon que tu cherches le côté adjacent (multiplication) ou l’hypoténuse (division), le <b>produit en croix</b> évite toute erreur d’inversion !',
  'm4_cosinus:3':
    'Rédiger un calcul de longueur au cosinus suit toujours la même chorégraphie en 4 lignes : nommer le triangle rectangle, citer le cosinus de l’angle connu avec les lettres de la figure, remplacer par les nombres, puis donner la valeur exacte avant l’arrondi.',
  'm4_cosinus:4':
    'Pour retrouver la mesure d’un angle à partir de deux longueurs, ta calculatrice utilise la fonction inverse du cosinus : <b>Arccos</b> (ou <code>cos⁻¹</code>). Piège classique au DST : vérifier que la calculatrice est bien en mode <b>Degrés (D)</b> et non en Radians, et bien lire quel angle aigu est demandé !',
  'm4_cosinus:5':
    'D’une rampe d’accès pour fauteuil roulant à la pente d’un toit ou à l’ombre d’un mât, le cosinus mesure concrètement l’inclinaison d’une droite par rapport à l’horizontale : retiens aussi que pour tout angle aigu, <code>0 &lt; cos(Â) &lt; 1</code> car le côté adjacent est toujours plus court que l’hypoténuse.',
  'm4_cosinus:6':
    'Cette synthèse regroupe la check-list de rigueur exigée au Brevet : vérifier l’angle droit sur la figure, identifier le sommet de l’angle (son côté <b>adjacent</b> touche l’angle sans être l’hypoténuse), et ne jamais arrondir avant l’ultime étape.',
  'm4_transfo:1':
    '<b>Symétrie axiale</b> (pliage), <b>symétrie centrale</b> (demi-tour à 180°) et <b>translation</b> (glissement rectiligne) déplacent les figures sans les écraser ni les étirer : elles <b>conservent</b> toutes les longueurs, les angles, les alignements et les aires !',
  'm4_transfo:2':
    'Deux pièces de puzzle parfaitement superposables après découpage (même retournées) sont appelées <b>triangles égaux</b>. Pas besoin de vérifier les 6 mesures (3 côtés + 3 angles) : les 3 critères (<b>CCC</b>, <b>CAC</b>, <b>ACA</b>) suffisent !',
  'm4_transfo:3':
    'Quand tu zoomes à 200 % sur une photo, tu obtiens une figure de même forme mais agrandie : en géométrie, deux triangles aux <b>mêmes angles</b> sont dits <b>semblables</b>, et tous leurs côtés homologues restent proportionnels d’un même facteur <i>k</i>.',
  'm4_transfo:4':
    'Quand deux triangles semblables ou égaux sont retournés l’un par rapport à l’autre dans un sujet de contrôle, la clé consiste à repérer les sommets homologues face aux angles de même mesure avant d’écrire les égalités ou les rapports de longueurs.',
  'm4_espace:3':
    'Un cône en carton, c’est d’abord un cercle pour le fond et un « morceau de camembert » (secteur circulaire) que l’on enroule autour : le rayon de ce morceau est la <b>génératrice g</b> (segment de la pointe au bord du disque), et son angle se calcule pour que le bord s’ajuste exactement au périmètre <code>2πr</code> de la base !',
  'm4_espace:4':
    'Pour situer un drone dans un gymnase ou un objet dans une pièce en 3D, deux coordonnées ne suffisent plus : on utilise trois repères perpendiculaires à partir d’une origine — l’<b>abscisse (x)</b>, l’<b>ordonnée (y)</b> et l’<b>altitude ou cote (z)</b>.',
  'm4_espace:5':
    'Sur un globe terrestre rond comme un ballon de foot, ton GPS te repère par deux angles : la <b>latitude</b> (Nord ou Sud par rapport à l’Équateur, de 0° à 90°) et la <b>longitude</b> (Est ou Ouest par rapport au méridien de Greenwich, de 0° à 180°).',
  'm4_grandeurs:3':
    'Sur une carte routière au <code>1/25 000</code>, <code>1 cm</code> sur le papier représente <code>25 000 cm = 250 m</code> dans la réalité : calculer avec une <b>échelle</b> revient simplement à dresser un tableau de proportionnalité dans la <b>même unité de longueur</b> !',
  'm4_annales_dst:0':
    'Un contrôle bilan de 2 h se gagne autant par la stratégie que par les formules : 3 minutes pour lire tout le sujet, sécuriser d’abord les automatismes et questions de géométrie connues, gérer son temps et garder 5 minutes de relecture ciblée sur les signes et les unités.',
  'm4_annales_dst:1':
    'Les correcteurs du Brevet recherchent toujours le trio logique <b>Données utiles → Propriété/Théorème → Conclusion rédigée avec l’unité</b>. Cette étape assemble les modèles de rédaction attendus en Pythagore, Thalès, cosinus et géométrie dans l’espace.',
  'm4_annales_dst:2':
    'En 1<sup>re</sup> partie de contrôle sans calculatrice, les pièges visent surtout les fractions imbriquées (priorité à la multiplication), la distributivité avec signe moins et la règle des signes sur les relatifs : prendre l’habitude d’écrire une étape intermédiaire sauve presque tous les points.',
  'm4_annales_dst:3':
    'Un problème concret d’annales mélange souvent une lecture de pourcentage, une conversion de durée (<code>1 h 15 = 1,25 h</code>) ou une mise en équation simple : traduire chaque phrase française en donnée numérique ou en inconnue <i>x</i> rend le problème limpide.',
  'm4_annales_dst:4':
    'La différence entre 14/20 et 18/20 se joue souvent dans les 5 dernières minutes : vérifier si une distance demandée est positive et cohérente avec la figure, relire les consignes d’arrondi (« au dixième » vs « à l’unité ») et encadrer chaque résultat avec son unité.',
  'm4_annales_ie:0':
    'Une interrogation écrite de 15 à 30 minutes exige des réflexes immédiats dès la lecture : identifier en 5 secondes le thème de chaque bloc (calcul mental, Pythagore, proportionnalité) et appliquer une méthode courte déjà rodée.',
  'm4_annales_ie:1':
    'Face à une suite d’opérations avec parenthèses, puissances négatives et fractions, les automatismes gagnants sont d’appliquer d’abord les parenthèses, puis les puissances, puis ×/÷, avant de simplifier avant de multiplier.',
  'm4_annales_ie:2':
    'En interrogation rapide, rédiger « court mais complet » signifie écrire sans phrase inutile les trois lignes essentielles : hypothèse clé (ex. « ABC est rectangle en A »), égalité de propriété, et calcul exact ou arrondi.',
  'm4_annales_ie:3':
    'Tester si un nombre est solution d’une équation consiste à calculer séparément le membre de gauche puis celui de droite — jamais à écrire qu’ils sont égaux avant de l’avoir vérifié ! Idem pour les variations en pourcentage avec le coefficient multiplicateur <code>1 ± t/100</code>.',
  'm4_annales_ie:4':
    'Quand la calculatrice est autorisée, elle reste un outil, pas un pilote automatique : pense à l’ordre de grandeur attendu (ex. le cosinus est entre 0 et 1, l’hypoténuse est plus grande que chaque côté de l’angle droit) et vérifie le degré d’arrondi demandé.',
  'm4_algo:1':
    'Un script Scratch qui demande un nombre <i>x</i> puis « ajoute 4 » et « multiplie par 3 » n’est rien d’autre qu’une expression littérale <code>(x + 4) × 3</code> ! Faire le lien entre blocs de code et algèbre permet de résoudre instantanément quel nombre de départ donne un résultat cible.',
  'm4_algo:2':
    'Un bloc <code>si … alors … sinon …</code> est un aiguillage de train guidé par une question <b>booléenne</b> (dont la seule réponse possible est Vrai ou Faux) : si la condition est vraie, le programme exécute uniquement le premier couloir et saute le <code>sinon</code>.',
  'm4_algo:3':
    'Comment prévoir sans erreur ce qu’affiche une boucle qui modifie plusieurs variables ? Dresse une <b>table de trace</b> : une colonne par variable et une ligne par tour de boucle, en mettant à jour les cases étape après étape.',
  'm4_algo:4':
    'Pour tracer un polygone régulier à <i>n</i> côtés dans Scratch (triangle, pentagone, hexagone, octogone…), le lutin fait un tour complet de <b>360°</b> au total : à chaque sommet, il tourne donc exactement de l’angle extérieur <code>360° ÷ n</code> — et non de l’angle intérieur !',
  'm4_algo:5':
    'L’écran de Scratch est un vrai repère orthonormé : <code>x</code> va de <code>−240</code> à <code>+240</code> (gauche-droite), <code>y</code> de <code>−180</code> à <code>+180</code> (bas-haut), et l’orientation indique dans quelle direction le lutin avancera au prochain bloc <code>avancer</code>.',

  // --- PHYSIQUE-CHIMIE ---
  'p_int:2':
    'Pour mesurer un débit d’électrons sans rien court-circuiter, l’<b>ampèremètre</b> doit se laisser traverser par tout le courant : on le branche donc toujours <b>en série</b> dans la boucle (courant entrant par la borne <code>mA</code> ou <code>10 A</code>, sortant par <code>COM</code>) et on démarre sur le calibre le plus grand.',
  'p_int:3':
    'Dans un circuit <b>en série</b> (une seule boucle sans embranchement), chaque électron emprunte exactement le même tunnel : la <b>loi d’unicité de l’intensité</b> dit que l’intensité est rigoureusement identique partout dans la boucle, peu importe l’ordre des dipôles !',
  'p_int:4':
    'Dans un circuit <b>en dérivation</b>, les fils forment un carrefour routier (un <b>nœud</b>) : le courant principal venu de la pile se partage entre les branches, si bien que la <b>loi d’additivité</b> vérifie toujours <code>I_principale = I₁ + I₂</code> — et si une lampe grille dans sa branche, l’autre continue de briller !',
  'p_tens:2':
    'Pourquoi une pile de 9 V grille-t-elle une ampoule marquée <code>3,5 V</code> alors qu’elle ne fait briller qu’à peine une ampoule de <code>12 V</code> ? Chaque récepteur porte une <b>tension nominale</b> gravée dessus : c’est la tension exacte prévue pour un fonctionnement optimal et sûr.',
  'p_tens:3':
    'Le partage des volts suit une logique opposée à celle de l’intensité : en <b>série</b>, les dipôles se partagent la tension du générateur (<code>U_g = U₁ + U₂</code>, loi d’additivité) ; en <b>dérivation</b>, toutes les branches reçoivent la même tension aux bornes de la pile (<code>U_g = U₁ = U₂</code>, loi d’unicité).',
  'p_tens:4':
    'Une <b>résistance</b> (ou <b>conducteur ohmique R</b>, en ohms <code>Ω</code>) freine volontairement le passage du courant électrique : la célèbre <b>loi d’Ohm (U = R × I)</b> relie tension et intensité par proportionnalité, et explique pourquoi une partie de l’énergie électrique chauffe par <b>effet Joule</b>.',
  'p_mat:2':
    'Lorsqu’une bûche brûle ou que du vinaigre réagit avec du bicarbonate, les substances changent d’identité (<b>transformation chimique</b>), à la différence d’un simple glaçon qui fond (<b>transformation physique</b>). Dans un récipient fermé, rien ne se crée ni ne se perd : le nombre d’atomes et la <b>masse totale restent exactement conservés</b> (loi de Lavoisier).',
  'p_mat:3':
    'Une chaudière bien réglée brûle le gaz en flamme bleue (<b>combustion complète</b> → eau + dioxyde de carbone) ; si l’air manque, la flamme devient jaune et produit de la suie noire plus du <b>monoxyde de carbone (CO)</b>, un gaz inodore et mortel. Les tests de l’<b>eau de chaux</b> (CO₂) et de la bûchette (O₂) identifient chaque gaz.',
  'p_mat:4':
    'Pourquoi une petite pièce d’or est-elle beaucoup plus lourde qu’un bloc de liège géant ? Ce n’est pas qu’une question de taille, mais de <b>masse volumique</b> <code>ρ = m ÷ V</code> (la masse contenue dans 1 cm³) : chaque matériau pur possède sa propre signature, et tout corps moins dense que l’eau (<code>ρ &lt; 1 g/cm³</code>) flotte !',
  'p_sig:2':
    'Pose deux doigts sur ta gorge en parlant : tu sens la vibration. Le <b>son</b> est une onde mécanique qui bouscule les molécules de proche en proche : c’est pour cela qu’il se propage dans l’air (~<code>340 m/s</code>), encore plus vite dans l’eau (~<code>1 500 m/s</code>), mais <b>jamais dans le vide spatial</b> — contrairement aux films de science-fiction !',
  'p_sig:3':
    'Une corde de guitare fine vibre vite et produit un son <b>aigu</b> (haute <b>fréquence f</b> en hertz <code>Hz</code>, avec <code>f = 1 / T</code>) ; une corde épaisse vibre lentement et donne un son grave. Au-delà de <code>20 000 Hz</code> commencent les <b>ultrasons</b> (échographie, sonar), et l’intensité en <b>décibels (dB)</b> fixe le seuil de danger auditif dès <code>85 dB</code>.',
  'p_sig:4':
    'Quand un sonar de sous-marin ou une chauve-souris envoie un bip et capte son <b>écho</b> 2 secondes plus tard, attention au piège n°1 des contrôles : le signal a parcouru un <b>aller-retour</b> ! La distance de l’obstacle vaut donc la moitié du trajet total : <code>d = (v × t_écho) ÷ 2</code>.',
  'p4_mvt:2':
    'Pour comparer un sprinteur à <code>10 m/s</code> et un scooter à <code>36 km/h</code>, la <b>vitesse moyenne v = d / t</b> impose de passer dans la même unité via le facteur magique <b>3,6</b> : multiplier les <code>m/s</code> par <code>3,6</code> donne des <code>km/h</code>, diviser les <code>km/h</code> par <code>3,6</code> donne des <code>m/s</code> !',
  'p4_mvt:3':
    'Avant de dessiner des flèches de force sur un objet, les physiciens inventorient toutes ses <b>interactions</b> (actions de contact localisées/réparties ou actions à distance comme Terre et aimant) dans un schéma appelé <b>Diagramme Objet-Interactions (DOI)</b>.',
  'p4_mvt:4':
    'En physique, pousser ou attirer un objet se modélise par une flèche (<b>force</b> en newtons <code>N</code>) définie par 4 caractéristiques précises : point d’application, direction, sens et valeur. Retiens la différence clé : ta <b>masse (kg)</b> ne change nulle part dans l’Univers, mais ton <b>poids P = m × g (N)</b> change selon la gravité de l’astre !',

  // --- TECHNOLOGIE ---
  't_chaine:1':
    'Un système automatisé (comme un sèche-mains ou un robot aspirateur) ne « devine » rien : sa <b>chaîne d’information</b> joue le rôle du cerveau — un <b>capteur</b> <i>acquiert</i> une grandeur physique, un microcontrôleur la <i>traite</i>, puis une interface <i>communique</i> un ordre de commande.',
  't_chaine:2':
    'Pour soulever un portail ou tourner une hélice de drone, les ordres du cerveau ne suffisent pas : il faut une <b>chaîne d’énergie</b> musclée qui <i>alimente</i> (batterie/secteur), <i>distribue</i> sur ordre (relais/variateur), <i>convertit</i> en mouvement/chaleur (actionneur : moteur, résistance) puis <i>transmet</i> (engrenages, courroie).',
  't_chaine:3':
    'Un moteur n’est jamais parfait à 100 % : une fraction de l’énergie électrique absorbée chauffe par frottement ou effet Joule. Mesurer la puissance <code>P = U × I</code> (en watts) et le <b>rendement η = P_utile ÷ P_absorbée</b> permet d’évaluer les pertes énergétiques et la facture d’un appareil.',
  't_chaine:4':
    'Avant de fabriquer un prototype industriel, les ingénieurs rédigent un <b>Cahier des Charges Fonctionnel (CdCF)</b> listant chaque fonction attendue, les critères chiffrés mesurables et les contraintes de sécurité (arrêt d’urgence, indice de protection IP, recyclabilité).',
  't_prog:0':
    'Un ordinateur ou un robot n’a aucune intuition : un <b>algorithme</b> est une recette exécutée bêtement et rigoureusement <b>instruction par instruction, de haut en bas</b>. Comprendre cette logique séquentielle évite de chercher « ce que le programme pourrait deviner ».',
  't_prog:2':
    'Pour qu’un feu tricolore s’adapte aux piétons ou qu’un personnage perde une vie quand il touche un mur, le code utilise un test conditionnel <code>Si … Alors … Sinon …</code> combiné aux opérateurs booléens <b>ET</b> (toutes les conditions vraies), <b>OU</b> (au moins une vraie) et <b>NON</b> (inverse).',
  't_res:2':
    'On dit souvent « aller sur Internet » en ouvrant son navigateur, mais c’est confondre le support et le service ! Imagine <b>Internet</b> comme l’infrastructure mondiale des câbles sous-marins et routeurs (protocole <b>TCP/IP</b>), tandis que le <b>Web</b> est l’un des services (pages hypertextes) qui circule dessus via l’annuaire <b>DNS</b> et le tunnel chiffré <b>HTTPS</b>.',
  't_res:3':
    'Même avec un cadenas <b>HTTPS</b> qui protège ton trajet réseau sur un Wi-Fi public, un mot de passe faible comme <code>azerty123</code> ou un lien piégé d’<b>hameçonnage (phishing)</b> ouvre directement tes comptes : un mot de passe long/unique + la <b>double authentification (2FA)</b> forment ta véritable serrure numérique.',
  't_res:4':
    'Quand tu envoies une story ou stockes une photo « dans le cloud », tes fichiers ne flottent pas dans un nuage invisible : ils tournent 24 h/24 sur des milliers de serveurs électriques et climatisés dans des <b>data centers</b>. Adopter la <b>sobriété numérique</b> (garder ses appareils, préférer le Wi-Fi à la 4G/5G) réduit concrètement cet impact.',

  // --- SVT ---
  's_geo:2':
    'Imagine une règle en plastique que tu plies lentement jusqu’à ce qu’elle casse net : les contraintes tectoniques accumulent de l’énergie dans les roches jusqu’à la rupture brutale au <b>foyer</b> en profondeur. Les ondes sismiques jaillissent alors vers la surface jusqu’à l’<b>épicentre</b> ; on distingue la <b>magnitude (Richter)</b> (énergie libérée) de l’<b>intensité (EMS-98)</b> (dégâts observés).',
  's_geo:3':
    'Pourquoi certains volcans font des fontaines de lave fluide spectaculaires (Piton de la Fournaise) tandis que d’autres explosent en nuées ardentes meurtrières (Montagne Pelée, Vésuve) ? Tout dépend de la <b>viscosité du magma</b> et de sa teneur en gaz dissous.',
  's_geo:4':
    'Face aux volcans et aux séismes, on ne maîtrise pas l’<b>aléa</b> (le phénomène géologique naturel), mais on réduit considérablement le risque en protégeant les <b>enjeux</b> (constructions parasismiques, alertes précoces pour les éruptions volcaniques, plans d’évacuation).',
  's_rep:1':
    'Comment les biologistes ont-ils découvert les <b>hormones</b>, ces messagers chimiques invisibles voyageant dans le sang ? Grâce à la démarche expérimentale historique (ablation d’un organe, puis greffe ou injection d’extraits) qui isole une seule variable testée par rapport à un témoin.',
  's_rep:2':
    'À partir de la puberté, l’appareil reproducteur féminin libère périodiquement un <b>ovule</b> (production cyclique jusqu’à la ménopause), tandis que l’appareil masculin fabrique des millions de <b>spermatozoïdes</b> en continu : ces deux cellules spécialisées à 23 chromosomes s’appellent des <b>gamètes</b>.',
  's_rep:3':
    'Pourquoi les règles surviennent-elles environ tous les 28 jours s’il n’y a pas de grossesse ? Deux horloges communiquent par le sang via les hormones ovariennes (<b>œstrogènes</b> puis <b>progestérone</b>) : elles synchronisent l’<b>ovulation</b> au 14ᵉ jour et la préparation d’une muqueuse utérine riche en vaisseaux.',
  's_rep:4':
    'Lors de la <b>fécondation</b> dans une trompe, un ovule et un spermatozoïde fusionnent en une seule cellule-œuf à 46 chromosomes, qui s’implante dans l’utérus (<b>nidation</b>). Pendant 9 mois, le <b>placenta</b> sert de station d’échange entre sang maternel et fœtal sans que les deux sangs ne se mélangent directement.',
  's_nerf:1':
    'À partir de l’observation de blessés ou de l’<b>IRM fonctionnelle</b> (qui éclaire les zones actives du cerveau en temps réel), les scientifiques ont démontré que tout geste volontaire suit un circuit précis : organe sensoriel → nerf sensitif → cerveau → moelle épinière et nerf moteur → muscle.',
  's_nerf:2':
    'Comment un signal file-t-il à toute vitesse le long de tes bras puis saute-t-il d’une cellule à la suivante ? Le long d’un <b>neurone</b> circule un message nerveux de nature <b>électrique</b> ; entre deux neurones, à la jonction appelée <b>synapse</b>, le relais devient <b>chimique</b> grâce aux <b>neurotransmetteurs</b> !',
  's_nerf:3':
    'Alcool, nicotine ou stupéfiants perturbent précisément cette chimie délicate au niveau des <b>synapses</b> : en imitant ou en bloquant les neurotransmetteurs naturels, ils ralentissent les réflexes, brouillent la perception du danger et peuvent créer une dépendance.',
  's_nerf:4':
    'Quand un piéton surgit devant un scooter, même avec de bons freins il faut environ <b>1 seconde</b> à l’œil et au cerveau pour réagir avant même d’appuyer sur le levier : la <b>distance d’arrêt</b> additionne donc la <b>distance de réaction</b> (liée à la vigilance et au temps de réaction) et la distance de freinage !',
  's_imm:1':
    'Notre peau et nos muqueuses (nez, bronches, tube digestif) constituent de remarquables murailles naturelles, aidées par les milliards de bactéries amies du <b>microbiote</b>. La <b>contamination</b> est la pénétration d’un microbe pathogène ; l’<b>infection</b> démarre quand il se multiplie dans l’organisme.',
  's_imm:2':
    'Dès qu’une écharde franchit la peau, une armée d’urgence non spécifique entre en action en quelques minutes : les vaisseaux gonflent (rougeur, chaleur, douleur = <b>réaction inflammatoire</b>) et des globules blancs nettoyeurs appelés <b>phagocytes</b> avalent et digèrent les intrus par <b>phagocytose</b>.',
  's_imm:3':
    'Si l’infection résiste à la phagocytose, le système immunitaire déploie des unités d’élite ciblées sur mesure contre chaque <b>antigène</b> : les <b>lymphocytes B</b> fabriquent des <b>anticorps</b> spécifiques qui neutralisent bactéries/virus libres, tandis que les <b>lymphocytes T</b> détruisent directement nos cellules infectées.',
  's_imm:4':
    'Pourquoi n’attrape-t-on presque jamais deux fois certaines maladies ? Parce que l’organisme garde des <b>lymphocytes mémoire</b> : lors d’un 2ᵉ contact — ou après un <b>vaccin</b> sans danger — la riposte est si rapide et massive que le microbe est éliminé avant même l’apparition des symptômes.',
  's4_risques:1':
    'Même si volcans et séismes naissent tous deux aux frontières de plaques, leur gestion diffère : signes précurseurs (trémors sismiques, dégazage, gonflement du dôme) permettent souvent d’évacuer avant une éruption, alors qu’un séisme reste imprévisible à court terme et mise tout sur la construction <b>parasismique</b>.',
  's4_risques:2':
    'Bétonner et goudronner des vallées (<b>artificialisation des sols</b>) empêche l’eau de pluie de s’infiltrer : lors d’un épisode cévenol ou d’une tempête littorale, le ruissellement devient torrentiel et décuple la gravité des inondations.',
  's4_risques:3':
    'L’<b>effet de serre</b> naturel est un bienfait vital (+15 °C sur Terre au lieu de −18 °C), mais le brûlage massif d’énergies fossiles injecte un surplus de <code>CO₂</code> et de méthane qui dérègle ce thermostat : les bulles d’air piégées dans les <b>carottes de glace</b> révèlent ce lien sur 800 000 ans.',
  's4_risques:4':
    'Disparition d’habitats, pollutions et réchauffement provoquent aujourd’hui un effondrement rapide de la <b>biodiversité</b>. Des solutions concrètes existent déjà : réserver des corridors écologiques, restaurer les zones humides et sortir des énergies fossiles.',

  // --- FRANÇAIS ---
  'f_recit:1':
    'Dans un récit, ne confonds jamais l’<b>auteur</b> (la personne réelle), le <b>narrateur</b> (la voix qui raconte, « je » ou « il ») et le <b>point de vue (focalisation)</b> : <b>zéro</b> quand le narrateur sait tout comme une caméra surplombante, <b>interne</b> à travers les pensées d’un seul personnage, ou <b>externe</b> en pur observateur sans accès aux pensées.',
  'f_recit:2':
    'Au XIXᵉ siècle, Balzac, Flaubert et Maupassant refusent les héros idéalisés pour peindre la société telle qu’elle est — argent, bourgeoisie, monde ouvrier, petits détails véridiques du quotidien : c’est l’esthétique du <b>réalisme</b> (et du <b>naturalisme</b> chez Zola).',
  'f_recit:3':
    'À ne pas confondre avec la fantasy ! Dans une nouvelle <b>fantastique</b>, tout commence dans un monde parfaitement banal et rassurant, puis un événement inexplicable survient et plonge le personnage comme le lecteur dans un doute vertigineux : folie, rêve ou surnaturel réel ?',
  'f_recit:4':
    'Observer comment Gautier (<i>La Cafetière</i>), Mérimée (<i>La Vénus d’Ille</i>) et Maupassant (<i>Le Horla</i>) distillent la peur par étapes (cadre réaliste, indice discret, bascule finale sans solution certaine) t’offre des exemples parfaits à citer au contrôle.',
  'f_gram:1':
    'Retiens l’image simple : la <b>classe grammaticale (nature)</b> est la carte d’identité permanente d’un mot (Nom, Verbe, Adjectif, Déterminant, Pronom = 5 variables ; Adverbe, Préposition, Conjonction de coordination, Conjonction de subordination, Interjection = 5 invariables). Sa <b>fonction</b> change selon son rôle dans la phrase (sujet, COD, attribut…).',
  'f_gram:2':
    'Plutôt que deviner une nature ou une fonction au hasard, les grammairiens testent chaque phrase avec 4 manipulations rapides : <b>supprimer</b>, <b>déplacer</b>, <b>remplacer par un pronom</b> et <b>encadrer par « C’est … qui / que »</b>.',
  'f_gram:3':
    'Dans une phrase, certains groupes dépendent directement du verbe (<b>COD</b> sans préposition, <b>COI</b> avec préposition <i>à/de</i>, ou <b>attribut du sujet</b> derrière un verbe d’état comme <i>être, sembler, paraître</i>), tandis que d’autres enrichissent un nom à l’intérieur du <b>groupe nominal</b> (épithète, complément du nom).',
  'f_gram:4':
    'Si un complément répond à <i>où, quand, comment, pourquoi</i> et qu’on peut le déplacer en tête de phrase ou le supprimer sans détruire la grammaire, c’est un <b>complément circonstanciel</b> — souple et mobile.',
  'f_conj:1':
    'Même s’il paraît intimidant, le <b>passé simple</b> suit seulement 4 voyelles-repères (<code>-a-</code> pour les verbes en <i>-er</i>, <code>-i-</code>, <code>-u-</code> ou <code>-in-</code> pour <i>venir/tenir</i>). Connaître ces 4 modèles évite toutes les confusions entre 1ʳᵉ et 3ᵉ personne.',
  'f_conj:2':
    'Un récit au passé fonctionne comme un film bien monté : l’<b>imparfait</b> peint le décor et les actions qui durent ou se répètent, le <b>passé simple</b> déclenche les événements soudains qui font avancer l’histoire, et le <b>plus-que-parfait</b> rappelle un flash-back antérieur.',
  'f_conj:3':
    'Attention à l’homophonie à l’oral entre <i>je chanterai</i> (<b>futur simple</b> = certitude future) et <i>je chanterais</i> (<b>conditionnel présent</b> = hypothèse, politesse ou futur dans le passé) : remplacer mentalement par « nous » (<i>-ons</i> vs <i>-ions</i>) enlève immédiatement le doute d’un <i>-s</i> ou non !',
  'f_conj:4':
    'Deux questions suffisent pour accorder n’importe quel participe passé : avec <b>être</b>, accord direct avec le sujet ; avec <b>avoir</b>, on regarde si le <b>COD</b> se trouve placé AVANT le verbe (sinon rien ne bouge). Et pour la lettre finale muette (<i>pris / écrit / fait</i>), mets le participe au féminin dans ta tête !',
  'f_poe:1':
    'Le <b>lyrisme</b> ne parle pas seulement d’amour : c’est l’expression personnelle de sentiments profonds (joie, nostalgie, révolte face au temps qui passe) traduite par des sonorités, du rythme et des images poétiques.',
  'f_poe:2':
    'Les <b>figures de style</b> sont les effets spéciaux de l’écriture : certaines rapprochent (<b>comparaison</b> avec outil <i>comme</i> vs <b>métaphore</b> directe), d’autres amplifient ou atténuent (<b>hyperbole</b> / <b>euphémisme</b> / <b>litote</b>), d’autres jouent sur le contraste (<b>antithèse</b> / <b>oxymore</b>).',
  'f_poe:3':
    'Au théâtre, chaque réplique parle à deux niveaux en même temps : un personnage s’adresse à un autre sur scène, MAIS l’auteur vise aussi le public dans la salle pour le faire rire, frissonner ou réfléchir — c’est la <b>double énonciation</b>.',
  'f_poe:4':
    'À travers Corneille (conflit honneur/passion), Molière (comique de caractère et satire sociale) et Rostand (<i>Cyrano de Bergerac</i>, panache et lyrisme théâtral), on apprend à justifier l’effet d’une scène en reliant texte et mise en scène (<b>didascalies</b>).',
  'f_info:1':
    'Face à un même fait divers, un journaliste peut rédiger une courte brève factuelle, un reportage vécu sur place ou une tribune défendant une opinion : savoir distinguer <b>texte d’information</b> et <b>texte de commentaire</b> est le premier réflexe de citoyen critique.',
  'f_info:2':
    'Avant même de lire l’article en entier, la <b>Une</b> d’un journal et la règle des <b>5 W</b> (<i>Who, What, When, Where, Why</i>) concentrent l’essentiel de l’événement dans le titre, le chapeau et la toute première phrase en « pyramide inversée ».',
  'f_info:3':
    'Aucun média n’est totalement neutre par miracle : observer le choix des photos, des mots flatteurs ou péjoratifs (<b>indices de subjectivité</b>) et des experts interrogés permet d’identifier l’<b>angle</b> choisi par la rédaction.',
  'f_info:4':
    'Avant de partager une image choquante ou une rumeur virale sur les réseaux sociaux, la vérification pro tient en 3 gestes : contrôler qui publie (<b>source</b>), rechercher l’image d’origine (<b>recherche inversée</b>), et croiser avec au moins deux médias fiables indépendants.',
  'f_paragraphe_argumente_202611:1':
    'Un paragraphe argumenté solide repose toujours sur 4 briques distinctes : l’<b>idée directrice</b> (ce que tu affirmes), l’<b>argument</b> (pourquoi), la <b>citation ou l’exemple précis</b> (la preuve du texte), et l’<b>interprétation</b> (ce que cette preuve démontre).',
  'f_paragraphe_argumente_202611:2':
    'La moitié des hors-sujets au Brevet viennent d’une consigne lue trop vite : repérer le mot interrogatif exact, l’objet étudié et la consigne double (« relevez puis interprétez ») t’évite de raconter le texte au lieu d’y répondre.',
  'f_paragraphe_argumente_202611:3':
    'Affirmer sans prouver ne rapporte presque rien : apprendre à prélever des <b>citations courtes entre guillemets</b> (même 3 mots significatifs ou un procédé grammatical précis) ancre aussitôt ta réponse dans le texte.',
  'f_paragraphe_argumente_202611:4':
    'Passer 3 minutes à jeter ses idées et numéroter l’ordre logique au brouillon garantit une copie claire reliée par des <b>connecteurs logiques</b> (<i>Tout d’abord, En effet, Cependant, Ainsi</i>) au lieu d’un bloc confus écrit au fil de la plume.',
  'f4_phrase:1':
    'Piège classique avec le petit mot <code>que</code> : s’il suit et complète un <b>nom</b> (<i>le livre que je lis</i>), c’est une <b>proposition subordonnée relative</b> ; s’il suit un <b>verbe</b> (<i>je sais que tu viendras</i>), c’est une <b>subordonnée complétive</b> COD !',
  'f4_phrase:2':
    'Les subordonnées conjonctives circonstancielles expriment cause, but, conséquence, condition, temps ou opposition/concession — et le mot introducteur commande souvent le mode : par exemple, <i>pour que / bien que / avant que</i> exigent le <b>subjonctif</b> !',
  'f4_phrase:3':
    'Passer de la <b>voix active</b> à la <b>voix passive</b> inverse le projecteur : l’objet subissant l’action devient sujet grammatical, accompagné de l’auxiliaire <b>être conjugué exactement au même temps</b> que le verbe actif de départ, et l’acteur initial devient <b>complément d’agent</b> (par/de).',
  'f4_phrase:4':
    'Pour rapporter les paroles d’un personnage, un écrivain choisit entre 4 outils précis : le <b>discours direct</b> vif entre guillemets, l’<b>indirect</b> subordonné (<i>Il dit qu’il viendrait</i>), l’<b>indirect libre</b> qui mêle voix du narrateur et émotion du héros, ou le <b>discours narrativisé</b> résumé.',

  // --- HISTOIRE-GÉO & EMC ---
  'h_xviii:1':
    'Au XVIIIᵉ siècle, des ports français comme Bordeaux ou Nantes connaissent une prospérité fulgurante grâce au grand commerce maritime, mais cette richesse repose massivement sur la <b>traite atlantique</b> et le système esclavagiste du <b>commerce triangulaire</b>.',
  'h_xviii:2':
    'L’île de Saint-Domingue produit alors une grande partie du sucre et du café européens grâce au labeur forcé de centaines de milliers d’esclaves soumis au <i>Code noir</i> — ce qui conduira à la première grande révolte victorieuse menée par Toussaint Louverture vers l’indépendance d’Haïti (1804).',
  'h_xviii:3':
    'Et si la vérité s’obtenait par la <b>raison</b> et l’esprit critique plutôt que par l’obéissance aveugle au roi et à l’Église ? C’est le pari des philosophes des <b>Lumières</b> (Voltaire, Montesquieu, Rousseau, Diderot avec l’<i>Encyclopédie</i>), qui inventent la séparation des pouvoirs et la liberté de penser.',
  'h_xviii:4':
    'En 1776, les 13 colonies britanniques d’Amérique appliquent pour la première fois ces idées des Lumières dans une constitution écrite — prouvant aux Européens qu’une nation peut exister sans roi absolu.',
  'h_rev:1':
    'Pour ne jamais mélanger les dates de la Révolution française (1789–1815), retiens ses 3 grands régimes successifs : <b>Monarchie constitutionnelle</b> (1789–1792), <b>Première République</b> (1792–1799), puis <b>Consulat et Empire</b> avec Napoléon (1799–1815).',
  'h_rev:2':
    'En quelques semaines de l’été 1789 — serment du Jeu de paume, prise de la Bastille (14 juillet), nuit du 4 août abolissant les privilèges féodaux et Déclaration des droits de l’homme et du citoyen (26 août) — la société d’ordres de l’Ancien Régime s’effondre.',
  'h_rev:3':
    'Sous la pression des guerres européennes et des crises économiques, le roi Louis XVI est renversé en 1792 et la <b>République</b> est proclamée, traversée ensuite par une période dramatique d’urgence et de violences politiques : la Terreur (1793–1794).',
  'h_rev:4':
    'En 1799 puis en 1804, Napoléon Bonaparte stabilise le pays en créant les lycées, les préfets, le franc et le <b>Code civil</b> (héritages durables), mais supprime la démocratie par un pouvoir personnel autoritaire et entraîne l’Europe dans des guerres incessantes jusqu’à Waterloo (1815).',
  'h_ind:1':
    'Au XIXᵉ siècle, quitter les champs pour l’usine signifie souvent travailler 12 à 14 heures par jour dans le bruit des machines sans retraite ni congés — avec des enfants dès 8 ans dans les mines ou le textile — ce qui déclenche la « <b>question sociale</b> » et la naissance des syndicats.',
  'h_ind:2':
    'Machine à vapeur (charbon) puis électricité et moteur à explosion (pétrole) multiplient les forces humaines par cent : usines géantes, chemins de fer et sidérurgie créent une nouvelle économie fondée sur de puissants capitaux, les banques et la Bourse (<b>capitalisme industriel</b>).',
  'h_ind:3':
    'Les villes explosent autour des gares et des usines : la société se scinde entre une <b>bourgeoisie</b> d’industriels et de banquiers, des classes moyennes instruites et un immense <b>prolétariat ouvrier</b> entassé dans les faubourgs.',
  'h_ind:4':
    'Face à la misère ouvrière s’affrontent deux visions du monde : le <b>libéralisme économique</b> (laisser faire la concurrence et l’entreprise privée) et les <b>socialismes / marxisme</b> (réclamer le partage des richesses ou la mise en commun des usines).',
  'h_col:1':
    'Pourquoi les puissances européennes se partagent-elles presque toute l’Afrique et une grande part de l’Asie entre 1870 et 1914 (<b>Conférence de Berlin</b>, 1884–1885) ? Pour des motifs économiques (matières premières), stratégiques (prestige national après les défaites) et idéologiques (croyance fausse en une « mission civilisatrice »).',
  'h_col:2':
    'Même après l’<b>abolition définitive de l’esclavage en 1848</b>, les territoires conquis subissent une forte inégalité juridique : en Algérie et dans les colonies françaises, le <b>Code de l’indigénat</b> impose aux populations colonisées des corvées et sanctions sans les droits du citoyen, suscitant des résistances durables (ex. Abdelkader).',
  'h_col:3':
    'En métropole, tandis que Jules Ferry défend la colonisation au nom du rayonnement français, des figures comme Clemenceau la critiquent au nom des droits humains ; parallèlement, manuels scolaires et expositions coloniales façonnent l’imaginaire d’une époque marquée par des stéréotypes tenaces.',
  'h_rep:1':
    'Au printemps 1871, après la défaite contre la Prusse, le peuple de Paris se soulève contre un gouvernement jugé trop conservateur et proclame la <b>Commune</b> : ce laboratoire social (écoles laïques, droits des ouvriers) se termine dans le sang lors de la Semaine sanglante.',
  'h_rep:2':
    'Comment les républicains font-ils aimer un régime jeune menacé par les royalistes ? En offrant à tous des symboles communs partagés : <i>La Marseillaise</i> devient hymne national, le 14 juillet fête nationale, et Marianne s’installe dans toutes les mairies.',
  'h_rep:3':
    'Entre 1881 et 1882, les lois de <b>Jules Ferry</b> rendent l’école primaire gratuite, laïque et obligatoire (6 à 13 ans) : former des citoyens sachant lire, compter et penser par eux-mêmes devient le socle de la IIIᵉ République, complété par la liberté de la presse (1881) et la liberté d’association (1901).',
  'h_rep:4':
    'Deux tempêtes forgent définitivement la République : l’<b>Affaire Dreyfus</b> (1894–1906), où l’engagement d’Émile Zola (« <i>J’accuse…!</i> ») défend la justice contre l’antisémitisme, et la <b>loi de séparation des Églises et de l’État (1905)</b> qui garantit la <b>laïcité</b> — même si les femmes n’obtiennent toujours pas le droit de vote avant 1944.',
  'g_urb:1':
    'Plus de la moitié des humains vit aujourd’hui en ville, mais la croissance se concentre dans les plus grandes métropoles qui concentrent universités, aéroports et sièges d’entreprises (<b>métropolisation</b>) et dialoguent entre elles à l’échelle planétaire (<b>archipel mégalopolitain mondial</b>).',
  'g_urb:2':
    'Comparer New York ou Londres (villes mondiales anciennes aux infrastructures denses) avec Mumbai ou Lagos (mégapoles du Sud à croissance fulgurante où cohabitent gratte-ciels et bidonvilles) montre que l’urbanisation ne produit pas les mêmes défis partout.',
  'g_urb:3':
    'Quand le centre-ville devient trop cher, les habitants s’installent toujours plus loin dans le <b>périurbain</b>, ce qui allonge les trajets quotidiens (<b>migrations pendulaires</b>) et grignote les terres agricoles : inventer des écoquartiers et des transports propres devient prioritaire.',
  'g_mob:1':
    'On ne quitte pas toujours son pays pour la même raison : certains cherchent un meilleur salaire ou un diplôme (<b>migrations économiques ou qualifiées</b>), d’autres fuient une guerre, une persécution politique ou une catastrophe climatique (<b>réfugiés</b> protégés par le droit international).',
  'g_mob:2':
    'Contrairement à une idée reçue, la majorité des migrations a lieu entre pays voisins du Sud (ex. Afrique subsaharienne, Asie). Là où des pays riches bordent des zones plus fragiles (Méditerranée, frontière Mexique–États-Unis), murs, contrôles et passeurs transforment des espaces de passage en frontières sous haute tension.',
  'g_mob:3':
    'Des îles grecques aux Alpes, près de 1,4 milliard de voyageurs circulent chaque année : le <b>tourisme international</b> apporte devises et emplois aux régions d’accueil, mais menace parfois l’environnement et chasse les habitants des centres historiques (<b>surtourisme</b>).',
  'g_mer:1':
    'Regarde l’étiquette d’un tee-shirt ou d’une console : près de 80 % des marchandises mondiales arrivent en bateau ! Grâce aux navires géants porte-conteneurs (<b>conteneurisation</b>), les océans relient trois grandes façades maritimes à travers des détroits et canaux vitaux (Malacca, Suez, Panama, Gibraltar).',
  'g_mer:2':
    'Qui a le droit de pêcher ou de forer du pétrole en mer ? La convention de <b>Montego Bay (1982)</b> découpe les océans en tranches précises : près de la côte, chaque État possède une <b>Zone Économique Exclusive (ZEE)</b> de 200 milles marins (~370 km) où il exploite les ressources, avant la haute mer libre pour tous.',
  'g_mer:3':
    'Câbles sous-marins transportant 99 % d’Internet, piraterie dans les détroits, surpêche et « continents de plastique » font des mers et océans des espaces à la fois convoités économiquement, disputés stratégiquement et fragiles écologiquement.',
  'emc4_lib:1':
    'La <b>laïcité</b> française (loi de 1905) n’est pas une règle contre les religions : c’est exactement le principe inverse — l’État reste neutre et ne favorise aucune croyance afin que chaque citoyen puisse librement croire, changer d’avis ou ne pas croire (<b>liberté de conscience</b>).',
  'emc4_lib:2':
    'En démocratie, la liberté d’expression et le droit à la caricature protègent la critique des idées et des pouvoirs, mais elle s’arrête là où commence le délit : diffamation, injure raciste ou incitation à la haine sont punis par la loi.',
  'emc4_lib:3':
    'Sur TikTok, YouTube ou Instagram, un <b>algorithme de recommandation</b> ne te montre pas ce qui est vrai, mais ce qui te fait cliquer le plus longtemps — favorisant les contenus émotionnels, chocs ou <b>infox</b>. Apprendre à recouper la source redonne le contrôle de son attention.',
  'emc4_lib:4':
    'En EMC, la méthode devant un cas pratique ressemble à un arbitrage juridique : identifier quelles libertés s’opposent (ex. liberté d’expression vs droit à la vie privée), rappeler l’article ou la loi repère (DDHC, 1881, 1905), puis formuler une décision équilibrée.',
  'emc4_just:1':
    'Quand deux voisins se disputent un mur, ce n’est pas la même cour qui juge qu’en cas de cambriolage ! La France sépare la <b>justice civile</b> (litiges entre particuliers), la <b>justice pénale</b> (infractions punies par une peine : contravention, délit, crime) et la <b>justice administrative</b> (litiges avec un service public).',
  'emc4_just:2':
    'Dans une salle d’audience pénale, chacun tient un rôle strict pour garantir un procès équitable : le <b>procureur</b> accuse au nom de la société, l’<b>avocat de la défense</b> défend le prévenu, le <b>juge ou jury</b> tranche en toute indépendance selon la loi.',
  'emc4_just:3':
    'Un collégien de 13 ans n’est pas jugé comme un adulte : depuis le <b>Code de la justice pénale des mineurs (CJPM, 2021)</b>, la loi privilégie d’abord les <b>mesures éducatives</b> et de réparation sur la sanction pénale, tout en protégeant l’enfance en danger via le juge des enfants.',
  'emc4_just:4':
    'Pour analyser un cas judiciaire impliquant un mineur en contrôle, pose toujours 3 questions dans l’ordre : s’agit-il d’un conflit civil ou d’une infraction pénale (gravité) ? Quel âge exact a le mineur ? Quelle juridiction spécialisée (juge des enfants, tribunal pour enfants) est compétente ?',

  // --- ANGLAIS ---
  'a_pres:1':
    'Oublier le <b>-s</b> à <i>he/she/it</i> au Present simple est la faute n°1 en 4e ! Retiens aussi comment les questions et négations appellent le renfort de l’auxiliaire <code>do / does</code>, qui récupère la marque du 3ᵉ singulier pendant que le verbe principal redevient nu (<i>Does she play?</i>).',
  'a_pres:2':
    'En anglais, les petits mots dans la phrase (<code>always, usually, often</code> vs <code>right now, at the moment, Look!</code>) trahissent tout de suite le temps attendu, et les adverbes de fréquence se placent toujours <b>avant</b> le verbe ordinaire mais <b>après</b> <i>BE</i>.',
  'a_pres:3':
    'Pourquoi ne dit-on jamais « <i>I am knowing</i> » ou « <i>She is loving</i> » ? Certains verbes décrivent un état mental, une émotion ou une possession (<b>stative verbs</b> : <i>know, love, want, have</i>) qui ne « se mettent pas en train de se faire » — ils refusent presque toujours le <code>-ing</code>.',
  'a_pres:4':
    'Lire un exemple complet résolu sur une journée de collège anglaise montre comment justifier chaque choix en 10 secondes grâce aux marqueurs de durée ou d’habitude.',
  'a_comp:1':
    'Pour dire « le plus rapide » ou « le plus cher » (<b>superlatif</b>), la règle garde exactement la même frontière de syllabes que le comparatif : adjectif court → <code>the ...-est</code> ; adjectif long → <code>the most ...</code> ; attention aux irréguliers <i>the best / the worst</i> et à choisir <code>in</code> devant un lieu !',
  'a_comp:2':
    'En anglais, pour exprimer obligation (<i>must / have to</i>), interdiction (<i>mustn’t</i>), absence d’obligation (<i>don’t have to</i> — piège énorme !) ou conseil (<i>should</i>), les <b>modaux</b> sont tes alliés les plus faciles : jamais de <code>-s</code>, jamais de <code>to</code> derrière eux !',
  'a_comp:3':
    'Acheter en livres sterling (<code>£</code>), demander un prix ou expliquer un symptôme chez le médecin britannique mobilise des tournures toutes prêtes ultra-utiles à l’oral comme au contrôle.',
  'a_comp:4':
    'Ce dialogue au célèbre marché londonien de Borough Market rassemble comparatifs, modaux et tournures polies en situation réelle avec leur corrigé commenté.',
  'a_past:1':
    'Bonne nouvelle pour poser une question ou nier au <b>Past simple</b> : l’auxiliaire <code>did / didn’t</code> absorbe toute la marque du passé ! Derrière lui, même un verbe irrégulier retrouve sa forme de base (<i>Did you go?</i> et jamais <i>Did you went?</i>).',
  'a_past:2':
    'Visualise un film : l’action longue qui plantait le décor en arrière-plan (<i>I was reading</i>) utilise le <b>Past continuous</b>, puis l’événement soudain qui coupe la scène (<i>when the lights went out</i>) frappe au <b>Past simple</b>.',
  'a_past:3':
    'Pour parler d’une ancienne habitude aujourd’hui finie (« Avant, j’avais l’habitude de… »), l’anglais emploie une pépite unique : <code>used to + Base Verbale</code> — souvent piégeuse au contrôle si on la confond avec <i>usually</i> (présent) !',
  'a_past:4':
    'À travers un carnet de voyage en Écosse, tu vois comment orchestrer Past simple, Past continuous et <i>used to</i> dans un récit fluide et naturel.',
  'a_perf:1':
    'Cinq petits adverbes accompagnent partout le <b>Present perfect</b> : <code>ever</code> (questions d’expérience), <code>never</code> (jamais), <code>just</code> (à l’instant), <code>already</code> (déjà) et <code>yet</code> (tout au bout d’une question ou négation = pas encore).',
  'a_perf:2':
    'En français on dit « J’habite ici depuis 3 ans / depuis 2023 » au présent, ce qui piège presque tous les élèves ! En anglais, dès qu’une situation commencée dans le passé dure encore maintenant, il faut le <b>Present perfect</b> + <b>for</b> (une durée : 3 ans) ou <b>since</b> (un point de départ précis : 2023).',
  'a_perf:3':
    'C’est LE duel le plus testé de 4e : y a-t-il une date passée précise et finie (<i>yesterday, in 2021, two days ago</i> → <b>Past simple</b> obligatoire) ou un bilan ouvert sur le présent (<b>Present perfect</b>) ? Savoir poser cette seule question tranche instantanément.',
  'a_perf:4':
    'Découvre comment combiner ce bilan passé-présent avec le vocabulaire de l’écologie en Australie et Nouvelle-Zélande à travers un sujet modèle commenté.',
  'a_kill_rumours_202611:1':
    'Les adjectifs anglais s’utilisent toujours sans accord (jamais de <i>-s</i> au pluriel !) et se placent systématiquement <b>avant</b> le nom — retenir leur sens précis évite les contre-sens dans les textes d’actualité.',
  'a_kill_rumours_202611:2':
    'Les noms clés sur les rumeurs et réseaux sociaux (<i>source, claim, proof, rumour</i>) permettent de nommer précisément les acteurs et preuves d’une enquête journalistique.',
  'a_kill_rumours_202611:3':
    'Distinguer les verbes de perception et d’enquête (<i>spread, check, verify, claim</i>) aide à raconter exactement comment une information vraie ou fausse circule en ligne.',
  'a_kill_rumours_202611:4':
    'Un <b>phrasal verb</b> combine un verbe courant et une petite particule (<i>find out, make up, pass on</i>) qui en transforme totalement le sens — impossible à deviner mot à mot sans les repérer ensemble !',
  'a_kill_rumours_202611:5':
    'Apprendre quelques expressions idiomatiques prêtes à l’emploi rend tes prises de parole et rédactions nettement plus authentiques que du mot-à-mot français.',
  'a_kill_rumours_202611:6':
    'Méfie-toi des <b>faux amis</b> trompeurs comme <i>actually</i> (en fait, pas « actuellement ») ou <i>eventually</i> (finalement, pas « éventuellement ») qui renversent le sens d’une phrase entière en compréhension écrite !',
  'a_kill_rumours_202611:7':
    'Pour rapporter les étapes terminées et datées d’une enquête sur une rumeur, on utilise le <b>Past simple</b> (base + <code>-ed</code> pour les réguliers, ou 2ᵉ colonne irrégulière).',
  'a_kill_rumours_202611:8':
    'Pour planter l’ambiance ou décrire ce que les témoins étaient en train de faire quand la rumeur a éclaté, on sort le <b>Past continuous</b> (<code>was/were + V-ing</code>).',
  'a_kill_rumours_202611:9':
    'Ne choisis jamais un temps au hasard : demande-toi si tu peins le décor en cours (<code>was/were + V-ing</code>) ou si tu pointes le moment net où l’action a frappé (<code>Past simple</code>).',
  'a_kill_rumours_202611:10':
    'Réinvestir le lexique des rumeurs directement conjugué au prétérit ancre durablement à la fois les verbes irréguliers et le sens des mots.',
  'a4_fut_rel:1':
    'Piège classique que les francophones ratent presque à chaque fois : en français on dit « Quand j’<b>arriverai</b>… » avec deux futurs, mais en anglais après <code>when, as soon as, if</code>, le futur est <b>interdit</b> — on utilise le <b>présent simple</b> pour la première partie !',
  'a4_fut_rel:2':
    'Pour éviter des phrases hachées (« I met a boy. He speaks Spanish. »), les <b>pronoms relatifs</b> jouent les ponts précis : <code>who</code> (personne), <code>which</code> (chose), <code>where</code> (lieu) et <code>whose</code> (appartenance = « dont »).',
  'a4_fut_rel:3':
    'Quand ce qui compte est l’œuvre ou l’invention plutôt que la personne qui l’a créée (<i>The smartphone was invented… / Harry Potter was written by…</i>), on utilise la <b>voix passive</b> : <code>BE (au bon temps) + Participe passé</code>.',
  'a4_fut_rel:4':
    'Explorer les métiers du futur, déjouer les faux amis technologiques et lire une copie modèle annotée te préparent directement aux épreuves de fin de 4e et d’entrée en 3e.',

  // --- ESPAGNOL ---
  'e_pres:1':
    'Visualise une botte dessinée sur un tableau de conjugaison à 6 cases : les formes de <i>yo, tú, él</i> et <i>ellos</i> se trouvent dans la botte et transforment leur voyelle centrale (<b>diphtongues</b> <i>e→ie, o→ue</i> ou <b>affaiblissements</b> <i>e→i</i>), tandis que <i>nosotros</i> et <i>vosotros</i> restent dehors et ne changent JAMAIS !',
  'e_pres:2':
    'Certains verbes très courants (<i>tener, hacer, salir, conocer</i>) ont l’air tout à fait sages… sauf à la 1ʳᵉ personne du singulier (<code>yo tengo, hago, salgo, conozco</code>) — et d’autres ultra-fréquents (<i>ser, ir, estar</i>) ont leur propre boîte à mémoriser à part entière.',
  'e_pres:3':
    'Découvrir le quotidien d’ados à Barcelone et Bogotá associe directement les règles de diphtongue au lexique concret de la maison, de l’emploi du temps et des pièces.',
  'e_pres:4':
    'Transposer un portrait de <i>yo</i> vers <i>nosotros</i> ou <i>ellos</i> en exemple corrigé permet de vérifier en conditions réelles l’entrée ou la sortie de « la botte ».',
  'e_ser:1':
    'Pour ne jamais confondre « C’est où ? » et « Qu’y a-t-il ? » : <b>ESTAR</b> situe une chose précise déjà identifiée (avec <i>el/la/mi</i> : <i>¿Dónde está mi mochila?</i>), alors que <b>HAY</b> (« il y a », invariable) sert à annoncer l’existence de quelque chose (toujours avec <i>un/una</i> ou un nombre, jamais devant <i>el/la</i> !).',
  'e_ser:2':
    'Attention : en espagnol on ne dit pas « j’aime les livres », mais littéralement « à moi me plaisent les livres » (<code>me gustan los libros</code>) ! Ce n’est donc pas la personne qui commande l’accord de <i>gustar / encantar / doler</i>, mais ce qui suit le verbe (singulier/infinitif → <code>-a</code>, pluriel → <code>-an</code>).',
  'e_ser:3':
    'Se décrire physiquement, raconter ses loisirs et expliquer où l’on a mal chez le médecin à Séville mettent en scène <i>ser, estar, hay</i> et <i>doler</i> dans des dialogues authentiques.',
  'e_ser:4':
    'Cet exercice modèle pas à pas montre exactement comment arbitrer chaque trou entre <i>ser</i> (nature), <i>estar</i> (lieu/humeur), <i>hay</i> (existence) et <i>gustar</i> (accord avec l’objet aimé).',
  'e_pret:1':
    'Au <b>pretérito indefinido</b> (passé simple espagnol), un minuscule trait d’accent écrit peut tout changer : <code>hablo</code> sans accent veut dire « je parle » (présent), alors que <code>habló</code> avec l’accent sur le <i>ó</i> veut dire « il/elle a parlé » (passé révolu) !',
  'e_pret:2':
    'Parfois l’oreille commande l’orthographe à la 1ʳᵉ personne <code>yo</code> pour garder le bon son (<i>empecé, busqué, llegué</i>), tandis que les verbes en <code>-ir</code> à diphtongue (<i>pedir, dormir</i>) subissent un clin d’œil uniquement aux 3ᵉ personnes (<i>pidió, durmieron</i>).',
  'e_pret:3':
    'Un petit groupe de verbes essentiels (<i>tener → tuve, hacer → hice, poder → pude, decir → dije</i>) s’appelle les « prétérits forts » : leur radical change et ils ne portent <b>aucun accent écrit</b> ! Et curiosité célèbre : <b>ser</b> et <b>ir</b> partagent exactement les mêmes formes (<i>fui, fuiste, fue…</i>) — le contexte indique le sens.',
  'e_pret:4':
    'Suivre un carnet de voyage d’Andalousie au Pérou te montre comment enchaîner actions ponctuelles passées et repères temporels datés (<i>ayer, el año pasado</i>).',
  'e_obl:1':
    'Pas besoin d’apprendre de terminaisons compliquées pour annoncer un projet proche (« Je vais réviser ce soir ») : l’espagnol calque le français grâce à <code>ir (au présent) + a + infinitif</code> (<i>Voy a estudiar</i>).',
  'e_obl:2':
    'Pour donner un conseil ou un ordre direct positif à un ami (<i>tú</i>), prends simplement la 3ᵉ personne du singulier du présent (<i>¡Habla! ¡Come! ¡Escribe!</i>) — hormis 8 petits irréguliers courts (<i>haz, di, ve, ten, ven, pon, sal, sé</i>). À <i>vosotros</i>, il suffit de remplacer le <code>-r</code> final de l’infinitif par <code>-d</code> !',
  'e_obl:3':
    'Donner son chemin en ville (<i>gira a la derecha, sigue todo recto</i>) et écrire des slogans écologiques mettent immédiatement l’impératif et l’obligation en action.',
  'e_obl:4':
    'Transformer une phrase neutre en consigne impérative ou rédiger une affiche citoyenne montre pas à pas comment accorder personnes et pronoms.',
  'e4_imp_por:1':
    'Dans un récit au passé espagnol, l’<b>imperfecto</b> joue le caméraman qui pose le décor, l’âge, la météo ou les habitudes (<i>Hacía sol y todos corrían…</i>), tandis que l’<b>indefinido</b> joue le photographe des actions brusques et terminées (<i>…de repente empezó a llover</i>).',
  'e4_imp_por:2':
    'Pour ne plus jamais hésiter entre <b>por</b> et <b>para</b> : pense à une flèche de temps et d’espace — <b>POR</b> regarde vers l’arrière ou l’intérieur (la <b>cause</b> <i>gracias por</i>, le <b>moyen</b>, le <b>passage à travers</b>), alors que <b>PARA</b> vise droit devant (le <b>but</b> <i>para aprender</i>, le <b>destinataire</b>, le <b>délai</b>).',
  'e4_imp_por:3':
    'En espagnol, comparer se fait en trois briques faciles (<code>más … que</code>, <code>menos … que</code>, <code>tan … como</code>) avec seulement 4 irréguliers fréquents à connaître (<i>mejor, peor, mayor, menor</i>) et le superlatif absolu expressif en <code>-ísimo</code>.',
  'e4_imp_por:4':
    'Ce récit complet de vacances confronte deux régions espagnoles pour réunir en un seul modèle imperfecto, indefinido, por/para et comparatifs.',
};

function applyIntuitionHtml(html, text, replaceExisting) {
  const box = `<p class="cap-step-intuition"><strong>💡 Pour démarrer :</strong> ${text}</p>`;
  const existingRe = /<(p|div)\s+class="cap-step-intuition">[\s\S]*?<\/\1>\s*/i;
  if (replaceExisting && existingRe.test(html)) {
    return html.replace(existingRe, `${box}\n`);
  }
  if (!html.includes('cap-step-intuition')) {
    return `${box}\n${html}`;
  }
  return html;
}

let updatedFiles = 0;
let realignedCount = 0;
let addedCount = 0;

for (const fileName of SUBJECT_FILES) {
  const fullPath = path.join(DATA_DIR, fileName);
  const raw = fs.readFileSync(fullPath, 'utf8');
  const isTech = fileName === 'tech.json';
  let data = cleanEditorialGlitches(JSON.parse(raw), isTech);

  for (const ch of data.chapters || []) {
    // 1. Overhaul tech.json -> t_res
    if (ch.id === 't_res') {
      if (ch.synth) {
        ch.synth.fig = T_RES_SYNTH_FIG;
      }
      if (Array.isArray(ch.lesson) && ch.lesson[1]) {
        ch.lesson[1].html = T_RES_LESSON_1_HTML;
      }
    }

    // 2. Split m4_espace.lesson[3] side-by-side cone+patron raw SVG
    if (ch.id === 'm4_espace' && Array.isArray(ch.lesson) && ch.lesson[3]) {
      const h = ch.lesson[3].html;
      const dualConeRe = /<div class="fig"><svg viewBox="0 0 520 240"[\s\S]*?<\/svg><\/div>/;
      if (dualConeRe.test(h)) {
        ch.lesson[3].html = h.replace(dualConeRe, SPLIT_CONE_PATRON_SVG);
      }
    }

    // 3. Realign mismatched & add missing conceptual cap-step-intuition boxes (59 pure-4e chapters)
    if (!ch.id.endsWith('_5e') && Array.isArray(ch.lesson)) {
      ch.lesson.forEach((step, idx) => {
        const key = `${ch.id}:${idx}`;
        if (Object.prototype.hasOwnProperty.call(REALIGN_INTUITIONS, key)) {
          const nextHtml = applyIntuitionHtml(step.html, REALIGN_INTUITIONS[key], true);
          if (nextHtml !== step.html) {
            step.html = nextHtml;
            realignedCount += 1;
          }
        } else if (Object.prototype.hasOwnProperty.call(ADD_INTUITIONS, key)) {
          const nextHtml = applyIntuitionHtml(step.html, ADD_INTUITIONS[key], false);
          if (nextHtml !== step.html) {
            step.html = nextHtml;
            addedCount += 1;
          }
        }
      });
    }
  }

  const nextJson = JSON.stringify(data, null, 2) + '\n';
  if (nextJson !== raw) {
    fs.writeFileSync(fullPath, nextJson, 'utf8');
    updatedFiles += 1;
    console.log(`Updated ${fileName}`);
  } else {
    console.log(`Unchanged ${fileName}`);
  }
}

console.log(
  `Done: updatedFiles=${updatedFiles}, realignedIntuitions=${realignedCount}, addedIntuitions=${addedCount}`,
);
