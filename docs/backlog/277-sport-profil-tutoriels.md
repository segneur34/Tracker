# 277 et 278 · Bandeau de bienvenue sur le Profil, leçon du jour désactivable

Un seul lot (les deux touchent la page Sport). Sonnet/medium. Demandé le 01/12, à livrer pour le 02/12.

## 277 · Bandeau de bienvenue : de la page Sport au Profil

Aujourd'hui, `src/pages/Home.tsx` (page Sport, `/accueil`) commence par un bandeau photo (`header.ui-photo-banner.home-header`, image `headerPhoto`) : logo « Tracker » en Shrikhand avec la version, puis « Bienvenue <pseudo> ». Le Profil (`src/pages/ProfilePage.tsx`, page de base `/`) commence par `header.profile-head` : photo ronde touchable (`ProfileAvatar`, ouvre `AvatarPicker`) et le pseudo en titre `h1` (« Profil » sans pseudo).

Voulu (choix de l'utilisateur du 01/12, « fondre les deux ») :
- La page Sport perd le bandeau (logo, version et bienvenue compris). Le reste de la page (cartes mémoire, autorisations, profil, leçon du jour, familles…) remonte en tête, sans trou.
- Le Profil commence par une seule bande : l'image d'en-tête, le logo « Tracker » et sa version, la photo ronde posée dessus (toujours touchable pour la changer, mêmes `aria-label` et `aria-expanded`), et « Bienvenue <pseudo> » (« Bienvenue » seul sans pseudo). L'ancien `header.profile-head` et son titre disparaissent ; le sélecteur de photo s'ouvre toujours juste sous la bande.
- Ne pas copier le bandeau : une pièce partagée (par exemple `components/WelcomeBanner.tsx`), ou déplacer le code et ses styles. Variables de `src/theme/tokens.css` seulement, pas de valeur en dur. Le texte sur l'image reste lisible (même traitement que l'actuel bandeau de l'accueil).
- Téléphone, téléphone tourné et ordinateur : la bande garde la hauteur du bandeau actuel de l'accueil ; la photo ronde ne doit pas déborder.
- Le titre de la page Profil sert-il ailleurs (titre de l'onglet, `document.title`, test du banc) ? À vérifier : le titre accessible de la page devient le texte « Bienvenue … ».

## 278 · Réglages › Tutoriels : couper la leçon du jour

Aujourd'hui la carte « Aujourd'hui : … » (`components/TutorialOfDay.tsx`, `hooks/useTutorials.ts`, `tutorials/tutorials.ts`) paraît en haut de la page Sport une fois par nouveau jour d'ouverture, et ne se ferme que pour la journée. La liste des leçons est dans Réglages › Tutoriels (`pages/TutorialsPage.tsx`, lien depuis `pages/SettingsPage.tsx`).

Voulu :
- Dans Réglages › Tutoriels (en tête de la page des leçons, ou sur la ligne « Tutoriels » de Réglages : au plus simple, dans le style des interrupteurs existants de Réglages), un interrupteur « Leçon du jour sur la page Sport », allumé par défaut.
- Coupé : plus aucune carte de leçon proposée ; la liste des leçons reste consultable. Rallumé : la carte revient au prochain jour d'ouverture, comme aujourd'hui.
- Le réglage est par appareil (comme l'état actuel des tutoriels) et passe par `src/platform/storage.ts` (règle 12), jamais `localStorage` en direct. Logique dans `tutorials/tutorials.ts` (calcul pur testé), pas dans le composant.
- Facultatif mais utile : sur la carte du jour, un petit lien « Ne plus proposer » qui coupe le même réglage. Ne le faire que s'il tient sans encombrer la carte.

## Décisions à suivre

`docs/DECISIONS.md` §11 (Réglages et accueil, tutoriels l. 180 environ, accueil à photo d'en-tête) et §9 (Profil). La passe de doc les mettra à jour après validation : ne pas toucher à `docs/`.

## Vérifications

`node outils/verif.mjs --rapide` ; le cliquet des styles en ligne (`inlineStyles.test.ts`) : pas de nouveau style en ligne, sauf le `backgroundImage` déplacé. Banc à rejouer par l'orchestrateur : scripts qui lisent l'accueil, le Profil et Réglages (à nommer dans le rapport).

## À essayer au téléphone

Rien de critique : le banc relève la disposition.
