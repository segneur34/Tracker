# 390 · Sortie arrêtée sans aucune position GPS : garder ce qui a été mesuré

## Constat (30/12, relu dans le code)
`buildPendingSession` (`src/hooks/recorder/pending.ts`) : pour une activité à positions, moins de deux positions rend `null`, puis le journal, les positions du service et la capture sont effacés. Cœur de la ceinture, répétitions du compteur et notes partent avec, sans un mot.

## Voulu
- Rien de mesuré n'est effacé sans que l'utilisateur le demande.
- S'il y a quelque chose à garder (au moins une mesure de cœur, une séance du compteur commencée, une note, ou un test), la sortie est rangée sans trace, par le chemin qui existe pour la muscu (`buildHeartRateGpx`, points à l'heure), avec sa durée, son cœur, ses répétitions et ses notes, et l'écran de fin le dit : aucune position reçue, rangée sans trace ni distance.
- Rien de mesuré : comme aujourd'hui, rien n'est rangé, mais l'écran le dit.
- « Démarrer » puis « Finir » aussitôt : comme aujourd'hui, sans message inquiétant.
- Choix par défaut de Claude, à dire à l'utilisateur : la sortie est rangée là où l'application sait déjà montrer une session sans trace (calcul de la muscu, famille Entraînement), son nom gardant celui de l'activité d'origine (« Course » et la date), sauf si une page d'analyse à positions sait l'ouvrir sans erreur.

## À vérifier d'abord
- Si le cœur reçu sans position est gardé quelque part (journal, `recorded.heart`) pour une activité à positions ; sinon le garder au journal à l'arrivée, sans changer une sortie normale.
- La reprise après coupure (`recovery.ts`, `resume.ts`) et les journaux mis de côté passent par la même règle ; un journal d'une ancienne version se lit encore.
