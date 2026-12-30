import type { Activity } from '../../core/activities';
import { errorMessage } from '../../core/basics';
import { getSportProfile, hasPositions } from '../../core/sportProfiles';
import { recordingJournal } from '../../platform/files';
import { keepBeltAlive, savedBelt, stopBeltKeepAlive, type HeartRateBelt } from '../../platform/heartRate';
import { clearLoggedFixes, type LocationSource } from '../../platform/location';
import {
  findMotionCapture, pauseMotionCapture, resumeMotionCapture, startMotionCapture, stopMotionCapture, type MotionSetup,
} from '../../platform/motion';
import { beltWatchSettings, gpsWatchOnPause, gpsWatchOnResume } from '../../recording/gpsWatch';
import { runCommand as intervalCommand, seriesWithin } from '../../recording/intervalTimer';
import {
  journalActivityLine, journalBeltLine, journalHeaderLine, journalHeartRateLine, journalIntervalsLine, journalPauseLine, journalResumeLine, journalStopLine,
  parseJournal, type ParsedJournal,
} from '../../recording/journal';
import type { NativeCatchUp } from '../../recording/nativeLog';
import {
  CAPTURE_NOT_RESUMED, NO_ALERTS, SENSORS_PAUSE_ERROR, SENSORS_RESUME_ERROR, gpxFailureText, joinMessages, withAlert, type RecorderAlerts,
} from '../../recording/recorderAlerts';
import { MIN_TRACK_POSITIONS, continuedPause } from '../../recording/resume';
import {
  EMPTY_RECORDING_STATS, isAutoPause, isManualPause, nothingToKeep, splitIntoSegments, withStopPoint, type PauseClock,
} from '../../recording/session';
import { effectiveHeartRate, effectiveRecordingProfile, rememberRecordActivity } from '../../settings/storedSettings';
import { resetStopwatch } from '../useStopwatch';
import { beltTaking, forgetBeltAttempt, noteHeartDevice, releaseRecordingBelt, takeBelt, takeBeltOrWarn, watchResumedBelt } from './belt';
import { continueCapture, motionCaptureWarning } from './capture';
import { catchUpJournal, markCaughtUp, segmentsCaughtUpAtStop } from './catchUp';
import { flushJournal } from './journalWriter';
import { abandonResume, beginSession, beltServiceGuard, endSession, heartSourceLabel, sourceOptions } from './lifecycle';
import { buildPendingSession, ranging, startRanging } from './pending';
import { afterCurrent, exclusive } from './queue';
import {
  keepTimePoint, markManualResume, noteTracklessPause, noteTracklessResume, onSourceError, onSourceLocationOn, receiveFix, releaseHeldLines, startClock,
  stopClock, tellSourcePaused,
} from './reception';
import { rangeInterrupted, recoverInterruptedRecording, recoveredPending, restoreFromJournal } from './recovery';
import { rec } from './session';
import { alertsWith, isBusy, setAlert, setState, state, type PendingSession, type RecorderState } from './store';
import { applyBeltWatch, applyGpsWatch, stopBeltWatch, stopGpsWatch, warnIfNotificationsOff } from './watches';

/** Commandes de la page : démarrer, continuer une session en attente, pause, reprise, changer d'activité, arrêter. */

/**
 * Suite du départ d'une session sans position (muscu) : journal, ceinture,
 * puis service au premier plan qui tient l'application écran éteint. Une
 * ceinture donnée qui ne répond pas annule le départ. Sans ceinture (`belt`
 * nul, lot 210) : des points d'heure seule, le premier tout de suite.
 */
const startHeartRateRecording = async (activity: Activity, belt: HeartRateBelt | null): Promise<void> => {
  const sport = activity.base;
  rec.withoutBelt = belt === null;
  try {
    await recordingJournal.write(journalHeaderLine(sport, rec.startedAtMs, activity, { withoutBelt: rec.withoutBelt, belt: belt ?? undefined }));
    if (belt) {
      noteHeartDevice(belt);
      await takeBelt(belt, getSportProfile(sport).heartRate.maxAgeS);
    }
  } catch (err) {
    releaseRecordingBelt();
    rec.heartOnly = false;
    rec.withoutBelt = false;
    rec.currentProfile = null;
    await recordingJournal.remove();
    const why = errorMessage(err, 'erreur inconnue');
    setState({
      status: 'idle', heartRate: null,
      alerts: { outcome: belt ? `Démarrage impossible, ceinture cardio injoignable : ${why}` : `Démarrage impossible : ${why}` },
    });
    return;
  }
  setState({ status: 'recording' });
  startClock();
  try {
    await keepBeltAlive('Tracker enregistre', `Session ${activity.name} en cours`, beltServiceGuard(effectiveRecordingProfile(activity)));
  } catch (err) {
    setAlert('service', `Service de l'enregistrement impossible : ${errorMessage(err, 'erreur inconnue')}. Gardez l'écran allumé.`);
  }
  void warnIfNotificationsOff();
};

/**
 * Démarre un enregistrement. `motion` : capter l'accéléromètre et le gyroscope
 * (sauts, pumping en surf), avec l'emplacement du téléphone et le foil ; si les capteurs ne démarrent pas, l'enregistrement
 * continue sans eux, et le dit. `heartRate` : la ceinture cardio à joindre ; de même, sans elle si elle ne répond pas.
 *
 * Sans position (muscu, `hasPositions`), `source` est ignorée ; une ceinture
 * donnée qui ne répond pas refuse le départ, et sans ceinture (`heartRate`
 * nul, lot 210) la séance est chronométrée, sans FC.
 */
export const startRecording = exclusive(async (
  activity: Activity,
  source: LocationSource | null,
  options: { motion?: MotionSetup | null; heartRate?: HeartRateBelt | null } = {}
): Promise<void> => {
  if (isBusy()) return;
  const sport = activity.base;
  const withPositions = hasPositions(sport);
  if (withPositions && source === null) return;
  // Reprise de la ceinture d'une session arrêtée pendant sa prise : finie avant, sa ceinture est rendue sous ce nom.
  await beltTaking?.catch(() => undefined);
  const recovery = await recoverInterruptedRecording();
  // La session d'un journal a repris seule : pas de second départ.
  if (isBusy()) return;
  // Le journal d'une session hors de la mémoire serait écrasé : elle doit être rangée (ou continuée) d'abord.
  if (state.pending) return;
  // Journal illisible resté en place : pas de départ, qui l'écraserait ; le message est déjà posé.
  if (recovery === 'blocked') return;
  // Journal mis de côté à l'instant : son message reste affiché au départ, les messages du départ s'y ajoutent.
  const recoveryNotice: RecorderAlerts = recovery === 'setAside' ? withAlert(NO_ALERTS, 'journal', state.alerts.journal ?? null) : NO_ALERTS;

  // Chronomètre libre vide au départ (et à la fin) d'un enregistrement ; le compteur d'intervalles, lui, ne bouge pas.
  resetStopwatch();
  const profile = effectiveRecordingProfile(activity);
  beginSession({ withPositions, source, profile, startedAtMs: Date.now() });
  setState({
    status: 'starting', sport, activity, sourceLabel: withPositions ? source?.label ?? null : heartSourceLabel(!!options.heartRate), pausedReason: null, pauseClock: null,
    measuringMotion: false, motionSetup: null, heartRate: null, marks: rec.marks, stats: EMPTY_RECORDING_STATS,
    saved: null, alerts: recoveryNotice, gpsLost: false, beltLost: false,
    beltAside: null, beltRetrying: false, awaitingFix: withPositions, awaitingSinceMs: withPositions ? rec.startedAtMs : null, firstFixWaitMs: null,
    locationOff: false, settlingAccuracyM: null, gpsRetrying: false,
  });

  if (!withPositions) {
    await startHeartRateRecording(activity, options.heartRate ?? null);
    return;
  }
  if (source === null) return;
  try {
    // La ceinture et la capture du départ sont gardées dans l'en-tête : ce sont elles que « Continuer » et la reprise
    // seule redemandent.
    const extras = { belt: options.heartRate ?? null, motion: options.motion ?? null };
    await recordingJournal.write(journalHeaderLine(sport, rec.startedAtMs, activity, extras));
    rec.stopSource = await source.start(sourceOptions(activity, profile), receiveFix, onSourceError, onSourceLocationOn);
    setState({ status: 'recording' });
    startClock();
  } catch (err) {
    rec.stopSource = null;
    stopGpsWatch();
    await recordingJournal.remove();
    await clearLoggedFixes();
    setState({ status: 'idle', alerts: { outcome: `Démarrage impossible : ${errorMessage(err, 'erreur inconnue')}` } });
    return;
  }
  if (options.motion) {
    try {
      await startMotionCapture(rec.startedAtMs, options.motion);
      setState({ measuringMotion: true, motionSetup: options.motion });
    } catch (err) {
      setAlert('sensors', `Mesure des capteurs impossible : ${errorMessage(err, 'erreur inconnue')}. L'enregistrement continue sans elle.`);
    }
  }
  if (options.heartRate) await takeBeltOrWarn(options.heartRate, getSportProfile(sport).heartRate.maxAgeS);
  void warnIfNotificationsOff();
});

/**
 * « Continuer l'enregistrement » : la session en attente reprend sur son journal, dans un segment neuf, service
 * relancé par ce geste (l'application est au premier plan), sur la même session : il complète son propre journal (lot
 * 232, étape 2), après une ligne `start`. Le journal de la page est d'abord complété de ce que ce service avait écrit
 * (déjà fait à la réouverture, d'ordinaire sans rien ajouter), et la levée de la pause lui est dite, à l'heure de sa
 * ligne : ce qu'il avait écrit pendant une pause manuelle n'est jamais repris. Arrêtée entre-temps par sa garde (ce
 * qu'un journal du service illisible à la réouverture aurait caché), elle ne continue pas : elle est rangée d'office,
 * avec sa raison. Le temps hors de l'application ne compte pas (`continuedPause`).
 * Les séances du compteur, coupées avec l'application, s'arrêtent à la dernière ligne. La capture du départ, gardée
 * dans l'en-tête, est relancée en complétant son fichier ; un journal d'avant, qui ne la porte pas, la laisse arrêtée,
 * son fichier retrouvé à l'arrêt. La ceinture du départ est redemandée (celle de l'en-tête, sinon pour un journal
 * d'avant celle du réglage de l'activité), et veillée dès ici si elle mesurait avant la coupure : sans mesure pendant
 * une minute, l'alerte de FC perdue part. Un refus de l'une ou de l'autre est dit sans arrêter la reprise. Muscu :
 * la ceinture retenue, obligatoire, comme avant. En échec, la session reste en attente et le journal est gardé.
 */
export const continuePendingSession = exclusive(async (source: LocationSource | null): Promise<void> => {
  const before = state.pending;
  // Pas pendant un « Finir » qui la range : son journal serait relu puis effacé sous elle.
  if (isBusy() || ranging || !before?.canContinue || before.activity === null) return;
  // Encore sans trace (n° 390) : elle reprend sous l'activité du départ, pas sous la muscu où elle se rangerait.
  const activity = before.withoutTrace?.activity ?? before.activity;
  const withPositions = hasPositions(activity.base);
  if (withPositions && source === null) return;
  const backToPending = async (why: unknown): Promise<void> => {
    await abandonResume();
    setState({ pending: before, rangeFailed: false, alerts: { outcome: `Reprise impossible : ${errorMessage(why, 'erreur inconnue')}. La session reste en attente.` } });
  };
  let parsed: ParsedJournal;
  let caughtUp: NativeCatchUp;
  try {
    const text = await recordingJournal.read();
    if (text === null) throw new Error('journal introuvable');
    // Déjà complété à la réouverture ; refait ici, sans rien ajouter d'ordinaire, pour savoir jusqu'où le service a écrit.
    ({ parsed, catchUp: caughtUp } = await catchUpJournal(text, parseJournal(text), activity));
  } catch (err) {
    setState({ alerts: { outcome: `Reprise impossible : ${errorMessage(err, 'erreur inconnue')}. La session reste en attente.` } });
    return;
  }
  if (caughtUp.guardStop) {
    // Arrêtée seule par la garde du service, ce qu'un journal du service illisible à la réouverture avait caché : elle
    // ne continue plus, elle se range d'office, complétée de ce qu'il avait écrit (sa ligne `stop` est au journal).
    const pending = await recoveredPending(parsed, activity, before.motion).catch(() => null);
    if (pending) await rangeInterrupted({ ...pending, warning: before.warning }, parsed, caughtUp.guardStop);
    else setState({ pending: { ...before, canContinue: false } });
    return;
  }
  try {
    const nowMs = Date.now();
    restoreFromJournal(parsed, activity, source);
    markCaughtUp(caughtUp);
    const atMs = parsed.lastLineMs ?? nowMs;
    for (const run of rec.intervalRuns.values()) {
      const stopped = intervalCommand(run, 'stop', atMs);
      if (stopped === run) continue;
      rec.intervalRuns.set(run.startedAtMs, stopped);
      rec.pendingLines += journalIntervalsLine(stopped);
    }
    // Sans trace (n° 390), une pause déjà levée attend encore sa première position alors que du cœur l'a suivie : la
    // coupure s'écrit à part, sinon une relecture la compterait dans la durée.
    const trackless = withPositions && parsed.fixes.length < MIN_TRACK_POSITIONS;
    const lifted = continuedPause(trackless ? { ...parsed, resumedPause: null } : parsed, nowMs);
    if (lifted.pause) rec.pendingLines += journalPauseLine(lifted.pause.atMs, lifted.pause.autoPartMs);
    if (lifted.resumeLine) rec.pendingLines += journalResumeLine(nowMs);
    noteTracklessResume(nowMs);
    rec.pendingBreak = true;
    rec.manualBreakAutoPartMs = lifted.autoPartMs;
    // La ceinture du départ, gardée dans l'en-tête, même cessée d'être cherchée en route ; un journal d'avant, qui ne
    // la porte pas, suit le réglage de l'activité.
    const fromHeader = parsed.header?.belt;
    const belt = !withPositions ? null : fromHeader !== undefined ? fromHeader : effectiveHeartRate(activity) ? savedBelt() : null;
    // Redemandée ici : une reprise seule après une nouvelle chute la redemandera aussi.
    if (belt && parsed.beltStopped) rec.pendingLines += journalBeltLine(nowMs, 'asked');
    await flushJournal();
    const heartRate = getSportProfile(activity.base).heartRate;
    if (withPositions && source) {
      rec.stopSource = await source.start(sourceOptions(activity, effectiveRecordingProfile(activity)), receiveFix, onSourceError, onSourceLocationOn);
      // La levée est dite au service, à l'heure de sa ligne : ce qu'il avait écrit avant, pendant une pause manuelle,
      // ne sera jamais pris pour des positions à garder.
      if (lifted.resumeLine) await tellSourcePaused(false, nowMs);
      if (belt) {
        await takeBeltOrWarn(belt, heartRate.maxAgeS);
        // `continuedPause` a levé la pause manuelle : une ceinture qui mesurait avant la coupure est veillée dès ici.
        watchResumedBelt(parsed, false);
      }
    } else {
      // Muscu partie sans la ceinture (lot 210) : aucune à reprendre, le minuteur repart plus bas.
      if (!rec.withoutBelt) {
        const belt = savedBelt();
        if (belt === null) throw new Error('ceinture introuvable');
        noteHeartDevice(belt);
        await takeBelt(belt, heartRate.maxAgeS);
      }
      await keepBeltAlive('Tracker enregistre', `Session ${activity.name} en cours`, beltServiceGuard(effectiveRecordingProfile(activity))).catch((err: unknown) => {
        setAlert('service', `Service de l'enregistrement impossible : ${errorMessage(err, 'erreur inconnue')}. Gardez l'écran allumé.`);
      });
    }
    // `continuedPause` a levé la pause manuelle, la capture reprend donc sa mesure.
    const motion = parsed.header?.motion;
    if (motion) await continueCapture(motion, false);
    else if (motion === undefined && await findMotionCapture(rec.startedAtMs).catch(() => null)) setAlert('sensors', CAPTURE_NOT_RESUMED);
    setState({ status: 'recording', resuming: false });
    startClock();
    // Muscu à la ceinture : le segment neuf s'ouvre ici, sans attendre qu'elle mesure ; sans effet avec des positions.
    if (!rec.withoutBelt) keepTimePoint();
  } catch (err) {
    await backToPending(err);
    return;
  }
  void warnIfNotificationsOff();
});

/**
 * Pause manuelle : plus rien n'est gardé ni compté, durée figée. Le GPS reste
 * allumé (lot 104, décision du 31/10) : la carte du direct suit le coureur
 * qui continue d'avancer, et la reprise ne relance rien (pas de première
 * position périmée). Depuis une pause automatique, la reprise devient manuelle.
 */
const pause = async (): Promise<void> => {
  const autoPaused = isAutoPause(state);
  if (state.status !== 'recording' && !autoPaused) return;
  // La durée se fige à cet instant ; depuis une pause automatique, celle-ci y reste comptée.
  const frozenAtMs = Date.now();
  const pauseClock: PauseClock = { sinceMs: autoPaused && state.pauseClock ? state.pauseClock.sinceMs : frozenAtMs, frozenAtMs };
  rec.belowSinceMs = null;
  // Sans position : un point à l'instant de la pause, pour que le segment aille jusqu'à elle même si le minuteur a
  // ralenti écran éteint (lot 210), ou si la ceinture s'est tue avant (lot 338).
  if (rec.heartOnly) keepTimePoint();
  noteTracklessPause(frozenAtMs);
  // En pause dès l'appui : le GPS restant allumé, une position arrivée pendant l'écriture du journal ne serait pas gardée.
  setState({ status: 'paused', pausedReason: 'manual', pauseClock });
  if (rec.gpsWatchOn) applyGpsWatch(gpsWatchOnPause(rec.gpsWatch));
  if (rec.beltWatchOn) applyBeltWatch(gpsWatchOnPause(rec.beltWatch));
  rec.pendingLines += journalPauseLine(frozenAtMs, frozenAtMs - pauseClock.sinceMs);
  await flushJournal();
  // Le journal d'abord, le service ensuite, à l'heure de la ligne : il n'apprend jamais une pause que le journal ignore.
  await tellSourcePaused(true, frozenAtMs);
  if (state.measuringMotion) await pauseMotionCapture().catch(() => setAlert('sensors', SENSORS_PAUSE_ERROR));
};
export const pauseRecording = exclusive(pause);

/** Reprend après une pause manuelle : le prochain point gardé ouvre un nouveau segment. La source n'est relancée que si elle s'est arrêtée. */
const resume = async (): Promise<void> => {
  // Sans position (muscu), la ceinture est restée prise : un point d'heure seule ouvre le segment tout de suite, avec ou
  // sans elle (lots 210 et 338) ; l'arrêt s'y colle si elle ne mesure plus, et la pause ne compte pas.
  if (rec.heartOnly && isManualPause(state)) {
    markManualResume();
    setState({ status: 'recording', pausedReason: null, pauseClock: null });
    keepTimePoint();
    if (rec.beltWatchOn && rec.currentProfile) applyBeltWatch(gpsWatchOnResume(rec.beltWatch, Date.now(), beltWatchSettings(rec.currentProfile)));
    return;
  }
  if (!isManualPause(state) || state.activity === null || rec.currentProfile === null) {
    return;
  }
  rec.belowSinceMs = null;
  if (rec.stopSource !== null) {
    // Le GPS est resté allumé pendant la pause : la position suivante ouvre le segment. Jusque-là, la carte reste sur
    // la dernière position reçue en pause (`pauseFixes`, vidé au premier point gardé), pas sur le point de la pause.
    const resumedAtMs = markManualResume();
    const sensorsFailed = state.measuringMotion && await resumeMotionCapture().then(() => false, () => true);
    setState({ status: 'recording', pausedReason: null, pauseClock: null, ...(sensorsFailed ? { alerts: alertsWith('sensors', SENSORS_RESUME_ERROR) } : {}) });
    if (rec.gpsWatchOn) applyGpsWatch(gpsWatchOnResume(rec.gpsWatch, Date.now(), rec.currentProfile));
    if (rec.beltWatchOn) applyBeltWatch(gpsWatchOnResume(rec.beltWatch, Date.now(), beltWatchSettings(rec.currentProfile)));
    // Une fois la levée écrite au journal, le service l'apprend, à la même heure.
    await flushJournal();
    await tellSourcePaused(false, resumedAtMs);
    return;
  }
  if (rec.currentSource === null) return;
  rec.pauseFixes = [];
  const activity = state.activity;
  const source = rec.currentSource;
  const profile = rec.currentProfile;
  try {
    const resumedAtMs = markManualResume();
    rec.sourceError = null;
    rec.stopSource = await source.start(sourceOptions(activity, profile), receiveFix, onSourceError, onSourceLocationOn);
    await flushJournal();
    await tellSourcePaused(false, resumedAtMs);
    const sensorsFailed = state.measuringMotion && await resumeMotionCapture().then(() => false, () => true);
    // L'erreur de la source peut arriver avant la fin du démarrage (localisation coupée) : elle reste affichée. Seules la
    // source et les capteurs sont redits, et l'échec d'une reprise précédente retiré ; les autres causes restent.
    const redone = withAlert(alertsWith('source', rec.sourceError), 'sensors', sensorsFailed ? SENSORS_RESUME_ERROR : null);
    const alerts = withAlert(redone, 'outcome', null);
    setState({ status: 'recording', pausedReason: null, pauseClock: null, alerts });
    if (rec.gpsWatchOn) applyGpsWatch(gpsWatchOnResume(rec.gpsWatch, Date.now(), profile));
    if (rec.beltWatchOn) applyBeltWatch(gpsWatchOnResume(rec.beltWatch, Date.now(), beltWatchSettings(profile)));
  } catch (err) {
    rec.pendingBreak = false;
    rec.manualBreakAutoPartMs = null;
    // Toujours en pause : la levée déjà écrite au journal est démentie.
    const clock = state.pauseClock;
    if (clock?.frozenAtMs != null) rec.pendingLines += journalPauseLine(clock.frozenAtMs, clock.frozenAtMs - clock.sinceMs);
    void flushJournal();
    // Ajouté aux autres causes, sans en effacer aucune ; un nouvel échec remplace le précédent.
    setAlert('outcome', `Reprise impossible : ${errorMessage(err, 'erreur inconnue')}`);
  }
};
export const resumeRecording = exclusive(resume);

/**
 * Pause ou reprise demandée par la montre (élément 353). Contrairement à un appui, elle n'est pas perdue si une commande
 * est en route (démarrage qui prend la ceinture, reprise qui relance le GPS) : elle attend son tour. `wanted` est lu à
 * ce moment-là, l'ordre ayant pu changer entre-temps : vrai pour la pause, faux pour la reprise, `null` pour rien.
 */
export const setRecordingPaused = afterCurrent(async (wanted: () => boolean | null): Promise<void> => {
  const paused = wanted();
  if (paused !== null) await (paused ? pause() : resume());
});

/**
 * Change l'activité de l'enregistrement en cours, d'une famille à l'autre
 * comprise : la session sera rangée sous elle et sous son calcul (nom du
 * fichier, `<type>` du GPX, module qui l'analyse), et la pause automatique
 * suit ses réglages dès la position suivante. Le changement est écrit dans le
 * journal : une session récupérée après un plantage garde l'activité choisie.
 * La source GPS n'est pas relancée (elle garde les réglages du départ),
 * pour ne pas risquer un trou dans la trace. Jamais d'une session sans position
 * (muscu) à une session à positions, ni l'inverse : l'une n'a pas de GPS en
 * route, l'autre perdrait sa trace.
 */
export const changeRecordingActivity = (activity: Activity): void => {
  // Pas pendant le démarrage : l'en-tête du journal n'est peut-être pas encore écrit.
  if ((state.status !== 'recording' && state.status !== 'paused') || state.activity?.id === activity.id) return;
  if (hasPositions(activity.base) === rec.heartOnly) return;
  const profile = effectiveRecordingProfile(activity);
  rec.currentProfile = profile;
  rec.belowSinceMs = null;
  rec.pendingLines += journalActivityLine(activity.base, activity);
  const patch: Partial<RecorderState> = { sport: activity.base, activity };
  // En pause automatique, une activité qui n'en a pas ne la lèverait jamais : l'enregistrement reprend.
  if (isAutoPause(state) && profile.autoPauseSpeedMs <= 0) {
    rec.pendingBreak = true;
    patch.status = 'recording';
    patch.pausedReason = null;
    patch.pauseClock = null;
  }
  setState(patch);
  rememberRecordActivity(activity.id);
  void flushJournal();
};

/** Appui long sur le bouton rond : pause manuelle, ou reprise si elle l'est déjà. */
export const togglePauseRecording = (): Promise<void> =>
  isManualPause(state) ? resumeRecording() : pauseRecording();

/**
 * Arrête l'enregistrement, après la pause ou la reprise en cours s'il y en a une (`afterCurrent`), puis range la
 * session dans la mémoire (`rangePendingSession`) ; rend la main une fois le rangement fini, réussi ou non.
 */
export const stopRecording = afterCurrent(async (): Promise<void> => {
  if ((state.status !== 'recording' && state.status !== 'paused') || state.activity === null) return;
  const activity = state.activity;
  const stoppedAtMs = Date.now();
  // Ses tours ne vont pas dans la fiche (DECISIONS §5) : rien à écrire avant la remise à zéro.
  resetStopwatch();
  const wasRecording = state.status === 'recording';
  // Une sortie sans trace (n° 390) finit à l'arrêt, ou à la pause manuelle qui l'a figée.
  const endedAtMs = isManualPause(state) ? state.pauseClock?.frozenAtMs ?? stoppedAtMs : stoppedAtMs;
  stopGpsWatch();
  stopBeltWatch();
  // Un essai ou une reprise de la ceinture encore en cours ne vaut plus : sa ceinture sera rendue à sa fin.
  forgetBeltAttempt();
  // Sans ceinture : plus de point d'heure seule, celui de l'arrêt est posé plus bas (`withStopPoint`).
  stopClock();
  // Les alertes de perte du GPS et de la FC ne survivent pas à l'enregistrement.
  setState({
    status: 'stopping', gpsLost: false, beltLost: false, beltAside: null, beltRetrying: false, awaitingFix: false, awaitingSinceMs: null, locationOff: false,
    settlingAccuracyM: null, gpsRetrying: false,
    alerts: withAlert(alertsWith('gps', null), 'belt', null),
  });
  // Écrit avant de couper le GPS : une chute d'ici la fin ne propose ni reprise ni « Continuer ».
  releaseHeldLines();
  rec.pendingLines += journalStopLine(stoppedAtMs);
  await flushJournal();
  try {
    await rec.stopSource?.();
  } catch {
    // La source est peut-être déjà arrêtée (arrêt normal, ou pause manuelle) : on termine quand même.
  }
  rec.stopSource = null;
  rec.currentSource = null;
  rec.currentProfile = null;
  // Service arrêté, son journal fermé : ce qu'il a écrit sans que la page le reçoive entre dans la trace, avant le GPX.
  const caughtUpSegments = rec.heartOnly ? null : await segmentsCaughtUpAtStop(activity);
  // Sans position : la durée va jusqu'à l'arrêt (pas en pause manuelle, qui l'a figée), point écrit au journal.
  let heart = splitIntoSegments(rec.heartFixes, rec.heartBreaks);
  if (rec.heartOnly && wasRecording) {
    const ended = withStopPoint(heart, stoppedAtMs);
    if (ended !== heart) rec.pendingLines += journalHeartRateLine(ended[ended.length - 1][ended[ended.length - 1].length - 1]);
    heart = ended;
  }
  await flushJournal();
  const measuringMotion = state.measuringMotion;
  let motionFailure: string | null = null;
  const motion = measuringMotion
    ? await stopMotionCapture().catch((err: unknown) => {
      motionFailure = errorMessage(err, 'erreur inconnue');
      return null;
    })
    : null;
  const motionWarning = measuringMotion ? motionCaptureWarning(motion, motionFailure) : null;
  // Session reprise sans capture qui tourne : celle d'avant la coupure, s'il y en a une, reste dans son fichier.
  const keptMotion = measuringMotion ? motion : rec.resumedSession ? await findMotionCapture(rec.startedAtMs).catch(() => null) : null;
  rec.resumedSession = false;
  releaseRecordingBelt();
  if (rec.heartOnly) await stopBeltKeepAlive();

  let built: PendingSession | null = null;
  try {
    const intervals = seriesWithin([...rec.intervalRuns.values()], rec.startedAtMs, stoppedAtMs);
    built = await buildPendingSession(
      activity, { segments: caughtUpSegments ?? splitIntoSegments(rec.fixes, rec.segmentBreaks), heart }, false, intervals, [...rec.marks], keptMotion, rec.currentTest,
      rec.startedAtMs, rec.hrDevice, endedAtMs
    );
    // L'alerte d'une capture incomplète suit la session jusqu'à son rangement, « Réessayer » compris ; de même les lignes
    // que le journal n'a pas pu recevoir (stockage plein), qui partiraient sinon avec la session en cours (`endSession`).
    if (built) built = { ...built, warning: motionWarning, unwrittenJournal: rec.pendingLines };
    setState({
      status: 'idle',
      pausedReason: null,
      pauseClock: null,
      measuringMotion: false,
      motionSetup: null,
      heartRate: null,
      marks: [],
      pending: built,
      rangeFailed: false,
      // Levé avec la session : la carte de fin dit « Rangement… » dès qu'elle paraît.
      analyzing: built !== null,
      alerts: built ? alertsWith('outcome', joinMessages(state.alerts.outcome, motionWarning)) : { outcome: nothingToKeep(activity.base) },
    });
  } catch (err) {
    setState({
      status: 'idle',
      pausedReason: null,
      pauseClock: null,
      measuringMotion: false,
      motionSetup: null,
      heartRate: null,
      marks: [],
      alerts: { outcome: gpxFailureText(errorMessage(err, 'erreur inconnue'), rec.pendingLines === '') },
    });
  }
  endSession();
  // Rangée aussitôt (lot 212), dans la commande de l'arrêt : un départ n'arrive qu'après, et la page peut être quittée.
  if (built) await startRanging(built, 'finish');
});
