/**
 * Noms bruts du dossier mémoire et suffixes des écritures en cours : le seul endroit où ils s'écrivent dans `src/`.
 * `platform/` ne peut importer que `core/`, `library/` le lit d'ici (réexporté par `library/folderLayout.ts`,
 * `remoteTemps.ts` et `pendingTemps.ts`). La coquille du programme Windows (`bureau/`) et le Java d'Android en gardent
 * chacun une copie, comparée à celle-ci par `platform/nativeConstants.test.ts`.
 */

/** Marqueur à la racine de la mémoire. */
export const MARKER_FILE = 'tracker.json';

export const SESSIONS_DIR = 'sessions';
export const ROUTES_DIR = 'itineraires';
/** Journaux d'enregistrement illisibles, rendus à l'utilisateur (lot 232) ; l'application ne les relit pas. */
export const JOURNALS_DIR = 'journaux';
export const SETTINGS_DIR = 'reglages';
/** Corbeille à la racine de la mémoire (`library/trash.ts`). */
export const TRASH_DIR = 'corbeille';
/** Dossier de la synchronisation entre appareils (`library/syncBase.ts`). */
export const SYNC_DIR = 'synchro';
/** Traces de la montre des sorties que le téléphone a enregistrées aussi, sur l'ordinateur seul (`library/watchTraces.ts`). */
export const WATCH_DIR = 'montre';

/**
 * Sous-dossiers d'une mémoire, qu'on ne prend jamais pour la mémoire elle-même (`platform/memoryFolder.ts`,
 * `isMemorySubfolder`). Les sept, `reglages`, `corbeille`, `synchro` et `montre` compris : un dossier désigné par erreur
 * sous l'un de ces noms créerait une mémoire neuve un niveau trop bas.
 */
export const MEMORY_SUBFOLDERS: readonly string[] = [SESSIONS_DIR, ROUTES_DIR, JOURNALS_DIR, SETTINGS_DIR, TRASH_DIR, SYNC_DIR, WATCH_DIR];

/** Suffixe du fichier écrit par le téléphone à côté de celui qu'il remplace (`library/remoteTemps.ts`). */
export const REPLACE_SUFFIX = '.tracker-tmp';

/** Suffixe d'un fichier neuf du téléphone, et de toute écriture du câble, le temps de l'écrire. */
export const NEW_SUFFIX = '.tracker-new';

/** Suffixe d'un fichier du dossier privé le temps de l'écrire : seul un fichier complet porte son nom. */
export const PRIVATE_TEMP_SUFFIX = '.tmp';

/** Suffixes d'une écriture en cours ou interrompue, dans la mémoire du téléphone comme dans le dossier privé. */
export const TEMP_SUFFIXES: readonly string[] = [REPLACE_SUFFIX, NEW_SUFFIX, PRIVATE_TEMP_SUFFIX];

/**
 * Le suffixe d'écriture en cours que porte ce nom (casse indifférente, jamais le nom entier), `undefined` sinon.
 * Les lecteurs de la mémoire et de la remise à zéro comparent en minuscules, les noms de l'application étant écrits
 * ainsi.
 */
export const tempSuffixOf = (name: string): string | undefined => {
  const lower = name.toLowerCase();
  return TEMP_SUFFIXES.find((suffix) => lower.length > suffix.length && lower.endsWith(suffix));
};
