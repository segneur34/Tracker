# 353, 354, 355 · Le fractionné sur la montre : pause, état de l'enregistrement, vitesses

## Tel que noté (25/12)

« Dans l'application de la montre. Il n'y a pas de bouton clair pour mettre en pause un enregistrement ou un timer de fractionner, donc il faut qu'il y ait un bouton pour le faire. Avec un petit logo sur l'écran, ce serait mieux. Et que cette pause puisse aller de la montre vers le téléphone. Actuellement, elle va du téléphone vers la montre, mais pas dans l'autre sens. Ou alors j'ai pas réussi, il faut que ce soit plus clair. Autre point, il faudrait pouvoir avoir plus clairement si on est en train d'enregistrer ou pas avec la montre quand on est en train de faire un fractionné. Actuellement, je sais pas si je suis en fractionné, si je suis en train d'enregistrer ou pas. Par exemple, si j'ai que la montre, est-ce que je peux enregistrer un fractionné ou est-ce que ça marche pas? Voilà, c'est une vraie question. Si ça marche pas, il faut clairement que ce soit mis sur l'écran. [...] Et il faut qu'on puisse enregistrer un fractionné depuis la montre. Voilà. Avec les vitesses. En plus d'avoir juste le timer. Par exemple, il faudrait différents champs de vitesse. Avec la vitesse actuelle, la répétition et le temps où on est de la répétition. Voilà, je donne des idées [...] Quand je refais des tests, on repartira de là. »

## Pause : choix du 25/12

« Le C, avec un écran qui permet de faire que pause, pause totale, et en fait un menu avec finir, changer le vent si besoin, à voir ce qu'on peut mettre sur les 5 boutons. On verra quand on le fera. »

- Un appui sur le haut droit ne met rien en pause d'emblée : il ouvre un écran, un second appui valide.
- On y trouve « pause » seule, « pause totale » (lu comme : timer et enregistrement, des deux côtés ; « pause » seule : le timer ; à confirmer à la maquette), puis finir, le vent si l'activité en a un.
- La place de chaque chose sur les 5 boutons : à proposer au moment de le faire, sur maquette.

## Aujourd'hui (lu dans le code le 25/12, pas revu sur la vraie montre)

Pause (353) :
- Le bouton du haut à droite ne met en pause que l'enregistrement de la montre (`Enregistreur.mettreEnPause`) : le timer continue, et rien ne part au téléphone.
- La pause du timer, elle, va bien au téléphone, mais elle est cachée : bouton du bas à droite (menu du timer) en famille à terre ; en pause d'enregistrement, par le menu puis « Timer ». Aucun logo.
- La pause de l'enregistrement ne voyage dans aucun sens (`recording/watchTimer.ts` n'envoie que le timer et « j'enregistre »).

La montre seule (354) :
- Oui, elle enregistre un fractionné : Entraînement, une activité, une séance reçue du téléphone (ou « sans timer »), bouton du haut à droite. Les séances viennent du téléphone, gardées ensuite par la montre.
- Rien à l'écran ne dit « enregistrement en cours » ; l'écran « Timer » ne signale que « session en pause ». Un timer lancé au téléphone sans enregistrement montre le même écran.
- Depuis la montre, un timer ne se lance pas sans enregistrement.

Vitesses (355) :
- À l'entraînement : l'écran « Timer » (sans vitesse) et « Général » (vitesse, km/h), à faire défiler.
- Le fichier de la montre ne garde pas les répétitions (pas de tours, ni la séance) : à l'import, Tracker les retrouve dans la vitesse, comme sans compteur.

## Voulu

- 353 : un bouton de pause évident, avec un petit logo à l'écran ; la pause va de la montre au téléphone aussi bien que l'inverse.
- 354 : savoir d'un coup d'œil si la montre enregistre, pendant un fractionné ; si elle n'enregistre pas, le dire clairement.
- 355 : un écran de fractionné avec vitesse actuelle, répétition, temps dans la répétition (idées, « en vrac ») ; et les répétitions retrouvées telles quelles dans l'analyse d'une session faite à la montre seule (proposition de Claude). Maquette avant tout code.

## Reprise (26/12)

- Plan : `docs/backlog/353-plan.md`. Maquette commune aux trois lots créée le 26/12, réponses attendues avant tout code.
- Tranché par Claude, à faire au code : quand personne n'enregistre, l'écran ouvert par le haut droit ne s'intitule pas « Pause » (il propose aussi « enregistrer ici ») ; montre sans session et téléphone en pause, le signe dit « tél. en pause ».
- 353 et 354 codés le 26/12, relus (trois défauts corrigés, dont un départ d'enregistrement perdu au téléphone), 81 essais de la montre passés sur deux modèles, cinq modèles compilés. Rien recopié sur la vraie montre. Reste l'essai 284.
- Écarts à la maquette : l'écran « Général » ne porte que le petit logo, pas le signe ; sur les grands écrans, « enreg. en pause ». Sans aucun timer lancé, une pause faite au téléphone n'atteint pas la montre.
- À documenter une fois validé : `docs/montre/LIAISON.md`, clés `s` ([0 pause ou 1 reprise, ms depuis le départ], vide sans aucune) et `p` (0 aucun, 1 en cours, 2 en pause) de « tm » et de « ok », jamais de commande n° 4 dans `c` ; `montre/LISEZMOI.md`, `EcranPause.mc`, tableau des boutons, menu, 81 essais ; INVENTAIRE, les deux `watchTimer.ts` et `setRecordingPaused`.

## 355, codé le 26/12

Plan suivi : `docs/backlog/355-plan.md`. Prouvé au simulateur : les 96 mots du champ n° 8 relus tels quels, commande arrivée après l'arrêt comprise ; au-delà de 256 octets par message l'application se ferme malgré `try`, d'où une marque en mémoire qui abandonne le champ au lancement suivant. Pas prouvé : le champ sur la vraie montre, la lisibilité en courant.

À documenter une fois validé :
- `docs/montre/LIAISON.md` : `k` = 1 dans « tm » (séance « Timer », hors journal) ; `APPLICATION.md` l. 90 : tour par répétition non retenu ; `PIEGES.md` : 256 octets au plus par message, dépassement non rattrapable.
- `montre/LISEZMOI.md` : champ `timers` n° 8 (format en tête de `JournalTimers.mc`), fichiers neufs, scénarios `timervitesse`, `timermoyenne`, `timerjournal`, 88 essais, écran « Timer ».
- ETAT, réunion montre et téléphone : `giveWatchDirections` donne aussi les répétitions, à chaque session du téléphone qui n'en a pas.
