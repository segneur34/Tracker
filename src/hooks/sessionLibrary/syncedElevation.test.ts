import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serializeRecord, type SessionRecord, type SessionTerrainElevation } from '../../library/record';
import { mergeSyncRecords } from '../../library/syncRecordMerge';
import type { MemoryFolder } from '../../platform/memoryFolder';
import { settle, trackTestTimers } from '../../test/library.fixture';
import { createFakeFolder } from '../../test/memoryFolder.fixture';
import { sessionRecord } from '../../test/record.fixture';

/**
 * Altitude du terrain, ou choix du GPS, arrivés par la synchronisation (L3-1) : l'ouverture de la bibliothèque refait
 * le résumé de l'appareil qui les reçoit, par le vrai chemin (balayage, file des résumés, calcul), jusqu'au même
 * dénivelé que s'ils avaient été posés ici.
 */

const files = new Map<string, string>();
const log: string[] = [];
// La taille suit le texte : une fiche changée par la synchronisation est relue, pas prise dans le cache de la liste.
const fakeFolder: MemoryFolder = createFakeFolder(files, log, {}, (path) => files.get(path)?.length ?? 0);
const T0 = Date.parse('2026-11-02T10:00:00Z');
const RECORD = 'sessions/a.json';

/** Dix minutes de course à 3 m/s, à plat au GPS. */
const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="Tracker"><trk><type>running</type><trkseg>${Array.from({ length: 601 }, (_, i) =>
  `<trkpt lat="${(43.6 + (3 * i) / 111_194.9).toFixed(7)}" lon="3.8"><ele>10</ele><time>${new Date(T0 + i * 1000).toISOString()}</time></trkpt>`).join('')}</trkseg></trk></gpx>`;

/** Le terrain y monte de 60 m. */
const terrain: SessionTerrainElevation = {
  source: 'ign', resource: 'r', version: 1, stepM: 10, fetchedAt: '2026-11-02T12:00:00.000Z', startMs: T0,
  t: Array.from({ length: 181 }, (_, i) => Math.round((i * 10_000) / 3)), z: Array.from({ length: 181 }, (_, i) => 10 + i / 3),
};

const open = async () => {
  vi.resetModules();
  vi.doMock('../../platform/memoryFolder', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../platform/memoryFolder')>()),
    openMemoryFolder: async () => ({ state: 'ready', folder: fakeFolder }),
    pendingFolder: () => null,
  }));
  const library = await import('../useSessionLibrary');
  await library.openLibrary();
  await settle(library);
  return library;
};
const onDisk = (): SessionRecord => JSON.parse(files.get(RECORD)!) as SessionRecord;

/** La fiche d'ici, fondue avec celle de l'autre appareil où seul `patch` a changé depuis la dernière synchronisation. */
const receive = (here: SessionRecord, patch: Partial<SessionRecord>): void => {
  const merged = mergeSyncRecords({
    computer: serializeRecord({ ...here, ...patch }), phone: serializeRecord(here),
    computerAncestor: serializeRecord(here), phoneAncestor: serializeRecord(here),
  });
  files.set(RECORD, merged!.phone!);
};

let stopTestTimers: () => void = () => undefined;
beforeEach(async () => {
  files.clear();
  log.length = 0;
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k),
  });
  stopTestTimers = trackTestTimers();
  files.set('sessions/a.gpx', gpx);
  // La fiche, d'abord faite par l'application elle-même, sans altitude du terrain.
  files.set(RECORD, serializeRecord(sessionRecord({ gpx: 'a.gpx', sport: 'running' }, { startMs: T0, calcVersion: 1 })));
  await open();
});
afterEach(() => {
  vi.unstubAllGlobals();
  stopTestTimers();
  vi.doUnmock('../../platform/memoryFolder');
});

describe('altitude arrivée par la synchronisation', () => {
  it('terrain reçu : à l’ouverture, le dénivelé est celui de la même altitude posée ici ; puis rien n’est réécrit', async () => {
    const before = onDisk();
    expect(before.summary.elevationGainM).toBeCloseTo(0, 6);
    receive(before, { terrainElevation: terrain });
    expect(onDisk().summary.elevationGainM).toBeCloseTo(0, 6);
    await open();
    const received = onDisk().summary;
    expect(received.elevationGainM).toBeCloseTo(60, 0);

    log.length = 0;
    await open();
    expect(log.filter((line) => line.startsWith('write sessions/'))).toEqual([]);

    // Témoin : la même altitude posée par l'analyse de cet appareil.
    files.set(RECORD, serializeRecord(before));
    const library = await open();
    library.updateSessionRecord('a.gpx', { terrainElevation: terrain });
    await settle(library);
    await vi.waitFor(() => expect(library.readLibraryState().sessions[0].record.summary.elevationGainM).toBeCloseTo(received.elevationGainM!, 9));
  }, 60_000);

  it('choix « GPS » reçu : le dénivelé redevient celui du GPS', async () => {
    receive(onDisk(), { terrainElevation: terrain });
    await open();
    expect(onDisk().summary.elevationGainM).toBeCloseTo(60, 0);
    receive(onDisk(), { elevationSource: 'gps' });
    await open();
    expect(onDisk().elevationSource).toBe('gps');
    expect(onDisk().summary.elevationGainM).toBeCloseTo(0, 6);
  }, 60_000);
});
