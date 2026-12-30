# 377 · Montre et téléphone : un seul geste pour enregistrer des deux côtés

Demande du 27/12 : lancer un enregistrement d'un côté (Surf, voile, course, vélo…) le lance de l'autre, comme en fractionné. Plan : docs/backlog/377-plan.md (30/12).

## Tranché par l'orchestrateur (30/12)
- Trois sous-lots : A (deux départs à la même seconde), B (montre, après le 387), C (téléphone, après le 384). B et C s'installent ensemble.
- Départ venu de la montre vieux de plus de 10 min : le téléphone ne démarre plus (durée en paramètre ; à confirmer par l'utilisateur, sans bloquer).
- La montre envoie son intention (`etat`), pas `enregistreVraiment()` : une montre refusée n'empêche pas le téléphone de partir.
- Essai au téléphone : n° 303 (le 302 est au lot 384).
