# 327 : distance du téléphone et distance de la montre

Course du 22/12, 16 h 23 : 5,86 km par le téléphone, 6,37 km par la montre, tous deux calculés par Tracker. Sur la période commune, les cordes entre positions donnent pourtant presque la même longueur aux deux traces : 6 206 et 6 277 m au pas de 1 s, 6 019 et 6 024 m à 10 s, 5 833 et 5 819 m à 30 s. L'écart vient donc de la vitesse retenue et de son intégrale (règle 6 de CLAUDE.md), pas des positions.

Déjà fait : lot 184 (`docs/backlog/184-distance-mesure.md`, HISTORIQUE), cause non isolée, et `outils/banc/distance-diagnostic.mjs`.

Questions de l'étude :
1. D'où vient chaque mètre d'écart : vitesse mesurée (Doppler) ou tirée des positions, lissage, écrêtage, démarrages, arrêts, trous, pauses ?
2. Quelle valeur est la plus proche du vrai ? Que dit la distance propre de la montre (fichier FIT) ?
3. L'écart est-il constant sur toutes les sorties enregistrées deux fois ?
4. Correction proposée, à pied et à vélo, sans toucher à la voile ni au surf, avec ses effets chiffrés sur les vraies sorties.

# Étude du 22/12/2026 (rien de codé dans `src/`)

Scripts jetables hors dépôt. Dix paires à pied (06/11, 28/11, 02/12 deux, 06/12 deux, 13/12 deux, 22/12 deux), une paire en wing comme témoin ; **aucune sortie à vélo**. Tout est mesuré sur la période commune, pauses des deux appareils ôtées.

## Cause

L'écart est déjà dans la vitesse écrite par les deux appareils ; la chaîne de Tracker n'y ajoute rien.

- **Téléphone : vitesse GPS trop basse**, de 3 à 18 % sous la distance propre de la montre selon la sortie. **Montre : vitesse (`enhanced_speed`) trop haute**, de 1 à 7 % (30 % sur une séance pleine d'arrêts, où elle annonce 0,8 m/s à l'arrêt). Les deux erreurs s'ajoutent.
- **Écrêtage et lissage : 0 m d'effet** sur l'intégrale à pied (écrêtage 0 m partout, lissage de −1 à +9 m, et il ne sert pas à la distance). Pauses et trous : hors comparaison.
- **Positions d'accord** entre les deux appareils : de −1,4 à +0,4 % (téléphone contre montre) à la corde de 5 s.
- Sortie du 22/12, 16 h 23 (6,37 contre 5,86 km, soit 0,51 km) : environ 300 m de vitesse basse au téléphone, 145 m de vitesse haute à la montre, 60 m hors de la période commune.
- Au téléphone, le manque se fait surtout à allure stable, pas aux démarrages. Vitesses à 0 pile alors qu'on avance : 69 m le 28/11, moins de 20 m ailleurs.
- **Constat à part, pour la fiche 329** : la vitesse écrite est en retard sur les positions du même appareil, de 3 à 6 s au téléphone et de 5 à 8 s à la montre (meilleure corrélation, au pas de 1 s) ; les positions des deux appareils concordent à 1 s près. Le retard ne change presque pas la distance.

**Nature de cette vitesse** (suite de l'étude, détail en fiche 329) : à pied, la vitesse écrite par le téléphone n'est pas une mesure instantanée. Elle se reproduit à 88 à 96 % (R²) par une **moyenne des 10 à 12 dernières secondes** de la vitesse des positions, d'où un retard de 4,5 à 6 s et des pointes rabotées. À vélo le retard n'est que de 0,5 à 1,5 s et l'écart aux positions de 1 % environ, en wing de 1 s : le défaut est propre à la marche et à la course.

Non établi : pourquoi le niveau est en plus trop bas (la moyenne n'en explique qu'une part). Le port n'explique pas la différence entre sorties : l'en-tête des capteurs dit « taille » pour les deux tests, celui du 02/12 (−3 %) comme celui du 06/12 (−14 %) ; les courses du 02/12 et du 22/12 à 16 h 23, à la poitrine, sont entre les deux. L'écran éteint n'est pas dans les fichiers.

## Distances sur la période commune (m)

« c1 » à « c30 » : cordes à ce pas. « Appareil » : intégrale de la vitesse du fichier. « Retenue » : distance de Tracker aujourd'hui.

| Sortie | | Propre montre | c1 | c5 | c10 | c20 | c30 | Appareil | Retenue | Lissée |
|---|---|---|---|---|---|---|---|---|---|---|
| 06/11 16:28 | tél. | – | 4654 | 4599 | 4526 | 4457 | 4418 | 4539 | 4539 | 4538 |
| | montre | – | 4729 | 4649 | 4580 | 4498 | 4443 | 4738 | 4738 | 4743 |
| 28/11 13:52 | tél. | | 11487 | 11248 | 11008 | 10633 | 10368 | 10413 | 10413 | 10422 |
| | montre | 11458 | 11741 | 11318 | 11044 | 10685 | 10391 | 12211 | 12211 | 12215 |
| 02/12 10:17 (test) | tél. | | 3915 | 3846 | 3742 | 3582 | 3419 | 3752 | 3752 | 3756 |
| | montre | 3881 | 3920 | 3842 | 3748 | 3585 | 3422 | 3932 | 3932 | 3931 |
| 02/12 14:51 | tél. | | 7802 | 7660 | 7523 | 7352 | 7211 | 7451 | 7451 | 7454 |
| | montre | 7731 | 7864 | 7656 | 7524 | 7356 | 7214 | 7989 | 7989 | 7993 |
| 06/12 09:03 (fractionné) | tél. | | 1482 | 1411 | 1350 | 1219 | 1206 | 1181 | 1181 | 1190 |
| | montre | 1442 | 1530 | 1431 | 1332 | 1215 | 1183 | 1875 | 1875 | 1877 |
| 06/12 09:25 (test) | tél. | | 1826 | 1799 | 1755 | 1636 | 1584 | 1564 | 1564 | 1569 |
| | montre | 1808 | 1835 | 1792 | 1757 | 1663 | 1599 | 1829 | 1829 | 1829 |
| 13/12 14:15 | tél. | | 5567 | 5473 | 5372 | 5223 | 5194 | 5199 | 5199 | 5198 |
| | montre | 5546 | 5674 | 5511 | 5418 | 5253 | 5226 | 5642 | 5642 | 5642 |
| 13/12 15:05 | tél. | | 4350 | 4263 | 4185 | 4035 | 3910 | 4035 | 4035 | 4037 |
| | montre | 4358 | 4441 | 4309 | 4238 | 4103 | 3942 | 4467 | 4467 | 4470 |
| 22/12 11:53 (fractionné) | tél. | | 5209 | 5106 | 5011 | 4915 | 4865 | 4953 | 4953 | 4954 |
| | montre | 5119 | 5238 | 5085 | 4999 | 4919 | 4867 | 5441 | 5441 | 5441 |
| 22/12 16:23 | tél. | | 6202 | 6121 | 6026 | 5922 | 5858 | 5862 | 5862 | 5863 |
| | montre | 6166 | 6263 | 6102 | 6009 | 5909 | 5841 | 6310 | 6310 | 6310 |

Témoin wing du 27/11 : propre 38 117, retenue tél. 37 232, montre 38 109. Hors sujet, non touché.

**Référence** : la distance propre de la montre, à ±1,5 % près. Elle tombe entre c5 (qui coupe les virages) et c1 (gonflée par le bruit), à +0,3 à +2,2 % de c5 ; seule exception, la paire du 13/12 à 15 h, 8 m au-dessus de c1 du téléphone. Dans les lignes droites, le bruit seul gonfle c3 de 1 à 2 % ; dans les minutes à virages, c10 est 2,4 % sous c5, coupe et bruit mêlés. Ce n'est pas une vérité terrain : aucune distance mesurée au sol n'existe.

**L'écart n'est pas constant** : par tranche de 5 min, le téléphone va de −37 à +4 %, corrélation faible avec l'allure (0,29), nulle avec le temps depuis le départ. À la même allure (3,5 à 4 m/s), −3 % au test du 02/12 et −14 % à celui du 06/12. Un facteur fixe est donc exclu.

## Correction retenue : à pied, la vitesse vient des positions

Le recalage proposé d'abord (vitesse écrite × rapport sur 60 s) est **abandonné** : il corrige le total, pas la forme. La vitesse écrite étant une moyenne, ni la remonter ni l'avancer ne rend l'effort court qu'elle a étalé (fiche 329, tableau). Il sert de repère ci-dessous.

À pied, quand le fichier porte une vitesse, la vitesse retenue de chaque point devient la **corde centrée de 4 s** entre positions (interpolées dans le temps, sauts de `detourSpikes` ôtés), sans franchir pause ni trou. Pas plus long que 4 s : corde du pas. Deux gardes, où la vitesse écrite reste utile :

1. **Saut de position** : déplacement sur 1 s supérieur à 2 × la plus haute vitesse écrite entre t − 2 s et t + 11 s, plus 2 m/s. Les points dont la corde touche ce pas gardent la vitesse écrite.
2. **Arrêt** : vitesse 0 si toutes les positions à ± 5 s (un pas au moins) restent à moins du plancher d'arrêt × 5 s (1,4 m) ; ou si la vitesse écrite est à 0 et que le déplacement net sur ces 10 s reste sous le seuil de reprise du profil (2 km/h).

La règle 6 tient : la distance reste l'intégrale de la vitesse retenue, cohérente avec les vitesses affichées. La somme de Haversine avait été écartée (HISTORIQUE, §10, point 2 ; commentaire de `segmentDistanceM`) pour le bruit et les sauts : la corde de 4 s et les gardes y répondent. Seul « le Doppler est la mesure la plus juste » est démenti, à pied. Entre téléphone et montre au même instant, la vitesse des positions diffère moins (0,16 à 0,19 m/s par appareil) que la vitesse écrite (0,28).

| Neuf paires | Aujourd'hui | Recalage (abandonné) | **Positions gardées** |
|---|---|---|---|
| Distance tél. / distance propre | −7,7 ± 4,8 % | −0,8 ± 1,1 % | −0,9 ± 0,8 % |
| Distance montre / distance propre | +6,1 ± 8,7 % | +0,1 ± 0,4 % | −0,7 ± 0,4 % |
| Meilleur 1 km, tél. − montre (dix paires) | +64 ± 82 s | +2 ± 8 s | 0 ± 3 s |
| Temps en mouvement, tél. − montre | −153 ± 246 s | −53 ± 102 s | −6 ± 20 s |
| Distance des répétitions (fiche 329) | −29 % | −24 % | 2,5 % d'écart |

Sorties entières, avant → après :

| Sortie | Distance (km) | En mouvement | Meilleur 1 km | Vitesse max (km/h) | Énergie nette |
|---|---|---|---|---|---|
| 06/11 16:28 | 7,39 → 7,62 | 57:04 → 57:38 | 6:21 → 6:08 | 11,1 → 12,2 | +3 % |
| 06/11 16:57 (montre) | 4,81 → 4,79 | 32:42 → 34:02 | 6:05 → 6:08 | 11,8 → 13,5 | −1 % |
| 28/11 13:52 | 10,75 → 11,57 | 105:39 → 109:37 | 6:11 → 5:44 | 12,5 → 14,4 | +9 % |
| 02/12 10:17 (test) | 3,76 → 3,88 | 20:42 = | 4:33 → 4:26 | 14,6 → 16,4 | +3 % |
| 02/12 14:51 | 7,45 → 7,70 | 60:49 = | 6:10 → 5:39 | 11,4 → 13,4 | +3 % |
| 06/12 09:03 (fractionné) | 1,22 → 1,47 | 9:35 → 9:56 | 13:28 → 12:05 | 18,3 → 22,0 | +22 % |
| 06/12 09:25 (test) | 1,56 → 1,80 | 10:02 = | 5:14 → 4:17 | 14,0 → 18,4 | +16 % |
| 13/12 14:15 | 6,40 → 6,74 | 47:01 → 47:35 | 6:29 → 5:44 | 11,0 → 14,2 | +5 % |
| 13/12 15:05 | 4,04 → 4,28 | 40:23 = | 8:09 → 7:43 | 10,9 → 15,2 | +5 % |
| 22/12 11:53 (fractionné) | 5,36 → 5,53 | 37:06 → 36:54 | 6:06 → 6:00 | 17,6 → 20,6 | +3 % |
| 22/12 16:23 | 5,86 → 6,14 | 51:08 → 51:31 | 7:25 → 6:42 | 11,2 → 14,5 | +5 % |
| 22/12 16:23 (montre) | 6,37 → 6,19 | 53:02 → 52:11 | 6:31 → 6:42 | 12,6 → 13,0 | −3 % |

VO2max des deux tests : 44 et 39,2 → 45,8 et 46,1.

- **Vitesse max** : elle monte de 1 à 4 km/h. Une part est vraie (pointes rabotées), une part est du bruit ; les deux appareils diffèrent de ± 1,1 km/h. Non séparé.
- **FC contre vitesse** : le retard apparent de la FC grandit d'environ 6 s dans la plupart des sorties où il se lit, ce qui est attendu. Pente et énergie : lues sur la distance recalée, aucun autre changement. Surbrillance sur la carte : elle vient de l'heure et des positions, elle ne bouge pas et colle mieux aux courbes.
- **Cadence** : 1 Hz et 5 Hz (positions interpolées) à 0,3 % près ; un point toutes les 2 s, 0,7 % ; toutes les 5 s, 0,8 %.
- **Komoot** : fichier sans vitesse, chemin d'aujourd'hui, rien ne change.
- **Vélo, voile, surf** : `null`, rien ne change. Le vélo n'en a pas besoin (six sorties d'octobre : retard 0,5 à 1,5 s, positions à 1 % au plus).

# Plan de code commun aux lots 327 et 329 (un seul lot)

**Avant de coder, accord de l'utilisateur** : DECISIONS §1 dit que la vitesse perdue (0 du téléphone alors qu'on avance) n'est « jamais » reprise des positions à pied (lot 319). Ce plan le fait. Et ses records à pied vont changer.

1. `src/core/positionSpeed.ts`, pur, avec son test : corde centrée, garde des sauts, garde des arrêts. Un passage à deux indices, sans allocation par point.
2. `src/core/sportProfiles.ts` : `positionSpeed: { chordS: 4, jumpRatio: 2, jumpMarginMs: 2, jumpBeforeS: 2, jumpAfterS: 11, stopHalfS: 5 } | null` ; `null` dans `COMMON_DEFAULTS`, posé dans `RUNNING_PROFILE` seul (le fractionné à pied et les tests en héritent : à vérifier). Plancher et reprise d'arrêt : tirés de `stillThreshold` et de `activeHysteresis`, pas recopiés.
3. `src/core/kinematics.ts` : après l'écrêtage de la vitesse écrite, avant la médiane, un tableau `retained` de plus. `clamped` reste la vitesse écrite, pour l'unité, l'écrêtage et sa reprise. `gapDistanceM` inchangé. `speedSource` des points repris des positions : `derived` (vérifier ses lecteurs).
4. **Reprise du direct** (`resumeKinematics`) : la valeur d'un point ne dépend que de ses voisins proches. Mesuré : quand la trace s'allonge, rien ne change à plus de 10 s de la fin (à 1 Hz). Refaire `retained` depuis le premier point à moins de H secondes de `min(resumeFrom, clampRestart)`, avec H = max(`jumpAfterS`, `stopHalfS` + `maxGapS`) + `chordS`, puis reculer `Q` et `frozenUpTo` d'autant plus une demi-médiane. Rien à garder d'autre que le tableau ; ajouter l'option à `sameOptions`.
5. `src/core/sessionSpeed.ts` (`kinematicsOptionsOf`) et `src/recording/liveStats.ts` (options écrites à la main) : passer l'option.
6. `src/library/record.ts` : `SUMMARY_CALC_VERSION` 31.
7. Aucun changement dans `running/intervalStats.ts` ni dans l'onglet fractionné.
8. Documentation : règle 6 (phrase sur la source à pied), DECISIONS §1 et §2, commentaires de `segmentDistanceM` et de `computeKinematics`.

Direct : les derniers points se lisent sur une corde plus courte, d'un seul côté. Distance à 0,3 m près en moyenne, 15 m au pire, recul de 4 m au plus (la garde des sauts attend 11 s) ; la fin est celle de l'analyse. Vitesse affichée plus proche de la vraie (erreur 0,51 m/s contre 0,74).

**Tests à écrire** : moyenne glissante de 11 s en entrée, vraie vitesse en sortie, à 1 et 5 Hz ; répétitions 10/10 ; demi-tour en courant (pas un arrêt) ; arrêt bruité à 0 ; saut de 40 m tenu 8 s ; départ décalé ; pause et trou ; pas de 5 s ; reprise égale au calcul entier au bit près, coupée à chaque point ; voile, surf et vélo identiques.

**Tests existants** : prototype injecté dans 4 656 tests (les dossiers de calcul, voile et surf compris), 10 échecs. `lostSpeed.test.ts` (6) et `liveStats.test.ts` (1) : la décision ci-dessus. `sessionSpeed.test.ts` : liste des options. `surfAnalysis.test.ts` : trace de deux points dont la vitesse contredit les positions. `gpsSettle.test.ts` : 2,95 m/s au lieu de 2,7 sans calage ; 0,5 m d'écart sur la distance, et zéro avec le calage de l'enregistreur : tolérance à poser. La reprise du direct n'était pas prototypée (tout était recalculé).

**Risques**
- Bruit fort : 6 m un point sur cinq, +9 % ; ± 3 m indépendants à chaque point, +4 %. Les vraies traces n'en montrent pas autant, mais forêt dense et rues étroites n'ont pas été isolées. Saut de 40 m ou 15 m tenu 8 s : 2 m ; saut de 8 m : 5 m, non vu par la garde.
- Réglages choisis sur ces dix paires, un téléphone, une montre. Un autre téléphone peut écrire une vraie vitesse instantanée : la corde reste juste, sans gain.
- Le test guidé (`recording/fitnessTest.ts`) et la pause automatique lisent la vitesse écrite : inchangés, avec leur retard.
