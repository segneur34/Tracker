# Ce qui existe dans Gtracker (état au 04/12/2026)

Lu dans `D:\gong tracker\Gtracker\montre\` (dernier commit montre `373023a`, 27/11 ; des modifications non commitées dans `montre/` au 04/12). Lot 534 « en cours » là-bas, commencé le 24/11. Chemins relatifs à `D:\gong tracker\Gtracker\`.

## Matériel

Montre de l'utilisateur : **Instinct 3 AMOLED 45 mm** (`instinct3amoled45mm`), 390 × 390, sans tactile, cinq boutons, API 6.0, 768 Ko pour une application.

Les huit produits du manifeste (`montre/manifest.xml`) :

| Produit | Famille d'écran | Couleur | Mémoire | API |
|---|---|---|---|---|
| instinct3amoled45mm | round-390x390 | couleur | 768 Ko | 6.0 |
| instinct3amoled50mm | round-416x416 | couleur | 768 Ko | 6.0 |
| instinct3solar45mm | semioctagon-176x176 | 2 couleurs, sous-écran | 128 Ko | 6.0 |
| instinct2 | semioctagon-176x176 | 2 couleurs, sous-écran | 96 Ko | 3.4 |
| fenix7 (et quatix 7) | round-260x260 | couleur | 768 Ko | 5.2 |
| fenix847mm (et quatix 8) | round-454x454 | couleur | 768 Ko | 6.0 |
| fr965 | round-454x454 | couleur | 768 Ko | 5.2 |
| vivoactive6 | round-390x390 + ses ressources | couleur, 2 boutons + tactile | 768 Ko | 6.0 |

Langues : français (défaut, dossier `resources`), anglais, espagnol (jamais vu à l'écran) ; 63 textes chacune, formes courtes par famille d'écran. `minApiLevel` 3.2.0 ; permissions Fit, FitContributor, Positioning, Sensor ; type `watch-app`.

## Le code (`montre/source/`, environ 4 700 lignes hors essais)

| Fichier | Rôle | Pour Tracker |
|---|---|---|
| `GtrackerApp.mc` | point d'entrée : GPS continu, minuteur d'une seconde, un seul dessin par seconde, `onStop` enregistre, `suivreOuverture` | commun |
| `Activites.mc` | table des 8 activités (`switch` qui crée à la demande), classe `Ouverture` (seul endroit qui décide du parcours), `sportGarmin` avec replis `has` | à réorganiser (deux niveaux) |
| `EcranSport.mc` | écran « Sport » : liste en boucle, 3 lignes, titre dans la plus grande police qui tient | commun (sert aussi au menu des familles) |
| `SaisieVent.mc` | boussole vivante (vent ou vagues), relue toutes les 200 ms, défilement au bouton tenu | voile et surf |
| `Boussole.mc` | angles purs, cap lu ou simulé | voile et surf |
| `Enregistreur.mc` | cœur de session : états avant départ, en cours, en pause ; démarrer, pause, enregistrer, supprimer ; champs FIT ; vibrations ; refus de `save()` géré | commun |
| `Calculs.mc` | SI : GPS perdu après 5 s, distance (intégrale de la vitesse, trou borné à 1,5 × corde), max sur 2 s, formats | commun |
| `Bords.mc` | bords en direct, portage de `src/recording/liveLegs.ts` (mêmes seuils), 80 points sur 14 s | voile |
| `Vmg.mc` | VMG : moyenne sur 30 s, max tenu 5 s | voile |
| `Voile.mc` | angle au vent, amure, rose des vents | voile |
| `GtrackerVue.mc` | « Prêt » puis écrans de données en boucle, petits ronds ; `ecransOfferts(activite)` choisit les écrans | commun, écrans par la table |
| `EcranVitesse.mc` | `Gabarit` (places en %), `EcranDonnees` (haut, milieu, trait, bas, titre), écran « Général », écran « Prêt » | commun |
| `EcransVoile.mc` | écran « VMG » ; « Pumping » en apparence seulement (`(:debug)`) | voile |
| `Dessin.mc` | palette, polices (`policeQuiTient`, `ecrireEnGrand`, `ecrireMixte`), tracés (`pointAuCap`, `triangleAuCap`, cœur, sélection) | commun |
| `GtrackerBoutons.mc` | boutons de « Prêt » et de session, menu unique (`Menu2`), confirmation de suppression | commun |
| `GtrackerDemo.mc` | démonstration `(:debug)`, environ 38 scénarios par annotation | à repenser (voir APPLICATION.md) |
| `GtrackerEssais.mc` | 62 essais `(:test)`, 82 Ko | à découper par famille |
| `source-couleur/Famille.mc`, `source-deux-couleurs/Famille.mc` | ce qui diffère par sorte d'écran (constante `DEUX_COULEURS`, logos, repère du vent, pastille, heure), mêmes signatures | commun |

Parcours actuel : « Sport » (dernière activité au milieu) → boussole si l'activité la demande (vent : wing, kite, planche ; vagues : surf, paddle, paddle foil, surf foil) → « Prêt » → session (« Général », puis « VMG » si vent) → menu (appui long du milieu gauche) → « Enregistrer » ou « Supprimer », qui ferment l'application. Trois appuis quand rien ne change.

Activités et codes FIT (jamais réemployés) : 1 Wing, 2 Kite, 3 Planche à voile, 4 Surf, 5 Paddle, 6 Paddle foil, 7 Pumping, 8 Surf foil. Rangement Garmin : windsurf (43), kitesurf (44), surf (38), SUP (37), sous-sport toujours générique.

Fichier FIT : `ActivityRecording.createSession` ; le système écrit les points (GPS, FC, altitude) ; trois champs développeur UINT16 dans le message de session : `activite` (n° 0), `vent` (n° 1), `vagues` (n° 2), 65535 = inconnu. Rangé dans `GARMIN\Activity\aaaa-mm-jj-hh-mm-ss.fit`, envoyé aussi à Garmin Connect.

Calculs du direct : distance ; max sur 30 s (meilleure moyenne de 2 s) ; max du dernier bord ; VMG moyenne 30 s, affichée dès 10 s et 0,8 m/s ; angle au vent et amure sur 10 s. Une pause, un GPS perdu ou un vent changé coupent les fenêtres. Vent calculé : pas fait.

## Taille et mémoire

Programme `--release` au commit `373023a` : Instinct 2 55 724 octets, Instinct 3 Solar 46 892, Instinct 3 AMOLED 45 mm 63 228, 50 mm 66 012, fēnix 7 59 132, fēnix 8 et FR965 62 572, vívoactive 6 58 140.

Mémoire en session sur l'Instinct 2 : environ 64 à 66 Ko sur 91,9 utilisables, soit **25 à 28 Ko de marge**. Sur l'Instinct 3 AMOLED : environ 42 Ko employés sur 763.

Passe d'optimisation (six lots, 25-26/11, sans un pixel déplacé) : Instinct 2 de 58 908 à 55 500 octets. Ce qui a marché : mesures créées au départ seulement, table faite à la demande, un dessin par seconde, une seule fonction par tracé, texte découpé une fois, et surtout **une constante par sorte d'écran posée dans un dossier de sources propre** (`base.sourcePath = source;source-couleur`, `semioctagon-176x176.sourcePath = source;source-deux-couleurs`) : le compilateur écarte les branches mortes. Repères : une fonction à part coûte environ 16 octets ; mesures du vent 5,6 Ko de mémoire, mesures sans vent 1,3 Ko.

Ces efforts ne servaient que les deux Instinct à 96 et 128 Ko. Sur la montre de l'utilisateur, la taille n'est pas un sujet.

## Outil et procédure

Poste : SDK Connect IQ 9.3.0 (API 6.0) et modèles sous `%APPDATA%\Garmin\ConnectIQ` (`Sdks`, `Devices\<modèle>\compiler.json`), SDK Manager 1.0.16, Java 21. Variables pour un autre chemin : `GTRACKER_MONTRE_SDK`, `GTRACKER_MONTRE_CLE`.

Clé de signature : `%USERPROFILE%\gtracker-signing\montre\developer_key.der` (RSA 4096), hors dépôt, jamais versionnée ni refaite (la perdre empêche de mettre à jour une application publiée). Elle peut signer aussi l'application de Tracker tant que rien n'est publié au nom d'un autre.

`montre/montre.mjs` (sans dépendance, lancé depuis la racine du dépôt) :

| Commande | Rôle |
|---|---|
| `etat` | SDK, modèles (mémoire, API), clé, Java |
| `construire [modèle] [--release]` | compile et signe |
| `simulateur` | lance le simulateur et attend son port |
| `lancer [modèle] [--secondes N] [--release] [--memoire] [--demo s] [--ecran …] [--langue …]` | joue l'application, imprime ses messages |
| `capture …` | idem puis image de l'écran (`montre-capture.ps1`), dans `bin/captures/` |
| `essais [modèle]` | essais Monkey C ; seul le résumé PASSED fait foi |
| `installer [modèle]` | `--release` puis copie dans `GARMIN\APPS` (lecteur ou MTP par `montre-mtp.ps1`) |
| `journaux` | recopie `GARMIN\APPS\LOGS` |
| `sessions [--nombre N]` | recopie les `.fit` de la montre dans `bin/sessions` |

Générateurs, sorties versionnées : `polices.mjs` (chiffres Inter compressés, licence `LICENCE-INTER.txt`), `logos.mjs` (depuis `src/components/logos/logoPaths.ts` de Gtracker, que Tracker n'a pas : Tracker a `activityArt.tsx`), `logo-paddle-foil.mjs`. Essais de l'outil : `montre.test.mjs` (74, par vitest).

Vérification d'un lot de montre dans Gtracker : taille `--release` de l'Instinct 2 avant/après, mémoire par `lancer --memoire --demo`, essais sur deux modèles, les huit produits compilés, captures des deux côtés (l'avant depuis `git archive HEAD montre`) identiques au pixel ou ne différant que par des chiffres de l'instant, puis la vérification complète du dépôt. Il manque une commande « tout construire ». Le temps de compilation n'a jamais été mesuré.

## Ce qui marche sur la vraie montre

Version du lot 4 (`e46c282`) installée le 27/11. Validé par l'utilisateur : ouverture, liste « Sport », taille du titre, boussole du vent et des vagues avec l'appui tenu, « Prêt » et retour, départ et pause, menu, « Enregistrer » avec vibration, petits ronds, « max sur 30 s », parcours du paddle et du pumping. Sortie en wing du 27/11 : 1 h 49 sans plantage, trace à 2,6 m médian de celle du téléphone, vitesse à 0,4 nœud près, mêmes manœuvres, FC partout, champs `activite` et `vent` écrits. Pas encore sur la montre : le titre remonté (`78b1421`), le raccourci du bas droit (`373023a`). Jamais vus : l'heure sur « Général », tout autre modèle.

Reste du lot 534 : vent calculé, écran « Balise » et chargement d'un trajet, capteurs bruts (pumping, sauts), choix de la voie de liaison, écran propre au surf (proposition sans réponse : distance de la dernière vague en grand, nombre de vagues).

## Décisions de l'utilisateur sur la montre (`montre/DECISIONS.md` de Gtracker)

Générales, à garder pour Tracker :
- Sur place, la montre fait tout seule (« le plus on fait sans le tel mieux c'est ») ; le téléphone vient en plus.
- Trois écrans au plus par activité, en boucle ; petits ronds au bord gauche (un par écran, plein pour celui montré, aucun s'il n'y en a qu'un) ; le nom de l'écran en titre permanent.
- Le moins d'appuis pour partir (« 2, mieux que 3 ») ; dernière activité au milieu au lancement.
- Tout aux boutons, jamais au doigt. Haut droit : OK, démarrer, pause. Bas droit : retour, quitter, « sans… ». Les deux de gauche : changer d'écran ou d'élément. Milieu gauche tenu : le menu unique (et le défilement rapide, signalé par une flèche qui tourne). Haut gauche : la lumière. Bas gauche tenu : pris par la montre.
- Quitter évident : « Enregistrer » et « Supprimer » ferment l'application ; enregistrer sans passer par la pause ; pas de « Reprendre » au menu ; « Quitter » sur « Prêt ».
- Écrire le plus grand possible (plus grande police du système qui tient, chiffres maison). L'heure sur le premier écran de session. Logos seulement là où ils se lisent.
- Code « le plus performant possible, éviter les doublons, optimiser au plus possible les ressources ».
- Liaison : téléphone-montre de préférence, PC accepté, conforme aux règles de Garmin.
- SI dans les calculs, fenêtres en secondes, conversion à l'affichage.

Propres à la voile et au surf : wing d'abord ; écrans « Général », « VMG » et un troisième (Balise, Pumping ou Sauts) ; VMG non instantanée (30 s) ; « max sur 30 s » puis « max bord » ; vent et vagues saisis sur une boussole vivante, montre à plat, direction d'où ils viennent ; paddle et paddle foil par la boussole des vagues, pumping non ; en session, le bas droit ouvre la saisie de la direction ; au surf, les vitesses ne comptent pas.
