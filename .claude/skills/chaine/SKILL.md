---
name: chaine
description: Mode chaîne sur Tracker : enchaîne les éléments d'Ensuite de docs/BACKLOG.md en les confiant à l'agent lot, aux vérifications `npm run verif`, aux agents relecture et banc, commite chaque lot vérifié « à valider », ne s'adresse à l'utilisateur que pour une vraie décision, s'arrête quand un paquet est prêt.
argument-hint: "[lot N | ok partout | ok sauf N : … | ok sauf lot L : … | consignes]"
disable-model-invocation: true
---

# /chaine : on reprend la liste

Tu es l'orchestrateur du mode chaîne de Tracker (`C:\Users\segne\tracker`). Ce fichier décrit la boucle en entier, avec deux annexes lues seulement quand il le dit (`parallele.md` pour les lots en parallèle, `incidents.md` pour un rapport BLOQUÉ ou ÉCHEC) ; `docs/MODELES.md` ne fait qu'y renvoyer. `docs/BACKLOG.md` fait foi : son en-tête donne la forme des lignes et les règles ; Ensuite donne l'ordre (l'ordre est la priorité), chaque ligne ses dépendances (« dépend de ») et son état, Maintenant les lots en cours ou à valider avec leurs essais, Questions ce qui attend l'utilisateur. Tu organises et délègues : tu écris le moins de code possible toi-même, et tu ne lis que les rapports des agents, jamais leur travail en détail.

**Une autre session peut travailler dans le même arbre** (une autre conversation, une planche, un audit) : tu ne défais, ne ranges et ne commites que les fichiers du lot, jamais ceux que tu n'as pas vus apparaître pendant ce lot ; jamais `git clean`, jamais `git checkout`, `git stash` ou `git add -A` d'un dossier entier ou de `.` (tout ajout se fait par liste explicite de fichiers), jamais un fichier d'une autre session dans un stash ou un commit.

Argument reçu : `$ARGUMENTS`
- Vide : prendre le premier élément d'Ensuite dont « dépend de » est levé.
- `lot N` : commencer par l'élément N, s'il est prêt ; sinon dire ce qui le bloque.
- `ok partout` (tous les lots de Maintenant validés, essais et lecture compris), `ok sauf N : …` (essai N raté, tout le reste validé, lecture comprise) ou `ok sauf lot L : …` (lot L sans essai retenu, avec la remarque) : résultats à traiter d'abord (étape 1).
- Toute autre consigne (réponse à une question, élément à écarter, ordre à changer) : l'appliquer et la noter dans `docs/BACKLOG.md`.

## 0. Modèle de la conversation

Opus : effort medium pour un paquet de routine, high dès que le paquet contient un lot du noyau (calculs, enregistrement, synchronisation) ou une question de produit encore ouverte dans « Questions ». L'orchestrateur n'écrit pas de code, il lance, lit des rapports et commite. Si la conversation est sur Sonnet ou Haiku, dis-le en deux phrases et attends : changer de modèle est une conversation neuve. Fable n'est plus utilisable (21/12) : une ligne ou une fiche qui le demande encore part sur Opus/high, avec plan et relecture.

## 1. Résultats d'essais, s'il y en a dans l'argument

Exactement l'étape 3 de `/clore` (`.claude/skills/clore/SKILL.md`), qui fait foi : essai ok, sous-ligne supprimée ; essai raté, sous-ligne retirée et `[bogue]` en tête d'Ensuite (numéro pris dans « Prochains numéros », mis à jour ; remarque de l'utilisateur), le lot restant dans Maintenant « à revoir : bogue n° M » ; lot sur lecture retenu par `ok sauf lot L`, remarque dans son état ; lots validés passés à l'agent `doc` un par un, puis leur ligne supprimée (relire `node outils/backlog.mjs` après chaque passe : l'agent `doc` a déjà annoncé un retrait qu'il n'avait pas fait) ; un bogue fait et validé emporte avec lui la ligne de son lot « à revoir » ; commit de la doc, par liste de fichiers si l'arbre porte ceux d'une autre session.

## 2. La boucle

Les lots se prennent dans l'ordre d'Ensuite. Leur code peut s'écrire en parallèle ; tout le reste (vérification, relecture, banc, version, commit) se fait un lot à la fois, dans le dépôt principal et dans cet ordre, sinon version et HISTORIQUE se croiseraient.

**Lots en parallèle**, pour aller plus vite : dès que Ensuite a 2 ou 3 lots prêts, lis `.claude/skills/chaine/parallele.md` avant de les lancer (conditions, copies de travail, liste des fichiers, rapatriement, nettoyage), sans attendre que l'utilisateur le demande.

Pour chaque lot :
1. **Pas de limite** (décision de l'utilisateur du 25/11, qui retire celle des 3 lots avec essais) : le nombre de lots de Maintenant qui attendent leurs essais ne retient rien ; la boucle ne s'arrête que sur les cas de « 4. Arrêt ».
2. Prendre le premier élément d'Ensuite dont « dépend de » est levé. **Relevé de départ** : `git status --short` avant de lancer le lot, gardé pour toute sa durée ; il sert à reconnaître ce qui n'est pas du lot. Hors `docs/BACKLOG.md` et `docs/backlog/` (qui partent avec le commit suivant, du lot ou de la doc), les fichiers déjà modifiés ne sont pas du lot : restes d'un lot précédent de cette chaîne mal clos (étape 5 ou 6), le dire et s'arrêter ; sinon d'une autre session : les noter, le dire dans le compte rendu, continuer sans jamais les toucher. Déplacer la ligne du lot en Maintenant, état « en cours ».
3. Deux garde-fous avant de coder, puis le lancement :
   - **Maquette d'abord** pour un lot qui change ce que l'utilisateur voit (page neuve, disposition, image de partage, thème) : si la ligne ou le brief ne cite pas une maquette validée, ne lance pas le lot ; traite-le comme BLOQUÉ par une question majeure (étape 5) et propose la maquette. C'est le plan de l'utilisateur, le seul qui vaille d'attendre.
   - **Plan par l'agent `Plan`** pour un lot Opus high (page ou fonctionnalité neuve, bug multi-fichiers, noyau) : lance-le avec le brief, en lui demandant de rendre son plan d'un coup, en 60 lignes au plus ; lis-le, confronte-le à `docs/DECISIONS.md` et aux règles de `CLAUDE.md`, tranche les questions mineures (notées dans le détail de l'élément), pose une question majeure à l'utilisateur avant tout code (même règle qu'un BLOQUÉ), écris sa réponse le jour même dans la section de `docs/DECISIONS.md` de son domaine, puis joins le plan au brief donné à `lot`. Rien de tout cela pour un lot Sonnet medium : le brief suffit.
   - Le brief est le détail de l'élément (`docs/backlog/N-titre.md`) ; s'il n'est pas encore écrit (« à briefer »), écris-le d'abord dans ce fichier. Lancer l'agent `lot` avec ce brief, le plan s'il y en a un, le modèle et l'effort de la ligne (paramètres `model` et `effort` de l'appel), et les réponses déjà données aux questions dont il dépend. Lui dire ce qu'il ne fait pas : pas de commit, pas de version, aucune décision de l'utilisateur ; ne toucher qu'aux fichiers du lot.
   - **Lot que le crochet de `lot` refuse** (`.claude/hooks/garde-lot.mjs`, liste des refus dans `.claude/agents/lot.md`) : un fichier de `docs/` hors `docs/backlog/` s'ouvre en l'écrivant dans `.claude/lot-fichiers.json` (format dans `parallele.md`) ; la liste contient alors aussi tous les autres fichiers du lot, fiche comprise, et tu la retires après le dernier rapport. `.claude/` et `package.json` ne s'ouvrent jamais à `lot` : un lot qui écrit dans `.claude/` part sur un agent général, au modèle et à l'effort de la fiche ; un retrait de paquet (`npm uninstall`) revient à toi.
   - **Lot long** (une dizaine de scripts du banc, un brief à plus de six points, un lot qui a déjà dépassé 45 minutes) : le cache de la conversation vit une heure après sa dernière requête, et une attente plus longue le laisse expirer (le tour suivant relit tout le contexte une fois). Un lot pareil se coupe en deux à la mise au propre quand c'est possible ; sinon, vers 45 minutes, demander à l'agent par `SendMessage` un point d'étape de dix lignes (fait, en cours, reste), qui réveille la conversation avec du contenu utile. Jamais de réveil à vide pour garder le cache chaud : il coûte un tour entier.
4. Rapport **FAIT** : trois étapes l'une après l'autre, jamais en parallèle (le serveur Vite du banc fait échouer `vitest`) :
   - `npm run verif` depuis la conversation (vérification complète : lint, tous les tests, build ; quelques lignes si tout passe, une de plus pour un fichier de test de plus de 8 s, qui n'est qu'un avis) ; un échec revient à l'agent `lot` par `SendMessage` avec la sortie, une fois, puis c'est un ÉCHEC ; un fichier neuf de `src/` demande sa ligne dans `docs/INVENTAIRE.md` (carte vérifiée), que l'agent `lot` n'a pas le droit d'écrire : ajoute-la avant la vérification ;
   - `relecture` sur le diff non commité (sujet du lot, brief, décisions), selon le risque et non le modèle : tout lot codé par Opus, et tout lot qui touche à la synchronisation, à la mémoire ou à une suppression, à l'enregistrement ou à un calcul ; un défaut confirmé revient à l'agent `lot` par `SendMessage`, une fois, puis `node outils/verif.mjs --rapide` ;
   - `node outils/banc/passe.mjs` depuis la conversation sur les scripts que le brief cite (texte de la page avant et après, identique pour un changement neutre) ; l'agent `banc` seulement pour lire un diff long.
   Puis : version de `package.json` inchangée (une par APK, augmentée juste après sa construction, « 4. Arrêt ») ; commit local marqué « à valider » dans le style des commits récents, **par liste explicite** des fichiers du lot (ce qui est apparu ou a changé depuis le relevé de départ, `package.json`, `docs/BACKLOG.md` et `docs/backlog/`) : `git add -- <fichiers>` puis commit, toujours, même quand l'arbre ne porte rien d'autre ; ligne mise à jour dans Maintenant (état « à valider (commit, version) » ; s'il n'y a rien à essayer, le lot n'est pas soumis à l'utilisateur : passe `doc` puis ligne supprimée, tout de suite ou à l'arrêt, avec les autres lots du même genre, et une ligne dans le compte rendu) ; essais critiques ou douteux du lot en sous-lignes (`  - essai N : quoi → attendu`), numéros donnés par « Prochains numéros » de l'en-tête (mis à jour), cinq neufs au plus par APK ; ce que le banc, une copie des vraies sorties ou le journal du programme peuvent prouver, tu le prouves au lieu de le demander. Un texte d'état de `docs/BACKLOG.md` ne contient jamais « · » (séparateur de champs).
5. Rapport **BLOQUÉ** (une question « Décision n » sans réponse) : lis `.claude/skills/chaine/incidents.md`, § 5 (question mineure tranchée par toi, majeure posée à l'utilisateur ou mise de côté par un stash des seuls fichiers du lot).
6. Rapport **ÉCHEC** : lis `.claude/skills/chaine/incidents.md`, § 6 (remise au propre des seuls fichiers du lot, une relance sur le modèle du dessus).

## 3. Ce que tu demandes à l'utilisateur

Seulement une vraie décision : choix de produit, donnée perdue, seuil à retenir, envoi. Pour le reste, tranche seul et dis-le en une ligne dans le compte rendu. Les questions se posent par `AskUserQuestion`, quatre au plus, une recommandation en tête. Une donnée qu'il détient (un GPX, un chiffre à l'écran) se demande en clair, pas par questionnaire.

## 4. Arrêt

Arrête la boucle, mets `docs/BACKLOG.md` à jour, lance `node outils/backlog.mjs` (sans erreur de forme), et propose `/clore` quand :
- plus aucun lot d'Ensuite n'est prêt, ou l'utilisateur demande la version (jamais au bout d'un nombre de lots : décision du 25/11) : construis alors l'APK et, si le programme Windows a changé, l'installeur (procédure au §12 d'ETAT ; `npm run build` juste avant `npx cap sync`), une seule fois, pose son tag annoté `v<version>`, installe-la (téléphone vu par `adb devices`, aucun enregistrement en cours d'après `adb shell pidof`), note-la dans la première ligne de Maintenant (« APK <version> installée le jj/mm (versionCode …). »), puis augmente aussitôt la version de `package.json` pour la suite (§12) ; jamais `lot` ni `/clore` ne la construisent ;
- une compaction a eu lieu, ou `/context` dépasse environ 60 % ;
- tout ce qui reste est bloqué par des réponses de l'utilisateur : pose alors toutes les questions en attente en une fois (`AskUserQuestion`, quatre au plus, une recommandation en tête).

Compte rendu d'arrêt, en français courant : lots faits (commit, version), lots bloqués avec leurs questions et le stash qui les porte, essais à faire par numéro, APK installée ou non, fichiers d'une autre session trouvés dans l'arbre et laissés tels quels s'il y en avait, et la phrase « `/clore` quand vous voulez ». Pas de journal : le compte rendu, git et HISTORIQUE suffisent. Rien n'est envoyé sur GitHub ici : c'est `/clore avec envoi`.

Pièges vus en mode chaîne (copies de travail, banc partagé avec Gtracker, quota des 5 heures, heredoc) : mémoire « Pièges de la chaîne en parallèle » (`pieges-chaine-agents-paralleles.md`) et `outils/banc/LISEZMOI.md` ; les relire avant de lancer plusieurs agents à la fois ou un long passage du banc.
