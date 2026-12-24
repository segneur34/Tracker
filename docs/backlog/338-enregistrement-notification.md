# 338 · Enregistrement et notification

But : la notification montre enfin une durée juste écran verrouillé, et plus rien ne se perd en silence quand la ceinture se tait, quand le stockage est plein ou quand le téléphone s'éteint.

Opus/high, avec plan et relecture (enregistrement : obligatoire). Dépend de : 336. Rapports : L1, L3, L6, V6 ; contre-vérifications X2, X4, X6 (`~/.claude/plans/relecture-2412/rapports/`).

## Constats couverts

| Constat | Où | Défaut | Voulu |
|---|---|---|---|
| L6-1, moyenne | `android/…/RecordingNotificationPlugin.java` (`show`) | `getDouble("chronoMs")` rend `null` pour une heure en ms : ni durée ni décompte dans la notification | lu comme un nombre quelconque (`number` de `RecordingPlugin`, à partager) |
| V6-1, moyenne | `src/hooks/recordingNotification.ts`, `src/recording/liveNotification.ts` | après une pause manuelle, le chronomètre compterait la pause (26:00 contre 11:00) | départ à `firstMs + manualPausedMs` ; pause automatique comptée |
| L1-2, moyenne | `src/hooks/recorder/commands.ts` (pause) | muscu, ceinture muette puis pause : le temps d'avant est perdu (118 s rangées pour 419) | un point d'heure seule à l'instant de la pause, ceinture ou non |
| L1-1, basse | `src/hooks/recorder/commands.ts` (reprise, arrêt), `src/recording/session.ts` (`withStopPoint`) | « Finir » avant une nouvelle mesure compte toute la pause (689 s pour 89) | un point d'heure seule à la reprise, qui ouvre le segment |
| L1-3, moyenne | `src/hooks/recorder/pending.ts`, `commands.ts` (`endSession`), `src/components/RecordingEndCards.tsx` | stockage plein : « Rien n'est perdu » est faux, les lignes non écrites sont jetées | lignes gardées et réécrites avant chaque « Réessayer » ; tant qu'elles ne sont pas écrites, dire de ne pas fermer l'application et de libérer de la place |
| L1-4 | `src/hooks/recorder/recovery.ts` | « Continuer » pas proposé après une longue pause, même si le téléphone vient de s'éteindre | âge compté depuis la coupure |
| L1-5, basse | `src/hooks/recorder/journalWriter.ts` | l'alerte « Écriture du journal impossible » reste après une écriture réussie | elle se retire seule |
| L3-4, basse | `src/hooks/sessionLibrary/addSession.ts`, `pending.ts`, `src/hooks/recorder/pending.ts` | la copie en attente est effacée avant que la fiche complétée soit écrite | attendre l'écriture (`writeRecordNow`, comme `trashSettle.ts`), ne rien effacer si elle échoue |
| L6-2, basse | `android/…/ImuWriter.java` (`flushChunk`) | un paquet à moitié écrit rend illisible tout ce qui suit | recouper le fichier au dernier paquet entier avant d'écrire le suivant |
| L6-3, idée | `android/…/FixLog.java`, `src/recording/nativeLog.ts` | la précision de la vitesse du GPS part avec le journal | gardée avec la session, en voile, pour le lot 339 |

## Décisions prises

- L6-1 et V6-1 **ensemble**, dans le même commit : L6-1 seul ferait apparaître V6-1.
- « Continuer » après une longue pause : accepté le 24/12. L'âge est celui de la plus tardive des deux heures : dernière ligne du journal de la page, dernière position du journal du service (`catchUp.caughtUpToMs`, déjà calculé). La muscu n'a pas de journal du service : inchangée, le dire.
- La durée qui se fige à l'écran quand la ceinture se tait est un comportement connu (fiche 210) : inchangée ; seul le temps perdu est corrigé. Un point d'heure seule ne porte jamais de FC et ne change ni la charge, ni la FC moyenne, ni « FC perdue ».
- L6-3 : le GPX reste sans précision (fiche 319). La garder dans un champ facultatif de la fiche, compact, hors de la fiche allégée, sans aucun affichage ; ne sert à rien d'autre pour l'instant. Une version plus ancienne de Tracker ne doit pas perdre ce champ ni refuser la fiche : à vérifier dans le plan.

## Étapes

1. Notification : L6-1 et V6-1, avec leurs tests.
2. Muscu : L1-1 et L1-2, un seul remède. Vérifier la FC de nuit, qui partage ce chemin.
3. Stockage plein : L1-3 et L1-5.
4. Rien d'effacé avant l'écriture : L3-4, dans les sessions en attente et dans l'enregistreur.
5. « Continuer » : L1-4.
6. Capteurs : L6-2.
7. Précision de la vitesse : L6-3, livrable seule ; si elle demande plus qu'un champ dans la fiche, la sortir du lot et le dire.

## Preuves chiffrées

- L6-1 : `chronoMs` arrive en `Long`, `getDouble` de Capacitor 8.6.0 n'accepte que `Double`, `Float` et `Integer`. Pas encore vu au téléphone.
- V6-1 : 10 min, pause de 15 min, 1 min : page 11:00, chronomètre 26:00.
- L1-3 : 61 points gardés sur 3 601 si l'application est fermée avant un « Réessayer » réussi.
- L1-4 : coupure 1 min avant la réouverture : proposé sans pause et après 8 min de pause, rangé d'office après 30 min de pause.

## Tests à écrire

- Sondes à reprendre de la copie figée (`src/test/sondes-relecture/`) : `L1-enregistreur` (A à F ; E et F pour L1-4, plus un cas vraiment ancien), `L3-attente` et son pendant pour l'enregistreur, le premier essai de `V6-notification-denivele`.
- `nativeConstants.test.ts` ou un test Java : plus de `getDouble` ni de `getInt` sur une heure en ms.
- L1-3 : écriture refusée jusqu'après « Finir », puis place rendue et « Réessayer » : tous les points, journal complet ; le texte ne rassure plus à tort.
- L6-2 : test JUnit, flux qui échoue une fois au milieu d'un paquet : tout ce qui suit se relit.
- T1-9 dans `resume.ts` : RE2 (séance de cœur d'un seul point).

## Vérifications

- `npm run verif`, puis les tests Java (`testDebugUnitTest`).
- Banc : `notification`, `muscu`, `timer`, `fc-nuit`, `gps-perdu`, `chrono`, `rien-perdu`, `direct-calcul`, `session-save`, `session-save-resume` ; texte identique, hors les phrases du stockage plein.
- Relecture obligatoire.

## Essai au téléphone

Un seul, indispensable (rien d'autre ne montre l'écran verrouillé) : enregistrer, verrouiller, vérifier que la durée tourne dans la notification ; pause manuelle d'une à deux minutes, reprise : même durée que sur la page, sans saut ; puis un compteur de fractionné : le décompte de la phase se lit écran verrouillé.

## À ne pas faire

Lancer le minuteur des points d'heure seule en continu avec la ceinture ; changer le délai de 10 min ; écrire la précision dans le GPX ; toucher au service d'enregistrement au-delà de ces points.
