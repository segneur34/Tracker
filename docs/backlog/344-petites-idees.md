# 344 · Petites idées

But : une phrase en fin de sortie quand un record tombe, un temps d'itinéraire calé sur ses propres courses, et l'heure du coucher du soleil avant de partir. Trois ajouts indépendants, sans aucune saisie nouvelle.

Opus/high, relecture due (calculs). Dépend de : 339 pour T4-6 (temps en vol), de préférence 340 aussi (virements réussis) ; 337 pour T4-7 (dénivelé). T4-8 ne dépend de rien. Rapport : `~/.claude/plans/relecture-2412/rapports/T4.md` (idées essayées, sans contre-vérification).

## Constats couverts

| Idée | Où | Aujourd'hui | Voulu |
|---|---|---|---|
| T4-6 | « général » des analyses (`LandModule.tsx`, `SailingModule.tsx`), calcul pur à côté de `src/library/stats.ts` | un record ne se voit que dans Statistiques | une phrase au plus, rien les autres jours |
| T4-7 | `src/planning/duration.ts:28-52`, `src/settings/activitySettings.ts:650` (`resolveActivityPace`), `src/pages/SettingsPage.tsx:1204` | niveau choisi dans une liste, « Moyen » (10 km/h) d'office | un niveau « D'après mes sorties », à côté de « Personnalisé » |
| T4-8 | neuf dans `src/core/` ; `src/pages/RecordingPage.tsx`, temps prévu de `src/pages/PlanningPage.tsx:663` | rien | une ligne « Coucher du soleil : 17:12 » |

## Étapes, chacune livrable seule

1. **T4-8, coucher du soleil.** Fonction pure : latitude, longitude, jour → instant du coucher (formule de la NOAA, soleil à 90,833° du zénith), ou `null` là où il ne se couche pas. Sur Enregistrer, d'après la position déjà connue, dans les trois heures qui précèdent le coucher ; sans position, rien, et ne jamais la demander pour cela. Dans Planifier, à côté du temps prévu : « retour vers 17:20, coucher à 17:12 », pour un départ maintenant.
2. **T4-7, temps calé.** Vitesse de chaque course passée = (distance en mouvement + 10 × D+) ÷ temps en mouvement, le km-effort de l'application ; on prend la médiane des dix dernières. Courses de l'activité, d'au moins 2 km, au D+ connu ; à partir de cinq, sinon le niveau reste grisé avec sa raison. La vitesse est calculée hors de `settings/` et donnée à `resolveActivityPace`, qui reste sans mémoire ni bibliothèque. À pied seulement.
3. **T4-6, phrase de fin de sortie.** La sortie est comparée à celles d'avant, de la même activité, d'après les résumés des fiches, sans relire de trace.
   - À pied : meilleur kilomètre, 5 km, plus long, plus grand dénivelé. En wing : temps en vol, distance en vol, virements réussis (5 virements au moins).
   - Il faut quatre sorties avant elle, dont trois qui portent ce chiffre. Une phrase si c'est un record, l'un des trois meilleurs, ou le meilleur depuis quatre semaines au moins ; le record passe d'abord, puis le rang, puis l'ancienneté.
   - Une ancienne sortie rouverte garde la phrase de son jour : les sorties d'après ne comptent pas.

## Décisions prises

- Lot accepté le 24/12, en « Plus tard ». Pas de vitesse maximale ni de VO2 max dans la phrase.
- Le niveau d'office ne change pas : « D'après mes sorties » se choisit.
- Coucher du soleil : une ligne, jamais une alerte ni une notification.

## Preuves chiffrées

- T4-6 : 15 phrases sur 33 sorties : « 87 min en vol, votre record » (wing du 27/11), « Meilleur km : 5:29, votre record » (course du 14/11), « 5 km en 34:34, le meilleur depuis 4 semaines » (13/12), « 17 virements réussis sur 18, votre record » (wing du 26/10). Ces chiffres bougeront après 339 et 340.
- T4-7 : 24 courses, dont 21 prédites sans les connaître : écart de 11 % avec « Moyen », 7 % une fois calé. Course du 28/11 : 97 min prévues, 109 faites, 111 calée. Les sentiers très raides restent mal prévus (07/11 : 78 faites, 61 et 60 prévues). À remesurer après 337, qui relève les D+.
- T4-8 : sur 68 sorties dehors, 4 finies après le coucher et 2 dans la demi-heure d'avant ; course du 22/12 finie à 17:17, coucher à 17:12.

## Tests à écrire

Rien n'existe en sonde : essais en Python dans `~/.claude/plans/relecture-2412/outils/T4/` (`phrases.py`, `temps.py`, `soleil.py`).
- T4-8 : trois dates et lieux aux heures publiées par un éphéméride (à relever en codant, source citée dans le test), à 2 min près ; nuit polaire, `null` ; changement d'heure ; ligne absente 3 h 01 avant, présente 2 h 59 avant.
- T4-7 : cinq courses fabriquées à vitesse connue, cette vitesse ; quatre, niveau indisponible ; une course aberrante, médiane tenue ; sans D+, écartée ; réglage gardé après rechargement, et relu sans erreur s'il n'y a plus assez de courses.
- T4-6 : première sortie, rien ; ex æquo avec le record, pas un nouveau record ; record battu plus tard, phrase du jour inchangée ; chiffre absent des résumés anciens ; deux records le même jour, une seule phrase.

## Vérifications

`npm run verif`, relecture, puis banc : `general`, `partage` et `bench` (T4-6), `planning`, `planification-graphes` et `reglages` (T4-7), `gps-perdu`, `carte-direct` et `tailles` (T4-8). Texte identique hors la ligne ou la phrase neuve.

## Essai au téléphone

Aucun : le calcul se prouve par les tests, l'affichage par le banc.

## Ce qu'il ne faut pas faire

- Pas de service en ligne pour le soleil ; pas de phrase quand il n'y a rien à dire, ni de félicitations.
- Ne pas mettre la phrase dans l'image de partage ni dans les tuiles de « général » sans le redemander.
- Ne pas apprendre aussi le prix de la montée : essayé, pas mieux (9 %). Ne pas étendre T4-7 au vélo : six trajets de 5,5 km, non essayé.
