# Plan du lot 387 : la montre n'a jamais l'air d'enregistrer sans le faire

**Contexte**
- `Enregistreur.demarrer()` (l. 493) et `relancer()` (l. 632) ignorent la réponse de `session.start()`, puis posent `EN_COURS` et vibrent.
- `EcranDonnees.dessiner` ne lit que `etat`. Seul le signe de « Timer » lit `enregistreVraiment()`, sans tolérance, d'où la fausse alerte au départ.
- Une fois `EN_COURS`, plus rien ne vérifie la session.

**Principe** : une surveillance à la seconde, sans nouveau minuteur (la montre en permet trois). `etat` reste `EN_COURS` pendant une panne : la passer en pause serait dit au téléphone et le mettrait en pause.

## Choix tranchés
- **Panne** : `etat == EN_COURS`, pas de `fermeture`, `enregistreVraiment()` faux. Une pause voulue, du téléphone ou un enregistrement refusé est `EN_PAUSE`, une fin est `AVANT_DEPART` : jamais de relance. Seul risque restant, l'ordre des appels, couvert par un essai.
- **Premier essai de relance** : 5 s après un départ, une reprise ou le début de la panne. C'est assez pour le retard vu au simulateur, et 5 s perdues au plus.
- **Essais suivants** : à 10 s et 15 s, puis toutes les 30 s sans limite, car la cause peut disparaître et l'appel ne coûte rien.
- **Alerte** : dès qu'une relance rend faux ; si elle rend vrai sans que la montre enregistre, à l'échéance suivante (10 s). Il faut donc toujours deux signes concordants.
- **Départ ou reprise refusé (`start()` faux)** : pas de vibration de départ, premier essai à la seconde suivante, alerte aussitôt s'il échoue. Si `isRecording()` dit vrai entre-temps, tout va bien et la vibration de départ part à ce moment-là. La session est gardée, jamais recréée (ses champs FIT y sont liés).
- **Texte** : mot `SigneNon`, déjà traduit (« n'enregistre pas », « not recording », « no graba »). Aide neuve `AideRelancer` : « Haut droit : relancer », « Top right: restart », « Arriba derecha: reanudar ». Plus courtes que « confirmer », qui tient déjà, et `policeTexte` réduit la police ; à confirmer par capture.
- **Haut droit pendant l'alerte, sans timer** : un seul appui relance, sans question de pause (un appui involontaire est sans danger). Avec un timer, rien ne change : l'écran de choix offre déjà « enregistrer ici ».
- **Vibration d'alerte** : trois impulsions de 400 ms à 100 %, séparées de 200 ms. Distincte de la pause (200 ms), de la demande (2 × 80 ms) et des phases du timer (600 ms). Rappel aux trois premiers essais espacés de 30 s, puis silence, bandeau maintenu.
- **Relance réussie** : le bandeau s'efface, une vibration de 200 ms (« c'est reparti »). Sans alerte préalable, rien : une vibration isolée se confondrait avec une pause.
- **Vitesse et distance** : elles continuent d'être calculées, sinon « Timer » montrerait une vitesse figée. Le bandeau cache la vitesse, la durée se fige.

## Fichiers et fonctions (sous `C:\Users\segne\tracker\montre\`)
- **Neuf `source/commun/Surveillance.mc`** : constantes et classe pure, instant reçu en paramètre comme `ChoixPause`. `repartir(ms, refuse)`, `voir(ms, enregistre)` → `:rien`, `:relancer` ou `:retablie`, `essaiRate(ms)`, `oublier()`, `alerte`. Horloge qui recule : l'attente repart.
- **`source/commun/Enregistreur.mc`** :
  - `lancerSession() as Boolean` : seul appel de `start()`, dans un `try`, avec le crochet de démonstration ;
  - `demarrer`, `relancer` (rend un booléen) et `reprendre` : vibrer seulement si c'est parti, puis `surveillance.repartir` ;
  - `surveiller(ms)`, `enregistrementPerdu()`, `vibrerAlerte()` ;
  - `ditEnregistrer()` : vrai si `enregistreVraiment()`, ou `EN_COURS` sans alerte (la tolérance) ;
  - `oublier()` dans `arreter`, `supprimer`, `terminerEtQuitter`, `sauverAvantFermeture`.
  - La relance automatique n'appelle que `lancerSession()`, et jamais si `isRecording()` est vrai.
- **`source/commun/TrackerApp.mc`**, `surSeconde` : appeler `surveiller(System.getTimer())` après la lecture de la durée, hors du bloc `_mesuresDeLaMontre` pour que la démonstration y passe.
- **`source/commun/ChoixPause.mc`**, `actionHautDroit` : cinquième paramètre `perdu` → `:relancer` sans timer.
- **`source/commun/TrackerBoutons.mc`** : `boutonHaut` traite `:relancer` par `enregistrerIci()`, qui existe déjà ; `choisirToutOuIci` lit `ditEnregistrer()`.
- **`source/commun/TrackerVue.mc`**, `choixMontre` : une alerte sans timer ferme la question de pause.
- **`source/commun/EcranVitesse.mc`**, `EcranDonnees.dessiner` : ordre pause, pause demandée, non enregistré, GPS perdu, milieu ; `dessinerNonEnregistre` réutilise `dessinerBandeau`. « Général », « VMG » et « Pumping » en héritent.
- **`source/entrainement/EcranPause.mc`** : `dessinerSigne` et `EcranPause.dessiner` lisent `ditEnregistrer()`, ce qui retire la fausse alerte. `EcranTimer.mc` : sans timer actif, le même bandeau à la place de « Séance terminée ».
- **Textes** : `resources`, `resources-eng` et `resources-spa` (`strings/strings.xml`).
- **Démonstration** : `nonenregistre` (`start()` toujours refusé) et `relance` (vraie session arrêtée derrière l'application par une fonction `(:debug)`, état imprimé chaque seconde). À déclarer dans `TrackerDemo.mc`, `monkey.jungle`, `montre.mjs`, `montre.test.mjs`.
- **`LISEZMOI.md`** : ligne du fichier neuf, une phrase sous la table des boutons.

## Étapes
1. Surveillance pure et ses essais.
2. `Enregistreur` et `TrackerApp`.
3. Bouton et écrans.
4. Textes, démonstration, captures.
5. Relecture obligatoire (enregistrement, code Opus), puis commit.

## Essais à écrire (`source/commun/TrackerEssais.mc`)
- Surveillance seule : retard de 4 s sans effet ; essais à 5, 10, 15, 45 s ; refus → alerte ; rétablie avec et sans alerte ; trois rappels au plus ; horloge qui recule.
- `EnregistreurMuet` (hérite d'`EnregistreurEssai`, redéfinit `lancerSession` et `enregistreVraiment`, compte les essais) : départ refusé, reprise refusée, panne en route.
- **Aucune relance** en pause, pause du téléphone, enregistrement refusé, fin, suppression, fermeture.
- Sur tous les sports et écrans : bandeau dessiné, `etat` inchangé, un appui relance, question de pause fermée.
- `essaiChoixDePause` passe à cinq paramètres.

## Commandes (racine du dépôt, un seul simulateur à la fois)
```
node montre/montre.mjs essais
node montre/montre.mjs essais fenix7
npx vitest run montre/montre.test.mjs
node montre/montre.mjs construire instinct3amoled45mm --release
node montre/montre.mjs capture --demo nonenregistre --secondes 12
node montre/montre.mjs capture --demo nonenregistre --ecran vent --secondes 12
node montre/montre.mjs lancer --demo relance --secondes 40
npm run verif
```
- Seul `PASSED` fait foi. `construire … --release` aussi pour `instinct3amoled50mm`, `fenix7`, `fenix847mm`, `fr965`.
- Captures aussi en `--langue eng` et sur `fr965` ; `marche`, `pause`, `perdu`, `pausedemandee`, `timer` identiques avant et après.
- `installer` seulement avec l'accord de l'utilisateur. Aucun essai au téléphone : une vraie panne ne se provoque pas.

## API Toybox
- **Lu dans la documentation du SDK 9.3.0** : `Session.start()`, `stop()`, `save()`, `discard()`, `isRecording()` rendent un booléen ; `Attention.vibrate` accepte 8 profils au plus, rythme non garanti sur Forerunner.
- **Non vérifié** (je n'ai rien exécuté) : si `start()` rend vraiment faux en cas de refus sur la montre ; s'il relance une session arrêtée par le système (`relance` ne le montre qu'au simulateur) ; la cause du retard au simulateur ; ce que rend `isRecording()` pendant une pause automatique imposée (fēnix 8, FR570). Garmin a pour elle un état à part, `TIMER_STATE_PAUSED` : si `isRecording()` y reste vrai, ce lot ne la verra pas. Je conseille de noter cette limite, pas de coder à l'aveugle : l'Instinct 3 n'est pas cité.

## Pour le lot 377
- Mêmes points touchés : `demarrer`, `demarrerAvecLeTelephone`, `boutonHaut`, listes de scénarios. Le coder après le commit du 387.
- Garder `lancerSession()` comme seul départ ; un arrêt ou une pause venus du téléphone doivent passer par `arreter()`, sinon la surveillance relancerait la session.
- `Liaison.messageDuTimer` : `r` vaut 1 dès `EN_COURS`, même sans enregistrement réel ; `p` dit la vérité mais n'est pas redit après une relance. Le 377 devra envoyer l'état réel et ses changements.
- `_avecTimer` et `suivrePause` ne relient les deux appareils que par un timer.

## Questions majeures pour l'utilisateur
Aucune.

## Vu en passant
- `montre/source/commun/Enregistreur.mc:678` · réponse de `session.stop()` ignorée · une pause refusée s'afficherait « PAUSE » alors que la montre enregistre · confirmé dans le code, jamais observé.
- `montre/source/commun/Enregistreur.mc:732` · réponse de `session.discard()` ignorée · « Session supprimée » s'affiche même si la montre a refusé · confirmé dans le code, jamais observé.
