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

## Plan (agent Plan, 13/12) et choix tranchés

- Fin de l'import : `handle()` de `src/hooks/sessionLibrary/watchPlug.ts`, après `applyMarks` et `watchNotice(outcome)` ; nombre rangé = `outcome.imported.length` ; `handle` sert aussi au clic (`rereadWatchNow`, `drainWatchPlug`). Signal `onWatchPlugImported(listener)` avec le nombre rangé, un signal émis avant l'abonnement gardé une fois et rendu à l'abonnement (les couches de `couches.test.ts` interdisent à `watchPlug` d'importer `syncConnected`).
- Le clic : `PhoneSyncTopButton` → `syncConnected('all', openPhoneSyncWindow)` (`src/hooks/sessionLibrary/syncConnected.ts`) : `reading`, `rereadWatchNow()`, `phoneLinkedNow()`, `syncClickPlan` (`src/library/syncChoice.ts`), puis `openPhone()`. `openPhoneSyncWindow` (dans `PhoneSyncButton.tsx`) ouvre la fenêtre et lance `synchronizeWithPhone`, qui rend la synchronisation déjà en cours (pas de double synchro). Sans clic, on appelle la même `openPhoneSyncWindow`, passée en paramètre.
- La fenêtre n'attend l'utilisateur que sur : l'écran de départ d'une première synchronisation (« Commencer »), la question du garde-fou, l'attente « téléphone pas prêt » ; sinon toute la passe va jusqu'au bandeau de fin, retrait des doublons du 306 compris.
- Garde-fous, avant le test du téléphone : `reading.get()` (clic en cours, question comprise : le signal est alors ignoré), `phoneSyncStep().step` hors `idle` et `over`, `libraryState().importing`, `writesSuspended()` (`platform/storage.ts`) ; mémoire absente ou en lecture seule : `handle` n'importe rien, donc aucun signal.
- Étapes : (1) `syncChoice.ts`, pures `watchPlugNeedsProbe({ imported, clickReading, phoneBusy, importing, writesSuspended })` et `watchPlugSyncPlan(probe, phoneLinked, …)` → `sync`, `notice` ou `nothing`, et leurs tests ; (2) signal dans `watchPlug.ts` et tests sur le port factice (1 session, 3 sessions « Tout importer », « Pas maintenant » et « Ignorer » à 0, signal avant abonnement rendu une fois) ; (3) `startWatchAutoSync(openPhone)` dans `syncConnected.ts` (abonnement, garde-fous, décision, `openPhone()` ou `say(...)`, rend la désinscription) ; (4) réexport par `useSessionLibrary.ts`, `ENTRY_VALUES` de `couches.test.ts` ; (5) `PhoneSyncWindow` (posée une fois par `AppShell`) : `useEffect` qui appelle `startWatchAutoSync(openPhoneSyncWindow)` si `available` ; (6) banc `outils/banc/exe-montre.mjs` : lancement I avec fausse montre et faux téléphone par câble (`TRACKER_BANC_TELEPHONE`, comme `exe-synchroniser.mjs`) : I1 branchement d'une session, la fenêtre s'ouvre seule sur l'écran de départ, rien n'est écrit avant « Commencer », puis la session est chez le téléphone ; I2 second branchement, « Synchronisation terminée » sans clic ; I3 « Pas maintenant », aucune fenêtre ; I4 clic sur « Synchroniser » pendant la question, une seule synchronisation ; A à H accordés si leurs bandeaux changent, et `outils/banc/SCRIPTS.md` mis à jour.

Choix tranchés par l'orchestrateur (questions du plan, réponses par défaut retenues) :
- Q1 : une seule session nouvelle importée sans question enchaîne aussi la synchronisation (cas de tous les jours).
- Q2 : la fenêtre du téléphone peut s'ouvrir seule par-dessus la page ; rien n'est écrit avant « Commencer » sur un téléphone jamais synchronisé.
- Q3, retouchée : la phrase « Le téléphone sera mis à jour à la prochaine synchronisation. » (sans alerte) seulement si cet ordinateur connaît déjà un téléphone (appairé en Wi-Fi ou déjà synchronisé, d'après ce que le code sait déjà lire) ; sur un PC jamais relié à un téléphone, rien. Si le code ne sait pas le dire sans nouvelle donnée, garder la phrase toujours et le signaler.
- Q4 : un câble branché mais pas encore autorisé compte comme joignable (même test que le clic) ; la fenêtre s'ouvre alors en attente.
