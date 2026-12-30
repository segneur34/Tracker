# 383 · Listes de sessions sur ordinateur : une deuxième ligne de chiffres

## Tel que noté (28/12, 11 h 18)
« les cadres des activités qu'on peut voir dans la liste, par exemple, voile, etc., il y a énormément de vide. Je te joins un screenshot. Mais du coup, je pense qu'on pourrait rajouter des infos dedans. Genre virement réussi, etc. Pareil pour la course à pied, pareil pour le surf. [...] Peut-être au moins une deuxième ligne. [...] sur le PC uniquement. Parce que sur le téléphone, on est un peu taqué déjà. »

La capture annoncée n'est pas arrivée avec la note.

## Où
Cadres des bibliothèques et des dernières activités (`ListRow`, `SessionRow`, chiffres de `components/sessionRowStats.ts`).

## Aujourd'hui (lu dans le code)
Une ligne de chiffres : voile durée, distance, vitesse max, manœuvres ; à pied et à vélo durée, distance, vitesse en mouvement, D+ ; surf durée, distance, vagues, plus longue, plus long vol. Sur grand écran à la souris (1100 px et plus), deux cadres ou plus par rangée.

## Voulu
Sur ordinateur seulement, une deuxième ligne, avec quelques chiffres de plus ; téléphone inchangé.

## Chiffres déjà dans le résumé d'une session (`SessionSummary`, aucun recalcul)
- Voile : virements et empannages réussis (`maneuverResults`), temps en vol (`flightS`).
- À pied, vélo : FC moyenne et max, cadence, meilleur km, puissance moyenne à vélo.
- Surf : temps à l'eau, temps en vol.
Choix des chiffres à montrer à l'utilisateur avant de coder.
