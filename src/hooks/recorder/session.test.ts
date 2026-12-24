import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { baseActivity } from '../../core/activities';
import type { LocationFix, LocationWatchOptions } from '../../platform/location';
import type { SessionTest } from '../../recording/fitnessTest';
import { startRun } from '../../recording/intervalTimer';

/**
 * Rien ne passe d'une sortie à la suivante : quelle que soit la façon dont un enregistrement a fini, le suivant se
 * déroule comme dans une page neuve. Tout ce qui sort de l'enregistreur (journal, rangement, source, ceinture, capteurs,
 * minuteurs des veilles) est relevé dans l'ordre, avec l'état publié, et comparé ligne à ligne.
 */

/** Relevé de ce que l'enregistreur demande autour de lui, dans l'ordre. */
const seen = vi.hoisted(() => ({ log: [] as unknown[] }));

/** Journal en mémoire ; `appendFails` : écriture refusée ; `appendGate` : l'écriture attend cette promesse. */
const journal = vi.hoisted(() => {
  const file = {
    text: null as string | null,
    appendFails: false,
    appendGate: null as Promise<void> | null,
    read: async () => file.text,
    write: async (text: string) => {
      seen.log.push(['write', text]);
      file.text = text;
    },
    append: async (text: string) => {
      seen.log.push(['append', text]);
      if (file.appendGate) await file.appendGate;
      if (file.appendFails) throw new Error('disque plein');
      file.text = (file.text ?? '') + text;
    },
    remove: async () => {
      seen.log.push(['remove']);
      file.text = null;
    },
    setAside: async () => 'de-cote.jsonl',
  };
  return file;
});
vi.mock('../../platform/files', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/files')>()),
  recordingJournal: journal,
}));

/** Ceinture toujours connectée et qui mesure : une session partie sans elle ne doit pourtant rien en lire. */
const belt = vi.hoisted(() => ({
  listeners: new Set<(sample: { bpm: number; timeMs: number; contact: boolean | null }) => void>(),
  holdFails: false,
  /** Joué pendant la prise de la ceinture. */
  duringHold: null as (() => void) | null,
  /** Réponses en attente de « Réessayer », dans l'ordre des appuis. */
  retries: [] as ((found: boolean) => void)[],
}));
vi.mock('../../platform/heartRate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/heartRate')>()),
  adoptBelt: async () => null,
  holdBelt: async () => {
    seen.log.push(['holdBelt']);
    belt.duringHold?.();
    if (belt.holdFails) throw new Error('Bluetooth éteint');
    return () => void seen.log.push(['releaseBelt']);
  },
  retryBelt: () => new Promise<boolean>((resolve) => belt.retries.push(resolve)),
  savedBelt: () => null,
  beltState: () => 'connected',
  latestHeartRate: () => ({ bpm: 150, timeMs: Date.now(), contact: true }),
  subscribeHeartRate: (listener: (sample: { bpm: number; timeMs: number; contact: boolean | null }) => void) => {
    belt.listeners.add(listener);
    return () => belt.listeners.delete(listener);
  },
  subscribeBeltState: () => () => undefined,
  keepBeltAlive: async () => void seen.log.push(['keepBeltAlive']),
  stopBeltKeepAlive: async () => void seen.log.push(['stopBeltKeepAlive']),
  releaseOrphanedBelt: async () => undefined,
}));

vi.mock('../../platform/beeper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/beeper')>()),
  getBeeper: () => ({ stop: async () => undefined }),
  armGpsWatch: async (delayMs: number) => void seen.log.push(['armGpsWatch', delayMs]),
  disarmGpsWatch: async () => void seen.log.push(['disarmGpsWatch']),
  onGpsLost: () => () => undefined,
  armBeltWatch: async (delayMs: number) => void seen.log.push(['armBeltWatch', delayMs]),
  disarmBeltWatch: async () => void seen.log.push(['disarmBeltWatch']),
  onBeltLost: () => () => undefined,
}));

/** Une capture est toujours là si on la cherche : une session neuve ne doit pas la chercher. */
vi.mock('../../platform/motion', async (importOriginal) => {
  const capture = (path: string) => ({ path, bytes: 10, durationS: 1, samples: 2, longestGapS: 0, error: null });
  return {
    ...(await importOriginal<typeof import('../../platform/motion')>()),
    startMotionCapture: async (startedAtMs: number) => void seen.log.push(['startMotion', startedAtMs]),
    continueMotionCapture: async (startedAtMs: number) => void seen.log.push(['continueMotion', startedAtMs]),
    pauseMotionCapture: async () => void seen.log.push(['pauseMotion']),
    resumeMotionCapture: async () => void seen.log.push(['resumeMotion']),
    runningMotionCapture: async () => null,
    stopMotionCapture: async () => {
      seen.log.push(['stopMotion']);
      return capture('capteurs/arret.imu');
    },
    findMotionCapture: async (startedAtMs: number) => {
      seen.log.push(['findMotion', startedAtMs]);
      return capture(`capteurs/${startedAtMs}.imu`);
    },
    readMotionCapture: async () => null,
    removeMotionCapture: async (path: string) => void seen.log.push(['removeMotion', path]),
  };
});

vi.mock('../../platform/location', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/location')>()),
  attachDeviceLocation: async () => {
    throw new Error('pont introuvable');
  },
  readLoggedFixes: async () => null,
  clearLoggedFixes: async () => void seen.log.push(['clearLoggedFixes']),
  stopOrphanedDeviceLocation: async () => undefined,
  refreshGpsAssistance: async () => true,
}));

/** Service de position vu vivant à la réouverture : la reprise est tentée, et le raccord échoue. */
const services = vi.hoisted(() => ({ gps: false }));
vi.mock('../../platform/recovery', () => ({ readRecoveryServices: async () => ({ gps: services.gps, belt: false }) }));
vi.mock('../../platform/permissions', () => ({ readPermissions: async () => null, openLocationSettings: async () => undefined }));

vi.mock('../useSessionLibrary', () => ({
  saveRecordedSession: async (...args: unknown[]) => {
    seen.log.push(['save', ...structuredClone(args)]);
    return { file: 'rangee.gpx', location: 'ici' };
  },
}));

/** Construction du GPX refusée à la demande. */
const gpx = vi.hoisted(() => ({ fails: false }));
vi.mock('../../recording/resume', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../recording/resume')>();
  return {
    ...original,
    recordedSessionGpx: (...args: Parameters<typeof original.recordedSessionGpx>) => {
      if (gpx.fails) throw new Error('GPX refusé');
      return original.recordedSessionGpx(...args);
    },
  };
});

type Recorder = typeof import('../useRecorder');

const T0 = Date.UTC(2026, 11, 22, 9, 0, 0);
const running = baseActivity('running');
const muscu = baseActivity('muscu');
const BELT = { address: 'AA:BB', name: 'Ceinture' };
const MOTION = { placement: 'poitrine', foil: false, jumps: true, cadence: false } as const;
const TEST: SessionTest = {
  protocol: 'fc-max', version: 1, settings: { warmupS: 480, age: 35, ageSource: 'profil', lowBpm: 110, highBpm: 147, zoneMethod: 'max' },
  startMs: T0, rampStartMs: null, v0Ms: null, steps: [], rampEndMs: null, dropMs: null, endReason: null, endMs: null, signals: [{ t: T0, s: 'debut' }],
};

const FAKED = ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] as const;

/** Page neuve : plus rien en mémoire, le journal reste ; l'heure est gardée. */
const reload = async (): Promise<Recorder> => {
  const nowMs = Date.now();
  // La page d'avant disparaît, avec ses abonnés et les réponses qu'elle attendait.
  belt.listeners.clear();
  belt.retries = [];
  vi.useRealTimers();
  vi.resetModules();
  const recorder = await import('../useRecorder');
  vi.useFakeTimers({ toFake: [...FAKED] });
  vi.setSystemTime(nowMs);
  return recorder;
};

/** Les écritures en file et les commandes en cours sont passées (toutes les réponses simulées sont immédiates). */
const settle = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};

/** Avance l'horloge jusqu'à `s` secondes du départ, minuteries comprises. */
const clockTo = (s: number) => {
  vi.advanceTimersByTime(Math.max(0, T0 + s * 1000 - Date.now()));
};

/** Source simulée ; `duringStart` est joué pendant son démarrage, qui échoue ensuite si `fails`. */
const fakeSource = (
  duringStart: ((source: { emit: (s: number, speedMs?: number, accuracyM?: number) => void; fail: () => void }) => void | Promise<void>) | null = null,
  fails = false
) => {
  let onFix: ((fix: LocationFix) => void) | null = null;
  let onError: ((message: string, cause?: 'locationOff') => void) | null = null;
  const source = {
    label: 'Simulée',
    start: async (options: LocationWatchOptions, fix: (f: LocationFix) => void, error: (message: string, cause?: 'locationOff') => void) => {
      seen.log.push(['startSource', structuredClone(options)]);
      onFix = fix;
      onError = error;
      await duringStart?.(source);
      if (fails) throw new Error('GPS refusé');
      return async () => {
        seen.log.push(['stopSource']);
        onFix = null;
      };
    },
    setPaused: async (paused: boolean, atMs: number) => void seen.log.push(['setPaused', paused, atMs]),
    emit: (s: number, speedMs = 3, accuracyM = 4) => {
      clockTo(s);
      onFix?.({ timeMs: T0 + s * 1000, lat: 43 + s * 1e-5, lon: 3, speedMs, accuracyM });
    },
    fail: () => onError?.('Localisation coupée', 'locationOff'),
  };
  return source;
};

const emitRange = (source: { emit: (s: number, speedMs?: number) => void }, from: number, to: number, speedMs = 3) => {
  for (let s = from; s <= to; s++) source.emit(s, speedMs);
};

/** Séance, repère et test posés pendant l'enregistrement. */
const noteEverything = (recorder: Recorder) => {
  recorder.noteIntervalRun(startRun({ reps: 2, workS: 10, restS: 5 }, T0 + 1000));
  recorder.noteFitnessTest(TEST, true);
  recorder.addRecordingMark();
};

/**
 * Sortie qui salit tout : calage, deux segments, pause automatique puis manuelle, positions reçues en pause, reprise sans
 * position ensuite (saut en attente), séance, test, note, ceinture injoignable puis reprise, capteurs, « Réessayer » du
 * GPS et de la ceinture en cours, localisation coupée.
 */
const dirtyOuting = async (recorder: Recorder) => {
  const source = fakeSource();
  belt.holdFails = true;
  await recorder.startRecording(running, source, { heartRate: BELT, motion: MOTION });
  belt.holdFails = false;
  emitRange(source, 0, 9);
  await recorder.pauseRecording();
  emitRange(source, 10, 11);
  await recorder.resumeRecording();
  emitRange(source, 12, 15);
  noteEverything(recorder);
  await recorder.retakeRecordingBelt();
  belt.listeners.forEach((listener) => listener({ bpm: 150, timeMs: Date.now(), contact: true }));
  emitRange(source, 16, 80, 0);
  expect(recorder.getRecorderState().pausedReason).toBe('auto');
  await recorder.pauseRecording();
  emitRange(source, 81, 85);
  await recorder.resumeRecording();
  void recorder.retryRecordingBelt();
  void recorder.retryRecordingGps();
  source.fail();
  await settle();
  const state = recorder.getRecorderState();
  expect(state).toMatchObject({ status: 'recording', gpsRetrying: true, beltRetrying: true, locationOff: true, measuringMotion: true });
  expect(state.marks).toHaveLength(1);
  expect(recorder.getLiveSegmentCount()).toBe(2);
};

/** Séance de muscu chronométrée, avec une pause et une séance du compteur. */
const dirtyMuscu = async (recorder: Recorder) => {
  await recorder.startRecording(muscu, null);
  clockTo(5);
  await recorder.pauseRecording();
  clockTo(8);
  await recorder.resumeRecording();
  clockTo(12);
  noteEverything(recorder);
  await settle();
  expect(recorder.getLiveHeartSegments()).toHaveLength(2);
};

/** Session d'une page tombée, son journal relu par une page neuve. */
const reopened = async (recorder: Recorder, gps: boolean): Promise<Recorder> => {
  await dirtyOuting(recorder);
  services.gps = gps;
  const page = await reload();
  await page.recoverInterruptedRecording();
  services.gps = false;
  expect(page.getRecorderState()).toMatchObject({ status: 'idle', pending: { canContinue: true } });
  return page;
};

/** Façons de finir une sortie ; chacune rend la page où elle a fini. */
const EXITS: Record<string, (recorder: Recorder) => Promise<Recorder>> = {
  arrêt: async (recorder) => {
    await dirtyOuting(recorder);
    await recorder.stopRecording();
    expect(recorder.getRecorderState().saved).toMatchObject({ libraryFile: 'rangee.gpx', marks: [{}], intervals: [{}] });
    return recorder;
  },
  'arrêt, GPX impossible': async (recorder) => {
    await dirtyOuting(recorder);
    gpx.fails = true;
    await recorder.stopRecording();
    gpx.fails = false;
    expect(recorder.getRecorderState().alerts.outcome).toContain('Construction du GPX impossible');
    return recorder;
  },
  'arrêt, écriture du journal refusée': async (recorder) => {
    await dirtyOuting(recorder);
    journal.appendFails = true;
    // Dite pendant l'arrêt, puis retirée avec la session rangée : son journal n'a plus rien à recevoir (lot 338).
    let said = '';
    const unsubscribe = recorder.subscribeToRecorder(() => {
      said = recorder.getRecorderState().alerts.write ?? said;
    });
    await recorder.stopRecording();
    unsubscribe();
    journal.appendFails = false;
    expect(said).toContain('disque plein');
    expect(recorder.getRecorderState().saved).not.toBeNull();
    expect(recorder.getRecorderState().alerts.write).toBeUndefined();
    return recorder;
  },
  'arrêt pendant le calage du GPS': async (recorder) => {
    const source = fakeSource();
    await recorder.startRecording(running, source);
    for (let s = 0; s < 4; s++) source.emit(s, 3, 30);
    noteEverything(recorder);
    expect(recorder.isGpsSettling()).toBe(true);
    await recorder.stopRecording();
    expect(recorder.getRecorderState().pending).toBeNull();
    return recorder;
  },
  'arrêt d’une muscu chronométrée': async (recorder) => {
    await dirtyMuscu(recorder);
    await recorder.stopRecording();
    return recorder;
  },
  'reprise abandonnée': (recorder) => reopened(recorder, true),
  '« Continuer » raté': async (recorder) => {
    const page = await reopened(recorder, false);
    await page.continuePendingSession(fakeSource((source) => {
      emitRange(source, 90, 97);
      source.fail();
    }, true));
    expect(page.getRecorderState()).toMatchObject({ status: 'idle', pending: { canContinue: true } });
    expect(page.getRecorderState().alerts.outcome).toContain('Reprise impossible');
    return page;
  },
  'départ de la source raté': async (recorder) => {
    await recorder.startRecording(running, fakeSource((source) => {
      emitRange(source, 0, 20);
      source.fail();
      noteEverything(recorder);
    }, true));
    expect(recorder.getRecorderState().alerts.outcome).toContain('Démarrage impossible');
    return recorder;
  },
  'départ d’une muscu raté': async (recorder) => {
    belt.holdFails = true;
    belt.duringHold = () => noteEverything(recorder);
    await recorder.startRecording(muscu, null, { heartRate: BELT });
    belt.holdFails = false;
    belt.duringHold = null;
    expect(recorder.getRecorderState().alerts.outcome).toContain('ceinture cardio injoignable');
    return recorder;
  },
};

/** Ce qu'une page fait après une sortie : ranger ce qui attend, fermer la carte de fin. */
const backToRest = async (recorder: Recorder) => {
  await recorder.recoverInterruptedRecording();
  await recorder.savePendingSession();
  recorder.dismissRecorderResult();
  recorder.acknowledgeRecordingLanding();
  await settle();
  // « Réessayer » de la ceinture répond enfin, sans personne pour l'entendre.
  belt.retries.splice(0).forEach((answer) => answer(true));
  await settle();
};

/** Note l'état publié et les lecteurs du direct. */
const snapshot = (recorder: Recorder, step: string) => {
  seen.log.push([step, structuredClone({
    state: recorder.getRecorderState(), segments: recorder.getLiveSegments(), heart: recorder.getLiveHeartSegments(), fixes: recorder.getLiveFixes(),
    position: recorder.getLivePosition(), heading: recorder.getLiveHeadingFixes(), count: recorder.getLiveSegmentCount(),
    settling: recorder.isGpsSettling(), test: recorder.getRecordedTest(),
  })]);
};

/** Les sorties d'après, sans ceinture ni capteurs, aux heures mêmes de la première : le relevé entier de chacune. */
const NEXT: Record<string, (recorder: Recorder) => Promise<void>> = {
  'une course': async (recorder) => {
    const source = fakeSource();
    await recorder.startRecording(running, source);
    snapshot(recorder, 'départ');
    emitRange(source, 0, 3);
    snapshot(recorder, 'calage');
    // Rien à redemander : cette sortie n'a pas de ceinture.
    await recorder.retakeRecordingBelt();
    await recorder.retryRecordingBelt();
    recorder.stopRecordingBeltSearch();
    emitRange(source, 4, 20);
    recorder.addRecordingMark();
    emitRange(source, 21, 90, 0);
    snapshot(recorder, 'pause automatique');
    await recorder.pauseRecording();
    emitRange(source, 91, 95);
    snapshot(recorder, 'pause manuelle');
    await recorder.resumeRecording();
    emitRange(source, 96, 120);
    await settle();
    snapshot(recorder, 'reprise');
    await recorder.stopRecording();
    snapshot(recorder, 'fin');
  },
  'une muscu chronométrée': async (recorder) => {
    await recorder.startRecording(muscu, null);
    snapshot(recorder, 'départ');
    clockTo(15);
    await recorder.pauseRecording();
    clockTo(20);
    snapshot(recorder, 'pause');
    await recorder.resumeRecording();
    clockTo(40);
    await settle();
    snapshot(recorder, 'reprise');
    await recorder.stopRecording();
    snapshot(recorder, 'fin');
  },
};

const logOf = async (recorder: Recorder, next: keyof typeof NEXT): Promise<unknown[]> => {
  vi.setSystemTime(T0);
  seen.log = [];
  await NEXT[next](recorder);
  await settle();
  return [...seen.log];
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: [...FAKED] });
  vi.setSystemTime(T0);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  seen.log = [];
  journal.text = null;
  journal.appendFails = false;
  journal.appendGate = null;
  belt.holdFails = false;
  belt.duringHold = null;
  belt.retries = [];
  services.gps = false;
  gpx.fails = false;
});
afterEach(() => {
  vi.useRealTimers();
});

describe.each(Object.keys(EXITS))('après « %s »', (exit) => {
  it('plus de direct, de repère possible ni de minuterie', async () => {
    const recorder = await EXITS[exit](await reload());
    const { status, pausedReason, pauseClock, heartRate, marks } = recorder.getRecorderState();
    expect({ status, pausedReason, pauseClock, heartRate, marks }).toEqual({ status: 'idle', pausedReason: null, pauseClock: null, heartRate: null, marks: [] });
    expect(recorder.getLiveSegments()).toEqual([]);
    expect(recorder.getLiveHeartSegments()).toEqual([]);
    expect(recorder.getLiveFixes()).toEqual([]);
    expect(recorder.getLiveHeadingFixes()).toEqual([]);
    expect(recorder.getLiveSegmentCount()).toBe(0);
    expect(recorder.getLastFix()).toBeNull();
    expect(recorder.getLivePosition()).toBeNull();
    expect(recorder.addRecordingMark()).toBeNull();
    expect(belt.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(Object.keys(NEXT))('la suivante, %s, est celle d’une page neuve : journal, GPX, état, demandes au téléphone', async (next) => {
    const fresh = await logOf(await reload(), next);
    expect(fresh.filter((entry) => (entry as unknown[])[0] === 'save')).toHaveLength(1);
    expect(fresh.length).toBeGreaterThan(10);

    vi.setSystemTime(T0);
    journal.text = null;
    const recorder = await EXITS[exit](await reload());
    await backToRest(recorder);
    expect(recorder.getRecorderState().pending).toBeNull();
    expect(journal.text).toBeNull();
    expect(await logOf(recorder, next)).toEqual(fresh);
  });
});

describe('réponses en retard d’une sortie finie', () => {
  it('« Réessayer » de la ceinture resté en vol pendant l’arrêt et le départ suivant : rien au journal du suivant', async () => {
    const recorder = await reload();
    const first = fakeSource();
    await recorder.startRecording(running, first, { heartRate: BELT });
    emitRange(first, 0, 10);
    void recorder.retryRecordingBelt();
    await recorder.stopRecording();

    const second = fakeSource();
    await recorder.startRecording(running, second, { heartRate: BELT });
    emitRange(second, 20, 30);
    // Un essai de la sortie en cours, sans réponse encore : celle de l'essai d'avant ne doit pas passer pour la sienne.
    void recorder.retryRecordingBelt();
    await settle();
    const [lateAnswer, answer] = belt.retries;
    const before = journal.text!;
    expect(before).toContain('"retry"');
    lateAnswer(true);
    await settle();
    expect(journal.text).toBe(before);
    expect(recorder.getRecorderState().beltRetrying).toBe(true);

    answer(true);
    await settle();
    expect(journal.text!.slice(before.length)).toMatch(/^\["belt",\d+,"found"\]\n$/);
    expect(recorder.getRecorderState().beltRetrying).toBe(false);
    await recorder.stopRecording();
  });

  it('écriture en file au moment d’un abandon : aucune ligne écrite ensuite, ni dans la sortie suivante', async () => {
    const page = await reopened(await reload(), false);
    const before = journal.text!;
    let open = () => {};
    // Le premier paquet est parti au disque, qui tarde ; le second attend son tour quand la reprise est abandonnée.
    await page.continuePendingSession(fakeSource(async (source) => {
      journal.appendGate = new Promise((resolve) => {
        open = resolve;
      });
      seen.log = [];
      source.emit(90);
      await settle();
      emitRange(source, 91, 120);
    }, true));
    await settle();
    expect(page.getRecorderState()).toMatchObject({ status: 'idle', pending: { canContinue: true } });
    const inFlight = seen.log.filter((entry) => (entry as unknown[])[0] === 'append').map((entry) => (entry as [string, string])[1]);
    const written = journal.text!;
    expect(written.startsWith(before)).toBe(true);
    journal.appendGate = null;
    open();
    await settle();
    // Seul ce qui était déjà parti au disque arrive ; les lignes encore en attente sont abandonnées avec la reprise.
    expect(journal.text).toBe(written + inFlight.join(''));
    expect(journal.text).not.toContain(`[${T0 + 120_000},`);
    expect(seen.log.filter((entry) => (entry as unknown[])[0] === 'append')).toHaveLength(inFlight.length);

    await backToRest(page);
    seen.log = [];
    const next = fakeSource();
    await page.startRecording(running, next);
    emitRange(next, 130, 150);
    await page.stopRecording();
    const lines = seen.log.filter((entry) => ['append', 'write'].includes((entry as [string])[0])).map((entry) => (entry as [string, string])[1]).join('');
    expect(lines).not.toContain(`[${T0 + 120_000},`);
    expect(lines).toContain(`[${T0 + 150_000},`);
  });
});
