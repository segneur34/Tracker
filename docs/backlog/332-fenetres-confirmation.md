# 332 · Fenêtres de confirmation communes

## Reprise

- Fait (24/12) : code de tous les appels, tests, relecture (un défaut corrigé), vérification, banc (`confirmation` neuf ; sept scripts existants au texte identique).
- Reste : l'essai 274.

## Plan retenu

- `hooks/` : un magasin sans React, `askThen(question | null, go, { danger })` : question `null`, `go` part aussitôt ; une seule question à la fois, une seconde est refusée ; la première réponse compte seule.
- Une pièce montée une fois dans `App`, dans le routeur, bâtie sur `components/ui/Dialog` : « Annuler » (prend le focus) et « Confirmer » ; fond, ×, Échap et retour d'Android valent « Annuler » ; un changement de page annule la question ; le reste de la page est `inert`.
- `leaveGuard.ts` : la branche `message` passe au même mécanisme que `ask` (départ retenu puis rejoué) ; après le « oui », si l'avertissement a changé entre-temps, redemander. `beforeunload` reste pour `message` seulement. Clic avec Ctrl ou Maj : laisser passer aussi pour `message`.
- Valeurs périmées pendant que la fenêtre est ouverte : relire par une référence dans `GearGroupsEditor` (groupes), `PlanningPage` (enregistrer, télécharger), `RecordingPage` (`handleStart`, état de la ceinture).
- Banc : dans `lib/cdp.mjs`, un script injecté répond à la fenêtre par `window.confirm(message)`, pour que les scripts existants marchent sans changement ; un script neuf éprouve la vraie fenêtre.

## Appels remplacés

- [x] `src/components/FitnessTestCard.tsx`, ligne 108
- [x] `src/components/FitnessTestCard.tsx`, ligne 112
- [x] `src/components/GearGroupsEditor.tsx`, ligne 89
- [x] `src/components/GearGroupsEditor.tsx`, ligne 95
- [x] `src/components/IntervalCard.tsx`, ligne 45
- [x] `src/components/IntervalCard.tsx`, ligne 63
- [x] `src/components/IntervalCard.tsx`, ligne 120
- [x] `src/hooks/leaveGuard.ts`, ligne 92
- [x] `src/pages/PlanningPage.tsx`, ligne 906
- [x] `src/pages/PlanningPage.tsx`, ligne 941
- [x] `src/pages/RecordingPage.tsx`, ligne 1023
- [x] `src/pages/RecordingPage.tsx`, ligne 1026
- [x] `src/pages/RecordingPage.tsx`, ligne 1038
- [x] `src/pages/SettingsPage.tsx`, ligne 850
- [x] `src/pages/SettingsPage.tsx`, ligne 857
- [x] `src/pages/SettingsPage.tsx`, ligne 1439
- [x] `src/pages/TrainingSessionsPage.tsx`, ligne 78
- [x] `src/pages/TrainingSessionsPage.tsx`, ligne 86
