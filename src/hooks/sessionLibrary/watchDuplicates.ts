import { errorMessage } from '../../core/basics';
import { sessionPath } from '../../library/folderLayout';
import { watchDuplicatesOf, watchWithdrawnNotice } from '../../library/watchIntake';
import { sessionDraftStore } from '../sessionDraftStore';
import { canImportSessions } from './importer';
import { findSession, lib, libraryReady } from './memory';
import { removeSession } from './sessionRecords';
import { libraryState, setState } from './store';
import { keepWatchImports, watchImports } from './watchPlug';
import { fileWatchTrace, settleWatchTraces } from './watchTraces';

/**
 * Une sortie enregistrée à la fois par la montre et par le téléphone, dont la montre est arrivée la première (lot 306) :
 * la montre lue avant que la synchronisation ait apporté l'enregistrement du téléphone, sa session a été importée comme
 * nouvelle (`watchPlug.ts` ne compare qu'à la mémoire de l'ordinateur). Après chaque synchronisation, les sessions
 * importées de la montre (`watchImports`) que les enregistrements du téléphone couvrent au moins à moitié
 * (`watchDuplicatesOf`) sont mises à la corbeille de l'ordinateur ; la fenêtre du téléphone fait alors une seconde
 * passe, qui les retire aussi du téléphone (`phoneSync.ts`). Celle du téléphone reste (décision du 04/12). Rien n'est
 * touché sur la montre.
 *
 * - Sa trace est d'abord rangée dans `montre/` et relue (`fileWatchTrace`, lot 296) ; si elle ne l'est pas, la session
 *   reste, et c'est retenté à la synchronisation suivante.
 * - Une session à brouillon n'est pas retirée : elle l'est à la synchronisation suivante.
 * - Une session retirée, ou qui n'est plus dans la mémoire, est oubliée : restaurée de la corbeille, elle reste.
 * - Une mémoire fermée ou en lecture seule : rien.
 */

let noticeCount = 0;

/** Vrai si la trace de cette session est dans `montre/`, rangée à l'instant ou déjà là. */
const traceFiled = async (file: string): Promise<boolean> => {
  const f = lib.folder;
  const session = findSession(file);
  if (!f || !session) return false;
  const gpx = await f.readText(sessionPath(file)).catch(() => null);
  return gpx !== null && await fileWatchTrace(f, session.record.summary, gpx) && lib.folder === f;
};

const withdraw = async (): Promise<number> => {
  if (watchImports().length === 0) return 0;
  await libraryReady();
  if (!canImportSessions(libraryState())) return 0;
  const plan = watchDuplicatesOf(
    watchImports(),
    lib.all.map((s) => ({ file: s.file, source: s.record.source, startMs: s.record.summary.startMs, endMs: s.record.summary.endMs })),
  );
  const settled = new Set(plan.gone);
  let withdrawn = 0;
  for (const { file, startMs } of plan.withdraw) {
    if (sessionDraftStore.get(file) !== null || !(await traceFiled(file))) continue;
    try {
      await removeSession(file);
    } catch (err) {
      console.warn(`Montre : doublon non retiré (${errorMessage(err, 'erreur inconnue')})`);
      continue;
    }
    // Une copie refusée par la corbeille laisse la session (`removeSession` le dit) : retentée la fois suivante.
    if (lib.all.some((s) => s.record.summary.startMs === startMs)) continue;
    withdrawn += 1;
    settled.add(startMs);
  }
  // Relue : un branchement de la montre a pu en ajouter une pendant les retraits.
  if (settled.size > 0) keepWatchImports(watchImports().filter((startMs) => !settled.has(startMs)));
  if (withdrawn > 0) {
    const notice = { id: `montre-doublon-${Date.now()}-${++noticeCount}`, text: watchWithdrawnNotice(withdrawn), file: null, trouble: false };
    setState({ incomingNotices: [...libraryState().incomingNotices, notice] });
  }
  return withdrawn;
};

/**
 * Retire les sessions de la montre que le téléphone avait aussi enregistrées ; rend combien sont parties. Les FIT en
 * attente que le téléphone vient de couvrir rangent ensuite leur trace, sans que la synchronisation qui appelle attende.
 * Ne lève pas.
 */
export const withdrawWatchDuplicates = async (): Promise<number> => {
  const withdrawn = await withdraw();
  void settleWatchTraces();
  return withdrawn;
};
