# 329 : retard du GPS au départ des répétitions

Demande du 22/12 : le compteur annonce le départ, mais la vitesse du GPS ne monte que quelques secondes après ; toutes les courbes de répétition commencent par un creux, et les moyennes comptent ce creux. Le début de l'accélération doit être calé au début de la répétition.

À étudier avant de coder, sur les vraies séances :
1. Le retard mesuré, répétition par répétition : part du GPS, du lissage de Tracker et du temps de réaction du coureur ; est-il constant dans une séance ?
2. Où caler : un décalage unique par séance, ou un par répétition ? La fin de la répétition se décale-t-elle aussi ?
3. Ce qui en dépend : profil moyen, mini-courbes, moyennes, distance, cadence, FC, surbrillance sur la carte.
4. Une séance retrouvée sans compteur n'a pas ce problème : ne pas la changer.

# Étude du 22/12/2026 (rien de codé)

Séances avec compteur des 10/10, 29/10, 08/11, 06/12 et 22/12 (douze séries d'au moins cinq répétitions comparées). Celle du 24/10 n'a pas de repos, donc pas de départ à dater : elle ne sert qu'à la forme de la vitesse. Repère indépendant du GPS : les chocs de la course dans les capteurs du téléphone, sur la même horloge que le compteur. Instants lus à mi-hauteur entre le repos et l'effort.

## D'où vient le creux

| Séries courtes et régulières (29/10, 22/12) | Départ après le signal |
|---|---|
| Les pas s'accélèrent : temps de réaction | 0,3 à 0,6 s |
| Les positions accélèrent : mise en vitesse réelle, plus un éventuel retard du GPS | 1,7 à 2,0 s |
| La vitesse écrite par le téléphone monte | 6,4 à 7,0 s |
| Après le lissage de Tracker | 0,0 à 0,1 s de plus |

Le creux vient donc de la vitesse écrite : 4,5 à 5,2 s de plus que les positions. Ni le coureur, ni Tracker. À l'arrêt, elle retombe 4,0 à 5,7 s après les positions : l'effort déborde dans la récupération.

**L'hypothèse « vitesse juste, mais en retard » est fausse.** La vitesse écrite est une moyenne des 10 à 12 dernières secondes. Le retard moyen est assez stable d'une séance à l'autre (4 à 5 s ; 2,5 s le 06/12), mais il varie de 0,4 à 1,9 s (écart-type) d'une répétition à l'autre, et surtout l'effort est étalé : l'avancer de 5 s recale le milieu, pas la forme.

## Comparaison (moyenne des douze séries)

Vraie distance : positions de la montre les 06/12 et 22/12, positions du téléphone les autres jours. Pour ces autres jours, la dernière ligne est donc avantagée ; sur les seules séries du 22/12, son écart est de 1 à 4 %.

| | Écart de distance d'une répétition | Dispersion | Lancé en | 5 premières s | 5 s après la fin | Régularité affichée |
|---|---|---|---|---|---|---|
| (a) rien | 29 % | 9,5 % | 6,7 s | −7,8 m | +6,3 m | 19,6 % |
| (b) vitesse avancée puis recalée | 12 % | 4,9 % | 4,2 s | −1,2 m | +2,2 m | 13,2 % |
| (c) décalage par séance, fractionné seul | 18 % | 7,1 % | 4,2 s | −1,9 m | +1,5 m | 15,0 % |
| (c) avec le recalage | 11 % | 5,5 % | 4,5 s | −1,6 m | +2,4 m | 13,4 % |
| (d) calage par répétition | 16 % | 7,6 % | 1,7 s | +1,7 m | −0,7 m | 14,9 % |
| (d) avec le recalage | 9 % | 5,9 % | 1,6 s | +2,8 m | −0,4 m | 13,6 % |
| **(e) vitesse des positions, gardée** | **2,5 %** | **2,6 %** | 3,0 s | +0,8 m | −0,5 m | 11,7 % |

- (d) triche : il place le début à mi-accélération et efface 1 à 1,5 s de vraie mise en route. (c) et (d) déplacent aussi la répétition de 4 à 7 s sur la carte.
- (e) ne décale rien : la courbe part au signal, au temps de réaction près (0,5 s), et garde la vraie mise en route (3 s).
- Réponses aux quatre questions : retard surtout dû au téléphone, instable à la répétition ; aucun calage ; carte, cadence et FC ne bougent pas ; une séance retrouvée sans compteur profite de la même vitesse, ses bornes seront plus justes (à vérifier au code).

**Décision proposée : (e), dans la cinématique.** Le plan, commun avec le lot 327, est en fin de `327-distance-telephone-montre.md`. Rien à coder dans l'onglet fractionné.

## Codé le 22/12/2026, avec le lot 327

Mesuré avec le vrai code sur les mêmes douze séries (moyennes) :

| | Écart de distance d'une répétition | Dispersion | Lancé en | 5 premières s | 5 s après la fin | Régularité affichée |
|---|---|---|---|---|---|---|
| Avant | 27 % | 9,0 % | 6,7 s | −7,8 m | +6,3 m | 19,6 % |
| Après | 2,2 % | 2,3 % | 3,0 s | +0,8 m | −0,5 m | 11,7 % |

Les moyennes ne comptent que les répétitions menées à au moins 80 % de leur durée, rapportées à leur propre distance vraie (d'où 27 % au lieu de 29). Contre les positions de la montre, donc sans avantage : le 22/12, écart de 1 à 4 % (19 à 42 avant) ; le 06/12, 6 à 9 % (31 à 47 avant). Rien de changé dans l'onglet fractionné.

Incertain : les séries du 06/12 sont irrégulières (écart de 8 à 10 % même avec (e), téléphone et montre ne s'y accordent pas) ; les positions pourraient avoir elles-mêmes jusqu'à une seconde de retard, confondue ici avec la vraie mise en vitesse.
