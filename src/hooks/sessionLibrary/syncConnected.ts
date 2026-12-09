import { useSyncExternalStore } from 'react';
import {
  syncClickPlan, syncNeedsPhoneProbe, syncReadsWatch, syncWatchNoticeText, syncWatchNoticeTrouble, type SyncChoice, type SyncWatchReading,
} from '../../library/syncChoice';
import { watchRereadAvailable } from '../../platform/watchCable';
import { createStore } from '../createStore';
import { phoneLinkedNow, phoneSyncStep } from './phoneSync';
import { libraryState, setState } from './store';
import { rereadWatchNow } from './watchPlug';

/**
 * « Synchroniser » de la barre du haut du programme Windows, en bouton à flèche (lot 304) : le bouton traite tout ce qui
 * est relié, la flèche propose « Téléphone seulement » et « Montre seulement ». Ce que fait chaque choix est décidé par
 * `library/syncChoice.ts` ; ici, la montre est relue (`rereadWatchNow`, question comprise), le téléphone relié est
 * demandé, puis la fenêtre du téléphone s'ouvre (`openPhone`, celle de `PhoneSyncButton`) et une phrase est dite dans
 * un bandeau. La montre passe d'abord : ses nouvelles sessions partent vers le téléphone dans la même synchronisation.
 * Un clic pendant la lecture de la montre ne relance rien.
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
