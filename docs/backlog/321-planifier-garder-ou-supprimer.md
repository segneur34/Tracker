# 321 · Planifier : garder ou supprimer en quittant, et une corbeille sur la carte (21/12/2026)

Demande de l'utilisateur, en réponse à Q89, dite prioritaire : « si on quitte sans enregistrer il faut proposer la suppression (si on revient à l'accueil par exemple), et aussi rajouter un bouton rouge corbeille à gauche du bouton Ma position pour reset la carte au besoin ».

Point de départ : depuis le lot 312, l'itinéraire en cours est gardé sur l'appareil (`hooks/routeDraftStore.ts`) et la page le reprend ; la question « L'itinéraire en cours n'est pas enregistré. Quitter quand même ? » (`useLeaveWarning`, `pages/PlanningPage.tsx`) n'a que OK et Annuler, et partir garde toujours l'itinéraire.

## Décisions

1. En quittant Planifier avec un itinéraire non enregistré (lien, retour d'Android, retour du navigateur), une fenêtre de l'application (`components/ui/Dialog`), titre « Itinéraire pas enregistré », propose :
   - « Garder pour plus tard » : on part, l'itinéraire est retrouvé à la prochaine ouverture ;
   - « Supprimer » (rouge) : on part, l'itinéraire en cours est oublié ; s'il modifiait un itinéraire rangé, celui-ci reste tel qu'il était enregistré, et la fenêtre le dit ;
   - fermer (×, fond, Échap, retour d'Android) : on reste sur la page.
   Aucune seconde confirmation. Fermer l'application ou recharger la page garde l'itinéraire sans rien demander.
2. Les autres pages qui préviennent (analyses, éditeur des séances) gardent leur question actuelle, inchangée.
3. Sur la carte, à gauche de « Ma position », un bouton rouge à corbeille (`IconTrash`), nom accessible « Effacer l'itinéraire » : même effet que « Tout effacer » pour un tracé neuf. Si un itinéraire rangé est ouvert, la carte repart sur un itinéraire neuf et vide ; le rangé n'est jamais modifié. Grisé quand la carte est vide. Pas de question si « Précédent » rend le tracé ; sinon une confirmation.
4. « Tout effacer » du panneau reste en place, par le même chemin de code.

## Vérification

Tests purs sur la garde (partir, supprimer, rester, pour un lien, le retour d'Android et le retour du navigateur) ; banc : `rien-perdu` et les scripts de Planifier ; la rangée de boutons de la carte tient sur un téléphone de 360 px.
