# Glossaire : le sport d'une session

Cinq mots voisins. L'exemple qui les sépare est le **fractionné à pied** : calcul `run-intervals`, famille `fractionne` (affichée « Entraînement »), traitement `course`, activité « Fractionné à pied ».

| Mot | Ce qu'il désigne | Dans le code | Exemple | À éviter |
|---|---|---|---|---|
| **Calcul** | Le profil qui fixe les seuils, les réglages de départ et la façon d'analyser. Liste fermée : l'utilisateur n'en crée pas. | type `SportType` (`core/types.ts`), `SPORT_PROFILES` (`core/sportProfiles.ts`) ; champ `sport` d'une fiche, `base` d'une activité | `run-intervals`, distinct de `running` | « sport », « support », « discipline », « type » ; « base » hors du champ d'une activité |
| **Famille** | Où une session se **range** : bibliothèque, accueil, barre, listes d'activités, Réglages. | `SportFamily`, `sportFamily()` (`core/sportProfiles.ts`) ; noms affichés `FAMILY_LABEL` (`core/activities.ts`) | `fractionne` : « Entraînement », avec les tests et la muscu | « module », « catégorie » ; « Fractionné » comme nom de la famille (c'est un des trois types d'entraînement, `TrainingKind`) |
| **Traitement** | Comment une session se **calcule et s'affiche** : unités, énergie, vélo, altitude, revêtement, chiffres du direct. | `Treatment`, `sportTreatment()` (`core/sportProfiles.ts`) | `course`, comme une sortie à pied ordinaire | « famille » (quatre valeurs sur cinq portent le même nom, le typage ne les sépare pas toujours) |
| **Activité** | Ce que l'utilisateur pratique, sous le nom qu'il choisit, appuyé sur un calcul. Les réglages de l'appareil sont rangés sous son identifiant. | `Activity` (`id`, `name`, `base`), `sessionActivity()` (`core/activities.ts`) ; champ `activityId` d'une fiche | « Fractionné à pied » ; « Trail » serait une activité sur le calcul `running` | « sport », « calcul » |
| **Support** | Le matériel sur lequel on navigue ou roule (wing, planche, kite, bateau) ; à l'écran, « Support sur foil ». Dans des commentaires et d'anciens textes, synonyme de calcul. | pas de type à lui : les calculs de voile sont listés par `SAILING_SPORTS` (`core/sportProfiles.ts`) | sans objet pour le fractionné à pied | « support » pour un calcul dans un texte ou un code neuf |

Règle à retenir : **ranger par la famille, calculer par le traitement**. Le fractionné à pied se range à « Entraînement » et se calcule comme la course.
