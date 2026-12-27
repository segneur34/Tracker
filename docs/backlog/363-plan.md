# Plan du lot B : 363 et 364, séances et timers sur la montre (écrit le 27/12)

Besoin : `363-seances-montre.md`. Opus/high pour tout. Une session de montre : `docs/montre/PIEGES.md` à lire avant.

## Cause du 363 : ce que le code dit, ce qui reste à prouver

Lu le 27/12 dans le code et dans le SDK de Garmin. Quatre défauts réels, dont aucun n'est encore prouvé comme étant celui vu :

1. **La montre cesse de réclamer trop tôt.** Elle ne demande la liste (`q` à 1, `Liaison.mc`, `envoyer`) que tant qu'elle n'a pas reçu l'heure du téléphone. Or l'heure est rendue par `WatchLink.java` tout seul, la liste par la page. Liste perdue ou page pas prête : l'heure arrive, la montre ne redemande plus jamais de l'ouverture.
2. **Deux messages à la fois.** Le téléphone envoie l'heure, puis la liste, puis parfois le timer, sans attendre. Le SDK ne tient qu'un suivi d'envoi par application (`setSendMessageListener` remplace le précédent) : l'échec du premier est perdu ou mis au compte du suivant.
3. **La liste n'a ni accusé ni répétition**, au contraire du timer : `lastSettings` est retenu même si elle n'est pas arrivée.
4. **Une séance effacée peut rester** : `watchSettingsMessage` met en tête la dernière séance lancée même si elle n'est plus gardée. Et 12 séances au plus partent, sur 30 possibles.

Vraies listes au 26/12 (téléphone et PC, identiques) : « 20X 10-10 », « 20 X 20-20 », « Teste fcmax », « 20 × 0:30 / 0:25 », « Échauffement 10:00 + 10 × 2:00 / 0:45 + Retour au calme 10:00 » ; 3 timers. Départ d'usine : 20 × 10-10, 20-20, 30-30. La quatrième ressemble à un « 30-30 » : la montre avait peut-être une partie de la bonne liste.

**Essai demandé à l'utilisateur (un seul)** : téléphone branché au PC en USB, Tracker ouvert, puis Tracker ouvert sur la montre 30 s ; Claude lit `adb logcat -s TrackerHR` ; l'utilisateur dit les noms de la liste de la montre.
- La liste se met à jour : la montre n'avait simplement jamais trouvé Tracker éveillé, ou perdu le message (1 à 3). Le correctif ci-dessous suffit.
- Un échec d'envoi au journal : défaut 2, même correctif.
- Ni échec ni mise à jour : chercher côté montre (réception, `Storage`) avec une construction qui écrit au journal de la montre, avant de coder.
Sans réponse : passer au lot C, puis revenir. Le correctif reste juste dans tous les cas, mais ne pas écrire « cause trouvée » sans la preuve.

## Étape 1 · 363, la liste arrive toujours

Principe : comme le timer, une photo de l'état, redite jusqu'à accusé.

- **Message `cfg`** : une clé neuve `v`, un entier positif tiré du contenu (activités, séances, timers). Une clé inconnue est ignorée par l'autre version.
- **Montre** (`Liaison.mc`, `SuiviTimer.mc`) : garde `v` avec la liste ; met son `v` dans chaque « h » (0 sans liste) ; tient à part « heure reçue » et « liste reçue pendant cette ouverture », et continue de dire bonjour au rythme lent, `q` à 1, tant que la liste manque ; accuse une liste reçue par un « h » portant le nouveau `v`. Un `cfg` sans `v` (téléphone d'avant) compte comme reçu.
- **Téléphone** (`recording/watchTimer.ts`, `hooks/watchTimer.ts`) : `v` de la montre égal au sien → rien à envoyer ; différent → envoie. Après un changement ici, répète comme le timer (mêmes constantes, bornées) jusqu'à l'accusé. Un « h » sans `v` (montre d'avant) : comme aujourd'hui.
- **`WatchLink.java`** : un envoi à la fois ; le suivant part au retour d'état ou après un délai ; un message plus récent de même sorte remplace celui qui attend ; l'heure passe devant et se calcule **au moment de l'envoi**, jamais à la mise en attente (elle sert à caler les deux horloges : `Horloge.lireTelephone`). Journal : une ligne par `cfg`, avec son état. Tests Java à côté de ceux de `WatchLink`.
- **Contenu** : exactement les séances gardées. La dernière lancée passe en tête si elle est gardée, sinon elle n'y est pas. Bornes à 30 des deux côtés (`MAX_INTERVAL_PRESETS`, `SEANCES_MAX`). Taille sous 16 Ko (limite du SDK) : test avec 30 séances, 30 timers et 24 activités.

Essais : perte de la liste après l'heure → redemandée ; perte après un changement → répétée, puis arrêt à l'accusé ; séance effacée → absente ; montre d'avant et téléphone d'avant ; la vraie liste ci-dessus relue entière par `lireBlocs`.

## Étape 2 · 364, les timers au poignet

**Choix de l'utilisateur (27/12)** : une ligne « Timer » à part dans Entraînement, sous les activités de fractionné ; OK ouvre la liste des timers (nom, durée dessous) ; OK lance tout de suite, sans enregistrement ni attente du GPS ; le timer s'affiche aussi au téléphone.

- **Téléphone → montre** : clé neuve `u` de `cfg`, même forme que `p`, tirée de `intervalSettings.timer` (les deux listes entrent dans `v` ; un changement de l'une ou l'autre fait repartir l'envoi).
- **Montre** : liste gardée sous sa propre clé. `Ouverture.choix` ajoute la ligne « Timer » à la famille Entraînement s'il y a au moins un timer, même sans activité de fractionné reçue ; logo et couleur de la famille. Ce choix n'est **jamais** une activité : ni gardé comme dernière activité, ni écrit au fichier FIT, ni utilisable pour démarrer. Une fois un timer lancé, l'activité redevient la dernière vraie de la famille : c'est elle que prendrait « enregistrer ici ».
- **Lancement** : même chemin que les séances (`SuiviTimer.lancer`, `montrerLeTimer`), timer marqué muscu. Pause, passer, arrêter : ce qui existe. Timer fini ou arrêté sans session : retour à « Sport » par le bas droit ; vérifier qu'on n'y reste pas coincé.
- **Montre → téléphone** : `k` à 1 dans « tm », comme dans l'autre sens. `readWatchMessage` en fait `kind: 'timer'` : le téléphone le montre comme un timer de la page Timer, ne démarre **aucun** enregistrement, et une muscu déjà en cours le reçoit comme un timer lancé ici (`handsOverToRecording`).
- Textes en trois langues, comme les autres.

Essais : la ligne paraît et disparaît avec la liste ; un timer lancé n'enregistre rien d'aucun côté ; démarrer ensuite une session garde une vraie activité ; `k` aller et retour ; un téléphone d'avant ne casse pas.

## Fin du lot

`node montre/montre.mjs essais` sur l'Instinct 3 et la fēnix 7, les cinq modèles compilés en `--release`, deux captures (famille Entraînement avec « Timer », liste des timers). Tests Java. Relecture due (codé par Opus, touche à l'enregistrement). `npm run verif`, banc `fractionne` et `timer`. DECISIONS §5 déjà à jour. Commit « Lots 363 et 364 (à valider, essai 294) ».

Essai 294 (un seul) : APK et application de la montre neuves, Tracker ouvert sur les deux ; créer un timer au téléphone, l'effacer ensuite → il paraît puis disparaît sur la montre ; en lancer un au poignet → il court des deux côtés, rien ne s'enregistre.

## Essai du 27/12, 14 h 29 (application 1.1.27, montre 1.1.26)

- Bluetooth du téléphone allumé à 14:29:04, juste avant l'essai ; la montre s'est reliée à 14:29:05. Éteint, aucune liste ne peut passer : cause possible des jours d'avant, non prouvée.
- Montre ouverte deux fois (premiers « bonjour » à 14:29:11 et 14:29:31). À chaque fois, un premier message suivi de deux envois du téléphone (l'heure, puis la liste, 2 à 3 s plus tard), état rendu et **aucun échec** au journal `TrackerHR`. La liste est donc très probablement arrivée ; le journal ne dit pas lequel des messages un état concerne (défaut 2).
- Réponse de l'utilisateur : la montre affiche bien ses cinq séances. La liste passe donc quand le Bluetooth est allumé et Tracker éveillé des deux côtés ; l'ancienne liste restait faute de liaison réussie depuis. Le Bluetooth éteint est l'explication la plus probable, non prouvée. Pas de défaut côté montre à chercher : l'étape 1 se code telle quelle (liste redemandée, accusée, répétée ; séance effacée retirée ; 30 séances).
