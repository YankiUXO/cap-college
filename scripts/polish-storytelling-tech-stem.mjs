#!/usr/bin/env node
/**
 * Cap 4e — Polish Pass V5 (Part 2):
 * Deep progressive storytelling rewrite for Technologie (t_res, t_prog, t_chaine)
 * + structured progressive intuition openings ("💡 Pour démarrer") & transitions
 * across Maths, Physique-Chimie, SVT, and Français (preserving 100% of formulas,
 * rigorous 4e DST requirements, inline SVG tokens, and existing interactive labs).
 */
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve('src/data/grades/4e');

const loadSubject = (id) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, `${id}.json`), 'utf8'));
const saveSubject = (id, data) =>
  fs.writeFileSync(path.join(DATA_DIR, `${id}.json`), JSON.stringify(data, null, 2) + '\n');

const wrapIntuition = (text) =>
  `<p class="cap-step-intuition"><strong>💡 Pour démarrer :</strong> ${text}</p>`;
const wrapTransition = (text) =>
  `<p class="cap-step-transition"><strong>🔗 Vers la suite :</strong> ${text}</p>`;

function prependIntuitionAndTransition(block, intuition, transition) {
  if (!block || !block.html || !block.html.trim()) return;
  let html = block.html.trim();
  // Avoid double-wrapping on re-runs
  if (!html.includes('cap-step-intuition') && intuition) {
    html = `${wrapIntuition(intuition)}\n${html}`;
  }
  if (!html.includes('cap-step-transition') && transition) {
    html = `${html}\n${wrapTransition(transition)}`;
  }
  block.html = html;
}

/* ============================================================================
 * 1. TECHNOLOGIE — Deep progressive storytelling rewrite (t_res, t_prog, t_chaine)
 * ========================================================================== */
{
  const tech = loadSubject('tech');
  const byId = new Map(tech.chapters.map((c) => [c.id, c]));

  // --- t_res: Réseaux informatiques, bits, octets et Internet ---
  const tRes = byId.get('t_res');
  if (tRes) {
    const contentSteps = tRes.lesson.filter((b) => b.html && b.html.trim().length > 0);
    if (contentSteps[0]) {
      contentSteps[0].heading = '1. Du poste de la salle de Techno à Internet : comment un fichier trouve-t-il son chemin ?';
      contentSteps[0].html = [
        wrapIntuition(
          'Imagine que tu imprimes ton exposé depuis un ordinateur de la salle de Technologie, puis que tu l’envoies sur l’ENT. Comment un même câble sait-il si ton document doit aller vers l’imprimante d’à côté ou vers un serveur à 500 km ?',
        ),
        '<p>Pour que plusieurs appareils (ordinateurs, tablettes, imprimante partagée, serveur du collège) échangent des fichiers sans collision, on les relie dans un <b>réseau local (LAN</b>, <i>Local Area Network</i>). Au cœur de la salle, un <b>commutateur (switch)</b> joue le rôle de trieur intelligent : il relie tous les postes en étoile et n’envoie chaque message qu’au bon destinataire.</p>',
        '<p>Dès qu’un message doit sortir du collège pour rejoindre un site extérieur, le switch le passe au <b>routeur</b> (ou à la box à la maison). Le routeur joue le rôle de « douanier-aiguilleur » entre le réseau local (<b>LAN</b>) et le réseau mondial (<b>WAN</b>, <i>Wide Area Network</i>) : il lit l’adresse de destination et choisit la meilleure route à travers Internet.</p>',
        '<div class="law"><b>À retenir (architecture) :</b> <b>Switch</b> = relie les machines <i>dans</i> un même réseau local (LAN) ; <b>Routeur</b> = relie deux réseaux différents (LAN ↔ Internet/WAN) ; <b>Borne Wi-Fi</b> = relie les appareils mobiles sans fil au LAN.</div>',
        wrapTransition(
          'Maintenant qu’on voit le trajet physique du câble au routeur, il reste un mystère : que circule-t-il vraiment dans ce fil de cuivre ou cette fibre optique ?',
        ),
      ].join('\n');
    }
    if (contentSteps[1]) {
      contentSteps[1].heading = '2. Bits et octets : comment un fil qui ne connaît que « allumé / éteint » code tout';
      contentSteps[1].html = [
        wrapIntuition(
          'Un fil électrique ou une fibre optique ne sait faire que deux choses : laisser passer un signal (<b>1</b>, allumé) ou ne rien laisser passer (<b>0</b>, éteint). Impossible d’y glisser directement la lettre « A » ou une couleur ! Comment fabriquer tous les nombres, textes et photos avec seulement deux états ?',
        ),
        '<p><b>Étape A — L’analogie des interrupteurs (du bit à l’octet) :</b><br>• Avec <b>1 interrupteur</b> (= <b>1 bit</b>, pour <i>binary digit</i>), tu peux coder <b>2 états</b> : <code>0</code> ou <code>1</code>.<br>• Avec <b>2 interrupteurs</b> (2 bits), tu doubles les possibilités : <code>00</code>, <code>01</code>, <code>10</code>, <code>11</code> → <b>4 états</b> (2²).<br>• Avec <b>3 bits</b> : <b>8 états</b> (2³). Chaque bit ajouté <b>double</b> le nombre de combinaisons !<br>• Les informaticiens ont donc regroupé les bits par paquets de 8 : c’est un <b>octet</b> (= <b>8 bits</b>, noté <i>o</i> ou <i>B</i> en anglais pour <i>Byte</i>). Un octet permet de coder <b>2⁸ = 256 valeurs différentes</b>, numérotées de <b>0 à 255</b>.</p>',
        '<p><b>Étape B — Lire et écrire un octet grâce au tableau des poids :</b><br>Comme en base 10 où chaque colonne vaut 10 fois plus (unités, dizaines, centaines), en <b>binaire (base 2)</b> chaque colonne vaut <b>2 fois plus</b> en allant vers la gauche : <b>128 · 64 · 32 · 16 · 8 · 4 · 2 · 1</b>.<br><i>Exemple concret :</i> que vaut l’octet <code>00101010</code> ? On additionne simplement les colonnes où l’interrupteur vaut <code>1</code> : <b>32 + 8 + 2 = 42</b> !<br><i>À l’envers :</i> pour coder <b>192</b>, on allume 128 (reste 64) puis 64 (reste 0) → <code>11000000</code>.</p>',
        '<p><b>Étape C — À quoi servent les octets sur le réseau ? (IPv4 & Débit) :</b><br>• Une <b>adresse IPv4</b> (ex. <code>192.168.1.10</code>) identifie chaque machine par <b>4 octets</b> séparés par des points : chaque nombre est donc obligatoirement compris entre <b>0 et 255</b> (<code>192.168.1.300</code> est impossible !). Les 3 premiers nombres (<code>192.168.1</code>) désignent le « quartier » (le réseau local) et le dernier (<code>10</code>) la « maison » (l’hôte).<br>• <b>Le piège du débit :</b> les tailles de fichiers se mesurent en <b>octets</b> (Ko, Mo, Go), mais les débits Internet en <b>bits par seconde</b> (Mbit/s). Puisque <b>1 octet = 8 bits</b>, une connexion de <b>80 Mbit/s</b> télécharge au maximum à <b>80 ÷ 8 = 10 Mo/s</b> !</p>',
        '<div class="formula"><b>1 octet = 8 bits</b> (2⁸ = 256 valeurs : 0 à 255) &nbsp;|&nbsp; <b>Débit en Mo/s = Débit en Mbit/s ÷ 8</b> &nbsp;|&nbsp; <b>t = Taille (Mbits) ÷ Débit (Mbit/s)</b></div>',
        wrapTransition(
          'Une fois les données découpées en paquets de bits et adressées par IPv4, comment ton navigateur retrouve-t-il un site comme « wikipedia.org » sans que tu connaisses son numéro IP ?',
        ),
      ].join('\n');
    }
    if (contentSteps[2]) {
      contentSteps[2].heading = '3. Internet vs le Web : autoroute, annuaire DNS et enveloppe sécurisée HTTPS';
      contentSteps[2].html = [
        wrapIntuition(
          'On dit souvent « aller sur Internet » quand on ouvre un navigateur, mais Internet et le Web ne sont pas la même chose ! Imagine un réseau d’autoroutes (Internet) sur lequel circulent plusieurs services différents : le Web, les e-mails, les appels vidéo et les jeux en ligne.',
        ),
        '<p><b>Internet</b> est l’infrastructure physique mondiale (câbles sous-marins en fibre optique, routeurs, protocole <b>TCP/IP</b> qui découpe chaque fichier en petits <b>paquets</b> numérotés). Le <b>Web</b> (<i>World Wide Web</i>) est seulement <b>un service</b> qui circule sur Internet pour consulter des pages reliées par des liens hypertextes.</p>',
        '<p><b>Comment s’affiche une page en 3 étapes (modèle client-serveur) :</b><br>1. Tu tapes une adresse lisible (URL) dans ton navigateur (le <b>client</b>).<br>2. Le serveur <b>DNS</b> (l’annuaire d’Internet) traduit ce nom de domaine (ex. <code>eduscol.education.fr</code>) en <b>adresse IP</b> numérique.<br>3. Ton client envoie une requête au <b>serveur</b> hébergeant la page, qui renvoie les fichiers HTML/CSS/images. Avec <b>HTTPS</b> (le cadenas), les échanges sont <b>chiffrés</b> : personne sur le chemin (Wi-Fi public) ne peut lire tes mots de passe.</p>',
        wrapTransition(
          'Tes paquets voyagent chiffrés jusqu’au serveur… mais la sécurité dépend aussi de la façon dont tu protèges ton propre compte.',
        ),
      ].join('\n');
    }
    if (contentSteps[3]) {
      contentSteps[3].heading = '4. Cybersécurité : protéger ses comptes et son identité numérique';
      contentSteps[3].html = [
        wrapIntuition(
          'Même avec une porte blindée (HTTPS), si quelqu’un devine ta clé (« azerty123 ») ou te fait ouvrir la porte par ruse (faux e-mail de banque ou de livraison), il entre instantanément.',
        ),
        '<p>Un <b>mot de passe robuste</b> comporte au moins <b>12 caractères</b> mêlant majuscules, minuscules, chiffres et symboles, et doit être <b>unique par site</b> (si un site est piraté, tes autres comptes restent protégés). La <b>double authentification (2FA)</b> ajoute une seconde preuve (code temporaire sur téléphone) indispensable.</p>',
        '<p>Méfie-toi de l’<b>hameçonnage (phishing)</b> : un message urgent qui te pousse à cliquer sur un lien piégé. Réflexe systématique : vérifier le <b>nom de domaine exact</b> dans la barre d’adresse et ne jamais transmettre de code personnel. Enfin, tout ce que tu publies (photos, commentaires, géolocalisation) forme ton <b>identité numérique</b>, durable et encadrée par le <b>RGPD</b>.</p>',
        wrapTransition(
          'Dernier mythe à démonter avant le contrôle : quand tu sauvegardes tes photos « dans le cloud », où sont-elles stockées physiquement ?',
        ),
      ].join('\n');
    }
    if (contentSteps[4]) {
      contentSteps[4].heading = '5. Le « cloud » est bien réel : data centers et sobriété numérique';
      contentSteps[4].html = [
        wrapIntuition(
          'Le mot « cloud » (nuage) donne l’impression que le numérique est immatériel et gratuit pour la planète. En réalité, chaque vidéo en streaming fait chauffer des bâtiments entiers remplis de serveurs !',
        ),
        '<p>Tes fichiers « dans le cloud » sont stockés physiquement sur des milliers de disques durs réunis dans des <b>data centers</b> (centres de données) qui fonctionnent 24 h/24 et consomment beaucoup d’électricité pour le calcul et la climatisation.</p>',
        '<p>Adopter la <b>sobriété numérique</b>, c’est agir concrètement : conserver ses appareils plus longtemps (la fabrication représente l’essentiel de l’empreinte carbone d’un smartphone), privilégier le <b>Wi-Fi</b> à la 4G/5G, adapter la qualité vidéo à la taille de l’écran, et trier régulièrement ses pièces jointes et sauvegardes inutiles.</p>',
      ].join('\n');
    }
    // Add crisp extra flashcards aligned with the bits/bytes storytelling
    tRes.flashcards = [
      ['Quelle différence essentielle sépare un switch d’un routeur ?', 'Le switch relie les appareils À L’INTÉRIEUR d’un même réseau local (LAN) ; le routeur interconnecte deux réseaux différents (ex. LAN du collège ↔ Internet/WAN).'],
      ['Qu’est-ce qu’un bit ? Qu’est-ce qu’un octet et combien de valeurs différentes code-t-il ?', 'Un bit vaut 0 ou 1 (2 états). Un octet regroupe 8 bits et code 2⁸ = 256 valeurs entières (de 0 à 255).'],
      ['Convertir l’octet binaire 00101010 en décimal grâce aux poids 128·64·32·16·8·4·2·1.', '32 + 8 + 2 = 42.'],
      ['Pourquoi l’adresse IPv4 192.168.1.300 est-elle impossible ?', 'Une adresse IPv4 est formée de 4 octets : chaque nombre doit être compris entre 0 et 255. Or 300 > 255.'],
      ['Ta connexion affiche 80 Mbit/s. Combien de Mo télécharges-tu chaque seconde ? Combien de temps pour un fichier de 50 Mo ?', '1 octet = 8 bits → 80 ÷ 8 = 10 Mo/s. Pour 50 Mo : 50 ÷ 10 = 5 secondes.'],
      ['Quelle est la différence entre Internet et le Web ?', 'Internet est l’infrastructure mondiale de réseaux (câbles, routeurs, TCP/IP). Le Web est un service particulier qui circule sur Internet (pages consultées via navigateur).'],
      ['Quel est le rôle d’un serveur DNS ? Et celui du « S » dans HTTPS ?', 'Le DNS traduit un nom de domaine lisible (ex. wikipedia.org) en adresse IP. Le « S » de HTTPS garantit le chiffrement des données échangées.'],
      ['Où sont réellement stockés les fichiers enregistrés « dans le cloud » ?', 'Sur des disques durs physiques installés dans des data centers (centres de données) alimentés et refroidis en permanence.'],
    ];
  }

  // --- t_prog: Algorithmique et programmation ---
  const tProg = byId.get('t_prog');
  if (tProg) {
    const contentSteps = tProg.lesson.filter((b) => b.html && b.html.trim().length > 0);
    if (contentSteps[0]) {
      contentSteps[0].heading = '1. Pourquoi une machine ne « devine » rien : de l’algorithme à l’organigramme';
      contentSteps[0].html = [
        wrapIntuition(
          'Si tu dis à un ami « ouvre la fenêtre s’il fait trop chaud », il comprend tout seul. Un microcontrôleur ou un robot, lui, ne comprend rien d’implicite : il faut lui donner un seuil chiffré exact (ex. T > 25 °C) et l’ordre précis de chaque action.',
        ),
        '<p>Un <b>algorithme</b> est une suite finie, ordonnée et sans ambiguïté d’instructions qui résout un problème (comme une recette ultra-précise). On le représente visuellement par un <b>algorigramme (organigramme)</b> : ovales pour <i>Début / Fin</i>, rectangles pour les <i>actions</i>, et <b>losanges</b> pour les <i>tests (Oui / Non)</i>.</p>',
        '<p>Pour que la machine l’exécute, on traduit cet algorithme en <b>programme</b> (par blocs dans Scratch/MakeCode ou en texte). Un programme moderne est souvent <b>événementiel</b> : il attend un déclencheur (clic sur le drapeau vert, appui sur un bouton, mesure d’un capteur) avant de lancer sa séquence.</p>',
        wrapTransition(
          'Mais pour compter un score, retenir une température ou calculer un nombre d’arrosages, le programme a besoin d’une mémoire : c’est le rôle des variables.',
        ),
      ].join('\n');
    }
    if (contentSteps[1]) {
      contentSteps[1].heading = '2. La variable (boîte mémoire) et la table de trace pas à pas';
      contentSteps[1].html = [
        wrapIntuition(
          'Imagine une petite boîte rangée dans la mémoire de l’ordinateur avec une étiquette collée dessus — par exemple <code>score</code>. À tout moment, la boîte ne peut contenir qu’UNE seule valeur : si tu y glisses un nouveau nombre, l’ancien est immédiatement écrasé !',
        ),
        '<p>En programmation, on distingue deux opérations clés sur une variable :<br>• <b>Initialiser / Affecter</b> (<code>mettre score à 0</code>) : on remplace le contenu de la boîte par une nouvelle valeur.<br>• <b>Incrémenter / Modifier</b> (<code>ajouter 5 à score</code>) : on lit l’ancienne valeur, on lui ajoute 5, et on range le résultat dans la même boîte.</p>',
        '<p><b>Réflexe n°1 au DST — La table de trace :</b> ne fais jamais l’exécution « de tête » ! Dessine un tableau avec une colonne par variable et mets à jour une ligne après chaque instruction. Attention à l’ordre : exécuter <code>x ← x × 2</code> puis <code>x ← x + 3</code> ne donne PAS du tout le même résultat que dans l’ordre inverse !</p>',
        '<div class="ok"><b>Exemple rapide :</b> départ <code>x = 4</code> → <code>x ← x × 2</code> donne <code>8</code> → <code>x ← x + 3</code> donne <b>11</b>. (Dans l’ordre inverse : 4 + 3 = 7 puis 7 × 2 = 14 ≠ 11 !)</div>',
        wrapTransition(
          'Une fois qu’on sait stocker des valeurs (température, pluie, score), comment le programme choisit-il automatiquement quelle action déclencher ?',
        ),
      ].join('\n');
    }
    if (contentSteps[2]) {
      contentSteps[2].heading = '3. Prendre des décisions : Si / Sinon et logique booléenne (ET, OU, NON)';
      contentSteps[2].html = [
        wrapIntuition(
          'Sur une serre connectée, on veut arroser uniquement s’il fait chaud ET qu’il ne pleut pas. Comment combiner deux capteurs dans un seul test infaillible ?',
        ),
        '<p>Une <b>structure conditionnelle</b> évalue une condition qui vaut soit <b>VRAI (1)</b> soit <b>FAUX (0)</b> :<br>• <b>Test simple</b> : <code>Si &lt;condition&gt; Alors [Action A]</code> (si la condition est fausse, on saute le bloc).<br>• <b>Alternative</b> : <code>Si &lt;condition&gt; Alors [Action A] Sinon [Action B]</code> (une seule des deux branches s’exécute !).</p>',
        '<p>Pour combiner plusieurs conditions, on utilise les <b>3 opérateurs booléens</b> :<br>• <b>ET</b> : vrai uniquement si <b>TOUTES</b> les conditions sont vraies à la fois.<br>• <b>OU</b> : vrai dès qu’<b>AU MOINS UNE</b> condition est vraie.<br>• <b>NON</b> : inverse la vérité (<code>NON Pluie</code> est vrai quand <code>Pluie = FAUX</code>).</p>',
        wrapTransition(
          'Ton programme sait maintenant mémoriser et décider. Comment lui éviter de recopier 100 fois les mêmes blocs pour une tâche répétitive ?',
        ),
      ].join('\n');
    }
    if (contentSteps[3]) {
      contentSteps[3].heading = '4. Répéter sans se tromper : les trois familles de boucles';
      contentSteps[3].html = [
        wrapIntuition(
          'Un programmeur paresseux (au bon sens du terme !) n’écrit jamais 8 fois « avancer puis tourner ». Il choisit la bonne boucle selon qu’il connaît ou non à l’avance le nombre de tours.',
        ),
        '<p>Il existe exactement <b>3 boucles</b> à savoir distinguer en 4e :<br>1. <b>Boucle bornée</b> (<code>répéter N fois</code>) : on connaît le nombre exact de répétitions à l’avance (ex. 6 côtés pour un hexagone).<br>2. <b>Boucle conditionnelle</b> (<code>répéter jusqu’à ce que &lt;condition&gt;</code>) : on répète tant que l’objectif n’est pas atteint (ex. arroser jusqu’à humidité ≥ 60 %).<br>3. <b>Boucle infinie</b> (<code>répéter indéfiniment</code>) : indispensable pour un automatisme qui surveille en permanence ses capteurs (portail, alarme, serre).</p>',
        '<div class="warn"><b>Piège des boucles imbriquées :</b> si une boucle <code>répéter 4 fois</code> contient une boucle <code>répéter 3 fois</code>, l’instruction intérieure s’exécute <b>4 × 3 = 12 fois</b> (on multiplie, on n’additionne jamais !).</div>',
        wrapTransition(
          'Appliquons tout cela au grand classique du brevet et des contrôles de 4e : faire tracer des polygones réguliers à un lutin Scratch !',
        ),
      ].join('\n');
    }
    if (contentSteps[4]) {
      contentSteps[4].heading = '5. Tracés géométriques en Scratch : pourquoi on tourne toujours de 360° ÷ N';
      contentSteps[4].html = [
        wrapIntuition(
          'Piège n°1 de tous les élèves en Scratch : pour tracer un triangle équilatéral (angles intérieurs de 60°), si tu écris « tourner de 60° », le lutin trace… un hexagone ! Pourquoi ?',
        ),
        '<p>Parce que le lutin tourne par rapport à la direction dans laquelle il <b>continuait tout droit</b> : il pivote de l’<b>angle extérieur</b> ! Pour refermer un polygone régulier à <b>N côtés</b> et revenir dans sa direction de départ, le lutin doit accomplir un tour complet de <b>360°</b> en N virages égaux.</p>',
        '<div class="formula"><b>Angle de rotation Scratch = 360° ÷ N</b><br>Triangle équilatéral (N=3) → <b>120°</b> &nbsp;|&nbsp; Carré (N=4) → <b>90°</b> &nbsp;|&nbsp; Pentagone (N=5) → <b>72°</b> &nbsp;|&nbsp; Hexagone (N=6) → <b>60°</b></div>',
        '<p>N’oublie jamais les 3 blocs d’initialisation avant le tracé : <code>effacer tout</code>, <code>aller à x:0 y:0</code> + <code>s’orienter à 90</code>, et <code>stylo en position d’écriture</code>.</p>',
      ].join('\n');
    }
    tProg.flashcards = [
      ['Quelle forme géométrique représente un test (Oui/Non) dans un algorigramme ?', 'Un losange (les actions sont dans des rectangles et Début/Fin dans des ovales).'],
      ['Quelle différence entre « mettre score à 10 » et « ajouter 10 à score » ?', '« Mettre à 10 » écrase l’ancienne valeur par 10 ; « ajouter 10 » additionne 10 à la valeur actuelle.'],
      ['Départ x = 3. On exécute « x ← x + 2 » puis « x ← x × 4 ». Valeur finale ?', '3 + 2 = 5, puis 5 × 4 = 20. (L’ordre des instructions change tout !)'],
      ['Quand l’expression (T > 25 ET NON Pluie) est-elle vraie ?', 'Uniquement quand T > 25 est VRAI et Pluie est FAUX simultanément.'],
      ['Combien de fois s’exécute une action placée dans « répéter 5 fois [ répéter 3 fois [ action ] ] » ?', '5 × 3 = 15 fois (on multiplie les compteurs des boucles imbriquées).'],
      ['De quel angle doit tourner le lutin Scratch pour tracer un triangle équilatéral ? Pourquoi ?', 'De 360° ÷ 3 = 120° (et NON 60° !) car le lutin pivote de l’angle extérieur pour effectuer un tour complet de 360°.'],
      ['Quelle boucle choisir pour surveiller en continu le capteur de vent d’un store motorisé ?', 'Une boucle infinie (« répéter indéfiniment »), car le système doit rester vigilant en permanence.'],
    ];
  }

  // --- t_chaine: Chaîne d'information et chaîne d'énergie ---
  const tChaine = byId.get('t_chaine');
  if (tChaine) {
    const contentSteps = tChaine.lesson.filter((b) => b.html && b.html.trim().length > 0);
    prependIntuitionAndTransition(
      contentSteps[0],
      'Regarde un portail coulissant ou un store automatique : un tout petit capteur de soleil ou une télécommande suffit à faire bouger une structure de 80 kg ! Comment un signal minuscule peut-il commander une telle force ? Parce que tout système automatisé sépare son « cerveau » (chaîne d’information) de ses « muscles » (chaîne d’énergie).',
      'Commençons par ouvrir le « cerveau » : comment le système perçoit-il son environnement et prend-il sa décision ?',
    );
    prependIntuitionAndTransition(
      contentSteps[1],
      'Un capteur ne pousse jamais un moteur directement : il transforme un événement physique (vent, présence, lumière) en un petit signal électrique que la carte électronique va analyser.',
      'Une fois l’ordre décidé (« Ouvrir le portail ! »), il faut maintenant la puissance pour déplacer le vantail : c’est le rôle de la chaîne d’énergie.',
    );
    prependIntuitionAndTransition(
      contentSteps[2],
      'Pour faire bouger un portail, l’énergie suit 4 étapes dans un ordre immuable : on la prend (Alimenter), on ouvre le robinet sur ordre du cerveau (Distribuer), on la transforme en mouvement (Convertir), puis on l’adapte mécaniquement jusqu’au vantail (Transmettre).',
      'Mais toute cette énergie a un coût et des pertes par chaleur : voyons comment calculer la puissance et le rendement au DST.',
    );
    prependIntuitionAndTransition(
      contentSteps[3],
      'Pourquoi un moteur chauffe-t-il quand il fonctionne ? Parce qu’une partie de l’énergie électrique se perd en chaleur (effet Joule) : le rendement mesure la part réellement utile.',
      'Enfin, un automatisme puissant doit protéger ses utilisateurs et la planète : place au Cahier des Charges et à l’éco-conception.',
    );
    prependIntuitionAndTransition(
      contentSteps[4],
      'Que se passe-t-il si un élève traverse pendant la fermeture du portail ? La sécurité est toujours prioritaire sur le confort dans le Cahier des Charges Fonctionnel.',
      null,
    );
  }

  saveSubject('tech', tech);
}

/* ============================================================================
 * 2. MATHS, PHYSIQUE-CHIMIE, SVT, FRANÇAIS — Progressive intuition openings
 * ========================================================================== */
const STEP_INTUITIONS = {
  // --- MATHS ---
  m_rel: [
    'Un thermomètre qui descend sous zéro, un compte en banque à découvert ou un sous-marin sous le niveau de la mer : les nombres négatifs sont partout. Avant d’appliquer les règles, visualise-les sur la droite graduée !',
    'Piège classique : en addition, deux négatifs restent négatifs (−4 + −5 = −9), mais en multiplication, « moins par moins » devient positif ! Regardons pourquoi un double inverse remet dans le sens positif.',
    'Sans ordre commun, deux personnes qui calculent 5 − 3 × (−2) trouveraient deux résultats différents. Les priorités opératoires sont le « code de la route » universel du calcul.',
    'Au DST, une erreur sur un seul signe ruine tout le calcul : voici la check-list de rédaction ligne par ligne pour sécuriser 100 % des points.',
  ],
  m_frac: [
    'On ne peut pas additionner directement des tiers et des quarts, pas plus qu’on n’additionne des euros et des dollars sans les convertir : mettre au même dénominateur, c’est découper dans la même taille de part.',
    'Multiplier des fractions est en fait plus simple que les additionner — et pour diviser, on ne fait pas de division : on retourne la seconde fraction !',
    'Quand un énoncé dit « les 3/4 de 200 g » ou mélange additions et divisions de fractions, traduire le français en opérations et respecter les priorités fait toute la différence.',
    'Avant de multiplier des grands nombres comme 14/15 × 25/21, les pros simplifient TOUJOURS en décomposant en petits facteurs pour travailler de tête sans erreur.',
  ],
  m_pow: [
    'Écrire 2 × 2 × 2 × 2 × 2 × 2 × 2 est long et source d’erreur : la notation puissance 2⁷ est un raccourci compact indispensable en sciences et en informatique (2⁸ = 256 octets !).',
    'Que signifie 10⁻³ ? Plutôt que d’apprendre par cœur, retiens la symétrie : exposant positif = on multiplie par 10 (grands nombres), exposant négatif = on divise par 10 (tout petits nombres).',
    'La distance Terre–Soleil (150 000 000 km) ou la taille d’un virus (0,000 000 1 m) ont trop de zéros : la notation scientifique a × 10ⁿ permet de comparer en un coup d’œil l’infiniment grand et l’infiniment petit.',
  ],
  m_lit: [
    'Une expression littérale comme 3x + 5, c’est une « machine à calculer » qui fonctionne pour TOUS les nombres à la fois. Réduire, c’est simplement ranger les objets de même nature ensemble (les x² avec les x², les x avec les x).',
    'Développer k(a + b), c’est distribuer le facteur k à chaque membre de la parenthèse — imagine la surface d’un rectangle coupé en deux zones de largeurs a et b !',
    'Factoriser, c’est faire le film à l’envers : repérer ce qui est commun à tous les termes pour remettre l’expression sous forme d’un produit compact.',
    'Tester une égalité avec 3 nombres ne prouve jamais qu’elle est vraie pour tous les nombres… mais un seul contre-exemple suffit à prouver qu’elle est fausse !',
  ],
  m_eq: [
    'Imagine une balance à deux plateaux parfaitement en équilibre : tant que tu fais exactement la même opération à gauche ET à droite, l’équilibre reste vrai jusqu’à ce que x se retrouve tout seul !',
    'Pour mettre un problème concret en équation (comparer deux tarifs de cinéma ou trouver un âge), le secret est de ne jamais sauter la phrase « Soit x… » qui fixe le sens de la lettre.',
    'Avant de rendre ta copie, 10 secondes de vérification en remplaçant x dans les deux membres te garantissent à 100 % que ta réponse est juste !',
  ],
  m_pyth: [
    'Comment les bâtisseurs d’Égypte vérifiaient-ils un angle droit sans équerre géante ? Avec une corde à 12 nœuds formant un triangle 3–4–5 : c’est déjà le théorème de Pythagore !',
    'La racine carrée √A répond à la question inverse du carré : « quel nombre positif, multiplié par lui-même, donne A ? » Connaître les carrés parfaits jusqu’à 15² te donne un super-pouvoir en calcul mental.',
    'Tu cherches le plus grand côté (l’hypoténuse) : on ADDITIONNE les carrés des deux côtés de l’angle droit, puis on prend la racine carrée.',
    'Tu cherches un côté de l’angle droit : comme il est plus petit que l’hypoténuse, on passe par une SOUSTRACTION (hypoténuse² − autre côté²).',
    'Maintenant on renverse le problème : on connaît les 3 longueurs d’un mur ou d’une étagère et on veut savoir s’il est vraiment d’équerre ! C’est le rôle de la réciproque (si égal) ou de la contraposée (si différent).',
  ],
  m_prop: [
    'Double de tomates → double de prix ? C’est proportionnel. Double d’âge → double de taille ? Non ! Reconnaître une vraie proportionnalité (par le tableau ou la droite passant par l’origine) est le premier réflexe.',
    'Les soldes (−30 %), la TVA (+20 %), les augmentations successives : passer par le coefficient multiplicateur (× 0,70 ou × 1,20) transforme chaque problème en une seule multiplication.',
    'Attention au piège commercial le plus célèbre : une baisse de 20 % suivie d’une hausse de 20 % NE ramène JAMAIS au prix initial !',
  ],
  m4_grandeurs: [
    'Quand on dit qu’un TGV roule à 300 km/h ou qu’un robinet débite 12 L/min, on relie deux grandeurs différentes par un quotient : c’est le monde des grandeurs composées.',
    'Piège absolu des horaires : 1 h 30 ne vaut PAS 1,30 h ! Nos montres comptent par paquets de 60 (base sexagésimale), pas de 100.',
    'Un plan d’architecte (1/50) ou une carte routière (1/25 000) réduit toutes les longueurs dans le même rapport — à condition de travailler dans la MÊME unité !',
  ],
  m_stat: [
    'Comment résumer les 30 notes d’une classe ou les températures d’un mois en 3 chiffres clés ? La moyenne donne le centre global, la médiane coupe le groupe en deux moitiés égales, et l’étendue mesure l’écart entre les extrêmes.',
    'Si un seul élève a 20/20 ou si un salaire vaut 12 000 €, la moyenne s’envole alors que la médiane reste stable : savoir choisir le bon indicateur, c’est déjà de l’esprit critique.',
  ],
  m_proba: [
    'On ne peut pas prédire le prochain lancer de dé, mais on peut mesurer exactement ses chances sur une échelle de 0 (impossible) à 1 (certain) : c’est la probabilité.',
    'Astuce redoutable au contrôle : pour calculer la probabilité d’« au moins un… » ou « ne pas obtenir… », il est presque toujours plus rapide de calculer le contraire et de faire 1 − P(A) !',
    'Sur 10 lancers, une pièce peut faire 7 fois Pile par pur hasard ; mais sur 10 000 lancers, la fréquence se stabilise autour de 0,5 : c’est le lien entre expérience et théorie.',
  ],
  m_geo: [
    'Comment mesurer la hauteur d’un arbre ou d’une pyramide sans jamais y grimper ? En comparant son ombre à celle d’un simple bâton planté au sol : les rayons du soleil sont parallèles, c’est le théorème de Thalès !',
    'La seule règle d’or pour ne jamais se tromper dans Thalès : toujours partir du sommet commun et écrire « petit côté ÷ GRAND côté entier » (AM / AB, jamais AM / MB !).',
    'Si tu doubles les dimensions d’une boîte (k = 2), il ne faut pas 2 fois plus de carton ni 2 fois plus d’eau pour la remplir : les aires sont multipliées par 4 (k²) et les volumes par 8 (k³) !',
  ],
  m4_espace: [
    'D’un pavé droit de même base et même hauteur, on peut exactement remplir 3 pyramides (ou 3 cônes dans un cylindre) : voilà d’où vient le célèbre facteur « ÷ 3 » !',
    'Pour fabriquer un cône en carton à partir d’une feuille plate (son patron), il faut que l’arc du secteur circulaire épouse exactement le tour du disque de base : c’est un simple tableau de proportionnalité !',
    'Pour situer un drone dans une salle (x, y, z) ou un bateau sur Terre (latitude, longitude), deux coordonnées ne suffisent plus : on passe au repérage en 3D.',
  ],
  m4_cosinus: [
    'Avec Pythagore, on a besoin de 2 longueurs pour trouver la 3ᵉ. Et si l’on ne connaît qu’UN côté et UN angle aigu d’un triangle rectangle ? Le cosinus crée le pont manquant entre angles et longueurs !',
    'Avant tout calcul, repère toujours les 2 bons côtés : l’hypoténuse (en face de l’angle droit) et le côté adjacent (qui touche l’angle aigu étudié).',
  ],
  m4_quadri: [
    'Carré, rectangle, losange : ce ne sont pas des figures isolées, ce sont tous des « enfants » du parallélogramme qui ajoutent une propriété supplémentaire (angle droit, côtés égaux, ou les deux !).',
  ],
  m4_transfo: [
    'Faire glisser une figure sans la tourner ni la déformer (comme une télécabine sur un câble), c’est une translation. Et comparer deux triangles par leurs angles et rapports de côtés permet de prouver qu’ils sont égaux ou semblables.',
  ],
  m4_algo: [
    'En Maths comme en Techno, un programme Scratch exécute chaque bloc dans l’ordre strict : table de trace pour les variables, et règle des 360° ÷ N pour refermer un polygone régulier.',
  ],

  // --- PHYSIQUE-CHIMIE ---
  p_int: [
    'Imagine le courant électrique comme un débit d’eau dans un tuyau : l’intensité I (en ampères A) mesure combien d’électricité passe chaque seconde en un point du circuit.',
    'Dans une seule boucle (circuit en série), l’eau n’a qu’un seul chemin : l’intensité est la même partout. Dès qu’il y a un embranchement (dérivation), le débit se partage (loi des nœuds) !',
  ],
  p_tens: [
    'Si l’intensité est le débit d’eau, la tension U (en volts V) est la « hauteur de chute » qui pousse le courant entre deux points : c’est pour cela qu’un voltmètre se branche toujours en dérivation entre deux bornes.',
    'Comment un même chargeur sait-il quel courant envoyer dans un composant ? Grâce à la loi d’Ohm U = R × I : plus la résistance R freine le courant, plus I diminue pour une même tension !',
  ],
  p_mat: [
    'Quand une bougie brûle ou que du fer rouille, la matière ne disparaît pas par magie : les mêmes atomes (briques Lego invisibles) se réassemblent simplement en nouvelles molécules !',
    'Équilibrer une équation chimique, c’est vérifier la loi de Lavoisier : autant d’atomes de chaque sorte dans les réactifs (avant) que dans les produits (après).',
  ],
  p_sig: [
    'Lors d’un orage, tu vois l’éclair instantanément mais tu entends le tonnerre plusieurs secondes après : la lumière file à 300 000 km/s alors que le son se déplace dans l’air à environ 340 m/s !',
    'Un sonar de sous-marin ou le radar de recul d’une voiture mesurent une distance en chronométrant l’aller-retour d’un signal sonore (attention à diviser par 2 pour l’aller simple !).',
  ],
  p4_mvt: [
    'Es-tu immobile quand tu es assis dans un TGV à 300 km/h ? Oui par rapport au wagon, mais à 300 km/h par rapport aux vaches dans le pré ! Tout mouvement dépend d’abord du référentiel choisi.',
    'Pour modifier la vitesse ou la trajectoire d’un objet, il faut une interaction modélisée par une force : un point d’application, une direction, un sens et une valeur en newtons (N).',
  ],

  // --- SVT ---
  s_geo: [
    'Pourquoi les séismes et les volcans se concentrent-ils presque tous sur les mêmes lignes autour du globe ? Parce que la surface de la Terre est découpée en grandes plaques lithosphériques qui bougent de quelques centimètres par an !',
    'Deux volcans ne se ressemblent pas : un magma fluide coule en rivières de lave (volcan effusif), tandis qu’un magma visqueux piège les gaz jusqu’à l’explosion (volcan explosif).',
  ],
  s_rep: [
    'À la puberté, le cerveau envoie des messagers chimiques dans le sang — les hormones — qui déclenchent la mise en fonctionnement des appareils reproducteurs et rendent possible la transmission de la vie.',
  ],
  s_nerf: [
    'Quand un ballon arrive vers toi, tes yeux captent l’image, des messages nerveux électriques filent au cerveau en quelques millisecondes, puis un ordre redescend jusqu’à tes muscles : c’est la commande nerveuse du mouvement.',
  ],
  s_imm: [
    'Notre corps croise des milliards de bactéries et de virus chaque jour, pourtant nous ne sommes pas malades en permanence : peau, muqueuses, phagocytes et anticorps forment une défense en plusieurs lignes.',
  ],
  s4_risques: [
    'Une tempête en plein océan désert n’est pas un risque majeur ; la même tempête sur une côte très peuplée en devient un ! En SVT, Risque = Aléa × Enjeux.',
  ],

  // --- FRANÇAIS ---
  f_gram: [
    'Ne confonds jamais la « carte d’identité » d’un mot (sa classe grammaticale, qui ne change pas : nom, verbe, adjectif…) et son « métier » dans la phrase (sa fonction : sujet, COD, attribut, qui dépend de sa place).',
  ],
  f4_phrase: [
    'Dès qu’une phrase contient plusieurs verbes conjugués, elle assemble plusieurs propositions : comme des wagons reliés par une virgule (juxtaposition), un petit mot-lien (coordination) ou une subordination (une principale et une dépendante).',
  ],
  f_conj: [
    'Dans un récit au passé, l’imparfait peint le décor et les habitudes (arrière-plan), tandis que le passé simple fait éclater les actions soudaines qui font avancer l’histoire (premier plan) !',
  ],
  f_paragraphe_argumente_202611: [
    'Convaincre dans un paragraphe argumenté ne consiste pas à aligner son opinion : on construit un bloc solide en 3 étages — Idée directrice → Argument expliqué → Exemple précis tiré du texte ou de la culture.',
  ],
};

for (const subjectId of ['maths', 'phys', 'svt', 'fr']) {
  const data = loadSubject(subjectId);
  for (const ch of data.chapters) {
    const intros = STEP_INTUITIONS[ch.id];
    if (!intros) continue;
    const contentSteps = (ch.lesson || []).filter((b) => b.html && b.html.trim().length > 0);
    intros.forEach((introText, idx) => {
      if (contentSteps[idx]) {
        prependIntuitionAndTransition(contentSteps[idx], introText, null);
      }
    });
  }
  saveSubject(subjectId, data);
}

console.log('Polish Storytelling Tech + STEM complete.');
