import { armBeltWatch, armGpsWatch, disarmBeltWatch, disarmGpsWatch, onBeltLost, onGpsLost } from '../../platform/beeper';
import { refreshGpsAssistance } from '../../platform/location';
import { openLocationSettings, readPermissions } from '../../platform/permissions';
import { START_GPS_WATCH, gpsWatchOnExpired, type GpsWatchStep } from '../../recording/gpsWatch';
import { BELT_LOST_ERROR, GPS_LOST_ERROR, NOTIFICATIONS_OFF_WARNING } from '../../recording/recorderAlerts';
import { GPS_RETRY_FEEDBACK_MS } from '../../recording/recordingRetry';
import { journalGps } from './journalWriter';
import { rec } from './session';
import { alertsWith, recordingNow, setAlert, setState, state } from './store';

/**
 * Veilles du GPS et de la ceinture (`recording/gpsWatch.ts`), secours du GPS et avis des notifications refusées. Les
 * écoutes des deux minuteurs sont prises une fois, à la première session, et servent toutes les suivantes.
 */

/** Désabonnement de l'échéance du minuteur ; `null` tant que personne n'y est abonné. */
let offGpsLost: (() => void) | null = null;

/**
 * Applique un pas de la veille : minuteur, et « GPS perdu » posé dans l'alerte ou retiré seul, sans effacer ce
 * qu'elle disait déjà (notifications refusées, capteurs, erreur de la source).
 */
export const applyGpsWatch = (step: GpsWatchStep): void => {
  rec.gpsWatch = step.state;
  if (step.disarm) void disarmGpsWatch().catch(() => {});
  if (step.armMs !== null) void armGpsWatch(step.armMs).catch(() => {});
  if (step.lost) setState({ gpsLost: true, alerts: alertsWith('gps', GPS_LOST_ERROR) });
  else if (step.cleared && state.gpsLost) setState({ gpsLost: false, alerts: alertsWith('gps', null) });
};

/** Échéance du minuteur : revérifiée par la veille (une position a pu la repousser entre-temps). */
const onGpsWatchExpired = (): void => {
  if (!rec.gpsWatchOn || (state.status !== 'starting' && state.status !== 'recording' && state.status !== 'paused')) return;
  applyGpsWatch(gpsWatchOnExpired(rec.gpsWatch, Date.now()));
};

/** Écoute l'échéance du minuteur du GPS, une fois pour toutes. */
export const listenToGpsWatch = (): void => {
  offGpsLost ??= onGpsLost(onGpsWatchExpired);
};

/** Arrête la veille de l'enregistrement : minuteur désarmé, machine remise au départ, « nouvelle tentative… » oublié. */
export const stopGpsWatch = (): void => {
  if (rec.gpsWatchOn) void disarmGpsWatch().catch(() => {});
  rec.gpsWatchOn = false;
  rec.gpsWatch = START_GPS_WATCH;
  if (rec.gpsRetryTimer !== null) clearTimeout(rec.gpsRetryTimer);
  rec.gpsRetryTimer = null;
};

/**
 * « Réessayer » du GPS pendant l'enregistrement (lot 232) : le téléphone recharge ses données d'aide au GPS
 * (`refreshGpsAssistance`) et, tant qu'aucune position n'est venue depuis le départ, localisation allumée, le service
 * de position refait son inscription au GPS, sauf si des satellites sont entendus et que la recherche a moins de 5 min :
 * elle continue alors (lot 384). Rien d'autre n'est touché (trace, notification). « nouvelle tentative… » reste affiché
 * `GPS_RETRY_FEEDBACK_MS`, même si la demande n'a rien pu envoyer (navigateur) : un retour visible à l'appui. Un appui
 * pendant ce retour est ignoré. L'appui et son résultat laissent chacun une ligne au journal.
 */
export const retryRecordingGps = async (): Promise<void> => {
  if (!recordingNow() || rec.heartOnly || state.gpsRetrying) return;
  journalGps('retry');
  setState({ gpsRetrying: true });
  rec.gpsRetryTimer = setTimeout(() => {
    rec.gpsRetryTimer = null;
    if (state.gpsRetrying) setState({ gpsRetrying: false });
  }, GPS_RETRY_FEEDBACK_MS);
  const sent = await refreshGpsAssistance();
  if (recordingNow()) journalGps(sent ? 'assisted' : 'unassisted');
};

/** « Activer la localisation » (lot 232) : le réglage d'Android s'ouvre, l'enregistrement continue ; une ligne au journal. */
export const openRecordingLocationSettings = async (): Promise<void> => {
  if (!recordingNow()) return;
  journalGps('settings');
  await openLocationSettings().catch(() => undefined);
};

/** Désabonnement de l'échéance du minuteur ; `null` tant que personne n'y est abonné. */
let offBeltLost: (() => void) | null = null;

/**
 * Applique un pas de la veille de la ceinture : minuteur, et message posé dans l'alerte ou retiré seul. Session
 * silencieuse (FC de nuit, lot 213, `RecordingProfile.silent`) : la veille est muette, l'alerte écrite reste.
 */
export const applyBeltWatch = (step: GpsWatchStep): void => {
  rec.beltWatch = step.state;
  if (step.disarm) void disarmBeltWatch().catch(() => {});
  if (step.armMs !== null) void armBeltWatch(step.armMs, { silent: rec.currentProfile?.silent === true }).catch(() => {});
  if (step.lost) setState({ beltLost: true, alerts: alertsWith('belt', BELT_LOST_ERROR) });
  else if (step.cleared && state.beltLost) setState({ beltLost: false, alerts: alertsWith('belt', null) });
};

/** Échéance du minuteur de la ceinture : revérifiée par la veille (une mesure a pu la repousser entre-temps). */
const onBeltWatchExpired = (): void => {
  if (!rec.beltWatchOn || (state.status !== 'starting' && state.status !== 'recording' && state.status !== 'paused')) return;
  applyBeltWatch(gpsWatchOnExpired(rec.beltWatch, Date.now()));
};

/** Écoute l'échéance du minuteur de la ceinture, une fois pour toutes. */
export const listenToBeltWatch = (): void => {
  offBeltLost ??= onBeltLost(onBeltWatchExpired);
};

/**
 * Arrête la veille de la ceinture : minuteur désarmé, machine remise au départ. Désarmé même sans veille en
 * cours : le minuteur natif survit à une chute de la page, et la ceinture peut n'avoir pas été reprise.
 */
export const stopBeltWatch = (): void => {
  void disarmBeltWatch().catch(() => {});
  rec.beltWatchOn = false;
  rec.beltWatch = START_GPS_WATCH;
};

/** Au départ : des notifications refusées sont dites une fois, dans l'alerte de la page (lot 115). */
export const warnIfNotificationsOff = async (): Promise<void> => {
  const permissions = await readPermissions().catch(() => null);
  const refused = permissions?.notifications === 'denied' || permissions?.notifications === 'prompt';
  if (!refused || state.status === 'idle' || state.status === 'stopping') return;
  setAlert('notifications', NOTIFICATIONS_OFF_WARNING);
};
