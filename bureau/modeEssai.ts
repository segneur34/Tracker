// Mode d'essai de la coquille, et avec lui toutes les variables `TRACKER_*` (mode d'essai, profil, dossier servi,
// téléphone d'essai, sans-fil d'essai…) : permis hors emballage (Electron lancé sur `bureau/dist`) et dans le
// programme qui porte le marqueur `trackerEssai` dans son package.json (posé par `node outils/bureau.mjs`, pour
// l'essai comme pour `--exe`). Ce package.json est dans l'archive de la coquille, la seule que le programme accepte de
// charger (fusible `OnlyLoadAppFromAsar`) : le marqueur ne s'ajoute pas à un programme sans le reconstruire. Le futur
// installeur (lot 249) fabriquera un programme sans marqueur, qui ignorera toutes ces variables.

/** Ce que la coquille lit de son package.json, écrit par l'emballage. */
export type PaquetDeLaCoquille = { trackerVersion?: string; trackerEssai?: unknown }

/** Variables propres à la coquille, quelle que soit la casse de leur nom (Windows l'ignore). */
const VARIABLE_DE_LA_COQUILLE = /^TRACKER_/i

/** Vrai si le mode d'essai est permis : hors emballage, ou programme emballé qui porte le marqueur d'essai. */
export function essaiPermis({ emballe, paquet }: { emballe: boolean; paquet: PaquetDeLaCoquille | null }): boolean {
  return !emballe || paquet?.trackerEssai === true
}

/**
 * Variables d'environnement que la coquille lit : `env` tel quel si le mode d'essai est permis, sinon une copie sans
 * aucune variable `TRACKER_*`.
 */
export function environnementDeLaCoquille(env: NodeJS.ProcessEnv, permis: boolean): NodeJS.ProcessEnv {
  if (permis) return env
  return Object.fromEntries(Object.entries(env).filter(([nom]) => !VARIABLE_DE_LA_COQUILLE.test(nom)))
}
