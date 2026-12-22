import { errorMessage } from '../../core/basics';
import { recordingJournal } from '../../platform/files';
import { journalBeltLine, journalGpsLine, type JournalBeltEvent, type JournalGpsEvent } from '../../recording/journal';
import { rec } from './session';
import { setAlert } from './store';

/** Écriture du journal de l'enregistrement, par paquets et dans l'ordre ; la file d'écriture vit d'une sortie à l'autre. */

/** Écritures du journal, enchaînées pour qu'elles arrivent dans l'ordre. */
let writes: Promise<void> = Promise.resolve();

const enqueueWrite = (write: () => Promise<void>): Promise<void> => {
  writes = writes.then(write).catch((err) => {
    setAlert('write', `Écriture du journal impossible : ${errorMessage(err, 'erreur inconnue')}`);
  });
  return writes;
};

/**
 * Écrit les lignes en attente, prises au moment de l'écriture (pas de
 * l'appel) : des écritures enchaînées gardent l'ordre. Une écriture qui échoue
 * remet ses lignes en tête du tampon, pour l'écriture suivante ; un saut de
 * ligne les précède, au cas où une ligne aurait été écrite à moitié.
 */
export const flushJournal = (): Promise<void> => {
  if (rec.pendingLines === '') return writes;
  return enqueueWrite(async () => {
    const lines = rec.pendingLines;
    if (lines === '') return;
    rec.pendingLines = '';
    try {
      await recordingJournal.append(lines);
    } catch (err) {
      rec.pendingLines = '\n' + lines + rec.pendingLines;
      throw err;
    }
  });
};

/** Écrit une ligne du GPS au journal, tout de suite. */
export const journalGps = (what: JournalGpsEvent): void => {
  rec.pendingLines += journalGpsLine(Date.now(), what);
  void flushJournal();
};

/** Écrit une ligne de la ceinture au journal, tout de suite. */
export const journalBelt = (what: JournalBeltEvent): void => {
  rec.pendingLines += journalBeltLine(Date.now(), what);
  void flushJournal();
};
