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
- Recouvrement de moins de la moitié : comportement d'aujourd'hui inchangé (question Q94).
- Tests d'abord : attente soldée, échec d'écriture, rebranchement, trace rangée avant le retrait, une montre pour deux sessions du téléphone, `montre/` ignoré par la synchronisation. Banc : `exe-montre.mjs` (cas D à réécrire, cas « montre d'abord »), `exe-synchroniser.mjs` (`montre/` jamais envoyé).

## Étape 2 : FC de la montre dans la session (après le 327)

- Dans la fiche, GPX jamais réécrit : `hrSource: { kind: 'montre', startMs }` (léger) et `watchHr` (lourd, encodé par écarts, 3 à 18 ko). Une version ancienne garde ces champs sans les montrer.
- `src/core/watchHeartRate.ts` : encoder, décoder, poser la FC sur les points, jamais entre deux mesures trop éloignées. Deux points d'entrée : `prepareTrack` et `analyzeGpx` ; le reste suit sans copie.
- `summaryOptionsKey` : `['montre', startMs]` seulement si `hrSource` existe ; compléter `record.ts`, `summaryInputsChanged`, `blank` (`syncRecordMerge.ts`).
- Garantie à tester : tout est identique avec et sans la FC de la montre, sauf la FC.
- Relecture obligatoire ; le téléphone doit être à jour pour la montrer.

## Étape 3 : comparaison à l'écran, sur ordinateur

Trace de la montre sur la carte, vitesse et FC superposées, écarts, distances (après le 327). Maquette avant tout code.

## État de l'étape 1 au 22/12 au soir (branche `lot-296-etape-1`, pas dans `main`)

Codée, vérification complète passée (7 048 tests), relue, banc `synchroniser`, `synchroniser-sansfil` et `memoire` sans raté. Reste à corriger avant de la rapatrier :

1. **Régression au banc**, reproduite seule : `exe-tous.mjs montre`, cas H2 et H3 (7 ratés sur 112). Après « Pas maintenant », « Montre seulement » ne repose pas la question ; une seule relecture au journal au lieu de deux. Piste : `rereadWatchNow` (`watchPlug.ts`) voit un passage encore en route et rend `busy`. À confirmer sur `main`, où le script passait au lot 314.
2. `src/hooks/sessionLibrary/watchTraces.ts` (vers la ligne 133) : la corbeille est marquée lue même si une entrée ou une session du téléphone n'a pas pu se lire ; la trace du 13/12 pourrait être perdue vers le 12/01. Attendu : nouvel essai.
3. Même ligne : une corbeille sans session n'est jamais marquée lue ; plus tard, un GPX d'une autre origine supprimé à la main serait pris pour une trace de la montre. Attendu : reprise faite une seule fois.
