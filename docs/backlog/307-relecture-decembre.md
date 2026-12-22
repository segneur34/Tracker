# 307 · Relecture de décembre (15/12/2026) : synthèse et lots

Relecture en lecture seule demandée le 15/12 : doublons de code, optimisations faciles, logique générale de l'architecture, défauts. Neuf angles relus par des agents Opus sur une copie figée (commit `929d836`, version 1.1.10), puis une synthèse qui a vérifié dans le code chaque constat moyen ou haut. Les rapports détaillés (preuves `fichier:ligne`, scénarios, sondes) sont hors dépôt, dans `C:\Users\segne\.claude\plans\relecture-1512\` : `angle-A.md` (architecture), `angle-D.md` (doublons), `angle-O.md` (optimisations), `angle-M.md` (mémoire et synchronisation), `angle-B.md` (programme Windows), `angle-E.md` (enregistrement), `angle-C.md` et `angle-C2.md` (calculs), `angle-N.md` (écrans), avec `SUIVI.md` (méthode, décisions du 15/12). Un agent `lot` ou `Plan` lit le rapport de son domaine par son chemin absolu, aux constats cités. Les numéros de ligne valent pour `929d836` : les revérifier dans le code du jour.

Correspondance des lots provisoires de la synthèse avec le reste à faire (inscrits le 15/12, ordre accepté par l'utilisateur) :

| Synthèse | Reste à faire | Zone |
|---|---|---|
| L1 | 308 | Ensuite |
| L2 | 309 | Ensuite |
| L3 | 310 | Ensuite |
| L4 | 311 | Ensuite |
| L5 | 312 | Ensuite |
| L6 | 313 | Ensuite |
| L7 | 314 | Ça attend une occasion (après 309) |
| L8 | 315 | Ça attend une occasion (après 309) |
| L9 | 316 | Ça attend une occasion (paquet calme, après 313) |
| Plus tard (A-2) | 317 | Plus tard |
| Plus tard (B-7) | 318 | Plus tard |
| Q1, Q2, Q3 | Q85, Q86, Q87 | Questions |

---


Copie relue : `C:\Users\segne\tracker-relecture-1512\` (commit `929d836`, version 1.1.10). Rapports : `angle-A.md` (architecture), `angle-D.md` (doublons), `angle-O.md` (optimisations), `angle-M.md` (mémoire et synchronisation), `angle-B.md` (programme Windows), `angle-E.md` (enregistrement), `angle-C.md` et `angle-C2.md` (calculs), `angle-N.md` (écrans). Les lignes citées sont celles de `929d836`.

## Avancement des lots (tenu à jour à chaque lot, dernier point le 22/12)

| Lot | État au 22/12 |
|---|---|
| 308 · outils contre les doublons, tests plus courts | clos le 22/12 (commit 20aebe4, HISTORIQUE, point 404) ; tests en 26 s au calme, visé 20 s, on s'arrête là |
| 309 A · pertes de synchronisation, fichier de réglages | clos le 22/12 (HISTORIQUE, point 408) |
| 309 B · essais sur le vrai moteur, aides communes | clos le 22/12 (HISTORIQUE, point 408) |
| 310 · trace lue en entier, vitesse max | clos le 22/12 (HISTORIQUE, point 396) ; `SUMMARY_CALC_VERSION` 29, commune aux 319 et 320 |
| 319 · vitesse perdue sur l'eau | clos le 22/12 (HISTORIQUE, point 398), essai 263 fait par Claude |
| 312 · écrans | clos le 22/12 (HISTORIQUE, point 409) |
| 320 · vagues du SUP foil | fait (commit « Lot 320 »), essai 266, note `docs/backlog/320-vagues-du-sup-foil.md` |
| 311 · chiffres des onglets | clos le 22/12 (HISTORIQUE, point 397) |
| 321 · Planifier, garder ou supprimer | clos le 22/12 (HISTORIQUE, point 410) |
| 313 · alertes d'Enregistrer, nuit de FC | fait (commit « Lot 313 »), essai 268 ; fiche `docs/backlog/313-alertes-enregistrer.md` |
| 314 · liaison et montre du programme Windows | fait (commit « Lot 314 »), essai 267 ; fiche `docs/backlog/314-liaison-montre-windows.md` |
| 315 · ménage, en deux parties | clos le 22/12 (HISTORIQUE, point 405) ; écriture différée commune (D-6) laissée pour après le 272 ; fiche `docs/backlog/315-menage.md` |
| 322 · garde-fou des suppressions, trouvé au 315 A | clos le 22/12 (HISTORIQUE, point 403) ; même défaut dans Gtracker |
| 323 · vent et manœuvres périmés dans le résumé, trouvé en vérifiant la 1.1.11 | fait le 22/12 (commit « Lot 323 », version 1.1.12 ; HISTORIQUE, point 407), reste la question Q90 |
| 316 · l'enregistreur en morceaux (L9) | fait le 22/12 et clos (commits « Lot 316, étape 1 » et « étape 2 » ; HISTORIQUE, point 416) ; étape 3 abandonnée, remplacée par des scénarios communs ; glossaire dans `docs/GLOSSAIRE.md` |
| 317 · pages en un composant par onglet (A-2) | pas commencé, « Plus tard » |
| 318 · découpage de la liaison sans fil (B-7) | pas commencé, « Plus tard » |

Suite (Fable inutilisable depuis le 21/12 : Opus/high à sa place) : 313 et 314 faits le 22/12 en parallèle ; 315 et 322 faits le 22/12 ; 316 fait le 22/12. Tous les lots L1 à L9 sont faits : il reste les essais 266 à 268 (lots 320, 314, 313) et la question Q90. Relecture close par l'utilisateur le 22/12 (HISTORIQUE, point 420).

APK et installeur 1.1.11 construits le 22/12 avec tous les lots faits (`SUMMARY_CALC_VERSION` 29), programme Windows installé, tout envoyé sur GitHub ; APK à installer après l'essai 262. La copie figée `C:\Users\segne\tracker-relecture-1512\` a été supprimée le 22/12, à la clôture du 307 ; ses tests d'essai sont dans `~/.claude/plans/relecture-1512/sondes-relecture/`.

## 1. En bref

- Le code est sain dans son ensemble : rangement net et surveillé par un test, très peu de copier-coller, aucune faille dans la liaison sans fil, mêmes chiffres dans l'analyse et dans la liste.
- Un défaut grave : une saisie faite sur l'ordinateur (nom, notes, matériel) peut être perdue sur les deux appareils si la synchronisation tombe pendant que le téléphone recalcule ses résumés, après une mise à jour. À corriger en premier.
- Des chiffres faux ou des pertes moins graves : un seul point mal daté dans un GPX coupe tout le reste de la sortie ; une pause fausse la FC d'un kilomètre ; un vélo à 11 km/h peut afficher 60 km/h de vitesse max ; un fichier lu par le Wi-Fi peut arriver coupé.
- Quelques gestes perdent du travail sans prévenir : l'éditeur des séances, un champ tapé puis le retour d'Android, un itinéraire en cours quand Android ferme l'application. La carte d'une analyse peut aussi rester vide quand la fenêtre s'élargit.
- Doublons : une trentaine d'endroits où la même règle est écrite deux ou trois fois, dont six ont déjà commencé à diverger. Les deux outils décidés le 15/12 empêcheront d'en ajouter.
- Le fichier de l'enregistrement a plus que doublé depuis novembre (2 500 lignes). Il est à découper, pendant un paquet calme.
- Sur ce PC, les tests passent un tiers de leur temps à attendre une minuterie de Windows : la vérification peut durer deux fois moins.
- Réponse à votre question du 09/12 (lot 303) : la mention « pris du téléphone » du fichier de réglages du PC est recopiée à chaque écriture. Elle n'a aucun effet sur le bandeau ; elle est corrigée avec la synchronisation (L2).
- 57 constats, aucun faux ; 9 lots proposés ; 3 questions.

## 2. Vérification des constats moyens et hauts

Chaque constat moyen ou haut a été relu dans le code aux lignes citées. M-1 et C-1 avaient été vérifiés par l'orchestrateur.

| Constat | Gravité | Lu | Verdict |
|---|---|---|---|
| M-1 cache des fiches | haute | `library/libraryCache.ts:79`, `hooks/sessionLibrary/recordWrites.ts:75` (orchestrateur) ; sonde `M-cache-ment.test.ts` en échec comme attendu | **confirmé** |
| C-1 point daté trop tard | moyenne | `core/gpxParser.ts:589`, `:626-627` (orchestrateur) ; sonde C-1 (301 points lus sur 600) | **confirmé** |
| A-1 / E-1 `useRecorder` | moyenne | 2 522 lignes (1 100 à `312d13c`), 46 `let` au niveau du module. Les trois remises à zéro (`:1925-1956`, `:1331-1358`, `:2425-2436`) ont été comparées : `abandonResume` et la fin de `stopRecording` ne remettent ni `lastReceivedMs`, ni `belowSinceMs`, ni `pendingBreak`, ni `lastFlushMs`, ni `startedAtMs`, ni `recordingBelt`, ni `beltError` ; seul `stopRecording` remet `sourceError`. | **confirmé** |
| D-1 copie de l'exécutant dans les essais | moyenne | `test/syncFolder.fixture.ts:361`, `:466-473` (fusion sans regarder les conflits) contre `hooks/sessionLibrary/sync.ts:905-916` (repli « copie entière » sur conflit) et `:779-782` (`writeNew`) ; 118 appels dans `syncPlan.test.ts:40` | **confirmé**, gravité ramenée à **basse** : M-3 montre que l'exécutant réel a ses propres essais de coupure (`sync.test.ts:1359-1411`) ; il reste quatre trous |
| O-1 minuterie de Windows dans les tests | moyenne | `test/library.fixture.ts:22` (`tick` = `setTimeout(0)`), `:28-35` (`settle`, jusqu'à 20 000 tours), `hooks/sessionLibrary/store.ts:144`. Mesuré à nouveau : 15,2 ms par `setTimeout(0)` sur ce PC | **confirmé** (durées de la passe complète non remesurées) |
| M-2 relecture pendant un import ou une suppression | moyenne | `scan.ts:127` (`knownNames` refait du listage), `:196` (`lib.all` remplacé en bloc), `lifecycle.ts:394-429` (`lib.opening` posé seulement à l'appel), `importer.ts:226` (l'import n'attend `lib.opening` qu'une fois, avant sa boucle) | **confirmé** pour le mécanisme ; scénario probable |
| B-1 fichier lu coupé par le Wi-Fi | moyenne | `bureau/sansFil.ts:534-539` (seuls le début et la longueur de chaque bloc sont contrôlés), `ComputerLinkCommands.java:187` (`min(longueur, taille − début)`), `bureau/telephone.ts:886` (taille reçue comparée au listage) | **confirmé** : un fichier qui a grossi arrive coupé, sans erreur. La suite dans le moteur n'est pas montrée |
| C-2 FC des tranches avec pause | moyenne | `running/kilometerSplits.ts:88-97` : FC brute pondérée par la durée du pas, reprise de pause comprise ; seul `hr > 0` est exigé | **confirmé** |
| N-1 carte vide après élargissement | moyenne | `components/AnalysisMap.tsx:113` (`expanded ? null : layers`), `:81-85` (seule la rotation referme), `MapExpandedOverlay.css:2-6` (vue cachée hors de la requête téléphone, la même que `NARROW_QUERY`, `useNarrowScreen.ts:9`) | **confirmé** |
| N-2 éditeur des séances | moyenne | `pages/TrainingSessionEditPage.tsx:35-87` : seule la croix compare (`requestClose`), aucun `useLeaveWarning` | **confirmé**. DECISIONS §5 (25/10) dit « Enregistrer ramène à la liste, comme le retour d'Android » : c'est la destination, pas l'abandon des changements. La règle de CLAUDE.md tranche (« un brouillon non enregistré demande toujours confirmation ») |
| N-3 itinéraire en cours non gardé | moyenne | `hooks/usePlannedRoute.ts:40-43` ne garde que le profil de calcul ; l'itinéraire vit dans l'état de la page (`PlanningPage.tsx:406`, `:559-563`) | **confirmé** ; question de produit (Q3) |

Trois constats bas qui pèsent sur l'ordre des lots ont aussi été contrôlés et sont confirmés :
- E-2 : `useRecorder.ts:503-506`, `onSourceError` remplace toute l'alerte.
- B-2 : `bureau/sansFil.ts:1610`, `ping` envoyé sans condition ; `Commandes.enCours` (`:453`) permet la garde.
- C-3 : `core/kinematics.ts:646`, `directMs` est écrit sur le point sauté et sur son suivant.

- **Faux** : aucun.
- **Douteux**, gardés mais à confirmer dans leur lot (tous de gravité basse) :
  - E-3 : effet du verrou de veille de 6 h, à voir au téléphone sur batterie.
  - N-5 : perte du champ au retour d'Android, à confirmer au banc par `trackerBack()`.
  - M-5 : deux règles de « même fichier », sans scénario réaliste aujourd'hui.
  - A-6 : un abonné de la ceinture qui lève une erreur n'est pas montré ; le doublon, lui, est certain.

## 3. Table des constats dédoublonnés

63 constats bruts, 57 après fusion. Les fusions :
- A-1 avec E-1 ;
- A-5 avec D-3 et M-4 ;
- D-1 avec M-3 ;
- D-8 avec M-5 ;
- C-5 avec C2-2.

D-15 est partagé entre deux lots, d'où ses deux lignes ; C2-3 est le C2-a provisoire.

| Id | Type | Gravité | Titre court | Lot |
|---|---|---|---|---|
| O-1 | optimisation | moyenne | Tests : un tiers de la passe attend la minuterie de Windows (15 ms) | L1 |
| O-2 | optimisation | basse | `liveStats.test.ts` borne la passe (25 s) | L1 |
| D-16 | doublon | basse | 1 457 lignes en double dans les scripts du banc | L1 (compté), puis au fil de l'eau |
| M-1 | défaut | **haute** | Cache des fiches : saisie de l'ordinateur perdue des deux côtés après un balayage | L2 |
| M-2 | défaut | moyenne | Relecture pendant un import ou une suppression : session absente ou revenue | L2 |
| B-1 | défaut | moyenne | Wi-Fi : un fichier qui a grossi depuis le listage est lu coupé, sans erreur | L2 |
| M-7 | architecture | basse | Règles du magasin `lib` tenues par chaque écrivain (cause de M-1 et M-2) | L2 |
| M-6 | défaut | basse | Fichier de réglages du PC qui se dit « pris du téléphone » à tort (question du 09/12) | L2 |
| D-1 + M-3 | doublon (divergé) | basse | Essais du plan sur une copie de l'exécutant ; quatre gardes réelles sans essai | L2 |
| D-8 + M-5 | doublon | basse | Aides des deux exécutants recopiées, deux règles de « même fichier » | L2 |
| D-2 | doublon (divergé) | basse | Mise de côté écrite trois fois, le téléphone d'essai a moins de gardes | L2 |
| D-10 | doublon | basse | Fichier reçu et montre : même lecture du compte rendu d'import | L2 |
| C-1 | défaut | moyenne | Un point daté trop tard efface toute la suite de la trace | L3 |
| C-3 | défaut (chiffre faux) | basse | Vélo à 1 Hz : une pointe suivie d'un recalage passe l'écrêtage (vmax 60 km/h) | L3 |
| C-2 | défaut | moyenne | FC par kilomètre tirée par le point de reprise d'une pause | L4 |
| C-4 | défaut | basse | D+ des tranches ≠ D+ de la session | L4 |
| C-5 + C2-2 | doublon (formule) | basse | FC plausible et FC moyenne d'une plage écrites de trois façons (tranches, VO2, tests) | L4 |
| C2-1 | défaut | basse | Fractionné : répétition commencée avant le premier point, vitesse sous-estimée | L4 |
| C2-3 | défaut (écart à DECISIONS §1) | basse | Courbe du vent coupée après 30 min sans manœuvre | L4 |
| N-1 | défaut | moyenne | Carte d'analyse vide quand la fenêtre s'élargit, vue agrandie ouverte | L5 |
| N-2 | défaut | moyenne | Éditeur des séances : retour, flèche et barre jettent les changements | L5 |
| N-3 | défaut (question) | moyenne | Itinéraire en cours perdu si Android ferme l'application | L5 (si oui à Q3) |
| N-5 | défaut | basse | Champ tapé puis retour d'Android : valeur perdue sans question | L5 |
| D-7 | doublon | basse | État de la carte agrandie recopié dans les trois modules | L5 |
| D-4 | doublon (divergé) | basse | Fermeture « retour + Échap » écrite cinq fois | L5 |
| N-4 | doublon (divergé) | basse | Planifier : surbrillance à part, un bloc rouvert rallume ses couleurs | L5 |
| N-6 | optimisation | basse | Planifier redessiné en entier à chaque « ? » | L5 |
| E-2 | défaut | basse | Alerte d'Enregistrer écrasée : des alertes vraies disparaissent | L6 |
| E-3 | défaut | basse (à vérifier) | FC de nuit : verrou de veille de la ceinture lâché à 6 h | L6 |
| E-4 | doublon (divergé) | basse | Notification de l'enregistrement construite trois fois en Java | L6 |
| D-15 (alertes, `formatMeters`) | doublon (divergé) | basse | Aides de texte des alertes ; `formatMeters` du direct sans garde | L6 |
| B-2 | défaut | basse | `ping` de fond qui coupe une commande longue (« le téléphone ne répond plus ») | L7 |
| B-3 | défaut | basse | Montre rebranchée pendant l'import : fichiers marqués « plus tard » | L7 |
| B-5 | défaut | basse | Horloge du PC en retard : certificat refait, réappairage de tous les téléphones | L7 |
| B-4 | optimisation | basse | Guet de la montre : 600 processus par heure | L7 |
| A-5 + D-3 + M-4 | doublon (divergé) et défaut | basse | Noms du dossier mémoire et suffixes recopiés ; `reglages` accepté comme mémoire | L8 |
| D-5 | doublon (divergé) | basse | Tables de FC de repos et de VO2max lues de deux façons | L8 |
| D-6 | doublon | basse | Écriture différée d'un index, trois copies | L8 (après le 272) |
| D-9 | doublon | basse | Ponts du programme Windows et abonnements natifs | L8 |
| D-11 | doublon | basse | Sons TS et Java sans test de parité (la veille GPS part en L9) | L8 |
| D-12 | doublon | basse | Dates et heures mises en forme hors de `calendar.ts` | L8 |
| D-13 | doublon | basse | Plan local recalculé malgré `planeProjection` | L8 |
| D-14 | doublon | basse | `unescapeXml` écrit deux fois | L8 |
| D-15 (reste) | doublon | basse | Petites aides recopiées | L8 |
| A-3 | code mort | basse | Restes de « Récupérer » dans `phoneCable.ts` | L8 |
| A-4 | code mort | basse | Exports morts ou appelés seulement par les tests | L8 |
| A-6 | doublon | basse | `createListeners` rangé dans `hooks/`, huit copies dans `platform/` | L8 |
| B-6 | architecture | basse | Compatibilité avec une « coquille plus ancienne » qui ne peut pas exister | L8 |
| O-3 | optimisation | basse | « Enregistrer la session » refait le résumé sur le fil (1,6 s figées en longue voile) | L8 |
| O-4 | optimisation | basse | Démarrage : 1,19 Mo de JS ; React Router en version de développement | L8 |
| A-1 + E-1 | architecture | moyenne | `useRecorder.ts` : 2 522 lignes, 46 variables, trois remises à zéro divergées | L9 |
| A-7 | architecture | basse | Trous du test d'architecture (paquets, cycles, règle 12) ; ETAT §3 divergé | L9 |
| A-8 | architecture | basse | `hooks/` mêle hooks de React et services sans React | L9 (règle seule) |
| E-5 | architecture | basse | Deux veilles « GPS perdu » en même temps sur le téléphone | L9 |
| A-10 | architecture | basse | Quatre noms pour le « calcul », pas de glossaire | L9 (passe doc) |
| A-9 | architecture | basse | 1 034 renvois « lot N » dans le code | Q1 (L9 si oui) |
| A-2 | architecture | basse | Planifier, surf et terre restent des fonctions uniques, qui grossissent | Plus tard |
| B-7 | architecture | basse | `sansFil.ts` : six rôles, le dernier listage tenu à trois étages | Plus tard (après L2 et L7) |

## 4. Lots proposés, dans l'ordre

Les numéros L1 à L9 sont provisoires ; l'orchestrateur posera ceux du reste à faire (prochain : 308).

Les 57 constats tiennent en 9 lots, conformément à la préférence de l'utilisateur pour de gros lots (mémoire du 09/11). Trois choix de regroupement :
- la synchronisation forme un seul lot, avec ses pertes, ses doublons et ses essais (L2) ;
- le ménage des doublons absorbe les deux optimisations de l'application (L8) ;
- les petites reprises vont dans le lot qui touche le même fichier : M-6 en L2, le commentaire du pare-feu en L7, le glossaire et ETAT §3 en L9.

Rangement dans `docs/BACKLOG.md` :
- **Ensuite** n'admet que 7 éléments et le 296 y est déjà. L1 (décision du 15/12) puis L2 à L6 (pertes, chiffres faux, usages cassés) y entrent en tête.
- L7 à L9 vont dans **Ça attend une occasion**, sous leur condition (« après L2 », « paquet calme »).
- A-2 et B-7 vont dans **Plus tard**.

Modèle et effort sont donnés d'après `docs/MODELES.md`. Les essais au téléphone ou au PC se limitent à quatre en tout.

### L1 · Deux outils contre les doublons, et une vérification plus courte
- Contenu, en trois étapes :
  1. **Détecteur de clones** : repris de `outils-D/clones.mjs` dans `outils/` et appelé par `npm run verif`. Le compte est figé par zone (`src/`, `bureau/`, `outils/` à part) et ne peut que baisser, sur le patron du relevé des styles en ligne (`outils/styles-en-ligne.mjs`, `theme/inlineStyles.test.ts`). Les ressemblances de hasard et les copies voulues (TS/Java avec test de parité, `test/gpxParser.legacy.ts`) sont marquées ou écartées. Point de départ mesuré par D : 47 paires, 573 lignes dans `src/`.
  2. **Index des fonctions exportées** : généré par `outils/fonctions.mjs` (repris de `outils-D/fonctions.mjs`) avec nom, première ligne du commentaire, fichier et dossier. La vérification le refuse s'il est périmé. On l'interroge par `node outils/fonctions.mjs <mot>`, sans jamais le lire en entier. La règle (« le consulter avant d'écrire une fonction utilitaire ») est écrite dans CLAUDE.md à la passe doc, et les briefs de lot la reprennent.
  3. **Tests plus courts sous Windows** (O-1, O-2) :
     - d'abord la ligne du profileur dans `src/test/setup.ts`, au gain prouvé (passe 33,7 → 27,8 s) ;
     - puis `settle` et les tests de corbeille et de montre sous horloge simulée, en gardant sur la vraie horloge les deux tests d'entrelacement (`useRecorder.test.ts:1384`, `useSessionLibrary.balayage.test.ts:244`), et la ligne retirée si le gain tient ;
     - enfin `liveStats.test.ts` coupé en deux ou trois.
     - Attendu : 34 à 38 s → environ 20 s. L'étape est placée ici parce que c'est de l'outillage : chaque lot suivant en profite, et elle compense le temps du détecteur.
- Constats : décision du 15/12 ; O-1, O-2 ; D-16 compté par le détecteur (les scripts du banc se rangent ensuite au fil de leurs retouches, `outils/banc/traces.mjs` et `programme.mjs`).
- Taille : petit. **Sonnet/high**. Les pièces existent et le brief cite les fichiers.
- **Neutre** (outillage). Essais : aucun.

### L2 · Synchronisation : aucune saisie perdue, aucune session qui disparaît, essais sur le vrai moteur
- Contenu, dans cet ordre :
  1. **Pertes** (M-1, M-2, M-7, B-1) :
     - Le cache garde le tampon sous lequel la mémoire tient la fiche (`lib.diskStamps`). L'entrée est retirée si le listage frais diffère. La sonde `M-cache-ment.test.ts` devient un test, avec un test pur de `nextCacheEntries`.
     - La relecture attend les ajouts et suppressions en cours (une promesse des ajouts, comme `settleRecordWrites`), ou garde les ajouts récents et écarte `removing`.
     - Les écritures de `lib.all`, `knownNames` et `diskStamps` passent toutes par `memory.ts`, avec un contrôle dans `couches.test.ts`.
     - Côté PC, la lecture par le Wi-Fi vérifie après le dernier bloc qu'il ne reste rien (un `lire` d'un octet à `debut = taille` doit revenir vide). Test avec un faux téléphone qui fait grossir un fichier entre `lister` et `lire`.
  2. **Essais sur le vrai moteur** (M-3, D-1) :
     - trois cas sur l'exécutant réel : reste de taille différente, GPX coupé entre le plan et la copie, deux copies sur le téléphone avec un champ changé des deux côtés ;
     - puis `syncPlan.test.ts` passé par `executeSync` ; la copie de test et ses aides (≈ 170 lignes) sont retirées.
  3. **Aides communes** (D-8, M-5, D-2, D-10) :
     - `hooks/sessionLibrary/syncFiles.ts` commun aux deux exécutants, avec une seule règle de « même fichier » ;
     - gardes du câble ajoutées au téléphone d'essai, avec un test commun de cas de mise de côté ;
     - `singleFileOutcome` et `singleFlight` pour les arrivées de fichiers.
  4. **Fichier de réglages** (M-6) : `source` retiré quand l'empreinte ne vaut plus.
- Taille : gros (deux à trois sessions). **Opus/high**, plan par l'agent `Plan`.
- **Neutre** : au pire une fiche relue de plus au lancement, ou une lecture refusée et reprise à la passe suivante. Preuve : tests, banc `exe-synchroniser`.
- Essais : aucun.
- **Pas d'APK avec un lot qui augmente `SUMMARY_CALC_VERSION` (L3, peut-être L4) avant l'étape 1 de L2** : un recalcul complet au téléphone pendant une synchronisation, c'est exactement le scénario de M-1.

### L3 · Trace lue en entier et vitesse max juste
- Contenu :
  - Le lecteur GPX et `heartRatePointsFrom` n'écartent que le point (ou la courte suite) hors d'ordre, plus tout ce qui suit.
  - La réparation d'une pointe n'écrit plus une vitesse elle-même impossible (piste a de C-3), ou l'écart se mesure sur le pas du candidat (piste b).
  - Tests : « point daté de 12 h plus tard au milieu » et « pointe + recalage : même vitesse max à 1 et 5 Hz ».
  - `SUMMARY_CALC_VERSION` augmenté.
- Constats : C-1, C-3.
- Taille : petit, mais c'est le filtre central : la neutralité est à prouver sur toutes les analyses. **Fable/high** (algorithmique du noyau, MODELES).
- **Visible** sur les seules traces touchées ; neutre ailleurs, prouvé au banc (texte identique sur toutes les analyses).
- Essais au téléphone : aucun. Vérification à l'œil sur vos sorties : la vitesse max des sorties à vélo à 1 Hz.
- Dépend : étape 1 de L2 ; validation du lot 298 (même filtre, `detourSpikes`, à valider en 1.1.04).

### L4 · Chiffres des onglets justes : tranches par kilomètre, fractionné, tests guidés, courbe du vent
- Contenu :
  - FC des tranches lissée, bornée, sans pause ni trou, comme `forEachCounted`.
  - D+ des tranches tiré d'un seul état d'hystérésis coupé aux bornes : la somme vaut le total.
  - `validBpm` partout hors de la FC de nuit.
  - `timeSpanHeartRate` pour les FC moyennes des deux tests guidés.
  - Vitesse d'une répétition mesurée sur sa part couverte par la trace (`valueAtTime(…, 'null')` à la place de `sampleAt`).
  - Courbe du vent et lecture au survol au vent global au-delà de 30 min sans manœuvre, comme l'écrit DECISIONS §1.
  - `SUMMARY_CALC_VERSION` augmenté si les cases de VO2 changent.
- Constats : C-2, C-4, C-5 + C2-2, C2-1, C2-3.
- Taille : petit. **Sonnet/high** (bugs avec reproduction).
- **Visible** : onglet « tops » › « Par kilomètre », répétitions des séances touchées, FC des tests au battement près, graphe du vent. Le reste est neutre au banc (`graphes`, `general`, `virages`).
- Essais : aucun.

### L5 · Écrans : rien de perdu en quittant, carte jamais vide, Planifier sur la surbrillance commune
- Contenu :
  - Un `useExpandedAnalysisMap` commun aux trois modules (D-7). Il referme la vue agrandie quand l'écran sort de la disposition téléphone (N-1).
  - `useLeaveWarning` dans l'éditeur des séances (N-2).
  - Le focus est rendu au début de `dispatchBack`, ce qui valide le champ (N-5).
  - `useCloseOnEscapeOrBack` dans `Dialog`, la carte agrandie et le choix de la photo (D-4).
  - Planifier : revêtement et « Voir sur la carte » passent par `useMapHighlight`, `useExclusiveToggles` est retiré, les aides sont lues dans de petits composants (N-4, N-6).
  - Si oui à Q3 : l'itinéraire en cours gardé sur l'appareil, sur le patron de `sessionDraftStore` (N-3).
- Constats : N-1, D-7, N-2, N-5, D-4, N-4, N-6, N-3.
- Taille : petit à moyen. **Opus/high** (trois modules et Planifier).
- **Visible** :
  - une question en sortant d'une séance modifiée ;
  - Échap ferme deux couches de plus ;
  - la carte reste dessinée ;
  - un bloc rouvert de Planifier ne rallume plus ses couleurs ;
  - l'itinéraire est retrouvé.
- Banc : `zoom-carte` à 390 puis 1 280 px, `trackerBack()` après un champ tapé, `planification-graphes`, `planification-verrou`.
- Essai au téléphone (seulement avec N-3) : tracer un itinéraire de quelques points, puis fermer Tracker depuis les applications récentes et le rouvrir → Planifier retrouve l'itinéraire.
- Après validation du 293 (Planifier).

### L6 · Enregistrer : des alertes qui ne s'effacent plus, une nuit de FC tenue
- Contenu :
  - Une alerte par cause dans l'état ; le texte se compose à l'affichage et les six aides de texte disparaissent. Deux tests de scénario : localisation coupée puis rendue pendant une perte de la ceinture, et journal mis de côté puis capteurs en échec.
  - `formatMeters` du direct importé de `core/units.ts`.
  - L'échéance du verrou de veille de la ceinture posée sur la garde reçue (12 h).
  - La notification et son canal construits une seule fois en Java (`FOREGROUND_SERVICE_IMMEDIATE` pour la muscu).
- Constats : E-2, D-15 (alertes, `formatMeters`), E-3, E-4.
- Taille : petit. **Opus/high** (enregistreur, page et Java).
- **Visible** seulement dans les cas cités : alerte gardée, notification de la muscu sans retard. Banc `enregistrer` identique.
- Essai au téléphone : **une nuit de FC sur batterie**, pas sur le chargeur → la courbe couvre toute la nuit, y compris après 6 h.
- Avant L9 : l'alerte par cause est la première pièce sortie de l'enregistreur.

### L7 · Programme Windows : liaison sans fil et montre fiables
- Contenu :
  - Plus de `ping` de fond pendant une commande.
  - Une annonce de la même montre n'est plus vidée au rebranchement.
  - Le certificat est jugé sans sa date de début.
  - Le guet de la montre part du message de Windows à chaque branchement (`hookWindowMessage`, `WM_DEVICECHANGE`), avec un relevé de sûreté lent.
  - Commentaire d'en-tête de `bureau/pareFeu.ts:30-34` mis à jour.
  - Tests en minuteries factices et avec une horloge reculée.
- Constats : B-2, B-3, B-5, B-4.
- Taille : petit. **Opus/high**.
- **Visible** :
  - la montre est vue en une à deux secondes ;
  - plus de faux « le téléphone ne répond plus » ;
  - plus de fichiers « non importés » au rebranchement.
- Essai au PC, avec la montre : brancher → vue en une à deux secondes ; pendant l'import, débrancher puis rebrancher aussitôt → toutes les sorties importées.
- Après L2 (même fichier `sansFil.ts` pour B-1).

### L8 · Ménage : doublons, code mort et optimisations faciles
- Contenu, par étapes :
  - `core/folderNames.ts` : sous-dossiers et suffixes en un seul endroit. `reglages`, `corbeille` et `synchro` sont refusés comme mémoire, et `nativeConstants.test.ts` compare aussi `remoteTemps.ts`.
  - `core/normTables.ts`.
  - Formateurs de `calendar.ts`.
  - `planeProjection`.
  - `unescapeXml` dans `core/xml.ts`.
  - Petites aides de D-15.
  - Restes de « Récupérer » et exports morts ; les tests des enveloppes portent sur la fonction que l'application appelle.
  - `createListeners` dans `core/`, repris par `platform/` en mode sûr.
  - Membres du pont du programme Windows rendus obligatoires et gabarit commun des ponts et des abonnements natifs (A-3, B-6 et D-9 ensemble).
  - Test de parité des sons TS et Java.
  - Écriture différée commune (D-6), dans le 272 ou juste après, jamais en parallèle.
  - Enfin les optimisations :
    - `resummarize` et `summarizeGpxText` passent par le worker ;
    - repère `launchMark('script')` en tête de `main.tsx`, lu avec la mesure du 272a ;
    - React Router en version de production ;
    - images de démarrage Android en WebP (≈ 2 à 3 Mo d'APK en moins) ;
    - repli en ligne du worker et synchronisation chargés à la demande, seulement si la mesure le justifie.
- Constats : A-5 + D-3 + M-4, D-5, D-6, D-9, D-11 (sons), D-12, D-13, D-14, D-15 (reste), A-3, A-4, A-6, B-6, O-3, O-4.
- Gain : ≈ 600 lignes de moins, dont ≈ 300 de code mort ; plus de gel d'environ 1,6 s en enregistrant une longue voile.
- Taille : gros mais mécanique (deux sessions). **Sonnet/high**.
- **Neutre** au banc (texte identique, programme Windows compris), sauf le refus d'un sous-dossier choisi comme mémoire (une phrase).
- Essais : aucun de plus que la mesure du 272a, déjà prévue.
- Après L2 (mêmes fichiers de synchronisation).

### L9 · L'enregistreur en morceaux
- Contenu, en trois étapes :
  1. **Test d'architecture durci** : paquets permis par dossier, aucun cycle de valeur entre fichiers, règle 12 complétée, frontière « un fichier sans React de `hooks/` n'importe pas un hook ». Il protège le découpage. À la passe doc : glossaire d'une page (famille, traitement, calcul, activité, support), et ETAT §3 qui renvoie au test au lieu de recopier sa table.
  2. **Découpage** :
     - un objet de session remplace les 46 variables, et les trois listes de remise à zéro disparaissent ;
     - huit parties sous `hooks/recorder/`, la reprise en premier ;
     - sur le patron du lot 113, avec un test des couches.
  3. **Une seule veille du GPS sur le téléphone** : le service veille et prévient la page ; la copie TS de la veille ne sert plus qu'au navigateur.
- Constats : A-7, A-8 (règle seule), A-10, A-1 + E-1, E-5, D-11 (veille GPS) ; A-9 si oui à Q1 (cliquet sur les renvois « lot N », sans passe d'ensemble).
- Taille : gros (plusieurs sessions). **Opus/high**, plan par l'agent `Plan`. Pendant un paquet calme, après L6.
- **Neutre** : tests existants inchangés.
- Essai au téléphone : une sortie de 20 min, fermer Tracker en route puis le rouvrir ; couper la localisation une minute écran allumé, puis écran éteint → la session est entière et « GPS perdu » sonne les deux fois.

**Plus tard**, sans lot maintenant :
- Planifier, puis le surf, puis l'analyse à pied et à vélo, en un composant par onglet (A-2, patron du lot A). Planifier en premier : c'est lui qui grossit le plus vite.
- Découpage de `sansFil.ts` et `telephone.ts`, avec un objet « échange » rendu par le listage (B-7), après L2 et L7.

## 5. Questions à l'utilisateur

**Q1 · Deux restes de la préparation à la vente : les garder ou les lever ?**
- Quand la vente de la partie voile et surf seule était envisagée, le code a été rangé pour qu'elle puisse s'en détacher : c'est la règle 13. Ce rangement contraint un peu chaque lot et ne sert plus.
- De même, le code cite 1 034 fois « lot N ». C'est utile à Claude pour retrouver l'historique, mais bruyant à lire.
- **Par défaut : tout garder tel quel** (aucun travail, rien ne casse), et ne plus en ajouter dans le code neuf.

**Q2 · Le programme Windows ouvre sa porte de synchronisation aussi sur les réseaux « publics » (café, gare).**
- Personne ne peut rien y faire sans l'appairage, mais sa présence se voit.
- La fermer aux réseaux publics empêcherait la synchronisation chez vous si Windows a classé votre Wi-Fi en « public », ce qu'il fait souvent par défaut.
- **Par défaut : laisser ouvert comme aujourd'hui.**

**Q3 · Garder l'itinéraire en cours de tracé dans Planifier ?**
- Aujourd'hui, si Android ferme Tracker pendant que vous traciez (passage à une autre application), l'itinéraire est perdu.
- Les analyses, elles, retrouvent leur brouillon.
- **Par défaut : oui, le garder sur le téléphone jusqu'à « Enregistrer » ou « Tout effacer »** (lot L5).

Tranchées par défaut, sans question :
- **Échap** ferme aussi la carte agrandie et le choix de la photo (D-4) : oui.
- **Courbe du vent** après 30 min sans manœuvre : elle suit la règle déjà écrite au §1, au vent global (C2-3).
- **Éditeur des séances** : demander avant de jeter, par la règle de CLAUDE.md (N-2).
- **D+ des tranches** : la somme vaut le total (C-4, piste a).

## 6. Ce qui est sain

- **Architecture** :
  - pile nette surveillée par un test, aucun cycle d'imports à l'exécution ;
  - aucune fonction de l'appareil appelée hors de `platform/` ;
  - toutes les dépendances servent, aucune classe CSS morte sûre ;
  - le programme Windows ne recopie pas la logique de la page.
- **Doublons** : 0,5 % de lignes en double dans `src/`, 18 dans `bureau/`, 77 dans le Java. Le protocole sans fil, le journal et les capteurs sont gardés entre TS et Java par des vecteurs ou des constantes communs.
- **Sécurité de la liaison sans fil** :
  - SPAKE2 conforme à la RFC 9382, empreinte épinglée ;
  - plafonds contre les hôtes du réseau, chemins venus du téléphone filtrés ;
  - coquille Electron verrouillée (isolation, bac à sable, fusibles) ;
  - aucune faille.
- **Calculs** :
  - un seul chiffre par grandeur entre l'analyse et la liste ;
  - 1 Hz = 5 Hz sur une trace continue ;
  - aucune fenêtre comptée en points ni aucun seuil en dur ;
  - résumé linéaire (60 000 points en moins de 0,2 s sur PC) ;
  - chaîne de la voile en étapes, classement neuf, pumping, compteur d'intervalles et tests guidés sains.
- **Synchronisation** :
  - plan à trois états, fusion avec ancêtre, corbeilles jumelles, remise à zéro ;
  - écritures atomiques côté PC ;
  - coupure et reprise éprouvées sur l'exécutant réel.
- **Enregistrement** :
  - journal natif écrit avant la remise à la page ;
  - rattrapage comparé règle à règle au direct ;
  - rien de perdu à la fermeture ;
  - ceinture partagée sans coupure.
- **Écrans** :
  - les 145 effets nettoyés ;
  - brouillon de session solide et gardé sur l'appareil ;
  - retour d'Android par une seule pile ;
  - surbrillance unique partout sauf dans Planifier (N-4).
- **Vitesse** : lecture dans le worker, pages chargées à la demande, survol des graphes sans redessin, lignes de la bibliothèque mémorisées.

## Reprise

- 15/12 : synthèse complète.
  - Lus : SUIVI, brief commun, les neuf rapports (C2 compris, fini le 15/12), BACKLOG (en-tête, Maintenant, lots 298 et 303) et MODELES.
  - Vérifiés dans le code : les onze constats moyens et hauts, plus E-2, B-2 et C-3.
  - Lots regroupés de 13 en 9 (gros lots, mémoire du 09/11).
- Reste à l'orchestrateur : fiche `docs/backlog/307-relecture-decembre.md`, numéros des lots, questions posées à l'utilisateur.
- 20/12 : deux lots ajoutés à la suite de la relecture, à la demande de l'utilisateur, après l'étude de la première vraie sortie de SUP foil : 319 (vitesse perdue sur l'eau, dans Ensuite après le 310) et 320 (vagues du SUP foil, après le 319) ; le 296 sort d'Ensuite pour leur faire place. Fiche : `docs/backlog/319-vitesse-perdue-sur-l-eau.md`.
