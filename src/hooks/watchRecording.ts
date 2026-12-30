import type { Activity } from '../core/activities';
import { sportFamily } from '../core/sportProfiles';
import { STORAGE_KEYS } from '../core/storageKeys';
import { watchSessionOf } from '../library/watchActivities';
import { jsonStore } from '../platform/storage';
import { sendToWatchApp } from '../platform/watchApp';
import {
  DEPARTURE_RULES, adoptDeparture, departureAckMessage, departureMessage, isFresh, knowsDeparture, latestPause, mayStartFrom,
  type DepartureMessage, type PhoneDeparture, type WatchDepartureState,
} from '../recording/watchDeparture';
import { isNewerPause, notePause, watchActivityCard, type RecordingPause, type RecordingPhase } from '../recording/watchTimer';
import { lastRecordedOrFirst, visibility } from '../settings/storedSettings';
import { getRecorderState, getRecordingStartMs, type RecorderState } from './useRecorder';
import { followWatchPause, isFollowingWatch, onScreen, recorderPhase, startForWatch } from './watchStart';

/**
 * Un seul geste pour enregistrer sur la montre et sur le téléphone, sans timer (élément 377) : lancée d'un côté, une
 * sortie part de l'autre, et ses pauses faites à la main se partagent. La fin reste propre à chaque appareil. Forme des
 * messages et règles : `recording/watchDeparture.ts`. Dès qu'un timer relie la session à la montre, `watchTimer.ts` dit
 * tout et l'on se tait ici : jamais deux voies pour une même pause. C'est lui qui écoute la montre et l'enregistreur.
 *
 * Rien de ce que dit la montre n'arrête ni ne remplace ce qui s'enregistre ici : au plus une pause, qu'elle lève aussi.
 * Android refuse de démarrer un enregistrement quand Tracker n'est pas à l'écran : la montre dit alors de l'ouvrir, et
 * l'enregistrement part à l'ouverture, sur un message récent d'elle, donc jamais après la fin de sa session.
 */

/** Répétition d'un état que la montre n'a pas confirmé, et nombre d'essais avant de ralentir. */
const REPEAT_MS = 4000;
const FAST_REPEATS = 15;
const SLOW_REPEAT_MS = 30_000;
/** Ensuite, on n'insiste sans limite que pour une sortie en cours des deux côtés : une reprise hors de portée doit passer. */
const MAX_UNANSWERED_MS = 600_000;

/** Ce que `watchTimer.ts` prête, qui importe ce fichier : la session est liée à un timer ; proposer d'ouvrir la montre. */
interface WatchLinks {
  isShared: () => boolean;
  proposeOpening: () => void;
}
let links: WatchLinks = { isShared: () => false, proposeOpening: () => undefined };

/** Gardé sur l'appareil : une page relancée retrouve la sortie, et ne relance pas ce qui vient d'être arrêté. */
interface StoredDeparture {
  /** Départ de la session de l'enregistreur, et celui de la sortie partagée, plus ancien s'il vient de la montre. */
  sessionMs: number | null;
  departureMs: number | null;
  pause: RecordingPause | null;
  /** Dernière fin voulue ici. */
  endedMs: number | null;
  /** La montre a su la fin de cette sortie. */
  told: boolean;
}
const NOTHING_STORED: StoredDeparture = { sessionMs: null, departureMs: null, pause: null, endedMs: null, told: true };
let stored = NOTHING_STORED;

/** Une session que la montre peut suivre s'enregistre ici. */
let active = false;
/** Elle a couru avec un timer : `watchTimer.ts` en dit tout, jusqu'à sa fin. */
let led = false;
/** La sortie dont on parle à la montre : celle d'ici, ou celle de la montre à laquelle on répond. */
let departureMs: number | null = null;
let pause: RecordingPause | null = null;
/** Une pause de la montre plus ancienne n'arrête pas une session lancée ici après elle. */
let pausesFromMs = 0;
/** Dernier état dit par la montre. */
let peer: WatchDepartureState | null = null;
/** Sortie de la montre qui attend pour partir ici : Tracker à l'écran, ou qu'elle reprenne. */
let request: WatchDepartureState | null = null;
/** Départ demandé par la montre, en préparation, et le dernier tenté : une seule fois chacun. */
let preparing: number | null = null;
let tried: number | null = null;
/** Ce que la montre a confirmé, ce qu'on lui a envoyé en dernier, et ce qu'on lui a déjà répondu : une réponse n'en appelle pas d'autre. */
let known: PhoneDeparture | null = null;
let sent: PhoneDeparture | null = null;
let replied: PhoneDeparture | null = null;
/** La montre connaît ces messages. */
let answered = false;
let repeats = 0;
let toldMs = 0;
let repeatTimer: ReturnType<typeof setTimeout> | null = null;
let seenPhase: RecordingPhase = 'none';
/** Une session interrompue attendait qu'on la continue ou la finisse. */
let seenInterrupted = false;

const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const readStored = (): StoredDeparture => {
  const value = jsonStore.read<Partial<StoredDeparture>>(STORAGE_KEYS.watchDeparture);
  if (typeof value !== 'object' || value === null) return NOTHING_STORED;
  const kept = value.pause;
  return {
    sessionMs: isTime(value.sessionMs) ? value.sessionMs : null, departureMs: isTime(value.departureMs) ? value.departureMs : null,
    pause: typeof kept === 'object' && kept !== null && isTime(kept.atMs) ? { paused: kept.paused === true, atMs: kept.atMs } : null,
    endedMs: isTime(value.endedMs) ? value.endedMs : null, told: value.told !== false,
  };
};
const save = (patch: Partial<StoredDeparture>): void => {
  stored = { ...stored, ...patch };
  jsonStore.write(STORAGE_KEYS.watchDeparture, stored);
};

const ledByTimer = (): boolean => {
  if (active && links.isShared()) led = true;
  return active && led;
};

/** Ce qu'on dit à la montre ; `null` : rien. */
const mine = (): PhoneDeparture | null =>
  (departureMs === null ? null : { departureMs, phase: active ? recorderPhase() : 'none', pause, openPhone: request?.phase === 'on' });

const stopRepeat = (): void => {
  if (repeatTimer !== null) clearTimeout(repeatTimer);
  repeatTimer = null;
};

/** Redit l'état d'ici plus tard, tant que la montre ne l'a pas confirmé. */
const repeatLater = (): void => {
  stopRepeat();
  const delay = repeats < FAST_REPEATS ? REPEAT_MS : SLOW_REPEAT_MS;
  const together = answered && active && peer?.phase !== 'none';
  if (!together && Date.now() + delay - toldMs > MAX_UNANSWERED_MS) return;
  repeatTimer = setTimeout(send, delay);
};

const send = (): void => {
  stopRepeat();
  const state = mine();
  if (state === null || ledByTimer()) return;
  sendToWatchApp(departureMessage(state, getRecorderState().activity, Date.now()));
  sent = state;
  repeats += 1;
  if (!knowsDeparture(known, state)) repeatLater();
};

/** L'état d'ici a changé : à dire jusqu'à ce que la montre le confirme. */
const tell = (): void => {
  repeats = 0;
  toldMs = Date.now();
  send();
};

/** L'activité choisie au poignet, même cachée ici ; sinon, dans sa famille, la dernière enregistrée ou la première montrée. */
const activityOf = ({ activityId, fitCode }: WatchDepartureState): Activity | null => {
  const { activities, shownActivities } = visibility.get();
  const followed = (activity: Activity): boolean => watchActivityCard(activity) !== null;
  const chosen = activities.find((a) => a.id === activityId);
  if (chosen && followed(chosen)) return chosen;
  const sport = fitCode === null ? undefined : watchSessionOf({ activite: fitCode })?.sport;
  return sport === undefined ? null : lastRecordedOrFirst(shownActivities(sportFamily(sport)).filter(followed));
};

/** Une session d'ici se ferme ou se range : un départ n'a qu'à l'attendre. */
const isClosing = ({ status, pending, analyzing }: RecorderState): boolean => status === 'stopping' || (pending !== null && analyzing);

/** Démarre l'enregistrement que la montre demande, une fois par sortie, si rien ne l'en empêche plus. */
const startRequest = async (): Promise<void> => {
  const nowMs = Date.now();
  if (request?.phase !== 'on' || preparing !== null || !onScreen() || !isFresh(request.sentMs, nowMs)) return;
  const recorder = getRecorderState();
  if (isClosing(recorder)) return;
  const asked = request;
  request = null;
  const activity = activityOf(asked);
  if (recorder.status !== 'idle' || recorder.pending !== null || activity === null || !mayStartFrom(asked.departureMs, nowMs, stored.endedMs)) {
    tell();
    return;
  }
  preparing = asked.departureMs;
  tried = asked.departureMs;
  const theirs = (): WatchDepartureState | null => (peer?.departureMs === asked.departureMs ? peer : null);
  // Une commande encore en route (fin de la session d'avant) ferait ignorer le départ : il passe après elle.
  followWatchPause(() => null);
  try {
    await startForWatch({
      activity, remember: true, wanted: () => (theirs()?.phase ?? 'none') !== 'none', held: () => theirs()?.phase === 'paused',
      postpone: () => {
        request = theirs();
        tried = null;
      },
    });
  } finally {
    preparing = null;
    if (!active) {
      // Refusé, remis ou abandonné : la montre doit le savoir ; partie depuis pour une autre sortie, elle l'attend.
      tell();
      void startRequest();
    }
  }
};

/** Met l'enregistrement dans l'état de la dernière pause ou reprise ; une pause, seulement si la montre y est encore. */
const followPause = (): void => followWatchPause(() => {
  if (!active || ledByTimer() || pause === null) return null;
  if (!pause.paused) return false;
  return peer?.phase === 'paused' && pause.atMs >= pausesFromMs ? true : null;
});

/** Une session vient de commencer ici, à la demande de la montre ou non, ou est retrouvée après une page relancée. */
const begin = (): void => {
  const { activity } = getRecorderState();
  request = null;
  led = false;
  active = activity !== null && watchActivityCard(activity) !== null;
  if (!active) return;
  if (ledByTimer()) {
    departureMs = null;
    return;
  }
  const nowMs = Date.now();
  const startedMs = getRecordingStartMs() ?? nowMs;
  const asked = preparing !== null && peer?.departureMs === preparing;
  pausesFromMs = startedMs;
  if (stored.sessionMs === startedMs && stored.departureMs !== null) {
    ({ departureMs, pause } = stored);
  } else {
    const theirs = peer !== null && peer.phase !== 'none' && (asked || isFresh(peer.sentMs, nowMs)) ? peer : null;
    // Partie pour elle, c'est sa sortie, même si l'autorisation du GPS s'est fait attendre.
    const adopted = theirs === null ? null
      : asked ? Math.min(startedMs, theirs.departureMs) : adoptDeparture(startedMs, theirs.departureMs, nowMs);
    departureMs = adopted ?? startedMs;
    pause = adopted === null || theirs === null ? null : theirs.pause;
    if (asked) pausesFromMs = departureMs;
  }
  known = null;
  replied = null;
  save({ sessionMs: startedMs, departureMs, pause, told: false });
  tell();
  if (pause?.paused && recorderPhase() === 'on') followPause();
};

/** La session d'ici est finie : la montre l'apprend, et continue la sienne. */
const end = (): void => {
  active = false;
  if (led) {
    departureMs = null;
    stopRepeat();
    return;
  }
  tell();
};

/** L'enregistreur a changé, y compris à chaque position reçue ; après `watchTimer.ts`, qui sait alors si un timer le lie. */
export const departureRecorderChanged = (): void => {
  const recorder = getRecorderState();
  const phase = recorderPhase();
  const before = seenPhase;
  seenPhase = phase;
  // Un départ se prépare déjà, d'où qu'il vienne.
  if (recorder.status === 'starting') request = null;
  // Fin voulue : « Arrêter », ou « Finir » une session interrompue.
  const interrupted = recorder.pending?.canContinue === true;
  if ((active && recorder.status === 'stopping' && before !== 'none') || (seenInterrupted && recorder.status === 'idle' && !recorder.pending)) {
    save({ endedMs: Date.now() });
  }
  seenInterrupted = interrupted;
  if (before === 'none' && phase !== 'none') {
    begin();
    if (active && !led) links.proposeOpening();
  } else if (before !== 'none' && phase === 'none') {
    if (active) end();
  } else if (before !== phase) {
    if (!active || ledByTimer() || departureMs === null) return;
    // Faite ici, elle se note même si la dernière connue dit déjà pareil : la montre a pu reprendre entre-temps, sans l'avoir dit.
    if (!isFollowingWatch()) {
      pause = notePause(phase === 'paused', pause, { startedAtMs: departureMs }, Date.now());
      save({ pause });
    }
    tell();
  } else if (phase === 'none' && request !== null) void startRequest();
};

/** Une seule réponse à chaque message : l'état d'ici si la montre l'ignore et qu'on ne vient pas de le lui répondre, sinon un accusé. */
const answer = (message: WatchDepartureState): void => {
  const state = mine();
  const settled = state === null || preparing !== null || getRecorderState().status === 'starting' || knowsDeparture(known, state);
  if (!settled && !knowsDeparture(replied, state)) {
    replied = state;
    tell();
    return;
  }
  sendToWatchApp(departureAckMessage(message, message.departureMs === departureMs ? pause : message.pause));
  // Elle est de nouveau à portée : ce qu'elle ignore encore lui est redit sans attendre la répétition lente.
  if (settled) return;
  repeats = 0;
  toldMs = Date.now();
  repeatLater();
};

/** La montre dit sa sortie pendant qu'une session s'enregistre ici : la même, au plus ancien départ, ou chacune la sienne. */
const join = (message: WatchDepartureState, nowMs: number): void => {
  if (departureMs === null) return;
  if (message.departureMs !== departureMs) {
    const adopted = message.phase !== 'none' && isFresh(message.sentMs, nowMs) ? adoptDeparture(departureMs, message.departureMs, nowMs) : null;
    if (adopted === null) return;
    // Elle parle d'un autre départ que le nôtre : relancée, elle a oublié celui qu'elle avait confirmé, à lui redire.
    if (adopted === departureMs) known = null;
    else {
      departureMs = adopted;
      save({ departureMs });
    }
  }
  if (!isNewerPause(message.pause, pause)) return;
  ({ pause } = message);
  save({ pause });
  followPause();
};

/** La montre enregistre, rien ici : l'enregistrement part, tout de suite ou plus tard, ou la montre apprend qu'il ne partira pas. */
const consider = (message: WatchDepartureState, nowMs: number): void => {
  const recorder = getRecorderState();
  ({ departureMs, pause } = message);
  const free = (recorder.status === 'idle' && recorder.pending === null) || isClosing(recorder);
  request = free && tried !== message.departureMs && mayStartFrom(message.departureMs, nowMs, stored.endedMs) && activityOf(message) !== null
    ? message : null;
  void startRequest();
};

/** Un message de la montre sur sa sortie, ou l'accusé de la nôtre. */
export const receiveDeparture = (message: DepartureMessage): void => {
  answered = true;
  if (message.type === 'ack') {
    if (sent === null || sent.departureMs !== message.departureMs || sent.phase !== message.phase || isNewerPause(sent.pause, message.pause)) return;
    known = sent;
    const state = mine();
    if (state !== null && knowsDeparture(known, state)) stopRepeat();
    if (known.phase === 'none' && known.departureMs === stored.departureMs && !stored.told) save({ told: true });
    return;
  }
  const nowMs = Date.now();
  // Liée ici à un timer que la montre ne suit pas encore : rien n'est pris, sa pause ne se dit pas connue.
  if (ledByTimer()) {
    sendToWatchApp(departureAckMessage(message, message.departureMs === departureMs ? pause : null));
    return;
  }
  // Bien plus vieux que le dernier reçu (daté au plus de maintenant, l'horloge de la montre ayant pu avancer puis se
  // corriger) : rien à en apprendre, elle n'a plus à le redire.
  if (peer !== null && Math.min(peer.sentMs, nowMs) - message.sentMs > DEPARTURE_RULES.freshMs) {
    sendToWatchApp(departureAckMessage(message, message.pause));
    return;
  }
  peer = message;
  if (known?.departureMs === message.departureMs) known = { ...known, pause: latestPause(known.pause, message.pause) };
  if (active) join(message, nowMs);
  else if (message.phase === 'none') request = null;
  else if (getRecorderState().status !== 'starting' && preparing !== message.departureMs) consider(message, nowMs);
  answer(message);
};

/** L'application de la montre vient de s'ouvrir : une sortie en cours, ou dont elle ignore la fin, lui est redite. */
export const tellDepartureToOpenedWatch = (): void => {
  const state = mine();
  if (state === null || preparing !== null || ledByTimer() || (!active && knowsDeparture(known, state))) return;
  known = null;
  tell();
};

/** Tracker revient à l'écran : l'enregistrement attendu part, ou la montre est interrogée si son dernier message date. */
const screenShown = (): void => {
  if (request === null || !onScreen()) return;
  const nowMs = Date.now();
  if (isFresh(request.sentMs, nowMs)) {
    void startRequest();
    return;
  }
  if (!mayStartFrom(request.departureMs, nowMs, stored.endedMs)) request = null;
  known = null;
  tell();
};

/** Branche le partage des enregistrements, une fois, par `startWatchTimer`, la montre écoutée. */
export const startWatchRecording = (from: WatchLinks): void => {
  links = from;
  stored = readStored();
  seenPhase = recorderPhase();
  const { status, pending, saved } = getRecorderState();
  seenInterrupted = pending?.canContinue === true;
  // « Arrêter » demandé pendant que la page relancée reprenait la session, donc avant cette écoute : en route, ou déjà rangée.
  if (status === 'stopping' || pending?.recovered === false || saved?.rangedBy === 'finish') save({ endedMs: Date.now() });
  if (seenPhase !== 'none') begin();
  else if (!stored.told && stored.departureMs !== null) {
    // Finie ou coupée sans que la montre l'ait su : dit pendant ce lancement, jamais aux suivants.
    ({ departureMs, pause } = stored);
    save({ told: true });
    tell();
  }
  document.addEventListener('visibilitychange', screenShown);
};
