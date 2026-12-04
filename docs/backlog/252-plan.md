# 252 · Plan (agent Plan, 04/12)

Remise à zéro dans Réglages › Mémoire, d'après Gtracker (lot 343) : « Réglages d'usine » (réglages de l'appareil à leur valeur de départ, sessions gardées) et « Tout supprimer » (tout ce que Tracker a écrit, rien d'autre). Bouton tenu une seconde, puis fenêtre de confirmation ; l'application se recharge ; le dossier mémoire reste désigné.

## Constats (revérifiés)
- B8/G2 : rien dans `src/` ; `platform/storage.ts:20-54` sans `remove`, `keys` ni suspension (B13 fait, `:115`).
- 37 clés `tracker.*` en dur dans 25 fichiers (`deviceSettings.ts:43-57`, `memoryFolder.ts:350`, `heartRate.ts:162-164`, `permissions.ts:86,150`, `tileCache.ts:341,361`, `useZoneAlert.ts:45`, `usePlaceSearch.ts:10`, `SessionLibrary.tsx:81`, `summarySettings.ts:54,143`…) ; ETAT §6.2 en oublie 6 (answeredSettings, autostartOpened, rechercheLieu, summaryGestures, triBibliotheque, zoneAlertTarget).
- Piège : sans `settingsSavedAt`, l'appareil se croit neuf et reprend seul le réglage le plus récent du dossier (`deviceSettings.ts:312-319`) ; `buildSettingsFile` garde les valeurs du fichier (`settingsFile.ts:87`) : écrire `sportSettings: {}`.
- Corbeille aussi au téléphone (`trash.ts:453`) : Gtracker ne la lit que pour `disk`, à corriger.
- `readMarkerId` `syncBase.ts:215` ; bases de synchronisation chez l'ordinateur seulement (`synchro/`).
- Zone dans `components/MemoryStatus.tsx` détaillé ; `HoldButton` sans `action` ; confirmation par une fenêtre de l'application (le banc refuse `confirm`).

## Ce que « Tout supprimer » efface
- Clés : toutes les `tracker.*` (traînantes comprises), sauf `tracker.memoryFolder` (programme Windows : `coquille.json`, gardé).
- Dossier, dans l'ordre : `id` retiré du marqueur `tracker.json` (échec → rien d'effacé) ; `synchro/` ; `corbeille/` (index puis fichiers, `depose.json`) ; `journaux/` ; `sessions/` (GPX, puis `.json`, `.imu`) ; `itineraires/`, `reglages/` ; racine `fc-repos.json`, `reglages.json`, `LISEZMOI.txt`, marqueur en dernier ; temporaires. Jamais un dossier entier ni un fichier posé à la main. OPFS aussi.
- Hors du dossier : cartes gardées, vignettes, journaux d'enregistrement et mis de côté, `en-attente/`, `capteurs/`, fichiers reçus, image partagée.
- Non touché : `Documents\Tracker-copies`.
- Synchronisation : avec `id` retiré et `synchro/` effacé, première rencontre (`syncPlan.ts:139-142`) : rien de supprimé, tout revient de l'autre appareil ; anciens réglages seulement proposés par le bandeau (`deviceSettings.ts:325`). « Réglages d'usine » : la copie gardée par l'autre appareil revient puis est réécrite, rien repris.

## Pièces de Gtracker
`core/appIdentity.ts:62` (`STORAGE_KEYS`) ; `library/resetPlan.ts` (+ test) ; `hooks/sessionLibrary/reset.ts` ; `platform/appReset.ts` ; `platform/storage.ts:255-310` ; `memoryFolder.ts:131,244,752` ; `lifecycle.ts:197` (`stopForReset`) ; `syncBase.ts:177` (`markerTextWithoutId`) ; `components/ResetZone.tsx`.

## Étapes
1. `src/core/storageKeys.ts` (37 clés, mêmes textes), 25 fichiers y pointent ; test figé ; `architecture.test.ts` refuse un littéral `'tracker.x'` hors table. Comportement inchangé.
2. `storage.ts` : `removeItem`, `keys`, `remove`, `suspendWrites`/`resumeWrites`, `removeStoredKeys`, `storedKeys` (`Preferences.remove`, `keys`).
3. Écritures refusées pendant la suspension : `memoryFolder.ts`, `tileCache.ts`, `previewImages.ts`, `previewStore.ts` ; `isFolderDesignated`, `browserMemoryCopy`, `markerTextWithoutId`.
4. `library/resetPlan.ts` pur : `KEY_CLASSES` (jamais : memoryFolder ; données gardées par « Réglages d'usine » : runnerProfile, settingsSavedAt, deviceId, deviceName, libraryCache, restingHr, intervalRun, stopwatch, followedTrace, brouillons, summaryGestures, permissionsSeenVersion, autostartOpened, sailingNotes, zoneAlertTarget ; réglages : le reste) ; liste des fichiers ; textes.
5. `platform/appReset.ts`, `hooks/sessionLibrary/reset.ts`, `stopForReset`, `stopSettingsWrites`/`resumeSettingsWrites`/`ownSettingsFileNames` ; rendu par `useSessionLibrary`.
6. `components/ResetZone.tsx` replié en bas de `MemoryStatus` : deux `HoldButton` d'une seconde, `Dialog` avec les comptes ; refusé pendant un enregistrement, une session qui attend, un import, une synchronisation, une mémoire qui s'ouvre, un dossier fermé ou en lecture seule ; avancée puis rechargement sur `/`.

## Tests et banc
`storageKeys.test.ts`, `architecture.test.ts`, `resetPlan.test.ts` (porté), `syncBase.test.ts`, `syncPlan.test.ts`, `storage.test.ts`, `memoryFolder.test.ts`, `reset.test.ts`. Banc : `passe.mjs` identique à l'étape 1 ; `reglages.mjs` ; nouveau `remise-zero.mjs` ; `memoire-disque.mjs` cas h ; `exe-synchroniser.mjs` cas k.

## Questions
- Majeure : sur un appareil synchronisé, « Tout supprimer » n'efface que cet appareil ; tout revient de l'autre à la synchronisation suivante. Par défaut : voulu, rien ne se perd.
- Majeure : « Réglages d'usine » efface aussi activités créées, listes de matériel et séances gardées du compteur (rangées dans les réglages) ; leurs sessions restent. Par défaut : oui, comme Gtracker, et la confirmation le dit.
- Mineures par défaut : `Tracker-copies` reste ; ceintures retenues = réglage.

## Essai au téléphone
Après une synchronisation : « Tout supprimer » au téléphone, relancer → liste vide, activités de départ, `Documents/Tracker` désigné ; puis « Synchroniser » au PC → tout revient, rien retiré du PC.

## Réponses de l'utilisateur (04/12)
- « Tout supprimer » n'efface que cet appareil, tout revient de l'autre à la synchronisation suivante : oui, rien ne se perd.
- « Réglages d'usine » efface aussi activités créées, matériel et séances gardées, sessions gardées : oui, comme Gtracker, la confirmation le dit.
