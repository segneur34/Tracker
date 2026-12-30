# 388 · Comparer ses sorties entre elles, dans Statistiques

## Tel que demandé (30/12)
« Il faudrait plutôt que ça soit dans statistiques. Avec un truc de comparaison. Et en fait, c'est dans les comparaisons qu'on doit pouvoir regarder ses cotes, comparer avec d'autres cotes, et surtout pouvoir comparer des sorties entre elles, pour avoir genre des tableaux avec combien de temps j'ai mis telle section, etc. »

**Étude faite le 30/12 : docs/backlog/388-etude.md.** Elle remplace la partie « À étudier » plus bas : partir d'une sortie (écran A), puis d'un endroit (écran B) ; ni kilomètre par kilomètre, ni écran réservé aux côtes. Maquette du 30/12 : https://claude.ai/artifact/AMhrMNBvvunt6QpTEgnyZj ; validée le 30/12, choix de l'utilisateur 1A (fractionnés et tests dans la même liste, signalés), 2A (temps avec les arrêts), 3A (section tracée gardée avec un nom).

## Voulu
Le cœur est la comparaison de sorties entre elles ; les côtes n'en sont qu'une partie.
- Choisir des sorties, puis un tableau : une ligne par section, une colonne par sortie, les écarts.
- Les côtes : ses passages sur une même côte, et une côte face à d'autres.
- Dans Statistiques. Rien de plus dans l'analyse d'une sortie.

## Déjà là, à réutiliser
- Sorties semblables, d'après le trajet commun : src/library/outingSimilarity.ts (HISTORIQUE, point 451). En voile, deux sorties sans rapport se recouvrent à 90 % : pas proposé.
- Page de liste d'une sélection : src/library/outingSelection.ts et src/pages/OutingSelectionPage.tsx.
- Règles de reconnaissance d'une côte, preuves chiffrées, tests à écrire, et courbe d'écart sur un même parcours (T4-9) : docs/backlog/343-cotes-refaites.md.

## À étudier avant la maquette
- Ce qu'est une section : au kilomètre, une côte, un morceau tracé sur la carte, un tour ; ce qui marche quand les parcours ne sont que partiellement communs.
- Ce que donnent les règles sur les vraies sorties : combien de parcours refaits, de sections communes, de côtes à 2 et à 4 passages. Le 24/12 : trois paires de parcours entiers et deux côtes seulement ; un écran fait pour des parcours refaits serait donc souvent vide aujourd'hui.
- Statistiques ne lit que le résumé des fiches (DECISIONS §10) : comparer des sections demande les traces, donc un calcul en arrière-plan et un rangement à part.
- Comment on arrive au choix des sorties (depuis Statistiques, la carte des sorties, une liste).

## Réponses de l'utilisateur (30/12)
1. Une section : les deux, trouvée toute seule et tracée par lui sur la carte.
2. Plusieurs sorties à la fois, 4 au plus.
3. À pied et à vélo seulement pour commencer.

## Étapes
Étude sur une copie des vraies sorties, propositions comparées, maquette, accord, puis découpage en lots.
