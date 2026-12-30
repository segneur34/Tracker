# 381 · La carte des activités dans le Profil : une vraie carte à la place du dessin

## Où on en est (28/12)
Rien n'est codé. L'utilisateur a vu quatre séries de maquettes, hésite encore et y réfléchit ; il garde trois présentations. Lui redemander son choix avant tout code. La trace du dessin qui n'allait pas (retour du 27/12) devient sans objet si la vraie carte remplace le dessin.

## Gardées par l'utilisateur
- **T4, téléphone** : carte fondue dans la photo de la bande d'en-tête, sans cadre, à gauche, dissoute vers la droite ; fond de nuit, traces claires ; le coin de la fleur reste.
- **T1, téléphone** : carte claire debout, du « TRA » du logo jusqu'à la photo ronde, qui est dedans.
- **P1, ordinateur** : colonne verticale claire au milieu, entre les chiffres et la répartition, la charge et l'année.

Écartées pour l'instant : logo rond au-dessus de la fleur, bandeau, carte de nuit et « verre » debout, toute la bande en carte, losange du spot préféré, colonne de nuit, photo dans une carte couchée.

## Demandé par l'utilisateur
- L'application calcule elle-même l'endroit où le plus de traces se recoupent, environ une fois par mois.
- Peu de traces, un nombre qui n'augmente pas avec le temps, un peu de chaque activité (toutes ensemble : « gribouillis »).

## Proposé par Claude, pas encore tranché
- Nombre de traces : 3, 5 ou 10 ; conseil 5. « Un tiers » déconseillé, il grossit avec le temps.
- Conseil : T4 avec un petit bouton « Carte » (sinon on ne devine pas qu'elle se touche), et P1.
- Zone : cellules de 25 m, une sortie comptée une fois par cellule, rectangle au plus grand total de recoupements, chaque famille pesant autant (sinon la course repousse la voile au bord).
- Choix des traces : une par famille présente, puis celle qui couvre le plus de neuf en restant lisible (longueur rapportée aux cellules traversées).
- Partir des traces réduites déjà gardées (`library/outingTrackStore.ts`), garder l'image, ne rien calculer à l'ouverture du Profil ; sans réseau, traces seules en attendant le fond. Mention « © OpenStreetMap » à placer.

## À régler au lot
- T1 : la photo couvre la moitié de la carte ; deux gestes voisins (carte, photo).
- P1 : les quatre cadres perdent environ 13 % de largeur ; la racine passe aujourd'hui entre les colonnes, chemin à revoir (`ROOT_CARDS`, `core/rootPath.ts`).
- Sort de la tuile actuelle du bas (lot 380), thème sombre, mode économe, téléphone tourné, moins de sorties que de traces voulues.

## Maquettes (hors dépôt : vraies traces et vrai lieu, à ne pas versionner ni mettre en ligne)
`C:\Users\segne\.claude\plans\tuile-carte-activites\` : `moins-de-traces.html` (la dernière, boutons 3, 5, 10, un tiers, toutes), `vertical.html`, `logo-bandeau.html` ; `mk4.mjs` les fabrique et porte les deux calculs d'essai (`zone`, `ranks`).
