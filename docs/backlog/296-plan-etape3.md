# Lot 296, étape 3 : plan (interrupteur « Montre » sur la carte)

**Contexte.** L'étape 1 range les traces dans `montre/<début>-<fin>.gpx-montre`, sans lien dans la fiche. L'interrupteur ajoute la montre à la carte, à « général » et à « graphiques » des quatre familles, plus une bande d'écarts sous la carte.
**Idée directrice.** Ramener la montre sur les indices de la trace du téléphone : un tableau par point du téléphone. Graphes (distance à pied, minutes ailleurs), survol et zoom marchent alors sans second axe.
**Urgent.** Le profil Windows réel a 6 FIT dans `montre/en-attente` et pas encore de dossier `rangees` : l'étape 1 n'y a encore rien soldé. Si la distance du poignet (3a) part dans le **même programme Windows que l'étape 1**, ces FIT sont convertis avec elle et aucune reprise n'est à coder.

## 1. Calculs purs (3b)
Neuf : `src/core/watchCompare.ts` et `.test.ts`, en SI et en secondes. Réutiliser `bracketAtTime` (`core/search.ts`), `planeProjection` (`core/geo.ts`), `meanFilterByTime`, `smoothHeartRate`, `heartRateStats`, `buildCumulativeTrack`, `thresholdActivityMask`, `buildBaseSessionStats`, `computeAllTopSegments`.
- `joinWatchTracks(tracks)` : plusieurs traces pour une session ; `segmentStart` au raccord.
- `alignWatch(phone, watch, séries, maxGapS)` : position, vitesse et FC de la montre à l'heure de chaque point du téléphone. `null` hors de la montre, à travers une pause ou un trou de plus de `maxGapS`.
- `trackOffsetsM` : distance du point du téléphone à la **ligne** de la montre dans une fenêtre de ±`alignToleranceS`. Pas un écart à la même seconde : à 40 km/h, 1 s de décalage donne déjà 11 m.
- `findGaps` : trois sortes (`coeur`, `trace`, `vitesse`). Passages proches fusionnés, durée minimale ; un écart de vitesse dans un écart de trace s'y fond.
- `whichToTrust` :
  - cœur : la ceinture, toujours ;
  - trace et vitesse : l'appareil dont la vitesse **tirée des positions** (corde de 4 s, calcul identique des deux côtés) ne s'emballe pas ; sinon « impossible à dire ». La vitesse Doppler (voile, surf) ne montre pas un saut de position.
- `watchOverview` : distance, temps, temps actif, moyennes, tops, FC, avec le seuil et le masque de la session.
- `compareSummary` : la phrase, par exemple « D'accord sur la distance, pas sur le cœur : la montre lit trop bas pendant 8 min ».

**Seuils.** `watchCompare` dans `SPORT_PROFILES` (`COMMON_DEFAULTS`, surcharge par calcul), passé en paramètre : FC 15 bpm / 60 s ; trace 12 m / 20 s ; vitesse 3 km/h à pied (0,83 m/s), 1,5 m/s ailleurs / 20 s ; fusion 20 s ; tolérance 3 s ; accord sur la distance 2 % ; recouvrement minimal 60 s. Seuls 15 bpm, 12 m et 3 km/h viennent de la maquette ; le reste est à régler sur les vraies sorties.

**Même vitesse que l'analyse.** `runInWorker('prepare', gpx, { profile: kinematicsProfileOf(profile), referenceSpeedOverrideMs })` avec l'allure **du téléphone**, sinon les filtres de la voile diffèrent. Ne pas passer `analysisKey`. À pied, même lissage de graphe (`CHART_SPEED_SMOOTHING_S`).

**Tests** (1 Hz contre 5 Hz, même résultat) : décalage de 1 s à 11 m/s sans écart ; saut du téléphone, saut de la montre, aucun des deux ; trou et pause ; montre en avance de 35 s ; une montre pour deux sessions ; deux traces pour une session ; FC sans ceinture ; cadence compressée (règle 10).

## 2. Lecture paresseuse
- Neuf : `src/hooks/sessionLibrary/watchCompare.ts` (couche après `watchTraces`, à déclarer dans `couches.test.ts`, exports par `useSessionLibrary.ts`). `listSessionWatchTraces(span)` ne liste que les noms ; `readSessionWatchTraces(names)` lit les textes.
- Neuf : `src/hooks/useWatchCompare.ts`. Après l'affichage de la trace, un seul `list('montre')`. GPX lu et calculé **au premier allumage** ; résultat jeté au changement de session ou en quittant.
- Conditions : `!isNativeApp()`, pas en disposition téléphone, `source === 'enregistrement'`, recouvrement suffisant. Sinon rien n'est lu ni posé. Un navigateur d'ordinateur est admis, donc le banc aussi.
- `isWatchGpx` (`library/watchHeart.ts`, étape 2) vérifié à la lecture. Trace disparue ou douteuse : une phrase dans la bande.
- `gpx.hrFromWatch` (étape 2) : si la FC de la session vient déjà de la montre, une seule courbe, aucun écart de cœur, tuile marquée « montre ».

## 3. Pièces d'écran partagées (3c)
Neufs, dans `src/components/watch/` :
- `WatchSwitch.tsx` : `role="switch"`, en haut à droite, classe `an-map-tool` ; « Tout voir » à côté quand un écart est choisi.
- `WatchGapBand.tsx` : bande sous la carte, deux flèches, `aria-live` ; la phrase de synthèse au repos.
- `WatchTraceLayers.tsx` : deux `TrackSegmentsLayer` (montre orange `#d95f00`, téléphone bleu `#1565c0`), second `HoveredTrackMarker` orange, écart en violet (`HighlightPath`).
- `WatchLegend.tsx`.
- `watchChartParts.tsx` : série, `ReferenceArea` violettes rendues par une fonction (Recharts ignore un composant), lecture « téléphone, montre, écart ».
- `watchTiles.ts` : chiffres mis en forme par clé de tuile.

Modifiés :
- `AnalysisShell.tsx` : prop `watch` ; compose `overlay`, `focus`, `legend` et pose la bande entre la carte et les onglets. Interrupteur caché pendant le réglage du vent ou des vagues.
- `GeneralStats.tsx`, `ui/StatTile.tsx` : ligne « montre … » par clé. `ShareStat` et l'image de partage inchangés.
- `TrackChart.tsx` : `TrackSeries` accepte `valueOf(row)`, donc `valeurs[row.index]`, sans clé de plus dans les lignes.
- `TrackChartStack.tsx`, `HeartRateChart.tsx`, `ChartReadout.tsx` : série en plus, lecture « en moyenne » sans survol.
- `land/chartRows.ts`, `useSailingChartRows.ts`, lignes de `SurfModule` : un paramètre facultatif, la série de la montre ajoutée à `sampledIndicesKeeping`, sinon ses pics disparaissent.
- `useMapHighlight.ts` : dire si une surbrillance est active. Choisir un écart l'efface, et l'inverse (une seule à la fois).
- `highlightColors.ts`, `theme/tokens.css` (variantes sombres), `analysisMobile.css`.

Un écart choisi cadre la carte (`MapFocus`) et zoome les graphes (`zoom.set` sur leur axe, marge 35 %).

## 4. Distance du poignet (3a)
- **Où la lire** : message `session` (18), champ 9 `total_distance`, uint32, ÷ 100 en mètres ; à défaut (FIT coupé), dernier champ 5 des `record`. Vérifié sur les 6 FIT réels : les deux donnent la même valeur (5 240,06 m le 22/12).
- **Où la ranger** : dans le GPX, `<trk><extensions>`, après `<type>`. Elle suit les deux chemins (FIT en attente ; session importée puis retirée). Jamais dans la distance de l'analyse (règle 6).
- **Fichiers** : `core/fitParser.ts` (et son en-tête, qui dit la distance non lue), `library/fitToGpx.ts`, `recording/gpxWriter.ts` (`GpxMeta` facultatif ; GPX sans elle identique à l'octet), `library/watchTraces.ts` (`watchDistanceOf`), tests.
- **Piège** : `keepsFiledTrace` remplace la trace rangée à nombre de points égal. La reprise de la corbeille effacerait donc la distance posée par le FIT (cas du 22/12). À points égaux, garder celle qui a la distance ; test obligatoire.
- **Reprise** : les FIT en attente la reçoivent au premier lancement. Le 13/12 n'a pas de FIT sur le PC : pas de ligne « au poignet ». Seulement si l'étape 1 est installée avant 3a : ajouter `montre:rangees` et `montre:lireRangee` (`bureau/montre.ts`, `preload.ts`, `desktopBridge.ts`, `watchCable.ts`).

## 5. Découpage
1. **3a, distance** : petit, tout de suite, avant la construction du programme Windows. Aucun fichier commun avec 296-2 ni 330.
2. **3b, calculs** : tout de suite, en parallèle de 3a. Seul `sportProfiles.ts` est commun avec 330, à un autre endroit.
3. **3c, écran** : les pièces partagées peuvent commencer dès les types de 3b figés. Le branchement de `LandModule`, `SailingModule` (et `SailingGraphsPanel`, `SailingCharts`, `sailingChartParts`) et `SurfModule` attend 296-2 **et** 330 dans `main`. Terrestre d'abord, puis voile et surf.

**Règles de CLAUDE.md** : 1, 2, 3, 6, 9, 10, 11 (`pathOptions` stables), 12, 13 ; `MISE_EN_PAGE.md` à compléter (pièces, exception de couleur).

## 6. Risques et vérifications
- **Neutralité** : éteint ou sans trace, texte des pages identique avant/après (`passe.mjs`), sur ordinateur, à 390×844 et 834×375.
- **Banc** : `exe-montre.mjs` (distance dans la trace, reprise qui ne l'efface pas) ; un script neuf allume, parcourt les écarts, éteint, dans les quatre familles ; `graphes.mjs`, `tailles.mjs`.
- **Voile** : l'alignement se fait sur `track`, les graphes lisent `trackData` (`trackToPointData`) : tester que les indices sont les mêmes.
- **Vraies sorties** : sur des copies, compter les écarts des 10 paires et régler les seuils avant 3c.
- **Relecture** obligatoire pour 3a (mémoire) et 3b (calcul), et pour tout ce que code Opus.
- **Essai utilisateur** : ouvrir la sortie du 22/12 sur le PC, allumer « Montre », parcourir les écarts et dire si « lequel croire » est juste.

## 7. Questions mineures, mes choix
- Montre partie un peu avant : trace entière, comme la maquette (« montre 48:25 »). Plus de 10 % hors de la session : coupée à la session, et la distance du poignet dite « sur toute sa sortie ».
- Interrupteur éteint à chaque ouverture, rien de retenu ; l'allumer n'ouvre aucun onglet.
- Allumé, graphes à pied et à vélo « Séparés » ; le choix de l'utilisateur revient à l'extinction.
- Pas de chiffre de la montre pour dénivelé, manœuvres, vols, vagues, énergie, cadence.
- Seuils sans réglage à l'écran.

**Question majeure pour l'utilisateur** : aucune.

## 8. Écran, en deux passages (lancé le 22/12 au soir)

3a et 3b sont dans `main`, 296-2 et 330 aussi : plus rien n'attend. Les seuils sont réglés, ne pas y retoucher.

1. **3c-1** : lecture paresseuse (§2), pièces partagées (§3), `AnalysisShell`, `GeneralStats`, graphes communs, branchement de `LandModule` (à pied, à vélo, fractionné à trace). Script de banc neuf `montre-comparaison.mjs`.
2. **3c-2** : voile (`SailingModule`, `SailingGraphsPanel`, `SailingCharts`, `sailingChartParts`, `useSailingChartRows`) et surf (`SurfModule`), sans copie des pièces ; le script de banc couvre les quatre familles.

Précisions :
- Trace du téléphone en bleu uni et montre en orange, allumé seulement (DECISIONS §8 prime sur la maquette, qui gardait les couleurs de vitesse). La légende de vitesse laisse alors la place à « téléphone » et « montre ».
- Distance au poignet : une ligne de plus sous « Distance », « au poignet 6,37 km », seulement si la trace la porte (`watchDistanceOf`). Plusieurs traces : leur somme, si toutes la portent ; coupée à la session, la bande dit « sur toute sa sortie ».
- Aucun écart : la bande garde la phrase de synthèse, sans flèches.
- Écart choisi : les flèches s'arrêtent au premier et au dernier, « Tout voir » rend la carte et les graphes entiers.
- Séance de musculation, session importée, session de la montre seule : aucun interrupteur.
- Au téléphone (application ou disposition étroite) : rien de neuf, hors l'origine du cœur déjà montrée par l'étape 2.
- Image de partage : jamais la montre ni le bleu uni.
