import { errorMessage } from '../../core/basics';
import { ROUTES_DIR, SESSIONS_DIR } from '../../library/folderLayout';
import { dedupeSessions, isOtherTrack, parseRecordWithRaw, recordFileName, type LibrarySession } from '../../library/record';
import { routeRestorePlan, sessionRestorePlan, trashFilePath, trashGroupOf, type TrashEntry } from '../../library/trash';
import { copyFromTrash, dropTrashEntries, emptyTrash, releaseTrashEntries } from '../../library/trashFolder';
import { replacedByPhone } from '../../library/watchIntake';
import type { MemoryFolder } from '../../platform/memoryFolder';
import { rereadLibrary } from './lifecycle';
import { findSessionAt, lib } from './memory';
import { holdTrashDuring, reloadTrash, trashFolderOf, trashStore } from './trash';
import { completeFromTrash } from './trashSettle';

/**
 * Gestes de Réglages › Mémoire sur la corbeille de l'appareil (programme Windows ou téléphone) : restaurer une ligne,
 * la supprimer définitivement, vider la corbeille. Chacun rend la phrase à montrer, ou lève avec elle. « Supprimer
 * définitivement » et « Vider » ne valent que pour l'appareil où on les fait. Les sessions revenues d'elles-mêmes se
 * règlent à part (`trashSettle.ts`).
 */

/** Le dossier de la corbeille, à appeler dans un geste tenu (`holdTrashDuring`) : il n'en croise aucun autre. */
const openTrash = async (): Promise<MemoryFolder> => {
  await lib.opening;
  const f = trashFolderOf(lib.folder);
  if (!f) throw new Error("La corbeille n'est pas ouverte : le dossier mémoire ne répond pas.");
  return f;
};

/**
 * Vrai si l'entrée est une autre trace que celles de la mémoire au même instant (`isOtherTrack`, lot 389), et que la liste
 * la montrerait à leur place : supprimée seule, elle revient seule, à côté d'elles. Fiche illisible : faux.
 */
const shownBeside = async (f: MemoryFolder, entry: TrashEntry): Promise<boolean> => {
  const text = await f.readText(trashFilePath(entry.dir, recordFileName(entry.main))).catch(() => null);
  const parts = text === null ? null : parseRecordWithRaw(text)?.parts;
  if (!parts?.summary) return false;
  const back: LibrarySession = { file: entry.main, record: { ...parts, summary: parts.summary }, readOnly: false, warning: null };
  const here = lib.all.filter((s) => s.record.summary.startMs === entry.startMs);
  // Une sortie de la montre que le téléphone a prise, en plusieurs sessions peut-être : sa place est à la corbeille.
  const spans = lib.all.map(({ record: { summary, source, sport } }) => ({ startMs: summary.startMs, endMs: summary.endMs, source, sport }));
  if (parts.source === 'import' && replacedByPhone(parts.summary, spans)) return false;
  return here.every((s) => isOtherTrack(s.record, back.record)) && dedupeSessions([...here, back]).kept[0] === back;
};

/**
 * « Restaurer » une ligne de la corbeille (`groupedTrashEntries`) : la session revient dans `sessions/` (capteurs,
 * fiche, GPX en dernier, sous un nom libre), la mémoire est relue, puis chaque autre entrée de la ligne (la même
 * session supprimée une autre fois) complète sa fiche et ses capteurs sans rien écraser, et la ligne quitte la
 * corbeille ; déjà revenue, elle n'est que complétée. Une entrée qui ne peut pas compléter reste dans la corbeille, de
 * même qu'une autre trace du même départ, supprimée avec elle (`releaseTrashEntries`, lot 391).
 * Un itinéraire revient dans `itineraires/` sous une base libre. Rend la phrase du compte rendu ; lève en clair.
 */
export const restoreFromTrash = (entry: TrashEntry): Promise<string> => holdTrashDuring(() => restoreLine(entry));

const restoreLine = async (entry: TrashEntry): Promise<string> => {
  const f = await openTrash();
  try {
    if (entry.kind === 'itineraire') {
      const plan = routeRestorePlan(entry, (await f.list(ROUTES_DIR)).map((e) => e.name));
      await copyFromTrash(f, plan.copies);
      await dropTrashEntries(f, [entry.dir]);
      return `« ${entry.name} » est revenu dans les itinéraires.`;
    }
    const startMs = entry.startMs;
    if (startMs === null) throw new Error('entrée de corbeille sans instant de départ.');
    // Première lecture du dossier en cours : la session n'est peut-être pas encore publiée.
    if (!findSessionAt(startMs) && lib.scanCompletion) await lib.scanCompletion.then(() => undefined, () => undefined);
    const [first, ...others] = trashGroupOf(trashStore.get().entries, entry).entries;
    let message: string;
    const done: string[] = [];
    if (findSessionAt(startMs) && !(await shownBeside(f, first))) {
      const completion = await completeFromTrash(f, first);
      message = completion.message;
      if (completion.merged) done.push(first.dir);
    } else {
      const plan = sessionRestorePlan(first, (await f.list(SESSIONS_DIR)).map((e) => e.name));
      await copyFromTrash(f, plan.copies);
      await rereadLibrary();
      message = `« ${first.name} » est revenue dans la mémoire.`;
      done.push(first.dir);
    }
    for (const other of others) {
      // Seule une copie fondue sans reste part avec la ligne : une autre trace du même instant, une copie illisible
      // ou qui n'a pas pu tout donner reste dans la corbeille, rien n'est perdu. Sans la session publiée dans la
      // mémoire, la copie y entrerait comme une seconde session : elle attend.
      const completion = findSessionAt(startMs) ? await completeFromTrash(f, other).catch(() => null) : null;
      if (completion?.merged) done.push(other.dir);
    }
    const otherTracks = await releaseTrashEntries(f, done);
    if (done.length < others.length + 1) return `${message} Une autre copie de cette session reste dans la corbeille : elle n'a pas pu compléter sa fiche.`;
    return otherTracks.length === 0 ? message : `${message} L'autre trace du même départ reste dans la corbeille.`;
  } catch (err) {
    throw new Error(`Restauration impossible : ${errorMessage(err, 'erreur inconnue')}`);
  } finally {
    await reloadTrash();
  }
};

/** « Supprimer définitivement » la ligne qui tient `entry`, toutes ses entrées : l'index d'abord, puis leurs fichiers. */
export const deleteFromTrash = (entry: TrashEntry): Promise<void> => holdTrashDuring(async () => {
  const f = await openTrash();
  try {
    await dropTrashEntries(f, trashGroupOf(trashStore.get().entries, entry).entries.map((e) => e.dir));
  } finally {
    await reloadTrash();
  }
});

/** « Vider la corbeille ». */
export const emptyWholeTrash = (): Promise<void> => holdTrashDuring(async () => {
  const f = await openTrash();
  try {
    await emptyTrash(f);
  } finally {
    await reloadTrash();
  }
});
