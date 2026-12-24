# 336 · Préparation : consignes justes et tests qui manquent

But : que Claude travaille sur des consignes à jour et moins longues, et que les calculs que les lots 337 à 340 vont changer soient protégés par des essais avant qu'on y touche. Rien ne change dans l'application.

Issu de la relecture du 24/12 (`~/.claude/plans/relecture-2412/`, rapports T3, T1, X7). Deux parties indépendantes ; la partie B est finie avant le lot 337.

## Partie A : consignes et documents (agent général, Opus/medium)

L'agent `lot` n'a pas le droit d'écrire ici. Aucun fichier de `src/`.

| Constat | Où | À faire |
|---|---|---|
| T3-1 | `.claude/agents/lot.md`, dernière ligne du modèle de rapport ; `docs/DEVELOPPER.md` | retirer « Version : à augmenter » ; la version monte juste après la construction d'une APK, une par APK |
| T3-2 | `.claude/agents/lot.md`, introduction et « Avant de coder » points 2 et 3 | le brief est `docs/backlog/N-titre.md` ; retirer les renvois à la revue du 27/10 |
| T3-3 | `.claude/skills/chaine/SKILL.md` § 2 étape 4 ; vérifier `/clore` § 2 et `parallele.md` | ordre : `verif.mjs --rapide` (par `lot`), relecture, correction, `npm run verif` complet une fois, banc, commit ; un échec du complet corrigé se repasse en complet |
| T3-4 | `docs/ETAT_DU_PROJET.md` §2, §9, §11 | retirer les limites levées : distance à pied « cause non isolée » (point 424), Q90, appréciations en emoji, types de voie n° 42 ; renvois morts vers BACKLOG (n° 26, 41, 42, 44, 97, 107, 191, essais 2 et 4) ; « n'écrit que 4 lignes » ; ce que fait vraiment `verif.yml` |
| T3-5 | `docs/DECISIONS.md` §5, §8, §9 ; `CLAUDE.md`, `docs/MISE_EN_PAGE.md` | page Entraînement à deux tuiles ; Profil à `/` ; comparaison montre et téléphone codée ; la famille s'appelle « Entraînement », pas « Fractionné » (l'activité « Fractionné à pied » garde son nom) |
| T3-6 | `docs/MODELES.md` « Réglages » | effort « medium » par défaut, accepté le 24/12 ; `~/.claude/settings.json` le porte déjà pour Opus 5.6 et ne se modifie pas |
| T3-7 | `.claude/agents/relecture.md` | 30 tours, et « à dix tours de la fin, rends ton rapport » |
| T3-8 | `.claude/agents/banc.md`, `docs/MODELES.md` « Autres leviers », `outils/LISEZMOI.md`, ETAT §12 « Développement » | tailles fausses, journal de choses faites, raccourci du Bureau (il ouvre le programme installé ; `bureau/sortie` est celui du banc) |

Coupes de texte (T3-C, acceptées) :
- C2 : ETAT §12 « Avancement », retirer les puces faites, garder les restes ; contrôler que le détail est bien dans HISTORIQUE avant de retirer.
- C3 : `docs/BACKLOG.md`, première ligne de Maintenant : la dernière APK seulement ; `/chaine` § 4 : « en remplaçant la précédente ».
- C4 : `CLAUDE.md`, doublons stricts. D'abord ajouter à `MISE_EN_PAGE.md` (« Colonne des onglets ») les deux phrases absentes (« l'ouvrir ferme « général », la refermer le rouvre » ; « refermée, ses panneaux sont rendus tels quels à sa réouverture ») et à l'en-tête de BACKLOG « Pas de note de priorité ».
- C5 : `CLAUDE.md` vers `DECISIONS.md` : « Navigation » et « Activités » au §11, « Couleur de trace » au §2, chacune mot pour mot, avec un renvoi d'une ligne et la table à jour. Accord de l'utilisateur du 24/12 : rien ne disparaît.
- C1 et C6 (mémoire automatique, hors dépôt) : par l'orchestrateur.

Contrôle : chaque phrase retirée de `CLAUDE.md` est retrouvée ailleurs, preuve en tableau dans le rapport ; `node outils/docs-cites.mjs` ; `node outils/backlog.mjs` ; le test du crochet de `lot` passe.

À ne pas faire : couper une décision qui n'est écrite nulle part ailleurs ; toucher à HISTORIQUE ; écrire un contrôle automatique des renvois morts (il prendrait « n° 42 retiré » pour un défaut).

## Partie B : tests qui manquent (agent `lot`, Sonnet/high)

Aucun fichier de calcul ne change. Si un essai échoue sur le code actuel, ne pas corriger : le rapporter. Les essais marqués « prêt » sont déjà écrits dans `~/.claude/plans/relecture-2412/outils/` (`T1/preuves.test.ts`, `T1/preuves2.test.ts`, `X7/x7-essais.test.ts`) : les reprendre dans le fichier de test voisin du code, pas dans un fichier à part.

| Mutation | Où | Cas et attendu |
|---|---|---|
| S6, prêt | `src/library/syncPlan.ts` | fiche d'un format plus récent d'un côté, session changée des deux côtés : la saisie de l'autre appareil n'est pas recouverte |
| S22, prêt | `src/library/recordMerge.ts` | saisie facultative effacée : elle ne revient pas à la fusion |
| S24 | `src/library/recordMerge.ts` | la date de saisie ne recule jamais à la fusion |
| S12, S13 | `src/library/syncPlan.ts` | mesures des capteurs changées seules : la base est rafraîchie ; GPX vide d'une session suivie : pas le chemin normal |
| E2, prêt | `src/core/elevation.ts` | `accumulateElevation([100, 90, 91, 90, 91, 90], 3)` rend 0 m de montée et 10 de descente |
| E6, prêt | `src/core/sessionStats.ts` | 10 % de points avec altitude : `hasElevation: false` |
| P3, P6, prêts | `src/core/positionSpeed.ts` | marche à 2,5 km/h jamais mise à zéro ; la corde ne traverse pas un trou |
| P5b, prêt | `src/core/positionSpeed.ts` | pic isolé de **6 m** (pas 40 : la garde des sauts le cache) écarté de la corde |
| F3, prêt | `src/core/speedFilter.ts` | vitesse au-dessus du maximum sans retour à la normale : jamais acceptée |
| D7, prêt | `src/core/kinematics.ts` | départ 1,5 fois plus vif que la suite : pas un faux départ |
| FT1, FT2, prêts | `src/running/fitnessTestResults.ts` | FC max jamais prise avant le début du test ; récupération à 60 s absente si l'enregistrement s'arrête 46 s après la rampe |
| H12, H13, prêts | `src/core/heartRate.ts` | arrêt de 15 min au milieu : dérive de 6,25 %, calculée à la main |
| X4, prêt | `src/library/summary.ts` | moins de `minCoverageS` de mesures : pas de FC moyenne |
| J1, J2 | `src/core/jumps.ts` | descente sans poussée, puis poussée sans chute libre (`imuSynthetic.fixture`) : zéro saut |

**Ne pas écrire S10, H2 ni H16** : réfutés par X7, ils figeraient une branche jamais atteinte.

T1-6 va au lot 340, T1-8 au lot 342, T1-9 au fil des fichiers (337, 338, 339, 342).

Preuve que les essais servent : l'orchestrateur rejoue chaque mutation (`outils/T1/mutate.mjs`, dans la copie `mutation/` de la copie figée) avec les nouveaux essais ; chacun doit échouer sous la sienne.

## Vérifications

`npm run verif` complet. Pas de banc (aucun code de l'application), pas d'essai au téléphone, clos par Claude.
