# Plan du lot 377 : un seul geste pour enregistrer sur la montre et le téléphone

**Contexte.** Aujourd'hui, le timer (`tm`) porte tout : départ lié, pause, fin. Sans timer, rien ne passe.
Le principe se généralise, pas le message. Je propose un message neuf, `en`, « photo » de l'enregistrement. `tm` ne change pas (essais 281, 284 et 295 validés).
Trop gros pour un agent : trois sous-lots. A est indépendant ; B (montre) vient après le commit du 387 ; C (téléphone) peut aller en parallèle de B. B et C s'installent ensemble.

## Ce qui se réutilise
- **Téléphone** : `src/hooks/watchTimer.ts` (`startWaiting`, `applyPause`, redites), `src/recording/watchTimer.ts` (`watchActivityCard`, `encodeInstant`, `encodePause`, `isNewerPause`), `setRecordingPaused`, `proposeWatchAppOpening`. Aucun Java à changer : `WatchOutbox` garde une place par sorte de message, et `rank` rend déjà 1.
- **Montre** : `demarrerAvecLeTelephone`, `mettreEnPause`, `reprendre`, `lireInstant`, `lirePause`, `pausePlusRecente`, `lireFiche`, `ajouterRecue`, `horloge`, `dessinerBandeau`.

## Messages
- `en` : `i` départ (identité de la sortie), `d` heure d'envoi, `p` phase (0 aucun, 1 en cours, 2 en pause), `s` dernière pause ou reprise, comme dans `tm`.
  - Du téléphone : `a` (fiche de l'activité), `e` à 1 s'il faut ouvrir Tracker.
  - De la montre : `a` (identifiant, vide si famille seule), `c` (code FIT).
- `ek` : accusé `{i, p, s}`. À chaque `en`, une seule réponse : `en` si l'autre a quelque chose à apprendre, sinon `ek`. L'échange s'arrête donc toujours.
- **Garde essentielle** : un `en` dont `d` a plus de 60 s ne démarre rien. Garmin rend à l'ouverture les messages restés en attente : sans elle, le Surf du matin repartirait l'après-midi.
- **Anciennes versions** (lu dans le code) : une montre ≤ 1.1.34 ignore un `t` inconnu (`Liaison.recevoir`) ; une ancienne APK rend `null` (`readWatchMessage`). Redites : toutes les 4 s, puis 30 s, 10 min au plus si l'autre n'a jamais répondu ; sans limite ensuite, pour qu'une reprise hors de portée finisse par passer.
- **Avec un timer** : dès que la session est liée à un timer (`isShared()`, `_avecTimer`), `en` se tait et `tm` fait tout. Jamais deux canaux pour une même pause.

## Activités
- Téléphone → montre : la fiche de `watchActivityCard` ; une activité absente de la liste de la montre s'y ajoute. Muscu, tests et FC de nuit n'ont pas de fiche : rien ne part, comme aujourd'hui.
- Montre → téléphone : par identifiant, même activité cachée. Sinon la famille du code FIT, dernière activité enregistrée ou première montrée (`lastRecordedOrFirst`). Aucune : pas de départ, `p` à 0.
- `demarrerAvecLeTelephone` : liste pleine → famille du code, pas Entraînement. Garder le vent ou les vagues déjà validés sur « Prêt » si la saisie est la même : `effacerDirection()` les perdrait.

## Cas à tenir
| Cas | Conduite |
|---|---|
| Montre fermée | Garmin propose l'ouverture (comme le fractionné) ; à l'ouverture, « bonjour », puis `en` frais, puis départ |
| Tracker pas à l'écran | Android refuse le départ : `e` à 1, la montre dit « ouvrez Tracker au tél. » ; départ à l'ouverture sur un `en` récent, donc jamais après la fin de la montre |
| L'autre enregistre déjà | Rien ne redémarre, rien ne s'arrête. Liées si une session a moins de 2 min ou si les départs sont à moins de 2 min : le plus ancien `i` l'emporte. Sinon chacune vit seule |
| Appui des deux côtés par habitude | Sur la montre, le second appui n'ouvre que « PAUSE ? » (lot 385) |
| Session finie ici, l'autre continue | Un départ antérieur à la dernière fin **voulue** ne relance rien ; gardé sur chaque appareil. Une fermeture subie de la montre laisse repartir |
| Session interrompue en attente, GPS refusé | `startRecording` refuse déjà sans rien écraser ; la montre dit « le tél. n'enregistre pas » |
| GPS pas prêt | Aucune attente : la montre part tout de suite, le téléphone cale 5 à 10 s, comme aujourd'hui |
| Page relancée en route | Même `i`, retrouvé par le début de session gardé : pas de nouveau départ |

- **Pause et reprise** : partagées comme en fractionné, la plus récente gagne, jamais une pause automatique. La montre ne suit une pause que si le téléphone y est encore.
- **Fin** : propre à chaque appareil (décision du 25/12). `p` à 0 n'arrête jamais rien ; la montre l'affiche 8 s et vibre.

## Sous-lot A : deux départs à la même seconde (petit, Opus/high)
Défaut confirmé, que le 377 rendra plus fréquent. `classifyWatchSpan` (`src/library/watchIntake.ts:52`) classe « déjà là » une sortie de la montre qui commence au même instant que celle du téléphone : ni sa FC, ni son vent, ni sa trace ne sont pris.
1. `coveredByPhone` rend aussi vrai pour un même début enregistré par le téléphone ; `classifyWatchSpan` le teste avant `duplicate`.
2. Tests dans `watchIntake.test.ts` et `watchPlug.test.ts` : même début couvert, même début avec téléphone arrêté tôt, même début importé (toujours `duplicate`).
3. Reste connu : « Prendre celle de la montre » n'est pas proposé dans ce cas, mais la trace est gardée.

Pour le reste, les lots 296 et 341 ne changent pas : mêmes règles de recouvrement, et des départs plus proches les rendent plus sûres.

## Sous-lot B : montre (Opus/high, après le 387)
1. Neuf `montre/source/commun/Depart.mc`, calcul pur, instant reçu en paramètre : identité, pause, phase du téléphone, « à dire », fraîcheur, adoption du plus ancien départ, dernière fin.
2. `Liaison.mc` : envoi et réception de `en` et `ek`. Accusé dans une variable à part (`_accuse` écraserait celui du timer). Ordre : accusés, `tm`, `en`, bonjour, FC.
3. `Enregistreur.mc` : `demarrer` ouvre le départ ; `demarrerOuPause` note la pause si la session est liée ; `suivrePause` vaut aussi sans timer ; `terminerEtQuitter` retient la fin, pas `sauverAvantFermeture`.
   - Passer par `lancerSession()`, `arreter()` et `relancer()` du 387, sinon sa surveillance relancerait une pause venue du téléphone. Une relance automatique n'est jamais notée comme reprise.
   - `p` envoyé = l'intention (`etat`), pas `enregistreVraiment()`. J'écarte ici le conseil du plan 387 : si la montre est refusée, le téléphone doit partir quand même.
4. `TrackerApp.mc` : tirer de `montrerTimer` la sortie de l'ouverture, puis `montrerSession` (« Général »).
5. `EcranVitesse.mc` : bandeau de 8 s après ceux du 387 et du GPS perdu ; texte neuf en trois langues, scénario de démonstration. Pas de minuteur neuf (trois au plus).

## Sous-lot C : téléphone (Opus/high)
1. Neuf `src/recording/watchDeparture.ts` (pur) : écrire et lire `en` et `ek`, `isFresh`, `adoptDeparture`, `mayStartFrom` ; durées en paramètres.
2. Neuf `src/recording/departureMotion.ts` : le choix des capteurs de `RecordingPage.start` (l. 1121 à 1130), partagé. Sans lui, une wing lancée au poignet perdrait sauts et pumping, car `startWaiting` ne demande que la cadence.
3. Neuf `src/hooks/watchStart.ts` : la partie commune de `startWaiting` (ceinture, capteurs, attente des commandes, recontrôle de l'écran et de la pause).
4. Neuf `src/hooks/watchRecording.ts` : état, redites, départ, pauses. `watchTimer.ts` garde l'unique écoute, lui passe `en` et `ek`, et lui donne `isShared` en paramètre (pas de cycle).
5. Exposer le début de session par `recorder/live.ts` et `useRecorder.ts` ; clé neuve dans `src/core/storageKeys.ts`.

Règles de `CLAUDE.md` : 2, 3, 9, 12, 13 ; tests de chaque calcul pur ; relecture obligatoire pour les trois sous-lots.

## Tests et commandes
- **TypeScript** (`watchDeparture.test.ts`, `watchRecording.test.ts` sur le simulateur de `watchTimer.test.ts`) : départ dans chaque sens, une seule fois ; message perdu, doublé, vieux de 61 s ; Tracker hors écran puis rouvert avant et après la fin de la montre ; deux départs croisés ; pause hors de portée ; page relancée ; muscu en cours ; session en attente ; timer lancé en route ; fin d'un côté sans effet sur l'autre ; échange qui s'arrête. Les tests de `watchTimer.test.ts` restent inchangés.
- **Monkey C** (`TrackerEssais.mc`) : mêmes cas avec `LiaisonEssai`, plus vent gardé, liste pleine, pause du téléphone sans relance du 387. Un même message écrit en dur des deux côtés.
```
npx vitest run src/recording src/hooks/watchTimer.test.ts src/hooks/watchRecording.test.ts src/library src/architecture.test.ts
npm run verif
node montre/montre.mjs essais
node montre/montre.mjs essais fenix7
npx vitest run montre/montre.test.mjs
node montre/montre.mjs construire instinct3amoled45mm --release
```
- `construire … --release` aussi pour les quatre autres modèles. Captures `marche`, `pause`, `perdu`, `timer` identiques avant et après.
- Banc avant/après, neutralité de la page : `sauts`, `pumping`, `cadence`, `surf`, `enregistrer-blocs` ; sous-lot A : `exe-montre`, `montre-comparaison`. Le banc ne voit pas la liaison.
- **Essai 303**, seul nécessaire (touche aux essais 281, 284 et 295) : Tracker ouvert des deux côtés, Surf lancé au téléphone, pause, reprise, fin de chaque côté ; puis une course lancée à la montre, téléphone verrouillé, puis Tracker ouvert.

## Question pour l'utilisateur (Q98)
Sortie lancée à la montre, Tracker ouvert seulement bien plus tard : le téléphone doit-il encore démarrer ? Conseil : non au-delà de 10 min. Un départ tardif donne deux sorties pour une, ou met à la corbeille celle de la montre, plus complète. À coder ainsi par défaut.
À lui dire franchement : le geste sûr part du téléphone. Téléphone en poche, la montre ne peut pas l'y lancer (refus d'Android).

## Vu en passant
- `docs/montre/LIAISON.md`, §4 · cite `EnvoiFc.mc`, qui n'existe plus (`CadenceEnvoi.mc`, `Liaison.mc`) · un agent cherche un fichier absent · confirmé.
- `docs/ETAT_DU_PROJET.md:279` · dit les codes de la montre « 1 à 8 » · `watchActivities.ts` lit aussi 9, 10, 20, 40, 60, 80 et 81 · confirmé.

Je n'ai rien exécuté ni modifié. Non vérifié : la fréquence réelle de deux départs à la même seconde.
