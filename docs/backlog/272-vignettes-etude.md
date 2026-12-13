# 272 · Vignettes lentes à l'ouverture : étude (13/12)

Étude en lecture seule (agent Plan, 13/12), demandée le 13/12 pour être faite par un agent en parallèle du 293.

## Constat

La trace d'abord puis le fond (point 252) et le dessin à l'approche de l'écran existent déjà. Le vrai frein probable : même quand l'image finie est gardée, une vignette attend la lecture et la vérification complètes de `vignettes.json` (jusqu'à 3 Mo) avant de chercher son image.

Chemin d'une vignette à l'ouverture (sous `src/`) :
- `main.tsx` : stockage natif, puis `openLibrary`, attendu jusqu'à 1,5 s (`LIBRARY_OPEN_WAIT_MS`) avant le premier rendu.
- `hooks/sessionLibrary/lifecycle.ts` (`attach`) puis `scan.ts` : marqueur, réglages du dossier, listes de `sessions/` et de la racine, tout en SAF, un aller-retour du pont chacun ; les fiches gardées ne sont publiées qu'ensuite (aucune ligne avant).
- `pages/SessionLibrary.tsx` monte toutes les lignes d'un coup ; chaque ligne a son `IntersectionObserver` (200 px d'avance, `useNearViewport`, `TRACK_PREVIEW.preloadMargin`) et son `ResizeObserver`.
- `components/SessionRow.tsx` : pour l'emprise, `previewStore.stored` charge tout le document au premier appel (`library/previewStore.ts` : lecture UTF-8 par le pont, `JSON.parse`, vérification de chaque point, `JSON.stringify` de chaque entrée pour sa taille), puis `decodePreview` décode toute la trace ; tout sur le fil de l'affichage.
- Emprise et allure donnent cadrage et clé ; alors seulement l'image gardée est cherchée (`useTrackPreviewImage.ts`) : index (`previewImageStore.ts`, ménage `tidy` lancé en même temps), puis PNG en base64 par le pont, une par vignette (`platform/previewImages.ts`), `base64ToBlob`, décodage.
- Sans image gardée : trace seule, puis tuiles du fond en base64 par le pont.
- Itinéraires (`RoutePreviewMap.tsx`) : aucune image gardée, tuiles repassées par le pont à chaque lancement.
- Ménage des deux magasins lancé dès la liste complète, en concurrence avec les lectures.
- Poids supposés, du plus lourd : SAF avant la liste ; document de 3 Mo par le pont (ancien pont `useLegacyBridge: true`, en série) puis lu sur le fil ; PNG en base64 ; montage de toute la liste.

## Mesure

`outils/banc/vignettes-relance.mjs` mesure déjà (processeur ×6, 30 courses, 3 relances, temps « trace » et « fond », empreintes) mais ne voit ni SAF, ni pont, ni gros `vignettes.json`, ni le chemin Profil → Sport. Proposé : nombre de sessions en option (300) et passage Profil → Sport → bibliothèque au banc ; repères `performance.mark` (liste publiée, magasin des traces chargé, index des images lu, première et dernière vignette) ; au téléphone, une fois, APK de débogage inspectée depuis le PC (`chrome://inspect`), démarrage à froid.

## Pistes

- A. Image gardée lisible sans `vignettes.json`, lue dès le lancement (moyen, gain fort, risque faible) : l'index des images porte aussi emprise et allure ; index lu pendant l'ouverture du dossier ; PNG affiché par son adresse de fichier (`Capacitor.convertFileSrc`, fournie par `platform/previewImages.ts`, règle 12) au lieu du base64 ; ménage repoussé après les premières images. Les images déjà gardées sont redessinées une fois (format de l'index changé).
- B. Lignes visibles d'abord (petit, gain faible à moyen sur une longue liste) : monter une vingtaine de lignes puis le reste (ou `content-visibility: auto`), vignettes à l'écran avant celles de la marge.
- C. Image simple d'abord : déjà fait (point 252) ; écartée.
- D. Liste montrée depuis le cache des fiches avant le SAF, vérifiée ensuite (gros, gain fort si la mesure le confirme, risque moyen) : `lifecycle.ts`, `scan.ts` ; une session supprimée ailleurs reste visible une à deux secondes.
- E. Annexe à A : garder aussi l'image finie des itinéraires (le hook accepte déjà `kept`). Petit.

Recommandation : 272a repères de mesure, banc élargi, mesure au téléphone ; 272b A + E + la priorité de B ; 272c D seulement si la mesure montre que la liste elle-même arrive tard. Inchangé (§8) : ni 300 points ni Douglas-Peucker, dégradé gardé, rien dans la fiche ni le dossier mémoire.

## Questions à l'utilisateur

Posées le 13/12 ; réponses dans la ligne 272 de `docs/BACKLOG.md`.

## Lot 272a : la mesure (brief, 13/12)

Modèle | Réflexion : Sonnet | high

But : chiffrer où part le temps des vignettes à l'ouverture, au banc et au téléphone, avant de rien changer (rien de visible pour l'utilisateur).
1. Repères de temps dans l'application, par `performance.mark` (et `performance.measure` si utile), noms préfixés `tracker:` : liste publiée (lignes à l'écran), magasin des traces (`vignettes.json`) chargé et vérifié, index des images lu, première vignette affichée (trace, puis image finie), dernière vignette visible affichée. Une seule petite pièce commune pour poser un repère (pas d'appel épars), sans coût hors mesure ; rien dans la fiche ni le dossier mémoire ; aucune donnée personnelle dans les noms.
2. Banc `outils/banc/vignettes-relance.mjs` : option du nombre de sessions (par exemple `--sessions 300`, pour un `vignettes.json` proche de 3 Mo), et un passage Profil → Sport → liste d'un sport en plus de l'ouverture directe ; le script relève les repères du 1 et les écrit dans son relevé (durées, pas d'empreintes nouvelles). Mettre `outils/banc/SCRIPTS.md` à jour.
3. Un script de mesure au téléphone, `outils/banc/mesure-vignettes-tel.mjs` : sur une APK de débogage déjà installée (WebView inspectable), par adb (`adb forward tcp:<port> localabstract:webview_devtools_remote_<pid>`) et le protocole DevTools (`outils/banc/lib/cdp.mjs`), relance à froid de l'application (`am force-stop` puis `am start`), lecture des repères après l'ouverture de la liste d'un sport, trois relances, tableau des durées. Il ne touche jamais aux données du téléphone, ne fait aucune capture d'écran et ne lit aucun nom de session. Chemins du poste : `ANDROID_HOME = %LOCALAPPDATA%\Android\Sdk`, adb dans `platform-tools`, appareil `45LZ6LRSHIDIEUX8`, paquet `io.github.segneur.tracker`. Ne pas le lancer : l'orchestrateur construit l'APK de débogage et le joue.
Vérification : tests purs de la pièce des repères ; `node outils/verif.mjs --rapide` ; banc et APK par l'orchestrateur.
