# 363 et 364 : les timers sur la montre

## Tel que noté (26/12)

« il faut que les timer que je cree ou efface dans le pc ou le tel, aille sur les 2 autres support dont montre avec une synchro bluethoo si possible sinon filaire, je sais pas trop comment proceder. la sur la montre il ny a que le 10-10 20-20 et 30-30 je crois et il doit pouvoir en avoire plus »

## Aujourd'hui (vérifié le 26/12)

- PC et téléphone : les deux listes (`intervalPresets`, `timerPresets`) passent par la synchronisation, retraits compris (`src/settings/settingsMerge.ts`). Mémoire du PC du 26/12 : listes identiques, 5 séances de fractionné et 3 timers, « 20x30-30 » bien retirée des deux.
- Téléphone vers montre : par Bluetooth, message « cfg » (`watchSettingsMessage`, `src/recording/watchTimer.ts`), envoyé quand la montre le demande à son ouverture ou quand les réglages changent, Tracker vivant sur le téléphone (`src/hooks/watchTimer.ts`). Au plus 12 séances (la montre en accepte 15).
- Seule la liste du fractionné est envoyée : les timers de la page Timer ne partent jamais.
- La montre montrerait encore trois séances « 20 × » (dit de mémoire par l'utilisateur) : liste ancienne gardée, cause non trouvée. À établir d'abord : ouvrir Tracker sur le téléphone puis sur la montre, attendre 20 s, rouvrir le menu ; sinon lire le journal (`montre/source/commun/Liaison.mc`, `recevoirReglages`).

## Voulu

La même liste sur le PC, le téléphone et la montre. Rien à créer depuis la montre n'a été demandé. PC vers montre : par le téléphone (pas de liaison directe à prévoir).

Réponse du 26/12 sur les timers de la page Timer : « je veux surtout pouvoir choisir les timer sur la montre au besoin ».
