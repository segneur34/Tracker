# 370 et 371 · Carte des sorties : traces plus visibles, cercles regroupés

Retour de l'utilisateur le 27/12 sur le lot 345. L'apparence est bonne : on la garde.

## Tel que noté (27/12)

« Je viens de tester un peu les nouvelles fonctionnalités. Alors l'apparence, elle est très chouette, donc ça on garde. Par contre sur la carte de toutes les sorties, les traces ne sont pas assez visibles, donc il faut augmenter un petit peu leur contraste. Et le deuxième point, c'est que quand on dézoome beaucoup, les traces ne fusionnent pas suffisamment entre elles pour faire un seul chiffre qui met toutes les traces. Notamment quand on a fait beaucoup de traces autour de chez moi, quand je dézoome, je vois plein de cercles qui sont collés, qui se superposent les uns aux autres. À la place de faire juste un cercle avec genre toutes les sorties. »

## 370 · Traces

- Aujourd'hui : `components/OutingsLayer.tsx`, `LINE_OPACITY` 0,35 sur le plan et 0,6 sur le satellite ; `pages/OutingsMapPage.tsx`, `LINE_WEIGHT` 2 px au téléphone, 2,5 px sur ordinateur.
- Voulu : un peu plus de contraste (« un petit peu »), sans perdre le renforcement là où l'on passe souvent.

## 371 · Cercles

- Aujourd'hui : un cercle par endroit (`library/outingPlaces.ts`, départs à 5 km, même nom à 10 km), montré au zoom 10 et en dessous ou après « Tout voir » (`components/PlaceRings.tsx`, 52 à 98 px). Aucune fusion selon la distance à l'écran : en dézoomant, les cercles s'empilent.
- Voulu : les cercles qui se touchent à l'écran n'en font qu'un, avec le total des sorties, jusqu'à un seul cercle en vue très large ; ils se séparent en zoomant.
- Proposé : toucher un cercle regroupé zoome sur ses endroits ; il porte le nom du plus fréquenté ; les arcs par famille additionnés.
