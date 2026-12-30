# 382 · Un onglet ouvert s'amène à l'écran

## Tel que noté (28/12, 10 h 07)
« TRACKER quand on ouvre un onglet il faut que la sur l'onglet qui arrive dans la sur l'écran actuellement quand on aura l'onglet il s'ouvre en bas de la page il faut scroller pour y arriver »

## Où
Barre d'onglets des quatre analyses (voile, course et vélo, fractionné, surf).

## Aujourd'hui (lu dans le code)
La barre appelle `toggle` (`src/hooks/useAnalysisTabs.ts`), qui ouvre le panneau à sa place, sous ceux déjà ouverts (« général » d'office), sans défiler. Seule une tuile de « général » défile (`toggleFromGeneral` puis `scrollToTabPanel`, lot 234).

## Voulu
Ouvrir un onglet par la barre amène son panneau à l'écran, comme depuis une tuile ; rien s'il y est déjà ; fermer ne défile pas. « tout ouvrir » reste sans défilement.

## À vérifier au lot
Ordinateur et téléphone : sur ordinateur, la carte et la barre d'onglets sortent de l'écran si la page défile.
