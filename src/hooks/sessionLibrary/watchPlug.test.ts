import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serializeRecord } from '../../library/record';
import type { MemoryFolder } from '../../platform/memoryFolder';
import type { WatchAnnounce, WatchCablePort, WatchMark, WatchReread } from '../../platform/watchCable';
import { buildFitActivity, type FitSessionDeveloperSpec } from '../../test/fit.fixture';
import { gpxAt, settle, tick, trackTestTimers } from '../../test/library.fixture';
import { createFakeFolder } from '../../test/memoryFolder.fixture';
import { sessionRecord } from '../../test/record.fixture';

/**
 * Montre branchée au programme Windows (lot 295), sur un faux pont : ce que la page lit des copies annoncées, ce qu'elle
 * range dans la mémoire, ce qu'elle demande à la coquille de marquer.
 */

const files = new Map<string, string>();
const log: string[] = [];
let writeRefused = false;
let opened: 'ready' | 'unavailable' = 'ready';

const fakeFolder: MemoryFolder = createFakeFolder(files, log, {
  writeText: async (path, text) => {
    if (writeRefused && path.startsWith('sessions/') && path.endsWith('.gpx')) throw new Error('écriture refusée');
    files.set(path, text);
  },
});

/** Le faux pont : l'annonce en cours, les copies, les marques reçues (comme la coquille : une annonce vidée disparaît). */
let announce: WatchAnnounce | null = null;
const copies = new Map<string, Uint8Array>();
let marks: { names: string[]; mark: WatchMark }[] = [];
let listeners: (() => void)[] = [];
let nextId = 1;
/** Relectures demandées (lot 304), et ce que la prochaine rend (elle peut jouer un branchement). */
let rereads = 0;
let onReread: () => WatchReread = () => ({ kind: 'absent' });

const fakePort: WatchCablePort = {
  pending: async () => announce,
  subscribe: (listener) => {
    listeners.push(listener);
  },
  read: async (name) => {
    const bytes = copies.get(name);
    if (!bytes) throw new Error('copie introuvable');
    return bytes;
  },
  mark: async (names, mark) => {
    marks.push({ names: [...names], mark });
    if (announce) {
      const left = announce.files.filter((f) => !names.includes(f.name));
      announce = left.length === 0 || announce.error !== null ? null : { ...announce, files: left };
    }
    return names.length;
  },
  reread: async () => {
    rereads += 1;
    return onReread();
  },
};

/** Un branchement : ces fichiers (nom → contenu) recopiés et annoncés. */
const plug = (fits: Record<string, Uint8Array>, error: string | null = null): void => {
  copies.clear();
  for (const [name, bytes] of Object.entries(fits)) copies.set(name, bytes);
  announce = { id: nextId++, watch: 'Instinct 3 - 45mm', files: Object.entries(fits).map(([name, b]) => ({ name, size: b.length })), error };
  for (const listener of listeners) listener();
};

const startOf = (minute: number): number => Date.parse(`2026-10-27T10:${String(minute).padStart(2, '0')}:00Z`);
/** Une sortie de 20 s partie à 10 h `minute` (+ `offsetS`), du sport FIT `sport` (1 course, 11 marche, 37 paddle). */
const fitAt = (minute: number, sport = 1, { offsetS = 0, developer }: { offsetS?: number; developer?: FitSessionDeveloperSpec[] } = {}): Uint8Array =>
  buildFitActivity({
    points: [0, 10, 20].map((s, i) => ({ timeMs: startOf(minute) + (offsetS + s) * 1000, lat: 43.6 + i * 0.0003, lon: 3.8, speedMs: 3, hr: 140 + i })),
    sessionSports: [sport],
    ...(developer ? { sessionDeveloper: developer } : {}),
  });

const sessionGpx = (): string[] => [...files.keys()].filter((path) => path.startsWith('sessions/') && path.endsWith('.gpx'));

/** Attend que la page ait fini un branchement (ou se soit arrêtée sur la question). */
const until = async (test: () => boolean, turns = 2000): Promise<void> => {
  for (let i = 0; i < turns && !test(); i++) await tick();
  if (!test()) throw new Error('attente sans fin');
};

/** Un lancement de l'application dans le programme Windows : modules neufs, mémoire ouverte, montre guettée. */
const launch = async ({ before }: { before?: (store: typeof import('./store')) => void } = {}) => {
  vi.resetModules();
  // La coquille sait relire la montre (lot 304) : le bouton « Synchroniser » la lit.
  vi.doMock('../../platform/watchCable', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../platform/watchCable')>()),
    watchRereadAvailable: () => true,
  }));
  vi.doMock('../../platform/memoryFolder', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../platform/memoryFolder')>()),
    openMemoryFolder: async () => (opened === 'ready' ? { state: 'ready', folder: fakeFolder } : { state: 'unavailable', reason: 'aucun dossier' }),
    pendingFolder: () => null,
  }));
  listeners = [];
  const library = await import('../useSessionLibrary');
  await library.openLibrary();
  await settle(library);
  const store = await import('./store');
  before?.(store);
  const { drainWatchPlug } = await import('./watchPlug');
  const started = library.startWatchPlug(fakePort);
  const state = () => library.readLibraryState();
  const notices = () => state().incomingNotices;
  return { library, store, state, notices, started, drain: drainWatchPlug };
};

/** Stockage de l'appareil (la liste des sessions de la montre, lot 306), neuf à chaque test. */
const stored = new Map<string, string>();

let stopTimers = () => {};
beforeEach(() => {
  stored.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
  files.clear();
  log.length = 0;
  writeRefused = false;
  opened = 'ready';
  announce = null;
  copies.clear();
  marks = [];
  nextId = 1;
  rereads = 0;
  onReread = () => ({ kind: 'absent' });
  // Les modules du test précédent restent abonnés au faux pont : un branchement ne doit réveiller que ceux de ce test.
  listeners = [];
  stopTimers = trackTestTimers();
});
afterEach(() => {
  vi.unstubAllGlobals();
  stopTimers();
  vi.doUnmock('../../platform/memoryFolder');
  vi.doUnmock('../../platform/watchCable');
});

describe('montre branchée au PC', () => {
  it('rien d\'annoncé : rien à faire, aucun bandeau', async () => {
    const { started, notices, state } = await launch();
    await started;
    expect(notices()).toEqual([]);
    expect(marks).toEqual([]);
    expect(state().importing).toBe(false);
  });

  it('une session nouvelle : importée sans question ni fenêtre d\'activité, marquée vue, bandeau avec sa bibliothèque', async () => {
    plug({ 'A.FIT': fitAt(1) });
    const { started, notices, state } = await launch();
    await started;
    expect(sessionGpx()).toHaveLength(1);
    expect(marks).toEqual([{ names: ['A.FIT'], mark: 'seen' }]);
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toMatchObject({ text: '1 session de la montre importée.', file: null, libraries: ['course'], trouble: false });
    expect(state().watchQuestion).toBeNull();
    expect(state().activityQuestion).toBeNull();
    expect(state().importing).toBe(false);
  });

  it('un FIT de notre application de montre, seul : présélection gardée, aucune fenêtre d\'activité', async () => {
    plug({ 'W.FIT': fitAt(1, 38, { developer: [{ name: 'activite', num: 0, value: 4 }, { name: 'vagues', num: 2, value: 240 }] }) });
    const { started, notices, state } = await launch();
    await started;
    expect(state().activityQuestion).toBeNull();
    expect(sessionGpx()).toHaveLength(1);
    expect(notices()[0]).toMatchObject({ text: '1 session de la montre importée.', libraries: ['surf'] });
  });

  it('marche, randonnée et paddle natifs : rangés à pied (sous « Marche ») et en surf ; un lien par bibliothèque', async () => {
    plug({ 'M.FIT': fitAt(1, 11), 'R.FIT': fitAt(3, 17), 'P.FIT': fitAt(5, 37) });
    const { started, notices, state } = await launch();
    await until(() => state().watchQuestion !== null);
    expect(state().watchQuestion).toEqual({ count: 3 });
    const { answerWatchQuestion } = await import('./watchPlug');
    answerWatchQuestion('all');
    await started;
    const sports = state().sessions.map((s) => [s.record.sport, s.record.activityId]).sort();
    // Le paddle sans activité désignée : celle que `sessionActivity` donne à son calcul.
    expect(sports).toEqual([['running', 'a-marche'], ['running', 'a-marche'], ['surf', null]]);
    expect(notices()[0]).toMatchObject({ text: '3 sessions de la montre importées.', libraries: ['course', 'surf'] });
    expect(marks).toEqual([{ names: ['M.FIT', 'R.FIT', 'P.FIT'], mark: 'seen' }]);
  });

  it('plus d\'une : « Pas maintenant » ne marque rien de vu, rien d\'importé ; la question revient au branchement suivant', async () => {
    plug({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3) });
    const { started, notices, state } = await launch();
    await until(() => state().watchQuestion !== null);
    // La question ne tient pas `importing` : une synchronisation peut passer pendant qu'elle attend.
    expect(state().importing).toBe(false);
    const { answerWatchQuestion } = await import('./watchPlug');
    answerWatchQuestion('later');
    await started;
    expect(sessionGpx()).toEqual([]);
    expect(marks).toEqual([{ names: ['A.FIT', 'B.FIT'], mark: 'later' }]);
    expect(notices()).toEqual([]);
    plug({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3) });
    await until(() => state().watchQuestion !== null);
    expect(state().watchQuestion).toEqual({ count: 2 });
  });

  it('« Ignorer celles-ci » : marquées vues sans être importées, et dit', async () => {
    plug({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3) });
    const { started, notices, state } = await launch();
    await until(() => state().watchQuestion !== null);
    const { answerWatchQuestion } = await import('./watchPlug');
    answerWatchQuestion('ignore');
    await started;
    expect(sessionGpx()).toEqual([]);
    expect(marks).toEqual([{ names: ['A.FIT', 'B.FIT'], mark: 'seen' }]);
    expect(notices()[0]).toMatchObject({ text: '2 sessions de la montre ignorées.', libraries: [] });
  });

  it('doublon de la mémoire : vu sans bruit ; une seule nouvelle à côté s\'importe sans question', async () => {
    files.set('sessions/existante.gpx', gpxAt(1));
    plug({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3) });
    const { started, notices, state } = await launch();
    await started;
    expect(state().watchQuestion).toBeNull();
    expect(sessionGpx()).toHaveLength(2);
    expect(marks).toEqual([{ names: ['A.FIT', 'B.FIT'], mark: 'seen' }]);
    expect(notices().map((n) => n.text)).toEqual(['1 session de la montre importée.']);
  });

  it('sortie déjà enregistrée par le téléphone (chevauchement) : pas importée, gardée en attente, et dit', async () => {
    files.set('sessions/telephone.gpx', gpxAt(1));
    plug({ 'A.FIT': fitAt(1, 1, { offsetS: 5 }) });
    const { started, notices } = await launch();
    await started;
    expect(sessionGpx()).toEqual(['sessions/telephone.gpx']);
    expect(marks).toEqual([{ names: ['A.FIT'], mark: 'waiting' }]);
    expect(notices()[0]).toMatchObject({ text: '1 sortie déjà enregistrée par le téléphone, gardée pour plus tard.', libraries: [] });
  });

  it('pendant une synchronisation ou un autre import : attend qu\'il finisse', async () => {
    plug({ 'A.FIT': fitAt(1) });
    const { started, store, state } = await launch({ before: (s) => s.setState({ importing: true }) });
    for (let i = 0; i < 50; i++) await tick();
    expect(marks).toEqual([]);
    expect(sessionGpx()).toEqual([]);
    store.setState({ importing: false });
    await started;
    expect(sessionGpx()).toHaveLength(1);
    expect(state().importing).toBe(false);
  });

  it('écriture en échec : rien de marqué vu, dit, retenté au branchement suivant', async () => {
    writeRefused = true;
    plug({ 'A.FIT': fitAt(1) });
    const { started, notices, state } = await launch();
    await started;
    expect(marks).toEqual([{ names: ['A.FIT'], mark: 'later' }]);
    expect(notices()[0].trouble).toBe(true);
    expect(notices()[0].text).toMatch(/^1 session de la montre non rangée \(.+\) : Tracker réessaiera au prochain branchement\.$/);
    expect(state().importing).toBe(false);
  });

  it('FIT sans position : refusé, cité une fois, marqué vu ; un FIT qui n\'est pas une activité, vu sans bruit', async () => {
    const noPosition = buildFitActivity({ points: [0, 10, 20].map((s) => ({ timeMs: startOf(1) + s * 1000, hr: 120 })), sessionSports: [1] });
    plug({ 'S.FIT': noPosition, 'R.FIT': buildFitActivity({ points: [], fileType: 2 }) });
    const { started, notices } = await launch();
    await started;
    expect(marks).toEqual([{ names: ['S.FIT', 'R.FIT'], mark: 'seen' }]);
    expect(notices()).toHaveLength(1);
    expect(notices()[0].text).toMatch(/^« S\.FIT » non importé : /);
    expect(notices()[0].trouble).toBe(true);
  });

  it('montre débranchée pendant la copie : dit en clair, l\'annonce refermée', async () => {
    plug({}, 'montre débranchée pendant la copie');
    const { started, notices } = await launch();
    await started;
    expect(notices()[0]).toMatchObject({
      text: 'La montre n\'a pas pu être lue (montre débranchée pendant la copie). Tracker réessaiera au prochain branchement.', trouble: true,
    });
    expect(marks).toEqual([{ names: [], mark: 'later' }]);
  });

  it('sans mémoire : un bandeau une fois, rien de marqué', async () => {
    opened = 'unavailable';
    plug({ 'A.FIT': fitAt(1) });
    const { started, notices, drain } = await launch();
    await started;
    await drain();
    expect(marks).toEqual([]);
    expect(notices()).toHaveLength(1);
    expect(notices()[0].text).toMatch(/^Les sessions de la montre n'ont pas été importées\. Désignez d'abord le dossier mémoire/);
  });
});

/**
 * Sortie enregistrée par les deux, la montre lue avant que la synchronisation ait apporté l'enregistrement du téléphone
 * (lot 306) : la session de la montre, retenue à l'import, est retirée quand le téléphone apporte la même sortie.
 */
describe('montre arrivée avant le téléphone', () => {
  const MONTRE_IMPORTS = 'tracker.montreImports';
  /** Ce que la synchronisation apporte : un enregistrement du téléphone parti à 10 h 01, de 20 s. */
  const phoneBrings = (): void => {
    files.set('sessions/telephone.gpx', gpxAt(1));
    files.set('sessions/telephone.json', serializeRecord(sessionRecord(
      { gpx: 'telephone.gpx', sport: 'running', source: 'enregistrement' },
      { startMs: startOf(1), endMs: startOf(1) + 20_000, pointCount: 3, samplingS: 10 },
    )));
  };

  it('une session importée de la montre est retenue par son début ; une sortie gardée en attente, non', async () => {
    files.set('sessions/existante.gpx', gpxAt(3));
    plug({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3, 1, { offsetS: 5 }) });
    const { started } = await launch();
    await started;
    expect(JSON.parse(stored.get(MONTRE_IMPORTS) ?? 'null')).toEqual([startOf(1)]);
  });

  it('le téléphone apporte ensuite la même sortie : la session de la montre part à la corbeille, celle du téléphone reste, et dit', async () => {
    plug({ 'A.FIT': fitAt(1, 1, { offsetS: 5 }) });
    const { started, notices, library } = await launch();
    await started;
    expect(sessionGpx()).toHaveLength(1);
    phoneBrings();
    await library.refreshLibrary();
    await settle(library);
    const { withdrawWatchDuplicates } = await import('./watchDuplicates');
    expect(await withdrawWatchDuplicates()).toBe(1);
    expect(sessionGpx()).toEqual(['sessions/telephone.gpx']);
    expect(notices().map((n) => n.text)).toContain(
      '1 session de la montre était déjà enregistrée par le téléphone : retirée, elle reste 30 jours dans la corbeille.',
    );
    expect(JSON.parse(stored.get(MONTRE_IMPORTS) ?? 'null')).toEqual([]);
    // Rien n'est écrit sur la montre : aucune autre marque que celle de l'import.
    expect(marks).toEqual([{ names: ['A.FIT'], mark: 'seen' }]);
    // Une seconde fois, rien : la liste est vide.
    expect(await withdrawWatchDuplicates()).toBe(0);
  });

  it('sans enregistrement du téléphone qui la recouvre : la session de la montre reste, toujours retenue', async () => {
    plug({ 'A.FIT': fitAt(1) });
    const { started } = await launch();
    await started;
    const { withdrawWatchDuplicates } = await import('./watchDuplicates');
    expect(await withdrawWatchDuplicates()).toBe(0);
    expect(sessionGpx()).toHaveLength(1);
    expect(JSON.parse(stored.get(MONTRE_IMPORTS) ?? 'null')).toEqual([startOf(1)]);
  });
});

/**
 * « Synchroniser » de la barre du haut, en bouton à flèche (lot 304) : la montre relue à la demande, sur le même faux pont.
 * Aucun téléphone n'est relié ici (ni câble ni sans-fil hors du programme Windows).
 */
describe('Synchroniser : la montre relue à la demande', () => {
  /** Une relecture qui trouve la montre et rejoue ce branchement (comme la coquille : annonce, puis réponse). */
  const rereadPlugs = (fits: Record<string, Uint8Array>): void => {
    onReread = () => {
      plug(fits);
      return { kind: 'read', fresh: Object.keys(fits).length > 0 };
    };
  };

  it('« Montre seulement » sans montre : « Aucune montre branchée » et le mode USB, aucune fenêtre du téléphone', async () => {
    const { started, notices, library } = await launch();
    await started;
    const openPhone = vi.fn();
    await library.syncConnected('watch', openPhone);
    expect(rereads).toBe(1);
    expect(openPhone).not.toHaveBeenCalled();
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toMatchObject({ trouble: true, file: null });
    expect(notices()[0].text).toMatch(/^Aucune montre branchée\. .*mode USB « MTP »/);
  });

  it('« Pas maintenant », puis « Montre seulement » : la question revient, « Tout importer » range les deux', async () => {
    plug({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3) });
    const { started, notices, state, library } = await launch();
    await until(() => state().watchQuestion !== null);
    const { answerWatchQuestion } = await import('./watchPlug');
    answerWatchQuestion('later');
    await started;
    expect(sessionGpx()).toEqual([]);
    rereadPlugs({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3) });
    const openPhone = vi.fn();
    const done = library.syncConnected('watch', openPhone);
    await until(() => state().watchQuestion !== null);
    expect(state().watchQuestion).toEqual({ count: 2 });
    answerWatchQuestion('all');
    await done;
    expect(sessionGpx()).toHaveLength(2);
    expect(notices().map((n) => n.text)).toEqual(['2 sessions de la montre importées.']);
    expect(openPhone).not.toHaveBeenCalled();
  });

  it('le bouton, montre branchée sans rien de nouveau et aucun téléphone relié : la montre seule, « Rien de nouveau sur la montre. »', async () => {
    const { started, notices, library } = await launch();
    await started;
    onReread = () => ({ kind: 'read', fresh: false });
    const openPhone = vi.fn();
    await library.syncConnected('all', openPhone);
    expect(openPhone).not.toHaveBeenCalled();
    expect(notices()).toEqual([expect.objectContaining({ text: 'Rien de nouveau sur la montre.', trouble: false })]);
  });

  it('le bouton, montre branchée et nouvelle session, aucun téléphone : importée, sans fenêtre du téléphone', async () => {
    const { started, notices, library } = await launch();
    await started;
    rereadPlugs({ 'A.FIT': fitAt(1) });
    const openPhone = vi.fn();
    await library.syncConnected('all', openPhone);
    expect(sessionGpx()).toHaveLength(1);
    expect(notices().map((n) => n.text)).toEqual(['1 session de la montre importée.']);
    expect(openPhone).not.toHaveBeenCalled();
  });

  it('le bouton sans montre : la fenêtre du téléphone, comme avant, rien de dit ; « Téléphone seulement » : la montre pas lue', async () => {
    const { started, notices, library } = await launch();
    await started;
    const openPhone = vi.fn();
    await library.syncConnected('all', openPhone);
    expect(rereads).toBe(1);
    expect(openPhone).toHaveBeenCalledTimes(1);
    expect(notices()).toEqual([]);
    await library.syncConnected('phone', openPhone);
    expect(rereads).toBe(1);
    expect(openPhone).toHaveBeenCalledTimes(2);
  });

  it('pendant la question d\'un branchement : la montre n\'est pas relue, rien de doublé', async () => {
    plug({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3) });
    const { started, notices, state, library } = await launch();
    await until(() => state().watchQuestion !== null);
    const openPhone = vi.fn();
    const first = library.syncConnected('watch', openPhone);
    // Un second clic pendant la première lecture ne relance rien.
    await library.syncConnected('watch', openPhone);
    const { answerWatchQuestion } = await import('./watchPlug');
    answerWatchQuestion('ignore');
    await first;
    await started;
    expect(rereads).toBe(0);
    expect(notices().map((n) => n.text)).toEqual(['2 sessions de la montre ignorées.']);
    expect(openPhone).not.toHaveBeenCalled();
  });
});
