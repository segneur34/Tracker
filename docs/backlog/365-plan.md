# Plan du lot 365 + 366 (rien n'a été modifié)

**Contexte.** Au choix d'un dossier, la page décide (sous-dossier refusé, descente dans `Tracker`), puis la coquille adopte. Rien ne crée `Tracker`, rien n'essaie d'écrire. Principe retenu : la page garde les règles de nom ; la coquille garde les chemins, l'essai d'écriture et le conseil.

## Constats vérifiés
- `src/platform/memoryFolder.ts:289` : `shouldDescendIntoMemory` sert au choix, mais aussi à la **réouverture** dans le navigateur (`resolveMemoryRoot` :331, via `pickedFolder`) et à l'**import** (`pickFolderToImport` :542). Y mettre la création ferait bouger des mémoires retenues et créerait des dossiers à l'import : la laisser intacte, avec son test (`memoryFolder.test.ts:7-24`), et écrire une fonction neuve pour le choix.
- `bureau/memoire.ts:234` `choisir` fait un seul `readdir`. `:310` `adopter` fait mkdir, stat, readdir, puis écrit `coquille.json` : aucun essai d'écriture. `ouvrir` (:281) ne relit que le chemin exact : une mémoire retenue sur PC ne bougera pas.
- Un refus `PERMISSION` s'affiche « Autorisation refusée : Réglages › Autorisations. » (`errorText.ts:43`), trompeur sur PC : sans doute ce que l'utilisateur a lu.
- `bureau/copieSecurite.ts:239` `retenir` : seul le recouvrement avec la mémoire est refusé, l'écriture n'est pas essayée.
- **Pour le 368** : sans `Tracker` créé, la mémoire est le dossier choisi entier (Bureau, `D:\`…), que la copie recopie en totalité (`cp` récursif) ; un lien y fait échouer. Cause plausible, non prouvée, des 50 s ratées. Si la mémoire est `Documents`, `Documents\Tracker-copies` tombe dedans et la copie est refusée.
- Descente dangereuse aujourd'hui : `%LOCALAPPDATA%\Programs` mène au dossier d'installation (installeur en un clic par utilisateur, `outils/bureau.mjs:347`, `Programs\Tracker` par défaut), remplacé aux mises à jour ; `%APPDATA%` mène au profil. À refuser.
- Android : la liaison Wi-Fi accepte déjà `{uri, base}`, et `MemoryWriter.resolve(create)` crée les sous-dossiers. L'autorisation porte sur l'arbre désigné : garder son URI et `base`. **Aucun Java à changer.** Le câble ne lit toujours que `Documents/Tracker`.
- VirtualStore : ne concerne que les programmes 32 bits sans manifeste. Tracker est x64 (`outils/bureau.mjs:342`, `:603`) : non concerné ; la relecture de l'essai suffit.

## Table de cas (dans l'ordre)
| Dossier désigné | Résultat |
|---|---|
| Sous-dossier d'une mémoire (`isMemorySubfolder`) | refusé, texte actuel |
| Contient `tracker.json` ou `sessions` | tel quel |
| Nommé « Tracker », toute casse, vide ou non | tel quel, jamais `Tracker\Tracker` |
| Contient un dossier « Tracker », toute casse | on y descend, avec son **vrai nom** |
| Contient un **fichier** « Tracker » | refusé, `nomPris` |
| Autre, racine de disque comprise | `Tracker` créé dedans |
| `Documents\Tracker` proposé | tel quel, créé s'il manque (un seul niveau) |
| OneDrive | accepté, avertissement actuel |
| Final sous Program Files, Program Files (x86) ou Windows | refusé d'après le chemin, sans rien toucher, même en administrateur |
| Final dans le dossier du programme, ou égal au profil | refusé, `programme` |
| Final dans le dossier des copies | refusé, `copies` |
| Mémoire déjà retenue | jamais réévaluée |

- L'essai se fait **dans le dossier final** : à la racine de `C:\`, on peut en général créer un dossier mais pas un fichier.
- Profil : comparer par égalité, pas « sous » : au banc, `Documents-essai` vit dans le profil.
- Conseil : `dossierPropose`, puis `<maison>\Tracker`, chacun essayé sans rien laisser. Aucun conseil si une mémoire retenue s'ouvre : le bouton mènerait à une autre mémoire.
- Copies : conseil pris parmi le dossier actuel, celui par défaut, puis `<maison>\Tracker-copies`, hors mémoire. Aucun bouton si c'est l'actuel. Pas de sous-dossier créé dans le dossier choisi pour les copies (non demandé).

## Étapes
1. **`bureau/essaiEcriture.ts`** (neuf, + test)
   - `essayerEcriture(dossier, { garder }): Promise<{ ok: true; cree: boolean } | { ok: false; raison: RaisonRefus }>`.
   - Crée le dossier s'il manque ; écrit 64 Ko dans `essai-ecriture.tracker-new` (un fichier minuscule peut passer sur un disque plein), force sur le disque, renomme en `.tracker-tmp`, relit, compare, efface ; puis crée et retire un sous-dossier provisoire. Reprises par `avecEssais`.
   - Nettoyage par `unlink` et `rmdir` seulement, jamais récursif, et seulement de ce que l'essai a créé.
   - `RaisonRefus = 'systeme' | 'lectureSeule' | 'plein' | 'protege' | 'acces' | 'nomPris' | 'programme' | 'copies' | 'introuvable'`. EROFS donne `lectureSeule`, ENOSPC `plein`. EPERM, EACCES, ou ENOENT alors que le parent existe (l'accès contrôlé peut répondre ainsi) donnent `protege` sous la maison ou Documents, sinon `acces`.
   - `raisonDuChemin(chemin, env, programme, profil)` et `premierInscriptible(chemins)`. Déplacer `estSous` dans `disque.ts` et l'exporter.
2. **`bureau/disque.ts`** : `dossiersConseilles(documents, maison, env): string[]`, à partir de `dossierPropose`.
3. **`bureau/memoire.ts`**
   - `adopter({ descendre?, conseil? })` rend `Adoption = { issue: 'adopte'; chemin; oneDrive; cree } | { issue: 'refuse'; raison; chemin; conseil: string | null; garde: string | null }` (`garde` : mémoire toujours en service).
   - `conseil: true` adopte le dernier conseil, tenu par la coquille : la page ne donne jamais de chemin.
   - Si `coquille.json` ne s'écrit pas, le dossier créé est retiré. Options neuves : `programme`, `copies: () => Promise<string>`, `essayer` (tests).
4. **`bureau/copieSecurite.ts`** : `retenir` essaie l'écriture sans garder le dossier. `ChoixCopies` gagne `issue: 'refuse'`, `raison`, `conseil` ; `choisirDossierCopies({ conseil: true })` retient le conseil sans fenêtre. **`bureau/main.ts`** : `path.dirname(process.execPath)` et `copies.dossier` (appel différé). `preload.ts` : commentaires seulement, aucun canal neuf.
5. **`src/platform/desktopBridge.ts`** et **`phoneCable.ts`** : types ; `SafetyCopyFolderChoice` gagne `refused`, `reason`, `advised` ; `chooseSafetyCopyFolder(title?, advised?)`.
6. **`src/platform/folderRefusal.ts`** (neuf, pur, + test) : textes ci-dessous, communs à la mémoire et aux copies.
7. **`src/platform/memoryFolder.ts`**
   - `memoryBaseFor(pickedName, names): string` (`''`, vrai nom trouvé, ou `Tracker`).
   - `chooseMemoryFolder` rend `{ folder, placed: 'asIs' | 'inside' | 'created' } | null` ; `FolderRefusedError` gagne `advised: string | null` ; `DesktopChoiceStart` gagne `'advised'`.
   - **Navigateur** : `getDirectoryHandle(base, { create: true })` avant de retenir ; `TypeMismatchError` donne `nomPris`. Garder la poignée du **parent** (libellé inchangé, donc `folderId`, brouillons et cache aussi) et ranger `base` à côté, dans la même transaction. Avec `base` : `Tracker` disparu donne `needs-permission`, jamais une mémoire neuve dans le parent. Sans `base` (ancien choix) : comportement actuel exact. `forgetChosenFolder` efface les deux.
   - **Android** : écrire puis effacer `<base>/essai-ecriture.tracker-new` avant `jsonStore.write` ; en échec, retirer `Tracker` s'il vient d'être créé et est vide. À l'ouverture avec `base`, si `tracker.json` manque, lister le parent : `Tracker` absent donne `needs-permission`. Sinon une mémoire vide renaîtrait, et la synchronisation pourrait la lire comme des suppressions.
8. **`sessionLibrary/lifecycle.ts`** : `chooseFolder(start)` rend `{ outcome: 'chosen'; label; placed } | { outcome: 'cancelled' } | { outcome: 'refused'; text; advised } | { outcome: 'failed'; text }`, réemployable par le 367. `store.ts` : champ `advisedFolder`, vidé par `dismissLibraryMessage` et au choix suivant. Le message final se combine avec celui de la recopie des sessions.
9. **Écrans** : `MemoryStatus.tsx` (bouton du conseil dans l'alerte ; ligne et bouton du dossier proposé masqués pendant ce temps, pour un seul « Utiliser ce dossier »), `SafetyCopyFolderSetting.tsx`, `phoneSync.ts` (`pickSafetyFolder`) et `PhoneSyncButton.tsx` (texte et bouton seulement, le 368 y repasse).
10. **Doc** : ETAT §6.1, DECISIONS §8, `docs/INSTALLATION.md` étape 2, INVENTAIRE, `SCRIPTS.md`.

## Textes
- Créé : « Dossier Tracker créé. Vos sessions sont gardées dans {chemin}. » Trouvé : « Dossier Tracker trouvé. Vos sessions sont gardées dans {chemin}. » Téléphone et navigateur : « … dans le dossier « Documents/Tracker ». »
- `systeme` : « Tracker ne peut rien enregistrer dans {chemin} : Windows réserve ce dossier aux programmes. »
- `lectureSeule` : « … : ce disque est en lecture seule. » `plein` : « … : ce disque est plein. » `acces` : « … : Windows en refuse l'accès. »
- `protege` : « … : Windows en refuse l'accès. Sa protection contre les rançongiciels en est peut-être la cause. »
- `nomPris` : « Un fichier porte déjà le nom Tracker dans {dossier}. » `introuvable` : « Le dossier {chemin} n'existe plus, ou son disque est débranché. »
- `programme` : « {chemin} appartient au programme Tracker : vos sessions pourraient y être effacées par une mise à jour. » `copies` : « {chemin} est réservé aux copies de sécurité. »
- Suite : « Dossier conseillé : {conseil}. » + **Utiliser ce dossier** ; ou « Rien n'a changé : vos sessions restent dans {garde}. » (copies : « Les copies restent dans {dossier}. ») ; ou « Choisissez un autre dossier. »
- Aide du téléphone : « Dans le sélecteur : Documents, « Utiliser ce dossier », puis « Autoriser ». Tracker y crée son dossier. »
- Navigateur : garder le conseil de créer un dossier dans Documents. De mémoire, Chrome refuse Documents lui-même : à vérifier.

## Tests
- `essaiEcriture.test.ts` : réussite sans trace, dossier créé puis retiré après refus, contenu existant intact, EROFS, ENOSPC et ENOENT injectés, vrai refus par `icacls /deny` sur un dossier temporaire (droits remis avant l'effacement).
- `memoire.test.ts` : chaque ligne de la table, casse, fichier « Tracker », conseil et son repli, conseil nul avec mémoire en service, `coquille.json` inchangé après refus, relecture d'un ancien dossier sans descente. `copieSecurite.test.ts` et `pont.test.ts` : refus et conseil (un dossier pas encore créé reste non créé).
- `memoryFolder.test.ts` : `memoryBaseFor`. `disk.test` : création, refus typé ; `:173-179` (Documents disparu) attend désormais un refus `introuvable`. `realisations.test` : Android et navigateur, anciens choix inchangés, `Tracker` disparu.
- `perte.test:128` et `courses.test:141` : adapter le retour simulé de `chooseMemoryFolder`.

## Banc
- `memoire-disque.mjs`, cas neufs : dossier sans `Tracker` (créé, chemin dit, relancé à l'identique) ; refus par `icacls`, puis « Utiliser ce dossier » ; `ProgramFiles` redirigé vers un dossier temporaire ; ancienne mémoire hors `Tracker` rouverte sans bouger.
- `exe-synchroniser.mjs`, cas e : dossier des copies refusé, puis conseil. Lancer `exe-tous.mjs memoire synchroniser synchroniser-sansfil`.
- **À trancher par toi** : ces scripts demandent un programme d'essai recompilé, alors que la consigne interdit de construire le programme sans accord. `exe-synchroniser` accepte déjà une coquille non emballée (3e argument) ; donner la même option à `memoire-disque.mjs` et les lancer un à un, `exe-tous` ne passant pas cet argument.

## Risques et essais
- Risque principal : déplacer une mémoire retenue. Relecture obligatoire, ciblée sur la réouverture du navigateur et d'Android.
- Le PC neuf déjà installé garde son dossier actuel : il faudra y choisir à nouveau un dossier. Si l'ancien est lui-même une mémoire, le désigner le reprend tel quel ; choisir ailleurs ne déplace pas les sessions.
- Non prouvable ici : l'accès contrôlé aux dossiers et un vrai disque protégé.
- Essais : sur le PC neuf, choisir Program Files puis le dossier conseillé ; au téléphone, sur un dossier d'essai seulement, désigner un dossier sans `Tracker`.

**Questions pour l'utilisateur : aucune.**

## Tranché par l'orchestrateur (27/12)

- Banc : aucun programme Windows construit ni installé ; `memoire-disque.mjs` reçoit la même option de coquille non emballée que `exe-synchroniser.mjs`.
- Étape 10 (doc) : faite par la passe de doc, pas par ce lot, sauf la ligne d'INVENTAIRE des fichiers neufs, écrite par l'orchestrateur.
- L'ancien refus « Réglages › Autorisations » ne s'affiche plus jamais dans le programme Windows.
