# Plan du lot 381 : une vraie carte des activités dans le Profil

## Contexte
1. La tuile du lot 380 (dessin SVG, lien vers `/carte`) devient une image de vraie carte : 3 sorties, sur la zone où les traces se recoupent le plus.
2. Téléphone : tout en bas, à la place du dessin. Ordinateur : debout contre le bord gauche ; quand la fenêtre rétrécit, la carte maigrit d'abord, puis passe en bas.
3. Aucun fichier commun avec le 317, hors relevés. Le bouton vers la planification est exclu (point 5).

Mesures faites sur une copie jetable de HEAD, supprimée depuis, avec des sessions inventées et la feuille de style ci-dessous injectée. J'ai aussi chronométré le calcul d'essai sur les 75 vraies sorties.

## Choix et raisons

### 1. Calcul
**Où et à partir de quoi**
- Fichier pur `src/library/profileMap.ts`, à partir des traces réduites d'`outingTrackStore` (`OutingTrack`), projetées par `worldLine` (`library/outingHit.ts`).
- Exécuté dans le worker, file « fond » : nouveau calcul `profileMap` dans `trackWorkerProtocol.ts`, texte GPX vide comme `release`.

**Coût mesuré sur ce PC** (traces brutes, plus lourdes que les réduites ; pose des cellules + recherche de la zone)

| Sorties | Temps |
|---|---|
| 75 | 0,13 s |
| 300 | 0,39 s |
| 600 | 0,61 s |

Le téléphone n'est pas mesuré.

**Zone**
- Cellules de 25 m, à la latitude médiane des départs. Une sortie compte une fois par cellule et pèse 1 / (nombre de sorties de son sport).
- **Sport, et non famille** (corrigé le 31/12) : le fractionné et les tests comptent avec le sport pratiqué, course ou vélo (`sportTreatment`), pour la zone comme pour le choix. Par famille, la course à pied comptait deux fois et prenait la place du vélo ; la maquette les rangeait déjà ensemble.
- On garde les cellules vues par 2 sorties au moins ; s'il n'y en a aucune, toutes.
- Remplacer la recherche naïve de mk4 par des blocs d'un dixième de zone et une fenêtre glissante. Égalité départagée par un ordre fixe.
- Remplir tout segment jusqu'à `maxSegmentM` (10 000 m, plus que la diagonale d'une zone ; 2 000 au départ, démenti par le banc : une trace réduite ne garde que les deux bouts d'un long bord droit, qui passait alors pour un trou et sortait la sortie du compte). Ne pas reprendre le plafond de 20 pas de mk4 : il laisse des trous sur les longs bords des traces réduites.

**Deux cadres calculés ensemble**
- `debout` : 3 400 × 7 370 m. `couchee` : 3 700 × 1 850 m.
- Règle d'affichage : la hauteur du cadre montre toujours la hauteur de la zone, la largeur ne fait que rogner. On retrouve la maquette (environ 4 300 m à 1440 px, 4 480 m à 2560 px).

**Choix des 3 traces**
- Reprendre `ranks` de mk5 : d'abord une par sport (au sens ci-dessus), les plus présents dans la zone en premier.
- Avec moins de 3 sports, varier les activités, puis prendre celle qui couvre le plus de neuf en restant lisible.
- Couleur : `FAMILY_SHADES[famille][0]`, comme sur `/carte` ; un fractionné dessiné garde celle de sa famille.

**Cas limites**

| Cas | Résultat |
|---|---|
| 1 ou 2 sorties avec trace | 1 ou 2 traces dessinées |
| Un seul sport | 3 sorties de ce sport |
| Aucune trace | Pas de carte, la page d'aujourd'hui |
| Familles et activités cachées | Écartées par `outingsOf` et `isShown` |
| Sortie choisie supprimée, cachée ou au GPX changé | Sa trace disparaît tout de suite, nouveau calcul au prochain moment calme |
| Sortie ajoutée | Rien avant l'échéance |

Échéance : 30 jours, ou 1 jour tant qu'il y a moins de 3 traces. Tous ces nombres vont dans `PROFILE_MAP_DEFAULTS`, passé en paramètre.

### 2. Ce qui est gardé
- **Clé `tracker.carteProfil`** (`STORAGE_KEYS.carteProfil`, via `jsonStore`) : version, dossier, `nextAtMs`, et par cadre la zone et les 3 traces (fichier, empreinte, famille, points rognés et allégés à 10 m). Quelques Ko, lus sans attente, donc pas de saut à l'ouverture. À classer « donnee » dans `resetPlan.ts` ; elle ne voyage pas (`TRAVELLING_KEYS`).
- **L'image** : dans `previewImageStore`, sous une clé propre à chaque cadre.
- Rien dans la fiche ni dans le dossier mémoire (§8).
- **Quand calculer** : composant sans rendu monté dans `App.tsx`. Il part 20 s après la bibliothèque prête, fiches calculées, hors enregistrement, page visible, si `nextAtMs` est passé. Il lit une fois les GPX manquants, par une seconde file `createOutingTrackQueue` sur le même magasin, vidée ensuite.
- **Avant le premier calcul** : la page exacte d'aujourd'hui, dessin en bas. La carte apparaît à l'ouverture suivante du Profil, jamais sous les yeux.

### 3. Rendu : image composée, pas Leaflet
- **Pourquoi** : Leaflet est dans un morceau chargé à la demande (`App.tsx`), alors que le Profil est la page d'ouverture. Une image laisse aussi défiler au doigt.
- **Comment** : étendre `drawTrackPreview` et `useTrackPreviewImage` (cadrage fourni par l'appelant, liseré blanc, fond pâli, traits de 2,4 px). Les vignettes ne changent pas.
- **Fond pâli** : `ctx.filter = 'saturate(.8) contrast(.7) brightness(1.17)'` sur les tuiles seulement ; ignoré s'il n'est pas géré.
- **Taille d'image** :
  - debout : hauteur arrondie à la centaine au-dessus, largeur fixe = 0,9 × hauteur ;
  - couchée : hauteur du cadre, largeur arrondie à 200 px au-dessus.
- **Affichage** : `object-fit: cover` centré. En debout, changer la largeur ne fait que rogner, sans déformer, redessiner ni recalculer. Un nouveau palier de hauteur redessine depuis la zone gardée.
- **Hors ligne** : traces sur fond gris, non gardées ; nouvel essai au retour du réseau (`onNetworkBack`).
- **Tuiles** : zoom 14, une trentaine au plus pour la carte debout, par `loadMapTile`, donc gardées et sans téléchargement d'avance.
- **Thème sombre** : carte claire (§11). **Économe** : bouton bas actuel, jamais de carte debout.
- **Mention** « © OpenStreetMap » en HTML, comme sur les vignettes, sans lien.

### 4. Disposition ordinateur
**Règle de largeur**

`--profile-map-w: clamp(300px, 100vw - 1060px, min(26.4vw, 600px))`

| Fenêtre | Carte | Chaque colonne à droite |
|---|---|---|
| 1360 | 300 | 490 |
| 1366 | 306 | 490 |
| 1400 | 340 | 490 |
| 1440 | 380 (maquette) | 490 |
| 1920 | 507 | 667 |
| 2200 (3 colonnes) | 581 | 506 |
| 2560 (3 colonnes) | 600 (maquette) | 620 |

**Pourquoi ces nombres**
- Le cadre le plus exigeant est « Par activité » déplié : les noms (« Course », « Route ») sont entiers à 480 px de colonne et coupés à 470. Les mots des périodes tiennent encore à 380.
- 490 est la largeur de la maquette choisie et laisse 481 px avec une barre de défilement.
- Largeur minimale de 300 px : l'étiquette et la mention tiennent côte à côte, et la carte montre encore les 3 400 m de la zone.

**Seuil** : `(min-width: 1360px) and (min-height: 600px) and (pointer: fine)`. Entre 1440 et 1360 la carte maigrit ; dessous, elle passe en bas. Un écran 1366 × 768 garde la carte debout ; un écran Full HD agrandi à 150 % (1280 px) l'a en bas.

**Technique, essayée de 1340 à 3440 px**
- Ne pas toucher à la grille : `.ui-page.profile--map` reçoit `padding-left: calc(var(--profile-map-w) + 40px)` et `.welcome-banner` la marge gauche négative égale.
- La tuile est en `position: absolute; grid-row: 2 / auto; left: 20px; top: 0`.
- Sa hauteur : `calc(100dvh - var(--topbar-h) - var(--banner-h) - 44px)`. Déplacer `--banner-h` de `.welcome-banner` vers `.profile`.
- Garder `100vw` : avec des `%`, le bandeau se décale (essayé).
- Avantage : toutes les règles actuelles de placement restent valables (carte seule, niveau déplié, choix de la photo, charge absente).

**Hauteurs**
- La carte garde la hauteur de l'écran quand un détail se déplie ; la page s'allonge à droite.
- À 768 px de haut, la page fait 787 px : léger défilement.
- Graphes : `standingPlotHeight(viewportH, colonnes)` à côté de `referenceRowHeights` dans `core/rootPath.ts`. Avec T = hauteur de la carte : 2 colonnes, T − 480 ; 3 colonnes, (T − 86) / 2 − 128 ; pas de 10, bornes 80 et 440. À 1440 × 900 : 170 px, la page tient dans l'écran.

**Racine** : `ROOT_CARDS` et ses règles inchangés. Elle passe dans la gouttière entre la carte et les cadres, et reçoit le nouveau `plotH`.

**Carte en bas** : 150 px de haut sur téléphone, 200 px ailleurs.

### 5. Bouton vers la planification : NON dans ce lot
- **Lecture la plus probable** : on touche la carte, la « Carte des activités » s'ouvre comme aujourd'hui, et elle porte en plus un bouton « Planifier ici » qui ouvre Planifier sur la zone affichée.
- **Pourquoi pas maintenant** : Planifier ne lit que `?itineraire=`, repart de sa dernière vue, puis se recentre sur la position. Il faut donc toucher `PlanningPage.tsx`, en cours de découpe.
- **Suite** : petit lot juste après le 317 : `planningViewPath(lat, lon, zoom)` dans `core/parentPage.ts`, un bouton dans `OutingsMapPage`, la lecture du paramètre avec le recentrage coupé.

### 6. Code du lot 380
- **Restent** : `carte-activites.svg` (avant le premier calcul ou sans trace), l'étiquette, l'aspect économe.
- **Partent** : la règle `aspect-ratio: 9.2` et `SCREEN_BREAKPOINTS.profileMapTall`.

## Fichiers
**À créer**
- `src/library/profileMap.ts` et son test : zone, choix, validité, taille d'image, document gardé.
- `src/hooks/useProfileMapJob.ts` : échéance, lecture, calcul, écriture.
- `src/components/ProfileMapKeeper.tsx` : composant sans rendu qui porte ce hook.
- `outils/banc/carte-profil.mjs`.

**À modifier**
- Calcul : `library/trackWorkerProtocol.ts`, `trackWorkerClient.ts` (file « fond »).
- Rangement : `core/storageKeys.ts`, `library/resetPlan.ts`, `library/previewImages.ts` et `previewImageStore.ts` (clé exclue des deux ménages).
- Dessin : `components/drawTrackPreview.ts`, `useTrackPreviewImage.ts`, `OutingsMapTile.tsx` et `.css`.
- Page : `pages/ProfilePage.tsx` et `.css`, `components/WelcomeBanner.css`, `core/rootPath.ts`, `hooks/useNarrowScreen.ts` (`profileMapStanding`), `App.tsx`.
- Banc : `lib/cdp.mjs`, `carte-sorties.mjs`, `largeur.mjs`, `scripts.mjs`, `SCRIPTS.md`.

**À réutiliser** : `outingsOf`, `isTraced`, `outingFingerprint`, `previewKey`, `createOutingTrackQueue`, `runInWorker`, `viewTiles`, `strokeColoredTrack`, `useAppliedTheme`, `useViewportHeight`.

## Étapes
1. **Calcul pur et tests**, puis tâche du worker. Vérifier par `vitest`.
2. **Rangement** : clé, classement de la remise à zéro, clé d'image à l'abri des ménages. Vérifier par les tests existants et un test par ménage.
3. **Tâche de fond**, montée dans `App.tsx`. Vérifier : rien ne part avant 20 s, ni pendant un enregistrement.
4. **Dessin** et tuile couchée. Vérifier que l'image des vignettes ne change pas.
5. **Carte debout** : CSS, classe `profile--map`, hauteur des graphes.
6. **Banc, captures, relecture obligatoire** (calcul, rangement), `npm run verif`, puis documentation (DECISIONS §9 et la ligne « Tuile » du §11, INVENTAIRE, HISTORIQUE).

**Règles de `CLAUDE.md`** : 2 et 3 (seuils en paramètres), 10 (segments longs), 12 (`platform/` seulement), 13 (sens des imports). Le worker n'importe ni React ni `platform/`.

## Risques
- `library/previewImageStore.ts:209` et `:215` : sans exclusion, le ménage efface l'image de la carte.
- `hooks/outingTrackQueue.ts` : ne pas partager l'instance de `/carte`, dont `stop` et `want` se croiseraient avec les nôtres.
- `outils/banc/carte-sorties.mjs:527` et `:547` : contrôles « aucun GPX lu » et hauteurs 132, 150 et 9,2 à mettre à jour.
- Scènes du banc qui durent plus de 20 s : `lib/cdp.mjs` doit poser d'avance un document vide à `nextAtMs` lointain, sauf pour la nouvelle scène.
- `components/ProfileRoot.tsx:281` : la racine règle la hauteur minimale de la page ; vérifier qu'elle ne dépasse pas l'écran avec les graphes agrandis.
- Vraies traces et captures réelles : jamais dans le dépôt.

## Vérification
**Tests synthétiques**
- 0, 1, 2 et 3 sorties ; une, trois et quatre familles ; famille cachée.
- Une famille très nombreuse n'écrase pas les autres ; aucun recoupement ; deux lieux éloignés.
- Même résultat à 1 Hz et 5 Hz, et quel que soit l'ordre des sorties.
- Sortie supprimée, échéances de 1 et 30 jours, document abîmé, 600 sorties.

**Banc**
- `carte-profil.mjs` : document posé d'avance et tuiles simulées. Contrôle l'ouverture sans calcul ni GPX lu, le clic vers `/carte`, la mention, le hors ligne, une sortie supprimée.
- `largeur --neutre` identique sans carte calculée ; `profil`, `racine`, `racine-periodes`, `niveau`, `carte-sorties`.

**Captures**
- Autour du seuil : 1343, 1359, 1360, 1366 × 768, 1377, 1400, 1440 × 900. Mêmes largeurs avec « Par activité » déplié et 17 px de barre de défilement.
- Au-delà : 1536 × 864, 1920 × 1080, 2199, 2200, 2560 × 1440, 3440 × 1440, et 1440 × 599.
- Téléphone : 320, 360, 390, et tourné 834 × 375.
- États : clair, sombre, économe, niveau déplié, choix de la photo, périodes « Semaine » et « 30 jours », sans charge.
- Fenêtre redimensionnée de 1440 à 1340 sans rechargement : aucune image redessinée avant le passage en bas.

**À essayer par l'utilisateur** : son coin et ses sports se reconnaissent-ils d'un coup d'œil, sur le PC et sur le téléphone ?

## Question pour l'utilisateur
Aucune ne bloque. À lui dire simplement : le bouton « Planifier ici » viendra dans un petit lot juste après, sur la page de la carte. S'il le voulait sur la tuile elle-même, qu'il le dise à ce moment-là.

## Vu en passant
- `docs/BACKLOG.md:46` · la ligne du 381 dit encore la maquette en préparation et l'emplacement à trancher · contredit la fiche et DECISIONS §9 · confirmé.
- `src/components/useTrackPreviewImage.ts` · rien n'y écoute le retour du réseau · une vignette dessinée hors ligne garde son fond incomplet tant que la ligne reste affichée · confirmé à la lecture, pas essayé.
