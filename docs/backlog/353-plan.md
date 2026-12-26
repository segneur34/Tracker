**Plan 353 + 354 (et cadrage 355).** Lecture seule, rien modifié, rien compilé.

Contexte : le timer est déjà partagé (séance + instant de départ + commandes datées, fusionnées des deux côtés). La pause de l'enregistrement, elle, ne voyage dans aucun sens. La fiche 353 demande une maquette avant le code (« à proposer au moment de le faire, sur maquette ») : une seule suffit pour 353 et 354.

## 1. État actuel
**Boutons.** L'application en a 4 : haut droit (KEY_ENTER), bas droit (KEY_ESC), milieu gauche (KEY_UP, tenu = KEY_MENU), bas gauche (KEY_DOWN). Le 5e, haut gauche, est la lumière, et le bas gauche tenu est pris par la montre. Code : `montre/source/commun/TrackerBoutons.mc:61-140`.

| Moment | Haut droit | Bas droit | Milieu / bas gauche | Milieu tenu |
|---|---|---|---|---|
| Session en cours, à terre | pause de l'enregistrement de la montre seule (`:95`), le timer continue | menu du timer : Pause, Passer, Arrêter (`EcranTimer.mc:148`) | écran précédent / suivant | menu |
| Session en cours, voile ou surf | idem | saisie du vent ou des vagues | idem | menu, avec une ligne « Timer » |
| Session en pause | reprend l'enregistrement seul | menu (Retour ou Vent, Enregistrer, Supprimer, Timer) | idem | menu |
| Timer venu du téléphone, montre sans session | **démarre un enregistrement**, sans le dire | menu du timer | rien | menu |
| Menu | valide | ferme | défile | – |

La dernière ligne explique sans doute une partie du doute de l'utilisateur (354).

**Messages** (Garmin Connect, dictionnaires) : montre `montre/source/commun/Liaison.mc`, téléphone `src/recording/watchTimer.ts` et `src/hooks/watchTimer.ts`, passage `WatchLink.java` / `WatchLinkPlugin.java` / `src/platform/watchApp.ts`.
- Montre → téléphone :
  - `h` {m, q} ;
  - `tm` {i départ [s, ms], n nom, w blocs, c commandes [n°, ms…], r enregistre 0/1, a activité} (`Liaison.mc`, `messageDuTimer`) ;
  - `ok` {i, n} ;
  - `fc` {b, s}.
- Téléphone → montre :
  - `h` {m, i} (`WatchLink.java:178`) ;
  - `cfg` {a, p} ;
  - `tm` {i, n, w, c, r, a, e = ouvrir Tracker} (`watchTimerMessage`) ;
  - `ok` {i, n}.
- Commandes : 0 pause, 1 reprendre, 2 passer, 3 arrêter. **Un numéro inconnu fait rejeter tout le message des deux côtés** (`readWatchMessage`, `lireCommandes` dans `Minuteur.mc:255`). Une clé inconnue est ignorée.
- Redites : montre 4 s × 10 puis 30 s ; téléphone 4 s × 15 puis 30 s.

**Écran** : 390 × 390 rond, fond noir.
- `EcranTimer.mc`, hauteurs en % : titre 10, phase 31, temps 48, répétition 72, « puis » 80, cœur ou aide 90. Anneau de 12 px au bord.
- Polices : `FONT_NUMBER_*` pour le temps, texte système par `policeTexte`, Inter maison pour « Général ».
- Couleurs : travail 0xFF8A2B, repos 0x5CB860, autre 0xC3CAD2, pastille à la couleur de l'activité.

## 2. Proposition 353
**Écran « Pause »**, ouvert par le haut droit **seulement si un timer court**. À l'ouverture rien ne s'arrête : le décompte reste vivant au centre, chaque choix est écrit à côté de son bouton (places de `dessinerAidesSaisie`, `SaisieVent.mc`).

| Bouton | Choix |
|---|---|
| Haut droit | ‖ timer : le timer seul, des deux côtés |
| Milieu gauche | ‖ tout : timer et enregistrements, des deux côtés |
| Bas gauche | menu : Vent si l'activité en a un, Timer (Passer, Arrêter), Enregistrer (= finir), Supprimer |
| Bas droit | retour, rien ne change |

- Après le choix, retour à « Timer » : « PAUSE » en grand, et dessous la ligne d'état du 354. Haut droit **reprend tout ce qui est en pause**, en un appui.
- Bas droit en pause : le menu, avec « Tout mettre en pause » si seul le timer l'est.
- Logo dessiné par le code (aucune image), à côté du haut droit, vers x 86 %, y 30 % : deux barres quand ça court, triangle en pause. Posé par `TrackerVue.onUpdate`, comme les ronds, sur tous les écrans tant qu'un timer est actif. Largeur de la phase ramenée de 66 à 60 % pour lui faire place.

**Partage de la pause d'enregistrement.** Deux clés ajoutées à `tm`, une à `ok` :
- `s` : pauses et reprises de l'enregistrement, datées comme `c`, fusionnées de la même façon. La dernière fait foi ; à date égale, la reprise gagne. Une commande locale est datée au moins 1 ms après la dernière connue.
- `p` (téléphone → montre) : 0 n'enregistre pas, 1 enregistre, 2 en pause manuelle.
- `s` dans `ok` : nombre de pauses connues.

| Cas | Comportement |
|---|---|
| Montre seule | tout s'applique sur place, rien n'attend |
| Téléphone relié | appliqué à l'arrivée (0,2 à 2 s) ; vibration de la montre si la pause vient de l'autre |
| Hors d'atteinte | appliqué sur la montre, redit ensuite. Le téléphone ne « dé-enregistre » pas le passé ; si la reprise est déjà arrivée, il ne fait rien. Après 12 s avec `p` = 1, la montre écrit « le tél. enregistre encore » |
| Enregistrement d'un seul côté | « tout » agit sur le timer et sur celui qui enregistre. Montre sans session et téléphone non plus : le milieu gauche devient « enregistrer ici », au lieu du départ caché d'aujourd'hui |
| Voile sans timer | inchangé : haut droit = pause directe |
| Timer fini, session en cours | pause directe, encore envoyée aux deux |
| Pause de l'enregistrement faite au téléphone | manuelle seulement, jamais l'automatique ; la montre se met en pause, le timer n'est pas touché |
| Messages croisés, en double, en retard | fusion ; on n'agit que sur une commande **neuve**, jamais à chaque réception |
| Session à démarrer alors que `s` finit par une pause | le départ attend la reprise |
| Finir | propre à chaque appareil (25/12) : finir sur la montre pendant une pause totale laisse le téléphone en pause ; il l'affiche déjà |

## 3. Proposition 354
Une ligne entre le titre et la phase (y vers 19 %), sur « Timer » et sur l'écran « Pause » : forme, mot et couleur, jamais la couleur seule.
- ● rouge « enregistre »
- ‖ « enregistrement en pause » (remplace l'aide du bas, le cœur reste visible)
- pastille blanche à texte noir « n'enregistre pas » (`dessinerMotInverse`), la plus voyante
- pastille « enregistre au tél. seul »

L'état vient de `session.isRecording()`, pas de `etat` : `demarrer()` ne vérifie pas aujourd'hui que la montre a bien démarré.

## 4. Cadrage 355
- **Écran** : vitesse actuelle au centre en grands chiffres, au-dessus la phase et « 3 / 10 », dessous le temps restant, anneau gardé. Au repos, la moyenne de la répétition finie. À trancher sur maquette : km/h ou min/km, temps restant ou écoulé.
- **Fichier FIT**, je recommande les tours plus des champs développeur :
  - `session.addLap()` à chaque changement de phase, y compris par « Passer » ;
  - sur le tour : sorte, répétition, bloc, n° de timer, début en ms (la date d'un tour est à la seconde) ;
  - sur la session : les blocs de la séance, en tableau d'entiers. N° 0 à 7 déjà pris, commencer à 8 ; 256 octets par message.
- **Relecture** :
  - `src/core/fitParser.ts` lit le message `lap` (19) et ses champs développeur, ignoré aujourd'hui ;
  - `src/library/fitToGpx.ts` en fait un `IntervalSeries[]` (`src/core/domainTypes.ts:136`) ;
  - `src/hooks/sessionLibrary/importer.ts` le passe à l'option `intervals`, qui existe déjà (`addSession.ts:159`, `newRecord.ts:36`).
- Sans ces champs (anciens fichiers, profils natifs, tours automatiques), la détection par la vitesse reste.
- À éprouver d'abord : `addLap` pendant une pause, et les champs relus dans un vrai fichier.

## 5. Plan de code
**À réutiliser** : `CourseTimer.fusionner`, `SuiviTimer.commander/recevoir`, `direLeTimerAuTelephone`, `Enregistreur.mettreEnPause/reprendre`, `BoutonsSansToucher`, `ouvrirMenu`, `dessinerAidesSaisie` ; `mergeRuns`, `knowsAllOf`, `isManualPause` (`src/recording/session.ts:33`), `afterCurrent` (`src/hooks/recorder/queue.ts:35`).

**Montre**
1. `entrainement/Minuteur.mc` : journal des pauses d'enregistrement, fusion et état voulu, calcul pur.
2. `entrainement/SuiviTimer.mc` : le journal tenu avec le timer, remis à zéro à chaque nouveau timer.
3. `commun/Liaison.mc` : `s`, `p`, accusé.
4. `commun/Enregistreur.mc` : appliquer l'état voulu, `enregistreVraiment()`.
5. Nouveau `entrainement/EcranPause.mc` : vue, boutons, et fonction pure `choixDePause(...)` qui rend les choix selon l'état. L'écran s'adapte si le timer finit ou si une pause arrive pendant qu'il est ouvert.
6. `TrackerBoutons.mc`, `EcranTimer.mc`, `TrackerVue.mc`, `Dessin.mc` ; textes en trois langues (`resources`, `resources-eng`, `resources-spa`).
7. `TrackerDemo.mc`, `monkey.jungle` et `montre.mjs:338` : scénarios `pausetimer`, `pausetotale`, `timersansenreg`.

**Téléphone** (aucun Java à changer : `toMap` passe déjà entiers et listes)
1. `src/recording/watchTimer.ts` : lire et écrire `s` et `p` ; `s` absent = version ancienne, ne rien lui redire.
2. `src/hooks/recorder/commands.ts` : nouvelle `setRecordingPaused(paused)` par `afterCurrent`. **Piège : `pauseRecording` et `resumeRecording` sont `exclusive`, donc ignorées si une autre commande est en route** ; une pause reçue pendant le calage GPS du départ serait perdue.
3. `src/hooks/watchTimer.ts` : noter les pauses manuelles d'ici (seulement si l'état change et diffère de la dernière commande), appliquer celles de la montre, réconcilier quand l'enregistreur passe à « enregistre ».

**Ordre** : maquette → calcul pur et essais des deux côtés → messages → enregistreur du téléphone → écrans → captures → relecture (obligatoire, touche à l'enregistrement) → commit « à valider » → documentation après validation (`docs/montre/LIAISON.md`, `montre/LISEZMOI.md`, INVENTAIRE pour le nouveau fichier).

**Compatibilité** : aucune commande n° 4 ou plus dans `c` (message entier rejeté par l'ancienne version). Un seul côté à jour : la pause du timer marche comme aujourd'hui, celle de l'enregistrement reste locale, sans redite sans fin.

**Essais**
- Monkey C (`TrackerEssais.mc`) : `choixDePause` pour tous les états, fusion croisée ou en double, message sans `s`, accusé en retard, départ retenu pendant une pause, reprise.
- `src/recording/watchTimer.test.ts` et `src/hooks/watchTimer.test.ts` : les mêmes, plus pause pendant le démarrage, pause automatique jamais envoyée, pas d'écho sans fin, ancienne montre. `useRecorder.test.ts` : `setRecordingPaused` derrière une commande en cours.
- Le banc ne voit pas la montre (`watchApp.ts` est muet hors téléphone). Y passer seulement Enregistrer et le compteur, pour prouver que rien n'y change.
- Utilisateur, un seul essai à joindre au 281, montre et téléphone ensemble : pause timer, pause totale, reprise au poignet, puis pause au téléphone, écran verrouillé.

**Commandes** (depuis la racine)
```
node montre/montre.mjs etat
node montre/montre.mjs construire <modèle> --release     instinct3amoled45mm, instinct3amoled50mm, fenix7, fenix847mm, fr965
node montre/montre.mjs essais instinct3amoled45mm        puis fenix7 ; seul « PASSED » fait foi
node montre/montre.mjs capture instinct3amoled45mm --demo timerpause --secondes 8
npx vitest run montre/montre.test.mjs
npm run verif
```
`installer` : jamais sans l'accord de l'utilisateur.

**Risques**
- Garmin Connect lent, ou page Android ralentie écran verrouillé (jusqu'à 11 s mesurées quand Tracker est derrière une autre application).
- Reprise au téléphone impossible si son GPS s'est coupé pendant la pause : il reste en pause, `p` = 2 le dit à la montre.
- Montre jamais calée sur l'heure du téléphone : dates à la seconde près, d'où la règle « au moins 1 ms après ».
- Ligne d'état serrée entre titre et phase : à juger sur capture, avec « récupération » et « Entraînement ».
- La fin d'un timer (`finRetenue`) et `_sessionDe` ne doivent pas relancer une session : essais `essaiTimerClos` et `essaiAccuseEnRetard` à garder verts.

**Règles de CLAUDE.md qui s'appliquent** : 12 (tout par `platform/watchApp.ts`), 13 (`recording/` sans React ni hook), 2 et 3 (instants en ms, aucun seuil nouveau en dur).

## 6. Questions pour l'utilisateur (avec la maquette)
1. « Quand tu appuies deux fois de suite sur le bouton du haut à droite, qu'est-ce qui se met en pause : le timer seul, ou le timer et l'enregistrement ? » **Je recommande le timer seul** : un double appui par erreur ne fait rien perdre, et « tout mettre en pause » est sur le bouton d'à côté.
2. « Si tu mets l'enregistrement en pause sur le téléphone, la montre doit-elle s'arrêter d'enregistrer aussi ? » **Je recommande oui**, sans toucher au timer, qui garde son propre bouton comme aujourd'hui.
3. « En voile, à vélo ou en course sans timer, le bouton du haut à droite met en pause tout de suite. On garde ? » **Je recommande oui** : l'écran de choix ne sert que s'il y a un timer.

Pour le 355, plus tard, sur sa maquette : vitesse en km/h ou en minutes au kilomètre. Je recommande km/h, comme aujourd'hui à l'entraînement.
