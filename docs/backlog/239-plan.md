# Lot 239 : fichiers lus sans piège (plan du 29/11)

Ligne du lot dans `docs/BACKLOG.md` ; constats C1, C2, C3, E1, E2, B12, A24 (part fichiers) de l'audit (`docs/backlog/239-audit-gtracker.md`, rapports `~/.claude/plans/audit-gtracker-2611/noyau.md`, `enregistrement.md`, `memoire.md`, `atelier.md`). Code de référence : `D:\gong tracker\Gtracker` (lecture seule). Plan de l'agent `Plan`, relu par l'orchestrateur.

## Constat revérifié au commit ae2d40f

- Lecteur GPX : seul `isFinite` est testé (`core/gpxParser.ts`, vers 571 et 643).
- Lecteur FIT : bornes vérifiées mais (0, 0) gardé (`fitParser.ts`, vers 264), aucun plafond de points.
- `readSummaryPoint` (`library/sessionPlace.ts`) ne refuse pas (0, 0).
- Aucun contrôle de taille à l'import (`importer.ts`, `addSession.ts`).
- `sessionBundle.ts` cherche par expressions paresseuses (page figée possible sur un paquet piégé).
- Manifeste : `.gpx` seul, pas `application/gpx`.
- `SUMMARY_CALC_VERSION` vaut 25.

## Fichiers

- `src/core/geo.ts` (+ `geo.test.ts`) : `isTrackPosition`.
- `src/core/gpxParser.ts` (+ test) : filtre des positions, trois plafonds.
- `src/core/fitParser.ts` (+ test) : (0, 0) écarté, `MAX_FIT_RECORDS`, option `maxRecords`, drapeau `tooManyRecords`.
- `src/library/fitToGpx.ts` : refus avec sa raison au-delà du plafond, cadence gardée (fusion à la main).
- `src/library/sessionPlace.ts` : (0, 0) relu comme absent (départ et `record.place`).
- `src/library/record.ts` : seulement `SUMMARY_CALC_VERSION = 26` et sa ligne de commentaire.
- `src/library/reconcile.ts` : `exceedsListedSize`, `MAX_LISTED_FILE_MB`.
- `src/library/sessionBundle.ts` : recherche linéaire `elementsOf`.
- `src/hooks/sessionLibrary/addSession.ts`, `importer.ts` : plafond de 30 Mo ; un FIT trop gros refusé sans être lu.
- `src/hooks/sessionLibrary/incoming.ts`, `src/platform/incomingFile.ts` : `mark`, `tries`, `triesOf`, `MAX_INCOMING_TRIES = 2`.
- Tests : `incoming.test.ts`, `importer.fit.test.ts`, `addSession.test.ts`, `reconcile.test.ts`, `src/platform/nativeConstants.test.ts`, `src/platform/androidManifest.test.ts`.
- Android : `android/app/src/main/java/io/github/segneur/tracker/IncomingFilePlugin.java` (témoin `.essai`, `list` qui rend `tries`, `mark`, nettoyage des témoins orphelins), `android/app/src/main/AndroidManifest.xml` (motifs `.fit` et `.FIT`, `application/gpx` dans « Partager vers »).
- Banc : `outils/banc/fichier-recu.mjs` (faux greffon qui rend `tries` et accepte `mark`), un cas (0, 0) dans `outils/banc/imports.mjs` ou `outils/banc/nom-lieu.mjs`.

## Étapes

1. Repris de Gtracker tel quel : `isTrackPosition` (`src/core/geo.ts:49`), les trois plafonds du GPX (`gpxParser.ts:80-89`, contrôles vers 286, 297, 485) avec leurs tests chronométrés, `elementsOf` (`library/sessionBundle.ts:25-45`), `exceedsListedSize` (`library/reconcile.ts:67`).
2. Lecteur GPX adapté : Tracker range à part les points sans position (`timedPoints`, pour la muscu), ce que Gtracker n'a pas ; ce chemin reste tel quel pour les lat/lon non finies ; les points finis hors du globe ou en (0, 0) sont écartés quand la trace a d'autres positions valables (voir « Fichier entièrement sans position »). `parseGpxPath` (itinéraires) écarte de même.
3. Lecteur FIT : (0, 0) écarté et plafond repris (`fitParser.ts:58`, vers 281, 302-317) ; dans `fitToGpx`, refus fusionné à la main pour garder `cadenceSpm`.
4. `sessionPlace.ts`, puis `SUMMARY_CALC_VERSION` à 26 (carte, vignette, lieu et manœuvres d'une trace qui portait de tels points changent).
5. Plafond de 30 Mo dans `addSession.ts` (forme de Gtracker, `addSession.ts:129`) et `importer.ts` (`entry.size` testé avant de lire un FIT, Gtracker `importer.ts:237`).
6. Témoin de lecture côté Java (Gtracker `IncomingFilePlugin.java:63-81`, 188-244, 364-384, 457-469), puis `platform/incomingFile.ts` (règle 12), puis `incoming.ts`, fusionné à la main (pas de traduction dans Tracker, chemin `retry` gardé) : une lecture comptée avant `importEntries` ; à 2 lectures, fichier refusé avec un message et sa copie retirée.
7. Les lignes du manifeste et son test.
8. Hors du lot : la conversion du FIT en arrière-plan (`convertFit`), reportée au lot 245 avec le délai de la file de fond (C4).

Règles : 12 (témoin par `platform/`), 3 (plafonds = garde-fous du lecteur, constantes nommées dans leur module), 6 (un point écarté laisse un trou traité par `gapDistanceM`), 2 (même résultat à 1 Hz et à 5 Hz), 9 (rien de propre à une famille).

## Vérification

- Tests synthétiques : trois points (0, 0) en tête écartés ; (0 ; 3,9) et (43,5 ; 0) gardés ; latitude 200 et longitude 400 écartées ; point sans position toujours dans `timedPoints` ; même résultat à 1 et 5 Hz ; GPX piégé (65 attributs, 5 points imbriqués, 65 espaces de noms) refusé en moins de 50 ms, GPX honnête de 4 h à 5 Hz accepté ; FIT : (0, 0) écarté, `maxRecords + 1` lève `tooManyRecords` et `fitToGpx` refuse ; `readSummaryPoint` et `place` en (0, 0) relus absents ; `elementsOf` identique à l'ancienne expression, paquet de 10 000 ouvertures sans fermeture lu vite ; `exceedsListedSize` à la limite, import de plus de 30 Mo refusé, FIT trop gros non lu ; `incoming` : refus à 2 lectures, copie retirée, témoin remis à zéro après un verdict ; constantes Java relues par `nativeConstants.test.ts`, filtres du manifeste ; `gpxParser.corpus.test.ts` (copie gelée `src/test/gpxParser.legacy.ts`) sans point (0, 0), sinon exclu de la comparaison.
- Banc avant/après : `imports`, `import-fit`, `fichier-recu` (complété : refus dans le bandeau à 2 lectures), `nom-lieu` (complété : trace qui commence en (0, 0) garde son lieu et son nom), `vignettes`, `library`, `general`, `planning`, `muscu`.
- Android change : une APK, version montée avant la construction.
- Essais au téléphone (deux) : « Ouvrir avec » propose Tracker pour un `.fit` depuis Files de Google ; un fichier reçu qui fait tomber l'application est refusé avec un message au deuxième lancement (fichier piégé fabriqué par le banc).

## Tranché par l'orchestrateur (29/11)

- Conversion du FIT hors de l'écran : au lot 245, avec le délai de la file de fond.
- Plafonds : valeurs de Gtracker (64, 4, 64, 120 000 points, 30 Mo), en constantes nommées.
- Une session dont le nouveau résumé échoue garde l'ancien (`resummarize`, `recordWrites.ts`) : aucune session ne disparaît.
- `summaryFrozen` n'existe pas dans Tracker : rien à refiger.

## Fichier entièrement sans position (réponse de l'utilisateur du 29/11 : « comme aujourd'hui »)

Un fichier dont tous les points sont en (0, 0) ou hors du globe (tapis de course, salle) : `needsPlaceSearch` de Tracker les prévoit déjà (« salle, tapis »). Les écarter comme Gtracker laisserait ces fichiers sans aucun point : import refusé, et les sessions déjà rangées sans trace dans leur analyse. Retenu par l'utilisateur, parmi « comme aujourd'hui », « temps et cœur, sans carte » et « les refuser » : **un fichier sans aucune position valable est lu exactement comme aujourd'hui** ; le filtre ne s'applique qu'aux traces qui ont aussi de vraies positions.
