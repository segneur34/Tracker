# 351 · Montre : les couleurs des activités du téléphone

## Tel que noté (25/12)

« dans tracker : il faudrait que les couleurs soient respectées en fonction des activités. Celles qui sont sur le téléphone. »

Compris comme : l'application Tracker de la montre (contexte du message : elle venait d'être copiée sur la montre).

## Où

Application de la montre : écran « Sport » (menu des familles), « Prêt », nom de l'écran en session. `montre/source/commun/Dessin.mc` (`VERT_VIF`, `dessinerSelection`), `EcranCouleur.mc` (logos), `EcranSport.mc`, `EcranVitesse.mc`.

## Aujourd'hui (lu dans le code)

- Fond noir, chiffres blancs, une seule touche de couleur : le vert vif `0xAAFF00`, toujours sous du texte et un logo noirs, le même pour toutes les familles. Il est posé à un seul endroit (`Dessin.mc`, `dessinerSelection`).
- La montre ne connaît que les cinq familles (`Activites.mc`) ; `activitesRecues` est vide : aucune liste d'activités ne vient encore du téléphone.
- Téléphone : une couleur par famille, une nuance par activité (`src/core/activities.ts`, `FAMILY_SHADES`, `BASE_COLOR`, et les nuances du thème sombre), à texte blanc.

## Voulu

Chaque sport de la montre à la couleur qu'il a sur le téléphone.

## Points à tenir

- Répond à une question restée ouverte (`docs/montre/APPLICATION.md`, « couleur de famille sur la pastille, ou vert vif partout ») et remplace « une seule couleur vive », hérité de Gtracker.
- Fond noir : partir des nuances du thème sombre ; le gris du surf et le bleu de la voile sont les plus à risque en plein soleil. Texte et logo passent au blanc. Captures de l'Instinct 3 montrées avant l'installation.
- Une couleur par activité (et non par famille) demande la liste des activités envoyée par le téléphone : même sens de liaison que le 352.
