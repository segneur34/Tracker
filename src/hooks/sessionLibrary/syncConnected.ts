import { useSyncExternalStore } from 'react';
import {
  WATCH_PHONE_LATER_TEXT, syncClickPlan, syncNeedsPhoneProbe, syncReadsWatch, syncWatchNoticeText, syncWatchNoticeTrouble, watchPlugNeedsProbe,
  watchPlugSyncPlan, type SyncChoice, type SyncWatchReading, type WatchPlugMoment,
} from '../../library/syncChoice';
import { noteJournal } from '../../platform/desktopBridge';
import { writesSuspended } from '../../platform/storage';
import { watchRereadAvailable } from '../../platform/watchCable';
import { createStore } from '../createStore';
import { phoneKnownNow, phoneLinkNow, phoneLinkedNow, phoneSyncStep } from './phoneSync';
import { libraryState, setState } from './store';
import { onWatchPlugImported, rereadWatchNow } from './watchPlug';

/**
 * « Synchroniser » de la barre du haut du programme Windows, en bouton à flèche (lot 304) : le bouton traite tout ce qui
 * est relié, la flèche propose « Téléphone seulement » et « Montre seulement ». Ce que fait chaque choix est décidé par
 * `library/syncChoice.ts` ; ici, la montre est relue (`rereadWatchNow`, question comprise), le téléphone relié est
 * demandé, puis la fenêtre du téléphone s'ouvre (`openPhone`, celle de `PhoneSyncButton`) et une phrase est dite dans
 * un bandeau. La montre passe d'abord : ses nouvelles sessions partent vers le téléphone dans la même synchronisation.
 * Un clic pendant la lecture de la montre ne relance rien.
 *
 * Sans clic (lot 297) : la montre branchée dont l'import a rangé au moins une session enchaîne la même fenêtre du
 * téléphone (`startWatchAutoSync`), si un téléphone est relié ; sinon, s'il en connaît un, une phrase le dit.
 */

const reading = createStore(false);

/** Vrai pendant que le bouton lit la montre (la flèche du bouton tourne). */
export const useWatchRereading = (): boolean => useSyncExternalStore(reading.subscribe, reading.get);

let noticeCount = 0;

const say = (text: string, trouble: boolean): void => {
  const notice = { id: `montre-relue-${Date.now()}-${++noticeCount}`, text, file: null, trouble };
  setState({ incomingNotices: [...libraryState().incomingNotices, notice] });
};

/** Le choix de l'utilisateur, mené à son terme ; `openPhone` ouvre la fenêtre du téléphone (et lance sa synchronisation). */
export const syncConnected = async (choice: SyncChoice, openPhone: () => void): Promise<void> => {
  const step = phoneSyncStep().step;
  const phoneBusy = step !== 'idle' && step !== 'over';
  if (choice !== 'phone' && reading.get()) return;
  const readsWatch = syncReadsWatch(choice, watchRereadAvailable(), phoneBusy);
  if (readsWatch) reading.set(true);
  try {
    const watch: SyncWatchReading = readsWatch ? await rereadWatchNow() : null;
    const linked = syncNeedsPhoneProbe(choice, watch) ? await phoneLinkedNow() : null;
    const plan = syncClickPlan(choice, watch, linked);
    if (plan.notice !== null) say(syncWatchNoticeText(plan.notice), syncWatchNoticeTrouble(plan.notice));
    if (plan.phone) openPhone();
  } finally {
    if (readsWatch) reading.set(false);
  }
};

/** Ce qui se lit à la fin d'un import de branchement ; `importing` forcé : relu après la demande au téléphone. */
const momentOf = (imported: number, ignoreImporting = false): WatchPlugMoment => {
  const step = phoneSyncStep().step;
  return {
    imported,
    clickReading: reading.get(),
    phoneBusy: step !== 'idle' && step !== 'over',
    importing: !ignoreImporting && libraryState().importing,
    writesSuspended: writesSuspended(),
  };
};

/** Une demande au téléphone est en route : un second import fini pendant ce temps ne la double pas. */
let probing = false;

/** La suite d'un import de branchement : la fenêtre du téléphone, une phrase, ou rien. */
const followWatchImport = async (count: number, openPhone: () => void): Promise<void> => {
  if (probing || !watchPlugNeedsProbe(momentOf(count))) return;
  probing = true;
  try {
    const link = await phoneLinkNow();
    const known = link === 'linked' ? null : await phoneKnownNow();
    // Relu après la demande : un clic, une synchronisation ou la remise à zéro a pu partir entre-temps. Un import
    // suivant (autre branchement) ne compte plus : la synchronisation l'attend d'elle-même.
    const plan = watchPlugSyncPlan(watchPlugNeedsProbe(momentOf(count, true)), link, known);
    if (plan === 'sync') {
      noteJournal('Montre : synchronisation avec le téléphone lancée après son import');
      openPhone();
    } else if (plan === 'notice') {
      say(WATCH_PHONE_LATER_TEXT, false);
    }
  } finally {
    probing = false;
  }
};

/**
 * Lance la synchronisation seule après l'import d'une montre branchée (lot 297), posée une fois par la fenêtre du
 * téléphone : `openPhone`, la même que celle du bouton, ouvre la fenêtre et lance la synchronisation (ou rouvre celle
 * en route, sans la doubler). Rien pendant que le bouton lit la montre (il enchaîne lui-même le téléphone), pendant une
 * synchronisation en route, un autre import, ou les écritures suspendues par la remise à zéro. Rend la désinscription.
 */
export const startWatchAutoSync = (openPhone: () => void): (() => void) =>
  onWatchPlugImported((count) => void followWatchImport(count, openPhone).catch((err: unknown) => {
    console.warn('Montre : synchronisation après import non lancée', err);
  }));
