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

## Maquette (26/12) et réponses

Maquette : https://claude.ai/artifact/VGFvisqCzGbifZno1fdUcr (privée). Conseils : Profil A (deux par deux), page Sport B (grandes tuiles), listes A (lignes deux par deux). **En attente de la réponse de l'utilisateur** : aucun code avant.
- Reçu le 26/12 : « pour la version pc, il faut que ça s'adapte à la taille de l'écran du pc qui le lance ». Donc pas d'arrêt à 1 600 px (question 5 de la maquette) : toute la largeur, et le nombre de colonnes suit la place (listes : deux, puis trois, puis plus ; tuiles de Sport de même ; Profil : deux, puis trois sur un écran très large), au lieu de cartes étirées. La hauteur compte aussi : image du haut plus basse sur un écran bas.
- À prouver au banc : 1100, 1366 × 768, 1440 × 900, 1920 × 1080, 2560 × 1440, 3440 × 1440, et la fenêtre redimensionnée en direct ; agrandissement de Windows (125 %, 150 %).
- Ordinateur seulement : `(min-width: 1100px) and (pointer: fine)`, à nommer dans `SCREEN_BREAKPOINTS` (`mediaQueries.test.ts`). `WIDE_QUERY` prend aussi les tablettes : ne pas s'en servir. À vérifier : un PC à écran tactile dont le pointeur principal n'est pas la souris.
- 357 (listes) après le 272b seulement ; les images gardées dépendent de la taille du cadre, qui ne doit pas varier à chaque pixel de largeur.
- Racine : `rootRoute` (`core/rootPath.ts`) suppose des cadres empilés ; fusionner les cadres d'une même rangée, une colonne inchangée (tests, bancs `racine`, `racine-periodes`).
