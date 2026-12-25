import { describe, expect, it } from 'vitest';
import { BATEAU_ACTIVITY, MARCHE_ACTIVITY, MUSCU_ACTIVITY, TESTS_ACTIVITY } from '../core/activities';
import { runCommand, startRun, timerStateAt, workoutFromBlocks, type IntervalWorkout } from './intervalTimer';
import { mergeRuns, readWatchMessage, takesOver, watchActivityCard, watchSettingsMessage, watchTimerMessage } from './watchTimer';

const T0 = 1_700_000_000_250;
const workout: IntervalWorkout = { reps: 3, workS: 30, restS: 20 };

describe('timer partagé avec la montre', () => {
  it('relit de la montre ce que le téléphone lui envoie, blocs et commandes compris', () => {
    const blocks = workoutFromBlocks([{ kind: 'libre', label: 'Récupération', durationS: 60 }, { kind: 'series', ...workout }]);
    const run = runCommand(runCommand(startRun(blocks!, T0), 'pause', T0 + 5000), 'resume', T0 + 9000);
    const message = watchTimerMessage(run, MARCHE_ACTIVITY, false);
    expect(message).toMatchObject({ i: [1_700_000_000, 250], c: [0, 5000, 1, 9000], r: 1, e: 0 });
    const read = readWatchMessage({ ...message, a: 'a-marche' });
    expect(read).toStrictEqual({ type: 'timer', run, recording: true, activityId: 'a-marche' });
  });

  it('une séance du Timer ne fait pas enregistrer la montre', () => {
    expect(watchTimerMessage(startRun(workout, T0, 'timer'), MARCHE_ACTIVITY, false)).toMatchObject({ r: 0 });
    expect(watchTimerMessage(startRun(workout, T0), MUSCU_ACTIVITY, false)).toMatchObject({ r: 0 });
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
    const good = watchTimerMessage(startRun(workout, T0), null, false);
    for (const bad of [null, 12, {}, { ...good, i: [1] }, { ...good, w: [[1, 3]] }, { ...good, w: [[2, 1, 1, 1]] }, { ...good, c: [0] }, { ...good, c: [9, 1] }]) {
      expect(readWatchMessage(bad)).toBeNull();
    }
    expect(readWatchMessage({ t: 'h', q: 1, m: 5 })).toStrictEqual({ type: 'hello', asks: true });
    expect(readWatchMessage({ t: 'ok', i: [1_700_000_000, 250], n: 2 })).toStrictEqual({ type: 'ack', startedAtMs: T0, commands: 2 });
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
