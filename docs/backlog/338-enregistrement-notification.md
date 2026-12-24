# 338 · Enregistrement et notification

But : la notification montre enfin une durée juste écran verrouillé, et plus rien ne se perd en silence quand la ceinture se tait, quand le stockage est plein ou quand le téléphone s'éteint.

Opus/high, avec plan et relecture (enregistrement : obligatoire). Dépend de : 336. Rapports : L1, L3, L6, V6 ; contre-vérifications X2, X4, X6 (`~/.claude/plans/relecture-2412/rapports/`).

## Constats couverts

| Constat | Où | Défaut | Voulu |
|---|---|---|---|
| L6-1, moyenne | `android/…/RecordingNotificationPlugin.java` (`show`) | `getDouble("chronoMs")` rend `null` pour une heure en ms : ni durée ni décompte dans la notification | lu comme un nombre quelconque (`number` de `RecordingPlugin`, à partager) |
| V6-1, moyenne | `src/hooks/recordingNotification.ts`, `src/recording/liveNotification.ts` | après une pause manuelle, le chronomètre compterait la pause (26:00 contre 11:00) | départ à `firstMs + manualPausedMs` ; pause automatique comptée |
| L1-2, moyenne | `src/hooks/recorder/commands.ts` (pause) | muscu, ceinture muette puis pause : le temps d'avant est perdu (118 s rangées pour 419) | un point d'heure seule à l'instant de la pause, ceinture ou non |
| L1-1, basse | `src/hooks/recorder/commands.ts` (reprise, arrêt), `src/recording/session.ts` (`withStopPoint`) | « Finir » avant une nouvelle mesure compte toute la pause (689 s pour 89) | un point d'heure seule à la reprise, qui ouvre le segment |
| L1-3, moyenne | `src/hooks/recorder/pending.ts`, `commands.ts` (`endSession`), `src/components/RecordingEndCards.tsx` | stockage plein : « Rien n'est perdu » est faux, les lignes non écrites sont jetées | lignes gardées et réécrites avant chaque « Réessayer » ; tant qu'elles ne sont pas écrites, dire de ne pas fermer l'application et de libérer de la place |
| L1-4 | `src/hooks/recorder/recovery.ts` | « Continuer » pas proposé après une longue pause, même si le téléphone vient de s'éteindre | âge compté depuis la coupure |
| L1-5, basse | `src/hooks/recorder/journalWriter.ts` | l'alerte « Écriture du journal impossible » reste après une écriture réussie | elle se retire seule |
| L3-4, basse | `src/hooks/sessionLibrary/addSession.ts`, `pending.ts`, `src/hooks/recorder/pending.ts` | la copie en attente est effacée avant que la fiche complétée soit écrite | attendre l'écriture (`writeRecordNow`, comme `trashSettle.ts`), ne rien effacer si elle échoue |
| L6-2, basse | `android/…/ImuWriter.java` (`flushChunk`) | un paquet à moitié écrit rend illisible tout ce qui suit | recouper le fichier au dernier paquet entier avant d'écrire le suivant |
| L6-3, idée | `android/…/FixLog.java`, `src/recording/nativeLog.ts` | la précision de la vitesse du GPS part avec le journal | gardée avec la session, en voile, pour le lot 339 |

## Décisions prises

- L6-1 et V6-1 **ensemble**, dans le même commit : L6-1 seul ferait apparaître V6-1.
- « Continuer » après une longue pause : accepté le 24/12. L'âge est celui de la plus tardive des deux heures : dernière ligne du journal de la page, dernière position du journal du service (`catchUp.caughtUpToMs`, déjà calculé). La muscu n'a pas de journal du service : inchangée, le dire.
- La durée qui se fige à l'écran quand la ceinture se tait est un comportement connu (fiche 210) : inchangée ; seul le temps perdu est corrigé. Un point d'heure seule ne porte jamais de FC et ne change ni la charge, ni la FC moyenne, ni « FC perdue ».
- L6-3 : le GPX reste sans précision (fiche 319). La garder dans un champ facultatif de la fiche, compact, hors de la fiche allégée, sans aucun affichage ; ne sert à rien d'autre pour l'instant. Une version plus ancienne de Tracker ne doit pas perdre ce champ ni refuser la fiche : à vérifier dans le plan.

## Étapes

1. Notification : L6-1 et V6-1, avec leurs tests.
2. Muscu : L1-1 et L1-2, un seul remède. Vérifier la FC de nuit, qui partage ce chemin.
3. Stockage plein : L1-3 et L1-5.
4. Rien d'effacé avant l'écriture : L3-4, dans les sessions en attente et dans l'enregistreur.
5. « Continuer » : L1-4.
6. Capteurs : L6-2.
7. Précision de la vitesse : L6-3, livrable seule ; si elle demande plus qu'un champ dans la fiche, la sortir du lot et le dire.

## Preuves chiffrées

- L6-1 : `chronoMs` arrive en `Long`, `getDouble` de Capacitor 8.6.0 n'accepte que `Double`, `Float` et `Integer`. Pas encore vu au téléphone.
- V6-1 : 10 min, pause de 15 min, 1 min : page 11:00, chronomètre 26:00.
- L1-3 : 61 points gardés sur 3 601 si l'application est fermée avant un « Réessayer » réussi.
- L1-4 : coupure 1 min avant la réouverture : proposé sans pause et après 8 min de pause, rangé d'office après 30 min de pause.

## Tests à écrire

- Sondes à reprendre de la copie figée (`src/test/sondes-relecture/`) : `L1-enregistreur` (A à F ; E et F pour L1-4, plus un cas vraiment ancien), `L3-attente` et son pendant pour l'enregistreur, le premier essai de `V6-notification-denivele`.
- `nativeConstants.test.ts` ou un test Java : plus de `getDouble` ni de `getInt` sur une heure en ms.
- L1-3 : écriture refusée jusqu'après « Finir », puis place rendue et « Réessayer » : tous les points, journal complet ; le texte ne rassure plus à tort.
- L6-2 : test JUnit, flux qui échoue une fois au milieu d'un paquet : tout ce qui suit se relit.
- T1-9 dans `resume.ts` : RE2 (séance de cœur d'un seul point).

## Vérifications

- `npm run verif`, puis les tests Java (`testDebugUnitTest`).
- Banc : `notification`, `muscu`, `timer`, `fc-nuit`, `gps-perdu`, `chrono`, `rien-perdu`, `direct-calcul`, `session-save`, `session-save-resume` ; texte identique, hors les phrases du stockage plein.
- Relecture obligatoire.

## Essai au téléphone

Un seul, indispensable (rien d'autre ne montre l'écran verrouillé) : enregistrer, verrouiller, vérifier que la durée tourne dans la notification ; pause manuelle d'une à deux minutes, reprise : même durée que sur la page, sans saut ; puis un compteur de fractionné : le décompte de la phase se lit écran verrouillé.

## À ne pas faire

Lancer le minuteur des points d'heure seule en continu avec la ceinture ; changer le délai de 10 min ; écrire la précision dans le GPX ; toucher au service d'enregistrement au-delà de ces points.

## Tranché par l'orchestrateur (24/12)

- `trashSettle.ts:64` : même remède (`ensureRecordWritten`), avec un essai.
- « Continuer » après une longue pause automatique ne la compte pas dans la durée : laissé, à noter dans ETAT.
- L6-3 en cm/s, dans le lot, en dernier et en commit séparé, après le lot 337.
- Ordre : 1, 6, 5, 2, 3, 4, puis 7.

## Plan (agent Plan, 24/12)


**Contexte.** Le code correspond à la fiche, aux écarts signalés plus bas près. Aucune décision majeure à demander. Les étapes 1 à 6 ne touchent aucun fichier du 337. Seule l'étape 7 touche `record.ts`, déjà en cours de modification par le 337.

### Étape 1 : notification (L6-1 et V6-1, un seul commit)
- **Java.** `RecordingPlugin.number` (l. 475) perd son `private`. `RecordingNotificationPlugin.show` (l. 89) lit `RecordingPlugin.number(call, "chronoMs")`. `MotionPlugin.start` (l. 149) lit déjà un `Number` : facultatif. `HeartRatePlugin` l. 539 (`maxClosedS`, en secondes) est sain.
- **Calcul pur**, à côté de `displayedDurationMs` dans `src/recording/session.ts` : `chronoStartMs(stats, resumePending, nowMs)`. Il rend `null` sans `firstMs`, `nowMs - recordingDurationMs(stats)` si une reprise attend son premier point, sinon `firstMs + (manualPausedMs ?? 0)`. La pause automatique reste comptée, car `manualPausedMs` l'exclut déjà.
- **Piège absent de la fiche.** `manualPausedMs` ne bouge qu'au premier point gardé après la reprise, mais la notification part dès l'appui. Avec la seule formule de la fiche, le chronomètre sauterait de toute la pause pendant 5 s (`notificationMinUpdateS`), 5 min la nuit. Il faut donc :
  - un lecteur `isManualResumePending()` dans `hooks/recorder/live.ts`, vrai si `rec.manualBreakAutoPartMs !== null` (couvre aussi « Continuer »), exporté par `useRecorder.ts` et ajouté à `ENTRY_VALUES` de `recorder/couches.test.ts` ;
  - ce drapeau dans `notificationStateKey` (`liveNotification.ts:108`), pour un envoi immédiat à son lever ;
  - dans `keepPoint` (`reception.ts:77-98`), lire puis annuler `rec.manualBreakAutoPartMs` **avant** `setState` : il est annulé après aujourd'hui, l'abonné verrait encore l'ancien.
- `recordingNotification.ts:110` passe `chronoStartMs(...)`. Corriger l'en-tête de `liveNotification.ts` (l. 12-16, « pauses comprises »).
- **Tests.** `session.test.ts` : 10 min, pause 15 min, 1 min donne 11:00 ; pause automatique comptée ; reprise sans point, durée figée puis qui repart. `liveNotification.test.ts` : la clé change au premier point. La sonde V6 est à adapter (elle passe `stats.firstMs`). `nativeConstants.test.ts` : aucun `getDouble`, `getInt` ou `getLong` de `call` sur `chronoMs`, `atMs`, `startedAtMs`, `afterMs`, `session`. JUnit : `number` rend une heure en ms donnée en `Long`.

### Étape 2 : muscu (L1-1, L1-2)
- `reception.ts:198` : sortir le corps de `receiveClockTick` dans `keepTimePoint()`, sans la garde `withoutBelt`. `receiveClockTick` garde sa garde et l'appelle.
- `commands.ts` :
  - pause (l. 269) : `if (rec.heartOnly) keepTimePoint()`, avant le `setState` ;
  - reprise (l. 288) : de même, après le `setState` ;
  - « Continuer » (l. 246) : sans ceinture `startClock()`, sinon en muscu `keepTimePoint()`.
- Avec ceinture, seulement si `rec.heartFixes.length > 0`. Sinon une séance sans aucune mesure serait rangée au lieu de « rien à enregistrer ».
- `withStopPoint` ne change pas : l'arrêt se colle au segment ouvert par la reprise.
- **Pièges.**
  - Le point de reprise avance `lastReceivedMs` : une mesure reçue dans les 0,75 s suivantes est écartée (une au plus par reprise). Ne pas contourner.
  - `useRecorder.test.ts` (« pause manuelle : mesures ignorées… », vers l. 753) tourne à l'horloge réelle, postérieure à son `T0` : le point écarterait toutes les mesures suivantes. Y mettre une horloge simulée ; `pointCount` attendu passe de 10 à 11.
- **FC de nuit.** Même chemin, sain : `nightHrResults`, la moyenne et la charge ne lisent que les points mesurés et sautent les trous. La veille « FC perdue » dépend des mesures reçues, pas des points.
- Limite à dire : la reprise silencieuse (page tombée) avec ceinture muette jusqu'à l'arrêt garde l'ancien comportement.
- **Tests** (`useRecorder.test.ts`) : sondes A (89 s) et B (359 s) ; X2 « muette, pause, reprise, mesures » (419 s, moyenne inchangée, « FC perdue » identique) ; même durée après chute, journal relu ; FC de nuit ; ceinture sans aucune mesure, rien gardé. RE2 dans `resume.test.ts` : `recordedSessionGpx` d'un seul point avec FC rend `null`.

### Étape 3 : stockage plein (L1-3, L1-5)
- `store.ts`, `PendingSession` : champ `unwrittenJournal: string` ('' = tout est écrit). Il vit et meurt avec la session en attente (rangée, supprimée, continuée).
- `stopRecording` (l. 441) : `built = {...built, warning, unwrittenJournal: rec.pendingLines}`, avant `endSession()` (l. 468). `buildPendingSession` pose ''.
- `journalWriter.ts` : `appendJournal(lines): Promise<boolean>` par la même file `enqueueWrite`.
- `rangePendingSession` (`pending.ts:73`) : si `unwrittenJournal` n'est pas vide, l'écrire d'abord. Réussi, mettre le champ à '' dans l'objet local **et** dans `state.pending`. Échoué, tenter quand même le rangement. Le journal d'abord : s'il n'y a de place que pour lui, plus rien ne se perd. Un bloc réécrit est déjà dédoublonné par `parseJournal`.
- **Texte** : une fonction pure dans `recording/recorderAlerts.ts`, lue par les deux alertes (`pending.ts:115-117`, délai dépassé compris) et par la carte (`RecordingEndCards.tsx:93`). Journal complet : phrases actuelles au mot près. Sinon, proposition : « Une partie de la trace n'est pas encore écrite sur l'appareil : ne fermez pas l'application, libérez de la place, puis « Réessayer ». »
- `stopRecording`, l. 465 (GPX impossible à construire) promet aussi un journal complet : même nuance si `rec.pendingLines` n'est pas vide.
- **L1-5** : `setAlert('write', null)` après un `append` réussi (sans effet si rien n'est posé). Au rangement réussi (`pending.ts:110`), retirer aussi `write`.
- **Tests** (`useRecorder.resume.test.ts`) : sonde C, écriture refusée jusqu'après « Finir » (texte non rassurant), place rendue, « Réessayer » qui échoue au rangement seul, puis réouverture : 3 601 points et ligne `stop`. « Réessayer » réussi : 3 601 points rangés. Sonde D. Les deux textes en test pur.

### Étape 4 : rien d'effacé avant l'écriture (L3-4)
- **La garde de la fiche ne suffit pas.** Au second essai, la fiche est déjà complète en mémoire, `recordCompleted` vaut faux, et la copie serait effacée sans que rien soit écrit. Utiliser `isWritePending`.
- `recordWrites.ts`, à côté d'`isWritePending` (l. 47) : `ensureRecordWritten(file)` rend `isWritePending(file) ? writeRecordNow(file) : true`.
- `sessionLibrary/pending.ts`, les deux branches (l. 156 et 209) : session `duplicate` et `ensureRecordWritten` faux, tout reste en attente, et c'est dit.
- `importer.ts`, `saveRecordedSession`, cas `duplicate` : lever une erreur si l'écriture échoue. L'enregistreur garde alors son journal ; `setAsideJournals.ts` et `retryLeftCapture` en profitent sans changement. **Pas `refused: true`**, qui classerait le journal comme illisible.
- `writeRecordNow` fusionne déjà avec le disque et passe par sa file : pas de seconde écriture à inventer. Les couches le permettent.
- **Tests** (`useSessionLibrary.perte.test.ts`) : sonde L3-4 ; second passage dans la même vie de l'application, écriture toujours refusée, la copie reste ; écriture rendue, rangée et attente vide ; pendant pour l'enregistreur (« Réessayer » deux fois, journal gardé).

### Étape 5 : « Continuer » (L1-4)
- `recovery.ts:88` : `recoveryFactsOf(parsed, aliveMs = null)`, `lastLineMs` = la plus tardive des deux heures. L'appel de la l. 352 passe `catchUp.caughtUpToMs` ; celui de la l. 335 ne change pas. `recoveryDecision`, le délai de 10 min et `interruptedAtMs` ne changent pas.
- **Tests** (`useRecorder.resume.test.ts`) : sondes E et F ; cas ancien (pause 30 min, coupure 15 min avant : rangée d'office) ; arrêt par la garde, jamais proposé ; muscu inchangée ; sans journal du service, règle d'avant.

### Étape 6 : capteurs (L6-2)
- `ImuWriter.flushChunk` (l. 154) : longueur et données dans un seul tableau, une seule écriture, donc `bytes` (avancé après succès) reste la fin du dernier paquet entier. Sur erreur, drapeau `torn` et `out.getChannel().truncate(bytes)` tenté aussitôt. Au paquet suivant, si `torn`, recouper d'abord ; si la coupe échoue, lever sans écrire. La seconde en cours reste perdue, comme aujourd'hui.
- Pour l'essai : constructeur interne qui prend un `FileOutputStream`.
- **Tests** (`ImuFormatTest`) : flux qui échoue une fois au milieu d'un paquet, tout ce qui suit se relit ; coupe refusée une fois, puis faite.

### Étape 7 : précision de la vitesse (L6-3) : à garder dans le lot, en dernier commit séparé
**Vérifié en exécutant le code de la 1.1.14** (copie figée, vraie fiche du 27/11) avec un champ inconnu :
- fiche lue et modifiable ; champ gardé à la réécriture, au passage par le cache allégé, à la fusion avec le disque, au renommage et à la synchronisation. Rien n'est refusé, `RECORD_VERSION` reste 1 ;
- seule limite : deux appareils qui ont déjà la même session sans ancêtre commun. Le champ reste d'un côté sans passer à l'autre. Une session neuve est copiée entière.

**Taille** : 19,6 Ko pour 6 521 points (fiche de 22 à 42 Ko), environ 11 Ko par heure à 1 Hz, à côté d'un GPX de 1,6 Mo.

**Où** (aucun Java, `FixLog.java` écrit déjà la valeur) :
- `nativeLog.ts` : le 9e nombre porté par l'entrée, **hors** de `fix`, pour ne pas entrer dans le journal de la page ni le GPX ; en-tête l. 41-43 à corriger. Fonction pure `speedAccuracyOf(log, segments)` : `{ version: 1, cms: number[] }`, une valeur par point gardé dans l'ordre du GPX, −1 si inconnue, `null` si aucune.
- `catchUp.ts` : lire le journal **entier** (`readLoggedFixes(null)`), en `sportTreatment === 'voile'` seulement ; échec silencieux. `segmentsCaughtUpAtStop` n'en lit que la fin. Appel à l'arrêt et dans `recoveredPending`, avant tout `clearLoggedFixes`.
- `PendingSession`, `saveRecordedSession`, `NewRecordOptions` et `recordFor`.
- `record.ts` : type, lecteur, `GUARDED_FIELDS`, `completeRecord` sans refaire le résumé ; pas dans `RECORD_LIGHT_FIELDS`. `syncRecordMerge.ts` : `blank`.

**Tests** : `nativeLog`, `newRecord`, `record` (hors fiche allégée, longueur gardée), `syncRecordMerge` ; GPX rangé identique à l'octet.

**À sortir du lot** seulement s'il fallait passer la valeur par `LocationFix` et le journal de la page.

### Recouvrements avec le 337
`record.ts` et `recordMerge.ts` y sont modifiés en ce moment : étape 7 après son commit. Le 338 n'augmente ni `SUMMARY_CALC_VERSION`, ni `RECORD_READER_VERSION`.

### Ordre, vérification, banc
- Ordre : 1, 6, 5, 2, 3, 4, puis 7. Les étapes 2 et 3 touchent toutes deux `commands.ts` : même agent, à la suite. Relecture obligatoire, `npm run verif`, `testDebugUnitTest`.
- Banc : la liste de la fiche. Doivent rester identiques : titres et chiffres de la notification, analyses, GPX rangés. Seuls écarts attendus : la base `[durée N]` après une reprise et un envoi de plus au premier point (`notification`), les phrases du stockage plein.
- Dans `notification.mjs`, ajouter que la base après reprise avance de la durée de la pause. Le banc ne prouve ni L6-1, ni le stockage plein.
- Au téléphone : l'essai unique de la fiche. Y regarder aussi la fin d'une phase du compteur : le décompte n'a peut-être jamais été vu là.
- Pour l'agent `doc` : DECISIONS §6 (« à coder » du 24/12), ETAT (l. 394, §12), HISTORIQUE.

### Écarts entre la fiche et le code
1. V6-1 : la formule seule laisse un saut après la reprise (étape 1).
2. L1-1 : rien à changer dans `withStopPoint` ; « Continuer » a le même défaut.
3. L3-4 : la garde de `trashSettle.ts` ne tient pas au second essai.
4. L6-3 : aucun changement dans `FixLog.java`.

### Questions mineures, avec mon conseil
- `trashSettle.ts:64` a le même trou au second essai : le corriger par `ensureRecordWritten` (une ligne, un test). Conseil : oui.
- « Continuer » après une longue pause **automatique** ne compte pas cette pause dans la durée (`continuedPause`), déjà vrai aujourd'hui. Conseil : laisser et noter.
- Unité de L6-3 : le cm/s, pour ne rien perdre avant le 339.

**Questions majeures** : aucune.
