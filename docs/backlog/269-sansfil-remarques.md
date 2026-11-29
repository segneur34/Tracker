# 269 : synchronisation sans câble, remarques des essais 206 à 209

## Vu par l'utilisateur (29/11, APK 1.0.53, programme 1.0.53)

La liaison marche. Deux remarques :
1. **Téléphone verrouillé** : la synchronisation échoue et un message d'erreur paraît, mais il doit **commencer, en gras et en rouge, par « Allumez l'écran du téléphone sur Tracker »**, puis les autres causes possibles.
2. **Lent de l'ordinateur vers le téléphone** : un itinéraire planifié sur l'ordinateur puis synchronisé met plus de 30 s à paraître sur le téléphone après le clic.

## Où

- Message : `src/library/syncReport.ts` (phrases du compte rendu, `report`, causes), `src/components/PhoneSyncButton.tsx` (fenêtre de synchronisation, `PhoneSyncWindow`), `src/hooks/sessionLibrary/phoneSync.ts`. Le cas « téléphone injoignable par le Wi-Fi » et « câble » : repérer la phrase qui s'affiche quand le téléphone ne répond pas (verrouillé : Tracker n'est pas à l'écran, il ne se relie pas, lot 250-4).
- Délai : comment le téléphone apprend qu'il a changé (relecture périodique du dossier ? `phoneSync`, `wirelessPhone`, `computerLink`, greffon Android de la liaison, lots 242 et 250). Le n° 201 annonçait « en moins de 30 s » : c'est la relecture. Voulu : après une synchronisation, l'ordinateur prévient le téléphone tout de suite (message sur la liaison déjà ouverte), qui relit sa mémoire aussitôt ; à défaut, une relecture plus rapprochée juste après une synchronisation.
- DECISIONS §8 (Mémoire) à lire avant.

## À faire

1. Message : la phrase « Allumez l'écran du téléphone sur Tracker. » en tête, en gras et en rouge (variable de couleur d'erreur de `theme/tokens.css`, pas de valeur en dur), quand le téléphone n'a pas répondu ; les autres causes ensuite, inchangées. Tests de `syncReport`.
2. Délai : trouver le mécanisme, dire combien de temps il prend aujourd'hui, et le ramener à quelques secondes après une synchronisation, sans relecture permanente plus coûteuse (batterie). Tests à la mesure (faux téléphone `bureau/fauxTelephone.ts`, tests de `phoneSync`).
