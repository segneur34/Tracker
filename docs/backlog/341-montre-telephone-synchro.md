# 341 · Montre, téléphone et synchronisation

But : une sortie faite avec la montre arrive au bon endroit, avec son vent, son nom et la bonne origine du cœur, même quand un appareil s'est arrêté en route. Une synchronisation ne ramène pas ce qu'on a supprimé et ne se coupe plus en silence.

Opus/high, avec plan et relecture (synchronisation et suppression : obligatoire). Étape 1 indépendante, à avancer si la montre est prête avant. L'étape 6 suit 337 (L3-1 change les mêmes fonctions de fusion) ; rien d'autre n'attend un lot. Rapports : M2, V4, L2, L3, L4, L6 ; contre-vérifications X1, X3, X4 (`~/.claude/plans/relecture-2412/rapports/`).

## Constats couverts (lignes du commit 20f9120b)

| Constat | Où | Défaut | Voulu |
|---|---|---|---|
| M2-1 | `src/library/watchActivities.ts:12-34` | codes des cinq familles (9, 20, 40, 60, 80) inconnus : vent du poignet perdu, Voile rangée en « Bateau » | chaque famille à sa place, vent et vagues gardés |
| V4-1 | `src/library/summary.ts:272`, `src/library/stats.ts:847`, `src/components/HeartRatePanel.tsx:187`, `src/components/FitnessTestPanel.tsx:218` et `:272`, `src/core/watchCompare.ts:431` et `:600`, `src/components/watch/watchTexts.ts:54`, `src/components/watch/watchChartParts.tsx:121` | la FC posée de la montre est exclue de la FC max et de la VO2 max ; celle captée en direct est dite « ceinture » | une source normale partout, et l'origine vraie affichée |
| L3-3 | `src/hooks/sessionLibrary/watchDuplicates.ts:61-71` | nom et notes saisis sur la session de la montre partent à la corbeille avec elle | reportés sur celle du téléphone avant le retrait |
| L2-2, basse | `src/hooks/sessionLibrary/watchTraces.ts:64` (`sessionSpans`), `watchDuplicates.ts:45`, `src/library/watchIntake.ts:219-226` | une muscu ou une nuit oubliée en marche fait disparaître la course de la montre | une séance sans position ne couvre rien |
| L2-4, basse | `src/library/watchIntake.ts` (`watchNotice`, `waiting`) | « gardée pour plus tard » alors que la trace est rangée | dire qu'elle est gardée pour comparer |
| L2-1 | `src/core/watchCompare.ts` (`compareWatch`, `compareSummary`), `src/components/watch/watchTexts.ts:106` (`restHint`), `WatchGapBand.tsx` | « D'accord sur la distance » à côté de deux distances très différentes | dire que l'une est partie plus tard et sur quelle durée porte la comparaison |
| L2-3 | `src/library/watchIntake.ts` (`WATCH_SAME_OUTING_SHARE`), `src/core/watchCompare.ts` (`clipWatchTrack`) | téléphone éteint en route : la fin, que seule la montre a, n'est visible nulle part | le dire, avec un bouton |
| L3-2, basse | `src/library/syncRecordMerge.ts:142-150` (`syncRecordChanged`), `src/library/syncPlan.ts:701` (`changedHere`), `:708` (`revived`) | une session supprimée revient parce que l'application a complété seule sa fiche ailleurs | seule une saisie retient une suppression |
| L4-1, basse | `src/hooks/sessionLibrary/sync.ts:415` et `:447` | programme fermé en plein échange : le téléphone garde son ancienne liste | marqueur posé à la passe suivante |
| L4-2, basse | `src/hooks/leaveGuard.ts:245`, `lifecycle.ts:463` (`flushBeforeExit`), `bureau/main.ts:322-347`, `src/components/PhoneSyncButton.tsx:274` | la croix coupe une synchronisation ou un import sans rien dire | une question avant de fermer |
| L4-3, basse | `MemoryTree.java:156`, `ComputerLinkCommands.java:103-113` | un dossier illisible passe pour vide par le Wi-Fi | une erreur, comme par le câble |

## Décisions prises

- Réponse 3 du 24/12 (DECISIONS §8) : la FC de la montre compte partout, FC max et VO2 max comprises. **La piste de V4 (étendre l'exclusion) est donc à l'envers : on la retire.** Reste vrai : la ceinture seule quand elle a marché, jamais les deux mêlées.
- Réponse 4 : téléphone éteint, montre qui continue : celle du téléphone reste, Tracker le dit et propose « Prendre celle de la montre ». Seuil de 10 min de plus, celui de la question acceptée.
- Règle du 13/12 inchangée : même sortie à partir de la moitié couverte.
- Entraînement de la montre rangé en « Fractionné à pied » : choix par défaut, à changer dans l'analyse.

## Étapes, chacune livrable seule

1. **M2-1**, avant toute installation sur la montre. `direction` devient `'vent' | 'vagues' | null` ; cinq lignes : 9 `wingfoil`/vent, 20 `running`/null, 40 `cycling`/null, 60 `surf`/vagues, 80 `run-intervals`/null, toutes `activityId: null`. Les codes 1 à 8 restent. Commentaire du fichier à reprendre (« de 1 à 8 », `ORGANISATION.md` de Gtracker) : renvoyer à `montre/LISEZMOI.md`.
2. **V4-1.**
   - Retirer l'exclusion aux cinq premiers endroits du tableau. `SUMMARY_CALC_VERSION` augmenté. Commentaires « jamais proposée (22/12) » à corriger.
   - Origine d'une sortie captée en direct : une marque « ceinture » ou « montre » par appareil retenu (`src/platform/beltList.ts`, `HeartRateBeltSettings.tsx`), notée au départ dans un petit champ facultatif et léger de la fiche. **Ne pas réemployer `hrSource`**, qui va avec `watchHr`.
   - Anciennes sorties : quand une trace de la montre recouvre la session et que 90 % des mesures ou plus sont égales à un décalage de 0 à 2 s, l'origine est la montre. À faire dans le passage qui lit déjà ces traces (`watchHeart.ts`), sans toucher à la FC ; et dans `compareWatch`, qui comparait la montre à elle-même : « Le cœur vient de la montre ».
   - Origine inconnue (ancienne sortie sans trace) : ne rien dire plutôt que « ceinture ».
   - **Pic faux.** La FC max du Pratiquant ne change jamais seule : elle passe par « La retenir » ou « Retenir cette FC max ». Pour une FC de la montre : proposer la plus haute valeur *tenue* quelques secondes, pas un pic, et le dire (« lue au poignet, à vérifier ») ; même valeur pour la FC max d'une période et d'un test. Durée dans `HeartRateProfile`, réglée sur les deux sorties qui ont une vraie ceinture et la montre (13/12 à 15 h 05, 22/12 à 11 h 53). Si aucune durée ne ramène la montre près de la ceinture, garder l'avertissement et le dire dans le rapport.
   - Sens inverse, à mesurer : un poignet qui lit trop **bas** gonfle la VO2 max, qui prend les 3 meilleures sorties. Donner la valeur avant et après.
3. **Arrivée de la montre : L3-3, L2-2, L2-4.**
   - L3-3 : nom, notes et lieu corrigé (`place.source === 'user'`) reportés là où la session du téléphone n'a rien, par `completeRecord` restreint à ces champs ; fiche écrite (`writeRecordNow`) avant le retrait, sinon la session reste et l'on réessaie. Plusieurs sessions du téléphone : celle qui couvre le plus. Un brouillon ouvert sur l'une ou l'autre fait attendre.
   - L2-2 : écarter les calculs sans position (`hasPositions`, `src/core/sportProfiles.ts:1330`) dans `recordedSpans`, donc dans toutes les règles à la fois ; une session à classer compte encore. Garder ces séances dans la liste : la garde « deux sessions au même début » les lit.
   - L2-4 : « 1 sortie déjà enregistrée par le téléphone : la trace de la montre est gardée avec elle, pour comparer. », et son pluriel. La phrase des sessions importées (`waitingImported`) reste.
4. **L2-1.** Quand le temps commun est plus court que la session d'une minute ou plus : « La montre est partie 9 min après le téléphone : la comparaison porte sur 40 min. » De même pour un arrêt avant la fin, et les deux ensemble. Voile et surf compris : leur bande écrit les deux distances.
5. **L2-3.** La montre a plus de 10 min de plus que le téléphone : le bandeau de l'arrivée le dit (« la montre a 50 min de plus ») avec le bouton, repris dans la bande de l'analyse pour qui a fermé le bandeau. Le bouton demande confirmation (`askThen`), importe la trace rangée comme session, y reporte la saisie, puis met celle du téléphone à la corbeille (30 jours) ; rien n'est retiré avant que la nouvelle soit écrite. La confirmation dit ce qui se perd (capteurs du téléphone : sauts, pumping). Vérifier qu'elle n'est ni retirée à la synchronisation suivante, ni comparée à sa propre trace.
6. **Synchronisation : L3-2, L4-1.**
   - L3-2 : ne comptent plus altitude du terrain, sauts, revêtement, lieu non corrigé, FC de la montre, ni les champs posés seuls par ce lot et par 337 et 338. Comptent toujours la saisie (`RECORD_EDIT_FIELDS`), `intervals` et `test`. **`keepOf` (`syncPlan.ts:546`) et les fiches futures (`:619-620`) gardent la version large** : deux fonctions, pas une.
   - L4-1 : témoin présent au départ (`running !== null`), téléphone inscriptible et pas un passage à blanc : partir de `phoneChanged = true`.
7. **L4-2.** Fermeture retenue tant que `importing` est vrai : « La synchronisation n'est pas finie. Quitter quand même ? » (ou l'import). La question de la coquille a un texte fixe sur les brouillons : la page lui donne la raison avec sa réponse `coquille:fermeturePrete` ; sans raison, texte d'aujourd'hui. Un brouillon et un échange à la fois : dire les deux. Dans la fenêtre de l'échange : « Vous pouvez fermer cette boîte ». Vérifier la mise à jour et F5.
8. **L4-3.** `children` lève une `IOException` sur un curseur nul ; `lister` refuse un fichier sans taille connue. Suivre les trois appelants (liste du PC, copie de sécurité, `MemoryFolderPlugin`). Le contrôle d'absence de `sync.ts:960` lit le même listage et ne rattrape rien.

## Preuves chiffrées

- M2-1 : trois familles sur cinq mal rangées aujourd'hui (Voile → Bateau et vent perdu ; Surf, vagues perdues ; Entraînement → Course) ; À pied et Vélo justes. La table corrigée passe pour les cinq.
- V4-1 : 9 sorties recouvertes ; 7 portent la FC de la montre (93 à 100 % de mesures égales, décalage 0 ou 1 s), 5 prouvées par FIT et 2 très probables ; les 2 à vraie ceinture : 6 et 9 % d'égalité, 7 et 15 bpm d'écart moyen. FC max du 22/12 à 11 h 53 : ceinture 183, montre 189. VO2 max d'après la FC : 37,1 avec comme sans ces sorties (formule d'avant 342). FC max du Pratiquant : 189, atteinte le 24/10.
- L2-1 : 13/12 à 14 h 15, 6,74 et 5,51 km (montre partie 8,8 min après), temps commun d'accord (5 461 et 5 500 m). L2 compte cinq sorties sur dix avec un départ tardif ; X3 ne garde une contradiction nette que sur **2**.
- L2-2 : 24 sessions sans position dans la mémoire, aucun chevauchement à ce jour. L2-3 : jamais arrivé non plus.
- L3-2 : sur 96 fiches, 44 ont une altitude, 47 des sauts, 10 un revêtement, 72 un lieu. L4-1 : 18 arrêts sur 18 sans marqueur dans la sonde, 0 sur 26 fermetures réelles.

## Tests à écrire

- M2-1 : les cinq codes, vent, vagues, direction inconnue (65535), code neuf inconnu ; repartir de `M2-familles.test.ts` (brouillon de M2) s'il existe encore, sinon des FIT de `src/test/fit.fixture.ts`.
- V4-1 : FC égale décalée d'une seconde, origine montre ; 9 % d'égalité, ceinture ; avec `hrSource`, `aerobic` et FC max de test présents ; pic de 3 s à 205, jamais proposé ; fiche sans le champ, rien d'affiché. Les essais qui gardaient l'exclusion (`watchHeart.test.ts:82` et `:211`) s'inversent.
- Prêts dans la copie figée (`src/test/sondes-relecture/`), à reprendre avec des noms inventés : `L3-montre` (L3-3), `L2-sans-position` et `X3-retrait` (L2-2), les six premiers cas de `L3-automatique` (L3-2), `L4-programme-ferme` (L4-1).
- L3-3 : écriture refusée, rien n'est retiré ; nom déjà donné côté téléphone, gardé ; deux sessions du téléphone.
- L3-2 : nom changé en même temps que l'altitude, la session revient ; lieu corrigé, elle revient ; revêtement seul, elle part ; fiche future et corbeille inchangées.
- L2-1 : téléphone de 0 à 900 s, montre de 300 à 900 s, la phrase dit le retard ; 30 s de retard, rien. L2-3 : 9 et 11 min de plus ; bouton, échec d'écriture, synchronisation suivante sans retrait.
- L4-2 : raison transmise, absente, page figée. L4-3 : `FakeDocuments` à curseur nul, réponse `erreur` pour `lister` et `listerTout` ; fichier sans taille ; `MemoryTreeTest`.

## Vérifications

- `npm run verif`, plus les tests Java (`gradlew testDebugUnitTest`) pour l'étape 8.
- Banc : `montre-comparaison` (textes à mettre à jour), `import-fit`, `cardio`, `niveau`, `statistiques`, `test-fcmax`, `test-vo2`, `reglages` ; programme : `exe-montre` (J2 cite l'ancienne phrase ; cas neufs pour L3-3 et L2-3), `exe-synchroniser`, `exe-sansfil`, `exe-fermeture` (un cas pendant un échange), ensemble par `exe-tous.mjs`.

## Essai au téléphone

Une seule séance, à la prochaine APK, car le lot touche au code de trois essais d'ESSAIS_REFERENCE : synchronisation par le Wi-Fi ; même sortie sur la montre et le téléphone, session de la montre nommée d'abord ; nom changé sur le PC. Y lire l'origine du cœur dans « cardio ».

## À ne pas faire

Toucher à `montre/` ni installer sur la montre ; mêler FC de la ceinture et du poignet ; changer la FC max du Pratiquant sans son geste ; baisser la moitié de recouvrement ; retirer une session avant que l'autre soit écrite ; rétrécir `syncRecordChanged` pour la corbeille ou les fiches futures ; réécrire un GPX ; jouer le banc sur la vraie mémoire ou le vrai téléphone.

## Demandé au lancement du lot (répondu le 25/12 : oui, le reporter, avec la mention « vent saisi montre »)

Vent saisi au poignet : quand la session de la montre est retirée, il part avec elle. Le reporter aussi sur la session du téléphone, si elle n'a pas de vent saisi ? Conseil : oui (étape 3, avec le nom et les notes).
