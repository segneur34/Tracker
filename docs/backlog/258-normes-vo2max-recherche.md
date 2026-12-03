# 258 : normes de VO2 max, recherche d'une référence européenne

Recherche du 03/12/2026. Question : remplacer ou compléter les centiles FRIEND (`src/running/vo2maxNorms.ts`) par une référence européenne, HUNT3 d'abord.

## 1. Sources

- HUNT3 : Loe H, Rognmo Ø, Saltin B, Wisløff U. Aerobic capacity reference data in 3816 healthy men and women 20-90 years. PLoS One 2013;8(5):e64319. https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0064319 (texte lu en XML : https://journals.plos.org/plosone/article/file?id=10.1371/journal.pone.0064319&type=manuscript).
- FRIEND 2022 : Kaminsky LA et al., Mayo Clin Proc 2022;97(2):285-293, doi 10.1016/j.mayocp.2021.08.020. Le texte d'origine (mayoclinicproceedings.org, ResearchGate, PMC) a refusé l'accès (403) : je n'ai pas pu lire la table à la source. Je me suis appuyé sur deux reprises secondaires qui concordent entre elles : https://vo2maximizer.com/norms/ et https://en.wikipedia.org/wiki/VO2_max (qui cite Kaminsky 2022). Elles donnent les centiles 10 à 90 par pas de 10, pas les 5 et 95.
- FRIEND 2015 (ancienne version, tapis) : Kaminsky et al., Mayo Clin Proc 2015, hommes 20-29 : médiane 48,0 (relevé par recherche, non relu à la source).

## 2. Ce que contient vraiment l'article HUNT

- Mesure : VO2 max sur tapis, protocole individualisé, analyseur de gaz Cortex MetaMax II, critère d'épuisement ou plateau de VO2. Norvégiens (Nord-Trøndelag), tests de 2006 à 2008. 3 816 tests jugés valides (titre : 1 929 hommes, 1 881 femmes) ; les tableaux portent sur 3 678 personnes.
- Exclus : cancer, maladie cardiovasculaire, maladie pulmonaire obstructive, traitement contre la tension. Volontaires : 5 633 sur 12 609 éligibles des trois communes, donc un biais de sélection vers les gens en forme.
- Le tableau utile est le **Tableau 2** (« Physiological variables ... stratified by sex and age groups »). Colonnes : moyenne ± écart-type, par sexe et par tranche de 10 ans, pour la VO2 max en L/min, en ml/kg/min et en ml/kg^0,75/min, plus fréquence cardiaque, charge, etc. Le Tableau 1 donne les moyennes de tout l'échantillon.
- **Il n'y a aucun centile ni catégorie dans l'article** : seulement moyenne et écart-type. Dernière tranche : « 70 ans et plus » (pas de 70-79 ni de 80-89 séparés). Rien pour moins de 20 ans.

## 3. Chiffres HUNT relevés (ml/kg/min, moyenne ± écart-type, Tableau 2)

| Tranche | Hommes (n) | Hommes | Femmes (n) | Femmes |
|---|---|---|---|---|
| 20-29 | 199 | 54,4 ± 8,4 | 215 | 43,0 ± 7,7 |
| 30-39 | 324 | 49,1 ± 7,5 | 359 | 40,0 ± 6,8 |
| 40-49 | 526 | 47,2 ± 7,7 | 493 | 38,4 ± 6,9 |
| 50-59 | 466 | 42,6 ± 7,4 | 428 | 34,4 ± 5,7 |
| 60-69 | 300 | 39,2 ± 6,7 | 240 | 31,1 ± 5,1 |
| 70 et + | 76 | 35,3 ± 6,5 | 53 | 28,3 ± 5,2 |
| Tous | 1 929 | 45,4 ± 8,9 | 1 881 | 37,0 ± 7,5 |

## 4. Vérification de nos centiles FRIEND

Reprise secondaire de Kaminsky 2022 (médianes) comparée à notre fichier :

| Case | Notre fichier | Reprise 2022 | Écart |
|---|---|---|---|
| Hommes 20-29, médiane | 45,4 | 46,5 | -1,1 |
| Hommes 30-39, médiane | 38,6 | 39,7 | -1,1 |
| Hommes 40-49, médiane | 34,8 | 35,3 | -0,5 |
| Hommes 50-59 / 60-69 / 70-79 / 80-89 | 29,4 / 24,4 / 20,6 / 17,7 | 29,2 / 24,6 / 20,6 / 17,6 | de -0,2 à +0,2 |
| Femmes 20-29, médiane | 35,6 | 36,6 | -1,0 |
| Femmes 30-39, médiane | 28,3 | 28,3 | 0 |
| Femmes 40-49 / 50-59 / 60-69 / 70-79 / 80-89 | 25,9 / 23,1 / 19,4 / 17,1 / 15,1 | 25,7 / 22,9 / 19,6 / 17,2 / 15,4 | de -0,3 à +0,3 |

Conclusion : concordance proche (écarts de 1 ml/kg/min ou moins) mais pas exacte. Trois cases (hommes 20-29 et 30-39, femmes 20-29) sont plus basses d'environ 1 dans notre fichier. Cause inconnue : fitnessnorms.com, notre source, peut avoir repris une autre version ou fait une faute de recopie. Je n'ai pas pu lire la table originale pour trancher, et les colonnes 5 et 95 de notre fichier ne se comparent pas (les reprises s'arrêtent à 10 et 90). À vérifier à la source si on garde FRIEND. Au centile 10 et 90 les reprises donnent par exemple hommes 20-29 : 28,6 et 58,6.

## 5. Écart HUNT contre FRIEND (HUNT moyenne ≈ médiane, FRIEND médiane de notre fichier)

| Tranche | Hommes HUNT / FRIEND | Écart | Femmes HUNT / FRIEND | Écart |
|---|---|---|---|---|
| 20-29 | 54,4 / 45,4 | +9,0 | 43,0 / 35,6 | +7,4 |
| 30-39 | 49,1 / 38,6 | +10,5 | 40,0 / 28,3 | +11,7 |
| 40-49 | 47,2 / 34,8 | +12,4 | 38,4 / 25,9 | +12,5 |
| 50-59 | 42,6 / 29,4 | +13,2 | 34,4 / 23,1 | +11,3 |
| 60-69 | 39,2 / 24,4 | +14,8 | 31,1 / 19,4 | +11,7 |
| 70 et + | 35,3 / 20,6 (70-79) | +14,7 | 28,3 / 17,1 (70-79) | +11,2 |

HUNT est donc nettement plus haut que FRIEND : 9 à 15 ml/kg/min sur la médiane. Un homme de 35 ans à 50 se situe vers le centile 55 dans HUNT (z = +0,12 si on suppose la loi normale), alors que la table FRIEND de notre fichier le place au-delà du 75e.

Pourquoi un tel écart (lecture, non démontrée) : FRIEND regroupe des gens venus passer un test en laboratoire ou en clinique, « apparemment sains » mais souvent sédentaires ou à risque ; HUNT est un échantillon de population volontaire, en bonne santé vérifiée, dans une région norvégienne active, avec un critère de test maximal strict. Ce ne sont pas les mêmes gens : HUNT n'est pas « plus exigeante » seulement par la géographie.

## 6. Autres références européennes

- SHIP (Allemagne, Poméranie) : Koch B et al., Eur Respir J 2009;33:389-397, doi 10.1183/09031936.00074208. Ergocycle, volontaires de la population générale, valeurs de référence par régression sur quantiles (limites basses et hautes). Sur ergocycle la VO2 max est plus basse que sur tapis (environ 10 à 15 %, ordre de grandeur général, non relevé ici) : non comparable directement à nos valeurs de course. Un commentaire de Neder (ERJ 2009;34:287) juge ces valeurs plus hautes que celles de personnes âgées sédentaires. Âges et effectifs non relus.
- Études suédoises (Åstrand, etc.) : non relevées ici. Anciennes, ergocycle, petits effectifs.
- Je n'ai relevé aucune autre table européenne sur tapis avec centiles lisibles dans cette recherche.

## 7. Produire des centiles 5/25/50/75/95 depuis HUNT

HUNT ne donne que moyenne et écart-type. On peut calculer moyenne + z × écart-type, avec z = -1,645 / -0,674 / 0 / +0,674 / +1,645. Réserve : hypothèse de loi normale ; la VO2 max est souvent un peu asymétrique (queue haute) et les extrêmes (5 et 95) sont les moins fiables ; l'effectif de 20-29 ans, 70+ ans est petit (76 hommes, 53 femmes à 70+). Résultat calculé :

| Tranche | Hommes 5 / 25 / 50 / 75 / 95 | Femmes 5 / 25 / 50 / 75 / 95 |
|---|---|---|
| 20-29 | 40,6 / 48,7 / 54,4 / 60,1 / 68,2 | 30,3 / 37,8 / 43,0 / 48,2 / 55,7 |
| 30-39 | 36,8 / 44,0 / 49,1 / 54,2 / 61,4 | 28,8 / 35,4 / 40,0 / 44,6 / 51,2 |
| 40-49 | 34,5 / 42,0 / 47,2 / 52,4 / 59,9 | 27,0 / 33,7 / 38,4 / 43,1 / 49,8 |
| 50-59 | 30,4 / 37,6 / 42,6 / 47,6 / 54,8 | 25,0 / 30,6 / 34,4 / 38,2 / 43,8 |
| 60-69 | 28,2 / 34,7 / 39,2 / 43,7 / 50,2 | 22,7 / 27,7 / 31,1 / 34,5 / 39,5 |
| 70 et + | 24,6 / 30,9 / 35,3 / 39,7 / 46,0 | 19,7 / 24,8 / 28,3 / 31,8 / 36,9 |

Ce qui manque : moins de 20 ans (rien dans HUNT), 70-79 et 80-89 séparés (une seule tranche « 70 et plus », dont l'âge moyen est proche de 73 ans ; la prolonger au-delà de 80 serait trop optimiste), centiles réels. Il faudrait garder l'ancienne règle : avant 20 ans la première tranche, après 70 la dernière (ou compléter les 80 ans et plus par FRIEND, au prix d'un raccord brutal : écart de 15 en FRIEND contre HUNT).

## 8. Recommandation

- HUNT est une bonne référence européenne, publiée en accès libre et mesurée sur tapis, donc comparable à la VO2 max affichée. Mais elle décrit des Norvégiens volontaires et en bonne santé, pas « les gens de son âge » en général : l'utilisateur apparaîtra plus bas qu'avec FRIEND, de façon systématique (9 à 15 points de médiane). Le dire dans l'application (« référence : adultes norvégiens en bonne santé, HUNT3 »).
- Option simple : remplacer FRIEND par HUNT calculé en loi normale (section 7), tranches 20-29 à 70+, avec la mention de l'hypothèse. À proposer à l'utilisateur de choisir entre les deux références plutôt que de les mélanger, et de ne pas raccorder HUNT et FRIEND au-delà de 70 ans.
- À faire en parallèle quel que soit le choix : recontrôler les trois cases de notre FRIEND qui s'écartent d'environ 1 (section 4) en obtenant la table de Kaminsky 2022 à la source.
