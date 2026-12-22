# 330 : organisation de l'onglet « fractionné »

Demande du 22/12 : l'onglet « n'est pas très ergonomique », proposer avant de coder. Étude et maquette du 22/12, aucun code. Maquette : page autonome hors dépôt (`maquette330.html`, brouillon de session), données inventées. Le choix entre les deux propositions revient à l'utilisateur.

## Ce qui gêne aujourd'hui (lu dans `IntervalAnalysis.tsx`, `.css`, `heartRate.ts`, `HighlightPath.tsx`)

1. Une série est coupée en trois panneaux (Répétitions, Évolution, Profil). Avec 5 séries, 15 titres à toucher ; repliées, elles ne montrent que leur nom, aucun chiffre.
2. L'ordre ne suit pas les questions du coureur : dépliée, une série commence par 8 chiffres de même poids, puis le tableau de toutes les séries ; le graphe qui dit si l'on a faibli est dans le deuxième panneau.
3. Au téléphone, une répétition avec cœur et cadence prend cinq rangées (`.an-ivl-table--fc.an-ivl-table--cad`) ; sur ordinateur, jusqu'à 13 colonnes dans une demi-page, donc un tableau qui défile de côté.
4. Rien pour comparer deux répétitions. Celle qu'on choisit est marquée dans le tableau et l'évolution, pas dans les courbes superposées, où aucune n'est nommée.
5. « Voir » surligne la carte sans la recadrer ni l'ouvrir : au téléphone, elle est alors hors de l'écran. Le bouton est petit (marge de 2 px).
6. « Ai-je tenu l'allure visée » n'a pas de réponse : une séance ne garde que répétitions, travail et repos, jamais une vitesse visée.
7. **Chiffre trompeur** : « Récup. » lit la baisse du cœur 60 s après l'effort (`HEART_RATE.recoveryS`). Avec un repos de moins de 60 s, l'instant tombe dans la répétition suivante ; sur un 30/30, c'est sa dernière seconde. Vaut quel que soit le choix, peut se corriger à part.
8. Vocabulaire à apprendre (lancé, maintien, dérive, régularité), expliqué par un « ? » d'une dizaine de lignes.

## Proposition 1 : une carte par série (conseillée)

- Fermée : moyenne et régularité (ou « visée tenue 5 sur 8 »), écart du début à la fin (`trend.firstMs` → `lastMs`), baisse du cœur pendant le repos, et un petit graphe en barres : écart de chaque répétition à la moyenne, haut = plus vite, même échelle pour toutes les séries (± 5 % au moins).
- Ouverte : une vue à la fois (Vitesse, Cœur, Courbes, Tableau), puis la répétition choisie, avec flèches, « Voir sur la carte » et « Comparer » ; « Plus de chiffres » replié.
- Sur ordinateur : deux cartes fermées par ligne ; ouverte, pleine largeur, graphe à gauche et répétition à droite.
- Défauts : une vue à la fois ; les barres montrent des écarts, pas des vitesses ; cinq séries fermées font environ un écran et demi de téléphone.

## Proposition 2 : tous les chiffres d'abord, puis la répétition choisie

- Un seul bloc : une case par répétition, toutes séries ensemble ; un bouton change ce qu'elles montrent (Vitesse, Cœur, Repos, Cadence). Toucher une case ouvre sa fiche (effort et repos qui suit, cœur dessous, tableau face à la moyenne, la première ou la précédente) ; toucher le nom d'une série montre ses graphes et ses chiffres ; tableau complet replié en bas.
- Sur ordinateur : cases à gauche, fiche à droite.
- Défauts : la baisse se lit moins vite dans des chiffres que sur un graphe ; rien ne se referme (60 cases pour 5 × 12) ; au téléphone, la fiche pousse la suite vers le bas ; plus long à construire (la courbe du repos et celle du cœur par répétition n'existent pas).

## Recommandation

La 1 : elle répond sans rien ouvrir, garde le repli demandé le 22/12, et reprend les calculs et les graphes existants. La fiche « effort et repos » de la 2 pourrait s'y ajouter ensuite, dans la vue Cœur.

## Gardé, déplacé, retiré, changé

- **Gardé** : repli à l'ouverture, couleurs du vert au rouge, tous les chiffres (série et répétition), évolution avec moyenne et tendance, courbes superposées, moyenne, repère de mise en vitesse et zoom, violet unique sur la carte, avertissement d'une trace clairsemée, mention des répétitions détectées, durée quand elle varie, onglet vide expliqué, « ? ».
- **Déplacé** : trois panneaux en un ; tableau derrière un bouton ; 8 chiffres de la série réduits à 3, les autres sous « Plus de chiffres » (1) ou sous le nom de la série (2) ; « Voir » sur la répétition choisie.
- **Retiré** : mini-courbes du tableau ; « Tout replier / Tout déplier » (demandé le 06/11 : à confirmer, au plus tard avec le choix) ; tailles séparées des trois panneaux.
- **Changé** : baisse du cœur lue à la fin du repos ; l'évolution passe de points reliés à des barres d'écart ; « lancé », « maintien », « dérive » deviennent « mise en vitesse », « fin de l'effort », « tendance ».

## À savoir avant de coder

- Dépend du 329 : tant que le retard du GPS n'est pas corrigé, la mise en vitesse et les écarts sur 30 s comptent ce creux.
- Sans cœur ni cadence, la vue, la case ou la colonne disparaît ; sans cœur, deux chiffres au lieu de trois.
- « A faibli », « régulier », « a accéléré » : seuil de 2 % du début à la fin dans la maquette, à placer dans `SPORT_PROFILES` (règle 3) ; aucun mot sous trois répétitions.
- La vitesse visée se rangerait dans la fiche de la session, par le brouillon, une par série.
- Une série à plus de 15 répétitions n'est pas maquettée : barres plus fines, numéros de 5 en 5 comme aujourd'hui.

## Questions à l'utilisateur

1. Proposition 1 ou 2 ? Par défaut : la 1.
2. Pouvoir indiquer une vitesse visée par série, après la sortie ? Par défaut : oui, facultative ; sans elle, on compare à la moyenne.
3. Lire la baisse du cœur à la fin du repos plutôt qu'à 60 s ? Par défaut : oui.
