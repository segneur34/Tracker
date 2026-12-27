import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComputerLinkPort, ComputerLinkStatus } from '../platform/computerLink';
import type { ScreenOnReason } from '../platform/screen';
import { EXCHANGE_FOLLOW_POLL_MS } from '../library/syncWatch';
import { RELINK_INTERVAL_MS, autoConnect, computerSyncNow, followComputerExchanges, holdScreenDuringExchange, keepLinking } from './useComputerLink';

const fake = vi.hoisted(() => ({
  port: null as unknown as ComputerLinkPort,
  recording: false,
  restingTest: false,
  foreground: true,
  screen: [] as [boolean, ScreenOnReason][],
}));

vi.mock('../platform/computerLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform/computerLink')>()),
  computerLink: () => fake.port,
}));
vi.mock('../platform/memoryFolder', () => ({ deviceFolderLocation: () => null }));
vi.mock('../platform/permissions', () => ({ onAppResume: () => () => {} }));
vi.mock('../platform/screen', () => ({
  isForeground: () => fake.foreground,
  keepScreenOn: (on: boolean, reason: ScreenOnReason) => { fake.screen.push([on, reason]); },
}));
vi.mock('./useRecorder', () => ({ isRecordingActive: () => fake.recording, useRecorderStatus: () => 'idle' }));
vi.mock('./useRestingHrTest', () => ({ isRestingHrTestRunning: () => fake.restingTest }));
vi.mock('./useSessionLibrary', () => ({ useLibraryFields: () => ({ status: 'opening', folderKind: null }) }));

const STATUS: ComputerLinkStatus = {
  state: 'idle', error: null, paired: true, computerName: 'PC-SALON', address: '192.168.1.20:48247',
  lastSentMs: null, sentFiles: 0, onLocalNetwork: true, lastExchangeMs: null, syncSeenMs: null,
};

const makePort = (status: ComputerLinkStatus) => {
  const calls: { method: string; options?: unknown }[] = [];
  const listeners = new Set<(next: ComputerLinkStatus) => void>();
  const port: ComputerLinkPort = {
    status: async () => {
      calls.push({ method: 'status' });
      return status;
    },
    pairSearch: async (options) => {
      calls.push({ method: 'pairSearch', options });
      return { status, generation: 1, candidates: [] };
    },
    pairOffer: async () => ({ status, failure: 'network' }),
    pairConfirm: async () => ({ status, failure: 'network' }),
    pairFinish: async () => status,
    connect: async (options) => {
      calls.push({ method: 'connect', options });
      return status;
    },
    forget: async () => status,
    onStatus: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  const emit = (next: ComputerLinkStatus) => listeners.forEach((listener) => listener(next));
  return { port, calls, listeners, emit };
};

/** Dernier état demandé à l'écran pour la liaison, `null` si jamais demandé. */
const screenForLink = (): boolean | null => {
  const mine = fake.screen.filter(([, reason]) => reason === 'computerLink');
  return mine.length === 0 ? null : mine[mine.length - 1][0];
};

beforeEach(() => {
  fake.recording = false;
  fake.restingTest = false;
  fake.foreground = true;
  fake.screen = [];
});

describe('autoConnect : la liaison tentée toute seule', () => {
  it('ordinateur connu sur un réseau local : relie, avec le dossier mémoire', async () => {
    const { port, calls } = makePort(STATUS);
    fake.port = port;
    await autoConnect('content://arbre');
    expect(calls).toEqual([{ method: 'status' }, { method: 'connect', options: { folder: 'content://arbre', base: '' } }]);
  });

  it('mémoire dans un sous-dossier du dossier désigné : le sous-dossier part avec le dossier', async () => {
    const { port, calls } = makePort(STATUS);
    fake.port = port;
    await autoConnect('content://documents', 'Tracker');
    expect(calls).toEqual([{ method: 'status' }, { method: 'connect', options: { folder: 'content://documents', base: 'Tracker' } }]);
  });

  it('jamais pendant un enregistrement : le greffon n\'est même pas interrogé', async () => {
    const { port, calls } = makePort(STATUS);
    fake.port = port;
    fake.recording = true;
    await autoConnect('content://arbre');
    expect(calls).toEqual([]);
  });

  it('jamais pendant un test de FC repos : le greffon n\'est même pas interrogé', async () => {
    const { port, calls } = makePort(STATUS);
    fake.port = port;
    fake.restingTest = true;
    await autoConnect('content://arbre');
    expect(calls).toEqual([]);
  });

  it('sans réseau local ou sans ordinateur connu : interroge, ne relie pas', async () => {
    for (const status of [{ ...STATUS, onLocalNetwork: false }, { ...STATUS, paired: false, state: 'unpaired' as const }]) {
      const { port, calls } = makePort(status);
      fake.port = port;
      await autoConnect('content://arbre');
      expect(calls.map((c) => c.method)).toEqual(['status']);
    }
  });

  it('hors du téléphone : rien', async () => {
    fake.port = null as unknown as ComputerLinkPort;
    await expect(autoConnect('content://arbre')).resolves.toBeUndefined();
  });

  it('une seule tentative à la fois : un second appel pendant le premier ne fait rien', async () => {
    const { port, calls } = makePort(STATUS);
    fake.port = port;
    await Promise.all([autoConnect('content://arbre'), autoConnect('content://arbre')]);
    expect(calls.filter((c) => c.method === 'connect')).toHaveLength(1);
  });

  it('une panne du greffon ne remonte pas : elle se note en console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { port } = makePort(STATUS);
    fake.port = { ...port, connect: async () => { throw new Error('réseau coupé'); } };
    await expect(autoConnect('content://arbre')).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('keepLinking : la liaison relancée tant que Tracker est affiché', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Laisse passer `ms` puis les tentatives lancées, qui attendent le greffon. */
  const pass = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
  };

  it('tout de suite, puis toutes les 20 s au premier plan', async () => {
    const { port, calls } = makePort(STATUS);
    fake.port = port;
    const stop = keepLinking('content://arbre');
    await pass(0);
    expect(calls.filter((c) => c.method === 'connect')).toHaveLength(1);
    await pass(RELINK_INTERVAL_MS);
    expect(calls.filter((c) => c.method === 'connect')).toHaveLength(2);
    await pass(RELINK_INTERVAL_MS);
    expect(calls.filter((c) => c.method === 'connect')).toHaveLength(3);
    stop();
    await pass(3 * RELINK_INTERVAL_MS);
    expect(calls.filter((c) => c.method === 'connect')).toHaveLength(3);
  });

  it('pas de relance pendant un enregistrement : le greffon n\'est même pas interrogé', async () => {
    const { port, calls } = makePort(STATUS);
    fake.port = port;
    fake.recording = true;
    const stop = keepLinking('content://arbre');
    await pass(5 * RELINK_INTERVAL_MS);
    expect(calls).toEqual([]);
    stop();
  });

  it('enregistrement lancé entre deux relances : plus rien, puis la relance reprend à sa fin', async () => {
    const { port, calls } = makePort(STATUS);
    fake.port = port;
    const stop = keepLinking('content://arbre');
    await pass(0);
    fake.recording = true;
    await pass(3 * RELINK_INTERVAL_MS);
    expect(calls.filter((c) => c.method === 'connect')).toHaveLength(1);
    fake.recording = false;
    await pass(RELINK_INTERVAL_MS);
    expect(calls.filter((c) => c.method === 'connect')).toHaveLength(2);
    stop();
  });

  it('pas de relance pendant un test de FC repos', async () => {
    const { port, calls } = makePort(STATUS);
    fake.port = port;
    fake.restingTest = true;
    const stop = keepLinking('content://arbre');
    await pass(5 * RELINK_INTERVAL_MS);
    expect(calls).toEqual([]);
    stop();
  });

  it('pas de relance quand Tracker n\'est plus à l\'écran', async () => {
    const { port, calls } = makePort(STATUS);
    fake.port = port;
    const stop = keepLinking('content://arbre');
    await pass(0);
    fake.foreground = false;
    await pass(5 * RELINK_INTERVAL_MS);
    expect(calls.filter((c) => c.method === 'connect')).toHaveLength(1);
    stop();
  });
});

describe('holdScreenDuringExchange : l\'écran allumé pendant un échange', () => {
  const T0 = Date.UTC(2026, 10, 22, 10, 0, 0);
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => vi.useRealTimers());

  it('allumé à une demande de l\'ordinateur, rendu 30 s après la dernière', async () => {
    const { port, emit } = makePort(STATUS);
    const stop = holdScreenDuringExchange(port);
    await vi.advanceTimersByTimeAsync(0);
    expect(screenForLink()).toBe(false);
    emit({ ...STATUS, state: 'linked', lastExchangeMs: T0 });
    expect(screenForLink()).toBe(true);
    await vi.advanceTimersByTimeAsync(20_000);
    emit({ ...STATUS, state: 'linked', lastExchangeMs: T0 + 20_000 });
    await vi.advanceTimersByTimeAsync(29_000);
    expect(screenForLink()).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(screenForLink()).toBe(false);
    stop();
  });

  it('liaison fermée : rendu aussitôt ; seule la raison de la liaison est touchée', async () => {
    const { port, emit } = makePort(STATUS);
    const stop = holdScreenDuringExchange(port);
    emit({ ...STATUS, state: 'linked', lastExchangeMs: T0 });
    emit({ ...STATUS, state: 'idle', lastExchangeMs: T0 });
    expect(screenForLink()).toBe(false);
    expect(fake.screen.every(([, reason]) => reason === 'computerLink')).toBe(true);
    stop();
  });

  it('relié sans demande (greffon plus ancien) : l\'écran n\'est pas tenu', async () => {
    const { port, emit } = makePort(STATUS);
    const stop = holdScreenDuringExchange(port);
    emit({ ...STATUS, state: 'linked', lastExchangeMs: null });
    expect(screenForLink()).toBe(false);
    stop();
  });

  /** Signes de vie de l'ordinateur, un toutes les 15 s pendant `ms`, chacun disant la synchronisation en cours, sans aucune demande. */
  const announce = async (emit: (next: ComputerLinkStatus) => void, ms: number, lastExchangeMs: number | null) => {
    for (let passed = 0; passed < ms; passed += 15_000) {
      emit({ ...STATUS, state: 'linked', lastExchangeMs, syncSeenMs: Date.now() });
      await vi.advanceTimersByTimeAsync(15_000);
    }
  };

  it('synchronisation annoncée : 5 minutes de silence tenues, puis l\'écran rendu dès que la fin est annoncée (lot 369)', async () => {
    const { port, emit } = makePort(STATUS);
    const stop = holdScreenDuringExchange(port);
    await vi.advanceTimersByTimeAsync(0);
    const before = fake.screen.length;
    await announce(emit, 300_000, T0);
    expect(fake.screen.slice(before).every(([on]) => on)).toBe(true);
    expect(computerSyncNow()).toBe('running');
    emit({ ...STATUS, state: 'linked', lastExchangeMs: T0, syncSeenMs: null });
    expect(screenForLink()).toBe(false);
    expect(computerSyncNow()).toBeNull();
    stop();
  });

  it('même silence sans annonce (ordinateur plus ancien) : l\'écran est rendu au bout de 30 s, comme avant, sans bandeau', async () => {
    const { port, emit } = makePort(STATUS);
    const stop = holdScreenDuringExchange(port);
    emit({ ...STATUS, state: 'linked', lastExchangeMs: T0 });
    expect(computerSyncNow()).toBeNull();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(screenForLink()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(screenForLink()).toBe(false);
    stop();
  });

  it('liaison tombée pendant une synchronisation annoncée : l\'écran reste allumé 60 s, le temps de se relier, et le bandeau le dit', async () => {
    const { port, emit } = makePort(STATUS);
    const stop = holdScreenDuringExchange(port);
    await announce(emit, 60_000, T0);
    const seen = Date.now() - 15_000;
    emit({ ...STATUS, state: 'idle', error: 'network', lastExchangeMs: T0, syncSeenMs: seen });
    expect(screenForLink()).toBe(true);
    expect(computerSyncNow()).toBe('cut');
    await vi.advanceTimersByTimeAsync(44_999);
    expect(screenForLink()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(screenForLink()).toBe(false);
    expect(computerSyncNow()).toBeNull();
    // Rien ne le rallume sans un signe de vie neuf.
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(screenForLink()).toBe(false);
    stop();
  });

  it('l\'écran ne reste jamais allumé tout seul : 10 minutes au plus sans vraie demande, même annoncé sans fin', async () => {
    const { port, emit } = makePort(STATUS);
    const stop = holdScreenDuringExchange(port);
    await announce(emit, 585_000, T0);
    expect(screenForLink()).toBe(true);
    await announce(emit, 3_600_000, T0);
    expect(screenForLink()).toBe(false);
    expect(computerSyncNow()).toBeNull();
    // Une vraie demande le rallume : la synchronisation avance de nouveau.
    emit({ ...STATUS, state: 'linked', lastExchangeMs: Date.now(), syncSeenMs: Date.now() });
    expect(screenForLink()).toBe(true);
    stop();
  });

  it('l\'arrêt rend l\'écran et retire l\'écoute', async () => {
    const { port, emit, listeners } = makePort(STATUS);
    const stop = holdScreenDuringExchange(port);
    emit({ ...STATUS, state: 'linked', lastExchangeMs: T0 });
    stop();
    expect(screenForLink()).toBe(false);
    expect(listeners.size).toBe(0);
  });
});

describe('followComputerExchanges : la mémoire suivie de près pendant un échange (lot 269)', () => {
  const T0 = Date.UTC(2026, 10, 29, 10, 0, 0);
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => vi.useRealTimers());

  it('une demande d’une liaison ouverte fait relire le marqueur toutes les 2 s ; rien sans liaison', async () => {
    const { port, emit, listeners } = makePort(STATUS);
    const check = vi.fn();
    const stop = followComputerExchanges(port, check);
    emit({ ...STATUS, state: 'idle', lastExchangeMs: T0 });
    await vi.advanceTimersByTimeAsync(EXCHANGE_FOLLOW_POLL_MS * 3);
    expect(check).not.toHaveBeenCalled();
    emit({ ...STATUS, state: 'linked', lastExchangeMs: T0 + 6_000 });
    await vi.advanceTimersByTimeAsync(EXCHANGE_FOLLOW_POLL_MS);
    expect(check).toHaveBeenCalledTimes(1);
    stop();
    expect(listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
