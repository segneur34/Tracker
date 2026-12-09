# 295 · Plan (agent Plan, 07/12)

Brief : `docs/backlog/295-montre-pc.md` (fait foi pour les choix). Coquille (`bureau/`) : guet, liste, recopie en lecture seule, registre des vus. Page (`src/`) : lit les copies, classe (doublon, chevauchement, nouveau), range par la chaîne d'import existante ; bandeau et question repris des lots 35 et 247.

## Constats (vérifiés)
- PowerShell : modèle `bureau/pareFeu.ts:179` `encoderCommande` (`-EncodedCommand`), `:186` `ARGUMENTS_POWERSHELL`, `:511` `lancerPowershell` (`execFile` sans shell, ne rejette jamais) ; paramètres par variables d'environnement du fils (`TRACKER_PAREFEU_EXE`, `:549`).
- Canaux : `bureau/pont.ts:56` `brancherCanaux`, `:81` `uneALaFois` ; `main.ts:609-666` `brancherPont` ; avis à la page `main.ts:530` `avertirPage` ; abonnement `preload.ts:79-93` (modèle `sansFil.surArrivee`) ; noms de canaux égaux coquille/preload testés (`pont.test.ts:103-183`, `memoire.test.ts:304`).
- Copies de travail : `telephone.ts:730` `DOSSIER_LECTURES`, `:754` `viderLectures` (vidées au lancement, `main.ts:615`) ; mode d'essai : rien de réel sans dossier d'essai (`telephone.ts:1012`, `TRACKER_BANC_TELEPHONE`) ; profil `TRACKER_PROFIL` (`main.ts:149`).
- Page : `src/platform/desktopBridge.ts` seul lecteur de `trackerBureau`, figé par `src/architecture.test.ts:296-310` ; `wirelessPhone.ts` modèle de module avec abonnement.
- Import : `src/hooks/sessionLibrary/importer.ts:180` `importEntries` (pose `importing`, relâché en `finally`) ; un seul FIT ouvre la fenêtre d'activité (`:237`, `:267` `askWatchActivity`), à éviter ici ; `:98` `confirmWatchFolder` / `answerImportQuestion` oui ou non ; doublon par `addGpx` (statut `duplicate`, `memory.ts:118` `findSessionAt`).
- Synchronisation : `sync.ts:1132` refuse en `busy` si `importing` ; `phoneSync.ts:60` attend 3 s et repart seul : le sens « l'import passe d'abord » est couvert ; reste « synchronisation en cours, l'import attend ».
- Chevauchement : `summary.startMs`/`endMs` (`library/record.ts:188-189`) ; `fitToGpx` ne rend que `startMs` (`:84`, `:123`) : ajouter `endMs`.
- Sports : `fitToGpx.ts:18` `FIT_SPORT_NAMES` a 11 walking, 17 hiking, 19 paddling, 37 stand_up_paddleboarding, 41 kayaking, 88 canoeing ; c'est `naming.ts:51` `FOREIGN_TYPES` qui manque ; `fitToGpx.test.ts:147-150` affirme `guessSport('walking') === null` (à changer).
- Bandeau : `IncomingNotice` (`store.ts:15`), `components/IncomingFileNotice.tsx` (`AppShell.tsx:260`) ; question `ImportQuestion.tsx` (`AppShell.tsx:295`) ; démarrage `main.tsx:120` comme `startIncomingFiles` ; lien `core/parentPage.ts:146` `libraryPath(family)`.
- Banc : `outils/banc/import-fit.mjs` (`charge-ts.mjs`, `buildFitActivity`, `FitSessionDeveloperSpec`) ; ports pris dans `exe-tous.mjs` : 9630, 9635, 9660, 9670, 9680, 9690.

## Fichiers
Coquille :
- `bureau/montreScript.ts` (neuf) : le script PowerShell en texte, adapté de `D:\gong tracker\Gtracker\montre\montre-mtp.ps1` (à recopier, jamais appeler là-bas) ; actions `presence`, `activites`, `recopier` (sans `copier` ni `journaux`) ; `presence` voit aussi un lecteur amovible portant `GARMIN\APPS` ; ASCII, paramètres par `TRACKER_MONTRE_*`.
- `bureau/montre.ts` (neuf) : lecture de la sortie (`MONTRE`, `LECTEUR`, `ACTIVITE nom|octets|date`, `FICHIER`, `RESULTAT mot code`) ; deux sources sous une interface (MTP par PowerShell ; dossier par `fs` pour le lecteur à lettre et la fausse montre) ; registre `montre/vus.json` du profil par montre, (nom, taille) → `vu` | `attente`, abîmé = vide ; recopie dans `montre/lectures/` (vidé au lancement), FIT en attente dans `montre/en-attente/` ; guet lent tant que le programme est ouvert, annonce à chaque branchement ; canaux `montre:etat`, `montre:lireOctets({nom})`, `montre:marquer({noms, issue})`, avis `montre:annonce` ; journal sans nom ni chemin ; essai : `TRACKER_BANC_MONTRE=<dossier>` (fausse montre) ou `=mtp` (vraie montre, lecture seule), `TRACKER_BANC_MONTRE_RYTHME_MS` ; en mode d'essai sans ces variables, PowerShell n'est jamais lancé.
- `bureau/main.ts` (`creerMontre(profil)` dans `brancherPont`, `avertirPage`, arrêt sur `will-quit`), `bureau/preload.ts` (objet `montre` : trois fonctions et `surAnnonce`).

Page :
- `src/platform/desktopBridge.ts` (types `DesktopWatchBridge`) ; `src/platform/watchCable.ts` (neuf, seul lecteur de `.montre`) : `watchCableAvailable`, `watchState`, `onWatchAnnounce`, `readWatchFile`, `markWatchFiles`.
- `src/library/watchIntake.ts` (neuf, pur) : classement (pas une activité → vu ; refusé sans position → vu, cité une fois ; même départ → vu sans bruit ; chevauchement [début, fin] avec la mémoire → attente ; sinon nouveau) ; question si plus d'un nouveau ; marques selon la réponse ; phrase du bandeau et familles en lien.
- `src/hooks/sessionLibrary/watchPlug.ts` (neuf, modèle `incoming.ts`) : attend `lib.opening` et la fin du balayage, rien si `canImportSessions` faux ; attend que `importing` soit libre, sans le tenir pendant la question ; range par `importFitBytes(bytes, name, { askActivity: false })` sorti d'`importEntries` (même corps pour les deux) ; marque à la fin seulement ; échec d'écriture = rien de marqué.
- `store.ts` (`watchQuestion: { count } | null`, `IncomingNotice.libraries?: SportFamily[]`), `ImportQuestion.tsx` (variante montre : « Tout importer », « Pas maintenant », « Ignorer celles-ci »), `IncomingFileNotice.tsx` (« Voir la bibliothèque » par `libraryPath`, un bouton par famille), `main.tsx` (`startWatchPlug()` si `watchCableAvailable()`).
- `fitToGpx.ts` (`endMs`) ; `naming.ts` `FOREIGN_TYPES` : walking, hiking, mountaineering → running ; paddling, standuppaddleboarding, kayaking, canoeing → surf.

## Choix tranchés par l'orchestrateur (07/12)
- **Marche et randonnée natives** → activité de départ « Marche » (`MARCHE_ACTIVITY`, `a-marche`), comme `watchActivities` le fait pour `SURF_FOIL_ACTIVITY` : une petite table nom de sport FIT → activité de départ, à côté du calcul. Si l'activité « Marche » a été supprimée, `sessionActivity` décide (règle du lot 246).
- Aviron, nage, wakeboard, ski nautique, bateau à moteur : sans calcul (`null`), comme aujourd'hui.
- Identité de la montre : son nom vu dans Windows.
- Mode « Garmin » plutôt que MTP : ne rien dire, sauf si c'est reconnaissable vite (identifiant de vendeur 091E sans dossier).
- Guet : un relevé court toutes les 10 à 15 s ; si un relevé coûte plus d'une seconde de processeur, PowerShell gardé ouvert qui ne regarde qu'aux branchements d'appareil.
- Mémoire absente ou en lecture seule : un bandeau une fois, rien de marqué.

## Ordre
1. Table des sports (calcul et Marche) et `endMs`, tests. 2. `watchIntake.ts`, tests. 3. `importFitBytes` sorti d'`importEntries` sans changer son comportement. 4. `montreScript.ts`, `montre.ts`, tests sur source simulée. 5. Pont (`main.ts`, `preload.ts`, `desktopBridge.ts`, `watchCable.ts`, `architecture.test.ts`). 6. `watchPlug.ts`, question, bandeau, démarrage. 7. Banc `exe-montre.mjs`. 8. `node outils/verif.mjs --rapide`.

## Tests
- `bureau/montre.test.ts` : sortie lue (lignes mêlées, `RESULTAT DELAI 4`, `AUCUNE_MONTRE`) ; nouveaux (même nom, autre taille = nouveau) ; registre abîmé ; annonce répétée tant que rien n'est marqué ; erreur de copie ne marque rien ; `attente` déplace la copie ; `GARMIN` sans `APPS` ignoré ; mode d'essai sans variable ne lance rien ; canaux égaux au preload ; script ASCII, sans `Delete`, `MoveHere`, `Remove-Item`, ni `CopyHere` hors de la destination ; sous Windows seulement, analyse du script par le `Parser` de PowerShell sans l'exécuter (modèle `pareFeu.test.ts:384`).
- `watchIntake.test.ts` : bornes du chevauchement, 1 ou 2 nouveaux, chaque réponse, singulier et pluriel, phrase de l'attente.
- `fitToGpx.test.ts` (37 → surf, 11 et 17 → running et Marche, 41 → surf, `endMs`) et `naming.test`.
- `watchPlug.test.ts` (faux pont) : attend `importing`, aucune question d'activité, doublon marqué en silence, échec non marqué.

## Banc `outils/banc/exe-montre.mjs` (neuf)
Programme en mode d'essai, profil et mémoire en dossier temporaire, fausse montre (dossier avec `GARMIN\APPS` et `GARMIN\Activity`, FIT de `buildFitActivity`), branchement simulé en créant ou retirant `APPS`. Cas : un FIT de notre application importé sans question, bandeau et lien ; trois FIT : question, « Pas maintenant » revient au branchement suivant, « Ignorer celles-ci » marque vus ; « Tout importer » ; chevauchement : pas importé, copie gardée, phrase « gardée pour plus tard » ; doublon silencieux ; course, marche et paddle natifs rangés (Course, Marche, Surf) ; synchronisation en cours (téléphone local de `exe-synchroniser` ou faux téléphone) : l'import attend ; montre retirée pendant la copie : erreur dite, retentée ensuite. Port libre (9700, vérifier aussi Gtracker), entrée dans `SCRIPTS_EXE` avec son `quand`, lignes dans `outils/banc/SCRIPTS.md` et `LISEZMOI.md`.

## Essai réel (orchestrateur, lecture seule)
La montre de l'utilisateur est branchée le 07/12 : premier branchement (question sur l'historique), paddle natif rangé en Surf, sortie aussi enregistrée par le téléphone gardée pour plus tard ; profil et mémoire d'essai, jamais le vrai.
