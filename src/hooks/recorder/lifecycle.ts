import type { Activity } from '../../core/activities';
import { getSportProfile, guardMovingSpeedMs, type RecordingProfile } from '../../core/sportProfiles';
import { disarmBeltWatch, disarmGpsWatch, getBeeper } from '../../platform/beeper';
import { releaseOrphanedBelt, stopBeltKeepAlive, type KeepAliveGuard } from '../../platform/heartRate';
import { stopOrphanedDeviceLocation, type LocationSource, type LocationWatchOptions } from '../../platform/location';
import { watchesGps } from '../../recording/gpsWatch';
import { EMPTY_RECORDING_STATS } from '../../recording/session';
import { releaseRecordingBelt } from './belt';
import { stopClock } from './reception';
import { newSession, rec, replaceSession } from './session';
import { setState } from './store';
import { listenToGpsWatch, stopGpsWatch } from './watches';

/**
 * Vie d'une session : elle commence, finit ou s'abandonne ici, seul endroit qui remplace l'objet de session, ses
 * ressources (source, ceinture, minuteurs) rendues d'abord ; options et garde données aux services du téléphone.
 */

/**
 * Options de démarrage d'une source, communes au premier démarrage, à « Continuer » et à une reprise manuelle. Pour le
 * service du téléphone (lot 232, étape 2) : la session en cours (`startedAtMs`, celui de l'en-tête du journal), ses
 * textes quand l'application est fermée, et les délais de sa veille du GPS et de sa garde, ceux du profil. La veille
 * n'y tourne que si la page veille aussi (`watchesGps`). La vraie vitesse de la garde est celle du calcul de
 * l'activité (`guardMovingSpeedMs`), sans mise à l'échelle par l'allure : rien ne la connaît encore au départ.
 */
const GUARD_STOPPED_TITLE = 'Enregistrement arrêté';
const GUARD_STOPPED_TEXT = 'Touchez pour le ranger';

/**
 * Garde du service de la ceinture seule (muscu, lot 248) : application balayée et jamais rouverte, il s'arrête de lui-même
 * au bout de `guardMaxClosedS`, comme celui de la position, avec la même notification.
 */
export const beltServiceGuard = (recording: RecordingProfile): KeepAliveGuard => ({
  maxClosedS: recording.guardMaxClosedS,
  stoppedTitle: GUARD_STOPPED_TITLE,
  stoppedText: GUARD_STOPPED_TEXT,
});

export const sourceOptions = (activity: Activity, recording: RecordingProfile): LocationWatchOptions => ({
  intervalMs: recording.intervalMs,
  distanceFilterM: recording.distanceFilterM,
  notificationTitle: 'Tracker enregistre',
  notificationText: `Session ${activity.name} en cours`,
  service: {
    session: rec.startedAtMs,
    closedText: "Application fermée : l'enregistrement continue",
    gpsLostTitle: 'GPS perdu',
    stoppedTitle: GUARD_STOPPED_TITLE,
    stoppedText: GUARD_STOPPED_TEXT,
    gpsLostDelayS: watchesGps(recording, true) ? recording.gpsLostDelayS : 0,
    gpsLostRearmS: recording.gpsLostRearmS,
    guardStillRadiusM: recording.guardStillRadiusM,
    guardStillDelayS: recording.guardStillDelayS,
    guardMaxClosedS: recording.guardMaxClosedS,
    guardMovingSpeedMs: guardMovingSpeedMs(getSportProfile(activity.base)),
    guardMovingHoldS: recording.guardMovingHoldS,
  },
});

/** Source d'une session sans position, dans la ligne d'état : la ceinture, ou sans elle le chronomètre (lot 210). */
export const heartSourceLabel = (withBelt: boolean): string => (withBelt ? 'Ceinture cardio' : 'Chronomètre');

/** Variables de la session qui démarre, ou qui reprend d'un journal relu, remises au départ. */
export const beginSession = (init: { withPositions: boolean; source: LocationSource | null; profile: RecordingProfile; startedAtMs: number }): void => {
  stopClock();
  stopGpsWatch();
  replaceSession(newSession({
    heartOnly: !init.withPositions,
    currentSource: init.withPositions ? init.source : null,
    currentProfile: init.profile,
    startedAtMs: init.startedAtMs,
    gpsWatchOn: watchesGps(init.profile, init.withPositions),
  }));
  listenToGpsWatch();
};

/** Fin de la session, à l'arrêt ou à l'abandon d'une reprise : plus rien d'elle en mémoire, ses ressources déjà rendues. */
export const endSession = (): void => replaceSession(newSession());

/** Arrête ce qui peut tourner encore sans personne pour l'écouter : GPS, ceinture, minuteurs des veilles et bips d'approche. */
export const stopOrphans = async (): Promise<void> => {
  await stopOrphanedDeviceLocation();
  await releaseOrphanedBelt();
  await stopBeltKeepAlive();
  await disarmGpsWatch().catch(() => {});
  await disarmBeltWatch().catch(() => {});
  await getBeeper().stop().catch(() => {});
};

/** Remet l'enregistreur au repos, sans rien écrire : une reprise qui n'a pas abouti laisse son journal intact. */
export const abandonResume = async (): Promise<void> => {
  const stop = rec.stopSource;
  rec.stopSource = null;
  await stop?.().catch(() => undefined);
  releaseRecordingBelt();
  stopGpsWatch();
  stopClock();
  endSession();
  setState({
    status: 'idle', resuming: false, sport: null, activity: null, sourceLabel: null, pausedReason: null, pauseClock: null,
    measuringMotion: false, motionSetup: null, heartRate: null, marks: [], stats: EMPTY_RECORDING_STATS, gpsLost: false, beltLost: false,
    beltAside: null, beltRetrying: false, awaitingFix: false, awaitingSinceMs: null, firstFixWaitMs: null,
    locationOff: false, settlingAccuracyM: null, gpsRetrying: false,
  });
};
