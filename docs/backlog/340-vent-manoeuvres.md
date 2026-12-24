# 340 · Vent et manœuvres

But : le vent estimé est dans le bon sens, ou bien il est dit incertain et demandé. Les manœuvres enchaînées, les chutes en plein virage et la VMG sont comptées comme on les vit sur l'eau.

Opus/high, avec plan et relecture (calcul : obligatoire) ; xhigh pour l'étape 2 si la première passe cale. Dépend de : 339, dont les vitesses corrigées changent la conservation de chaque virage : aucun réglage de ce lot ne se fait sur les anciennes vitesses. Rapports : V3, T1, T4 ; contre-vérification X4 (`~/.claude/plans/relecture-2412/rapports/`).

## Constats couverts (lignes du commit 20f9120b)

| Constat | Où | Défaut | Voulu |
|---|---|---|---|
| T1-6, essais | `src/sailing/maneuvers.ts:1009` (M8) et `:1236` (M13), `src/sailing/wind.ts:620` (Q5), `src/library/summary.ts:225` (X5), `src/core/sessionSpeed.ts:126` (VR1) | cinq règles justes, sans aucun essai | un essai par règle |
| V3-1, haute | `src/sailing/maneuvers.ts:356-375` (`maneuverAgreement`), `:503-569` (`selectWindCandidate`), `:636` (confiance) ; `src/sailing/sailingConfig.ts:274` | le vent peut être à 180° et dit « fiable » | sens choisi en comparant virements et empannages ; confiance tirée de l'écart avec la direction opposée |
| V3-4, basse | `src/sailing/sailingConfig.ts:99` (`MANEUVER_COOLDOWN_S`), `classifyManeuvers` | la seconde de deux manœuvres enchaînées à moins de 10 s disparaît | les deux comptées |
| V3-5, basse | `src/sailing/sailingAnalytics.ts:199` (`slopePerHour`), `src/components/sailing/WindPanel.tsx:54` | tendance « par heure » tirée de 5 à 9 min | montrée seulement à partir de 30 min de manœuvres |
| V3-6 | `src/sailing/sailingAnalytics.ts:620` (`calculateVmgStats`) | la moyenne « au près » mesure surtout le travers | moyennes à moins de 75° du vent, à plus de 105° au portant |
| T4-3, idée | `src/components/sailing/VmgPanel.tsx`, calcul dans `src/sailing/sailingAnalytics.ts` | l'angle d'un bord à l'autre n'est dit nulle part | une ligne dans l'onglet « vmg » |
| V3-3, basse | `src/sailing/maneuvers.ts:1610` (`STILL`) et le verdict `fullTurn` juste après | une chute en plein virage compte ou non selon la dérive du GPS ensuite | toujours « ratée », une fois l'axe passé |

## Décisions prises

- Vent des anciennes sorties : il peut changer (réponse 1 du 24/12, DECISIONS §1). Un vent saisi prime toujours et ne bouge pas.
- VMG à 75° et 105°, chute après l'axe toujours « ratée » : choix par défaut acceptés le 24/12.
- Réglages du vent et des virages : des constantes du code (DECISIONS §1, exception à la règle 3), nommées dans `sailingConfig.ts`.
- Règle 7 : vent à la bissectrice, toutes manœuvres comprises. Ni polaire glissante, ni corde entrée → sortie.
- `SUMMARY_CALC_VERSION` augmenté une fois pour le lot (vent, nombre et réussite des manœuvres sont dans le résumé).

## Étapes, chacune livrable seule

0. **Relevé du vent, avant toute retouche** (ETAT §11, « Orientation fragile »), dans le brouillon : `node outils/banc/make-gpx.mjs` puis `manoeuvres-diagnostic.mjs` ; `general` ; et, sur les 19 vraies sorties de voile après le lot 339, vent estimé, confiance, fiable ou non, virements et empannages réussis et ratés. Les valeurs écrites dans les documents (210° et 12/12 pour `general` ; 3° ou 4° pour la trace de synthèse ; 20° pour la session du 02/11) sont anciennes : c'est le relevé du jour qui fait foi. **À refaire après les étapes 2, 3 et 6.**
1. **T1-6**, les cinq essais, verts sur le code d'aujourd'hui.
2. **V3-1.** Pour chaque candidat déjà proposé (maxima de la polaire, direction votée, leurs jumeaux) :
   - `z = (moyenne de conservation des empannages − moyenne des virements) / 0,2 × √(nV × nE / (nV + nE))` ; une classe vide prend la référence et compte pour 1 ;
   - `score = z + poids × avance de la polaire`, avec avance = `best.score / max(1, best.left + best.right + best.noGo)` de `describe`.
   - Partir d'une référence de 0,6 et d'un poids de 1. Rejouer `X4-orientation.test.ts` puis `outils/X4/poids.py` **sur les vitesses du lot 339**, et prendre le milieu de la plage qui tient, pas le meilleur point.
   - Confiance : jamais plus haute qu'aujourd'hui, abaissée quand l'écart avec la direction opposée est mince. Les sorties justes et fiables aujourd'hui le restent autant que possible ; celles qui passeraient en « vent à saisir » se listent dans le rapport avant commit.
   - `agreementScore` n'est lu nulle part, et le commentaire de `selectWindCandidate` promet qu'il abaisse la confiance : le retirer ou s'en servir, commentaire à jour. Aucun virage classé par aucun candidat : comportement d'aujourd'hui.
   - `ORIENTATION_MAX_CONSERVATION` sert aussi aux votes de `src/sailing/wind.ts:646` : ne pas y toucher.
3. **V3-4.** Temps mort de 5 s. Deux virages de même sens enchaînés qui dépassent 270° ensemble : un tour complet (décision du 28/10), pas deux manœuvres.
4. **V3-5.** `slopePerHour` devient `null` quand la première et la dernière manœuvre sont à moins de 30 min ; la ligne « Tendance temporelle » disparaît alors.
5. **V3-6 et T4-3.** Angle d'une fenêtre : moyenne, pondérée par la durée, de l'écart absolu au vent sur ses intervalles. Seules les **moyennes** du tableau changent ; max, podiums et courbe restent entiers. Une case sans fenêtre affiche « — », pas 0. Aide « ? » à jour. T4-3 : une ligne sous le tableau, « D'un bord à l'autre : 134° d'habitude, 120° au mieux », lue sur les virements qui ont un cap tenu de chaque côté (`stableHeadings`), en caps seuls, sans le vent estimé ; rien sous cinq virements ; ne pas promettre de gain de vitesse, l'effet n'est que probable.
6. **V3-3, en dernier.** Borner la lecture du virage à l'instant où la vitesse passe sous le plancher d'arrêt. Axe franchi en vol, autre amure atteinte et 60° de virage : « ratée », sans lui faire lire le vent (`stableHeadings` faux). Avant l'axe : rien, comme aujourd'hui. Mettre à jour la phrase « n lus planche arrêtée ».

## Preuves chiffrées

- V3-1, sens faux dans 3 estimations sur 19 : régate du 08/11 (226° estimé, confiance 0,87, contre 46° saisi : le vent saisi la sauve à l'écran), wing du 08/10 à 15 h 06 (110° retenu et rangé, confiance 0,90, contre environ 312°), planche du 21/09 (déjà non fiable, vent saisi). **Une seule se voit à l'écran**, celle du 08/10.
- Cause sur la régate : un quillard garde 74 % de sa vitesse en virant (22 virements) et 88 % en empannant (5) ; 20 manœuvres sur 27 votent contre le bon vent au seuil de 0,5.
- 08/10 à 15 h 06, la fiche range 2 virements réussis, 1 raté et 1 empannage ; en vrai, 1 virement et 3 empannages.
- Piste : 19 sur 19 dans `V3-orientation`, mais X4 la corrige : la régate et le 08/10 sont justes dans les 35 réglages essayés de cette forme, et 19/19 ne tient que pour un poids de 1 à 2 et une référence de 0,5 à 0,6 ; ailleurs 16 à 18, et ce sont surtout le 18/10 et le 09/11, **justes aujourd'hui**, qui cassent. Leurs marges : 0,23 et 0,16. Le « vrai » vent de 12 sorties est celui de l'application : 19/19 dit surtout « comme avant ».
- V3-4 : avec 5 s, 4 manœuvres de wing reviennent sur 466 (23/11 à 2 060 et 3 124 s, 27/11 à 924 et 1 909 s), aucune perdue ni dédoublée. Deux ajouts à regarder : 02/11 à 1 839 s, seconde moitié d'un 360 aujourd'hui compté « virement réussi, 261° » ; planche du 21/09, demi-tour à 2 nd. À 3 s, un dédoublement le 18/10.
- V3-5 : 13/11 à 14 h 28, « 84,5°/heure » sur neuf manœuvres en 9 min ; 08/10 à 15 h 06, 60°/heure sur quatre en 5 min.
- V3-6 : de 28 à 77 % du temps « au près » se passe à plus de 75° du vent ; le 10/10, moyenne de 2,6 nd affichée, 5,3 à moins de 75°.
- T4-3 : 67 virements avec un bord tenu de chaque côté, 134° en médiane ; 12 à moins de 128°, à la même vitesse (environ 14 nd).
- V3-3 : 8 chutes non comptées sur 50 selon V3. X4, vues une par une : sept vraies, une douteuse (01/11 à 1 500 s, l'autre amure n'est jamais prise), et le 23/11 à 2 066 s relève de V3-4 : **six cas propres**. Réussite plus basse de 2 à 8 points sur quelques petites sorties, environ un point en tout.

## Tests à écrire

- T1-6 : relance retrouvée après plus de `RELAUNCH_MAX_S`, `null` (M8) ; virage entamé sous le seuil, en vol à l'axe mais sous le seuil en sortie, « demi-tour hors vol » (M13) ; virage incohérent, absent d'`observeTurns` (Q5) ; `maneuverCount` compte un « sens incertain » (X5) ; un pas très long ne pèse pas plus que `maxGapS` dans `referenceSpeedMs` (VR1).
- V3-1 : bateau dont le virement garde 0,74 et l'empannage 0,88, bon sens ; quatre virages dont un candidat à 90° n'en classe que trois, bon sens ; écart mince entre une direction et son opposée, confiance basse ; trace lente et trace rapide, même vent ; les essais de `selectWindCandidate` (`maneuvers.test.ts:1288`) restent verts.
- V3-4 : deux virements réels à 9 s d'écart, deux ; virage hésitant, un ; 360 tenu en 14 s, un tour complet et aucune manœuvre.
- V3-5 : neuf manœuvres en 10 min, pas de tendance ; en 40 min, tendance d'aujourd'hui.
- V3-6 : bord à 50° puis à 85°, la moyenne ne lit que le premier, max et podium inchangés ; au portant de même ; 1 et 5 Hz égaux ; que du travers, « — ». T4-3 : zigzag à angle connu sous un vent qui tourne ; quatre virements, rien.
- V3-3 : virement à 14 nd arrêté net 2 s après l'axe, avec 0 nd puis 2 nd de dérive, même verdict « ratée » ; chute avant l'axe, rien ; le vent estimé ne change pas.
- Sondes de mesure (copie figée, `src/test/sondes-relecture/`) : `V3-orientation`, `X4-orientation`, `V3-candidats`, `V3-temps-mort`, `V3-export`. Scripts : `outils/X4/poids.py`, `vent.py`, `huit.py`, `outils/V3/chutes.py`, `reussite.py`, `vmg.py`, `outils/T4/angle3.py`. Mutations de T1-6 : `outils/T1/mutations2.mjs` et `mutations3.mjs`.

## Vérifications

- Relevé du vent avant et après chaque étape qui touche la détection ou l'orientation : synthèse identique ; vraies sorties, seules changent celles que cette fiche annonce.
- `windSessions.test.ts`, `sailingAnalysisFrozen.test.ts`, `summaryWind.test.ts`, `summaryFrozen.test.ts` : chaque valeur gelée changée se justifie. Une copie gelée de `calculateVmgStats` vit dans `sailingAnalytics.test.ts` : n'y adapter que les moyennes.
- Durée de l'estimation du vent sur 3 h à 5 Hz : pas plus longue qu'avant.
- Banc : `general`, `bench`, `brouillon-voile`, `session-save`, `allure-session`, `onglets`, `graphes`, `partage`, `statistiques` ; hors registre, `manoeuvres-diagnostic.mjs`.
- À rendre à l'utilisateur : les sorties dont le vent ou la réussite change, par date et sport.

## Essai au téléphone

Aucun : tout se prouve par les essais, le banc et la copie des vraies sorties.

## À ne pas faire

Régler les poids au plus juste sur les 19 sorties ; reprendre la polaire glissante ou la corde ; toucher à `windCriteria`, aux réglages `STABLE_*` ou à la réussite des manœuvres ; compter une chute d'avant l'axe ; faire lire le vent à une chute ; écarter le travers des max, des podiums ou de la courbe ; interroger un service météo (refusé le 24/12) ; citer un lieu ou copier une vraie trace dans le dépôt.
