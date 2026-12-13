# 293 · Planifier : les graphes de l'analyse

Modèle | Réflexion : Opus | high

## Demande

Notée le 06/12 : « il faut que dans la planification d'itinéraires tous les graphes, notamment de dénivelé, aient l'option de s'afficher comme dans les analyses, sans dupliquer le code ». Choix du 06/12 : tout le bloc de graphes de l'analyse (zoom sur une plage, lecture au survol, repli, séparés ou superposés, dégradé de pente), pas seulement les graphes sur la carte en plein écran. Résultat attendu : un itinéraire se lit comme une sortie faite. Lancé le 13/12.

## Plan (agent Plan, 13/12)

Contexte : Planifier n'a que `ElevationProfileMini` dans « général » (lignes tous les 10 m, `routeProfileRows`, `useRouteProfileChart`, survol par `HoveredTrackMarker points={profile}`). Le bloc de graphes de l'analyse est écrit en ligne dans `LandModule.tsx` (vers l. 850-1018 : `graphCharts`, `graphFold`, `separateChart`, `overlayAxes`, `overlaySeries`, `graphStack` ; sélecteur Séparés/Superposés vers l. 1202). Règle 13 : `PlanningPage` a déjà son seul fil (`pages/PlanningPage → land/grade`) ; la pièce partagée n'importe rien de `land/`, `running/`, `cycling/`.

Graphes, tous sur la distance (`distanceX`) :
- Altitude, aire colorée par la pente, comme l'analyse ; lecture au survol « 412 m, pente 6 % ».
- « Vitesse prévue » (allure à pied) quand le temps estimé existe : nouvelle fonction pure `estimatedSpeedProfile` dans `src/planning/duration.ts` (déjà dans `LAND_FILES`), du même modèle que `estimateDurationFromProfile` (`cyclingRideSpeedMs` à vélo, km-effort à pied), ramenée pour que la somme des temps égale le temps estimé ; au survol, temps écoulé estimé (« 12,3 km · ≈ 1 h 05 »). Sans elle, une seule courbe : ni repli ni Séparés/Superposés (règle de l'analyse).
- Rien en voile ni en surf ; ni FC ni cadence.

Pièce partagée : `src/components/TrackChartStack.tsx`, générique sur une ligne `{ index, dist }`, contenu de `graphStack` tel quel (`ZoomView`, `ChartFold` en superposé, `HoverReadout`, « Tout voir », hauteurs 170 et 320 px, axes masqués à plus d'une courbe, `idSuffix`). Reçoit un descripteur par graphe (clé, nom, couleur, `TrackYAxis`, séries séparée et superposée, valeur au point, `render`, `below`) et pour le bloc : `zoom`, `rowsAt(view)`, `stopsAt(view)`, mode, `folds`, `x`, `syncId`, `onShowOnMap?`, `marks?`, `atLabel(i)`, axe des valeurs. Calcul des axes et séries du superposé dans `src/components/chartStack.ts`, pur et testé ; `ChartModeSwitch` exporté à côté. `LandModule` passe vitesse, altitude, FC, cadence et le reste ; plein écran (`companionCharts`) et zones de pente prennent le même descripteur d'altitude ; `TrackChartRow` reste dans `land/chartRows.ts`.

Étapes :
1. Extraction neutre : `TrackChartStack.tsx`, `chartStack.ts`, `chartStack.test.ts` ; `LandModule.tsx` rebranché sans changement visible. Banc `node outils/banc/passe.mjs graphes pentes zoom-carte general survol tailles --avant <commit>` identique (échec connu de `graphes.mjs`, « la pente revient », `SCRIPTS.md`, identique avant et après).
2. Planifier : `src/planning/routeChartRows.ts` et test (lignes d'une plage, au plus `CHART_MAX_POINTS`, extrêmes gardés par `sampledIndicesKeeping`, `index` = rang dans le profil, altitude `null` en ligne droite, km ou milles) ; `estimatedSpeedProfile` et tests (somme = temps estimé à pied et à vélo, plat = vitesse du plat, descente plafonnée à vélo, pas de 5 m ou 10 m même résultat, `null` sans réglages) ; hook `useRouteCharts` dans `components/routeProfileChart.ts` (`useChartZoomSource`, `lastByRange`, `profileGradeStops`) ; `useRouteProfileChart` gardé pour le profil compact et `FollowedElevation` ; `PlanningPage.tsx` : onglet, replis `useOpenSections('planning.graphes', …)`, mode ; pente sur la carte (`gradeMapPaths`) rattachée aussi à l'onglet des graphes, altitude dépliée ; aide « ? » `PanelTitle helpKey="plan:graphiques"` ; `architecture.test.ts` sans ajout.
3. Banc neuf `outils/banc/planification-graphes.mjs` (profil neuf, sans réseau, IGN et BRouter bloqués) : trace avec altitude importée en itinéraire, onglet ouvert, deux graphes, repli, Superposés, survol, zoom et « Tout voir », repère et pente sur la carte, pas de débordement à 390×844 et 834×375 ; inscrit dans `SCRIPTS.md` ; `planning.mjs` et `boucle.mjs` relancés.

Règles : 2, 3 (réglages de `effectiveDurationSettings`), 11, 13, « Graphe relié à la carte », `MISE_EN_PAGE.md`. Pas de maquette : onglet et pièce existants, captures du banc à 390×844 et 834×375.

## Complément du plan : « Afficher » et « +carte » (Q4, voulus dans ce lot)

`AnalysisMap` ne convient pas à Planifier (toucher la carte l'agrandit, la rotation l'ouvre d'office ; ici un toucher pose un point). On ne reprend que la vue plein écran, sortie en pièce partagée, sans import de la terre (`SEAM` inchangé) :
- `src/components/MapExpandedOverlay.tsx` (nouveau) : sorti d'`AnalysisMap.tsx` (fond, ×, carte agrandie `MapContainer`, `MapAutoResize`, couches, légende, outils, graphes dessous dans `MapOverlayContext.Provider`, `pushBackLayer` du retour d'Android) ; `MapFocusControl` exporté à côté ; règles `an-map-overlay*` d'`analysisMobile.css` déplacées dans `MapExpandedOverlay.css` ; `AnalysisMap` s'en sert à l'identique (neutre).
- `src/components/ZoomPathLayer.tsx` (nouveau, sorti d'`AnalysisBaseLayers.tsx`) : le tronçon violet, repris par l'analyse et Planifier. `useZoomOnMap`, `useMapHighlight`, `TrackChartStack` repris tels quels.
- `PlanningPage.tsx` : `useMapHighlight<'profil' | 'graphes'>(open)` ; `useZoomOnMap` avec `points: profile`, axe `profileDist`, zoom du profil compact (passé en `useChartZoomSource` : adapter `useRouteProfileChart`) et celui du bloc, `narrow`, `mapExpanded`, `mapAnchorId` (`anchorId` sur `ResizablePanel id="planning.carte"`) ; `<ZoomPathLayer>` et `<MapFocusControl>` sur la carte ; `onShowOnMap` sur la pile et sur le profil compact ; un seul jeu de calques `planLayers(editable)` rendu dans la carte et dans la vue plein écran ; sous la carte agrandie, la même pile (`idSuffix` « -plein ») ou le profil compact selon le panneau, fermeture par `closeCompanion`. Ouverture comme dans l'analyse : « +carte » au téléphone ; « Afficher » sur ordinateur cadre la carte sans plein écran ; toucher la carte reste « poser un point ».
- Retour d'Android : la vue pose sa couche à l'ouverture (pile) ; l'ouvrir ferme d'abord le point sélectionné et la recherche ; le retour la referme, retire le violet, garde le zoom ; un brouillon non enregistré n'est pas touché.
- Une seule surbrillance : montrer le tronçon efface le revêtement choisi et « Voir sur la carte » du revêtement ou de la pente ; choisir un revêtement retire le tronçon.
- Banc : `zoom-carte.mjs` (avec `graphes`, `general`, `pentes`, `surf`, `virages`, `tailles`, en `--avant`) prouve l'extraction neutre ; `planification-graphes.mjs` reçoit en plus « Afficher » (ordinateur : violet et recadrage, second clic l'éteint), « +carte » à 390×844 (carte et graphes, un toucher sur la carte agrandie ne pose aucun point, `trackerBack` ferme, garde le zoom, retire le violet), 834×375 (graphes à droite) ; `planning.mjs` et `boucle.mjs` relancés.
- Trois étapes dans un même lot : (1) extraction neutre (pile de graphes, `MapExpandedOverlay`, `ZoomPathLayer`), prouvée au banc avant/après, à garder séparée pour une base `--avant` propre ; (2) onglet « graphiques » ; (3) « Afficher », « +carte » et plein écran.

## Réponses

De l'utilisateur, le 13/12 : courbe « vitesse prévue » ajoutée ; onglet « graphiques » juste après « général », fermé au départ ; « Afficher » et « +carte » dans ce lot.
Tranchées par l'orchestrateur (réponses par défaut du plan, comme dans l'analyse) : petit profil de « général » gardé avec son zoom, et lui aussi « +carte » et « Afficher » ; pas de bande de revêtement ; carte en lecture seule dans le plein écran (on modifie le tracé carte fermée) ; pas de bouton plein écran sur la carte hors des graphes ; dans le plein écran, seulement le × (ni « Ma position », ni « Précédent », ni verrou).
