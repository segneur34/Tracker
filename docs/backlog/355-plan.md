# Plan 355 : fractionné enregistré au poignet

**Contexte.** L'écran « Timer » (`EcranTimer.mc`) n'a pas de vitesse. Le FIT ne garde ni séance ni répétitions, donc Tracker les devine (`detectIntervals`, `LandModule.tsx:527`). La fiche sait déjà ranger `intervals`, et l'analyse coupe la détection dès qu'il y en a (`LandModule.tsx:291`). Rien n'a été modifié, compilé ni lancé dans le simulateur.

## 1. Choix principal : un journal du timer, pas des tours (je m'écarte du §4 de 353-plan)
Un champ au résumé de session garde, pour chaque timer, son départ, ses blocs et ses commandes datées. C'est ce que montre et téléphone s'échangent déjà. Tracker en tire les répétitions par `seriesWithin` / `runLaps` (`src/recording/intervalTimer.ts:553-581`), le même calcul qu'au téléphone.

Pourquoi pas `addLap()` :
- La doc du SDK (`ActivityRecording/Session.html`) dit seulement « true if a lap was successfully created, otherwise false ». Rien sur la pause ; or le timer peut courir pendant une pause de l'enregistrement.
- Dates à la seconde, et inutilisables telles quelles. Dans trois vrais FIT de profils natifs (22 et 24/12), le champ 253 des quatre tours vaut le départ de session. Leur déclencheur 2 (distance) les mêlerait aux nôtres.
- Un tour écrit ne se corrige plus. Une commande du téléphone arrivée en retard, ou un timer parti avant la session, donnerait des bornes fausses.
- Le dernier tour existe toujours (déclencheur 7, fin de session, vu dans le FIT de l'application du 25/12) : il ne dit rien de l'effort.

Contrepartie : un FIT coupé avant son message de session perd le journal ; la détection par la vitesse prend le relais.

## 2. Format du champ
| Élément | Valeur |
|---|---|
| Message, numéro, nom | `MESG_TYPE_SESSION`, **n° 8** (0 à 7 pris), `timers` |
| Type | `DATA_TYPE_UINT16`, `:count => 96` (192 octets), complété par 0xFFFF |
| Budget du message | activite 2 + activite_id 40 + vent ou vagues 2 + 192 = **236 sur 256** (limite dite par `createField`). 8 champs au plus sur l'eau, sur environ 16 |
| Mots 0 à 2 | version (1), nombre de timers écrits, nombre de timers omis |
| Par timer | nb blocs, nb commandes, départ en s (haut, bas), départ en ms |
| Bloc de séries | répétitions (1 à 99), travail, repos : 3 mots |
| Bloc libre | 100 + n° du nom, durée : 2 mots |
| Commande | `n° × 0x4000 + (ms >> 16)`, `ms & 0xFFFF` : 2 mots, ms < 2^30 (12 jours) |

- Place : un timer simple prend 8 mots, une séance de 20 blocs 65 au plus.
- Trop de commandes : la première qui ne tient pas devient « arrêter » à son instant. Les répétitions s'arrêtent là, rien de faux.
- Timer entier sans place : omis et compté.
- Mémoire : aucun modèle serré. `montre.mjs etat` donne 768 Ko aux cinq ; environ 42 Ko employés en session (`LIMITES.md`, relevé du 04/12).
- `createField` lève si le message déborde : l'entourer d'un `try`, comme `mouvementsDe`. La session part alors sans journal.

## 3. Cas limites du journal
| Cas | Comportement |
|---|---|
| Timer parti avant l'enregistrement | départ gardé, répétitions bornées à la trace. Une répétition coupée avant 80 % sort déjà des moyennes |
| Commande du téléphone en retard, « Passer », pause | fusionnée dans `commandes`, journal réécrit |
| Enregistrement en pause, timer qui court | phases gardées telles quelles, comme au téléphone |
| Plusieurs timers | `SuiviTimer` garde ceux remplacés pendant la session |
| Fin de session | écrit dans `sauver()`, seul passage commun à « Enregistrer » et à la fermeture forcée. L'arrêt du timer vient après : `seriesWithin(…, startMs, endMs)` borne à la trace |
| Horloge du téléphone décalée | départ écrit à l'heure de la montre, celle des points : `Horloge` garde aussi l'écart de la montre |
| Séance « Timer » (muscu) du téléphone pendant une session avec GPS | hors du journal (§5). Clé neuve `k` = 1 dans « tm » ; un ancien téléphone ne l'envoie pas, le timer est alors gardé |

## 4. Vitesse sur l'écran
**Moyenne d'une répétition** : distance de `Mesures.distanceM` (intégrale de la vitesse) ÷ temps de travail couvert.
- À chaque position reçue, le pas s'ajoute à la phase de travail. Un pas à cheval sur un changement est partagé au prorata.
- Si le temps de séance n'a pas avancé comme l'horloge (pause, « Passer »), le pas est écarté.
- Moins de la moitié du travail couvert par le GPS : « — ». Seuil en constante nommée, passé en paramètre.

| Situation | Au milieu | Dessous |
|---|---|---|
| Travail, échauffement, retour au calme | vitesse du moment | temps restant, couleur de la phase |
| Repos, bloc « Récupération » | « moyenne de la répétition » et sa valeur | temps restant |
| Séance finie | texte actuel, plus la moyenne de la dernière répétition (sans repos après elle, on ne la verrait jamais) | – |
| À l'arrêt | « 0,0 » | temps restant |
| GPS perdu | « — » | temps restant |
| Départ (3 s), timer ou enregistrement en pause, montre sans session, aucune position reçue (salle, muscu) | **écran actuel**, temps au milieu | actuel |

- Unité : règle de « Général » (`Activite.enNoeuds()`), donc km/h à terre et nœuds en voile et surf.
- « travail 3 / 10 » passe sur la ligne de phase, la ligne « puis… » disparaît (maquette A). Avec plusieurs séries, « · S2 » à la suite, police réduite, à juger sur capture.

## 5. Étapes

**Montre**
1. Nouveau `source/entrainement/JournalTimers.mc`, calcul pur : `journalDesTimers(courses, nbMots)`.
2. Nouveau `source/entrainement/VitesseRepetition.mc`, calcul pur : cumul et moyenne.
3. `Minuteur.mc` (`Horloge`) : écart propre à la montre, conversion d'un instant.
4. `SuiviTimer.mc` : liste des timers faits, alimentée dans `lancer` et `recevoir`, vidée au départ d'une session ; drapeau « journal à écrire », levé aussi par `commander`.
5. `Enregistreur.mc` : champ créé avant `session.start()` pour **toutes** les activités, et **tenu par une variable** (sinon il n'est pas écrit, `PIEGES.md`). Écriture quand le drapeau est levé (`TrackerApp.surSeconde`) et dans `sauver()`. `VitesseRepetition` nourrie dans `recevoirPosition`.
6. `Liaison.mc` : lire `k`.
7. `EcranTimer.mc` : `dessinerPhase` en deux dispositions. Réutiliser `dessinerAnneau`, `policeTexte`, `ecrireSurLigne`, `formaterKmh`, `formaterNoeuds`, `MANQUANT`, `palette.grands` et `palette.moyens` (`FONT_NUMBER_*` n'a pas de virgule). Textes en trois langues.
8. `TrackerDemo.mc`, `monkey.jungle`, `montre.mjs` : scénarios `timervitesse`, `timermoyenne`, `timerjournal` (lance, passe, met en pause, reprend, enregistre). Les scénarios de timer actuels n'ont aucune position : en donner aux deux premiers.

**Lecture**
9. `src/core/fitParser.ts` : aujourd'hui les tours (19) sont ignorés et `readValue` ne rend que le premier élément d'un tableau. Ajouter `sessionDeveloperLists: Record<string, number[]>`, valeurs **brutes** (0xFFFF peut être une vraie moitié d'instant). Les tours restent ignorés.
10. `src/recording/watchTimer.ts` : `readTimerJournal(mots): IntervalRun[]`, avec `decodeBlocks` et `COMMANDS` déjà là. Version inconnue, nombre faux ou mots manquants : liste vide, jamais d'erreur. `watchTimerMessage` envoie `k`.
11. `src/library/fitToGpx.ts` : `intervals` dans la conversion, seulement si `watch` est reconnu.
12. `src/recording/gpxWriter.ts`, `src/core/xml.ts`, `src/library/watchTraces.ts` : les répétitions aussi dans le GPX (balise `tracker:intervals`, JSON échappé, relu par `readIntervalSeries`), sur le modèle de `watchDistanceM`. Le FIT n'est pas gardé : sans cela, « Prendre celle de la montre » les perdrait.
13. `src/hooks/sessionLibrary/importer.ts` (`importFitBytes`) : passer `intervals` à `addGpx`. `addSession.ts:159` et `newRecord.ts:100` font déjà le reste, résumé compris.

**Réunion avec la session du téléphone**
14. La session du téléphone garde ses répétitions. Si elle n'en a **aucune**, elle reçoit celles de la montre, bornées à sa trace (`lapsWithin`). C'est la règle de `completeRecord` (`record.ts:1333`). Trois chemins :
   - montre importée d'abord, puis retirée : `missingEdits` (`sessionEdits.ts:249`), avec `intervals` ajouté à `CarriedEdits`, `RecordPatch` et `applyRecordPatch` (résumé refait) ;
   - téléphone d'abord : `giveWatchDirections`, appelée par `fileWaiting` (`watchTraces.ts`), aujourd'hui seulement s'il y a un vent ou des vagues ; l'élargir ;
   - « Prendre celle de la montre » : `watchTakeOptions` prend celles du GPX de la montre (sa trace est la plus longue), à défaut celles du téléphone.

**Inchangé** : anciens fichiers, profils natifs, tours automatiques, autres applications.
**`SUMMARY_CALC_VERSION` reste à 36** : aucun calcul ne change, et une fiche qui reçoit des répétitions refait son résumé. `RECORD_VERSION` ne bouge pas.

**Ordre** : 1, 3, 9, 10 → **preuve dans le simulateur (§6) avant la suite** → 4 à 6 → 11 à 14 → 2, 7, 8 et captures → vérification → relecture **obligatoire** (calcul, mémoire, enregistrement) → commit « à valider ». Les étapes 1-8 et 9-14 peuvent aller à deux agents une fois le format figé.

## 6. Éprouver sans vraie montre
- **Vecteur commun** : la même liste de mots, écrite en dur dans l'essai Monkey C et dans vitest, prouve que les deux côtés parlent le même format.
- **`TrackerEssais.mc`** : journal vide, simple, à deux timers, blocs libres, débordement, commande en retard, timer avant session. Moyenne à 1 Hz et à cadence variable, changement en milieu de pas, « Passer », pause, trou de GPS, sans position. Choix de la disposition pour chaque état.
- **Simulateur** : `timerjournal`, puis lire le FIT dans `%TEMP%\com.garmin.connectiq\GARMIN\Activities` avec `parseFit` (`outils/banc/charge-ts.mjs`). Le simulateur y écrit bien nos champs actuels (vu le 26/12), mais un seul point : `fitToGpx` le refusera, lire le champ par `parseFit`. Simulateur frais ; un fichier de 107 octets se jette.
- **vitest** : étendre `src/test/fit.fixture.ts` (`value` en tableau). Compléter les tests de `fitParser` (deux boutismes, champ absent), `watchTimer`, `fitToGpx`, `watchTraces`, `sessionEdits`, `library/watchTake`, `hooks/sessionLibrary/watchTraces`. Garder un FIT à tours automatiques sans journal : résultat identique.
- **Banc** : compléter `import-fit.mjs` (FIT à journal, onglet « fractionné » avec les vraies répétitions) ; rejouer `fractionne.mjs` et `montre-comparaison.mjs` ; `passe.mjs` avant/après pour la neutralité.

```
node montre/montre.mjs essais instinct3amoled45mm        (puis fenix7 ; seul « PASSED » fait foi)
node montre/montre.mjs lancer instinct3amoled45mm --demo timerjournal --secondes 20
node montre/montre.mjs capture instinct3amoled45mm --demo timervitesse --secondes 8
node montre/montre.mjs construire <les 5 modèles> --release
npx vitest run montre/montre.test.mjs
npm run verif
```
`installer` : jamais sans l'accord de l'utilisateur.

**Seul un vrai essai dira** : champ accepté et écrit par la montre, lisibilité en courant, moyenne affichée proche de celle de Tracker. Un essai à joindre au 284 : montre seule, 4 × 30 s, un « Passer », une pause du timer, puis synchroniser et ouvrir l'onglet « fractionné ».

## 7. Risques
- 236 octets sur 256, sans marge documentée pour d'éventuels frais cachés. Si le simulateur ou la montre refuse : 80 mots (204 octets).
- Écriture du champ après `session.stop()` : probable (« vent » se change déjà en pause), à prouver au simulateur.
- La moyenne de la montre (vitesse du GPS) et celle de Tracker à pied (positions, corde de 4 s) différeront un peu. Normal.
- Étape 14 : écritures de fiches pendant une synchronisation. Rester dans `writeWatchGift` et `carrySessionEdits`, sans nouveau chemin.

## 8. Règles et documentation
- `CLAUDE.md` : 2 (secondes, jamais nombre de points), 3 (seuils nommés), 6 (distance = intégrale de la vitesse), 10 (cadence variable), 13 (`core/` n'importe pas `recording/` : le décodage va dans `recording/`).
- Après validation : `montre/LISEZMOI.md` (champ n° 8, fichiers, scénarios, nombre d'essais), `docs/montre/APPLICATION.md:90` (le tour par répétition n'est pas retenu), `LIAISON.md` (`k`), DECISIONS §5 et §8, INVENTAIRE.

## 9. Questions pour l'utilisateur (aucune ne bloque)
1. « Veux-tu voir aussi tes répétitions comme des tours dans Garmin Connect ? » **Je recommande non** : Tracker n'en a pas besoin, et leur comportement en pause est inconnu. Ajoutable plus tard.
2. À lui dire, sans question : en salle ou sans GPS, l'écran reste celui d'aujourd'hui, avec le temps au milieu ; en voile et en surf, la vitesse y est en nœuds.
