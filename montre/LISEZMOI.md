# Application Tracker pour montre Garmin

Application Connect IQ (Monkey C) de la montre de l'utilisateur, l'Instinct 3 AMOLED de 45 mm. Reprise le 24/12/2026 de celle de Gtracker (dernier commit `373023a`, plus l'heure sur « Général », jamais commitée là-bas), sous un nouvel identifiant : les deux peuvent être sur la même montre. L'application de Gtracker n'est plus suivie. Le code vit ici ; les décisions, la feuille de route et les limites dans `docs/montre/LISEZMOI.md` et les documents qu'il nomme, les pièges dans `docs/montre/PIEGES.md`.

Sans rapport avec l'application du téléphone : rien de `src/` n'est importé (seul `logos.mjs` y lit deux dessins, quand on le relance), rien d'ici ne part dans l'APK.

## Contenu

| Fichier | Rôle |
|---|---|
| `manifest.xml` | identifiant (ne change plus), cinq produits, permissions, langues |
| `monkey.jungle` | le projet : sources, scénario « aucun » par défaut |
| `source/commun/TrackerApp.mc` | point d'entrée : GPS, minuteur d'une seconde, écran de la phase de l'ouverture |
| `source/commun/Activites.mc` | les cinq familles et les activités (`activiteDeCode`), le parcours de l'ouverture (`Ouverture`), le sport Garmin |
| `source/commun/Enregistreur.mc` | la session : départ, pause, enregistrement, champs du fichier FIT |
| `source/commun/ChoixPause.mc` | ce que fait le haut droit et le choix de la pause en deux appuis, pour tous les sports (calcul pur) |
| `source/commun/Surveillance.mc` | la montre enregistre-t-elle vraiment : quand relancer la session, quand alerter (calcul pur) |
| `source/commun/Depart.mc` | une sortie sans timer enregistrée des deux côtés : même départ, pauses, dernière fin, quand la redire (calcul pur) |
| `source/commun/Liaison.mc`, `source/commun/CadenceEnvoi.mc` | les messages avec le téléphone, par Garmin Connect : fréquence cardiaque, timer, activités, séances et timers (forme côté téléphone : `src/recording/watchTimer.ts`) ; les listes sont redemandées (`q`) tant que leur version (`v`) n'est pas confirmée |
| `source/entrainement/` | le timer de fractionné : calcul (`Minuteur.mc`, les mêmes cas que `src/recording/intervalTimer.ts`), suivi et vibrations, séances et timers reçus (30 au plus de chaque), écran « Timer », son menu et la liste des timers |
| `source/commun/Mouvements.mc` | les mouvements du poignet, bruts à 25 Hz, dans le fichier FIT (voile et surf) |
| `source/commun/Calculs.mc`, `source/voile/Bords.mc`, `source/voile/Vmg.mc`, `source/voile/Voile.mc` | calculs purs, en SI, fenêtres en secondes |
| `source/commun/Boussole.mc`, `source/commun/SaisieVent.mc` | saisie du vent ou des vagues sur une boussole vivante |
| `source/commun/EcranSport.mc`, `source/commun/TrackerVue.mc`, `source/commun/EcranVitesse.mc`, `source/voile/EcransVoile.mc` | « Sport », « Prêt », « Général », « VMG », « Pumping » (apparence seule) |
| `source/commun/Dessin.mc`, `source/commun/EcranCouleur.mc` | palette, polices, textes et tracés communs, logos, heure, repère du vent |
| `source/commun/TrackerBoutons.mc` | boutons de la vue principale, menu de l'application |
| `source/commun/TrackerDemo.mc` | démonstration `(:debug)`, un scénario par annotation |
| `source/commun/TrackerEssais.mc` | essais `(:test)` |
| `captures/` | le menu des familles, vu dans le simulateur (Instinct 3 AMOLED 45 mm) |
| `resources*/` | textes (français par défaut, anglais, espagnol), polices et logos par taille d'écran |
| `montre.mjs`, `montre-capture.ps1`, `montre-mtp.ps1` | l'outil ; `montre.test.mjs`, ses essais |
| `polices.mjs`, `logos.mjs`, `logos-traces.mjs`, `logo-paddle-foil.mjs` | générateurs, à relancer seulement si un dessin ou une taille change ; leurs sorties sont versionnées |

Tous les produits ont un écran rond en couleur. L'Instinct 2, l'Instinct 3 Solar (deux couleurs) et la vívoactive 6 (deux boutons) sont abandonnés, avec leur code et leurs ressources.

## Poste

SDK Connect IQ 9.3.0 et modèles sous `%APPDATA%\Garmin\ConnectIQ` (par le SDK Manager de Garmin), Java 21 dans le PATH. `node montre/montre.mjs etat` dit ce qui manque.

**Clé de signature** : `%USERPROFILE%\gtracker-signing\montre\developer_key.der`, faite pour Gtracker, elle signe aussi cette application. Hors dépôt, jamais versionnée (`montre/.gitignore` écarte `*.der`, `*.pem`, `*.key`), jamais refaite. `TRACKER_MONTRE_CLE` donne un autre chemin, `TRACKER_MONTRE_SDK` un autre SDK.

## Commandes, depuis la racine du dépôt

| Commande | Rôle |
|---|---|
| `node montre/montre.mjs etat` | SDK, produits, clé, Java |
| `… construire [modèle] [--release]` | compile `montre/bin/tracker.prg` ; `--release` : celle de la montre, sans démonstration |
| `… essais [modèle]` | essais Monkey C dans le simulateur ; seul le résumé `PASSED` fait foi |
| `… lancer [modèle] [--demo s] [--ecran e] [--langue l] [--memoire] [--secondes N]` | joue l'application, imprime ses messages |
| `… capture …` | idem, puis image de l'écran dans `montre/bin/captures/` |
| `… installer [modèle]` | construit et copie sur la montre branchée : **jamais sans l'accord de l'utilisateur** |
| `… journaux`, `… sessions [--nombre N]` | recopient les journaux et les `.fit` de la montre dans `montre/bin/` (données réelles, hors de git) |
| `npx vitest run montre/montre.test.mjs` | essais de l'outil |

Sans modèle : le premier du manifeste. `montre/bin/` est ignoré par git.

## Vérifier un changement

1. Les cinq produits compilent en `--release`.
2. Essais Monkey C sur l'Instinct 3 AMOLED et une autre famille d'écran (fēnix 7), essais de l'outil.
3. Captures comparées au pixel : copier `montre/` d'avant dans un dossier temporaire (l'outil construit le dossier où il se trouve), capturer les mêmes scénarios des deux côtés, comparer. Les écrans d'ouverture se comparent tels quels (`--secondes 8`). Les écrans de session changent avec l'instant : figer l'horloge de la même façon dans les deux copies (heure de `heureDeLaMontre`, dates de `Demonstration.maintenant` et d'`Enregistreur`, arrêt de `Demonstration.seconde` après quelques battements). Seul `tenue` reste variable (valeur finale à un ou deux pas près).
4. Une capture trop tôt après un changement de modèle est refusée : allonger `--secondes`.

## L'application aujourd'hui

Parcours : « Sport » (les cinq familles, celle de la dernière session au milieu) → boussole du vent en voile, des vagues en surf, rien ailleurs → « Prêt » → session. L'activité précise se choisit ensuite dans Tracker.

| Famille | Code | Sport Garmin | Saisie | Écrans | Vitesse |
|---|---|---|---|---|---|
| Voile | 9 | voile | vent | « Général », « VMG » | nœuds |
| À pied | 20 | course | — | « Général » | km/h |
| Vélo | 40 | vélo | — | « Général » | km/h |
| Surf | 60 | surf | vagues | « Général » | nœuds |
| Entraînement | 80 | course | — | « Général » | km/h |

Second niveau : les activités de l'utilisateur, envoyées par le téléphone avec leur couleur (`activitesRecues`, gardées dans la mémoire de l'application). L'ouverture commence sur la liste de la dernière famille ; le bas droit remonte aux familles. À l'entraînement, « Prêt » demande d'abord la séance (« sans timer » possible) ; elle part avec la session, ici et au téléphone. La liste d'Entraînement finit par la ligne « Timer » dès que le téléphone a envoyé un timer de muscu : OK ouvre leur liste, et le timer choisi part aussitôt, sans enregistrement sur la montre ni attente du GPS, montré aussi au téléphone, qui enregistre d'office une séance de muscu ; cette ligne n'est pas une activité (ni retenue, ni écrite au fichier). En session à terre, le bas droit ouvre le menu du timer. Un code que la table ne connaît pas se comporte comme la famille de sa plage (`familleDeCode`).

| Moment | Haut droit | Bas droit | Milieu gauche | Bas gauche | Milieu gauche tenu |
|---|---|---|---|---|---|
| « Sport » | OK | quitter | famille précédente | famille suivante | rien |
| Boussole | OK | « sans vent », « sans vagues » ; au menu : annuler | +5° | −5° | fait défiler |
| « Prêt » | démarrer | retour à « Sport » | rien | rien | menu |
| Session en cours | pause, en deux appuis | saisie du vent ou des vagues ; rien à terre | écran précédent | écran suivant | menu |
| Pause | reprendre | menu | écran précédent | écran suivant | menu |

La pause, dans tous les sports et sur tous les écrans : le premier appui ouvre un choix où rien n'est arrêté. Pendant un timer, l'écran de choix (`EcranPause.mc`). Sinon « PAUSE ? » à la place de la vitesse (deux vibrations brèves) : un second appui dans les 4 s met en pause (une vibration), sinon l'écran d'avant revient ; à moins de 0,3 s du précédent, un appui ne compte pas. Le bas droit referme la question ; les autres boutons aussi, en gardant leur action. Démarrer, reprendre et finir restent d'un seul appui.

Une session en cours que la montre n'enregistre pas (départ refusé, ou arrêtée par elle) est relancée toute seule, après 5 s puis sans fin ; si elle ne repart pas, « n'enregistre pas » remplace la vitesse sur tous les écrans, trois longues vibrations le disent, et un seul appui sur le haut droit la relance (sans timer). Jamais une session en pause ou finie.

Sans timer, une session lancée ici part aussi au téléphone, et l'inverse ; pauses et reprises faites à la main se partagent, la plus récente gagne, et chacun finit la sienne. La montre part sans boussole, en gardant le vent ou les vagues déjà retenus sur « Prêt » si l'activité les saisit. « ouvrez Tracker au tél. » ou « le tél. n'enregistre pas » remplace la vitesse 8 s, avec une vibration ; la session d'ici continue. Une sortie finie exprès ici ne repart pas avec le téléphone. Pendant un timer, c'est lui qui relie les deux.

Le menu (`lignesDuMenu`) : direction, l'effacer si elle est connue (à terre, « Retour » à leur place), puis « Quitter » sur « Prêt », « Enregistrer » et « Supprimer » en session ; ces trois ferment l'application. Une application fermée par la montre en pleine session l'enregistre.

| Chiffre | Définition |
|---|---|
| Max sur 30 s | meilleure vitesse tenue 2 s dans les 30 dernières secondes |
| Max bord | le même max, du dernier bord fini (activité de vent), qui le remplace |
| Bord | cap tenu ; fermé quand le cap des 12 dernières secondes s'écarte de 60° du cap moyen (`src/recording/liveLegs.ts`) |
| Distance | intégrale de la vitesse ; un trou de plus de 10 s borné à 1,5 fois la corde |
| VMG | moyenne sur 30 s, affichée dès 10 s et 0,8 m/s ; max tenu 5 s |
| Angle au vent, amure | sur les 10 dernières secondes |
| Heure | celle de la montre, à son format, sur « Général » seulement |

Fichier FIT : sport de Garmin d'après la table (`sportGarmin`), sous-sport générique, et trois champs ajoutés à la session, entiers de 16 bits, 65535 pour inconnu : `activite` (n° 0, le code de la table), `vent` (n° 1), `vagues` (n° 2), d'où ils viennent, en degrés. En voile et en surf, chaque point porte aussi les mouvements du poignet de sa seconde : `accel_x`, `accel_y`, `accel_z` (n° 3 à 5, 25 entiers de 16 bits signés, en millièmes de g, 32767 pour absent) et `accel_lot` (n° 6, compteur de lots : deux points au même lot portent la même seconde) ; une activité reçue du téléphone écrit aussi son identifiant au résumé, en texte (`activite_id`, n° 7) ; environ 550 Ko par heure, que Tracker ne lit pas encore. Codes, jamais réemployés : ceux des familles (plus haut), et ceux des activités de Gtracker, 1 wing, 2 kite, 3 planche à voile, 4 surf, 5 paddle, 6 paddle foil, 7 pumping, 8 surf foil ; puis 10 bateau et 81 fractionné vélo. Plages des activités à venir : voile 10 à 19, à pied 21 à 39, vélo 41 à 59, surf 61 à 79, entraînement 81 à 99. Tracker traduit un code dans `src/library/watchActivities.ts` : y ajouter tout code neuf.
