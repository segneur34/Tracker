# 249 · Plan (agent Plan, 04/12)

Programme Windows : repartir de l'outillage de Tracker, pièces de Gtracker une à une. Aujourd'hui le raccourci du Bureau ouvre `bureau\sortie\Tracker-win32-x64\Tracker.exe` (construit par `--exe`, marqué « essai ») ; Gtracker s'installe dans `%LOCALAPPDATA%\Programs\gtracker`.

## Constats (revérifiés)
- A24g/P11 : `bureau/modeEssai.ts`, `main.ts:84` en place ; mais `outils/bureau.mjs:157-160` pose le marqueur à chaque construction, `--exe` compris.
- P11 : emballage sans tri, `fauxTelephone.ts` part dans l'archive.
- P12/A24e fenêtre blanche : `bureau/main.ts:575` journalise seulement ; ni F5 ni Ctrl+R (`main.ts:288-299`) ; `viderLesEcritures` (:356) sert de base.
- A24f : déjà fait (`library/settingsFile.ts:70`).
- P13 : Electron 45.3.4 (`bureau/package.json:9`) ; `bureau/package-lock.json` 53 sur 55 sans empreinte ; pas d'`electron-builder`.
- P14 : `outils/bureau.mjs` ne fait que le dossier ; pare-feu préparé (`bureau/pareFeu.ts:30,67-75`, `--tracker-pare-feu=retirer`).
- P15 : rien (`adb.ts` sans `installer`, pas de canal `application:*`, pas de `platform/phoneApp.ts` ; `ConnectionSettings.tsx:13` « attend le lot 249 »).

## Pièces de Gtracker
`bureau/rechargement.ts` (+ test) tel quel ; `main.ts:409-467` (`rechargerLaPage`, `relancerApresChute`, adaptés à `fermetureDemandee`/`vidageAttendu`) ; `bureau/applicationTelephone.ts` (+ test) renommé ; `adb.ts:215-245,663-685` (`lireInstallation`, `installer` en arguments) ; types de `telephone.ts` ; `outils/bureau.mjs` (`--installeur`, `cheminApk`, `verifierApk`, `scriptFermeture`, `scriptRetraitDesinstallation`, `configNsis`, `modulesUtiles`, `controlerProgramme`) ; `outils/installeur-essai.mjs`, `outils/verrous.test.mjs` ; `platform/phoneApp.ts`, `PhoneAppCard` réécrits en français, variables de `tokens.css` ; banc `exe-application.mjs`.

## Étapes
1. Electron 45.4.1, `electron-builder` 26.18.0, verrou avec empreintes (package.json par l'orchestrateur).
2. Plus de fenêtre blanche : 3 rechargements en 10 min au plus, puis « Relancer / Fermer » ; F5 et Ctrl+R vident d'abord les écritures ; rien pendant une fermeture.
3. Emballage : `--exe` garde le marqueur (programme du banc) ; `--installeur` sans marqueur, modules chargés seulement, relu après emballage.
4. Installeur : `Tracker-Setup-<v>.exe`, NSIS en un clic, par utilisateur, sans administrateur ; `appId` `io.github.segneur.tracker.bureau` ; raccourcis Bureau et Démarrer ; profil gardé à la désinstallation ; sans signature ; ferme un Tracker ouvert ; désinstallation retire le pare-feu ; APK de la même version obligatoire.
5. Application du téléphone : `installer` par le câble dans la même file ; carte « Application du téléphone » dans Réglages › Connexion (« Enregistrer l'APK… », « Installer par le câble », refus en clair).

## Tests et banc
`rechargement.test.ts`, `applicationTelephone.test.ts`, `adb.test.ts` (`lireInstallation`), `outils/bureau.test.mjs` (config, sans marqueur, sans `fauxTelephone`), `phoneApp.test.ts`, `verrous.test.mjs`. Banc : `exe-fermeture.mjs` (plantage par CDP rechargé, 4e non), `exe-application.mjs`, `exe-tous` ; `installeur-essai.mjs` avant la première vraie installation.

## Questions
- Majeure : l'installeur, qui revient sur « ni installeur ni signature » (§8). Par défaut oui, sans signature : un fichier `Tracker-Setup-1.0.xx.exe`, double-clic sans question ; Tracker rangé avec les programmes, raccourci du Bureau, menu Démarrer, désinstallable ; une nouvelle version s'installe par-dessus ; sessions, réglages et dossier gardés ; sur un autre PC, Windows avertit (« Exécuter quand même ») ; une fois « Autoriser Tracker » pour le sans-fil.
- Mineures par défaut : Claude lance lui-même l'installeur ; la carte du téléphone dans Réglages › Connexion seulement ; `Tracker-win32-x64` reste le programme du banc.

## Essai sur le PC
Tracker fermé, double-clic sur l'installeur, Tracker par le raccourci : sessions et dossier là ; téléphone branché, « Installer par le câble » ; une synchronisation sans fil.

## Réponse de l'utilisateur (04/12)
Installeur : oui, sans signature (revient sur « ni installeur ni signature » du §8 de DECISIONS, à réécrire par la passe `doc`). Mineures par défaut.
