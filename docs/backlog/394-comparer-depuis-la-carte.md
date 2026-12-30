# 394 · Comparer depuis la carte des sorties

Suite du n° 393. À faire dans la même session que le n° 392 (seconde partie), en deux commits séparés.

## Tel que demandé (30/12)
« prepare le prompte pour quon puisse comparer depuis la fenetre de selection sur la carte avec toutes les trace, juste ce petit lot, si jamais prend en un deuxieme petit a faire en meme temps ( 392 [...] par exemple) »

## Ce qui est à confirmer avec l'utilisateur avant de coder
« La fenêtre de sélection » peut désigner deux endroits :
- la page de liste d'une zone ou des « Sorties semblables » (`/carte/sorties`, `src/pages/OutingSelectionPage.tsx`) ;
- la petite liste à côté de la carte ou dessous, après « Voir sur la carte » (`src/components/OutingResults.tsx`).

Par défaut : un bouton « Comparer » aux deux endroits, vers le même parcours. Rien d'ajouté à la fiche d'une trace touchée (`OutingCard`) ni à son menu (`OutingMenu`), sauf demande.

## Parcours proposé, à montrer en maquette courte
1. « Comparer » dans la sélection : choisir la sortie de départ, parmi les sorties de cette sélection seulement.
2. Cocher les autres : l'écran du n° 393 tel quel. À trancher : montrer d'abord les voisines de la sélection, « Voir toutes » donnant le reste, ou garder toutes les voisines.
3. Le tableau. Chaque retour ramène d'où l'on vient, jusqu'à la carte ou la liste telle que quittée (zone, filtres, tri, cadrage).

Pour « Sorties semblables », la sortie d'origine est déjà connue : proposer d'aller droit à l'étape 2.

## Règles qui ne changent pas (n° 388 et 393, DECISIONS §10)
- À pied et à vélo seulement : bouton absent si la sélection n'en contient aucune ; une zone mêle les sports, seules ces sorties sont proposées au départ.
- 4 sorties au plus, celle de départ comprise ; aucune cochée d'avance.
- « Semblable » (carte : 80 % du trajet en commun, sens indifférent) n'est pas « voisine » (comparaison : même sens, 500 m d'affilée). Une sortie semblable faite à l'envers n'est donc pas comparable : le dire à l'écran, ne pas la laisser disparaître sans un mot.

## Le code aujourd'hui (relu le 30/12, commit 19a3c44a)
- À réutiliser, sans copie : `SessionPicker`, `SelectionBar`, `library/sessionSelection.ts`, `ComparePage`, `SortedSessions` (`onPick`).
- `src/core/parentPage.ts` : l'adresse porte tout l'état (`CompareAddress`, `comparePagePath`, `compareAddressOf`, `compareParent`). Son paramètre `retour` n'accepte qu'une analyse, contrôlée strictement (`analysisAddress`) : l'étendre à la carte (`MAP_RESUME_PATH`) et à une sélection (`SELECTION_PATH`, `selectionOriginOf`), avec le même contrôle strict. Voir aussi `sortedListOf` et `startsFromAnalysis`.
- `src/library/outingSelection.ts` et `useOutingSearch` : une sélection se relit depuis son adresse ; l'étape 1 peut donc la recalculer, sans liste de fichiers dans l'adresse.
- `src/pages/OutingsMapPage.tsx` : appeler `keepView()` avant de partir, comme `openSelection`, sinon la vue est perdue au retour.

## Vérification
Tests de `parentPage` (adresses fausses comprises), banc `comparer` et `carte-sorties`, `tailles` sur les pages touchées. Au téléphone et à l'ordinateur : retour d'Android à chaque étape, zone sans aucune sortie comparable, zone à plusieurs sports.

## Seconde partie : n° 392, GPS perdu en route
Constat relu le 30/12 :
- `receiveHeartSample` (`src/hooks/recorder/reception.ts`) : une fois la trace commencée, le cœur n'est écrit qu'avec une position (`receiveFix`) ; tout ce qui arrive pendant un trou est perdu.
- `addRecordingMark` (`src/hooks/recorder/notes.ts`) rend `null` avant la première position ; un repère à l'heure seule (`lat` et `lon` à `null`) existe déjà pour la muscu.

**À regarder avant de coder** : garder le cœur au journal ne suffit pas. La trace finale n'a aucun point pendant le trou, donc nulle part où le ranger ni le montrer. Il faut dire où il va (fichier GPX ou fiche de la session), ce que la reprise après un arrêt brutal en relit, et ce qu'en font la moyenne et les graphes. Si cela dépasse un petit lot, faire « Note » seule, noter ici ce qu'on a trouvé et le dire à l'utilisateur.

Pièges : HISTORIQUE point 460 (horloge du téléphone en avance sur le GPS ; ne pas partager le repère d'écriture du journal entre battements et positions) ; ne pas inventer de position ; les pauses, la distance et les statistiques d'une sortie sans trou ne bougent pas. Lire DECISIONS §6. Tests `src/hooks/recorder/withoutTrace.test.ts` et `session.test.ts` ; banc `gps-perdu` et `notes`. Relecture obligatoire (enregistrement).

## Maquette (30/12, en attente d'accord)
https://claude.ai/artifact/CkWhPyvDDxjokPDLF4ZRpi : bouton dans la page de liste et dans la petite liste de la carte ; « Sorties semblables » va droit aux coches ; les voisines de la sélection d'abord, « Voir toutes » pour le reste. Question posée : aussi dans la barre « Effacer / Voir les n sorties » ?

## Étude du n° 392 (30/12, lecture du code seulement)
Le cœur du trou dépasse un petit lot ; proposé : « Note » seule d'abord.
- Un trou de 10 s au plus (`gapS`) est déjà compté dans la moyenne : seuls les plus longs perdent du cœur.
- Où le ranger : ni `<trkpt>` sans position (GPX refusé ailleurs, et `parseGpx` ignore ces points dès qu'il y a une trace), ni position inventée. Le plus sûr : une extension de `<trk>`, comme `WATCH_INTERVALS_TAG`, qui survit à une fiche refaite ; la fiche seule (comme `watchHr`) se perdrait avec elle et demanderait une règle de fusion à la synchronisation.
- Ce qui devrait le lire : le résumé (moyenne, zones, charge ; `SUMMARY_CALC_VERSION` à augmenter), `useAnalysisHeart` des modules voile, terre et surf, la FC moyenne du direct, la reprise du journal, et la FC de la montre, qui remplace aujourd'hui toute celle de la trace.
- Les graphes et la carte repèrent chaque valeur par l'indice d'un point de trace : le cœur du trou n'en a pas. À décider avec l'utilisateur : le compter dans les chiffres sans le dessiner, ou le dessiner aussi.
- « Note » : `addRecordingMark` rend `null` sans position ; un repère à l'heure seule suffit, l'analyse le rattache déjà au départ (`locateMarks`), le journal et la reprise le relisent. Piège : ne pas le dater avant le départ.
- Fait le 30/12 : « Note » avant la première position (lot 392) ; sur les graphes au temps, son trait est au départ (`markMinutes`). Le cœur pendant le trou est le n° 395.
