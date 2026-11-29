# 260 : barre du haut de l'ordinateur : des icônes sur les onglets, rangés en groupes de couleur

## Tel que noté (29/11)

« rajouter des logos aux onglets dans l'app windows (ceux tout en haut) et les grouper avec des couleurs, genre un groupe avec sport et un peu plus loin réglage et stat »

## Où

Barre du haut de l'ordinateur : `src/components/AppShell.tsx` (`topLink`, destinations `HOME` « Sport », `FAMILY_TABS`, `STATISTIQUES`, `SETTINGS`, bloc `shell-toplinks`), styles dans `src/components/AppShell.css` (`.shell-toplinks`, `.shell-toplink`, resserrement entre 768 et 1200 px).

## Aujourd'hui (vérifié le 29/11)

Les onglets du haut sont du texte seul, à la suite : Sport, les familles montrées (Voile, À pied, Vélo, Surf, Fractionné), Statistiques, Réglages ; à droite, Itinéraires puis Synchroniser (programme Windows, lot 257) ou Enregistrer. Chaque destination porte déjà une icône et une couleur (`Icon`, `accent` : courbe de battements pour Sport, icônes de famille, graphique pour Statistiques, réglages pour Réglages), utilisées par la barre du bas du téléphone, pas par celle du haut ; l'onglet actif prend la couleur de sa destination.

## Voulu

- Une icône devant chaque onglet du haut, celle de la barre du bas ou de la famille.
- Deux groupes séparés par un espace : « Sport » et les familles d'un côté ; Statistiques et Réglages un peu plus loin.
- Des couleurs qui marquent les groupes (par exemple les familles à leur couleur, le groupe Statistiques et Réglages en neutre), à choisir sur une planche.

## Pourquoi

L'utilisateur travaille désormais dans le programme Windows : la barre du haut est son menu de tous les jours ; des icônes et des groupes la rendent lisible d'un coup d'œil.

## Points à trancher

- Planche d'abord (deux ou trois façons de grouper et de colorer), puis le code.
- La même barre sert au navigateur sur un ordinateur : par défaut, le changement vaut pour les deux (une seule barre du haut).
- La barre doit tenir sur une ligne dès 1000 px (décision « Navigation » de `CLAUDE.md`) : entre 768 et 1200 px, icône seule avec le nom au survol si la place manque.
- Ordre inchangé : Sport, familles, puis Statistiques et Réglages ; le Profil reste derrière le logo.
