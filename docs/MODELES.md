# Quel modèle pour quelle tâche

Trois modèles servent ici, du plus lourd au plus léger : Opus 5.6, Sonnet 5.6, Haiku 5.5. **Fable n'est plus utilisable depuis le 21/12** (hors du forfait, un agent lancé dessus échoue sans rien écrire) : Opus le remplace partout, et on ne le retente que si l'utilisateur le dit. Sur l'abonnement, le quota se consomme au poids du modèle : Opus pèse environ 2 × Sonnet et 40 × Haiku par token. Le choix se fait **par conversation** : changer de modèle en cours de lot vide le cache et perd le raisonnement en cours. Ce fichier dit quel modèle et quel effort pour quelle tâche, et quels sous-agents s'en chargent.

Vérifié le 27/10/2026 sur `code.claude.com/docs` (model-config, sub-agents, costs), Claude Code 2.1.310 ; Fable retiré le 22/12.

## Tableau

| Tâche | Modèle | Effort | Où |
|---|---|---|---|
| Lint, typecheck, tests, build : lancer et lire les échecs | aucun agent | - | conversation : `npm run verif` (complet), `node outils/verif.mjs --rapide` |
| Recherche dans le code (où est X, qui appelle Y) | Haiku | medium | sous-agent `Explore` |
| Relire un `adb logcat`, un dump du banc, un journal | Haiku | low | sous-agent (`Explore` ou agent ponctuel) |
| Banc : lancer un passage, relever le texte avant/après, les erreurs de console | Sonnet | low | conversation : `node outils/banc/passe.mjs` ; sous-agent `banc` pour lire un long diff |
| Passe de doc après un lot validé (ETAT, HISTORIQUE, INVENTAIRE) | Sonnet | medium | sous-agent `doc` ou conversation Sonnet |
| Lot « medium » : retouches, libellés, réglages, CSS, petit bug localisé, APK, mémoire, commit | Sonnet | medium | conversation `claude --model sonnet` |
| Lot « medium » où la vérification compte (bug avec repro, banc à compléter) | Sonnet | high | conversation Sonnet |
| Relire le diff d'un lot avant son commit : tout lot codé par Opus, et tout lot qui touche à la synchronisation, à la mémoire ou à une suppression, à l'enregistrement ou à un calcul, quel que soit son modèle ; défauts confirmés seulement, 20 lignes | Sonnet | high | sous-agent `relecture` |
| Classer des demandes en lots, écrire les briefs | Opus | medium | conversation Opus |
| Plan d'un lot Opus high (fichiers touchés, pièces à réutiliser, étapes, questions), avant que `lot` ne code ; rien pour un lot Sonnet medium, le brief suffit | Opus | high | sous-agent `Plan`, lancé par `/chaine` ; hors chaîne, `claude --model opusplan` (plan sur Opus, exécution sur Sonnet) |
| Lot « high » : page ou fonctionnalité neuve sur plusieurs fichiers, bug multi-fichiers, relecture (`/code-review`) | Opus | high | conversation `claude --model opus` |
| Algorithmique du noyau (vent, manœuvres, cadence, sauts, pumping, résumé), bug sans cause connue (ex. pauses `trkseg` comptées dans la distance), refonte transverse (famille/traitement), audit général, décision d'architecture | Opus | high avec plan et relecture, xhigh si la première passe ne tranche pas | conversation `claude --model opus` |
| Orchestrer un paquet du mode chaîne : lancer `lot`, `npm run verif`, `relecture`, le banc, construire l'APK, commiter, tenir `docs/BACKLOG.md`, trancher les questions mineures | Opus | medium, high si le paquet a un lot du noyau ou une question ouverte | conversation `/chaine` |

Effort (`/effort`) : `low` pour un échange court qu'on relit à chaque pas (renommage), `medium` pour un travail cadré (défaut d'Opus et de Sonnet), `high` quand la vérification compte (bug), `xhigh` pour un raisonnement plus profond, `max` pour un problème dur, en session seulement. Une session d'Opus ou de Sonnet démarre à `medium`.

## En pratique

- **Au brief** : remplir la colonne « Modèle | Réflexion » du LISEZMOI du lot avec les valeurs du tableau.
- **À la reprise** : ouvrir la conversation avec `claude --model <alias>` (`sonnet`, `opus`, `opusplan`), puis `/effort <niveau>` si le brief en demande un autre que le défaut. `/model` en session : `s` change pour la session, `Entrée` écrit le défaut dans les réglages.
- **Un lot, un modèle** : un lot commence et finit sur le même modèle. Si Sonnet cale (« il ne savait pas assez »), relancer le lot sur Opus dans une conversation neuve avec le brief ; ne pas changer de modèle en route.
- **Effort avant modèle** : quand le problème est « il n'a pas assez essayé », remonter l'effort d'un cran avant de changer de modèle.
- **`/clear` entre deux lots** ; `/context` quand une session devient lourde ; `/usage` pour lire la part de chaque sous-agent et les recommandations (touche `w` pour la semaine).
- **Mauvais modèle, à dire tout de suite** : quand la demande arrive sur un modèle nettement inadapté d'après le tableau (une retouche de libellé sur Opus high, un bug du noyau ou une page neuve sur Sonnet), Claude le signale dans son premier message, avant tout travail : le modèle recommandé et pourquoi, en deux phrases, puis il attend la réponse. Il faut un gros décalage, dans un sens comme dans l'autre (trop lourd : quota gaspillé ; trop léger : risque de caler), pas un simple cran d'écart. Changer de modèle, c'est une conversation neuve (`/clear`, puis `claude --model <alias>` ou `/model` et `s`, et recoller la demande) : d'où l'intérêt de le dire avant d'avoir commencé, jamais en cours de lot.

## Sous-agents (`.claude/agents/`)

Tous repartent à froid, donc ils valent pour une étape autonome à sortie volumineuse, pas pour une retouche de deux lignes. Ils rechargent `CLAUDE.md`, sauf `banc` et `Explore` qui s'en passent (`omitClaudeMd`) ; aucun ne voit la conversation ni la mémoire automatique (d'où les pièges du banc dans `outils/banc/LISEZMOI.md`, pas dans une mémoire) ; aucun ne peut appeler un autre agent (`Agent` absent de leurs outils) : seule la conversation qui tient `/chaine` ou `/clore` les enchaîne. Leur modèle et leur effort sont fixés dans leur en-tête et priment sur celui de la session ; les gros fichiers (INVENTAIRE, ETAT, HISTORIQUE, LISEZMOI du banc) se lisent par Grep puis `offset`, jamais en entier.

- `Explore` (Haiku, medium) : surcharge de l'agent intégré ; recherche en lecture seule, rend des `chemin:ligne`.
- `Plan` (Opus, high) : surcharge de l'agent intégré ; plan d'exécution d'un lot, lecture seule.
- `banc` (Sonnet, low, 40 tours) : lance `outils/banc/passe.mjs` et lit son diff du texte avant/après quand la sortie est longue ; compteurs, erreurs de console.
- `relecture` (Sonnet, high) : relit le diff non commité d'un lot avant son commit, selon le risque (tableau) ; défauts confirmés seulement (scénario, appelant cassé, règle enfreinte), 20 lignes au plus ; ne corrige rien.
- `doc` (Sonnet, medium) : la passe de documentation d'un lot validé ; ne touche pas au code, ne committe pas.
- `lot` (Opus, high par défaut ; modèle et effort redonnés à chaque appel d'après la colonne « Modèle | Réflexion » du brief) : exécute un lot d'après son brief, lance `node outils/verif.mjs --rapide`, rend un rapport FAIT / BLOQUÉ / ÉCHEC ; ne committe pas, ne pose pas la version, ne tranche aucune décision de l'utilisateur. Son crochet (`.claude/hooks/garde-lot.mjs`, fonction pure `juger` testée par `garde-lot.test.mjs`) refuse les commandes git qui défont, déplacent ou rapatrient un travail ou créent un commit (`merge --ff-only` et la lecture exceptés), `rm` récursif hors du dossier temporaire, l'édition d'un fichier par un script dans Bash, l'écriture hors du dépôt (sauf dossier temporaire et `~/.claude/plans/`), dans `docs/` hors de `docs/backlog/`, dans `.claude/` et `package.json`, et hors de `.claude/lot-fichiers.json` quand l'orchestrateur l'a posé ; une copie `.claude/worktrees/<nom>/` s'écrit comme le dépôt. Non couvert : un script lancé depuis un fichier, `cp` ou `mv` hors de `.claude/`, `$(…)`, `eval`, `xargs`, `$var`. Un lot qui doit écrire dans `.claude/` part sur un agent général.

Tout autre sous-agent sans modèle dans son en-tête (fork, agent général) tourne sur Sonnet (`CLAUDE_CODE_SUBAGENT_MODEL` dans `~/.claude/settings.json`), jamais sur le modèle de la session. Le modèle de l'en-tête ou de l'appel prime sur ce réglage (vérifié le 22/12 dans les traces : les lots « Opus » ont bien tourné sur Opus). Pour appeler un agent : « avec l'agent banc, lis ce diff », ou `@banc`. Vérifications et banc se lancent depuis la conversation, sans agent : `npm run verif` (lint, tous les tests, build), `node outils/verif.mjs --rapide` (typecheck, lint, tests touchés), `node outils/banc/passe.mjs` (banc).

## Commandes (`.claude/skills/`)

Invocation manuelle seulement, tapées au début ou à la fin d'une session.

- `/reprise [ce qu'on veut faire]` : début de session ; relit mémoire, `docs/BACKLOG.md` et son tableau de bord (`node outils/backlog.mjs`), git, dit où on en est, vérifie le modèle.
- `/chaine [lot N | ok partout | ok sauf N : … | consignes]` : mode chaîne ; enchaîne les éléments d'Ensuite de `docs/BACKLOG.md` jusqu'à un paquet à valider.
- `/todo [notes en vrac | réponse N : … | Q n : …]` : met au propre les notes en vrac dans `docs/BACKLOG.md`, rangées par trois questions posées en clair ; sans argument, la revue de la semaine (tableau de bord, puis une seule salve de questions).
- `/clore [ok partout | ok sauf N : … | ok sauf lot L : … ] [avec envoi]` : fin de session ; commit, résultats d'essais et passe doc, `docs/BACKLOG.md`, point de reprise, envoi GitHub seulement avec « avec envoi », compte rendu et prompt de reprise.

## Mode chaîne

Une conversation Opus (medium ; high si le paquet a un lot du noyau ou une question ouverte) enchaîne les éléments d'Ensuite de `docs/BACKLOG.md`, qui fait foi d'une conversation à l'autre (ordre, dépendances, états, essais, questions), et les confie aux sous-agents `Plan` (lots Opus high seulement), `lot`, `relecture` (selon le risque), et lance elle-même `npm run verif` et le banc ; un lot qui change l'écran attend une maquette validée. La boucle entière (FAIT, BLOQUÉ, ÉCHEC, arrêt, APK) est dans la commande `/chaine` (`.claude/skills/chaine/SKILL.md`), seule description qui fait foi. Démarrage : `claude --model opus`, `/reprise`, puis `/chaine` ; clôture par `/clore`. Un lot vérifié est commité « à valider » ; un lot sans rien à essayer est clos par Claude, les autres par l'utilisateur, sans limite de lots en attente (25/11) ; une seule APK par arrêt de la chaîne, avec cinq essais neufs au plus ; un lot refusé se corrige par un nouveau commit, jamais par une réécriture de l'historique ; rien n'est envoyé sur GitHub sans l'accord de l'utilisateur.

L'orchestrateur ne lit que des rapports bornés (40 lignes pour `lot`, 20 pour `relecture`), ses tours sont courts et cachés ; sa part d'un paquet reste de l'ordre de 10 à 15 %. Il tranche les questions mineures et ne pose que les majeures.

## Réglages (`~/.claude/settings.json`, hors dépôt)

- `model` : `opus` par défaut ; Sonnet se demande à l'ouverture (`claude --model sonnet`) pour un lot « medium ».
- `env.CLAUDE_CODE_SUBAGENT_MODEL` : `sonnet`.
- `modelSettings` : `medium` sur Opus et Sonnet.

## Autres leviers, à décider

Repérés le 24/10, pas appliqués : tests et banc en sortie résumée dans la conversation principale (fait le 29/10 : `npm run verif` et `passe.mjs`, sortie courte depuis la conversation) ; fait le 27/10 : `MEMORY.md` à 1 Ko, point de reprise sans état (`docs/BACKLOG.md` fait foi depuis le 28/10), `omitClaudeMd` sur `banc`, `Explore`, lectures partielles des gros fichiers dans les agents ; `CLAUDE.md` est sous les 200 lignes recommandées. Fait le 28/10 : hook `PreToolUse` propre à l'agent `lot` (`.claude/hooks/garde-lot.mjs`, branché dans son frontmatter) qui refuse `git commit`, `git push` et `package.json`. Le refus n'a pas été constaté dans la session où le hook est né : à éprouver dans une session neuve. Étendu au lot 244 (01/12, repris du lot 354 de Gtracker) : voir l'agent `lot` plus haut. Fait le 28/10 aussi : `/fewer-permission-prompts`, liste blanche du projet dans `.claude/settings.json` (typecheck et lint en forme exacte, lecture des docs Claude) ; les tests passent par `cmd //c`, qu'aucune règle sûre ne couvre.

## Ajuster le tableau

Après trois ou quatre lots, noter ici les tâches qui ont dû remonter d'un modèle (Sonnet → Opus, Opus high → xhigh) et celles qui ont tenu un cran plus bas que prévu, et corriger le tableau.

## Phrase à coller dans une demande

En tête ou en fin de message, pour déclencher la vérification du modèle :

> Avant de commencer : d'après docs/MODELES.md, dis-moi si le modèle de cette session (et son effort) convient à cette demande. S'il y a un gros décalage dans un sens ou dans l'autre, propose le modèle et l'effort adaptés en deux phrases et attends ma réponse ; sinon, dis « modèle ok » et enchaîne.

Version courte : « Modèle ok pour ça ? (docs/MODELES.md) Sinon propose avant de commencer. »
