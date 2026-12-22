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

## Plan retenu (22/12)

**Nombre, réussite des manœuvres et vent : piste a**, calculés dans le résumé. **`pumpingShare` et `avgPowerW` : piste b** (le premier demande le `.imu`, le second le revêtement et la charge) : écrits par l'analyse, jamais gardés quand le calcul ou les réglages ont changé.

1. `sailing/sailingSession.ts` : sortir de l'étape 3 (`analyzeSailingWind`) les deux passes de classement (vent retenu, première passe, courbe du vent, seconde passe) en une fonction que l'analyse et le résumé appellent toutes les deux ; aucun chiffre de l'analyse ne bouge (`sailingAnalysisFrozen.test.ts` vert sans y toucher). Le résumé n'appelle ni la polaire du graphe, ni la VMG, ni les bornes de couleur, ni ce qui ne sert pas aux cinq chiffres.
2. `library/summary.ts` : en voile, `maneuverCount` (réussis, ratés, indécis), `maneuverResults` et `windDirDeg` (arrondi et ramené dans [0 ; 360[ comme `SailingModule.tsx`) ; absents sans vent retenu, comme aujourd'hui. Seuil par `resolveSailingThresholds` (bateau compris), même allure et même trace enrichie que l'analyse. Nouvelle option `windDeg` (vent saisi), lue dans `analysis.windDeg` par `summaryOptions`.
3. Empreinte `summaryOptionsKey` : le vent saisi, en voile seulement et seulement s'il l'est (l'empreinte des autres sessions ne change pas) ; attention aux places déjà prises. `applyRecordPatch` : un vent saisi changé en voile refait le résumé.
4. `SailingModule.tsx` n'écrit plus ces trois champs ; ils quittent `ANALYSIS_SUMMARY_FIELDS` et `RecordPatch`, donc la fusion (`recordMerge.ts`) les prend avec le reste du résumé.
5. `pumpingShare` et `avgPowerW` : l'analyse écrit avec eux une marque de ce dont ils sortent (version du calcul et empreinte des réglages de la fiche) ; `withSummary` ne les garde que si la marque vaut encore pour le nouveau résumé. Piège à tester : après « Enregistrer la session » d'un seuil changé, l'analyse écrit sa valeur neuve AVANT que le résumé refait n'arrive ; elle doit survivre. Anciennes valeurs sans marque : `avgPowerW` gardé si l'empreinte n'a pas changé (la version 30 ne touche pas le vélo), `pumpingShare` écarté (le lot 319 a changé la part de vol).
6. `SUMMARY_CALC_VERSION` 30, motif dans le commentaire ; `summaryFrozen.test.ts` relevé : seules la version et, en voile, les trois champs neufs changent.

Mesure : durée ajoutée au résumé d'une voile de 2 h à 1 Hz, et d'une longue trace à 5 Hz, sur le poste.

## Fait (22/12)

- Résumé et analyse passent par les mêmes fonctions (`sailingWindAndManeuvers`, sorties des étapes de `sailing/sailingSession.ts`). Sceaux dans `library/summarySeals.ts` : ils contiennent les valeurs qu'ils garantissent, parce qu'une version ancienne de l'application réécrit les valeurs sans toucher au sceau. Vent et manœuvres démentis par leur sceau : résumé à refaire ; pumping et puissance démentis : ni montrés, ni gardés.
- Correction après relecture, entre deux appareils : le sceau du pumping et de la puissance ne contient que ce dont ils dépendent (seuil, allure imposée, vélo ; pas le vent saisi, qui faisait tomber un pumping encore bon), et il voyage avec sa valeur, même quand elle est restée la même. Un réglage changé (poids du vélo, seuil, foil, charge) emporte la valeur refaite avec lui : l'autre appareil la refusait, puis perdait la sienne à son recalcul. Reste voulu : si les deux appareils n'ont pas le même seuil d'activité, la valeur reçue y est « — » jusqu'à l'ouverture de l'analyse, jamais fausse.
- Ajout au plan : un poids du vélo changé refait aussi le résumé (la puissance scellée aux nouveaux réglages serait sinon restée « — » jusqu'au lancement suivant).
- Mesure sur le poste, vent et manœuvres seuls : 26 ms pour 2 h à 1 Hz (résumé entier 49 ms), 275 ms pour 2 h à 5 Hz (400 ms), 552 ms pour 4 h à 5 Hz (796 ms) ; vraies sorties : 2 à 34 ms.
- Contrôle sur une copie des 19 vraies sorties de voile : résumé et analyse égaux partout ; 12 fiches portaient un vent absent ou périmé, ou d'anciennes manœuvres.
- Reste à trancher par l'utilisateur : la phrase « Réussite connue des sessions rouvertes dans l'analyse depuis la version 0.3.5 : n sessions à rouvrir » (Statistiques), devenue fausse ; ce qui manque maintenant est un vent.
- Gtracker (lecture seule, commit 373023a) : même défaut, `ANALYSIS_SUMMARY_FIELDS` (`src/library/record.ts:214`) et `withSummary` (`src/library/summaryOptions.ts:209`) y gardent aussi vent, manœuvres et pumping d'un ancien calcul (calcul 23).
