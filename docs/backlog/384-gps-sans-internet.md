# 384 · Enregistrer sans Internet : la première position n'est pas venue

## Tel que noté (28/12, 11 h 18)
« il faut que même sans connexion internet on puisse lancer un enregistrement actuellement on va continuer à faire des tests mais a priori si Internet n'est pas présent la carte ne change pas et du coup la trace non plus [...] a priori le GPS il a pas besoin d'internet »

Précision du même jour : « tant que la connexion internet n'était pas là il a refusé de lancer le GPS avec juste le bouton pour réessayer, mais peut-être que c'est juste concomitant le fait que ce soit débloqué au moment où on a relancé la connexion internet, je sais pas »

## Aujourd'hui (lu dans le code)
- L'enregistrement ne demande pas Internet : positions du seul GPS (`RecordingService.java`, `GPS_PROVIDER`), police et application locales, carte sans réseau prévue (`LiveMap`).
- « Réessayer » seul : l'état « en attente de la première position » (`recording/recordingRetry.ts`, `awaitingFix`), l'enregistrement étant lancé.
- Hypothèse à vérifier, non prouvée : sans Internet, le téléphone n'a pas ses données d'aide au GPS (almanach, heure), et le premier point peut demander plusieurs minutes ; « Réessayer » recharge justement ces données, ce qui demande le réseau.

## Voulu
Un enregistrement qui démarre et trace sans Internet.

## À faire
1. Reproduire avant de coder : téléphone en mode avion, dehors, ciel dégagé, départ, chronométrer l'arrivée de la première position (essai à demander à l'utilisateur).
2. Si elle vient, plus tard : dire à l'écran que le GPS cherche, que c'est plus long sans Internet, et depuis combien de temps. Si elle ne vient jamais : chercher la panne.
