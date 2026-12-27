import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FolderChoice, PhoneHistory } from './useSessionLibrary';

/**
 * Où en est la fenêtre du premier lancement (lot 367) : une ouverture par lancement, l'installation commencée rangée sur
 * le PC, la reprise après la page rechargée par le dossier adopté, et l'étape qui reste. La mémoire, le sans-fil et la
 * bibliothèque sont simulés ; le stockage est gardé d'un « lancement » à l'autre.
 */

const KEY = 'tracker.premierLancement';

let stored: Map<string, unknown>;
let desktop: boolean;
let place: { state: 'none' | 'ready' | 'missing' | 'unreadable' } | null;
let status: string;
let history: PhoneHistory | null;
let phones: { nom: string }[];
let wireless: boolean;
let choice: FolderChoice;
/** Ce qui est rangé au moment où le dossier est adopté : la page peut partir là. */
let duringChoice: unknown;

/** Un lancement du programme : modules neufs, même stockage. */
const launch = async () => {
  vi.resetModules();
  vi.doMock('../platform/runtime', () => ({ isDesktopApp: () => desktop }));
  vi.doMock('../platform/memoryFolder', () => ({ desktopMemoryPlace: () => place }));
  vi.doMock('../platform/storage', () => ({
    jsonStore: {
      read: (key: string) => stored.get(key) ?? null,
      write: (key: string, value: unknown) => void stored.set(key, value),
      subscribeKey: () => () => undefined,
    },
  }));
  vi.doMock('../platform/wirelessPhone', () => ({ wirelessAvailable: () => wireless, wirelessPhones: async () => phones }));
  vi.doMock('./useSessionLibrary', () => ({
    readLibraryState: () => ({ status, folderKind: status === 'ready' ? 'disk' : null }),
    phoneHistory: async () => history,
    chooseFolder: async () => {
      duringChoice = stored.get(KEY);
      return choice;
    },
  }));
  return import('./firstRunGuide');
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  stored = new Map();
  desktop = true;
  place = { state: 'none' };
  status = 'unavailable';
  history = null;
  phones = [];
  wireless = true;
  choice = { outcome: 'chosen', label: 'C:\\D\\Tracker', placed: 'created' };
  duringChoice = undefined;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ouverture', () => {
  it('une fois par lancement : « Plus tard » la ferme, le lancement suivant la rouvre tant qu’il n’y a pas de dossier', async () => {
    const guide = await launch();
    expect(guide.firstRunShown()).toBe(true);
    guide.beginFirstRun();
    expect(stored.get(KEY)).toEqual({ pending: 1_000_000, resumeAt: null });
    guide.closeFirstRun();
    expect(guide.firstRunShown()).toBe(false);
    vi.setSystemTime(2_000_000);
    const next = await launch();
    expect(next.firstRunShown()).toBe(true);
    next.beginFirstRun();
    // L'installation garde l'heure de sa première ouverture.
    expect(next.installPendingSince()).toBe(1_000_000);
  });

  it('PC déjà servi, navigateur : fermée, et rien n’est rangé', async () => {
    for (const [d, p, s] of [[true, 'ready', 'ready'], [true, 'missing', 'needs-permission'], [true, 'unreadable', 'needs-permission'], [false, 'none', 'unavailable']] as const) {
      desktop = d;
      place = { state: p };
      status = s;
      const guide = await launch();
      guide.startFirstRunGuide();
      expect(guide.firstRunShown()).toBe(false);
      expect(guide.installPendingSince()).toBeNull();
    }
    expect(stored.size).toBe(0);
  });
});

describe('dossier adopté', () => {
  it('page rechargée pendant ou juste après : la fenêtre reprend à la suite, une seule fois', async () => {
    const guide = await launch();
    guide.beginFirstRun();
    await guide.adoptFirstRunFolder('candidate', null);
    expect(duringChoice).toEqual({ pending: 1_000_000, resumeAt: 1_000_000 });
    expect(stored.get(KEY)).toEqual({ pending: 1_000_000, resumeAt: 1_000_000 });
    status = 'opening';
    const reloaded = await launch();
    reloaded.startFirstRunGuide();
    expect(reloaded.firstRunStore.get().step).toBe('next');
    const again = await launch();
    again.startFirstRunGuide();
    expect(again.firstRunStore.get().step).toBeNull();
  });

  it('page restée là : la marque s’efface d’elle-même', async () => {
    const guide = await launch();
    guide.beginFirstRun();
    await guide.adoptFirstRunFolder('candidate', 'D:\\Tracker');
    expect(guide.firstRunStore.get()).toMatchObject({ elsewhere: 'D:\\Tracker', choosing: false });
    vi.advanceTimersByTime(5000);
    expect(stored.get(KEY)).toEqual({ pending: 1_000_000, resumeAt: null });
  });

  it('refus, ou fenêtre fermée pendant l’ouverture : rien à reprendre', async () => {
    choice = { outcome: 'refused', text: 'Refusé.', advised: null };
    const guide = await launch();
    guide.beginFirstRun();
    await guide.adoptFirstRunFolder('candidate', null);
    expect(stored.get(KEY)).toEqual({ pending: 1_000_000, resumeAt: null });
    choice = { outcome: 'chosen', label: 'x', placed: 'asIs' };
    const adopting = guide.adoptFirstRunFolder('candidate', null);
    guide.closeFirstRun();
    await adopting;
    expect(stored.get(KEY)).toEqual({ pending: 1_000_000, resumeAt: null });
  });

  it('marque trop vieille : la fenêtre ne se rouvre pas', async () => {
    stored.set(KEY, { pending: 1, resumeAt: 1 });
    const guide = await launch();
    guide.startFirstRunGuide();
    expect(guide.firstRunStore.get().step).toBeNull();
    expect(stored.get(KEY)).toEqual({ pending: 1, resumeAt: null });
  });
});

describe('étape qui reste', () => {
  it('dossier, téléphone, synchronisation ; finie quand un échange a eu lieu depuis le début de l’installation', async () => {
    const guide = await launch();
    guide.beginFirstRun();
    expect(await guide.installStepNow()).toBe('folder');
    status = 'ready';
    history = { met: true, syncedAtMs: 999_999 };
    expect(await guide.installStepNow()).toBe('phone');
    phones = [{ nom: 'Redmi' }];
    // Un échange d'une vie antérieure du dossier ne compte pas.
    expect(await guide.installStepNow()).toBe('sync');
    history = { met: true, syncedAtMs: 1_000_001 };
    expect(await guide.installStepNow()).toBeNull();
    guide.noteInstallDone();
    expect(guide.installPendingSince()).toBeNull();
  });

  it('programme sans liaison sans câble : la synchronisation directement', async () => {
    wireless = false;
    status = 'ready';
    const guide = await launch();
    expect(await guide.installStepNow()).toBe('sync');
  });

  it('« Reprendre l’installation » cherche l’étape', async () => {
    const guide = await launch();
    guide.closeFirstRun();
    guide.resumeFirstRun();
    expect(guide.firstRunStore.get()).toMatchObject({ step: 'next', closed: false });
  });
});
