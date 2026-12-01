# 270 · Aperçus des parcours dans la liste des itinéraires planifiés

Opus/medium. Noté le 29/11, précisé : aujourd'hui la liste des itinéraires (`/itineraires`, `pages/RoutesPage.tsx`, et les vues « Planifiées » des bibliothèques Voile, Course, Vélo et Surf si elles reprennent la même liste) n'en montre aucun aperçu.

## Voulu

- Une petite carte du tracé par ligne, comme les vignettes des sessions de la bibliothèque (`pages/SessionLibrary.tsx`, `components/drawTrackPreview.ts`) : même pièce de dessin, même taille et même place dans la ligne, pas une copie.
- Le tracé d'un itinéraire garde le bleu de la planification (CLAUDE.md : « le tracé de la planification son bleu »), pas la couleur de vitesse ; un parcours de balises (voile, surf) montre ses balises reliées en ligne droite, comme sur sa carte.
- **Léger** (lien avec l'idée 272, vignettes lentes à paraître sur le téléphone) : ne dessiner que les lignes visibles ou proches (même mécanisme que la bibliothèque si elle en a un), sur un tracé simplifié ; aucun calcul refait à chaque rendu (mémo par itinéraire et version de son tracé) ; aucun appel réseau neuf. Si les vignettes des sessions ont un fond de carte, faire de même via `BaseTileLayer` et le cache des tuiles ; sinon pas de fond.
- Rien d'autre ne change dans la liste (tris, onglets d'activité, menu « … »).

## Décisions à suivre

`docs/DECISIONS.md` §7 (Planification et itinéraires) et §8 (Mémoire et fichiers : vignettes, fond des cartes). Ne pas toucher à `docs/`.

## Vérifications

Calcul pur (simplification, emprise) testé s'il est neuf. `node outils/verif.mjs --rapide`. Banc à rejouer par l'orchestrateur : les scripts qui ouvrent Itinéraires (à nommer dans le rapport).
