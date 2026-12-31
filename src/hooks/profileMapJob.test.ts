import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Activity } from '../core/activities';
import { TRAVELLING_KEYS } from '../library/settingsFile';
import { STORAGE_KEYS } from '../core/storageKeys';
import type { SportType } from '../core/types';
import { outingFingerprint, type EncodedTrack, type OutingTrack } from '../library/outingTrack';
import { createOutingTrackStore } from '../library/outingTrackStore';
import { profileMapDocument, type ProfileMapDocument, type ProfileMapFrames, type ProfileMapSource } from '../library/profileMap';
import type { LibrarySession, SessionRecord } from '../library/record';
import { readOutingTracks, type OutingSource } from './outingTrackQueue';
import {
  PROFILE_MAP_CALM_MS, isLibraryComplete, profileMapOutings, startProfileMapJob, type LibraryProgress, type ProfileMapJobDeps, type ProfileMapLibrary,
} from './profileMapJob';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

const WING: Activity = { id: 'wing', name: 'Wing', base: 'wingfoil', color: '#000000' };
const RUN: Activity = { id: 'course', name: 'Course', base: 'running', color: '#000000' };

const session = (file: string, sport: SportType, activityId: string, start: { lat: number; lon: number } | null = { lat: 30, lon: -40 }) => ({
  file,
  record: { sport, activityId, summary: { startMs: NOW - DAY, endMs: NOW, pointCount: 10, ...(start ? { start } : {}) } } as unknown as SessionRecord,
}) as LibrarySession;

const library = (patch: Partial<ProfileMapLibrary> = {}): ProfileMapLibrary => ({
  sessions: [session('a.gpx', 'wingfoil', 'wing'), session('b.gpx', 'running', 'course'), session('c.gpx', 'running', 'course')],
  activities: [WING, RUN], isShown: () => true, folderLabel: 'T', ...patch,
});

const TRACK: OutingTrack = Float64Array.of(30, -40, 30.01, -40.01);

const framesOf = (sources: readonly ProfileMapSource[]): ProfileMapFrames => {
  const frame = { zone: { x: 1, y: 1, h: 1 }, tracks: sources.slice(0, 3).map(({ file, fp, family }) => ({ file, fp, family, runs: [] })) };
  return { debout: frame, couchee: frame };
};

const setup = ({ doc = null as ProfileMapDocument | null, held = false, heldChoice = false, complete = true } = {}) => {
  const seen = {
    asked: [] as string[][], chosen: [] as string[][], written: [] as ProfileMapDocument[], signal: null as AbortSignal | null,
    kept: [] as { folder: string | null; files: readonly string[] }[],
  };
  const state = { doc, foreground: true, back: null as (() => void) | null, away: null as (() => void) | null, release: () => undefined as void };
  const show = (foreground: boolean): void => {
    state.foreground = foreground;
    (foreground ? state.back : state.away)?.();
  };
  const deps: ProfileMapJobDeps = {
    readDocument: () => state.doc,
    writeDocument: (next) => {
      state.doc = next;
      seen.written.push(next);
    },
    readTracks: async (sources: readonly OutingSource[], signal) => {
      seen.asked.push(sources.map((s) => s.file));
      seen.signal = signal;
      if (held) await new Promise<void>((resolve) => { state.release = resolve; });
      return new Map(sources.map((s) => [s.file, TRACK]));
    },
    choose: async (sources) => {
      seen.chosen.push(sources.map((s) => s.file));
      if (heldChoice) await new Promise<void>((resolve) => { state.release = resolve; });
      return framesOf(sources);
    },
    isComplete: () => complete,
    forgetTracks: async (folder, files) => { seen.kept.push({ folder, files }); },
    isForeground: () => state.foreground,
    onForeground: (listener) => {
      state.back = listener;
      return () => { state.back = null; };
    },
    onBackground: (listener) => {
      state.away = listener;
      return () => { state.away = null; };
    },
  };
  return { seen, state, deps, show };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('calcul de la carte du Profil', () => {
  it('rien avant 20 s de calme ; puis les traces lues, la carte choisie et gardée', async () => {
    const { seen, deps } = setup();
    startProfileMapJob(library(), deps);
    await vi.advanceTimersByTimeAsync(PROFILE_MAP_CALM_MS - 1);
    expect(seen.asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.asked).toEqual([['a.gpx', 'b.gpx', 'c.gpx']]);
    expect(seen.written).toHaveLength(1);
    expect(seen.written[0]).toMatchObject({ folder: 'T', nextAtMs: NOW + PROFILE_MAP_CALM_MS + 30 * DAY });
    expect(seen.written[0].frames!.debout.tracks.map((t) => t.family)).toEqual(['voile', 'course', 'course']);
  });

  it('calme rompu avant (enregistrement) : rien ; pendant la lecture : elle est arrêtée, rien n’est gardé', async () => {
    const before = setup();
    startProfileMapJob(library(), before.deps)();
    await vi.advanceTimersByTimeAsync(10 * PROFILE_MAP_CALM_MS);
    expect(before.seen.asked).toEqual([]);

    const during = setup({ held: true });
    const stop = startProfileMapJob(library(), during.deps);
    await vi.advanceTimersByTimeAsync(PROFILE_MAP_CALM_MS);
    stop();
    expect(during.seen.signal!.aborted).toBe(true);
    during.state.release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(during.seen.chosen).toEqual([]);
    expect(during.seen.written).toEqual([]);
  });

  it('carte encore bonne : aucune trace lue, rien d’écrit', async () => {
    const outings = [...profileMapOutings(library()).values()].map((o) => ({ ...o, track: TRACK }));
    const { seen, deps } = setup({ doc: profileMapDocument(framesOf(outings), 'T', NOW) });
    startProfileMapJob(library(), deps);
    await vi.advanceTimersByTimeAsync(PROFILE_MAP_CALM_MS);
    expect(seen.asked).toEqual([]);
    // Une de ses sorties supprimée : refaite au moment calme suivant.
    startProfileMapJob(library({ sessions: library().sessions.slice(1) }), deps);
    await vi.advanceTimersByTimeAsync(PROFILE_MAP_CALM_MS);
    expect(seen.chosen).toEqual([['b.gpx', 'c.gpx']]);
  });

  it('aucune sortie avec trace : rien de lu ni d’écrit', async () => {
    const { seen, deps } = setup();
    startProfileMapJob(library({ sessions: [session('m.gpx', 'muscu', 'muscu', null)] }), deps);
    await vi.advanceTimersByTimeAsync(PROFILE_MAP_CALM_MS);
    expect(seen.asked).toEqual([]);
    expect(seen.written).toEqual([]);
  });

  it('page cachée à l’échéance : attend le retour, puis 20 s de plus', async () => {
    const { seen, state, deps } = setup();
    state.foreground = false;
    startProfileMapJob(library(), deps);
    await vi.advanceTimersByTimeAsync(3 * PROFILE_MAP_CALM_MS);
    expect(seen.asked).toEqual([]);
    state.foreground = true;
    state.back!();
    await vi.advanceTimersByTimeAsync(PROFILE_MAP_CALM_MS - 1);
    expect(seen.asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.written).toHaveLength(1);
  });

  it('page cachée pendant la lecture ou le choix : arrêté, rien de gardé ; refait 20 s après le retour', async () => {
    for (const step of [{ held: true }, { heldChoice: true }]) {
      const { seen, state, deps, show } = setup(step);
      const stop = startProfileMapJob(library(), deps);
      await vi.advanceTimersByTimeAsync(PROFILE_MAP_CALM_MS);
      const chosen = seen.chosen.length;
      show(false);
      expect(seen.signal!.aborted).toBe(true);
      state.release();
      await vi.advanceTimersByTimeAsync(3 * PROFILE_MAP_CALM_MS);
      expect(seen.chosen).toHaveLength(chosen);
      expect(seen.written).toEqual([]);
      expect(seen.asked).toHaveLength(1);

      show(true);
      await vi.advanceTimersByTimeAsync(PROFILE_MAP_CALM_MS - 1);
      expect(seen.asked).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(seen.asked).toHaveLength(2);
      expect(seen.signal!.aborted).toBe(false);
      state.release();
      await vi.advanceTimersByTimeAsync(0);
      expect(seen.written).toHaveLength(1);
      // Terminé : la page n'est plus écoutée.
      expect([state.back, state.away]).toEqual([null, null]);
      stop();
    }
  });

  it('arrêté page cachée : son retour ne relance rien', async () => {
    const { seen, state, deps, show } = setup({ held: true });
    const stop = startProfileMapJob(library(), deps);
    await vi.advanceTimersByTimeAsync(PROFILE_MAP_CALM_MS);
    show(false);
    stop();
    expect([state.back, state.away]).toEqual([null, null]);
    show(true);
    await vi.advanceTimersByTimeAsync(3 * PROFILE_MAP_CALM_MS);
    expect(seen.asked).toHaveLength(1);
  });

  it('ménage des traces après la lecture : toutes les sessions sont gardées, celles d’une activité cachée comprises', async () => {
    const { seen, deps } = setup();
    startProfileMapJob(library({ isShown: ({ id }) => id !== 'wing' }), deps);
    await vi.advanceTimersByTimeAsync(PROFILE_MAP_CALM_MS);
    expect(seen.asked).toEqual([['b.gpx', 'c.gpx']]);
    expect(seen.kept).toEqual([{ folder: 'T', files: ['a.gpx', 'b.gpx', 'c.gpx'] }]);
  });

  it('aucun ménage si la bibliothèque n’est pas entière, ni si la lecture est coupée ; la carte, elle, se fait', async () => {
    const partial = setup({ complete: false });
    startProfileMapJob(library(), partial.deps);
    await vi.advanceTimersByTimeAsync(PROFILE_MAP_CALM_MS);
    expect(partial.seen.kept).toEqual([]);
    expect(partial.seen.written).toHaveLength(1);

    const cut = setup({ held: true });
    startProfileMapJob(library(), cut.deps);
    await vi.advanceTimersByTimeAsync(PROFILE_MAP_CALM_MS);
    cut.show(false);
    cut.state.release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(cut.seen.kept).toEqual([]);
  });

  it('bibliothèque entière : ni en ouverture, ni en lecture, ni après une erreur, ni d’un autre dossier, ni changée depuis', () => {
    const lib = library();
    const now: LibraryProgress = {
      status: 'ready', scanning: null, refreshing: false, importing: false, error: null, folderLabel: 'T', sessions: lib.sessions,
    };
    expect(isLibraryComplete(lib, now)).toBe(true);
    const others: Partial<LibraryProgress>[] = [
      { status: 'opening' }, { scanning: { done: 0, total: 2, creating: { done: 0, total: 2 } } }, { refreshing: true }, { importing: true },
      { error: 'Lecture interrompue' }, { folderLabel: 'U' }, { sessions: lib.sessions.slice(1) },
    ];
    for (const patch of others) expect(isLibraryComplete(lib, { ...now, ...patch })).toBe(false);
    expect(isLibraryComplete({ ...lib, sessions: [] }, { ...now, sessions: [] })).toBe(false);
  });

  it('activité cachée : sa sortie n’est pas proposée ; empreinte et famille viennent de la fiche', () => {
    const outings = profileMapOutings(library({ isShown: ({ id }) => id !== 'wing' }));
    expect([...outings.keys()]).toEqual(['b.gpx', 'c.gpx']);
    expect(outings.get('b.gpx')).toMatchObject({
      family: 'course', activityId: 'course', fp: outingFingerprint({ startMs: NOW - DAY, endMs: NOW, pointCount: 10 }),
    });
  });

  it('fractionné et test : de leur famille, comptés avec le sport pratiqué', () => {
    const outings = profileMapOutings(library({
      sessions: [session('f.gpx', 'run-intervals', 'f'), session('t.gpx', 'run-test', 't'), session('v.gpx', 'bike-intervals', 'v')],
      activities: [
        { id: 'f', name: 'Fractionné', base: 'run-intervals', color: '#000000' }, { id: 't', name: 'Test', base: 'run-test', color: '#000000' },
        { id: 'v', name: 'Fractionné à vélo', base: 'bike-intervals', color: '#000000' },
      ],
    }));
    expect([...outings.values()].map(({ family }) => family)).toEqual(['fractionne', 'fractionne', 'fractionne']);
    expect(['f.gpx', 't.gpx', 'v.gpx'].map((file) => outings.get(file)!.practice)).toEqual(['course', 'course', 'velo']);
  });

  it('la carte gardée ne voyage pas avec les réglages', () => {
    expect(TRAVELLING_KEYS).not.toContain(STORAGE_KEYS.carteProfil);
  });
});

describe('lecture des traces par une file à part', () => {
  const sources: OutingSource[] = ['a', 'b', 'c'].map((file) => ({ file, key: `T|${file}`, fp: 'fp', sport: 'running' }));
  const encoded: EncodedTrack = [3_000_000, -4_000_000, 10, 10];
  const device = () => {
    const backend = { text: null as string | null, read: async () => backend.text, write: async (text: string) => { backend.text = text; } };
    const read: string[] = [];
    const gate = { wait: null as Promise<void> | null };
    return {
      read, gate,
      deps: {
        store: createOutingTrackStore(backend, { writeEvery: 1000, writeDelayMs: 1e6 }),
        readGpx: async (file: string) => {
          read.push(file);
          await gate.wait;
          return file === 'b' ? null : file;
        },
        reduce: async () => encoded,
      },
    };
  };

  it('lit une fois ce qui manque, laisse un GPX introuvable, et ne relit rien ensuite', async () => {
    const { deps, read } = device();
    const tracks = await readOutingTracks(sources, new AbortController().signal, deps);
    expect([...tracks!.keys()]).toEqual(['a', 'c']);
    expect(read).toEqual(['a', 'b', 'c']);
    await readOutingTracks(sources, new AbortController().signal, deps);
    expect(read).toEqual(['a', 'b', 'c', 'b']);
  });

  it('coupée en route : rien de rendu, plus rien de lu, et la reprise garde ce qui l’était', async () => {
    const { deps, read, gate } = device();
    let open = (): void => undefined;
    gate.wait = new Promise((resolve) => { open = resolve; });
    const controller = new AbortController();
    const reading = readOutingTracks(sources, controller.signal, deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toEqual(['a']);
    controller.abort();
    expect(await reading).toBeNull();
    open();
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toEqual(['a']);
    expect(await readOutingTracks(sources, new AbortController().signal, deps)).not.toBeNull();
    expect(read).toEqual(['a', 'b', 'c']);
    expect(await readOutingTracks(sources, controller.signal, deps)).toBeNull();
  });
});
