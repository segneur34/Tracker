# 361 · La question « quels réglages garder ? » seulement pour les Réglages

## Tel que noté (26/12)

« Actuellement quand on synchronise PC et tel, si on a juste changé un détail dans une session ça demande si on veut garder les réglages de l'un ou l'autre, il faut que ce message apparaisse que quand on change des réglages pour toutes les sessions (dans les paramètres). »

## Aujourd'hui (lu dans le code)

- Le message est le bandeau « Garder les miens » / « Prendre ceux de … » (`SettingsFiles.tsx`, `deviceSettings.ts`, `settingsToOffer` dans `library/settingsFile.ts`). Il ne compare pas les sessions : il compare tout ce qui voyage dans le fichier de réglages de l'appareil (réglages des activités, listes de matériel, séances gardées, profil), d'où que vienne le changement.
- Au moins deux gestes faits depuis une session écrivent dans ces réglages : une pièce ajoutée à la liste de matériel (`SessionNotesPanel.tsx`, `addGearItem`) et la case « Zones » du graphe du cœur (`hrZoneLines`). Lequel a déclenché le message chez l'utilisateur n'est pas établi : à lui demander, et à reproduire avant de corriger.

## Voulu

- Le message seulement quand les réglages changés dans Réglages diffèrent d'un appareil à l'autre.
- Les changements faits ailleurs (depuis une session) passent sur l'autre appareil sans question (réponse du 26/12).

## À voir au plan

- Faire l'inventaire de tout ce qui écrit dans les réglages hors de la page Réglages ; les séances du compteur et le profil (saisi sur la page Profil) n'étaient pas nommés dans la question : le dire à l'utilisateur avant de coder.
- Fondre une liste sans faire revenir ce qui a été retiré de l'autre côté.
- Lot à synchronisation : relecture obligatoire.

## Détail de l'utilisateur (26/12)

« Le vent, la couleur de la trace, les équipements, je sais plus, peut-être une note. »

D'après le code, le vent, la couleur de la trace et les notes restent dans la fiche de la session ; seul l'équipement ajouté à la liste écrit dans les réglages. Au plan : reproduire les quatre cas ; si le vent, la couleur ou une note font aussi paraître le message, chercher une autre cause (ancienne différence jamais répondue, réglage écrit à l'ouverture d'une session).

## Limites connues (26/12)

- Le temps que les deux appareils soient à jour seulement : une pièce retirée ou renommée sur un appareil encore en 1.1.21 peut revenir ou garder deux noms ; une séance modifiée en 1.1.21 laisse une copie ; le même champ du profil changé des deux côtés garde la saisie de l'appareil à jour.
- Au-delà de 30 séances gardées, le surplus reste sur l'autre appareil. L'ordre des pièces et des séances peut différer.
