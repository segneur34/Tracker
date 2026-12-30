import type { Activity } from '../core/activities';
import { hasPositions } from '../core/sportProfiles';
import { beltState, holdBelt, releaseBelt, savedBelt, subscribeBeltState } from '../platform/heartRate';
import { deviceLocationSource } from '../platform/location';
import { getMotionCapabilities, type MotionSetup } from '../platform/motion';
import { departureMotion } from '../recording/departureMotion';
import { isManualPause } from '../recording/session';
import type { RecordingPhase } from '../recording/watchTimer';
import {
  effectiveCadence, effectiveFoil, effectiveHeartRate, effectiveJumpSettings, effectivePumping, effectiveTurns, rememberRecordActivity,
} from '../settings/storedSettings';
import { getRecorderState, setRecordingPaused, startRecording } from './useRecorder';

/**
 * Ce que la montre fait faire à l'enregistreur : départ, pause et reprise, avec un timer (`watchTimer.ts`) ou sans
 * (`watchRecording.ts`, élément 377). Rien ici n'arrête ni ne remplace une session en cours.
 */

/** Temps laissé à la ceinture pour répondre avant une muscu lancée au poignet ; ensuite, chronométrée sans elle. */
const BELT_WAIT_MS = 10_000;
const HOLDER = 'montre';

/** Numéro du dernier départ préparé : lui seul rend la ceinture, qu'un départ plus ancien lâcherait sous lui. */
let departure = 0;
/** Ordres de la montre en route vers l'enregistreur : ce qu'il change alors n'est pas une demande faite ici. */
let applying = 0;
/** Fin du dernier de ces ordres. */
let applied: Promise<void> = Promise.resolve();

/** Tracker est à l'écran : ailleurs, Android refuse de démarrer un enregistrement. */
export const onScreen = (): boolean => document.visibilityState === 'visible';

/** L'enregistrement d'ici, tel qu'il se dit à la montre. */
export const recorderPhase = (): RecordingPhase => {
  const recorder = getRecorderState();
  if (isManualPause(recorder)) return 'paused';
  return recorder.status === 'recording' || recorder.status === 'paused' ? 'on' : 'none';
};

/** Vrai pendant qu'un ordre de la montre se fait. */
export const isFollowingWatch = (): boolean => applying > 0;

/** Met l'enregistrement en pause ou le reprend, une fois la commande en cours finie ; `wanted` n'est lu qu'alors, `null` pour rien. */
export const followWatchPause = (wanted: () => boolean | null): void => {
  applying += 1;
  applied = setRecordingPaused(wanted).catch(() => undefined).finally(() => { applying -= 1; });
};

/** Attend que la ceinture tenue réponde, `BELT_WAIT_MS` au plus. */
const beltAnswer = (): Promise<void> => new Promise((resolve) => {
  if (beltState() === 'connected') {
    resolve();
    return;
  }
  const done = () => {
    clearTimeout(timeout);
    unsubscribe();
    resolve();
  };
  const timeout = setTimeout(done, BELT_WAIT_MS);
  const unsubscribe = subscribeBeltState((state) => { if (state === 'connected' || state === 'unsupported') done(); });
});

/** Les capteurs que prendrait la page Enregistrer sans rien y décocher ; `null` : rien à mesurer, ou téléphone sans capteurs. */
const motionOf = async (activity: Activity): Promise<MotionSetup | null> => {
  const jumps = effectiveJumpSettings(activity);
  const foil = effectiveFoil(activity) ?? false;
  const motion = departureMotion({
    jumps: jumps?.enabled === true, pumping: foil && effectivePumping(activity) === true, turns: effectiveTurns(activity) === true,
    cadence: effectiveCadence(activity) === true, placement: jumps?.placement ?? null, foil,
  });
  return motion !== null && (await getMotionCapabilities()).available ? motion : null;
};

/** Un départ demandé par la montre. */
interface WatchStart {
  activity: Activity;
  /** Vrai : l'activité devient la dernière enregistrée, comme depuis la page Enregistrer. */
  remember: boolean;
  /** Vrai tant que la montre veut toujours ce départ. */
  wanted: () => boolean;
  /** Vrai quand il doit attendre qu'elle reprenne sa session. */
  held: () => boolean;
  /** Mis en pause au poignet, ou Tracker quitté, pendant les préparatifs : à garder pour la reprise, ou le retour. */
  postpone: () => void;
}

/**
 * Démarre l'enregistrement demandé par la montre, avec les réglages de l'activité (ceinture ou montre, capteurs) ; rend la
 * main une fois le départ fait, refusé ou remis. Sans effet si quelque chose s'enregistre déjà.
 */
export const startForWatch = async ({ activity, remember, wanted, held, postpone }: WatchStart): Promise<void> => {
  const muscu = !hasPositions(activity.base);
  // Muscu : la ceinture d'office, quel que soit Réglages, comme la case de la page Enregistrer (lot 210).
  const belt = muscu || effectiveHeartRate(activity) ? savedBelt() : null;
  const mine = ++departure;
  try {
    const motion = muscu ? null : await motionOf(activity);
    // La ceinture est tenue d'un bout à l'autre du départ, comme par la page Enregistrer (`useBeltWarmup`).
    const answered = belt !== null && await holdBelt(HOLDER, belt).then(() => true, () => false);
    // Une muscu partie avec une ceinture muette ne garderait rien : elle ne part avec elle que si elle répond.
    if (muscu && answered) await beltAnswer();
    // Un départ demandé pendant une autre commande est ignoré sans rien dire : celle de la montre d'abord.
    while (applying > 0) await applied;
    if (!wanted() || getRecorderState().status !== 'idle') return;
    if (held() || !onScreen()) {
      postpone();
      return;
    }
    if (remember) rememberRecordActivity(activity.id);
    if (muscu) await startRecording(activity, null, { heartRate: answered && beltState() === 'connected' ? belt : null });
    else await startRecording(activity, deviceLocationSource(), { motion, heartRate: belt });
  } finally {
    if (mine === departure) releaseBelt(HOLDER);
  }
};
