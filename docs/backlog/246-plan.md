# 246 · Plan (agent Plan, 04/12)

Lieu d'une session (lot 215) : `place` de la fiche (`name`, `to`, `kind`, `search`, `source` osm/user/appris, `version`), calculé dans `library/sessionPlace.ts`, file `hooks/sessionLibrary/placeQueue.ts` ; corrigé par « Renommer » (« Activité · X → Y », `readRenameDraft`) ; une correction vaut à moins de 500 m (`spreadLearnedPlace`, `sessionRecords.ts:109`).

## Constats (revérifiés)

- G3/B7 position et case : `planning/placeQuery.ts:71` envoie à 6 décimales ; `planning/geocoding.ts:31` à 4 ; aucune case.
- B6/G4 : rien ne renomme les autres sessions du même nom ; `needsArrival` (`sessionPlace.ts:118`) seulement pour la recherche « commune » ; pas de `lieux.json`, mais les corrections voyagent déjà avec les fiches (`mergedPlace`, `recordMerge.ts:133`) : le fichier n'ajoute que le lieu appris qui survit à sa session et les anciens noms (`replaces`).
- B9/G5 Corbeille : déjà fait (lot 268, `SessionLibrary.tsx:211`) : à retirer de la ligne.
- G23 « Supprimer » : « Jeter » dans `SessionDiscardEntry.tsx:61-71`, `RecordingEndCards.tsx:58-64` (`hintAction="jeter"`), commentaire `trash.ts:460`, tests `trash.test.ts:180`, `useSessionLibrary.trash.test.ts:266`.
- G6 activité supprimée : `core/activities.ts:335` rend `baseActivity(sport)` ; Gtracker `activities.find(a => a.id === sport) ?? baseActivity(sport)` ; lecture brute dans `SessionNameEditor.tsx:141`, `SavedSessionShare.tsx:72`.

## 246a (étapes 1 à 5)

1. Position arrondie : `placeQuery.ts` à 3 décimales (environ 100 m), `geocoding.ts` à 2 ; case « Chercher le lieu des sessions » (neuf `hooks/usePlaceSearch.ts`, clé `tracker.rechercheLieu` par `jsonStore`, modèle `useMapOrientation.ts`) dans Réglages › Mémoire (`MemoryStatus.tsx`) ; coupe le réseau, `localPlace` joue toujours ; `hooks/routePlace.ts` coupé aussi.
2. G6 : `sessionActivity` comme Gtracker (`activities.ts:383-395`), et ses deux lecteurs.
3. « Supprimer la session », « Supprimer cette session ? », « Supprimer définitivement », « Maintenir pour supprimer » ; couleur inchangée.
4. Renommage propagé : `placeRenames(before, after)`, `renamedPlace(place, renames, summary, params)` (Gtracker `library/places.ts:228, 268`, refait sur le modèle de Tracker, `summary.start` pour le nom, `summary.end` pour `to`) ; à 3 km (`renameRadiusM: 3000` dans `PLACE_DEFAULTS`), nom exact (accents et casse comptent) ; cible corrigée à la main reste `user`, les autres `appris` ; `spreadLearnedPlace(file, before)` dans le même passage.
5. « Départ → Arrivée » en voile et surf : `needsArrival` étendu à l'eau (`waterArrivalMinM: 2000`), second bloc de plans d'eau autour de l'arrivée (`out count;`), champ `waterEnd` lu par `parsePlaceSearch`, `choosePlace` ; ne pas augmenter `PLACE_VERSION` : `needsPlaceSearch` relance seulement un lieu `osm` « eau » sans `to` dont l'arrivée est à chercher.

Règles 3 (seuils dans `PLACE_DEFAULTS`), 12, 13.

Tests : `sessionPlace.test.ts` (renommage exact, autre nom à 1 km inchangé, au-delà de 3 km inchangé, arrivée renommée, `user` gardé, arrivée sur l'eau) ; `placeQuery.test.ts` (3 décimales, bloc d'arrivée) ; `placeQueue.test.ts` (case coupée : aucune requête, lieu appris appliqué ; propagation) ; `activities.test.ts` ; mots de la corbeille.

Banc : `nom-lieu.mjs` (3 décimales, case coupée, renommage à une 3e session à 2 km, wing avec descente de 3 km « Wing · A → B ») ; `jeter-analyse.mjs` (10 textes) ; `reglages.mjs`.

Données réelles : corriger un accent d'un spot, toutes ses sessions suivent ; une descente au vent s'appelle « Départ → Arrivée ».

## 246b (`lieux.json`, séparé)

Forme `{"format":"tracker-lieux","version":1,"places":[{"name","lat","lon","kind","savedAt","replaces"}]}` ; fusion du plus récent, un lieu gardé si aucun plus récent à moins de 500 m ; rempli depuis les fiches corrigées à l'ouverture ; copie `tracker.lieuxAppris` (`deviceSettings.ts:340`, modèle `restingHrFile.ts`). Coût : `syncBase.ts:183`, `syncExtras.ts`, `sync.ts:347`, `bureau/telephone.ts` (programme Windows), `ComputerLinkProtocol.java:109` `WRITABLE_ROOT_FILES` (APK) ; un ancien programme refusera : compter « laissé ». Pièces Gtracker : `library/learnedPlaces.ts`, `hooks/learnedPlacesFile.ts`.

## Questions

- Majeure : `lieux.json` (246b) : recommandation, couper ; 246a tout de suite, 246b plus tard ou abandonné.
- Majeure (change une décision de CLAUDE.md, « Une activité supprimée garde ses sessions, sous le nom de leur calcul ») : G6.
- Mineures par défaut : pas de geste « Renommer le lieu » à part (§8) ; arrivée sur l'eau à 2 km ; couleur de « Supprimer » inchangée.

## Réponses de l'utilisateur (04/12)

- `lieux.json` : plus tard ; 246b sorti du lot (élément 287 de « Plus tard »). Le lot fait 246a seulement.
- G6 : comme Gtracker, une session dont l'activité est supprimée retombe sur l'activité de départ de son calcul (nom, couleur, réglages) ; la phrase de CLAUDE.md (« Activités ») est à corriger par la passe de doc après validation.
- Corbeille dans le menu des bibliothèques : déjà faite au lot 268, retirée du lot.
