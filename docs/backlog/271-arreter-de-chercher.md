# 271 : « Arrêter de chercher » absent, ceinture éteinte au départ

## Vu par l'utilisateur (essai 184, 29/11, APK 1.0.53)

Essai prévu : à la maison, ceinture sur soi, départ ceinture éteinte, puis « Réessayer » une fois rallumée ; puis « Arrêter de chercher » et « Reprendre la ceinture » en route, et Pause pendant la recherche.
Rapport : ceinture rallumée, elle se reconnecte seule avant même qu'il touche « Réessayer » (voulu : le téléphone la cherche en continu). Mais **ceinture laissée éteinte, enregistrement démarré, pas de bouton « Arrêter de chercher »**. Activité non précisée (si c'était la muscu, c'est voulu : `beltRetryOffer` n'offre que « Réessayer » sans positions).

## Où

- `src/recording/recordingRetry.ts` : `beltRetryOffer` (règles des boutons), `beltRetryUnderAlert`, `warmupRetryShown` (avant le départ).
- `src/pages/RecordingPage.tsx` : rangée des boutons (vers les lignes 557-590), et où elle est posée (sous la tuile BPM, sous l'alerte rouge) ; le bouton « Réessayer » d'avant le départ (vers la ligne 1142).
- `src/hooks/useRecorder.ts` : état de la ceinture tenue (`heartRate`), `beltAside`, départ avec une ceinture qui n'a pas répondu (lot 232).

## À faire

1. Reproduire par les tests (`useRecorder.test.ts`, `recordingRetry.test.ts`) le cas de l'essai : activité à positions (course), ceinture cochée et éteinte, départ ; état de la ceinture pendant les premières minutes (`connecting`, `searching`, `off`, `failed`, ou pas de ceinture tenue du tout, `heartRate === null` avec `beltAside` nul ?), et ce que la page montre réellement (la rangée est-elle posée quand la tuile BPM est vide ou masquée ?).
2. Corriger pour que « Réessayer » et « Arrêter de chercher » soient à l'écran tant que la ceinture de la session n'est pas jointe, quelle que soit la façon dont elle a manqué au départ ; muscu et FC de nuit inchangés (« Réessayer » seul).
3. Si le code montre que le bouton paraît déjà dans tous les cas d'une activité à positions, le dire avec la preuve (test) : alors l'essai a dû se faire en muscu et rien n'est à corriger.
