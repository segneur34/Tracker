# 359 et 360 · Enregistrer : un compteur qui prend moins de place

## Tel que noté (26/12)

« Quand on ouvre un compteur d'intervalle, ou un chronomètre, notamment sur les compteurs où on peut programmer plusieurs activités, genre un exercice, une récup, un exercice, une récup, etc. Actuellement, quand tu les affiches, ils apparaissent entièrement. On peut régler, etc. Il faudrait qu'il y ait un mode réduit où on ait juste le nom ainsi que le type de répétition, genre 5 fois 30 secondes ou 2000. Et qu'avec une petite flèche vers le bas, et qu'on puisse à ce moment-là le débloquer, l'étendre pour pouvoir le modifier. Ça serait beaucoup plus pratique à voir parce qu'actuellement quand on déplie ça prend une place de ouf. Deuxième truc qu'il faudrait faire, c'est que actuellement le compteur d'intervalle avec le cercle qui se remplit progressivement est un peu trop grand et du coup on a du mal à voir le cardio qui est en dessous. Il faut vraiment décaler tout ça. Le mettre à la limite en haut pour avoir le cardio en bas. Donc il faudrait légèrement réduire ce cercle, mais légèrement, et surtout il faudrait réduire la taille des boutons pause, arrêter, etc. qui sont à mon avis un peu trop gros. Et je pense qu'on peut les réduire dans tous les modes différents. Chaque fois que ces boutons apparaissent, je pense qu'ils pourraient être « 10% plus petits » par exemple. »

## 359 · La séance à lancer, repliée

### Aujourd'hui (lu dans le code)

Carte du compteur d'Enregistrer (`IntervalCard.tsx`, `WorkoutEditor`), Timer compris : les séances gardées en pastilles, puis tous les blocs de la séance ouverts avec leurs listes (`WorkoutBlocksEditor.tsx`), les quatre boutons d'ajout, la ligne de total, « Lancer le compteur ». La page Séances montre déjà ses séances repliées (25/10).

### Voulu

Repliée à l'ouverture : le nom et les répétitions (« 5 × 30 s ») ; une flèche vers le bas ouvre les blocs pour les modifier. Le compteur ne compte que du temps, pas des mètres.

## 360 · Le compteur en cours, et la taille des boutons

### Aujourd'hui (lu dans le code)

- Anneau de 240 px au plus (`IntervalRing.css`), puis points, répétition, « Ensuite », puis « Pause », « Passer », « Arrêter » (44 px).
- Au-dessus de la carte : « Pause » et « Arrêter » de l'enregistrement (56 px), « Note », la ligne d'état, les alertes (`RecordingPage.tsx`).
- Sous la carte : la carte GPS quand elle est ouverte, le dénivelé, puis seulement la tuile BPM.

### Voulu

- Le cœur visible sans faire défiler ; le compteur remonté le plus haut possible.
- Les blocs de la page Enregistrer montés ou descendus par appui long, l'ordre retenu durablement (réponse du 26/12).
- Anneau un peu plus petit, « légèrement ».
- Boutons « pause », « arrêter » et semblables environ 10 % plus petits, partout où ils paraissent.

Retour sur le lot 333 (anneau et points, essai 275).

### Réponse (26/12), à la question « comment faire voir le cœur ? »

« Si on veut afficher la carte en plus c'est notre problème, quand on fait un enregistrement avec des intervalles, on a pas le temps de regarder la carte. Je propose de rien changer mais un système pour monter ou descendre les blocs comme dans fractionner avec un appui long et une mémorisation de ça sur long terme. »

Lu ainsi : aucune disposition nouvelle imposée (ni cœur dans l'anneau, ni cœur déplacé d'office) ; la carte ouverte sous le compteur n'est pas un problème à régler. L'utilisateur range lui-même les blocs. « Comme dans fractionner » : les blocs d'une séance montent et descendent (aujourd'hui par des flèches, `WorkoutBlocksEditor.tsx` ; aucun déplacement par appui long n'existe dans l'application).
