# 251 · Plan (agent Plan, 04/12)

Vérifié dans le code, rien lancé. À faire après 246 (lieux, MemoryStatus).

## Constats

- G7 débordement des Réglages : à faire. `NumberField` (`SettingsPage.tsx:254`) style en ligne flex sans retour ; `.ui-field-row` (`ui.css:1160`) sans `flex-wrap`, libellé à 190 px ; « bpm · test du 24/10 » sort à 320 px. Pas de maquette.
- G8 sélection des Statistiques en fenêtre : à faire (`StatisticsPage.tsx:545-590`). Changement d'écran, §10 à réécrire : maquette.
- G10 / B16 spot préféré : à faire. `StatSession` sans `placeName` ; lieu dans `record.place.name` (`sessionPlace.ts:48`). Place sur la page : maquette.
- G13 dernières sessions sur le Profil : doublon de « Dernière activité » et `/recentes` (lots 285, 285b) : ne pas faire.
- G9 trois favoris : non (§9 tient la bande de quatre chiffres).
- G15 icônes de la barre : déjà fait (`AppShell.tsx:171`).
- G18 : bloc Connexion fait (250-6) ; ordre « Pratiquant en premier » laissé.
- G20 : fait (242-3).
- G17 titres de partie : version légère, Pratiquant seulement (Identité, Corps et cœur, Racine du Profil), style `.settings-part__subtitle` ; ne pas toucher Mémoire (246).
- G19 photo dans Réglages : non.
- G22 étiquettes de l'axe : seulement si `tailles.mjs` montre un chevauchement (Profil « Année », 320 px).
- G24 Itinéraires : `RoutesPage.tsx:107` `<MemoryStatus compact />` ; « Planifier » (l.128) en primaire.

## Fichiers

`SettingsPage.tsx/.css`, `ui/ui.css` (G7, G17) ; `StatisticsPage.tsx/.css`, neuf `pages/StatisticsSelection.tsx` ; `library/stats.ts` (`placeName` dans `statSessionOf` l.113, `normalizeStatsChoice`, `statsChoiceChange`) ; `library/profile.ts` (`favoriteSpot`) ; `ProfilePage.tsx/.css` ; `RoutesPage.tsx`.

## Pièces de Gtracker (`D:\gong tracker\Gtracker`)

`library/profile.ts:60-89` (`favoriteSpot`) et test ; `library/stats.ts:270-297` ; `pages/StatisticsSelection.tsx` (brouillon, Valider, Annuler) ; comportement de `ui/ChoiceButtons.tsx` (retour à la ligne, flèches) sans l'apparence GONG ; `NumberField.css:5`, `SettingsPage.css:192-196` (lot 516).

Tracker : `Dialog` (retour Android par `pushBackLayer`), fonctions de matériel de `stats.ts` (`gearFilterItems`, `gearFilterRows`, `withGearPick`, `gearParamOf`, `readGearParam`), `STATS_PERIODS`, `useVisibility`, style `.ui-tabs`/`.ui-tab` pour les gros boutons.

## Étapes

1. G7 et G24, `tailles.mjs` avant/après.
2. Spot préféré : `placeName`, `favoriteSpot`, tests, puis place sur le Profil (maquette).
3. Fenêtre des Statistiques : la période remplace l'entrée d'historique ; famille, activité, matériel s'empilent ; changer de famille ou d'activité remet le matériel à « Tous » ; mémoire du dernier affichage inchangée.
4. G17 légère.

Règles : 12 (`useStoredRecord`), variables de `tokens.css`, 13 (aucun import de `running/`, `cycling/`, `land/`), retour Android qui ferme la fenêtre, `ROOT_CARDS` (§9).

## Tests et banc

Tests : `profile.test.ts` (`favoriteSpot` : égalité tranchée par la plus récente, nom vide, aucun lieu) ; `stats.test.ts` (`normalizeStatsChoice`, `statsChoiceChange`, `placeName`).
Banc : `statistiques.mjs` (« 1 bis » à réécrire), `materiel.mjs` (l.202-210), `barre.mjs` (l.129-131), `glisser.mjs` (l.114-115) visent `.stats-choice > button[data-chart-fold]` ; `profil.mjs` (spot ; lieu par le faux Overpass de `nom-lieu.mjs`) ; `racine.mjs`, `niveau.mjs` ; `tailles.mjs` PAGES=réglages,profil,statistiques FONTS=1,1.3.

## Questions

- Majeure : G13 doublon, retiré par défaut (variante : un lien « Activités récentes » sur le Profil).
- Majeure, maquette : place du spot préféré ; par défaut une ligne « Spot préféré : <lieu> · N sessions » sous la bande des chiffres, cachée sans lieu, sur la période du Profil.
- Mineure : matériel des Statistiques seulement dans la fenêtre (défaut).
- Mineure : ordre des blocs de Réglages gardé (défaut).
- Mineure : « Planifier » en bouton plein dans Itinéraires (défaut oui).

## Réponses de l'utilisateur (04/12)

- G13 « dernières sessions sur le Profil » : ne pas le faire (doublon de Sport).
- Spot préféré : « un cadre au croisement des 4 cadres », c'est-à-dire un médaillon posé au centre de la grille deux sur deux des chiffres du Profil, à cheval sur les quatre ; maquette à montrer avant le code (téléphone droit, ordinateur, jour et nuit, sans lieu : caché).
- Fenêtre de sélection des Statistiques : maquette à montrer avec celle du spot.

## Choix sur maquette (04/12)

Planches : `C:\Users\segne\AppData\Local\Temp\claude\2e5bf20ae2152444\e08def0f-63c2-4706-b0a5-5bcdd3f66867\scratchpad\maquette-251\` (`planche-profil.png`, `planche-statistiques.png`, captures dans `captures\`, styles réutilisables `outils\spot.css` et `outils\selection.css`).
- Médaillon : **B, le losange** (au croisement des quatre cadres, épingle, nom, « N sessions », liseré à la couleur de la famille) ; la colonne de droite s'aligne à droite, en miroir de la gauche, rangées écartées de 8 px du trait du milieu ; sans lieu, bande inchangée.
- Ordinateur : la bande passe en deux sur deux quand un spot existe (« je verrai ce que ça donne »).
- Fenêtre « Sélection » des Statistiques : validée telle quelle (famille, activité avec pastilles, période, matériel par groupe ; gros boutons `.ui-tab` de 44 px qui passent à la ligne ; choix à la couleur de la famille, gris neutre pour « Tout » ; Annuler et Valider ; ne défile pas à 390 × 844).
- Icône d'épingle à ajouter à `components/icons.tsx`.
