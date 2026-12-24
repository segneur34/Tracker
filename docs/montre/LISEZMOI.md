# Montre Garmin pour Tracker : dossier de travail

Ouvert le 04/12/2026, pour dégrossir le chantier avant d'écrire du code : une application de montre Garmin (Connect IQ, langage Monkey C) pour **tout Tracker**, avec un menu principal Voile, À pied, Vélo, Surf, Entraînement, les activités de chaque famille dessous, et **le lien avec le téléphone**. La voile et le surf reprennent l'application de montre déjà écrite dans Gtracker (lot 534 là-bas).

Ce dossier est le point d'entrée de tout lot « montre ». Il remplace, pour la montre, la fiche `docs/backlog/239-audit-gtracker.md` (élément 254 du reste à faire), sans la contredire.

## Les documents

| Document | Contenu | À lire avant |
|---|---|---|
| [ACQUIS-GTRACKER.md](ACQUIS-GTRACKER.md) | Ce qui existe dans Gtracker : matériel, code fichier par fichier, outil, procédure, chiffres, ce qui marche sur la vraie montre | tout lot |
| [APPLICATION.md](APPLICATION.md) | L'application multi-familles proposée : parcours, table des activités, découpage du code, écrans par famille, fichier FIT | un lot de code montre |
| [LIAISON.md](LIAISON.md) | Le lien montre ↔ téléphone ↔ PC : voies essayées, résultats chiffrés, architecture proposée, ce qu'il faut côté Tracker | un lot de liaison, de lecture FIT, de programme Windows |
| [LIMITES.md](LIMITES.md) | Mémoire par montre, failles et risques classés | toute décision de périmètre |
| [PIEGES.md](PIEGES.md) | Pièges du Monkey C, du simulateur, du MTP, de la méthode : une ligne chacun | tout lot de code montre |
| [montre/LISEZMOI.md](../../montre/LISEZMOI.md) | Le code dans Tracker : fichiers, commandes, vérification au pixel, boutons, chiffres et fichier FIT d'aujourd'hui | tout lot de code montre |

Sources (hors dépôt, lecture seule, ne jamais y écrire depuis Tracker) : `D:\gong tracker\Gtracker\montre\` (`DECISIONS.md`, `ORGANISATION.md`, `LISEZMOI.md`, le code), `D:\gong tracker\Gtracker\docs\backlog\533-montre-garmin.md`, `534-montre-recherches.md`, `534-montre-audit-code.md`, `D:\gong tracker\atelier\essai-liaison-montre\`, l'audit `~/.claude/plans/audit-gtracker-2611/montre.md`. Plafonds de mémoire relus le 04/12 dans `%APPDATA%\Garmin\ConnectIQ\Devices\<modèle>\compiler.json`.

## Ce qu'il faut retenir en dix lignes

1. **La base est solide et prouvée** : enregistrement, écrans, boussole du vent, VMG, bords en direct, outil qui compile, joue les essais et capture le simulateur, copie sur la montre ; une sortie en wing de 1 h 49 sans plantage le 27/11.
2. **La montre de l'utilisateur (Instinct 3 AMOLED 45 mm) a 768 Ko** pour une application ; l'application voile et surf en pèse environ 63 Ko. La taille n'est un problème **que** si on garde l'Instinct 2 (96 Ko) et l'Instinct 3 Solar (128 Ko), que Gtracker visait pour la vente.
3. **Pas de chargement de code à la demande** sur Garmin : tout le programme est en mémoire. Une famille qu'une montre ne peut pas porter s'écarte à la compilation (dossiers de sources par produit), jamais à l'exécution.
4. **La liaison marche dans les deux sens** sur le téléphone de l'utilisateur (essais des 26 et 27/11), par deux voies : la bibliothèque officielle de Garmin (messages) et une requête de la montre vers un petit serveur du téléphone (jusqu'à 64 Ko prouvés, écran éteint, sans Internet). Les deux passent par l'application Garmin Connect, qui a déjà cassé ce genre d'usage par le passé.
5. **La montre ne peut pas relire son propre fichier FIT** : pour envoyer une session par la liaison, elle doit en garder une copie compacte à elle. Le câble (PC) lit le vrai fichier.
6. **Tracker saute les champs propres à notre application dans un FIT** (activité, vent, vagues) : un wing de la montre devient une planche à voile. Premier lot utile, sans aucune liaison : élément 247.
7. **À pied et à vélo** : une activité enregistrée par les profils natifs de Garmin ne remonte par aucune liaison (seulement câble ou export du site). Le lien ne sert que pour les sessions de **notre** application.
8. **Le réglage « Enregistrement intelligent » de la montre** (un point toutes les 1 à 9 s) abîme les pointes de vitesse et les manœuvres ; l'application ne peut pas le changer : régler « chaque seconde » sur la montre.
9. **La diffusion de FC de la montre (vue comme une ceinture) se coupe** quand notre application s'ouvre : les deux usages s'excluent.
10. **Deux décisions écrites de Tracker sont rouvertes** (DECISIONS §8, 06/11) : « piloter l'enregistrement du poignet est abandonné » et « le FIT d'origine n'est pas gardé, faute de lien automatique ».

## Réponses de l'utilisateur (04/12)

1. **Montres** : les petites montres sont abandonnées (« on peut enlever les petites montres ») : ni Instinct 2 ni Instinct 3 Solar. La contrainte de taille disparaît. Visées : l'Instinct 3 AMOLED de l'utilisateur et les montres couleur à 768 Ko (fēnix 7 et 8, Forerunner 965) ; la vívoactive 6 (deux boutons, navigation à refaire) est écartée aussi, par défaut.
2. **À pied et à vélo : les deux.** Notre application sur la montre, et aussi les profils natifs de Garmin : « l'activité course existe déjà, donc il y a juste besoin de récupérer les infos prises par la montre ». Et le double enregistrement (téléphone et montre sur la même sortie) : « avoir des infos sur la montre c'est pratique, la trace, la vitesse, etc. ».
3. Question reformulée plus bas (« Questions encore ouvertes »).
4. **Seule l'application Tracker sur la montre** : « on peut même enlever Gtracker de la montre ». L'application de montre de Gtracker n'est plus suivie ; pas de double entretien. Le code est recopié une fois dans Tracker (élément 254), sous un nouvel identifiant.
5. **Décisions du §8 remplacées** (DECISIONS §8, 04/12), avec une exigence : « ce serait bien que ce soit automatique ». Les sessions de la montre arrivent dans Tracker sans geste, autant que Garmin le permet.

## Le « automatique » : ce qui est possible

- **Session de notre application sur la montre** : automatique par la liaison (LIAISON.md), Tracker ouvert sur le téléphone ou ouvert plus tard ; la montre garde et réessaie.
- **Session d'un profil natif de Garmin (Course, Vélo…)** : **aucune liaison ne peut la lire**, Garmin ne donne son fichier à aucune application de montre, et ses serveurs sont réservés aux partenaires. Deux pistes pour s'en approcher :
  - le programme Windows importe seul les nouveaux fichiers dès que la montre est branchée au PC (à la recharge) : sûr, mais demande de brancher sur le PC ;
  - un **champ de données Tracker** ajouté une fois pour toutes aux profils natifs de la montre : il tourne dans l'activité de Garmin, peut montrer des chiffres de Tracker, écrire ses champs dans le fichier, garder sa propre copie de la trace et l'envoyer au téléphone. À vérifier par un essai avant d'y croire (ce qu'un champ de données a le droit de faire en arrière-plan, sa mémoire : 128 Ko sur l'Instinct 3 AMOLED, LIAISON.md).

## Questions encore ouvertes

1. **La liste des activités sur la montre** : répondu le 04/12, et simplifié par l'utilisateur : « on peut même faire juste voile, à pied, vélo… et ensuite le détail une fois le lien fait ». Avant le lien, la montre ne propose que les **cinq familles** ; une session est rangée sous sa famille, et l'activité précise se choisit ensuite dans Tracker (onglet réglages de l'analyse, comme aujourd'hui). Une fois le lien fait, le téléphone envoie la liste des activités de l'utilisateur et la montre la montre sous chaque famille.
Répondu le 04/12 :

- **Une sortie enregistrée à la fois par le téléphone et par la montre** : une seule session dans Tracker (« oui évidemment »), celle du téléphone, qui reçoit de la montre ce qui lui manque (FC), jamais comptée deux fois ; **et la comparaison des deux enregistrements est voulue** (trace, vitesse), utile surtout sur le PC (« sur PC la mémoire est moins un problème et plus simple de travailler dessus ») : la comparaison se pense d'abord pour l'ordinateur, le téléphone ne montrant au plus qu'un résumé.
- **Le travail non commité de Gtracker** (`montre/`, depuis le 27/11 : l'heure de la montre sur l'écran « Général », dans le simulateur seulement) : il part avec le déménagement et se vérifie dans Tracker.

## Feuille de route proposée (le plus petit pas utile d'abord)

**Décidé le 07/12 : la liaison passe par le PC** (DECISIONS §8). Ordre retenu : étape 1 (faite, lot 247, vérifiée sur les vrais fichiers le 07/12), étape 3 (lot 295), étape 2 (lot 296), synchronisation lancée seule après l'import (lot 297), puis étapes 4, 5 et 7. Les étapes 6, 8 et 9 (champ de données, liaison par Garmin Connect) passent en « Plus tard », seulement si le branchement pèse à l'usage ; le sens téléphone → montre (activités, séances, balises) cherchera alors une autre voie.

Chaque étape est un lot ; aucune ne dépend de la suivante.

1. **Lire entièrement le FIT de la montre dans Tracker** (TypeScript pur, tests synthétiques) : champs développeur (activité, vent, vagues) vers la fiche, sous-sport, message 160 (vitesse sans position) ; correspondance code de la montre → activité ; sport natif de Garmin (course, vélo…) bien rangé. C'est l'élément 247. Utile tout de suite, par le câble ou « Ouvrir avec », pour notre application comme pour les profils natifs.
2. **Une sortie enregistrée par les deux** : le fichier de la montre se rattache à la session du téléphone qui la chevauche, une seule session, FC complétée ; la trace de la montre est gardée à côté pour la comparaison (trace, vitesse, écarts), pensée d'abord pour l'ordinateur ; élargit l'élément 538 de Gtracker. À trancher en le codant : où se range la trace de la montre (un second GPX joint à la fiche, sans entrer dans les totaux).
3. **Programme Windows : import automatique de la montre branchée** (MTP, sans lettre de lecteur) : tout nouveau fichier de `GARMIN\Activity`, notre application comme profils natifs, rangé sans geste. Déjà prouvé à la main par `montre-mtp.ps1`.
4. **Déménager le dossier `montre/` de Gtracker dans Tracker** (élément 254 ; fait le 24/12, à valider) : outil, polices, logos, essais, nouvel identifiant d'application, noms `GTRACKER_*` renommés, les deux familles d'écran de deux couleurs et les produits abandonnés retirés. Aucun changement à l'écran de l'Instinct 3 AMOLED : mêmes captures au pixel.
5. **Réorganiser en familles** (fait le 24/12, à valider) : le menu des cinq familles remplace la liste des activités (décision du 04/12), code rangé `source/commun` et `source/voile` (pas encore de `source/surf` : le surf n'a aucun fichier à lui) ; les écrans de session de la voile et du surf identiques au pixel. La table à deux niveaux (familles, puis activités reçues du téléphone) est prévue dans le code dès ce lot, le second niveau restant vide. Voir APPLICATION.md. Codes des familles : 9 Voile, 20 À pied, 40 Vélo, 60 Surf, 80 Entraînement (`montre/LISEZMOI.md`) ; à ajouter à `src/library/watchActivities.ts` avant toute installation.
6. **Essai du champ de données** (jetable, comme le banc de liaison de Gtracker) : un champ dans le profil Course natif peut-il garder sa trace et l'envoyer au téléphone ? Décide de la voie automatique des profils natifs.
7. **Famille À pied, puis Vélo** dans notre application : écrans, sport et sous-sport Garmin, chiffres repris du direct de Tracker (`recording/liveFields.ts`).
8. **Liaison, sens montre → téléphone** (le « automatique ») : copie compacte à 1 Hz sur la montre, envoi en fin de session, accusé, reprise, dédoublonnage ; essais longs au téléphone.
9. **Liaison, sens téléphone → montre** : liste des activités de l'utilisateur, unités, seuils, zones de FC, puis séances, trajets et balises.
10. **Famille Entraînement** : minuteur d'intervalles sur la montre (séances poussées par le téléphone), tests guidés.
11. **Ensuite** : vent calculé, balises, sauts et pumping (capteurs à 25 Hz).

Modèle conseillé (`docs/MODELES.md`) : étapes 4 et 5 Opus high, découpées en lots d'un point (des agents de Gtracker ont dépassé 200 000 à 600 000 jetons sur une généralisation) ; étapes 1, 2, 3 Opus high ; l'essai du champ de données et la liaison (6, 8, 9) Fable high.
