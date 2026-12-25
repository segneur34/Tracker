# 352 · Le timer de fractionné, le même sur la montre et sur le téléphone

## Tel que noté (25/12)

« Il faudrait également que on puisse avoir accès au timer quand on fait des fractionnés pour savoir où est-ce qu'on en est et combien de temps il reste sur le timer. En gros, une synchronisation. Et le fait que quand on le lance depuis la montre ou depuis le téléphone, ça soit équivalent sur l'autre support. »

## Où

Montre : famille Entraînement, un écran du timer. Téléphone : compteur d'Enregistrer (`src/recording/intervalTimer.ts`, `useIntervalTimer`, `IntervalCard.tsx`, `IntervalTimerService.java`).

## Aujourd'hui (lu dans le code)

- La montre n'a aucun timer : « Entraînement » ne montre que « Général ».
- Une seule liaison directe, de la montre vers le téléphone, pour le cœur (`EnvoiFc.mc` vers `WatchLink.java`, lot 348). Rien ne part du téléphone vers la montre.
- Le compteur du téléphone est une séance (blocs), un instant de départ et la liste datée des commandes (pause, reprise, passer, arrêter) ; son état se recalcule à tout instant à partir d'eux (`timerStateAt`).

## Voulu

- Sur la montre : la phase, la répétition (« 3 / 8 »), le temps restant, ce qui vient après.
- Lancer, mettre en pause, passer ou arrêter d'un côté fait de même de l'autre.

## Piste

Envoyer la séance, l'instant de départ et les commandes, jamais le décompte : chaque appareil compte seul, à la même seconde, et une coupure de liaison n'arrête ni ne décale rien. Le même calcul à refaire en Monkey C, essayé sur les mêmes cas que `intervalTimer.test.ts`. Vibrations aux changements de phase.

## Limites connues à vérifier d'abord

- Un message met de 0,2 à 2 s (`docs/montre/LIAISON.md`) : sans effet sur le décompte, visible au lancement. Écart entre les deux horloges à mesurer.
- Tracker doit être ouvert sur les deux : une application de montre fermée ne reçoit rien (Garmin permet au plus de proposer son ouverture), et Android interdit à une application fermée de démarrer seule un tel service.
- Deux commandes en même temps des deux côtés : la règle est à fixer.
- Les vibrations de la montre et les bips du téléphone ensemble : à régler.

## Découpage proposé

1. La séance du téléphone affichée sur la montre (téléphone vers montre).
2. Pause, passer, arrêter depuis la montre.
3. Lancer depuis la montre une séance gardée, reçue du téléphone.
