# 385 · Montre : une pause involontaire ne doit plus faire perdre la sortie

## Tel que noté (29/12, 19 h 20)
« TRACKER la partie montre ce met en pause trop rapidement et du coup la session du 29/12 n'a était que très partiellement enregistré sur la montre, il faut trouver un moyen de palier a ça ( fausse pause avec enregistrements ? Bouton de pause allieur, système double pause avec sortie auto courte ) a voire »

## Où
Application de la montre (Instinct 3 AMOLED), bouton du haut à droite (`montre/source/commun/TrackerBoutons.mc`, `boutonHaut`).

## Aujourd'hui (lu dans le code)
Sans timer, un seul appui sur le haut droit met en pause aussitôt (`Enregistreur.demarrerOuPause`) : la séance de la montre s'arrête, rien n'est enregistré jusqu'à la reprise ; une seule vibration courte le signale. Aucune pause automatique dans le code de la montre : la cause du 29/12 n'est pas établie par le code ; l'utilisateur la tient pour un appui involontaire (30/12).

## Voulu
Une sortie jamais perdue à cause d'une pause non voulue. Pistes notées : continuer d'enregistrer pendant la pause ; bouton de pause ailleurs ; double appui avec sortie automatique courte.

## Choix (30/12)
Deux appuis : le premier demande, le second met en pause ; sans second appui en quelques secondes, rien ne change (`docs/DECISIONS.md` §5).

## Cause établie (30/12, lecture du FIT du 29/12 et du GPX du téléphone)
La montre s'est arrêtée à 13:28:43, 4 min après le départ : événement d'arrêt du chronomètre de type manuel (une pause automatique de Garmin serait marquée autrement), à 1,5 nd environ, juste avant un départ en vol (12 nd à 13:29:08). Aucune pause du téléphone à ce moment. Reprise à 14:33:21, une minute avant la fin : 5 min enregistrées sur 70. C'est un appui sur le bouton, dans l'eau ou en se relevant.
