# Lot 240 : matériel rapproché par son nom (plan du 29/11)

Ligne du lot dans `docs/BACKLOG.md` ; constats B4, N2, G1 de l'audit (`docs/backlog/239-audit-gtracker.md`, rapports `~/.claude/plans/audit-gtracker-2611/memoire.md`, `analyses-ecran.md`, `pages.md`). Plan de l'agent `Plan`, relu par l'orchestrateur.

## Constat revérifié le 29/11

Chaque choix de matériel d'une fiche porte l'identifiant et le nom de son groupe et de sa pièce ; une liste refaite (ou un changement d'activité) donne d'autres identifiants sous les mêmes noms.
- Analyse : `SessionNotesPanel.tsx` (`shownGroups`, `withChoice`) compare par identifiant seul (`c.groupId === group.id`) : lignes en double.
- Statistiques : `stats.ts` (`gearKey` = trim + minuscules ; `matchesGear` par `knownIds`) ; `StatisticsPage.tsx` ne propose que les pièces de la liste, sans « (hors liste) ».
- `settings/gear.ts` (`sameGearName`) ne tolère que la casse et les espaces des bords.
`NotesTab.tsx` est le seul à importer `SessionNotesPanel`, commun à toutes les familles : la correction vaut partout.

## Fichiers

- Créer : `src/library/gearMatch.ts`, `src/library/gearMatch.test.ts` (ligne d'INVENTAIRE ajoutée par l'orchestrateur).
- Modifier : `src/components/SessionNotesPanel.tsx`, `src/library/stats.ts`, `src/library/stats.test.ts`, `src/pages/StatisticsPage.tsx`, `src/settings/gear.ts`.
- Banc : `outils/banc/materiel.mjs` (un cas ajouté), une ligne dans `outils/banc/SCRIPTS.md`.
- Sans changement : `GearPicker.tsx`, `notes.ts`, `record.ts`, `hooks/useSportSettings.ts` ; ni `SUMMARY_CALC_VERSION` ni `package.json`.

## Étapes

1. `gearMatch.ts` repris de `D:\gong tracker\Gtracker\src\library\gearMatch.ts`, **sans la part `merged`** (`GearMergedRef`, `cleanGearMerged`, `withMergedRefs`, `mergedById`, `mergedByName`) ni `sanitizeGearGroups` (reste dans `settings/gear.ts`). Repris tels quels : `gearNameKey`, `sameGearName`, `matchGearChoice`, `effectiveGear` (le choix pris dans la liste gagne, lot 492 de Gtracker), `withLineChoice`. Ajout : `shownGearLines(groups, gear)`, la fonction `shownGroups` du `SessionNotesPanel` de Gtracker sortie du composant pour être testée.
2. `settings/gear.ts` : `sameGearName` vient de `gearMatch` (« Ajouter à la liste » et `withGearItem` ne recréent plus « Unit 5.5 » si « unit 5,5 » existe).
3. `SessionNotesPanel.tsx` : `shownGearLines` et `withLineChoice` remplacent `shownGroups` et `withChoice` ; le choix d'une ligne de la liste est recalé, pour l'affichage seulement, sur la pièce retrouvée ; une ligne disparue reste montrée avec son choix (pour pouvoir le retirer) ; champs texte hors voile (§2 de DECISIONS) et ancien texte saisi (`gear-picker__legacy`) inchangés.
4. `stats.ts`, d'après les commits `2bb4ce4` et `0f95e9a` de Gtracker : `gearFilterItems(groups, sessions)` ajoute les pièces hors liste portées par les sessions de l'activité, toutes périodes (clé `nom:<gearNameKey>`, `unlisted: true`) ; `gearItemName` (« (hors liste) ») ; `matchesGear`, `matchesGearSelection`, `gearFilterRows` prennent `groups` au lieu de `knownIds`, sur `effectiveGear` ; `gearKey` remplacé par `gearNameKey` ; `gearPickLabel` montre « (hors liste) » ; libellés en clair, sans `t()`.
5. `StatisticsPage.tsx` : `gearItems` calculé avec `ofActivity`, `gearKnown` remplacé par `gearCatalog` ; bouton « Matériel » toujours grisé sans liste (§10).

## Vérification

- `gearMatch.test.ts` : celui de Gtracker sans les cas `merged`, plus « Unit 5,5 » contre « unit  5.5 », une ancienne liste aux mêmes noms, une autre activité aux mêmes noms, la fiche à quatre choix du lot 492 ; `shownGearLines` : une ligne par nom, ligne disparue gardée en dernier.
- `stats.test.ts` : signatures accordées ; cas neufs : session d'une ancienne liste comptée par le filtre, pièce hors liste proposée « (hors liste) » puis relue par `readGearParam`, groupe portant deux choix.
- Banc avant/après : `materiel`, `statistiques`, `notes`, `materiel-fin` ; texte identique hors du cas neuf. Cas neuf de `materiel.mjs` : fiche Course aux identifiants différents et « foil  700 » pour « Foil 700 » → une seule ligne « Foil » dans « matériel et notes », la session comptée par le filtre de Statistiques, une pièce absente de la liste montrée « (hors liste) », et après un choix sur la ligne puis « Enregistrer la session », un seul choix pour ce groupe dans la fiche.

## Fiches enregistrées

Rien n'est réécrit à la lecture, `summary` ne bouge pas. Une fiche ne change que sur un choix fait sur une ligne puis « Enregistrer la session » : tous les choix de cette ligne (par identifiant ou par nom) sont remplacés par le nouveau, ce qui nettoie les doublons. « Aucun » vide la ligne comme aujourd'hui.

## Tranché par l'orchestrateur (29/11)

- Noms rapprochés seulement à la casse, aux espaces et à la virgule décimale près ; une faute de frappe (« plus » contre « puls ») reste une pièce à part, montrée « (hors liste) » : rapprocher les noms proches mélangerait « 4.5 » et « 5.4 ». Décision prise dans Gtracker (lot 492), reprise selon le principe de l'audit.
- `merged` (pièces réunies) non repris : il ne sert qu'à « Matériel des deux appareils » (B5, G21), après 242.
- `sanitizeGearGroups` et `cleanGearName` restent dans `settings/gear.ts`.
- Clé des pièces hors liste dans l'adresse : `nom:<nom normalisé>`, comme Gtracker.
- Aucun geste neuf pour réunir l'ancien matériel (lot 492 de Gtracker).
