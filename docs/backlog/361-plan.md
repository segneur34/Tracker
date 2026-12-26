# Lot 361 : diagnostic et plan

**Exécuté** (hors dépôt, `C:\Users\segne\AppData\Local\Temp\claude\s\675043827539\scratchpad\e361\`) : `gestes.essai.ts` simule deux appareils avec le vrai code (13 gestes, bandeau relevé sur l'autre appareil). `reel.ts` compare, en lecture seule, les deux vrais fichiers de `D:\memoire Tracker\Tracker exe\reglages`. J'ai aussi lu le journal du programme et son stockage local. **Seulement lu** : le reste, dont l'interface React ; les gestes partent des fonctions que l'écran appelle.

## 1. Les quatre gestes
| Geste | Écriture | Fichier de réglages réécrit | Bandeau |
|---|---|---|---|
| Vent saisi | brouillon, `src/hooks/useSessionDraft.ts:100` → `editsPatch` (`src/library/sessionEdits.ts:173`) → fiche | non | **non** |
| Couleur de trace | idem (`analysis.speedRange`) | non | **non** |
| Note | idem (`notes`) | non | **non** |
| Équipement déjà dans la liste, ou « Pour cette session » | idem (`notes.gear`) | non | **non** |
| Équipement « Ajouter à la liste » | `src/components/SessionNotesPanel.tsx:61` → `addGearItem` (`src/settings/storedSettings.ts:71`) | oui | **OUI** |

Le bandeau compare des réglages, jamais des sessions (`settingsToOffer`, `src/library/settingsFile.ts:513`).

**Cause la plus probable pour vent, couleur et note : un autre réglage, changé plus tôt, que la synchronisation révèle.** Traces du 25/12 :
- 10:37:00 : seuil de vague changé dans une session. 10:41:24 à 10:41:54 : synchronisation. 10:41:58 : le PC prend les réglages du téléphone (`source` dans `pc.json`).
- Le fichier du téléphone datait pourtant du **24/12 à 22:36:01**, sans aucune saisie de session à cet instant. Le réglage exact n'est pas retrouvable (ancien `pc.json` remplacé). Indice, pas preuve : une séance du Timer gardée est identique à la dernière lancée.
- Contre-épreuve : le 25/12 à 14:13, notes et matériel saisis dans une session, puis deux synchronisations ; le fichier du téléphone est resté daté du 24/12.
- Les deux fichiers du PC sont égaux aujourd'hui : pas de vieille différence en attente à cette date.

**Autres causes**
- Ouvrir une session, choisir l'activité d'un enregistrement, lancer une séance : testés, **aucun** bandeau (`REMEMBERED_CHOICES`, `settingsFile.ts:580`).
- Déclenchent aussi, testés : case « Zones », séance gardée, durée d'effort du test VO2max, FC max « La retenir ».
- Retour après réponse, versions, valeurs par défaut : réglés aux lots 294 et 303. Nom et date n'entrent pas dans la comparaison (lu).
- D'anciens réglages supprimés de l'application voyagent encore (`textScales`, `terrains`, `navHoldMs`, `navSecondFamily`, absents du code) et comptent comme une différence, invisible dans Réglages.

## 2. Ce qui écrit dans les clés qui voyagent
**Page Réglages (`src/pages/SettingsPage.tsx`)**
- Réglages d'une activité, par `setFor`, 418 à 764 : seuil, couleurs, pente, pause, unités, foil, pumping, virages, énergie, charge, décalage FC, altitude, onglets, intitulés et liste de matériel (657, 846, 852), chiffres du direct et de la notification, sauts, ceinture, cadence, vélo, voies, boucle, niveau, balises. « Par défaut » : 497.
- Activités : nom 487, couleur 507, icône 511, cacher 501, supprimer 857, ajouter 868, cacher une famille 933. Appuis longs 959 et 963, son des bips 968.
- Profil : mesures, FC et objectif 875, nom 997, sport préféré 1003, sexe 1018, seuils cardio 1029.

**Hors de Réglages**
| Geste | Champ | Où |
|---|---|---|
| Ajouter une pièce à la liste, dans une session | `gearGroups` | `SessionNotesPanel.tsx:61` |
| Case « Zones » du graphe du cœur | `hrZoneLines` | `src/pages/LandModule.tsx:242` → `src/hooks/useSportSettings.ts:338` |
| Garder ou retirer une séance (Enregistrer) | `intervalPresets`, `timerPresets` | `src/components/IntervalCard.tsx:56, 63` |
| Créer, modifier, retirer, dupliquer une séance (Entraînement) | idem | `src/pages/TrainingSessionEditPage.tsx:56-57`, `src/pages/TrainingSessionsPage.tsx:89, 147` |
| Régler un test (échauffement, plafond, effort) | `fitnessTests` | `src/components/FitnessTestCard.tsx:84`, `src/pages/FitnessTestPage.tsx:95, 102, 185` |
| Retenir une FC max (séance ou test) | profil `hrMax` + origine | `src/hooks/useAnalysisHeart.ts:22`, `LandModule.tsx:1173` |
| Retenir une FC de repos | profil `hrRest` + origine | `src/pages/RestingHrTestPage.tsx:203` |
| Photo | profil `avatar` | `src/pages/ProfilePage.tsx:224` |
| Fenêtre de l'accueil (nom, mesures, sexe) | profil | `src/components/ProfilePrompt.tsx:72-78` |

Sans bandeau : choix retenus (`storedSettings.ts:51, 191, 280`, `useSportSettings.ts:289`). Sans geste : mises à jour au démarrage (`src/main.tsx:81-82`), reprise de réglages, remise à zéro.
**Seuls la liste de matériel et le profil s'écrivent des deux côtés.** Tout autre champ n'a qu'une origine.

## 3. Plan
**Distinguer : par champ, pas par page.**
- « Fondus sans question » : matériel, « Zones », séances, réglages des tests, profil (selon les réponses).
- « Avec question » : tout le reste. Réglages inconnus ou disparus : gardés, jamais de question.
- Si l'utilisateur veut la question pour une pièce retirée ou renommée dans Réglages, ajouter `origin: 'reglages'` à la marque : plus lourd.

**Fondre : une date par élément, marque de retrait comprise.** Élément = une pièce, un groupe, une séance, un test, une case « Zones », un champ du profil (FC et son origine ensemble).
- Clé locale neuve `tracker.settingsEdits` : `{ chemin: { at, removed? } }`. Un seul point d'écriture, l'abonné de `watchDeviceSettings` (`src/hooks/sessionLibrary/deviceSettings.ts:532`), qui compare avant/après. Aucun écran à toucher.
- Dans le fichier : champ facultatif `edits` **à côté** de `values`, **version laissée à 2**. La 1.1.21 l'ignore, et la synchronisation recopie le texte tel quel (`src/library/syncExtras.ts`). En version 3, une copie déjà en place sur l'autre appareil ne serait plus remplacée par une ancienne version.
- Le plus récent gagne, retrait compris ; à égalité, ordre fixe du texte, pour que les deux appareils convergent.
- Fichier sans marques (1.1.21) : ajouts repris ; retraits jamais déduits ; une marque de retrait locale l'emporte ; élément daté du fichier s'il a changé depuis la dernière réponse (`answeredLeaves`), sinon ignoré. Un appareil resté en 1.1.21 continue de poser sa question jusqu'à sa mise à jour.

**Pièges à coder**
- **Séances numérotées `s1`, `s2`…** (`newPresetId`, `src/recording/intervalTimer.ts:198`) : deux appareils donnent le même numéro à deux séances différentes, et la fusion en perdrait une. Passer à `newId()`. Collision ancienne : renommer les deux de façon identique (`s6-<empreinte>`). Séances par défaut (liste absente) à déplier avant de comparer ; plafond de 30 sans marque de retrait.
- Même pièce ajoutée des deux côtés : une seule, par `sameGearName`, plus petit identifiant.
- Activité supprimée : ne pas marquer son matériel comme retiré ; ne fondre que les activités connues des deux côtés.
- **« Réglages d'usine »** : sans garde, la fusion ramènerait aussitôt le matériel et les séances effacés. Poser une date plancher locale ; l'effacement ne passe pas à l'autre appareil. Classer la clé neuve dans `KEY_CLASSES` (`src/library/resetPlan.ts`).
- **Lot 294 à ne pas casser** : une fusion change l'empreinte `source`. Ajouter une seconde empreinte sur les seuls champs « avec question », et recalculer l'ancienne à la réécriture si celle-ci n'a pas bougé. Ne pas modifier `rawSettingsFingerprint`.

**Moment** : dans `syncSettings` (`deviceSettings.ts:344`), donc à l'ouverture, à « Mettre à jour » et après une synchronisation ; avant `writeOwnSettings` et `offerNewSettings`. Sans recharger la page (ces champs se lisent en direct), rien pendant un enregistrement, rien si le stockage est illisible ou la mémoire en lecture seule. « Prendre ceux de … » (bandeau) ne prend plus que les champs avec question ; « Reprendre » (Réglages) remplace tout, comme aujourd'hui, et date les différences.

**Fichiers**
- À créer : `src/settings/settingsMerge.ts` (pur : éléments, marques, fusion) et son test. Dans `settings/`, car `library/` ne peut pas importer `settings/` (`architecture.test.ts`).
- À modifier : `src/library/settingsFile.ts` (champ `edits`, seconde empreinte, champs fondus exclus de `settingsDiffer` et `differingSettings`), `deviceSettings.ts`, `src/core/storageKeys.ts`, `resetPlan.ts`, `src/hooks/sessionLibrary/reset.ts`, `intervalTimer.ts`, `src/components/SettingsFiles.tsx` (textes).
- À réutiliser : `sanitizeGearGroups`, `sanitizePresets`, `sameWorkout`, `sanitizeRunnerProfile`, `normalizedJson`, `applySettingsValues`, `stringifyJson`.

**Étapes** : (1) essais à deux appareils, d'abord en échec, dans `src/hooks/useSessionLibrary.reglages.test.ts`, repris de mon essai ; (2) fusion pure ; (3) fichier et marques ; (4) branchement et bandeau ; (5) remise à zéro et textes ; (6) banc, relecture obligatoire, documentation.

**Essais à écrire** : les gestes du §1 ; pièce ajoutée puis retirée avant le retour de l'autre ; retrait face à un ajout ; deux séances de même numéro ; ordre A→B ou B→A, même résultat ; seconde synchronisation sans écriture ; fichier 1.1.21 d'un côté puis de l'autre ; seuil et pièce changés ensemble (question pour le seuil seul, pièce déjà passée) ; activité supprimée ; remise à zéro ; scénarios des lots 294 et 303 inchangés.

**Banc** : `reglages.mjs`, `exe-synchroniser.mjs` (**son bandeau vient d'un nom de profil différent, ligne 369 : à remplacer par un seuil si le profil se fond**), `remise-zero.mjs`, `materiel.mjs`, `timer.mjs`, `fractionne.mjs`, `profil.mjs` ; `materiel.mjs` et `timer.mjs` ont des échecs déjà connus dans `SCRIPTS.md`.

**Règles** : 12 (stockage par `platform/`), 13 (sens des dépendances), calcul pur avec son test, clé neuve dans `storageKeys.ts`. **Risques** : perte silencieuse d'une pièce ou d'une séance, donc relecture centrée sur les retraits ; horloges décalées, même limite que pour les fiches. La fiche dit « petit » ; c'est plutôt un lot moyen.

**Essai de l'utilisateur** (les deux appareils à jour) : ajouter une pièce depuis une session du téléphone, synchroniser : pas de question, la pièce est sur le PC. Changer un seuil dans Réglages, synchroniser : la question paraît.

## 4. Questions pour l'utilisateur
À lui dire d'abord : « Le vent, la couleur, la note et le choix d'un équipement déjà dans ta liste ne déclenchent pas la question, je l'ai vérifié. Ajouter une pièce à la liste, oui. Le 25/12, elle venait d'un réglage changé sur le téléphone la veille à 22 h 36, je ne sais pas lequel ; peut-être une séance du Timer gardée. »

1. **Séances gardées du compteur (Fractionné et Timer) et réglages des tests** : une séance créée, modifiée ou retirée sur un appareil passe-t-elle seule sur l'autre ? *Recommandé : oui.*
2. **Profil (poids, FC max, photo, nom…)**, qui se change à la fois dans Réglages et ailleurs : la dernière valeur saisie passe-t-elle seule sur l'autre appareil ? *Recommandé : oui, c'est la même personne ; sinon « La retenir » depuis une séance reposerait la question.*
3. **Liste de matériel** : une pièce retirée ou renommée dans Réglages passe-t-elle seule aussi, comme une pièce ajoutée ? *Recommandé : oui, toute la liste suit la même règle ; les sessions gardent le matériel choisi.* C'est un élargissement de sa décision du 26/12 : il lui faut un oui explicite.
