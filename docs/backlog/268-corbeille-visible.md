# 268 : corbeille facile à trouver

## Vu par l'utilisateur (essais 194, 201 à 203, 29/11)

Il n'a pas trouvé la corbeille : « il faut un truc corbeille dans les réglages où on peut restaurer les sessions, et dans les sports un bouton corbeille qui ramène à cette partie des réglages ». Validé ensuite : « oui, avec les boutons qui y ramènent ».

## Aujourd'hui

`src/components/TrashZone.tsx` : une ligne « Corbeille : n sessions, gardées 30 jours » qui se déplie (Restaurer, Supprimer définitivement, Vider la corbeille), posée par `MemoryStatus.tsx` (ligne 363) au fond de Réglages › Mémoire, seulement si la mémoire est un dossier du disque ou du téléphone (`folderKind` `disk` ou `device`), et rien quand elle est vide. Les sessions supprimées sur l'autre appareil y arrivent aussi par la synchronisation (lots 242 et 250).

## Voulu

1. Une section « Corbeille » à elle dans Réglages (pas cachée dans Mémoire), avec la même liste (sessions et itinéraires, Restaurer, Supprimer définitivement, Vider). Visible même vide, avec une phrase courte (« Corbeille vide : une session supprimée y reste 30 jours ») ; là où il n'y a pas de corbeille (navigateur sans dossier), la section dit pourquoi ou ne paraît pas : à trancher seul, au plus simple.
2. Un bouton « Corbeille » (icône de `components/icons.tsx`, discret) dans les bibliothèques des sports (`pages/SessionLibrary.tsx`), qui mène à cette section de Réglages ouverte et déroulée jusqu'à elle. Le retour d'Android ramène à la bibliothèque (décision « Navigation » de CLAUDE.md : retour vers la page au-dessus ; voir comment les autres liens vers une section de Réglages le font, par exemple le lien « Aucune ceinture choisie » d'Enregistrer vers Réglages › Connexion, lot 250).
3. Lire DECISIONS §8 (Mémoire) et §11 (Réglages) avant ; ordre des sections de Réglages : la Corbeille juste après Mémoire.
4. Le banc : un script de Réglages ou de la corbeille existe peut-être (`outils/banc/scripts.mjs`, `exe-synchroniser`) ; relever Réglages avant et après.
