# 323 · Voile : vent et manœuvres périmés dans le résumé après un recalcul

Trouvé le 22/12 en vérifiant la 1.1.11 sur une copie des vraies sorties. Inscrit en tête d'Ensuite avec l'accord de l'utilisateur. Petit, Opus/high (calcul et fiches : relecture obligatoire).

## Constat

- Cinq chiffres du résumé d'une fiche ne sont pas calculés depuis le GPX mais recopiés par l'analyse ouverte : `ANALYSIS_SUMMARY_FIELDS` (`src/library/record.ts:404` : `maneuverCount`, `maneuverResults`, `pumpingShare`, `windDirDeg`, `avgPowerW`). `withSummary` (`src/library/summaryOptions.ts:246`) les garde tels quels quand le résumé est refait.
- Quand le calcul change (`SUMMARY_CALC_VERSION`), ou un réglage qui le change, le résumé dit donc « à jour » avec des valeurs de l'ancien calcul, jusqu'à la prochaine ouverture de l'analyse.
- Vu : wing du 09/11/2026 (`2026-11-09_14-31-43_wingfoil`), résumé recalculé en version 29 : `windDirDeg` 123 ; l'analyse affiche 131°, et le résumé prend 131 dès qu'elle est ouverte. Les manœuvres (6 empannages sur 10) et leur nombre n'y changent pas.
- Où cela se voit : Statistiques › réussite des manœuvres (`StatisticsPage.tsx:486`) et l'image de partage d'une session dont l'analyse n'est pas ouverte (`shareStats.ts:144-150`). Le vent n'apparaît nulle part ailleurs.

## À décider dans le plan (choix technique, pas une question à l'utilisateur)

- **Piste a, préférée** : calculer nombre et réussite des manœuvres et vent dans le résumé, par la même chaîne pure que l'analyse (`sailing/sailingSession.ts`), dans le fil de fond. Un seul chiffre partout, sans ouvrir l'analyse. À mesurer : durée par session sur téléphone (longue voile), et les entrées à retenir (vent saisi, seuil, allure imposée, foil).
- **Piste b, repli** : garder l'écriture par l'analyse, mais y joindre la version du calcul et les réglages ; périmés, ces champs ne sont plus lus (« — » et « ouvrir l'analyse »), jamais montrés faux.
- `pumpingShare` demande le fichier `.imu` et `avgPowerW` (vélo) le poids et la charge : dire pour chacun s'il suit la piste a ou b.

## Tests

- Une session dont le résumé porte d'anciennes manœuvres et un ancien vent, recalculée : les nouvelles valeurs (piste a) ou aucune (piste b), jamais les anciennes ; doit échouer sur le code d'aujourd'hui.
- Résumé et analyse donnent le même vent et les mêmes manœuvres sur les traces synthétiques de voile, à 1 Hz et à 5 Hz, vent saisi compris.
- La fusion de deux fiches (`recordMerge.ts:25`, `MANEUVER_FIELDS`) ne fait pas revenir une valeur périmée.

## Vérification

`npm run verif` ; relecture ; banc `statistiques`, `partage`, `general`, `brouillon-voile` ; contrôle sur une copie des vraies sorties de voile (16 au 22/12), jamais sur le dossier de l'utilisateur. Augmente `SUMMARY_CALC_VERSION` si la piste a est retenue. Même défaut probable dans Gtracker : le vérifier en lecture seule et le noter.
