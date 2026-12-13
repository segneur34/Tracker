# 297 · Programme Windows : synchronisation avec le téléphone après l'import de la montre

Modèle | Réflexion : Opus | high

## Demande

Noté le 07/12, lancé le 13/12 (« fais le 3 puis le 1 ») : dans le programme Windows, après l'import des sessions de la montre branchée au PC (lot 295), la synchronisation avec le téléphone part seule si le téléphone est joignable. Résultat attendu : brancher la montre suffit pour retrouver ses sessions sur le téléphone.

## Ce qui existe

- Lot 295 : le programme Windows guette les appareils branchés ; une montre Garmin branchée avec des sorties nouvelles fait venir une question (« Tout importer » / « Pas maintenant »), import vers la mémoire, rien écrit sur la montre.
- Lot 304 : bouton « Synchroniser » à flèche ; un clic lit la montre d'abord (question comprise), puis ouvre la fenêtre du téléphone ; la flèche ouvre « Téléphone seulement » / « Montre seulement ».
- Lot 306 : après une passe de synchronisation complète, l'ordinateur retire la session de la montre que les enregistrements du téléphone couvrent (corbeille), puis repasse pour que le téléphone l'oublie aussi.
- Synchronisation (DECISIONS §8) : copie de sécurité entière avant toute écriture, corbeilles jumelles, la saisie la plus récente gagne, réglages d'un autre appareil jamais adoptés sans choix.

## À faire

Quand l'import de la montre vient de la question automatique (montre branchée, « Tout importer ») et qu'il a rangé au moins une session, enchaîner la synchronisation avec le téléphone, exactement comme le fait le clic sur « Synchroniser » après la montre (même chemin, pas de copie), si le téléphone est joignable à ce moment (Wi-Fi appairé ou câble, selon ce que le code sait déjà tester sans rien demander à l'utilisateur). Téléphone injoignable : rien ne se passe, pas de message d'erreur bloquant ; au plus une phrase discrète, du ton des bandeaux existants, qui dit que le téléphone sera mis à jour à la prochaine synchronisation.

Points à tenir :
- Jamais pendant une synchronisation déjà en cours, ni pendant un import, ni quand la remise à zéro (lot 252) a suspendu les écritures.
- « Pas maintenant » ou un import qui n'a rien rangé : pas de synchronisation.
- Le clic sur « Synchroniser » (lot 304) ne change pas : il enchaîne déjà la montre puis le téléphone, il ne doit pas déclencher deux synchronisations.
- Ce qui se passe sans fenêtre visible (synchronisation lancée sans clic) doit rester visible pour l'utilisateur, avec le même retour que la synchronisation lancée à la main (bandeau de fin, retrait d'un doublon du lot 306).
- Pas de nouveau réglage, sauf si le plan montre qu'une synchronisation qui s'ouvre seule gênerait : le dire alors comme question, ne pas trancher.

## Vérification

- Tests sur les fonctions pures de la décision (enchaîner ou non) : import automatique avec sessions et téléphone joignable → synchronisation ; sans session, « Pas maintenant », téléphone injoignable, synchronisation en cours, écritures suspendues → rien.
- Banc : `exe-sansfil` (faux téléphone) si le chemin touché y passe ; sinon dire pourquoi.
- Essai au téléphone : la vraie montre branchée au PC, téléphone sur le même Wi-Fi → les sessions de la montre arrivent sur le téléphone sans clic.
