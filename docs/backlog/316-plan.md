# Plan du lot 316 · L'enregistreur en morceaux (relevé sur be59f6d, rien n'a été modifié)

> Choix de l'orchestrateur (22/12) : étapes 1 et 2 à faire telles quelles, deux commits. **Étape 3 abandonnée**, remplacée par le test de parité décrit au § 3 (« À la place »), fait avec l'étape 1. L'ordre d'extraction du plan (de bas en haut) l'emporte sur « la reprise en premier » de la fiche.

**Contexte.** `src/hooks/useRecorder.ts` fait 2 487 lignes et porte 45 `let` de module. Le test d'architecture garde encore la couture de la vente et ne voit ni paquets, ni cycles, ni frontière services / hooks.
**Avis.** Les étapes 1 et 2 sont à faire telles quelles. L'étape 3 ne vaut pas son risque : je propose un test de parité à la place (voir § 3).

## Étape 1 · Test d'architecture (un commit)

**Sort de `src/architecture.test.ts`** : lignes 169 à 236 (`TRANSVERSE`, `LAND_TARGETS`, `LAND_FILES`, `SEAM` et leur `describe`). `ALLOWED`, `EXCEPTIONS` et le sens des dossiers restent.
**Mentions « règle 13 » à réécrire** (la raison réelle, sans la vente) : `core/aerobicCost.ts:7`, `core/analysisTabs.ts:340`, `library/sportLevel.ts:26`, `library/vo2Summary.ts:28`, `planning/route.ts:884`.

**Contrôles neufs.** Violations relevées par script sur tout `src/` :

| Contrôle | Règle | Violations aujourd'hui |
|---|---|---|
| Paquets par dossier | `platform` : `@capacitor/*` ; `library` : `@noble/hashes` ; `hooks` : `react`, `react-dom`, `react-router-dom` ; `components` : les mêmes, `leaflet`, `recharts` ; `pages` : `react`, `react-router-dom`, `leaflet`, `recharts` ; tous les autres dossiers : aucun ; racine libre | 0 |
| Cycle de valeur | Tarjan sur les imports qui ne sont pas `import type` / `export type`, imports dynamiques compris | 0 (dix cycles, tous fermés par un type) |
| Règle 12 | ajouter `indexedDB`, `caches.`, `Notification.`, `window.open`, `requestFullscreen`, et remplacer la liste `navigator.…` par tout accès à `navigator` | 0 |
| Fichier sans React de `hooks/` | n'importe aucun fichier de `hooks/` qui importe `react` | 21 imports |

- `specifiersOf` jette les paquets et ne distingue pas les types : lui faire rendre `{ spec, typeOnly }`. Avec `verbatimModuleSyntax`, `import { type A } from` reste un import à l'exécution : le compter comme valeur (vérifié, toujours 0 cycle).
- Ne pas ajouter `window.confirm` à la règle 12 : 17 usages, dette 160, hors lot.

**Lever les 21 violations**, par déplacement pour les réglages, par exception nommée pour les magasins :
1. `hooks/createStore.ts` : `createJsonSelector`, `sameJson`, `JsonSelector` vont dans `platform/jsonSelector.ts` (ils ne lisent que `jsonStore`), réexportés par `createStore` comme `createListeners` l'est déjà.
2. `settings/storedSettings.ts` (neuf) reçoit tout ce qui est « hors composant » dans `useSportSettings.ts` : `readStoredSettings`, `updateStoredSettings`, `subscribeStoredSettings`, `storedActivities`, `readStoredActivities`, les `effective…`, `activitySpeedRanges`, `remember…`, `lastRecord…`, `upgradeStored…`, séances du compteur, réglages des tests et les sélecteurs. Restent dans `useSportSettings.ts` : les hooks et `startBeepSound`. Il réexporte le reste par une liste explicite, donc aucun des ≈ 60 appelants ne change.
3. `settings/storedRecord.ts` (`readStoredRecord`) et `settings/storedProfile.ts` (`readRunnerProfile`, `readHeartRateZones`, `readHeartRateZoneBounds`), réexportés par `useStoredRecord.ts` et `useRunnerProfile.ts`.
4. `settings/placeSearch.ts` (`isPlaceSearchOn`, `setPlaceSearch`, `subscribePlaceSearch`), réexporté par `usePlaceSearch.ts`.
5. `ALLOWED.settings` gagne `platform`.
6. Les fichiers sans React importent alors depuis `settings/` : `recordingNotification`, `routeFiles`, `routePlace`, `setAsideJournals`, et dans `sessionLibrary/` : `addSession`, `deviceSettings`, `placeQueue`, `summarySettings`, `sync`, `trash`.
7. Restent 8 imports de points d'entrée. Liste `STORE_ENTRIES` : `useSessionLibrary`, `useRecorder`, `useFitnessTest`, `useIntervalTimer`, `useLiveRecording`, `useMarkGuide`. Une entrée sans objet fait échouer le test.

**Pièges.**
- `setAsideJournals.test.ts:68` simule `./useSportSettings` : son chemin devient `../settings/storedSettings`.
- `useRecorder.ts` garde ici son import de `./useSportSettings`, sinon la simulation de ses deux tests tombe. Il change à l'étape 2.

**Pannes volontaires** (à jouer puis retirer, à citer au rapport) : `import 'react'` dans un fichier de `core/` ; un import de valeur de `sailing/wind` dans `sailing/maneuvers` ; `navigator.share` dans une page ; `recordingNotification` réimportant `./useSportSettings` ; une entrée inutile dans `STORE_ENTRIES`. Pour les cycles, garder aussi un test du détecteur sur un petit graphe écrit à la main.

## Étape 2 · Découpage (un commit)

### Où va chaque variable

**MODULE, survit d'une sortie à l'autre (11)**

| Variable | Fichier | Pourquoi |
|---|---|---|
| `state` (et les trois ensembles d'abonnés) | store | état publié |
| `writes` | journalWriter | file d'écriture, ordre à garder |
| `running` | queue | verrou des commandes |
| `offGpsLost`, `offBeltLost` | watches, belt | écoutes prises une fois (`??=`) |
| `ranging` (et `leftSessions`) | pending | rangement en cours |
| `recovering` | recovery | reprise unique |
| `beltAttempt` | belt | **compteur jamais remis à zéro** : remis à 0, un « Réessayer » en vol de la sortie 1 (`mine = 1`) passerait pour celui de la sortie 2 et écrirait dans son journal |
| `beltTaking` | belt | un départ attend sa fin |

`state`, `writes`, `running`, `offGpsLost`, `offBeltLost`, `ranging`, `recovering`, `beltAttempt`, `beltTaking` font 9 `let` ; avec `leftSessions` et les abonnés (des `const`), 11 lignes d'état.

**SESSION, dans l'objet remplacé d'un coup (36 `let`)**
- Trace : `fixes`, `segmentBreaks`, `heartFixes`, `heartBreaks`, `pauseFixes`.
- Nature : `heartOnly`, `withoutBelt`, `resumedSession`, `startedAtMs`, `currentProfile`, `currentSource`.
- Réception : `lastReceivedMs`, `lastReceivedFix`, `lastReceivedAtMs`, `belowSinceMs`, `pendingBreak`, `manualBreakAutoPartMs`, `settled`, `settleFirstMs`, `settlingFix`, `sourceError`.
- Journal : `pendingLines`, `lastFlushMs`.
- Annexes : `intervalRuns`, `marks`, `currentTest`.
- Veilles : `gpsWatch`, `gpsWatchOn`, `beltWatch`, `beltWatchOn`.
- Ceinture : `heartRateMaxAgeS`, `recordingBelt`.
- **Ressources à rendre avant tout remplacement** : `clockTimer`, `gpsRetryTimer`, `stopSource`, `dropBelt`.

### Les remises à zéro comparées

Le code en a trois, plus deux sorties partielles que les rapports ne citent pas : échec du départ d'une muscu (`:1871`) et échec du départ de la source (`:1980`).

| Variable | Départ (`resetSession`) | Abandon (`abandonResume`) | Arrêt (`stopRecording`) | Effet de l'unification |
|---|---|---|---|---|
| `lastReceivedMs/Fix/AtMs`, `belowSinceMs`, `pendingBreak`, `manualBreakAutoPartMs`, `lastFlushMs`, `startedAtMs`, `recordingBelt` | oui | non | non | aucun : tous leurs lecteurs vérifient d'abord le statut, et le départ remet tout |
| `sourceError` | oui | non | oui | aucun (lu seulement en réception) |
| `pendingLines` | oui | oui | non | aucun : l'arrêt attend deux écritures ; un reliquat d'écriture ratée est déjà perdu au départ suivant |
| `stopSource`, `dropBelt`, `heartRateMaxAgeS`, `beltWatch`, `beltWatchOn` | non | oui | oui, en route | aucun : toujours nuls au repos |
| Départ muscu raté | | | | ne remet que `heartOnly`, `withoutBelt`, `currentProfile`, ceinture |
| Départ de la source raté | | | | ne remet que `stopSource` et la veille du GPS |

Aucune de ces différences n'est un défaut visible aujourd'hui.

**Ne pas unifier les `setState` des sorties** : l'arrêt laisse `sport`, `activity`, `sourceLabel` et `stats` dans l'état, l'abandon les vide, et la page lit ces champs. Ce serait visible.

**Tests de preuve**, dans `src/hooks/recorder/session.test.ts`, écrits et verts sur l'ancien code d'abord :
1. Sortie A qui salit tout (pause automatique puis manuelle, note, séance, test, ceinture injoignable, erreur de source), terminée par chacune des sorties : arrêt, arrêt au GPX impossible, abandon de reprise, « Continuer » raté, départ de source raté, départ de muscu raté. Puis sortie B aux mêmes heures : journal, GPX et état égaux à ceux de B sur un module neuf (`vi.resetModules`).
2. Après chaque sortie : lecteurs du direct vides, `addRecordingMark()` nul, aucune minuterie restante (`vi.getTimerCount()`).
3. « Réessayer » de la ceinture resté en vol pendant arrêt et nouveau départ : rien au journal de la nouvelle sortie.
4. Écriture en file au moment d'un abandon : aucune ligne écrite.

### Fichiers de `src/hooks/recorder/`, du bas vers le haut

| Couche | Contenu |
|---|---|
| `store` | types publics, `INITIAL_STATE`, `state`, `setState`, `setAlert`, `alertsWith`, abonnés, `isBusy`, `recordingNow`, `acknowledgeRecordingLanding`, `dismissRecorderResult` |
| `session` | `RecordingSession`, `newSession(init?)`, `rec`, `replaceSession` |
| `live` | `getLive…`, `getLastFix`, `isGpsSettling`, `getRecordedTest`, abonnement à la position |
| `journalWriter` | `writes`, `enqueueWrite`, `flushJournal`, `journalGps`, `journalBelt` |
| `queue` | `running`, `runCommand`, `exclusive`, `afterCurrent` |
| `watches` | veilles GPS et ceinture, « Réessayer » du GPS, réglage de localisation, avis des notifications |
| `reception` | `keepPoint`, calage, `receiveFix`, mesure sans position, minuterie, `markManualResume`, erreurs de source, `tellSourcePaused` |
| `belt` | prise, reprise, nouvel essai, abandon |
| `capture` | `withMeasuredCadence`, `continueCapture`, `motionCaptureWarning` |
| `pending` | construction, rangement, capture laissée, `savePendingSession`, `discardFailedSession` |
| `catchUp` | rattrapage du journal du service, `segmentsCaughtUpAtStop`, `markCaughtUp`, `applyCatchUpPhase` |
| `lifecycle` | `beginSession` (ex-`resetSession`), `endSession`, `abandonResume`, `stopOrphans`, `sourceOptions`, garde |
| `recovery` | `restoreFromJournal`, `resumeSilently`, `recoverOnce`, `rangeInterrupted` |
| `commands` | départ, continuer, pause, reprise, arrêt, changement d'activité |
| `notes` | `noteIntervalRun`, `noteFitnessTest`, `addRecordingMark` |

`useRecorder.ts` garde le commentaire d'ensemble, les réexports et les quatre hooks React (`useLivePosition`, `useRecorderSelector`, `useRecorderStatus`, `useRecordingClock`). Aucune partie n'importe `react`. Les alertes sont déjà dans `recording/recorderAlerts.ts`.

**Cycles naturels et coupure**
- commandes ↔ reprise ↔ rangement (tous lisent `running`) : `queue` en bas.
- remise à zéro ↔ veilles ↔ minuterie ↔ ceinture : `session` ne fait que créer l'objet, `lifecycle` rend les ressources puis remplace.
- ceinture ↔ réception : la ceinture importe `receiveHeartSample`, jamais l'inverse.
- `pending` importe `../useSessionLibrary` et `commands` importe `../useStopwatch` : ajouter `useStopwatch` à `STORE_ENTRIES`.

**`couches.test.ts`** sur le patron de `sessionLibrary/` : ordre des couches, aucun accès direct hors du point d'entrée, liste des exports figée, `replaceSession` appelé par `lifecycle` seul, `rec` jamais recopié dans une variable. Si `outils/clones.mjs` refuse la copie, sortir l'aide commune dans `src/test/`.

### Ordre, avec les deux tests de l'enregistreur après chaque point

1. Écrire les tests de preuve sur l'ancien code.
2. **Sans rien déplacer** : les 36 `let` deviennent `rec.x`, les listes restent telles quelles.
3. Les listes deviennent `replaceSession(newSession(…))`, au même endroit exact.
4. Extraire de bas en haut : `store`, `session`, `live` ; `journalWriter`, `queue` ; `watches` ; `reception` ; `belt` ; `capture`, `pending` ; `catchUp`, `lifecycle` ; `recovery` ; `commands`, `notes`.
5. `couches.test.ts`, `node outils/fonctions.mjs --generer`, ligne d'INVENTAIRE, `npm run verif`.

La fiche dit « la reprise en premier » : impossible comme première extraction, elle dépend de presque tout et réimporterait `useRecorder.ts` (cycle).

### Pièges

- **Lecture vivante.** `export let state` et `export let rec`, lus par la liaison du module : le code déplacé reste mot pour mot. Jamais `const s = rec` avant un `await`. Cas concret : l'écriture en file lit `pendingLines` au moment d'écrire ; avec l'ancien objet capturé, elle écrirait les lignes d'une session abandonnée.
- **Place du remplacement.** À l'arrêt, **après** le `setState` « idle », comme aujourd'hui (les abonnés sont prévenus dans l'appel). Dans `abandonResume`, après `await stop?.()`.
- **Affectations en cours d'arrêt** (`stopSource`, `currentSource`, `currentProfile`, `resumedSession`) : les garder où elles sont, des `await` suivent.
- **Écouteurs pris une fois** : `onGpsWatchExpired` et `onBeltWatchExpired` restent des fonctions de module, jamais recréées par session.
- **Raccourcis d'objet** : `setState({ marks })` devient `marks: rec.marks`, mais `marks` de `buildPendingSession` est un paramètre.
- **`newSession()` à l'import** : ne lit ni réglage ni horloge.
- **Tests** : `useRecorder.test.ts` ne recharge jamais le module, `resume.test.ts` recharge tout ; un test neuf importe les parties **après** `resetModules`. Seul changement permis dans les deux fichiers : la simulation de `./useSportSettings` passe à `../settings/storedSettings` (les réexports suivent).
- `architecture.test.ts:142` cite `hooks/useRecorder → recording/session` : citer `hooks/recorder/reception`.

## Étape 3 · Une seule veille du GPS : je déconseille

**Aujourd'hui, sur le téléphone**

| Cas | Qui sonne | Qui écrit |
|---|---|---|
| Page présente, écran allumé ou éteint | `BeeperPlugin`, 60 s après la dernière position **reçue par la page** ; il coupe aussi les bips de balise | la page : alerte et titre de la notification |
| Page absente | le service, 60 s après la dernière position | le service : titre « GPS perdu » |
| Pause manuelle | personne | alerte effacée |
| Localisation coupée | mêmes 60 s, si une position était déjà venue | la page dit la coupure tout de suite |
| Réouverture pendant une perte | la veille de la page repart de zéro : second son 60 s plus tard | la page, à ce moment |

**Pourquoi ne pas la faire dans ce lot**
- Elle ne retire aucune des deux machines : `gpsWatch.ts` sert encore à la ceinture, au navigateur et au rejeu, `GpsLostWatch.java` à la page absente. Le gain est un appel au pont par seconde et un minuteur.
- Elle n'est pas neutre. À la réouverture pendant une perte, le second son disparaît. `useRecorder.resume.test.ts:966` (« le minuteur repart de la reprise ») serait à réécrire, ce que la fiche interdit. Un ordre de pause perdu ferait sonner le service en pause.
- Ni le banc ni les tests ne la voient : tout reposerait sur un essai au téléphone.

**À la place (petit, neutre)** : `src/recording/gpsWatch.vecteurs.json`, des scénarios (position, échéance, pause, reprise → pas attendu) joués par `gpsWatch.test.ts` et `GpsLostWatchTest.java`, fichier trouvé comme dans `ComputerLinkProtocolTest.java:48`. Cela ferme D-11. Panne volontaire : changer un délai d'un seul côté.

**Si elle est voulue plus tard, en lot à part**
- Un seul événement `gpsLost` sur le greffon `Recording`, et `gpsLost` dans `state()`. Pas de « GPS revenu » : la page efface à la position elle-même, sinon les bips de balise reprendraient une position trop tard.
- Le service sonne toujours, et fait taire les bips de `BeeperPlugin` par un appel direct. La page garde l'alerte et la notification, ignore l'événement en pause, et n'arme plus rien quand la source déclare qu'elle veille.
- Page suspendue : le son ne dépend pas d'elle ; positions et événement passent par le même fil, donc dans l'ordre.
- Tests : `location.test.ts`, noms d'événement dans `nativeConstants.test.ts`, `GpsLostWatchTest`. Seul le téléphone prouve le son écran éteint, l'arrêt des bips et la réouverture pendant une perte.

## Vérification

- Étapes 1 et 2 : `npm run verif`, agent `relecture`, puis `node outils/banc/passe.mjs direct-long gps-perdu notification muscu fc-nuit trace-suivie carte-direct --avant be59f6d`, textes identiques (deux échecs anciens de `gps-perdu`).
- Parité : `npm run verif` et `./gradlew testDebugUnitTest`.
- Téléphone, avec la 1.1.12 : une sortie de 20 min, Tracker fermé en route puis rouvert, session entière. Sans l'étape 3, couper la localisation n'est plus nécessaire : rien de natif ne change.
- Passe doc : règle 13 retirée de `CLAUDE.md`, glossaire, ETAT § 3 (sa table, « treize parties », « Plus de cycle entre dossiers ») renvoyant au test, INVENTAIRE.

## Pour l'utilisateur

- **Une question, non bloquante** : a-t-il déjà entendu « GPS perdu » écran éteint alors que la trace était complète ? La page peut manquer des positions écran éteint et sonner à tort. C'est la seule raison qui justifierait l'étape 3. Réponse par défaut : non, on ne la fait pas.
- À lui dire en une ligne : l'étape 3 est remplacée par un test.
- Rien d'autre : aucun choix visible, aucune donnée en jeu.
