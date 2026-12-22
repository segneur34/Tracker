# 313 · Enregistrer : des alertes qui ne s'effacent plus, une nuit de FC tenue

Brief : section L6 de `docs/backlog/307-relecture-decembre.md` (constats E-2, E-3, E-4, D-15 ; preuves dans `C:\Users\segne\.claude\plans\relecture-1512\angle-E.md` et `angle-D.md`, lignes de `929d836`). Plan de l'agent `Plan` du 22/12, lignes du code du jour (après le lot 320).

## Constat

`RecorderState.error` (`hooks/useRecorder.ts:299`) est un seul texte, écrit par une quarantaine de `setState({ error })` ; plusieurs l'écrasent (`onSourceError` :505, échec des capteurs :2024, `takeBeltOrWarn` :1737, reprise :1489-1490, :2162, :2206, journal :684), d'autres le retouchent par morceaux de texte (`withoutMessage`, `withGpsLost`, `withoutGpsLost`, `withoutBeltLost`, `withoutBeltError`, `joinMessages`). Une alerte vraie disparaît alors que `gpsLost` ou `beltLost` reste vrai.

## Fichiers

- Nouveau `src/recording/recorderAlerts.ts` (pur ; première pièce sortie de l'enregistreur avant le lot 316) :
  - `RecorderAlertCause`, dans l'ordre d'affichage : `'journal' | 'outcome' | 'source' | 'sensors' | 'beltError' | 'service' | 'write' | 'notifications' | 'gps' | 'belt'` ; `ALERT_ORDER` ;
  - `RecorderAlerts = Readonly<Partial<Record<RecorderAlertCause, string>>>` ;
  - `withAlert(alerts, cause, text | null)` : pose ou retire, rend le même objet si rien ne change ;
  - `recorderAlertText(alerts): string | null` : textes non vides joints par une espace dans l'ordre fixe ;
  - `GPS_LOST_ERROR`, `BELT_LOST_ERROR`, `SENSORS_*`, `CAPTURE_NOT_RESUMED`, `NOTIFICATIONS_OFF_WARNING` y déménagent mot pour mot ; `useRecorder.ts` réexporte les deux premières.
- Nouveau `src/recording/recorderAlerts.test.ts`.
- `src/hooks/useRecorder.ts` : `error: string | null` devient `alerts: RecorderAlerts` (`{}` au départ) ; les six aides disparaissent, et la variable `beltError` (elle ne servait qu'à retirer le texte).
- `src/pages/RecordingPage.tsx` :573 `useRecorderSelector((s) => recorderAlertText(s.alerts) !== null)` ; :768 `useRecorderSelector((s) => recorderAlertText(s.alerts))` (chaîne : sélecteur stable).
- `src/recording/liveFields.ts:269-271` : copie locale de `formatMeters` retirée, import de `core/units.ts:264` ; `NONE` remplacé par `MISSING` importé.
- Nouveau `android/.../RecordingNotifications.java` : `ensureChannel(Context)` (de `RecordingService.java:317-330`, nom du canal en ressource), `openApp(Context)` (:830-833), `ongoingBuilder(Context, title, text)` (base de `ongoing` :836-851, `PRIORITY_HIGH`, `FOREGROUND_SERVICE_IMMEDIATE`). Appelé par `RecordingService.ongoing` et `stoppedNotification`, `HeartRateService.notification` (:151-166, sa copie `ensureChannel` :138-149 disparaît : la muscu gagne `FOREGROUND_SERVICE_IMMEDIATE`), `RecordingNotificationPlugin.show` (:95-107, garde son style à lignes et son chrono).
- `HeartRateService.java:175` : `wakeLock.acquire(maxClosedMs > 0 ? maxClosedMs : WAKE_TIMEOUT_MS)` (12 h reçues de `beltServiceGuard`, `useRecorder.ts:1093`, `guardMaxClosedS`) ; commentaire :45 à revoir.

## Qui écrit quelle cause (textes mot pour mot)

- `journal` : `setJournalAside` :1182, :1188 ; au départ (:1986, :1995) gardé par `{ journal: state.alerts.journal }`.
- `source` : posée par `onSourceError` :505 (`locationOff` inchangé) ; retirée par `onSourceLocationOn` :518 et à la position suivante :777 (sans comparer le texte entier) ; posée ou retirée à la reprise :2206.
- `sensors` (la dernière l'emporte) : :2024, :1419-1420, :1424, :1489-1490, :2127, :2162, :2185, :2206 ; une reprise réussie ne retire rien.
- `beltError` : posée par `beltUnreachableError` :1737, :1791 ; retirée :1772, :1887-1889 avec `belt`.
- `service` : :1919, :2119. `write` : :684. `notifications` : :679. `gps` : `applyGpsWatch` :568-569. `belt` : `applyBeltWatch` :651-654. Arrêt :2353 : retire `gps` et `belt`.
- `outcome` (messages ponctuels) : ajouté sans rien effacer (reprise impossible en pause :2216, avertissement des capteurs à l'arrêt :2411 si `built`) ; remplacé sans toucher aux autres (échec du rangement :980) ; tout remplaçant (fins de session qui effacent tout aujourd'hui) :1070, :1911, :2016, :2056, :2066, `nothingToKeep`, :2422 ; remis à `{}` :1402, :1613, :1662, :1075, :2485 (`dismissRecorderResult`), :972 (rangement réussi après échec).
- `saved.warning` (:2398) inchangé.

## Étapes

1. `recorderAlerts.ts` et ses tests. 2. Les deux scénarios écrits d'abord sur l'ancien code (ils doivent échouer), puis `useRecorder.ts` passé à `alerts`, écriture par écriture. 3. Tests existants : `state.error` → `recorderAlertText(state.alerts)` par une aide `alertOf(state)` (`useRecorder.test.ts`, `useRecorder.resume.test.ts`, une trentaine d'endroits) ; chaînes attendues inchangées. 4. `RecordingPage`. 5. `liveFields`. 6. Java : E-4 puis E-3. 7. `npx tsc -b`, lint, `vitest run --changed`.

## Tests

- `recorderAlerts.test.ts` : ordre fixe quel que soit l'ordre d'écriture, retrait d'une cause qui laisse les autres, `null` si vide, même objet si rien ne change.
- Scénario 1 (`useRecorder.test.ts`, fausses sources :243, minuteurs comme :848 et :882) : GPS perdu, ceinture perdue, `onError('…', 'locationOff')`, `onLocationOn()` → alerte exactement `${GPS_LOST_ERROR} ${BELT_LOST_ERROR}` (ancien code : vide).
- Scénario 2 : journal illisible mis de côté au départ et départ des capteurs en échec (drapeau d'échec ajouté à la fausse `startMotionCapture` :166) → l'alerte contient « son journal est mis de côté » et « Mesure des capteurs impossible » (ancien code : avis du journal perdu).
- Java : `android/gradlew.bat testDebugUnitTest` (JDK 21) ; `ClosedAppServicesTest` et `ForegroundWorkTest` passent. Pas de JUnit neuf (contexte Android).
- Banc : `enregistrer`, texte identique avant et après.
- Essai au téléphone : une nuit de FC sur batterie → la courbe couvre toute la nuit, y compris après 6 h.

## Choix tranchés (22/12)

- Ordre fixe ci-dessus : à la reprise après coupure, l'erreur des capteurs passe avant celle de la ceinture ; « GPS perdu » s'affiche en premier même si la ceinture s'est perdue avant.
- Reprendre après une pause n'efface plus que la source et les capteurs (avant, l'avis des notifications refusées et celui du journal disparaissaient aussi) : voulu par E-2.
- Sans garde reçue (`maxClosedMs` à 0), le verrou garde 6 h ; une séance page ouverte de plus de 12 h perd le verrou : accepté.
- Le texte se compose à l'affichage : pas de champ `error` dérivé dans l'état, les tests passent par une aide.
