# Plan du n° 388 : comparer ses sorties, dans Statistiques

**Contexte.** L'écran A part d'une sortie, l'écran B d'un endroit. Tous deux utilisent le même calcul : la trace ramenée à un pas de 10 m, appariée dans le même sens, chronométrée entre des portes communes.
Le prototype est recopié dans docs/backlog/388-prototype.md (`lib.ts` : `runs`, `gate` ; `sect.ts` : `sections`, `tighten` ; `m4.ts` : `climbs`).
`outingSimilarity.ts` ne sert pas ici : il accepte le sens inverse.

**Changé le 30/12 (n° 393)** : l'onglet « comparer » a disparu ; « Vos endroits gardés » et « Tracer une section » (étape 5) vont en tête de la liste de départ (`StartChoice` de `ComparePage.tsx`), au-dessus de « Choisissez la sortie de départ ». Partout où ce plan dit « l'onglet », lire cette liste.

## Découpage
| Étape | Contenu | Après | En parallèle avec |
|---|---|---|---|
| 0 | `src/core/pathGrid.ts` : le type `ComparePath` seul, posé par la conversation | – | – |
| 1 | Calcul pur | 0 | 2, 3 |
| 2 | Calcul de fond et rangement sur l'appareil | 0 | 1, 3 |
| 3 | Sections gardées : fichier, fusion, synchronisation | commit du 391 (`hooks/sessionLibrary`) | 1, 2, 4 |
| 4 | Écran A et onglet « comparer » | 1, 2 | 3 |
| 5 | Tracer, écran B, endroits gardés | 3, 4 | – |

Il y a deux livraisons : 1 + 2 + 4, puis 3 + 5. Tout se code en Opus/high, avec relecture obligatoire. Chaque étape tient dans les 45 minutes. Seul `outils/fonctions.index.txt` est commun : la conversation le régénère à la fin.

## Étape 1 : calcul pur
- **`src/core/pathGrid.ts`** : `ComparePath { startMs, endMs, stepM, lat, lon, tS, stopS, ele, hr }`. Ce sont des `Float64Array`, une case tous les 10 m de distance retenue ; `stopS` est cumulé, `NaN` marque l'absence.
- **`src/core/pathMatch.ts`** :
  - `pathRuns(a, b, rules): PathRun[]` (`{ i0, i1, map }`) ; `gateCrossing(path, gate, near, rules): { tS, stopS } | null` ;
  - `runTime(...) : { clockS, stopS, hrBpm }`, FC pondérée par le temps ;
  - corriger le défaut du prototype : une montée comptée deux fois quand on ressort du rond de départ. Deux passages qui finissent à la même case n'en font qu'un.
- **`src/library/compareTable.ts`** :
  - `neighboursOf(base, candidates, rules)` : mètres communs, la plus proche d'abord ; tri préalable par emprise ;
  - `compareTable(base, others, rules): { sections: { fromM, toM, gainM, climb, cells: (Cell | null)[] }[]; aloneM }` ;
  - `passagesOn(line, paths, rules): Passage[]` pour l'écran B ; `gapKind(deltaS, rules): 'same' | 'small' | 'faster' | 'slower'`.
- **À réutiliser** : `planeProjection` (`core/geo.ts`), `forEachClimb` (`core/elevation.ts`, à exporter), `GRADE_ANALYSIS.flatMaxGrade`, `spansOverlap` (`library/watchIntake.ts`) pour écarter deux fichiers de la même sortie.
- **Seuils (règle 3)** : un champ `compare: CompareProfile | null` dans `SPORT_PROFILES`, `null` hors pied et vélo, passé en paramètre. Pas de réglage à l'écran : ce sont des précisions de mesure.
  - appariement : pas 10 m, couloir 25 m, cosinus 0,5, trou 50 m ;
  - longueurs : voisine 500 m d'un trait, section 300 m, tracée 200 m, coupe vers 1 km ;
  - montée : 20 m sur 200 m ;
  - portes : écart de côté 40 m, recul 100 m au plus (30 m observés), pas d'arrêt de 3 s ou plus à la porte ;
  - affichage : arrêt dès 10 s, « pareil » sous 5 s, écart gris sous 10 s.
- **Choix** : couper d'abord au pied et au sommet des montées, puis vers 1 km ; un reste trop court rejoint son voisin. Deux tours donnent deux lignes, chacune avec le passage le plus proche dans l'ordre.
- **Tests** (trace synthétique, temps connus) : 1 Hz, 5 Hz et clairsemée donnent le même résultat ; deux passages ; sens inverse ; détour ; arrivée par le milieu ; arrêt sur une porte ; pause `trkseg` ; sorties aux mêmes heures ; altitude ou FC absente.

## Étape 2 : calcul de fond et rangement
- **`src/library/comparePath.ts`** :
  - `comparePathFromGpx(gpx, options)`, `encode`/`decode` (écarts entiers, position au millionième de degré, temps au dixième), `compareFingerprint(record)` ;
  - réutilise `parseGpx`, `analysisTrack`, `buildCumulativeTrack`, `thresholdActivityMask`, `applyTerrainElevation` + `smoothElevation`, `withWatchHeartRate` (sans elle, pas de cœur de la montre).
- **Worker** : calcul `comparePath` dans `trackWorkerProtocol.ts`, file « fond » dans `trackWorkerClient.ts`.
- **Rangement** : document `comparaison.json` dans `platform/previewStore.ts`, jamais dans le dossier mémoire ; effacement dans `platform/appReset.ts` ; ménage dans `usePreviewCleanup.ts`.
- **Pas de copie** : rendre génériques `library/outingTrackStore.ts` et `hooks/outingTrackQueue.ts`. La carte et la comparaison en font chacune une instance.
- **`src/hooks/useComparePaths.ts`** : ne démarre qu'à l'ouverture de l'onglet ou d'une page de comparaison, un GPX à la fois, en pause pendant un enregistrement. Il rend `{ paths, done, total, paused }`.
- **Invalidation** : l'empreinte porte bornes, nombre de points, calcul, altitude du terrain et sa source, `hrSource`, version. Un nom ou une note n'y change rien. Sections et tableaux ne sont jamais rangés.
- **Coût** : 284 Ko pour 50 sorties mesurés dans l'étude, sans FC ; compter environ 3 Mo pour 400 (estimation). Sur ce PC : 1 à 1,3 s la première fois, 19 ms pour chercher les voisines. Non mesuré au téléphone : chercher par tranches pour ne pas figer l'écran.
- **Tests** : aller-retour du codage, empreinte, document abîmé ; tests actuels de la file et du magasin inchangés. **Banc** : `carte-sorties`, avant/après identique.

## Étape 3 : sections gardées
- **Où** : un seul fichier du dossier mémoire, `reglages/_sections.json`, donc synchronisé et sauvegardé avec lui.
  - Pas à la racine comme `fc-repos.json` : la liste d'écriture du téléphone (`ComputerLinkProtocol.java:109`) refuserait le nom, et par Wi-Fi un refus arrête toute la synchronisation tant que l'APK n'est pas à jour.
  - Dans `reglages/`, rien à changer en Java ni dans `bureau/`. Aucun appareil ne peut prendre ce nom (`deviceFileName` ôte le « _ »). Une version ancienne le dit seulement illisible.
- **`src/library/sectionStore.ts`** :
  - `StoredSection { id, name, treatment, line, lengthM, gainM, createdAt, updatedAt, deletedAt? }`. La section porte son propre tracé : elle survit à la sortie d'origine ;
  - `mergeSections` : la saisie la plus récente gagne, par `id`. Champs inconnus gardés, version plus récente jamais réécrite, fichier illisible jamais écrasé.
- **Suppression** : `askThen`, puis `deletedAt` posé et la section gardée dans le fichier. Elle ne revient pas de l'autre appareil et rien n'est perdu. Pas d'entrée dans la corbeille.
- **`src/hooks/useSections.ts`** : sur `createLoadedListStore`, relu à chaque `revision` comme `useRouteLibrary` ; écritures en file, relues avant d'écrire.
- **Touchés** : `folderLayout.ts` (nom, LISEZMOI), `syncBase.ts` (rôle `sections`), `syncExtras.ts` (`planSections`, sur `planResting`), `sync.ts`, `syncReplaced.ts` (`KEPT_ROLES`), `deviceSettings.ts` (`readSettingsListing` l'ignore). « Réglages d'usine » le garde, « tout effacer » l'emporte.
- **Tests** : ajout des deux côtés, renommage contre suppression, reprise après coupure, abîmé, version plus récente. **Banc** : `exe-synchroniser-essai`, `exe-sansfil`, `remise-zero`.

## Étape 4 : écran A
- **Onglet « comparer »** en dernier dans `StatisticsPage.tsx`, pour À pied et Vélo seulement, fermé au départ (l'ouvrir lance le calcul). Contenu dans `src/components/compare/ComparePanel.tsx`. La sélection en cours choisit la sortie proposée ; les voisines viennent de toutes les périodes.
- **Page** `/statistiques/comparer?famille=…&depart=<fichier>&avec=<fichier>` (`avec` répété, 3 au plus), dans `src/pages/ComparePage.tsx` et `.css`. À brancher dans `App.tsx` et `core/parentPage.ts`, sinon le retour d'Android mène au Profil.
- **Téléphone** : liste à cocher, puis `&vue=tableau` ; carte collée en haut, chaque section sur deux rangées. Le retour rend la liste, coches gardées. **Ordinateur** : liste, carte et tableau sur un seul écran.
- **Pièces** : `useVisibleStatSessions` (filtrer par `treatment`, pas par famille : fractionnés et tests compris, étiquetés), `PageHeader`, `PanelTitle`, `MapContainer`, `BaseTileLayer`, `MapAutoResize`, `HighlightPath`, `HIGHLIGHT_SHOWN_COLOR`, `divIconCache`, `formatShortDuration`, `formatDecimal`. La carte dessine `ComparePath`, sans relire de GPX.
- **États vides** : préparation (« 6 sorties prêtes sur 10 ») ; aucune voisine (texte de la maquette, « Choisir une autre sortie ») ; une seule (deux colonnes) ; aucune sortie à pied ou à vélo ; sortie de départ supprimée ; mémoire fermée.
- Tant que la livraison 2 n'est pas là, ne pas montrer « Tracer une section » ni « Tous mes passages ici ».
- **Banc** : nouveau `comparer.mjs` (écarts connus, arrêt, tiret, « pareil », cas vides, retour, 390 et 1280 px), inscrit dans `scripts.mjs` et `SCRIPTS.md` ; compléter `statistiques`, rejouer `barre` et `tailles`.

## Étape 5 : tracer et écran B
- **`/statistiques/tracer?depart=…`** : deux touchers sur le chemin, tolérance d'un doigt. Si le chemin repasse au même endroit, prendre la fin la plus proche après le début. Moins de 200 m : refusé avec la phrase de la maquette.
- **`/statistiques/endroit?garde=<id>`**, ou `?depart=…&de=…&a=…` avant de garder : tous les passages, du plus récent au plus ancien, écart au meilleur, cœur. « Garder », « Renommer », et « Supprimer » dans `MoreMenu` (absent de la maquette, mais nécessaire).
- **Accès** : une ligne du tableau A (« Tous mes passages ici »), l'onglet (« Vos endroits gardés », « Tracer une section »), les cas vides. Le retour rend l'écran d'où l'on vient.
- Sans dossier mémoire, on trace et on regarde, mais « Garder » dit pourquoi il est impossible.
- **Banc** : `comparer.mjs` complété (tracer, garder, recharger, renommer, supprimer, sortie d'origine supprimée).

## Règles de CLAUDE.md en jeu
2 et 10 (cadence), 3 (seuils), 6 (distance retenue), 11 (`pathOptions` stables), 12 (stockage par `platform/`), 13 (`core/` n'importe rien ; `library/` peut lire `land/`).

À écrire dans `DECISIONS.md` : §10, l'onglet « comparer » lit les traces, exception à « tout tiré du résumé » ; §8, `_sections.json` n'est pas un fichier d'appareil.

## Risques, à vérifier sur une copie des vraies sorties
1. **Portes sur la grille de 10 m au lieu de la trace brute.** La précision de l'étude vient de la trace brute. Comparer les deux ; si l'écart typique dépasse 0,5 s, ranger un pas plus fin.
2. **Deux règles jamais essayées** : porte hors d'un arrêt, coupe aux montées. Refaire le tableau du 22/12 et compter les lignes (5 en médiane attendues).
3. **La grande côte** doit donner 5 passages, avec les temps du §5 de l'étude.
4. Le 06/11 (enregistrement et fichier importé) ne doit jamais se comparer à lui-même.
5. Vélo : précision jamais prouvée, à dire à l'utilisateur.

**Essai au téléphone**, un seul par livraison : la première préparation (durée, fluidité), puis tracer une section au doigt et la retrouver sur l'ordinateur.

## Questions pour l'utilisateur
Aucune. Écarté sans le redemander : classer ses côtes entre elles (l'étude le montre trompeur, la maquette validée ne l'a pas) et la courbe d'écart ; à revoir si l'écran A lui sert.

## Vu en passant
Rien de confirmé.
