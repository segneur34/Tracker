# 273 · Programme Windows en demi-écran : la barre du haut reste

Bogue né de l'essai 216 (lot 267), 29/11. Opus/medium.

## Constat

Dans le programme Windows (Electron), fenêtre en demi-écran contre un bord de l'écran ou plus étroite, la barre du haut disparaît : l'application passe en disposition du téléphone (barre du bas fixe avec Profil, Sport, le bouton rond, Statistiques, Réglages). Captures de l'utilisateur : à environ 990 px physiques la barre du haut est là (icônes seules, lot 267) ; à environ 955 px physiques, barre du bas. Cause probable : avec la mise à l'échelle de Windows (125 %), la fenêtre passe sous 768 px CSS, seuil de la disposition du téléphone (`NARROW_QUERY`, `hooks/useNarrowScreen.ts`, et les `@media (max-width: 767.98px)` des CSS).

## Attendu (consigne de l'utilisateur)

- Dans le programme Windows seulement (`isDesktopApp()`, `platform/runtime.ts`) : la barre du haut reste à toute largeur de fenêtre ; pas de barre du bas, pas de bouton rond (le programme n'enregistre pas).
- Quand la place manque, « Synchroniser » devient « Synchro » (même bouton, point vert et flèche gardés). Au-dessous, tout ce qui peut passer en icône le fait déjà (lot 267) ; la barre doit tenir sur une ligne sans débord jusqu'à une largeur raisonnable de fenêtre (viser 560 px CSS ; dire dans le rapport la largeur minimale atteinte sans débord).
- Le navigateur et le téléphone ne changent pas : sous 768 px, disposition du téléphone comme aujourd'hui.
- Le contenu des pages sous 768 px dans le programme : garder ce qu'il fait aujourd'hui (disposition étroite des pages) sauf ce qui dépend de la barre du bas (marge réservée en bas pour elle, décalage du contenu) : plus de marge pour une barre absente. Si une page (analyse, Enregistrer) suppose la barre du bas, le signaler dans le rapport.

## Pistes

- La disposition du shell (barre du haut ou du bas) se décide dans `components/AppShell.tsx` et `AppShell.css` ; voir comment `useNarrowScreen` et les `@media` y jouent, et poser un seul aiguillage pour le programme (par exemple un attribut sur la racine posé quand `isDesktopApp()`, ou le choix fait en JS), plutôt que des exceptions éparses.
- Décision « Navigation » de `CLAUDE.md` : barre en haut sur ordinateur, barre en bas sur téléphone ; le programme Windows est un ordinateur à toute largeur.
- Ruptures nommées dans `SCREEN_BREAKPOINTS` (`topbarTight`, `topbarLinkIcons`, `topbarPlanIcon`, `topbarFamilyIcons`) : en ajouter une nommée pour « Synchro » si besoin, testée dans `hooks/mediaQueries.test.ts` comme les autres.

## Vérification

- Tests : un test qui fixe l'aiguillage (programme sous 768 px → barre du haut), si la logique est en JS pur.
- Banc : `general` identique dans le navigateur (aucun changement hors programme). Si le banc sait simuler le programme (pont `desktopBridge`), relever la barre à 700 et 560 px ; sinon le dire.
- Essai au téléphone : aucun ; un essai au programme reconstruit (l'essai 216 refait).

## Ne pas toucher

`src/theme/tokens.css` et les fichiers de graphes (lot 274, codé en même temps).
