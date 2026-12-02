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
