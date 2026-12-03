# 285 : page Sport, une rangée « Dernières activités » tout en haut

## Tel que noté (03/12)

« dans sport il faut rajouter tout en haut une ligne dernière activité qui reprend les dernières 10 activités avec leur ligne et les dernières planification
Classer par date de création. Plus facile pour savoir ce qu'on a fait les dernières fois. Avec les même affichages et option que maintenant sans dupliquer du code évidemment »

## Où

Page Sport (l'accueil, `/accueil`, `src/pages/Home.tsx`).

## Aujourd'hui (vérifié le 03/12)

- L'accueil montre une carte par famille, avec ses activités et sa vignette fondue, puis les boutons « Créer un parcours » et « Itinéraires planifiés ». Au-dessus, seulement les cartes d'alerte (mémoire, autorisations, profil) et la leçon du jour (DECISIONS §11).
- Les sessions et les itinéraires s'affichent déjà dans une même ligne commune, `ListRow` (lot 282) : nom, activité et date, chiffres, vignette à droite, actions. Elle sert aux sessions (`SessionLibrary`) et aux itinéraires (`RouteList`).
- Un itinéraire porte sa date de création (`createdAt`, `planning/routeRecord.ts`). Une session porte sa date de sortie.

## Voulu

- Tout en haut de Sport, une rangée « Dernières activités » : les 10 dernières, sessions réalisées et itinéraires planifiés mêlés, de la plus récente à la plus ancienne.
- Chacune avec sa ligne habituelle (`ListRow`), mêmes chiffres, vignette et actions que dans la bibliothèque ou la liste des itinéraires ; un toucher ouvre l'analyse ou l'itinéraire, comme aujourd'hui.
- Aucune copie de code : la ligne et ses actions sont celles de la bibliothèque et de `RouteList`.

## Pourquoi

Savoir d'un coup d'œil ce qu'on a fait ces dernières fois, sans ouvrir chaque famille.

## Réponses par défaut (à corriger par l'utilisateur)

- Date de classement (tranché le 03/12) : la date de la sortie pour une session (pas celle de son import), la date de création pour un itinéraire.
- Familles et activités cachées : leurs sessions et itinéraires n'y paraissent pas, comme sur le reste de l'accueil.
- Place : tout en haut, sous les seules cartes d'alerte (mémoire, autorisations, profil), au-dessus de la leçon du jour et des familles.
- Les sessions à classer (activité pas encore choisie) n'y paraissent pas.

## Lien

Le lot 251 (Plus tard) prévoit « dernières sessions » sur le Profil : la même rangée pourra y servir, sans copie.
