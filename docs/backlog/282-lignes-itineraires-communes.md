# 282 · Lignes d'itinéraires faites comme les lignes de sessions

Noté le 02/12 (retour sur l'essai 226 du lot 270). Opus/medium.

Tel que noté : « pourquoi ils n'ont pas le même format que sur les analyses de session ? Il doit y avoir une duplication de code, il faut reprendre le même code ».

## Constat

- La vignette est déjà dessinée par la même pièce (`components/drawTrackPreview.ts`, cadre `components/TrackPreviewFrame.tsx`).
- Mais la ligne d'itinéraire a sa propre mise en page (`components/RouteList.tsx`, classes `route-list__*`, « Partir » et « … » sous le texte) alors que la ligne de session est `lib-row` (`pages/SessionLibrary.tsx`, `SessionRow` autour de la ligne 487 : nom, icône et activité, date, chiffres, vignette à droite, actions).
- La préparation de l'image est recopiée : l'effet de `components/RoutePreviewMap.tsx` et celui de `SessionPreviewMap` (`pages/SessionLibrary.tsx`) font la même chose (approche de l'écran, cache d'images, image d'attente, abandon).

## Voulu

- Une seule pièce de ligne de liste, sortie de `SessionLibrary` (nom, ligne d'en-tête avec icône, sous-titre, chiffres, vignette à droite, zone d'actions), dont se servent la bibliothèque et `RouteList` ; une ligne d'itinéraire a alors la même allure qu'une ligne de session : nom, activité, chiffres (distance, D+ s'il y en a), vignette à droite, mêmes tailles et mêmes marges ; ses boutons « Partir » et « … » prennent la place des actions d'une session.
- Un seul hook (ou une seule fonction) pour préparer l'image d'une vignette carte, utilisé par `SessionPreviewMap` et `RoutePreviewMap` ; ce qui diffère (couleur du tracé, balises, image gardée d'un lancement à l'autre pour les sessions seulement) passe en paramètres.
- Lignes de session strictement inchangées (même texte de page, mêmes classes ou leur équivalent, même comportement) ; les itinéraires gardent tri, onglets d'activité, menu « … », vues « Planifiées » des bibliothèques.

## Décisions à suivre

`docs/DECISIONS.md` §7 (Planification et itinéraires) et §8 (Mémoire et fichiers : vignettes). CLAUDE.md : ce qui devient commun à deux modules va dans une pièce partagée.

## Vérifications

`node outils/verif.mjs --rapide`. Banc à rejouer par l'orchestrateur : les scripts de la bibliothèque et d'Itinéraires (à nommer dans le rapport ; neutralité stricte côté sessions).
