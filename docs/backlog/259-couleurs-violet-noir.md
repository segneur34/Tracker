# 259 : couleur des traces : violet puis noir après le rouge

## Tel que noté (29/11, 0 h 05)

« Rajouter plus de couleurs sur la colorisation des traces : après rouge violet puis noir pour avoir des échelles plus précises, notamment sur les dénivelés, à adapter sur les graphes. »

## Où

- Dégradé commun : `src/core/speedGradient.ts` (`GRADIENT_STOPS` : bleu, cyan, vert, jaune-vert, orange, rouge ; `gradientColor`, légende en dégradé CSS). Rouge franc au-dessus de la borne haute, gris sous la borne basse.
- Pente : `src/land/grade.ts` (`gradeGradientColor`, `gradeStepColor` pour la carte, arrêts de la courbe d'altitude), qui reprend la même palette.
- Partout où ces couleurs se lisent : trace de l'analyse et vignette (`core/trackColor.ts`), légende posée sur la carte, courbe d'altitude et aire colorées par la pente (analyse et planification), « Voir sur la carte » de la pente, image de partage.

## Aujourd'hui (vérifié le 29/11)

Six couleurs du bleu au rouge. CLAUDE.md : dégradé continu sur une échelle absolue, ni échelle relative ni paliers. DECISIONS §2 : courbe d'altitude colorée par la raideur de la pente, « sur la palette de la trace », 0 à 25 % par défaut (0 à 15 % à vélo).

## Voulu

Prolonger la palette après le rouge, par le violet puis le noir, pour distinguer davantage le haut de l'échelle, en vitesse comme en pente, sur la carte comme sur les graphes. Le dégradé reste continu (pas de paliers).

## Pourquoi

Le haut de l'échelle (montées raides, vitesses de pointe) se confond aujourd'hui dans un seul rouge.

## Questions et points à trancher

- Bornes : réponse de l'utilisateur du 29/11, « au-delà du rouge actuel » (parmi « plus de nuances, mêmes bornes » et « au-delà du rouge actuel ») : le rouge reste exactement là où il est aujourd'hui, à la borne haute réglée ; le violet puis le noir ne servent qu'aux vitesses ou pentes plus fortes. Reste à fixer au plan jusqu'où va le noir au-dessus de la borne haute (par exemple une fraction de la plage, sur planche) et comment le dire dans Réglages et dans la légende, sans toucher aux bornes réglées ni aux pré-réglages.
- Nuit : le noir se perd sur la carte sombre et sur le fond des graphes en mode sombre ; proposer un violet très sombre ou un blanc cassé à sa place la nuit, sur planche.
- Le violet sert déjà à la surbrillance d'une zone de pente (« Voir », `components/highlightColors.ts`, DECISIONS §2) : choisir une autre surbrillance ou un violet nettement distinct.
- Légende compacte sur la carte et vignettes : à relever au banc ; les couleurs changent dans les relevés, c'est voulu.

## Q78 tranchée (29/11 au soir) : blanc cassé la nuit, sur les graphes seulement

Réponse de l'utilisateur : la nuit (thème sombre appliqué, mode économe compris), sur les **graphes** seulement, le bout du dégradé est un blanc cassé au lieu du noir ; violet inchangé, dégradé toujours continu (violet → blanc cassé, qui passe par le lavande). Le noir reste partout ailleurs : carte (trace, trace colorée par la pente, légende posée sur la carte, qui reste claire), vignettes, graphes de jour, image de partage.

Complément à coder sur ce qui est déjà sur main (non commité) :
- `core/speedGradient.ts` : une couleur blanc cassé (par exemple `[236, 233, 226]`), un paramètre `night = false` à `gradientColor` et à `gradientAboveCss` (paliers de nuit : le dernier palier en blanc cassé au lieu du noir). Rien ne change sans le paramètre.
- `land/grade.ts` : `night = false` passé par `gradeGradientColor` et `gradeGradientStops` ; `gradeStepColor` et `gradeColorPaths` (carte) inchangés.
- Appelants des graphes : `LandModule` (`gradeStopsAt`, les deux `gradeGradientStops` des graphes), `routeProfileChart` (planification, altitude suivie pendant l'enregistrement) et `planning/route.ts` s'il calcule les arrêts ; la nuit se lit par `useAppliedTheme().theme === 'dark'` (`hooks/useTheme.ts`), dans les composants et hooks seulement, jamais dans les calculs (paramètre). Vérifier dans `theme/theme.ts` si le mode économe implique le thème sombre.
- `GradeLegendRow` (légende au-dessus des graphes d'altitude, Analyse et Planifier) : petite barre du prolongement en version nuit la nuit. `GradeGradientLegend` et `SpeedGradientLegend` (sur la carte) inchangés.
- Tests : couleur de nuit au bout du dégradé, violet identique jour et nuit, rien de changé sans le paramètre.
