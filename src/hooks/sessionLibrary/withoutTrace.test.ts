import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { baseActivity } from '../../core/activities';
import type { MemoryFolder } from '../../platform/memoryFolder';
import { startRun, seriesWithin } from '../../recording/intervalTimer';
import { recordedSessionGpx, withoutTrack } from '../../recording/resume';
import { settle, trackTestTimers } from '../../test/library.fixture';
import { createFakeFolder } from '../../test/memoryFolder.fixture';

/**
 * Sortie rangée sans trace (n° 390) dans la vraie mémoire : elle entre, se relit au lancement suivant (les fichiers
 * qu'une synchronisation copierait), et la passer sous une activité à positions ne lui fait rien perdre.
 */

const files = new Map<string, string>();
const folder: MemoryFolder = createFakeFolder(files, []);

const openLibrary = async () => {
  vi.resetModules();
  vi.doMock('../../platform/memoryFolder', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../platform/memoryFolder')>()),
    openMemoryFolder: async () => ({ state: 'ready', folder }),
    pendingFolder: () => null,
  }));
  const library = await import('../useSessionLibrary');
  await library.openLibrary();
  await settle(library);
  return library;
};

let stopTestTimers: () => void = () => undefined;
beforeEach(() => {
  files.clear();
  stopTestTimers = trackTestTimers();
});
afterEach(() => {
  stopTestTimers();
  vi.doUnmock('../../platform/memoryFolder');
});

it('rangée, listée, relue au lancement suivant, passée en course puis remise : cœur, répétitions et note toujours là', async () => {
  const T0 = Date.UTC(2026, 11, 30, 9);
  const running = { ...baseActivity('running'), name: 'Course' };
  const intervals = seriesWithin([startRun({ reps: 2, workS: 10, restS: 5 }, T0 + 5000)], T0, T0 + 60_000);
  const marks = [{ timeMs: T0 + 7000, lat: null, lon: null, label: null }];
  const heart = [Array.from({ length: 300 },(_, s) => ({ timeMs: T0 + (s + 2) * 1000, heartRateBpm: 130 }))];
  const kept = withoutTrack(running, { segments: [], heart }, { marks, intervals, test: null }, { startedAtMs: T0, endedAtMs: T0 + 310_000 }, [], 5)!;
  const { content } = recordedSessionGpx(kept.activity, kept.recorded, 0, running.name)!;

  const library = await openLibrary();
  const { file } = await library.saveRecordedSession(content, 'muscu', kept.activity.id, intervals, null, marks);
  await settle(library);
  const gpx = files.get(`sessions/${file}`);
  expect(gpx).toBe(content);
  const summary = { distanceM: 0, movingTimeS: 310, heartRate: { avgBpm: 130 } };
  const whole = { sport: 'muscu', title: expect.stringMatching(/^Course, /), summary, intervals, marks };
  expect(library.librarySession(file!)?.record).toMatchObject(whole);

  const next = await openLibrary();
  expect(next.librarySession(file!)?.record).toMatchObject({ sport: 'muscu', summary });
  next.updateSessionRecord(file!, { sport: 'running', activityId: 'running' });
  await settle(next);
  next.updateSessionRecord(file!, { sport: 'muscu', activityId: 'muscu' });
  await settle(next);
  expect(files.get(`sessions/${file}`)).toBe(gpx);
  const last = JSON.parse(files.get(`sessions/${file!.replace(/\.gpx$/, '.json')}`)!);
  expect(last).toMatchObject({ sport: 'muscu', summary, intervals, marks });
});
