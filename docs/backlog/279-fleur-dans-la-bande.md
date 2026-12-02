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
