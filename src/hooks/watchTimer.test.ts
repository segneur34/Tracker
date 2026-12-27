import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IntervalRun } from '../recording/intervalTimer';

/** La montre et l'enregistreur simulés : messages envoyés, écouteur, enregistrements demandés. */
const watch = vi.hoisted(() => ({
  sent: [] as Record<string, unknown>[], receive: undefined as unknown as (message: unknown) => void, starts: [] as string[], opened: 0,
  /** Source et options du dernier départ. */
  startedWith: null as [unknown, { heartRate?: unknown } | undefined] | null,
}));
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
    startRecording: exclusive(async (activity: { id: string }, source: unknown, options?: { heartRate?: unknown }) => {
      watch.starts.push(activity.id);
      watch.startedWith = [source, options];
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
/** La ceinture simulée : celle retenue, son état, qui la tient. */
const strap = vi.hoisted(() => ({ saved: null as { address: string; name: string } | null, state: 'off', refused: false, holders: [] as string[], listeners: [] as ((s: string) => void)[] }));
const setStrap = (state: string): void => {
  strap.state = state;
  [...strap.listeners].forEach((l) => l(state));
};
vi.mock('../platform/heartRate', async (importOriginal) => ({
  ...await importOriginal<typeof import('../platform/heartRate')>(),
  savedBelt: () => strap.saved,
  beltState: () => strap.state,
  subscribeBeltState: (l: (s: string) => void) => { strap.listeners.push(l); return () => { strap.listeners = strap.listeners.filter((x) => x !== l); }; },
  holdBelt: async (holder: string) => {
    if (strap.refused) throw new Error('Bluetooth éteint');
    strap.holders.push(holder);
    return () => undefined;
  },
  releaseBelt: (holder: string) => { strap.holders = strap.holders.filter((h) => h !== holder); },
}));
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
  Object.assign(watch, { sent: [], starts: [], opened: 0, startedWith: null });
  Object.assign(strap, { saved: null, state: 'off', refused: false, holders: [], listeners: [] });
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

describe('timer de muscu lancé au poignet : une muscu s’enregistre ici (éléments 364 et 375)', () => {
  const settle = () => vi.advanceTimersByTimeAsync(10);
  /** Ce que dit la montre d'aujourd'hui : elle n'enregistre pas, et donne son activité du moment, sans rapport. */
  const muscuTimer = (extra: Record<string, unknown> = {}) => timer({ k: 1, r: 0, s: [], p: 0, ...extra });
  const show = async () => {
    page.visibilityState = 'visible';
    page.listeners.forEach((l) => l());
    await settle();
  };
  const writeActivities = async (change: (all: import('../core/activities').Activity[]) => import('../core/activities').Activity[], recordActivity?: string) => {
    const settings = await import('../settings/storedSettings');
    settings.updateStoredSettings((stored) => ({ ...stored, activities: change(settings.readStoredActivities()), recordActivity }));
  };

  it('la muscu part, sans GPS, une seule fois ; la montre apprend qu’elle court sans enregistrer elle aussi', async () => {
    watch.receive(muscuTimer());
    await settle();
    expect(current()).toMatchObject({ kind: 'timer', startedAtMs: T0 });
    expect(watch.starts).toStrictEqual(['muscu']);
    expect(watch.startedWith).toStrictEqual([null, { heartRate: null }]);
    const last = watch.sent.at(-1);
    expect(last).toMatchObject({ t: 'tm', k: 1, r: 0, e: 0, p: 1 });
    expect(last).not.toHaveProperty('a');
    // Session finie au téléphone, timer toujours là : rien ne repart.
    setRecorder({ status: 'idle', activity: null });
    watch.receive(muscuTimer({ c: [2, 1500] }));
    await show();
    expect(watch.starts).toHaveLength(1);
  });

  it('l’activité est la dernière muscu enregistrée, pas la première, et le reste', async () => {
    await writeActivities((all) => [...all, { ...all.find((a) => a.base === 'muscu')!, id: 'gainage', name: 'Gainage' }], 'gainage');
    watch.receive(muscuTimer());
    await settle();
    expect(watch.starts).toStrictEqual(['gainage']);
    expect((await import('../settings/storedSettings')).lastRecordActivity()?.id).toBe('gainage');
  });

  it('Tracker pas à l’écran : la montre dit de l’ouvrir, la muscu part à l’ouverture', async () => {
    page.visibilityState = 'hidden';
    watch.receive(muscuTimer());
    await settle();
    expect(watch.starts).toHaveLength(0);
    expect(watch.sent.at(-1)).toMatchObject({ e: 1, r: 0, p: 0 });
    await show();
    expect(watch.starts).toStrictEqual(['muscu']);
    expect(watch.sent.at(-1)).toMatchObject({ e: 0, r: 0, p: 1 });
  });

  it('timer fini ou arrêté avant l’ouverture de Tracker, ou déjà clos : rien ne démarre', async () => {
    page.visibilityState = 'hidden';
    watch.receive(muscuTimer());
    watch.receive(muscuTimer({ c: [3, 900] }));
    await show();
    expect(watch.starts).toHaveLength(0);
    page.visibilityState = 'hidden';
    watch.receive(muscuTimer({ i: [1_800_000_001, 0] }));
    await vi.advanceTimersByTimeAsync(200_000);
    await show();
    expect(watch.starts).toHaveLength(0);
    watch.receive(muscuTimer({ i: [1_800_000_002, 0] }));
    await settle();
    expect(watch.starts).toHaveLength(0);
  });

  it('timer mis en pause au poignet avant le départ : la muscu attend la reprise, du poignet ou d’ici', async () => {
    page.visibilityState = 'hidden';
    watch.receive(muscuTimer());
    watch.receive(muscuTimer({ c: [0, 1500] }));
    await show();
    expect(watch.starts).toHaveLength(0);
    expect(watch.sent.at(-1)).toMatchObject({ e: 0 });
    watch.receive(muscuTimer({ c: [0, 1500, 1, 1800] }));
    await settle();
    expect(watch.starts).toStrictEqual(['muscu']);

    setRecorder({ status: 'idle', activity: null });
    watch.receive(muscuTimer({ i: [1_800_000_001, 0], c: [0, 10] }));
    await settle();
    expect(watch.starts).toHaveLength(1);
    interval.resumeIntervals();
    await settle();
    expect(watch.starts).toHaveLength(2);
  });

  it('enregistrement déjà en cours ici : rien ne démarre, ni maintenant ni après lui', async () => {
    setRecorder({ status: 'recording', activity: { id: 'wingfoil' } });
    watch.receive(muscuTimer());
    await settle();
    expect(watch.sent.at(-1)).toMatchObject({ r: 0, e: 0 });
    setRecorder({ status: 'idle', activity: null });
    await show();
    expect(watch.starts).toHaveLength(0);
  });

  it('aucune activité de muscu visible : le timer court seul, la montre ne dit pas d’ouvrir Tracker', async () => {
    await writeActivities((all) => all.map((a) => (a.base === 'muscu' ? { ...a, hidden: true } : a)));
    page.visibilityState = 'hidden';
    watch.receive(muscuTimer());
    await settle();
    expect(current()).toMatchObject({ kind: 'timer' });
    expect(watch.sent.at(-1)).toMatchObject({ e: 0, r: 0 });
    await show();
    expect(watch.starts).toHaveLength(0);
  });

  it('un timer lancé ici en « Timer » n’enregistre toujours rien, même redit ou mis en pause par la montre', async () => {
    interval.startIntervals({ reps: 3, workS: 30, restS: 20 }, 'timer');
    const { i } = watch.sent.at(-1)!;
    expect(watch.sent.at(-1)).toMatchObject({ k: 1, r: 0, e: 0 });
    watch.receive(muscuTimer({ i }));
    watch.receive(muscuTimer({ i, c: [0, 500] }));
    watch.receive(muscuTimer({ i, c: [0, 500, 1, 900] }));
    await show();
    expect(current()?.commands).toHaveLength(2);
    expect(watch.starts).toHaveLength(0);
  });

  it('pause partagée des deux côtés, la montre n’enregistrant pas', async () => {
    watch.receive(muscuTimer());
    await settle();
    // « Tout en pause » au poignet, puis la reprise.
    watch.receive(muscuTimer({ c: [0, 5000], s: [0, 5000] }));
    await settle();
    expect(recorder.state).toMatchObject({ status: 'paused', pausedReason: 'manual' });
    expect(watch.sent.at(-1)).toMatchObject({ s: [0, 5000], p: 2, r: 0, e: 0 });
    watch.receive(muscuTimer({ c: [0, 5000, 1, 9000], s: [1, 9000] }));
    await settle();
    expect(recorder.state.status).toBe('recording');
    // Pause du timer seul : l'enregistrement continue.
    watch.receive(muscuTimer({ c: [0, 5000, 1, 9000, 0, 12_000], s: [1, 9000] }));
    await settle();
    expect(recorder.state.status).toBe('recording');
    // Pause faite ici : dite à la montre.
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    expect(watch.sent.at(-1)).toMatchObject({ s: [0, expect.any(Number)], p: 2, r: 0 });
    expect(watch.starts).toHaveLength(1);
  });

  const BELT = { address: 'aa', name: 'Ceinture' };
  it('ceinture retenue : prise si elle répond, tenue jusqu’au départ puis rendue', async () => {
    Object.assign(strap, { saved: BELT, state: 'connecting' });
    watch.receive(muscuTimer());
    await vi.advanceTimersByTimeAsync(4000);
    expect(watch.starts).toHaveLength(0);
    expect(strap.holders).toStrictEqual(['montre']);
    setStrap('connected');
    await settle();
    expect(watch.startedWith).toStrictEqual([null, { heartRate: BELT }]);
    expect(strap.holders).toHaveLength(0);
  });

  it('ceinture muette ou refusée : la muscu part quand même, chronométrée', async () => {
    Object.assign(strap, { saved: BELT, state: 'connecting' });
    watch.receive(muscuTimer());
    await vi.advanceTimersByTimeAsync(10_100);
    expect(watch.startedWith).toStrictEqual([null, { heartRate: null }]);
    setRecorder({ status: 'idle', activity: null });
    strap.refused = true;
    watch.receive(muscuTimer({ i: [1_800_000_011, 0] }));
    await settle();
    expect(watch.starts).toHaveLength(2);
    expect(watch.startedWith).toStrictEqual([null, { heartRate: null }]);
  });

  it('Tracker quitté pendant que la ceinture se cherche : la montre dit de l’ouvrir, le départ attend le retour', async () => {
    Object.assign(strap, { saved: BELT, state: 'connecting' });
    watch.receive(muscuTimer());
    await settle();
    page.visibilityState = 'hidden';
    setStrap('connected');
    await settle();
    expect(watch.starts).toHaveLength(0);
    expect(watch.sent.at(-1)).toMatchObject({ e: 1 });
    await show();
    expect(watch.starts).toStrictEqual(['muscu']);
  });

  it('un second timer pendant la recherche de la ceinture : une seule muscu, et la ceinture reste tenue pour elle', async () => {
    Object.assign(strap, { saved: BELT, state: 'connecting' });
    watch.receive(muscuTimer());
    await vi.advanceTimersByTimeAsync(3000);
    watch.receive(muscuTimer({ i: [1_800_000_003, 0] }));
    await vi.advanceTimersByTimeAsync(7500);
    expect(watch.starts).toHaveLength(0);
    expect(strap.holders).toContain('montre');
    setStrap('connected');
    await settle();
    expect(watch.starts).toStrictEqual(['muscu']);
    expect(strap.holders).toHaveLength(0);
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
