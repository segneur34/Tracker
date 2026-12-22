import { errorMessage } from '../../core/basics';
import { decodeImu } from '../../core/imuFile';
import { getSportProfile } from '../../core/sportProfiles';
import type { SportType } from '../../core/types';
import type { LocationFix } from '../../platform/location';
import {
  continueMotionCapture, findMotionCapture, pauseMotionCapture, readMotionCapture, type MotionCapture, type MotionSetup,
} from '../../platform/motion';
import { CAPTURE_NOT_RESUMED, SENSORS_PAUSE_ERROR } from '../../recording/recorderAlerts';
import { cadenceSeries, joinCadence } from '../../running/cadence';
import { rec } from './session';
import { setAlert, setState } from './store';

/** Capture des capteurs du téléphone : relance après une coupure, cadence à l'arrêt, et ce que l'arrêt en dit. */

/**
 * Cadence à pied mesurée sur la capture, si elle la mesurait, jointe à chaque
 * position (`gpxtpx:cad` du GPX). Sans elle, ou si le calcul échoue, les
 * positions telles quelles : la session n'est jamais bloquée par la cadence.
 * Seul l'accéléromètre est décodé ; les octets lus sont rendus aussi, gardés
 * pour le rangement. Pas de `loadSessionMotion` ici : c'est la capture entière
 * du dossier privé, décodée en partie, que personne d'autre ne lit à l'arrêt
 * (l'analyse lit le `.imu` élagué, rangé avec la session).
 */
export const withMeasuredCadence = async (
  segments: LocationFix[][], sport: SportType | null, motion: MotionCapture | null
): Promise<{ segments: LocationFix[][]; bytes: Uint8Array | null }> => {
  const params = sport !== null ? getSportProfile(sport).cadence : undefined;
  if (!params || !motion) return { segments, bytes: null };
  let bytes: Uint8Array | null = null;
  try {
    bytes = await readMotionCapture(motion.path);
    const recording = bytes ? await decodeImu(bytes, { streams: ['accel'] }) : null;
    if (!recording || !recording.header.setup.cadence) return { segments, bytes };
    const series = cadenceSeries(recording, params);
    return { segments: series ? segments.map((segment) => joinCadence(segment, series)) : segments, bytes };
  } catch {
    return { segments, bytes };
  }
};

/**
 * Relance la capture d'une session reprise après une coupure, quand elle ne tourne plus : son fichier est complété
 * (`continueMotionCapture`). `paused` : la session est en pause manuelle, la capture aussi. Un échec est ajouté aux
 * messages déjà là, et la reprise continue sans elle ; ce qu'elle a mesuré avant reste dans son fichier, retrouvé à
 * l'arrêt (`resumedSession`).
 */
export const continueCapture = async (setup: MotionSetup, paused: boolean): Promise<void> => {
  try {
    await continueMotionCapture(rec.startedAtMs, setup);
  } catch (err) {
    const kept = await findMotionCapture(rec.startedAtMs).catch(() => null);
    const why = kept ? CAPTURE_NOT_RESUMED
      : `Mesure des capteurs impossible : ${errorMessage(err, 'erreur inconnue')}. L'enregistrement continue sans elle.`;
    setAlert('sensors', why);
    return;
  }
  setState({ measuringMotion: true, motionSetup: setup });
  if (paused) await pauseMotionCapture().catch(() => setAlert('sensors', SENSORS_PAUSE_ERROR));
};

/**
 * Ce qu'il faut dire à l'arrêt d'une capture des capteurs qui n'a pas tout
 * gardé, en une phrase ; `null` si elle s'est bien passée. `failure` : l'arrêt
 * même a échoué ; `capture` à `null` sans échec : plus rien ne tournait.
 */
export const motionCaptureWarning = (capture: MotionCapture | null, failure: string | null): string | null => {
  const lost = 'la session sera rangée sans les mesures des capteurs (sauts, pumping ou cadence).';
  if (failure !== null) return `Capteurs : arrêt impossible (${failure}), ${lost}`;
  if (capture === null) return `Capteurs : la mesure s'était arrêtée, ${lost}`;
  if (capture.error !== null) {
    return `Capteurs : écriture interrompue (${capture.error}), leurs mesures sont incomplètes : sauts, pumping ou cadence peuvent manquer.`;
  }
  // Capture reprise sans mesure depuis sa relance (session en pause, arrêt aussitôt) : celles d'avant la coupure restent.
  if (capture.samples === 0 && capture.earlierMeasures !== true) return `Capteurs : aucune mesure reçue, ${lost}`;
  return null;
};
