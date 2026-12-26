import { describe, expect, it } from 'vitest';
import { BATEAU_ACTIVITY, MARCHE_ACTIVITY, MUSCU_ACTIVITY, TESTS_ACTIVITY } from '../core/activities';
import { runCommand, runLaps, startRun, timerStateAt, workoutFromBlocks, type IntervalWorkout } from './intervalTimer';
import {
  isNewerPause, mergeRuns, notePause, readTimerJournal, readWatchMessage, takesOver, watchActivityCard, watchSettingsMessage, watchTimerMessage, type PauseSharing,
} from './watchTimer';

const T0 = 1_700_000_000_250;
const NO_SHARING: PauseSharing = { pause: null, phase: 'none' };
const workout: IntervalWorkout = { reps: 3, workS: 30, restS: 20 };

describe('timer partagé avec la montre', () => {
  it('relit de la montre ce que le téléphone lui envoie, blocs et commandes compris', () => {
    const blocks = workoutFromBlocks([{ kind: 'libre', label: 'Récupération', durationS: 60 }, { kind: 'series', ...workout }]);
    const run = runCommand(runCommand(startRun(blocks!, T0), 'pause', T0 + 5000), 'resume', T0 + 9000);
    const sharing = { pause: { paused: true, atMs: T0 + 7000 }, phase: 'paused' as const };
    const message = watchTimerMessage(run, MARCHE_ACTIVITY, false, sharing);
    expect(message).toMatchObject({ i: [1_700_000_000, 250], c: [0, 5000, 1, 9000], r: 1, e: 0, s: [0, 7000], p: 2 });
    const read = readWatchMessage({ ...message, a: 'a-marche' });
    expect(read).toStrictEqual({ type: 'timer', run, recording: true, activityId: 'a-marche', sharing });
  });

  it('pause de l’enregistrement : la plus récente fait foi, la reprise à date égale, et toujours après la dernière connue', () => {
    const run = startRun(workout, T0);
    const paused = { paused: true, atMs: T0 + 5000 };
    const resumed = { paused: false, atMs: T0 + 5000 };
    expect([isNewerPause(paused, null), isNewerPause(null, paused), isNewerPause(paused, paused)]).toStrictEqual([true, false, false]);
    expect([isNewerPause(resumed, paused), isNewerPause(paused, resumed)]).toStrictEqual([true, false]);
    // L'horloge de la montre en avance d'une seconde : la reprise d'ici passe quand même après sa pause.
    expect(notePause(false, paused, run, T0 + 4000)).toStrictEqual({ paused: false, atMs: T0 + 5001 });
    expect(notePause(true, null, run, T0 - 10)).toStrictEqual({ paused: true, atMs: T0 });
  });

  it('version d’avant ou clé abîmée : le timer se lit, sans partage de la pause', () => {
    const good = { ...watchTimerMessage(startRun(workout, T0), null, false, NO_SHARING), a: '' };
    expect(readWatchMessage(good)).toMatchObject({ type: 'timer', sharing: { pause: null, phase: 'none' } });
    for (const bad of [{ s: undefined }, { p: undefined }, { s: [0] }, { s: [2, 10] }, { s: [0, -1] }, { p: 3 }]) {
      expect(readWatchMessage({ ...good, ...bad })).toMatchObject({ type: 'timer', sharing: null });
    }
  });

  it('une séance du Timer ne fait pas enregistrer la montre', () => {
    // Elle sait pourtant que le téléphone, lui, enregistre.
    expect(watchTimerMessage(startRun(workout, T0, 'timer'), MARCHE_ACTIVITY, false, { pause: null, phase: 'on' })).toMatchObject({ r: 0, p: 1, s: [] });
    expect(watchTimerMessage(startRun(workout, T0), MUSCU_ACTIVITY, false, { pause: null, phase: 'on' })).toMatchObject({ r: 0, p: 1 });
  });

  it('une séance du Timer porte `k`, pour rester hors du journal de la montre ; un fractionné, non', () => {
    expect(watchTimerMessage(startRun(workout, T0, 'timer'), null, false, NO_SHARING)).toMatchObject({ k: 1 });
    expect(watchTimerMessage(startRun(workout, T0), null, false, NO_SHARING)).not.toHaveProperty('k');
  });

  it('réunit les commandes des deux côtés sans doublon, dans l’ordre du temps', () => {
    const base = startRun(workout, T0);
    const phone = runCommand(base, 'skip', T0 + 10_000);
    const watch = runCommand(base, 'pause', T0 + 4000);
    const both = mergeRuns(phone, watch);
    expect(both.commands.map((c) => c.kind)).toStrictEqual(['pause', 'skip']);
    expect(mergeRuns(both, watch)).toBe(both);
    expect(timerStateAt(both, T0 + 20_000)).toStrictEqual(timerStateAt(mergeRuns(watch, phone), T0 + 20_000));
  });

  it('prend un timer plus récent qui court, jamais un ancien ni un fini', () => {
    const run = startRun(workout, T0);
    expect(takesOver(run, null, T0 + 1000)).toBe(true);
    expect(takesOver(run, T0 + 1, T0 + 1000)).toBe(false);
    expect(takesOver(run, null, T0 + 900_000)).toBe(false);
  });

  it('écarte un message abîmé', () => {
    const good = watchTimerMessage(startRun(workout, T0), null, false, NO_SHARING);
    for (const bad of [null, 12, {}, { ...good, i: [1] }, { ...good, w: [[1, 3]] }, { ...good, w: [[2, 1, 1, 1]] }, { ...good, c: [0] }, { ...good, c: [9, 1] }]) {
      expect(readWatchMessage(bad)).toBeNull();
    }
    expect(readWatchMessage({ t: 'h', q: 1, m: 5 })).toStrictEqual({ type: 'hello', asks: true });
    expect(readWatchMessage({ t: 'ok', i: [1_700_000_000, 250], n: 2 })).toStrictEqual({ type: 'ack', startedAtMs: T0, commands: 2, sharing: null });
  });

  it('envoie les activités à leur couleur du thème sombre, sans muscu ni tests, et la dernière séance en tête', () => {
    expect(watchActivityCard(MARCHE_ACTIVITY)).toStrictEqual(['a-marche', 'Marche', 20, 0xf66b75]);
    expect(watchActivityCard(BATEAU_ACTIVITY)?.[2]).toBe(10);
    expect(watchActivityCard(MUSCU_ACTIVITY)).toBeNull();
    expect(watchActivityCard(TESTS_ACTIVITY)).toBeNull();
    const preset = { id: 'p', name: 'Court', workout };
    expect(watchSettingsMessage([], [{ id: 'q', name: 'Long', workout: { ...workout, reps: 8 } }, preset], workout).p)
      .toStrictEqual([['Court', [[1, 3, 30, 20]]], ['Long', [[1, 8, 30, 20]]]]);
  });
});

describe('journal des timers d’une session de la montre (élément 355)', () => {
  /** La même liste que l'essai « essaiJournalDesTimers » de la montre (`TrackerEssais.mc`), qui l'écrit : un seul format. */
  const JOURNAL = [
    1, 2, 0,
    2, 3, 25939, 61696, 250, 101, 60, 3, 30, 20, 0, 5000, 16384, 9000, 32769, 4464,
    1, 0, 25939, 61896, 0, 2, 15, 0,
  ];
  const full = (words: readonly number[], length = 96): number[] => [...words, ...new Array<number>(length - words.length).fill(0xffff)];
  /** Le journal, un mot changé. */
  const altered = (at: number, word: number): number[] => full(JOURNAL.map((w, k) => (k === at ? word : w)));

  it('redonne les timers de la montre : blocs, départ à la milliseconde, commandes', () => {
    const first = workoutFromBlocks([{ kind: 'libre', label: 'Récupération', durationS: 60 }, { kind: 'series', ...workout }])!;
    const run = [['pause', 5000], ['resume', 9000], ['skip', 70_000]] as const;
    expect(readTimerJournal(full(JOURNAL))).toStrictEqual([
      { workout: first, startedAtMs: T0, commands: run.map(([kind, ms]) => ({ kind, atMs: T0 + ms })) },
      { workout: { reps: 2, workS: 15, restS: 0 }, startedAtMs: 1_700_000_200_000, commands: [] },
    ]);
  });

  it('ses répétitions sont celles qu’un timer du téléphone aurait faites', () => {
    const [run] = readTimerJournal(full(JOURNAL));
    const phone = runCommand(runCommand(runCommand(startRun(run.workout, T0), 'pause', T0 + 5000), 'resume', T0 + 9000), 'skip', T0 + 70_000);
    const end = T0 + 200_000;
    expect(runLaps(run, end)).toStrictEqual(runLaps(phone, end));
    // 3 s de départ, 60 s de récupération et 4 s de pause : le premier travail, passé après 3 s.
    expect(runLaps(run, end)[1]).toMatchObject({ kind: 'travail', rep: 1, startMs: T0 + 67_000, endMs: T0 + 70_000 });
  });

  it('vide, d’une autre version, tronqué ou abîmé : aucun timer, jamais d’erreur', () => {
    expect(readTimerJournal(undefined)).toEqual([]);
    expect(readTimerJournal([])).toEqual([]);
    expect(readTimerJournal(full([1, 0, 0]))).toEqual([]);
    expect(readTimerJournal(full([]))).toEqual([]);
    expect(readTimerJournal(altered(0, 2))).toEqual([]);
    // Coupé à chaque longueur : jamais un timer inventé.
    for (let length = 0; length < JOURNAL.length; length++) expect(readTimerJournal(JOURNAL.slice(0, length)), `${length} mots`).toEqual([]);
    expect(readTimerJournal(JOURNAL)).toHaveLength(2);
    // Plus de timers, de blocs ou de commandes qu'il n'y en a.
    for (const [at, word] of [[1, 3], [3, 40], [4, 201], [4, 60]] as const) expect(readTimerJournal(altered(at, word)), `mot ${at}`).toEqual([]);
    // Millisecondes, nom de bloc, répétitions, durée hors bornes ; commandes à l'envers ; mot qui n'en est pas un.
    for (const [at, word] of [[7, 1000], [8, 110], [9, 0], [10, 0], [11, 0], [16, 4000], [5, -1], [6, 0.5]] as const) {
      expect(readTimerJournal(altered(at, word)), `mot ${at}`).toEqual([]);
    }
  });

  it('un timer omis par la montre ne cache pas les autres', () => {
    expect(readTimerJournal(altered(2, 1))).toHaveLength(2);
  });

  it('un départ dont une moitié vaut 65535 se lit', () => {
    const [run] = readTimerJournal(full([1, 1, 0, 1, 0, 25939, 0xffff, 0, 2, 15, 0]));
    expect(run.startedAtMs).toBe((25939 * 0x10000 + 0xffff) * 1000);
  });
});
