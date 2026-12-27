# 365, 366, 367 · Installer Tracker sur un nouveau PC

## Tel que noté (27/12)

« Je viens d'essayer d'installer Tracker sur un nouveau PC et ça a été un petit peu long pour différentes raisons,
notamment des questions de sélection de dossiers pour la synchronisation où il n'y avait pas l'autorisation, des
questions de synchronisation de dossiers où il n'y avait pas les autorisations non plus pour faire les sauvegardes et
beaucoup de clics à faire pour réussir à obtenir les bonnes choses. Il faut que quand on installe sur un nouveau PC,
il propose automatiquement de connecter un téléphone, donc avec un petit pop-up qui apparaît pour faciliter la
connexion. Et surtout, il faut que ce soit plus simple d'installer sur un nouveau PC. Donc je te demande de regarder un
peu le fonctionnement et d'optimiser tout ça. Je sais que, par exemple, dans Program File, ça marche pas parce qu'il
n'y a pas les autorisations. Mais voilà, il y a ça. Et aussi, si on sélectionne un nouveau dossier, il ne recrée pas un
dossier tracker automatiquement dedans. Il faut créer un dossier tracker, et donc ça, il faut que ce ne soit pas le
cas. Il faut que quand je sélectionne un dossier, il crée automatiquement le dossier tracker, ça n'existe pas. Enfin,
ce genre de protocoles qui font qu'une installation se passe bien et agréablement. »

Lu comme : quand on choisit un dossier et que « Tracker » n'y existe pas, l'application le crée dedans.

## Aujourd'hui (vérifié dans le code le 27/12)

- `shouldDescendIntoMemory` (`src/platform/memoryFolder.ts`) ne descend dans `Tracker` que s'il existe déjà : tout
  autre dossier choisi devient la mémoire tel quel (PC, téléphone et navigateur). Un test fige ce comportement.
- Programme Windows (`bureau/memoire.ts`, `choisir` et `adopter`) : le dossier choisi est seulement lu (`readdir`),
  jamais essayé en écriture ; un dossier existant sous Program Files peut donc être retenu et n'échouer qu'ensuite.
- Dossier des copies de sécurité (`bureau/copieSecurite.ts`, `SafetyCopyFolderSetting`) : `Documents\Tracker-copies`
  par défaut, demandé à la première synchronisation. L'écriture n'y est pas essayée au choix (à confirmer au plan).
- Aucun accueil au premier lancement du PC : la carte « Mémoire » des bibliothèques propose le dossier ; relier le
  téléphone est dans Réglages › Connexion (`WirelessPhoneCard`), puis le pare-feu de Windows, puis « Synchroniser »
  et son écran de départ.

## Voulu

- 365 : dossier choisi sans mémoire dedans → `Tracker` créé dedans et pris comme mémoire, et le chemin final dit.
  Une mémoire désignée directement (`tracker.json` ou `sessions/`) reste telle quelle, les sous-dossiers d'une
  mémoire restent refusés. Ne pas descendre une mémoire déjà retenue avant le changement.
- 366 : écriture essayée au choix d'un dossier (mémoire et copies) ; refus immédiat en mots simples avec le dossier
  conseillé en un bouton.
- 367 : au premier lancement du PC, une fenêtre guidée : 1) dossier (un bouton), 2) « Relier mon téléphone » avec le
  code, le pare-feu au passage, 3) première synchronisation. Chaque étape peut être passée. Maquette avant le code.

## 368 · La copie de sécurité de la première synchronisation

### Tel que noté (27/12)

« Je me rends compte actuellement que la sauvegarde de sécurité n'a pas fonctionné au premier essai. Donc, deux
options, soit on arrive à la faire de façon plus fluide, et plus ou moins automatique, soit on la supprime peut-être
tout court. Et l'autre truc, c'est que ça met 10 ans à se faire. Donc là, genre ça a mis plus de 50 secondes à ne pas
marcher sur l'autre PC. Je viens de relancer le test. Mais il faut que ça fonctionne, il ne faut pas que ce soit si dur
de connecter les deux. Même si par contre la connexion téléphone PC s'est faite facilement. Peut-être que le chemin
n'est pas optimal, mais en tout cas s'il y a un pop-up qui arrive au démarrage du premier lancement, ça devrait être
plus » (phrase coupée ; lue comme : plus simple, voir 367).

### Aujourd'hui (27/12)

- `copieSecurite` (`bureau/copieSecurite.ts`) copie les deux mémoires ENTIÈRES, fichier par fichier ; un seul fichier
  illisible fait tout échouer et la synchronisation n'a pas lieu.
- Le dossier du téléphone de l'utilisateur pèse 210 Mo (346 fichiers, 205 Mo dans `sessions/`), relevé le 27/12.
- Cause de l'échec sur l'autre PC : non connue, le message affiché n'a pas été relevé.
- La liaison téléphone et PC, elle, s'est faite facilement.
- Précisé par l'utilisateur le 27/12, en cours de travail : « à chaque fois qu'il a lancé la synchronisation, […] il m'a
  imposé de faire une copie de sauvegarde. Copie qui n'a jamais été finie. Parce qu'à chaque fois le téléphone s'est coupé
  et du coup ça a créé des dossiers copies incomplètes. » Cause retenue : le téléphone se met en veille pendant la copie
  (369), qui repart de zéro à chaque essai et laisse à chaque fois un dossier « incomplète » jusqu'à 210 Mo.

### Voulu

Fluide et presque automatique, ou supprimée. Proposition à valider au plan : aucune copie quand la mémoire du PC est
vide (cas d'un PC neuf : vérifier que la synchronisation ne peut alors rien effacer ni remplacer au téléphone) ; sinon,
une copie sans les captures de capteurs, qui n'arrête pas la synchronisation pour un seul fichier sans le dire.

Choisi le 27/12 : « seulement si utile » (aucune copie sur un PC neuf sans sortie ; sinon copie allégée et automatique).

## 369 · Le téléphone se verrouille pendant une longue synchronisation

### Tel que noté (27/12)

« Encore un problème à noter dans les to-do. Le truc c'est que quand la synchronisation est longue, le téléphone se
verrouille et donc on perd l'application. Et je pense que ça ne doit pas aider. Et donc à mon avis là-dessus il faut
travailler un truc, c'est que tant que c'est en train de synchroniser, il faut que l'application tracker reste ouverte
sur l'écran. Donc un peu comme quand on utilise à vélo par exemple. Donc là-dessus il faut faire un truc aussi. »

### Aujourd'hui (vérifié dans le code le 27/12)

- L'écran est déjà tenu allumé pendant un échange (`holdScreenDuringExchange`, `hooks/useComputerLink.ts`), mais
  seulement 30 s après la dernière demande de l'ordinateur (`EXCHANGE_SCREEN_ON_MS`, `library/computerLink.ts` ;
  le `ping` ne compte pas). La liaison se ferme quand l'écran s'éteint.
- Piste à confirmer : toute pause de plus de 30 s côté ordinateur (copie de sa propre mémoire, calcul, question ou
  écran de départ qui attend un clic) rend l'écran à la veille. Cela peut avoir causé l'échec de la copie (368).

### Voulu

Du début à la fin d'une synchronisation, l'écran du téléphone reste allumé sur Tracker, silences de l'ordinateur
compris : l'ordinateur dit quand elle commence et quand elle finit (garde-fou de durée si la liaison tombe), et le
téléphone affiche qu'une synchronisation est en cours. Limite : un téléphone verrouillé à la main, ou Tracker quitté,
ne peut pas être rouvert par l'ordinateur ; la fenêtre du PC le dit alors.

## 367 · Maquette

Acceptée par l'utilisateur le 27/12 (« la maquette me va, tu peux coder la fenêtre guidée ») : `docs/backlog/367-maquette.html`, textes et enchaînement compris ; les nombres et le nom du téléphone y sont inventés, et les boutons « (maquette) » n'existent pas.
