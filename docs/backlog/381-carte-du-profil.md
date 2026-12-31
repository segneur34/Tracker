# 381 · La carte des activités dans le Profil : une vraie carte à la place du dessin

## Où on en est (31/12)
Rien n'est codé. Maquette `carte-horizontale.html` montrée (planches `planche-telephone.png` et `planche-ordinateur.png`). Téléphone : version A, tout en bas, choisie. Ordinateur : version 4, debout, haute comme l'écran, choisie après la planche `planche-ordinateur-2.png` ; sous environ 1400 px de large, la carte rétrécit d'abord un peu (demande de l'utilisateur), et ne passe en bas de page, comme au téléphone, que si cela ne suffit pas. Demandé en plus : en touchant la carte, un bouton vers la planification, à noter pour plus tard si c'est trop long.

Réponses de l'utilisateur (31/12) :
- 3 sorties dessinées sur la carte ;
- téléphone : « le cadre horizontal avec la vraie carte » ;
- ordinateur : essayer la vraie carte couchée contre le bord gauche, pas au milieu, sur maquette.

## Présentations gardées le 28/12, écartées le 31/12
T4 (carte fondue dans la photo de l'en-tête, téléphone), T1 (carte claire debout, téléphone) et P1 (colonne claire au milieu, ordinateur). Écartées dès le 28/12 : logo rond au-dessus de la fleur, bandeau, carte de nuit et « verre » debout, toute la bande en carte, losange du spot préféré, colonne de nuit, photo dans une carte couchée.

## Demandé par l'utilisateur
- L'application calcule elle-même l'endroit où le plus de traces se recoupent, environ une fois par mois.
- Peu de traces, un nombre qui n'augmente pas avec le temps, un peu de chaque activité (toutes ensemble : « gribouillis »).

## Proposé par Claude, pas encore tranché
- Zone : cellules de 25 m, une sortie comptée une fois par cellule, rectangle au plus grand total de recoupements, chaque sport pratiqué pesant autant (un fractionné compte avec la course ou le vélo) (sinon la course repousse la voile au bord).
- Choix des traces : une par sport pratiqué présent, puis celle qui couvre le plus de neuf en restant lisible (longueur rapportée aux cellules traversées).
- Partir des traces réduites déjà gardées (`library/outingTrackStore.ts`), garder l'image, ne rien calculer à l'ouverture du Profil ; sans réseau, traces seules en attendant le fond. Mention « © OpenStreetMap » à placer.

## À régler au lot
- Sort de la tuile actuelle du bas (lot 380), thème sombre, mode économe, téléphone tourné, moins de sorties que de traces voulues.

## Maquettes (hors dépôt : vraies traces et vrai lieu, à ne pas versionner ni mettre en ligne)
`C:\Users\segne\.claude\plans\tuile-carte-activites\` : `moins-de-traces.html` (la dernière, boutons 3, 5, 10, un tiers, toutes), `vertical.html`, `logo-bandeau.html` ; `mk4.mjs` les fabrique et porte les deux calculs d'essai (`zone`, `ranks`).
