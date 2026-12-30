import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_NOTES } from '../../library/notes';
import { serializeRecord, type SessionAnalysis, type SessionRecord } from '../../library/record';
import type { MemoryFolder } from '../../platform/memoryFolder';
import type { PhoneState } from '../../platform/phoneCable';
import type { WatchAnnounce, WatchCablePort, WatchMark, WatchReread } from '../../platform/watchCable';
import { buildFitActivity, type FitSessionDeveloperSpec } from '../../test/fit.fixture';
import { gpxAt, settle, tickTurns, tickUntil, trackTestTimers } from '../../test/library.fixture';
import { createFakeFolder } from '../../test/memoryFolder.fixture';
import { sessionRecord } from '../../test/record.fixture';
import { syncGpx } from '../../test/syncFolder.fixture';

/**
 * Montre branchée au programme Windows (lot 295), sur un faux pont : ce que la page lit des copies annoncées, ce qu'elle
 * range dans la mémoire, ce qu'elle demande à la coquille de marquer.
 */

const files = new Map<string, string>();
const log: string[] = [];
let writeRefused = false;
/** Fiche dont l'écriture est refusée ; `null` : aucune. */
let refusedRecord: string | null = null;
let opened: 'ready' | 'unavailable' = 'ready';

const fakeFolder: MemoryFolder = createFakeFolder(files, log, {
  writeText: async (path, text) => {
    if (writeRefused && path.startsWith('sessions/') && path.endsWith('.gpx')) throw new Error('écriture refusée');
    if (path === refusedRecord) throw new Error('écriture refusée');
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
/** Le rangement des traces de la montre (lot 296), retenu tant que cette promesse court. */
let waitingGate: Promise<void> = Promise.resolve();
/** Le téléphone que la coquille dit voir (lot 297) ; `null` : elle ne sait pas le lire. */
let phoneNow: PhoneState | null = null;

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
  // Les FIT en attente ont leurs tests (`watchTraces.test.ts`) ; ici, leur lecture peut seulement durer.
  waiting: async () => {
    await waitingGate;
    return [];
  },
  readWaiting: async () => {
    throw new Error('aucun FIT en attente');
  },
  settleWaiting: async () => undefined,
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
  if (!(await tickUntil(test, turns))) throw new Error('attente sans fin');
};

/** Un lancement de l'application dans le programme Windows : modules neufs, mémoire ouverte, montre guettée. */
const launch = async ({ before }: { before?: (store: typeof import('./store')) => void } = {}) => {
  vi.resetModules();
  // La coquille sait relire la montre (lot 304) : le bouton « Synchroniser » la lit.
  vi.doMock('../../platform/watchCable', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../platform/watchCable')>()),
    watchRereadAvailable: () => true,
  }));
  // Le téléphone vu par la coquille (lot 297) : aucun par défaut, comme hors du programme Windows.
  vi.doMock('../../platform/phoneCable', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../platform/phoneCable')>()),
    phoneState: async () => {
      if (phoneNow === null) throw new Error('aucun programme pour lire le téléphone');
      return phoneNow;
    },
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
  refusedRecord = null;
  opened = 'ready';
  announce = null;
  copies.clear();
  marks = [];
  nextId = 1;
  rereads = 0;
  onReread = () => ({ kind: 'absent' });
  phoneNow = null;
  waitingGate = Promise.resolve();
  // Les modules du test précédent restent abonnés au faux pont : un branchement ne doit réveiller que ceux de ce test.
  listeners = [];
  stopTimers = trackTestTimers();
  // La date seule est figée, au jour des sorties d'essai (les minuteries restent vraies) : la liste des sessions de la
  // montre est oubliée au bout de 60 jours, les tests échoueraient sinon à partir du 26/12/2026.
  vi.useFakeTimers({ toFake: ['Date'], now: startOf(30) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  stopTimers();
  vi.doUnmock('../../platform/memoryFolder');
  vi.doUnmock('../../platform/watchCable');
  vi.doUnmock('../../platform/phoneCable');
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
    // Lue sur la montre : sa FC est celle du poignet (lot 341).
    expect(state().sessions[0].record.hrDevice).toBe('montre');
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

  it.each([
    ['enregistrement', '1 sortie déjà enregistrée par le téléphone : la trace de la montre est gardée avec elle, pour comparer.'],
    ['import', '1 sortie déjà importée dans Tracker, gardée pour plus tard.'],
  ] as const)('sortie déjà dans la mémoire par un %s, sous un autre départ : pas importée, gardée en attente, et dit', async (source, text) => {
    files.set('sessions/autre.gpx', gpxAt(1));
    files.set('sessions/autre.json', serializeRecord(sessionRecord(
      { gpx: 'autre.gpx', sport: 'running', source }, { startMs: startOf(1), endMs: startOf(1) + 20_000, pointCount: 3, samplingS: 10 },
    )));
    plug({ 'A.FIT': fitAt(1, 1, { offsetS: 5 }) });
    const { started, notices } = await launch();
    await started;
    expect(sessionGpx()).toEqual(['sessions/autre.gpx']);
    expect(marks).toEqual([{ names: ['A.FIT'], mark: 'waiting' }]);
    expect(notices()[0]).toMatchObject({ text, libraries: [] });
  });

  it.each([
    ['enregistrée par le téléphone : gardée en attente, et dit', 'enregistrement', 20, 'waiting', ['1 sortie déjà enregistrée par le téléphone : la trace de la montre est gardée avec elle, pour comparer.']],
    ['enregistrée par le téléphone, arrêté tôt : de même', 'enregistrement', 5, 'waiting', ['1 sortie déjà enregistrée par le téléphone : la trace de la montre est gardée avec elle, pour comparer.']],
    ['importée : vue sans bruit', 'import', 20, 'seen', []],
  ] as const)('même seconde de départ qu\'une session %s ; jamais de seconde session, rebranchée non plus', async (_what, source, seconds, mark, texts) => {
    const gpx = syncGpx(startOf(1), { seconds });
    files.set('sessions/autre.gpx', gpx);
    files.set('sessions/autre.json', serializeRecord(sessionRecord(
      { gpx: 'autre.gpx', sport: 'running', source, name: 'Mon nom' }, { startMs: startOf(1), endMs: startOf(1) + seconds * 1000, pointCount: 3, samplingS: 10 },
    )));
    plug({ 'A.FIT': fitAt(1) });
    const { started, notices, drain } = await launch();
    await started;
    plug({ 'A.FIT': fitAt(1) });
    await drain();
    expect(marks).toEqual([{ names: ['A.FIT'], mark }, { names: ['A.FIT'], mark }]);
    expect(notices().map((n) => n.text)).toEqual([...texts, ...texts]);
    expect(sessionGpx()).toEqual(['sessions/autre.gpx']);
    expect(files.get('sessions/autre.gpx')).toBe(gpx);
    expect(JSON.parse(files.get('sessions/autre.json') ?? 'null')).toMatchObject({ source, name: 'Mon nom' });
    expect(JSON.parse(stored.get('tracker.montreImports') ?? '[]')).toEqual([]);
  });

  it('pendant une synchronisation ou un autre import : attend qu\'il finisse', async () => {
    plug({ 'A.FIT': fitAt(1) });
    const { started, store, state } = await launch({ before: (s) => s.setState({ importing: true }) });
    await tickTurns(50);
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
  const ANALYSIS: SessionAnalysis = {
    windDeg: null, activeThreshold: null, referenceSpeedMs: null, speedRange: null, effortThresholdMs: null, foil: null, pumping: null,
    waveThreshold: null, waveDirectionDeg: null, bikeWeightKg: null, loadKg: null, savedAt: startOf(5),
  };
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

  /** La fiche d'une session telle qu'elle est sur le disque. */
  const recordOnDisk = (file: string): SessionRecord => JSON.parse(files.get(`sessions/${file}`.replace(/\.gpx$/, '.json')) ?? 'null') as SessionRecord;
  /** Un enregistrement du téléphone parti `fromS` secondes après 10 h 01, jusqu'à `toS`. */
  const phoneSession = (file: string, fromS: number, toS: number, record: Partial<SessionRecord> = {}): void => {
    files.set(`sessions/${file}`, syncGpx(startOf(1) + fromS * 1000, { seconds: toS - fromS }));
    files.set(`sessions/${file.replace(/\.gpx$/, '.json')}`, serializeRecord(sessionRecord(
      { gpx: file, sport: 'running', source: 'enregistrement', ...record },
      { startMs: startOf(1) + fromS * 1000, endMs: startOf(1) + toS * 1000, pointCount: 3, samplingS: 10 },
    )));
  };
  /** Une sortie de la montre (10 h 01 min 5 s à 25 s) importée, puis ce que l'utilisateur en change, puis les sessions du téléphone. */
  const importThenSync = async (edit: (library: Awaited<ReturnType<typeof launch>>['library'], file: string) => void, phones: () => void, developer?: FitSessionDeveloperSpec[]) => {
    plug({ 'A.FIT': fitAt(1, 1, { offsetS: 5, developer }) });
    const app = await launch();
    await app.started;
    const own = app.state().sessions[0].file;
    edit(app.library, own);
    phones();
    await app.library.refreshLibrary();
    await settle(app.library);
    const { withdrawWatchDuplicates } = await import('./watchDuplicates');
    return { ...app, own, withdrawWatchDuplicates };
  };
  const PLACE = { name: 'Plage des Essais', kind: 'commune', search: 'commune', source: 'user', version: 1, fetchedAt: '2026-10-27T10:20:00.000Z' } as const;

  it('nom, notes et lieu corrigé sur la session de la montre : reportés et écrits sur celle du téléphone avant le retrait (L3-3)', async () => {
    const { state, own, withdrawWatchDuplicates } = await importThenSync(
      (library, file) => library.updateSessionRecord(file, {
        name: 'Sortie avec Paul', notes: { ...EMPTY_NOTES, comment: 'Belle lumière', rating: 5, savedAt: startOf(20) }, place: PLACE,
      }),
      () => phoneSession('telephone.gpx', 0, 60),
    );
    expect(await withdrawWatchDuplicates()).toBe(1);
    expect(state().sessions.map((s) => s.file)).toEqual(['telephone.gpx']);
    expect(recordOnDisk('telephone.gpx')).toMatchObject({ name: 'Sortie avec Paul', notes: { comment: 'Belle lumière', rating: 5 }, place: PLACE });
    // Écrite avant que quoi que ce soit ne parte.
    expect(files.has(`sessions/${own}`)).toBe(false);
  });

  it('fiche du téléphone impossible à écrire : rien n\'est retiré ; l\'écriture revenue, le retrait se fait', async () => {
    const { state, own, withdrawWatchDuplicates } = await importThenSync(
      (library, file) => library.updateSessionRecord(file, { name: 'Sortie avec Paul' }),
      () => phoneSession('telephone.gpx', 0, 60),
    );
    refusedRecord = 'sessions/telephone.json';
    expect(await withdrawWatchDuplicates()).toBe(0);
    // Un second essai trouve la fiche déjà complétée en mémoire, toujours pas écrite.
    expect(await withdrawWatchDuplicates()).toBe(0);
    expect(files.has(`sessions/${own}`)).toBe(true);
    expect(recordOnDisk('telephone.gpx').name).toBeNull();
    expect(JSON.parse(stored.get(MONTRE_IMPORTS) ?? 'null')).toEqual([startOf(1) + 5000]);
    refusedRecord = null;
    expect(await withdrawWatchDuplicates()).toBe(1);
    expect(recordOnDisk('telephone.gpx').name).toBe('Sortie avec Paul');
    expect(state().sessions.map((s) => s.file)).toEqual(['telephone.gpx']);
  });

  it('un nom déjà donné à celle du téléphone est gardé ; deux sessions du téléphone : celle qui couvre le plus reçoit', async () => {
    const { withdrawWatchDuplicates } = await importThenSync(
      (library, file) => library.updateSessionRecord(file, { name: 'Nom de la montre', notes: { ...EMPTY_NOTES, comment: 'Vent tombé', savedAt: startOf(20) } }),
      () => {
        phoneSession('court.gpx', 0, 10);
        phoneSession('long.gpx', 11, 60, { name: 'Nom du téléphone', notes: { ...EMPTY_NOTES, rating: 3, savedAt: startOf(5) } });
      },
    );
    expect(await withdrawWatchDuplicates()).toBe(1);
    expect(recordOnDisk('long.gpx')).toMatchObject({ name: 'Nom du téléphone', notes: { rating: 3, comment: 'Vent tombé' } });
    expect(recordOnDisk('court.gpx')).toMatchObject({ name: null, notes: null });
  });

  it('un brouillon ouvert sur l\'une ou l\'autre fait attendre', async () => {
    const { state, own, withdrawWatchDuplicates } = await importThenSync(() => undefined, () => phoneSession('telephone.gpx', 0, 60));
    const { sessionDraftStore } = await import('../sessionDraftStore');
    const { savedEdits } = await import('../../library/sessionEdits');
    for (const file of [own, 'telephone.gpx']) {
      const base = savedEdits(state().sessions.find((s) => s.file === file)!.record);
      sessionDraftStore.set(file, { base, edits: { ...base, windDeg: 90 } });
      expect(await withdrawWatchDuplicates(), file).toBe(0);
      expect(files.has(`sessions/${own}`)).toBe(true);
      sessionDraftStore.set(file, null);
    }
    expect(await withdrawWatchDuplicates()).toBe(1);
  });

  const WIND: FitSessionDeveloperSpec[] = [{ name: 'activite', num: 0, value: 9 }, { name: 'vent', num: 1, value: 240 }];

  it('vent saisi au poignet : reporté sur une session de voile sans vent, dit de la montre, et rien d\'autre des réglages', async () => {
    const { state, withdrawWatchDuplicates } = await importThenSync(
      // Un seuil et des couleurs réglés sur la trace de la montre : ils ne valent pas pour celle du téléphone.
      (library, file) => {
        const { analysis } = library.readLibraryState().sessions.find((s) => s.file === file)!.record;
        expect(analysis).toMatchObject({ windDeg: 240, windWatchDeg: 240 });
        library.updateSessionRecord(file, { analysis: { ...analysis!, activeThreshold: 9, speedRange: { minMs: 1, maxMs: 9 } } });
      },
      () => phoneSession('telephone.gpx', 0, 60, { sport: 'wingfoil', analysis: { ...ANALYSIS, referenceSpeedMs: 6 } }),
      WIND,
    );
    expect(await withdrawWatchDuplicates()).toBe(1);
    expect(recordOnDisk('telephone.gpx').analysis).toMatchObject({
      windDeg: 240, windWatchDeg: 240, activeThreshold: null, speedRange: null, referenceSpeedMs: 6,
    });
    // Le résumé est refait avec ce vent : il classe les manœuvres.
    expect(await tickUntil(() => state().sessions[0].record.summary.windDirDeg === 240)).toBe(true);
  });

  it.each<[string, Partial<SessionRecord>, number | null]>([
    ['déjà saisi sur le téléphone : celui-ci reste', { sport: 'wingfoil', analysis: { ...ANALYSIS, windDeg: 200 } }, 200],
    ['session du téléphone à terre : il ne passe pas', { sport: 'running', analysis: null }, null],
  ])('vent saisi au poignet, %s', async (_what, record, windDeg) => {
    const { withdrawWatchDuplicates } = await importThenSync(() => undefined, () => phoneSession('telephone.gpx', 0, 60, record), WIND);
    expect(await withdrawWatchDuplicates()).toBe(1);
    const { analysis } = recordOnDisk('telephone.gpx');
    expect(analysis?.windDeg ?? null).toBe(windDeg);
    expect(analysis ?? {}).not.toHaveProperty('windWatchDeg');
  });

  const WAVES: FitSessionDeveloperSpec[] = [{ name: 'activite', num: 0, value: 60 }, { name: 'vagues', num: 2, value: 240 }];

  it('vagues saisies au poignet : reportées sur une session de surf qui n\'en a pas, dites de la montre, résumé refait', async () => {
    const { state, withdrawWatchDuplicates } = await importThenSync(
      (library, file) => {
        // La montre dit d'où elles viennent, la fiche où elles vont.
        expect(library.readLibraryState().sessions.find((s) => s.file === file)!.record.analysis).toMatchObject({ waveDirectionDeg: 60, waveWatchDeg: 60 });
      },
      () => phoneSession('telephone.gpx', 0, 60, { sport: 'surf' }),
      WAVES,
    );
    const phoneKey = () => state().sessions.find((s) => s.file === 'telephone.gpx')?.record.summary.optionsKey;
    const before = phoneKey();
    expect(await withdrawWatchDuplicates()).toBe(1);
    expect(recordOnDisk('telephone.gpx').analysis).toMatchObject({ waveDirectionDeg: 60, waveWatchDeg: 60, windDeg: null });
    expect(await tickUntil(() => phoneKey() !== before)).toBe(true);
  });

  it.each<[string, Partial<SessionRecord>, number | null]>([
    ['déjà saisies sur le téléphone : celles-ci restent', { sport: 'surf', analysis: { ...ANALYSIS, waveDirectionDeg: 10 } }, 10],
    ['session du téléphone à voile : elles ne passent pas', { sport: 'wingfoil', analysis: null }, null],
  ])('vagues saisies au poignet, %s', async (_what, record, deg) => {
    const { withdrawWatchDuplicates } = await importThenSync(() => undefined, () => phoneSession('telephone.gpx', 0, 60, record), WAVES);
    expect(await withdrawWatchDuplicates()).toBe(1);
    const { analysis } = recordOnDisk('telephone.gpx');
    expect(analysis?.waveDirectionDeg ?? null).toBe(deg);
    expect(analysis ?? {}).not.toHaveProperty('waveWatchDeg');
  });

  it.each(['muscu', 'night-hr'] as const)('%s oublié en marche sur le téléphone : la sortie de la montre s\'importe, et la synchronisation ne la retire pas (L2-2)', async (sport) => {
    phoneSession('telephone.gpx', 0, 60, { sport });
    plug({ 'A.FIT': fitAt(1, 1, { offsetS: 5 }) });
    const { started, notices, state } = await launch();
    await started;
    expect(marks).toEqual([{ names: ['A.FIT'], mark: 'seen' }]);
    expect(notices().map((n) => n.text)).toEqual(['1 session de la montre importée.']);
    const { withdrawWatchDuplicates } = await import('./watchDuplicates');
    expect(await withdrawWatchDuplicates()).toBe(0);
    expect(state().sessions).toHaveLength(2);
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

  /** « Pas maintenant » sur deux sessions, puis « Montre seulement » demandé dans le même geste, avant la fin du traitement. */
  const laterThenReread = async () => {
    plug({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3) });
    const { state, library } = await launch();
    await until(() => state().watchQuestion !== null);
    const { answerWatchQuestion } = await import('./watchPlug');
    rereadPlugs({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3) });
    answerWatchQuestion('later');
    expect(state().watchQuestion).toBeNull();
    const done = library.syncConnected('watch', vi.fn());
    expect(await tickUntil(() => state().watchQuestion !== null, 300)).toBe(true);
    expect(rereads).toBe(1);
    answerWatchQuestion('all');
    await done;
    expect(sessionGpx()).toHaveLength(2);
  };

  it('« Montre seulement » juste après « Pas maintenant », le branchement pas encore refermé : la montre est relue', laterThenReread);

  it('traces de la montre en cours de rangement (lot 296) : ni la question, ni « Pas maintenant », ni « Montre seulement » ne les attendent', async () => {
    let free = (): void => undefined;
    waitingGate = new Promise<void>((resolve) => { free = resolve; });
    await laterThenReread();
    free();
  });

  it('question fermée par « Pas maintenant » après le clic : elle n\'est pas reposée', async () => {
    plug({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3) });
    const { started, state, library } = await launch();
    await until(() => state().watchQuestion !== null);
    const clicked = library.syncConnected('watch', vi.fn());
    const { answerWatchQuestion } = await import('./watchPlug');
    answerWatchQuestion('later');
    await clicked;
    await started;
    expect(rereads).toBe(0);
    expect(state().watchQuestion).toBeNull();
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

/**
 * Montre branchée sans clic (lot 297) : la fin de chaque import est annoncée avec le nombre de sessions rangées, et la
 * fenêtre du téléphone s'ouvre seule (la même que celle du bouton, ici `openPhone`) quand un téléphone est relié.
 */
describe('synchronisation lancée seule après l\'import de la montre', () => {
  /** Laisse finir ce qui suit un import (demande au téléphone, lecture de `synchro/`). */
  const settleFollow = (): Promise<void> => tickTurns(50);
  const LATER = 'Le téléphone sera mis à jour à la prochaine synchronisation.';

  it('le signal : 1 session sans question, 3 par « Tout importer », 0 par « Pas maintenant » et « Ignorer celles-ci »', async () => {
    const { started, state } = await launch();
    await started;
    const { onWatchPlugImported, answerWatchQuestion } = await import('./watchPlug');
    const heard: number[] = [];
    onWatchPlugImported((count) => heard.push(count));
    plug({ 'A.FIT': fitAt(1) });
    await until(() => heard.length === 1);
    plug({ 'B.FIT': fitAt(3), 'C.FIT': fitAt(5), 'D.FIT': fitAt(7) });
    await until(() => state().watchQuestion !== null);
    answerWatchQuestion('all');
    await until(() => heard.length === 2);
    plug({ 'E.FIT': fitAt(9), 'F.FIT': fitAt(11) });
    await until(() => state().watchQuestion !== null);
    answerWatchQuestion('later');
    await until(() => heard.length === 3);
    plug({ 'E.FIT': fitAt(9), 'F.FIT': fitAt(11) });
    await until(() => state().watchQuestion !== null);
    answerWatchQuestion('ignore');
    await until(() => heard.length === 4);
    expect(heard).toEqual([1, 3, 0, 0]);
  });

  it('un import fini avant l\'abonnement est rendu une fois, au premier abonné seulement', async () => {
    plug({ 'A.FIT': fitAt(1) });
    const { started } = await launch();
    await started;
    const { onWatchPlugImported } = await import('./watchPlug');
    const first: number[] = [];
    const second: number[] = [];
    onWatchPlugImported((count) => first.push(count));
    onWatchPlugImported((count) => second.push(count));
    expect(first).toEqual([1]);
    expect(second).toEqual([]);
  });

  it('téléphone relié (câble branché, pas encore autorisé) : la fenêtre du téléphone s\'ouvre seule, une fois', async () => {
    phoneNow = { etat: 'autorisation' };
    const { started, library, notices } = await launch();
    await started;
    const openPhone = vi.fn();
    const stop = library.startWatchAutoSync(openPhone);
    plug({ 'A.FIT': fitAt(1) });
    await until(() => openPhone.mock.calls.length > 0);
    await settleFollow();
    expect(openPhone).toHaveBeenCalledTimes(1);
    expect(notices().map((n) => n.text)).toEqual(['1 session de la montre importée.']);
    stop();
  });

  it('outil du câble absent, sans sans-fil : la fenêtre ne s\'ouvre pas seule ; le clic, lui, l\'ouvre', async () => {
    phoneNow = { etat: 'adbIntrouvable', dossier: 'outils' };
    const { started, library, notices } = await launch();
    await started;
    const openPhone = vi.fn();
    library.startWatchAutoSync(openPhone);
    plug({ 'A.FIT': fitAt(1) });
    await until(() => notices().length > 0);
    await settleFollow();
    expect(openPhone).not.toHaveBeenCalled();
    expect(notices().map((n) => n.text)).toEqual(['1 session de la montre importée.']);
    onReread = () => ({ kind: 'read', fresh: false });
    const clickOpen = vi.fn();
    await library.syncConnected('all', clickOpen);
    expect(clickOpen).toHaveBeenCalledTimes(1);
  });

  it('« Pas maintenant » : rien, téléphone relié ou non', async () => {
    phoneNow = { etat: 'pret', nom: 'Redmi', canal: 'cable' };
    const { started, library, state, notices } = await launch();
    await started;
    const openPhone = vi.fn();
    library.startWatchAutoSync(openPhone);
    plug({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3) });
    await until(() => state().watchQuestion !== null);
    const { answerWatchQuestion } = await import('./watchPlug');
    answerWatchQuestion('later');
    await settleFollow();
    expect(openPhone).not.toHaveBeenCalled();
    expect(notices()).toEqual([]);
  });

  it('téléphone injoignable, jamais relié à cet ordinateur : rien de plus que le bandeau de l\'import', async () => {
    const { started, library, notices } = await launch();
    await started;
    const openPhone = vi.fn();
    library.startWatchAutoSync(openPhone);
    plug({ 'A.FIT': fitAt(1) });
    await until(() => notices().length > 0);
    await settleFollow();
    expect(openPhone).not.toHaveBeenCalled();
    expect(notices().map((n) => n.text)).toEqual(['1 session de la montre importée.']);
  });

  it('téléphone injoignable, déjà synchronisé avec cet ordinateur : une phrase discrète, sans alerte', async () => {
    files.set('synchro/a1b2c3d4e5f6.json', '{}');
    const { started, library, notices } = await launch();
    await started;
    const openPhone = vi.fn();
    library.startWatchAutoSync(openPhone);
    plug({ 'A.FIT': fitAt(1) });
    await until(() => notices().length > 1);
    expect(openPhone).not.toHaveBeenCalled();
    expect(notices().map((n) => n.text)).toEqual(['1 session de la montre importée.', LATER]);
    expect(notices()[1].trouble).toBe(false);
  });

  it('écritures suspendues (remise à zéro) : rien', async () => {
    phoneNow = { etat: 'autorisation' };
    const { started, library } = await launch();
    await started;
    const storage = await import('../../platform/storage');
    const openPhone = vi.fn();
    library.startWatchAutoSync(openPhone);
    storage.suspendWrites();
    plug({ 'A.FIT': fitAt(1) });
    await until(() => marks.length > 0);
    await settleFollow();
    storage.resumeWrites();
    expect(openPhone).not.toHaveBeenCalled();
  });

  it('clic sur « Synchroniser » pendant la question : une seule fenêtre du téléphone, celle du clic', async () => {
    phoneNow = { etat: 'autorisation' };
    plug({ 'A.FIT': fitAt(1), 'B.FIT': fitAt(3) });
    const { started, library, state } = await launch();
    const autoOpen = vi.fn();
    library.startWatchAutoSync(autoOpen);
    await until(() => state().watchQuestion !== null);
    const clickOpen = vi.fn();
    const click = library.syncConnected('all', clickOpen);
    const { answerWatchQuestion } = await import('./watchPlug');
    answerWatchQuestion('all');
    await click;
    await started;
    await settleFollow();
    expect(sessionGpx()).toHaveLength(2);
    expect(clickOpen).toHaveBeenCalledTimes(1);
    expect(autoOpen).not.toHaveBeenCalled();
  });
});
