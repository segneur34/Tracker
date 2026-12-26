# 356, 357 · Sur ordinateur, le Profil et la page Sport sur toute la largeur

## Tel que noté (25/12)

« Actuellement, dans la version PC, quand on ouvre l'onglet profil, il y a juste une ligne au milieu avec tous les trucs qui sont à la queue leu du haut vers le bas, et du coup tout l'écran droite et gauche ne sont pas occupés. Ce serait pas mal, je pense, peut-être de les réduire un petit peu en largeur et de le faire 2 par 2. Comme ça tout l'écran serait occupé et on aurait quasiment toute la vision de tout l'accueil en même temps. Et pareil pour les sports, à voir pour les répartir plus efficacement sur les écrans du PC spécifiquement, pas sur le téléphone, faut pas que ça change sur le téléphone. »

## Aujourd'hui (lu dans le code le 25/12)

- Profil (`pages/ProfilePage.tsx`) : une colonne de 760 px au plus (`.ui-page`, `components/ui/ui.css`) : bienvenue, niveau, période, quatre chiffres, « Répartition du temps », charge, graphe d'activités, racine autour des cadres.
- Page Sport (`pages/Home.tsx`) : une colonne de 560 px (`pages/Home.css`) : dernière activité, leçon du jour, cartes des familles l'une sous l'autre, deux boutons d'itinéraires. Seul le téléphone tourné les met sur deux colonnes.

## Voulu

- 356 : sur ordinateur, les cartes du Profil deux par deux, sur la largeur de l'écran, pour tout voir presque d'un coup.
- 357 : de même, mieux répartir la page Sport et les listes de sorties de chaque sport (les deux, réponse du 25/12).
- Rien ne change sur le téléphone (debout ou tourné).

## À voir

- Maquette avant tout code.
- La racine entoure les cadres du Profil et sa longueur est réglée sur une page de 390 px (DECISIONS §9) : à revoir pour deux colonnes, sur ordinateur seulement.
