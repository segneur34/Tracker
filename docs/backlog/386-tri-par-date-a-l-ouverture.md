# 386 · Listes de sorties : retour au tri par date à chaque ouverture

## Tel que noté (29/12, 23 h 17)
« TRACKER il faut que quand on ouvre une page avec les liste d'activités depuis la carte de toute les trace, depuis une activité ou ailleurs, il faut que ce retourne sur le tri de base : par la date »

## Où
Bibliothèques, liste d'un lieu et résultats de la carte des activités (`src/hooks/useSessionSort.ts`, `SessionLibrary`, `OutingSelectionPage`, `OutingResults`, `RecentActivitiesPage`).

## Aujourd'hui (lu dans le code)
Les deux tris choisis sont retenus sur l'appareil (`STORAGE_KEYS.triBibliotheque`) et reviennent à chaque ouverture, les mêmes partout.

## Voulu
Entrer dans une liste repart sur le tri par date ; au retour d'une sortie regardée, le tri choisi reste (choix du 30/12).

## Décision remplacée
`docs/DECISIONS.md` §8 : « choix retenu sur l'appareil » (31/10) et « retenus ensemble sur l'appareil » (27/12). Réécrite le 30/12.
