import type { Activity } from '../core/activities';
import { STORAGE_KEYS } from '../core/storageKeys';
import { isIntervalSport } from '../core/sportProfiles';
import { holdBelt, releaseBelt, savedBelt } from '../platform/heartRate';
import { deviceLocationSource } from '../platform/location';
import { getMotionCapabilities } from '../platform/motion';
import { jsonStore } from '../platform/storage';
import { listenToWatchApp, proposeWatchAppOpening, sendToWatchApp } from '../platform/watchApp';
import { readIntervalRun, timerStateAt, type IntervalRun } from '../recording/intervalTimer';
import { knowsAllOf, mergeRuns, readWatchMessage, takesOver, watchAckMessage, watchSettingsMessage, watchTimerMessage } from '../recording/watchTimer';
import { effectiveCadence, effectiveHeartRate, intervalSettings, lastRecordedOrFirst, subscribeStoredSettings, visibility } from '../settings/storedSettings';
import { adoptIntervalRun, getIntervalRun, subscribeToIntervalCommands } from './useIntervalTimer';
import { getRecorderState, startRecording, subscribeToRecorder } from './useRecorder';

/**
 * Le timer de fractionné, le même sur la montre et sur le téléphone (élément 352, décision du 25/12) : lancé d'un côté,
 * il court de l'autre, pause, « Passer » et arrêt compris, et l'enregistrement y démarre aussi. L'arrêt de
 * l'enregistrement reste propre à chaque appareil. Une séance du Timer (muscu) se montre sur la montre sans qu'elle
 * enregistre. La montre reçoit aussi les activités, à leur couleur, et les séances gardées (élément 351).
 *
 * Android refuse de démarrer un enregistrement quand Tracker n'est pas à l'écran : le timer est pris quand même, la
 * montre dit d'ouvrir Tracker, et l'enregistrement part à son ouverture si la séance court encore.
 */

/** Répétition d'un timer que la montre n'a pas confirmé, et nombre d'essais. */
const REPEAT_MS = 4000;
const MAX_REPEATS = 15;
/** Ensuite, à une montre qui a déjà répondu (hors de portée) : plus lentement, le temps d'une longue séance. */
const SLOW_REPEAT_MS = 30_000;
const MAX_SLOW_REPEATS = 480;
/** Montre muette depuis ce délai : on lui fait proposer d'ouvrir l'application. */
const SILENT_MS = 20_000;
/** Attente avant d'envoyer des réglages changés, pour n'en envoyer qu'un paquet. */
const SETTINGS_DELAY_MS = 3000;
const HOLDER = 'montre';

/** Dernier timer connu, gardé après sa fermeture ici : la montre doit encore en apprendre la fin. */
let latest: IntervalRun | null = null;
let acknowledged = true;
let repeats = 0;
let repeatTimer: ReturnType<typeof setTimeout> | null = null;
let settingsTimer: ReturnType<typeof setTimeout> | null = null;
let lastHeardMs = 0;
let lastSettings = '';
/** Départ du timer de la montre dont l'enregistrement attend que Tracker soit à l'écran, avec son activité. */
let waiting: { startedAtMs: number; activityId: string | null } | null = null;

const isRunning = (run: IntervalRun): boolean => timerStateAt(run, Date.now()).phase !== null;
/** Retient le dernier timer ; arrêté, aussi sur l'appareil : Tracker relancé, la montre ne le fait pas repartir. */
const setLatest = (run: IntervalRun): void => {
  latest = run;
  if (run.commands.some((c) => c.kind === 'stop')) jsonStore.write(STORAGE_KEYS.watchClosedTimer, run);
};
const onScreen = (): boolean => document.visibilityState === 'visible';

const sendTimer = (): void => {
  if (repeatTimer !== null) clearTimeout(repeatTimer);
  repeatTimer = null;
  if (!latest) return;
  const { status, activity } = getRecorderState();
  sendToWatchApp(watchTimerMessage(latest, status === 'recording' || status === 'paused' ? activity : null, waiting !== null));
  if (acknowledged) return;
  repeats += 1;
  if (repeats >= MAX_REPEATS && (lastHeardMs === 0 || repeats >= MAX_REPEATS + MAX_SLOW_REPEATS)) return;
  repeatTimer = setTimeout(() => { if (!acknowledged) sendTimer(); }, repeats < MAX_REPEATS ? REPEAT_MS : SLOW_REPEAT_MS);
};

/** L'état d'ici a changé : à dire jusqu'à ce que la montre le confirme. */
const tellTimer = (): void => {
  acknowledged = false;
  repeats = 0;
  sendTimer();
};

const sendSettings = (): void => {
  const { presets, last } = intervalSettings.fractionne.get();
  const message = watchSettingsMessage(visibility.get().shownActivities(), presets, last);
  lastSettings = JSON.stringify(message);
  sendToWatchApp(message);
};

/** L'activité de la montre, sinon la dernière de fractionné enregistrée. */
const activityFor = (id: string | null): Activity | null => {
  const { activities, shownActivities } = visibility.get();
  return activities.find((a) => a.id === id) ?? lastRecordedOrFirst(shownActivities('fractionne').filter((a) => isIntervalSport(a.base)));
};

/** Démarre l'enregistrement demandé par la montre, avec les réglages de l'activité (ceinture ou montre, cadence). */
const startWaiting = async (): Promise<void> => {
  if (waiting === null || !onScreen()) return;
  const { activityId, startedAtMs } = waiting;
  const activity = activityFor(activityId);
  waiting = null;
  if (getRecorderState().status !== 'idle' || activity === null || latest?.startedAtMs !== startedAtMs || !isRunning(latest)) return;
  const belt = effectiveHeartRate(activity) ? savedBelt() : null;
  const cadence = effectiveCadence(activity) === true && (await getMotionCapabilities()).available;
  // La ceinture est tenue d'un bout à l'autre du départ, comme par la page Enregistrer (`useBeltWarmup`).
  if (belt) await holdBelt(HOLDER, belt).catch(() => undefined);
  try {
    await startRecording(activity, deviceLocationSource(), {
      motion: cadence ? { placement: 'taille', foil: false, jumps: false, cadence: true } : null, heartRate: belt,
    });
  } finally {
    if (belt) releaseBelt(HOLDER);
  }
};

const receive = (value: unknown): void => {
  const message = readWatchMessage(value);
  if (message === null) return;
  lastHeardMs = Date.now();
  if (message.type === 'hello') {
    if (!message.asks) return;
    sendSettings();
    if (latest && (isRunning(latest) || !acknowledged)) tellTimer();
    return;
  }
  if (message.type === 'ack') {
    if (latest?.startedAtMs === message.startedAtMs && message.commands >= latest.commands.length) acknowledged = true;
    return;
  }
  const { run, recording, activityId } = message;
  if (latest?.startedAtMs === run.startedAtMs) {
    const merged = mergeRuns(latest, run);
    if (merged === latest && knowsAllOf(run, latest)) {
      // Rien de neuf d'un côté ni de l'autre : un simple accusé, auquel la montre ne répond pas. Une montre qui a clos ce
      // timer répond à tout état par sa fin, jamais par un accusé : sa fin connue d'ici en tient lieu.
      if (!isRunning(latest)) acknowledged = true;
      sendToWatchApp(watchAckMessage(run));
      return;
    }
    if (merged !== latest) {
      setLatest(merged);
      // Fermé ici entre-temps : on n'en garde que de quoi répondre à la montre.
      if (getIntervalRun()?.startedAtMs === run.startedAtMs) adoptIntervalRun(merged);
    }
  } else if (takesOver(run, latest?.startedAtMs ?? null, Date.now())) {
    setLatest(run);
    adoptIntervalRun(run);
    if (recording && getRecorderState().status === 'idle') {
      waiting = { startedAtMs: run.startedAtMs, activityId };
      void startWaiting();
    }
  } else {
    // Fini ou remplacé avant d'arriver ici : rien à prendre, mais la montre n'a plus à le redire.
    sendToWatchApp(watchAckMessage(run));
    return;
  }
  // L'état d'ici en retour, qui vaut accusé ; la montre le confirme à son tour.
  tellTimer();
};

let started = false;

/** Branche la montre, une fois, après le compteur ; sans effet hors du téléphone. */
export const startWatchTimer = (): void => {
  if (started) return;
  started = true;
  latest = getIntervalRun();
  if (latest === null) {
    latest = readIntervalRun(jsonStore.read<unknown>(STORAGE_KEYS.watchClosedTimer));
    acknowledged = latest === null;
  }
  void listenToWatchApp(receive).then((available) => {
    if (!available) return;
    subscribeToIntervalCommands(() => {
      const run = getIntervalRun();
      if (run === null || run === latest) return;
      const fresh = run.startedAtMs !== latest?.startedAtMs;
      setLatest(run);
      if (fresh && Date.now() - lastHeardMs > SILENT_MS) proposeWatchAppOpening();
      tellTimer();
    });
    let recordingNow = false;
    subscribeToRecorder(() => {
      const { status } = getRecorderState();
      const next = status === 'recording' || status === 'paused';
      if (next === recordingNow) return;
      recordingNow = next;
      if (next && latest && isRunning(latest)) tellTimer();
    });
    subscribeStoredSettings(() => {
      if (settingsTimer !== null) clearTimeout(settingsTimer);
      settingsTimer = setTimeout(() => {
        const { presets, last } = intervalSettings.fractionne.get();
        if (JSON.stringify(watchSettingsMessage(visibility.get().shownActivities(), presets, last)) !== lastSettings) sendSettings();
      }, SETTINGS_DELAY_MS);
    });
    document.addEventListener('visibilitychange', () => void startWaiting());
  }).catch(() => undefined);
};
