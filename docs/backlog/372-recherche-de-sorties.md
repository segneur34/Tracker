# 372, 373, 374 · Retrouver ses sorties

Noté le 27/12, à placer « assez haut sur la liste ».

Maquette faite le 27/12 (`372-maquette.html`, https://claude.ai/artifact/5qFfs21GxNrZNJEmLt9fRJ), acceptée le 27/12, tout « comme conseillé » ; plan des trois lots : `372-plan.md`.

## Tel que noté

« Les 2 concernent des outils de recherche. Il faudrait que quand on est sur la carte où il y a toutes les traces qui sont côte à côte, on puisse faire une sélection genre en carré ou un truc comme ça, ou avec un rond, pour pouvoir sélectionner toutes les traces qui passent à un certain endroit, dans une certaine zone. Et pouvoir ensuite avec un bouton qui apparaît, pouvoir toutes les afficher dans la recherche. Enfin, on peut dire dans les affichages, d'avoir que celles-là qui sont affichées. Ça permettrait par exemple sur une trace qu'on a fait régulièrement de ne pas avoir besoin de les chercher toutes une par une dans les sessions, parce qu'elles ont toutes des noms qui sont similaires, sont courent régulièrement aux mêmes endroits, et du coup elles sont difficiles à chercher. Ça serait trop chouette. Et ensuite effectivement de pouvoir les trier. Un deuxième truc, il faudrait pouvoir trier par vitesse moyenne également, ça doit être une option de tri dans tous les trucs. Et je pense qu'on rajoutera aussi des options de tri. La vitesse moyenne doit en être une. Un autre point, il faudrait pouvoir faire des doubles tris. Par exemple, si on est sur la course à pied, il faut qu'on puisse sélectionner course à pied et vitesse moyenne. Ça serait chouette. [...] Il faudrait aussi qu'on puisse depuis une trace, avec un clic droit sur une trace, qu'on puisse chercher toutes les traces similaires. Ça serait un moyen de faire une doublette avec l'option où on sélectionne sur la carte toutes les traces qui passent dans une zone. »

## Aujourd'hui (lu dans le code le 27/12)

- Carte des sorties : `pages/OutingsMapPage.tsx` ; toucher une trace ouvre sa fiche (`outingsUnder`, `library/outingHit.ts`) ; filtres par famille et période, pas de zone. Les traces gardées sont réduites (`library/outingTrack.ts`) : assez pour une zone, précision à vérifier pour la ressemblance.
- Tri des bibliothèques : `library/sessionSort.ts`, quatre choix (récentes, distance, durée, v. max), `DECISIONS.md` §8 « Tri des bibliothèques (31/10) ». Les onglets d'activité se combinent déjà avec le tri (`pages/SessionLibrary.tsx`). La vitesse moyenne en mouvement existe (`summaryMovingSpeedMs`, `library/shareStats.ts`), affichée sur les lignes à pied et à vélo.
- « Activités récentes » et les listes d'un lieu (`pages/RecentActivitiesPage.tsx`) n'ont ni tri ni filtre. Les itinéraires ont leur propre liste de tris, sans vitesse.

## Voulu

- 372 : « vitesse moyenne » dans les tris des sessions, partout où elles se trient ; d'autres tris viendront. Deux tris à la suite (réponse du 27/12) : des valeurs comme la distance n'étant presque jamais égales, le premier tri doit ranger par paliers de valeurs proches pour que le second serve ; paliers à montrer et à faire choisir avant de coder.
- 373 : sur la carte des sorties, tracer un carré ou un rond ; un bouton affiche les sorties qui y passent, en liste, et elles seules sur la carte ; la liste se trie et se filtre par sport en même temps.
- 374 : clic droit sur une trace (appui long au téléphone) › « Sorties semblables » : la même liste. Semblable (réponse du 27/12) : presque le même trajet d'un bout à l'autre, dans un sens ou dans l'autre.

## Pourquoi

Les parcours refaits souvent portent des noms presque pareils : impossible de les retrouver par leur nom. Répond en partie au n° 110.
