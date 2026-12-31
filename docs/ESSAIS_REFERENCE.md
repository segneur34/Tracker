# Essais au téléphone : résultats de référence

Règle (demande de l'utilisateur, 22/12) : **un essai réussi ici n'est pas refait à chaque mise à jour.** On ne le rejoue que si un lot a touché les fichiers de sa colonne « À refaire si », et alors lui seul. Le reste se prouve par les tests et le banc. Une ligne par essai, mise à jour quand il est rejoué, jamais un journal.

## Essais réussis

| Essai | Version, date | Résultat | À refaire si on touche à |
|---|---|---|---|
| Synchronisation par le Wi-Fi, téléphone en version précédente | PC 1.1.11, téléphone 1.1.10, 22/12 | va au bout, 7 s | protocole de la liaison (`bureau/sansFil.ts`, `bureau/telephone.ts`, `ComputerLink*.java`) |
| Même sortie sur la montre et le téléphone, montre branchée puis synchronisation (lancée seule, câble) | 1.1.12, 22/12 | une seule session des deux côtés, celle du téléphone ; celle de la montre à la corbeille ; 20 s en tout | `library/watchIntake.ts`, `watchPlug.ts`, `watchDuplicates.ts`, seconde passe de `phoneSync.ts`, `bureau/montre.ts` |
| Nom changé sur le PC, téléphone mis à jour, synchronisation aussitôt | 1.1.11, 22/12 | nom des deux côtés, 22 s | fusion des fiches (`library/syncRecordMerge.ts`, `library/recordMerge.ts`, `hooks/sessionLibrary/sync.ts`) |
| « Installer par le câble » (débogage USB actif) | 1.1.10 vers 1.1.11, 22/12 | installée en 4 s, mémoire intacte | `platform/phoneApp.ts`, installation dans `bureau/` |
| Planifier : itinéraire en cours, Tracker fermé de force puis rouvert | 1.1.11, 22/12 | points et tracé revenus | `planning/routeDraft.ts` |
| Planifier : garder, supprimer, rester ; corbeille puis « Précédent » | 1.1.11, 22/12 | les cinq gestes corrects, retour d'Android compris | `hooks/leaveGuard.ts`, `hooks/usePlanFile.ts`, départ de `pages/PlanningPage.tsx` |
| Profil sur 6 mois, spot préféré | 1.1.11, 22/12 | 37 sessions au médaillon et dans la liste, familles mêlées ; retours corrects par le bouton et par Android | `core/parentPage.ts`, filtre par lieu de la page des récentes |
| Graphes zoomés, deux doigts qui glissent (par l'utilisateur) | 1.1.11, 22/12 | la plage défile, pincer zoome, un doigt lit | `components/ZoomView.tsx`, `useChartZoom` |
| Planifier, onglet « graphiques » et « +carte », droit et tourné (par l'utilisateur) | 1.1.11, 22/12 | correct, un toucher sur la carte agrandie ne pose pas de point | carte agrandie de Planifier, `ZoomView` |
| Bandeau « Les réglages de … sont différents » (par l'utilisateur) | 1.1.11, 22/12 | pas revenu en deux synchronisations | comparaison des réglages entre appareils |
| « GPS perdu » en vraie sortie (SUP foil du 20/12) | 1.1.10, 20/12 | alarme juste : 29 trous de 12 à 93 s dans la trace, dont deux de plus de 60 s (14 h 49, 15 h 33) | `recording/gpsWatch.ts`, `GpsLostWatch.java` |
| Carte des sorties : dézoomer beaucoup, toucher un cercle (par l'utilisateur) | 1.1.28, 27/12 | correct : traces lisibles, aucun cercle sur un autre, le toucher rapproche | `library/placeClusters.ts`, `components/PlaceRings.tsx`, `components/OutingsLayer.tsx` |
| Timer créé puis effacé au téléphone, un autre lancé au poignet (par l'utilisateur) | 1.1.28 des deux côtés, 27/12 | correct : il paraît puis disparaît sur la montre, le timer court des deux côtés | `recording/watchTimer.ts`, `hooks/watchTimer.ts`, `WatchLink.java`, `WatchOutbox.java`, `montre/source/commun/Liaison.mc` |
| Essai 278 : montre comme capteur cardio, Surf enregistré au téléphone verrouillé 1 min (par l'utilisateur) | 1.1.29, montre 1.1.28, 27/12 | le cœur vit et reste dans la session | `HeartRatePlugin.java`, `WatchLink.java`, `montre/source/commun/Liaison.mc` |
| Essai 280 : activités à leurs couleurs sur la montre (par l'utilisateur) | 1.1.29, montre 1.1.28, 27/12 | correct | `hooks/watchTimer.ts`, listes et couleurs de `montre/source/` |
| Essais 281 et 284 : fractionné lancé et mis en pause d'un côté ou de l'autre, téléphone verrouillé compris (par l'utilisateur) | 1.1.29, montre 1.1.28, 27/12 | les deux suivent | `recording/watchTimer.ts`, `hooks/watchTimer.ts`, `WatchLink.java`, `montre/source/` |
| Essai 295 : timer de muscu lancé au poignet (par l'utilisateur) | 1.1.29, montre 1.1.28, 27/12 | la séance s'enregistre au téléphone et se range | `hooks/watchTimer.ts`, `useIntervalTimer` |
| Essai 268 : une nuit de FC avec la ceinture, sur batterie (par l'utilisateur) | 1.1.29, 27/12 | la courbe couvre la nuit | service de la FC de nuit, verrou de veille, `HeartRatePlugin.java` |
| Essai 276 : enregistrement et fractionné, écran verrouillé, pause et reprise (par l'utilisateur) | 1.1.29, 27/12 | durée et décompte justes | notification d'enregistrement, `IntervalTimerService.java`, journal de l'enregistrement |
| Essai 282 : onglet « pumping » au téléphone (par l'utilisateur) | 1.1.29, 27/12 | les courbes collent au ressenti | onglet « pumping » et son calcul |
| Essai 288 : carte des sorties, glisser, zoomer, ouvrir et revenir (par l'utilisateur) | 1.1.29, 27/12 | fluide, bonne sortie, même cadrage | `pages/OutingsMapPage.tsx`, `library/outingHit.ts`, `library/outingTrack.ts` |
| Essai 285 : renommer une session puis retour d'Android ; Planifier : rester, garder, supprimer (par Claude) | 1.1.29, 27/12 | la question paraît à chaque fois, nom intact, itinéraire retrouvé ou effacé | `components/SessionNameEditor.tsx`, `hooks/leaveGuard.ts`, `hooks/usePlanFile.ts`, départ de `pages/PlanningPage.tsx` |
| Essai 296 : bibliothèque À pied, « Tris », distance puis v. moyenne (par l'utilisateur) | 1.1.30 ou 1.1.31, 27/12 | correct | `library/sessionSort.ts`, `components/SessionSortPicker.tsx` |
| Essai 297 : zone tracée au doigt, zoom à deux doigts pendant et après, carte glissée liste ouverte (par l'utilisateur) | 1.1.30 ou 1.1.31, 27/12 | correct | `components/OutingZoneLayer.tsx`, `library/outingZone.ts` |
| Essai 298 : doigt tenu sur une trace, « Sorties semblables » (par l'utilisateur) | 1.1.30 ou 1.1.31, 27/12 | correct | `components/OutingMenu.tsx`, `library/outingSimilarity.ts` |
| Essai 299 : zone de la carte des sorties, page de liste, une sortie ouverte, les deux retours, « Voir sur la carte » (par l'utilisateur) | 1.1.31, 27/12 | correct | `pages/OutingSelectionPage.tsx`, `library/outingSelection.ts`, `core/parentPage.ts`, `pages/OutingsMapPage.tsx` |
| Essai 300 : carte des sorties, les deux curseurs de la période tirés au doigt, l'un sur l'autre, puis aux bouts (par l'utilisateur) | 1.1.32, 27/12 | correct, sans « retour » du bord | `components/OutingsWindow.tsx`, `library/outingWindow.ts`, `pages/OutingsMapPage.css` |
| Essai 305 : comparer des sorties choisies, depuis Statistiques puis depuis le « … » d'une analyse, retours compris (par l'utilisateur) | 1.1.37 ou 1.1.38, 31/12 | réussi | `pages/ComparePage.tsx`, `components/compare/`, `components/SessionPicker.tsx`, `components/SelectionBar.tsx`, `components/SessionCompareEntry.tsx`, les adresses de la comparaison dans `core/parentPage.ts` |

## Mesures de référence (Xiaomi 2412DPC0AG, 1220 × 2712, 86 sessions sur 6 mois, 1.1.11)

- Changement de page (Profil, Sport, Planifier, analyse) : affiché à la première capture, soit moins de 1,5 s ; ce n'est pas une mesure fine, celle des vignettes reste au lot 272.

## Piloter le téléphone sans perdre de temps

- D'abord se demander si l'essai doit vraiment passer par le téléphone ; sinon tests ou banc. Une seule planche de petites captures par essai, pas une capture par geste.
- Le premier toucher simulé après quelques secondes d'attente est perdu par le téléphone, dans toutes les applications (vu aussi dans Paramètres) : toucher d'abord la barre d'état (`input swipe 610 60 610 60 60`). Ce n'est pas un défaut de Tracker.
- Toucher par `input swipe x y x y 90` ; pas de `uiautomator dump` entre deux gestes.
- Remettre ensuite l'application comme on l'a trouvée (période du Profil, itinéraire d'essai supprimé).
