import { errorMessage } from '../../core/basics';
import { sessionPath } from '../../library/folderLayout';
import { otherPhones, watchDuplicatesOf, watchWithdrawnNotice, type WatchMemorySpan } from '../../library/watchIntake';
import { withWatchOffers } from '../../library/watchTake';
import { watchIntervalsOf } from '../../library/watchTraces';
import { sessionDraftStore } from '../sessionDraftStore';
import { canImportSessions } from './importer';
import { findSession, lib, libraryReady } from './memory';
import { carryIntervals, carrySessionEdits } from './recordWrites';
import { removeSession } from './sessionRecords';
import { libraryState, setState } from './store';
import { keepWatchImports, watchImports } from './watchPlug';
import { watchGiftCount } from './watchHeart';
import { fileWatchTrace, sessionSpans, settleWatchTraces, watchOffersOf, watchTracesSettled } from './watchTraces';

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
 * - Ce qu'on y a saisi (nom, notes, lieu corrigé, vent ou vagues) est ensuite reporté sur la session du téléphone qui en
 *   couvre le plus, là où elle n'a rien, et sa fiche écrite (`carrySessionEdits`, lot 341) ; sinon la session reste, de même.
 *   Les répétitions de son timer vont à chaque session du téléphone qu'elle touche, si celle-ci n'en a aucune (355).
 * - Tant que l'une ou l'autre a un brouillon, la session n'est pas retirée : elle l'est à la synchronisation suivante.
 * - Une session retirée, ou qui n'est plus dans la mémoire, est oubliée : restaurée de la corbeille, elle reste.
 * - Une mémoire fermée ou en lecture seule : rien.
 */

let noticeCount = 0;

/** Le GPX de cette session si sa trace est dans `montre/`, rangée à l'instant ou déjà là ; `null` sinon. */
const filedGpx = async (file: string): Promise<string | null> => {
  const f = lib.folder;
  const session = findSession(file);
  if (!f || !session) return null;
  const gpx = await f.readText(sessionPath(file)).catch(() => null);
  return gpx !== null && await fileWatchTrace(f, session.record.summary, gpx) && lib.folder === f ? gpx : null;
};

const withdraw = async (): Promise<number> => {
  if (watchImports().length === 0) return 0;
  await libraryReady();
  if (!canImportSessions(libraryState())) return 0;
  const plan = watchDuplicatesOf(watchImports(), sessionSpans());
  const settled = new Set(plan.gone);
  const withdrawn: WatchMemorySpan[] = [];
  for (const { file, startMs, phoneFile } of plan.withdraw) {
    // Son début et sa fin, ceux de sa trace rangée ; lus avant qu'elle ne parte.
    const span = { startMs, endMs: findSession(file)?.record.summary.endMs ?? startMs };
    const beingEdited = (...others: string[]): boolean => [file, phoneFile, ...others].some((one) => sessionDraftStore.get(one) !== null);
    if (beingEdited()) continue;
    const gpx = await filedGpx(file);
    if (gpx === null) continue;
    const intervals = watchIntervalsOf(gpx);
    // Une sortie coupée au téléphone : ses autres sessions reçoivent aussi leurs répétitions. Une fiche en lecture seule ne retient rien.
    const others = intervals.length === 0 ? [] : otherPhones(span, sessionSpans(), phoneFile).map((s) => s.file).filter((one) => !findSession(one)?.readOnly);
    // Un brouillon a pu s'ouvrir pendant ces écritures.
    if (beingEdited(...others) || !(await carrySessionEdits(file, phoneFile, intervals))) continue;
    let carried = true;
    for (const other of others) carried = carried && !beingEdited(...others) && await carryIntervals(intervals, other);
    if (!carried || beingEdited(...others)) continue;
    try {
      await removeSession(file);
    } catch (err) {
      console.warn(`Montre : doublon non retiré (${errorMessage(err, 'erreur inconnue')})`);
      continue;
    }
    // Une copie refusée par la corbeille laisse la session (`removeSession` le dit) : retentée la fois suivante.
    if (lib.all.some((s) => s.record.summary.startMs === startMs)) continue;
    withdrawn.push(span);
    settled.add(startMs);
  }
  // Relue : un branchement de la montre a pu en ajouter une pendant les retraits.
  if (settled.size > 0) keepWatchImports(watchImports().filter((startMs) => !settled.has(startMs)));
  if (withdrawn.length > 0) {
    // Celle du téléphone reste ; là où la montre a bien plus, c'est dit, avec de quoi la prendre (lot 341).
    const notices = withWatchOffers(watchWithdrawnNotice(withdrawn.length), withdrawn.length, watchOffersOf(withdrawn))
      .map((said) => ({ id: `montre-doublon-${Date.now()}-${++noticeCount}`, ...said, file: null, trouble: false }));
    setState({ incomingNotices: [...libraryState().incomingNotices, ...notices] });
  }
  return withdrawn.length;
};

/**
 * Retire les sessions de la montre que le téléphone avait aussi enregistrées ; rend combien sont parties. Les FIT en
 * attente que le téléphone vient de couvrir rangent ensuite leur trace : c'est `watchGiftsSince` qui l'attend.
 * Ne lève pas.
 */
export const withdrawWatchDuplicates = async (): Promise<number> => {
  const withdrawn = await withdraw();
  void settleWatchTraces();
  return withdrawn;
};

/** Attente la plus longue de la FC de la montre : un calcul de fond resté sans réponse n'est relancé qu'au bout de 60 s (`FOND_JOB_TIMEOUT_MS`). */
export const WATCH_GIFTS_WAIT_MS = 90_000;

/**
 * Attend le passage des traces de la montre en route (lancé par `withdrawWatchDuplicates`), au plus `limitMs`, et rend
 * vrai si une fiche a été écrite depuis `before` (`watchGiftCount`) : la FC, posée après la passe qui a apporté la
 * session du téléphone, ne partait sinon qu'à la synchronisation suivante (wing du 25/12). Ne lève pas.
 */
export const watchGiftsSince = async (before: number, limitMs: number = WATCH_GIFTS_WAIT_MS): Promise<boolean> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => { timer = setTimeout(resolve, limitMs); });
  await Promise.race([watchTracesSettled().catch(() => undefined), limit]);
  clearTimeout(timer);
  return watchGiftCount() > before;
};

export { watchGiftCount };
