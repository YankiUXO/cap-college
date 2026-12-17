# Cap 4e (`cap-college`)

Compagnon de révision **100 % hors-ligne, local-first, privé et sans pub** pour la classe de **4e** (8 matières : Mathématiques, Français, Physique-Chimie, SVT, Histoire-Géo & EMC, Anglais LV1, Espagnol LV2, Technologie — architecture prête pour ajouter la 3e).

## Principes pédagogiques

- **Zéro appréhension à l'entrée & séances structurées (~25 min)** : accueil 1-tap (« Lancer ma séance (~25 min) », durée ajustable **15 / 25 / 35 min**), découpage en **3 Actes** (*Acte 1 · Échauffement* → *Acte 2 · Cœur & Fiches de révision* → *Acte 3 · Transfert & Défi* avec squelettes de rédaction guidés), bascule **Rythme standard / Rythme rapide & Défi**, interrupteur « Avec cahier / Sans cahier », bouton **Mode Défi transversal**, et 4 raccourcis directs (« J'ai un contrôle bientôt », « Je bloque sur un devoir », « Ateliers Langues », « Contrôle blanc »).
- **Cours exploratoire à 2 vues + Suivi de classe** : chaque chapitre s'ouvre directement sur **`📖 Comprendre le cours`** (parcours progressif numéroté intégrant schémas SVG, **27 laboratoires interactifs** dont 11 nouveaux en Maths/Physique/Français/Scratch, puces de glossaire intégrées, méthodes & exemples contextuels et micro-checkpoints « *Vérifie que tu as compris* ») couplé à **`⚡ Fiche de révision`** (synthèse visuelle imprimable/PDF, règles & pièges, frise, flashcards et glossaire filtrable). Statut de classe 3 états (*En cours / Fait / À venir*) pilotable par l'élève et les parents.
- **Calculatrice collège automatique (`Maths`, `Physique-Chimie`, `Technologie`)** : calcul mental exigeant préservé (badge *Calcul mental · Sans calculatrice* sur les relatifs, fractions simples, carrés parfaits, puissances de 10 et équations simples) et apparition automatique d'une **calculatrice scientifique intégrée sans `eval`** (`√`, `x²`, `π`, `cos`/`arccos` en DEG, `10^x`, historique) en séance et en Contrôle Blanc dès qu'un calcul complexe l'exige.
- **Cartes d'action courtes (45–90 s)** : cycle adaptatif *Mise en situation → Fiche de révision / Méthode & exemple → À toi de compléter (fading) → Autonomie ou Compagnon Cahier (grille en 3 points)* avec raccourci discret *« Je maîtrise déjà → tester direct »*, tiroir *« ⚡ Voir la fiche de révision »* après une erreur, navigation clavier `Entrée`, et **indices progressifs à 2 niveaux** sur les questions avancées (tiers 3–4 & Mode Défi).
- **Parcours « Bon élève / Défi »** : en *Rythme rapide / Défi* (persistant et synchronisé), les notions nouvelles démarrent directement en test de positionnement autonome avec retour guidé automatique en cas d'erreur, montée accélérée vers les tiers 3–4, et **Mode Défi transversal** multi-matières.
- **Contrôles Blancs 2.0 (98 sujets officiels de 4e, 100 % des 59 chapitres de 4e couverts, 0 sujet < 10 questions, tous notés sur 20 pts)** :
  - **Répartition des 98 sujets** : Mathématiques (**26**), Histoire-Géographie & EMC (**14**), Physique-Chimie (**12**), Français (**12**), SVT (**10**), Anglais LV1 (**10**, avec compréhension orale `en-GB`), Espagnol LV2 (**8**, avec audio `es-ES`), Technologie (**6**).
  - **Expérience d'examen complète** : bandeau sticky (chrono, compteur `X / N répondues`, navigation rapide Q1..QN), calculatrice collège automatique question par question, sauvegarde automatique du brouillon, modale de confirmation intégrée, filtres par statut (*À faire / Déjà faits*) et format (*Court 15–20 min / Bilan 40–55 min*), passerelle directe depuis chaque fiche chapitre d'Explorer, **contrôle blanc généré à la volée** par chapitre, et **boucle de remédiation post-DST** qui injecte automatiquement les erreurs dans FSRS et lance une mini-séance ciblée.
- **3 moteurs invisibles & effort unifié** : répétition espacée **FSRS** étendue aux méthodes (plafonnée au quotidien), **calibrage de confiance** (*Sûr / Hésitant / Au hasard* avant correction, détectant les illusions *« Sûr mais faux »*), **micro-entrelacement** de 2 à 3 matières, et **effort unifié** (séances quotidiennes, Contrôles Blancs et Ateliers Langues alimentent ensemble la régularité, `Mes progrès` sans `/20` et l'Espace Parents).
- **Dissociation Élève / Parent** : zéro `/20` dans les parcours quotidiens de l'élève (`Ma séance`, `Explorer`, `Mes progrès`) ; `/20` réservé au mode volontaire *Contrôle blanc* et à l'**Espace Parents 30 secondes** (code PIN 4 chiffres optionnel, ventilation détaillée sur les **8 matières**, pilotage du statut de classe par chapitre, suivi Contrôles Blancs & Ateliers Langues, alertes illusions, export fiche HTML imprimable 1 clic).
- **Multi-appareils sans serveur** : export/import JSON + code de transfert compact `CAP4E1:...` + QR Code SVG généré localement (zéro API externe) avec fusion intelligente incluant les résultats de Contrôles Blancs, les Ateliers Langues, le statut des chapitres et les préférences de séance.

## Commandes

```bash
# Installer les dépendances
npm install

# Développement local (HMR)
npm run dev

# Vérification TypeScript + tests unitaires (Vitest)
npm run typecheck
npm run test:unit

# Build PWA statique de production (sortie dans dist/)
npm run build

# Lancer la PWA compilée sur PC ou sur le Wi-Fi familial
npm run start:local
# (optionnel : PORT=4173 HOST=0.0.0.0 npm run start:local)

# Tests E2E Playwright (Desktop + Mobile + Hors-ligne)
npm run test:e2e
```

## Déploiement statique gratuit (GitHub Pages / Cloudflare Pages)

Le build est configuré avec `base: './'` et routage par hash (`#/...`) : il suffit de publier le dossier `dist/` sur GitHub Pages, Cloudflare Pages ou Netlify (aucune configuration serveur ni réécriture d'URL nécessaire). Une fois ouvert une première fois en HTTPS, le Service Worker met tout en cache et l'application s'installe comme une vraie app sur PC, iPad/Android et smartphone.
