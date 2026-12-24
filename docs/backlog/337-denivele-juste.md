# 337 · Dénivelé juste partout

But : le dénivelé d'une sortie est le même sur les deux appareils, proche de celui de la montre, et ne compte plus la mer. Le direct, l'analyse, Planifier et la trace suivie parlent enfin du même chiffre.

Opus/high, avec plan et relecture. Dépend de : 336 (partie B, essais E2 et E6). Rapports : L3, V2, V6, L7 ; contre-vérifications X1, X5, X4, X6 (`~/.claude/plans/relecture-2412/rapports/`).

## Constats couverts

| Constat | Où | Défaut | Voulu |
|---|---|---|---|
| L3-1, haute | `src/library/summaryOptions.ts` (`summaryOptionsKey`), `src/library/syncRecordMerge.ts` (`settle`) | l'altitude du terrain, ou le choix « GPS », reçue par la synchronisation ne refait pas le résumé | résumé refait sur l'appareil qui la reçoit |
| V2-1, haute | `src/library/stats.ts` (`statsTotals`) | le D+ du Profil additionne le bruit d'altitude des sorties sur l'eau | seuls les traitements à terre comptent (`isLandTreatment(s.treatment)`), « sur N sessions » compris |
| V6-2 + V2-3 | `src/core/sportProfiles.ts` (`ELEVATION_PRESETS`), `src/core/elevation.ts`, `src/library/summary.ts`, `src/pages/LandModule.tsx`, `src/recording/liveStats.ts` | un seul lissage de 20 s pour deux altitudes très différentes | 5 s et 3 m pour le terrain, 35 s et 3 m pour le GPS, direct compris |
| L7-3 | `src/planning/importedElevation.ts` (`applyImportedElevation`) | altitude de l'IGN posée sans lissage | lissée le long du tracé, au plus près de l'analyse |
| L7-4 | `src/planning/routeImport.ts`, `src/hooks/routeFiles.ts`, `src/hooks/usePlannedRoute.ts` | un GPX entré par Itinéraires garde l'altitude du GPS | demandée à l'IGN à l'ouverture dans Planifier |
| L7-6 | `src/components/FollowTracePicker.tsx`, `src/recording/followedTrace.ts` | suivre une de ses sorties : D+ restant tiré du GPS | altitude du terrain de sa fiche, sauf choix « GPS » |

## Décisions prises

- Anciennes sorties : leurs dénivelés peuvent changer (réponse 2 du 24/12). Un lissage par source d'altitude (DECISIONS §2).
- **La pente, l'énergie, les zones, la courbe d'altitude et la VO2max gardent l'altitude lissée sur 20 s**, quelle que soit la source.
- Tout ce qui se compte en mètres de montée ou de descente prend l'altitude lissée selon la source : total, D+ par kilomètre (`kilometerSplits`, qui lit aujourd’hui l’altitude de la pente dans `LandModule`), direct (total, récent, derniers mètres). La somme des kilomètres doit rester le total, au centimètre.
- Source d'une session : `terrain` si l'altitude du terrain couvre au moins un point et n'est pas refusée par « Altitude : GPS », sinon `gps`. Une sortie restée au GPS suit donc le réglage GPS.
- Voile et surf : D+ jamais montré, rien à faire de plus que V2-1.

## Étapes

1. **V2-1.** Aucune fiche à refaire.
2. **L3-1.** Dans la fusion, si `terrainElevation` ou `elevationSource` change pour un côté, son résumé est marqué à refaire (comme pour l'activité). `terrainElevation` n'est pas dans la fiche allégée : ne pas compter sur elle dans l'empreinte. Vérifier que le résumé refait ne passe pas pour une saisie (`syncRecordChanged`) et que les chiffres posés par l'analyse (puissance, pumping) ne se perdent pas à tort. Pas de boucle entre les deux appareils.
3. **V6-2 et V2-3 ensemble.** Profil d'altitude à deux lissages du dénivelé et un de la pente, valeurs dans `sportProfiles.ts` (règle 3), fenêtres en secondes (règle 2). `ElevationStats` porte deux altitudes lissées, nommées sans ambiguïté. `SUMMARY_CALC_VERSION` augmenté : c'est ce qui répare aussi les fiches déjà fausses de L3-1. Le direct calcule segment par segment : ne rien changer à ce découpage.
4. **L7-3.** Longueur du lissage **à mesurer**, pas à reprendre : les 40 m du rapport visaient l'ancienne analyse (20 s), la nouvelle lisse sur 5 s. Prendre celle qui rapproche le plus le total des 36 sorties du nouveau total des analyses, en paramètre.
5. **L7-6**, puis **L7-4** : un champ facultatif dans la fiche de l'itinéraire dit d'où vient son altitude ; un GPX d'un autre planificateur porte déjà une altitude de terrain, la redemander ne lui nuit pas. Hors ligne ou hors France : l'altitude du fichier reste, sans erreur bloquante, et l'ouverture seule ne doit pas dire l'itinéraire « modifié ».

## Preuves chiffrées

- V2-1 : 1 750 m sur l'eau (22 sorties) pour 4 653 m à terre (47) ; 27 % de faux.
- L3-1, terrain contre GPS : course du 15/10, 0 contre 243 m ; du 14/11, 175 contre 245 ; du 13/12, 148 contre 216 ; du 19/12, 0 contre 50.
- V2-3 : −9 % contre la montre sur sept sorties sur sept ; 5 s et 3 m : 0 % au total, 3,4 m d'écart moyen contre 16,1. Total des 44 sorties : 4 443 à 4 897 m (+10 %).
- V6-2 : direct +22 % (34 sorties, écart moyen 28 m) ; 60 s et 3 m fait mieux sur 29 sorties sur 34.
- GPS à 35 s au lieu de 60 (tranché le 24/12) : 60 s visait l'ancienne analyse (20 s) ; contre la nouvelle, 60 s perd 11 % et 35 s 0 %, et contre la montre (sept sorties non plates) l'écart moyen est de 8,0 m à 35 s, 19,0 à 60 s.
- L7-3 : 36 sorties, 5 183 m bruts dans Planifier contre 4 385 dans les fiches (+18 %).

## Tests à écrire

- Profil : une wing et une course, le total est celui de la course, sur une session.
- Synchronisation : les deux derniers cas de `L3-automatique.test.ts` et `X1-altitude-ouverture.test.ts` (copie figée, `src/test/sondes-relecture/`) ; altitude identique des deux côtés, rien n'est refait.
- Lissage : même bruit, source terrain ou GPS, D+ différents et pentes identiques ; 1 Hz et 5 Hz donnent le même résultat ; marche plate avec bruit lent de ± 3 m en direct.
- Somme des D+ par kilomètre égale au total, pour les deux sources.
- Planifier : pente régulière bruitée de ± 2 m tous les 5 m, D+ gardé ; fiche d'itinéraire avec et sans le nouveau champ.
- Trace suivie : terrain de la fiche, puis choix « GPS ».
- T1-9 dans `liveStats.ts` : R6 (pente des derniers mètres non nulle) et R7 (puissance sur `powerWindowS`, pas dix fois plus).

## Vérifications

- Avant et après sur la copie des vraies sorties (jamais dans le dépôt) : tableau par sortie, total, montre ; à rendre à l'utilisateur en quelques lignes, par date et sport.
- Retard de la pente et de l'énergie du direct : inchangées, à prouver par un relevé identique avant et après.
- Banc : `altitude`, `pentes`, `denivele-direct`, `depense`, `charge`, `profil`, `statistiques`, `planning`, `planification-graphes`, `trace-suivie`, `partage`, `general` ; seuls les D+ (et ce qui en dépend : temps estimé, vitesse ascensionnelle) changent.
- Durée du recalcul des résumés au premier lancement : à mesurer, à dire.

## Essai au téléphone

Aucun dédié : prouvé par les tests, le banc et la copie des vraies sorties.

## À ne pas faire

Changer la fenêtre de la pente ou le lissage de l'énergie ; ajouter un réglage dans Réglages ; toucher au seuil de 3 m ; étendre le D+ à la voile ; interroger l'IGN pendant les essais.

## Plan (agent Plan, 24/12), et ce qui est tranché

- Altitude reçue à l'ouverture d'un itinéraire : rien d'écrit seul ; « Enregistrer » actif, sans avertissement en quittant.
- Banc `altitude` et `pentes` : réponse de l'IGN simulée.
- Couverture partielle : réglage du terrain dès un point couvert ; limite à noter dans ETAT.
- Sceaux des fiches de version 31 : pas de code pour les garder, aucune des 96 fiches de la copie n'en porte.

PLAN DU LOT 2, « Dénivelé juste partout ». Lu dans le code, rien lancé ni écrit. Chemins depuis C:\Users\segne\tracker\ ; `RL` = C:\Users\segne\.claude\plans\relecture-2412.

Le code confirme les constats. Quatre écarts avec le brief :
- `settle` ne peut pas reprendre `withoutCarriedSettings` : il effacerait aussi les réglages portés par la fiche (`activitySettings`, Q57).
- `RL\..\X1-altitude-ouverture` (copie figée, `src/test/sondes-relecture/`) pose l'altitude directement dans le fichier. Avec une correction à la fusion il échouera toujours : le faire passer par `mergeSyncRecords`.
- Les scripts `altitude` et `pentes` interrogent l'IGN (SCRIPTS.md:64, 68), ce que le brief interdit.
- Itinéraire ouvert mais pas « modifié » : « Enregistrer » est grisé (PlanningPage.tsx:1704), donc l'altitude reçue ne pourrait pas être rangée.

**1. Profil et lecteurs**
- `core/sportProfiles.ts:24-62` : `type ElevationOrigin = 'terrain' | 'gps'` ; `ElevationProfile { gradeSmoothingS: 20; gainSmoothingS: { terrain: 5, gps: 35 }; minGainM: 3 }`. Garder `ELEVATION_PRESETS.route`, retirer `trail` (tests seuls, elevation.test.ts:73).
- `core/elevation.ts:21-41, 185` : `computeElevationStats(track, profile, origin)`, origine obligatoire. `ElevationStats` : `gainM, lossM, minEleM, maxEleM, coverage`, plus `gradeEleM` (20 s) et `gainEleM` (selon la source) à la place de `smoothed`. D+ et D− sur `gainEleM` ; min et max sur `gradeEleM`, donc inchangés et accordés à la courbe.
- Lecteurs de `gradeEleM` : LandModule.tsx:359 (pentes, donc énergie et zones), 676 et 681 (graphes), 704-705 (profil), 811 (lecture) ; library/summary.ts:269 (pentes, bests, VO2max) ; liveStats.ts:484.
- Lecteurs de `gainEleM` : LandModule.tsx:496 et 502 (`kilometerSplits`) ; liveStats.ts:491-492 (récent, d'où la vitesse ascensionnelle, 541) et 496 puis 538 (`lastDistanceGain`, 227). Total du direct (487-488) : `gainM`/`lossM`.
- Origine à passer : sessionStats.ts:366, `'gps'` (repli ; la voile passe `EMPTY_ELEVATION`, sailingStats.ts:83) ; liveStats.ts:483, `'gps'`.
- `minGainM` seul, inchangé : FollowedElevation.tsx:112, RouteImageShare.tsx:41, RouteRow.tsx:59 et 62, PlanningPage.tsx:426.
- `SummaryOptions.elevation` (summary.ts:75, 253) : garder, même type ; aucun appelant de production ne le remplit.
- Ne pas toucher `climbM` du test VO2max (fitnessTestResults.ts:213) : il vient de la pente et décide « vallonné ».

**2. Origine**
- Résumé : à summary.ts:250, garder le résultat entier d'`applyTerrainElevation` ; `covered` donne `terrain`, sinon `gps`. Le choix « GPS » est déjà ôté par summaryOptions.ts:106.
- Analyse : `useTerrainElevation` rend en plus `origin: applied?.covered ? 'terrain' : 'gps'` (son `source` actuel est le choix de l'utilisateur, ne pas le détourner). Demande en cours, erreur ou hors couverture : GPS, 35 s.
- Couverture partielle : `terrain` dès un point couvert, donc bouts GPS lissés 5 s et bruités. Copie des vraies sorties : 0 partielle sur 44.

**3. L3-1**
- Corriger dans `mergeChangedRecord` (recordMerge.ts:179-206) plutôt que `settle`. Si l'altitude de la fiche fondue diffère de celle de la fiche d'où vient le résumé gardé, retirer `optionsKey` seul, après avoir figé `activitySettings` (`withCarriedSettingsFixed`, record.ts:1204, à exporter sous une fonction dédiée). Cela couvre la synchronisation et `reconcileWithDisk` (recordWrites.ts:108), où un résumé refait pendant l'écriture effacerait la marque.
- Comparer `startMs, t, z` et `elevationSource`, pas `fetchedAt` : deux appareils ayant demandé la même altitude ne refont rien.
- Empreinte absente : `isSummaryOutdated` est vrai (summaryOptions.ts:180). `optionsKey` est dans la fiche allégée, la file des résumés suffit.
- Pas de boucle : `editsSince` retire `summary` (syncRecordMerge.ts:86), et `syncRecordChanged` ignore le résumé refait.
- Sceaux : le résumé refait retrouve la même empreinte, puissance et pumping restent ; « — » entre-temps.
- Version 31 à 32 (record.ts:218) : tous les sceaux tomberaient (summarySeals.ts:43). Y ranger une plage « 31 à 32, mêmes chiffres » écrite `31|` ; ne pas importer `SUMMARY_CALC_VERSION` (cycle avec record.ts). Les cas « version + 1 » de summarySeals.test.ts:26 et 65 doivent rester vrais.
- Téléphone resté en 1.1.13 : il refait son résumé (empreinte absente), à 20 s, jusqu'à sa mise à jour. PC resté ancien : c'est lui qui fond, le défaut demeure ; mettre les deux à jour.

**4. L7-3, L7-4, L7-6**
- L7-3 : dans `applyImportedElevation` (importedElevation.ts:127), lisser `z` le long des échantillons par `smoothElevationAlong` avant `buildLine`, paramètre `smoothingM`, défaut `DEFAULT_TERRAIN_SMOOTHING_M`. Ainsi rien ne dépend de la coupe des tronçons. Hors couverture : `NaN` reste `null`, le point garde le GPS décalé (médiane sur terrain lissé). Tronçon non importé : intact.
- Mesure : script dans `RL\outils\lot2\`, important `outils/banc/charge-ts.mjs`. Reprendre L7-planifier.test.ts ; essayer 10, 15, 20, 25, 30, 40 m contre le nouveau D+ des 36 sorties ; juger total et écart moyen, avant et après l'arrondi à 0,1 m de la fiche.
- L7-4 : champ facultatif `importedElevation?: 'ign' | 'outside'` dans `RouteRecord` (routeRecord.ts:44), lu par une fonction qui valide. `ROUTE_VERSION` reste 3 : les versions d'avant gardent les champs inconnus. `routeToRecord` le pose ou le retire (`null`) explicitement, sinon `...previous` le garderait à tort. Une fiche déjà rangée avec l'IGN brut n'a pas le champ : elle est redemandée, donc lissée.
- Demande dans `showSaved` (PlanningPage.tsx:954) : tronçon `imported`, champ absent, pas de balises, pas en lecture seule, pas de l'activité non `null`. Champ présent : `replace` reçoit l'état, pour garder la phrase « Altitude IGN. ».
- Pas « modifié » : `loadImported` rend la transformation à la page, mémorisée par itinéraire (`WeakMap`) ; le réducteur et `setSavedRoute(change)` obtiennent le même objet, `dirty` (ligne 621) reste faux, « Précédent » compris.
- L7-6 : `followedTraceFromSession` (followedTrace.ts:85) reçoit `terrain?: TerrainSamples` ; si couvert, `applyTerrainElevation` puis `DEFAULT_TERRAIN_SMOOTHING_M`, sinon 100 m. Élargir la signature d'`applyTerrainElevation` (elle ne lit que `ele` et `timeMs`). FollowTracePicker.tsx:100 : `loadSessionGpx` au lieu de `readSessionGpx`, puis relire la fiche entière dans l'état (celle de la liste est allégée) ; rien si `elevationSource === 'gps'`.

**5. Étapes**
0. Relevés « avant » : banc, tableau des vraies sorties, pente et énergie du direct.
1. V2-1 : `library/stats.ts:382`, `isLandTreatment(s.treatment)`. Test : wing et course.
2. L3-1 : `record.ts`, `recordMerge.ts`. Tests : syncRecordMerge, recordMerge, les deux cas de L3, X1 adapté ; altitude identique ; `activitySettings` gardé ; seconde synchronisation muette.
3. V6-2 et V2-3 : `sportProfiles.ts`, `elevation.ts`, `sessionStats.ts`, `summary.ts`, `record.ts`, `summarySeals.ts`, `useTerrainElevation.ts`, `LandModule.tsx`, `liveStats.ts`, commentaire de `kilometerSplits.ts:30`.
   - Attendus à revoir : summaryFrozen.test.ts (8 chaînes : version, et `30` peut bouger au dernier chiffre) ; elevation.test.ts:126-160 ; kilometerSplits.test.ts:73 ; liveStats.test.ts:78-82 (bornes D+ total et récent, sommets rabotés par 35 s).
   - À ajouter : la liste du brief, dont T1-9 R6 et R7.
4. L7-3 (mesurer d'abord) : `importedElevation.ts`. Attendu à revoir : l'aller-retour « moins de 1 m » (sommet raboté).
5. L7-6 : `followedTrace.ts`, `terrainElevation.ts`, `FollowTracePicker.tsx`.
6. L7-4 : `routeRecord.ts`, `routeFiles.ts`, `usePlannedRoute.ts`, `PlanningPage.tsx`. Tests : fiche avec et sans champ, champ retiré, même objet après retouche.
7. Relevés « après », relecture, `npm run verif`, banc.
Règles : 2, 3, 6, 10, 13. `recording/` peut importer `land/` et `planning/` (architecture.test.ts:54).

**6. Banc et textes**
- Changent de D+ : `altitude`, `partage`, peut-être `profil` (borne 150 à 230 m, ligne 149 ; y ajouter une wing à relief). `denivele-direct` pose sa trace lui-même : neutre. `depense`, `charge`, `pentes` : énergie et zones identiques. `statistiques` : altitude plate. `planification-graphes` et `planning` : neutres hors IGN. Ajouter un cas L7-4 (IGN simulé) et `direct-calcul` pour le temps (un second lissage, plus lourd à 5 Hz).
- Commentaires faux après le lot : sportProfiles.ts:53-58, LandModule.tsx:278, route.ts:807-812, followedTrace.ts:79-84, summaryOptions.ts:136-137. DECISIONS §2 (« à coder ») et §7, ETAT ligne 306 : à la passe de doc. Aucun texte d'écran ne cite le lissage.

**7. Risques**
- Premier lancement : tous les résumés refaits, et toutes les vignettes (leur empreinte contient la version, previewTracks.ts:77). À mesurer ensemble.
- Direct : les 17 dernières secondes environ du D+ se corrigent encore (fenêtre centrée de 35 s).
- Ces réglages sont choisis et jugés en partie sur les mêmes sorties.

Questions, toutes mineures :
- Ranger l'altitude reçue à l'ouverture ? Conseil : ne rien écrire seul ; « Enregistrer » reste actif quand l'IGN est posé et absent de la fiche, sans avertissement en quittant. L'écrire en silence créerait des conflits d'itinéraires entre appareils (syncRoutes.ts:345 n'excuse que le lieu). Limite : jusqu'à l'enregistrement, la liste et « Partir » gardent l'ancienne altitude.
- Banc `altitude` et `pentes` ? Conseil : réponse IGN simulée, comme `nom-lieu.mjs` le fait pour Overpass.
- Couverture partielle ? Conseil : la règle du brief, et le noter comme limite.
- Garder les sceaux de 31 à 32 ? Conseil : oui, peu de code ; aucune des 96 fiches de la copie n'en porte aujourd'hui.
Aucune question majeure.
