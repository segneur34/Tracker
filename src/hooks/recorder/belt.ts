import { errorMessage } from '../../core/basics';
import { beltKindOf } from '../../platform/beltList';
import {
  RECORDING_BELT_HOLDER, beltState, holdBelt, latestHeartRate, retryBelt, subscribeBeltState, subscribeHeartRate, type HeartRateBelt,
} from '../../platform/heartRate';
import { START_GPS_WATCH, beltWatchSettings, gpsWatchOnFix, gpsWatchOnPause } from '../../recording/gpsWatch';
import { heartRateAt, readableBpm } from '../../recording/heartRate';
import { journalBeltLine, type JournalBeltEvent, type ParsedJournal } from '../../recording/journal';
import { withAlert } from '../../recording/recorderAlerts';
import { journalBelt } from './journalWriter';
import { receiveHeartSample } from './reception';
import { rec } from './session';
import { alertsWith, recordingNow, setState, state } from './store';
import { applyBeltWatch, listenToBeltWatch, stopBeltWatch } from './watches';

/**
 * Ceinture cardio de l'enregistrement : prise, reprise, nouvel essai, abandon. Le numéro des essais et la prise en cours
 * vivent d'une sortie à l'autre : la réponse tardive d'un essai de la sortie d'avant ne passe jamais pour un essai de
 * la suivante.
 */

/**
 * Retient pour la fiche si l'appareil pris est une ceinture ou une montre (lot 341). D'une session reprise, la marque
 * vient de son journal (`restoreFromJournal`) : un appareil d'une autre sorte la retire, plutôt que d'en dire une fausse,
 * et le journal le garde pour une coupure suivante (`'mixed'`). La ligne part avec les suivantes, donc toujours avant la
 * première mesure de cet appareil ; une reprise qui échoue l'abandonne avec elles. À appeler avant de le prendre.
 */
export const noteHeartDevice = (belt: HeartRateBelt): void => {
  const kind = beltKindOf(belt);
  if (!rec.resumedSession) rec.hrDevice = kind;
  else if (rec.hrDevice !== null && rec.hrDevice !== kind) {
    rec.hrDevice = null;
    rec.pendingLines += journalBeltLine(Date.now(), 'mixed');
  }
};

/** Prend la ceinture pour l'enregistrement et suit ses mesures dans l'état. */
export const takeBelt = async (belt: HeartRateBelt, maxAgeS: number): Promise<void> => {
  wireBelt(await holdBelt(RECORDING_BELT_HOLDER, belt), maxAgeS);
};

/** Numéro du dernier essai ou de la dernière reprise de la ceinture : seul le plus récent éteint « nouvelle tentative… ». */
let beltAttempt = 0;
/** Prise de la ceinture par « Reprendre la ceinture » en cours, `null` sinon : un départ attend sa fin. */
export let beltTaking: Promise<unknown> | null = null;

/** Un essai ou une reprise de la ceinture encore en cours ne vaut plus : sa réponse sera ignorée, sa ceinture rendue. */
export const forgetBeltAttempt = (): void => {
  beltAttempt += 1;
};

/** Message d'une ceinture injoignable, l'enregistrement continuant sans elle. */
const beltUnreachableError = (err: unknown): string =>
  `Ceinture cardio injoignable : ${errorMessage(err, 'erreur inconnue')}. L'enregistrement continue sans elle.`;

/**
 * Retient la ceinture demandée par la session, même rendue ensuite : « Réessayer » et « Reprendre la ceinture » la
 * redemandent. `stopped` : l'utilisateur avait cessé de la chercher (journal relu), la page propose de la reprendre.
 */
export const rememberRecordingBelt = (belt: HeartRateBelt, maxAgeS: number, stopped = false): void => {
  rec.recordingBelt = { belt, maxAgeS };
  noteHeartDevice(belt);
  if (stopped) setState({ beltAside: 'stopped' });
};

/**
 * Prend la ceinture comme `takeBelt`, sans jamais lever : si elle ne répond pas, elle est rendue, la tuile BPM
 * retirée, et l'alerte le dit. L'enregistrement, départ ou reprise, continue sans elle ; la ceinture reste retenue
 * pour « Réessayer » (lot 232).
 */
export const takeBeltOrWarn = async (belt: HeartRateBelt, maxAgeS: number): Promise<void> => {
  rememberRecordingBelt(belt, maxAgeS);
  try {
    await takeBelt(belt, maxAgeS);
  } catch (err) {
    releaseRecordingBelt();
    setState({ heartRate: null, beltAside: 'failed', alerts: alertsWith('beltError', beltUnreachableError(err)) });
  }
};

/**
 * « Reprendre la ceinture » (lot 232), après l'avoir laissée (injoignable, ou plus cherchée) : la ceinture de la
 * session est redemandée, le message de la ceinture injoignable retiré, et la veille de la FC repart de zéro, comme au
 * départ (rien avant la première mesure ; en pause manuelle, elle attend la reprise). En échec, le nouveau message
 * remplace l'ancien. Le journal le dit (`'asked'`) : une reprise après une chute de la page la redemande de nouveau.
 * Hors de la file des commandes : la prise peut durer (connexion, fenêtre d'autorisation du Bluetooth), et Pause,
 * Reprendre ou Arrêter passent pendant ce temps. Un « Arrêter de chercher » ou un arrêt appuyés pendant la prise
 * l'emportent : la ceinture prise ensuite est rendue aussitôt, sans tuile, et un échec ne ramène ni le message ni la
 * proposition de réessayer ; un départ suivant attend la fin de la prise (`beltTaking`), pour ne pas se faire rendre
 * sa ceinture par elle. Sans effet sur une session sans position (muscu), qui garde sa ceinture.
 */
export const retakeRecordingBelt = async (): Promise<void> => {
  const asked = rec.recordingBelt;
  if (asked === null || rec.heartOnly || !recordingNow() || state.beltRetrying) return;
  const mine = ++beltAttempt;
  releaseRecordingBelt();
  journalBelt('asked');
  setState({ beltRetrying: true, beltLost: false, alerts: withAlert(alertsWith('belt', null), 'beltError', null) });
  const taking = holdBelt(RECORDING_BELT_HOLDER, asked.belt);
  beltTaking = taking;
  try {
    const release = await taking;
    if (beltAttempt !== mine || !recordingNow()) {
      // Abandonnée ou session arrêtée pendant la prise : l'abandon tient, la ceinture est rendue sans être suivie.
      release();
      if (beltAttempt === mine && recordingNow()) setState({ heartRate: null });
      return;
    }
    wireBelt(release, asked.maxAgeS);
    if (state.pausedReason === 'manual') applyBeltWatch(gpsWatchOnPause(rec.beltWatch));
    setState({ beltAside: null });
  } catch (err) {
    if (beltAttempt !== mine || !recordingNow()) return;
    journalBelt('failed');
    setState({ heartRate: null, beltAside: 'failed', alerts: alertsWith('beltError', beltUnreachableError(err)) });
  } finally {
    if (beltTaking === taking) beltTaking = null;
    if (beltAttempt === mine) setState({ beltRetrying: false });
  }
};

/**
 * « Réessayer » de la ceinture pendant l'enregistrement (lot 232) : la ceinture tenue est cherchée tout de suite par
 * le téléphone, sans attendre sa tentative suivante, puis ses essais ordinaires reprennent ; rien d'autre n'est
 * touché. Une ceinture rendue (injoignable) ou que le téléphone ne demande plus est reprise (`retakeRecordingBelt`),
 * sauf sans position (muscu), où elle n'est jamais lâchée. Un appui pendant un essai est ignoré. L'appui et son
 * résultat laissent chacun une ligne au journal.
 */
export const retryRecordingBelt = async (): Promise<void> => {
  if (!recordingNow() || state.beltRetrying) return;
  const current = beltState();
  if (!rec.heartOnly && rec.recordingBelt !== null && (rec.dropBelt === null || current === 'off' || current === 'unsupported')) {
    await retakeRecordingBelt();
    return;
  }
  if (rec.dropBelt === null) return;
  const mine = ++beltAttempt;
  journalBelt('retry');
  setState({ beltRetrying: true });
  let result: JournalBeltEvent;
  try {
    result = (await retryBelt()) ? 'found' : 'missed';
  } catch {
    result = 'failed';
  }
  // Abandonnée entre-temps : le résultat ne vaut plus, le journal finit sur l'abandon.
  if (recordingNow() && beltAttempt === mine) journalBelt(result);
  if (beltAttempt === mine) setState({ beltRetrying: false });
};

/**
 * Suit dans l'état les mesures d'une ceinture tenue ; `release` la rend. `adopted` : ceinture reprise telle quelle
 * après une page perdue (`adoptBelt`) ; encore connectée, elle compte comme mesurée, sa dernière mesure ayant été
 * perdue avec la page (pas d'« Arrêter de chercher » le temps de la suivante).
 */
export const wireBelt = (release: () => void, maxAgeS: number, adopted = false): void => {
  rec.heartRateMaxAgeS = maxAgeS;
  rec.beltWatch = START_GPS_WATCH;
  rec.beltWatchOn = true;
  listenToBeltWatch();
  // Une ceinture qui mesurait déjà sous un autre nom (avant le départ) compte comme mesurée : pas d'« Arrêter de
  // chercher » le temps de sa mesure suivante.
  const measuredBefore = beltState() === 'connected' && (adopted || heartRateAt(latestHeartRate(), Date.now(), maxAgeS) !== undefined);
  setState({ heartRate: { state: beltState(), bpm: null, measured: measuredBefore } });
  const offSample = subscribeHeartRate((sample) => {
    receiveHeartSample(sample);
    const bpm = readableBpm(sample);
    // Une ceinture décollée qui émet encore ne mesure plus : seule une mesure lisible repousse le minuteur.
    if (rec.beltWatchOn && bpm !== null && rec.currentProfile) applyBeltWatch(gpsWatchOnFix(rec.beltWatch, Date.now(), beltWatchSettings(rec.currentProfile)));
    const measured = state.heartRate !== null && (state.heartRate.measured || bpm !== null);
    if (state.heartRate && (state.heartRate.bpm !== bpm || state.heartRate.state !== beltState() || state.heartRate.measured !== measured)) {
      setState({ heartRate: { state: beltState(), bpm, measured } });
    }
  });
  const offState = subscribeBeltState((beltNow) => {
    if (state.heartRate) setState({ heartRate: { ...state.heartRate, state: beltNow, bpm: beltNow === 'connected' ? state.heartRate.bpm : null } });
  });
  rec.dropBelt = () => {
    offSample();
    offState();
    release();
  };
};

/** Rend la ceinture, s'il y en a une. */
export const releaseRecordingBelt = (): void => {
  rec.dropBelt?.();
  rec.dropBelt = null;
  rec.heartRateMaxAgeS = null;
  stopBeltWatch();
};

/**
 * « Arrêter de chercher » (lot 198), ceinture perdue, jamais trouvée, sans mesure ou injoignable en route :
 * l'enregistrement la rend et continue sans cardio, tuile BPM, alerte de FC perdue (minuteur désarmé, son compris) et
 * message de la ceinture injoignable retirés. Plus rien ne la recherche : le greffon n'est plus demandé (fin de sa
 * reprise seule), la pause ne la reprend pas, et une reprise après une chute de la page ne la redemande pas, le
 * journal le disant (`journalBeltLine`). Réversible depuis le lot 232, donc sans confirmation : « Reprendre la
 * ceinture » (`retakeRecordingBelt`) la redemande, comme « Continuer l'enregistrement » après une application tuée.
 * Sans effet sur une session sans position (muscu) : partie avec elle, elle la garde, trous dans la FC compris ; sans
 * elle, elle se chronomètre dès le départ (lot 210).
 */
export const stopRecordingBeltSearch = (): void => {
  // Ceinture tenue, injoignable, ou en cours de reprise : un abandon pendant la prise l'emporte sur elle.
  if (rec.heartOnly || (rec.dropBelt === null && state.beltAside !== 'failed' && !state.beltRetrying)) return;
  if (state.status === 'idle' || state.status === 'stopping') return;
  releaseRecordingBelt();
  journalBelt('stopped');
  // Un essai encore en cours ne rallume pas « nouvelle tentative… » à sa fin.
  forgetBeltAttempt();
  const alerts = withAlert(alertsWith('belt', null), 'beltError', null);
  setState({ heartRate: null, beltLost: false, beltAside: 'stopped', beltRetrying: false, alerts });
};

/**
 * Vrai si la ceinture mesurait avant la coupure : des positions du journal portent sa FC, et l'utilisateur n'a pas
 * cessé de la chercher en route.
 */
const beltMeasuredBeforeCut = (parsed: ParsedJournal): boolean =>
  !parsed.beltStopped && parsed.fixes.some((fix) => fix.heartRateBpm !== undefined);

/**
 * Veille d'une ceinture redemandée après une coupure, juste après `takeBeltOrWarn`. Si elle mesurait avant la
 * coupure, elle est veillée comme déjà jointe : sans mesure pendant `beltLostDelayS`, l'alerte de FC perdue part, son
 * compris, et l'enregistrement continue. Sinon, la règle d'un départ : rien avant sa première mesure. `paused` : la
 * session est en pause manuelle, la veille attend la reprise manuelle.
 */
export const watchResumedBelt = (parsed: ParsedJournal, paused: boolean): void => {
  if (!rec.beltWatchOn || rec.currentProfile === null) return;
  if (beltMeasuredBeforeCut(parsed)) {
    const armed = gpsWatchOnFix(rec.beltWatch, Date.now(), beltWatchSettings(rec.currentProfile));
    applyBeltWatch(paused ? gpsWatchOnPause(armed.state) : armed);
  } else if (paused) {
    applyBeltWatch(gpsWatchOnPause(rec.beltWatch));
  }
};
