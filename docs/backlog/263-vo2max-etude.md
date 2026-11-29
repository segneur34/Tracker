# 263 : VO2 max du Profil › « Niveau », étude du 29/11 au soir

## Ce que dit l'utilisateur (29/11)

La VO2 max vient d'un 5 km en une demi-heure (10 km/h) ; il est sûr de courir plus vite (« au moins 6 ou 7 » km en 30 min). Chercher ailleurs dans ses traces, notamment dans les grosses montées de la rando-course du 28/11 ; estimer aussi d'après les montées ; proposer des tests ; revoir le calcul pour l'extraire de façon plus cohérente. Et la ligne « Niveau » doit se refermer à chaque visite du Profil.

## Calcul d'aujourd'hui (`library/statsLevel.ts`, `formeForAge`)

Meilleur 5 km ou 10 km des 365 derniers jours, pris dans n'importe quelle sortie à pied (`summary.bests`), passé dans la formule de Daniels (`running/vdot.ts`), qui suppose une course **menée à fond sur le plat**. Aucune de ses sorties ne l'est : toutes en terrain vallonné (100 à 500 m de D+), FC moyenne 140 à 160 pour une FC max de 189.

## Essai jetable sur ses 25 sorties à pied (script hors dépôt, profil : homme, 31 ans, 96 kg, FC max 189, FC de repos 45)

| Méthode | Meilleure valeur | D'où |
|---|---|---|
| Aujourd'hui : meilleur 5 km tel quel | 29,9 | 03/10, 5 km en 30 min 46 |
| A. Meilleur 5 km « pente comprise » (vitesse ramenée au plat, coût de Minetti) | 33,4 | même sortie, 28 min 04 en équivalent plat |
| A'. Meilleures 6, 12, 20 min ramenées au plat | 37,2 (6 min, fractionné du 24/10), 33,6 (12 min) | |
| B. Rapport vitesse (pente comprise) et FC, prolongé jusqu'à la FC max (réserve cardiaque, Swain) | 35,8 en médiane, 38 sur les meilleures minutes | 18/10 ; 34,6 à 36,8 le 14/11 |
| Montées du 28/11 | 576 m de D+ à l'heure sur 20 min, mais à FC moyenne 151 : pas un effort à fond, ne donne pas plus que B | |

Lecture : toutes les méthodes convergent entre 33 et 38, au-dessus des 30 d'aujourd'hui. 6 km en 30 min vaudrait 37,5, 7 km 44,6 : le premier est cohérent avec la FC, le second ne se lit pas dans les traces. Le poids compte : la VO2 max se rapporte au kilo.

## Propositions

- **A. Pente comprise** (petit) : le meilleur effort ramené au plat (5 km, 10 km, et des durées 6, 12, 20 min). Gagne 3 à 5 points sur des sorties vallonnées ; reste trompé par une sortie tranquille.
- **B. FC et vitesse** (moyen) : chaque minute régulière avec la ceinture donne un point (coût de la vitesse pente comprise, part de la réserve cardiaque) ; la VO2 max est prolongée jusqu'à la FC max. Ne demande aucun effort à fond, se sert de toutes les sorties, montées comprises ; c'est la voie des montres. Demande FC max et FC de repos (déjà au Profil) ; sensible à une FC max fausse.
- **C. Test guidé** (moyen) : un protocole dans la rangée « Test » d'Enregistrer, prévu par CLAUDE.md (« plus tard VMA ») : 6 minutes à fond sur le plat (demi-Cooper, VMA → VO2 max), ou 12 minutes (Cooper). Le chiffre le plus juste, quand il est fait.
- **Conseil** : B comme source courante, C comme référence quand un test est fait (il prime quelques mois), A en secours sans ceinture ; la preuve en clair dit d'où vient le chiffre. La ligne « Niveau » refermée à chaque visite part dans le même lot.

## Choix de l'utilisateur (29/11 au soir)

Les trois validés (B source courante, C test guidé qui prime quand il est fait, A en secours sans ceinture), avec une contrainte : **un calcul léger, qui ne ralentit pas le programme**. Donc : B et A calculés une fois par session, à la lecture du GPX, rangés dans `summary` (`SUMMARY_CALC_VERSION` augmenté), et le Profil ne fait que lire ces chiffres ; aucun parcours des traces à l'ouverture du Profil ni des Statistiques. Durée du test (6 ou 12 min) : pas encore tranchée, 6 min par défaut (plus court, sans piste). La ligne « Niveau » refermée à chaque visite part dans le même lot.

## Plan (agent Plan, 29/11) et choix tranchés par l'orchestrateur

Coupé en deux : **263a** (ligne « Niveau » refermée à chaque visite ; voies B et A calculées une fois par session dans `summary`, `SUMMARY_CALC_VERSION` 26 → 27 ; lecture par le Profil et les Statistiques, un seul chiffre) puis **263b** (test guidé de 6 min, qui généralise la machine du test de FC max ; touche Enregistrer). `minettiCost` et le coût de Daniels déménagent dans un `core/aerobicCost.ts` neuf (règle 13 : `library/summary.ts` ne peut pas importer `running/`). Le résumé ne garde rien qui dépende du Pratiquant (cases FC × coût pour B, meilleurs efforts « équivalent plat » pour A) ; FC max et FC de repos ne s'appliquent qu'à la lecture.

Tranché par l'orchestrateur (seuils techniques, encadrés par l'étude ; tous dans `VO2_RULES`, surchargeables) :
- un test prime 120 jours (« quelques mois » de l'étude) ;
- B : sorties des 90 derniers jours, médiane des 3 meilleures sorties, minutes à 60 % de la réserve cardiaque ou plus ;
- B sans FC max ni FC de repos au Profil : retombe sur A et le dit, pas d'estimation par l'âge (B est sensible à une FC max fausse) ;
- VO2 du test : 3,5 × VMA en km/h (Léger) ; bips de l'effort : long au départ, court à chaque minute, court, long, long double à la fin ; une pause arrête le chrono de l'effort ;
- le script jetable de l'étude n'est plus là : `VO2_RULES` calé sur les tests synthétiques, avec le coureur de l'étude entre 33 et 38.

Réponse de l'utilisateur (29/11) : les sorties de l'activité « Marche » restent écartées de B et de A, comme aujourd'hui.
