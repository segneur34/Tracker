import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ACTIVITIES, type Activity } from '../core/activities';
import { STORAGE_KEYS } from '../core/storageKeys';

/** La montre et l'enregistreur simulés, comme dans `watchTimer.test.ts`, avec le départ de la session. */
const watch = vi.hoisted(() => ({
  sent: [] as Record<string, unknown>[], receive: undefined as unknown as (message: unknown) => void, starts: [] as string[], opened: 0,
  startedWith: null as { motion?: unknown; heartRate?: unknown } | null,
}));
vi.mock('../platform/watchApp', () => ({
  listenToWatchApp: async (onMessage: (m: unknown) => void) => { watch.receive = onMessage; return true; },
  sendToWatchApp: (m: Record<string, unknown>) => { watch.sent.push(m); },
  proposeWatchAppOpening: () => { watch.opened++; },
}));
interface Simulated {
  status: string; pausedReason: 'manual' | 'auto' | null; activity: { id: string } | null; analyzing: boolean;
  pending: { canContinue: boolean; recovered?: boolean } | null; saved: { rangedBy: string } | null;
}
const IDLE: Simulated = { status: 'idle', pausedReason: null, activity: null, pending: null, analyzing: false, saved: null };
const recorder = vi.hoisted(() => ({
  state: null as unknown as Simulated, listeners: [] as (() => void)[], startedAtMs: null as number | null,
  /** Commande en route, départ qui échoue (GPS refusé). */
  busy: null as Promise<void> | null, refused: false,
}));
const setRecorder = (patch: Partial<Simulated>): void => {
  recorder.state = { ...recorder.state, ...patch };
  recorder.listeners.forEach((l) => l());
};
vi.mock('./useRecorder', async () => {
  const { afterCurrent, exclusive } = await vi.importActual<typeof import('./recorder/queue')>('./recorder/queue');
  return {
    getRecorderState: () => recorder.state,
    getRecordingStartMs: () => (recorder.state.status === 'idle' ? null : recorder.startedAtMs),
    subscribeToRecorder: (l: () => void) => { recorder.listeners.push(l); return () => undefined; },
    noteIntervalRun: () => undefined,
    startRecording: exclusive(async (activity: { id: string }, _source: unknown, options?: { motion?: unknown; heartRate?: unknown }) => {
      if (recorder.state.status !== 'idle' || recorder.state.pending) return;
      watch.starts.push(activity.id);
      watch.startedWith = options ?? null;
      recorder.startedAtMs = Date.now();
      setRecorder({ status: 'starting', activity });
      if (recorder.busy) await recorder.busy;
      setRecorder(recorder.refused ? { status: 'idle' } : { status: 'recording' });
    }),
    setRecordingPaused: afterCurrent(async (wanted: () => boolean | null) => {
      const paused = wanted();
      if (paused === true && recorder.state.status === 'recording') setRecorder({ status: 'paused', pausedReason: 'manual' });
      if (paused === false && recorder.state.pausedReason === 'manual') setRecorder({ status: 'recording', pausedReason: null });
    }),
  };
});
vi.mock('../platform/motion', async (importOriginal) => ({
  ...await importOriginal<typeof import('../platform/motion')>(), getMotionCapabilities: async () => ({ available: true }),
}));

const T0 = 1_800_000_000_000;
const S = 1000;
const MIN = 60 * S;
const page = { visibilityState: 'visible', listeners: [] as (() => void)[], addEventListener: (_: string, l: () => void) => { page.listeners.push(l); } };
const instant = (ms: number) => [Math.floor(ms / 1000), ms % 1000];
/** La sortie de la montre, partie à `T0`, dite maintenant. */
const outing = (extra: Record<string, unknown> = {}) => ({ t: 'en', i: instant(T0), d: instant(Date.now()), p: 1, s: [], a: 'surf', c: 60, ...extra });
const ackOf = (m: Record<string, unknown> | undefined) => ({ t: 'ek', i: m?.i, p: m?.p, s: m?.s });
const settle = (ms = 10) => vi.advanceTimersByTimeAsync(ms);
const last = () => watch.sent.at(-1);
const ofType = (t: string) => watch.sent.filter((m) => m.t === t);

let interval: typeof import('./useIntervalTimer');
let settings: typeof import('../settings/storedSettings');
/** Lance la page : modules neufs, mémoire de l'appareil gardée. */
const launch = async () => {
  vi.resetModules();
  recorder.listeners = [];
  page.listeners = [];
  watch.sent = [];
  interval = await import('./useIntervalTimer');
  settings = await import('../settings/storedSettings');
  (await import('./watchTimer')).startWatchTimer();
  await settle(0);
};
beforeEach(async () => {
  vi.useFakeTimers({ now: T0 + 1000 });
  Object.assign(watch, { sent: [], starts: [], opened: 0, startedWith: null });
  Object.assign(recorder, { state: IDLE, startedAtMs: null, busy: null, refused: false });
  page.visibilityState = 'visible';
  vi.stubGlobal('document', page);
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { memory.set(k, v); }, removeItem: (k: string) => { memory.delete(k); } });
  await launch();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const activity = (id: string): Activity => DEFAULT_ACTIVITIES.find((a) => a.id === id)!;
/** Départ fait à la main ici. */
const startHere = (id = 'surf') => {
  recorder.startedAtMs = Date.now();
  setRecorder({ status: 'starting', activity: activity(id) });
  setRecorder({ status: 'recording' });
};
const stopHere = () => {
  setRecorder({ status: 'stopping', pausedReason: null });
  setRecorder({ status: 'idle' });
};
const show = async () => {
  page.visibilityState = 'visible';
  page.listeners.forEach((l) => l());
  await settle();
};
/** Partie de la montre, enregistrée ici, chacun au courant de l'autre. */
const together = async () => {
  watch.receive(outing());
  await settle();
  watch.receive(ackOf(last()));
  expect(recorder.state.status).toBe('recording');
  watch.sent = [];
};

describe('sortie lancée d’un côté, enregistrée de l’autre (élément 377)', () => {
  it('lancée ici : dite à la montre avec sa fiche, l’ouverture proposée, redite jusqu’à l’accusé', async () => {
    startHere();
    expect(watch.opened).toBe(1);
    expect(watch.sent).toStrictEqual([
      { t: 'en', i: instant(Date.now()), d: instant(Date.now()), p: 1, s: [], a: ['surf', 'Surf', 60, expect.any(Number)], e: 0 },
    ]);
    await settle(4100);
    expect(watch.sent).toHaveLength(2);
    expect(watch.sent[1].i).toStrictEqual(watch.sent[0].i);
    watch.receive(ackOf(last()));
    await settle(5 * MIN);
    expect(watch.sent).toHaveLength(2);
  });

  it('lancée au poignet : part ici une seule fois, message doublé ou redit compris', async () => {
    watch.receive(outing());
    watch.receive(outing());
    await settle();
    watch.receive(outing());
    await settle();
    expect(watch.starts).toStrictEqual(['surf']);
    expect(watch.opened).toBe(0);
    expect(ofType('en').at(-1)).toMatchObject({ i: instant(T0), p: 1, e: 0 });
    expect(settings.lastRecordActivity()?.id).toBe('surf');
  });

  it('message perdu : le suivant fait partir ; vieux de 61 s, il ne fait rien partir et la montre est interrogée', async () => {
    await settle(61 * S);
    watch.receive(outing({ d: instant(T0 + 1000) }));
    await settle();
    expect(watch.starts).toHaveLength(0);
    expect(last()).toMatchObject({ t: 'en', i: instant(T0), p: 0, e: 1 });
    watch.receive(outing());
    await settle();
    expect(watch.starts).toStrictEqual(['surf']);
  });

  it('sortie du matin rendue l’après-midi : rien ne part, la montre n’est pas dite à ouvrir', async () => {
    await settle(5 * 60 * MIN);
    watch.receive(outing({ d: instant(T0 + 2000) }));
    await settle();
    await show();
    expect(watch.starts).toHaveLength(0);
    expect(last()).toMatchObject({ t: 'en', p: 0, e: 0 });
  });

  it('au-delà de dix minutes, un message même récent ne fait plus partir', async () => {
    await settle(10 * MIN);
    watch.receive(outing());
    await settle();
    expect(watch.starts).toHaveLength(0);
    expect(last()).toMatchObject({ t: 'en', p: 0, e: 0 });
  });

  it('activité : cachée mais choisie au poignet, sinon de la famille du code, la dernière enregistrée ; aucune, rien ne part', async () => {
    settings.updateStoredSettings((kept) => ({
      ...kept, activities: settings.readStoredActivities().map((a) => (a.id === 'a-vtt' ? { ...a, hidden: true as const } : a)),
    }));
    watch.receive(outing({ a: 'a-vtt', c: 40 }));
    await settle();
    stopHere();
    settings.rememberRecordActivity('a-gravel');
    watch.receive(outing({ i: instant(Date.now() + 5), a: 'inconnue', c: 40 }));
    await settle();
    expect(watch.starts).toStrictEqual(['a-vtt', 'a-gravel']);
    stopHere();
    watch.receive(outing({ i: instant(Date.now() + 5), a: '', c: 20 }));
    await settle();
    expect(watch.starts.at(-1)).toBe('running');
    stopHere();
    watch.receive(outing({ i: instant(Date.now() + 5), a: 'muscu', c: 200 }));
    await settle();
    expect(watch.starts).toHaveLength(3);
    expect(last()).toMatchObject({ p: 0, e: 0 });
  });

  it('les capteurs de l’activité partent avec elle, comme depuis Enregistrer', async () => {
    const { effectiveCadence, effectivePumping, effectiveFoil, effectiveTurns } = settings;
    const run = activity('running');
    watch.receive(outing({ a: 'running', c: 20 }));
    await settle();
    expect(watch.startedWith?.motion ?? null).toStrictEqual(effectiveCadence(run) ? { placement: 'poitrine', foil: false, jumps: false, cadence: true } : null);
    stopHere();
    const foil = activity('a-surf-foil');
    watch.receive(outing({ i: instant(Date.now() + 5), a: foil.id, c: 60 }));
    await settle();
    const measured = effectiveTurns(foil) === true || (effectiveFoil(foil) === true && effectivePumping(foil) === true);
    expect(measured).toBe(true);
    expect(watch.startedWith?.motion).toStrictEqual({ placement: 'poitrine', foil: effectiveFoil(foil), jumps: true, cadence: false });
  });
});

describe('Tracker pas à l’écran', () => {
  beforeEach(async () => {
    page.visibilityState = 'hidden';
    watch.receive(outing());
    await settle();
    expect(watch.starts).toHaveLength(0);
    expect(last()).toMatchObject({ t: 'en', i: instant(T0), p: 0, e: 1 });
    watch.receive(ackOf(last()));
  });

  it('rouvert pendant la sortie : l’enregistrement part, la montre l’apprend', async () => {
    await settle(30 * S);
    watch.receive(outing());
    expect(last()).toMatchObject({ t: 'ek', p: 1 });
    await settle(20 * S);
    await show();
    expect(watch.starts).toStrictEqual(['surf']);
    expect(last()).toMatchObject({ t: 'en', i: instant(T0), p: 1, e: 0 });
  });

  it('rouvert sans nouvelle récente : la montre est interrogée d’abord, sa réponse fait partir', async () => {
    await settle(5 * MIN);
    await show();
    expect(watch.starts).toHaveLength(0);
    expect(last()).toMatchObject({ t: 'en', p: 0, e: 1 });
    watch.receive(outing());
    await settle();
    expect(watch.starts).toStrictEqual(['surf']);
  });

  it('rouvert après la fin de la montre, ou plus de dix minutes après : rien ne part', async () => {
    await settle(20 * S);
    watch.receive(outing({ p: 0 }));
    expect(last()).toMatchObject({ t: 'en', p: 0, e: 0 });
    await show();
    page.visibilityState = 'hidden';
    watch.receive(outing({ i: instant(T0 + 5000) }));
    await settle(11 * MIN);
    await show();
    expect(watch.starts).toHaveLength(0);
    expect(last()).toMatchObject({ i: instant(T0 + 5000), p: 0, e: 0 });
  });

  it('en pause au poignet à l’ouverture : le départ attend la reprise', async () => {
    watch.receive(outing({ p: 2, s: [0, 4000] }));
    expect(last()).toMatchObject({ e: 0 });
    await show();
    expect(watch.starts).toHaveLength(0);
    watch.receive(outing({ s: [1, 6000] }));
    await settle();
    expect(watch.starts).toStrictEqual(['surf']);
    expect(recorder.state.status).toBe('recording');
  });
});

describe('ce qui s’enregistre ici n’est jamais arrêté ni remplacé', () => {
  it('deux départs croisés : une seule sortie, au plus ancien départ', async () => {
    await settle(2000);
    startHere();
    watch.receive(outing());
    await settle();
    expect(watch.starts).toHaveLength(0);
    expect(recorder.state.status).toBe('recording');
    expect(last()).toMatchObject({ t: 'en', i: instant(T0), p: 1 });
    // Dans l'autre sens, le départ d'ici est le plus ancien : il reste.
    watch.receive(outing({ i: instant(T0 + 90 * S) }));
    watch.receive(ackOf({ i: instant(T0), p: 1, s: [] }));
    await settle(MIN);
    expect(ofType('en').at(-1)).toMatchObject({ i: instant(T0) });
  });

  it('finie puis relancée au poignet : la montre réapprend le départ commun, garde ses pauses, et l’échange s’arrête', async () => {
    startHere();
    const common = last()!.i;
    watch.receive(ackOf(last()));
    await settle(10 * MIN);
    watch.receive(outing({ i: common, p: 0 }));
    await settle(20 * S);
    // Elle repart sous son propre départ, qu'elle redit tant qu'elle ne sait pas l'autre.
    const again = instant(Date.now());
    watch.sent = [];
    for (let i = 0; i < 4; i++) watch.receive(outing({ i: again }));
    expect(watch.sent.map((m) => m.t)).toStrictEqual(['en', 'ek', 'ek', 'ek']);
    expect(ofType('en')[0]).toMatchObject({ i: common, p: 1 });
    await settle(4100);
    expect(last()).toMatchObject({ t: 'en', i: common, p: 1 });
    watch.receive(ackOf(last()));
    watch.sent = [];
    await settle(5 * MIN);
    expect(watch.sent).toHaveLength(0);
    watch.receive(outing({ i: common, p: 2, s: [0, 15 * MIN] }));
    await settle();
    expect(recorder.state).toMatchObject({ status: 'paused', pausedReason: 'manual' });
    expect(watch.starts).toHaveLength(0);
  });

  it('départs croisés, tous les messages arrivant en double : l’échange s’arrête aussi', async () => {
    startHere();
    const common = last()!.i;
    const theirs = instant(Date.now() + 2000);
    await settle(3000);
    watch.receive(outing({ i: theirs }));
    watch.receive(ackOf(last()));
    watch.receive(outing({ i: theirs }));
    await settle(4100);
    expect(last()).toMatchObject({ t: 'en', i: common });
    watch.receive(ackOf(last()));
    watch.receive(ackOf(last()));
    watch.sent = [];
    await settle(30 * MIN);
    expect(watch.sent).toHaveLength(0);
  });

  it('deux sorties sans rapport : chacune vit seule, la pause de l’une ne touche pas l’autre', async () => {
    await settle(30 * MIN);
    startHere();
    await settle(5 * MIN);
    watch.receive(outing());
    watch.receive(outing({ p: 2, s: [0, 35 * MIN] }));
    await settle();
    expect(recorder.state).toMatchObject({ status: 'recording', activity: { id: 'surf' } });
    expect(last()).toStrictEqual({ t: 'ek', i: instant(T0), p: 2, s: [0, 35 * MIN] });
  });

  it('muscu en cours : rien ne démarre, ni maintenant ni après elle, et rien n’en est dit', async () => {
    startHere('muscu');
    expect(watch.sent).toHaveLength(0);
    expect(watch.opened).toBe(0);
    watch.receive(outing());
    await settle();
    expect(last()).toMatchObject({ t: 'en', i: instant(T0), p: 0, e: 0 });
    stopHere();
    await show();
    expect(watch.starts).toHaveLength(0);
  });

  it('session interrompue en attente : rien ne démarre ; finie, elle ne repart pas à la demande de la montre', async () => {
    setRecorder({ pending: { canContinue: true } });
    watch.receive(outing());
    await settle();
    expect(last()).toMatchObject({ t: 'en', p: 0, e: 0 });
    setRecorder({ pending: null });
    watch.receive(outing());
    await settle();
    expect(watch.starts).toHaveLength(0);
  });

  it('GPS refusé : la montre l’apprend, sans nouvel essai à chacun de ses messages', async () => {
    recorder.refused = true;
    watch.receive(outing());
    await settle();
    expect(last()).toMatchObject({ t: 'en', p: 0, e: 0 });
    watch.receive(outing());
    await settle();
    expect(watch.starts).toHaveLength(1);
  });

  it('finie ici, la montre continue : rien ne repart ; une sortie neuve, si, même pendant le rangement', async () => {
    await together();
    await settle(MIN);
    stopHere();
    expect(last()).toMatchObject({ t: 'en', i: instant(T0), p: 0, e: 0 });
    watch.receive(outing({ p: 2, s: [0, 65 * S] }));
    watch.receive(outing({ s: [1, 70 * S] }));
    await settle();
    expect(watch.starts).toHaveLength(1);
    setRecorder({ pending: { canContinue: false }, analyzing: true });
    watch.receive(outing({ i: instant(Date.now()) }));
    await settle();
    expect(watch.starts).toHaveLength(1);
    setRecorder({ pending: null, analyzing: false });
    await settle();
    expect(watch.starts).toHaveLength(2);
  });

  it('finie sur la montre : l’enregistrement d’ici continue', async () => {
    await together();
    watch.receive(outing({ p: 0, s: [0, 5000] }));
    await settle();
    expect(recorder.state.status).toBe('recording');
    expect(last()).toStrictEqual({ t: 'ek', i: instant(T0), p: 0, s: [0, 5000] });
  });
});

describe('pause partagée sans timer', () => {
  it('du poignet, puis d’ici ; une pause automatique ne se dit pas', async () => {
    await together();
    watch.receive(outing({ p: 2, s: [0, 5000] }));
    await settle();
    expect(recorder.state).toMatchObject({ status: 'paused', pausedReason: 'manual' });
    expect(last()).toMatchObject({ t: 'en', p: 2, s: [0, 5000] });
    watch.receive(outing({ s: [1, 9000] }));
    await settle();
    expect(recorder.state.status).toBe('recording');
    watch.receive(ackOf(last()));
    watch.sent = [];
    setRecorder({ status: 'paused', pausedReason: 'auto' });
    setRecorder({ status: 'recording', pausedReason: null });
    expect(watch.sent).toHaveLength(0);
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    expect(watch.sent).toHaveLength(1);
    expect(last()).toMatchObject({ t: 'en', p: 2, s: [0, expect.any(Number)] });
    const [, offsetMs] = last()!.s as number[];
    expect(offsetMs).toBeGreaterThan(9000);
  });

  it('reprise faite ici hors de portée : redite au-delà de dix minutes, jusqu’à l’accusé', async () => {
    await together();
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    await settle(20 * MIN);
    setRecorder({ status: 'recording', pausedReason: null });
    await settle(30 * MIN);
    const count = watch.sent.length;
    await settle(31 * S);
    expect(watch.sent).toHaveLength(count + 1);
    expect(last()).toMatchObject({ p: 1, s: [1, expect.any(Number)] });
    watch.receive(ackOf(last()));
    await settle(10 * MIN);
    expect(watch.sent).toHaveLength(count + 1);
    // Une pause de la montre, plus ancienne, arrivée ensuite : sans effet.
    watch.receive(outing({ p: 2, s: [0, 60 * S] }));
    await settle();
    expect(recorder.state.status).toBe('recording');
  });

  it('montre qui ne répond jamais, ou qui a fini : on cesse de lui redire au bout de dix minutes', async () => {
    startHere();
    await settle(11 * MIN);
    const count = watch.sent.length;
    await settle(30 * MIN);
    expect(watch.sent).toHaveLength(count);
    watch.receive(outing({ i: watch.sent[0].i, p: 0 }));
    stopHere();
    await settle(11 * MIN);
    const after = watch.sent.length;
    await settle(30 * MIN);
    expect(watch.sent).toHaveLength(after);
  });

  it('pause reçue pendant le démarrage : appliquée à sa fin', async () => {
    let ready!: () => void;
    recorder.busy = new Promise<void>((resolve) => { ready = resolve; });
    watch.receive(outing());
    await settle();
    await settle(3 * MIN);
    watch.receive(outing({ p: 2, s: [0, 1500] }));
    await settle();
    expect(recorder.state.status).toBe('starting');
    ready();
    await settle();
    expect(recorder.state).toMatchObject({ status: 'paused', pausedReason: 'manual' });
    expect(last()).toMatchObject({ i: instant(T0), p: 2, s: [0, 1500] });
  });

  it('session lancée ici pendant une vieille pause de la montre : liée, jamais mise en pause', async () => {
    await settle(20 * MIN);
    watch.receive(outing({ p: 2, s: [0, 10 * MIN] }));
    await settle();
    startHere();
    watch.receive(outing({ p: 2, s: [0, 10 * MIN] }));
    await settle();
    expect(recorder.state.status).toBe('recording');
    expect(ofType('en').at(-1)).toMatchObject({ i: instant(T0), p: 1 });
  });

  it('montre déjà en pause : la pause faite ici se note quand même, et une reprise du poignet plus ancienne ne la lève pas', async () => {
    await settle(20 * MIN);
    watch.receive(outing({ p: 2, s: [0, 10 * MIN] }));
    startHere();
    await settle(MIN);
    // Reprise au poignet, dont le message tarde ; puis pause au téléphone.
    const resumedMs = Date.now() - T0;
    await settle(5 * S);
    const pausedMs = Date.now() - T0;
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    expect(last()).toMatchObject({ t: 'en', i: instant(T0), p: 2, s: [0, pausedMs] });
    watch.receive(outing({ p: 1, s: [1, resumedMs] }));
    await settle();
    expect(recorder.state).toMatchObject({ status: 'paused', pausedReason: 'manual' });
    expect(ofType('en').at(-1)).toMatchObject({ p: 2, s: [0, pausedMs] });
  });

  it('le même geste avec un timer dont la montre tenait la session en pause', async () => {
    const timer = (extra: Record<string, unknown>) =>
      ({ t: 'tm', i: instant(T0), n: 'x', w: [[1, 30, 30, 20]], c: [], r: 1, a: 'run-intervals', ...extra });
    watch.receive(timer({ p: 2, s: [0, 500] }));
    await settle();
    startHere('run-intervals');
    await settle(MIN);
    const pausedMs = Date.now() - T0;
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    expect(last()).toMatchObject({ t: 'tm', p: 2, s: [0, pausedMs] });
    watch.receive(timer({ p: 1, s: [1, pausedMs - 5000] }));
    await settle();
    expect(recorder.state).toMatchObject({ status: 'paused', pausedReason: 'manual' });
  });

  it('l’échange s’arrête : au plus une réponse par message, et l’état d’ici n’y est redonné qu’une fois', async () => {
    await together();
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    watch.sent = [];
    for (let i = 0; i < 5; i++) watch.receive(outing({ i: instant(T0) }));
    expect(watch.sent.map((m) => m.t)).toStrictEqual(['en', 'ek', 'ek', 'ek', 'ek']);
    watch.sent = [];
    watch.receive(ackOf({ i: instant(T0), p: 2, s: [0, 24 * 60 * MIN] }));
    await settle(10 * MIN);
    expect([...ofType('en'), ...ofType('ek')]).toHaveLength(0);
  });
});

describe('page relancée, montre rouverte, timer', () => {
  it('page relancée en route : la même sortie, retrouvée par son départ, avec sa pause', async () => {
    await together();
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    const { s } = last()!;
    await settle(20 * MIN);
    await launch();
    expect(watch.sent).toHaveLength(1);
    expect(last()).toMatchObject({ t: 'en', i: instant(T0), p: 2, s });
    expect(watch.opened).toBe(0);
    // Une reprise plus ancienne que cette pause ne la lève pas.
    watch.receive(outing({ s: [1, 500] }));
    await settle();
    expect(recorder.state.status).toBe('paused');
  });

  it('session interrompue puis continuée : la même sortie pour la montre, sans rien démarrer de plus', async () => {
    await together();
    await settle(MIN);
    recorder.state = { ...IDLE, pending: { canContinue: true } };
    await launch();
    expect(last()).toMatchObject({ t: 'en', i: instant(T0), p: 0, e: 0 });
    setRecorder({ status: 'starting', pending: null, activity: activity('surf') });
    setRecorder({ status: 'recording' });
    expect(last()).toMatchObject({ t: 'en', i: instant(T0), p: 1 });
    watch.receive(outing({ p: 2, s: [0, 70 * S] }));
    await settle();
    expect(recorder.state.status).toBe('paused');
    expect(watch.starts).toHaveLength(1);
  });

  it('arrêtée ici, puis page relancée :la montre qui continue ne la relance pas', async () => {
    await together();
    stopHere();
    await launch();
    expect(last()).toMatchObject({ t: 'en', i: instant(T0), p: 0 });
    watch.receive(outing());
    await settle();
    expect(watch.starts).toHaveLength(1);
    await launch();
    expect(watch.sent).toHaveLength(0);
  });

  it('arrêtée pendant que la page relancée la reprend, déjà rangée ou non : la montre qui continue ne la relance pas', async () => {
    await together();
    await settle(MIN);
    const stopped = [
      { ...IDLE, status: 'stopping' },
      { ...IDLE, pending: { canContinue: false, recovered: false }, analyzing: true },
      { ...IDLE, saved: { rangedBy: 'finish' } },
    ];
    const before = localStorage.getItem(STORAGE_KEYS.watchDeparture)!;
    for (const state of stopped) {
      localStorage.setItem(STORAGE_KEYS.watchDeparture, before);
      recorder.state = state;
      await launch();
      setRecorder(IDLE);
      watch.receive(outing());
      await settle();
      expect(watch.starts).toHaveLength(1);
      expect(ofType('en').at(-1)).toMatchObject({ i: instant(T0), p: 0, e: 0 });
    }
    // Coupée puis rangée d'office, sans que personne l'ait finie : la montre peut encore la faire repartir.
    localStorage.setItem(STORAGE_KEYS.watchDeparture, before);
    recorder.state = { ...IDLE, saved: { rangedBy: 'recovery' } };
    await launch();
    watch.receive(outing());
    await settle();
    expect(watch.starts).toHaveLength(2);
  });

  it('montre rouverte : la sortie en cours lui est redite, une sortie finie et sue ne l’est pas', async () => {
    startHere();
    watch.receive(ackOf(last()));
    watch.sent = [];
    await settle(MIN);
    watch.receive({ t: 'h', q: 1, m: 5, v: 0 });
    expect(ofType('en')).toHaveLength(1);
    expect(ofType('en')[0]).toMatchObject({ d: instant(Date.now()), p: 1 });
    stopHere();
    watch.receive(ackOf(last()));
    watch.sent = [];
    watch.receive({ t: 'h', q: 1, m: 9, v: 0 });
    expect(ofType('en')).toHaveLength(0);
  });

  it('montre finie, donc fermée : une sortie lancée ici aussitôt après lui propose de s’ouvrir ; rouverte, non', async () => {
    await together();
    await settle(MIN);
    watch.receive(outing({ p: 0 }));
    stopHere();
    await settle(5 * S);
    startHere();
    expect(watch.opened).toBe(1);
    stopHere();
    await settle(MIN);
    watch.receive(outing({ p: 0 }));
    watch.receive({ t: 'h', q: 1, m: 5, v: 0 });
    startHere();
    expect(watch.opened).toBe(1);
  });

  it('timer lancé en route : « en » se tait, pauses et fin comprises, « tm » dit tout', async () => {
    await together();
    interval.startIntervals({ reps: 3, workS: 30, restS: 20 });
    watch.sent = [];
    setRecorder({ status: 'paused', pausedReason: 'manual' });
    setRecorder({ status: 'recording', pausedReason: null });
    // Une pause croisée n'est pas prise, et ne se dit pas connue.
    watch.receive(outing({ p: 2, s: [0, 60 * S] }));
    await settle();
    expect(recorder.state.status).toBe('recording');
    expect(last()).toStrictEqual({ t: 'ek', i: instant(T0), p: 2, s: [] });
    stopHere();
    await settle(MIN);
    expect(ofType('en')).toHaveLength(0);
    expect(ofType('tm').length).toBeGreaterThan(0);
  });
});
