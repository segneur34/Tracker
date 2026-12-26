# Plan du lot 345 « Carte des sorties »

**Contexte**
- Page neuve `/carte`. Rien d'équivalent n'existe : `outils/fonctions.mjs` ne trouve aucun regroupement, et `vignettes.json` est trop grossier et incomplet.
- J'ai mesuré, en lecture seule, les 101 sorties réelles du PC (`D:\memoire Tracker\Tracker exe\sessions`), dont 74 exploitables : fiche présente, calcul choisi, trace lisible. Seules de vraies sorties longues de vélo manquent à l'échantillon (éloignement maximal 3,9 km).
- Domaine §11 et §8. Règles 2, 3, 11, 12, 13. Opus/high, relecture due (magasin, remise à zéro).

## 1. Fichiers (sous `C:\Users\segne\tracker\`)

**À créer**
- `src/library/outingTrack.ts` + test : trace réduite, empreinte, codage et décodage.
- `src/library/outingTrackStore.ts` + test : magasin sur l'appareil.
- `src/library/outingPlaces.ts` + test : endroits, noms, cadrage, compte pour la tuile.
- `src/library/outingsView.ts` + test : filtres famille et période, comptes, sorties sans trace.
- `src/library/outingHit.ts` + test : traces sous le doigt, en pixels.
- `src/hooks/outingTrackQueue.ts` : file de lecture, sans React.
- `src/hooks/useOutingsMap.ts` : assemble sessions, visibilité, magasin et progression.
- `src/components/outingsPath.ts` (couche `L.Path`), `OutingsLayer.tsx`, `PlaceRings.tsx` (anneaux SVG en `divIcon`), `OutingCard.tsx` (la fiche).
- `src/pages/OutingsMapPage.tsx` et `.css`.

**À modifier**
- `src/App.tsx` : route, `loaders`, ordre de préchargement (l.27-83, 157).
- `src/core/parentPage.ts` : `MAP_PATH`, `FROM_MAP = { page: 'carte' }`, `AnalysisFrom`, `analysisBackPath` (l.68), `parentPage` vers `HOME_PATH` (l.176). `analysisPath` écrit déjà `from.page`.
- `src/hooks/useLibraryNavigation.ts` l.70 (`analysisOriginOf`) et `src/components/AnalysisShell.tsx` l.117-118 (nom du retour).
- `src/platform/previewStore.ts` : en tirer une fabrique de document (nom de fichier, cache). Second document : `carte-sorties.json` / cache `tracker-carte-sorties`.
- `src/platform/appReset.ts` l.52 : l'effacer aussi (« Tout supprimer »).
- `src/library/trackWorkerProtocol.ts` et `trackWorkerClient.ts` l.42 : tâche `outingTrack`, file `fond`.
- `src/hooks/useMapBase.ts` et `src/components/BaseTileLayer.tsx` : portée « toutes » en plus des familles, sinon pas de bouton de fond. Position `topright` : `useMapControl` l'accepte déjà ; le menu doit alors s'ouvrir à gauche.
- `src/pages/RecentActivitiesPage.tsx` et `useRecentActivities.ts` : filtre `?sanstrace=1`, cible de « Les voir », retour à la carte.
- `src/components/SessionRow.tsx` l.54 : sortir `rowStats` tel quel dans `components/sessionRowStats.ts` (les chiffres de la fiche). **Conflit possible avec le 356** si ses listes touchent ce fichier : à faire après son commit.

**À réutiliser**
- `recentActivities(sessions, [], activities, isShown, Infinity)` (`library/recentActivities.ts`) : sorties classées et visibles, triées. Donne déjà « cachés absents ».
- `useVisibility`, `sessionActivity`, `activityFamily`, `FAMILY_ACCENT` (`core/activities.ts:194`), `FAMILY_ICON`, `hasPositions` (`core/sportProfiles.ts:1394`).
- `CHART_PERIODS` (`library/activityChart.ts:19`), `statsPeriodBounds`, `inBounds` (`library/stats.ts:36-39`), `useNow`. Ne pas importer `PROFILE_PERIODS`, qui est dans ProfilePage : refaire la liste, « 30 j » sur ordinateur, « 30 jours » au téléphone.
- `readSessionGpx` (`hooks/sessionLibrary/sessionRecords.ts:27`), `runInWorker`, `sessionColorTrack` (`library/sessionTrack.ts`), `simplifyPlane` (`core/simplify.ts:41`), `planeProjection`, `pointSegmentDistanceM` (`core/geoPlane.ts:13`).
- `ColoredTrackPath` et `TrackSegmentsLayer` comme modèles ; `MapContainer`, `Marker`, `Polyline`, `MapAutoResize`, `SegmentedControl`, `pushBackLayer` (`platform/backButton.ts:23`), `sessionDisplayName`.

## 2. Magasin des traces
- **Détail** : Douglas-Peucker à **3 m**, permis ici car il n'y a pas de dégradé (l'interdit du §8 vise les vignettes). Au-delà de 2 000 points par sortie, doubler la tolérance. Seuils dans `OUTING_TRACK_DEFAULTS`.
- **Mesuré sur les 74 sorties** : 3 m = 168 points et 1,1 Ko par sortie ; 5 m = 117 points et 0,8 Ko ; 180 957 points bruts au départ. Avec clé et empreinte, estimé : **0,4 Mo pour 300 sorties, 1,3 Mo pour 1 000**, plus si beaucoup de longues sorties à vélo.
- **Format** : JSON versionné ; par sortie, empreinte et entiers à 1e-5 degré codés en écarts. Emprise calculée à la lecture.
- **Clé** `previewKey(folderLabel, file)`. **Empreinte** : `startMs|endMs|pointCount|version propre`. Surtout pas `SUMMARY_CALC_VERSION` (déjà à 36) : chaque changement de calcul relirait tous les GPX.
- **Invalidation**
  - Renommage, changement d'activité ou de lieu : rien à refaire, tout est lu en direct dans la fiche.
  - GPX remplacé ou recadré : l'empreinte change.
  - Supprimée ou reçue par synchronisation : suit la liste publiée ; ménage par `unknownPreviewKeys`, jamais sur une liste vide.
- GPX lu mais sans position : entrée vide gardée, comptée « sans trace ». GPX inaccessible (`null`) : rien de gardé, réessayé à l'ouverture suivante.
- Pas d'éviction par ancienneté : elle ferait relire sans fin.
- **Lecture** : une sortie à la fois, l'endroit affiché d'abord, puis les plus récentes. Traces publiées par paquets de 10. Écriture tous les 25 ou 10 s, et à `onPageHidden`. Arrêt en quittant la page ou pendant un enregistrement ; reprise de ce qui manque.
- **Coût** : 1,3 s de calcul pour les 74 sur PC. Au téléphone, à mesurer. Texte : « Lecture des sorties : 120 sur 300 ».

## 3. Dessin
- **Une seule couche `L.Path` maison, sur un canevas**, pour toutes les traces : tableaux typés, projection unitaire calculée une fois, traces hors écran sautées, points du même pixel sautés.
- **Un `stroke()` par trace**, opacité 0,35, 2,5 px (2 au téléphone) : c'est ce qui cumule la couleur. Un tracé groupé par famille ne cumulerait pas.
- **Trace touchée** : `Polyline` avec liseré blanc dans un volet au-dessus ; les autres s'estompent par l'opacité CSS du volet, sans redessin.
- **Toucher** : écoute du `click` de la carte, tri par emprise puis distance au segment en pixels ; tolérance 18 px au doigt, 8 px à la souris. Ordre : la plus proche (par pas de 4 px), puis la plus récente. Les flèches suivent cette liste.
- **Fluidité** : redessin en fin de geste seulement. Si 1 000 sorties dépassent 100 ms au téléphone, réduire aussi au pixel du zoom.
- **Retour** : cadrage, filtres et fiche gardés en mémoire de module seulement quand on part par « Ouvrir la sortie » ou « Les voir ». Toute autre sortie de la page les oublie, donc la tuile rouvre sur la dernière sortie. Le retour d'Android ferme d'abord la fiche.

## 4. Endroits (calcul pur, sur `summary.start` seul : la tuile n'attend aucun GPX)
- **Règle** : le départ le plus entouré à **5 km** devient un centre et prend ses voisins, puis on recommence. À égalité : la plus ancienne, puis le nom de fichier.
- **Mesuré sur vos sorties**

| Rayon | Endroits | Le plus gros |
|---|---|---|
| 2 km | 13, dont 8 à une seule sortie | 55 |
| 5 km | 11 | 56 (2 noms de lieu) |
| 8 km | 8 | 57 (3 noms de lieu) |
| 15 km | 6 | 60 (5 noms de lieu) |

- Écarter le regroupement de proche en proche : à 15 km il fait un endroit de 30 km de large.
- **Nom** : le `place.name` le plus fréquent, à égalité le plus proche du centre, sinon « Lieu inconnu ». Deux endroits de même nom à moins de 10 km fusionnent.
- **Longue sortie** : appartient à son départ seul. Le cadrage ne prend que les points à moins de 5 km du centre.
- **Stabilité** : endroits calculés sur toutes les sorties visibles ; les filtres ne changent que les nombres (un endroit à zéro disparaît). Une sortie neuve peut déplacer un centre : accepté.
- **Coût** : voisinages calculés une fois puis décomptés, soit environ 500 000 distances pour 1 000 sorties ; mémoriser le résultat.
- Départ `0, 0` ou absent : « sans trace ».

## 5. Étapes
**Étape 1**, sans Home, SessionLibrary, ProfilePage ni `SCREEN_BREAKPOINTS` :
1. Calculs purs et tests.
2. Magasin, tâche du worker, remise à zéro.
3. Couche, anneaux, toucher.
4. Page, route, retour, « Les voir ».
5. Script du banc.

La page suffit avec `NARROW_QUERY`, `WIDE_QUERY` et `PHONE_LANDSCAPE_QUERY` : panneau flottant en `clamp(260px, 22vw, 400px)`, carte en `100dvh` moins les barres (`--topbar-h`, `--tabbar-h`, `--inset-bottom`), panneau défilant si l'écran est bas. Pas besoin de `ui-page` (760 px). Essayable par l'adresse `/carte`.

**Étape 2**, après les 356 et 357 : tuile dans `src/pages/Home.tsx` et `Home.css`, juste après « Activités récentes », image `.webp`, « N sorties, M endroits » (sorties sans trace comprises : 318 = 300 + 18). Activer « Sport » dans la barre sur `/carte` seulement si `/recentes` le fait. Un seul commit pour le lot.

## 6. Vérification
- **Tests** : 1 Hz et 5 Hz donnent le même dessin à la tolérance près (règle 2) ; codage aller-retour ; document abîmé ou d'une autre version ; fiche renommée sans relecture ; GPX remplacé relu ; reprise après arrêt ; endroits identiques quel que soit l'ordre d'entrée ; familles et activités cachées ; bornes de période ; toucher à trois traces ; `parentPage` et `analysisPath` ; `appReset`.
- **Banc** : nouveau `outils/banc/carte-sorties.mjs`, à inscrire dans `scripts.mjs` et `SCRIPTS.md`. Modèle : `vignettes-relance.mjs --sessions` et `lib/tuiles.mjs`. 300 sorties courtes, 5 familles, 4 endroits, une à cheval, 3 muscu, à 390 × 844 et 1440 × 900, plus 1024 et 2560 px de large. Contrôler : compteur, nombres, bascule, période, toucher, flèches, ouvrir puis retour au même cadrage, suppression, relance sans aucun GPX relu, temps de redessin processeur ralenti six fois. Rejouer `remise-zero`, `accueil-recents`, `vignettes`, `satellite` et `zoom-carte` avec `--avant HEAD`.
- **À essayer par l'utilisateur** : un seul essai, au téléphone, fluidité et toucher sur ses vraies sorties.
- **Risques** : première lecture longue au téléphone ; anneaux qui se chevauchent (le plus gros au-dessus) ; onze endroits en pastilles au téléphone (deux rangées, les plus fréquentés, « Tout voir » toujours visible) ; fabrique de `previewStore.ts` à garder neutre pour les vignettes ; `L.Path` s'appuie sur des membres internes de Leaflet, comme `ColoredTrackPath`.

## 7. Questions
Aucune ne bloque ; trancher ainsi et le dire au compte rendu :
1. Taille d'un endroit : **5 km** (chiffres ci-dessus), une constante à changer.
2. « Les voir » : la liste d'« Activités récentes » réduite aux sorties sans trace, plutôt qu'un écran de plus. Les nuits de FC y comptent, comme « tests au repos ».
3. Fond plan ou satellite : retenu à part pour cette carte, sur l'appareil.

## Tranché par l'orchestrateur (26/12)

- Les trois questions du §7 : comme recommandé (5 km ; « Les voir » par `/recentes` réduite aux sorties sans trace ; fond retenu à part pour cette carte).
- Étape 1 codée dans une copie de travail pendant les 356 et 357 ; étape 2 après leur commit ; un seul commit pour le lot.
