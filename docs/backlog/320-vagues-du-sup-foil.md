# 320 · Vagues du SUP foil (21/12/2026)

Suite de l'étude du 20/12 (`319-vitesse-perdue-sur-l-eau.md`). Décision de l'utilisateur : en foil, toute vague prise compte, même sans décoller ; les vols restent comptés à part.

## Méthode

Un seul critère physique : **une vague va plus vite que la rame, et c'est le GPS qui doit l'avoir mesuré**. La vague se cherche sur toute la trace, sans regarder les vols (`foilWaveRuns`, `surfing/surfAnalysis.ts`) :

- elle commence et finit à la détente basse du seuil de vague (8 km/h pour un seuil de 10) ;
- elle compte si la vitesse mesurée par le GPS, lissée, atteint la détente haute (11 km/h, soit 3 m/s) ; une vitesse reprise des positions prolonge une vague, elle n'en fait pas naître une ;
- les règles d'avant restent : 3 s, 15 m, 15 % de la durée mesurée, et le sens des vagues quand il est sûr.

Une vague peut contenir un vol, en déborder, ou n'en contenir aucun. Une glisse est un vol, une vague, ou les deux réunis ; le temps en glisse, la rame, le retour au pic et la zone du pic en partent. « Sup foil » (`a-sup-foil`) a son seuil de vague pré-réglé à 10 km/h ; le vol garde celui du calcul (10). Aucun réglage de l'utilisateur n'est effacé.

La trajectoire droite et la capture de mouvement ont été regardées et laissées : le bruit des positions est aussi droit (0,94 à 1,00) que les vraies vagues (0,94 à 1,00), et la vague doit tenir sans capture.

## Marges (chaque valeur varie seule)

| Réglage | Retenu | 3 vagues le 20/12 | Avec 0 vague à plat (15/12) |
|---|---|---|---|
| Seuil de vague (entrée à +1, sortie à −2) | 10 km/h | 8,5 à 10,75 | 9,25 à 10,75 |
| Part mesurée par le GPS | 0,15 | 0,01 à 0,5 | pareil |
| Durée minimale | 3 s | 0 à 9 | pareil |
| Distance minimale | 15 m | 0 à 25 | pareil |
| Détente basse, écart au seuil | −2 | −5 à 0 | pareil |
| Seuil de vol, pour 0 à 2 vols | 10 km/h | 10 et plus | 9,5 et plus |

- Sans demander de vitesse mesurée : 6 vagues et 5 vols le 20/12.
- Pointes mesurées (lissées) : rame du 20/12 au plus 9,4 km/h, départ poussé à plat le 15/12 10,2, vraies vagues 11,8, 16,6 et 18,7. L'écart utile va donc de 10,2 à 11,8 : large d'un côté du seuil (0,75 km/h) comme de l'autre, mais tenu par une seule vraie vague lente.
- Le seuil de vol est juste au bord : à 9,5 il donne 3 vols, à 8 (réglage actuel de l'activité) 5, dont 2 faux au moins.

## Avant et après

| Sortie | Réglages | Avant | Après |
|---|---|---|---|
| 14/10 (à plat) | fiche : vol 8, vague 10 | 0 vague, 0 vol | pareil |
| 16/11 (mer) | fiche : vol 8, vague par défaut | 0 vague, 2 vols | 1 vague (16:06, 39 m, 12,9 km/h), 2 vols |
| 15/12 (à plat) | fiche : vol 11, vague par défaut | 0 vague, 0 vol | pareil |
| 20/12 | fiche : vol 10, vague 16 | 1 vague, 2 vols | pareil : la fiche tient la vague à 16 |
| 20/12 | vol 10, vague par défaut (10) | 2 vagues au seuil 10 | 3 vagues (15:16:29, 15:18:45, 15:36:42), 2 vols |

Surf sans foil et « Surf foil » (vol 10, vague 18) sur ces quatre traces, et les seize sorties de wing : identiques à l'empreinte près.

## Limites

- La troisième vague commence à 15:36:42 au lieu de 15:36:29 et dure 9 s au lieu de 22 : le GPS n'avait plus de vitesse au début, et plus rien après.
- Un trajet de plus de 11 km/h dont le GPS mesure la vitesse (retour à vélo, en voiture) compterait comme une vague, comme il compte déjà comme un vol.
- Avec un seuil de vague proche du seuil de vol, un vol pompé entre deux vagues au-dessus de 8 km/h est rangé dans la vague : « hors vague » tombe vers 0. À revoir quand il y aura de longs vols.
- Une seule sortie avec des vagues connues : la marge basse vient des sorties à plat, la marge haute d'une seule vague.
