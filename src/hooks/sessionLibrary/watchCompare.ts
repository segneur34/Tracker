import { errorMessage } from '../../core/basics';
import { WATCH_DIR } from '../../core/folderNames';
import { watchTracesToCompare } from '../../library/watchComparison';
import type { WatchMemorySpan } from '../../library/watchIntake';
import { watchTracePath, watchTracesIn, type WatchTrace } from '../../library/watchTraces';
import { lib } from './memory';

/**
 * Traces de la montre lues pour la session ouverte (lot 296, étape 3, `useWatchCompare`) : lecture seule, rien n'est
 * jamais écrit d'ici. Les noms d'abord, d'un seul listage ; les textes seulement quand l'utilisateur les demande.
 */

/** Les traces de `montre/` à comparer à une session, par leurs seuls noms ; aucune sans mémoire. Ne lève pas. */
export const listSessionWatchTraces = async (session: WatchMemorySpan, minOverlapS: number): Promise<WatchTrace[]> => {
  if (!lib.folder) return [];
  try {
    return watchTracesToCompare(session, watchTracesIn(await lib.folder.list(WATCH_DIR)), minOverlapS);
  } catch (err) {
    console.warn(`Montre : traces non listées (${errorMessage(err, 'erreur inconnue')})`);
    return [];
  }
};

/** Le GPX de ces traces, dans leur ordre ; `null` pour une trace disparue ou qui ne s'ouvre pas. Ne lève pas. */
export const readSessionWatchTraces = (traces: readonly WatchTrace[]): Promise<(string | null)[]> =>
  Promise.all(traces.map(({ name }) => lib.folder?.readText(watchTracePath(name)).catch(() => null) ?? null));
