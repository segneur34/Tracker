# 247 · Plan (agent Plan, 04/12)

Trois parties : (1) cap des bords du direct de la voile calculé comme l'analyse ; (2) « max du dernier bord » dans le direct ; (3) un FIT de la montre garde activité, vent, vagues. Les deux premières ne touchent que le direct, la troisième que les imports à venir ; pas de `SUMMARY_CALC_VERSION`.

## Constats (revérifiés)
- C6 : `core/kinematics.ts:379-398` refait les caps sur toute la trace, mais `:484` reprend tels quels les points d'avant `Q` : départ immobile (cap 0 figé) et longue suite de trous (cap de proche en proche non reçu). Bords : `recording/liveLegs.ts` (`extendStepSums`) ; seul appelant `recording/liveStats.ts:411` ; `cadence` présente (`kinematics.ts:500`).
- C8/M1 : `core/fitParser.ts:228-237` saute les champs développeur, ne lit ni 206 ni 207 ; `library/fitToGpx.ts:110` : sport FIT 43 → `windsurfing` (un wing de la montre en planche) ; `hooks/sessionLibrary/importer.ts:229` `addGpx(fit.gpx, 'import', {})`.
- M4/S2 : rien (réponse du 26/11 ; `core/activities.ts:128-142` Surf et Surf foil seulement).
- I1 : `LiveLegs.previous.maxSpeedMs` (`liveLegs.ts:56-66`) absent du catalogue (`recording/liveFields.ts:20-26,41,188,223,297`).
- Contrat de la montre (`D:\gong tracker\Gtracker\montre\ORGANISATION.md` §6-7, `docs/montre/APPLICATION.md:30,89`) : trois champs développeur `UINT16` du message `session` (18) : `activite` n°0 (1 à 8), `vent` n°1 (degrés, d'où il vient), `vagues` n°2 (d'où elles viennent) ; 65535 inconnu ; nommés par le message 206.

## Pièces de Gtracker
`src/core/kinematics.ts` partie B du lot 402 (`e83fc66`) : `takesNextStep`, `adjustStart`, `finalStart` (:305-322), `firstBearingAt` (:496-508), tableaux gardés dans `KinematicsRun`, `truncated`, `addSorted`, `medianOfTwoSorted`, `clampRestart <= nextFinalStart` (:637) ; `speedFilter.ts` : préfixe prolongé sur place seulement ; tests `resumesLikeWhole` à 1 et 5 Hz. Rien pour le FIT.

## Étapes
1. Cinématique : fusion à la main dans `kinematics.ts` (garder `cadence`, `courseDeg`) ; vérifier que `liveSegment.ts` et `liveLegs.ts` ne relisent aucun tableau de l'ancienne reprise ; puis `speedFilter.ts`.
2. FIT : champs développeur par définition, messages 206 (nom en texte), `ParsedFit.sessionDeveloper` par nom ; 65535 → `undefined`.
3. `library/watchActivities.ts`, une table code → calcul, activité, direction : 1 wingfoil, 2 kite, 3 windsurf (vent) ; 4 à 7 surf (vagues) ; 8 surf, `a-surf-foil` ; inconnu → numéro de sport comme aujourd'hui.
4. `fitToGpx` : `<type>` au nom du calcul ; `{ sport, activityId, windDeg, waveDirectionDeg }` ; piège : vagues de la montre « d'où », `waveDirectionDeg` « vers » (`record.ts:458-465`) : +180 ; le vent ne change pas.
5. Rangement : `activityId` null sauf code 8 (`sessionActivity` donne Voile pour un wing, Surf pour Paddle et Pumping) ; `NewRecordOptions.analysis` (`library/newRecord.ts:27`, `readAnalysis` :82) ; `importer.ts:229` passe `{ sport, activityId, analysis }` ; un doublon reste inchangé.
6. I1 : clé `previousLegMax` (voile, après `legAverage`), « Max bord précédent » / « Max bord », sinon « — » ; `resolveLiveFields` écarte la clé chez une ancienne version.

## Tests
`kinematics.test.ts` (`resumesLikeWhole` 1 et 5 Hz ; départ immobile, dix trous de plus de 10 s, cadence 1 à 15 s avec virage dans un pas ; égalité stricte avec `computeKinematics`) ; `liveStats`/`liveLegs` ; `fitParser`/`fitToGpx` sur FIT synthétiques (`src/test/fit.fixture.ts` avec 206 et 207) : wing vent 240, surf vagues 240 → 60, pumping, surf foil, 65535, code inconnu, sans champ, autre application ; `importer.fit.test.ts`, `liveFields.test.ts`, `newRecord`.

## Banc
`import-fit.mjs` (wing de la montre rangé en Voile, vent 240° ; surf avec vagues), `direct-calcul.mjs` (égalité et coût), `direct-long.mjs`, `gps-perdu.mjs`, `reglages.mjs`, `passe.mjs` identique.

## Questions
- Majeure : un wing de la montre rangé sous l'activité de départ de son calcul (« Voile »), pas sous une activité « Wing » cherchée par son nom. Par défaut : pas de recherche par le nom.
- Mineure : sans bord précédent, « — » (pas le max des 30 dernières secondes comme la montre).

## Essai au téléphone
Importer un vrai `.fit` de la sortie wing du 27/11 : rangé en Voile, vent saisi, chiffres égaux à ceux du téléphone.

## À revérifier par le lot
Références de `liveSegment.ts`/`liveLegs.ts` aux tableaux de reprise ; les 270 lignes de la partie B de Gtracker ; aucun appel de `fitToGpx` dans le worker ou `bureau/` ; `readAnalysis` et ses champs.

## Réponse de l'utilisateur (04/12)
« Normalement elle doit se synchroniser avec le tel, donc les activités auront le même nom ? Ou sinon une fenêtre à l'importation qui permet de choisir l'activité. » Aujourd'hui la montre ne connaît pas les activités du téléphone, seulement ses huit codes fixes ; lui envoyer la liste des activités relève de la liaison (lot 254, à y noter). Dans ce lot : à l'import d'un fichier de la montre, une fenêtre de l'application propose de choisir l'activité, parmi celles de la famille du code, présélectionnée sur l'activité de départ du calcul (« Voile » pour un wing) ; un import de plusieurs fichiers garde la présélection sans fenêtre (à trancher par le lot si la fenêtre gêne).
