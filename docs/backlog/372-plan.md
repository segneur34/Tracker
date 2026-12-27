# Plan du paquet « Retrouver ses sorties » : 372, 373, 374 (écrit le 27/12)

Demande et mots de l'utilisateur : `372-recherche-de-sorties.md`. Maquette : `372-maquette.html`, https://claude.ai/artifact/5qFfs21GxNrZNJEmLt9fRJ.
**Accord donné le 27/12, tout « comme conseillé »** : décisions écrites dans DECISIONS §8 et §11, qui priment sur ce plan.

| Question | Décidé le 27/12 |
|---|---|
| 1. Choix des deux tris | deux listes « Trier par … puis par … » |
| 2. Paliers | valeurs proches, à 15 % près, coupées au plus grand trou |
| 3. Boucle faite deux fois | pas semblable à la boucle simple |
| 4. Semblables en voile et en surf | pas proposé |
| 5. Vitesse moyenne en voile | celle en vol ou en action |

## Ce que l'essai du 27/12 a établi (script jetable, traces synthétiques passées par `reduceOutingTrack`)

- **Précision des traces gardées** : 3 m, codage compris ; au-delà de 2 000 points la tolérance double (11 à 18 m mesurés sur une wing de 6 h et une course de 5 h au GPS mauvais). Suffisant pour la zone et pour un couloir de 40 m : ni `OUTING_TRACK_VERSION` ni la réduction ne changent, aucun GPX n'est relu.
- Une ligne droite n'a que deux points : tester les **segments**, jamais les seuls points gardés.
- **Ressemblance** = part de A à 40 m au plus de B, et part de B à 40 m au plus de A, toutes deux ≥ 80 %, et rapport des longueurs ≥ 0,8. Mesuré (la plus petite des deux parts, puis le rapport) : même parcours 100 %, 0,99 ; sens inverse 100 % ; départ à l'opposé de la boucle 100 % ; 300 m d'approche en plus 91 % ; 500 m 86 %, 0,85 ; détour sur 10 % du tour 84 % ; sur 20 % 75 % ; sur 50 % 49 % ; voie parallèle à 60 m 25 % ; autre boucle du même départ 18 % ; boucle deux fois 100 % mais 0,50 ; aller seul contre aller-retour 100 % mais 0,50.
- **La longueur se mesure sur la trace resimplifiée à 20 m** (demi-couloir). À 5 m, le bruit du GPS fausse le rapport (0,79 pour le même parcours) ; à 20 m, 0,97 avec 10 m de bruit, 0,84 avec 15 m. Ne pas prendre la distance du résumé (elle dépend de l'appareil, élément 327).
- **Voile** : 60 bords sur le même plan d'eau donnent 90 à 100 % entre deux sorties sans rapport. Comparer l'ordre de passage (plus longue suite commune) n'y change rien : 97 %. D'où la question 4.
- **Temps** (PC, sur segments, 200 points par trace) : 300 sorties de 5 km 85 ms ; 100 fois le même 60 km, pire cas, 149 ms. Au téléphone, compter quelques fois plus : garder les rejets rapides (longueur, puis emprise) avant la comparaison, et mesurer au banc, processeur ralenti.

## Étape 1 · 372, les tris (agent `lot`, Opus/medium)

**Calcul pur**, `library/sessionSort.ts` et son test :
- `SessionSort` gagne `avgSpeed`, libellé « v. moyenne ». Valeur : une fonction `summaryAverageSpeedMs(summary, sport)` posée à côté de `summaryMovingSpeedMs` (`library/shareStats.ts`), qui la réutilise ; bateau sans seuil : `distanceM / inMotionS`, sa « Moyenne active » étant cachée ; `null` si 0 ou absente (muscu, surf sans vague) → fin de liste.
- `sortSessions(sessions, { first, then }, options)` rend des **groupes** `{ from, to, sessions }`. `then` à `null` : un seul groupe, ordre d'aujourd'hui à l'identique (tests existants gardés). « Récentes » en premier : un groupe par mois du calendrier local. Sinon, liste décroissante coupée en deux à son plus grand écart relatif tant que `max / min > spread`, puis chaque morceau de même ; sans récursion profonde (300 valeurs étalées). Égalité d'écarts : la coupure la plus haute.
- `SESSION_SORT_OPTIONS = { spread: 1.15 }`, passé en paramètre (règle 3). Sessions sans la valeur du premier tri : dernier groupe, « sans distance » par exemple, triées par le second. `then` égal à `first` : ignoré.
- Tests : 57,46 et 57,54 ensemble ; 5, 10 et 20 km séparés ; chaîne continue de 5 à 15 km (aucun groupe au-delà du palier, rien de perdu) ; valeurs égales ; une seule ; vide ; mois à cheval sur l'année ; indépendance de l'ordre reçu ; second tri dans chaque groupe.

**Pièces communes** :
- `components/SessionSortPicker.tsx` : deux boutons au gabarit d'un champ, chacun ouvrant une `ChoiceSheet` (`ui/ChoiceSheet.tsx`, jamais le menu d'Android). « rien » en tête du second, qui n'offre pas le choix du premier. Côte à côte à 320 px.
- `hooks/useSessionSort.ts` : lecture et écriture de `tracker.triBibliotheque`, `{ sort, then }` ; une valeur ancienne (`sort` seul) se lit telle quelle. Une seule valeur pour les bibliothèques, la carte et la liste d'un lieu.
- `components/SessionGroupTitle.tsx` : « 8,4 à 8,9 km » et le nombre, dans l'unité de l'activité ; allures et activités d'unités mêlées : km/h. Bornes égales une fois écrites : une seule.

**Écrans** : `SessionLibrary` (« Tris » reste dépliable, en-têtes de groupe seulement avec un second tri, grille à deux colonnes d'ordinateur gardée dans chaque groupe) ; liste d'un lieu et sorties sans trace (`RecentActivitiesPage`, avec `?lieu=` ou `?sanstrace=1`). `RecentActivities` garde l'ordre reçu : la page trie avant. Les 10 dernières activités ne changent pas.
- Ligne d'une session (`rowStats`) : en voile et en surf, la moyenne s'ajoute (« moy. 14,2 nds ») quand un des deux tris la demande, sinon l'ordre est incompréhensible.

## Étape 2 · 373, la zone et la liste (agent `lot`, Opus/high)

**Calcul pur**, nouveau `library/outingZone.ts` et son test :
- `Zone = { kind: 'rect', … } | { kind: 'circle', … }` dans le plan des tuiles de `outingHit.ts` (pixels du monde au zoom 0) : les `WorldLine` déjà projetées servent telles quelles.
- `outingsInZone(lines, zone)` : rejet par l'emprise, puis segment contre rectangle (Liang-Barsky) ou distance du segment au centre (`pointSegmentDistanceM`). Une trace d'un seul pixel compte comme un point.
- Tests : trace qui traverse sans point dedans ; toute la trace dedans ; tangente à 5 m dehors et dedans ; coins du carré ; rond contre carré qui l'entoure ; carré tiré dans les quatre sens ; même résultat sur la trace d'origine et sur la réduite, à 5 m près du bord.

**Tracer** : `components/OutingZoneLayer.tsx`, sans rien importer d'autre que Leaflet et `components/map/`.
- Bouton « Zone » dans la colonne + / − / fond (`useMapControl`). Mode tracé : `map.dragging.disable()`, `touchZoom` gardé ; un second doigt posé abandonne le trait et rend la main au zoom ; deux doigts déplacent et zooment. Rendre `dragging` à la sortie, au démontage et sur `pointercancel`.
- Carré d'un coin à l'autre, rond depuis le centre. Trait de moins de 14 px : ignoré, on reste en mode tracé. Choix carré ou rond par `SegmentedControl`, retenu le temps de la page.
- Zone posée : la carte glisse et zoome comme avant, seules deux poignées (44 px au doigt) changent la zone. Le clic de fin de trait ne doit pas ouvrir la fiche d'une trace.
- Pendant le trait, seule la forme se redessine (jamais les traces) ; le compte se fait au relâcher.
- Échap et retour d'Android (`pushBackLayer`), dans l'ordre : fiche ou menu, résultats, zone, page.
- Vue des anneaux (« Tout voir ») : « Zone » y reste possible, les traces se comptent sans être dessinées.

**Résultats**, pièce commune aux étapes 2 et 3 : `components/OutingResults.tsx`, qui reçoit `{ title, note, outings, families, counts, filters, sourceFile }` et ne sait pas d'où vient la liste.
- Ordinateur et téléphone tourné : à la place du contenu du panneau. Téléphone droit : la carte en haut (43 %), la liste dessous ; `MapAutoResize` recadre.
- Lignes légères propres à cette liste (nom, date, `rowStats`, couleur), pas `SessionRow` : ni vignette ni actions. Toucher une ligne met la trace en relief (`chosen` d'`OutingsLayer`) et montre « Ouvrir la sortie » ; toucher une trace fait défiler jusqu'à sa ligne.
- Sports : `OutingsFilters` réduit aux familles présentes ; période héritée de la carte. Tris : `SessionSortPicker` et les groupes de l'étape 1.
- Carte : `lines` ne porte que les résultats. Cadrage une seule fois à l'ouverture, jamais quand un filtre change.
- Traces encore en lecture : « Lecture des sorties : n sur m », et la liste se complète.
- `keptView` garde la zone ou la sortie de départ et la ligne choisie : le retour d'une analyse ramène à la même liste.
- `OutingsMapPage.tsx` a déjà 437 lignes : l'état zone / résultats va dans `hooks/useOutingSearch.ts`.

## Étape 3 · 374, les sorties semblables (agent `lot`, Opus/high)

**Calcul pur**, nouveau `library/outingSimilarity.ts` et son test :
- `OUTING_SIMILARITY_DEFAULTS = { corridorM: 40, minShare: 0.8, minLengthRatio: 0.8, lengthToleranceM: 20, samples: 200 }`, en paramètre.
- `similarOutings(source, others, options)` : plan local au départ de la source (`planeProjection`), resimplification (`simplifyPlane`), rejets par longueur puis emprise, puis les deux parts, chaque échantillon contre les segments. La source est toujours dans la liste, marquée « celle-ci ».
- Traces de moins de 100 m ou vides : aucune semblable. Séance sur piste : la longueur départage (10 et 11 tours semblables, 10 et 20 non).
- Tests : tous les cas mesurés plus haut, avec bruit à graine fixe, à 1 Hz et 5 Hz ; symétrie (A semblable à B ⇔ B à A) ; 60 km ; latitude 0 et 60.

**Gestes** : `contextmenu` de la carte (clic droit, et appui long sur Android, envoyé par le système ; aucun minuteur à écrire), jamais pendant un tracé. La trace sous le doigt par `outingsUnder`, puis `components/OutingMenu.tsx` : nom et date, « Ouvrir la sortie », « Sorties semblables ». Aucune trace dessous : rien, et pas le menu du navigateur. Le relâcher qui suit n'ouvre pas la fiche. Même entrée dans la fiche (`OutingCard`) : un geste caché ne doit pas être le seul chemin.
- Familles voile et surf : entrée absente, et leurs sorties écartées des comparaisons. Par la famille de la session, pas par une liste d'activités.
- Résultats : `OutingResults`, toutes familles allumées et depuis le début ; les filtres d'avant reviennent en fermant.

## Vérification et fin

1. Après chaque étape : `node outils/verif.mjs --rapide`. L'étape suivante part du rapport de la précédente.
2. `npm run verif`, puis agent `relecture` sur le diff entier (calculs, codé par Opus : obligatoire).
3. Banc, `carte-sorties` (1440 et 390 px, clair et sombre) : zone carrée et ronde au point commun, nombre du bouton = lignes = traces ; filtre et double tri dans la liste ; clic droit et appui long simulé ; semblables à l'endroit et à l'envers ; retour d'une analyse à la même liste ; rien ne déborde de 320 à 3440 px. Temps avec 300 sorties, processeur ralenti six fois : calcul des semblables, et redessin inchangé. Bibliothèque : sans second tri, texte identique avant et après.
4. DECISIONS (§8, §11), passe `doc` après validation ; INVENTAIRE pour les fichiers neufs (la vérification l'exige).
5. Un seul commit, « Lots 372, 373 et 374 : retrouver ses sorties (à valider) ». Pas d'envoi sur GitHub sans accord. Version : inchangée tant qu'aucune APK n'est construite.

Essais au téléphone, trois au plus, prochaine APK (numéros à prendre dans BACKLOG) :
- tracer une zone au doigt, puis zoomer à deux doigts pendant et après → le trait suit le doigt, la carte n'est jamais bloquée ;
- appui long sur une trace d'un parcours habituel → le menu s'ouvre sous le doigt, et la liste contient bien les fois connues, sans intrus ;
- glisser la carte avec toutes les vraies sorties, liste ouverte → fluide.
