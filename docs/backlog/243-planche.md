# Lot 243 : planche de l'apparence (brief du 29/11)

Ligne du lot dans `docs/BACKLOG.md` : le fond d'écran de Gtracker sur les pages de voile et de surf, refait dans le gris bleuté de Tracker, et des tours de cadre aux couleurs du sport ; une planche d'abord, le code après le choix de l'utilisateur. Constats D1 (fond) et D3 (cadres) de l'audit du 26/11 : `~/.claude/plans/audit-gtracker-2611/da.md`, à lire en entier pour D1 et D3 (marche à suivre, pièges, formes déjà refusées).

## Ce que la planche montre

- **Le fond** (D1), posé comme dans la marche à suivre de `da.md` : les quatre images WebP du champ de traînées refaites par `outils/champ/rendre.mjs` de Gtracker sur les fonds de Tracker (`#eaeff3` clair, `#12161b` sombre, à relire dans `src/theme/tokens.css`), une couche fixe sur `/voile`, `/voile/analyse`, `/surf`, `/surf/analyse` seulement (composant du genre `PageField`), le motif tuilé (`PageBackdrop`) retiré de ces deux bibliothèques, un voile de lisibilité (`--field-veil`) sur les en-têtes, la ligne des totaux et la barre d'onglets ; cartes et panneaux opaques comme aujourd'hui ; caché en Économe ; image portrait sur téléphone droit.
- **Les cadres** (D3), quatre colonnes :
  - « aujourd'hui » : trait gris actuel ;
  - A, liseré : trait de 2 px à la couleur du sport (mêlé à l'encre si besoin pour rester lisible) ;
  - B, coup de pinceau de Gtracker : un seul trait qui fait presque le tour, ouvert à un angle qui tourne d'un cadre au suivant, 6 px sur les panneaux d'analyse, 3 px sur les lignes de bibliothèque, angles francs (le pinceau n'est pas fait pour un cadre arrondi) ;
  - C, teinte légère : fond de carte légèrement teinté de la couleur du sport (`--voile-soft`, `--surf-soft`…), trait gris gardé.
  Couleur (réponse par défaut à Q3 de `da.md`) : celle de l'activité de la session sur une analyse, celle de la famille ailleurs. Le gris du surf donnera un tour peu coloré : le montrer tel quel. La carte, la barre d'onglets et l'en-tête gardent leur cadre.
- **Ne pas reproposer** les formes de pinceau déjà refusées dans Gtracker (liste dans `da.md`, D3).

## Écrans capturés

JPEG de 390 px de large (téléphone droit, 390 × 844), sur des sessions synthétiques (aucune vraie trace) :
- bibliothèque de voile, analyse de voile (onglet « général » avec plusieurs panneaux visibles), analyse de surf : les quatre variantes, de jour ;
- analyse de voile : les quatre variantes, de nuit ;
- analyse de voile sur ordinateur (1440 × 900) : les quatre variantes, de jour.
Noms : `<ecran>-<variante>-<theme>.jpg` (variantes `aujourdhui`, `lisere`, `pinceau`, `teinte`).

## Contraintes

- Prototype seulement, dans une copie de travail jetable : variantes derrière un attribut (`document.documentElement.dataset.cadre`), choisi pour les captures par un paramètre d'adresse ou une clé posée par la sonde. Rien ne part dans le dépôt principal.
- Sonde hors du lanceur du banc : Vite sur le port 4193, Chrome sans fenêtre sur le port 9450, profil neuf, puis les deux arrêtés par leur port à la fin.
- Mesurer le poids ajouté par les quatre WebP.

## Choix de l'utilisateur (29/11, sur la planche https://claude.ai/artifact/FiZbiUoYSJ1vPJ3YWxuUS9)

- **Fond** : oui, le nouveau champ de traînées, sur la **voile seulement** (`/voile`, `/voile/analyse`) ; le surf garde son motif « vague » actuel jusqu'à son propre fond (idée n° 261, plus tard). Le motif tuilé n'est retiré que de la bibliothèque de voile.
- **Cadres** : **A, liseré** à la couleur du sport, sur les bibliothèques et les analyses de **tous les sports** (voile, à pied, vélo, surf, fractionné) : couleur de l'activité dans l'analyse, de la famille dans la bibliothèque. Profil, Réglages, Statistiques, Planifier et Itinéraires gardent le trait gris.
- Pas de pinceau, pas de teinte.

## Plan du code (orchestrateur, 29/11)

1. Fond : reprendre du prototype (copie `.claude/worktrees/planche-243`, branche `planche-243`, commit ee24910) `outils/champ/` (rendre.mjs accordé aux fonds de Tracker, SVG, test) et les quatre WebP de `src/assets/champ/` ; variables `--field-opacity` et `--field-veil` dans `tokens.css` ; `.shell` isolé et la couche fixe (image portrait sur téléphone droit, cachée en Économe) ; un composant de couche posé par la bibliothèque et l'analyse de **voile** seulement ; motif tuilé retiré de la bibliothèque de voile seulement ; voile de lisibilité sur l'en-tête, la ligne des totaux et la barre d'onglets de ces deux pages.
2. Liseré : une variable de couleur de cadre (défaut : le trait gris actuel), posée par chaque bibliothèque (couleur de la famille) et par le cadre commun des analyses (couleur de l'activité de la session), lue par `CARD_STYLE` et ses dérivés (`styles.ts`), `.ui-card` et `.lib-row` ; trait de 2 px ; le liseré gauche de 4 px des lignes de bibliothèque reste. Rien ne change sur les pages sans sport.
3. Banc : pages des sports relevées avant et après (texte identique, le changement est visuel), captures de contrôle à 390 et 1440 px de jour et de nuit ; poids de l'APK mesuré.
