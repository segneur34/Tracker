import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { baseActivity } from '../core/activities';
import type { LocationFix, LocationSource, StopLocation } from '../platform/location';
import { parseJournal } from '../recording/journal';
import { NATIVE_LOG_FORMAT, NATIVE_LOG_VERSION } from '../recording/nativeLog';
import { EMPTY_RECORDING_STATS, addFixAfterManualPause, addFixToStats, displayedDurationMs, splitIntoSegments, type RecordingStats } from '../recording/session';
import { recorderAlertText, type RecorderAlerts } from '../recording/recorderAlerts';

/** Texte de l'alerte rouge de la page, tel qu'affiché ; `null` sans alerte. */
const alertOf = (state: { alerts: RecorderAlerts }): string | null => recorderAlertText(state.alerts);

/**
 * Reprise d'un enregistrement après une chute du moteur de la page (lot 156). Une chute est simulée par des modules
 * neufs (`reload`) : la mémoire de la page est perdue, le journal et les services du téléphone restent.
 */

/** Journal en mémoire ; chaque `write` compté : une reprise n'en fait jamais. */
const journal = vi.hoisted(() => {
  const file = {
    text: null as string | null,
    writes: 0,
    readFails: false,
    /** Stockage plein : `append` refusé, sans rien écrire (`whole`) ou en laissant le début d'une ligne (`torn`). */
    appendFails: null as 'whole' | 'torn' | null,
    read: async () => {
      if (file.readFails) throw new Error('lecture impossible');
      return file.text;
    },
    write: async (text: string) => {
      file.writes += 1;
      file.text = text;
    },
    append: async (text: string) => {
      if (file.appendFails === 'torn') file.text = (file.text ?? '') + text.trimStart().slice(0, 12);
      if (file.appendFails) throw new Error('ENOSPC');
      file.text = (file.text ?? '') + text;
    },
    remove: async () => {
      file.text = null;
    },
    setAside: async () => 'de-cote.jsonl',
  };
  return file;
});
/**
 * Sans attente minimale du calage (lot 286, essayée dans `recording/gpsSettle.test.ts`) : les traces de ces essais
 * sont précises dès leur première position et leurs chiffres partent de là.
 */
vi.mock('../settings/storedSettings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../settings/storedSettings')>();
  return {
    ...actual,
    effectiveRecordingProfile: (...args: Parameters<typeof actual.effectiveRecordingProfile>) =>
      ({ ...actual.effectiveRecordingProfile(...args), settleMinWaitS: 0 }),
  };
});
vi.mock('../platform/files', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform/files')>()),
  recordingJournal: journal,
}));

/**
 * Services vivants vus à la réouverture : `gps`, notre service de position, pour la session du journal relu
 * (`Recording.state()`), `belt`, celui de la ceinture sans position (`Recovery.state()`). Les sessions demandées sont
 * notées.
 */
const services = vi.hoisted(() => ({ gps: false, belt: false, asked: [] as (number | null)[] }));
vi.mock('../platform/recovery', () => ({
  readRecoveryServices: async (session: number | null) => {
    services.asked.push(session);
    return { gps: services.gps, belt: services.belt };
  },
}));

/**
 * Service de position du téléphone : le raccord sans relance, les arrêts, son journal (`log`, `null` sans fichier),
 * ses effacements, et les ordres de pause qu'il reçoit ; `paused` : sa pause manuelle, telle qu'il la dit.
 */
const gpsService = vi.hoisted(() => ({
  onFix: null as ((fix: LocationFix) => void) | null,
  onError: null as ((message: string, cause?: 'locationOff') => void) | null,
  onLocationOn: null as (() => void) | null,
  adoptions: 0,
  adoptFails: false,
  stops: 0,
  orphanStops: 0,
  /** Ce qui se passe pendant l'arrêt du service laissé seul (positions encore écrites, horloge qui avance). */
  onOrphanStop: null as (() => void) | null,
  log: null as string | null,
  /** Lecture du journal entier à la place de `log` (précision de la vitesse, lot 338) ; `null` : `log`. */
  readWhole: null as (() => Promise<string | null>) | null,
  logReads: [] as (number | null)[],
  cleared: 0,
  paused: false,
  pauses: [] as { paused: boolean; atMs: number }[],
  /** Positions que le service reçoit pendant que la page se rebranche : écrites à son journal, et données à la page. */
  duringAttach: [] as LocationFix[],
}));
vi.mock('../platform/location', async (importOriginal) => {
  const original = await importOriginal<typeof import('../platform/location')>();
  /** Le service tel que la page le voit au téléphone : il connaît la pause manuelle. */
  const phone = {
    label: 'GPS du téléphone',
    start: async () => async () => undefined,
    setPaused: async (paused: boolean, atMs: number) => {
      gpsService.pauses.push({ paused, atMs });
      gpsService.paused = paused;
    },
  };
  return {
    ...original,
    deviceLocationSource: () => phone,
    attachDeviceLocation: async (
      onFix: (fix: LocationFix) => void, onError: (message: string, cause?: 'locationOff') => void, onLocationOn?: () => void
    ): Promise<StopLocation> => {
      if (gpsService.adoptFails) throw new Error('pont introuvable');
      gpsService.adoptions += 1;
      gpsService.onFix = onFix;
      gpsService.onError = onError;
      gpsService.onLocationOn = onLocationOn ?? null;
      for (const fix of gpsService.duringAttach) {
        gpsService.log = `${gpsService.log ?? ''}${JSON.stringify([fix.timeMs, fix.lat, fix.lon, fix.accuracyM ?? null, null, fix.speedMs ?? null, null])}\n`;
        onFix(fix);
      }
      return async () => {
        gpsService.stops += 1;
        gpsService.onFix = null;
      };
    },
    stopOrphanedDeviceLocation: async () => {
      gpsService.orphanStops += 1;
      gpsService.onOrphanStop?.();
    },
    readLoggedFixes: async (afterMs: number | null) => {
      gpsService.logReads.push(afterMs);
      if (afterMs === null && gpsService.readWhole) return gpsService.readWhole();
      return gpsService.log;
    },
    clearLoggedFixes: async () => {
      gpsService.cleared += 1;
      gpsService.log = null;
    },
    deviceLocationState: async () => ({ running: services.gps, session: null, paused: gpsService.paused }),
  };
});

/** Réglages d'une capture, tels que la page les passe. */
type Setup = { placement: 'poitrine' | 'taille'; foil: boolean; jumps: boolean; cadence: boolean };

/** Capture : jamais de `start` pendant une reprise ; une relance en ajout au même fichier notée dans `continued`. */
const sensors = vi.hoisted(() => ({
  starts: 0,
  stops: 0,
  pauses: 0,
  resumes: 0,
  continued: [] as { startedAtMs: number; setup: Setup }[],
  continueFails: false,
  /** Ce que l'arrêt rend en plus ; `null` : deux mesures. */
  stopped: null as null | { samples: number; earlierMeasures: boolean },
  running: null as null | { path: string; listening: boolean; setup: Setup },
  found: null as null | { path: string; bytes: number; durationS: number; samples: number; longestGapS: number; error: null },
  /** La lecture de la capture attend ceci : la reprise reste en `starting` le temps d'une commande. */
  gate: null as Promise<void> | null,
  /** Captures lues au rangement, par chemin. */
  reads: [] as string[],
}));
vi.mock('../platform/motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform/motion')>()),
  startMotionCapture: async () => {
    sensors.starts += 1;
  },
  continueMotionCapture: async (startedAtMs: number, setup: Setup) => {
    if (sensors.continueFails) throw new Error('fichier de mesures illisible');
    sensors.continued.push({ startedAtMs, setup });
    sensors.running = { path: `capteurs/${startedAtMs}.imu`, listening: true, setup };
  },
  pauseMotionCapture: async () => {
    sensors.pauses += 1;
  },
  resumeMotionCapture: async () => {
    sensors.resumes += 1;
  },
  runningMotionCapture: async () => {
    await sensors.gate;
    return sensors.running;
  },
  stopMotionCapture: async () => {
    sensors.stops += 1;
    const path = sensors.running?.path;
    sensors.running = null;
    return path ? { path, bytes: 10, durationS: 1, samples: 2, longestGapS: 0, error: null, ...sensors.stopped } : null;
  },
  findMotionCapture: async () => sensors.found,
  readMotionCapture: async (path: string) => {
    sensors.reads.push(path);
    return null;
  },
  removeMotionCapture: async () => undefined,
}));

/** Ceinture : reprise sans `connect` ; prises à neuf comptées, adresse demandée notée, refus sur commande. */
const belt = vi.hoisted(() => {
  const listeners = new Set<(sample: { bpm: number; timeMs: number; contact: boolean | null }) => void>();
  const strap = {
    listeners,
    adoptable: false,
    holds: 0,
    adoptions: 0,
    keepAlive: 0,
    /** Adresses demandées au greffon, dans l'ordre, refus compris. */
    asked: [] as string[],
    holdFails: false,
    saved: null as { address: string; name: string; kind?: 'ceinture' | 'montre' } | null,
    /** Dernière mesure reçue, jointe aux positions comme le fait le greffon. */
    latest: null as { bpm: number; timeMs: number; contact: boolean | null } | null,
    emit: (timeMs: number, bpm: number) => {
      const sample = { bpm, timeMs, contact: true };
      strap.latest = sample;
      listeners.forEach((l) => l(sample));
    },
  };
  return strap;
});
vi.mock('../platform/heartRate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform/heartRate')>()),
  adoptBelt: async () => {
    if (!belt.adoptable) return null;
    belt.adoptions += 1;
    return () => undefined;
  },
  holdBelt: async (_holder: string, wanted: { address: string }) => {
    belt.asked.push(wanted.address);
    if (belt.holdFails) throw new Error('Bluetooth éteint');
    belt.holds += 1;
    return () => undefined;
  },
  savedBelt: () => belt.saved,
  latestHeartRate: () => belt.latest,
  subscribeHeartRate: (listener: (sample: { bpm: number; timeMs: number; contact: boolean | null }) => void) => {
    belt.listeners.add(listener);
    return () => belt.listeners.delete(listener);
  },
  keepBeltAlive: async () => {
    belt.keepAlive += 1;
  },
  stopBeltKeepAlive: async () => undefined,
  releaseOrphanedBelt: async () => undefined,
}));

const gpsTimer = vi.hoisted(() => ({ arms: [] as number[], disarms: 0 }));
/** Minuteur de la veille de la ceinture : délais armés, et l'écoute de son échéance par la page en cours. */
const beltTimer = vi.hoisted(() => ({ arms: [] as number[], onLost: null as (() => void) | null }));
/** Sons joués, par nom. */
const sounds = vi.hoisted(() => ({ validated: 0, finished: 0, patterns: 0 }));
vi.mock('../platform/beeper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform/beeper')>()),
  getBeeper: () => ({
    setInterval: async () => undefined,
    validated: async () => {
      sounds.validated += 1;
    },
    finished: async () => {
      sounds.finished += 1;
    },
    stop: async () => undefined,
  }),
  playPattern: async () => {
    sounds.patterns += 1;
  },
  armGpsWatch: async (delayMs: number) => {
    gpsTimer.arms.push(delayMs);
  },
  disarmGpsWatch: async () => {
    gpsTimer.disarms += 1;
  },
  onGpsLost: () => () => undefined,
  armBeltWatch: async (delayMs: number) => {
    beltTimer.arms.push(delayMs);
  },
  disarmBeltWatch: async () => undefined,
  onBeltLost: (listener: () => void) => {
    beltTimer.onLost = listener;
    return () => undefined;
  },
}));

/**
 * Rangement simulé : le journal tel qu'il était à chaque rangement (il est effacé ensuite) ; `fails` : l'écriture est
 * refusée ; `gate` : le rangement attend cette promesse ; `accuracies` : la précision de la vitesse reçue à chacun ;
 * `devices` : l'appareil cardio.
 */
const library = vi.hoisted(() => ({ journals: [] as (string | null)[], accuracies: [] as unknown[], devices: [] as unknown[], fails: false, gate: null as Promise<void> | null }));
vi.mock('./useSessionLibrary', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./useSessionLibrary')>()),
  saveRecordedSession: async (...args: unknown[]) => {
    library.journals.push(journal.text);
    library.accuracies.push(args[8]);
    library.devices.push(args[9]);
    if (library.gate) await library.gate;
    if (library.fails) throw new Error('écriture refusée');
    return { file: 'rangee.gpx', location: 'ici' };
  },
}));

const memory = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
});

const T0 = Date.UTC(2026, 10, 4, 9, 0, 0);
const activity = baseActivity('running');
const muscu = baseActivity('muscu');
const round = (ms: number) => Math.round(ms);

let recorder: typeof import('./useRecorder');

/** La page repart : plus rien en mémoire, le journal et les services du téléphone restent. */
const reload = async () => {
  // Les abonnés de la page tombée disparaissent avec elle.
  belt.listeners.clear();
  vi.resetModules();
  recorder = await import('./useRecorder');
  return recorder;
};

const fixAt = (s: number, speedMs = 3, accuracyM = 4): LocationFix => ({ timeMs: T0 + round(s * 1000), lat: 43 + s * 1e-5, lon: 3, speedMs, accuracyM });

/** Source simulée, relevant ses démarrages. */
const fakeSource = () => {
  let onFix: ((fix: LocationFix) => void) | null = null;
  const source = {
    starts: 0,
    label: 'Simulée',
    /** Ordres de pause manuelle reçus, comme le service du téléphone (lot 232, étape 2). */
    pauses: [] as { paused: boolean; atMs: number }[],
    setPaused: async (paused: boolean, atMs: number) => {
      source.pauses.push({ paused, atMs });
    },
    start: async (_options: unknown, fix: (f: LocationFix) => void) => {
      source.starts += 1;
      onFix = fix;
      return async () => {
        onFix = null;
      };
    },
    emit: (s: number, speedMs = 3, accuracyM = 4) => onFix?.(fixAt(s, speedMs, accuracyM)),
  };
  return source satisfies LocationSource & object;
};

/** Les écritures en file sont passées. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

/** Positions de `from` à `to` secondes, horloge à leur heure. */
const run = (emit: (s: number) => void, from: number, to: number, hz: number) => {
  for (let k = Math.round(from * hz); k <= Math.round(to * hz); k++) {
    const s = k / hz;
    vi.setSystemTime(T0 + round(s * 1000));
    emit(s);
  }
};

/** Lignes de ce genre dans le journal du disque, ou dans `text` (le journal tel qu'au rangement). */
const lineCount = (marker: string, text = journal.text): number => (text ?? '').split('\n').filter((l) => l.startsWith(`["${marker}"`)).length;
const headerCount = (text = journal.text): number => (text ?? '').split('\n').filter((l) => l.startsWith('{"format"')).length;

/** Le journal tel que l'écrivaient les versions d'avant le lot 232 : en-tête sans la ceinture ni la capture du départ. */
const toOldJournal = () => {
  const [head, ...rest] = journal.text!.split('\n');
  const header = JSON.parse(head) as Record<string, unknown>;
  expect(header).toHaveProperty('belt');
  expect(header).toHaveProperty('motion');
  delete header.belt;
  delete header.motion;
  journal.text = [JSON.stringify(header), ...rest].join('\n');
};

/** Réglages d'une capture de sauts et de cadence. */
const SETUP: Setup = { placement: 'poitrine', foil: false, jumps: true, cadence: true };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  memory.clear();
  journal.text = null;
  journal.writes = 0;
  journal.readFails = false;
  journal.appendFails = null;
  services.gps = false;
  services.belt = false;
  services.asked = [];
  gpsService.onFix = null;
  gpsService.onError = null;
  gpsService.onLocationOn = null;
  gpsService.adoptions = 0;
  gpsService.adoptFails = false;
  gpsService.stops = 0;
  gpsService.orphanStops = 0;
  gpsService.onOrphanStop = null;
  gpsService.log = null;
  gpsService.logReads = [];
  gpsService.readWhole = null;
  gpsService.cleared = 0;
  gpsService.paused = false;
  gpsService.pauses = [];
  gpsService.duringAttach = [];
  sensors.starts = 0;
  sensors.stops = 0;
  sensors.pauses = 0;
  sensors.resumes = 0;
  sensors.continued = [];
  sensors.continueFails = false;
  sensors.stopped = null;
  sensors.running = null;
  sensors.found = null;
  sensors.gate = null;
  sensors.reads = [];
  library.journals = [];
  library.accuracies = [];
  library.devices = [];
  library.fails = false;
  library.gate = null;
  belt.listeners.clear();
  belt.adoptable = false;
  belt.holds = 0;
  belt.adoptions = 0;
  belt.keepAlive = 0;
  belt.asked = [];
  belt.holdFails = false;
  belt.saved = null;
  belt.latest = null;
  beltTimer.arms = [];
  beltTimer.onLost = null;
  gpsTimer.arms = [];
  gpsTimer.disarms = 0;
  sounds.validated = 0;
  sounds.finished = 0;
  sounds.patterns = 0;
  await reload();
});
afterEach(() => {
  vi.useRealTimers();
});

describe.each([[1], [5]])('reprise silencieuse après une chute du moteur, à %i Hz', (hz) => {
  /** Enregistre de 0 à `toS` puis laisse le journal à jour ; à un multiple de 10 s, rien n'attend d'être écrit. */
  const recordUntil = async (toS: number) => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, toS, hz);
    await settle();
    return source;
  };

  it('un seul en-tête, une seule frontière, service jamais relancé, redélivrance écartée', async () => {
    const source = await recordUntil(20);
    expect(source.starts).toBe(1);
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();

    const state = fresh.getRecorderState();
    expect(state.status).toBe('recording');
    expect(state.pending).toBeNull();
    expect(state.resuming).toBe(false);
    expect(state.landOnRecording).toBe(true);
    expect(gpsService.adoptions).toBe(1);
    // Ni relance de la source d'avant, ni départ neuf.
    expect(source.starts).toBe(1);
    expect(state.activity?.id).toBe(activity.id);

    const before = state.stats;
    // Position déjà reçue, redélivrée par le service : écartée.
    gpsService.onFix!(fixAt(20));
    gpsService.onFix!(fixAt(19));
    expect(fresh.getRecorderState().stats).toEqual(before);
    expect(lineCount('break')).toBe(0);

    run((s) => gpsService.onFix!(fixAt(s)), 20 + 1 / hz, 30, hz);
    await settle();
    expect(headerCount()).toBe(1);
    expect(journal.writes).toBe(1);
    expect(lineCount('break')).toBe(1);
    expect(fresh.getLiveSegmentCount()).toBe(2);
  });

  it('statistiques égales à une session sans coupure, journal relu compris', async () => {
    await recordUntil(20);
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    run((s) => gpsService.onFix!(fixAt(s)), 20 + 1 / hz, 40, hz);
    await settle();

    let uncut: RecordingStats = EMPTY_RECORDING_STATS;
    run((s) => { uncut = addFixToStats(uncut, fixAt(s)); }, 0, 40, hz);
    expect(fresh.getRecorderState().stats).toEqual(uncut);

    // À l'arrêt, le GPX a tous les points, en deux segments ; la session est rangée.
    await fresh.stopRecording();
    const saved = fresh.getRecorderState().saved!;
    expect(saved.pointCount).toBe(40 * hz + 1);
    expect((saved.content.match(/<trkseg>/g) ?? []).length).toBe(2);
    expect(gpsService.stops).toBe(1);
    expect(fresh.getRecorderState().pending).toBeNull();
    // Le journal tel qu'au rangement, effacé ensuite.
    expect(journal.text).toBeNull();
    const parsed = parseJournal(library.journals[0]!);
    expect(parsed.fixes).toHaveLength(40 * hz + 1);
    expect(parsed.stoppedAtMs).not.toBeNull();
  });

  it('une coupure avec des positions perdues : le trou reste de la durée, comme un GPS muet', async () => {
    await recordUntil(20);
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    run((s) => gpsService.onFix!(fixAt(s)), 25, 30, hz);
    const { stats } = fresh.getRecorderState();
    expect(stats.pointCount).toBe(20 * hz + 1 + 5 * hz + 1);
    expect(displayedDurationMs(stats, null, T0)).toBe(30_000);
    expect(stats.longestGapS).toBe(5);
  });

  it('pause manuelle pendant la chute : reste en pause, durée figée, GPS gardé ; la reprise ne fait pas sauter la durée', async () => {
    const source = await recordUntil(20);
    await recorder.pauseRecording();
    run(source.emit, 21, 25, hz);
    await settle();
    const frozen = displayedDurationMs(recorder.getRecorderState().stats, recorder.getRecorderState().pauseClock, T0 + 25_000);
    expect(frozen).toBe(20_000);

    services.gps = true;
    vi.setSystemTime(T0 + 30_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const state = fresh.getRecorderState();
    expect(state.status).toBe('paused');
    expect(state.pausedReason).toBe('manual');
    expect(displayedDurationMs(state.stats, state.pauseClock, T0 + 300_000)).toBe(20_000);
    // Le minuteur « GPS perdu » reste coupé en pause manuelle.
    expect(gpsTimer.disarms).toBeGreaterThan(0);

    // Positions de la pause : pour la carte seule.
    run((s) => gpsService.onFix!(fixAt(s)), 31, 40, hz);
    expect(fresh.getRecorderState().stats.pointCount).toBe(20 * hz + 1);
    expect(fresh.getLivePosition()?.timeMs).toBe(T0 + 40_000);

    vi.setSystemTime(T0 + 41_000);
    await fresh.resumeRecording();
    run((s) => gpsService.onFix!(fixAt(s)), 42, 50, hz);
    await settle();
    const after = fresh.getRecorderState();
    expect(after.status).toBe('recording');
    // 20 s avant la pause, 8 s après ; la pause et la chute ne comptent pas.
    expect(displayedDurationMs(after.stats, null, T0)).toBe(28_000);
    expect(headerCount()).toBe(1);
    expect(lineCount('break')).toBe(1);

    let uncut: RecordingStats = EMPTY_RECORDING_STATS;
    run((s) => { uncut = addFixToStats(uncut, fixAt(s)); }, 0, 20, hz);
    run((s) => { uncut = s === 42 ? addFixAfterManualPause(uncut, fixAt(s)) : addFixToStats(uncut, fixAt(s)); }, 42, 50, hz);
    expect(after.stats).toEqual(uncut);
  });

  it('pause levée, chute avant le point suivant : pas en pause, et la pause ne compte toujours pas', async () => {
    const source = await recordUntil(20);
    await recorder.pauseRecording();
    vi.setSystemTime(T0 + 60_000);
    await recorder.resumeRecording();
    await settle();
    expect(source.starts).toBe(1);

    services.gps = true;
    vi.setSystemTime(T0 + 62_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().status).toBe('recording');
    run((s) => gpsService.onFix!(fixAt(s)), 63, 70, hz);
    expect(displayedDurationMs(fresh.getRecorderState().stats, null, T0)).toBe(27_000);
    await settle();
    expect(lineCount('break')).toBe(1);
  });

  it('deux chutes de suite : toujours un seul en-tête, une frontière par reprise, les mêmes chiffres', async () => {
    await recordUntil(20);
    services.gps = true;
    let page = await reload();
    await page.recoverInterruptedRecording();
    run((s) => gpsService.onFix!(fixAt(s)), 20 + 1 / hz, 30, hz);
    await settle();
    page = await reload();
    await page.recoverInterruptedRecording();
    run((s) => gpsService.onFix!(fixAt(s)), 30 + 1 / hz, 40, hz);
    await settle();
    expect(headerCount()).toBe(1);
    expect(journal.writes).toBe(1);
    expect(lineCount('break')).toBe(2);
    expect(page.getLiveSegmentCount()).toBe(3);
    expect(page.getRecorderState().stats.pointCount).toBe(40 * hz + 1);
    expect(displayedDurationMs(page.getRecorderState().stats, null, T0)).toBe(40_000);
  });

  /** Départ dont le GPS se cale : positions larges (30 m) jusqu'à `toS`, rien de gardé. */
  const settlingUntil = async (toS: number) => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run((s) => source.emit(s, 3, 30), 0, toS, hz);
    await settle();
    expect(recorder.getRecorderState().settlingAccuracyM).toBe(30);
    expect(recorder.getLiveFixes()).toHaveLength(0);
    return source;
  };

  it('attente de la première position (lot 384) : comptée du départ si rien n’est venu, tue si la session avait des positions', async () => {
    await recorder.startRecording(activity, fakeSource());
    await settle();
    services.gps = true;
    vi.setSystemTime(T0 + 90_000);
    let fresh = await reload();
    await fresh.recoverInterruptedRecording();
    // Le service n'a pas cessé de chercher pendant que la page était absente.
    expect(fresh.getRecorderState()).toMatchObject({ status: 'recording', awaitingFix: true, awaitingSinceMs: T0, firstFixWaitMs: null });
    vi.setSystemTime(T0 + 100_000);
    run((s) => gpsService.onFix!(fixAt(s)), 100, 110, hz);
    expect(fresh.getRecorderState()).toMatchObject({ awaitingFix: false, awaitingSinceMs: null, firstFixWaitMs: 100_000 });
    await settle();

    vi.setSystemTime(T0 + 120_000);
    fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState()).toMatchObject({ awaitingFix: true, awaitingSinceMs: T0 + 120_000, firstFixWaitMs: null });
    run((s) => gpsService.onFix!(fixAt(s)), 121, 125, hz);
    // Seulement la position suivante, pas la première de la session : aucune durée n'est donnée pour elle.
    expect(fresh.getRecorderState()).toMatchObject({ awaitingFix: false, awaitingSinceMs: null, firstFixWaitMs: null });
  });

  it('chute pendant le calage du GPS : reprise sans position, le calage repart à la première position reçue ensuite', async () => {
    await settlingUntil(3);
    // Le journal n'a que son en-tête : rien n'est gardé pendant le calage.
    expect(parseJournal(journal.text!).fixes).toHaveLength(0);
    services.gps = true;
    vi.setSystemTime(T0 + 4_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().status).toBe('recording');
    expect(fresh.getRecorderState().settlingAccuracyM).toBeNull();

    run((s) => gpsService.onFix!(fixAt(s, 3, 30)), 4, 20, hz);
    await settle();
    const state = fresh.getRecorderState();
    expect(state.settlingAccuracyM).toBeNull();
    // Dix secondes après la première position reçue par la page rouverte.
    expect(fresh.getLiveFixes()[0].timeMs).toBe(T0 + 14_000);
    expect(state.stats.firstMs).toBe(T0 + 14_000);
    expect(parseJournal(journal.text!).fixes[0].timeMs).toBe(T0 + 14_000);
    expect(displayedDurationMs(state.stats, null, T0)).toBe(6_000);
  });

  it('« Note » pendant le calage, puis chute : le repère à l’heure seule est gardé par la reprise', async () => {
    await settlingUntil(3);
    vi.setSystemTime(T0 + 3_500);
    const mark = recorder.addRecordingMark()!.mark;
    expect(mark).toEqual({ timeMs: T0 + 3_500, lat: null, lon: null, label: null });
    await settle();
    services.gps = true;
    vi.setSystemTime(T0 + 4_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().marks).toEqual([mark]);
  });

  it('chute après le calage : la session reprise ne se recale pas, mêmes chiffres que le journal', async () => {
    const source = await settlingUntil(2);
    // Calé à la première position à 4 m : la trace part de là.
    run((s) => source.emit(s), 2 + 1 / hz, 20, hz);
    await settle();
    expect(recorder.getLiveFixes()[0].timeMs).toBe(T0 + round((2 + 1 / hz) * 1000));
    const before = recorder.getRecorderState().stats;

    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().stats).toEqual(before);
    // Une position large après la reprise est gardée : le calage ne joue plus.
    vi.setSystemTime(T0 + 21_000);
    gpsService.onFix!(fixAt(21, 3, 50));
    expect(fresh.getRecorderState().settlingAccuracyM).toBeNull();
    expect(fresh.getLiveFixes().at(-1)?.timeMs).toBe(T0 + 21_000);
  });
});

describe('stockage plein (lot 338)', () => {
  const REASSURING = "Rien n'est perdu";
  const WARNING = "Une partie de la trace n'est pas encore écrite sur l'appareil : ne fermez pas l'application";

  /** Sortie de `toS` secondes dont le journal ne s'écrit plus après `fullS`, arrêtée ; `torn` : l'échec laisse un bout de ligne. */
  const stoppedFull = async (hz: number, torn: boolean, fullS = 60, toS = 3600) => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, fullS, hz);
    await settle();
    journal.appendFails = torn ? 'torn' : 'whole';
    library.fails = true;
    for (let s = fullS; s < toS; s += 600) {
      run(source.emit, s + 1 / hz, Math.min(s + 600, toS), hz);
      await settle();
    }
    await recorder.stopRecording();
    return parseJournal(journal.text!).fixes.length;
  };

  it.each([[1, false], [5, true]] as const)('à %i Hz (ligne coupée : %s) : l\'arrêt ne rassure pas ; journal d\'abord au « Réessayer », puis toute la sortie à la réouverture', async (hz, torn) => {
    const total = 3600 * hz + 1;
    expect(await stoppedFull(hz, torn)).toBe(60 * hz + 1);
    let state = recorder.getRecorderState();
    expect(state.pending?.pointCount).toBe(total);
    expect(state.rangeFailed).toBe(true);
    expect(state.pending?.unwrittenJournal).not.toBe('');
    expect(alertOf(state)).toContain(WARNING);
    expect(alertOf(state)).not.toContain(REASSURING);

    // Encore plein : rien ne change, ni dans la session ni dans ce qui est dit.
    expect(await recorder.savePendingSession()).toBeNull();
    expect(alertOf(recorder.getRecorderState())).toContain(WARNING);

    // Place rendue, mais le rangement seul échoue : le journal est entier, l'application peut être fermée.
    journal.appendFails = null;
    expect(await recorder.savePendingSession()).toBeNull();
    state = recorder.getRecorderState();
    expect(state.pending?.unwrittenJournal).toBe('');
    expect(alertOf(state)).toBe("Rangement de la session impossible : écriture refusée. Rien n'est perdu, son journal reste sur l'appareil.");
    const written = parseJournal(journal.text!);
    expect(written.fixes).toHaveLength(total);
    expect(written.stoppedAtMs).toBe(T0 + 3_600_000);
    expect(written.breaks).toEqual([]);

    library.fails = false;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().saved).toMatchObject({ pointCount: total, rangedBy: 'recovery' });
  });

  it('« Réessayer » réussi sans fermer : toute la sortie rangée, journal entier au rangement, plus aucune alerte', async () => {
    await stoppedFull(1, false);
    journal.appendFails = null;
    library.fails = false;
    expect((await recorder.savePendingSession())?.pointCount).toBe(3601);
    expect(parseJournal(library.journals[library.journals.length - 1]!).fixes).toHaveLength(3601);
    expect(recorder.getRecorderState().pending).toBeNull();
    expect(alertOf(recorder.getRecorderState())).toBeNull();
    expect(journal.text).toBeNull();
  });

  it('journal impossible mais session rangée du premier coup : l\'alerte du journal ne reste pas sur la carte de fin', async () => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, 60, 1);
    await settle();
    journal.appendFails = 'whole';
    run(source.emit, 61, 120, 1);
    await settle();
    expect(alertOf(recorder.getRecorderState())).toContain('Écriture du journal impossible');
    await recorder.stopRecording();
    expect(recorder.getRecorderState().saved?.pointCount).toBe(121);
    expect(alertOf(recorder.getRecorderState())).toBeNull();
  });

  it('écriture en échec un moment puis réussie : l\'alerte s\'efface seule, les autres restent, rien ne manque au journal', async () => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, 20, 1);
    await settle();
    journal.appendFails = 'whole';
    run(source.emit, 21, 31, 1);
    await settle();
    expect(alertOf(recorder.getRecorderState())).toBe('Écriture du journal impossible : ENOSPC');
    journal.appendFails = null;
    run(source.emit, 32, 120, 1);
    await settle();
    expect(alertOf(recorder.getRecorderState())).toBeNull();
    expect(parseJournal(journal.text!).fixes.length).toBeGreaterThan(110);
  });

  it('« Supprimer la session » : ses lignes pas écrites partent avec elle, la suivante n\'en a rien', async () => {
    await stoppedFull(1, false, 60, 120);
    journal.appendFails = null;
    expect(await recorder.discardFailedSession()).toBe(true);
    library.fails = false;
    const next = fakeSource();
    await recorder.startRecording(activity, next);
    run(next.emit, 200, 220, 1);
    await settle();
    await recorder.stopRecording();
    expect(parseJournal(library.journals[library.journals.length - 1]!).fixes).toHaveLength(21);
    expect(recorder.getRecorderState().saved?.pointCount).toBe(21);
  });
});

describe('reprise silencieuse, cas limites', () => {
  const source = fakeSource;

  it('appelée deux fois, ou par un départ qui arrive pendant celle du lancement : une seule reprise', async () => {
    await recorder.startRecording(activity, source());
    services.gps = true;
    const fresh = await reload();
    const start = fresh.startRecording(activity, fakeSource());
    await Promise.all([fresh.recoverInterruptedRecording(), fresh.recoverInterruptedRecording(), start]);
    expect(gpsService.adoptions).toBe(1);
    expect(journal.writes).toBe(1);
    expect(fresh.getRecorderState().status).toBe('recording');
  });

  it('dernière ligne tronquée par la coupure : la suite du journal reste lisible', async () => {
    const live = source();
    await recorder.startRecording(activity, live);
    run(live.emit, 0, 10, 1);
    await settle();
    journal.text += `[${T0 + 11_000},43.1`;
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().stats.pointCount).toBe(11);
    run((s) => gpsService.onFix!(fixAt(s)), 12, 20, 1);
    await settle();
    expect(parseJournal(journal.text!).fixes).toHaveLength(20);
  });

  it('le raccord échoue : retour à l\'attente, journal intact, « Continuer » proposé puisqu\'il est frais', async () => {
    const live = source();
    await recorder.startRecording(activity, live);
    run(live.emit, 0, 10, 1);
    await settle();
    const text = journal.text;
    services.gps = true;
    gpsService.adoptFails = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const state = fresh.getRecorderState();
    expect(state.status).toBe('idle');
    expect(state.pending?.pointCount).toBe(11);
    expect(state.pending?.canContinue).toBe(true);
    expect(state.landOnRecording).toBe(true);
    expect(gpsService.orphanStops).toBe(1);
    expect(journal.text).toBe(text);
    expect(journal.writes).toBe(1);
  });

  it('ligne « stop » et service vivant : service arrêté, ni reprise ni offre, rangée d’office (lot 212)', async () => {
    const live = source();
    await recorder.startRecording(activity, live);
    run(live.emit, 0, 10, 1);
    // Rangement refusé à l'arrêt : le journal reste, ligne d'arrêt comprise.
    library.fails = true;
    await recorder.stopRecording();
    expect(recorder.getRecorderState().rangeFailed).toBe(true);
    expect(lineCount('stop')).toBe(1);
    library.fails = false;
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(gpsService.adoptions).toBe(0);
    expect(gpsService.orphanStops).toBe(1);
    const state = fresh.getRecorderState();
    expect(state.pending).toBeNull();
    expect(state.saved).toMatchObject({ recovered: true, rangedBy: 'recovery', pointCount: 11, libraryFile: 'rangee.gpx' });
    // Arrêtée par « Arrêter » : l'utilisateur l'a vue finir, rien à dire (lot 232).
    expect(state.saved?.interruptedAtMs).toBeNull();
    expect(state.interruptions).toEqual([]);
    // Ni Enregistrer imposé, ni analyse ouverte : la carte attend qu'on y passe.
    expect(state.landOnRecording).toBe(false);
    expect(journal.text).toBeNull();
  });

  it('rangée d’office mais écriture refusée : la session attend, journal gardé, « Réessayer » la range', async () => {
    const live = source();
    await recorder.startRecording(activity, live);
    run(live.emit, 0, 10, 1);
    await settle();
    // Tuée, rouverte bien plus tard, sans service : trop tard pour continuer.
    vi.setSystemTime(T0 + 3_600_000);
    library.fails = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    let state = fresh.getRecorderState();
    expect(state.saved).toBeNull();
    expect(state.pending?.canContinue).toBe(false);
    expect(state.rangeFailed).toBe(true);
    expect(state.analyzing).toBe(false);
    expect(journal.text).not.toBeNull();
    library.fails = false;
    expect((await fresh.savePendingSession())?.recovered).toBe(true);
    state = fresh.getRecorderState();
    expect(state.pending).toBeNull();
    expect(state.saved?.rangedBy).toBe('finish');
    expect(journal.text).toBeNull();
  });

  it('sans journal et service vivant : service arrêté, rien d\'autre', async () => {
    services.gps = true;
    await recorder.recoverInterruptedRecording();
    expect(gpsService.orphanStops).toBe(1);
    expect(gpsService.adoptions).toBe(0);
    expect(recorder.getRecorderState().status).toBe('idle');
    expect(recorder.getRecorderState().pending).toBeNull();
  });

  it('sans journal ni service : rien', async () => {
    await recorder.recoverInterruptedRecording();
    expect(gpsService.orphanStops).toBe(0);
  });

  it('journal illisible et service vivant : service arrêté, journal mis de côté', async () => {
    journal.text = 'x';
    journal.readFails = true;
    services.gps = true;
    expect(await recorder.recoverInterruptedRecording()).toBe('setAside');
    expect(gpsService.orphanStops).toBe(1);
    expect(gpsService.adoptions).toBe(0);
  });

  it('capture ouverte : suivie, jamais redémarrée ; rendue à l\'arrêt', async () => {
    const live = source();
    await recorder.startRecording(activity, live, { motion: { placement: 'poitrine', foil: false, jumps: true, cadence: false } });
    run(live.emit, 0, 10, 1);
    await settle();
    expect(sensors.starts).toBe(1);
    const startedAtMs = parseJournal(journal.text!).header!.startedAtMs;
    sensors.running = { path: `capteurs/${startedAtMs}.imu`, listening: true, setup: { placement: 'poitrine', foil: false, jumps: true, cadence: false } };
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const state = fresh.getRecorderState();
    expect(state.measuringMotion).toBe(true);
    expect(state.motionSetup?.jumps).toBe(true);
    expect(sensors.starts).toBe(1);
    expect(sensors.stops).toBe(0);
    await fresh.stopRecording();
    expect(sensors.stops).toBe(1);
    // Lue au rangement, avec la session.
    expect(sensors.reads).toContain(`capteurs/${startedAtMs}.imu`);
    expect(sensors.continued).toEqual([]);
  });

  it('capture fermée avec l\'activité : relancée en complétant son fichier, avec ses quatre réglages, rendue à l\'arrêt', async () => {
    const live = source();
    await recorder.startRecording(activity, live, { motion: SETUP });
    run(live.emit, 0, 10, 1);
    await settle();
    const startedAtMs = parseJournal(journal.text!).header!.startedAtMs;
    // Rien ne tourne plus côté téléphone : le greffon a été refait avec l'activité.
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const state = fresh.getRecorderState();
    expect(state.status).toBe('recording');
    expect(sensors.continued).toEqual([{ startedAtMs, setup: SETUP }]);
    expect(sensors.starts).toBe(1);
    expect(state.measuringMotion).toBe(true);
    expect(state.motionSetup).toEqual(SETUP);
    expect(alertOf(state)).toBeNull();
    await fresh.stopRecording();
    expect(sensors.reads).toContain(`capteurs/${startedAtMs}.imu`);
  });

  it('capture fermée et session en pause manuelle : relancée puis mise en pause', async () => {
    const live = source();
    await recorder.startRecording(activity, live, { motion: SETUP });
    run(live.emit, 0, 10, 1);
    await recorder.pauseRecording();
    const pausesBefore = sensors.pauses;
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().status).toBe('paused');
    expect(sensors.continued).toHaveLength(1);
    expect(sensors.pauses).toBe(pausesBefore + 1);
    expect(fresh.getRecorderState().measuringMotion).toBe(true);
  });

  it.each([
    [true, false],
    [false, true],
  ])('capture relancée puis arrêtée sans mesure depuis, fichier qui en gardait d\'avant : %s ; averti : %s', async (earlierMeasures, warned) => {
    const live = source();
    await recorder.startRecording(activity, live, { motion: SETUP });
    run(live.emit, 0, 10, 1);
    await recorder.pauseRecording();
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().status).toBe('paused');
    // Relancée puis mise en pause aussitôt : rien de mesuré depuis la relance.
    sensors.stopped = { samples: 0, earlierMeasures };
    await fresh.stopRecording();
    const state = fresh.getRecorderState();
    expect(sensors.reads.length).toBeGreaterThan(0);
    expect((state.saved?.warning ?? '').includes('aucune mesure reçue')).toBe(warned);
    expect((alertOf(state) ?? '').includes('aucune mesure reçue')).toBe(warned);
  });

  it('capture qui ne repart pas : c\'est dit, la reprise continue, le fichier d\'avant reste avec la session', async () => {
    const live = source();
    await recorder.startRecording(activity, live, { motion: SETUP });
    run(live.emit, 0, 10, 1);
    await settle();
    const startedAtMs = parseJournal(journal.text!).header!.startedAtMs;
    sensors.found = { path: `capteurs/${startedAtMs}.imu`, bytes: 10, durationS: 0, samples: 0, longestGapS: 0, error: null };
    sensors.continueFails = true;
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const state = fresh.getRecorderState();
    expect(state.status).toBe('recording');
    expect(state.measuringMotion).toBe(false);
    expect(alertOf(state)).toContain('la mesure ne reprend pas');
    await fresh.stopRecording();
    expect(sensors.reads).toContain(`capteurs/${startedAtMs}.imu`);
  });

  it('journal d\'avant, sans les réglages de la capture : rien n\'est relancé', async () => {
    const live = source();
    await recorder.startRecording(activity, live, { motion: SETUP });
    run(live.emit, 0, 10, 1);
    await settle();
    toOldJournal();
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().status).toBe('recording');
    expect(sensors.continued).toEqual([]);
    expect(fresh.getRecorderState().measuringMotion).toBe(false);
  });

  it('capture et pause manuelle : un ordre perdu avec la page est rattrapé', async () => {
    const live = source();
    await recorder.startRecording(activity, live, { motion: { placement: 'poitrine', foil: false, jumps: true, cadence: false } });
    run(live.emit, 0, 10, 1);
    await recorder.pauseRecording();
    const startedAtMs = parseJournal(journal.text!).header!.startedAtMs;
    const pausesBefore = sensors.pauses;
    sensors.running = { path: `capteurs/${startedAtMs}.imu`, listening: true, setup: { placement: 'poitrine', foil: false, jumps: true, cadence: false } };
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().status).toBe('paused');
    expect(sensors.pauses).toBe(pausesBefore + 1);
  });

  it('ceinture tenue par le téléphone : reprise sans nouvelle connexion, FC jointe de nouveau', async () => {
    const live = source();
    await recorder.startRecording(activity, live, { heartRate: { address: 'a', name: 'b' } });
    run(live.emit, 0, 10, 1);
    await settle();
    const holds = belt.holds;
    belt.adoptable = true;
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(belt.adoptions).toBe(1);
    expect(belt.holds).toBe(holds);
    expect(fresh.getRecorderState().heartRate).not.toBeNull();
  });

  it('muscu : le service de la ceinture vaut preuve, ses mesures reprennent, aucun GPS', async () => {
    belt.saved = { address: 'a', name: 'b' };
    await recorder.startRecording(muscu, null, { heartRate: belt.saved });
    for (let s = 0; s <= 10; s++) {
      vi.setSystemTime(T0 + s * 1000);
      belt.emit(T0 + s * 1000, 100 + s);
    }
    await settle();
    expect(belt.keepAlive).toBe(1);
    belt.listeners.clear();
    belt.adoptable = true;
    services.belt = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const state = fresh.getRecorderState();
    expect(state.status).toBe('recording');
    expect(state.stats.pointCount).toBe(11);
    expect(gpsService.adoptions).toBe(0);
    expect(belt.keepAlive).toBe(1);
    for (let s = 11; s <= 15; s++) {
      vi.setSystemTime(T0 + s * 1000);
      belt.emit(T0 + s * 1000, 120);
    }
    await settle();
    expect(fresh.getRecorderState().stats.pointCount).toBe(16);
    expect(headerCount()).toBe(1);
    expect(lineCount('break')).toBe(1);
  });

  it('le repère et l\'activité changée en route suivent la session', async () => {
    const live = source();
    await recorder.startRecording(activity, live);
    run(live.emit, 0, 5, 1);
    expect(recorder.addRecordingMark()).not.toBeNull();
    recorder.changeRecordingActivity(baseActivity('cycling'));
    await settle();
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const state = fresh.getRecorderState();
    expect(state.activity?.base).toBe('cycling');
    expect(state.marks).toHaveLength(1);
  });

  it('veille du GPS : le minuteur repart de la reprise', async () => {
    const live = source();
    await recorder.startRecording(activity, live);
    run(live.emit, 0, 10, 1);
    await settle();
    gpsTimer.arms = [];
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(gpsTimer.arms).toEqual([60_000]);
  });
});

describe('reprise silencieuse : refus du service', () => {
  it('dit à l\'écran comme pour une source démarrée, effacé à la position suivante', async () => {
    const live = fakeSource();
    await recorder.startRecording(activity, live);
    run(live.emit, 0, 10, 1);
    await settle();
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    gpsService.onError!('Localisation coupée');
    expect(alertOf(fresh.getRecorderState())).toBe('Localisation coupée');
    expect(fresh.getRecorderState().status).toBe('recording');
    gpsService.onFix!(fixAt(11));
    expect(alertOf(fresh.getRecorderState())).toBeNull();
  });
});

describe('commandes pendant le `starting` d\'une reprise silencieuse', () => {
  /** Une chute en plein enregistrement ; la reprise s'arrête en `starting`, jusqu'à `open`. */
  const resumingHeld = async () => {
    const live = fakeSource();
    await recorder.startRecording(activity, live);
    run(live.emit, 0, 10, 1);
    await settle();
    services.gps = true;
    let open!: () => void;
    sensors.gate = new Promise((resolve) => {
      open = resolve;
    });
    const fresh = await reload();
    const recovered = fresh.recoverInterruptedRecording();
    for (let i = 0; i < 20 && fresh.getRecorderState().status !== 'starting'; i++) await settle();
    expect(fresh.getRecorderState().status).toBe('starting');
    expect(gpsService.adoptions).toBe(0);
    return { fresh, recovered, open };
  };

  it('« Arrêter » attend la fin de la reprise, puis arrête : session gardée, service arrêté une fois, rien de doublé', async () => {
    const { fresh, recovered, open } = await resumingHeld();
    const stop = fresh.stopRecording();
    await settle();
    expect(fresh.getRecorderState().status).toBe('starting');
    expect(lineCount('stop')).toBe(0);
    open();
    await Promise.all([recovered, stop]);
    const state = fresh.getRecorderState();
    expect(state.status).toBe('idle');
    expect(state.saved?.pointCount).toBe(11);
    expect(state.saved?.recovered).toBe(false);
    expect(gpsService.adoptions).toBe(1);
    expect(gpsService.stops).toBe(1);
    expect(gpsService.orphanStops).toBe(0);
    // Le journal tel qu'au rangement.
    const kept = library.journals[0];
    expect(headerCount(kept)).toBe(1);
    expect(journal.writes).toBe(1);
    expect(lineCount('stop', kept)).toBe(1);
    expect(lineCount('break', kept)).toBe(0);
  });

  it('une pause, une reprise ou la bascule sont refusées sans dégât : la session reprend, en enregistrement', async () => {
    const { fresh, recovered, open } = await resumingHeld();
    await Promise.all([fresh.pauseRecording(), fresh.resumeRecording(), fresh.togglePauseRecording()]);
    expect(lineCount('pause')).toBe(0);
    expect(lineCount('resume')).toBe(0);
    open();
    await recovered;
    const state = fresh.getRecorderState();
    expect(state.status).toBe('recording');
    expect(state.pausedReason).toBeNull();
    gpsService.onFix!(fixAt(11));
    await settle();
    expect(fresh.getRecorderState().stats.pointCount).toBe(12);
    expect(headerCount()).toBe(1);
    expect(lineCount('break')).toBe(1);
    expect(displayedDurationMs(fresh.getRecorderState().stats, null, T0)).toBe(11_000);
  });

  it('un départ pendant la reprise est ignoré : ni en-tête, ni source neuve', async () => {
    const { fresh, recovered, open } = await resumingHeld();
    const other = fakeSource();
    await fresh.startRecording(activity, other);
    open();
    await recovered;
    expect(other.starts).toBe(0);
    expect(journal.writes).toBe(1);
    expect(fresh.getRecorderState().status).toBe('recording');
  });

  it('un « Arrêter » pendant une reprise qui échoue : session en attente, service arrêté, journal intact', async () => {
    const { fresh, recovered, open } = await resumingHeld();
    const text = journal.text;
    gpsService.adoptFails = true;
    const stop = fresh.stopRecording();
    open();
    await Promise.all([recovered, stop]);
    const state = fresh.getRecorderState();
    expect(state.status).toBe('idle');
    expect(state.pending?.pointCount).toBe(11);
    expect(gpsService.orphanStops).toBe(1);
    expect(journal.text).toBe(text);
  });

  it('commandes de nouveau libres après la reprise', async () => {
    const { fresh, recovered, open } = await resumingHeld();
    open();
    await recovered;
    await fresh.pauseRecording();
    expect(fresh.getRecorderState().status).toBe('paused');
    expect(lineCount('pause')).toBe(1);
  });
});

describe('« Continuer l\'enregistrement », application tuée puis rouverte', () => {
  /** Enregistre jusqu'à 20 s, puis l'application est tuée : plus aucun service. */
  const killedAt20 = async (hz: number) => {
    const live = fakeSource();
    await recorder.startRecording(activity, live);
    run(live.emit, 0, 20, hz);
    await settle();
  };

  it('proposé à moins de 10 min de la dernière ligne, plus au-delà', async () => {
    await killedAt20(1);
    vi.setSystemTime(T0 + 20_000 + 599_000);
    let fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().pending?.canContinue).toBe(true);
    expect(fresh.getRecorderState().pending?.recovered).toBe(true);
    expect(fresh.getRecorderState().landOnRecording).toBe(true);

    // Au-delà : rangée d'office, sans mener à Enregistrer (lot 212).
    vi.setSystemTime(T0 + 20_000 + 601_000);
    fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().pending).toBeNull();
    expect(fresh.getRecorderState().saved).toMatchObject({ recovered: true, rangedBy: 'recovery' });
    expect(fresh.getRecorderState().landOnRecording).toBe(false);
    // Coupée par le téléphone (lot 232) : la carte de fin et l'analyse disent l'heure de la dernière position.
    expect(fresh.getRecorderState().saved?.interruptedAtMs).toBe(T0 + 20_000);
    expect(fresh.getRecorderState().interruptions).toEqual([{ file: 'rangee.gpx', atMs: T0 + 20_000, reason: null }]);
  });

  it('proposé : pas rangée tant qu’on peut continuer (elle passerait pour un doublon d’elle-même), journal gardé', async () => {
    await killedAt20(1);
    vi.setSystemTime(T0 + 60_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(library.journals).toEqual([]);
    expect(fresh.getRecorderState().saved).toBeNull();
    expect(fresh.getRecorderState().analyzing).toBe(false);
    expect(journal.text).not.toBeNull();
  });

  it('« Finir » au lieu de « Continuer » : rangée, journal effacé ; « Continuer » ne fait plus rien', async () => {
    await killedAt20(1);
    vi.setSystemTime(T0 + 60_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const saved = await fresh.savePendingSession();
    expect(saved).toMatchObject({ recovered: true, rangedBy: 'finish', pointCount: 21, libraryFile: 'rangee.gpx' });
    expect(fresh.getRecorderState().pending).toBeNull();
    expect(journal.text).toBeNull();
    const next = fakeSource();
    await fresh.continuePendingSession(next);
    expect(next.starts).toBe(0);
    expect(fresh.getRecorderState().status).toBe('idle');
  });

  it('« Continuer » pendant le rangement de « Finir » : refusé, rien de relu ni de relancé', async () => {
    await killedAt20(1);
    vi.setSystemTime(T0 + 60_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    let open!: () => void;
    library.gate = new Promise((resolve) => {
      open = resolve;
    });
    const finishing = fresh.savePendingSession();
    expect(fresh.getRecorderState().analyzing).toBe(true);
    const next = fakeSource();
    await fresh.continuePendingSession(next);
    expect(next.starts).toBe(0);
    expect(fresh.getRecorderState().status).toBe('idle');
    open();
    expect((await finishing)?.libraryFile).toBe('rangee.gpx');
    expect(journal.text).toBeNull();
  });

  it.each([[1], [5]])('même journal, segment neuf, source relancée par le geste, durée sans saut, à %i Hz', async (hz) => {
    await killedAt20(hz);
    vi.setSystemTime(T0 + 200_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    fresh.acknowledgeRecordingLanding();
    const next = fakeSource();
    await fresh.continuePendingSession(next);
    const state = fresh.getRecorderState();
    expect(state.status).toBe('recording');
    expect(state.pending).toBeNull();
    expect(state.landOnRecording).toBe(false);
    expect(next.starts).toBe(1);
    expect(gpsService.adoptions).toBe(0);
    run(next.emit, 201, 210, hz);
    await settle();
    expect(headerCount()).toBe(1);
    expect(journal.writes).toBe(1);
    expect(lineCount('break')).toBe(1);
    // 20 s, puis 9 s : les 3 min hors de l'application ne comptent pas.
    expect(displayedDurationMs(fresh.getRecorderState().stats, null, T0)).toBe(29_000);
    // « Arrêter » ensuite : rangée comme une autre, en une seule session.
    await fresh.stopRecording();
    const saved = fresh.getRecorderState().saved;
    expect(saved?.pointCount).toBe(20 * hz + 1 + 9 * hz + 1);
    expect((saved?.content.match(/<trkseg>/g) ?? []).length).toBe(2);
    expect(saved?.rangedBy).toBe('finish');
    expect(library.journals).toHaveLength(1);
    expect(journal.text).toBeNull();
  });

  it('une chute après « Continuer » : la durée reste juste', async () => {
    await killedAt20(1);
    vi.setSystemTime(T0 + 200_000);
    let fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const next = fakeSource();
    await fresh.continuePendingSession(next);
    run(next.emit, 201, 210, 1);
    await settle();
    services.gps = true;
    fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(displayedDurationMs(fresh.getRecorderState().stats, null, T0)).toBe(29_000);
  });

  it('muscu, ceinture muette après la reprise puis après « Continuer » : ni la pause ni le temps hors de l\'application ne comptent (lot 338)', async () => {
    belt.saved = { address: 'a', name: 'b' };
    await recorder.startRecording(muscu, null, { heartRate: belt.saved });
    for (let s = 0; s <= 60; s++) {
      vi.setSystemTime(T0 + s * 1000);
      belt.emit(T0 + s * 1000, 100);
    }
    await recorder.pauseRecording();
    vi.setSystemTime(T0 + 360_000);
    await recorder.resumeRecording();
    await settle();
    // Tuée après la reprise, la ceinture n'ayant plus rien mesuré : le point de la reprise est au journal.
    expect(parseJournal(journal.text!).heartFixes.map((f) => [(f.timeMs - T0) / 1000, f.heartRateBpm]).slice(-2)).toEqual([[60, 100], [360, undefined]]);
    vi.setSystemTime(T0 + 500_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().pending?.canContinue).toBe(true);
    expect(fresh.isManualResumePending()).toBe(false);
    await fresh.continuePendingSession(null);
    const continued = fresh.getRecorderState();
    expect(continued.status).toBe('recording');
    expect(displayedDurationMs(continued.stats, null, Date.now())).toBe(60_000);
    expect(fresh.isManualResumePending()).toBe(false);
    vi.setSystemTime(T0 + 530_000);
    await fresh.stopRecording();
    // 60 s avant la pause, 30 s après « Continuer » : ni les 5 min de pause, ni les 140 s hors de l'application.
    const parsed = parseJournal(library.journals[0]!);
    const segments = splitIntoSegments(parsed.heartFixes, parsed.heartBreaks);
    expect(segments.map((seg) => (seg[seg.length - 1].timeMs - seg[0].timeMs) / 1000)).toEqual([60, 0, 30]);
    expect(fresh.getRecorderState().saved?.pointCount).toBe(61);
  });

  it('la source ne démarre pas : session toujours en attente, journal gardé', async () => {
    await killedAt20(1);
    vi.setSystemTime(T0 + 60_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const failing: LocationSource = {
      label: 'Refus',
      start: async () => {
        throw new Error('localisation refusée');
      },
    };
    await fresh.continuePendingSession(failing);
    const state = fresh.getRecorderState();
    expect(state.status).toBe('idle');
    expect(state.pending?.canContinue).toBe(true);
    expect(alertOf(state)).toContain('localisation refusée');
    expect(parseJournal(journal.text!).fixes).toHaveLength(21);
    expect(headerCount()).toBe(1);
  });

  describe('capture des capteurs', () => {
    const setup: Setup = { placement: 'taille', foil: true, jumps: false, cadence: true };

    /** Enregistre jusqu'à 20 s, capture prise au départ, puis l'application est tuée : son fichier reste sur le téléphone. */
    const killedWithCapture = async (motion: Setup | null = setup) => {
      const live = fakeSource();
      await recorder.startRecording(activity, live, { motion });
      run(live.emit, 0, 20, 1);
      await settle();
      const startedAtMs = parseJournal(journal.text!).header!.startedAtMs;
      const path = `capteurs/${startedAtMs}.imu`;
      if (motion) sensors.found = { path, bytes: 10, durationS: 0, samples: 0, longestGapS: 0, error: null };
      return { startedAtMs, path };
    };

    /** Rouverte à 60 s, « Continuer l'enregistrement ». */
    const continueAt60 = async () => {
      vi.setSystemTime(T0 + 60_000);
      const fresh = await reload();
      await fresh.recoverInterruptedRecording();
      const next = fakeSource();
      await fresh.continuePendingSession(next);
      return { fresh, next };
    };

    it('relancée en complétant son fichier : elle mesure de nouveau, et le même fichier est rendu à l\'arrêt', async () => {
      const { startedAtMs, path } = await killedWithCapture();
      const { fresh, next } = await continueAt60();
      const state = fresh.getRecorderState();
      expect(state.status).toBe('recording');
      expect(sensors.continued).toEqual([{ startedAtMs, setup }]);
      expect(sensors.starts).toBe(1);
      expect(state.measuringMotion).toBe(true);
      expect(state.motionSetup).toEqual(setup);
      expect(alertOf(state) ?? '').not.toContain('Capteurs');
      run(next.emit, 61, 65, 1);
      const stops = sensors.stops;
      await fresh.stopRecording();
      expect(sensors.stops).toBe(stops + 1);
      expect(sensors.starts).toBe(1);
      expect(sensors.reads).toContain(path);
      expect(alertOf(fresh.getRecorderState()) ?? '').not.toContain('Capteurs');
    });

    it('journal d\'avant, sans ses réglages : elle ne reprend pas, c\'est dit, et le fichier d\'avant reste avec la session', async () => {
      const { path } = await killedWithCapture();
      toOldJournal();
      const { fresh, next } = await continueAt60();
      expect(sensors.continued).toEqual([]);
      expect(fresh.getRecorderState().status).toBe('recording');
      expect(fresh.getRecorderState().measuringMotion).toBe(false);
      expect(alertOf(fresh.getRecorderState())).toContain('Capteurs : la mesure ne reprend pas');
      run(next.emit, 61, 65, 1);
      await fresh.stopRecording();
      expect(sensors.starts).toBe(1);
      // Le fichier d'avant la coupure est lu au rangement, avec la session.
      expect(sensors.reads).toContain(path);
    });

    it('relance refusée : c\'est dit, l\'enregistrement continue, le fichier d\'avant reste avec la session', async () => {
      const { path } = await killedWithCapture();
      sensors.continueFails = true;
      const { fresh, next } = await continueAt60();
      const state = fresh.getRecorderState();
      expect(state.status).toBe('recording');
      expect(state.measuringMotion).toBe(false);
      expect(alertOf(state)).toContain('Capteurs : la mesure ne reprend pas');
      run(next.emit, 61, 65, 1);
      await fresh.stopRecording();
      expect(sensors.reads).toContain(path);
    });

    it('relance refusée sans fichier d\'avant : dit comme au départ, sans parler de mesures gardées', async () => {
      await killedWithCapture();
      sensors.found = null;
      sensors.continueFails = true;
      const { fresh } = await continueAt60();
      expect(fresh.getRecorderState().status).toBe('recording');
      expect(alertOf(fresh.getRecorderState())).toContain('Mesure des capteurs impossible');
      expect(alertOf(fresh.getRecorderState())).not.toContain('gardé');
    });

    it('départ sans capture : rien n\'est relancé ni dit', async () => {
      await killedWithCapture(null);
      const { fresh } = await continueAt60();
      expect(sensors.continued).toEqual([]);
      expect(fresh.getRecorderState().measuringMotion).toBe(false);
      expect(alertOf(fresh.getRecorderState()) ?? '').not.toContain('Capteurs');
    });
  });

  it('sans offre : rangée d’office, le bouton ne fait rien', async () => {
    await killedAt20(1);
    vi.setSystemTime(T0 + 3_600_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const next = fakeSource();
    await fresh.continuePendingSession(next);
    expect(next.starts).toBe(0);
    expect(fresh.getRecorderState().pending).toBeNull();
    expect(fresh.getRecorderState().saved?.recovered).toBe(true);
  });
});

describe('ceinture cardio après une coupure', () => {
  /** Ceinture cochée sur la page Enregistrer, au départ ; le réglage de l'activité dit autre chose. */
  const strap = { address: 'AA:BB:CC:DD:EE:FF', name: 'Polar H10' };
  /** Réglage « Ceinture cardio » de l'activité, dans Réglages. */
  const beltSetting = (on: boolean) => memory.set('tracker.sportSettings', JSON.stringify({ heartRate: { [activity.id]: on } }));

  /** Enregistre jusqu'à 20 s, ceinture prise au départ ; `options` comme la page les passe. */
  const recordUntil20 = async (options: { heartRate?: { address: string; name: string } } = { heartRate: strap }) => {
    const live = fakeSource();
    await recorder.startRecording(activity, live, options);
    run(live.emit, 0, 20, 1);
    await settle();
  };

  /** L'application est tuée, rouverte à 60 s, et « Continuer l'enregistrement » est touché. */
  const killThenContinue = async () => {
    vi.setSystemTime(T0 + 60_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const next = fakeSource();
    await fresh.continuePendingSession(next);
    return { fresh, next };
  };

  it('« Continuer » redemande la ceinture du départ, réglage de l\'activité à faux : tuile BPM et veille armée à sa mesure', async () => {
    beltSetting(false);
    belt.saved = { address: 'autre', name: 'Montre' };
    await recordUntil20();
    expect(belt.asked).toEqual([strap.address]);
    const { fresh } = await killThenContinue();
    expect(belt.asked).toEqual([strap.address, strap.address]);
    const state = fresh.getRecorderState();
    expect(state.status).toBe('recording');
    expect(state.heartRate).not.toBeNull();
    // Aucune FC au journal avant la coupure : veillée comme à un départ, dès sa première mesure.
    expect(beltTimer.arms).toEqual([]);
    belt.emit(Date.now(), 120);
    expect(beltTimer.arms).toHaveLength(1);
  });

  it('« Continuer » avec une ceinture qui ne répond pas : l\'enregistrement continue, et c\'est dit', async () => {
    await recordUntil20();
    belt.holdFails = true;
    const { fresh, next } = await killThenContinue();
    expect(belt.asked).toEqual([strap.address, strap.address]);
    const state = fresh.getRecorderState();
    expect(state.status).toBe('recording');
    expect(state.heartRate).toBeNull();
    expect(alertOf(state)).toContain('Ceinture cardio injoignable');
    run(next.emit, 61, 65, 1);
    await settle();
    await fresh.stopRecording();
    expect(fresh.getRecorderState().saved?.pointCount).toBe(26);
  });

  it('« Continuer » sans ceinture au départ : rien n\'est demandé, même réglage de l\'activité à vrai', async () => {
    beltSetting(true);
    belt.saved = strap;
    await recordUntil20({});
    const { fresh } = await killThenContinue();
    expect(belt.asked).toEqual([]);
    expect(fresh.getRecorderState().heartRate).toBeNull();
  });

  it('journal d\'avant, réglage de l\'activité à faux : « Continuer » ne demande rien, comme avant', async () => {
    beltSetting(false);
    await recordUntil20({});
    toOldJournal();
    belt.saved = strap;
    await killThenContinue();
    expect(belt.asked).toEqual([]);
  });

  it('journal d\'avant, réglage de l\'activité à vrai : « Continuer » prend la ceinture retenue, comme avant', async () => {
    await recordUntil20({});
    toOldJournal();
    beltSetting(true);
    belt.saved = strap;
    const { fresh } = await killThenContinue();
    expect(belt.asked).toEqual([strap.address]);
    expect(fresh.getRecorderState().heartRate).not.toBeNull();
  });

  it('reprise seule, aucune liaison à reprendre : la ceinture de l\'en-tête est redemandée', async () => {
    await recordUntil20();
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(belt.adoptions).toBe(0);
    expect(belt.asked).toEqual([strap.address, strap.address]);
    const state = fresh.getRecorderState();
    expect(state.status).toBe('recording');
    expect(state.heartRate).not.toBeNull();
    belt.emit(Date.now(), 120);
    expect(beltTimer.arms).toHaveLength(1);
  });

  /** Pause manuelle à 20 s, puis chute du moteur, service vivant : la session reprend seule, en pause. */
  const pausedThenCrash = async () => {
    await recordUntil20();
    await recorder.pauseRecording();
    await settle();
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().status).toBe('paused');
    beltTimer.arms = [];
    return fresh;
  };

  it('reprise seule en pause manuelle, ceinture redemandée : pas de veille pendant la pause, elle repart à la première mesure après', async () => {
    const fresh = await pausedThenCrash();
    expect(belt.asked).toEqual([strap.address, strap.address]);
    belt.emit(Date.now(), 120);
    expect(beltTimer.arms).toEqual([]);
    vi.setSystemTime(T0 + 30_000);
    await fresh.resumeRecording();
    expect(beltTimer.arms).toEqual([]);
    belt.emit(Date.now(), 120);
    expect(beltTimer.arms).toHaveLength(1);
  });

  it('reprise seule en pause manuelle, ceinture reprise : en pause aussi, minuteur réarmé à la reprise', async () => {
    belt.adoptable = true;
    const fresh = await pausedThenCrash();
    expect(belt.asked).toEqual([strap.address]);
    belt.emit(Date.now(), 120);
    expect(beltTimer.arms).toEqual([]);
    vi.setSystemTime(T0 + 30_000);
    await fresh.resumeRecording();
    expect(beltTimer.arms).toHaveLength(1);
  });

  it('reprise seule, la ceinture ne répond pas : la reprise aboutit, et c\'est dit', async () => {
    await recordUntil20();
    belt.holdFails = true;
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const state = fresh.getRecorderState();
    expect(state.status).toBe('recording');
    expect(gpsService.adoptions).toBe(1);
    expect(state.pending).toBeNull();
    expect(state.heartRate).toBeNull();
    expect(alertOf(state)).toContain('Ceinture cardio injoignable');
  });

  it('reprise seule, journal d\'avant : aucune demande, comme avant', async () => {
    await recordUntil20({});
    toOldJournal();
    beltSetting(true);
    belt.saved = strap;
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().status).toBe('recording');
    expect(belt.asked).toEqual([]);
  });

  it('« Arrêter de chercher » puis reprise seule : la page propose « Reprendre la ceinture », qui la redemande (lot 232)', async () => {
    await recordUntil20();
    recorder.stopRecordingBeltSearch();
    await settle();
    services.gps = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().status).toBe('recording');
    expect(fresh.getRecorderState().beltAside).toBe('stopped');
    expect(belt.asked).toEqual([strap.address]);
    await fresh.retakeRecordingBelt();
    expect(belt.asked).toEqual([strap.address, strap.address]);
    expect(fresh.getRecorderState().beltAside).toBeNull();
    expect(fresh.getRecorderState().heartRate).not.toBeNull();
    await settle();
    expect(lineCount('belt')).toBe(2);
  });

  it('reprise seule, ceinture du départ injoignable : « Réessayer » la reprend (lot 232)', async () => {
    await recordUntil20();
    services.gps = true;
    belt.holdFails = true;
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().beltAside).toBe('failed');
    belt.holdFails = false;
    await fresh.retryRecordingBelt();
    expect(fresh.getRecorderState().beltAside).toBeNull();
    expect(fresh.getRecorderState().heartRate).not.toBeNull();
    expect(alertOf(fresh.getRecorderState()) ?? '').not.toContain('Ceinture cardio injoignable');
  });

  it('« Arrêter de chercher » en route : la reprise seule ne la redemande pas, « Continuer » si, puis la reprise suivante aussi', async () => {
    await recordUntil20();
    recorder.stopRecordingBeltSearch();
    await settle();
    expect(lineCount('belt')).toBe(1);
    services.gps = true;
    let fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().status).toBe('recording');
    expect(belt.asked).toEqual([strap.address]);

    services.gps = false;
    const { next } = await killThenContinue();
    expect(belt.asked).toEqual([strap.address, strap.address]);
    expect(lineCount('belt')).toBe(2);
    run(next.emit, 61, 70, 1);
    await settle();
    services.gps = true;
    fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().status).toBe('recording');
    expect(belt.asked).toEqual([strap.address, strap.address, strap.address]);
  });

  describe('ceinture qui mesurait avant la coupure et ne revient pas', () => {
    /** Enregistre jusqu'à 20 s, ceinture prise au départ et qui mesure : sa FC est jointe aux positions du journal. */
    const recordWithHeartRateUntil20 = async () => {
      const live = fakeSource();
      await recorder.startRecording(activity, live, { heartRate: strap });
      run((s) => {
        belt.emit(Date.now(), 120);
        live.emit(s);
      }, 0, 20, 1);
      await settle();
      expect(parseJournal(journal.text!).fixes.every((fix) => fix.heartRateBpm === 120)).toBe(true);
      beltTimer.arms = [];
    };

    /** Échéance du minuteur natif de la ceinture à `atMs`, telle que la page la reçoit. */
    const beltTimerFiresAt = (atMs: number) => {
      vi.setSystemTime(atMs);
      beltTimer.onLost?.();
    };

    /** Reprise à `atMs`, par « Continuer » (application tuée) ou seule (service vivant). */
    const resumeAt = async (how: 'continuer' | 'seule', atMs: number) => {
      vi.setSystemTime(atMs);
      services.gps = how === 'seule';
      const fresh = await reload();
      await fresh.recoverInterruptedRecording();
      if (how === 'continuer') await fresh.continuePendingSession(fakeSource());
      expect(fresh.getRecorderState().status).toBe('recording');
      return fresh;
    };

    it.each([['continuer' as const], ['seule' as const]])('reprise %s : FC perdue au bout d\'une minute, pas avant, et l\'enregistrement continue', async (how) => {
      await recordWithHeartRateUntil20();
      const fresh = await resumeAt(how, T0 + 60_000);
      expect(belt.asked).toEqual([strap.address, strap.address]);
      expect(beltTimer.arms).toEqual([60_000]);
      beltTimerFiresAt(T0 + 119_000);
      expect(fresh.getRecorderState().beltLost).toBe(false);
      beltTimerFiresAt(T0 + 120_000);
      const state = fresh.getRecorderState();
      expect(state.beltLost).toBe(true);
      expect(alertOf(state)).toContain(fresh.BELT_LOST_ERROR);
      expect(state.status).toBe('recording');
    });

    it.each([['continuer' as const], ['seule' as const]])('reprise %s sans FC dans le journal : aucune alerte, comme une ceinture jamais jointe', async (how) => {
      await recordUntil20();
      beltTimer.arms = [];
      const fresh = await resumeAt(how, T0 + 60_000);
      expect(belt.asked).toEqual([strap.address, strap.address]);
      expect(beltTimer.arms).toEqual([]);
      beltTimerFiresAt(T0 + 600_000);
      expect(fresh.getRecorderState().beltLost).toBe(false);
    });

    it.each([['continuer' as const], ['seule' as const]])('reprise %s, la ceinture revient avant le délai : aucune alerte', async (how) => {
      await recordWithHeartRateUntil20();
      const fresh = await resumeAt(how, T0 + 60_000);
      vi.setSystemTime(T0 + 100_000);
      belt.emit(Date.now(), 118);
      expect(beltTimer.arms).toEqual([60_000, 60_000]);
      beltTimerFiresAt(T0 + 120_000);
      expect(fresh.getRecorderState().beltLost).toBe(false);
      expect(alertOf(fresh.getRecorderState()) ?? '').not.toContain(fresh.BELT_LOST_ERROR);
    });

    it('reprise seule en pause manuelle : rien pendant la pause, la veille repart à la reprise', async () => {
      await recordWithHeartRateUntil20();
      await recorder.pauseRecording();
      await settle();
      vi.setSystemTime(T0 + 60_000);
      services.gps = true;
      const fresh = await reload();
      await fresh.recoverInterruptedRecording();
      expect(fresh.getRecorderState().status).toBe('paused');
      expect(belt.asked).toEqual([strap.address, strap.address]);
      expect(beltTimer.arms).toEqual([]);
      beltTimerFiresAt(T0 + 600_000);
      expect(fresh.getRecorderState().beltLost).toBe(false);
      await fresh.resumeRecording();
      expect(beltTimer.arms).toEqual([60_000]);
      beltTimerFiresAt(T0 + 660_000);
      expect(fresh.getRecorderState().beltLost).toBe(true);
    });

    it('« Arrêter de chercher » avant la coupure : « Continuer » la redemande, sans la veiller avant sa première mesure', async () => {
      await recordWithHeartRateUntil20();
      recorder.stopRecordingBeltSearch();
      await settle();
      const fresh = await resumeAt('continuer', T0 + 60_000);
      expect(belt.asked).toEqual([strap.address, strap.address]);
      expect(beltTimer.arms).toEqual([]);
      beltTimerFiresAt(T0 + 600_000);
      expect(fresh.getRecorderState().beltLost).toBe(false);
    });
  });
});

/** L'appareil marqué dans Réglages (lot 341) arrive jusqu'à la fiche, quel que soit le chemin ; sans marque, rien n'est noté. */
describe('ceinture ou montre, jusqu\'au rangement', () => {
  const plain = { address: '00:11:22:33:44:55', name: 'Appareil' };
  const wrist = { ...plain, kind: 'montre' as const };
  const chest = { address: '66:77:88:99:AA:BB', name: 'Autre', kind: 'ceinture' as const };

  /** Enregistre 20 s avec cet appareil, une mesure par seconde si `beats` ; sans position (muscu, nuit), la source n'émet rien. */
  const recordWith = async (what: typeof activity, device: typeof belt.saved, beats = true) => {
    belt.saved = device;
    const source = fakeSource();
    await recorder.startRecording(what, what === activity ? source : null, { heartRate: device });
    run((s) => {
      if (beats) belt.emit(T0 + s * 1000, 120);
      source.emit(s);
    }, 0, 20, 1);
    await settle();
  };
  /** La page tombe, rouverte à `s` secondes ; `alive` : les services du téléphone ont tenu. */
  const reopenAt = async (s: number, alive: boolean) => {
    services.gps = alive;
    services.belt = alive;
    vi.setSystemTime(T0 + s * 1000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    return fresh;
  };

  describe.each([['course', activity], ['muscu', muscu], ['nuit de FC', baseActivity('night-hr')]])('%s', (_name, what) => {
    it('arrêtée normalement : l\'appareil marqué, ceinture ou montre ; non marqué, rien', async () => {
      for (const device of [wrist, chest, plain]) {
        vi.setSystemTime(T0);
        await recordWith(what, device);
        await recorder.stopRecording();
        recorder.dismissRecorderResult();
      }
      expect(library.devices).toEqual(['montre', 'ceinture', null]);
    });

    it('chute de la page, services vivants, liaison reprise ou non : la marque reste', async () => {
      for (const adoptable of [true, false]) {
        belt.adoptable = adoptable;
        vi.setSystemTime(T0);
        await recordWith(what, wrist);
        const fresh = await reopenAt(25, true);
        expect(fresh.getRecorderState().status).toBe('recording');
        await fresh.stopRecording();
        fresh.dismissRecorderResult();
      }
      expect(library.devices).toEqual(['montre', 'montre']);
    });

    it('application tuée : « Finir » et « Continuer » la gardent ; non marqué, rien', async () => {
      await recordWith(what, wrist);
      await (await reopenAt(60, false)).savePendingSession();
      vi.setSystemTime(T0);
      await recordWith(what, wrist);
      const fresh = await reopenAt(60, false);
      await fresh.continuePendingSession(what === activity ? fakeSource() : null);
      expect(fresh.getRecorderState().status).toBe('recording');
      await fresh.stopRecording();
      fresh.dismissRecorderResult();
      vi.setSystemTime(T0);
      await recordWith(what, plain);
      await (await reopenAt(60, false)).savePendingSession();
      expect(library.devices).toEqual(['montre', 'montre', null]);
    });

    it('deux chutes de suite : la marque est toujours là', async () => {
      belt.adoptable = true;
      await recordWith(what, wrist);
      await reopenAt(25, true);
      await settle();
      const fresh = await reopenAt(30, true);
      await fresh.stopRecording();
      expect(library.devices).toEqual(['montre']);
    });
  });

  it('aucune mesure reçue, ou départ sans appareil : rien, même avec une montre retenue', async () => {
    await recordWith(activity, wrist, false);
    await recorder.stopRecording();
    recorder.dismissRecorderResult();
    vi.setSystemTime(T0);
    belt.saved = wrist;
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, 20, 1);
    await recorder.stopRecording();
    expect(library.devices).toEqual([null, null]);
  });

  it('muscu continuée avec un appareil d\'une autre sorte : on ne sait plus, rien', async () => {
    await recordWith(muscu, wrist);
    belt.saved = chest;
    const fresh = await reopenAt(60, false);
    await fresh.continuePendingSession(null);
    expect(belt.asked).toEqual([wrist.address, chest.address]);
    await fresh.stopRecording();
    expect(library.devices).toEqual([null]);
  });

  describe.each([['montre', wrist, chest], ['ceinture', chest, wrist], ['ceinture, puis appareil non marqué', chest, plain]])('muscu partie avec : %s, deux coupures', (_name, first, second) => {
    /** Tuée à 20 s, continuée à 60 s avec cet appareil, qui mesure 10 s. */
    const continuedWith = async (device: typeof belt.saved) => {
      await recordWith(muscu, first);
      belt.saved = device;
      const fresh = await reopenAt(60, false);
      await fresh.continuePendingSession(null);
      run((s) => belt.emit(T0 + s * 1000, 130), 61, 71, 1);
      await settle();
      return fresh;
    };

    it('l\'appareil a changé entre-temps : rien, que la page tombe encore, soit rangée d\'office, ou finie', async () => {
      for (const adoptable of [true, false]) {
        vi.setSystemTime(T0);
        await continuedWith(second);
        expect(lineCount('belt')).toBe(1);
        belt.adoptable = adoptable;
        const fresh = await reopenAt(75, true);
        expect(fresh.getRecorderState().status).toBe('recording');
        await fresh.stopRecording();
        fresh.dismissRecorderResult();
      }
      vi.setSystemTime(T0);
      await continuedWith(second);
      await (await reopenAt(75, false)).savePendingSession();
      vi.setSystemTime(T0);
      await continuedWith(second);
      await reopenAt(3600, false);
      expect(library.devices).toEqual([null, null, null, null]);
    });

    it('revenue à l\'appareil du départ après la seconde coupure : toujours rien', async () => {
      await continuedWith(second);
      belt.saved = first;
      const fresh = await reopenAt(80, false);
      await fresh.continuePendingSession(null);
      await fresh.stopRecording();
      expect(library.devices).toEqual([null]);
    });

    it('le même appareil d\'un bout à l\'autre : la marque reste, le journal n\'a rien de plus', async () => {
      await continuedWith(first);
      expect(lineCount('belt')).toBe(0);
      const fresh = await reopenAt(80, false);
      await fresh.continuePendingSession(null);
      await fresh.stopRecording();
      expect(library.devices).toEqual([first.kind]);
    });

    it('l\'autre appareil ne répond pas : la session attend, rien au journal, la marque du départ reste', async () => {
      await recordWith(muscu, first);
      belt.saved = second;
      const fresh = await reopenAt(60, false);
      const before = parseJournal(journal.text!).heartFixes;
      belt.holdFails = true;
      await fresh.continuePendingSession(null);
      expect(fresh.getRecorderState().pending?.pointCount).toBe(21);
      expect(lineCount('belt')).toBe(0);
      expect(parseJournal(journal.text!).heartFixes).toEqual(before);
      await fresh.savePendingSession();
      expect(library.devices).toEqual([first.kind]);
    });
  });

  it('course continuée deux fois, un autre appareil devenu actif : c\'est celui du départ qui est redemandé, sa marque reste', async () => {
    await recordWith(activity, chest);
    belt.saved = wrist;
    for (const s of [60, 100]) {
      const fresh = await reopenAt(s, false);
      const source = fakeSource();
      await fresh.continuePendingSession(source);
      run((at) => {
        belt.emit(T0 + at * 1000, 130);
        source.emit(at);
      }, s + 1, s + 10, 1);
      await settle();
    }
    expect(belt.asked).toEqual([chest.address, chest.address, chest.address]);
    expect(lineCount('belt')).toBe(0);
    await recorder.stopRecording();
    expect(library.devices).toEqual(['ceinture']);
  });

  it('journal d\'avant ce lot, deux coupures : rien de noté, rien de plus au journal', async () => {
    await recordWith(muscu, plain);
    const [head, ...rest] = journal.text!.split('\n');
    const { belt: _belt, ...header } = JSON.parse(head) as Record<string, unknown>;
    journal.text = [JSON.stringify(header), ...rest].join('\n');
    belt.saved = wrist;
    for (const s of [60, 100]) {
      const fresh = await reopenAt(s, false);
      await fresh.continuePendingSession(null);
      run((at) => belt.emit(T0 + at * 1000, 130), s + 1, s + 10, 1);
      await settle();
    }
    expect(lineCount('belt')).toBe(0);
    await recorder.stopRecording();
    expect(recorder.getRecorderState().saved?.pointCount).toBe(41);
    expect(library.devices).toEqual([null]);
  });

  it('muscu d\'un journal d\'avant, sans l\'appareil : reprise comme avant, rien de noté', async () => {
    await recordWith(muscu, wrist);
    const [head, ...rest] = journal.text!.split('\n');
    const header = JSON.parse(head) as Record<string, unknown>;
    expect(header.belt).toEqual(wrist);
    delete header.belt;
    journal.text = [JSON.stringify(header), ...rest].join('\n');
    const fresh = await reopenAt(25, true);
    expect(fresh.getRecorderState().status).toBe('recording');
    expect(belt.asked).toEqual([wrist.address, wrist.address]);
    await fresh.stopRecording();
    expect(library.devices).toEqual([null]);
  });
});

describe('zone visée', () => {
  it('reprise après une chute ; un départ ordinaire ne relit jamais une zone restée', async () => {
    const zone = await import('./useZoneAlert');
    zone.startZoneAlertGuide();
    zone.armZoneAlert(3);
    const live = fakeSource();
    await recorder.startRecording(activity, live);
    run(live.emit, 0, 5, 1);
    await settle();
    expect(zone.getZoneAlertTarget()).toBe(3);

    services.gps = true;
    const fresh = await reload();
    const freshZone = await import('./useZoneAlert');
    freshZone.startZoneAlertGuide();
    expect(freshZone.getZoneAlertTarget()).toBe(0);
    await fresh.recoverInterruptedRecording();
    expect(freshZone.getZoneAlertTarget()).toBe(3);

    // Tuée pendant la session, rouverte, puis nouvelle sortie sans zone : pas de bip surprise.
    services.gps = false;
    journal.text = null;
    const again = await reload();
    const againZone = await import('./useZoneAlert');
    againZone.startZoneAlertGuide();
    await again.startRecording(activity, fakeSource());
    expect(againZone.getZoneAlertTarget()).toBe(0);
    await again.stopRecording();
  });

  it('course à bornes : la bande, changée en direct, est reprise après une chute (05/11)', async () => {
    const zone = await import('./useZoneAlert');
    zone.startZoneAlertGuide();
    zone.armHeartBand({ minBpm: 140, maxBpm: 160 });
    const live = fakeSource();
    await recorder.startRecording(activity, live);
    run(live.emit, 0, 5, 1);
    await settle();
    expect(zone.getHeartGuide()).toEqual({ minBpm: 140, maxBpm: 160 });
    zone.setLiveBand({ minBpm: null, maxBpm: 150 });
    expect(zone.getHeartGuide()).toEqual({ minBpm: null, maxBpm: 150 });
    // Mini au-dessus du maxi : ignorée.
    zone.setLiveBand({ minBpm: 170, maxBpm: 150 });
    expect(zone.getHeartGuide()).toEqual({ minBpm: null, maxBpm: 150 });

    services.gps = true;
    const fresh = await reload();
    const freshZone = await import('./useZoneAlert');
    freshZone.startZoneAlertGuide();
    expect(freshZone.getHeartGuide()).toBe(0);
    await fresh.recoverInterruptedRecording();
    expect(freshZone.getHeartGuide()).toEqual({ minBpm: null, maxBpm: 150 });
    expect(freshZone.getZoneAlertTarget()).toBe(0);
    await fresh.stopRecording();
    expect(freshZone.getHeartGuide()).toBe(0);
  });
});

describe('guidages rejoués en silence', () => {
  it('balises : celles déjà validées le restent, aucun son', async () => {
    const wing = baseActivity('wingfoil');
    const north = (m: number) => 43 + m / 111_000;
    const marks = [{ lat: north(0), lon: 3 }, { lat: north(600), lon: 3 }, { lat: north(1200), lon: 3 }];
    const { followedTraceFromPoints } = await import('../recording/followedTrace');
    const trace = await import('./useFollowedTrace');
    trace.followTrace(followedTraceFromPoints(marks, 'Parcours', 'route', wing.id, marks)!);
    const guide = await import('./useMarkGuide');
    guide.startMarkGuide();
    const along = (s: number): LocationFix => ({ timeMs: T0 + s * 1000, lat: north(s * 10), lon: 3, speedMs: 10, accuracyM: 4 });
    let send: ((fix: LocationFix) => void) | null = null;
    const live: LocationSource = {
      label: 'Simulée',
      start: async (_options, onFix) => {
        send = onFix;
        return async () => undefined;
      },
    };
    await recorder.startRecording(wing, live);
    run((s) => send?.(along(s)), 0, 70, 1);
    await settle();
    const before = guide.getMarkGuideView();
    expect(before.target).toBe(2);
    expect(sounds.validated).toBe(2);

    services.gps = true;
    const fresh = await reload();
    const freshGuide = await import('./useMarkGuide');
    freshGuide.startMarkGuide();
    await fresh.recoverInterruptedRecording();
    const after = freshGuide.getMarkGuideView();
    expect(after.active).toBe(true);
    expect(after.target).toBe(2);
    expect(after.outcomes).toEqual(['validated', 'validated']);
    expect(after.distanceM).toBeCloseTo(before.distanceM!, 3);
    expect(sounds.validated).toBe(2);

    // La suite en direct continue de là, et sonne.
    run((s) => gpsService.onFix!(along(s)), 71, 125, 1);
    expect(freshGuide.getMarkGuideView().finished).toBe(true);
    expect(sounds.finished).toBe(1);
  });

  it('test de FC max : phase et chiffres retrouvés, aucun signal rejoué, rien de neuf au journal hors la suite', async () => {
    const test = baseActivity('run-test');
    const guide = await import('./useFitnessTest');
    guide.startFitnessTestGuide();
    const live = fakeSource();
    await recorder.startRecording(test, live);
    run(live.emit, 0, 30, 1);
    await settle();
    const before = guide.getFitnessTestView();
    expect(before.phase).toBe('echauffement');
    const played = sounds.patterns;
    expect(played).toBeGreaterThan(0);

    services.gps = true;
    const fresh = await reload();
    const freshGuide = await import('./useFitnessTest');
    freshGuide.startFitnessTestGuide();
    await fresh.recoverInterruptedRecording();
    const after = freshGuide.getFitnessTestView();
    expect(after.active).toBe(true);
    expect(after.phase).toBe('echauffement');
    expect(after.remainingS).toBe(before.remainingS);
    expect(sounds.patterns).toBe(played);
    expect(fresh.getRecordedTest()?.startMs).toBe(T0);
    expect(parseJournal(journal.text!).test?.startMs).toBe(T0);
  });

  it('test de VO2max (263b) : effort parti avant l\'heure, repris après coupure à la même minute, sans bip rejoué', async () => {
    const test = baseActivity('run-test');
    const guide = await import('./useFitnessTest');
    guide.startFitnessTestGuide();
    guide.armFitnessTest('vo2max');
    const live = fakeSource();
    await recorder.startRecording(test, live);
    run(live.emit, 0, 30, 1);
    await settle();
    guide.startFitnessEffortNow();
    run(live.emit, 31, 100, 1);
    await settle();
    const before = guide.getFitnessTestView();
    expect(before.phase).toBe('effort');
    expect(before.step).toBe(2);
    expect(before.stepOf).toBe(6);
    expect(before.remainingS).toBe(360 - 70);
    const played = sounds.patterns;

    services.gps = true;
    const fresh = await reload();
    const freshGuide = await import('./useFitnessTest');
    freshGuide.startFitnessTestGuide();
    await fresh.recoverInterruptedRecording();
    const after = freshGuide.getFitnessTestView();
    expect(after.active).toBe(true);
    expect(after.params?.protocol.id).toBe('vo2max');
    expect(after.phase).toBe('effort');
    expect(after.step).toBe(2);
    expect(after.remainingS).toBe(before.remainingS);
    expect(sounds.patterns).toBe(played);
    expect(fresh.getRecordedTest()?.effortStartMs).toBe(T0 + 30_000);
  });

  it('test de FC max, GPS qui se cale au départ (lot 232) : le test part du premier point gardé, en direct comme rejoué', async () => {
    const test = baseActivity('run-test');
    const guide = await import('./useFitnessTest');
    guide.startFitnessTestGuide();
    const live = fakeSource();
    await recorder.startRecording(test, live);
    run((s) => live.emit(s, 3, 30), 0, 2, 1);
    expect(recorder.getRecorderState().settlingAccuracyM).toBe(30);
    expect(recorder.getRecordedTest()).toBeNull();
    run(live.emit, 3, 30, 1);
    await settle();
    const before = guide.getFitnessTestView();
    expect(before.phase).toBe('echauffement');
    expect(recorder.getRecordedTest()?.startMs).toBe(T0 + 3000);

    services.gps = true;
    const fresh = await reload();
    const freshGuide = await import('./useFitnessTest');
    freshGuide.startFitnessTestGuide();
    await fresh.recoverInterruptedRecording();
    const after = freshGuide.getFitnessTestView();
    expect(after.phase).toBe('echauffement');
    expect(after.remainingS).toBe(before.remainingS);
    expect(fresh.getRecordedTest()?.startMs).toBe(T0 + 3000);
  });

  it('balises, GPS qui se cale au départ (lot 232) : rien d’avancé pendant le calage, le même état rejoué', async () => {
    const wing = baseActivity('wingfoil');
    const north = (m: number) => 43 + m / 111_000;
    const marks = [{ lat: north(0), lon: 3 }, { lat: north(600), lon: 3 }, { lat: north(1200), lon: 3 }];
    const { followedTraceFromPoints } = await import('../recording/followedTrace');
    const trace = await import('./useFollowedTrace');
    trace.followTrace(followedTraceFromPoints(marks, 'Parcours', 'route', wing.id, marks)!);
    const guide = await import('./useMarkGuide');
    guide.startMarkGuide();
    // Pendant le calage, posé sur la première balise : une position imprécise ne la valide pas.
    const along = (s: number, accuracyM = 4): LocationFix => ({ timeMs: T0 + s * 1000, lat: north(s < 3 ? 0 : 200 + s * 10), lon: 3, speedMs: 10, accuracyM });
    let send: ((fix: LocationFix) => void) | null = null;
    const live: LocationSource = {
      label: 'Simulée',
      start: async (_options, onFix) => {
        send = onFix;
        return async () => undefined;
      },
    };
    await recorder.startRecording(wing, live);
    run((s) => send?.(along(s, 40)), 0, 2, 1);
    expect(guide.getMarkGuideView().outcomes).toEqual([]);
    expect(guide.getMarkGuideView().distanceM).toBeNull();
    expect(sounds.validated).toBe(0);
    run((s) => send?.(along(s)), 3, 50, 1);
    await settle();
    const before = guide.getMarkGuideView();

    services.gps = true;
    const fresh = await reload();
    const freshGuide = await import('./useMarkGuide');
    freshGuide.startMarkGuide();
    await fresh.recoverInterruptedRecording();
    const after = freshGuide.getMarkGuideView();
    expect(after.target).toBe(before.target);
    expect(after.outcomes).toEqual(before.outcomes);
    expect(after.distanceM).toBeCloseTo(before.distanceM!, 3);
  });
});

/** Le journal du service de position, tel que `FixLog.java` l'écrit : son en-tête, puis une ligne par position ou ordre. */
const serviceLog = (session: number, lines: string[]): string =>
  `${JSON.stringify({ format: NATIVE_LOG_FORMAT, version: NATIVE_LOG_VERSION, session })}\n${lines.join('')}`;
const serviceFix = (fix: LocationFix): string =>
  `${JSON.stringify([fix.timeMs, fix.lat, fix.lon, fix.accuracyM ?? null, null, fix.speedMs ?? null, null])}\n`;
/** Positions écrites par le service, de `from` à `to` secondes. */
const serviceFixes = (from: number, to: number, hz: number): string[] => {
  const lines: string[] = [];
  for (let k = Math.round(from * hz); k <= Math.round(to * hz); k++) lines.push(serviceFix(fixAt(k / hz)));
  return lines;
};
/** Identifiant de la session en cours : le `startedAtMs` de l'en-tête du journal de la page. */
const sessionId = (): number => parseJournal(journal.text!).header!.startedAtMs;

describe.each([[1], [5]])('application balayée, service de position resté en route (lot 232, étape 2), à %i Hz', (hz) => {
  it('rouverte : trace entière, sans frontière, mêmes chiffres qu\'une session sans coupure ; la suite en direct ; arrêt', async () => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, 25, hz);
    await settle();
    const session = sessionId();
    // Le journal de la page s'écrit par paquets : sa queue, d'après 20 s, est perdue avec elle.
    const lost = (line: string): boolean => line.startsWith('[') && ((JSON.parse(line) as unknown[])[0] as number) > T0 + 20_000;
    journal.text = journal.text!.split('\n').filter((line) => !lost(line)).join('\n');
    expect(parseJournal(journal.text).fixes).toHaveLength(20 * hz + 1);
    services.asked = [];
    // Balayée : le service continue seul et écrit chaque position.
    gpsService.log = serviceLog(session, serviceFixes(0, 60, hz));
    services.gps = true;
    vi.setSystemTime(T0 + 61_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();

    const state = fresh.getRecorderState();
    expect(services.asked).toEqual([session]);
    expect(state.status).toBe('recording');
    expect(state.pending).toBeNull();
    expect(state.landOnRecording).toBe(true);
    expect(gpsService.adoptions).toBe(1);
    expect(source.starts).toBe(1);
    expect(fresh.getLiveFixes()).toHaveLength(60 * hz + 1);
    expect(fresh.getLiveSegmentCount()).toBe(1);
    // Le journal de la page est complété : une reprise suivante n'aurait plus rien à rattraper.
    expect(parseJournal(journal.text!).fixes).toHaveLength(60 * hz + 1);

    // Redélivrée par le service : écartée ; puis la suite en direct, dans le même segment.
    gpsService.onFix!(fixAt(60));
    run((s) => gpsService.onFix!(fixAt(s)), 60 + 1 / hz, 70, hz);
    await settle();
    let uncut: RecordingStats = EMPTY_RECORDING_STATS;
    run((s) => { uncut = addFixToStats(uncut, fixAt(s)); }, 0, 70, hz);
    expect(fresh.getRecorderState().stats).toEqual(uncut);
    expect(lineCount('break')).toBe(0);
    expect(headerCount()).toBe(1);

    await fresh.stopRecording();
    const saved = fresh.getRecorderState().saved!;
    expect(saved.pointCount).toBe(70 * hz + 1);
    expect((saved.content.match(/<trkseg>/g) ?? []).length).toBe(1);
    expect(gpsService.stops).toBe(1);
    // Rangée : le journal du service n'a plus rien à compléter.
    expect(gpsService.cleared).toBeGreaterThan(0);
    expect(gpsService.log).toBeNull();
  });

  it('positions reçues par le service pendant le raccord : ni perdues ni doublées', async () => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, 20, hz);
    await settle();
    gpsService.log = serviceLog(sessionId(), serviceFixes(0, 30, hz));
    // Le service écrit et donne à la page ces positions pendant qu'elle se rebranche.
    for (let k = Math.round(30 * hz) + 1; k <= Math.round(32 * hz); k++) gpsService.duringAttach.push(fixAt(k / hz));
    services.gps = true;
    vi.setSystemTime(T0 + 33_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getLiveFixes()).toHaveLength(32 * hz + 1);
    expect(fresh.getLiveSegmentCount()).toBe(1);
    await settle();
    const parsed = parseJournal(journal.text!);
    expect(parsed.fixes).toHaveLength(32 * hz + 1);
    expect(new Set(parsed.fixes.map((f) => f.timeMs)).size).toBe(32 * hz + 1);
  });

  it('pause manuelle avant la fermeture : reste en pause, positions de la pause jamais gardées ; un ordre perdu est rendu au service', async () => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, 20, hz);
    vi.setSystemTime(T0 + 20_500);
    await recorder.pauseRecording();
    await settle();
    expect(source.pauses).toEqual([{ paused: true, atMs: T0 + 20_500 }]);
    gpsService.log = serviceLog(sessionId(), [...serviceFixes(0, 20, hz), `["pause",${T0 + 20_500}]\n`, ...serviceFixes(21, 40, hz)]);
    // Le service a perdu l'ordre (relancé entre-temps, par exemple) : il se croit hors pause.
    gpsService.paused = false;
    services.gps = true;
    vi.setSystemTime(T0 + 41_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const state = fresh.getRecorderState();
    expect(state.status).toBe('paused');
    expect(state.pausedReason).toBe('manual');
    expect(state.stats.pointCount).toBe(20 * hz + 1);
    expect(displayedDurationMs(state.stats, state.pauseClock, T0 + 300_000)).toBe(20_000);
    expect(gpsService.pauses).toEqual([{ paused: true, atMs: T0 + 20_500 }]);
    // Les positions de la pause, redélivrées, ne reviennent pas ; la reprise ouvre un segment.
    run((s) => gpsService.onFix!(fixAt(s)), 30, 40, hz);
    vi.setSystemTime(T0 + 41_000);
    await fresh.resumeRecording();
    expect(gpsService.pauses[gpsService.pauses.length - 1]).toEqual({ paused: false, atMs: T0 + 41_000 });
    run((s) => gpsService.onFix!(fixAt(s)), 42, 50, hz);
    await settle();
    expect(fresh.getRecorderState().stats.pointCount).toBe(20 * hz + 1 + 8 * hz + 1);
    expect(lineCount('break')).toBe(1);
  });
});

describe('précision de la vitesse gardée avec la session, en voile (lot 338)', () => {
  const wing = baseActivity('wingfoil');
  /** Journal du service avec la précision de la vitesse : 0,3 m/s, plus 1 cm/s par seconde. */
  const accurateLog = (session: number, to: number): string =>
    serviceLog(session, Array.from({ length: to + 1 }, (_, s) => {
      const fix = fixAt(s);
      return `${JSON.stringify([fix.timeMs, fix.lat, fix.lon, 4, null, 3, null, true, 0.3 + s / 100])}\n`;
    }));
  const expected = (to: number) => ({ version: 1, cms: Array.from({ length: to + 1 }, (_, s) => 30 + s) });
  const sail = async (sport = wing) => {
    const source = fakeSource();
    await recorder.startRecording(sport, source);
    run(source.emit, 0, 20, 1);
    await settle();
  };

  it('à l\'arrêt : une valeur par point, le journal entier lu avant d\'être effacé, GPX et journal de la page sans elle', async () => {
    await sail();
    await recorder.stopRecording();
    const without = recorder.getRecorderState().saved!.content;
    const journalWithout = library.journals[0];
    expect(library.accuracies).toEqual([null]);

    vi.setSystemTime(T0);
    await reload();
    await sail();
    gpsService.log = accurateLog(sessionId(), 20);
    await recorder.stopRecording();
    expect(library.accuracies[1]).toEqual(expected(20));
    expect(recorder.getRecorderState().saved!.content).toBe(without);
    expect(library.journals[1]).toBe(journalWithout);
    expect(gpsService.log).toBeNull();
  });

  it('application tuée puis rouverte : gardée aussi, positions rattrapées comprises', async () => {
    await sail();
    gpsService.log = `${accurateLog(sessionId(), 30)}["stop",${T0 + 3_630_000},"still"]\n`;
    vi.setSystemTime(T0 + 3_700_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().saved).toMatchObject({ pointCount: 31 });
    expect(library.accuracies).toEqual([expected(30)]);
  });

  it('lecture entière en échec, journal d\'une autre session : rangée sans elle, sans alerte', async () => {
    for (const spoil of [
      () => { gpsService.readWhole = () => Promise.reject(new Error('fichier illisible')); },
      () => { gpsService.log = accurateLog(T0 - 60_000, 20); },
    ]) {
      vi.setSystemTime(T0);
      gpsService.readWhole = null;
      await reload();
      await sail();
      spoil();
      await recorder.stopRecording();
      expect(library.accuracies.at(-1)).toBeNull();
      expect(recorder.getRecorderState()).toMatchObject({ status: 'idle', pending: null, rangeFailed: false, saved: { pointCount: 21 } });
      expect(Object.values(recorder.getRecorderState().alerts).filter(Boolean)).toEqual([]);
    }
  });

  it('lecture entière qui ne revient pas : la session se range au bout de 5 s', async () => {
    await sail();
    gpsService.readWhole = () => new Promise(() => undefined);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const stopped = recorder.stopRecording();
    await vi.advanceTimersByTimeAsync(4900);
    expect(library.accuracies).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    await stopped;
    expect(library.accuracies).toEqual([null]);
    expect(recorder.getRecorderState().saved).toMatchObject({ pointCount: 21 });
  });

  it('à pied : rien n\'est relu', async () => {
    await sail(activity);
    gpsService.log = accurateLog(sessionId(), 20);
    gpsService.logReads = [];
    await recorder.stopRecording();
    expect(library.accuracies).toEqual([null]);
    expect(gpsService.logReads).not.toContain(null);
  });
});

describe('application balayée, cas du service de position (lot 232, étape 2)', () => {
  it.each([[false], [true]])('arrêtée seule par la garde (service encore vu en route : %s) : rangée d\'office, entière, avec sa raison', async (seenRunning) => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, 20, 1);
    await settle();
    gpsService.log = serviceLog(sessionId(), [...serviceFixes(0, 30, 1), `["stop",${T0 + 3_630_000},"still"]\n`]);
    services.gps = seenRunning;
    vi.setSystemTime(T0 + 3_700_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    const state = fresh.getRecorderState();
    expect(state.status).toBe('idle');
    expect(state.pending).toBeNull();
    expect(state.saved).toMatchObject({ recovered: true, rangedBy: 'recovery', pointCount: 31, interruptedAtMs: T0 + 3_630_000, stopReason: 'still' });
    expect(state.interruptions).toEqual([{ file: 'rangee.gpx', atMs: T0 + 3_630_000, reason: 'still' }]);
    expect(state.landOnRecording).toBe(false);
    // Le journal tel qu'au rangement : complété, avec sa ligne « stop » ; puis effacé, comme celui du service.
    const ranged = parseJournal(library.journals[0]!);
    expect(ranged.fixes).toHaveLength(31);
    expect(ranged.stoppedAtMs).toBe(T0 + 3_630_000);
    expect(journal.text).toBeNull();
    expect(gpsService.log).toBeNull();
    // Arrêtée : jamais rejointe, même vue en route un instant avant.
    expect(gpsService.adoptions).toBe(0);
  });

  describe('« Continuer » : l\'âge se compte depuis la coupure, pas depuis la dernière ligne de la page (lot 338)', () => {
    /** Sortie de 60 s, pause de 30 min pendant laquelle le service écrit toujours, puis application tuée ; rouverte à `openedS`. */
    const killedAfterLongPause = async (pause: 'manual' | 'auto', hz: number, openedS: number, extra: string[] = []) => {
      const source = fakeSource();
      await recorder.startRecording(activity, source);
      run(source.emit, 0, 60, hz);
      await settle();
      const log = serviceFixes(0, 60, hz);
      if (pause === 'manual') {
        await recorder.pauseRecording();
        log.push(`["pause",${T0 + 60_000}]\n`);
      }
      for (let k = 60 * hz + 1; k <= 1860 * hz; k++) {
        const fix = { ...fixAt(60), timeMs: T0 + round((k / hz) * 1000), speedMs: 0 };
        log.push(serviceFix(fix));
        vi.setSystemTime(fix.timeMs);
        if (pause === 'auto') source.emit(k / hz, 0);
      }
      await settle();
      expect(recorder.getRecorderState()).toMatchObject({ status: 'paused', pausedReason: pause });
      gpsService.log = serviceLog(sessionId(), [...log, ...extra]);
      vi.setSystemTime(T0 + openedS * 1000);
      const fresh = await reload();
      await fresh.recoverInterruptedRecording();
      return fresh.getRecorderState();
    };

    it.each([['manual', 1], ['manual', 5], ['auto', 1], ['auto', 5]] as const)('pause %s de 30 min, à %i Hz, tuée 1 min avant la réouverture : proposé', async (pause, hz) => {
      const state = await killedAfterLongPause(pause, hz, 1920);
      expect(state.pending?.canContinue).toBe(true);
      expect(state.saved).toBeNull();
      expect(state.landOnRecording).toBe(true);
    });

    it.each([
      ['en pause', true, 3000, true], ['hors pause', false, 3000, true],
      ['en pause, horloge du téléphone reculée d\'une heure', true, -3_600_000, false], ['hors pause, horloge reculée d\'une heure', false, -3_600_000, false],
    ] as const)('reprise échouée pendant que le service écrit encore, %s', async (_label, paused, clockShiftMs, offered) => {
      const source = fakeSource();
      await recorder.startRecording(activity, source);
      run(source.emit, 0, 60, 1);
      await settle();
      const log = serviceFixes(0, 60, 1);
      if (paused) {
        await recorder.pauseRecording();
        log.push(`["pause",${T0 + 60_000}]\n`);
      }
      gpsService.log = serviceLog(sessionId(), [...log, ...serviceFixes(61, 120, 1)]);
      services.gps = true;
      gpsService.adoptFails = true;
      vi.setSystemTime(T0 + 120_000);
      // Le temps que la reprise échoue et que le service s'arrête, il a encore écrit 2 s de positions.
      gpsService.onOrphanStop = () => {
        gpsService.log += serviceFixes(121, 122, 1).join('');
        vi.setSystemTime(T0 + 120_000 + clockShiftMs);
      };
      const fresh = await reload();
      await fresh.recoverInterruptedRecording();
      const state = fresh.getRecorderState();
      expect(gpsService.orphanStops).toBe(1);
      expect(state.pending?.canContinue ?? false).toBe(offered);
      expect(state.saved === null).toBe(offered);
    });

    it('coupure elle-même ancienne (15 min) : rangée d\'office, comme avant', async () => {
      const state = await killedAfterLongPause('manual', 1, 1860 + 15 * 60);
      expect(state.pending).toBeNull();
      expect(state.saved).toMatchObject({ rangedBy: 'recovery', interruptedAtMs: T0 + 60_000 });
    });

    it('arrêtée par la garde pendant la pause : jamais proposé, même à l\'instant', async () => {
      const state = await killedAfterLongPause('manual', 1, 1920, [`["stop",${T0 + 1_860_000},"still"]\n`]);
      expect(state.pending).toBeNull();
      expect(state.saved).toMatchObject({ rangedBy: 'recovery', stopReason: 'still' });
    });

    it('sans journal du service, et en muscu, qui n\'en a pas : la dernière ligne de la page compte seule', async () => {
      const source = fakeSource();
      await recorder.startRecording(activity, source);
      run(source.emit, 0, 60, 1);
      await recorder.pauseRecording();
      vi.setSystemTime(T0 + 1_920_000);
      let fresh = await reload();
      await fresh.recoverInterruptedRecording();
      expect(fresh.getRecorderState().pending).toBeNull();
      expect(fresh.getRecorderState().saved?.rangedBy).toBe('recovery');

      vi.setSystemTime(T0);
      await fresh.startRecording(muscu, null, { heartRate: null });
      vi.setSystemTime(T0 + 60_000);
      await fresh.pauseRecording();
      // Un journal du service traîne, de cette heure-là : une muscu ne le lit pas.
      gpsService.log = serviceLog(sessionId(), serviceFixes(0, 1900, 1));
      vi.setSystemTime(T0 + 1_920_000);
      fresh = await reload();
      await fresh.recoverInterruptedRecording();
      expect(fresh.getRecorderState().pending).toBeNull();
      expect(fresh.getRecorderState().saved?.rangedBy).toBe('recovery');
    });
  });

  it('journal du service d\'une autre session : rien n\'est ajouté, « Continuer » proposé comme avant', async () => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, 20, 1);
    await settle();
    const session = sessionId();
    gpsService.log = serviceLog(session - 60_000, serviceFixes(20, 60, 1));
    services.asked = [];
    // Un service qui suit une autre session ne prouve rien : la page ne le voit pas pour celle-ci.
    services.gps = false;
    vi.setSystemTime(T0 + 70_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(services.asked).toEqual([session]);
    const state = fresh.getRecorderState();
    expect(state.pending).toMatchObject({ canContinue: true, pointCount: 21 });
    expect(parseJournal(journal.text!).fixes).toHaveLength(21);
    expect(gpsService.adoptions).toBe(0);
  });

  it('« Continuer » depuis une pause manuelle, puis « Arrêter » aussitôt : rien de la pause gardé, levée dite au service, rangée', async () => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, 20, 1);
    vi.setSystemTime(T0 + 21_000);
    await recorder.pauseRecording();
    await settle();
    gpsService.log = serviceLog(sessionId(), [...serviceFixes(0, 20, 1), `["pause",${T0 + 21_000}]\n`, ...serviceFixes(21, 40, 1)]);
    // Application tuée, service compris.
    services.gps = false;
    vi.setSystemTime(T0 + 60_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    expect(fresh.getRecorderState().pending?.canContinue).toBe(true);
    expect(fresh.getRecorderState().pending?.pointCount).toBe(21);

    const next = fakeSource();
    const continuing = fresh.continuePendingSession(next);
    const stopping = fresh.stopRecording();
    await continuing;
    await stopping;
    const state = fresh.getRecorderState();
    expect(next.starts).toBe(1);
    expect(next.pauses).toEqual([{ paused: false, atMs: T0 + 60_000 }]);
    expect(state.status).toBe('idle');
    expect(state.pending).toBeNull();
    expect(state.saved).toMatchObject({ rangedBy: 'finish', pointCount: 21 });
    const ranged = parseJournal(library.journals[0]!);
    expect(ranged.fixes).toHaveLength(21);
    expect(ranged.fixes[ranged.fixes.length - 1].timeMs).toBe(T0 + 20_000);
  });

  it('positions écrites par le service et jamais reçues par la page (écran éteint) : rattrapées à l\'arrêt', async () => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, 20, 1);
    await settle();
    gpsService.log = serviceLog(sessionId(), serviceFixes(0, 30, 1));
    vi.setSystemTime(T0 + 31_000);
    await recorder.stopRecording();
    const saved = recorder.getRecorderState().saved!;
    expect(saved.pointCount).toBe(31);
    expect((saved.content.match(/<trkseg>/g) ?? []).length).toBe(1);
    expect(parseJournal(library.journals[0]!).fixes).toHaveLength(31);
  });

  it('localisation coupée puis rendue, dite par le service rejoint : l\'alerte part avant toute position', async () => {
    const source = fakeSource();
    await recorder.startRecording(activity, source);
    run(source.emit, 0, 20, 1);
    await settle();
    services.gps = true;
    vi.setSystemTime(T0 + 25_000);
    const fresh = await reload();
    await fresh.recoverInterruptedRecording();
    gpsService.onError!('Localisation du téléphone coupée', 'locationOff');
    expect(fresh.getRecorderState().locationOff).toBe(true);
    gpsService.onLocationOn!();
    expect(fresh.getRecorderState().locationOff).toBe(false);
    expect(alertOf(fresh.getRecorderState())).toBeNull();
  });

  it('sans journal : le journal du service est effacé, plus rien à compléter', async () => {
    gpsService.log = serviceLog(T0, serviceFixes(0, 10, 1));
    await recorder.recoverInterruptedRecording();
    expect(services.asked).toEqual([null]);
    expect(gpsService.log).toBeNull();
  });
});
