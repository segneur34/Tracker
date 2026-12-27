# 379 · Carte des sorties : la période choisie avec deux curseurs

## Tel que noté (27/12)

« dans la page ou on voit toute les trace ( carte des sortie) plutot que de pouvoir regle 1 semaine, 30j  6moi etc, il faudrait que ce soit un curseur avec une echelle logarithmique ou tout a droite c'est depuis le debut et un deuxieme qui serait au debut, et du coup ou peut choisir plus presisement une feunetre de de temps, pour quel sortie on regarde, avec comme reglage par defaut , du debut a la fin ( toute les trace) »

## Où

« Carte des sorties » (au bas du Profil), filtre de période, ordinateur et téléphone (`src/components/OutingsFilters.tsx`).

## Aujourd'hui

Cinq choix fixes (semaine, 30 jours, 6 mois, année, depuis le début), tous terminés aujourd'hui (`outingPeriods` et `outingsView` dans `src/library/outingsView.ts`).

## Voulu

- Une barre à deux curseurs : à gauche aujourd'hui, tout à droite la première sortie (lecture confirmée le 27/12).
- Échelle logarithmique : de la précision sur les jours récents, les années anciennes resserrées.
- Les deux curseurs bornent une fenêtre libre, qui peut finir avant aujourd'hui.
- Par défaut aux deux bouts : toutes les traces. Remplace les cinq choix.

## À suivre dans le code

- Les comptes par sport suivent la fenêtre.
- L'adresse d'une zone porte la période (`periode`, `src/library/outingSelection.ts`), et la page de la sélection l'écrit (`mapFiltersText`) : les deux passent aux deux dates.
- Les périodes du Profil et de Statistiques ne changent pas.
- Les dates choisies doivent se lire pendant qu'on tire un curseur.
