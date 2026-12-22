# 314 · Programme Windows : liaison sans fil et montre fiables

Brief : section L7 de `docs/backlog/307-relecture-decembre.md` (constats B-2 à B-5 ; preuves dans `C:\Users\segne\.claude\plans\relecture-1512\angle-B.md`, lignes de `929d836`). B-1 est déjà livré par le lot 309 (`sansFil.ts:526`). Plan de l'agent `Plan` du 22/12, lignes de `59e7cd0`. Tout dans `bureau/`.

## Fichiers

1. `bureau/sansFil.ts` (B-2) : getter `get occupe(): boolean { return this.enCours.size > 0 }` dans `class Commandes` (l. 451) ; dans `reconnaitre` (l. 1616), le `setInterval` du ping de fond n'envoie rien si `relie.commandes.occupe` (un ping en attente compte comme occupé) ; en-tête l. 14 : « ping toutes les 15 s, sauf pendant une commande ». Pings à la demande (`pret`, `enregistre`, l. 956 et 997) inchangés.
2. `bureau/certificat.ts` (B-5) : `certificatUtilisable` (l. 164-170) ne garde que `maintenant <= Date.parse(x.validTo)` ; docstring (l. 160-163) : le téléphone épingle l'empreinte sans regarder les dates (`ComputerLinkPlugin.java:1344-1360`), une horloge du PC en retard ne doit pas forcer à réappairer.
3. `bureau/montre.ts` (B-3, B-4) :
   - B-3, `branchement` (l. 552), appelé par `releve` (l. 583-601) : si l'annonce en cours est de la même montre (`annonce.montre === vue.nom`) et porte encore des fichiers, ne rien vider ni recopier ; renvoyer la même annonce (même `id`, ignorée par la page si déjà traitée, `watchPlug.ts:327`) et poser un drapeau `aRelire`. Dans `releve` : `if (presente === vue.nom && !(aRelire && annonce === null)) return` (une fois l'annonce marquée, le relevé suivant relit la montre). Autre montre, ou annonce en erreur sans fichiers : chemin d'aujourd'hui. Même garde que `relire` (l. 631).
   - B-4 : `signaler(): void` dans `Montre` (l. 494) et `creerMontre` ; signaux en rafale regroupés (`ATTENTE_SIGNAL_MS = 1_000`), `regarder()` à +1 s puis relances à +5 s et +15 s (`RELANCES_SIGNAL_MS = [5_000, 15_000]`, réutilise `RELECTURES_SANS_MONTRE` de `sourcePowershell`, l. 275) ; `arreter()` annule ce minuteur ; `RYTHME_MONTRE_MS` (l. 433) 12 000 → 180 000 (relevé de sûreté toutes les 3 min ; le banc garde `TRACKER_BANC_MONTRE_RYTHME_MS`, `montreDepuisEnvironnement` l. 761) ; commentaires l. 21, 23, 281.
4. `bureau/main.ts` (B-4) : `brancherPont` (l. 640) garde la montre dans une variable du module (comme `fenetrePrincipale`, l. 702 ; appelé avant `ouvrirFenetre`, l. 772 puis 776) ; dans `ouvrirFenetre` (l. 704), sous `process.platform === 'win32'` : `fenetre.hookWindowMessage(WM_DEVICECHANGE /* 0x0219 */, () => laMontre?.signaler())`, sans filtrer `wParam` ; docstring de `creerLaMontre` (l. 590-595).
5. `bureau/pareFeu.ts` l. 30-34, commentaire seulement : l'installeur (lot 249, `outils/bureau.mjs:225-231`) retire les règles à la désinstallation, jamais à une mise à jour ; la porte reste ouverte aussi sur les réseaux « publics », choix de l'utilisateur du 20/12 (Q86) ; retirer « futur désinstalleur » et « sans installeur ».
6. `bureau/fauxTelephone.ts` : option `retarder?: (commande: Commande) => number` (délai avant la réponse), appliquée dans la chaîne `suite` (l. 313) ; toujours une commande à la fois.

Ordre : B-5, B-2 (avec le faux téléphone), B-3, B-4 (`montre.ts` puis `main.ts`), pare-feu. Typecheck, lint, `vitest run --changed` après chaque étape.

## Tests (chacun échoue sur l'ancien code)

- `bureau/certificat.test.ts` : la dernière assertion de la l. 78 (`MAINTENANT - 2 j` refusé) devient « horloge reculée de 2 jours puis de 5 ans : certificat admis » ; ajouter « autre clé ou signature abîmée refusées » sous horloge reculée.
- `bureau/sansFil.test.ts`, près de la l. 271 : `delais: { intervallePing: 20, ping: 80, commande: 2000 }`, faux téléphone qui répond à `lister` après 300 ms → `lister` réussit, aucun départ, téléphone relié (ancien code : départ `silence`). Délais réels courts (TLS et sockets s'accordent mal aux minuteries factices). Le test de la l. 271 (téléphone muet lâché au délai de la commande) reste vert.
- `bureau/montre.test.ts`, B-3 : fausse montre enveloppée pour que `vue.recopier` lise d'abord `montre:lireOctets` sur une copie annoncée ; annonce de A et B, débranchement puis rebranchement → `recopier` pas appelé, même `id`, copie lisible (ancien code : `NOT_FOUND`, nouvel `id`) ; puis A et B marqués, C ajouté, relevé → nouvelle annonce de C. Le test l. 106-124 s'adapte (`annonces[1]` égale à `annonces[0]`).
- `bureau/montre.test.ts`, B-4 : `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })`, `SourceMontre` factice qui compte ses `regarder` (rend `null`) : 5 signaux en 500 ms → un relevé à +1 s, puis +5 s et +15 s, puis rien avant 180 s ; `arreter()` annule un signal en attente ; rythme par défaut 180 000.

## Vérification

- `npx vitest run bureau/`, puis `npm run verif`.
- Construction `npm run exe` (refait aussi `bureau/dist/fauxTelephone.js`, utilisé par le banc), par l'orchestrateur ; programme : `bureau/sortie/Tracker-win32-x64/Tracker.exe`.
- Banc : `node outils/banc/exe-tous.mjs bureau/sortie/Tracker-win32-x64/Tracker.exe montre sansfil synchroniser-sansfil`, comme avant le lot. Le banc ne peut pas déclencher `WM_DEVICECHANGE` : `exe-montre` tourne sur le guet à 300 ms et prouve seulement l'absence de régression.
- Essai au PC avec la montre : brancher → vue en une à deux secondes ; débrancher puis rebrancher pendant l'import → toutes les sorties importées. C'est le seul vrai doute du lot (Windows prévient-il la fenêtre d'Electron à chaque branchement ? le relevé à 3 min sert de filet).

## Choix tranchés (22/12)

- La date de fin du certificat reste contrôlée (déjà « sans échéance » à la fabrication).
- Le ping de fond est sauté, pas retardé : le délai de la commande en cours suffit à voir un téléphone muet.
- Signaux de Windows non filtrés par type, regroupés.
- B-3 : l'annonce gardée est renvoyée telle quelle, même `id`.
- Cas limite accepté : si la page a traité l'annonce mais que l'écriture de ses marques échoue, ses fichiers ne reviennent qu'au rechargement de la page (comme `relire` aujourd'hui).
