# 267 : barre du haut de l'ordinateur en demi-écran

## Vu par l'utilisateur (essai 212, 29/11)

Programme Windows : réduite vers 1000 px, la barre du haut tient sur une ligne. Mais la fenêtre poussée contre le bord droit de l'écran (demi-écran de Windows, donc vers 960 px de large, moins sur un écran plus petit), la barre « disparaît » et déborde de l'écran à droite.

## Choix de l'utilisateur

Quand la place manque : **icônes seules** (chaque lien garde son icône du lot 260, son libellé passe en `title` et `aria-label`). La barre doit rester entière et utilisable à toute largeur où elle paraît (de 768 px, où commence la barre du haut, jusqu'à 1200 px), sans débord ni retour à la ligne.

## Où

- `src/components/AppShell.tsx` (liens du haut, `shell-toplink`, `PhoneSyncTopButton` de `PhoneSyncButton.tsx`, boutons Planifier et Enregistrer de la barre) et `src/components/AppShell.css` (paliers 1440 et 1200 px ; la barre du haut paraît dès 768 px, `@media (min-width: 768px) …`).
- Décision « Navigation » de CLAUDE.md : la barre tient sur une ligne dès 1000 px ; cette règle s'étend : sous la largeur où les libellés ne tiennent plus, icônes seules.
- Le banc a un script de tailles (`outils/banc/scripts.mjs`, `tailles`) et des scripts du programme Windows : relever la barre à 768, 900, 960, 1000, 1100 et 1200 px, avant et après, navigateur et programme (`--exe` si utile), téléphone relié ou non (le bouton « Synchroniser » du programme a un point vert et une flèche qui tourne).

## À faire

1. Reproduire d'abord : à quelle largeur la barre déborde-t-elle, et pourquoi « disparaît »-elle (débord caché, barre qui passe sur deux lignes sous la page, autre) ?
2. Palier « icônes seules » pour les liens (et, si nécessaire, « Synchroniser », « Planifier », « Enregistrer » en icône seule avec leur couleur), calé sur la largeur où les libellés ne tiennent plus ; le logo « Tracker » peut se réduire aussi.
3. Aucun débord horizontal de 768 à 1200 px (vérifier `scrollWidth` du document et de la barre).
4. Rien ne change au-dessus de 1200 px ni sur téléphone (barre du bas).
