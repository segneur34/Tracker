# Étude 388 : comparer ses sorties entre elles

Faite le 30/12 sur une copie des 50 sorties à pied et à vélo. Essais jetables dans `w/`, sur les calculs du dépôt (lecture GPX, vitesse, distance, altitude, arrêts, sorties semblables). Rien n'est écrit dans le dépôt ni dans la mémoire d'origine.

## 1. En bref

- **L'idée tient, par morceaux de chemin et non par parcours entiers.** 20 courses sur 27 partagent au moins 500 m d'un trait, dans le même sens, avec une autre ; les 6 sorties à vélo aussi.
- **Découpage au kilomètre depuis le départ : trompeur.** Le même numéro de kilomètre est au même endroit dans 13 % des cas en course.
- **Section commune aux quatre sorties : pauvre** (une ligne le plus souvent). Il faut partir d'une sortie et accepter des cases vides.
- **Les temps sont précis** : 0,4 s d'écart typique entre montre et téléphone, 3 s dans 95 % des cas sans arrêt. Sous 5 s, on écrit « pareil ».
- **Les côtes entre elles : presque vide**, et trompeur si l'on classe des côtes de pentes différentes.
- **Les preuves de la fiche 343 sont fausses sur un point** : 8 passages sur la grande côte n'en sont que 5 (§5).

## 2. Ce que contient la mémoire

50 fiches ; 4 font moins de 500 m, et une est le second enregistrement d'une même course (fichier importé, mêmes heures). Restent 45 : 27 courses, 2 marches, 7 fractionnés, 3 tests, 6 vélo.

« D'un trait » : même sens, à moins de 25 m, dans l'ordre, trou de 50 m au plus.

| | 500 m et plus | 1 km et plus | 3 km et plus |
|---|---|---|---|
| Course, paires (sur 351) | 88 | 51 | 8 |
| Course, groupes de 3 | 169 | 35 | 2 |
| Course, groupes de 4 | 176 | 11 | 0 |
| Tout à pied, paires (sur 741) | 184 | 99 | 9 |
| Tout à pied, groupes de 3 | 554 | 152 | 2 |
| Tout à pied, groupes de 4 | 1 039 | 162 | 0 |
| Vélo, paires (sur 15) | 6 | 6 | 6 |
| Vélo, groupes de 3 | 2 | 2 | 2 |

Les nombres de groupes montent vite parce que ce sont des combinaisons autour des mêmes chemins ; ils ne disent pas qu'il y a 1 000 tableaux intéressants.

- Une course a, en médiane, 9 autres courses avec 500 m communs ; 7 sur 27 n'en ont aucune. Neuf des dix dernières en avaient au moins 5 avant elles.
- Chemin couru (un sens) : 46 km vus une seule fois, 13 km deux fois, et le reste trois fois ou plus.
- Vélo : deux trajets, l'aller et le retour, faits trois fois chacun. Rien d'autre.
- Sens inverse : 17 paires de courses n'ont leurs 500 m communs qu'en sens inverse, et 9 à vélo.

**Parcours entiers refaits** (80 % au moins des deux côtés, même sens) : 2 paires en course (une troisième à 77 et 79 %), 8 en fractionné et tests, 6 à vélo.

« Sorties semblables » (`outingSimilarity.ts`) en trouve 27, dont **11 en sens inverse** : à ne pas réutiliser telle quelle pour des temps.

## 3. Les sections trouvées toutes seules

**Communes à toutes les sorties choisies**

| Course | Sections | Longueur médiane | Part de la première sortie |
|---|---|---|---|
| 2 sorties | 1 à 3 | 870 m | 30 % |
| 3 sorties | 1, parfois 2 | 650 m | 15 % |
| 4 sorties | 1 (160 groupes sur 176) | 630 m | 12 % |

**À partir d'une sortie, ses 3 plus proches, sections partagées avec au moins une** (longues sections coupées vers 1 km)

| | Tableaux possibles | Lignes (médiane, max) | Cases remplies | Part de la sortie couverte |
|---|---|---|---|---|
| Course | 20 sur 27 | 5, 11 | 75 % | 84 % |
| Tout à pied | 30 sur 39 | 4, 11 | 87 % | 86 % |
| Vélo | 6 sur 6 | 5, 6 | 100 % | 100 % |

**Au kilomètre**
- Kilomètres de même numéro au même endroit (à 60 m) : 13 % en course, 10 % tout à pied, 40 % à vélo.
- Au kilomètre de la première sortie, les autres recalées dessus : 30 % de cases remplies en course, contre 67 % pour les sections avant la coupe à 1 km.
- Le kilomètre ne sert donc qu'à couper une longue section commune.

**Stabilité** (88 paires et 169 trios de course)

| Ce qu'on change | Même nombre de sections | Bouts déplacés de 30 m au plus |
|---|---|---|
| Une autre sortie sert de base | 92 et 100 % | 96 et 94 % |
| Couloir de 20 ou 30 m au lieu de 25 | 97 à 100 % | 95 à 100 % |
| Couloir de 35 m | 91 et 93 % | 88 et 84 % |
| Un point toutes les 5 s au lieu d'une | 95 et 98 % | 99 et 100 % |

Le découpage est stable à 25 m. Mais **ajouter une sortie déplace les sections** : une section qu'on veut suivre dans le temps doit être figée, donc tracée ou gardée.

**Exemple réel** (course du 22/12, 6,1 km, avec trois autres ; « a » : secondes d'arrêt)

| Section | 22/12 | 31/10 | 13/12 | 28/12 |
|---|---|---|---|---|
| 0,4 à 2,2 km, plat | 15:02 (a22) | — | 12:20 | 15:20 (a17) |
| 2,2 à 3,0 km, +61 m | 8:50 | 7:14 | 6:40 | 8:28 |
| 3,0 à 4,2 km | 8:34 | 9:09 | 6:48 | — |
| 4,2 à 6,1 km | 16:08 (a83) | 16:47 (a111) | — | — |

Ce tableau se lit : le 13/12 était plus rapide partout où les deux se croisent.

## 4. Précision d'un temps de section

**Montre et téléphone portés ensemble**, 12 sorties à pied, mêmes portes au départ et à l'arrivée :

| Section | Écart typique | 90 % | 95 % |
|---|---|---|---|
| 200 m, sans arrêt | 0,5 s | 1,7 s | 2,7 s |
| 500 m, sans arrêt | 0,4 s | 2,1 s | 3,2 s |
| 1 km, sans arrêt | 0,4 s | 2,0 s | 3,3 s |
| 1 km, avec arrêt | 0,7 s | 2,5 s | 4,2 s |

- Trace refaite avec un bruit ajouté, temps vrais connus, 500 m : 95 % sous 3 s pour 2 m de bruit, sous 6 s pour 4 m, sous 12 s pour 8 m.
- **Ratés** : 21 sections de 500 m sur 621 dépassent 5 s, 13 dépassent 10 s (jusqu'à 76 s), sur 4 sorties. Deux formes :
  - des paires d'erreurs opposées autour d'un même bout, probablement une porte posée là où l'on s'est arrêté ;
  - une montée où les deux appareils s'écartent de 15 à 67 m pendant cinq minutes. L'application ne peut pas savoir lequel a raison.
- **Arrêts** : 29 % des sections de 500 m et 50 % de celles de 1 km comparées en course ont 5 s d'arrêt ou plus dans l'une des deux. Le temps **sans** les arrêts est bien moins sûr : 4 à 5 s d'écart typique entre les deux appareils, 15 s dans un cas sur dix. Cinq autres façons de compter l'arrêt n'ont pas fait nettement mieux.
- **Vraies différences entre deux courses, sans arrêt** : médiane 19 s sur 500 m et 31 s sur 1 km. Sur 500 m, 84 % dépassent 5 s : le signal est bien au-dessus du bruit.

**Règles à retenir**
1. Temps d'horloge comme chiffre principal, arrêt de 10 s ou plus écrit dessous.
2. Moins de 5 s : « pareil ». De 5 à 10 s : écart montré, sans le mettre en avant.
3. Mêmes portes pour toutes les sorties, jamais « à moins de 25 m du bout ».
4. Porte reculée vers l'intérieur quand une sortie ne la franchit pas : 10 m en médiane, 30 m au plus, et les 73 sections essayées se mesurent toutes.
5. Aucune porte posée sur un arrêt.

## 5. Les côtes

Montées de 20 m et plus sur 200 m et plus, passage complet, même sens :

| | Distinctes | 2 sorties et plus | 3 et plus | 4 et plus |
|---|---|---|---|---|
| À pied | 25 | 4 | 3 | 2 |
| Vélo | 3 | 3 | 3 | 0 |
| À pied, dès 10 m de montée | 32 | 8 | 5 | 4 |
| Vélo, dès 10 m | 4 | 4 | 4 | 0 |

**Correction de la fiche 343.** Ses « 8 passages en 5 sorties » sont 5 passages :
- le prototype compte deux fois la même montée quand on ressort puis rentre dans le rond de 25 m du départ. Les deux « passages » finissent à la même seconde (25/10 : 11:56:19 et 11:56:50, arrivée 12:03:19 pour les deux) ;
- le « record » de 6:29 n'existe pas ;
- deux des cinq sorties rejoignent la côte plus haut que les autres : leurs temps portaient sur un morceau plus court ;
- sur les 450 m vraiment communs, entre mêmes portes : 6:15 le 19/09, 5:59 le 25/10, 6:12 le 08/12, 7:45 le 13/12, 5:58 le 16/12. Le 25/10 et le 16/12 sont à égalité ;
- la seconde côte compte 4 passages, pas 5 : le 06/11 y figure deux fois (enregistrement et fichier importé).

**Une côte face à d'autres.** Les mètres montés par heure suivent surtout la pente (corrélation 0,84 sur 44 montées) : 195 sous 3 %, 384 entre 5 et 8 %, 671 au-delà de 12 %. Un classement de toutes ses côtes dirait seulement laquelle est la plus raide. Lisible seulement entre côtes de pente voisine : 7 à 11 montées par tranche, passages répétés compris.

## 6. Temps de calcul et rangement

Sur ce PC, un essai automatique tournant à côté :

| Calcul | Temps |
|---|---|
| Lire et préparer les 50 GPX (29 Mo) | 1,0 à 1,3 s, 86 ms pour le plus long |
| Une sortie face à toutes les autres | 19 ms |
| Une sortie face à 400 | 0,3 s |
| Un tableau de 4 sorties | 3 ms |
| Toutes les paires (795) | 0,2 à 0,3 s |

- **À ranger** : pour chaque sortie, son chemin tous les 10 m avec l'heure, le temps en mouvement et l'altitude. 284 Ko pour les 50. Document de l'appareil, recalculable, sur le modèle de `carte-sorties.json` ; lecture par le worker, une sortie à la fois, à la première ouverture puis pour chaque nouvelle.
- La trace de la carte des sorties ne suffit pas : elle n'a pas l'heure.
- **À ne pas ranger** : les sections, les paires, les tableaux. Ils se refont à la demande.
- **À garder dans le dossier mémoire** : les sections tracées par l'utilisateur, qui ne se recalculent pas.
- Non mesuré au téléphone.

## 7. Trois écrans possibles

Tous dans Statistiques, à pied et à vélo.

### A. Partir d'une sortie (conseillé)
- **Choix** : la dernière sortie est proposée. Dessous, celles qui partagent du chemin, la plus proche d'abord, avec les kilomètres communs ; on en coche 3 au plus.
- **Tableau** : une ligne par section, dans l'ordre du chemin, première colonne la sortie de départ. Temps, écart, arrêt dessous ; une case vide si l'autre n'y est pas passée. Une montée est nommée « montée, +61 m ».
- **Carte** : la sortie de départ, sections numérotées ; toucher une ligne allume la section.
- **Ordinateur** : carte en haut, tableau entier dessous. **Téléphone** : carte, puis chaque section sur deux rangées (libellé, puis les 4 temps).
- **Sur ses données** : 5 lignes, 75 % de cases remplies en course, 84 % de la sortie couverte. 7 courses sur 27 n'ont rien : le dire.

### B. Partir d'un endroit
- **Choix** : on trace une section, ou on en touche une du tableau A. Toutes les sorties passées là apparaissent, de la plus récente à la plus ancienne ; on en garde 4 pour les détails.
- **Tableau** : une ligne par passage (date, temps, écart au meilleur, cœur).
- **Sur ses données** : une section de 500 m prise au hasard dans les 10 dernières courses a au moins une autre sortie dans 80 % des cas, trois dans 44 %. À 1 km : 71 et 25 %.
- C'est le bon écran pour une côte refaite, et le seul où une section reste la même d'un mois à l'autre. Seul, il oblige à savoir où regarder.

### C. Quatre sorties libres, côte à côte
- **Choix** : quatre sorties quelconques ; une ligne par kilomètre et les totaux.
- **Sur ses données** : trompeur, 13 % des kilomètres tombent au même endroit. À écarter ; seule la ligne des totaux (distance, temps, montée, cœur) mérite d'être reprise en tête de A.

**Conseil** : A comme écran, B derrière une ligne du tableau et derrière « Tracer une section ». Même calcul, même carte. Les côtes sont des sections comme les autres, pas un écran à part.

## 8. Découpage

0. **Maquette** de A et B, téléphone et ordinateur, puis accord. Montrer une case vide, un arrêt, un « pareil », une sortie sans voisine.
1. **Comparer des sorties** (gros) : calcul pur et tests, rangement en arrière-plan, écran A avec carte et montées nommées.
2. **Sections tracées et gardées** (gros) : tracer, nommer, tous ses passages (écran B). Touche au dossier mémoire et à la synchronisation : relecture obligatoire.
3. **Côtes et parcours refaits** (moyen) : ses côtes refaites, côtes de pente voisine entre elles, courbe d'écart sur un parcours entier. À ne lancer que si le lot 1 sert ; aujourd'hui 4 côtes à pied et 3 à vélo.

**Tests du lot 1** : deux passages dans la même sortie ; sens inverse ; détour ; arrivée par le milieu ; même trace à 1 et 5 Hz et clairsemée ; arrêt sur une porte ; deux fichiers de la même sortie aux mêmes heures, à ne pas comparer entre eux.

## 9. Questions pour l'utilisateur

1. Ses fractionnés et ses tests passent sur les mêmes chemins que ses courses : les proposer dans la même liste (signalés), ou les garder à part ? Conseil : même liste, signalés.
2. Le grand chiffre d'une section : temps avec les arrêts, l'arrêt écrit dessous ? Conseil : oui, le temps sans arrêts est trop incertain.
3. Une section tracée est-elle gardée avec un nom, sur le téléphone et l'ordinateur ? Conseil : oui, c'est ce qui permet de la suivre ; c'est aussi le plus gros du lot 2.

## 10. Ce qui n'est pas prouvé

- Précision à vélo : aucune sortie à vélo enregistrée par deux appareils.
- Montre et téléphone sont portés le même jour : une erreur commune aux deux (ciel, relief) ne se voit pas.
- Temps de calcul au téléphone.
- Cause des paires d'erreurs opposées : déduite de leur forme, pas vérifiée une à une.
- La règle « aucune porte sur un arrêt » et la coupe des longues sections au pied et au sommet des montées n'ont pas été essayées ; la coupe mesurée est à parts égales, vers 1 km.
- Que l'écran lui serve vraiment : seule la maquette, avec ses vraies sorties, le dira.
