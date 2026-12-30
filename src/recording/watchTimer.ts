import { shadeForTheme, type Activity } from '../core/activities';
import { hasPositions, isSilentSport, isTestSport } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import {
  INTERVAL_FREE_LABELS, timerStateAt, workoutBlocks, workoutFromBlocks, workoutLabel,
  type IntervalBlock, type IntervalCommand, type IntervalPreset, type IntervalRun, type IntervalWorkout,
} from './intervalTimer';

/**
 * Le timer de fractionné partagé avec l'application de la montre (élément 352) : forme des messages, calcul pur. La
 * montre (`montre/source/commun/Liaison.mc`, `montre/source/entrainement/`) et le téléphone s'envoient la séance,
 * l'instant de son départ et ses commandes datées, jamais le décompte : chacun compte de son côté, et un message perdu,
 * redit ou arrivé dans le désordre ne change rien. Deux timers de même départ sont le même.
 *
 * Un message : dictionnaire de textes, d'entiers de 32 bits et de listes ; un instant y est [secondes, millisecondes].
 * Une clé inconnue y est ignorée, un numéro de commande inconnu fait rejeter le message : du neuf passe par une clé
 * neuve (`s` et `p`, la pause de l'enregistrement, élément 353 ; `k`, une séance du Timer, élément 355, dans les deux
 * sens depuis l'élément 364), jamais par une commande de plus.
 *
 * Les listes de la montre (« cfg » : `a` les activités, `p` les séances de fractionné, `u` les timers) portent leur version
 * `v`, un entier tiré de leur contenu (élément 363). La montre dit la version qu'elle garde dans chaque « h » : la même
 * qu'ici, un « cfg » réduit à `v` le lui confirme ; une autre, les listes partent. Un « h » sans `v` vient d'une montre
 * d'avant, un « cfg » sans `v` d'un téléphone d'avant.
 */

/** Commandes, par leur numéro dans les messages. */
const COMMANDS: readonly IntervalCommand[] = ['pause', 'resume', 'skip', 'stop'];
const MAX_COMMANDS = 200;
const MAX_WATCH_ACTIVITIES = 24;
const MAX_NAME = 28;
/** Taille d'un message que le SDK de Garmin refuse au-delà (16 384 octets), avec une marge. */
export const MAX_WATCH_BYTES = 16_000;

type Message = Record<string, unknown>;
type Blocks = number[][];
/** Une activité pour la montre : identifiant, nom, code du fichier FIT (`montre/LISEZMOI.md`), couleur 0xRRVVBB. */
type WatchActivityCard = [string, string, number, number];

/** Code du fichier FIT de chaque calcul ; absent : l'activité n'est pas proposée sur la montre. */
const FIT_CODES: Partial<Record<SportType, number>> = {
  wingfoil: 9, bateau: 10, kite: 2, windsurf: 3, running: 20, cycling: 40, surf: 60, 'run-intervals': 80, 'bike-intervals': 81,
};

/** Un entier entre deux bornes comprises, dans un message de la montre. */
export const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

const encodeBlocks = (workout: IntervalWorkout): Blocks =>
  workoutBlocks(workout).map((b) => (b.kind === 'series' ? [1, b.reps, b.workS, b.restS] : [0, INTERVAL_FREE_LABELS.indexOf(b.label), b.durationS]));

const decodeBlocks = (value: unknown): IntervalWorkout | null => {
  if (!Array.isArray(value)) return null;
  const blocks: IntervalBlock[] = [];
  for (const item of value as unknown[]) {
    if (!Array.isArray(item)) return null;
    const [kind, a, b, c] = item as number[];
    if (kind === 1) blocks.push({ kind: 'series', reps: a, workS: b, restS: c });
    else if (kind === 0 && INTERVAL_FREE_LABELS[a]) blocks.push({ kind: 'libre', label: INTERVAL_FREE_LABELS[a], durationS: b });
    else return null;
  }
  return workoutFromBlocks(blocks);
};

/** Un instant dans un message : [secondes depuis 1970, millisecondes]. */
export const encodeInstant = (ms: number): number[] => [Math.floor(ms / 1000), Math.floor(ms) % 1000];
/** Un instant lu d'un message de la montre, en millisecondes ; `null` s'il n'en est pas un. */
export const decodeInstant = (value: unknown): number | null =>
  Array.isArray(value) && isInt(value[0], 1, 0x7fffffff) && isInt(value[1], 0, 999) ? value[0] * 1000 + value[1] : null;

/**
 * La dernière pause ou reprise de l'enregistrement demandée à la main, d'un côté ou de l'autre, pendant ce timer : la
 * plus récente fait foi (`isNewerPause`), les précédentes ne servent plus à rien. Le timer n'y est pour rien : ses
 * pauses à lui sont dans ses commandes. Jamais une pause automatique.
 */
export interface RecordingPause {
  paused: boolean;
  atMs: number;
}

/** L'enregistrement d'un appareil : aucun, en cours (pause automatique comprise), en pause demandée à la main. */
export type RecordingPhase = 'none' | 'on' | 'paused';
/** Les mêmes, par leur numéro dans les messages (clé `p`). */
export const PHASES: readonly RecordingPhase[] = ['none', 'on', 'paused'];

/** Ce que chaque message dit de l'enregistrement : la dernière pause ou reprise (clé `s`), et l'état d'un appareil (clé `p`). */
export interface PauseSharing {
  pause: RecordingPause | null;
  phase: RecordingPhase;
}

/** [0 pause ou 1 reprise, millisecondes depuis le départ du timer ou de la sortie], vide sans aucune. */
export const encodePause =(pause: RecordingPause | null, startedAtMs: number): number[] =>
  pause === null ? [] : [pause.paused ? 0 : 1, Math.max(0, pause.atMs - startedAtMs)];

/** Pause et état lus d'un message ; `null` : clés absentes (version d'avant ce partage) ou abîmées, le reste du message valant toujours. */
export const decodeSharing =({ s, p }: Message, startedAtMs: number): PauseSharing | null => {
  if (!Array.isArray(s) || !isInt(p, 0, PHASES.length - 1)) return null;
  if (s.length === 0) return { pause: null, phase: PHASES[p] };
  const [kind, offsetMs] = s as unknown[];
  return s.length === 2 && isInt(kind, 0, 1) && isInt(offsetMs, 0, 0x7fffffff)
    ? { pause: { paused: kind === 0, atMs: startedAtMs + offsetMs }, phase: PHASES[p] } : null;
};

/** Carte d'une activité pour la montre ; `null` si elle n'y a pas sa place (muscu, tests, nuit). */
export const watchActivityCard = (activity: Activity): WatchActivityCard | null => {
  const code = FIT_CODES[activity.base];
  if (code === undefined || !hasPositions(activity.base) || isSilentSport(activity.base) || isTestSport(activity.base)) return null;
  return [activity.id, activity.name.slice(0, MAX_NAME), code, parseInt(shadeForTheme(activity.color, true).slice(1), 16)];
};

/** Une liste de séances et la dernière lancée, telles que les Réglages les gardent (`IntervalSettings`). */
interface WatchPresets {
  presets: readonly IntervalPreset[];
  last: IntervalWorkout;
}

/** Les séances gardées, et elles seules ; la dernière lancée en tête si elle en est. */
const encodePresets = ({ presets, last }: WatchPresets): unknown[] => {
  const label = workoutLabel(last);
  const same = presets.find((p) => workoutLabel(p.workout) === label);
  const list = same ? [same, ...presets.filter((p) => p !== same)] : presets;
  return list.map((p) => [p.name.slice(0, MAX_NAME), encodeBlocks(p.workout)]);
};

/** Octets d'un message une fois écrit par le SDK de Garmin (mesuré sur sa version 2.4.0) ; au plus, un texte répété n'y étant gardé qu'une fois. */
export const watchMessageBytes = (message: unknown): number => {
  const size = (value: unknown): number => {
    if (typeof value === 'string') return 8 + new TextEncoder().encode(value).length;
    if (Array.isArray(value)) return 5 + value.reduce((sum: number, item) => sum + size(item), 0);
    if (typeof value === 'object' && value !== null) return 5 + Object.entries(value).reduce((sum, [key, item]) => sum + size(key) + size(item), 0);
    return 5;
  };
  return 16 + size(message);
};

/** La version de listes : un entier positif de 31 bits tiré de leur contenu (FNV-1a), 0 disant à la montre « aucune liste ». */
const contentVersion = (content: unknown): number => {
  let hash = 0x811c9dc5;
  for (const char of new TextEncoder().encode(JSON.stringify(content))) hash = Math.imul(hash ^ char, 0x01000193);
  return (hash & 0x7fffffff) || 1;
};

/** Un message « cfg », avec la version de ses listes. */
export type WatchSettingsMessage = Message & { v: number };

/**
 * Les listes pour la montre : les activités montrées, à leur couleur, les séances de fractionné gardées et les timers
 * (muscu). Les mêmes qu'ici : une séance retirée n'y est plus, même lancée en dernier. Un message trop gros pour le SDK
 * (des dizaines de séances de vingt blocs) perd les dernières de la liste la plus longue.
 */
export const watchSettingsMessage = (activities: readonly Activity[], intervals: WatchPresets, timers: WatchPresets): WatchSettingsMessage => {
  const a = activities.map(watchActivityCard).filter((card) => card !== null).slice(0, MAX_WATCH_ACTIVITIES);
  const [p, u] = [encodePresets(intervals), encodePresets(timers)];
  while (watchMessageBytes({ t: 'cfg', v: 0, a, p, u }) > MAX_WATCH_BYTES) (p.length >= u.length ? p : u).pop();
  return { t: 'cfg', v: contentVersion([a, p, u]), a, p, u };
};

/** La montre a déjà les listes d'ici : rien que leur version, pour qu'elle cesse de les demander. */
export const watchSettingsKnownMessage = (version: number): Message => ({ t: 'cfg', v: version });

/** Le timer pour la montre ; `recording` : l'activité enregistrée ici, `null` sinon ; `openPhone` : Tracker est à ouvrir pour enregistrer. */
export const watchTimerMessage = (run: IntervalRun, recording: Activity | null, openPhone: boolean, { pause, phase }: PauseSharing): Message => {
  const card = recording && run.kind !== 'timer' ? watchActivityCard(recording) : null;
  return {
    t: 'tm', i: encodeInstant(run.startedAtMs), n: workoutLabel(run.workout).slice(0, MAX_NAME), w: encodeBlocks(run.workout),
    c: run.commands.flatMap(({ kind, atMs }) => [COMMANDS.indexOf(kind), Math.max(0, Math.round(atMs - run.startedAtMs))]),
    r: card ? 1 : 0, ...(card ? { a: card } : {}), e: openPhone ? 1 : 0,
    s: encodePause(pause, run.startedAtMs), p: PHASES.indexOf(phase),
    // Une séance du Timer (muscu) : la montre la montre, sans enregistrer ni la prendre pour les répétitions de sa trace.
    ...(run.kind === 'timer' ? { k: 1 } : {}),
  };
};

/** Accusé d'un timer de la montre qui n'apprend rien, ou refusé parce que clos : elle n'a plus à le redire. */
export const watchAckMessage = (run: IntervalRun, pause: RecordingPause | null): Message =>
  ({ t: 'ok', i: encodeInstant(run.startedAtMs), n: run.commands.length, s: encodePause(pause, run.startedAtMs) });

export type WatchMessage =
  /**
   * La montre est ouverte ; `asks` : elle veut ses listes et le timer ; `version` : celle des listes qu'elle garde, 0 sans
   * liste, `null` d'une montre d'avant, qui ne la dit pas.
   */
  | { type: 'hello'; asks: boolean; version: number | null }
  /** La montre connaît ce timer, avec tant de commandes ; `sharing.phase` : ce qu'elle sait de l'enregistrement d'ici. */
  | { type: 'ack'; startedAtMs: number; commands: number; sharing: PauseSharing | null }
  /**
   * Le timer de la montre, `run.kind` à « timer » pour une séance du Timer (muscu) choisie au poignet ; `recording` : elle
   * enregistre, jamais dit d'une séance du Timer ; `activityId` : son activité, `null` si inconnue ;
   * `sharing` : la pause de l'enregistrement et l'état du sien, `null` d'une montre qui ne les partage pas.
   */
  | { type: 'timer'; run: IntervalRun; recording: boolean; activityId: string | null; sharing: PauseSharing | null };

/** Un message de la montre ; `null` s'il n'a pas la forme attendue. */
export const readWatchMessage = (value: unknown): WatchMessage | null => {
  if (typeof value !== 'object' || value === null) return null;
  const m = value as Message;
  if (m.t === 'h') return { type: 'hello', asks: m.q === 1, version: isInt(m.v, 0, 0x7fffffff) ? m.v : null };
  const startedAtMs = decodeInstant(m.i);
  if (startedAtMs === null) return null;
  const sharing = decodeSharing(m, startedAtMs);
  if (m.t === 'ok') return isInt(m.n, 0, MAX_COMMANDS) ? { type: 'ack', startedAtMs, commands: m.n, sharing } : null;
  const workout = decodeBlocks(m.w);
  if (m.t !== 'tm' || workout === null || !Array.isArray(m.c) || m.c.length % 2 !== 0 || m.c.length > 2 * MAX_COMMANDS) return null;
  const commands: IntervalRun['commands'] = [];
  for (let i = 0; i < m.c.length; i += 2) {
    const [kind, offsetMs] = [m.c[i] as unknown, m.c[i + 1] as unknown];
    if (!isInt(kind, 0, COMMANDS.length - 1) || !isInt(offsetMs, 0, 0x7fffffff)) return null;
    commands.push({ kind: COMMANDS[kind], atMs: startedAtMs + offsetMs });
  }
  const muscu = m.k === 1;
  return {
    type: 'timer', run: { workout, startedAtMs, commands, ...(muscu ? { kind: 'timer' } : {}) }, recording: m.r === 1 && !muscu,
    activityId: typeof m.a === 'string' && m.a !== '' ? m.a : null, sharing,
  };
};

/** Forme du journal des timers (`montre/source/entrainement/JournalTimers.mc`) : sa version, ses bornes, un bloc libre. */
const JOURNAL = { version: 1, headerWords: 3, timerWords: 5, freeBlock: 100 } as const;

/**
 * Les timers de fractionné qu'une session de la montre a vus passer, lus dans le champ `timers` de son fichier FIT
 * (élément 355), un tableau de mots de 16 bits sans signe : version, timers écrits, timers omis faute de place ; puis, par
 * timer, nombre de blocs, nombre de commandes, départ en secondes depuis 1970 (mot haut, mot bas) et ses millisecondes ; un
 * bloc de séries (répétitions, travail, repos) ou libre (100 + son nom, durée) ; une commande (son numéro × 0x4000 + le
 * haut de son instant, puis le bas, en millisecondes depuis le départ).
 *
 * Tout ou rien : une version inconnue, un nombre faux ou des mots manquants rendent une liste vide, jamais d'erreur ni de
 * répétitions fausses. Le départ est à l'horloge de la montre, celle des points du même fichier.
 */
export const readTimerJournal = (words: readonly number[] | undefined): IntervalRun[] => {
  if (!words || words[0] !== JOURNAL.version || !words.every((word) => isInt(word, 0, 0xffff))) return [];
  const runs: IntervalRun[] = [];
  let at: number = JOURNAL.headerWords;
  for (let k = 0; k < (words[1] ?? 0); k++) {
    if (at + JOURNAL.timerWords > words.length) return [];
    const [blockCount, commandCount, high, low, ms] = words.slice(at, at + JOURNAL.timerWords);
    at += JOURNAL.timerWords;
    const startedAtMs = decodeInstant([high * 0x10000 + low, ms]);
    if (startedAtMs === null || commandCount > MAX_COMMANDS) return [];
    const blocks: Blocks = [];
    for (let b = 0; b < blockCount; b++) {
      const free = words[at] >= JOURNAL.freeBlock;
      const size = free ? 2 : 3;
      if (at + size > words.length) return [];
      blocks.push(free ? [0, words[at] - JOURNAL.freeBlock, words[at + 1]] : [1, words[at], words[at + 1], words[at + 2]]);
      at += size;
    }
    // Une séance que la saisie corrigerait (bloc nul ou hors bornes) n'est pas celle qui a couru.
    const workout = decodeBlocks(blocks);
    if (workout === null || JSON.stringify(encodeBlocks(workout)) !== JSON.stringify(blocks)) return [];
    if (at + 2 * commandCount > words.length) return [];
    const commands: IntervalRun['commands'] = [];
    for (let c = 0; c < commandCount; c++, at += 2) {
      const atMs = startedAtMs + (words[at] % 0x4000) * 0x10000 + words[at + 1];
      if (c > 0 && atMs < commands[c - 1].atMs) return [];
      commands.push({ kind: COMMANDS[words[at] >> 14], atMs });
    }
    runs.push({ workout, startedAtMs, commands });
  }
  return runs;
};

/** La plus récente des deux est `a` ; à date égale, la reprise l'emporte, des deux côtés. */
export const isNewerPause = (a: RecordingPause | null, than: RecordingPause | null): boolean =>
  a !== null && (than === null || a.atMs > than.atMs || (a.atMs === than.atMs && !a.paused && than.paused));

/** Une pause ou une reprise faite ici, après toute autre connue : l'horloge de la montre peut avancer sur celle d'ici. */
export const notePause = (paused: boolean, last: RecordingPause | null, { startedAtMs }: Pick<IntervalRun, 'startedAtMs'>, nowMs: number): RecordingPause =>
  ({ paused, atMs: Math.max(Math.round(nowMs), startedAtMs, last === null ? 0 : last.atMs + 1) });

/** Le même timer avec les commandes des deux côtés, chacune à sa place dans le temps ; `mine` lui-même si rien n'est neuf. */
export const mergeRuns = (mine: IntervalRun, theirs: IntervalRun): IntervalRun => {
  const fresh = theirs.commands.filter((c) => !mine.commands.some((m) => m.kind === c.kind && Math.round(m.atMs) === c.atMs));
  return fresh.length === 0 ? mine : { ...mine, commands: [...mine.commands, ...fresh].sort((a, b) => a.atMs - b.atMs) };
};

/** Vrai si `theirs` porte déjà toutes les commandes de `mine` : la montre n'a rien à apprendre d'ici. */
export const knowsAllOf = (theirs: IntervalRun, mine: IntervalRun): boolean =>
  mine.commands.every((c) => theirs.commands.some((t) => t.kind === c.kind && Math.round(t.atMs) === Math.round(c.atMs)));

/** Un timer de la montre prend la place de celui d'ici s'il est plus récent et court encore. */
export const takesOver = (theirs: IntervalRun, latestStartMs: number | null, nowMs: number): boolean =>
  (latestStartMs === null || theirs.startedAtMs > latestStartMs) && timerStateAt(theirs, nowMs).phase !== null;
