# 319 · Vitesse perdue sur l'eau, puis 320 · Vagues du SUP foil (20/12/2026)

Étude du 20/12 sur la première vraie sortie de SUP foil (activité « Sup foil », `a-sup-foil`, foil coché), sans code. Quatre recherches en lecture seule (données, enregistreur et cinématique, détection des vagues, web). À faire avec les lots de la relecture de décembre (307), décision de l'utilisateur du 20/12.

## Sortie de référence

- `D:\memoire Tracker\Tracker exe\sessions\2026-12-20_13-36-17_surf.gpx` (+ `.imu`, `.json`), hors dépôt, jamais copiée dedans. 6 879 points à 1 Hz, 12:36 → 14:44 UTC (13:36 → 15:44 locale), téléphone en ceinture sur la poitrine, chutes très fréquentes (réponses de l'utilisateur du 20/12).
- Ce que l'application en tire (calcVersion 28) : 2,1 km, 33 s de mouvement, 1 vague de 54 m, 33 s de vol ; seuils de la session : vol 10, vague 16 km/h (activité : 8).
- **Vérité de terrain, confirmée par l'utilisateur le 20/12 : 3 vagues vraiment prises, toutes en fin de sortie, 0 à 2 vols.**

| Heure locale | Durée | Vitesse max | Ce que dit la capture |
|---|---|---|---|
| 15:16:29 | 16 s | 16,6 km/h (GPS) | pumping avant, puis environ 6 s lisses : vol court probable |
| 15:18:46 | 18 s | 18,8 km/h (GPS) | glisse sur la planche (secousses), puis environ 4 s lisses à 18 km/h |
| 15:36:29 | 22 s | 12,2 km/h (GPS 9,8 à 11,4) | le vol le plus net : pumping, puis environ 17 s très lisses, autour de 11 km/h |

- Pièges de la même trace, qu'un lot ne doit pas compter : 4 ou 5 « vagues » vues par les seules positions (13:40, 13:50, 14:06, 14:08 UTC, de 18 à 26 km/h) : bruit des positions là où le GPS n'a plus de vitesse ; une glisse rugueuse à 14:23 UTC (une vitesse GPS à 18,5 km/h, rien d'autre) ; marche au début et à la fin, et un trajet lisse à 9 à 12 km/h vers 14:42 UTC (sur la route, après la sortie).
- Scripts d'analyse de l'étude (temporaires, peuvent avoir disparu) : `C:\Users\segne\AppData\Local\Temp\claude\s\148828984995\scratchpad\donnees\` (lecture du `.imu` dans `imulib.py`, d'après `src/core/imuFile.ts`).

## 319 · Vitesse perdue sur l'eau (chiffre faux, toutes les sorties sur l'eau)

Constat :
- 5 333 points sur 6 879 (77,5 %) portent `<gpxtpx:speed>0` alors que les positions avancent (3,5 km/h en médiane ; 8 % seulement sous 2 km/h). La part monte au fil de la sortie : 57 %, 70 %, 87 %, 92 %. Quand la vitesse existe, elle colle aux positions (écart médian 0).
- Ce 0 vient d'Android, `hasSpeed()` vrai : l'enregistreur écrit `NaN` → rien quand la vitesse manque (`RecordingService.java` `toFix`, `FixLog.java`, `platform/location.ts` `finiteOr`), et `gpxWriter.ts` écrit 0 tel quel. Le cap n'est écrit que si la vitesse est positive : son absence n'est donc pas un indice indépendant. À l'arrêt vrai, le GPS donne de petites valeurs (0,04, 0,17 m/s) et non 0 pile.
- Les autres sorties sur l'eau du dossier ont 20 à 47 % de zéros (wingfoil du 09/11 : 32 %, dont 47 % pendant que les positions avancent ; wingfoil du 08/10 : 20 %, 64 %) ; à pied 0,5 à 3 %. **Les distances et temps actifs de la voile sont donc touchés aussi.** Trois sessions à 40–60 % de zéros sans mouvement des positions (12-07, 11-06, 12-06) : vraie immobilité, à ne pas « réparer ».
- Cause dans l'analyse : `runKinematics` (`core/kinematics.ts`) prend la vitesse du fichier pour toute la trace dès qu'un point en a une (`useDeviceSpeed`) et ne retombe sur les positions que si le champ manque ; un 0 vaut arrêt. `detectDeviceSpeedUnit` ignore les zéros, donc la trace passe pour fiable. `forceDerivedSpeed` existe et n'est branché nulle part. Règle 6 : distance = intégrale de cette vitesse, d'où 2,1 km.
- Trous : 41 trous de plus de 1,5 s (852 s, 11 % de la durée, médiane 18 s, max 93 s), sans téléportation à la traversée ; 3 sauts isolés de position (54 à 81 km/h apparents).

Contenu proposé :
1. Un 0 pile du fichier, quand les positions avancent (lissées sur quelques secondes), devient « vitesse inconnue » : la vitesse retenue reprend celle des positions à cet endroit. Seuil en rapport ou venu du profil (règles 3 et 4), jamais en dur ; le vrai arrêt (positions qui ne bougent pas) reste à 0.
2. Garde-fous contre le bruit des positions sans Doppler : sauts isolés écartés (même filtre que `detourSpikes`, qui aujourd'hui ne touche jamais un point qui a sa vitesse), et pour le surf une glisse vue par les seules positions qui demande une trajectoire droite (déplacement net / chemin) et une durée minimale. Critère de réussite : 3 vagues sur la sortie de référence, pas 8.
3. Pour les prochaines sorties : l'enregistreur garde dans son journal `hasSpeed` et `getSpeedAccuracyMetersPerSecond()` (déjà la précision des positions) ; le GPX reste tel que décidé (pas de précision écrite, `gpxWriter.ts` en tête), sauf avis contraire.
4. `SUMMARY_CALC_VERSION` augmenté ; tests synthétiques (trace à zéros pendant un déplacement, à 1 Hz et 5 Hz ; vraie immobilité inchangée ; course et vélo sans zéros inchangés) ; banc : analyses à pied et à vélo identiques, voile et surf changés là seulement où il y a des zéros.

Risques : toucher au filtre central, comme le 310 (même `detourSpikes`) : à faire après lui ou avec lui. Une dérive de position à l'arrêt comptée en mouvement si le seuil est trop bas.

Gtracker : même enregistreur et même cinématique ; à refaire là-bas à la main (règle des deux versions), brief posé dans `D:\gong tracker\atelier\vitesse-perdue-2012\`.

## 320 · Vagues du SUP foil (après 319)

Décision de l'utilisateur du 20/12 (à porter dans DECISIONS §4 à la passe doc du lot) : **en foil, toute vague prise compte comme une vague, même sans décoller** (glisse sur la planche puis chute) ; les vols restent comptés à part dans l'onglet « vols ». Aujourd'hui une vague n'existe en foil que comme passage au-dessus du seuil de vague à l'intérieur d'un vol (`surfing/surfAnalysis.ts`, `analyzeSurf`), donc une vague sans vol n'est jamais comptée.

Contenu proposé :
1. Détection d'une vague en foil indépendante du vol : la prise de vague (accélération au-delà de la rame, vers la plage selon le sens des vagues quand il est sûr) ; le vol reste au seuil de vol, la vague peut contenir un vol, un morceau de vol, ou aucun.
2. Seuils de l'activité « Sup foil » : un pré-réglage `a-sup-foil` dans `ACTIVITY_PRESETS` (`settings/activityPresets.ts`, il n'y en a pas : il prend aujourd'hui ceux du surf, vol 10, vague 18). Sur la sortie de référence, le vol le plus net tient autour de 11 km/h et la vague à 12,2 km/h de pointe : un seuil de vague à 16 (réglé par l'utilisateur) ou 18 (défaut) ne la voit pas ; piste : vague vers 11–12 km/h, vol vers 9–10, à régler sur la sortie après le 319. `PRESET_RESETS` si des réglages existants sont couverts.
3. Indices de la capture (facultatifs, la vague doit tenir sans) : pumping juste avant la prise (oscillation 0,5 à 4 Hz), phase lisse en vol (peu de secousses au-dessus de 4 Hz). La rame se lit mal à la poitrine (pic net dans 31 % des fenêtres seulement, environ 0,75 Hz).
4. Critère de réussite : 3 vagues aux heures du tableau, 0 à 2 vols, aucune vague dans la marche ni le trajet de la fin.

Référence web (Breakfinder, appli Garmin de surf, chiffres déclarés par son auteur) : vague à partir de 3 m/s (11 km/h), glisse vers la plage exigée, rame reconnue par sa fréquence (0,5 à 2 Hz) ; aucune mesure fiable trouvée sur les vitesses du SUP foil.

### Ce que le 319 laisse au 320 (21/12)

- Sortie du 20/12 après le 319, seuils vol 10 et vague 16 : 2 vols (14:16:29, 16 s ; 14:18:45, 19 s, heure UTC) et 1 vague (14:18:52, 54 m). Aux seuils 9 et 11 : 4 vols et 2 vagues, dont un vol en trop à 13:05:10 (10,6 km/h) ; celui de 14:36:42 revient (9 s, 11,8 km/h de pointe) ; la 3e vague manque encore.
- `TrackPoint.speedSource` vaut `'derived'` sur un point repris des positions, `'doppler'` ailleurs ; un point sans champ vitesse dans une trace à vitesse d'appareil reste dit `'doppler'` (non corrigé).
- Le garde-fou (`measuredShare`, `surf.minMeasuredShare` 0,15) est dans `keptRuns` (`surfing/surfAnalysis.ts`), pour les vols et les vagues : une vague détectée hors d'un vol doit y passer aussi.
- `SUMMARY_CALC_VERSION` reste à 29 : ajouter le motif dans son commentaire.
- Script du banc direct-long joué le 21/12, après le 320 : passé en entier ; à 2 h 55 de trace, 6,5 à 8,1 ms par position sans tâche longue, et 39 à 47 ms processeur ralenti six fois.
- Le journal du téléphone est effacé dès que la session est rangée : `hasSpeed` et la précision de vitesse ne se lisent que par câble pendant l'enregistrement ; les garder après coup serait un autre petit lot.

À refaire dans Gtracker (relevé du 21/12) : `kinematics`, `lostSpeed`, `sportProfiles`, `sessionSpeed`, `prepareTrack`, `sessionStats`, `liveStats`, `surfAnalysis`, `FixLog`, `RecordingService`, `nativeLog`.
