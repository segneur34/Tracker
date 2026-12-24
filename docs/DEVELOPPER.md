# Construire Tracker

Une page pour qui reprend le dépôt : de quoi on a besoin, comment on vérifie, comment on sort une application web ou un APK. Le détail de l'architecture est dans `CLAUDE.md` et `docs/ETAT_DU_PROJET.md`.

## Outils

- **Node 22.18 ou plus** (22.18+, 24 ou 26+) : Vitest 5 demande 22.12, et Capacitor lit `capacitor.config.ts` par le Node lui-même depuis TypeScript 7, ce que Node fait à partir de 22.18 (sous 22.12, `npx cap sync android` échoue : vu sur GitHub le 06/11) ; Node 23 et 25 sont refusés. `.nvmrc` donne la version de départ (26, celle du poste), `engines` de `package.json` la plage permise. Puis `npm ci`.
- **JDK 21** pour Android, et pas un autre : Gradle 8.14.3 (`android/gradle/wrapper/gradle-wrapper.properties`) ne tourne pas sous le Java 25 des Android Studio récents. `android/gradle/gradle-daemon-jvm.properties` (`toolchainVersion=21`) le demande au démon Gradle ; `JAVA_HOME` doit tout de même pointer vers un JDK 21 pour lancer `gradlew`.
- **SDK Android 36** (`compileSdkVersion` et `targetSdkVersion` dans `android/variables.gradle`), application installable dès Android 7 (`minSdkVersion` 24, WebView 111 au moins : `android.minWebViewVersion` de `capacitor.config.ts`, la cible de construction de Vite). Dire où est le SDK : `ANDROID_HOME`, ou `sdk.dir=…` dans `android/local.properties` (fichier de la machine, ignoré par git).

## Vérifier

```
npm run verif                     lint (sans avertissement toléré), tous les tests dans un ordre mélangé, build
node outils/verif.mjs --rapide    typecheck, lint, tests des fichiers modifiés
node outils/verif.mjs --lents     en plus : les dix fichiers et les dix tests les plus longs du passage
```

`npm run verif` vérifie aussi les renvois des documents (`outils/docs-cites.mjs`, `outils/docs-inventaire.mjs`) : un fichier cité qui n'existe plus fait échouer. La même commande tourne à chaque envoi vers `main` (`.github/workflows/verif.yml`), suivie de `npx cap sync android` puis du test JUnit du format `.imu` (`./gradlew testDebugUnitTest`). Ce test ne fait pas partie de `npm run verif` en local.

### Garder la passe de tests courte

Les fichiers de test tournent côte à côte : la passe ne peut pas durer moins que son fichier le plus long, et le nombre de tests y change peu (la plupart durent moins d'une milliseconde ; quelques dizaines de tests portent l'essentiel du temps). Un test qui attend l'horloge allonge la passe sans rien calculer : c'est le premier à chercher. `npm run verif` ajoute une ligne qui nomme les fichiers de plus de 8 s (`PLAFOND_FICHIER_MS` d'`outils/verif.mjs`) sans jamais échouer, une durée dépendant de la charge du poste ; `--lents` donne le détail. Pour écrire un test qui ne ralentit pas :

- **Pas d'horloge réelle.** Sous Windows, `setTimeout(r, 0)` de Node dure environ 15 ms, setImmediate environ 0. Attendre un état borné plutôt qu'un délai fixe ; pour prouver une absence de réponse, poser une question témoin dont la réponse ne peut venir qu'après. Les attentes qui prouvent qu'il ne se passe rien pendant un délai, et les délais qui sont l'objet du test, restent.
- **Un fichier de calcul de plus de 5 s se coupe par thème** en deux fichiers côte à côte, le corps commun dans une fixture à côté du test (`<nom>.fixture.ts`), sans crochet de vitest ni objet modifiable partagé.
- **Pas d'`expect` dans une boucle de milliers de tours** : chacun fabrique un objet. Garder l'assertion derrière la négation exacte de ce qu'elle vérifie, `NaN` compris (`if (!(x < 0)) expect(x).toBeLessThan(0)`). Hors de ces boucles le gain est nul : ne pas l'appliquer.
- **Tests des outils** : un dépôt git jetable construit une fois, lu par les tests qui ne l'écrivent pas, recopié pour ceux qui y commitent (un appel de git coûte 20 à 125 ms).

Trois règles de méthode. On n'accélère jamais un test en le faisant vérifier moins (mêmes scénarios, mêmes tailles). Un test retouché se prouve par une panne volontaire : casser un instant ce qu'il garde, le voir échouer. Une durée se mesure fichier seul (`node node_modules/vitest/vitest.mjs run <fichier>`), poste calme ; un écart de 30 % n'est pas un résultat.

## Web

`npm run build` écrit `dist/`, à servir tel quel par n'importe quel hébergeur statique. `public/_redirects` (`/*  /index.html  200`) renvoie toute adresse vers l'application, sans quoi un rechargement sur `/voile/analyse` donne une erreur 404 ; un hébergeur qui ignore ce fichier (tout sauf Netlify et Cloudflare Pages) demande la même règle dans sa propre configuration. L'application n'a pas de serveur à elle (voir le README pour ce qu'elle appelle).

## Android

1. Clé de signature, une fois, **hors du dépôt** et sauvegardée ailleurs :
   `keytool -genkeypair -v -keystore tracker-release.jks -alias tracker -keyalg RSA -keysize 2048 -validity 10000`
2. Copier `android/keystore.properties.exemple` en `android/keystore.properties` (ignoré par git) et remplir `storeFile` (chemin du `.jks`, relatif à `android/app/` ou absolu), `storePassword`, `keyAlias`, `keyPassword`. Sans ce fichier, `assembleRelease` et `bundleRelease` refusent de sortir, et `assembleDebug` retombe sur la clé de debug du PC.
3. Construire :
   ```
   npm run build
   npx cap sync android
   cd android
   ./gradlew assembleRelease      (Windows : gradlew.bat)   APK : app/build/outputs/apk/release/Tracker-<version>.apk
   ./gradlew bundleRelease        AAB pour Google Play
   ```
   La version de l'APK vient de `package.json` (`versionName`) et en tire `versionCode` ; une version par APK diffusé : elle augmente juste après sa construction, jamais lot par lot (§12 de `docs/ETAT_DU_PROJET.md`).

## Ce qu'un changement casse

- **`appId`** (`io.github.segneur.tracker`, dans `capacitor.config.ts` et `android/app/build.gradle`) : Android y voit une autre application, installée à côté de la première, sans ses données.
- **La clé de signature** : Android refuse la mise à jour d'une application signée par une autre clé ; il faut la désinstaller, ce qui efface les données de l'application (réglages de l'appareil ; les sessions, dans le dossier mémoire hors de l'application, restent mais il faut le désigner de nouveau). Garder le `.jks` et ses mots de passe.
- **`versionCode`** : il doit croître à chaque APK, sinon Android refuse la mise à jour.
