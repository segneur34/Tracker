# 296 : montre et téléphone, une seule session

Décision du 04/12 : une sortie enregistrée des deux côtés est une session, celle du téléphone, qui reçoit la FC de la montre ; la trace de la montre est gardée à côté pour comparer, d'abord sur l'ordinateur. « Jamais deux fois la même sortie » est acquis (lot 306). Plan du 22/12, mesuré sur les vraies sorties.

## Constats

- Sur 10 sessions du téléphone recouvertes par la montre, 9 ont déjà la FC de la ceinture ; une wing n'en a aucune, une course a des trous. Le gain immédiat est la comparaison.
- La ceinture prime : le 22/12, le poignet lit 84 à 133 bpm pendant 8 min quand la ceinture en lit 145 à 176. Ne pas mélanger les deux (écarts de −16 à +14 bpm le 13/12).
- Horloges d'accord à 1 s près sur 10 paires : aucun calage à appliquer.
- Échéance : les deux traces de la montre qui sont à la corbeille (13/12 et 22/12) en partent vers le 12/01 et le 21/01.

## Étape 1 : ranger les traces de la montre (sans rien montrer)

- Trace : `montre/<debutMs>-<finMs>.gpx-montre` (extension changée en codant : « Ajouter les sessions d'un dossier » d'une ancienne version prend tout `.gpx`, sous-dossiers compris) à la racine de la mémoire de l'ordinateur, hors de `sessions/`. Lien avec les sessions calculé par recouvrement des heures, aucune référence dans la fiche. Ne voyage pas : `syncFileRole` (`src/library/syncBase.ts`) ignore un dossier inconnu, à garder par un test. Jamais un nom que l'ancienne version prendrait pour une session.
- Neufs : `src/library/watchTraces.ts` (pur : noms, traces d'une session, purge) et `src/hooks/sessionLibrary/watchTraces.ts` (déclaré dans `couches.test.ts`, avant `watchPlug`).
- `bureau/montre.ts`, `preload.ts`, `src/platform/desktopBridge.ts`, `watchCable.ts` : lister, lire et solder l'attente. Solder déplace le FIT vers `montre/rangees/` du profil et le marque `vu`, sans l'effacer.
- `watchPlug.ts` : une sortie déjà couverte est convertie (`fitToGpx`) et rangée tout de suite ; les FIT en attente passent au premier lancement.
- `watchDuplicates.ts` : ranger la trace avant `removeSession` ; en cas d'échec la session reste, nouvel essai à la synchronisation suivante.
- Reprise : parcourir une fois la corbeille (entrées `session`, fiche `import`, couvertes au moins à moitié par des enregistrements du téléphone) et copier leur GPX ; l'entrée reste.
- `folderNames.ts` (`MEMORY_SUBFOLDERS`), `folderLayout.ts` (LISEZMOI), `resetPlan.ts` (« Tout supprimer »).
- Une trace reste tant qu'une session, en mémoire ou à la corbeille, la recouvre ; purge 30 jours après. Elle ne redevient jamais une session.
- Recouvrement de moins de la moitié : la session de la montre est gardée aussi (Q94, réponse du 22/12).
- Tests d'abord : attente soldée, échec d'écriture, rebranchement, trace rangée avant le retrait, une montre pour deux sessions du téléphone, `montre/` ignoré par la synchronisation. Banc : `exe-montre.mjs` (cas D à réécrire, cas « montre d'abord »), `exe-synchroniser.mjs` (`montre/` jamais envoyé).

## Étape 2 : FC de la montre dans la session (après le 327)

- Dans la fiche, GPX jamais réécrit : `hrSource: { kind: 'montre', startMs }` (léger) et `watchHr` (lourd, encodé par écarts, 3 à 18 ko). Une version ancienne garde ces champs sans les montrer.
- `src/core/watchHeartRate.ts` : encoder, décoder, poser la FC sur les points, jamais entre deux mesures trop éloignées. Deux points d'entrée : `prepareTrack` et `analyzeGpx` ; le reste suit sans copie.
- `summaryOptionsKey` : `['montre', startMs]` seulement si `hrSource` existe ; compléter `record.ts`, `summaryInputsChanged`, `blank` (`syncRecordMerge.ts`).
- Garantie à tester : tout est identique avec et sans la FC de la montre, sauf la FC.
- Relecture obligatoire ; le téléphone doit être à jour pour la montrer.

### État de l'étape 2 au 22/12 au soir (branche `lot-296-etape-2`, posée sur l'étape 1 et le 327)

Codée, tests passés. Reste : relecture, vérification complète, banc, rapatriement après l'étape 1.

- Choix (`chooseWatchHeart`) : la ceinture dès la moitié du temps de marche (pauses et trous de la trace ôtés, `heartRateCoverage`, délai `gapS` du profil), seuil `WATCH_HEART_RULES.minBeltShare` ; en dessous, la montre, si elle couvre plus que la ceinture. Remplacement entier.
- Pose (`src/hooks/sessionLibrary/watchHeart.ts`) à la fin de chaque passage des traces : sessions enregistrées par le téléphone, à positions, sans brouillon ni écriture en attente. Une fiche à jour n'est ni relue ni réécrite ; plusieurs traces pour une session : toutes.
- Jamais d'écriture pendant un import ou une synchronisation : la pose s'arrête, sans les attendre ni les retenir, et un passage repart à leur fin. Fiche et résumé calculés d'abord, écrits d'un geste ; une synchronisation qui part pendant cette écriture attend elle seule (`settleRecordWrites` dans `synchronizePhone`).
- Écarts au plan : `hrSource` porte aussi `endMs` (une trace plus complète, arrivée plus tard, est reposée) ; l'empreinte est un texte, `"montre:<début>-<fin>"`, pas une liste, que `summarySeals.ts` aurait prise pour le vélo (part du vol pompée perdue).
- Origine (`isWatchGpx`) : FIT converti par Tracker (ni cap ni millisecondes) ou GPX écrit par Garmin ; sinon pas de FC.
- FC max et VO2 max : le résumé n'a ni `aerobic` ni FC max de test ; l'onglet cardio et le test ne proposent rien à retenir ; la tuile « FC max » de Statistiques l'ignore. La FC moyenne, les zones et la charge la comptent.
- Une FC posée toute seule ne retient pas une session supprimée de l'autre côté (`syncRecordChanged`).
- Vraies sorties (copie du 22/12) : aucune des deux traces de la corbeille ne donne sa FC, la ceinture couvre 100 %, 87 % et 100 % des trois sessions recouvertes. Mesurée à part, la course du 06/11 (ceinture 45 %, montre 54 %, FC moyenne 153 → 160) : sa trace est une session importée, pas une trace de `montre/`, elle ne change donc pas.
- Une analyse ouverte pendant la pose montre la FC de la montre à sa réouverture.

## Étape 3 : comparaison à l'écran, sur ordinateur

Maquette du 22/12 : https://claude.ai/artifact/8CMaFc14QN8pDRSuwg9P54. **Choix de l'utilisateur : la proposition 2**, un interrupteur « Montre » sur la carte (décision au §8 de DECISIONS), avec la trace du téléphone en bleu uni et la montre en orange tant qu'il est allumé. Elle touche la carte, « général » et « graphiques » de tous les sports : à faire dans des pièces partagées. Repères des écarts dans la maquette (15 battements pendant 1 min, 12 m pendant 20 s, 3 km/h de plus chez un seul appareil) : à régler sur les vraies sorties, dans `SPORT_PROFILES`. Demandé aussi : conserver la distance que la montre affiche au poignet, non lue aujourd'hui (`fitParser.ts`, `fitToGpx.ts`) ; les FIT rangés dans `montre/rangees/` permettent de la reprendre pour les sorties passées.

Calculs de l'étape 3b (`src/core/watchCompare.ts`), passés le 22/12 sur les onze sorties qui ont les deux traces (aucune à vélo ni en surf : seuils à revoir à la première) :

| Sortie | Temps commun | Écarts | Lequel croire |
|---|---|---|---|
| Course A | 32 min | trace, 20 s, 21 m | impossible à dire |
| Wing | 1 h 46 | vitesse, 30 s, deux fois ; vitesse, 40 s | la montre, trois fois (vitesse du téléphone perdue ; sa position a sauté) |
| Sortie à pied longue | 1 h 59 | aucun | |
| Test A | 21 min | aucun | |
| Course B | 1 h 02 | trace, 90 s au départ, 31 m | impossible à dire |
| Fractionné A | 19 min | vitesse, 40 s | impossible à dire |
| Test B | 10 min | aucun | |
| Sortie à pied C | 40 min | aucun | |
| Sortie à pied D | 41 min | trace, 6 min, 75 m | impossible à dire (deux dérives lentes) |
| Fractionné B | 34 min | cœur, 7 min, 110 bpm contre 164 | la ceinture |
| Course E | 53 min | aucun | |

- Seuils de la maquette gardés (15 bpm pendant 1 min, 12 m pendant 20 s, 3 km/h à pied, 1,5 m/s ailleurs) : 0 à 3 écarts par sortie. À 8 m, trois de plus sur les onze ; à 10 bpm, trois écarts de cœur de plus sur une seule sortie ; à 0,5 m/s, 14 écarts en wing. Distance habituelle entre les deux traces : 1 à 3 m, moins de 5,2 m neuf fois sur dix (sauf la sortie D).
- Changé : une vitesse « s'emballe » à 2 fois celle de l'autre et 2 m/s de plus (1,5 et 1,5 au départ). Deux verdicts faux ont disparu : une reprise de marche, un départ de répétition.
- Ajouté au plan : quand les deux traces avancent à la même vitesse, elles départagent un écart de vitesse. Les deux premiers écarts de la wing étaient sinon « impossible à dire ».

Limites connues de l'étape 1, laissées telles quelles (relecture du 22/12) : une sortie partie à la même milliseconde des deux côtés reste un doublon, quelle que soit la part couverte ; un ancien FIT en attente peut être importé si la session du téléphone qui le touchait est supprimée par la synchronisation en cours. La reprise de la corbeille prend toute session importée couverte par le téléphone : l'origine montre est à vérifier avant d'en tirer une FC (étape 2).

## Étape 1 faite le 22/12 (dans `main`)

Relue, banc `montre` (115 contrôles), `synchroniser` (153), `synchroniser-sansfil` et `memoire` sans raté.

- Personne n'attend le rangement des traces, et il ne prend jamais `importing` : attendu à la fin d'un branchement, il faisait rendre `busy` à un « Montre seulement » cliqué juste après « Pas maintenant ». Un branchement déjà refusé par « Pas maintenant » ne rend plus `busy` : la montre est relue dès qu'il est refermé. « Tout supprimer » attend la fin du rangement en route.
- Reprise de la corbeille (`trashLeft`, `corbeilleALire` dans `montre/suivi.json`) : la liste des sessions à lire est arrêtée au premier passage, même vide ; chacune en sort une fois lue. Une illisible est retentée à chaque passage (sa fiche seule) jusqu'à ce que la corbeille la purge, à 30 jours.
- Éprouvée sur une copie des vraies sorties : la trace du 13/12 est liée aux deux sessions du téléphone (47 % et 48 %), celle du 22/12 à la sienne (98 %).
- Couverte par le téléphone à moins de la moitié, une sortie de la montre devient une session, que la montre soit lue avant ou après lui : une seule règle, `coveredByPhone` (`src/library/watchIntake.ts`), pour l'import, le retrait et les traces. Un FIT déjà en attente dans ce cas est importé au lancement, sans question, si une session du téléphone le touche encore et si toutes les fiches sont lues.
- Couverte à moitié par une session importée, elle attend comme avant, dite « déjà importée dans Tracker ».
