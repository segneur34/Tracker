# Plan du lot 309 (synchronisation sans perte)

Lecture seule : rien lancé. Le code sous `C:\Users\segne\tracker\{src,bureau,android,outils}` n'a pas bougé depuis 929d836, les lignes du brief sont justes. Chemins ci-dessous relatifs à `C:\Users\segne\tracker` ; `SL/` = `src/hooks/sessionLibrary/`.

**Contexte.** M-1 : le cache associe un listage frais à une fiche tenue en mémoire, peut-être plus ancienne. M-2 : `scan` remplace la liste par un listage déjà dépassé. B-1 : le Wi-Fi ne voit pas un fichier qui a grossi.

**Défaut de plus, même famille que M-2 (déduit de la lecture, à prouver par un test avant de corriger).** `addGpx` écrit le GPX, puis la fiche (`SL/addSession.ts:288-289`). Une relecture qui liste entre les deux voit un GPX sans fiche et crée un travail `create`. `runJob` (`SL/summaryQueue.ts:136-142`) écrit alors une fiche neuve sans regarder si la session existe. Activité, repères et séances d'une sortie tout juste finie peuvent être écrasés. À traiter en A.

## M-2 : piste choisie, fondre au lieu d'attendre
- **Attendre crée des interblocages.** `refreshLibrary` et `attach` appellent `flushPending`, donc `addGpx`, à l'intérieur de `lib.opening`. `addGpx` attend `lib.scanCompletion`, parfois plusieurs minutes. Un import peut attendre sans fin une réponse (activité de la montre). `synchronizePhone` relit la mémoire avec `importing` encore vrai. Au téléphone, une écriture suspendue en arrière-plan bloquerait « Mettre à jour ».
- **Fondre** ne crée aucune attente et couvre aussi la suppression.

## Livraison A : pertes et fichier de réglages
**Fichiers** : `SL/memory.ts`, `scan.ts`, `summaryQueue.ts`, `addSession.ts`, `sessionRecords.ts`, `recordWrites.ts`, `lifecycle.ts`, `cache.ts`, `trashRestore.ts`, `sync.ts` (ligne 1160), `couches.test.ts` ; `src/library/libraryCache.ts`, `settingsFile.ts` ; `bureau/sansFil.ts`, `fauxTelephone.ts`. Neuf : `src/hooks/useSessionLibrary.courses.test.ts`.

1. **Tests rouges d'abord** : la sonde M-1 (sans ses `console.log`), puis les courses M-2 ci-dessous.
2. **`memory.ts`, seul à écrire `lib.all`, `knownNames`, `diskStamps` (M-7)** :
   - `resetSessions(): void` (attach, detach) ;
   - `heldStamp(file): FileStat | undefined`, `holdStamp(file, stamp: FileStat | null): void` ;
   - `noteFile(name, present: boolean): void` : met `knownNames` à jour et date le changement dans un journal nom → `{ at, present }` ; `fileMark(): number` ;
   - `arriving: Set<string>`, pendant de `removing` ;
   - `dropSessions(files): void`, `publishFound(found): void` (publication progressive) ;
   - `applyListing({ names, found, stamps, since, editsBefore }): void`.
3. **`applyListing`** : noms du listage corrigés par le journal après `since` ; sessions de `found` moins `removing` et celles retirées depuis ; plus celles de `lib.all` arrivées depuis. Une session gardée de la mémoire garde son tampon tenu, pas celui du listage.
4. **`scan`** : `since = fileMark()` AVANT le premier `f.list`. Écarter des `jobs` les fichiers en arrivée, arrivés ou retirés depuis. La publication progressive suit la même règle.
5. **`addGpx`** : `arriving.add(gpx)` et nom réservé avant la première écriture ; `noteFile` après ; `arriving.delete` en `finally`, après `replaceSession` ; noms rendus si l'écriture échoue. **`runJob` `create`** : rendre `done` si le fichier est dans `arriving` ou `removing`, ou déjà dans `lib.all`, au début et juste avant d'écrire.
6. **`removeSession`** : `noteFile(name, false)` après chaque effacement réussi. Un GPX resté sur le disque doit pouvoir revenir.
7. **Cache (M-1)** : `nextCacheEntries(listed, kept, items, writePending, heldStamp)` ne garde l'entrée que si `sameStamp(heldStamp(file), entry)` ; sinon elle sort, sans passer dans `stillDirty`.
8. **Caches déjà faux sur les appareils** : les ignorer une fois, par un champ neuf de `StoredCache` (ex. `stamped: true`). Pas `RECORD_READER_VERSION` : son sens est autre et un test le fige à 1. Coût : toutes les fiches relues au premier lancement.
9. **Relecture après écriture** : `trashRestore.ts:58` et `sync.ts:1160` rejoignent aujourd'hui une relecture peut-être déjà dépassée. Ajouter `rereadLibrary()` dans `lifecycle.ts` : attendre `lib.refreshing`, puis `refreshLibrary()`. Jamais appelée depuis la relecture elle-même.
10. **B-1** : dans `lireParBlocs`, après le dernier bloc, `lire` d'un octet à `debut = taille` ; réponse non vide = « le fichier a changé de taille ».
11. **M-6** : `buildSettingsFile` sans `takenFrom` ne garde `previous.source` que si son empreinte égale `rawSettingsFingerprint(merged)`.

**Pièges**
- Date nulle (fournisseur Android qui ne la donne pas) : `sameStamp` est strict, ces fiches seront relues à chaque ouverture. Voulu.
- Compatibilité B-1 : le protocole ne change pas. `readBlock` d'Android rend déjà 0 octet au-delà de la fin, et `trames.ts` accepte un bloc vide (`trames.test.ts:244`). Un téléphone plus ancien convient donc ; un programme Windows ancien garde le défaut jusqu'à sa mise à jour.
- M-1 se corrige côté téléphone : il faut l'APK. Celle qui portera le 310 doit contenir A.
- Une lecture refusée arrête **toute** la synchronisation, pas une seule session (`linkedFolder` transforme toute erreur en `SyncLinkError`), comme par le câble ; elle fait aussi échouer la copie de sécurité. Le brief dit « reprise à la passe suivante » : vrai, mais par « Réessayer ».
- Reste non couvert : un fichier de plus de 1 Mio récrit à la même taille pendant la lecture.

**Tests**
- Sonde M-1 : après relecture, nom « nouveau » ; après une saisie sans rapport, « nouveau » sur le disque.
- `nextCacheEntries` : tampon égal → gardée ; différent, absent ou date nulle → retirée. Ancien cache sans le champ → ignoré.
- Relecture bloquée après son listage, dans `useSessionLibrary.courses.test.ts` : (a) `addGpx` complet pendant ce temps → session présente, nom connu ; (b) `removeSession` → ne revient pas ; (c) suppression encore en cours à la fin du balayage → absente.
- (d) Listage pris entre le GPX et la fiche d'un enregistrement avec activité et repères → fiche intacte sur le disque, aucune fiche neuve.
- (e) Écriture de la fiche en échec → nom libéré, session absente. (f) `flushPending` pendant une relecture → se termine.
- `couches.test.ts` : seul `memory.ts` affecte ou modifie (`=`, `.add`, `.set`, `.delete`, `.clear`) ces trois champs.
- `sansFil.test.ts` : fichier allongé entre `lister` et `lire` → erreur, fichier local effacé ; taille multiple exacte de 1 Mio et fichier vide → lus.
- `settingsFile.test.ts` : valeurs changées → `source` retirée ; mêmes valeurs → gardée.

**Banc (6)** : `exe-synchroniser`, le même avec `--sansfil`, `exe-sansfil`, `memoire-disque`, `jeter-analyse`, `imports`.

## Livraison B : vrai moteur et aides communes
**Fichiers** : `SL/sync.test.ts`, `syncRouteFiles.ts`, `sync.ts`, `trashSettle.ts`, `incoming.ts`, `watchPlug.ts`, `placeQueue.ts`, `couches.test.ts` (`LAYERS`) ; `src/library/syncPlan.test.ts`, `trashFolder.ts`, `recordMerge.ts`, `importReport.ts` ; `src/test/syncFolder.fixture.ts` ; `bureau/telephone.ts` et ses tests. Neufs : `SL/syncFiles.ts` (avant `syncRouteFiles`), `src/core/singleFlight.ts` et son test.

1. **M-3, dans `sync.test.ts`**, en changeant les fichiers par `onPlanned` :
   - reste de capteurs d'une autre taille apparu **sur l'ordinateur** → `skipped`, reste intact, pas de GPX. Vers le téléphone par câble, `stat` suit l'ancien listage : prendre `cable: false` ;
   - GPX du téléphone remplacé par un texte de même longueur sans sa fin, `cable: true` (sinon `expect` l'arrête avant `:946`) → `skipped`, rien de copié ;
   - GPX cible apparu entre plan et copie → `skipped`, inchangé ;
   - deux GPX de la même session au téléphone, base sur celui que la liste ne montre pas, même champ changé des deux côtés → `keep: 'record'`, copie entière à la corbeille, les deux valeurs retrouvées.
2. **D-1** : dans `syncPlan.test.ts`, `sync()` devient un adaptateur sur `executeSync`.
   - `held` = `deletions === 'awaitingConfirmation'` ; `scope` → `phoneWritable` et `withoutDeletions` ; `cut` = `linkLost`, `error` ou `failed` non vide (une coupure côté ordinateur n'est pas une `SyncLinkError`).
   - `keep` (5 cas) et `guardLimits` (1 cas) n'existent pas dans `executeSync` : garder une petite aide de lecture et de plan sans exécution, pas d'option de production pour un test.
   - Fausse corbeille `corbeille/<instant>/` → vraie corbeille : remonter `trashOnComputer` et `restoreOnComputer` de `sync.test.ts` dans la fixture, réécrire les attentes sur `trashFiles`.
   - Les nombres de pas changent (témoin, marqueur). Mesurer la durée du cas des coupures : `sync.test.ts` en a déjà trois variantes.
   - **Si une propriété tombe sur le vrai moteur, s'arrêter et le dire ; ne pas ajuster l'attente.**
   - Puis retirer `runFixtureSync`, `SyncRun*`, `syncTrashOf`, `SYNC_TRASH_DIR`.
3. **D-8 / M-5** : `trackedFiles({ folders, pathOf, stale, onPhoneWrite })` rend `expected`, `expect`, `bytesOf`, `write`. Un seul `sameBytes` dans `src/core/basics.ts`, `library/` ne pouvant importer `hooks/`.
   - **Écart au brief** : garder deux règles, côte à côte dans `recordMerge.ts` et commentées. `sameStamp` strict décide de relire ; `sameFileStat` tolère une date nulle. Strict dans l'exécutant, un téléphone sans dates ne se synchroniserait jamais.
4. **D-2** : dans `telephone.ts`, refuser un `.tracker-tmp` voisin qui n'est pas un fichier, et relire après le déplacement. Table de cas commune avec `fauxTelephone.ts`, qui efface le remplacement caché au lieu de le déplacer : attente propre à chacun sur ce point.
5. **D-10** : `singleFileOutcome(report, name)` dans `importReport.ts`, traduit par `incomingVerdict` et `importItem` ; `singleFlight(run, onError)` pour les trois files. `incoming` et `watchPlug` relisent `again` dans leur boucle : garder ce comportement.

**Banc** : `exe-synchroniser` (et `--sansfil`), `exe-sansfil`, `exe-montre`, `fichier-recu`, `import-fit`.

## Règles et vérification
- Règles 10, 12 et 13 de `CLAUDE.md`, plus les couches de `couches.test.ts`. `SUMMARY_CALC_VERSION` ne bouge pas.
- Le lot 308 modifie `outils/`, `src/test/` et des tests : repartir de son commit, surtout avant B (`syncFolder.fixture.ts`, `library.fixture.ts`).
- Par livraison : `npm run verif`, puis le banc. Aucun essai au téléphone nécessaire ; l'utilisateur vérifie à l'usage qu'une synchronisation ordinaire passe.

## Questions
**Mineures (réponse par défaut)**
- Relire toutes les fiches une fois après la mise à jour ? Oui : sinon un cache déjà faux le reste.
- Wi-Fi, fichier changé pendant la lecture : arrêter avec « Réessayer », comme par le câble ? Oui. Si cela revient souvent pendant un recalcul, une reprise automatique ferait un lot à part.
- M-6 : réglages changés puis remis à l'identique, la mention « pris du téléphone » ne revient pas. Accepté ; au pire, un bandeau de plus.

**Majeures** : aucune.

## Choix de l'orchestrateur (20/12)

- Les trois questions mineures suivent la réponse par défaut du plan.
- Deux livraisons commitées à part : A (pertes, fichier de réglages), puis B (vrai moteur, aides communes).
- Le défaut de plus (fiche écrasée entre le GPX et sa fiche) se corrige en A si son test échoue d'abord.

## À reprendre en livraison B (relecture de la livraison A, 20/12)

- `arriving` (`memory.ts`) ne porte que des noms, sans dossier : après un changement de dossier pendant une écriture lente, une session de même nom du nouveau dossier peut manquer à la liste jusqu'à la relecture suivante (rien de perdu sur le disque) ; la ranger par dossier et nom.
- Déjà là avant le lot : le `catch` de `addGpx` efface des noms que la mémoire croyait libres ; un fichier de même nom arrivé sans avoir été listé serait effacé. Vérifier sur le disque avant d'effacer, ou n'effacer que ce que l'ajout a écrit.

## Restes notés à la livraison B (21/12), sans effet connu aujourd'hui

- `removing` (`memory.ts`) reste rangé par nom seul, sans dossier, comme l'était `arriving`.
- `addGpx` écrase encore à l'écriture un GPX de même nom arrivé sans avoir été listé (l'échec, lui, ne l'efface plus).
- `resetPlaceSearch` (`placeQueue.ts`) n'a aucun appelant : à retirer au lot 315.
- `syncRoutes.test.ts` garde son propre petit exécutant.
- Deux étiquettes du plan pur ne se retrouvent pas sur l'exécutant, sans que le résultat change : une session de la corbeille de l'ordinateur refusée (« keep ») est sortie de la corbeille avant le plan, et une session annotée au téléphone après sa suppression revient d'elle-même.
