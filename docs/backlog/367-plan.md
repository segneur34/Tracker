# PLAN DU LOT 367 : fenêtre guidée du premier lancement (lecture seule ; rien exécuté, tout est déduit du code)

**CONTEXTE.** Sur un PC neuf, il faut trouver seul la carte Mémoire, puis Réglages › Connexion, puis « Synchroniser ». Les moteurs existent (dossier 365/366, liaison par code, synchronisation). Le 367 ajoute une fenêtre qui les enchaîne, sans nouveau canal de la coquille.

## 1. CONSTATS
- **Dossier retenu** : `openDesktopMemory` (`src/platform/memoryFolder.ts:762`) pose `{state:'none', proposal}` seulement si la coquille répond `aucun`. `missing` et `unreadable` sont distincts. Un `coquille.json` abîmé vaut aussi « aucun » (`bureau/memoire.ts`, `lireCoquille`).
- **Choix en un seul geste** : `chooseDesktopFolder` (`memoryFolder.ts:793`) choisit ET adopte. Il faut le couper en deux pour l'écran « déjà rempli ». Le candidat se lit déjà sans écriture : `createDiskFolder('candidat')`, `diskMemory.ts`.
- **PIÈGE, page rechargée** : sur un PC neuf, un dossier déjà rempli porte des réglages. `syncSettings` les reprend, puis `applySettingsChange` recharge la page (`deviceSettings.ts:584-591`). La fenêtre perdrait son étape. Après la première synchronisation, pas de rechargement (réglages déjà datés).
- **Profil et autorisations** : `shouldPromptProfile` exige `native`, et la carte des autorisations n'existe qu'au téléphone. Rien à faire attendre sur le PC. L'astuce du jour n'est que sur `/accueil` (`Home.tsx:91`).
- **Superposition** : `startWatchAutoSync(openPhoneSyncWindow)` (`PhoneSyncButton.tsx:211`) peut ouvrir seule la fenêtre de synchronisation, montre branchée.
- **Relecture des itinéraires** : l'effet `routeStore.reload()` de `PhoneSyncWindow` tourne même fenêtre fermée.
- **Avancement** : `onProgress` (`sync.ts:996-1057`) compte des FICHIERS. « Sortie 1 sur 312 » n'existe pas.
- **`Dialog`** : ajoute × et se ferme au clic au dehors ; aucun focus posé. Taille minimale du programme : 360 × 480 (`bureau/main.ts:766`).

## 2. CONCEPTION
**Ouverture.** `isDesktopApp()`, `status === 'unavailable'`, `desktopMemoryPlace()?.state === 'none'`, et pas encore fermée pendant ce lancement. À suivre par `useLibraryFields('status')`, car l'ouverture peut dépasser les 1,5 s de `main.tsx`.
- « Plus tard » à l'étape dossier : fermée jusqu'au prochain lancement, la carte Mémoire est dessous, refus éventuel compris. Au lancement suivant, toujours sans dossier, la fenêtre se rouvre.
- Dossier choisi : elle ne revient plus seule.

**Mémoire de l'étape.** Une clé `STORAGE_KEYS.premierLancement`, `{ pending: boolean; resumeAt: number | null }`, classée `donnee` dans `resetPlan.ts`.
- `pending` : posé à la première ouverture ; ôté quand un échange a eu lieu (`synced`, sans refus ni liaison perdue) ou quand la base d'un téléphone porte `syncedAtMs`.
- `resumeAt` : posé avant `chooseFolder`, puis reposé à l'issue `chosen`. Valable 2 minutes, ôté à la lecture ou par « Plus tard ». Il rouvre l'étape téléphone après le rechargement. **Ne pas l'effacer juste après `chooseFolder`** : le code continue un instant après `location.reload()`.

**« Reprendre l'installation ».** Visible si `pending` et s'il reste une étape, sous la ligne d'état de Réglages › Mémoire (carte repliée comprise, sans dossier aussi). L'étape se déduit des faits : pas de dossier → dossier ; `phoneKnownNow()` faux → téléphone ; sinon synchronisation. Sur le PC actuel, `pending` n'a jamais été posé : rien.

**Étape dossier.**
- À l'ouverture, compter les sorties du dossier proposé : s'il y en a, l'écran « déjà rempli » vient d'emblée.
- Compte : un seul listage de `sessions/`, GPX non vides (`isGpxFileName`, `size > 0`), aucun fichier ouvert.
- Dossier ordinaire choisi : adopté tout de suite, sans clic de plus, et l'étape 2 dit où.
- Si la carte de dessous adopte un dossier (clavier), l'étape avance seule.

**Étape téléphone.** `useWirelessPhones` tel quel, monté dans cette étape seulement.
- « Relier mon téléphone » : `setActive(true)` si éteint, puis `startPairing()` dès que `state.ecoute` (même motif que `?bloc=relier`, `WirelessPhoneCard.tsx`).
- Phrases reprises de `library/wirelessPhone.ts` : `firewallNotice`, `authorizationMessage`, `wrongCodesText`, `describeWireless`, `pairingAddress`.
- Téléphone déjà connu, ou sans-fil absent de la coquille : étape sautée.
- `WirelessPhoneCard` n'est pas touchée.

**Étape synchronisation.** `usePhoneSync` et `synchronizeWithPhone`, avec les vues sorties de `PhoneSyncButton`.
- État local `launched` : un ancien compte rendu (`over`) ne s'affiche pas à la reprise.
- Fermer pendant l'échange : il continue, la barre du haut le montre. Fermer pendant une attente vaut « Annuler », comme aujourd'hui. Question : `leavePhoneSyncQuestion`.
- `openPhoneSyncWindow` ne fait rien tant que la fenêtre guidée est ouverte : jamais deux fenêtres, et la première synchronisation attend son clic.
- « Tout est prêt » seulement si l'issue est complète, avec ses notes. Sinon `ReportView`, avec « Recommencer ».
- Sorties : `sessions.length`, une fois `scanning.creating` fini. Itinéraires : `useRouteLibrary`, si `loaded`, monté pendant toute l'étape. Profil : tuile montrée s'il a au moins un champ rempli.
- « Voir mes sorties » mène à `RECENT_PATH`, où le bandeau « Prendre ceux de « Redmi » » paraît déjà.

**Clavier et taille.** Échap et × valent « Plus tard ». Clic au dehors sans effet (`Dialog` : `closeOnBackdrop?: boolean`, vrai par défaut). Focus sur le bouton principal à chaque écran. `aria-live` sur l'état seulement, jamais sur le décompte. Sous 560 px de large ou 600 px de haut, le dessin du téléphone disparaît. Couleurs : `--voile`, `--voile-soft`, `--success`, `--danger-soft`, `--surface-sunken`, `--line-strong` ; clair, sombre et économe suivent d'eux-mêmes.

## 3. ÉTAPES
**A. Possible tout de suite (hors des fichiers du 368/369)**
1. `src/platform/folderRefusal.ts` : exporter `folderRefusalReason(r): string` (la raison sans la suite). `FolderRefusedError.refusal: FolderRefusal | null`.
2. `src/platform/memoryFolder.ts` : `DesktopChoiceStart` gagne `'candidate'` ; `inspectDesktopFolder(start: 'proposed' | 'documents'): Promise<DesktopCandidate | null>`, `DesktopCandidate = { path; inside; sessions }`. Un seul code de choix : `chooseDesktopFolder` s'appuie dessus, comportement de la carte inchangé.
3. `lifecycle.ts` : `FolderChoice` refusé porte `refusal`. Exporter `inspectFolder` par `useSessionLibrary.ts`, et mettre à jour `couches.test.ts`.
4. `src/library/firstRun.ts` (pur) : `firstRunOpens(...)`, `nextInstallStep(facts): 'folder' | 'phone' | 'sync' | null`, `resumeStillValid(at, now)`, `countSessions(entries)`, `refusalText(refusal)`, `readyTexts(...)`.
5. `src/hooks/firstRunGuide.ts` (magasin sans React : `openGuide`, `closeGuide`, `guideOpen`) et `src/hooks/usePhoneApp.ts` (état et gestes sortis de `PhoneAppCard`, qui s'en sert).
6. `src/components/firstRun/` : `FirstRunWindow.tsx`, `FolderStep.tsx`, `PhoneStep.tsx`, `firstRun.css`.

**B. Une fois le 368/369 commité**

7. `src/components/PhoneSyncViews.tsx` : y déplacer sans les changer `ProgressView`, `WaitView`, `QuestionView`, `ReportView`, `Rows`, `Alert`, `Detail`. `PhoneSyncButton` les importe.
8. `sync.ts` et `phoneSync.ts` : `onProgress(done, total, sessions?: { done; total })`, rang dans `plan.items`. Étape `syncing` et `SyncWait` : `sessions` facultatif. À une reprise, ajouter les sessions déjà faites qui ne sont plus au plan.
9. `SyncStep.tsx`, garde dans `openPhoneSyncWindow`, pose dans `AppShell` à côté de `PhoneSyncWindow`, bouton dans `MemoryStatus`, `Home` : porte des tutoriels à `'wait'` tant que la fenêtre est ouverte.
10. Banc, relecture, documents (INVENTAIRE, ETAT, DECISIONS §8 et §11, BACKLOG).

**Règles** : 12 (ni `sessionStorage` ni pont hors de `platform/`), 13 (calcul dans `library/`, magasin de `hooks/` sans hook importé hors des points d'entrée admis), variables de `tokens.css`.

## 4. ÉCARTS ENTRE MAQUETTE ET RÉALITÉ
| Maquette | Correction |
|---|---|
| « Rien ne sera supprimé » toujours | Faux si le dossier repris a déjà connu un téléphone (`synchro/`, paire suivie) : phrase ôtée dans ce cas |
| « Le PC va recevoir… » | Dossier déjà rempli : « Chaque appareil va recevoir ce qui lui manque. » |
| « 128 sorties sur 312 » | Montré si `sessions` est connu ; sinon « Ce qui est déjà arrivé est gardé. » |
| « Le téléphone ne répond plus » | Liaison perdue seulement. Téléphone pas encore là, pare-feu, ordinateur occupé : `WaitView` et son titre |
| « Annuler » ferme | Oui, et l'attente s'arrête ; ce qui est fait reste |
| « Encore 1 min 42 s » | « Encore 1 min 42 » (`formatShortDuration`) |
| Aucun × | × gardé (`Dialog`), même effet que « Plus tard » |
| « L'écran restera allumé » | Vrai avec l'application du 369 seulement |

## 5. TEXTES MANQUANTS
- Étape 2, autre dossier que le proposé : « Vos sorties seront gardées dans {dossier}. » (dans OneDrive : `IN_ONEDRIVE_TEXT` à la suite).
- Refus : « Windows ne laisse pas Tracker écrire dans « {dossier} ». Rien n'y a été créé. » pour `systeme`, `acces`, `protege` ({dossier} sans le « \Tracker » ajouté) ; autres raisons : leur phrase, puis « Rien n'y a été créé. ». Sans conseil : « Choisissez un autre endroit. »
- Sans dossier proposé : « Choisissez où garder vos sorties sur ce PC. »
- Attentes : « Ouverture du dossier… » ; « Préparation de la liaison… »
- Code expiré : titre « Ce code n'est plus valable », « Demandez-en un autre, puis tapez-le sur le téléphone. », bouton « Nouveau code ».
- Une sortie : « Tracker y a trouvé 1 sortie. Elle s'affichera dès que vous l'utiliserez ; rien n'y est effacé. »
- Avancement après les sorties : « Itinéraires et réglages… » ; fichier enregistré : « Fichier enregistré : {chemin} »
- Programme sans l'application du téléphone : tout le bloc « Tracker n'est pas encore sur le téléphone ? » est caché.

## 6. TESTS
- `firstRun.test.ts` : chaque état de la mémoire (seul `none` ouvre), navigateur, téléphone, déjà fermée ; étape selon les faits ; `resumeAt` périmé ou dans le futur ; compte (GPX vide, `.GPX`, fiches, dossiers) ; chaque raison de refus.
- `memoryFolder` : inspecter n'adopte ni n'écrit rien ; `candidate` adopte le dossier inspecté ; sous-dossier refusé ; renoncement.
- `firstRunGuide.test.ts` : une fois par lancement, marque gardée quand la page se recharge, `pending` ôté.
- `phoneSync.test.ts` : compte des sorties après coupure et reprise. Tests à liste fermée : `resetPlan`, `couches`, `exe-tous.test.mjs`.

## 7. BANC
**Neuf : `exe-premier-lancement.mjs`**, port 9720, ajouté à `SCRIPTS_EXE`. Coquille non emballée par troisième argument, comme `memoire-disque.mjs`. Dossiers temporaires et `bureau/dist/fauxTelephone.js`. Un programme par cas, car `TRACKER_BANC_DOSSIER` est fixe pour un lancement :
- a. parcours complet : rien sur le disque avant le clic, sans-fil allumé, code lu, faux téléphone relié, rien d'écrit avant « Synchroniser », nombres finaux égaux au disque, puis relance : rien ne s'ouvre et pas de « Reprendre » ;
- b. `ProgramW6432` détourné : refus, dossier conseillé, adopté ; « Plus tard » au téléphone, « Reprendre » rouvre au téléphone ;
- c. dossier rempli avec réglages : bon compte, rien d'écrit avant le clic, page rechargée, étape téléphone retrouvée ;
- d. « Plus tard » au dossier : carte Mémoire, relance, la fenêtre revient ; Échap ; clic au dehors sans effet ;
- e. code expiré (`TRACKER_BANC_SANSFIL_FENETRE_MS`), codes faux, pare-feu `bloque` ; téléphone relié puis « Plus tard », « Reprendre » rouvre à la synchronisation ;
- f. liaison coupée en route, puis reprise seule ;
- g. PC déjà servi, dossier introuvable, `coquille.json` illisible : rien ne s'ouvre.

Relevés à 360 × 480 et en sombre dans a. Environ une minute visée, à mesurer.

**Scripts gênés** : seul `memoire-disque.mjs` lance sans `TRACKER_MEMOIRE` (cas a, c, e, f, g, h, i). Ajouter `fermerAccueil(b)` (attend `.first-run`, clique « Plus tard ») après chaque `go('/')` sans dossier retenu ; les contrôles de la carte restent tels quels. Attention, `go` recharge la page : la fenêtre revient à chaque fois tant qu'aucun dossier n'est retenu. Les autres `exe-*` et `passe.mjs --exe` posent `TRACKER_MEMOIRE` : rien à changer. À rejouer après l'étape 7 : `synchroniser` avec et sans `--sansfil`, `sansfil`, `application`, `montre`.

**Essai utilisateur** : aucun de plus. Celui du 368/369 (vrai PC neuf, Wi-Fi) se fait par cette fenêtre.

## 8. RISQUES ET À REVÉRIFIER APRÈS LE 368/369
- Étapes `firstStart` et `safetyCopy` bien parties ; nouveau texte de `describeWait` ; `SyncWait.departure` ; champ `notKept` à montrer sous « Tout est prêt » ; annonce au téléphone active aussi quand la synchronisation part d'ici.
- Un PC servi dont `coquille.json` est abîmé verra la fenêtre. S'il utilisait le dossier proposé, l'écran « déjà rempli » lui rend ses sorties ; sinon, il devra le désigner.
- Le compte avant adoption peut dépasser d'une ou deux la liste finale (sorties en double).
- `sync.ts` est touché : relecture obligatoire.

## 9. QUESTION POUR L'UTILISATEUR (non bloquante)
À la fin de l'installation, un bandeau demande s'il faut prendre les réglages du téléphone (activités, couleurs, unités). Le garder, ou les prendre d'office sur un PC tout neuf ? Je propose de garder le bandeau : c'est la règle actuelle.

## Tranché par l'orchestrateur (27/12)

- §9 : le bandeau des réglages reste, c'est la règle actuelle (`docs/DECISIONS.md` §8) ; rien n'est pris d'office.
- Tout le lot se code après le commit du 368/369, étapes A et B ensemble.
- Les écarts du §4 et les textes du §5 sont acceptés : la phrase « Rien ne sera supprimé » n'apparaît que là où elle est vraie.

## Reprise (27/12)

- Lots 365/366 (295bafdb) et 369/368 (fdf7a1b0) commités, vérifiés, relus. Le 367 est en cours dans l'arbre, non commité : repartir de `git status` et `git diff`, ne pas le refaire.
- Reste ensuite : `npm run verif`, relecture, banc (`exe-premier-lancement`, mémoire, synchroniser avec et sans `--sansfil`, application), commit « à valider ».
- Accord donné par l'utilisateur le 27/12 : une fois tout bon, construire APK et programme Windows 1.1.27, les mettre dans le dossier livraison, installer sur ce PC et sur le téléphone. Ni envoi GitHub, ni montre.
