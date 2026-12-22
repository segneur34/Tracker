# 316 · L'enregistreur en morceaux (relecture de décembre, L9), le dernier lot de la relecture

Gros, Opus/high, plan par l'agent `Plan`, relecture obligatoire (enregistrement). À coder dans la 1.1.12 : la 1.1.11 est construite et étiquetée sans lui, ce qui sépare ce lot de tout ce qui l'a précédé. Rien ne doit changer à l'écran ni dans les fichiers.

## Sources

- Synthèse : `docs/backlog/307-relecture-decembre.md`, « L9 » et tableau du § 3.
- Rapports détaillés, hors dépôt, dans `C:\Users\segne\.claude\plans\relecture-1512\` : `angle-A.md` (A-1, A-7, A-8, A-10) et `angle-E.md` (E-1 : les huit parties et l'objet de session ; E-5 ; « Ce qui est sain » ; « Lots proposés »). Leurs numéros de ligne valent pour le commit `929d836` : tout revérifier dans le code du jour, le lot 313 a déjà sorti les alertes.
- `docs/DECISIONS.md` § 6, `docs/ETAT_DU_PROJET.md` § 12 (« Enregistrement »).

## État relevé le 22/12

`src/hooks/useRecorder.ts` : 2 487 lignes, 45 `let` au niveau du module. Tests : `useRecorder.test.ts` (1 901 lignes) et `useRecorder.resume.test.ts` (2 113). Pas encore de dossier `src/hooks/recorder/`. Le contrôle de la couture (`LAND_FILES`, `SEAM`) est toujours dans `src/architecture.test.ts` (lignes 174 à 234).

## Étapes, un commit chacune

1. **Test d'architecture** (A-7, A-8, Q85) : retirer `LAND_FILES` et `SEAM` (règle 13 levée) et les commentaires sur la version vendue, garder le sens des dépendances entre dossiers ; ajouter les paquets permis par dossier, l'absence de cycle de valeur entre fichiers, la règle 12 complétée, et « un fichier sans React de `hooks/` n'importe pas un hook ». Chaque contrôle neuf se prouve par une panne volontaire.
2. **Découpage** (A-1, E-1) : un objet de session remplace les `let` du module ; les trois listes de remise à zéro, déjà divergentes, deviennent une seule création d'objet ; huit parties dans `src/hooks/recorder/`, la reprise en premier, sur le patron de `hooks/sessionLibrary/` (lot 113, avec son test des couches `couches.test.ts`). `useRecorder.ts` garde son interface : aucun appelant ne change. Les différences entre les trois remises à zéro sont des défauts possibles : les lister, dire pour chacune si l'unification change un comportement, et le prouver par un test.
3. **Une seule veille du GPS sur le téléphone** (E-5, D-11) : le service Android veille et prévient la page ; la veille en TypeScript ne sert plus qu'au navigateur.

À la passe doc : règle 13 retirée de `CLAUDE.md`, glossaire d'une page (famille, traitement, calcul, activité, support ; A-10), § 3 d'ETAT qui renvoie au test au lieu de recopier sa table, carte d'INVENTAIRE.

## Garde-fous

- Les tests existants ne changent pas aux étapes 2 et 3, imports exceptés : un test à réécrire est un signe de changement de comportement, à dire dans le rapport.
- Le journal de l'enregistrement, la reprise après une fermeture et les fichiers écrits restent identiques octet pour octet sur les mêmes positions.
- Plus de « lot N » dans le code neuf, sans passe sur l'existant.
- Hors lot : 317 et 318 (Plus tard), et l'écriture différée commune (D-6), qui attend le 272.

## Vérification

`npm run verif`, tests Android (`./gradlew testDebugUnitTest`) à l'étape 3, relecture par l'agent, banc avant et après par `passe.mjs --avant` : `direct-long`, `gps-perdu` (deux échecs anciens connus), `notification`, `muscu`, `fc-nuit`, `trace-suivie`, `carte-direct` ; textes identiques.

Essai au téléphone, un seul, avec la 1.1.12 : une sortie de 20 min, fermer Tracker en route puis le rouvrir ; couper la localisation une minute écran allumé, puis écran éteint → la session est entière et « GPS perdu » sonne les deux fois.

**La 1.1.12 ne s'installe pas sur le téléphone avant que la 1.1.11 ait fait au moins une vraie sortie enregistrée sans défaut.**

## Reprise (22/12, 16 h)

Étape 1 faite (commit « Lot 316, étape 1 »). Étape 3 abandonnée, remplacée par les scénarios communs `src/recording/gpsWatch.vecteurs.json` ; confirmé par l'utilisateur le 22/12, l'alarme du 20/12 était juste (trous de 76 et 93 s). Étape 2 faite le soir même (commit « Lot 316, étape 2 ») : lot clos, HISTORIQUE point 416 ; la consigne ci-dessous est exécutée.

## Consigne du prochain agent (à coller dans une conversation neuve, Opus, effort high)

> Termine la relecture de décembre de Tracker (C:\Users\segne\tracker). Lance `node outils/backlog.mjs`, puis lis docs/backlog/316-enregistreur-en-morceaux.md et docs/backlog/316-plan.md.
>
> 1. Lot 324 d'abord : une ligne dans `src/components/SessionRow.tsx` (la vitesse moyenne prend `movingDistanceM`, à défaut `distanceM`), son test, vérification, commit, clos sans essai.
> 2. Lot 316, étape 2 : l'agent `lot` (opus, high) suit le plan, tests de preuve d'abord ; puis `npm run verif`, l'agent `relecture`, le banc `node outils/banc/passe.mjs direct-long gps-perdu notification muscu fc-nuit trace-suivie carte-direct --avant HEAD` en arrière-plan (ne pas toucher à `src/` pendant ce temps), un commit. Rien ne doit changer à l'écran ni dans les fichiers écrits.
> 3. Passe doc par l'agent `doc` : glossaire d'une page (famille, traitement, calcul, activité, support), carte d'INVENTAIRE, HISTORIQUE ; tableau de docs/backlog/307-relecture-decembre.md.
> 4. Propose-moi de clore le 307 et de retirer la copie figée C:\Users\segne\tracker-relecture-1512 et les copies de travail lot-311, lot-320, lot-321 et maquettes-279, après avoir dit ce qu'elles contiennent d'unique.
>
> Version 1.1.12 déjà posée, ne la change pas. Pas d'APK ni d'envoi sur GitHub sans mon accord. Pas d'essai au téléphone hors de docs/ESSAIS_REFERENCE.md. Compte rendu court, en français simple.
