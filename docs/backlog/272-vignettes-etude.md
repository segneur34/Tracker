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

## Mesure au téléphone (26/12, APK de débogage 1.1.23, 101 sorties, 28 itinéraires, WebView 159)

Démarrage à froid, temps depuis le toucher « Sport » jusqu'à la dernière image visible (sur son fond), médianes :

| Page | Avant le 272b |
|---|---|
| Course, images gardées | 0,97 s |
| Voile, images gardées | 1,01 s |
| Activités récentes, images gardées | 1,54 s |
| Course, images manquantes (1 relance) | tracé 5,3 s, image 9,9 s |
| Voile, une image manquante (1 relance) | tracé 14,3 s |
| Itinéraires (jamais d'image gardée) | tracé 6,2 s, image 10,5 s |

- **La vraie cause** : `canvas.toBlob('image/png')` rend sa réponse 4,03 s après l'appel sur ce téléphone, même au repos (Chromium l'attend d'un moment calme, puis force au bout de 4 s) ; deux appels par vignette (tracé, puis tracé sur son fond), d'où deux silences de 4,2 s sans aucun appel du pont ni tâche longue. Même dessin par `OffscreenCanvas.convertToBlob` : 0,25 s, même taille de PNG à l'octet près ; `toDataURL` 0,06 s ; WebP 0,05 s ; `toBlob` JPEG 5,3 s (à éviter aussi).
- La liste n'est pas en cause : publiée à 0,9 s. **272c inutile.** `vignettes.json` : 0,5 Mo, 0,07 à 0,17 s. Liste des 3 282 tuiles : 0,3 s, une fois.
- Images gardées : 38 pour 101 sorties, 6,5 Mo, soit 170 Ko chacune : le plafond de 10 Mo (§8) en tient une soixantaine.
- Lecture de six images : 0,11 s par le pont en base64, 0,03 s par leur adresse (`Capacitor.convertFileSrc`).

## Lot 272b (brief, 26/12)

Modèle | Réflexion : Opus | high. Relecture due.

But : des vignettes là tout de suite à l'ouverture, sorties et itinéraires, sans changer leur aspect.
1. **La conversion d'abord** : une seule fonction « canevas vers PNG », par `OffscreenCanvas.convertToBlob` quand il existe, `toBlob` sinon ; employée par `components/drawTrackPreview.ts` et par `components/drawShareImage.ts` (même attente de 4 s à chaque partage). PNG gardé, image inchangée au pixel. Le tracé d'attente n'est converti que s'il sert : si le fond arrive aussitôt, ne pas payer deux conversions quand une suffit, sans retarder le tracé quand le fond tarde.
2. **Piste A** : l'image gardée se lit sans attendre `vignettes.json` (emprise et bornes dans l'index des images, donc version d'index augmentée, une seule fois) ; index lu pendant l'ouverture du dossier ; image montrée par son adresse de fichier au téléphone (fournie par `platform/previewImages.ts`, règle 12 ; ne pas libérer une adresse qui n'est pas un objet), Cache API inchangé au navigateur ; une image effacée ou abîmée retombe sur le dessin ; ménage (`tidy`, `prune`) après les premières images.
3. **Piste E** : image finie des itinéraires gardée de la même façon (`RoutePreviewMap`, `kept`), sous une clé qui ne se confond jamais avec une session ; le ménage des sessions ne doit pas effacer celles des itinéraires, et un itinéraire supprimé ou réécrit perd la sienne.
4. Vignettes à l'écran avant celles de la marge, si c'est simple.
5. Plafond : reste à 10 Mo tant que l'utilisateur n'a pas répondu (constante seule à changer).
Inchangé (§8) : aspect, dégradé, demi-pixel, rien dans la fiche ni le dossier mémoire, économe sans image gardée, remise à zéro qui efface tout.
Tests : index d'ancienne version oublié sans erreur ; image absente du disque ; session renommée ou supprimée ; itinéraire réécrit ; repli sans `OffscreenCanvas` ; ordre d'écriture après un arrêt brutal.
Banc : `vignettes-relance` (avant/après, `--sessions 100`), `vignettes`, `itineraires`, `partage`, empreintes d'images identiques.
Preuve finale : `mesure-vignettes-tel.mjs` sur une APK de débogage, mêmes pages (`--famille course`, `--famille voile`, `--chemin /recentes`, `--chemin /itineraires/liste`).

## Résultat du 272b (26/12, même téléphone, version de test 1.1.23 avec le lot)

| Depuis le toucher | Avant | Après |
|---|---|---|
| Sorties jamais vues : tracé, puis image complète | 5 à 14 s, puis 4 s de plus | 0,6 s, puis 0,9 à 1,3 s (depuis le défilement) |
| Itinéraires, à chaque lancement | 10,5 s (tracé 6,2 s) | 2,2 s |
| Course, images gardées | 0,97 s | 0,87 s |
| Voile, images gardées | 1,01 s | 0,88 s |
| Activités récentes, images gardées | 1,54 s | 1,42 s |

- **Le brief se trompait** sur `OffscreenCanvas.convertToBlob` : dans la page, il attend 4 s lui aussi dès qu'elle est au repos (4 073 ms pour quatre images ; 55 à 105 ms dans un worker, page au repos ou défilée). D'où `canvasPngWorker.ts`.
- Reste : ce qui attend encore dans Itinéraires (2,2 s) est la lecture des 28 fiches par le dossier mémoire, de 1,9 à 3,4 s du lancement.
- Plafond : 10 Mo en attendant la réponse de l'utilisateur (40 conseillé).
- Revenir à la 1.1.23 efface les images gardées par le lot (index version 2) ; elles se refont.
