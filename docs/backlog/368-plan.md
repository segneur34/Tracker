# PLAN : LOT 369 + 368 (lecture seule, rien modifié, rien exécuté ; tout est déduit du code)

**CONTEXTE.** Le téléphone ferme la liaison dès que Tracker quitte l'écran (`ComputerLinkPlugin.java:364`). La page ne tient l'écran que 30 s après la dernière demande hors `ping`. La copie relit alors les 210 Mo, exige un clic, repart de zéro à chaque coupure et bloque tout.
**Parti pris.** Supprimer la copie préalable. À la première rencontre, garder l'ancienne version de chaque fichier juste avant de le remplacer, et rien d'autre. Sur un PC neuf il n'y a rien à remplacer, donc aucune copie, sans dépendre d'un test « aucune session ».

## 1. PREUVE (PC sans session → téléphone)
Première rencontre = `syncPair` rend `first !== null`, donc `base: null` (syncPlan.ts:136-149). La copie actuelle n'est faite que dans ce cas (sync.ts:464).

| Canal | Où | Verdict |
|---|---|---|
| Sessions : retrait | `line` toujours nulle, donc seulement `fresh`/`both`/`deletedOnBoth(null)` (syncPlan.ts:717-731) ; « retirer du téléphone » exige `pair.first === null` (:579) | PROUVÉ SÛR |
| GPX, capteurs | `copy` refusée si le GPX existe (sync.ts:930), `writeNew` (:764) ; sans session au PC, aucune op vers le téléphone | PROUVÉ SÛR |
| Fiches | `writeRecord`/`copyRecord` seulement si la session est des DEUX côtés (syncPlan.ts:601-650) | PROUVÉ SÛR sans session au PC ; sinon PEUT REMPLACER |
| Sessions du PC illisibles ou sans fiche | sans identité → `unknown`, jamais touchées (:408-411, :735) ; listage en erreur → la synchro s'arrête | PROUVÉ SÛR |
| Corbeille du PC pleine | session laissée au téléphone, `hold` écrit au PC seul (:576-580) ; itinéraires de même (syncRoutes.ts:464-468) | PROUVÉ SÛR |
| Itinéraires | retrait impossible sans base (:467) ; même identité des deux côtés, contenu différent → la date la plus récente gagne (:486-500), la perdante va d'abord à la corbeille du PC | PEUT REMPLACER si le PC a des itinéraires |
| `reglages/<pc>.json` | création ; nom déjà pris par un autre appareil → laissé (syncExtras.ts:181) ; ancienne copie du MÊME PC remplacée (:148) | PROUVÉ SÛR pour les réglages du téléphone |
| Réglages d'un 3e appareil | la date la plus récente gagne (:150) | PEUT REMPLACER une copie, jamais le fichier du téléphone |
| Profil, photo, matériel, séances, tests | indirect : le téléphone fond le fichier du PC à sa relecture (deviceSettings.ts:357, settingsMerge.ts:384). Élément sans date = 0 : ajoute, ne remplace pas. Élément saisi au PC et plus récent (ou horloge du PC en avance) : gagne | SÛR si le PC n'a rien saisi ; sinon PEUT REMPLACER (règle voulue du 26/12) |
| `fc-repos.json` | union, le PC passe d'abord, 60 au plus (restingHrStore.ts:61) | SÛR sans test au PC ; sinon PEUT REMPLACER, voire évincer les plus anciens |
| `tracker.json` | seulement `id`, `passage`, `synchro`, autres champs gardés (syncBase.ts:223-281) ; aucune horloge dans l'appariement | PROUVÉ SÛR |
| Corbeille du téléphone | écrite seulement par un retrait ; `remove` lève toujours (phoneCable.ts) | PROUVÉ SÛR |
| « Tout supprimer » au PC | identifiant retiré avant l'effacement (reset.ts:145-151) → première rencontre | PROUVÉ SÛR |
| **PC déjà synchronisé puis vidé à la main** (marqueur et `synchro/` restés) | paire SUIVIE → retraits, garde-fou au-delà de 10 ou du quart (:470) | PEUT RETIRER (vers les corbeilles, 30 j). Aucune copie n'est faite aujourd'hui non plus dans ce cas |
| Application ancienne du téléphone | sans capacité « ecriture » → `cannotWrite` ; sans `appareil` au marqueur → son fichier gagne (:149) | PROUVÉ SÛR |

**Conclusion franche.** « Aucune session au PC » ne suffit PAS. Condition exacte : première rencontre ET `sessions/` et `itineraires/` vides au PC, ET pas de test dans `fc-repos.json`, ET dans `reglages/` le seul fichier du PC, sans élément daté (`edits` vide). Un PC neuf la remplit, sauf si l'on y a rempli son profil avant de synchroniser. Le parti pris couvre aussi ces écarts.

## 2. POURQUOI LA COPIE ÉCHOUE
**Prouvé**
- Les demandes de la copie passent bien par `exchanged()` (ComputerLinkCommands.java:70, `lire` et `listerTout` compris), qui prévient la page (au plus 1 fois/s) et prolonge l'écran de 30 s. **Le code n'explique donc pas une veille pendant des lectures qui s'enchaînent.** Un bloc fait 1 Mio, avec un délai de 30 s par demande et aucun délai total.
- Silences sans aucune demande : l'écran « Commencer » et le choix du dossier (sans limite), `cp` de la mémoire du PC (copieSecurite.ts:135, avant la première lecture du téléphone), la relecture finale (:149).
- Une coupure d'une seconde tue tout : `lireBrut` reste attaché à l'ancienne liaison (sansFil.ts, `lireBrut`).
- Boucle : chaque reprise rappelle `beforeWrites` → « Commencer » → copie neuve (phoneSync.ts:298-308). Le témoin n'est écrit qu'APRÈS une copie réussie (sync.ts:489), donc rien n'est repris. `MAX_LOST_RESUMES` = 3 : jusqu'à 4 dossiers « incomplète » par clic.
- Le dossier n'est créé qu'après le listage (:132). Comme des « incomplète » existent, le nom refusé et le dossier des copies impossible à créer sont écartés.

**Probable, par ordre**
1. Liaison coupée (Wi-Fi, ou verrouillage à la main) pendant une copie longue. La veille peut être la CONSÉQUENCE : plus de demandes, donc écran rendu 30 s après, donc Tracker fermé.
2. Silence pendant `cp`, si la mémoire de ce PC n'était pas vide.
3. Un fichier du téléphone réécrit pendant la copie : « a changé de taille ».
4. Écriture refusée au PC en cours de route (antivirus, OneDrive).

Durée estimée, non mesurée : 210 Mo et environ 900 allers-retours, soit 50 à 100 s.
**Pour trancher** : sur l'autre PC, `%APPDATA%\Tracker\journal.txt`, ligne « téléphone parti (ferme / silence / coupure) » ; et dans un dossier « incomplète », `telephone` est-il vide (cas 2) ou non ?

## 3. CONCEPTION
**369, par Wi-Fi**
- Champ facultatif `synchro: true|false` dans le `ping` existant, PAS de nouvelle commande : un type inconnu ferme la liaison (ComputerLinkProtocol.java:439), alors qu'un champ en plus est ignoré par l'ancienne application (`default` de `readMessage` ne lit que `id`). PC ancien : champ absent, règle actuelle des 30 s.
- Le PC l'envoie au début, toutes les 15 s, dès qu'un téléphone se relie, et `false` à la fin. Actif à toutes les étapes sauf `idle`, `noPhone`, `over` ; question comprise.
- Au téléphone, l'écran est tenu jusqu'à min(dernière annonce + 60 s, dernière vraie demande + 10 min). Les 60 s valent aussi liaison tombée, pour laisser la reliaison se faire (toutes les 20 s).
- **Câble** : aucun canal vers l'application. `adb` ne dépend pas de l'application à l'écran, donc la veille ne coupe pas la liaison ; à confirmer par l'essai. Ne pas toucher aux réglages d'Android.

**368**
- Garde active si `pair.first !== null` ou si la base n'a jamais fini (`syncedAtMs === null`). Avant chaque remplacement, des deux côtés, si `syncFileRole(path)` vaut session, route, settings ou restingHr et que le contenu change : ancienne version écrite dans `<copies>\<date>\ordinateur|telephone\…`, puis remplacement.
- Dossier créé au premier fichier gardé. Jamais de GPX ni de capteurs de session (jamais remplacés). Ordre de grandeur : quelques dizaines de Ko par session commune, 0 octet sur un PC neuf.
- Si un fichier de réglages du PC porte des `edits` datés, garder aussi le fichier de réglages du téléphone.
- Échec : essai dans `<profil>\copies`, sinon le fichier est noté et la synchro continue.
- **Interruption** : ce qui est déjà gardé est une copie valable, plus jamais nommée « incomplète ». À la reprise, un fichier déjà traité n'a plus d'opération, donc rien ne recommence. Même dossier pendant tout un lancement ; première version gardée, jamais écrasée (`wx`).
- **Téléphone coupé** : l'attente existante (`waiting`) dit quoi faire et reprend seule, sans clic, puisqu'il n'y a plus d'écran de départ.
- **Anciens dossiers « incomplète »** : un bouton (Réglages › Mémoire, et fin d'une synchro réussie) les met à la Corbeille de WINDOWS (`shell.trashItem`, récupérable). Reconnus si tout est vrai : enfant direct du dossier des copies, vrai dossier (`lstat`, pas un lien), nom `AAAA-MM-JJ HH-MM-SS[ (n)] incomplète`, contenu limité à `ordinateur` et/ou `telephone`. La page n'envoie aucun chemin. Le code qui créait ces dossiers disparaît.

## 4. ÉTAPES
**A. 369**
1. `bureau/trames.ts` : `CommandePing = { type:'ping'; id; synchro?: boolean }` + lecture ; vecteurs régénérés par `bureau/essais/vecteurs.ts` ; `bureau/fauxTelephone.ts` retient `synchro`.
2. `bureau/sansFil.ts` : `annoncerSynchro(actif: boolean): void`, champ ajouté à tous les `ping`, envoi dans `reconnaitre` ; canal `sansfil:synchro` ; remis à faux quand la page se recharge ou tombe (`main.ts`). Puis `preload.ts`, `platform/desktopBridge.ts`, `platform/wirelessPhone.ts` (`announceSync(active)`).
3. Java : `readMessage` cas `ping` (`Boolean syncing`, `null` si absent) ; `ComputerLinkCommands` le remonte ; `ComputerLinkPlugin` tient `syncSeenMs` (remis à 0 sur `false`), rendu par `statusObject`.
4. `platform/computerLink.ts` : `syncSeenMs: number | null` ; `library/computerLink.ts` : `SYNC_SCREEN_ON_MS = 60_000`, `SYNC_SILENCE_MAX_MS = 600_000`, `screenOnUntil(status)` ; `holdScreenDuringExchange` l'emploie (borne `left` adaptée).
5. `components/ComputerSyncNotice.tsx`, posé dans `AppShell` à côté d'`IncomingFileNotice`.
6. `phoneSync.ts` : abonné à `progress`, appelle `announceSync` quand l'activité change ; `SyncWait.departure` (depuis `phoneDeparture`) ; `describeWait`.

**B. 368**
1. `bureau/copieSecurite.ts` : retirer `copieSecurite` et `copieValable` ; ajouter `garderRemplace({ memoire, copies, secours, dossier, cote, chemin, octets }): Promise<string>`, `copiesInterrompues(copies): Promise<{ nombre; octets }>`, `jeterCopiesInterrompues(copies, jeter): Promise<number>`. Garder `seRecouvrent`, `reglageCopies` et l'essai d'écriture du lot 366.
2. Canaux `telephone:garderRemplace`, `copiesInterrompues`, `jeterCopiesInterrompues` à la place de `copieSecurite` et `copieExiste` (`telephone.ts`, `preload.ts`, `desktopBridge.ts`, `phoneCable.ts`). Chemin admis par `cheminEcrivable`, hors `tracker.json` et `corbeille/`.
3. `sync.ts` : `keepReplaced?: (side, path, bytes) => Promise<string>` remplace `beforeWrites` et `safetyCopyExists`. Enveloppe posée SOUS `linkedFolder` : un échec de garde n'y devient pas une perte de liaison. `outcome.safetyCopy` gardé, `outcome.notKept: string[]` ajouté (joint par `mergeSyncPasses`), refus `safetyCopy` retiré. Un témoin d'ancienne version est ignoré sans erreur.
4. `phoneSync.ts`, `PhoneSyncButton.tsx`, `syncReport.ts` : retirer les étapes `firstStart` et `safetyCopy`, « Commencer », `chooseFirstSyncFolder` et `pickSafetyFolder`. `SafetyCopyFolderSetting.tsx` : aide et bouton.
5. Retirer `listerTout`/`lireBrut` côté PC s'ils n'ont plus d'usage ; les garder côté Java (anciens PC).

## 5. TEXTES
- PC, pendant : « Laissez le téléphone sur Tracker, sans le verrouiller : son écran reste allumé jusqu'à la fin. » Première fois : « Première synchronisation : chaque appareil reçoit ce qui lui manque. Rien n'est supprimé. »
- PC, téléphone parti : « Le téléphone s'est verrouillé, ou Tracker n'est plus à l'écran. Ce qui est fait est gardé. Déverrouillez-le et affichez Tracker : la synchronisation reprend toute seule. »
- PC, compte rendu : « Anciennes versions des fichiers remplacés : » + dossier. Échec : « {n} fichier remplacé sans que son ancienne version ait pu être gardée : {noms}. »
- Téléphone : « Synchronisation avec l'ordinateur en cours. Laissez Tracker à l'écran. » ; liaison tombée : « Liaison avec l'ordinateur coupée. Elle reprend toute seule. »
- Réglages : « Avant la première synchronisation d'un téléphone, Tracker garde ici l'ancienne version des fichiers qu'il remplace. Sur un ordinateur neuf, il n'y a rien à garder. » ; « {n} copies interrompues occupent {taille}. Elles ne servent plus. » bouton « Mettre à la corbeille de Windows ».

## 6. TESTS
- `sync.test.ts`, preuve : téléphone factice complet (sessions + `.imu`, itinéraires, réglages avec profil et photo, `fc-repos.json`, corbeille). Octets identiques avant/après hors `tracker.json` (autres champs égaux) et ajouts, `keepReplaced` jamais appelé. Variantes : PC vierge, corbeille pleine, GPX sans fiche, fiche illisible, après « Tout supprimer », horloge ± 5 ans, marqueur sans `appareil`, câble et Wi-Fi.
- PC avec itinéraire, test FC ou réglages d'un 3e appareil : chaque remplacement a son ancienne version, à l'octet. PC vidé à la main : retraits vers la corbeille seulement, garde-fou.
- `deviceSettings` : fichier d'un PC vierge fondu au téléphone → réglages inchangés ; profil daté au PC → remplace, et l'ancien est gardé.
- Coupure après chaque opération n puis reprise : aucune double garde, un seul dossier, fin complète. Garde qui échoue : la synchro finit.
- `copieSecurite.test.ts` : reconnaissance stricte (lien, nom proche, fichier en trop, copie terminée → jamais touchés).
- `computerLink.test.ts`, `useComputerLink.test.ts` : silence de 5 min tenu, fin annoncée → rendu, liaison tombée → 60 s, plafond 10 min, `syncSeenMs` absent → 30 s. JUnit : `ping` avec et sans `synchro`. `phoneSync.test.ts` : annonce active pendant l'attente et la question.
- À adapter : `architecture.test.ts:411`, `pont.test.ts:123`, `telephone.test.ts:198`, `sansFil.test.ts:475`, `syncReport.test.ts`.

## 7. BANC ET ESSAIS
- `exe-synchroniser.mjs` avec et sans `--sansfil` : cas a et e récrits, cas 341 à tenir autrement (variable d'essai de lenteur du faux téléphone, à créer) ; `exe-sansfil.mjs` cas 1 et 3 ; `exe-synchroniser-essai.mjs` ; puis `exe-tous.mjs`. Nouveau cas : trois faux dossiers « incomplète », le bouton (en mode d'essai, `jeter` factice).
- Essai utilisateur, un seul, après nouvelle APK ET nouveau programme : PC neuf, première synchronisation par Wi-Fi, téléphone posé sans y toucher ; puis le verrouiller à la main une fois et le rouvrir.

## 8. RÈGLES, DOC, RISQUES
- Règles 12 (tout par `platform/`) et 13 ; relecture obligatoire. DECISIONS §8 : corriger la ligne « Synchroniser avec le téléphone », qui dit encore « copie de sécurité entière avant toute écriture ».
- Le 369 n'agit qu'avec les DEUX versions récentes. Avec un ancien téléphone, la suppression de la copie retire déjà le plus long passage.
- La première synchronisation reste longue : tous les GPX du téléphone sont lus deux fois (sync.ts:533 puis :928). Non traité ici, amélioration possible.
- On perd la photo complète des deux mémoires, qui aurait protégé d'un défaut imprévu ; la garde au moment d'écrire couvre tout remplacement passant par l'exécutant.

## 9. QUESTIONS POUR L'UTILISATEUR
Aucune ne bloque le code. À lui demander : le journal et le contenu d'un dossier « incomplète » (§2). À lui annoncer : l'écran « Commencer » disparaît, et la copie ne contient plus que les fichiers remplacés.

## Tranché par l'orchestrateur (27/12)

- 369 : à coder dès que le lot 365/366 est commité, sans dépendre du 368 (étape A seule ; les textes qui parlent de la copie attendent).
- 368 : ACCEPTÉ par l'utilisateur le 27/12 (« oui c bon pour la proposition »), après cet arrêt : la consigne demandait de s'arrêter si « PC sans sortie » ne suffisait pas à prouver que rien n'est remplacé ni retiré au téléphone : c'est le cas (relu dans le code, `syncPlan.ts`, `syncExtras.ts`, `settingsMerge.ts`). Proposition acceptée : ne plus copier les deux mémoires, garder l'ancienne version de chaque fichier juste avant de le remplacer.
- Cause resserrée (27/12) : l'utilisateur a constaté que le sous-dossier `telephone` d'une copie « incomplète » est VIDE. Il n'est créé qu'après `cp` de la mémoire du PC : la liaison est donc tombée pendant ce `cp`, silence sans demande (cas 2 du §2). Hypothèse : la mémoire de ce PC est le dossier choisi entier, faute de `Tracker` créé (365). Conséquence : `ordinateur` peut contenir des fichiers personnels sans rapport avec Tracker ; le bouton les met à la corbeille de Windows comme copie, il ne touche jamais à l'original, et le texte le dit.
