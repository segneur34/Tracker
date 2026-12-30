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

## Choix de l'utilisateur (30/12, maquette en texte)
Petites cases (chiffre en gras, nom dessous), sous la ligne actuelle, à gauche de la vignette ; chiffres du sport seulement, la FC à pied seulement :

```
Wingfoil   dim. 27 déc. 2026, 14:10      ┌────────┐
1 h 24 · 18,3 km · max 21,4 nd · 26 man. │ carte  │
 8/12        11/14        52 min         │        │
 virements   empannages   en vol         └────────┘
```

- Voile : virements réussis sur comptés, empannages réussis sur comptés (`maneuverResults`), temps en vol.
- À pied : meilleur km (`best1kmS`), FC moyenne (`heartRate.avgBpm`), à la place de la cadence (précisé par l’utilisateur le 30/12).
- Vélo : meilleures 5 min (`best5minMs`), puissance (`avgPowerW`, lue par `shownAnalysisValues`).
- Surf : temps à l'eau (`waterTimeS`), temps en vol (`flightS`).
- Un chiffre absent ne se montre pas ; aucun chiffre, pas de rangée. Sans trace (muscu) et tests guidés : rien de plus.

## Pièges
- `flightS` n'existe qu'en surf. En voile, le temps en vol est `movingTimeS`, et seulement sur un support à foil : ailleurs ce temps est de la navigation ou du planing, à nommer comme le reste de l'application le nomme, jamais « en vol ».
- Formats par `core/units.ts` et les unités de l'activité ; aucun recalcul, `SUMMARY_CALC_VERSION` inchangé.
- « Ordinateur » : le même seuil que `ListRow.css` (1100 px et souris). Rien au téléphone, ni à l'écran ni pour un lecteur d'écran.
- Pièces : `components/sessionRowStats.ts` (fonction pure et son test), `SessionRow`, `ListRow` ; les itinéraires planifiés, la fiche et les résultats de la carte des activités ne changent pas. Couleurs et tailles par `theme/tokens.css`.
