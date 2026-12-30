# Lot 384 : enquête et plan (lecture seule)

## Ce que le code prouve
**Lu**
- Aucune requête réseau n'est attendue entre « Démarrer » et le GPS. Avant lui, `startRecording` (`src/hooks/recorder/commands.ts`) n'attend que du local : reprise de ceinture, journal, `source.start`. La ceinture et les capteurs viennent après.
- « En attente de la première position » n'apparaît qu'à l'état `recording`, donc après `requestLocationUpdates` (`RecordingService.begin`). Le GPS n'avait pas été refusé, il cherchait.
- Seul `GPS_PROVIDER` est écouté, à 1 Hz : ni « fused », ni réseau, ni délai d'abandon. Rien ne remplace un GPS lent.
- Sans position ni trace suivie, `LiveMap` rend `null` : « la carte ne change pas » en est la conséquence. Un fond non chargé ne bloque pas la trace.
- **« Réessayer » peut aggraver l'attente.** Il demande l'heure et les orbites (`GnssPlugin.refreshAssistance`). Puis, tant qu'aucune position n'est venue, il retire et refait l'inscription à chaque appui (`GpsResubscribe.onRetry`, `RecordingService.relisten`). Or l'en-tête de `GpsRestart.java` dit que cela « arrête le moteur du GPS, qui reprend sa recherche de zéro ».

**Supposé (connaissance d'Android et du GPS, pas lu ici)**
- Sans données d'aide, la puce doit recevoir les orbites des satellites eux-mêmes, environ 30 s d'écoute continue par satellite. Des appuis rapprochés pourraient empêcher la première position.
- La demande d'orbites faite hors ligne attendrait le réseau, d'où un déblocage à son retour.

**À prouver au téléphone** : que la position vient sans Internet si l'on n'appuie pas, et en combien de temps ; que la réinscription remet vraiment la puce à zéro sur ce Xiaomi.

## Partie sûre, quelle que soit la cause
Ne pas dire « corrigé » : le 384 reste ouvert jusqu'à l'essai.

**A. « Réessayer » ne coupe plus une recherche qui vit**
1. `GpsResubscribe.java` : retenir si l'inscription a été faite localisation allumée (`registeredOn` ; faux dès une coupure vue, vrai après réinscription). `onRetry(on, satellitesHeard)` rend `on && !fixSinceStart && !(satellitesHeard && registeredOn)`. Le cas d'origine (inscription faite localisation coupée) reste réparé, un GPS muet aussi. Ajouté au codage : passé 5 min depuis la dernière inscription (`SEARCH_KEPT_FOR_MS`), un appui la refait même si des satellites sont entendus, et le compte repart ; « entendu » veut dire signal reçu et aucun satellite servant à une position.
2. `GnssPlugin.java` : heure (`elapsedRealtime`, volatile) du dernier état avec au moins un satellite en vue ; « entendu » si elle a moins de 5 s (constante nommée). La passer à `RecordingService.retryGps(boolean)`, puis à `retryListen`. Les demandes d'aide ne changent pas.
3. Mettre à jour les commentaires de `GnssPlugin`, `GpsResubscribe`, `RecordingService.retryGps`, `location.ts` (`refreshGpsAssistance`) et `watches.ts` (`retryRecordingGps`).

**B. Dire que le GPS cherche, et depuis quand**
4. `src/hooks/recorder/store.ts` : ajouter `awaitingSinceMs: number | null` et `firstFixWaitMs: number | null`, à côté de `awaitingFix`.
   - Posés au départ (`commands.ts`) et à la reprise (`recovery.ts`), remis à `null` dans `lifecycle.ts`. L'arrêt efface seulement l'attente.
   - `receiveFix` (`reception.ts`) calcule `firstFixWaitMs` à la première position, plancher 0.
   - `onSourceLocationOn` fait repartir l'attente si aucune position n'est encore venue.
5. `src/recording/recordingRetry.ts` : fonction pure `gpsWaitText(sinceMs, nowMs)` rendant `{ line, hint }`, et `GPS_SLOW_AFTER_MS = 30_000`.
6. `src/pages/RecordingPage.tsx` : petit composant dans `GpsRescue`, seul redessiné chaque seconde (`useNow(1000)`, `formatShortDuration`). Dans la partie « GPS », une tuile de plus, sur le téléphone seulement.

Textes exacts :
- dès le départ : « Le GPS cherche votre position depuis 45 s »
- après 30 s, dessous : « Sans Internet, cela peut prendre plusieurs minutes. Restez dehors, ciel dégagé : la trace démarrera toute seule. »
- tuile : « Première position » / « après 1 min 40 » ; elle reste lisible après l'arrêt si la sortie a des points.

**Pièges**
- Ne pas appeler `useSatellites` une seconde fois : le `stop` de l'un coupe l'autre. « Satellites utilisés : 0 sur 12 » existe déjà dans la partie « GPS ».
- Ne rien ajouter au journal : il est effacé au rangement, et aussi quand aucune position n'est venue (`pending.ts:56`). La tuile le remplace.

**Disposition** : même place, même rangée, une ligne de texte de plus après 30 s. Elle pousse les blocs du dessous ; « Pause », « Arrêter » et « Note », au-dessus, ne bougent pas. Pas de maquette à mon avis.

**Règles de CLAUDE.md** : 12 (GPS par `src/platform/`), 13, relecture obligatoire (enregistrement), textes sans jargon.

## Vérification
- JUnit `GpsResubscribeTest` : `reessayerSansPositionDepuisLeDepart` change volontairement. Ajouter : satellites entendus et inscription saine → gardée ; faite localisation coupée → refaite ; aucun satellite → refaite ; coupure puis retour. À lancer par `android\gradlew.bat testDebugUnitTest` (JDK 21) : `npm run verif` ne le fait pas.
- `src/platform/nativeConstants.test.ts:213` cherche `RecordingService.retryGps();` : à adapter.
- Vitest : `recordingRetry.test.ts` (29 s, 30 s, plus d'une minute, horloge qui recule) ; `useRecorder.test.ts` (départ, première position, localisation rendue, reprise, second départ).
- Banc : `gps-perdu.mjs` (l'en-tête et les lignes 149-150 citent l'ancien texte ; ajouter le contrôle après 30 s et l'effacement à la première position), puis `enregistrer-blocs`, `notification`, `carte-direct`. La tuile et la partie A ne se voient pas au banc.
- Après le lot : `docs/INSTALLATION.md:81` (« une minute »), ETAT §12, la fiche 384.

## Essai à demander (prochaine APK, n° 302)
« Le matin, avant d'avoir utilisé le GPS, mettez le téléphone en mode avion (localisation allumée), allez dehors, ciel dégagé, et démarrez un enregistrement sans toucher à "Réessayer".
Attendez jusqu'à 15 minutes, puis donnez-moi "Première position" dans la partie GPS ; si rien ne vient, une capture de l'écran avec la partie GPS ouverte, avant d'arrêter. »

Lecture : elle vient → recherche lente, lot clos avec ces textes. Rien, avec des satellites en vue → panne à chercher. Une réponse en quelques secondes ne conclut pas : le téléphone avait sans doute encore ses données.

## Questions majeures
Aucune.

## Vu en passant
- `src/hooks/recorder/pending.ts:55-58` · moins de deux positions gardées : session non rangée, journal et capture des capteurs effacés · une sortie entière où le GPS ne vient jamais perd aussi cœur, répétitions et notes, avec pour seul message « Moins de deux positions reçues : rien à enregistrer. » · confirmé dans le code (perte possible, à dire à l'utilisateur ; peut-être un choix)
- `src/recording/journal.ts:202` · les lignes `gps` servent à « comprendre une panne après coup », mais le journal est effacé à la fin, même sans position · aucune trace du 28/12 à relire · confirmé
