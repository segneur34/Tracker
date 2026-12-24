# 339 · Vitesse et vols en wing

But : quand le téléphone écrit une vitesse trop basse en plein vol, Tracker ne la croit plus, et la distance, les vols et la vitesse max redeviennent fidèles, anciennes sorties comprises. L'onglet « vols » dit en plus le temps perdu entre deux vols.

Opus/high, avec plan et relecture (calcul : obligatoire). Dépend de : 336 (essais de `positionSpeed.ts`, `speedFilter.ts` et `kinematics.ts`, écrits avant) ; 338 note la précision de la vitesse du GPS (L6-3), simple piste. Le lot 340 part des vitesses corrigées ici. Rapports : V1, V3, V5, V6, T4, T1, L6 ; contre-vérifications X1, X6 (`~/.claude/plans/relecture-2412/rapports/`).

## Constats couverts (lignes du commit 20f9120b)

| Constat | Où | Défaut | Voulu |
|---|---|---|---|
| V1-1, haute | `src/core/kinematics.ts:736` (vitesse écrite retenue telle quelle), `src/core/lostSpeed.ts:101` (seul un 0 pile est repris) | en voile, la vitesse écrite chute en plein vol alors que les positions avancent toujours | ces passages repris des positions, tout le reste inchangé |
| V1-2, basse | `src/core/sessionSpeed.ts:52` et `:248-262` (`sessionFilterThresholds`), appliqué par `src/core/speedFilter.ts:99` et `:155` | le plafond « 3 fois l'allure » efface le seul vol d'une sortie peu volée | plafond jamais sous 2 fois le seuil d'action |
| V6-3, basse | `src/recording/liveStats.ts:392` (`kinematicsOptions`) | en voile, le direct n'accorde pas ses filtres à l'allure : max fausse jusqu'à la fin | max du direct égale à celle de l'analyse |
| V3-2, basse | `src/sailing/sailingStats.ts:102` (`sailingFlights`), `src/core/sessionStats.ts:299` (`activeRuns`), `src/core/sportProfiles.ts:1005` (`minStateDurationS: 0`) | un creux d'un point coupe un vol, dans une manœuvre que la même page dit réussie | deux vols recousus si le creux dure moins de 2 s |
| T4-2, idée | `src/components/FlightPumpingPanel.tsx:282` (tuiles), `src/pages/SailingModule.tsx:702` | les trous entre les vols ne sont dits nulle part | deux tuiles et un bouton « voir » |
| T1-9 (F6), essai | `src/core/speedFilter.ts:353` (`meanFilterByTime`) | borne de la fenêtre jamais testée | un essai |

## Décisions prises

- Anciennes sorties : leurs chiffres peuvent changer (réponse 1 du 24/12, DECISIONS §1). `SUMMARY_CALC_VERSION` (`src/library/record.ts:218`, 31 au moment de cette fiche) augmenté une seule fois pour le lot, avec son paragraphe.
- **Voile seulement, pas le surf.** La piste de V1 disait « en voile et en surf » ; V5-3 et X6 la corrigent : au surf, les positions du 20/12 sont douteuses et feraient naître de fausses vagues. X6 l'emporte.
- La règle du lot 319 reste (DECISIONS §1) : un **0 pile** n'est repris que par passages de 3 à 30 s ; au-delà il reste à 0.
- « Moins de 2 s sous le seuil » est la règle des manœuvres (`MANEUVER_LOST_FLIGHT_S`), pas « un trou de 2 s au plus entre deux vols ». Temps de vol de « général » et ratio inchangés (DECISIONS §1).
- Valeurs dans `SPORT_PROFILES`, jamais en dur (règle 3) ; fenêtres en secondes (règle 2) ; plusieurs points jamais supposés dans une fenêtre (règle 10).

## Étapes, chacune livrable seule

0. **Relevé avant** : sur la copie des vraies sorties (`~/.claude/plans/relecture-2412/donnees/`), distance, temps en action, vols, plus long vol, max et verdict de chaque manœuvre des 19 sorties de voile et des six de surf. Dans le brouillon, jamais dans le dépôt.
1. **V1-2.** Plancher du plafond : 2 fois le seuil d'action **du profil** (`defaultActiveThreshold`, converti par `thresholdUnit`), et non celui de la session : la cinématique ne doit pas se refaire quand on bouge le seuil. Toujours borné par `maxPlausibleSpeedMs` : la règle 4 tient. `KinematicsProfile` gagne ce champ. Rien pour un calcul sans seuil (`withoutActiveThreshold`, bateau). L'accélération plausible ne change pas : c'est elle qui tue les pics.
2. **V1-1.**
   - Détection, celle de la mesure : sur 10 s centrées, le déplacement net dépasse de 20 % l'intégrale de la vitesse retenue ; net de plus de 2 m/s ; aucun pas plus rapide que 2 fois ce net + 2 m/s (garde des sauts) ; ni pause (`segmentStart`), ni trou de plus de `maxGapS`, ni point de `detourSpikes` dans la fenêtre.
   - Vitesse de remplacement : corde centrée courte (4 s, comme `positionSpeed.ts`), pas la moyenne sur 10 s du prototype : elle effacerait les creux d'une chute. Ne jamais abaisser une vitesse.
   - Place : dans `runKinematics`, après `recoverLostSpeeds`, avant l'écrêtage. Les 0 que le lot 319 laisse à 0 ne sont ni repris ni comptés dans l'intégrale d'un passage.
   - Le direct reprend son calcul (`resumeKinematics`) : résultat égal au calcul entier à chaque point, distance qui ne recule jamais ; un passage dont la suite n'est pas connue attend, comme une suite de `lostSpeed`.
   - Essayer aussi le retard (V3) : la vitesse écrite suit les positions avec 1 à 2 s de retard en médiane. Le mesurer après correction ; ne décaler la vitesse que si le relevé des manœuvres y gagne nettement, sinon le noter comme limite.
   - La précision de la vitesse gardée par le lot 338 : la regarder si des sorties l'ont déjà, sans attendre ni en faire une condition.
3. **V6-3**, après V1-2 seulement, sinon le direct hérite de son défaut. Conseil : écarter en direct une vitesse **reprise des positions** qui dépasse l'accélération plausible de l'allure mesurée (`liveReferenceSpeedMs`, `src/recording/liveStats.ts:175`), sans refaire toute la cinématique à chaque changement d'allure.
4. **V3-2**, dans la liste des vols de voile seulement (`sailingFlights`) : mesure par `longestUnderMs` (`src/sailing/maneuvers.ts:1118`), au seuil d'activité de la session (pas seuil − 1), sur la plus basse de la vitesse non filtrée et de la vitesse lissée. Jamais à travers une pause ou un trou. Le masque (`activeRuns`, `minStateDurationS`) ne bouge pas.
5. **T4-2.** Voile sur foil, par `extraFlightTiles` : « Reprise typique » (médiane des trous entre deux vols listés, qu'une longue pause ne fausse pas) et « Entre les vols » (leur somme). Rien sous deux vols. Une pause de l'enregistrement n'est pas un trou. Bouton des trois plus longs trous sur la carte, par `src/components/pumpingHighlight.ts` et `useMapHighlight`. Calcul pur dans `src/sailing/`.
6. **V5-3, à regarder sans corriger.** Passer la règle de l'étape 2 sur les trois vagues du 20/12 dans un script jetable, et noter le résultat. Rien n'est branché au surf.
7. **Relevé après**, et tri des manœuvres dont le verdict change : V3 en trouvait 32 sur 466 en lisant la vitesse des positions (21 « réussies » qui seraient ratées, 11 l'inverse), jamais triées une par une. Le tableau sert de départ au lot 340.

## Preuves chiffrées

- Manque sur 14 sorties de wing : 1,99 % (tuiles de 10 s, écart de plus de 20 %) ou 1,43 % (20 s, 15 %) ; contrôle inverse 0,18 et 0,08 %. Dire « 1,4 à 2 % » (X1), pas « 2 % ». Bateau 0,0 %, vélo 0,3 %.
- Montre pour témoin, wing du 27/11, 170 s choisies par la montre seule : montre 944 m, positions du téléphone 942, vitesse retenue 696. Une seule sortie a ce témoin.
- 23/11, 13:24:06 UTC : vitesse écrite de 7,9 à 3,7 m/s d'un coup, pendant environ 90 s, positions toujours à 8.
- Prototype (moyenne de 10 s ; un ordre de grandeur, pas une cible exacte) :

| Wing | Distance (km) | En action (s) | Suites de 10 s et plus | Plus longue (s) |
|---|---|---|---|---|
| 08/10 15 h 24 | 4,74 → 5,06 | 527 → 586 | 11 → 12 | 91 → 96 |
| 10/10 14 h 53 | 6,65 → 6,94 | 679 → 717 | 8 → 6 | 143 → 200 |
| 26/10 13 h 28 | 9,76 → 9,96 | 1358 → 1393 | 9 → 7 | 339 → 380 |
| 20/11 15 h 48 | 19,68 → 20,15 | 2720 → 2773 | 14 → 14 | 695 → 700 |
| 23/11 14 h 07 | 13,45 → 14,17 | 1814 → 1890 | 17 → 19 | 429 → 433 |

- V1-2, wing du 13/11 à 14 h 53 : allure 1,42 m/s ; max 15,0 → 20,6 km/h, 0 → 16 s en action. Seule sortie sur 19 où une vitesse confirmée est coupée.
- V6-3, wing du 08/10 à 15 h 24 : max du direct 41,9 km/h, analyse 36,1 ; distance 4 764 contre 4 736 m.
- V3-2, règle des manœuvres, avant V1-1 : 18/10, 8 → 7 vols, plus long 110 → 171 s ; 20/11, 14 → 13 ; 23/11, 17 → 16 ; 27/11, 14 → 12, 870 → 926 s.
- T4-2, sur les positions et des vols de 8 s et plus (l'application liste à partir de 10 s : écart attendu) : 18/10, 6 reprises, médiane 5 min 24, 28 min sur 50 ; 21/10, 18, 42 s, 21 sur 77 ; 23/11, 14, 42 s, 20 sur 67 ; 27/11, 7, 55 s, 5 sur 108.
- V5-3, vagues du 20/12 (application, droite) : 63 et 69 m (non prouvé), 75 et 86 m (probable), 26 et 44 m (**réfuté**, 26 est juste).

## Tests à écrire

- V1-1 (`lostSpeed.test.ts` ou fichier neuf, `kinematics`) : 8 m/s aux positions, vitesse écrite à 3,7 pendant 60 s, à 1 et 5 Hz, reprise ; la même avec un saut de position, inchangée ; vraie chute à 2 m/s, creux gardé ; 0 pile pendant 60 s, reste à 0 ; un point toutes les 8 s, inchangé ; pause au milieu ; calcul repris point par point égal au calcul entier, sans recul ; surf, vélo, à pied et bateau, sortie identique.
- V1-2 : 50 min à 1 m/s et un vol de 14 s à 6 m/s, gardé ; une pointe d'un point à 15 m/s dans la même trace, écartée ; allure ordinaire, plafond inchangé.
- V6-3 : 0 écrit et saut de position, max du direct égale à celle de l'analyse.
- V3-2 : 60 s de vol, 1,5 s à 4 nd, 60 s de vol, à 1 et 5 Hz : un vol ; avec 3 s : deux ; pause entre les deux : deux ; temps de vol de `buildSailingSessionStats` identique.
- T4-2 : trois vols et deux trous connus ; un seul vol, pas de tuile ; pause entre deux vols.
- F6 : valeurs 0, 0, 10 à 0, 1 et 2 s, fenêtre de 4 s : le dernier point vaut 10/3 (la borne compte).
- Sondes existantes (copie figée, `src/test/sondes-relecture/`), des mesures à relancer et non des essais à copier : `V1-vols`, `V1-plafond-trou`, `V6-direct`, `V6-filtres`. Scripts : `outils/V1/sousestime.mjs`, `outils/X1/v1b.mjs`, `outils/X1/plafond.mjs`, `outils/V3/vols3.py`, `outils/V3/reussite.py`, `outils/T4/reprises.py`.

## Vérifications

- `summaryFrozen.test.ts`, `sailingAnalysisFrozen.test.ts` : identiques sur les traces sans défaut ; toute valeur gelée changée se justifie une par une.
- Avant et après sur les vraies sorties, par date et sport : wing corrigées, bateau, vélo, à pied et surf identiques. À rendre à l'utilisateur en quelques lignes.
- Le 20/12 garde ses 3 vagues aux seuils 10 et 10, le 15/12 aucune.
- Banc : `general`, `bench`, `brouillon-voile`, `allure-session`, `onglets`, `graphes`, `surf`, `pumping`, `partage`, `statistiques` ; hors registre, `manoeuvres-diagnostic.mjs`, `direct-calcul.mjs` (coût du direct sur 3 h, avant et après). La trace de `make-gpx.mjs` n'a pas le défaut : textes identiques, tuiles neuves à part.

## Essai au téléphone

Aucun dédié. La prochaine sortie de wing suffit : max et distance d'Enregistrer comparées à l'analyse.

## À ne pas faire

Passer toute la voile aux positions (hors de ces passages la vitesse écrite est bonne) ; étendre la reprise au surf ou corriger une vague par les positions ; reprendre un 0 de plus de 30 s ; relire l'allure de la session sur les vitesses corrigées ; toucher à `minStateDurationS`, au masque ou au ratio de vol ; retoucher la détection des manœuvres ou le vent (lot 340) ; citer un lieu ou copier une vraie trace dans le dépôt.
