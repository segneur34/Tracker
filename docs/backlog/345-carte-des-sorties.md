# 345 · Une carte de toutes mes sorties

Écrit le 26/12. Maquette acceptée le même jour, conseils compris (https://claude.ai/artifact/VGFvisqCzGbifZno1fdUcr, chapitre 4).

But : voir d'un coup d'œil où l'on est allé, tous sports, et rouvrir une sortie depuis la carte. Ordinateur et téléphone.

Modèle | Réflexion : Opus | high (page neuve ; la ligne du BACKLOG disait medium). Relecture due. Dépend de : 272b (images et traces gardées), réponse à la maquette.

## Proposé (maquette, chapitre 4)

- Écran à part, « Carte des sorties », ouvert par une carte de la page Sport, à côté d'« Activités récentes » (conseil ; comparé à Statistiques, Profil, Itinéraires).
- Toutes les traces superposées, un trait fin et transparent à la couleur de la famille : là où l'on passe souvent, la couleur se renforce. Pas de dégradé de vitesse ici.
- Filtres : les cinq familles (pastilles à bascule), et la période, par le bouton glissant du Profil.
- À l'ouverture : l'endroit de la dernière sortie, toutes périodes (conseil).
- Endroits : sorties regroupées par lieu, nom et nombre ; « Tout voir » montre un rond par endroit.
- Toucher une trace : elle ressort, petite fiche (sport, lieu, date, chiffres), flèches s'il en passe plusieurs, « Ouvrir la sortie » ; le retour ramène à la carte, au même cadrage.
- Sorties sans trace : comptées, avec un lien vers leur liste. Sports et activités cachés dans Réglages : absents.

## Lu dans le code

- `library/previewTracks.ts` garde une trace réduite par sortie, mais seulement celles déjà affichées, au zoom de la vignette (grossier de près) et sous 3 Mo : il faut un magasin propre à la carte, ou un autre niveau de détail (6 148 points mesurés pour toutes les sorties au détail des vignettes, constat T4-10).
- Première ouverture : chaque GPX manquant relu une fois, en arrière-plan, avec un compteur ; ensuite, seules les sorties neuves ou changées.
- Pièces : route dans `App.tsx`, `core/parentPage.ts` (retour), `pages/Home.tsx` (la tuile), regroupement par endroit en calcul pur dans `library/`, couche Leaflet maison dans `components/map/` (règle 11), noms de lieux tels que les sessions les portent déjà.

## Pièges

- Couche dessinée sur canevas (`preferCanvas`), sinon plusieurs centaines de traits SVG au téléphone.
- Rien dans la fiche ni le dossier mémoire : recalculable, donc propre à l'appareil, effacé par la remise à zéro.
- Une sortie supprimée, renommée ou reçue par synchronisation doit suivre sans relancer l'application.

## Preuves attendues

Tests du regroupement et des filtres sur traces synthétiques ; banc avec 300 sorties synthétiques, à 390 et 1440 px ; fluidité et toucher à essayer au téléphone (un essai).
