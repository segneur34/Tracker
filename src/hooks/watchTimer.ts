import type { Activity } from '../core/activities';
import { STORAGE_KEYS } from '../core/storageKeys';
import { isIntervalSport } from '../core/sportProfiles';
import { beltState, holdBelt, releaseBelt, savedBelt, subscribeBeltState } from '../platform/heartRate';
import { deviceLocationSource } from '../platform/location';
import { getMotionCapabilities } from '../platform/motion';
import { jsonStore } from '../platform/storage';
import { listenToWatchApp, proposeWatchAppOpening, sendToWatchApp } from '../platform/watchApp';
import { readIntervalRun, timerStateAt, type IntervalRun } from '../recording/intervalTimer';
import { isManualPause, isRecordingSession } from '../recording/session';
import {
  isNewerPause, knowsAllOf, mergeRuns, notePause, readWatchMessage, takesOver, watchAckMessage, watchSettingsKnownMessage, watchSettingsMessage,
  watchTimerMessage, type RecordingPause, type RecordingPhase, type WatchSettingsMessage,
} from '../recording/watchTimer';
import {
  effectiveCadence, effectiveHeartRate, intervalSettings, lastRecordedOrFirst, muscuActivity, rememberRecordActivity, subscribeStoredSettings, visibility,
} from '../settings/storedSettings';
import { adoptIntervalRun, getIntervalRun, subscribeToIntervalCommands } from './useIntervalTimer';
import { getRecorderState, setRecordingPaused, startRecording, subscribeToRecorder } from './useRecorder';

/**
 * Le timer de fractionné, le même sur la montre et sur le téléphone (élément 352, décision du 25/12) : lancé d'un côté,
 * il court de l'autre, pause, « Passer » et arrêt compris, et l'enregistrement y démarre aussi. L'arrêt de
 * l'enregistrement reste propre à chaque appareil. Une séance du Timer (muscu) se montre aussi des deux côtés : lancée au
 * poignet (élément 364), elle démarre ici l'enregistrement d'une muscu (élément 375), jamais sur la montre ; lancée ici,
 * elle n'enregistre rien. La montre reçoit aussi les activités, à leur couleur, les séances gardées (élément 351) et les
 * timers : redits tant qu'elle ne dit pas garder les mêmes (élément 363).
 *
 * Android refuse de démarrer un enregistrement quand Tracker n'est pas à l'écran : le timer est pris quand même, la
 * montre dit d'ouvrir Tracker, et l'enregistrement part à son ouverture si la séance court encore.
 *
 * L'enregistrement mis en pause ou repris à la main d'un côté l'est aussi de l'autre, sans toucher au timer (élément
 * 353, décision du 26/12), pour une session qui a couru en même temps que ce timer seulement. La dernière pause ou
 * reprise demandée fait foi ; une pause automatique ne sort jamais d'ici.
 */

/** Répétition d'un timer, ou de listes, que la montre n'a pas confirmé, et nombre d'essais. */
const REPEAT_MS = 4000;
const MAX_REPEATS = 15;
/** Ensuite, à une montre qui a déjà répondu (hors de portée) : plus lentement, le temps d'une longue séance. */
const SLOW_REPEAT_MS = 30_000;
const MAX_SLOW_REPEATS = 480;
/** Montre muette depuis ce délai : on lui fait proposer d'ouvrir l'application. */
const SILENT_MS = 20_000;
/** Attente avant d'envoyer des réglages changés, pour n'en envoyer qu'un paquet. */
const SETTINGS_DELAY_MS = 3000;
/** Temps laissé à la ceinture pour répondre avant une muscu lancée au poignet ; ensuite, chronométrée sans elle. */
const BELT_WAIT_MS = 10_000;
const HOLDER = 'montre';

/** Dernier timer connu, gardé après sa fermeture ici : la montre doit encore en apprendre la fin. */
let latest: IntervalRun | null = null;
let acknowledged = true;
let repeats = 0;
let repeatTimer: ReturnType<typeof setTimeout> | null = null;
let settingsTimer: ReturnType<typeof setTimeout> | null = null;
let lastHeardMs = 0;
/** Version des dernières listes envoyées, ou que la montre a dit garder ; 0 avant toute liaison. */
let toldSettings = 0;
/** La montre dit la version de ses listes : on les lui redit jusqu'à ce qu'elle garde celles d'ici. Une montre d'avant, non. */
let watchTellsVersion = false;
let settingsRepeats = 0;
let settingsRepeatTimer: ReturnType<typeof setTimeout> | null = null;
/** Départ du timer de la montre dont l'enregistrement attend que Tracker soit à l'écran, avec son activité. */
let waiting: { startedAtMs: number; activityId: string | null } | null = null;
/** Numéro du dernier départ préparé : lui seul rend la ceinture, qu'un départ plus ancien lâcherait sous lui. */
let departure = 0;
/** Dernière pause ou reprise de l'enregistrement demandée à la main pendant `latest`, ici ou sur la montre. */
let pause: RecordingPause | null = null;
/** Vrai si la montre dit tenir sa session en pause. */
let watchPaused = false;
/** Départ du timer avec lequel l'enregistrement d'ici a couru : ses pauses se partagent ; `null` pour tout autre. */
let sharedWith: number | null = null;
/** Ordres de la montre en route vers l'enregistreur : ce qu'il change alors n'est pas une demande faite ici. */
let applying = 0;
/** Fin du dernier de ces ordres. */
let applied: Promise<void> = Promise.resolve();
/** Dernier état de l'enregistrement dit à la montre (`sharedPhase`). */
let toldPhase: RecordingPhase = 'none';

const isRunning = (run: IntervalRun): boolean => timerStateAt(run, Date.now()).phase !== null;
const recorderPhase = (): RecordingPhase => {
  const recorder = getRecorderState();
  if (isManualPause(recorder)) return 'paused';
  return recorder.status === 'recording' || recorder.status === 'paused' ? 'on' : 'none';
};
/** Lie l'enregistrement en cours au timer qui court avec lui ; le lien survit à la fin du timer, pas à celle de la session. */
const share = (): void => {
  const recorder = getRecorderState();
  if (recorder.status === 'idle') sharedWith = null;
  else if (latest && sharedWith !== latest.startedAtMs && isRecordingSession(recorder) && isRunning(latest)) sharedWith = latest.startedAtMs;
};
const isShared = (): boolean => latest !== null && sharedWith === latest.startedAtMs;
/** Ce que la montre en sait : l'état d'une session sans rapport avec ce timer ne la regarde pas. */
const sharedPhase = (): RecordingPhase => (isShared() ? recorderPhase() : 'none');
/** Timer de muscu en pause, dernière commande comprise : l'horloge de la montre peut avancer un peu sur celle d'ici. */
const isMuscuPaused = (run: IntervalRun): boolean =>
  run.kind === 'timer' && timerStateAt(run, Math.max(Date.now(), run.commands.at(-1)?.atMs ?? 0)).status === 'paused';
/**
 * L'enregistrement demandé par la montre attend aussi qu'elle reprenne la sienne ; pour une muscu, qu'elle n'enregistre
 * pas, que le timer reparte : c'est la seule pause que le poignet connaisse avant le départ.
 */
const isHeld = (): boolean => watchPaused || pause?.paused === true || (latest !== null && isMuscuPaused(latest));

/** Retient le dernier timer ; arrêté, aussi sur l'appareil : Tracker relancé, la montre ne le fait pas repartir. */
const setLatest = (run: IntervalRun): void => {
  if (run.startedAtMs !== latest?.startedAtMs) {
    pause = null;
    watchPaused = false;
  }
  latest = run;
  share();
  if (run.commands.some((c) => c.kind === 'stop')) jsonStore.write(STORAGE_KEYS.watchClosedTimer, run);
};
const onScreen = (): boolean => document.visibilityState === 'visible';

/**
 * Met l'enregistrement dans l'état demandé en dernier, une fois la commande en cours finie. C'est alors seulement qu'on
 * regarde s'il est partagé : pendant un départ, il ne se dit pas encore en cours.
 */
const applyPause = (): void => {
  applying += 1;
  applied = setRecordingPaused(() => (isShared() && pause !== null ? pause.paused : null)).catch(() => undefined).finally(() => { applying -= 1; });
};

const sendTimer = (): void => {
  if (repeatTimer !== null) clearTimeout(repeatTimer);
  repeatTimer = null;
  if (!latest) return;
  const { activity } = getRecorderState();
  share();
  const phase = sharedPhase();
  toldPhase = phase;
  sendToWatchApp(watchTimerMessage(latest, phase === 'none' ? null : activity, waiting !== null && !isHeld(), { pause, phase }));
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

const settingsMessage = (): WatchSettingsMessage =>
  watchSettingsMessage(visibility.get().shownActivities(), intervalSettings.fractionne.get(), intervalSettings.timer.get());

const stopSettingsRepeat = (): void => {
  if (settingsRepeatTimer !== null) clearTimeout(settingsRepeatTimer);
  settingsRepeatTimer = null;
};

const sendSettings = (): void => {
  stopSettingsRepeat();
  const message = settingsMessage();
  toldSettings = message.v;
  sendToWatchApp(message);
  settingsRepeats += 1;
  // Au-delà, la montre dira d'elle-même la version qu'elle garde, à sa prochaine ouverture.
  if (watchTellsVersion && settingsRepeats < MAX_REPEATS) settingsRepeatTimer = setTimeout(sendSettings, REPEAT_MS);
};

/** Les listes de la montre ne sont pas celles d'ici : les lui dire jusqu'à ce qu'elle les garde. */
const tellSettings = (): void => {
  settingsRepeats = 0;
  sendSettings();
};

/** Un « bonjour » de la montre : ses listes comparées à celles d'ici. */
const compareSettings = (asks: boolean, version: number | null): void => {
  watchTellsVersion = version !== null;
  if (version === null) {
    if (asks) tellSettings();
    return;
  }
  const { v } = settingsMessage();
  if (version !== v) {
    tellSettings();
    return;
  }
  stopSettingsRepeat();
  toldSettings = v;
  if (asks) sendToWatchApp(watchSettingsKnownMessage(v));
};

/** L'activité de la montre, sinon la dernière de fractionné enregistrée ; pour un timer de muscu, celle du bouton « Enregistrer » du Timer. */
const activityFor = (run: IntervalRun, id: string | null): Activity | null => {
  // Avec un timer, la montre envoie quand même son activité du moment, qui n'a rien à voir.
  if (run.kind === 'timer') return muscuActivity(visibility.get());
  const { activities, shownActivities } = visibility.get();
  return activities.find((a) => a.id === id) ?? lastRecordedOrFirst(shownActivities('fractionne').filter((a) => isIntervalSport(a.base)));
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

/** Démarre l'enregistrement demandé par la montre, avec les réglages de l'activité (ceinture ou montre, cadence). */
const startWaiting = async (): Promise<void> => {
  if (waiting === null || !onScreen() || isHeld()) return;
  const { activityId, startedAtMs } = waiting;
  waiting = null;
  if (getRecorderState().status !== 'idle' || latest?.startedAtMs !== startedAtMs || !isRunning(latest)) return;
  const activity = activityFor(latest, activityId);
  if (activity === null) return;
  const muscu = latest.kind === 'timer';
  // Muscu : la ceinture d'office, quel que soit Réglages, comme la case de la page Enregistrer (lot 210).
  const belt = muscu || effectiveHeartRate(activity) ? savedBelt() : null;
  const mine = ++departure;
  try {
    const cadence = effectiveCadence(activity) === true && (await getMotionCapabilities()).available;
    // La ceinture est tenue d'un bout à l'autre du départ, comme par la page Enregistrer (`useBeltWarmup`).
    const held = belt !== null && await holdBelt(HOLDER, belt).then(() => true, () => false);
    // Une muscu partie avec une ceinture muette ne garderait rien : elle ne part avec elle que si elle répond.
    if (muscu && held) await beltAnswer();
    // Un départ demandé pendant une autre commande est ignoré sans rien dire : celle de la montre d'abord.
    while (applying > 0) await applied;
    if (latest?.startedAtMs !== startedAtMs || !isRunning(latest) || getRecorderState().status !== 'idle') return;
    if (isHeld() || !onScreen()) {
      // Mise en pause au poignet, ou Tracker quitté, pendant ces préparatifs : le départ attend la reprise, ou le retour.
      waiting = { activityId, startedAtMs };
      tellTimer();
      return;
    }
    if (muscu) {
      rememberRecordActivity(activity.id);
      await startRecording(activity, null, { heartRate: held && beltState() === 'connected' ? belt : null });
      return;
    }
    await startRecording(activity, deviceLocationSource(), {
      motion: cadence ? { placement: 'taille', foil: false, jumps: false, cadence: true } : null, heartRate: belt,
    });
  } finally {
    if (mine === departure) releaseBelt(HOLDER);
  }
};

const receive = (value: unknown): void => {
  const message = readWatchMessage(value);
  if (message === null) return;
  lastHeardMs = Date.now();
  if (message.type === 'hello') {
    compareSettings(message.asks, message.version);
    if (!message.asks) return;
    if (latest && (isRunning(latest) || !acknowledged)) tellTimer();
    return;
  }
  if (message.type === 'ack') {
    // Une montre d'avant le partage des pauses ne dit rien de l'enregistrement : le compte des commandes suffit.
    const { sharing } = message;
    const pauseKnown = sharing === null || (!isNewerPause(pause, sharing.pause) && sharing.phase === sharedPhase());
    if (latest?.startedAtMs === message.startedAtMs && message.commands >= latest.commands.length && pauseKnown) acknowledged = true;
    return;
  }
  const { run, recording, activityId, sharing } = message;
  if (latest?.startedAtMs === run.startedAtMs) {
    const merged = mergeRuns(latest, run);
    const pauseKnown = sharing === null || !isNewerPause(pause, sharing.pause);
    const newPause = sharing !== null && isNewerPause(sharing.pause, pause);
    watchPaused = sharing?.phase === 'paused';
    if (newPause) {
      pause = sharing.pause;
      applyPause();
    }
    if (merged === latest && knowsAllOf(run, latest) && pauseKnown && !newPause) {
      // Rien de neuf d'un côté ni de l'autre : un simple accusé, auquel la montre ne répond pas. Une montre qui a clos ce
      // timer répond à tout état par sa fin, jamais par un accusé : sa fin connue d'ici en tient lieu.
      if (!isRunning(latest)) acknowledged = true;
      sendToWatchApp(watchAckMessage(run, pause));
      void startWaiting();
      return;
    }
    if (merged !== latest) {
      setLatest(merged);
      // Fermé ici entre-temps : on n'en garde que de quoi répondre à la montre.
      if (getIntervalRun()?.startedAtMs === run.startedAtMs) adoptIntervalRun(merged);
    }
  } else if (takesOver(run, latest?.startedAtMs ?? null, Date.now())) {
    setLatest(run);
    pause = sharing?.pause ?? null;
    watchPaused = sharing?.phase === 'paused';
    adoptIntervalRun(run);
    if (pause !== null) applyPause();
    // Un timer de muscu s'enregistre d'office ici, la montre ne l'enregistrant jamais ; sans muscu visible, il court seul.
    const wanted = run.kind === 'timer' ? activityFor(run, activityId) !== null : recording;
    if (wanted && getRecorderState().status === 'idle') waiting = { startedAtMs: run.startedAtMs, activityId };
  } else {
    // Fini ou remplacé avant d'arriver ici : rien à prendre, mais la montre n'a plus à le redire.
    sendToWatchApp(watchAckMessage(run, sharing?.pause ?? null));
    return;
  }
  void startWaiting();
  // L'état d'ici en retour, qui vaut accusé ; la montre le confirme à son tour.
  tellTimer();
};

/** Ce que l'enregistreur vient de changer : une pause ou une reprise faite ici se note, tout changement d'état se dit. */
let seenPhase: RecordingPhase = 'none';
const recorderChanged = (): void => {
  share();
  const phase = recorderPhase();
  const before = seenPhase;
  seenPhase = phase;
  // D'une session en cours à la pause, ou de la pause à la suite : ni départ, ni fin, ni session restaurée.
  const byHand = applying === 0 && before !== phase && before !== 'none' && phase !== 'none';
  if (byHand && latest && isShared() && pause?.paused !== (phase === 'paused')) pause = notePause(phase === 'paused', pause, latest, Date.now());
  // La fin d'une session partagée se dit aussi, même le timer arrêté avant elle : la montre la croirait en cours.
  if (sharedPhase() !== toldPhase) tellTimer();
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
      // Un timer de muscu mis en pause au poignet avant le départ, repris ici.
      void startWaiting();
      tellTimer();
    });
    share();
    seenPhase = recorderPhase();
    subscribeToRecorder(recorderChanged);
    subscribeStoredSettings(() => {
      if (settingsTimer !== null) clearTimeout(settingsTimer);
      settingsTimer = setTimeout(() => { if (settingsMessage().v !== toldSettings) tellSettings(); }, SETTINGS_DELAY_MS);
    });
    document.addEventListener('visibilitychange', () => void startWaiting());
  }).catch(() => undefined);
};
