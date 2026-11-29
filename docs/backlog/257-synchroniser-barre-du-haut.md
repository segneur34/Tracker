# 257 : « Synchroniser » dans la barre du haut du programme Windows

## Tel que noté (29/11)

« il faut que le bouton de synchro soit à côté du bouton itinéraire, à la place de enregistrer dans l'app pc »

## Où

Programme Windows seulement (`isDesktopApp()`, `src/platform/runtime.ts`), barre du haut de l'ordinateur : `src/components/AppShell.tsx`, bloc `shell-topactions` (vers les lignes 220 à 228), qui porte aujourd'hui « Itinéraires » (`shell-topplan`) puis le bouton vert « Enregistrer » (`shell-toprecord`, rouge avec la durée pendant un enregistrement).

## Aujourd'hui (vérifié le 29/11)

« Synchroniser avec le téléphone » n'est que dans Réglages › Mémoire (`PhoneSyncButton`, dans `MemoryStatus.tsx`) : il faut trois gestes pour l'atteindre. Le bouton « Enregistrer » de la barre ne sert à rien sur l'ordinateur (pas de GPS).

## Voulu

Dans le programme Windows, la barre du haut montre « Itinéraires » puis un bouton « Synchroniser » à la place d'« Enregistrer ». Un clic ouvre la même fenêtre que le bouton de Réglages › Mémoire (aperçu, copie de sécurité, attente du téléphone par le câble ou le Wi-Fi, compte rendu), par-dessus la page où l'on est. Dans le navigateur et sur le téléphone, rien ne change.

## Pourquoi

Depuis le 29/11, l'utilisateur ne se sert plus que du programme Windows sur l'ordinateur ; la synchronisation est son geste le plus fréquent.

## À trancher par l'orchestrateur ou le plan

- Une seule fenêtre de synchronisation à la fois, qu'on l'ouvre de la barre ou de Réglages ; le bouton de Réglages reste.
- Un état discret sur le bouton (téléphone relié par le Wi-Fi ou par le câble, synchronisation en cours) si la fenêtre l'expose déjà sans calcul neuf ; sinon le texte seul.
- La page Enregistrer reste ouverte par son adresse et depuis l'accueil (les tests et le compteur s'y trouvent) ; seul le bouton de la barre change.
- La décision transverse « Navigation » de `CLAUDE.md` (barre en haut sur ordinateur avec toutes les destinations) est à compléter à la passe de doc : dans le programme Windows, « Synchroniser » prend la place d'« Enregistrer ».
