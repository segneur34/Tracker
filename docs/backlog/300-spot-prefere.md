# 300 · Profil : le spot préféré ouvre ses sessions

Modèle | Réflexion : Sonnet | medium

## Demande

Noté le 07/12, confirmé le 08/12 (« sur spot préféré, si on clique, toutes les sessions sur ce spot »), lancé le 13/12. Aujourd'hui le médaillon « Spot préféré » du Profil (`src/pages/ProfilePage.tsx`, calculé par `favoriteSpot` dans `src/library/profile.ts`, lot 251) ne réagit pas. Le toucher (ou le cliquer) doit ouvrir la liste de toutes les sessions faites à ce lieu, quelle que soit l'activité ou la famille (wing en Voile, paddle en Surf, etc.). Résultat attendu : retrouver d'un geste ses sorties à son spot.

## Choix tranchés par l'orchestrateur

- Pas de page neuve : réutiliser la page des activités récentes (`RECENT_PATH` = `/recentes`, `RecentActivitiesPage`, DECISIONS §11 « Page Sport »), qui mêle déjà toutes les familles avec les lignes habituelles, avec un paramètre d'adresse qui la filtre sur le lieu (par exemple `?lieu=<nom>`). Sans paramètre, la page reste exactement ce qu'elle est (10 dernières sessions et itinéraires).
- Filtrée sur un lieu : les sessions dont le lieu (`placeName`, le même champ que `favoriteSpot`) est ce nom, sans itinéraires, toutes (pas de limite à 10), de la plus récente à la plus ancienne, sur la même période que celle du Profil au moment du toucher, pour que le nombre de la liste soit celui du médaillon (« N sessions »). Passer la période dans l'adresse si le Profil la connaît ; la règle de « période » doit être celle qu'utilise `inPeriod` dans `ProfilePage.tsx`, pas une copie : la sortir dans une fonction commune si besoin.
- Titre de la page filtrée : le nom du lieu, avec l'épingle (`IconPin`) ; en dessous, le nombre de sessions. Pas d'autre ornement. Typographie et couleurs par les variables de `src/theme/tokens.css`.
- Retour : d'une session ouverte depuis cette liste, le retour (bouton et retour d'Android) ramène à la liste filtrée ; de la liste filtrée, il ramène au Profil (pas à l'accueil Sport). Voir `src/core/parentPage.ts` (`isFromRecent`, `FROM_PARAM`, la règle de la page au-dessus) et la règle de navigation de `CLAUDE.md` (« Le retour d'Android … mène à la page au-dessus »).
- Médaillon : un vrai bouton (clavier compris, `aria-label` « Voir les sessions à <lieu> »), même apparence qu'aujourd'hui, un retour visuel discret au survol et au toucher comme les autres cases touchables du Profil. Rien d'autre ne change sur le Profil.

## Vérification

- Tests purs : le filtre par lieu et par période (sessions d'un autre lieu, sans lieu, hors période écartées ; familles mêlées gardées ; ordre) ; la page au-dessus de `/recentes?lieu=…` est le Profil ; celle d'une session ouverte depuis la liste filtrée est la liste filtrée, paramètres compris.
- `node outils/verif.mjs --rapide` dans la copie.
- Pas de banc dans la copie (l'orchestrateur le joue après le rapatriement : script du Profil s'il existe).
