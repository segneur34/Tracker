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
