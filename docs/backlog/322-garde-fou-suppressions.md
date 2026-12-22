# 322 · Synchronisation : le garde-fou des suppressions compte sessions et itinéraires ensemble

Trouvé le 22/12 par l'agent du lot 315 A (ménage), vérifié dans le code par l'orchestrateur. Petit, Sonnet/high.

## Constat

- La synchronisation (téléphone ↔ programme Windows) retient les suppressions et demande une confirmation quand il y en a trop : au-delà de `maxRemovals` (10, `SYNC_GUARD_MAX_REMOVALS`) ou d'une part de la mémoire (`maxShare` 0,25), règle `syncGuardOf` (`src/library/syncPlan.ts:470`).
- Sessions et itinéraires ont chacun leur garde-fou (`guard` de `planSync`, `routeGuardOf` dans `src/library/syncRoutes.ts:382`).
- La règle commune existe et est testée : `syncWholeGuard` (`src/library/syncRoutes.ts:374`, tests `syncRoutes.test.ts:670-679`) déclenche aussi quand sessions et itinéraires **ensemble** dépassent `maxRemovals`. Elle a été écrite au lot 242-2 (commit `5f8cc1f`) mais **l'application ne l'appelle nulle part** : `src/hooks/sessionLibrary/sync.ts:727` fait `possible.guard.tripped || routePossible?.guard.tripped === true`, sans la somme.
- Scénario : 8 sessions et 8 itinéraires à retirer en une synchronisation, limite 10 : chaque garde-fou reste sous 10, aucune confirmation n'est demandée, 16 suppressions partent (vers la corbeille, rien de perdu pour de bon).

## À faire

1. Dans `sync.ts` (vers la ligne 727), juger le déclenchement par `syncWholeGuard(possible.guard, routePossible?.guard ?? null).tripped`, sur les plans **possibles** (ceux que la passe peut réellement faire), comme aujourd'hui.
2. Vérifier que ce qui suit reste cohérent quand c'est la somme seule qui déclenche : `outcome.deletions = 'awaitingConfirmation'`, `withheldDeletions` des sessions **et** `routes.withheldDeletions` remplis (les deux listes montrées à la confirmation), et la confirmation (`confirmedDeletions`, `confirmedRouteDeletions`) qui libère les deux.
3. Regarder si le programme Windows ou la page affichent un compte tiré des garde-fous séparés (fenêtre « Synchroniser », `syncReport`) : le compte montré doit être celui qui a déclenché.
4. Test dans `src/hooks/sessionLibrary/sync.test.ts` (sur le vrai moteur, comme les essais du lot 309 B) : 6 sessions et 5 itinéraires à retirer, limite 10 → suppressions retenues, confirmation demandée ; confirmées → les 11 partent ; 5 et 5 → rien de retenu. Le premier cas doit échouer sur l'ancien code (le montrer).
5. `syncWholeGuard` cesse d'être appelée par les seuls tests : rien à retirer.

## Hors lot

- Les seuils eux-mêmes (10, 25 %) ne changent pas.
- Rien à refaire dans Gtracker sans vérifier d'abord qu'il a le même défaut (synchronisation portée de Gtracker au lot 217) : le noter dans le rapport.

## Vérification

`npm run verif` ; programme Windows reconstruit (`npm run build` puis `node outils/bureau.mjs --exe --sans-vite`, programme fermé) et `node outils/banc/exe-tous.mjs synchroniser synchroniser-sansfil memoire` ; essai au PC seulement si le banc ne peut pas montrer la confirmation commune.

## Clos le 22/12

Sans essai (HISTORIQUE, point 403). Même défaut dans Gtracker, où la règle commune n'existe pas : à y porter.
