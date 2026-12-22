# 328 : message au-dessus de la racine, séances repliées

Deux retouches demandées le 22/12.

1. **Profil** : quand le téléphone ou l'ordinateur relit la mémoire, un message à fermer s'affiche sur le Profil ; la racine (`ProfileRoot`, `position: absolute`, `z-index: 3`) est dessinée par-dessus, et la croix se touche mal. Le message passe au-dessus de la racine ; la racine ne se décale pas. Vaut pour tous les bandeaux que le cadre ou la page posent sur le Profil, sur ordinateur et téléphone, sans changer les autres pages ni passer au-dessus des fenêtres.
2. **Onglet « fractionné » de l'analyse** (`IntervalAnalysis.tsx`) : toutes les séances sont repliées à l'ouverture, y compris quand il n'y en a qu'une ; « Tout déplier » et le toucher du titre marchent comme avant ; un changement de session repart replié. Rien d'autre ne change : l'organisation de l'onglet est le lot 330.
