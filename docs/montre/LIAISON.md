# Le lien montre ↔ téléphone ↔ PC

Sources : `D:\gong tracker\Gtracker\docs\backlog\534-montre-recherches.md` (sections 3 et 6), `D:\gong tracker\atelier\essai-liaison-montre\` (banc jetable : `android/…/LiaisonCiq.java`, `ServeurService.java`, `montre/source/Liaison.mc`), `montre/DECISIONS.md` de Gtracker (essais des 26 et 27/11). Essais faits sur **un seul couple** : Instinct 3 AMOLED 45 mm, téléphone Xiaomi sous Android 16, Garmin Connect 5.31.1.

## Les voies

### 1. Bibliothèque officielle de Garmin (messages)

Montre : `Communications.transmit`, `registerForPhoneAppMessages`. Téléphone : `com.garmin.connectiq:ciq-companion-app-sdk:2.4.0@aar`, `sendMessage`, `registerForAppEvents`. Les messages (dictionnaires, listes) passent par Garmin Connect.

- Téléphone → montre (26/11) : marche. Réponse en 1,5 s, trajet de 20 balises (885 caractères) en 4 s, aussi sans Internet.
- Montre → téléphone (27/11, mode ordinaire) : marche, accusé rendu en 816 ms ; 11 s quand l'application du téléphone est derrière une autre. Les plantages du 26/11 venaient d'une bibliothèque manquante : **le SDK 2.4.0 contient du Kotlin sans déclarer `kotlin-stdlib`** (`NoClassDefFoundError kotlin.jvm.internal.Intrinsics`).
- Mode « service lié » de la 2.4.0 : la montre croit avoir envoyé, rien n'arrive (défaut CIQQA-4631, reconnu par Garmin le 12/08/2026, non corrigé). Ne pas l'employer.
- `transmit` ne dit que « parti » : tout accusé est à coder soi-même.
- Pas essayé : écran éteint, longue attente, montre → téléphone sans Internet.

**Ce que Tracker en fait** (forme des messages en tête de `montre/source/commun/Liaison.mc` et de `src/recording/watchTimer.ts`) :
- le SDK Android ne suit qu'un envoi par application : de deux envois simultanés, l'état du premier est perdu ou mis au compte du second. `WatchOutbox.java` envoie donc un message à la fois, l'heure devant, calculée au moment où elle part ; un message plus récent de même sorte remplace celui qui attend ;
- les listes (`cfg` : `a` les activités, `p` les séances de fractionné, `u` les timers, 30 au plus de chaque) portent une version `v` tirée de leur contenu : la montre la redit dans son « bonjour » et les redemande tant qu'elle n'a pas les bonnes, le téléphone les redit jusqu'à l'accusé, dans la limite de 16 Ko par message ;
- essai du 27/12 (application 1.1.27, montre 1.1.26, avant ces changements) : les cinq séances arrivent avec le Bluetooth allumé et Tracker ouvert des deux côtés ; éteint, rien ne passe (cause probable de la liste restée ancienne, non prouvée).

### 2. La montre interroge un serveur du téléphone (`makeWebRequest` vers `http://127.0.0.1:8765`)

Le téléphone tient un petit serveur sur son adresse locale, dans un service au premier plan ; Garmin Connect relaie les requêtes de la montre. C'est toujours la montre qui demande.

- HTTP accepté (pas d'erreur -1001).
- `GET` du trajet (931 octets) : 0,3 à 0,7 s. `POST` de 1 à 64 Ko : tous rendus, 64 Ko (1 872 points simulés) en 0,8 s ; **la limite de taille n'a pas été atteinte**.
- Écran du téléphone éteint depuis 30 s : 0,7 s. Sans Internet : `GET` en 0,3 s, un `POST` d'1 Ko en 6,5 s.
- 26/11, application derrière une autre : le Xiaomi l'a figée, la montre a reçu un délai dépassé (-2) après 18 à 21 s. 27/11, sur batterie : pas de gel, 6,7 s au premier appel puis 0,5 s.
- Rien de cela n'est documenté par Garmin, et Garmin Connect a déjà cassé l'accès local plusieurs fois (versions 4.20, 4.40, 4.57, 5.8), en refusant une fois de le rétablir (« not a documented requirement »).

### 3. Le fichier FIT

- La session de notre application est un FIT d'activité ordinaire, dans `GARMIN\Activity`, que Garmin Connect synchronise. **L'application de la montre ne peut pas le relire.**
- Câble au PC (MTP, sans lettre de lecteur) : prouvé par `montre/montre-mtp.ps1` de Gtracker (`Shell.Application`). Rien encore dans le programme Windows de Tracker (`bureau/`).
- Câble OTG au téléphone : non essayé.
- Garmin Connect : l'application Android n'exporte pas l'original ; le site oui, à la main. Les API de Garmin sont réservées aux partenaires (serveur HTTPS public, accord écrit) : écartées.
- Health Connect : ni tracé ni champs propres. Inutile.

### 4. La FC diffusée par la montre

Tracker lit déjà une montre qui diffuse sa FC comme une ceinture (`src/platform/heartRate.ts`, lot 198). Le 27/11, la diffusion s'est coupée au bout de 20 s, sans doute à l'ouverture de notre application de montre : **les deux usages s'excluent** (confirmé le 25/12 : aucune mesure sur une wing de 45 min, toutes avec le profil Course de Garmin). Aucune application de montre ne peut s'annoncer comme une ceinture. Depuis le lot 348, l'application envoie donc sa FC par la voie 1, une mesure par seconde au plus, un message à la fois (`montre/source/commun/Liaison.mc`, au rythme de `CadenceEnvoi.mc` : `{t: "fc", b: bpm, s: secondes depuis 1970}`), et `WatchLink.java` la remet à `HeartRatePlugin.java`, qui la livre comme celle de la diffusion si l'appareil choisi est cette montre. Pas encore vu au téléphone : écran éteint, longue sortie, batterie. Sans cette voie, la FC d'une sortie enregistrée par les deux passe donc par le fichier (élément 538 de Gtracker : recopier la FC de la montre dans la session du téléphone, à la fin).

## Architecture proposée

Un seul protocole (messages JSON versionnés : type, identifiant, numéro de morceau), porté par deux transports interchangeables, plus le câble. Une casse de Garmin sur l'un ne coupe pas tout.

**Téléphone → montre** (activités de l'utilisateur, unités, seuils utiles au direct, zones de FC, séances de fractionné, trajets et balises) :
- d'abord `sendMessage` (il pousse sans que la montre demande) ;
- en secours, `GET` sur 127.0.0.1 à l'ouverture de l'application de montre ;
- volumes petits (1 à 2 Ko pour 20 balises), gardés sur la montre dans `Application.Storage`.

**Montre → téléphone** :
- fin de session : `POST` par morceaux de 16 à 32 Ko ; la réponse sert d'accusé ; un identifiant de session rend l'envoi rejouable sans doublon ; la montre garde tout jusqu'à l'accusé et réessaie à l'ouverture suivante ;
- petits événements (« session prête », jeton) : `transmit` ;
- le câble au PC reste la voie sûre, qui lit le vrai FIT.

**La montre doit garder sa propre copie de la session** (temps, position, vitesse, FC à 1 Hz, plus les événements : sauts, vagues, repères), puisqu'elle ne relit pas son FIT. Avantage : cette copie échappe à l'enregistrement « intelligent ». Coût à mesurer : 2 h à 1 Hz = 7 200 points, de 100 à 150 Ko en binaire compact, bien plus en JSON ; limites de `Application.Storage` non vérifiées (le web cite 8 Ko par clé et 128 Ko au total, ou 32 Ko par valeur selon la documentation). **À mesurer sur la montre avant de coder la voie.**

**Le direct** (FC ou position vers le téléphone pendant la sortie) : seulement s'il sert ; le téléphone enregistre déjà lui-même, et chaque aller-retour coûte 0,2 à 2 s et de la batterie de la montre.

## Côté Tracker

**Lecture du FIT** (`src/core/fitParser.ts`, `src/library/fitToGpx.ts`) :
- lire les messages développeur (`developer_data_id` 207, `field_description` 206, puis les valeurs), sautés aujourd'hui (vers la ligne 230 du lecteur) ;
- `sub_sport` et message 160 (`gps_metadata`, vitesse sans position, environ un par seconde) ;
- vent et vagues saisis dans la fiche (`library/record.ts`), pas dans le GPX ;
- correspondance code de la montre → identifiant d'activité de Tracker (les activités ne sont jamais en dur dans Tracker : la table vit côté téléphone, codes stables) ;
- une session reçue par la liaison (JSON compact) se convertit en GPX par le même chemin que `fitToGpx` : pas de second format.

**Application Android** (règle 12 de CLAUDE.md : tout passe par `src/platform/`) :
- un greffon natif (`WatchLinkPlugin.java`) et `src/platform/watch.ts` ; briques du banc à reprendre : `LiaisonCiq.java` (217 lignes), `ServeurService.java` (216 lignes, sans dépendance) ;
- Tracker n'a aucun serveur local aujourd'hui : `ComputerLinkPlugin` est client du PC ; reprendre ses habitudes (jeton, liste blanche, fichiers provisoires, pas d'écriture pendant un enregistrement) ;
- dépendances : l'AAR de Garmin et **`org.jetbrains.kotlin:kotlin-stdlib`** (à vérifier par `gradlew :app:dependencies` : androidx l'apporte peut-être déjà ; sinon 1,5 à 2 Mo avant réduction) ; taille réelle sur l'APK non mesurée ;
- service au premier plan : Tracker a déjà `FOREGROUND_SERVICE_SPECIAL_USE` (compteur d'intervalles), `POST_NOTIFICATIONS`, `INTERNET` ; depuis Android 12 un tel service ne démarre pas depuis l'arrière-plan : le serveur ne vit que si Tracker a été ouvert ou enregistre (pendant un enregistrement, le loger dans `RecordingService`) ; la montre attend et réessaie ;
- visibilité du paquet `com.garmin.android.apps.connectmobile` (`<queries>`) : à vérifier dans le manifeste fusionné ;
- aucune autorisation Bluetooth (Garmin Connect parle à la montre) ;
- Xiaomi : batterie « aucune restriction » et démarrage automatique, comme pour l'enregistrement.

**Programme Windows** (`bureau/`) : porter la logique de `montre-mtp.ps1` (lister et recopier `GARMIN\Activity`, copie asynchrone à surveiller), puis l'import des FIT dans le dossier mémoire. Piège : montre en mode « Garmin » plutôt que « MTP ».

## Les activités natives de Garmin (Course, Vélo…) : les ramener sans geste

Demande du 04/12 : l'utilisateur garde aussi les profils natifs de la montre, et veut que leurs sessions arrivent automatiquement. Aucune des voies ci-dessus ne lit un fichier natif (Garmin ne le donne à aucune application de montre, ses API sont réservées aux partenaires). Restent :

1. **Le programme Windows à la recharge** : la montre branchée au PC, ses nouveaux fichiers de `GARMIN\Activity` sont importés seuls. Sûr, sans dépendre de Garmin Connect ; demande de recharger sur le PC.
2. **Un champ de données Tracker dans le profil natif** (type `datafield` de Connect IQ), ajouté une fois sur la montre : il tourne dans l'activité de Garmin, reçoit les mêmes positions, peut montrer des chiffres de Tracker, écrire ses champs dans le fichier natif, et garder une copie de la trace. À vérifier par un essai jetable : un champ de données peut-il garder assez de données (`Application.Storage`), lancer un envoi au téléphone (service d'arrière-plan, `makeWebRequest`) et à quel rythme (le web cite un réveil toutes les 5 min au plus) ? Mémoire : 128 Ko pour un champ de données sur l'Instinct 3 AMOLED, 64 Ko pour son arrière-plan. Les fēnix 8 limitent à 2 champs tiers par profil.
3. **Le câble OTG au téléphone** : non essayé, inégal selon les téléphones.

À défaut, la voie manuelle actuelle reste : « Ouvrir avec Tracker » d'un fichier exporté du site Garmin Connect.

## À essayer avant de bâtir

Essais longs : écran du téléphone éteint plusieurs minutes, Tracker fermé puis rouvert, Xiaomi avec et sans réglage de batterie ; une vraie session envoyée (pas des points simulés) ; au-delà de 64 Ko ; capacité de `Application.Storage` sur l'Instinct 3 AMOLED.
