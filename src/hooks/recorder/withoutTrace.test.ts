import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { baseActivity } from '../../core/activities';
import { parseGpx } from '../../core/gpxParser';
import { heartRatePointsFrom } from '../../core/heartRateSession';
import { getSportProfile } from '../../core/sportProfiles';
import type { SportType } from '../../core/types';
import { analyzeHeartRateSession } from '../../land/heartRateSession';
import { analyzeGpx } from '../../library/summaryOptions';
import type { LocationFix } from '../../platform/location';
import { startRun, type IntervalSeries } from '../../recording/intervalTimer';
import { journalFixLine, journalHeaderLine, journalIntervalsLine, journalNoteLine, parseJournal } from '../../recording/journal';
import { NATIVE_LOG_FORMAT, NATIVE_LOG_VERSION } from '../../recording/nativeLog';
import { recorderAlertText } from '../../recording/recorderAlerts';
import { sessionFromJournal } from '../../recording/resume';

/**
 * Sortie à positions que le GPS n'a jamais suivie (n° 390) : ce qui a été mesuré ou posé (cœur, séance du compteur,
 * note) est rangé sans trace, comme une muscu ; rien d'une sortie normale ne change.
 */

const journal = vi.hoisted(() => {
  const file = {
    text: null as string | null,
    removes: 0,
    read: async () => file.text,
    write: async (text: string) => {
      file.text = text;
    },
    append: async (text: string) => {
      file.text = (file.text ?? '') + text;
    },
    remove: async () => {
      file.removes += 1;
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

const belt = vi.hoisted(() => ({ listeners: new Set<(sample: { bpm: number; timeMs: number; contact: boolean | null }) => void>() }));
vi.mock('../../platform/heartRate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/heartRate')>()),
  adoptBelt: async () => null,
  holdBelt: async () => () => undefined,
  beltState: () => 'connected',
  latestHeartRate: () => null,
  subscribeHeartRate: (listener: (sample: { bpm: number; timeMs: number; contact: boolean | null }) => void) => {
    belt.listeners.add(listener);
    return () => belt.listeners.delete(listener);
  },
  subscribeBeltState: () => () => undefined,
  releaseOrphanedBelt: async () => undefined,
  stopBeltKeepAlive: async () => undefined,
}));
vi.mock('../../platform/beeper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/beeper')>()),
  getBeeper: () => ({ stop: async () => undefined }),
}));

/** Service de position : vivant ou non à la réouverture, et son propre journal. */
const services = vi.hoisted(() => ({ gps: false, log: null as string | null }));
vi.mock('../../platform/recovery', () => ({ readRecoveryServices: async () => ({ gps: services.gps, belt: false }) }));
vi.mock('../../platform/permissions', () => ({ readPermissions: async () => null, openLocationSettings: async () => undefined }));
vi.mock('../../platform/location', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/location')>()),
  attachDeviceLocation: async () => async () => undefined,
  readLoggedFixes: async () => services.log,
  clearLoggedFixes: async () => undefined,
  stopOrphanedDeviceLocation: async () => undefined,
}));

/** Capture des capteurs : ce que l'arrêt rend, et ce qui est effacé. */
const motion = vi.hoisted(() => ({ removed: [] as string[] }));
vi.mock('../../platform/motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/motion')>()),
  startMotionCapture: async () => undefined,
  runningMotionCapture: async () => null,
  stopMotionCapture: async () => ({ path: 'capteurs/essai.imu', bytes: 3, durationS: 1, samples: 2, longestGapS: 0, error: null }),
  findMotionCapture: async () => null,
  readMotionCapture: async () => new Uint8Array([1, 2, 3]),
  removeMotionCapture: async (path: string) => void motion.removed.push(path),
}));

interface Saved { text: string; sport: SportType | null; activityId: string | null; intervals: IntervalSeries[]; motion: Uint8Array | null; marks: unknown[] }
const library = vi.hoisted(() => ({ saved: [] as unknown[], fails: false }));
vi.mock('../useSessionLibrary', () => ({
  saveRecordedSession: async (text: string, sport: unknown, activityId: unknown, intervals: unknown, bytes: unknown, marks: unknown) => {
    if (library.fails) throw new Error('disque plein');
    library.saved.push({ text, sport, activityId, intervals, motion: bytes, marks });
    return { file: 'rangee.gpx', location: 'ici' };
  },
}));

type Recorder = typeof import('../useRecorder');

const T0 = Date.UTC(2026, 11, 30, 9, 0, 0);
const running = { ...baseActivity('running'), name: 'Course' };
const NO_SETTINGS = () => ({ thresholdOverride: undefined, foil: null });
const BELT = { address: 'AA:BB', name: 'Ceinture', kind: 'ceinture' as const };
const WORKOUT = { reps: 2, workS: 10, restS: 5 };
const NOTHING = 'Moins de deux positions reçues : rien à enregistrer.';
const FAKED = ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] as const;

/** Page neuve : plus rien en mémoire, le journal reste ; l'heure est gardée. */
const reload = async (): Promise<Recorder> => {
  const nowMs = Date.now();
  belt.listeners.clear();
  vi.useRealTimers();
  vi.resetModules();
  const recorder = await import('../useRecorder');
  vi.useFakeTimers({ toFake: [...FAKED] });
  vi.setSystemTime(nowMs);
  return recorder;
};
const settle = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};
const clockTo = (s: number) => vi.advanceTimersByTime(Math.max(0, T0 + s * 1000 - Date.now()));

/** Cœur à `hz` mesures par seconde, de `from` à `to` secondes, à 120 bpm. */
const beats = (from: number, to: number, hz = 1) => {
  for (let k = Math.round(from * hz); k <= Math.round(to * hz); k++) {
    clockTo(k / hz);
    belt.listeners.forEach((listener) => listener({ bpm: 120, timeMs: Date.now(), contact: true }));
  }
};

const fakeSource = () => {
  let onFix: ((fix: LocationFix) => void) | null = null;
  return {
    label: 'Simulée',
    start: async (_options: unknown, fix: (f: LocationFix) => void) => {
      onFix = fix;
      return async () => {
        onFix = null;
      };
    },
    emit: (s: number, accuracyM = 4) => {
      clockTo(s);
      onFix?.({ timeMs: T0 + s * 1000, lat: 43 + s * 1e-5, lon: 3, speedMs: 3, accuracyM });
    },
    /** Position à l'heure du GPS, sans toucher à celle du téléphone. */
    emitAt: (s: number, accuracyM = 4) => {
      onFix?.({ timeMs: T0 + s * 1000, lat: 43 + s * 1e-5, lon: 3, speedMs: 3, accuracyM });
    },
  };
};

const lastSaved = (): Saved => {
  expect(library.saved).toHaveLength(1);
  return library.saved[0] as Saved;
};
/** Ce que l'analyse sans trace lit du GPX rangé : durée hors pauses, mesures de cœur, répétitions. */
const analysed = ({ text, intervals }: Saved) => {
  const points = heartRatePointsFrom(parseGpx(text).timedPoints);
  const analysis = analyzeHeartRateSession(points, intervals, getSportProfile('muscu').heartRate, null)!;
  return { startMs: analysis.startMs, endMs: analysis.endMs, durationS: analysis.durationS, reps: analysis.reps, measures: points.filter((p) => p.hr !== undefined).length };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: [...FAKED] });
  vi.setSystemTime(T0);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  journal.text = null;
  journal.removes = 0;
  services.gps = false;
  services.log = null;
  library.saved = [];
  library.fails = false;
  motion.removed = [];
});
afterEach(() => {
  vi.useRealTimers();
});

describe('arrêt sans aucune position', () => {
  it.each([1, 5])('cœur à %i Hz : rangé comme une muscu, au nom de l’activité, durée du départ à l’arrêt, et l’écran le dit', async (hz) => {
    const recorder = await reload();
    await recorder.startRecording(running, fakeSource(), { heartRate: BELT });
    beats(3, 300, hz);
    clockTo(320);
    await recorder.stopRecording();
    const saved = lastSaved();
    expect(saved).toMatchObject({ sport: 'muscu', activityId: 'muscu' });
    expect(parseGpx(saved.text).trackName).toMatch(/^Course, 30\/12\/2026 /);
    expect(saved.text.includes('lat=')).toBe(false);
    expect(analysed(saved)).toMatchObject({ startMs: T0, endMs: T0 + 320_000, durationS: 320 });
    // Une mesure par seconde environ, comme une muscu (`keepHeartRateSample`), quelle que soit la cadence reçue.
    expect(analysed(saved).measures).toBe(hz === 1 ? 298 : 372);
    const state = recorder.getRecorderState();
    expect(state.saved).toMatchObject({ sport: 'muscu', withoutTrace: { activity: { name: 'Course' } } });
    expect(recorderAlertText(state.alerts)).toBeNull();
    expect(state.pending).toBeNull();
    expect(journal.text).toBeNull();
    // Elle se résume comme une muscu ; lue comme une course, elle n'a rien à résumer, et l'ancien résumé reste (`resummarize`).
    expect(analyzeGpx(saved.text, 'muscu', null, NO_SETTINGS)!.summary).toMatchObject({ distanceM: 0, movingTimeS: 320, heartRate: { avgBpm: 120 } });
    expect(analyzeGpx(saved.text, 'running', null, NO_SETTINGS)).toBeNull();
  });

  it('répétitions sans cœur : gardées, avec la durée seule', async () => {
    const recorder = await reload();
    await recorder.startRecording(running, fakeSource());
    clockTo(20);
    recorder.noteIntervalRun(startRun(WORKOUT, Date.now()));
    clockTo(80);
    await recorder.stopRecording();
    const saved = lastSaved();
    expect(analysed(saved)).toEqual({ startMs: T0, endMs: T0 + 80_000, durationS: 80, reps: 2, measures: 0 });
    expect(saved.intervals[0].laps.filter((lap) => lap.kind === 'travail')).toHaveLength(2);
  });

  it('note seule, sans une seule position (n° 392) : gardée, à son heure, après une coupure aussi', async () => {
    const recorder = await reload();
    await recorder.startRecording(running, fakeSource());
    clockTo(40);
    expect(recorder.addRecordingMark()?.mark).toEqual({ timeMs: T0 + 40_000, lat: null, lon: null, label: null });
    clockTo(60);
    await settle();
    const cut = journal.text!;
    await recorder.stopRecording();
    expect(lastSaved().marks).toEqual([{ timeMs: T0 + 40_000, lat: null, lon: null, label: null }]);
    expect(analysed(lastSaved()).durationS).toBe(60);
    expect(sessionFromJournal(parseJournal(cut), [running, baseActivity('muscu')], 1000)?.marks).toEqual(lastSaved().marks);
  });

  it('note seule, posée pendant le calage du GPS : gardée', async () => {
    const recorder = await reload();
    const source = fakeSource();
    await recorder.startRecording(running, source);
    source.emit(1, 40);
    expect(recorder.addRecordingMark()).not.toBeNull();
    await recorder.stopRecording();
    expect(lastSaved().marks).toHaveLength(1);
    expect(analysed(lastSaved()).durationS).toBe(1);
  });

  it('pause manuelle : elle ne compte pas, comme en muscu', async () => {
    const recorder = await reload();
    await recorder.startRecording(running, fakeSource(), { heartRate: BELT });
    beats(1, 100);
    await recorder.pauseRecording();
    beats(101, 159);
    clockTo(160);
    await recorder.resumeRecording();
    beats(161, 200);
    await recorder.stopRecording();
    expect(analysed(lastSaved())).toMatchObject({ durationS: 140, measures: 140 });
    expect(lastSaved().text.match(/<trkseg>/g)).toHaveLength(2);
  });

  it('une seule position : le cœur mesuré reste, avant et après elle', async () => {
    const recorder = await reload();
    const source = fakeSource();
    await recorder.startRecording(running, source, { heartRate: BELT });
    beats(1, 20);
    source.emit(21);
    source.emit(26);
    beats(27, 60);
    await recorder.stopRecording();
    expect(analysed(lastSaved())).toMatchObject({ durationS: 60, measures: 54 });
  });

  it('rien de mesuré, ou « Démarrer » puis « Finir » aussitôt, cœur compris : rien de rangé, même message qu’avant', async () => {
    const recorder = await reload();
    await recorder.startRecording(running, fakeSource());
    clockTo(600);
    await recorder.stopRecording();
    expect(recorderAlertText(recorder.getRecorderState().alerts)).toBe(NOTHING);
    vi.setSystemTime(T0);
    await recorder.startRecording(running, fakeSource(), { heartRate: BELT });
    beats(1, 2);
    await recorder.stopRecording();
    expect(recorderAlertText(recorder.getRecorderState().alerts)).toBe(NOTHING);
    expect(library.saved).toEqual([]);
    expect(recorder.getRecorderState()).toMatchObject({ pending: null, saved: null });
    expect(journal.text).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('mesures des capteurs : rangées avec la session, puis retirées de l’appareil', async () => {
    const recorder = await reload();
    await recorder.startRecording(running, fakeSource(), { heartRate: BELT, motion: { placement: 'taille', foil: false, jumps: false, cadence: true } });
    beats(1, 30);
    await recorder.stopRecording();
    expect(lastSaved().motion).toEqual(new Uint8Array([1, 2, 3]));
    expect(motion.removed).toEqual(['capteurs/essai.imu']);
  });

  it('écriture refusée : journal et capture gardés, « Réessayer » la range', async () => {
    const recorder = await reload();
    await recorder.startRecording(running, fakeSource(), { heartRate: BELT });
    beats(1, 30);
    library.fails = true;
    await recorder.stopRecording();
    expect(recorder.getRecorderState()).toMatchObject({ rangeFailed: true, saved: null, pending: { withoutTrace: { activity: { id: 'running' } } } });
    expect(journal.removes).toBe(0);
    expect(journal.text!.match(/^\["hr",/gm)).toHaveLength(30);
    library.fails = false;
    expect(await recorder.savePendingSession()).not.toBeNull();
    expect(analysed(lastSaved()).measures).toBe(30);
    expect(journal.text).toBeNull();
  });
});

describe('sortie normale', () => {
  it('position venue avant une minute : aucune ligne de cœur au journal, ni point sans position dans le GPX', async () => {
    const recorder = await reload();
    const source = fakeSource();
    await recorder.startRecording(running, source, { heartRate: BELT });
    beats(1, 10);
    for (let s = 11; s <= 200; s++) source.emit(s);
    await settle();
    expect(journal.text).not.toContain('"hr"');
    await recorder.stopRecording();
    const saved = lastSaved();
    expect(saved.sport).toBe('running');
    expect(parseGpx(saved.text).timedPoints).toEqual([]);
    expect(recorder.getRecorderState().saved).toMatchObject({ withoutTrace: null, sport: 'running' });
  });

  it('position venue après une minute : le cœur attendu reste au journal, la trace et la fiche ne le voient pas', async () => {
    const recorder = await reload();
    const source = fakeSource();
    await recorder.startRecording(running, source, { heartRate: BELT });
    beats(1, 90);
    for (let s = 91; s <= 120; s++) source.emit(s);
    await settle();
    expect(journal.text).toContain('"hr"');
    const page = await reload();
    await page.recoverInterruptedRecording();
    expect(page.getRecorderState().pending).toMatchObject({ sport: 'running', withoutTrace: null, hrDevice: null, pointCount: 25 });
    await page.savePendingSession();
    expect(parseGpx(lastSaved().text).timedPoints).toEqual([]);
  });
});

describe('trace née après le cœur, horloge du téléphone', () => {
  it.each([[0], [5]])('en avance de %i min sur le GPS : première position au journal tout de suite, puis un paquet toutes les 10 s', async (minutes) => {
    const recorder = await reload();
    const source = fakeSource();
    vi.setSystemTime(T0 + minutes * 60_000);
    await recorder.startRecording(running, source, { heartRate: BELT });
    for (let s = 1; s <= 90; s++) {
      vi.advanceTimersByTime(1000);
      belt.listeners.forEach((listener) => listener({ bpm: 120, timeMs: Date.now(), contact: true }));
    }
    /** Positions au journal, une fois celle de `s` secondes reçue. */
    const written = async (s: number): Promise<number> => {
      source.emitAt(s);
      await settle();
      return parseJournal(journal.text!).fixes.length;
    };
    for (let s = 91; s <= 95; s++) source.emitAt(s, 40);
    // Calée au bout de 5 s : la première gardée part seule, la suivante dix secondes de trace plus tard, avec les neuf d'entre elles.
    expect(await written(96)).toBe(1);
    // Un battement entre les deux premières positions ne retarde pas la suite.
    vi.advanceTimersByTime(1000);
    belt.listeners.forEach((listener) => listener({ bpm: 120, timeMs: Date.now(), contact: true }));
    for (let s = 97; s <= 105; s++) expect(await written(s)).toBe(1);
    expect(await written(106)).toBe(11);
  });
});

describe('reprise après une coupure', () => {
  it('cœur sans position : « Continuer » sous l’activité du départ, la coupure hors de la durée, puis rangée sans trace', async () => {
    const recorder = await reload();
    await recorder.startRecording(running, fakeSource(), { heartRate: BELT });
    beats(1, 100);
    await settle();
    // Application tuée : l'heure passe, plus aucun minuteur ne bat.
    vi.setSystemTime(T0 + 200_000);
    const page = await reload();
    await page.recoverInterruptedRecording();
    expect(page.getRecorderState().pending).toMatchObject({ canContinue: true, sport: 'muscu', withoutTrace: { activity: { id: 'running' } } });
    await page.continuePendingSession(fakeSource());
    expect(page.getRecorderState()).toMatchObject({ status: 'recording', activity: { id: 'running' } });
    beats(201, 260);
    await page.stopRecording();
    const { durationS, startMs, endMs } = analysed(lastSaved());
    expect({ startMs, endMs }).toEqual({ startMs: T0, endMs: T0 + 260_000 });
    // Au plus un paquet du journal perdu avec la page (`journalFlushS`).
    expect(durationS).toBeGreaterThanOrEqual(150);
    expect(durationS).toBeLessThanOrEqual(160);
  });

  it('page tombée, service de position vivant : reprise seule, la même session se range sans trace', async () => {
    const recorder = await reload();
    await recorder.startRecording(running, fakeSource(), { heartRate: BELT });
    beats(1, 100);
    await settle();
    services.gps = true;
    const page = await reload();
    await page.recoverInterruptedRecording();
    expect(page.getRecorderState().status).toBe('recording');
    beats(101, 160);
    await page.stopRecording();
    expect(analysed(lastSaved())).toMatchObject({ durationS: 160 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sans ceinture, compteur lancé : le temps passé est au journal, les répétitions faites restent', async () => {
    const recorder = await reload();
    await recorder.startRecording(running, fakeSource());
    recorder.noteIntervalRun(startRun(WORKOUT, Date.now()));
    clockTo(300);
    await settle();
    vi.setSystemTime(T0 + 2_000_000);
    const page = await reload();
    await page.recoverInterruptedRecording();
    expect(analysed(lastSaved())).toMatchObject({ reps: 2, measures: 0 });
    expect(analysed(lastSaved()).durationS).toBeGreaterThanOrEqual(280);
    expect(page.getRecorderState().saved).toMatchObject({ rangedBy: 'recovery', withoutTrace: { activity: { id: 'running' } } });
  });

  it('application fermée, arrêtée seule par la garde 12 h plus tard : la durée et les répétitions s’arrêtent à la dernière mesure', async () => {
    const recorder = await reload();
    await recorder.startRecording(running, fakeSource(), { heartRate: BELT });
    beats(1, 580);
    recorder.noteIntervalRun(startRun({ reps: 20, workS: 60, restS: 30 }, Date.now()));
    beats(581, 600);
    await settle();
    services.log = `${JSON.stringify({ format: NATIVE_LOG_FORMAT, version: NATIVE_LOG_VERSION, session: T0 })}\n["stop",${T0 + 43_800_000},"timeout"]\n`;
    vi.setSystemTime(T0 + 50_000_000);
    const page = await reload();
    await page.recoverInterruptedRecording();
    const { durationS, reps } = analysed(lastSaved());
    expect(durationS).toBeGreaterThanOrEqual(590);
    expect(durationS).toBeLessThanOrEqual(600);
    expect(reps).toBe(1);
    expect(page.getRecorderState().saved).toMatchObject({ stopReason: 'timeout', interruptedAtMs: T0 + 43_800_000 });
  });

  it('« Continuer » après une pause, puis application tuée de nouveau : aucune coupure dans la durée relue', async () => {
    const recorder = await reload();
    await recorder.startRecording(running, fakeSource(), { heartRate: BELT });
    beats(1, 100);
    await recorder.pauseRecording();
    vi.setSystemTime(T0 + 150_000);
    await recorder.resumeRecording();
    beats(151, 200);
    await recorder.stopRecordingBeltSearch();
    await settle();
    vi.setSystemTime(T0 + 500_000);
    const page = await reload();
    await page.recoverInterruptedRecording();
    await page.continuePendingSession(fakeSource());
    beats(501, 600);
    await settle();
    vi.setSystemTime(T0 + 5_000_000);
    const last = await reload();
    await last.recoverInterruptedRecording();
    // 100 s, puis 50, puis 100, à un paquet du journal près.
    const { durationS } = analysed(lastSaved());
    expect(durationS).toBeGreaterThanOrEqual(235);
    expect(durationS).toBeLessThanOrEqual(250);
  });

  it('journal d’une version d’avant, sans ligne de cœur : la note et la séance commencée sont rangées', async () => {
    journal.text = journalHeaderLine('running', T0, { id: 'running', name: 'Course' })
      + journalIntervalsLine(startRun(WORKOUT, T0 + 30_000))
      + journalFixLine({ timeMs: T0 + 40_000, lat: 43, lon: 3 })
      + journalNoteLine({ timeMs: T0 + 50_000, lat: 43, lon: 3, label: null });
    vi.setSystemTime(T0 + 3600_000);
    const recorder = await reload();
    await recorder.recoverInterruptedRecording();
    const saved = lastSaved();
    expect(saved.marks).toHaveLength(1);
    expect(analysed(saved)).toEqual({ startMs: T0, endMs: T0 + 50_000, durationS: 50, reps: 2, measures: 0 });
  });

  it('rien de mesuré : rien de rangé, et c’est dit', async () => {
    journal.text = journalHeaderLine('running', T0, { id: 'running', name: 'Course' });
    const recorder = await reload();
    await recorder.recoverInterruptedRecording();
    expect(library.saved).toEqual([]);
    expect(journal.text).toBeNull();
    expect(recorderAlertText(recorder.getRecorderState().alerts)).toBe("Enregistrement interrompu avant d'avoir rien mesuré : rien n'est rangé.");
  });
});
