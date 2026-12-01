# 263b · Test guidé de VO2 max : demi-Cooper (6 min) ou Cooper (12 min)

Demande de l'utilisateur du 01/12 (« programmer un test de Cooper ou demi-Cooper dans les tests possibles pour VO2 max »), suite du 263a (commit 04a33b5). Opus/high. Étude et choix d'origine : `docs/backlog/263-vo2max-etude.md` ; souhait du 28/10 (`docs/backlog/29-tests-guides-vma.md`) : une VMA n'a de sens que sur du plat, dur et roulant, et un résultat douteux doit être signalé.

## Choix tranchés par l'orchestrateur le 01/12 au soir (l'utilisateur dormait), à confirmer par lui

1. Une seule case « VO2 max » dans la rangée Test d'Enregistrer ; la durée, 6 min (défaut) ou 12 min, se choisit dans la carte du test et sur la page du protocole. Raison : cinq cases seraient serrées sur téléphone.
2. Départ : échauffement minuté (8 min, réglable ; guidé sur la FC si la ceinture est là, comme le test de FC max) qui enchaîne seul sur l'effort, avec un bouton « Partir maintenant » pour avancer le départ. Raison : le téléphone reste en poche, comme au test de FC max.
3. Pente : la distance est toujours ramenée au plat (`core/aerobicCost.ts`), et au-delà d'un D+ de l'effort (repère dans le protocole, règle 3), la mention « terrain vallonné, résultat moins sûr ». Raison : le souhait du 28/10 (signaler un résultat douteux).

Autres choix techniques (plan) : pas de récupération mesurée, le test finit avec l'effort ; pas de VO2 si l'effort n'est pas allé au bout ; ceinture facultative ; pas de graphique « En image » sur la page du protocole ; FC max du test affichée sans « Retenir » ; la séance du test ne compte pas dans les voies A et B (`vo2ReadingOf('run-test')` vaut déjà null) ; le test prime 120 jours (`VO2_RULES.testDays`).

## Plan (agent Plan, 01/12)

Contexte : `vo2maxEstimate` (`library/statsLevel.ts`) attend déjà `tests: Vo2Test[]`, prioritaire pendant `VO2_RULES.testDays`, jamais rempli (`useSportLevel`, `StatsLevelPanel`). La machine du test de FC max (`recording/fitnessTest.ts`) ne connaît que la rampe (attente, échauffement, rampe, récupération, fini ; paliers ; `SessionTest` ; identifiant `'fc-max'`). `restingHrTest` tourne sans enregistreur ni GPS : pas un modèle.

Fichiers :
- `recording/fitnessTest.ts` : protocole en union `kind: 'rampe' | 'effort'` avec une part commune (échauffement guidé sur la FC, lissage, écarts entre bips, `fixGapS`) ; protocole `'vo2max'` : `effortChoicesS: [360, 720]`, `minuteS: 60`, formules par durée (6 min `{ leger: 3.5 }`, VO2 = 3,5 × VMA en km/h ; 12 min `{ cooperOffsetM: 504.9, cooperPerM: 44.73 }`, VO2 = (d − 504,9) / 44,73). `stepFitnessTest` : début commun sorti (premier point, temps actif, pause, trou), puis par phase ; phase `'effort'` : un signal à chaque minute de temps actif, fin à `effortS`, puis `'fini'`. `SessionTest` gagne `effortStartMs`, `effortEndMs`, `settings.effortS` (optionnels : fiches FC max inchangées). `readSessionTest`, `closeSessionTest` (effort interrompu → `'arret'`), `replayFitnessTest` (départ avancé respecté) suivent.
- `recording/signalTones.ts` : signaux `depart` (long), `minute` (court), `finEffort` (court, long, long double) ; `TEST_SIGNAL_LABEL`, `TEST_SIGNALS`.
- `core/aerobicCost.ts` : `flatEquivalentCum` y descend de `library/vo2Summary.ts` (réexporté) ; `vo2FromEffort(distanceM, effortS, formule)` pure.
- `running/fitnessTestResults.ts` : branche « effort » (fenêtre de l'effort : distance retenue `cumDist` hors pauses, distance ramenée au plat, D+, VMA, VO2 null si incomplet, FC max et moyenne). `SummaryTest` gagne `protocol`, `effortM`, `vo2`, `climbM` ; `summaryOfTest` ne jette plus un test sans ceinture.
- `library/summary.ts` : `gradesOf` remonte d'un cran pour servir au test ; pas de hausse de `SUMMARY_CALC_VERSION`.
- `library/record.ts` (`readSummaryTest`), `pages/SessionLibrary.tsx` : ligne « VO2 max 52 · 1 500 m en 6 min ».
- `library/stats.ts` : `StatSession.vo2Test` ; `library/statsLevel.ts` : `vo2TestsOf(sessions)`, texte « d'après le test demi-Cooper du 03/12, 1 500 m en 6 min » ; `hooks/useSportLevel.ts`, `components/StatsLevelPanel.tsx` le passent.
- Réglages des tests rangés par identifiant de test (`settings/activitySettings.ts`, `hooks/useSportSettings.ts`), `effortS` borné à 360 ou 720.
- `hooks/useFitnessTest.ts` : vue avec `effortS`, minute en cours, distance de l'effort ; action `startEffortNow()`. `recording/liveNotification.ts` : « Étape 3/6 » pendant l'effort.
- `pages/RecordingPage.tsx` : case « VO2 max » ; confirmation « sans ceinture » propre à la FC max. `components/FitnessTestCard.tsx` : avant le départ, 6 ou 12 min (`SegmentedControl`) et « piste ou route plate » ; pendant, « Effort · minute 3 sur 6 », décompte, distance, vitesse, FC, « Partir maintenant » pendant l'échauffement. `pages/FitnessTestPage.tsx` générique par identifiant de test ; `App.tsx` route `/fractionne/tests/vo2max` ; `pages/TestsPage.tsx` tuile « VO2 max » ; `components/FitnessTestPanel.tsx` branche « effort » ; `pages/LandModule.tsx` passe `grades`.

Ordre : 1 machine et sons (FC max strictement neutre) ; 2 réglages par test ; 3 hook, notification, reprise ; 4 résultats, résumé, fiche, ligne de bibliothèque ; 5 Profil et Statistiques ; 6 écrans ; 7 banc.

Tests : `fitnessTest.test.ts` (signaux identiques à 1 Hz et 5 Hz : debut, depart, 5 × minute, finEffort ; pause qui repousse la fin sans bip ; trou qui compte ; départ avancé ; rejeu = direct ; aller-retour de `readSessionTest`, fiches FC max identiques) ; `fitnessTestResults.test.ts` (1 500 m en 6 min → 52,5 ; 2 400 m en 12 min → 42,4 ; interrompu → null ; côte ramenée au plat ; 1 Hz = 5 Hz) ; `aerobicCost.test.ts`, `record.test.ts`, `statsLevel.test.ts` (le test prime 120 jours, plus au 121e) ; `liveNotification` ; `useRecorder.resume.test.ts` (test repris après coupure).

Banc : nouveau `outils/banc/test-vo2.mjs` sur le modèle de `test-fcmax.mjs` (tuile, page, « Lancer », rangée Test, rejeu ×10 d'une course plate à 15 km/h : suite des `[test]`, bips, onglet test 52,5, ligne « Niveau » « d'après le test demi-Cooper »), noté dans `outils/banc/SCRIPTS.md` ; à rejouer : `test-fcmax` (neutre), `test-fcrepos`, `niveau`, `profil`, `tailles` (nouvelle page ajoutée).

Au téléphone, un seul essai : un demi-Cooper réel sur piste ou route plate (bips écran éteint, pause qui arrête le chrono, VO2 crédible face aux 33 à 38 de l'étude).

## Choix techniques pris en codant (02/12)

- Terrain vallonné : au-delà de 10 m de D+ par km d'effort (`hillyClimbMPerKm`, 1 % de montée moyenne), D+ tiré des pentes qui ramènent au plat ; sans altitude, ni D+ ni mention.
- Effort lu sur la trace : sa durée exacte de temps actif depuis son départ (pauses ôtées, trous comptés, dernier pas coupé au prorata) ; VO2 seulement si le guidage l'a mené au bout (`endReason` « auto »).
- « Partir maintenant » demande confirmation (un appui de poche ne lance pas l'effort) ; la durée (6 ou 12 min) se choisit par un bouton glissant sur la carte et une liste sur la page du protocole.
- Ligne de bibliothèque et Profil : VO2 sans décimale (« VO2 max 53 · 1501 m en 6 min ») ; onglet « test » : une décimale.
- Bancs `test-fcmax` et `test-fcrepos` : la liste des tests attendue gagne « VO2 max » ; `tailles` gagne la page du protocole.
