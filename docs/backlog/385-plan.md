# 385 · Plan retenu (agent Plan, 30/12)

Sans timer, session en cours : le premier appui sur le haut droit demande, le second met en pause ; sinon rien ne change et l'enregistrement continue. Démarrer, reprendre, l'écran de choix du timer et les pauses venues du téléphone ne changent pas.

## Choix tranchés
- État : classe pure `DemandePause`, tenue par `Enregistreur`, horloge `System.getTimer()` passée en paramètre (pas `Time.now()` : à la seconde, corrigée par le GPS).
- `DEMANDE_PAUSE_MS = 4000`. Écran redessiné une fois par seconde : le bandeau peut rester 1 s de trop, un appui à ce moment redemande et ne met pas en pause. Pas de minuteur de plus (trois au plus par montre).
- `REBOND_MS = 300`, depuis le dernier appui, même ignoré ; un appui ignoré ne prolonge pas l'attente.
- `messageCourant` ne convient pas (dessiné en pause et sur « Prêt » seulement) : reprendre le bandeau de `dessinerPause` / `dessinerMotInverse` à la place de la vitesse.
- Textes (mot, aide) : « PAUSE ? » / « Haut droit : confirmer » ; « PAUSE? » / « Top right: confirm » ; « ¿PAUSA? » / « Arriba derecha: confirmar ».
- Vibration : demande, deux impulsions brèves (80 ms, silence 80 ms, 80 ms) ; vraie pause, l'impulsion actuelle de 200 ms ; appui ignoré, rien.
- Annulation : échéance ; toute autre touche que le haut droit et la lumière (elle garde son action) ; pause d'où qu'elle vienne, reprise, fin de session ; timer actif.

## Fichiers
- Neuf `montre/source/commun/DemandePause.mc` : constantes et classe ; `appuyer(ms)` rend `:demande`, `:ignore` ou `:pause` ; `enAttente(ms)` (écart négatif : expiré) ; `annuler()`.
- `montre/source/entrainement/EcranPause.mc` : `actionHautDroit` reste seul à décider ; 4e paramètre `enCours` ; sans timer et en cours, `:demanderPause`, sinon `:direct`.
- `montre/source/commun/TrackerBoutons.mc` : `boutonHaut` traite `:demanderPause` ; `onKey` annule pour les autres touches ; commentaires d'en-tête.
- `montre/source/commun/Enregistreur.mc` : champ `demandePause`, `vibrerDemande()`, `pauseDemandee()` (vrai si `EN_COURS`, sans timer actif, sans `fermeture`, en attente ; sinon annule) ; `annuler()` dans `demarrer`, `arreter`, `relancer`, `terminerEtQuitter`. `demarrerOuPause` ne change pas.
- `montre/source/commun/EcranVitesse.mc` : `dessinerBandeau(dc, palette, g, mot, aide)` tiré de `dessinerPause` ; ordre dans `EcranDonnees.dessiner` : en pause, pause demandée, GPS perdu, milieu.
- `montre/source/entrainement/EcranTimer.mc` : timer fini ou arrêté, le même bandeau à la place de « Séance terminée » et de la dernière répétition.
- Chaînes `PauseDemandee` et `AideConfirmer` dans `montre/resources`, `resources-eng`, `resources-spa`.
- Scénario `pausedemandee` : `TrackerDemo.mc`, `montre/monkey.jungle`, `SCENARIOS_DEMO` et en-tête de `montre/montre.mjs`, `montre/montre.test.mjs`.
- `Liaison.mc` : rien (la pause du téléphone ne passe pas par le bouton).
- `montre/LISEZMOI.md` : Contenu, table des boutons, une phrase sous la table.

## Essais
`DemandePause` (confirmation à 1 s ; expirée à 4 s pile ; rafale 0/200/400 ignorée puis 800 → pause ; annuler ; horloge qui recule) ; `essaiChoixDePause` à quatre paramètres ; `boutonHaut` (un appui laisse `EN_COURS`, le second met en pause, en pause un seul reprend) ; annulations ; `essaiPauseDuTelephone` pendant l'attente.

## Commandes
`node montre/montre.mjs essais` puis `essais fenix7` (seul `PASSED` fait foi) ; `construire <modèle> --release` pour les cinq modèles ; `npx vitest run montre/montre.test.mjs` ; captures `capture --demo pausedemandee --secondes 8`, avec et sans `--ecran vent`, en `eng`, sur `fr965` ; `pause` et `refus` identiques avant et après. Un seul simulateur à la fois.
