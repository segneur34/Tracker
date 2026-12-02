# 279 · La fleur de la racine dans la bande du Profil

Noté le 02/12 (essai 225 du lot 277). Opus/high. Maquettes en images d'abord, aucun code de l'application avant le choix de l'utilisateur.

## Le constat

Depuis le lot 277, la bande du haut du Profil (`components/WelcomeBanner.tsx` et `.css`, photo `assets/accueil/entete-accueil.webp`) porte à droite le carré de la racine (`RootSlot`, `components/ProfileRoot.tsx`). La racine part de ce carré, et la pousse au-dessus du sol (tige, feuilles, fleur, papillon : `components/drawRoot.ts`) se dessine sur la photo, où elle se perd.

Idée de l'utilisateur, avec un croquis (lac et forêt à gauche ; à droite, un cadre blanc à bord noir en forme de montagne, un lac bleu en bas, la fleur jaune sur sa tige verte au milieu) : « dessiner un cadre autour de la fleur, en forme de montagne et de lac […] intégrer mieux le dessin à la photo, passer d'un style photo à dessin sur le côté droit et intégrer de manière claire la fleur ».

## Les quatre propositions (faites le 02/12)

- **A · Fenêtre dessinée** (son idée) : à droite de la bande, un cadre au trait en forme de montagne au-dessus d'un lac ; la photo s'efface en fondu vers ce fond clair ; la fleur pousse sur la rive, la racine descend de là le long du bord droit.
- **B · La photo devient dessin** : le tiers droit de la photo passe peu à peu en dessin au trait de la même vue (lac et forêt), sans cadre ; la fleur s'y lit sur un fond clair et calme.
- **C · Le sol sous la bande** : la photo ne change pas ; sous elle, une petite bande de terre dessinée à droite où la fleur pousse ; la racine part de là.
- **D · Médaillon** : en face de la photo ronde, un médaillon dessiné (montagne et lac) à cheval sur le bas de la photo ; la fleur pousse dedans, la racine sort par le bas.

Recommandation de Claude : A, la plus proche de son idée ; B en variante si le cadre paraît trop dur.

## Décisions à suivre

`docs/DECISIONS.md` §9 (Profil, racine : rien ne change de la règle de pousse ni de la fleur, seulement où et sur quoi elle se dessine) et la DA (CLAUDE.md : variables de `theme/tokens.css`).

## Choix de l'utilisateur (02/12)

- Style : Monet (planches `maquettes-279`, hors dépôt). Sur les premières maquettes, la racine sortait trop loin. Voulu : la partie aérienne monte depuis la racine, au-dessus du cadre « Niveau », et entre dans l'image ; aucune boucle hors de la page.
- Retenu : N1, un mélange de M3 et M5 :
  - seulement le coin bas droit est repeint façon Monet, jusqu'au bord de la bande, avec des nénuphars ; le reste de la photo est intact ;
  - le bord de la zone peinte est fondu comme en M3, pas net ;
  - la tige sort de l'eau, et le départ de la racine vers la tige est continu (même vert, épaisseur qui s'affine) ;
  - fleur rose comme un nymphéa, tige plus haute qu'avant : montrées sur N1 et retenues avec lui.
- La fleur est à préparer à chaque étape de sa pousse.
- Le papillon est remplacé par une libellule ou une demoiselle, assez foncée pour trancher sur le décor. Cela change la décision du papillon monarque du 06/11 (DECISIONS §9), à reporter à la passe doc.
- Pour la vraie version : la zone peinte est une image toute faite (fichier .webp, sans calcul au téléphone). La tige effilée va dans `drawRoot.ts` (`drawSprout`), le départ et le premier tronçon dans `rootPath.ts` (`rootRoute`), et le banc `racine.mjs` est à revoir.

## Brief du lot (02/12) · Opus/high, plan d'abord

Maquettes validées, à tenir pour référence. Elles sont gardées sur la branche locale `maquettes-279`, copie `.claude/worktrees/maquettes-279`, jamais à fusionner :
- images dans `maquettes-279/` : `N1-final.png` (vue entière), `etapes-ajustees.png` et `etapes.png` (étapes de la fleur), `M3.png` (bord fondu voulu), `E7.png` (à corriger) ;
- code de maquette : `src/components/M279Paint.tsx` (moteur de peinture touche par touche), `M279Scene.tsx`, `M279Art.tsx`, `M279.css`, `src/maquette279.ts`, et les retouches de `rootPath.ts`, `drawRoot.ts`, `ProfileRoot.tsx` et `WelcomeBanner.tsx` (`git -C .claude/worktrees/maquettes-279 diff main`).

À faire, d'après N1 :
1. **Coin peint.**
   - Le coin bas droit de la bande du Profil (`WelcomeBanner`) est repeint façon Monet, avec des nénuphars. Il fait environ 170 × 150 px à 390 px de large, est plein dans le coin, touche le bord droit et le bas de la bande, et se fond dans la photo sans bord net (comme M3).
   - La peinture se fait une fois, hors de l'application : un script dans `outils/` repris de `M279Paint`, qui produit un `.webp` (clair et sombre si le rendu sombre le demande).
   - Elle est posée par-dessus la photo et calée sur son recadrage, par la même règle de taille et de position que l'image de fond. Aucun calcul de peinture au téléphone.
   - Téléphone tourné (bande basse) et ordinateur sont à traiter : le coin reste dans le coin.
2. **Racine et tige** (`core/rootPath.ts`, `rootRoute` ; `components/drawRoot.ts`, `drawSprout`) :
   - la racine longe le haut du cadre « Niveau » puis entre dans l'image ; aucune boucle hors de la page ;
   - la partie aérienne sort de l'eau peinte, avec un voile d'eau au pied et deux ronds dans l'eau ;
   - la tige prolonge la racine : même vert, même liseré, épaisseur qui s'affine jusqu'à la fleur ;
   - la hauteur de tige de N1 (1,5 fois l'actuelle) est retenue ;
   - point de départ en paramètre, pas en dur.
3. **Fleur** :
   - rose comme un nymphéa, par les variables `--root-flower*` ;
   - ajustements validés : bouton ×1,6 ; fleur ×1,3 à l'objectif, retombant à ×1 à deux fois l'objectif ; feuilles bordées du liseré foncé ;
   - le reste de la règle de pousse (§9 de DECISIONS) est inchangé.
4. **Libellule à la place du papillon** :
   - vue de dessus, corps bleu nuit (#141d36), reflet bleu, quatre ailes translucides à nervures sombres, environ 16 px ;
   - à 4,6 fois l'objectif, en vol à côté de la fleur ;
   - à 5 fois, posée SUR la fleur, sur ses pétales, bien visible, et non sur la tige comme dans `E7.png` (retour de l'utilisateur) ;
   - plus belle que celle des maquettes (retour de l'utilisateur, 02/12), qui fait schématique :
     - corps fin et segmenté, effilé vers la queue, thorax plus épais ;
     - grands yeux ronds aux reflets ;
     - ailes longues et étroites, légèrement irisées (bleu, vert, une pointe de violet), nervures fines et tache sombre au bout ;
     - un léger reflet de lumière ;
     - dessin soigné à l'agrandissement (×4) comme à la taille réelle ;
     - montrer deux ou trois propositions en image avant de la figer ;
   - trois libellules dessinées le 02/12 (branche `maquettes-279`, commit aecc158, planche `maquettes-279/libellules.png` gardée hors dépôt) : L1 bleu nuit métallique, L2 demoiselle émeraude (ailes repliées une fois posée), L3 noire à anneaux turquoise ; choix de l'utilisateur le 02/12 (Q81) : L2, la demoiselle émeraude ; posée, ailes repliées le long du corps, elle ne fait plus qu'un trait vert foncé sur la fleur : la garder lisible (ailes à peine entrouvertes, ou reflet plus marqué) sans trahir l'allure d'une demoiselle ; code prêt à reprendre dans `src/components/dragonflies.ts` de la copie (`drawDragonfly`, `DRAGONFLY_LOOKS`), placement posé `top + (6,5 k ; −3 k)`, angle −0,3, en vol `BUTTERFLY_BESIDE + (1 ; −2) k`, angle −0,5 ;
   - `drawDragonfly` remplace `drawButterfly` et ses formes ;
   - couleurs `--root-dragonfly*` dans `tokens.css`, avec le thème sombre ;
   - le mot « papillon » devient « libellule » dans la bulle (`ProfileRoot.tsx`, `flowerText`).
5. **Banc** : `racine.mjs` (repérer la libellule par la couleur de son corps), `profil`, `racine-periodes`, `niveau`, `tailles`. Captures à 390 × 844 aux huit étapes, à comparer aux maquettes.

Décisions à suivre : DECISIONS §9 (le papillon monarque du 06/11 devient la libellule ; à reporter à la passe doc) et DA de CLAUDE.md (variables de `theme/tokens.css`).
