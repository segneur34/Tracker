# Plan du lot A : 370 et 371 (écrit le 27/12)

Besoin et mots de l'utilisateur : `370-carte-des-sorties-retours.md`. Décision : DECISIONS §11, dernière ligne. L'apparence plaît : ne rien changer d'autre. Aucune question ouverte.

## Étape 1 · 370, traces plus visibles (Sonnet/medium)

Des constantes seulement :
- `components/OutingsLayer.tsx`, `LINE_OPACITY` : plan 0,35 → 0,5 ; satellite 0,6 → 0,75. `FADED_OPACITY` inchangé.
- `pages/OutingsMapPage.tsx`, `LINE_WEIGHT` : 2 → 2,5 au téléphone ; 2,5 → 3 sur ordinateur.
- Vérifier que là où l'on passe souvent reste plus dense qu'un passage unique (0,5 puis 0,75 puis 0,88), et que la trace choisie (5 px, liseré) ressort toujours.
- Contrôle de l'orchestrateur : une capture avant et une après, clair et satellite, pas plus. Si « un petit peu » est dépassé, revenir à 0,45 et 0,7.

## Étape 2 · 371, cercles qui se touchent (Opus/medium)

**Calcul pur**, nouveau `src/library/placeClusters.ts` et son test :
- Entrée : les anneaux déjà filtrés (centre, nombre, par famille), le zoom, une fonction `nombre → diamètre en pixels`, un écart minimal en pixels. Sortie : des groupes `{ places, count, byFamily }`, le plus fréquenté en tête.
- Positions en pixels du monde à ce zoom (Mercator, `256 × 2^zoom`), jamais celles de l'écran : glisser la carte ne change pas les groupes. Chercher d'abord si la projection de `library/outingHit.ts` (`worldLine`) se réutilise.
- Règle : on part du plus fréquenté ; il absorbe tout anneau à moins de (rayon + rayon + écart) ; il grossit, donc on recommence jusqu'à ce que rien ne bouge ; puis le suivant ; puis tout le tour tant qu'une fusion a eu lieu. Le groupe reste au centre et sous le nom de son endroit le plus fréquenté. Fin assurée : chaque fusion retire un anneau.
- Le nom est écrit sous l'anneau : l'écart vertical en tient compte, pour qu'un anneau ne couvre pas le nom d'un autre.
- Résultat indépendant de l'ordre reçu ; égalités départagées comme dans `outingPlaces.ts`.
- Tests : deux voisins fondus de loin et séparés de près ; une chaîne où la fusion fait toucher un troisième ; total et familles conservés à tous les zooms de 0 à 12 ; jamais deux anneaux qui se touchent en sortie (semis de points au hasard, graine fixe) ; un seul anneau au zoom 0 pour des endroits proches ; anneau seul inchangé.

**Affichage** :
- `components/PlaceRings.tsx` reçoit des groupes ; `ringSize` exportée ou déplacée pour servir aux deux (une seule définition du diamètre). Dessin inchangé, arcs sur les familles additionnées.
- `pages/OutingsMapPage.tsx` : `rings` (par endroit) sert toujours au panneau et aux pastilles, inchangés ; les groupes en sont tirés par `useMemo` sur le zoom et `narrow`.
- Toucher un anneau seul : comme aujourd'hui (`choose`). Toucher un groupe : la carte cadre ses endroits (`fitOptions(covers, true)`), **au moins un cran plus près que le zoom en cours**, sans quoi le toucher pourrait ne rien faire ; `follow` à faux ; ni l'endroit choisi ni « Tout voir » ne changent. Au-delà du zoom des anneaux, les traces prennent la place, c'est voulu.
- Entrée au clavier : même effet.

**Banc** : `outils/banc/carte-sorties.mjs` porte quatre endroits ; y ajouter des endroits voisins (10 à 30 km) et vérifier, à trois zooms et aux deux largeurs : aucun recouvrement entre anneaux, somme des nombres égale au compteur, toucher un groupe rapproche et le sépare.

## Fin du lot

Relecture due (calcul, codé par Opus). `npm run verif`, puis banc `carte-sorties` seul. Commit « Lots 370 et 371 (à valider, essai 293) », avec les documents du 27/12 en attente.

Essai 293 (un seul) : prochaine APK, page Sport, « Carte des sorties », dézoomer beaucoup puis toucher un cercle → traces lisibles, jamais deux cercles l'un sur l'autre, le toucher rapproche.
