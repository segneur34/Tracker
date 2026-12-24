import { afterEach, describe, expect, it, vi } from 'vitest';
import { watchTraceName, watchTracePath } from '../../library/watchTraces';
import type { MemoryFolder } from '../../platform/memoryFolder';
import { createSyncFolder } from '../../test/syncFolder.fixture';
import { lib } from './memory';
import { listSessionWatchTraces, readSessionWatchTraces } from './watchCompare';

/** Traces de la montre lues pour une analyse (lot 296, étape 3) : un listage, puis les textes, et jamais une écriture. */

const T0 = Date.UTC(2026, 11, 13, 9, 0, 0);
const session = { startMs: T0, endMs: T0 + 3_600_000 };
const own = { startMs: T0 - 35_000, endMs: T0 + 3_600_000 };
const other = { startMs: T0 + 86_400_000, endMs: T0 + 90_000_000 };

/** Dossier où toute écriture ou tout retrait lève, avec ses lectures. */
const readOnlyMemory = (patch: Partial<MemoryFolder> = {}) => {
  const folder = createSyncFolder();
  for (const span of [own, other]) folder.put(watchTracePath(watchTraceName(span)), `gpx ${span.startMs}`);
  const calls: string[] = [];
  const refuse = () => {
    throw new Error('écriture interdite');
  };
  lib.folder = {
    ...folder,
    list: (dir) => (calls.push(`list ${dir}`), folder.list(dir)),
    readText: (path) => (calls.push(`read ${path}`), folder.readText(path)),
    writeText: refuse, writeBytes: refuse, remove: refuse, ...patch,
  };
  return { folder, calls };
};

afterEach(() => {
  lib.folder = null;
  vi.restoreAllMocks();
});

describe('traces de la montre d\'une analyse', () => {
  it('les liste d\'un seul coup, sans en lire une, et ne garde que celles de la session', async () => {
    const { calls } = readOnlyMemory();
    const traces = await listSessionWatchTraces(session, 60);
    expect(traces.map((t) => t.name)).toEqual([watchTraceName(own)]);
    expect(calls).toEqual(['list montre']);
  });

  it('en lit le texte à la demande ; une trace disparue ou illisible vaut `null`', async () => {
    const { folder, calls } = readOnlyMemory();
    const traces = await listSessionWatchTraces(session, 60);
    expect(await readSessionWatchTraces(traces)).toEqual([`gpx ${own.startMs}`]);
    expect(calls).toEqual(['list montre', `read ${watchTracePath(watchTraceName(own))}`]);
    await folder.remove(watchTracePath(watchTraceName(own)));
    expect(await readSessionWatchTraces(traces)).toEqual([null]);
    readOnlyMemory({ readText: () => Promise.reject(new Error('illisible')) });
    expect(await readSessionWatchTraces(traces)).toEqual([null]);
  });

  it('ne lève pas sans mémoire, ni quand le dossier ne se liste pas', async () => {
    lib.folder = null;
    expect(await listSessionWatchTraces(session, 60)).toEqual([]);
    expect(await readSessionWatchTraces([{ ...own, name: watchTraceName(own) }])).toEqual([null]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    readOnlyMemory({ list: () => Promise.reject(new Error('refusé')) });
    expect(await listSessionWatchTraces(session, 60)).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
  });
});
