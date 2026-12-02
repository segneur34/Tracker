# 281 · Tests guidés : textes plus petits, règles en bref, sécurité derrière un « ! »

Noté le 02/12, après le premier vrai demi-Cooper (essai 228). Sonnet/medium.

Tel que noté : « il faut réduire la taille des textes, ils sont trop grands dans tous les tests ; à la limite un "!" rouge avec un point d'interrogation pour les détails de sécurité, mais il faut que les règles en très bref ».

## Voulu

- Tous les tests : FC max, VO2 max (`components/FitnessTestCard.tsx` sur Enregistrer, avant et pendant le test ; `pages/FitnessTestPage.tsx`), FC de repos et nuit (`pages/RestingHrTestPage.tsx`, `pages/NightHrTestPage.tsx`), tuiles de `pages/TestsPage.tsx`, et la case du test sur Enregistrer (`pages/RecordingPage.tsx`) s'il y a du texte.
- Textes courants plus petits (variables de `theme/tokens.css`, `--text-s` ou `--text-xs` selon la place) ; les chiffres qui se lisent pendant l'effort (décompte, distance, FC) restent gros.
- Règles du protocole réécrites en quelques mots, une ligne chacune, trois ou quatre au plus (ex. « 8 min d'échauffement, puis 6 min à fond », « piste ou route plate », « bip à chaque minute »). Le reste du texte actuel n'est pas perdu : il passe dans l'aide « ? » existante (`HelpToggle` / `HelpText`) ou dans le détail de sécurité.
- Consignes de sécurité (ne pas faire le test malade, arrêter en cas de douleur, etc.) : plus en clair dans la carte ; un petit bouton « ! » rouge (couleur d'alerte des variables), qui déplie ces consignes, en bref aussi. Icône dans `components/icons.tsx` si elle manque, pas d'emoji.
- Aucun changement de logique, de bips, de calcul ni d'ordre des étapes.

## Décisions à suivre

`docs/DECISIONS.md` §5 (Fractionné, tests) et §6 (Enregistrement). Ratchet des styles en ligne (`src/theme/inlineStyles.test.ts`) : pas de nouveau `style=`.

## Vérifications

`node outils/verif.mjs --rapide`. Banc à rejouer par l'orchestrateur : test-fcmax, test-fcrepos, test-vo2, tailles (nommer dans le rapport ceux dont le texte attendu change).
