# 253 · Plan (agent Plan, 04/12)

Nettoyage de la voile d'après Gtracker (lots 328 a et b) : aucune valeur ni formule ne change. Preuve « mêmes chiffres » posée avant tout retrait. Règles 3, 4, 5, 7.

## Constats revérifiés (c4f9d4a)
- V1 défaut caché du wing : `sailingConfig.ts:17,20,24` (`DEFAULT_SAILING_SPORT`, `getDefaultThresholdKn`, `getStillSpeedKn`) lus par `maneuvers.ts:1386,1694`, `sailingAnalytics.ts:609,709`, `sailingStats.ts:67,69` ; test `sailingConfig.test.ts:100-101`. L'application passe toujours tout (`sailingSession.ts:131,160,165-173,227`).
- V2 voie des seuls tests : `wind.ts` `polarWindCandidates` :357, `describeWindCandidate` :386, `estimateWindFromPolar` :401, `WindEstimateOptions` :703, `estimateWindPolar` :719 (`orientPolar` :731 reste) ; `maneuvers.ts` `DetectedTurn` :967, `measureManeuver` :1101, `analyzeManeuvers` :1938 ; `sailingSession.ts:296-311` `analyzeSailingSession`, `sailingSessionThresholds` (doublon de `runSailingAnalysis` :329). Appels : 95 `maneuvers.test.ts`, 16 `wind.test.ts`, 2 `windSessions.test.ts`, 11 `sailingSession.test.ts`, `src/test/sailing.fixture.ts:387`, banc `manoeuvres-diagnostic.mjs:42,147,153`.
- V3 : `wind.ts:411,413` doublent `sailingConfig.ts:29,70` ; 0,9 en dur `maneuvers.ts:627` ; `PolarManeuver.type` en `string` (`wind.ts:62`).
- V4 : `calculateVmgStats` (`sailingAnalytics.ts:605`) et `vmgSeries` (:705) en ordres différents (`sailingSession.ts:251` saute deux positions) ; `calculateWindStats` (:151) ne lit la trace que pour sa longueur ; masques et vols (`sailingStats.ts:37,46,105`) refont `getSportProfile` ; appelant de plus `outils/banc/pumping-diagnostic.mjs:124`.
- V5 : aucun test que la voile calcule en nœuds (`sportProfiles.ts:691`).
- V6 : `analysisView` (`useTrackAnalysis.ts:43`) ne compare pas la trace au fichier demandé : trace A analysée un instant avec le brouillon de B (rien d'écrit, garde `SailingModule.tsx:196`).
- Latents : `observeTurns` (`wind.ts:598`) ignore les réglages de la détection ; `calculateVmgStats` à fenêtre 0 ne plante pas (garde :643), rend des zéros.

## Pièces de Gtracker
`src/test/sailing.fixture.ts:388-418,460` ; `maneuvers.ts:324,1352,1356` (`MANEUVER_CONFIDENCE_DISCOUNT`) ; `sailingAnalytics.ts:592` (`VmgOptions`) ; `sailingStats.ts:36,44,96` ; `core/sportProfiles.test.ts:28` ; `useTrackAnalysis.ts:40,56` (`analysisTarget`, `expectedFile`). Pas repris : coupe des tests du lot 536.

## Étapes
0. Avant tout : `src/sailing/sailingAnalysisFrozen.test.ts` (modèle `library/summaryFrozen.test.ts`), JSON de `sailingAnalysisResult(runSailingAnalysis(...))` pour wing, kite, planche, bateau, à 1 Hz, 5 Hz et économique, vent estimé et saisi, relevé au commit de départ ; sorties de `manoeuvres-diagnostic.mjs` (avec et sans `--ecartes`) et `pumping-diagnostic.mjs` sur `make-gpx.mjs`, gardées.
1. V1 : retirer les trois symboles ; seuils obligatoires (`ManeuverDetectionOptions`, `ManeuverClassificationOptions`, `WindEstimationOptions`, `SailingStatsOptions`) ; fusion de `sailingStats.ts` en gardant `inMotionTimeS` du bateau et `EMPTY_ELEVATION`.
2. V2 : aides de test dans `src/test/sailing.fixture.ts`, retraits ; aucun nombre attendu ne bouge ; garder l'attente `maneuvers.test.ts:486`.
3. V3 : constantes nommées ; `PolarManeuver.type` en `ManeuverKind` ; `prepareWindPolar` passe `detection.settings` à `observeTurns` (neutre).
4. V4 : `VmgOptions` commun, fenêtre `<= 0` → `null` ; `calculateWindStats(maneuverStats, referenceWind)` ; masques et vols sur le profil ; `pumping-diagnostic.mjs` suit.
5. V5 : test `thresholdUnit === 'kn'` pour `SAILING_SPORTS`.
6. `manoeuvres-diagnostic.mjs` suit : sortie identique à l'octet.
7. V6 : `analysisTarget`/`expectedFile`, `requestedFile` et `sessionError` par `useSailingSession` ; test dans `useTrackAnalysis.test.ts`.

## Tests et banc
`sailingAnalysisFrozen.test.ts` vert sans nouveau relevé ; `SUMMARY_CALC_VERSION` reste 25 ; `npm run verif`. Banc : `passe.mjs general graphes brouillon-voile allure-session onglets session-save survol --avant HEAD`, puis `--pages voile` ; diff des deux scripts Node ; V6 par une étape de `brouillon-voile`. Pas d'essai au téléphone.

## Questions
Aucune majeure ; par défaut : `observeTurns` suit la détection, VMG à fenêtre nulle → `null`, V6 dans le lot. Règle 3 (V8) : passe `doc`.

## Avec le 247
Aucun fichier commun ; passer après le 247 et refaire l'étape 0 sur son commit (si le direct lit `wind.ts`, fusion à la main).
