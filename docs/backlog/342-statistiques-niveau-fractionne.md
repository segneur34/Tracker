# 342 · Statistiques, niveau, fractionné et retouches

But : les moyennes par semaine, la note de niveau, le résumé d'une série de fractionné, la vitesse max et les meilleurs temps à pied disent des chiffres justes. Sept petits défauts d'écran et de vitesse sont corrigés au passage.

Partie A : Opus/high, avec plan et relecture (calculs). Partie B : Sonnet/high, relecture due aussi (L7-5, V5-4 et V2-2 changent un calcul ou une fiche). Dépend de : 337 (dénivelé, `kilometerSplits.ts`), 339 (vitesse en wing, vols du pumping) et 341 (origine de la FC). Rapports, dans `~/.claude/plans/relecture-2412/rapports/` : L7, V4, V5, V1, L5, V2, T1, T2 ; les contre-vérifications X3, X5, X6, X7 priment. Lignes relevées le 24/12 sur `20f9120b`.

## Constats couverts

| Constat | Où | Défaut | Voulu |
|---|---|---|---|
| T1-8 | `surfing/surfAnalysis.ts:360` et `:388`, `running/cadence.ts:79` | trois règles sans essai (la quatrième, `library/vo2Summary.ts:180`, est sans effet : voir « Tests ») | un essai par règle |
| L7-1 | `library/stats.ts:708` (`perWeek`), `pages/StatisticsPage.tsx:750` et `:790` | total divisé par les semaines du calendrier touchées, même à peine entamées | divisé par les jours écoulés / 7 |
| L7-2 | `pages/StatisticsPage.tsx:572-575` | « jamais ouvertes » pour des sorties sans vent connu | la phrase du graphique (`:730`) |
| V4-2 | `library/vo2Summary.ts` (`aerobicEstimate`), `library/statsLevel.ts:210` et `:214`, `running/vdot.ts`, `core/aerobicCost.ts` | coût de Daniels, une autre échelle que le test et les tables | coût de l'ACSM dans les deux voies |
| V4-3 | `library/statsLevel.ts:282` (`formeForAge`), `library/sportLevel.ts:614` (`levelFromInputs`) | un trajet à vélo tranquille entre dans la moyenne de la forme | la meilleure des deux VO2 max, course ou vélo, puis la moyenne avec le cœur |
| V5-1 | `running/intervalStats.ts:184` et `:211` | une répétition abandonnée compte comme une entière | écartée de la synthèse sous 80 % de la durée prévue |
| L5-1 | `running/intervalSeries.ts:120` (`barSpread`), `components/IntervalAnalysis.tsx:94`, `components/IntervalSeriesCharts.tsx:102-170` | elle écrase les barres de toutes les séries | échelle tirée des entières, sa barre coupée au bord |
| V5-2 | `core/sportProfiles.ts:532`, `running/intervalDetection.ts` | sans compteur, 20/20 puis 30/25 donnent une seule série | deux séries |
| V1-3 | `core/positionSpeed.ts:139`, réglage `core/sportProfiles.ts:1041` | une dérive du GPS de 15 s fait la vitesse max | une seconde garde, sur 10 s |
| V1-4 | `core/topSegments.ts:188` | un silence de plus de 10 s efface les meilleurs 5 et 10 km | écarté seulement si les trous pèsent plus de 5 % de la fenêtre |
| T1-9 | `running/intervalStats.ts:242` et `:135`, `running/kilometerSplits.ts:145` | profil moyen, bornes des moitiés et D− du reliquat sans essai | trois essais |
| L5-2 | `pages/PlanningPage.tsx:621` (`dirty`), `:948` (`showSaved`) | un itinéraire sans activité connue s'ouvre « modifié » | non modifié tant qu'on n'y touche pas |
| L5-3 | `components/SessionNameEditor.tsx`, `hooks/leaveGuard.ts` | nom en cours de saisie perdu au retour d'Android | une question avant de partir |
| L5-4 | `hooks/useLibraryNavigation.ts:101-104` | « précédent » rouvre l'ancien module après un changement de famille | l'ancienne analyse n'est plus dans l'historique |
| L7-5 | `pages/SettingsPage.tsx:856`, `core/activities.ts:342` (`sessionActivity`) | mauvais nom annoncé à la suppression d'une activité, rangement hors de la liste | le vrai rangement, dans une activité de la liste |
| V2-2 | `hooks/useSessionSurfaces.ts` (`search`, `isCurrent`) | une réponse vide d'OpenStreetMap est rangée pour toujours | rien n'est rangé, « Réessayer » s'affiche |
| V5-4 | `core/pumping.ts:545`, `:561` et `:597` | la cadence baisse à chaque coup manqué | tirée de l'intervalle médian entre deux coups |
| T2-1 | `hooks/useSessionPumping.ts:74-78` | pumping refait à vols identiques, page figée | refait seulement si un vol change |

Chemins sous `src/`.

## Partie A, dans l'ordre

1. **T1-8, tests seuls, avant tout.** Chaque essai doit échouer si l'on casse la règle à la main, puis repasser.
2. **L7-1 et L7-2.** `regularity` rend en plus le nombre de semaines écoulées : jours du calendrier, du plus tardif du début de la période et du jour de la plus vieille session, à aujourd'hui compris (ou à la fin de la période), 7 au moins, divisés par 7. Compter par le calendrier, jamais en millisecondes (changement d'heure). « Sessions par semaine » et « Charge par semaine » s'en servent ; `weeks`, les barres, « Semaines actives » et les séries restent en semaines du calendrier. Corriger l'infobulle de la tuile (« En moyenne sur les semaines de la période »).
3. **V4-2.** Ajouter dans `core/aerobicCost.ts` le coût de l'ACSM (0,2 × v + 3,5, v en m/min) et l'inverse du coût de Daniels. Voie FC : à la lecture, dans `aerobicEstimate`, retrouver la vitesse du coût rangé puis lui donner le coût de l'ACSM ; écarter une tranche sous 2 m/s (`minRunSpeedMs`, déjà dans `VO2_RULES`). Les fiches gardent leur format, rien n'est recalculé pour cette étape. Voie A : même part tenue de Daniels, coût de l'ACSM. `vdotFromRace` reste le VDOT des tables (essais d'`ageGrade.test.ts`) : passer le coût en paramètre. Texte d'aide de `components/StatsLevelPanel.tsx:98` et commentaires à jour.
4. **V4-3.** Comparer les VO2 max (`scale.value`), pas les rangs. Le choix se fait dans la note, pour que les pistes (`levelPistes`) et « au maximum » suivent la même règle. Fenêtre « Forme pour l'âge » (`components/SportLevelDetail.tsx`) : la source non retenue reste montrée, avec « pas comptée, la meilleure des deux compte », et la phrase « La moyenne de tes N mesures » ne compte que les retenues.
5. **V5-1 et L5-1 ensemble.**
   - Part minimale (0,8) dans `IntervalProfile`. `analyzeIntervals` reçoit la durée prévue du bloc (`workout.workS`), ou `null` pour une série détectée ; `LandModule.tsx:551` la passe seulement si `detected` est faux. Chaque répétition porte une marque « écourtée ».
   - Toute la synthèse (moyenne, meilleure, plus lente, régularité, tendance, mise en vitesse, fin d'effort, profil moyen) se fait sur les entières ; `count` garde toutes les commencées, pour « n / prévues ». « Visée tenue » (`targetTally`) suit la même règle. Le tableau et les colonnes à toucher gardent toutes les répétitions.
   - Une série sans aucune répétition entière garde ses chiffres d'aujourd'hui, sinon sa carte montre « — ».
   - Dessin, grande et petite barre : `y` ne borne rien aujourd'hui, borner la barre d'une écourtée ; le pointillé de la tendance va de la première à la dernière répétition gardée. Une phrase dans l'aide de l'onglet.
6. **V5-2.** `blockWorkFactor` 1,4 et `upperContrast` 1,6 (réglage commun à pied et à vélo).
7. **V1-3.** Seconde garde dans `isJump` : déplacement net sur 10 s centrés sur le point, d'au moins 3 m/s, et plus de 1,7 fois la plus haute vitesse écrite de 2 s avant à 11 s après ces 10 s. Valeurs dans `positionSpeed` du profil. Les points touchés gardent la vitesse écrite, comme pour un saut. `positionSpeedReachS` s'allonge d'autant, sinon le direct repris (`resumeKinematics`) ne vaut plus le calcul entier.
8. **V1-4.** La part de trous admise (0,05) est une valeur du profil, passée à `computeTopSegments` et `computeAllTopSegments` par tous leurs appelants : `LandModule` (2), `SurfModule`, `library/summary.ts` (2), `library/vo2Summary.ts`, `core/watchCompare.ts`, `sailing/sailingStats.ts`, `recording/liveLegs.ts`. `scanBestWindow`, qui sert la vitesse max et le direct, ne change pas : un trou de plus de 10 s pèse toujours plus de 5 % d'une fenêtre de moins de 200 s.
9. `SUMMARY_CALC_VERSION` (31 le 24/12) augmenté **une seule fois**, pour 7 et 8 ensemble. T1-9 s'écrit avec l'étape 5 et, pour `kilometerSplits.ts`, à la fin.

## Partie B, retouches

1. **L5-2** : comparer à l'activité posée à l'ouverture, retenue par la page, pas à celle de la fiche ; la reposer à « Enregistrer ». Sortir `dirty` en fonction pure dans `src/planning/` pour l'essayer. Choisir ensuite une autre activité rend bien l'itinéraire modifié.
2. **L5-3** : avertir tant que le texte tapé diffère du nom. Piège : le garde ne tient qu'un avertissement ; celui du nom remplacerait celui du brouillon de la session (`useSessionDraft.ts:116`), et le lever laisserait partir le brouillon sans question. Les deux doivent coexister (une pile dans `createLeaveDesk`, ou un seul message). Le hook se pose avant les retours anticipés du composant.
3. **L5-4** : après l'accord, écrire la fiche et naviguer par `leaveWithoutAsking`, qui retire d'abord la garde, comme `TrainingSessionEditPage.tsx:53`.
4. **L7-5** : `sessionActivity`, quand l'activité de départ n'est pas dans la liste, prend la première du même calcul avant l'activité de base. La question nomme `sessionActivity(activités restantes, id, base)` et ajoute « N itinéraires n'auront plus d'activité » s'il y en a.
5. **V2-2** : au-delà de 500 m de trace (valeur dans `WAY_MATCH_DEFAULTS`, à confirmer au plan), aucune voie du tout est un échec. `search` lève l'erreur et `isCurrent` refuse une fiche au `tags` vide **sous la même condition, écrite une seule fois** : sinon l'effet « rangé dès qu'elle la connaît » de `sessionAsset.ts` risque de réécrire la fiche en boucle. Message : aucune voie trouvée, « Réessayer ».
6. **V5-4** : chaque série porte sa cadence, 60 ÷ intervalle médian ; vol et session en font la moyenne pondérée par la durée des séries. Nombre de coups, séries et mètres par coup inchangés.
7. **T2-1** : dépendre de la suite `n|startMs|endMs` au lieu de l'identité de `flights`. Garder `track`, `cumulative`, `jumps`, `recording` et `detection` dans les dépendances, et laisser `podium` sur les vrais vols (il lit `durationS`). Forme à suivre : `useKeptForTrack` (`hooks/useTrackAnalysis.ts:84`).

## Décisions prises

- VO2 max : formule de l'ACSM et meilleure des deux, course ou vélo : oui de l'utilisateur (réponse 5 du 24/12, DECISIONS §9). Voie A et onglet « niveau » de Statistiques compris : choix par défaut accepté ; DECISIONS §10 dit encore « Daniels et Gilbert », à mettre à jour.
- Économie de course du Pratiquant : non utilisée pour la VO2 max (X3).
- 80 % et non 90 % (V5) : même effet sur les six séances, plus indulgent pour un « Passer » donné tôt ; avec compteur seulement (X5).
- Échelle commune des barres et mot de la tendance (2 %, trois répétitions au moins) inchangés (DECISIONS §5).
- Les chiffres d'anciennes sorties peuvent changer (réponse 1).

## Preuves chiffrées

- L7-1 : le 24/12, 26 sorties en 30 jours, 5,2 affiché pour 6,1 ; les mêmes vues un lundi, 4,3. −14 % tous les jours, −29 % le lundi ; 7 % sur 6 mois et « Tout ».
- V4-2 : voie FC (médiane des 3 meilleures) 37,1 avec Daniels, 46,5 avec l'ACSM ; le plancher de 2 m/s n'y change rien (46,5, 12 sorties lues, recalculé le 24/12). Test : 46,3 le 02/12 et le 06/12. Voie A sur ces deux efforts : 39,6 et 38,0 aujourd'hui, 46,8 et 44,5 avec l'ACSM (calculé pour cette fiche, formules de l'application). Rien ne se voit avant début avril 2027 : le test du 06/12 prime.
- V4-3 : forme 54 (course 60, vélo 5, cœur 98), 79 sans le vélo ; note 79 au lieu d'environ 84.
- V5-1, course du 24/10 : 17 répétitions, −52 %, « a faibli », ± 34,9 % ; les 11 entières, +36 %, « a accéléré », ± 14,9 %. Avec compteur, 10 répétitions sur 195 sous 97 % de leur durée, toutes à 56 % ou moins. Le 06/12, série 2 (compteur laissé en marche à l'arrêt) reste fausse, voulu.
- L5-1, demi-échelle : 10/10, 104 → 30 % ; 24/10, 64 → 31 ; 29/10, 91 → 17 ; 08/11, 06/12 et 22/12 inchangées.
- V5-2, sans compteur : 22/12, 20 × 10/10 + 34 × 20/20 devient 20 × 10/10 + 20 × 20/20 + 14 × 30/25 (compteur : 13 × 30/25) ; 10/10, 20 × 10/10 + 20 × 20/20 + 11 × 30/25 ; 29/10 inchangé. Prix : fausses séries 3 × 15/25 le 10/10 et 2 × 50/5 le 06/12. Le 08/11 bouge aussi, ce que V5 ne dit pas : 4 × 65/30 + 2 × 35/15 + 3 × 15/20 devient 3 × 60/30 + 3 × 15/20 (compteur : 7 × 60/30).
- V1-3, course du 19/12 à 18 h 20 : max 22,3 km/h, la suivante de l'activité 15,6. Au-delà de 1,7 fois : 21 s ce jour-là, 2 s au plus ailleurs.
- V5-4 : 47 séries sur 152 ont un intervalle double ; wing du 27/11, 96,9 au lieu de 101,6 par minute.
- T2-1 : 219 à 305 ms par passe sur l'ordinateur ; le temps au téléphone n'est pas mesuré.

## Tests à écrire

Aucun n'existe déjà dans la suite. Sondes à reprendre comme modèles, dans `C:\Users\segne\tracker-relecture-2412\src\test\sondes-relecture\` (elles lisent de vraies sorties : ne pas les copier telles quelles) : `V1-plafond-trou` (sa fabrique `run` est synthétique), `X5-ecourtees`, `X5-revetement`, `V5-coups`, `V4-niveau-energie`, `L7-periodes`. Aucun essai de T1-8 ni de T1-9 n'est dans `outils/T1/preuves*.test.ts` : à écrire.

- T1-8 : arrêt de surf plus court que `minWaitS`, pas d'« attente » ; départ de vague précédé d'un arrêt court, `takeoffS` commence après lui ; capture de cadence avec un long trou, `null` dans le trou. Pas d'essai pour la VO2 max à travers un trou (VO5) : `maxGapS` et `maxStepS` valent tous deux 10 s sur le même pas, donc la règle retirée ne change rien, comme H2 et H16 (relevé en écrivant cette fiche).
- T1-9 : profil moyen absent là où moins de la moitié des répétitions couvrent le pas ; point au milieu exact compté dans la première moitié seulement ; reliquat du dernier kilomètre descendant, somme des D− égale au total.
- L7-1 : mêmes sorties, 30 jours, vues un lundi et un jeudi, même moyenne ; 26 sorties, 6,1 ; activité commencée hier, 7 jours ; passage à l'heure d'hiver. Les attendus de `stats.test.ts:189`, `:200` et `:209` (6/10, 2/26, 2/8) changent ; ceux de `weeks` et des barres, non.
- V4-2 : 6 min à 13,2 km/h, test et voie A à 2 points près (46,2 et 44,4) ; inverse du coût de Daniels, aller-retour exact ; tranche à 1,8 m/s écartée. V4-3 : ajouter une sortie à vélo lente ne baisse jamais la note ; une bonne la monte.
- V5-1 et L5-1 : au compteur, dix entières qui accélèrent puis trois de moins de 1 s, « a accéléré » et échelle inchangée ; sans compteur, mêmes durées, rien d'écarté ; série dont la seule répétition est à 21 %, chiffres d'aujourd'hui ; visée tenue sur les entières ; répétition allongée par une pause (1,41 fois), gardée.
- V5-2 : 20/20 enchaîné sur 30/25, deux séries. V1-3 : dérive de 12 s à 6 m/s pour 2,6 écrits, max ramenée ; vrai sprint avec la vitesse écrite en retard, intact ; reprise du direct égale au calcul entier ; 1 et 5 Hz.
- V1-4 : 10,5 km à 3 m/s, sans trou, avec un trou de 9 s, un de 12 s, trois de 12 s : 5 et 10 km présents partout ; meilleur 10 s après un trou, toujours écarté ; trous à plus de 5 %, écarté.
- Partie B : fiche à `activityId: null`, pas modifiée ; nom et brouillon en attente ensemble, chacun garde sa question ; `createHistoryGuard`, départ en remplacement, une seule entrée restante ; « Gravel » supprimé avec « Route » sous l'identifiant `a-route`, rangement sous « Route », et la phrase ; réponse `{ elements: [] }`, erreur, rien de rangé, aucune écriture répétée ; 20 coups à 0,6 s dont un effacé, 100 par minute ; deux tableaux de vols égaux, un seul calcul.

## Vérifications

- `node outils/verif.mjs --rapide` à chaque étape ; relecture ; corrections ; `npm run verif` ; puis banc, avant et après, par `node outils/banc/passe.mjs <noms>`.
- Partie A : `statistiques`, `barre`, `cardio`, `niveau`, `profil`, `fractionne`, `marche`. Partie B : `planning`, `rename`, `reglages`, `cacher`, `confirmation`, `surface` et `roulement` (réseau), `recherche-sans-reponse`, `pumping`, `surf`. Écarts attendus : les chiffres ci-dessus seulement ; relire dans `SCRIPTS.md` les écarts connus de `fractionne` et `planning`.
- V1-3 : rejouer, en lecture, les sorties à pied de `relecture-2412/donnees/` avant et après ; aucune autre sortie ne doit bouger nettement. Script proche : `outils/banc/distance-diagnostic.mjs`.

## Essai au téléphone

Aucun d'office. Si L5-3 modifie `hooks/leaveGuard.ts`, `docs/ESSAIS_REFERENCE.md` demande de refaire « Planifier : garder, supprimer, rester ; corbeille puis « Précédent » » : y joindre « renommer une session, retour d'Android, la question paraît ».

## Ce qu'il ne faut pas faire

- Pas de correction des vagues de surf par les positions (V5-3) ; ne pas toucher au seuil de coup du pumping (`strokeMinG`).
- Ne pas appliquer les 80 % à une série détectée : de vraies répétitions tomberaient.
- Ne pas écrire le nom en sortant du champ : toucher « Annuler » le validerait.
- Ne pas changer les semaines du calendrier des barres et des séries, ni le format des cases de FC dans les fiches.
- Ne pas mettre le pumping dans le calcul d'arrière-plan : c'est T2-2, en attente d'une mesure au téléphone.

## Fait (26/12)

- Parties A et B codées et relues ; reste l'essai 285. Résumés en version 36.
- Vus en route, non corrigés : les échelles de « Courbes » et du « Cœur au repos » comptent encore les répétitions écourtées ; renommer puis enregistrer un itinéraire sans activité lui donne celle que la page affiche ; une longue sortie vraiment hors de toute voie dit toujours « Réessayer » pour son revêtement.
