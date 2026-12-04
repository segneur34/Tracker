# 245 · Plan (agent Plan, 04/12)

Deux moitiés sans fichier commun : A « Mise en page » (N1, N4, tiret long, N10) ; B « Fluidité » (B14, B13, C5 = N7a, C4). Ni seuil ni formule ne changent ; seul texte visible : « - » → « — ». Aucune question majeure ; la décision `MISE_EN_PAGE.md:21` (« deux par ligne, alignés en haut ») est celle que le lot remplace, la passe `doc` la réécrira avec la ligne « Formats d'affichage » de CLAUDE.md (tiret long).

## Constats (revérifiés)

- N1 : pas de `components/panelPacking.ts` ; `.an-carte-panels` (`AnalysisShell.tsx:153`) flex deux colonnes (`analysisMobile.css:256, 891`).
- N4 : pastille en tirets (`analysisMobile.css:189-191`) ; `openAllTabs` (`core/analysisTabs.ts:443-446`) pose toujours `advanced: true` (Gtracker `analysisTabs.ts:355-363` : seulement si un onglet montré est avancé) ; appelant `useAnalysisTabs.ts:60`.
- Tiret : pas de `MISSING` dans `core/units.ts` ; « - » à la main dans `ManeuversPanel.tsx` (114-160, 300), `VmgPanel.tsx:59`, `TopsPanel.tsx:60`, `sessionStats.ts:383-386`, `sailingAnalytics.ts:376, 438` ; marqueur « pas de top » `val: '-'` (`topSegments.ts:217`, `sailingAnalytics.ts:679`) comparé dans `SailingModule.tsx:377` et `topSegments.test.ts`. Résumé en nombres : pas de version.
- N10 (facultatif) : `shownMark` recopié (`SailingModule.tsx:287`, `SurfModule.tsx:238`).
- C5 : `sessionColorTrack` sur le fil de l'écran dans `SessionRow.tsx:264` et `SavedSessionShare.tsx:60`.
- C4 : `trackWorkerClient.ts` sans délai.
- B13 : `platform/storage.ts:103` réécrit sans comparer ; refus tardif (`:273` `reportFailure`) sans réécriture forcée.
- B14 : `sessionRecords.ts:59-62` lit en série ; `afterBoth` absent (Gtracker `core/basics.ts:131`).

## Pièces de Gtracker (`D:\gong tracker\Gtracker\src`)

`components/panelPacking.ts` (117 l.) et test ; ligne `openAllTabs` ; `trackWorkerClient.ts` 57-81 et 128-264 (`FOND_JOB_TIMEOUT_MS`, `deadline`, `armDeadline`, `post`, `expire`, `refuse`, réponse tardive ignorée ; pas `JOB_MESSAGES`, `inPageLanguage`, `resultInPageLanguage`) ; tâche `colorTrack` (`trackWorkerProtocol.ts:63, 105`, tests `trackWorkerClient.test.ts:110-131, 249`) ; `platform/storage.ts:111-140` (`retry`, comparaison, sans `suspended`) ; `afterBoth` ; pour N10 `shownMarkOf`, `heartRateShareStats`, `useCardioShortcuts`.

## Étapes

1. B14 : `afterBoth` dans `core/basics.ts` ; `loadSessionGpx = afterBoth(loadFullSession(file), readSessionGpx(file))`, même ordre des erreurs.
2. B13 : texte identique sauté sauf clé dans `unsaved` ou `retry` ; `reportFailure` ajoute à `retry` ; abonnés toujours prévenus.
3. C5 : `colorTrack` (options `{ sport, referenceOverrideMs, family }`, lissage 15 s par la famille), file `fond`, décodée par `resultFromWorker`, branchée dans `SessionRow.loadTrack` et `SavedSessionShare` ; faire passer `trackWorker.architecture.test.ts`.
4. C4 : délai de 60 s sur la file `fond` seule, refait à la main (Tracker garde `resultFromWorker`, `analyzeOnKeptTrace`) ; erreur nommée (`TrackJobTimeout`). Piège : `addSession.ts:155-157` fait d'un rejet de `summarize` un `invalid` → `saveRecordedSession` le rend `refused` (`importer.ts:68`) → `setAsideJournals.ts:71` copie le journal comme illisible. Correction : pour la source `'enregistrement'`, `addGpx` relance l'erreur de délai (journal gardé, retenté). Ne pas toucher `useRecorder.ts` (lot 248). Sessions en attente (`pending.ts:139, 190`) déjà retentées.
5. N4 : pastille en trait plein ; `openAllTabs(state, tabs, shownKeys)`.
6. N1 : `panelPacking` copié ; `ref={usePanelPacking()}` sur `.an-carte-panels` ; pas sur Statistiques.
7. Tiret : `export const MISSING = '—'` dans `core/units.ts`, formateurs et marqueur de top par lui ; vérifier qu'aucun formateur n'écrit dans un fichier ou un nom de fichier.
8. N10 si le temps le permet.

## Tests

`panelPacking.test.ts` ; `analysisTabs.test.ts` (« tout ouvrir » sans onglet avancé montré ne déplie pas « avancé ») ; `units.test.ts` (`MISSING`, garde contre `?? '-'` et `: '-'` dans `components/` et `pages/`) ; `trackWorkerClient.test.ts` (`colorTrack` identique worker/en ligne, délai sous minuterie factice, rien sur la file `analyse`, réponse tardive ignorée, délai réarmé) ; `addSession` (enregistrement au-delà du délai non `refused`) ; `storage.test.ts` ; `basics.test.ts` (`afterBoth`).

## Banc

Passage courant (texte identique hors « - » → « — ») ; `general onglets barre graphes cardio vides` ; `vignettes.mjs`, `partage.mjs` identiques ; `fluidite-compile.mjs` (`FLUIDITE_MESURES=demarrage,ouverture`, mesure) ; `tailles.mjs` ; nouveau `tassement.mjs` (course et voile, tous onglets, 1 280 et 1 920 px : aucun vide de plus que l'espacement, ordre inchangé, tuile qui défile jusqu'à son panneau, poignée tirée qui retasse, rien à 390 px) ; capture avant/après.

## Questions mineures tranchées par défaut

Pastille en trait plein : oui. Tiret long partout : oui. Tassement sur Statistiques : non. Délai de 60 s qui refuse un import trop long (« lecture trop longue : fichier refusé ») : oui, jamais pour un enregistrement. N10 : si le temps le permet.

## Données réelles (utilisateur, au PC)

Une analyse vélo ou voile en grand écran, plusieurs onglets ouverts ; défilement de la bibliothèque. Aucun essai au téléphone.
