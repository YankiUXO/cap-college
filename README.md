# Cap 4e (`cap-college`)

Compagnon de révision **100 % hors-ligne, local-first, privé et sans pub** pour la classe de **4e** (8 matières : Mathématiques, Français, Physique-Chimie, SVT, Histoire-Géo & EMC, Anglais LV1, Espagnol LV2, Technologie — architecture prête pour ajouter la 3e).

## Principes pédagogiques

- **Zéro appréhension à l'entrée** : accueil 1-tap (« Lancer ma séance · ~12 min »), zéro questionnaire quotidien, interrupteur « Avec cahier / Sans cahier », et 2 raccourcis directs (« J'ai un contrôle bientôt », « Je bloque sur un devoir »).
- **Cartes d'action courtes (45–90 s)** : cycle adaptatif *Mise en situation → Méthode & exemple → À toi de compléter (fading) → Autonomie ou Compagnon Cahier (grille en 3 points)* avec raccourci discret *« Je maîtrise déjà → tester direct »*.
- **3 moteurs invisibles** : répétition espacée **FSRS** étendue aux méthodes (plafonnée au quotidien), **calibrage de confiance** (*Sûr / Hésitant / Au hasard* avant correction, détectant les illusions *« Sûr mais faux »*), et **micro-entrelacement** de 2 à 3 matières.
- **Dissociation Élève / Parent** : zéro `/20` dans les parcours quotidiens de l'élève (`/20` réservé au mode volontaire *Contrôle blanc* sur les 33 DST/IE) ; **Espace Parents 30 secondes** (code PIN 4 chiffres optionnel, estimation `/20` Parent uniquement, alertes illusions, export fiche HTML imprimable 1 clic).
- **Multi-appareils sans serveur** : export/import JSON + code de transfert compact `CAP4E1:...` + QR Code SVG généré localement (zéro API externe) avec fusion intelligente.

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
