# 334 · Mode sombre : traits et contours plus visibles

## Tel que noté (24/12)

« En mode sombre, toutes les lignes et tous les points sont légèrement trop gris et du coup si on utilise le mode sombre en journée pour des questions esthétiques, on voit pas bien le contour des boutons, donc il faudrait légèrement augmenter le curseur à cet endroit là. »

## Où

Toute l'application, thème sombre : `src/theme/tokens.css`, bloc `.ui-dark-scope, :root[data-theme='dark']` ; le thème économe (`:root[data-eco]`) redéfinit les mêmes traits, encore plus sombres.

## Aujourd'hui

`--line` #2c343d, `--line-soft` #252c34, `--line-strong` #3a434d, sur une carte #1c2229. Économe : #22262b, #1a1d21, #2f353b sur noir.

## Voulu

Traits un cran plus clairs en sombre, pour voir le contour des boutons en plein jour ; « légèrement ». Le clair ne change pas. Montrer un avant / après.

## À vérifier à la réalisation

Ce que « les points » désigne (points des graphes, puces, textes gris `--faint`) ; contours écrits avec une autre variable que `--line*`.

## Reprise

- Fait (24/12) : traits éclaircis en sombre et en économe ; boutons secondaires, onglets et cadres lisent bien `--line*`.
- Fait aussi : captures avant/après, vérification complète, relecture ; son seul défaut est corrigé (case du choix de l'onglet fractionné, passée à `--line` pour garder son texte lisible).
- Banc : général, onglets, statistiques, profil, bench, familles et cardio au texte identique avant et après (à deux navigateurs à la fois, `-j 2` : au-delà, des pages ne s'ouvrent pas à temps).
- Fait en entier ; reste l'essai 273.
- Fichiers touchés : `src/theme/tokens.css`, `src/components/IntervalAnalysis.css`.
