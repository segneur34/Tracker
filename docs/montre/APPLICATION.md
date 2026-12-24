# L'application de montre multi-familles (menu des familles codé le 24/12, le reste est une proposition)

Ébauche à discuter avec l'utilisateur. Les points marqués « à trancher » attendent sa réponse ; le reste est un choix d'implémentation.

Montres visées (réponse du 04/12) : Instinct 3 AMOLED 45 mm (celle de l'utilisateur, modèle de référence) et 50 mm, fēnix 7, fēnix 8, Forerunner 965 ; toutes couleur, 768 Ko, API 5.2 au moins. Abandonnées : Instinct 2, Instinct 3 Solar (deux couleurs, petite mémoire), vívoactive 6 (deux boutons). Le dossier `source-deux-couleurs/` et les ressources `semioctagon-176x176` ne viennent pas dans Tracker. Seule l'application Tracker est sur la montre ; celle de Gtracker n'est plus suivie.

## Menu principal et parcours

Demande du 04/12 : un menu principal **Voile, À pied, Vélo, Surf, Entraînement** (ordre des familles de Tracker, sauf qu'ici le surf vient avant l'entraînement, comme demandé), puis les activités de la famille.

**Décidé le 04/12 : avant le lien, la montre ne propose que les cinq familles**, sans activités dessous (« juste voile, à pied, vélo… et ensuite le détail une fois le lien fait »). Le menu des familles remplace donc la liste « Sport » de Gtracker, au même nombre d'appuis : famille, direction (vent pour la Voile, vagues pour le Surf, rien ailleurs), démarrer. Le fichier porte le code de la famille ; Tracker range la session sous l'activité de départ de la famille et l'utilisateur la change dans l'analyse s'il veut (Wing plutôt que Voile). Les activités de Gtracker (Wing, Kite, Planche, Paddle, Pumping…) ne sont pas proposées tant que le lien n'apporte pas la liste de l'utilisateur. Conséquence à vérifier : sans activité précise, la Voile prend les réglages de calcul de la voile de départ (le direct du wing en dépend peu : vitesse, max, VMG, bords). Codé le 24/12 : code et sport Garmin de chaque famille dans `montre/LISEZMOI.md` ; second niveau prévu, vide (`activitesRecues`).

Une fois le lien fait, le niveau des activités s'ajoute sous chaque famille. Le parcours de Gtracker fait trois appuis (activité, direction, démarrer). Ajouter un niveau en ferait quatre pour la voile, au-delà du « 2, mieux que 3 » de l'utilisateur. Proposition pour ce moment-là :

- Au lancement, la montre ouvre **la liste des activités de la dernière famille**, la dernière activité au milieu (comme aujourd'hui). Un appui sur le bas droit (« retour ») remonte au **menu des familles**. On part donc toujours en trois appuis, et on change de famille en un appui de plus.
- Variante (à trancher) : le menu des familles d'abord, avec une première ligne « Reprendre : Wing » qui saute directement à la direction ou à « Prêt ».
- Une famille à une seule activité saute la liste des activités.
- Le menu des familles réutilise l'écran « Sport » (`EcranSport.mc` : liste en boucle, 3 lignes, titre en grand) ; titre « Tracker », lignes = familles avec leur logo et, sur les écrans couleur, la couleur de la famille de Tracker (bleu voile #004aad, rouge à pied #d11a1a, vert vélo #2c7231, gris surf, orange entraînement) en pastille. À concilier avec le vert vif unique de la montre de Gtracker (à trancher : couleur de famille sur la pastille, ou vert vif partout).

Dans `Activites.mc`, la classe `Ouverture` a une phase `:famille`, puis `:activite` (sautée tant qu'aucune activité n'est reçue). Une seule clé gardée, `derniereActivite` (le code choisi) : la famille s'en déduit (`familleDeCode`).

## Table des activités à deux niveaux

Aujourd'hui : `Activite(code, nom, rangement, saisie)`, les écrans déduits de `avecVent`. Proposé :

- **Famille** : identifiant (`voile`, `pied`, `velo`, `surf`, `entrainement`), nom traduit, logo, couleur.
- **Activité** : `code` FIT stable, `nom`, `famille`, `calcul` (le traitement de Tracker : voile, course, vélo, surf, fractionné ; c'est lui qui choisit les calculs du direct), `ecrans` (liste explicite, au plus trois), `unite` (nœuds, km/h, allure min/km), `sport` et `sousSport` Garmin avec repli `has`, `saisie` (vent, vagues, vagues au menu, aucune).
- La table reste un `switch` qui crée l'activité choisie à la demande (seule elle reste en mémoire).

Codes FIT : garder 1 à 8 de Gtracker pour la voile et le surf (un fichier de la montre de Gtracker reste lisible), puis des plages par famille pour le reste : à pied 20 à 39, vélo 40 à 59, entraînement 80 à 99 ; voile et surf continuent à 9 à 19 et 60 à 79. Le premier code de chaque plage (9, 20, 40, 60, 80) est celui de la famille. Un code n'est jamais réemployé.

Activités de départ sur la montre (celles de Tracker, `core/activities.ts` et DECISIONS de Tracker) : Voile (Voile, Bateau, et les supports de Gtracker : Wing, Kite, Planche à voile), À pied (Course, Marche), Vélo (Route, Gravel, VTT), Surf (Surf, Surf foil, Paddle, Paddle foil, Pumping ; à trancher : Tracker a décidé le 26/11 que Paddle et Pumping ne s'ajoutent pas aux activités de surf de départ du téléphone, une session de la montre dans ces activités prend l'activité de départ de son calcul), Entraînement (Fractionné à pied, Fractionné vélo, Tests). Plus tard, la liste de l'utilisateur arrive par la liaison (voir LIAISON.md) ; les activités en dur sont alors le secours.

Rangement Garmin proposé (sport / sous-sport, niveau d'API) :

| Activité | Sport | Sous-sport | Repli si absent |
|---|---|---|---|
| Course | RUNNING (1) | générique, ou TRAIL (3) pour une activité trail | — |
| Marche | WALKING (11) | CASUAL_WALKING (30, API 4.1.6) | générique |
| Route | CYCLING (2) | ROAD (7) | générique |
| Gravel | CYCLING (2) | GRAVEL_CYCLING (46, API 4.1.6) | générique |
| VTT | CYCLING (2) | MOUNTAIN (8) | générique |
| Fractionné à pied | RUNNING (1) | générique | — |
| Fractionné vélo | CYCLING (2) | générique | — |
| Tests | TRAINING (10) | CARDIO_TRAINING (26) | générique |
| Voile, Bateau | SAILING (32) | générique, SAIL_RACE (65) pour une régate | — |

Une constante absente fait échouer la compilation, et une valeur inconnue d'un modèle peut le planter : toujours `Activity has :SUB_SPORT_…`.

## Écrans par famille (à valider avec l'utilisateur)

Repris des chiffres du direct de Tracker (`src/recording/liveFields.ts`, `DEFAULT_LIVE_FIELDS`) ; trois écrans au plus, l'heure sur le premier.

| Famille | Écran 1 « Général » | Écran 2 | Écran 3 |
|---|---|---|---|
| Voile | vitesse, max sur 30 s / max bord, distance, durée (existant) | VMG (existant) | Balise, Pumping ou Sauts (prévu) |
| Bateau | vitesse, moyenne, distance, cap | — | — |
| À pied | allure (ou vitesse en marche), allure moyenne, distance, durée | FC, zone, FC moyenne | dénivelé positif, pente, allure sur les 300 derniers mètres |
| Vélo | vitesse, moyenne, distance, durée | FC, zone, dénivelé positif, pente | puissance si un capteur est appairé à la montre |
| Surf | distance de la dernière vague en grand, nombre de vagues, durée (proposition de Gtracker sans réponse) | vitesse, max | — |
| Entraînement | répétition en cours, temps restant de la phase, phase (travail ou repos) | FC, zone | allure ou vitesse de la répétition |

Calculs à écrire en Monkey C (Tracker n'a pas de code commun avec la montre : tout calcul se refait, aux mêmes seuils que `src/`) : allure et allure récente sur une distance (`recentDistanceSpeed`), dénivelé (altitude barométrique de `Activity.Info`), pente lissée sur 25 m (`GradeProfile`), zones de FC (`UserProfile` de la montre, ou zones de Tracker reçues par la liaison), minuteur d'intervalles (`recording/intervalTimer.ts` : compte à rebours de 3 s, signaux court, court, long ; vibreur `Attention.vibrate`, sons `Attention.playTone`, et `addLap()` à chaque phase pour que les répétitions se lisent dans le fichier).

Entraînement : une séance (blocs, répétitions, travail, repos) vient du téléphone (pages Séances de Tracker) ; sans liaison, la montre propose seulement quelques séances simples réglées sur place (à trancher). Il n'existe pas d'API pour lire les entraînements natifs de Garmin Connect : le minuteur est le nôtre.

## Découpage du code

```
montre/
  source/commun/        App, Ouverture, Enregistreur, Calculs, Dessin, Boutons, Vue, EcranSport, Boussole, SaisieVent (fait), Gabarit
  source/voile/         Bords, Vmg, Voile, EcransVoile (fait)
  source/surf/          écrans du surf (la boussole des vagues est dans commun/)
  source/pied/          allure, dénivelé, pente, écrans
  source/velo/          écrans (dénivelé et pente partagés avec pied/ : les mettre dans commun/ ou terre/)
  source/entrainement/  minuteur d'intervalles, tests
  source-couleur/, source-deux-couleurs/   comme aujourd'hui
  essais/               un fichier (:test) par famille, au lieu des 1 677 lignes d'un seul
```

- Écarter une famille d'un produit trop petit par `<produit>.sourcePath` (et une jumelle vide pour chaque symbole que la table commune nomme), **jamais** par `<produit>.excludeAnnotations`, qui remplace la ligne de `base` au lieu de s'y ajouter.
- Démonstration : les quelque 40 annotations de scénario listées dans `base.excludeAnnotations` ne passent pas à l'échelle ; l'outil écrira un fichier de source généré (`const SCENARIO = n`) dans le second jungle.
- Textes : 63 aujourd'hui, environ 150 à prévoir. Garder l'espagnol pour Tracker ? (à trancher ; défaut : français et anglais seulement).
- Logos : deux encres par logo, une version par famille d'écran couleur ; générés depuis `activityArt.tsx` de Tracker (Gtracker les tirait de `logoPaths.ts`, absent de Tracker).

## Fichier FIT écrit par la montre

- Sport et sous-sport de la table.
- Champs développeur dans le message de session : `activite` (n° 0), `vent` (n° 1), `vagues` (n° 2) comme Gtracker ; à ajouter selon les familles : séance d'entraînement (identifiant), nombre de répétitions, sauts, vagues comptées. Limites : environ 16 champs par activité (partagés avec les champs de données d'autres applications ouverts), 256 octets par message, pas de texte dans les points.
- Un tour (`addLap`) par répétition en entraînement, et à la demande ailleurs (à trancher).
- Un champ ajouté doit rester tenu par une variable de l'objet, et se vérifie dans le fichier écrit.

## Ce qui reste identique à Gtracker

Boutons, menu unique, quitter par « Enregistrer » ou « Supprimer », petits ronds, titres, polices, une seule couleur vive, un dessin par seconde, l'outil et sa méthode de vérification au pixel.
