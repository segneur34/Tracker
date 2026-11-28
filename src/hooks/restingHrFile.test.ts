import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESTING_HR_FILE } from '../library/folderLayout';
import { RESTING_HR_KEY, restingHrFileText, type StoredRestingResult } from '../library/restingHrStore';
import { jsonStore } from '../platform/storage';
import { syncMemoryFolder } from '../test/syncFolder.fixture';
import { saveRestingHrFile, syncRestingHrFile } from './restingHrFile';

/**
 * `fc-repos.json` d'une version plus récente (lot 242-3, A24f) : ses tests sont repris sur l'appareil, mais le fichier
 * n'est jamais réécrit par cette version, qui y perdrait ce qu'elle ne comprend pas.
 */

const resting = (startedAtMs: number): StoredRestingResult => ({
  startedAtMs, version: 1, lowestBpm: 48, fromS: 60, toS: 120, meanBpm: 52, maxBpm: 60, coverage: 1, series: [50, 49, 48],
});

/** Le même fichier, écrit par une version plus récente, avec un champ que cette version ignore. */
const newerText = (results: readonly StoredRestingResult[]): string => {
  const file = JSON.parse(restingHrFileText(results)) as Record<string, unknown>;
  return `${JSON.stringify({ ...file, version: Number(file.version) + 1, futur: { a: 1 } })}\n`;
};

describe('fichier des tests de FC repos', () => {
  const memory = new Map<string, string>();
  beforeEach(() => {
    memory.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, v),
      removeItem: (k: string) => void memory.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('d’une version plus récente : ses tests sont repris, lui reste tel quel, à l’ouverture comme à l’enregistrement', async () => {
    const folder = syncMemoryFolder();
    const text = newerText([resting(2)]);
    folder.put(RESTING_HR_FILE, text);
    jsonStore.write(RESTING_HR_KEY, [resting(1)]);
    await syncRestingHrFile(folder);
    expect((jsonStore.read<StoredRestingResult[]>(RESTING_HR_KEY) ?? []).map((r) => r.startedAtMs).sort()).toEqual([1, 2]);
    expect(folder.text(RESTING_HR_FILE)).toBe(text);
    await saveRestingHrFile(folder, [resting(1), resting(2), resting(3)]);
    expect(folder.text(RESTING_HR_FILE)).toBe(text);
  });

  it('de cette version : fondu et réécrit comme avant', async () => {
    const folder = syncMemoryFolder();
    folder.put(RESTING_HR_FILE, restingHrFileText([resting(2)]));
    jsonStore.write(RESTING_HR_KEY, [resting(1)]);
    await syncRestingHrFile(folder);
    expect(folder.text(RESTING_HR_FILE)).not.toBe(restingHrFileText([resting(2)]));
    expect(folder.text(RESTING_HR_FILE)).toContain('"startedAtMs": 1');
  });
});
