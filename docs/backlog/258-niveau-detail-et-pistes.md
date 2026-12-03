# 258 : Profil › « Niveau » : le détail de chaque part, des pistes pour progresser et un graphe pour se situer

## Tel que noté (28/11, 22 h 51)

« TRACKER du détail pour le score santé. Proposer des pistes d'amélioration si on clique sur un item avec des graphes de positionnement. »

## Où

Profil, ligne « Niveau » (note de niveau sportif sur 100 du lot 230, « à valider ») : `src/components/SportLevelLine.tsx` et `.css`, calcul dans `src/library/sportLevel.ts` (`LEVEL_RULES`), lu par `src/hooks/useSportLevel.ts` ; la part « forme pour l'âge » arrive chiffrée de `src/library/statsLevel.ts` (onglet « niveau » de Statistiques, `StatsLevelPanel.tsx`), les tables de FC de repos de `src/library/restingHrNorms.ts`. « Score santé » est compris comme cette note (aucun autre score de ce genre dans l'application) : à confirmer d'un mot si ce n'est pas elle.

## Aujourd'hui (vérifié le 29/11)

Repliée, la ligne montre la note, le palier et l'échelle des paliers ; dépliée, les trois parts (efforts 50 %, régularité 30 %, forme pour l'âge 20 %) et ce dont elles viennent. Une part ne s'ouvre pas : rien ne dit quoi faire pour la faire monter, ni où l'on se situe parmi les gens du même âge.

## Voulu

Toucher une part ouvre son détail :
- ce qui la compose, chiffré (minutes d'effort par semaine sur 6 semaines, jours actifs sur 12 semaines, temps du 5 km, FC de repos…) ;
- des pistes concrètes pour la faire monter, tirées du calcul lui-même (par exemple « 2 jours actifs de plus par semaine : +6 points », « un 5 km chronométré donnerait une forme mesurée et lèverait le plafond de 74 ») ;
- un graphe de positionnement : où l'on se situe sur la courbe des gens du même âge et du même sexe (FC de repos, 5 km, 10 km, sortie à vélo), ou sur l'échelle de la part (efforts, régularité), avec son point et les paliers.

## Pourquoi

Une note seule ne dit pas comment progresser ; l'utilisateur veut un objectif lisible et motivant.

## Questions et points à trancher

- Planche d'abord (lot qui change ce que l'utilisateur voit) : la ligne dépliée, une part ouverte au téléphone, le graphe de positionnement.
- Les pistes sont des calculs (gain de points d'un changement), jamais des conseils de santé ou d'entraînement ; un mot de prudence comme celui du test de FC max si une piste propose un effort.
- La question Q75 (« des efforts que tu fais exprès ») porte sur le même calcul : la trancher avant.
- Dépend du lot 230 (note elle-même), encore à valider.

## Étude et choix de l'utilisateur (03/12)

Étude en lecture seule du 03/12 : note dans `library/sportLevel.ts` (efforts 50 %, régularité 30 %, forme pour l'âge 20 %), forme située sur FRIEND 2022 (`running/vo2maxNorms.ts`) et NHANES (`library/restingHrNorms.ts`). Découpage : 258a mise en gras (morceaux « forts » dans la preuve de chaque part, petit, Sonnet/medium) ; 258b calcul (séparer « sessions → entrées » et « entrées → note » ; une piste = la note recalculée avec une entrée changée, gains de moins d'1 point tus, « au maximum » pour une part pleine ; Opus/high) ; 258c écran (planche d'abord, Opus/high).

Choix du 03/12 :
- se situer : une barre de 0 à 100, lue en « % de la population » (« mieux que 72 % des hommes de 30 à 39 ans »), pas de courbe en cloche ;
- une part touchée s'ouvre dans une fenêtre posée par-dessus (plus claire), pas sur place ;
- tables : l'utilisateur trouve FRIEND (américaine) flatteuse pour lui, très sportif, et penche pour une table européenne ; HUNT (Norvège, Loe 2013, VO2 max mesurée sur tapis) a des valeurs plus hautes, donc un rang plus bas ; choix de la table en question (Q82) ; chiffres à relire sur les articles avant tout code.

## Planche du 258c et choix (03/12)

Planche hors dépôt (scratchpad de la session, `258c/planche.png`, source `maquette.html`) : sur le Profil, chaque part devient une carte touchable avec une pastille « Détail › », et un encadré vert « Encore N points pour <palier> : … » (palier suivant de levelPistes) ; la fenêtre d'une part (allure de la Dialog de l'application) : note de la part en grand avec sa barre et son poids, preuve en gras, graphe, référence en petit, puis « Pour la faire monter » (pistes sur fond vert pâle).
- Forme : une barre par source (VO2 max, FC de repos), lue « mieux que x % des hommes de 30 à 39 ans », 0 à gauche et 100 à droite, repères 5, 25, 50, 75, 95 avec leur valeur, la médiane en gras, bulle « toi · valeur » ; pour la FC de repos les valeurs décroissent, mention « plus basse vaut mieux ».
- Efforts : 6 barres par semaine (vigoureuses et autres), repères 150 et 300 min.
- Régularité : 12 barres de jours actifs, ligne à 3 jours.

Choix de l'utilisateur (03/12) :
1. barre A : pleine, en dégradé de vert, rond blanc pour le point ;
2. l'encadré « Encore N points pour… » reste sur le Profil ;
3. la phrase de prudence sous les pistes d'effort est de trop : retirée ;
4. FC de repos : chercher une table européenne (recherche dans `258-fc-repos-recherche.md`) avant de changer NHANES.
Q82 tranchée par défaut (pas d'objection de l'utilisateur) : HUNT (Loe 2013) pour la VO2 max, dans « Niveau » et dans Statistiques, centiles tirés de la moyenne et de l'écart-type (loi normale), mention « adultes norvégiens en bonne santé (HUNT) » ; FRIEND reste dans le code comme table possible.
