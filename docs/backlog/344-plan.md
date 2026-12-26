# Plan du lot 344 : coucher du soleil, temps calé, phrase de record

Chemins relatifs à `C:\Users\segne\tracker\` (copie `.claude\worktrees\lot-344`, même commit `318aef3a`). Lignes relevées aujourd'hui.

**Contexte.** Trois ajouts indépendants, sans saisie. **Tous les champs existent déjà dans `SessionSummary` : aucun ne manque, `SUMMARY_CALC_VERSION` reste à 36, `library/record.ts`, `summary.ts` et `stats.ts` ne bougent pas.** Aucune question majeure.

**Règles de `CLAUDE.md` en jeu.** 1 : unités SI, affichage par `core/units.ts`. 3 : seuils en constantes nommées passées en paramètre. 12 : aucun accès direct à la position. 13 : sens des dépendances. Aussi : variables de `tokens.css`, et « deux points » plutôt que tuiles neuves.

## Étape 1 · T4-8, coucher du soleil
- **Créer `src/core/sunset.ts`** (+ test), formule de `outils/T4/soleil.py`.
  - `sunsetMs(lat, lon, dayMs): number | null`. Jour = jour local de l'appareil ; `null` si |cos de l'angle horaire| > 1 (nuit ou jour polaire).
  - `sunsetSoon(nowMs, sunsetMs, windowS = 3 h)` : vrai si `0 < coucher − maintenant ≤ 3 h`.
- **Créer `src/components/SunsetLine.tsx`** : « Coucher du soleil : 17:12 », `formatTimeOfDay(ms).slice(0, 5)`. Minuterie d'une minute à lui : `useNow` ne se relit qu'à minuit ou au retour à l'écran. Composant à part, pour ne pas redessiner la page.
- **`src/pages/RecordingPage.tsx`**, deux endroits :
  - au repos, dans `rec-options`, juste sous la rangée « Source » (après la l. 1509). Pas entre le titre et « Démarrer » avec un espace vide : rien n'est rendu hors fenêtre ;
  - en cours, dans le bloc `etat`, sous `rec-status` (l. 1255). Jamais au-dessus des boutons (leçon du lot 359).
  - Rien pour muscu, FC repos et FC de nuit (`heartOnly`, `restingChosen`, `liveHeartOnly`).
- **Position, sans rien demander ni allumer le GPS** : en cours, `getLivePosition()` lu à la minute. Au repos, premier point de la trace suivie (`useFollowedTrace`), sinon départ de la dernière session (`summary.start`, par `useLibrarySelector`, qui rend un objet déjà rangé). Jamais `currentPosition()`.
- **`src/pages/PlanningPage.tsx`** : un `<p className="plan-note">` sous `plan-stats` (après la l. 1537), depuis `durationS` (l. 685) et `route.waypoints[0]`. Texte : « Départ maintenant : retour vers 17:20, coucher du soleil à 17:12 ». Montré si on part avant le coucher et si l'arrivée tombe après « coucher − 3 h ». Rien sans `durationS` (voile, surf).

## Étape 2 · T4-7, « D'après mes sorties »
- **`src/planning/duration.ts:24-42`** : niveau `'sorties'` dans `PaceLevel`, `PACE_LEVELS`, `PACE_LEVEL_LABEL` ; `PresetPaceLevel = Exclude<PaceLevel, 'perso' | 'sorties'>`. `DEFAULT_PACE_LEVEL` inchangé.
- **Créer `src/library/learnedPace.ts`** (+ test) : `learnedPace(summaries, rules) → { speedMs: number | null, count }`.
  - Retenues : `distanceM ≥ 2000`, `elevationGainM !== null`, `movingDistanceM` et `movingTimeS > 0`.
  - Les 10 dernières par `startMs` ; `(movingDistanceM + KM_EFFORT_CLIMB_FACTOR × elevationGainM) / movingTimeS` ; `median` (`core/basics.ts`).
  - Moins de 5, ou hors de `isValidFlatSpeed('course', …)` : `null`.
- **Créer `src/hooks/useLearnedPace.ts`** : sessions de la bibliothèque dont `sessionActivity(...)` rend cette activité, résultat gardé par identité de `sessions` (une `RouteRow` par itinéraire l'appelle). Rien hors `planningFamily === 'course'`.
- **`src/settings/activitySettings.ts`** :
  - `resolveActivityPace(stored, activity, learnedMs: number | null = null)` (l. 650). `'sorties'` + vitesse : `{ level: 'sorties', flatSpeedMs: learnedMs }`. Sans vitesse, ou à vélo : repli sur `defaultPaceOf(activity)`, donc Moyen, et 5 km/h pour la Marche.
  - `durationSettingsOf` (l. 662) reçoit et transmet le même paramètre ; `climbWkg` (l. 671) à resserrer pour le type.
  - `StoredSettings.paceLevels` (l. 231) garde sa forme, avec une valeur de plus. Ni `PRESETS_VERSION`, ni `PRESET_RESETS`, ni `settingsFile.ts` ne bougent. Une ancienne version lit la valeur inconnue comme « Moyen », sans erreur.
- **Appelants** : `effectivePace` et `effectiveDurationSettings` (`src/settings/storedSettings.ts:394-399`, paramètre en plus), puis `PlanningPage.tsx:433-434`, `RouteRow.tsx:61`, `RouteImageShare.tsx:40`. Tous les trois, sinon la liste et la page donneraient deux temps.
- **`src/pages/SettingsPage.tsx`** :
  - `PaceSettings` (l. 1193-1230) : option « D'après mes sorties · 9,8 km/h, … », absente à vélo. Grisée sous 5 : « D'après mes sorties · 3 sorties sur 5 ». Déjà choisie puis insuffisante : reste choisie, avec une note qui dit le niveau utilisé en attendant.
  - Résumé de carte (l. 464) : pas « niveau d'après mes sorties », mais « temps d'après mes sorties ».
- **`PlanningPage.tsx:1525`** : « Temps estimé d'après vos dernières sorties, 9,8 km/h sur le plat ».

## Étape 3 · T4-6, phrase de record
| Chiffre | Champ du résumé | Texte |
|---|---|---|
| Meilleur km | `best1kmS` (à la racine) | « Meilleur km : 5:29 » (`formatMinSec`) |
| 5 km | `bests.d5kmS` (réel, pas `d5kmFlatS`) | « 5 km en 34:34 » |
| Distance | `distanceM` | « 12,4 km » (`formatDistance`) |
| D+ | `elevationGainM > 0` | « 412 m de dénivelé » |
| Temps en vol | `movingTimeS` | « 1 h 27 en vol » (`formatDuration`) |
| Distance en vol | `movingDistanceM` | « 18,2 km en vol » |
| Virements | `maneuverResults.tackSuccess / (tackSuccess + tackFail)`, ≥ 5 | « 17 virements réussis sur 18 » |

- **Créer `src/library/sessionHighlight.ts`** (+ test) : `sessionHighlight(current, earlier, rules)`, sur `{ startMs, summary }`. Ne garder que `startMs` plus petit ; au moins 4 sorties avant, dont 3 qui portent le chiffre.
  - Rang = 1 + nombre de sorties **au moins aussi bonnes**, comparées à la précision affichée : un ex æquo n'est jamais « record ».
  - Ordre : record, puis rang 2 et 3, puis ancienneté ≥ 28 jours ; à égalité, l'ordre du tableau.
  - Fins : « , votre record », « , votre 2e meilleur », « , le meilleur depuis N semaines ».
- **Créer `src/components/SessionHighlightLine.tsx`** (`file`, activité, foil), seul abonné à la liste des sessions, pour que l'analyse ne suive pas le balayage. Ne montre rien si `isSummaryStale(record)`.
- **Place exacte** : une ligne entre `PanelHeading` « Général » et `GeneralStats`, `src/pages/LandModule.tsx:1139-1140` et `src/pages/SailingModule.tsx:637-638`. Hors de `overviewStats` et `generalStats` : ni tuile, ni image de partage.
- **Où elle existe** : famille `course` seulement (ni fractionné, ni test, ni vélo) ; en voile, foil **et** `hasActiveThreshold(profile)`, donc pas le bateau. `sessionFoil` pour les sorties d'avant : une sortie sans foil n'y est pas comparée.
- En voile, passer `loadedFromMemory ? sessionFile : null` ; à terre, `shownFile`.

## Cas limites
- Seuil ou vent en brouillon : la phrase suit la fiche rangée, donc après « Enregistrer la session ».
- Altitude IGN arrivée après l'ouverture : résumé refait, la phrase suit d'elle-même.
- Balayage après un changement de calcul : vitesse calée et phrase peuvent bouger jusqu'à sa fin.

## Tests
- Ceux du brief, tous. En plus :
  - soleil : heures publiées à relever, source citée. Contrôle de la formule déjà fait : Montpellier 22/12/2026 à 16:11 UTC, Tromsø `null` en juin et en décembre ;
  - niveau `'sorties'` : à vélo et sans vitesse, repli ; Marche, 5 km/h ; `SETTING_FIELDS` l'accepte ; relu après rechargement ;
  - phrase : égalité à l'affichage (329,2 s et 329,4 s) ; 4 virements, rien ; session de foil comparée aux seules sessions de foil.

## Banc
- **Piège** : la ligne du soleil dépend de l'heure réelle. Entre 14 h et 17 h 15 environ en ce moment, `planning`, `tailles`, `gps-perdu` et `carte-direct` montreraient un écart voulu. Jouer l'avant/après hors de cette plage.
- **Script neuf `outils/banc/soleil.mjs`**, à verdict : `horlogeScript(1, ancre, { variable: true })` (`lib/horloge.mjs`) et `Emulation.setTimezoneOverride`. 3 h 01 avant : rien ; 2 h 59 : la ligne ; après le coucher : rien ; phrase de Planifier. À inscrire dans `scripts.mjs` et `SCRIPTS.md`.
- `general` : lui ajouter cinq courses fabriquées et vérifier la phrase, puis son absence dans `partage`. `bench` neutre. `reglages`, `reglages-aide`, `prereglages` : option grisée puis choisie. `planification-graphes` : temps calé.

## Ordre et fin
T4-8, T4-7, T4-6, un seul commit. Puis `node outils/fonctions.mjs --generer`, `npm run verif`, relecture (calculs, Opus), banc. Documents : `DECISIONS.md` §2, §6, §7, `INVENTAIRE.md` (fichiers neufs), `BACKLOG.md`. Aucun essai au téléphone.

## Fichiers communs avec les listes de sorties
- **Intacts** : `SessionLibrary`, `SessionRow`, `Home`, `ProfilePage`, `previewStore`, `library/stats.ts`, `useVisibleStatSessions`, `useSessionLibrary` (lu seulement).
- **Seul voisin touché** : `src/components/RouteRow.tsx`, deux lignes de calcul (l. 61), ni mise en page ni vignette. À surveiller avec le **272b**, qui inclut les itinéraires : fusionner 344 avant.

## Questions mineures, avec ma proposition
1. **Position au repos** : le brief dit « déjà connue ». Je propose le départ de la dernière session à défaut de trace suivie ; sans cela la ligne ne paraîtrait qu'une fois parti. En voyage, l'heure peut être fausse de plusieurs minutes, davantage si l'on est loin.
2. **Planifier** : ne montrer la phrase que si l'arrivée approche du coucher ; à 9 h du matin elle n'apprend rien.
3. **« Retour » ou « arrivée »** : « retour » en boucle (`isLooped`), sinon « arrivée ».
4. **Virements** : le record porte sur le taux, comme dans l'essai, pas sur le nombre. Écrire « 17 virements réussis sur 18 (94 %), votre record » pour que ce soit clair.
5. **« 87 min en vol »** du brief devient « 1 h 27 en vol », selon la règle des formats du 30/10.

## Tranché par l'orchestrateur (26/12)

Les cinq propositions mineures sont retenues : au repos, départ de la dernière session à défaut de trace suivie ; phrase de Planifier seulement si l'arrivée approche du coucher ; « retour » en boucle, « arrivée » sinon ; virements jugés au taux, écrits « 17 virements réussis sur 18 (94 %), votre record » ; durées au format de l'application (« 1 h 27 en vol »).
