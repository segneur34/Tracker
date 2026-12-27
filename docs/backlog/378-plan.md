# Plan du lot 378 · Les sorties d'une zone, ou semblables, dans une page de liste

Demande du 27/12 : « quand on fait une sélection dans la carte avec toutes les traces, il faut que la sélection aille dans une page comme les pages normales avec les traces, donc avec la visualisation, les tris etc. » Modèle : une page de bibliothèque (vignettes de trace, tris, onglets d'activité). Pas de maquette : la page reprend des pièces déjà acceptées.

## Ce que voit l'utilisateur
- « Voir les n sorties » (zone) et « Sorties semblables » (menu d'une trace, fiche) ouvrent une **page de liste** `/carte/sorties`, au lieu de la petite liste à côté de la carte.
- Page : `LibraryBanner` (même photo que les activités récentes, `IconZone` pour une zone, `IconPin` ou voisine pour les semblables), titre « Sorties de la zone » ou « Sorties semblables », compte « n sorties » ; onglets d'activité (`ActivityFilterTabs`, dès deux activités) ; tris (`SessionSortPicker` `inline`) et paliers ; lignes `SessionRow` avec vignette, suppression, renommage, ouverture, comme ailleurs.
- Semblables : une ligne « Même trajet que <nom>, <date>, dans un sens ou dans l'autre » ; si elle est seule, « Aucune autre sortie sur ce trajet. ».
- Zone : les filtres de la carte (familles éteintes, période) valent, le nombre est celui du bouton ; s'il y en a, une ligne le dit : « Filtres de la carte : 30 derniers jours, sans Vélo ». Semblables : sans filtre, depuis le début (décision du 27/12).
- Bouton « Voir sur la carte » : la carte avec elles seules et la petite liste d'aujourd'hui (`OutingResults`, inchangée). La fermer laisse la zone posée.
- Retour d'une analyse ouverte de là : la même page, même onglet, même défilement. Retour de la page : la carte telle qu'on l'a laissée, zone comprise.

## Conception
L'adresse porte la sélection : elle survit à un rechargement et au retour, sans état de module en plus.
1. `src/library/outingSelection.ts` (neuf, + test), pur :
   - `type OutingSelection = { kind: 'zone'; zone: Zone; filters: OutingFilters } | { kind: 'similar'; file: string }`.
   - `selectionParams(selection): URLSearchParams` et `selectionOf(search): OutingSelection | null`. Paramètres : `zone=rect,x0,y0,x1,y1` (nombres par `String`, aller-retour exact), `sans=velo,surf`, `periode=`, ou `semblables=<fichier>`. Adresse abîmée (nombre non fini, forme, famille ou période inconnue) : `null`, ou le filtre ignoré.
2. `src/core/parentPage.ts` (ne peut pas importer `library/` : les paramètres y restent des chaînes opaques) :
   - `SELECTION_PATH = '/carte/sorties'`, origine `{ page: 'selection'; search: string }` ajoutée à `AnalysisFrom`, `depuis=selection` avec les paramètres `zone`, `sans`, `periode`, `semblables`, `activite` recopiés ; `isFromSelection`, `selectionOriginOf(search)`.
   - `analysisBackPath`, `parentPage` (la page remonte à `MAP_RESUME_PATH`), `isProfileSubpage` (vrai aussi pour elle). Tests dans `parentPage.test.ts`.
   - Suivre partout où l'origine est lue : `AnalysisShell.tsx` (nom du retour), `useLibraryNavigation.ts` (`analysisOriginOf`).
3. `useOutingSearch.ts` : sortir la recherche des fichiers trouvés (zone ou semblables) dans un hook `useFoundOutings`, employé par la carte et par la page. Aucune copie de la règle.
4. `src/components/SortedSessions.tsx` (neuf) : paliers + `RecentActivities`, sortis de `RecentActivitiesPage`, communs aux deux pages.
5. `src/pages/OutingSelectionPage.tsx` (neuf, chargée à la demande dans `App.tsx` comme `OutingsMapPage`) : `useOutingsMap(filters, null)` + `useFoundOutings`. L'onglet d'activité vit dans l'adresse (`activite`, `replace`), comme `SessionLibrary`.
6. `OutingsMapPage.tsx` : `onShow` et `similarOf` gardent la vue (`keepView`) puis naviguent. `/carte?<sélection>` ouvre la petite liste : état de départ de `useOutingSearch` tiré de l'adresse quand rien n'est rendu (`restored`), cadrage une fois sur les sorties trouvées.

## Pièges
- Les traces se lisent peu à peu : tant que `reading` n'est pas nul, dire « Lecture des sorties : x sur y » (le texte de `statusText`, mis en commun, pas recopié), jamais « aucune sortie ». Pause pendant un enregistrement comprise.
- `nextView` de la carte : son effet se vide dès le premier passage, carte pas encore créée ; et les traces peuvent manquer à ce moment. À l'ouverture par l'adresse, cadrer quand la carte et au moins une trace trouvée sont là, une seule fois, sauf si l'utilisateur a pris la carte en main.
- `keptView` est vidée au montage de la carte : la vue à rendre (`before`) en fermant la liste vient d'elle si elle existe, sinon la fermeture laisse la carte où elle est.
- Une vue rendue (`restored`) prime sur l'adresse. Carte, page, retour du navigateur : la zone est toujours posée, la liste fermée. Carte, page, « Voir sur la carte », Échap : la liste se ferme, la zone reste.
- `keepView` depuis « Voir les n sorties » : l'état gardé n'a pas de liste ouverte.
- Origine passée à `SessionRow` : objet stable (`useMemo`), sinon toutes les lignes se redessinent.
- Sortie de départ supprimée pendant qu'on lit ses semblables : phrase simple, pas de page vide sans issue. Adresse sans sélection : renvoi à la carte (`<Navigate replace>`).
- `useRetainedScroll` : clé propre à la sélection, prête seulement quand la lecture est finie.
- Sens des dépendances : `src/architecture.test.ts` fait foi.

## Vérification
- Tests purs : aller-retour de l'adresse, adresses abîmées, retours (`parentPage.test.ts`).
- Banc : `outils/banc/carte-sorties.mjs`, cas de la zone et des semblables adaptés au nouveau chemin (page : nombre du bouton = lignes, onglets, tris, analyse et retour, puis « Voir sur la carte » qui rejoue les essais d'aujourd'hui) ; rien ne déborde à 320, 390 et 1440 px. À lancer avec `--zone` et `--semblables`.
- Une capture de la page à 390 et à 1440 px, regardée.
