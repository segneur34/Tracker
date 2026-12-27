import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IntervalRun } from '../recording/intervalTimer';

/** La montre et l'enregistreur simulés : messages envoyés, écouteur, enregistrements demandés. */
const watch = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[], receive: undefined as unknown as (message: unknown) => void, starts: [] as string[], opened: 0 }));
vi.mock('../platform/watchApp', () => ({
  listenToWatchApp: async (onMessage: (m: unknown) => void) => { watch.receive = onMessage; return true; },
  sendToWatchApp: (m: Record<string, unknown>) => { watch.sent.push(m); },
  proposeWatchAppOpening: () => { watch.opened++; },
}));
interface Simulated { status: string; pausedReason: 'manual' | 'auto' | null; activity: unknown }
const recorder = vi.hoisted(() => ({
  state: { status: 'idle', pausedReason: null, activity: null } as Simulated, listeners: [] as (() => void)[],
  /** Commande en route : ce que la montre demande attend sa fin, comme `afterCurrent`. */
  busy: null as Promise<void> | null, orders: [] as (boolean | null)[],
}));
const setRecorder = (patch: Partial<Simulated>): void => {
  recorder.state = { ...recorder.state, ...patch };
  recorder.listeners.forEach((l) => l());
};
/** La vraie file des commandes : un départ demandé pendant une autre commande y est ignoré, comme dans l'application. */
vi.mock('./useRecorder', async () => {
  const { afterCurrent, exclusive } = await vi.importActual<typeof import('./recorder/queue')>('./recorder/queue');
  return {
    getRecorderState: () => recorder.state,
    subscribeToRecorder: (l: () => void) => { recorder.listeners.push(l); return () => undefined; },
    noteIntervalRun: () => undefined,
    startRecording: exclusive(async (activity: { id: string }) => {
      watch.starts.push(activity.id);
      // Comme le vrai : rien ne se dit encore avant la fin des préparatifs.
      if (recorder.busy) await recorder.busy;
      setRecorder({ status: 'recording', activity });
    }),
    setRecordingPaused: afterCurrent(async (wanted: () => boolean | null) => {
      while (recorder.busy) await recorder.busy;
      const paused = wanted();
      recorder.orders.push(paused);
      if (paused === true && recorder.state.status === 'recording') setRecorder({ status: 'paused', pausedReason: 'manual' });
      if (paused === false && recorder.state.pausedReason === 'manual') setRecorder({ status: 'recording', pausedReason: null });
    }),
  };
});
/** Réglages de l'activité : sans cadence ni ceinture, le départ ne passe par aucune attente. */
const extras = vi.hoisted(() => ({ cadence: null as boolean | null }));
vi.mock('../settings/storedSettings', async (importOriginal) => {
  const original = await importOriginal<typeof import('../settings/storedSettings')>();
  return { ...original, effectiveCadence: (activity: Parameters<typeof original.effectiveCadence>[0]) => extras.cadence ?? original.effectiveCadence(activity) };
});

const T0 = 1_800_000_000_000;
const page = { visibilityState: 'visible', listeners: [] as (() => void)[], addEventListener: (_: string, l: () => void) => { page.listeners.push(l); } };
const timer = (extra: Record<string, unknown> = {}) => ({ t: 'tm', i: [1_800_000_000, 0], n: 'x', w: [[1, 3, 30, 20]], c: [], r: 1, a: 'run-intervals', ...extra });

let interval: typeof import('./useIntervalTimer');
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: T0 + 1000 });
  Object.assign(watch, { sent: [], starts: [], opened: 0 });
  Object.assign(recorder, { state: { status: 'idle', pausedReason: null, activity: null }, listeners: [], busy: null, orders: [] });
  Object.assign(page, { visibilityState: 'visible', listeners: [] });
  extras.cadence = null;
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
    recorder.state = { status: 'idle', pausedReason: null, activity: null };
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

describe('timer de muscu choisi au poignet (élément 364)', () => {
  it('montré ici comme un timer, rien ne s’enregistre, même dit par une montre qui enregistre', async () => {
    watch.receive(timer({ k: 1, r: 1, s: [], p: 1 }));
    await vi.advanceTimersByTimeAsync(10);
    expect(current()).toMatchObject({ kind: 'timer', startedAtMs: T0 });
    expect(watch.starts).toHaveLength(0);
    // Rien n'attend non plus que Tracker revienne à l'écran, et la montre n'a rien à ouvrir ni à enregistrer.
    expect(watch.sent.at(-1)).toMatchObject({ t: 'tm', k: 1, r: 0, e: 0 });
    page.listeners.forEach((l) => l());
    await vi.advanceTimersByTimeAsync(10);
    expect(watch.starts).toHaveLength(0);
    watch.receive(timer({ k: 1, r: 0, c: [0, 1500] }));
    expect(current()).toMatchObject({ kind: 'timer', commands: [{ kind: 'pause' }] });
  });
});

describe('pause de l’enregistrement, partagée avec la montre (élément 353)', () => {
  const settle = () => vi.advanceTimersByTimeAsync(10);
  /** Timer et enregistrement partis des deux côtés, la montre à jour. */
  const together = async () => {
    watch.receive(timer({ s: [], p: 1 }));
    await settle();
    watch.receive({ t: 'ok', i: [1_800_000_000, 0], n: 0, s: [], p: 1 });
    expect(recorder.state.status).toBe('recording');
    watch.sent.length = 0;
  };

  it('tout en pause au poignet : timer et enregistrement s’arrêtent ici ; un appui reprend les deux', async () => {
    await together();
    watch.receive(timer({ c: [0, 5000], s: [0, 5000], p: 2 }));
    await settle();
    expect(recorder.state).toMatchObject({ status: 'paused', pausedReason: 'manual' });
    expect(current()?.commands).toHaveLength(1);
    // Sa propre pause lui revient telle quelle, avec l'état d'ici.
    expect(watch.sent.at(-1)).toMatchObject({ t: 'tm', s: [0, 5000], p: 2, r: 1 });
    watch.receive(timer({ c: [0, 5000, 1, 9000], s: [1, 9000], p: 1 }));
    await settle();
    expect(recorder.state.status).toBe('recording');
    expect(watch.sent.at(-1)).toMatchObject({ s: [1, 9000], p: 1 });
  });

  it('pause du timer seul au poignet : l’enregistrement continue', async () => {
    await together();
    watch.receive(timer({ c: [0, 5000], s: [], p: 1 }));
    await settle();
    expect(recorder.state.status).toBe('recording');
    expect(recorder.orders).toHaveLength(0);
  });

  it('pause faite ici : dite à la montre, sans toucher au timer, redite jusqu’à ce qu’elle la connaisse', async () => {
    await together();
    const atMs = Date.now() - T0;
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    expect(watch.sent).toHaveLength(1);
    expect(watch.sent[0]).toMatchObject({ s: [0, atMs], p: 2, c: [] });
    // Un accusé parti avant elle ne la fait pas oublier.
    watch.receive({ t: 'ok', i: [1_800_000_000, 0], n: 0, s: [], p: 1 });
    await vi.advanceTimersByTimeAsync(4100);
    expect(watch.sent).toHaveLength(2);
    watch.receive({ t: 'ok', i: [1_800_000_000, 0], n: 0, s: [0, atMs], p: 2 });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(watch.sent).toHaveLength(2);
    expect(recorder.orders).toHaveLength(0);
  });

  it('la pause automatique n’est jamais envoyée', async () => {
    await together();
    setRecorder({ status: 'paused', pausedReason: 'auto' });
    setRecorder({ status: 'recording', pausedReason: null });
    await settle();
    expect(watch.sent).toHaveLength(0);
  });

  it('montre et téléphone se redisent la même chose : l’échange s’arrête', async () => {
    await together();
    const paused = timer({ c: [], s: [0, 5000], p: 2 });
    let exchanges = 0;
    for (let seen = watch.sent.length; exchanges < 10; exchanges++) {
      watch.receive(paused);
      await settle();
      const replies = watch.sent.slice(seen);
      seen = watch.sent.length;
      if (!replies.some((m) => m.t === 'tm')) break;
    }
    expect(exchanges).toBe(1);
    expect(watch.sent.at(-1)).toMatchObject({ t: 'ok', s: [0, 5000] });
    expect(recorder.orders).toStrictEqual([true]);
  });

  it('une pause arrivée en retard, plus ancienne que la reprise faite ici, ne change rien', async () => {
    await together();
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    setRecorder({ status: 'recording', pausedReason: null });
    watch.receive(timer({ s: [0, 500], p: 2 }));
    await settle();
    expect(recorder.state.status).toBe('recording');
    expect(recorder.orders).toHaveLength(0);
    expect(watch.sent.at(-1)).toMatchObject({ t: 'tm', s: [1, expect.any(Number)], p: 1 });
  });

  it('pause reçue pendant le démarrage : appliquée à sa fin, jamais perdue', async () => {
    let ready!: () => void;
    recorder.busy = new Promise<void>((resolve) => { ready = resolve; });
    watch.receive(timer({ s: [], p: 1 }));
    await settle();
    expect(watch.starts).toHaveLength(1);
    watch.receive(timer({ s: [0, 1500], p: 2 }));
    await settle();
    expect(recorder.state.status).toBe('idle');
    recorder.busy = null;
    ready();
    await settle();
    expect(recorder.state).toMatchObject({ status: 'paused', pausedReason: 'manual' });
    // La pause d'ici vient de la montre : elle ne lui revient pas comme une neuve.
    expect(watch.sent.at(-1)).toMatchObject({ s: [0, 1500], p: 2 });
  });

  it('reprise d’ici encore en route quand la montre met en pause : la pause, plus récente, l’emporte', async () => {
    await together();
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    let ready!: () => void;
    recorder.busy = new Promise<void>((resolve) => { ready = resolve; });
    await vi.advanceTimersByTimeAsync(1000);
    watch.receive(timer({ s: [0, 50_000], p: 2 }));
    await settle();
    setRecorder({ status: 'recording', pausedReason: null });
    recorder.busy = null;
    ready();
    await settle();
    expect(recorder.state.status).toBe('paused');
    expect(watch.sent.at(-1)).toMatchObject({ s: [0, 50_000], p: 2 });
  });

  it('pause puis reprise de la montre pendant une commande : une seule issue, la reprise', async () => {
    await together();
    let ready!: () => void;
    recorder.busy = new Promise<void>((resolve) => { ready = resolve; });
    watch.receive(timer({ s: [0, 5000], p: 2 }));
    watch.receive(timer({ s: [1, 6000], p: 1 }));
    await settle();
    recorder.busy = null;
    ready();
    await settle();
    expect(recorder.state.status).toBe('recording');
    expect(recorder.orders).toStrictEqual([false, false]);
    expect(watch.sent.at(-1)).toMatchObject({ s: [1, 6000], p: 1 });
  });

  it('timer lancé au poignet, session de la montre en pause : l’enregistrement d’ici attend la reprise', async () => {
    watch.receive(timer({ s: [], p: 2 }));
    await settle();
    expect(watch.starts).toHaveLength(0);
    expect(watch.sent.at(-1)).toMatchObject({ e: 0, p: 0 });
    watch.receive(timer({ s: [1, 4000], p: 1 }));
    await settle();
    expect(watch.starts).toStrictEqual(['run-intervals']);
    expect(watch.sent.at(-1)).toMatchObject({ p: 1 });
  });

  it('sans cadence ni ceinture, la reprise de la montre ne prend pas la place du départ qu’elle demande', async () => {
    extras.cadence = false;
    watch.receive(timer({ c: [0, 2000], s: [0, 2000], p: 2 }));
    await settle();
    expect(watch.starts).toHaveLength(0);
    watch.receive(timer({ c: [0, 2000, 1, 4000], s: [1, 4000], p: 1 }));
    await settle();
    expect(watch.starts).toStrictEqual(['run-intervals']);
    expect(recorder.state.status).toBe('recording');
  });

  it('premier message d’un timer portant déjà une reprise : l’enregistrement part', async () => {
    extras.cadence = false;
    watch.receive(timer({ c: [0, 200, 1, 400], s: [1, 400], p: 1 }));
    await settle();
    expect(watch.starts).toStrictEqual(['run-intervals']);
    expect(recorder.state.status).toBe('recording');
  });

  it('timer arrêté, puis enregistrement arrêté ici : la montre apprend que le téléphone n’enregistre plus', async () => {
    await together();
    interval.stopAndCloseIntervals();
    expect(watch.sent.at(-1)).toMatchObject({ c: [3, expect.any(Number)], p: 1 });
    setRecorder({ status: 'idle', activity: null });
    expect(watch.sent.at(-1)).toMatchObject({ t: 'tm', p: 0, r: 0 });
  });

  it('timer fini, session en cours : la pause se partage encore ; la session suivante, elle, n’est plus liée', async () => {
    await together();
    await vi.advanceTimersByTimeAsync(140_000);
    watch.receive(timer({ s: [0, 141_000], p: 2 }));
    await settle();
    expect(recorder.state.status).toBe('paused');
    setRecorder({ status: 'idle', pausedReason: null, activity: null });
    setRecorder({ status: 'recording', activity: { id: 'wingfoil' } });
    await settle();
    watch.sent.length = 0;
    recorder.orders.length = 0;
    watch.receive(timer({ s: [0, 150_000], p: 2 }));
    await settle();
    expect(recorder.state.status).toBe('recording');
    expect(recorder.orders).toStrictEqual([null]);
    watch.sent.length = 0;
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    expect(watch.sent).toHaveLength(0);
  });

  it('montre d’avant ce partage : la pause d’ici ne la fait pas redire sans fin, celle du timer marche comme avant', async () => {
    watch.receive(timer());
    await settle();
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    watch.receive({ t: 'ok', i: [1_800_000_000, 0], n: 0 });
    watch.sent.length = 0;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(watch.sent).toHaveLength(0);
    watch.receive(timer({ c: [0, 5000] }));
    await settle();
    watch.receive(timer({ c: [0, 5000] }));
    await settle();
    expect(watch.sent.map((m) => m.t)).toStrictEqual(['tm', 'ok']);
    expect(recorder.state.status).toBe('paused');
  });
});
