# 333 · Enregistrer : un compteur plus lisible

## Tel que noté (24/12)

« Je pense qu'il faudrait faire une DA un peu plus propre autour du compteur dans les fractionnés parce que là c'est pas très clair. »

## Où

Page Enregistrer, carte « Compteur | Chrono » (`src/components/IntervalCard.tsx`, `IntervalCard.css`, éditeur de séance `WorkoutBlocksEditor.tsx`, partagé avec la page Séances).

## Aujourd'hui (lu dans le code)

- Une seule carte : bascule « Compteur | Chrono » en tête.
- Avant le lancement : séances gardées en pastilles, blocs de la séance, « Lancer le compteur », « Garder cette séance », une phrase d'aide.
- En cours : nom de la phase (en couleur), temps restant en grand, barre d'avancement, résumé « séance · reste », puis « Pause », « Passer », « Arrêter » (et « Modifier » au Timer). La carte n'a pas d'autre repère de phase que la couleur du nom et de la barre.

## Voulu

Une présentation plus nette du compteur, dans la DA de l'application. Maquette avant tout code.

## Réponse (24/12)

Ce qui n'est pas clair : le décompte pendant la séance (quelle phase, quelle répétition, ce qui vient après). La préparation de la séance n'est pas visée.

## Reprise

- Fait (24/12) : maquette à trois propositions, à côté de l'affichage actuel : https://claude.ai/artifact/S9tHSX2yLZ5g5Zci7Regsd (1 · Fond de couleur, 2 · Anneau et points, 3 · Déroulé de la séance).
- Reste : l'essai 275.
- Fichiers touchés : `src/components/IntervalRing.tsx`, `IntervalCard.tsx`, `ui/HoldButton.tsx`, `src/recording/intervalTimer.ts`, banc `confirmation` et `timer`.
- Choix (24/12) : proposition 2, anneau et points. Code écrit (`IntervalRing.tsx`, calculs dans `intervalTimer.ts`) ; bouton « Arrêter / le timer » demandé en route ; vérifié, relu sans défaut, banc passé.
