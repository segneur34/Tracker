# 295 · Montre branchée au PC : ses sessions arrivent seules dans Tracker

Décision du 07/12 (DECISIONS §8) : la liaison de la montre passe **par le PC**. La montre se branche au programme Windows, qui en importe seul les nouvelles sessions ; la synchronisation PC ↔ téléphone, qui existe (lots 217, 242, 250), les porte ensuite au téléphone. La liaison directe montre → téléphone (Garmin Connect, `docs/montre/LIAISON.md`) passe en « Plus tard ».

Contexte : `docs/montre/LISEZMOI.md`, `docs/montre/LIAISON.md` (§3, « Programme Windows »), `docs/montre/PIEGES.md`. Lecture du FIT déjà faite au lot 247 (`library/fitToGpx.ts`, `library/watchActivities.ts`, `core/fitParser.ts`).

## Ce qui est prouvé le 07/12 sur le poste

- La montre de l'utilisateur (Instinct 3 AMOLED 45 mm) branchée par câble se voit en MTP (« Instinct 3 - 45mm », sans lettre de lecteur). `D:\gong tracker\Gtracker\montre\montre-mtp.ps1` (lecture seule, hors dépôt : à **recopier et adapter**, jamais à appeler là-bas) liste `GARMIN\Activity` (9 fichiers, de 10 Ko à 755 Ko) et en recopie 6 en quelques secondes.
- Lus par `fitToGpx` : le wing et le surf de notre application de montre sont reconnus (wing, vent 285°) ; les **courses natives** de Garmin rangées `running` ; les **paddles natifs** de Garmin rangés `stand_up_paddleboarding`, que `guessSport` (`library/naming.ts`) ne reconnaît pas (`null`) ; un FIT sans position est refusé en clair.

## Résultat attendu

Tracker ouvert sur le PC, l'utilisateur branche la montre (pour la recharger) : sans geste, les sessions nouvelles de la montre (notre application et profils natifs) entrent dans la mémoire du PC, rangées sous la bonne activité, et un bandeau le dit. Rien n'est jamais écrit, déplacé ni supprimé sur la montre.

## Choix tranchés (à rappeler à l'utilisateur, aucun n'est une question ouverte)

1. **Détection** : le programme Windows guette la montre tant qu'il est ouvert (MTP par `Shell.Application`, lancé depuis `bureau/` ; aussi une montre vue avec une lettre de lecteur, mode « stockage de masse »). Un dossier `GARMIN` n'est celui d'une montre que s'il porte `APPS` (un téléphone en MTP peut avoir un `GARMIN`).
2. **Nouveau = jamais vu** : l'ordinateur retient les fichiers déjà traités (nom, taille) par montre, sur l'appareil (hors du dossier mémoire et du fichier de réglages partagés). Un fichier déjà présent dans la mémoire (doublon de la bibliothèque) est compté vu, sans bruit.
3. **Combien** : une seule session nouvelle s'importe sans question ; dès plus d'une, une fenêtre demande « Tout importer » ou « Pas maintenant » (décision du 04/12 sur un dossier complet), ce qui couvre le premier branchement (tout l'historique de la montre). « Pas maintenant » ne marque rien comme vu : la question revient au branchement suivant. Ajouter un troisième choix « Ignorer celles-ci » (les marque vues sans importer), pour ne pas être harcelé par un vieil historique.
4. **Activité** : présélection sans fenêtre (lot 247 : un import de plusieurs fichiers garde la présélection) ; l'utilisateur change l'activité dans l'analyse, comme aujourd'hui.
5. **Sports natifs de Garmin** : correspondance complète des noms de sport FIT (et sous-sports utiles) vers un calcul de Tracker : course, trail, marche, randonnée → à pied ; vélo route, gravel, VTT → vélo ; paddle (`stand_up_paddleboarding`), surf, kayak → surf ; kite, planche, wing, voile → voile. Vérifier ce que `fitSportName` rend pour chacun et étendre `guessSport` ou la table du FIT, sans activité en dur (le calcul seulement ; l'activité suit par `sessionActivity`).
6. **Sortie enregistrée aussi par le téléphone** (même moment) : en attendant le lot du rattachement (296), une session de la montre qui chevauche dans le temps une session déjà dans la mémoire **n'est pas importée** ; elle est gardée sur l'ordinateur (copie du FIT dans le dossier de l'application, hors de la mémoire synchronisée) et marquée « en attente » ; le bandeau le dit (« 1 sortie déjà enregistrée par le téléphone, gardée pour plus tard »). Limite connue : si la session du téléphone arrive après (synchronisation faite plus tard), il y aura deux sessions jusqu'au lot 296.
7. **Jamais pendant une synchronisation** : l'import attend la fin d'une synchronisation en cours, et inversement.
8. **Bandeau** : « N sessions de la montre importées » avec un lien vers la bibliothèque concernée ; une erreur (montre débranchée pendant la copie, copie trop lente) se dit en clair et se retente au branchement suivant.

## Pièges connus

- Copie MTP asynchrone : guetter la taille du fichier recopié (comme `montre-mtp.ps1`) ; `Size` vaut 0 en MTP, lire `System.Size` ; `Name` n'a pas d'extension, lire `System.FileName`.
- PowerShell 5.1 : script en ASCII seulement ; la sortie d'une fonction dont on garde le résultat est avalée.
- Montre en mode « Garmin » plutôt que « MTP » : pas de dossier visible ; le dire en clair si c'est reconnaissable, sinon rien.
- Règle 12 de CLAUDE.md : la page n'accède à la montre que par `src/platform/` (un module neuf, ou `memoryFolder`/`files`), le reste dans `bureau/` (côté Electron, `preload.ts`, `pont.ts`).
- Ne jamais toucher au vrai `%APPDATA%\Tracker` ni à `Documents\Tracker` dans les tests et le banc.

## Vérification

- Tests purs : choix des fichiers nouveaux, chevauchement, correspondance des sports (dont `stand_up_paddleboarding` → surf), sortie du script lue ligne à ligne.
- Banc : un script contre une **fausse montre** (dossier qui imite `GARMIN\APPS` et `GARMIN\Activity`, FIT de `src/test/fit.fixture.ts`) dans le programme Windows, sur le modèle de `exe-sansfil` (faux téléphone).
- Essai réel par Claude possible : la montre de l'utilisateur est branchée le 07/12 ; tout essai sur elle reste en **lecture seule**, et sur un dossier mémoire d'essai, jamais le vrai.

Modèle | Réflexion : Opus | high
