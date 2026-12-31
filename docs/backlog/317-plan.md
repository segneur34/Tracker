# Plan du lot 317 : découper Planifier, le surf, puis l'analyse à pied et à vélo

**Contexte.**
- Trois pages sont encore des fonctions uniques. Tailles vérifiées ce jour : `src/pages/PlanningPage.tsx` 1 824 lignes, `SurfModule.tsx` 1 010, `LandModule.tsx` 1 502.
- `SailingModule.tsx` est passé de 1 430 à 754 lignes le 07/11 (HISTORIQUE, point 303) ; il en fait 805 aujourd'hui.
- Structure seule : aucun texte, chiffre, `id`, clé mémorisée, ordre ni geste ne change.

Je n'ai rien lancé d'autre que des lectures et les contrôles `clones` et `styles`. Les tailles visées sont des estimations.

## 1. Le patron réel de SailingModule

- **Où** : un composant par gros onglet dans `src/components/sailing/` (`ManeuversPanel`, `VmgPanel`, `WindPanel`, `SailingGraphsPanel`, `SailingSettingsPanel`). S'y ajoutent `SailingCharts.tsx` (les graphes, partagés par l'onglet et le plein écran) et `sailingChartParts.tsx` (constantes et lectures, aucun composant). Les lignes des graphes sont dans `src/hooks/useSailingChartRows.ts`.
- **L'état reste dans la page et passe par props**, sans contexte React. Un groupe de `useState` devient un objet typé (`ManeuversView`, l. 307 de SailingModule), pour que l'onglet refermé puis rouvert retrouve ses vues. Dans les panneaux : `useMemo` d'affichage seulement.
- **La page garde** les hooks de session, la carte et ses couches, « général », l'appel d'`AnalysisShell`, et les onglets déjà faits d'une pièce partagée (tops, cardio, notes, sauts, vols, pumping).
- Forme d'un onglet : `{open.x && <XPanel open onToggle … />}`. Le composant porte son `ResizablePanel`, son `id` et son ancre, sans `div` ajoutée.
- Garde-fou : `src/components/sailing/sailingPanelIds.test.ts` vérifie que chaque `id` figure une fois.

## 2. Découpage de chaque page

### A. Planifier → `src/components/planning/` (cible : environ 1 100 lignes après 1a, 850 après 1b)

| Fichier | Lignes d'origine | Props principales |
|---|---|---|
| `PlanBlock.tsx`, `PlanTraceHelp.tsx`, `WayPicker.tsx` | 327-389 | inchangées |
| `planMapParts.ts` (styles, caches `WeakMap`, icônes, `toWaypoint`, `latLngOf`) | 192-269 | aucun composant |
| `PlanMapLayers.tsx` | 1246-1294 | `editable, locked, family, satellite, route, looped, selected, candidate, gradePaths, legSurfacePaths, selectedSurface, shownSurfacePaths, zoomPath, profile, label, markerFill, legHandlers, markerHandlers` |
| `PlanMap.tsx` (`planning.carte`, `MapEvents`, outils, bandeaux du point et du lieu) | 271-287, 1358-1420 | `mapRef, initialView, onView, onTap, onTakeOver, focus, layers`, puis outils et bandeaux |
| `PlanSearch.tsx` et `src/hooks/usePlanSearch.ts` | 1333-1356 ; 517-521 et 869-895 | le hook porte `query, results, searching, searchError, search`. `candidate` reste dans la page |
| `PlanStatus.tsx` et `src/planning/loopReturnText.ts` (pur, avec test) | 1421-1438 ; 592-609 | état du calcul, `returnStatus`, `onOtherReturn`, `onRetry` |
| `PlanGeneralPanel.tsx` | 1522-1562, 398-403, 543-545 | totaux, temps, allure, `profileChart` (nœud), pente |
| `routeGraphCharts.tsx` (fonction pure rendant les `StackChart`), `PlanGraphStack.tsx`, `PlanGraphsPanel.tsx` | 739-786, 1566-1582 | `charts, folds, mode, zoom, rowsAt, stopsAt, axis, atLabel, onShowOnMap, gradientId, idSuffix` |
| `PlanSurfacePanel.tsx` | 1586-1611 | `surfaces, distanceUnit`, surbrillance, `onRecompute` |
| `PlanTracePanel.tsx`, `PlanMarksPanel.tsx`, `PlanRouteActions.tsx` | 1615-1677 ; 1444-1519 ; actions 1467-1483 et 1654-1676 | `planner, route, editMode, loopOn, looped, cannotErase, onErase, onLoadGpx` ; balises : `openMark, setOpenMark, onMove` |
| `PlanPointsPanel.tsx` | 1681-1726 | `route, distances, looped, loopOn, selected, onSelect, onReorder, onRemove` |
| `PlanSavePanel.tsx`, `PlanBeepsPanel.tsx` | 1729-1759 ; 1779-1806 | nom et états ; `beepsOpen` reste dans la page |
| `src/hooks/usePlanFile.ts` (**étape 1b**) | 495-515, 627-638, 647-681, 923-1067, 1069-1126, 1148-1168 | itinéraire ouvert, brouillon, enregistrer, ouvrir, effacer, charger |

- `PlanRouteActions` sert aux deux blocs. Les boutons y sont les mêmes ; seule la classe `plan-actions--course` change. « Boucler en ligne droite » disparaît déjà seul en balises, puisque `editMode` y vaut `'straight'`.
- **À ne pas découper** : « mes itinéraires » (17 lignes), le menu « … » et le téléchargement (1128-1146, 1199-1211). `downloadRouteGpx` et `shareRouteGpx` sont dans `components/`, interdits à `hooks/`. Restent aussi `useLeaveWarning`, `LeaveRouteDialog`, le centrage sur soi et `useExpandedAnalysisMap`.

### B. Surf → `src/components/surf/` (cible : environ 600 lignes)

| Fichier | Lignes d'origine | Props principales |
|---|---|---|
| `surfPanelParts.ts` | 110-112, 122, 126-154 | constantes, `panelId`, `rideText`, `thStyle`, `tdStyle` |
| `SurfPhaseBar.tsx` (seule partie sortie de « général ») | 659-685 | `summary, foil` |
| `WavesPanel.tsx` | 691-770, tri 394-400 | `waves, sort, onSort, gyroTurns, foil, threshold, waveThreshold, surfProfile, speedUnit, shown, onShow` |
| `PaddlePanel.tsx` (rame) | 772-840, 606-607 | `summary, returns, foil, surfProfile, speedUnit, shown, onShow` |
| `src/hooks/useSurfChartRows.ts` (type `ChartRow` compris) | 175-192, 429-468 | comme `useSailingChartRows` |
| `useSurfCharts.tsx`, `SurfCharts.tsx` (`SurfSpeedChart`, `SurfHeartChart`, `SurfCompanionCharts`), `SurfGraphsPanel.tsx` | 118-121, 161-173, 469-474, 495-579, 896-941 | un objet « kit » mémoïsé (axes, séries, bandes, seuils), lu par l'onglet et le plein écran |
| `SurfSettingsPanel.tsx` | 955-1003 | sur le modèle de `SailingSettingsPanel` |

- Restent dans la page : « général », vols, pumping, tops, cardio, notes, et l'état `waveSort`.
- **À partager** : l'aide de l'onglet pumping, recopiée entre voile (l. 757-766) et surf (l. 868-877) à « fixé sur la poitrine » près → `src/components/PumpingHelp.tsx` (`detection`, `chest`). Le texte `offNote` y est identique. Cela touche `SailingModule`, donc la voile entre au banc de cette étape.

### C. À pied, vélo, fractionné → `src/components/land/` (cible : environ 900 lignes)

| Fichier | Lignes d'origine | Props principales |
|---|---|---|
| `landModules.tsx`, déplacé de `src/pages/` (un seul importateur : LandModule) | entier | **obligatoire** pour passer ses types aux panneaux |
| `landGraphs.tsx` (fonction rendant les `StackChart`) | 805-829, 846-888, 937-996 | données, unités, `watchedCharts, markLines, gradeLegend` |
| `LandGraphStack.tsx`, `LandGraphsPanel.tsx`, `ElevationSource.tsx` | 1004-1014, 1195-1212 ; 207-221, 914-919 | pile, mode, replis |
| `LandProfile.tsx` (profil de « général ») | 1044-1056 | zoom, lignes, `gradientSuffix` |
| `src/hooks/useEnergyChart.ts`, `EnergyChart.tsx`, `EnergyPanel.tsx` | 456-485 ; 830-844, 1016-1034 ; 1254-1325 | `energy, chart, mode, setMode, folds, …` |
| `GradeZonesPanel.tsx`, `ZonesAltitude.tsx` | 1327-1410, 896-912 ; 882-888, 1036-1042 | `zones, ungradedS, folds, selected, onSelect` |
| `LandSurfacePanel.tsx`, `LandSettingsPanel.tsx` | 1229-1252 ; 1441-1495 | — |
| `LandCompanionCharts.tsx` | 1058-1088 | les pièces ci-dessus |
| `src/hooks/useLandIntervals.ts` | 521-598 | rend `series, views, detected, emptyText, setTarget, lapPath` |

- Restent dans la page : « général », les listes de chiffres (737-798), l'écriture de la puissance (759-766), `showLap` et `lapFocus`, les couches de carte. Restent aussi fractionné, test, tops, cardio, cadence, sauts et notes, déjà faits de pièces partagées.
- **À partager avec Planifier** : axe et séries d'altitude (Planifier 185 et 744-758 ; Land 855-881 et 947-956), axe et série de vitesse (740-743 et 187 ; 846-854 et 866) → `src/components/speedAltitudeGraph.ts`, créé à l'étape 1, repris à l'étape 3. L'orientation `'right'` de Land ne sert plus. Si les types de lignes s'y opposent, garder les deux et le dire.
- Ne pas fusionner les panneaux « surface » : leurs textes diffèrent, et `SurfaceBar` est déjà commune.

## 3. Étapes (un commit chacune, dans l'ordre)

**Consignes communes à donner à l'agent `lot`**
- Déplacer sans réécrire : JSX, textes et commentaires recopiés tels quels, aucune `div` en plus.
- Pas de contexte React, pas de nouveau `memo`. Tout `useState` et tout `useOpenSections` reste dans la page ou dans un hook qu'elle appelle.
- Un constat croisé se signale, il ne se corrige pas.
- Un fichier de composants n'exporte que des composants (`react/only-export-components`, bloquant) : constantes et fonctions vont à part.
- `git mv` est refusé à l'agent : créer le nouveau fichier, puis supprimer l'ancien.
- La vérification, même `--rapide`, contrôle `docs/INVENTAIRE.md`. L'orchestrateur doit donc l'ouvrir dans `.claude/lot-fichiers.json`, avec `outils/styles-en-ligne.json`, `outils/fonctions.index.txt` et `outils/clones.json`.

**Étape 0, filets (même commit que 1a, écrits avant le découpage)**
- `src/components/panelIds.test.ts`, sur le modèle de `sailingPanelIds.test.ts`, écrit et vert sur le code actuel :
  - `planning.` : `carte, trace-balises, profil, graphes, surface, trace, points, ranger, liste, parcours` ;
  - `surf.` : `carte, general, vagues, rame, vols, pumping, tops, graphiques, cardio, notes, reglages` ;
  - Land : `carte, general, test, test.vide, tops, graphiques, cardio, cadence, surface, energie, zones, zones.vide, notes, reglages`, avec les préfixes `running`, `cycling`, `intervals` ;
  - les clés de repli `planning`, `planning.graphes`, `surf.graphes`, `<module>.graphes`, `.zones`, `.energie`.
- Nouveau script de banc `outils/banc/structure-pages.mjs` (section 5), inscrit dans `scripts.mjs` et `SCRIPTS.md`.

**Étape 1a, Planifier : panneaux, carte, recherche, graphes.** Test de `loopReturnText` contre une copie gelée.

**Étape 1b, Planifier : `usePlanFile`.** Commit à part : c'est la seule partie qui touche au travail non enregistré et à l'écriture d'un itinéraire.

**Étape 2, surf**, avec `PumpingHelp`.

**Étape 3, à pied, vélo, fractionné.** Commencer par `landModules`, puis `useLandIntervals` et `useEnergyChart`, enfin les panneaux.

**Clôture de chaque étape**
1. `node outils/fonctions.mjs --generer`, puis `node outils/styles-en-ligne.mjs --figer`. Le total doit rester 270 (ou baisser) : on déplace, on n'ajoute pas.
2. `npm run verif`, puis le banc.
3. Relecture par l'agent `relecture` : obligatoire (codé par Opus), et doublement pour 1b.
4. Commit « Lot 317 … ».

Ensuite, la passe doc : INVENTAIRE (sections `components/planning/`, `surf/`, `land/`), ETAT l. 361 et 418 (constantes déplacées), un point d'HISTORIQUE, BACKLOG.

## 4. Risques précis

1. **État perdu à la fermeture d'un onglet.** À garder dans la page :
   - Planifier : `chartMode` (706), `beepsOpen` (619), `openMark` (1237), `name` (509), `query` (518) ;
   - surf : `waveSort` (249) ;
   - Land : `chartMode`, `energyMode` (316-317), `lapFocus` (650).
2. **`setState` pendant le rendu** : Planifier 502-506 (`awaited`), 560 (`clearColors`), 1059-1067 (`erased`), 1238 (`openMark`). Valable seulement dans le composant qui tient l'état : page ou hook, jamais un enfant.
3. **Effets de Planifier** :
   - l'ouverture par l'adresse (1160) doit rester avant le centrage sur soi (1172), qui lit `tookOver` et `requestedBase` ;
   - l'écriture du brouillon (647-655) garde exactement ses dépendances ;
   - `loadImported` (668) ne part qu'une fois ;
   - `latestWrites` (1149) lit le dernier rendu ;
   - les trois `eslint-disable` suivent leur effet.
4. **`adoptElevation` et `adoptedWhileSaving`** (657-666, 951-961) : même objet partagé par `save`, `showSaved` et `showLoaded`. Les séparer ferait passer un itinéraire enregistré pour modifié. La comparaison d'identité `route === erased.route` (1059) doit tenir.
5. **Couches de carte** :
   - l'ordre de montage donne l'ordre des traits (halo, pente, tronçons, surbrillance, repères) ;
   - `legHandlers` et `markerHandlers` (850-865) restent mémoïsés et passés en props, sinon les gestionnaires sont rebranchés à chaque rendu, glisser compris ;
   - `HALO_STYLE`, `READY_STYLE`, `gradeStyle` et les caches `WeakMap` (204-251) restent au niveau du fichier : `setStyle` se déclenche au changement de référence (règle 11).
6. **Mémoïsation du surf** : `MemoTrackChart` et `MemoHeartRateChart` (165-166) ne servent que si axes, séries, bandes et seuils restent stables (496-529 ; HISTORIQUE, points 272 et 273). D'où un hook appelé par la page, et non un calcul dans le panneau, qui le referait à chaque ouverture.
7. **`lastByRange`** : `chartDataAt` (Land 677, surf 444) et `rowsAt` sont partagés par l'onglet et le plein écran. Une seule instance, dans la page ou son hook.
8. **`ZoomView`** : ne pas remonter un `useZoomState` dans une page ou un panneau, tout serait redessiné à chaque image de pincement.
9. **`useId`** (Planifier 707, Land 724) : garder une source par page et les suffixes `-plein`, `-profil`, `-zones`, sinon deux dégradés prennent le même nom.
10. **Mise en page** : `usePanelPacking` lit les enfants directs de `.an-carte-panels` (`panelPacking.ts:75`), et la feuille de style vise `.plan-panel > .ui-tabs` et `.plan-block__head + *`. D'où l'interdiction d'une enveloppe.
11. **`architecture.test.ts`** : `components/` et `hooks/` ne peuvent pas importer `pages/`, même un type (`isForbidden` ne regarde pas `typeOnly`). `hooks/` ne peut pas importer `components/`. Aucune exception à ajouter.
12. **Cliquets** :
    - `inlineStyles.test.ts` refuse tout fichier neuf qui a un `style={{`, d'où `--figer` après avoir lu le total ;
    - `clones.json` autorise 246 lignes dans `src`, 228 aujourd'hui. De longues listes de props identiques entre panneaux comptent : ne jamais figer à la hausse, grouper les props communes dans un type ;
    - `fonctions.index.txt` doit être régénéré.
13. **Travail en parallèle** : les lots 317 et 381 toucheraient tous deux l'index, le relevé des styles et INVENTAIRE. Les enchaîner, ou régénérer après fusion.

## 5. Vérification

**Script neuf `structure-pages.mjs`** : aucun script actuel ne compare toute la structure. Il ouvre, tous onglets ouverts, à 1 400 px et à 390 px :
- Planifier en Course (GPX synthétique avec altitude, puis vide), puis en Voile (balises) ;
- le surf, puis le surf foil ;
- une course, un vélo et un fractionné, avec FC et cadence.

Il relève le `outerHTML` des panneaux et de la carte, identifiants de Recharts et de `useId` neutralisés (la fonction existe déjà : `montre-comparaison.mjs:174`), après survol fixe, chaque « ? » ouvert, chaque graphe replié puis rouvert, chaque onglet fermé puis rouvert. Le relevé doit être identique au caractère près.

Commandes (`-j 2` au plus ; un échec se rejoue seul avec `-j 1 --sans-cache`) :

```
étape 1 : node outils/banc/passe.mjs structure-pages planification-graphes planification-verrou rien-perdu itineraire-altitude soleil reglages-aide balises --avant HEAD -j 2
          node outils/banc/passe.mjs planning --gpx <dossier> --avant HEAD -j 1
          node outils/banc/passe.mjs boucle surface --avant HEAD -j 1          (réseau)
étape 2 : node outils/banc/passe.mjs structure-pages surf virages pumping graphes vides general onglets cardio materiel montre-comparaison sauts --avant HEAD -j 2
étape 3 : node outils/banc/passe.mjs structure-pages general onglets graphes vides cardio cadence charge depense altitude fractionne materiel montre-comparaison tassement onglet-visible test-vo2 fc-nuit --avant HEAD -j 2
          node outils/banc/passe.mjs pentes surface roulement --avant HEAD -j 1   (réseau)
fin     : node outils/banc/passe.mjs tailles --avant HEAD -j 1
```

- Lancer avant le commit ; sinon remplacer `HEAD` par le commit d'avant l'étape.
- `planning` demande quatre GPX (`sans-heure`, `route-rte`, `boucle`, `pas-un-gpx`), que je n'ai pas trouvés sur ce poste : à fabriquer dans le brouillon.
- Échecs déjà connus des deux côtés : `graphes` (« la pente revient »), le premier pas de `materiel`, `test-fcmax`.

**Ce que le banc ne voit pas** : la fluidité d'un pincement réel, le toucher sur la carte, le vrai retour d'Android. Pour la fluidité, un contrôle avant/après par `fluidite` avec `FLUIDITE_ZOOM=course-tel,surf-tel` suffit : c'est une mesure, pas une preuve.

**Essais** : aucun à demander à l'utilisateur. `docs/ESSAIS_REFERENCE.md` lie toutefois deux essais (l. 14 et 30) au départ de `PlanningPage.tsx`, que 1b touche. Claude les refait lui-même à la prochaine APK (garder, supprimer, rester, corbeille puis « Précédent »).

## 6. Questions pour l'utilisateur

Aucune. J'ai tranché deux choix techniques, à infirmer par l'orchestrateur s'il le souhaite :
- faire l'étape 1b : sans elle, Planifier reste vers 1 100 lignes et le but n'est pas atteint ;
- garder « général » dans chaque page, comme en voile.

## Vu en passant (hors du lot)

- `src/pages/PlanningPage.tsx:947-971` · pendant un enregistrement, « Nouvel itinéraire » (1756), l'ouverture d'un autre itinéraire (1769) et « Charger un GPX » restent actifs ; la fin de `save` rattache alors la page à l'itinéraire enregistré (`setCurrent`, `setName`) · conséquence : le tracé suivant peut s'enregistrer par-dessus l'ancien, et un nom tapé pendant l'écriture est remplacé. Fenêtre courte, le temps de l'écriture ; seul « Tout effacer » s'en protège (1057) · **perte de données possible**, confirmé à la lecture, non reproduit.
- `src/components/routeProfileChart.ts:64` · `useRouteProfileChart` abonne toute la page Planifier au zoom du profil de « général » (`useZoomState`), alors que les analyses l'isolent depuis le lot 127 · conséquence : la page et ses couches de carte sont redessinées à chaque image d'un pincement · confirmé à la lecture, gêne non mesurée.
