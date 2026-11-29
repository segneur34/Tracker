# 274 · Graphes en thème sombre : un fond gris, moins noir que noir

Bogue né de l'essai 215 (lot 259), 29/11. Opus/medium. Détail du lot 259 : `docs/backlog/259-couleurs-violet-noir.md`.

## Constat

En thème sombre, le graphe d'altitude coloré par la pente (lot 259 : rouge, puis violet #9c00ff, puis blanc cassé la nuit) se lit mal sur le fond presque noir de la carte.

## Attendu (consignes de l'utilisateur, 29/11)

- Éclaircir seulement le cadre du graphe : un fond gris, « moins noir que noir », derrière le graphe ; le reste de la page sombre ne change pas.
- À un seul endroit, commun à tous les graphes, pour ne pas dupliquer de code : réponse par défaut retenue, tous les graphes prennent ce fond en thème sombre (voile, à pied, vélo, surf, FC, cadence, Statistiques…), par une seule variable de thème (`src/theme/tokens.css`, par exemple `--chart-surface`), lue par une seule règle ou un seul composant commun. Rien ne change de jour (en thème clair la variable vaut le fond actuel).
- `.ui-dark-scope` (partie de page sombre dans une page claire, FC de nuit) : même traitement, puisque ce sont les mêmes variables.
- Les couleurs de données restent celles du lot 259 (rouge, violet, blanc cassé la nuit, noir le jour) ; vérifier qu'elles se lisent sur le gris retenu (rouge, violet #9c00ff et blanc cassé distincts du fond), ainsi que les axes, la grille, les infobulles et le repère de survol.

## Pistes

- Il n'existe pas de fonction unique qui dessine le cadre de tous les graphes : chercher le point commun le plus sûr (une classe posée par les panneaux de graphes, `ZoomableChart`, le conteneur Recharts `.recharts-wrapper`, ou `ChartFold`), et le dire dans le rapport ; préférer une règle CSS appuyée sur la variable à une retouche de chaque panneau.
- Les cartes (Leaflet) ne sont pas des graphes : elles ne changent pas. L'image de partage non plus.
- Cliquet des styles en ligne (`inlineStyles.test.ts`) : ne pas en ajouter.

## Vérification

- Banc : `general` et `graphes` identiques (changement de couleur seulement, le texte ne bouge pas).
- Une capture en thème sombre du graphe d'altitude de la rando-course (ou d'une trace synthétique en pente) avant et après, JPEG de 390 px de large et une à 1200 px, posées dans le brouillon de la conversation, chemins dans le rapport.
- Essai : au téléphone, thème sombre, l'essai 215 refait.

## Ne pas toucher

`src/components/AppShell.tsx`, `src/components/AppShell.css`, `src/hooks/useNarrowScreen.ts` (lot 273, codé en même temps).
