# 393 · Comparer ses sorties : les choisir soi-même dans la vraie liste

Retour de l'utilisateur sur la 1.1.36 (30/12), après la première livraison du n° 388.

## Tel que demandé
« C'est pas mal du tout mais : il me propose pas avec quelle sortie comparer, je peux changer mais pas facile. Il faut qu'il y ait un bouton entre comparer et sélection dans les stats, et là ça renvoie vers la liste des courses et je peux en sélectionner une (dans la liste où on peut voir les tracés etc., dans les sports). Aussi depuis le "…" dans une session. Et après on doit pouvoir sélectionner d'autres sorties avec le même mode de sélection. »

## Réponses de l'utilisateur (30/12, écrites dans DECISIONS §10)
1. Le bouton est **au-dessus** de la barre « Sélection » de Statistiques. L'onglet « comparer » disparaît : un seul chemin.
2. La liste des autres sorties ne montre que celles qui passent par les mêmes chemins, avec leur tracé et les km en commun. Un bouton « Voir toutes » ajoute les autres, en gris, non cochables.
3. Aucune sortie cochée d'avance.
4. La sélection dans la liste doit pouvoir servir à autre chose, usage pas encore connu : « prévois ça ». Donc une pièce commune (cases, limite éventuelle, barre d'action du bas donnée par la page), sans un mot de comparaison dedans.

Inchangé (n° 388) : à pied et à vélo ; 4 sorties au plus, celle de départ comprise ; fractionnés et tests dans la même liste, signalés ; temps avec les arrêts ; tableau, carte et section allumée tels quels ; rien à l'écran sur la précision à vélo.

## Le parcours voulu
1. **Choisir la sortie de départ.** Liste comme dans Sport : tracé, date, chiffres, onglets d'activité, « Tris ». Toucher une ligne, ou son tracé, la choisit et passe à l'étape 2. Pas de « Renommer » ni de « Supprimer » ici.
2. **Cocher les autres** (3 au plus). La sortie de départ est rappelée en haut, avec « Changer ». Mêmes lignes, avec une case et « 7,2 km en commun », de la plus proche à la moins proche. À 3 cochées, les autres se grisent. Un bouton « Comparer ces n sorties » reste visible sans défiler jusqu'en bas ; sans coche, il dit quoi faire.
3. **Le tableau et la carte**, avec « Changer les sorties », qui rend l'étape 2, coches gardées.

Deux entrées : le bouton de Statistiques (étape 1), et « Comparer avec d'autres sorties » dans le « … » de l'analyse d'une sortie (étape 2 directement, cette sortie au départ).

## Tranché par Claude, à dire à l'utilisateur avec la maquette
- Le bouton se montre dans « Tout », « À pied » et « Vélo », pas ailleurs. Dans « Tout », l'étape 1 mêle les deux sports, et la sortie choisie donne le sien.
- L'activité choisie dans « Sélection » règle l'onglet d'activité à l'arrivée ; la période ne filtre pas (les voisines viennent de toutes les périodes).
- L'étape 2 n'a pas de « Tris » : l'ordre par km en commun est ce qui aide à choisir.
- Sur ordinateur, les lignes avec tracé ne tiennent plus à côté de la carte et du tableau. Proposer trois écrans comme au téléphone, à la place de l'écran unique de la maquette du 388.

## Le code aujourd'hui (relu le 30/12, commit 4f4af2e3)
- **La liste de Sport n'a aucun mode de sélection.** Ligne : `src/components/SessionRow.tsx`, posée sur `src/components/ListRow.tsx`, mémorisée (`memo`). Toucher la ligne ou sa vignette ouvre l'analyse (`open`), et les actions sont toujours montées.
- **Le modèle à suivre est `src/pages/OutingSelectionPage.tsx`** (lot 378) : page de liste hors bibliothèque, avec `ActivityFilterTabs`, `SessionSortPicker`, `SortedSessions` (qui passe par `RecentActivities`, puis `SessionRow`). Ne pas partir de `src/pages/SessionLibrary.tsx` : elle range par famille, et un fractionné à pied y est en Entraînement alors qu'il se compare avec les courses.
- **Sorties qui se comparent** : `useCompareOutings(family)` (`src/hooks/useComparison.ts`), qui filtre par traitement. Voisines et `sharedM` : `useComparison(outings, file)`. États et phrases : `src/library/compareView.ts` (`comparisonStage`, `awaitedText`, `noNeighbourText`).
- **Page** : `src/pages/ComparePage.tsx` ; ses listes actuelles, à remplacer, sont dans `src/components/compare/CompareChoice.tsx`. L'onglet est `src/components/compare/ComparePanel.tsx`, branché dans `src/pages/StatisticsPage.tsx` (type `StatsSection`, liste des sections, `open.comparer`). Un onglet ouvert est mémorisé : un ancien état avec `comparer` ne doit rien casser.
- **Adresse et retour** : `comparePagePath`, `compareAddressOf` et `parentPage` dans `src/core/parentPage.ts`. Aujourd'hui, sans `depart`, la page prend la dernière sortie, et sans `avec`, `comparedFiles` coche les trois plus proches : les deux règles changent.
- **Menu « … »** : `src/components/SessionNameEditor.tsx` (`MoreMenu`), monté pour toutes les analyses par `src/components/AnalysisShell.tsx`.

## Pièges
1. **Tri** : `useSessionSort` ne retient rien si `sortedListOf` (`src/core/parentPage.ts`) rend `null` pour la page. Y déclarer l'étape 1, sinon « Tris » ne fait rien, sans erreur.
2. **Retour d'Android** : il se déduit de l'adresse seule (`parentPage`). Une comparaison ouverte depuis une analyse doit y revenir, avec l'origine de cette analyse (filtre, activités récentes, carte, sélection). L'adresse doit donc porter cette origine, contrôlée à la lecture, jamais une adresse libre.
3. **Brouillon** : partir d'une analyse modifiée et non enregistrée pose la question habituelle (`src/hooks/leaveGuard.ts`). L'entrée du menu passe par la navigation ordinaire.
4. **Entrée du menu** : seulement si la sortie se compare (`compareRules` non nul et des positions). Rien en voile, en surf, en muscu.
5. **Fluidité** : `SessionRow` est mémorisée. Le mode choix lui passe des rappels stables et des valeurs simples ; cocher une ligne ne redessine pas les autres.
6. **Lignes sans tracé** : une séance sans position ne se compare pas, elle n'est pas dans la liste.
7. **« Rien à comparer » trop tôt** : garder `comparisonStage`. Pendant la recherche, l'étape 2 dit qu'elle cherche, et les voisines déjà trouvées se montrent. Les coches ne bougent pas quand la liste se complète.
8. **Préparation des traces** : elle ne démarre qu'à l'ouverture d'un écran de comparaison. La lancer dès l'étape 1 rend l'étape 2 immédiate.
9. **Accessibilité** : une ligne à cocher est une vraie case (`role="checkbox"`, `aria-checked`), la vignette comprise.
10. **Code mort** : retirer `ComparePanel`, `CompareChoice` et leurs styles s'ils ne servent plus, l'onglet dans les contrôles d'écran `statistiques` et `cardio`, et les phrases de `compareView.ts` devenues inutiles.

## Effet sur la suite du n° 388
Les étapes 3 et 5 (`docs/backlog/388-plan.md`) mettaient « Vos endroits gardés » et « Tracer une section » dans l'onglet, qui disparaît. Leur place devient l'étape 1, au-dessus de la liste. Ne rien en montrer dans ce lot ; prévoir l'endroit dans la maquette et corriger le plan.

## Étapes
1. **Maquette d'abord**, téléphone et ordinateur, avec le bouton dans Statistiques, les étapes 1, 2 et 3, et l'entrée du « … ». Accord de l'utilisateur avant tout code.
2. Mode choix de `SessionRow` et `ListRow`, sans rien changer aux listes existantes.
3. Page, adresse, retour, bouton de Statistiques, entrée du menu ; retrait de l'onglet.
4. Contrôles et essai au téléphone.

## Vérifier
- Tests : adresse et retour (depuis Statistiques, depuis chaque origine d'analyse), tri retenu à l'étape 1, règles des coches, ancien onglet mémorisé.
- Contrôles d'écran : `comparer` réécrit pour le nouveau parcours ; `statistiques` (sans `--temps`, qui le fausse), `cardio`, `tailles`, `barre` (un échec ancien, « flèche en fin de rangée », avant comme après) ; les scripts des listes de Sport, identiques avant et après.
- `npm run verif`, puis relecture par l'agent `relecture`.
- Sur une copie des vraies sorties : la course du 28/12 doit garder ses 11 voisines et ses 11 sections.
- Au pilotage du téléphone, le premier toucher simulé après une attente est perdu (HISTORIQUE).

## Maquette (30/12, acceptée le jour même)
https://claude.ai/artifact/5nziLVSfzbRNJ7HhT7Keb6
