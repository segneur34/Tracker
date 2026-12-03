# 258 : une table européenne de FC de repos ? (recherche du 03/12/2026)

Question : trouver, pour situer la FC de repos par âge et sexe, une table européenne en centiles à la place de la table américaine NHANES (`src/library/restingHrNorms.ts`).

Réponse courte : **aucune table européenne d'adultes avec 11 centiles par âge et sexe n'a été trouvée en accès libre.** La plus utilisable est une table néerlandaise de FC à l'ECG, mais elle ne donne que 3 valeurs par case (2e, 50e, 98e centile).

## Vérification de notre table NHANES

Relue dans le rapport officiel (https://www.cdc.gov/nchs/data/nhsr/nhsr041.pdf, tables 2 et 3, téléchargé et lu le 03/12) : trois cases contrôlées, toutes identiques à notre fichier.

- Hommes 20–39 ans : 47, 50, 52, 55, 61, 69, 76 (puis 84, 89, 95, 101) : conforme.
- Femmes 20–39 ans : 52, 55, 57, 60, 66, 74, 82, 89, 95, 99, 104 : conforme.
- Femmes 60–79 ans : 52, 54, 56, 59, 64, 70, 78, 86, 92, 96, 102 : conforme.
- Mesure NHANES : pouls assis, compté après environ 4 minutes de repos, personnes sans maladie ni médicament qui change le pouls.

## Candidats européens

| Candidat | Population | Mesure | Ce qui est publié | Accès | Verdict |
|---|---|---|---|---|---|
| Rijnbeek et al. 2014, J Electrocardiol 47:914-921 (DOI 10.1016/j.jelectrocard.2014.07.022 ; texte : https://hdl.handle.net/1887/117357 ; site normalecg.org) | Pays-Bas, 13 354 ECG « cardiologiquement sains » de 4 études (dont Rotterdam), 16–90 ans, 55 % d'hommes | ECG 12 dérivations au repos ; le texte ne précise pas la position ni la durée de repos | Médiane, 2e et 98e centile, par tranche de 10 ans et par sexe | Libre | **Le plus utilisable**, mais 3 valeurs seulement |
| HUNT (Norvège), Hansen et al. 2026, Front Cardiovasc Med 13:1752910 (DOI 10.3389/fcvm.2026.1752910) | Nord-Trøndelag, environ 47 000 adultes, 20–101 ans | Assis, tensiomètre oscillométrique Dinamap, 3 mesures espacées d'1 min après 2 min de repos assis ; moyenne des 2e et 3e | Moyennes seulement : 73,8 ± 11,6 bpm (âge moyen 44,6 ans) ; 74 bpm femmes, 70 bpm hommes. Pas de centiles par âge | Libre | Pas de table |
| HUNT3 Fitness (même région) | Sous-étude de condition physique | Couché 10 min, la FC la plus basse (ECG 3 points) ; dit par une recherche, non vérifié dans l'article | Aucune table de FC de repos trouvée | Non trouvé | Mesure la plus proche de la nôtre, mais rien à recopier |
| Tromsø (Norvège), Sharashova 2015, Int J Epidemiol 44:1007 | 30 699 personnes de 30–89 ans, 1986–2007 | Tensiomètre automatique Dinamap (selon une thèse liée ; non confirmé pour l'article) | Moyennes ajustées à l'âge : hommes 73,4 (1986) à 64,7 bpm (2007), femmes 78,3 à 66,4 bpm. Pas de table par âge lue | Article libre en partie, texte non obtenu (403) | Pas de table ; montre que la FC de repos baisse avec les décennies |
| UK Biobank | Royaume-Uni, environ 500 000 personnes | Tensiomètre automatique, moyenne de 2 lectures | Aucune table de centiles publiée trouvée (travaux sur la mortalité seulement) | Données sur demande | Pas de table |
| Lifelines (Pays-Bas) | 153 793 personnes | ECG de 10 s | Valeurs de référence de la variabilité (RMSSD) seulement, pas la FC | Libre | Hors sujet |
| Copenhagen City Heart Study | Danemark | ECG « casual » | Aucune table par âge et sexe trouvée (thèse de Jensen 2020 pas ouverte) | Non trouvé | Pas de table |
| SHIP / Gutenberg / KORA (Allemagne) | Adultes | Oscillométrie ou ECG | Rien en centiles de FC adulte (KORA : fréquence respiratoire ; KiGGS : enfants) | | Pas de table |
| Constances (France) | | | Rien trouvé en ligne | | Pas de table |
| Étude 2024 de Heart, FC ambulatoire 50–65 ans (DOI 10.1136/heartjnl-2023-323681) | Adultes européens | ECG de 24 h, pas du repos | Centiles pour 50–65 ans seulement ; page refusée (403), non lue | | Mauvaise mesure |

## Chiffres relevés : table néerlandaise (Rijnbeek 2014, tableau 2)

FC en bpm : médiane (2e centile, 98e centile).

| Tranche | Hommes | Femmes |
|---|---|---|
| 16–19 | 73 (49, 107) | 72 (47, 105) |
| 20–29 | 65 (45, 94) | 67 (48, 98) |
| 30–39 | 65 (46, 95) | 66 (47, 95) |
| 40–49 | 66 (47, 95) | 67 (47, 90) |
| 50–59 | 67 (48, 94) | 69 (52, 94) |
| 60–69 | 67 (48, 95) | 71 (53, 94) |
| 70–79 | 67 (50, 99) | 72 (55, 98) |
| 80–89 | 74 (40, 97) | 72 (50, 102) |

Limites : les 80–89 ans sont peu nombreux (145 personnes) ; seuls les « sains » sans hypertension traitée ni diabète sont gardés ; 25,8 % de l'échantillon a 30–39 ans (3 452 personnes).

## Comparaison avec NHANES à 30–39 ans

NHANES n'a qu'une tranche 20–39 ans (en bpm). Colonne néerlandaise : 30–39 ans.

| | NHANES hommes 20–39 | Pays-Bas hommes 30–39 | NHANES femmes 20–39 | Pays-Bas femmes 30–39 |
|---|---|---|---|---|
| Bas (2,5e NHANES / 2e NL) | 50 | 46 | 55 | 47 |
| Médiane | 69 | 65 | 74 | 66 |
| Haut (97,5e NHANES / 98e NL) | 95 | 95 | 99 | 95 |

Lecture : à la médiane, les Néerlandais sont plus bas de 4 bpm (hommes) et de 8 bpm (femmes). Le bas de la fourchette est plus bas de 4 (hommes) et de 8 (femmes). Le haut est quasi identique. Une FC de 55 bpm est donc plutôt dans les 10 % les plus bas avec NHANES (homme : 10e centile = 55), mais dans les 25 % les plus bas environ avec les chiffres néerlandais (médiane 65, 2e centile 46 : on ne peut pas dire plus sans les centiles intermédiaires).

Ces écarts s'expliquent en partie par la mesure : NHANES est un pouls compté assis ; un ECG au repos donne souvent quelques bpm de moins, et couché de plus encore. Les Norvégiens (HUNT, assis au tensiomètre) sont à 70 (hommes) et 74 bpm (femmes) en moyenne, tous âges de 20 à 101 ans : proches de NHANES, donc loin des Néerlandais.

## Quelle référence ressemble le plus à notre test (allongé, le matin, ceinture) ?

- Par la mesure : la table néerlandaise (ECG au repos, probablement allongé, mais le texte ne le dit pas) et HUNT3 Fitness (couché 10 minutes, valeur la plus basse) sont les plus proches ; NHANES, HUNT, Tromsø et UK Biobank sont des mesures assises.
- Aucune ne mesure « le matin au réveil » : notre valeur reste, au mieux, un peu plus basse que celles de ces tables.

## Recommandation

1. Ne pas remplacer NHANES : aucune table européenne ne donne les 11 centiles par âge et sexe, et un calcul à 3 points (2e, 50e, 98e) ferait perdre la finesse du rang.
2. Garder NHANES et laisser le décalage `restHrTableOffsetBpm` (déjà prévu dans `restingHrRank`) : avec la table néerlandaise comme repère, un décalage de l'ordre de moins 4 bpm pour les hommes et moins 8 bpm pour les femmes à 30–39 ans correspondrait à une mesure allongée. À valider : c'est un ordre de grandeur lu sur deux médianes, pas une mesure ; la différence de population (Pays-Bas contre États-Unis) et celle de méthode (ECG contre pouls assis) ne se séparent pas.
3. Si l'utilisateur tient à une source européenne : la table néerlandaise peut servir à situer seulement « sous la médiane » / « sous le 2e centile » (3 repères), avec la mention de sa mesure. Cela demande de décider si 3 repères suffisent.
4. Piste pour plus tard : demander les centiles de FC de repos aux équipes de HUNT3 Fitness ou de Rijnbeek (normalecg.org donne les valeurs en courbes continues, non lues ici).

Non vérifié : pages refusées (403 ou vérification de navigateur) pour Tromsø, Heart 2024 et PubMed.
