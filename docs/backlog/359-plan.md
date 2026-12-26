**Maquette** : `C:\Users\segne\AppData\Local\Temp\claude\s\675043827539\scratchpad\maquette-359-360.html` (autonome, dépôt non touché ; `docs/backlog/353-plan.md` non suivi n'est pas de moi). Vérifiée en Chrome sans fenêtre à 390 et 960 px : aucune erreur, défilement, déplacement A et B, « Arrêter » tenu sans soulever le bloc. Rien d'essayé sur le téléphone.

**Trouvaille** : rapetisser ne fait pas voir le cœur, et ranger les blocs actuels non plus, car « En cours » est trop haute. Il faut que la tuile BPM devienne un bloc à part (case à cocher dans la maquette). Estimation sur 750 px visibles supposés (bas du bloc) : compteur à 832 après réduction (872 avant) ; « Compteur, Cœur » en tête : cœur à 673 ; « Pause/Arrêter, Compteur, Cœur » : 743, très juste.

**Blocs réels** (`src/pages/RecordingPage.tsx`) : Pause/Arrêter 1270-1284 · Note et cadenas 1313-1317 · GPS et activité 1321 (+ secours GPS 1347, « capteurs mesurent ») · Suivre une trace 1351 · Trace suivie 1364 · alertes 1379-1404 · Compteur 1405 · Test guidé 1409 · Balise visée 1411 · Carte 1414 · Dénivelé 1420 · Chiffres en grand 675 et « En cours » 688 (BPM 691), rendus en 1422 · GPS détaillé 1427.

**Boutons (hauteur, texte)**
- `RecordingPage.tsx` : Pause 1272, Reprendre ~1278, Arrêter (défini 393, posé 1283), Note 414, cadenas 434 : 56 px, 15. « Arrêter l'enregistrement » du compteur fini (1406) : 44, 13. « Passer » de balise (259) : 44.
- `IntervalCard.tsx` : Clore le timer 142 ; Pause/Reprendre/Passer/Arrêter le timer/Modifier 157-167 ; chrono Reprendre/Remise à zéro/Tour/Arrêt 199-205 : 44, 13 (« Arrêter / le timer » : 15 et 12). Lancer 93 et Départ 182 : 56.
- `FitnessTestCard.tsx:125,130` : 56. Rond Pause de la barre du bas (`AppShell.tsx:121`) : 58 × 58.
- Déjà petits (30 px), à laisser : Réduire la carte, Inverser, Retirer, Dénivelé.
- Proposé : 56 → 50 (texte 13,5) ; 44 → 40 (texte 12), zone au doigt gardée à 44 ; anneau 240 → 216, chiffres 64 → 58.

**Plan 359**
1. Fonction pure de résumé court (« 5 × 30 s + 4 × 1 min ») dans `recording/intervalTimer.ts`, avec test ; chercher d'abord un format de durée par `outils/fonctions.mjs`.
2. `WorkoutEditor` (`IntervalCard.tsx`) : repliée par défaut avec flèche ; blocs, ajouts, « Garder » et note seulement ouverte ; ouverte d'office si la séance n'est pas valable. Page Séances inchangée.

**Plan 360**
1. `IntervalRing.css` : 216 px, chiffres réduits.
2. `ui.css` : une variante de bouton compacte (zone au doigt par `::after`), posée sur les boutons listés.
3. `recording/pageOrder.ts` (ordre de départ, relecture tolérante aux blocs absents ou nouveaux, déplacement) avec tests.
4. Ordre rangé sur l'appareil : `useStoredRecord(STORAGE_KEYS.sections, 'recording-order', …)`, sans clé neuve (déjà classée « réglage » dans `library/resetPlan.ts`).
5. Geste dans un hook ; `touchmove` non passif qui bloque le défilement une fois le bloc soulevé.
6. `RecordingPage.tsx` : liste de blocs à clés stables (carte et compteur non remontés) ; sortir BPM, secours ceinture et bornes de `RecordingFigures`.
7. Alertes fixes sous le titre, ordre ignoré téléphone tourné (carte fixe).
8. Vérifications : banc (texte inchangé à l'ordre de départ), relecture (page d'enregistrement), un essai au téléphone (appui long, « Arrêter » tenu).

**Questions pour l'utilisateur** (avec ma recommandation)
1. Déplacer directement (A), ou passer en mode « ranger » puis « Terminé » (B) ? → **B** : tout tient sur un écran ; en A, traîner un compteur des deux tiers de l'écran est peu commode, et les blocs faits seulement de boutons ne se saisissent pas.
2. Le cœur dans son propre bloc ? → **oui**, sinon le but n'est pas atteint.
3. Retirer la phrase « Une position par seconde… » pendant l'enregistrement (environ 50 px gagnés) ? → **oui**.
4. Un seul ordre pour tous les sports, ou un par activité ? → **un seul**.
5. « Démarrer », « Lancer le compteur », « Départ » et le rond du bas rapetissent-ils aussi ? → **non**, seulement ce qui met en pause, arrête ou accompagne l'effort.
