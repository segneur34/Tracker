# 387 · Montre : dire quand elle n'enregistre pas vraiment

## Constat (30/12, agent du lot 385, relu dans le code)
- `montre/source/commun/Enregistreur.mc`, `demarrer()` et `relancer()` : le résultat de `session.start()` n'est pas lu. Un départ ou une reprise refusés s'affichent comme en cours.
- `montre/source/commun/EcranVitesse.mc`, `EcranDonnees.dessiner` : « Général », « VMG » et « Pumping » ne lisent que l'état de l'application, jamais `enregistreVraiment()`. Si la montre arrête elle-même la session, la vitesse et la distance continuent ; seule la durée se fige. Seul l'écran « Timer » le dit.

Jamais observé en vrai ; ce n'est pas la cause du 29/12 (n° 385, appui sur le bouton). Des forums citent une pause automatique imposée sur fēnix 8 et FR570 (`docs/montre/PIEGES.md`), pas sur l'Instinct 3.

## Voulu
Jamais une montre qui a l'air d'enregistrer sans le faire : elle relance d'elle-même l'enregistrement si possible, sinon le dit sur tous les écrans, avec une vibration.

## À voir au lot
- Au simulateur, « n'enregistre pas » est apparu par moments juste après un départ (avant comme après le 385) : laisser quelques secondes avant d'alerter, sinon fausse alerte à chaque départ.
- Réutiliser le bandeau commun (`dessinerPause`, `dessinerGpsPerdu`) et le signe d'`EcranPause.mc`, sans doublon.
- Ne jamais relancer une session mise en pause exprès, ni en fin de session.
