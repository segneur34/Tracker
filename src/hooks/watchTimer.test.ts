import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IntervalRun } from '../recording/intervalTimer';

/** La montre et l'enregistreur simulés : messages envoyés, écouteur, enregistrements demandés. */
const watch = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[], receive: undefined as unknown as (message: unknown) => void, starts: [] as string[], opened: 0 }));
vi.mock('../platform/watchApp', () => ({
  listenToWatchApp: async (onMessage: (m: unknown) => void) => { watch.receive = onMessage; return true; },
  sendToWatchApp: (m: Record<string, unknown>) => { watch.sent.push(m); },
  proposeWatchAppOpening: () => { watch.opened++; },
}));
const recorder = vi.hoisted(() => ({ state: { status: 'idle', activity: null as unknown }, listeners: [] as (() => void)[] }));
vi.mock('./useRecorder', () => ({
  getRecorderState: () => recorder.state,
  subscribeToRecorder: (l: () => void) => { recorder.listeners.push(l); return () => undefined; },
  noteIntervalRun: () => undefined,
  startRecording: async (activity: { id: string }) => {
    watch.starts.push(activity.id);
    recorder.state = { status: 'recording', activity };
    recorder.listeners.forEach((l) => l());
  },
}));

const T0 = 1_800_000_000_000;
const page = { visibilityState: 'visible', listeners: [] as (() => void)[], addEventListener: (_: string, l: () => void) => { page.listeners.push(l); } };
const timer = (extra: Record<string, unknown> = {}) => ({ t: 'tm', i: [1_800_000_000, 0], n: 'x', w: [[1, 3, 30, 20]], c: [], r: 1, a: 'run-intervals', ...extra });

let interval: typeof import('./useIntervalTimer');
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: T0 + 1000 });
  Object.assign(watch, { sent: [], starts: [], opened: 0 });
  recorder.state = { status: 'idle', activity: null };
  recorder.listeners = [];
  Object.assign(page, { visibilityState: 'visible', listeners: [] });
  vi.stubGlobal('document', page);
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { memory.set(k, v); }, removeItem: (k: string) => { memory.delete(k); } });
  interval = await import('./useIntervalTimer');
  (await import('./watchTimer')).startWatchTimer();
  await vi.advanceTimersByTimeAsync(0);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const current = (): IntervalRun | null => interval.getIntervalRun();

describe('timer lancé d’un côté, suivi de l’autre', () => {
  it('lancé sur la montre : le timer et l’enregistrement partent ici, une seule fois', async () => {
    watch.receive(timer());
    await vi.advanceTimersByTimeAsync(10);
    expect(current()?.startedAtMs).toBe(T0);
    expect(watch.starts).toStrictEqual(['run-intervals']);
    expect(watch.sent.at(-1)).toMatchObject({ t: 'tm', r: 1, e: 0 });
    watch.receive(timer({ c: [0, 500] }));
    await vi.advanceTimersByTimeAsync(10);
    expect(current()?.commands).toStrictEqual([{ kind: 'pause', atMs: T0 + 500 }]);
    expect(watch.starts).toHaveLength(1);
  });

  it('Tracker pas à l’écran : le timer est pris, la montre dit de l’ouvrir, l’enregistrement part au retour', async () => {
    page.visibilityState = 'hidden';
    watch.receive(timer());
    await vi.advanceTimersByTimeAsync(10);
    expect(watch.starts).toHaveLength(0);
    expect(watch.sent.at(-1)).toMatchObject({ e: 1, r: 0 });
    page.visibilityState = 'visible';
    page.listeners.forEach((l) => l());
    await vi.advanceTimersByTimeAsync(10);
    expect(watch.starts).toStrictEqual(['run-intervals']);
    expect(watch.sent.at(-1)).toMatchObject({ e: 0, r: 1 });
  });

  it('lancé ici : redit jusqu’à la confirmation, la montre propose de s’ouvrir ; la fin aussi est dite', async () => {
    interval.startIntervals({ reps: 3, workS: 30, restS: 20 });
    expect(watch.opened).toBe(1);
    await vi.advanceTimersByTimeAsync(4100);
    const timers = () => watch.sent.filter((m) => m.t === 'tm');
    expect(timers()).toHaveLength(2);
    const i = timers()[0].i;
    watch.receive({ t: 'ok', i, n: 0 });
    await vi.advanceTimersByTimeAsync(9000);
    const count = timers().length;
    await vi.advanceTimersByTimeAsync(9000);
    expect(timers()).toHaveLength(count);
    interval.stopAndCloseIntervals();
    expect(watch.sent.at(-1)).toMatchObject({ i, c: [3, expect.any(Number)] });
    // Une nouvelle de la montre sur ce timer fermé ne le rouvre pas.
    watch.receive(timer({ i, r: 1 }));
    expect(current()).toBeNull();
    expect(watch.starts).toHaveLength(0);
  });

  it('montre hors de portée : la pause lui est redite au-delà d’une minute, jusqu’à ce qu’elle réponde', async () => {
    watch.receive(timer());
    interval.pauseIntervals();
    await vi.advanceTimersByTimeAsync(300_000);
    const before = watch.sent.length;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(watch.sent.length).toBe(before + 1);
    watch.receive({ t: 'ok', i: [1_800_000_000, 0], n: 1 });
    await vi.advanceTimersByTimeAsync(31_000);
    const after = watch.sent.length;
    await vi.advanceTimersByTimeAsync(90_000);
    expect(watch.sent.length).toBe(after);
  });

  it('une montre qui a clos le timer redit sa fin : un accusé suffit, sans échange sans fin', async () => {
    watch.receive(timer());
    await vi.advanceTimersByTimeAsync(10);
    // La montre close répond par sa fin à chaque état du timer, jamais par un accusé.
    const closed = timer({ c: [3, 900], r: 0, a: '' });
    let exchanges = 0;
    for (let seen = watch.sent.length; exchanges < 10; exchanges++) {
      watch.receive(closed);
      await vi.advanceTimersByTimeAsync(10);
      const replies = watch.sent.slice(seen);
      seen = watch.sent.length;
      if (!replies.some((m) => m.t === 'tm')) break;
    }
    expect(exchanges).toBe(1);
    expect(watch.sent.at(-1)).toMatchObject({ t: 'ok', i: [1_800_000_000, 0] });
    const count = watch.sent.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(watch.sent).toHaveLength(count);
  });

  it('timer arrêté ici puis Tracker relancé : la montre qui l’ignore ne le fait pas repartir', async () => {
    watch.receive(timer());
    await vi.advanceTimersByTimeAsync(10);
    interval.stopAndCloseIntervals();
    vi.resetModules();
    Object.assign(watch, { sent: [], starts: [] });
    recorder.state = { status: 'idle', activity: null };
    interval = await import('./useIntervalTimer');
    (await import('./watchTimer')).startWatchTimer();
    await vi.advanceTimersByTimeAsync(0);
    watch.receive(timer({ c: [0, 500] }));
    await vi.advanceTimersByTimeAsync(10);
    expect(current()).toBeNull();
    expect(watch.starts).toHaveLength(0);
    expect(watch.sent.at(-1)).toMatchObject({ t: 'tm', c: [0, 500, 3, expect.any(Number)] });
  });

  it('un timer arrêté depuis longtemps ne revient pas, et une séance sans enregistrement n’enregistre pas', async () => {
    watch.receive(timer({ i: [1_799_990_000, 0] }));
    expect(current()).toBeNull();
    expect(watch.sent.at(-1)).toMatchObject({ t: 'ok', i: [1_799_990_000, 0] });
    watch.receive(timer({ r: 0 }));
    await vi.advanceTimersByTimeAsync(10);
    expect(current()).not.toBeNull();
    expect(watch.starts).toHaveLength(0);
  });
});
