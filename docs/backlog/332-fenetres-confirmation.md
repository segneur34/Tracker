# 332 · Fenêtres de confirmation communes

## Reprise

- Fait (24/12) : repérage et plan, aucun code.
- Reste : tout le code, tests, vérification, relecture, banc (`-j 2` au plus, sinon des pages ne s'ouvrent pas), commit.

## Plan retenu

- `hooks/` : un magasin sans React, `askThen(question | null, go, { danger })` : question `null`, `go` part aussitôt ; une seule question à la fois, une seconde est refusée ; la première réponse compte seule.
- Une pièce montée une fois dans `App`, dans le routeur, bâtie sur `components/ui/Dialog` : « Annuler » (prend le focus) et « Confirmer » ; fond, ×, Échap et retour d'Android valent « Annuler » ; un changement de page annule la question ; le reste de la page est `inert`.
- `leaveGuard.ts` : la branche `message` passe au même mécanisme que `ask` (départ retenu puis rejoué) ; après le « oui », si l'avertissement a changé entre-temps, redemander. `beforeunload` reste pour `message` seulement. Clic avec Ctrl ou Maj : laisser passer aussi pour `message`.
- Valeurs périmées pendant que la fenêtre est ouverte : relire par une référence dans `GearGroupsEditor` (groupes), `PlanningPage` (enregistrer, télécharger), `RecordingPage` (`handleStart`, état de la ceinture).
- Banc : dans `lib/cdp.mjs`, un script injecté répond à la fenêtre par `window.confirm(message)`, pour que les scripts existants marchent sans changement ; un script neuf éprouve la vraie fenêtre.

## Appels à remplacer

- [ ] `src/components/FitnessTestCard.tsx`, ligne 108
- [ ] `src/components/FitnessTestCard.tsx`, ligne 112
- [ ] `src/components/GearGroupsEditor.tsx`, ligne 89
- [ ] `src/components/GearGroupsEditor.tsx`, ligne 95
- [ ] `src/components/IntervalCard.tsx`, ligne 45
- [ ] `src/components/IntervalCard.tsx`, ligne 63
- [ ] `src/components/IntervalCard.tsx`, ligne 120
- [ ] `src/hooks/leaveGuard.ts`, ligne 92
- [ ] `src/pages/PlanningPage.tsx`, ligne 906
- [ ] `src/pages/PlanningPage.tsx`, ligne 941
- [ ] `src/pages/RecordingPage.tsx`, ligne 1023
- [ ] `src/pages/RecordingPage.tsx`, ligne 1026
- [ ] `src/pages/RecordingPage.tsx`, ligne 1038
- [ ] `src/pages/SettingsPage.tsx`, ligne 850
- [ ] `src/pages/SettingsPage.tsx`, ligne 857
- [ ] `src/pages/SettingsPage.tsx`, ligne 1439
- [ ] `src/pages/TrainingSessionsPage.tsx`, ligne 78
- [ ] `src/pages/TrainingSessionsPage.tsx`, ligne 86
