// Blocs recopiés que le détecteur (`clones.mjs`) ne compte pas : une paire de fichiers, une raison.
//
// `a` et `b` sont des chemins du dépôt (un chemin qui finit par `/` désigne tout le dossier) ; la paire vaut dans les
// deux sens, et `a` = `b` écarte les blocs répétés à l'intérieur d'un même fichier. Une entrée sans raison vraie n'a
// pas sa place : un doublon à retirer se retire, il ne s'écarte pas. Aucun doublon de `src/` n'est écarté par
// commodité : seuls restent des données répétitives ou des copies gelées à dessein.

export const ECARTES = [
  { a: 'src/tutorials/lessons.ts', b: 'src/tutorials/lessons.ts', raison: 'données : les leçons du guide ont la même forme (titres, étapes, ancres), à lire une à une' },
  { a: 'src/core/sportProfiles.ts', b: 'src/core/sportProfiles.ts', raison: 'données : les profils de support ont les mêmes champs, valeurs différentes' },
  { a: 'src/core/gpxParser.ts', b: 'src/test/gpxParser.legacy.ts', raison: "copie gelée voulue : le lecteur d'avant, gardé pour prouver que le nouveau rend les mêmes données" },
  { a: 'src/core/storageKeys.ts', b: 'src/library/resetPlan.ts', raison: "données : chaque clé de l'appareil et son classement à la remise à zéro, la même liste par construction (un essai l'exige)" },
]
