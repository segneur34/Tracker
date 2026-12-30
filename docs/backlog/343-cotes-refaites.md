# 343 · Vos côtes refaites

**Mis de côté le 30/12 par l'utilisateur** : « juste un onglet cotes [...] je suis pas sûr de voir à quoi ça servirait vraiment dans l'analyse des sessions ». Repris autrement par docs/backlog/388-comparer-ses-sorties.md. Maquette du 30/12, non retenue, à garder pour ses idées : https://claude.ai/artifact/AjFwEWdoRGhd5iKzYmSTqv

But : l'application reconnaît toute seule les côtes que l'on refait et donne, dans l'analyse, le temps du jour, le record et la dernière fois. Ensuite, elle compare une sortie entière à la précédente sur le même parcours.

Opus/high, avec plan et relecture. **Maquette validée par l'utilisateur avant tout code.** Dépend de : 337 (altitude et dénivelé), 341 (origine de la FC, montre ou ceinture). Rapport : `~/.claude/plans/relecture-2412/rapports/T4.md`, T4-1 et T4-9 (idées essayées, sans contre-vérification).

## Constats couverts

| Idée | Où | Aujourd'hui | Voulu |
|---|---|---|---|
| T4-1 | nouveau calcul pur dans `src/library/` ; affichage dans `src/pages/LandModule.tsx`, à pied et à vélo | rien ne relie deux sorties qui passent au même endroit | « Vos côtes » : temps du jour, record, dernière fois, « Voir sur la carte » |
| T4-9 | `src/recording/followedTrace.ts:374` (`followProgress`) | on sait où l'on en est sur une sortie suivie, pas si l'on est en avance | courbe d'écart dans l'analyse, puis « Avance sur la dernière fois » en direct |

## Étapes

1. **Maquette**, à 390 px et sur ordinateur, données inventées, sans nom de lieu. Elle doit montrer :
   - où vit « Vos côtes » dans l'analyse : deux propositions, un onglet à lui sous « avancé », ou un bloc dans un onglet existant ;
   - une côte : longueur, pente, montée, temps du jour, record, dernière fois, et l'écart en mots ;
   - tous les passages d'une côte, dates et cœur moyen avec sa source (ceinture ou montre), et deux passages le même jour ;
   - un record battu, une côte montée pour la première fois, une sortie sans côte connue ;
   - la côte allumée sur la carte ;
   - pour T4-9, la courbe d'écart sur la distance et la phrase qui la résume.
2. **Calcul des côtes**, pur, avec ses tests : trouver les montées d'une trace, puis les passages complets sur une montée connue.
3. **Rangement et calcul en arrière-plan** : une session à la fois, à l'import et au rattrapage des anciennes, jamais à l'ouverture d'une analyse. Le rapport propose le résumé de la fiche ; or les passages d'une sortie dépendent des autres. Conseil, à trancher au plan : les montées de la sortie dans son résumé, et les passages dans un document refait à volonté sur chaque appareil, comme celui des vignettes (`src/platform/previewStore.ts`). Une session supprimée, cachée ou à classer n'y compte plus.
4. **Affichage** selon la maquette choisie, surbrillance par `useMapHighlight`.
5. **T4-9, après coup** : courbe d'écart avec la dernière sortie sur le même parcours. Livrable seul.
6. **T4-9, en direct** : un chiffre « Avance sur la dernière fois », seulement quand la trace suivie est une de ses sorties. À confirmer avec l'utilisateur après l'étape 5.

## Décisions prises

- Lot accepté le 24/12, en « Plus tard », maquette d'abord.
- Aucune saisie demandée : le matériel n'est noté que sur 7 sorties, un commentaire sur 5.
- T4-9 passe après T4-1 : ce sont surtout des bouts de chemin qui se refont.

## Règles de départ (prototype `outils/T4/cotes2.py`)

Toutes en paramètres, à revoir au plan :
- trace relue tous les 10 m de chemin, altitude lissée sur 7 de ces points ; une montée gagne 20 m au moins sur 200 m au moins et s'arrête quand on redescend de plus de 5 m ;
- un passage complet part et finit à moins de 25 m des bouts, longe tous les jalons (un tous les 50 m) à moins de 25 m, longueur à 12 % près. Le prototype ne vérifie pas l'ordre des jalons : le vrai calcul doit le faire ;
- une côte est montrée dès 4 sorties ; deux montées dont les milieux sont à moins de 25 m n'en font qu'une ;
- le prototype lit chaque morceau de trace à part : décider ce que devient une pause en pleine côte (temps d'horloge, ou passage écarté).

## Preuves chiffrées

**Fausses en partie (30/12, docs/backlog/388-etude.md §5)** : la grande côte a 5 passages et non 8, le « record » de 6:29 n'existe pas, la seconde côte a 4 passages. Le prototype comptait deux fois une même montée.

- Côte de 570 m à 16 % (90 m de montée), 8 passages en 5 sorties : 19/09, 6:59 ; 25/10, 7:00 puis **6:29 (record)** ; 08/12, 7:06 puis 6:43 ; 13/12, 9:04 puis 8:26 ; 16/12, 6:31. Cœur moyen de 162 à 179, non mesuré le 19/09.
- Seconde côte, 370 m à 7 % : 5 passages, de 3:00 à 3:18. Deux côtes seulement répondent aux règles aujourd'hui ; la liste s'allongera.
- T4-9 : course du 23/11 contre celle du 09/11 (2,9 km), 42 s gagnées dont 31 dès le premier quart ; vélo du 26/10 contre celui du 14/10, 38 s perdues après en avoir eu 84 aux trois quarts. Trois paires de parcours entiers seulement.

## Tests à écrire

Rien n'existe en sonde : les essais sont en Python, dans `~/.claude/plans/relecture-2412/outils/T4/` (`cotes.py` avant `cotes2.py`, `boucles.py`).
- Trace qui monte deux fois la même côte : deux passages, temps exacts ; en sens inverse, aucun ; avec un détour, aucun ; arrêtée au milieu, aucun.
- Même sortie à 1 et 5 Hz, et trace clairsemée : mêmes passages, temps à 1 s près (règles 2 et 10).
- Record et dernière fois : égalité, première montée, deux passages le même jour, session supprimée.
- T4-9 : écart nul contre soi-même, écart connu par construction, parcours qui se croise.

## Vérifications

`npm run verif`, relecture, puis banc : `general`, `onglets`, `graphes`, `carte-orientee`, `partage`, `library` au texte identique hors le bloc neuf ; `tailles` pour la mise en page. Un script neuf à verdict, sur quatre sorties synthétiques qui refont la même côte. Mesurer la durée du rattrapage sur une copie de la mémoire avant de l'activer. Suivre `docs/MISE_EN_PAGE.md`.

## Essai au téléphone

Aucun pour les étapes 1 à 5. Étape 6 : un essai en vraie sortie, trace suivie, écran lisible en courant.

## Ce qu'il ne faut pas faire

- Pas de calcul sur toutes les traces à l'ouverture d'une analyse ; aucun envoi en ligne ; aucun nom de lieu inventé pour une côte.
- Ne pas parler de « forme » ni de vitesse à cœur égal : essayé, illisible.
- Ne pas étendre à la voile ni au surf.
