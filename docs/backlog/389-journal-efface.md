# 389 · Aucun journal effacé sans que sa trace soit rangée

## Constat (30/12, relecture du 377 A, relu dans le code, jamais observé)
- L'application du téléphone est tuée en route ; son journal attend. Une synchronisation copie sur le téléphone la session de la montre partie à la même seconde. À la reprise, `addGpx` (`src/hooks/sessionLibrary/addSession.ts`) répond « déjà là » d'après le seul début, garde le GPX de la montre, puis `rangePendingSession` (`src/hooks/recorder/pending.ts`) efface le journal et la capture : la trace du téléphone est perdue.
- À vérifier : que la synchronisation, par câble ou sans fil, passe pendant qu'un journal attend (seule garde vue : `phoneRecording`, un enregistrement en cours).

## Voulu
- Un enregistrement n'est dit « déjà là » que si c'est bien la même trace ; sinon rien n'est effacé, la trace du téléphone est rangée, et les règles montre et téléphone (lots 296, 341, 377 A) s'appliquent ensuite.
- Un vrai doublon (application tuée entre le GPX et sa fiche, journal rejoué) garde le comportement actuel.

## Second point, même cause (deux sessions au même début)
Téléphone lu d'abord et arrêté tôt, montre complète partie à la même seconde : la trace de la montre est rangée dans `montre/`, mais « Prendre celle de la montre » n'est pas proposé (`watchTake.ts:48`), alors que DECISIONS §8 promet ce bouton. À faire si c'est possible sans changer le format des fiches ni le protocole ; sinon, le dire. Corriger aussi le commentaire de `classifyWatchSpan`, faux dans ce cas.
