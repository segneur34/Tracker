import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { ComparePath } from '../core/pathGrid';
import { EMPTY_PATH, compareFingerprint, comparePathOptions, compareRules, decodeComparePath, type ComparePathOptions, type EncodedPath } from '../library/comparePath';
import { comparePathStore } from '../library/comparePathStore';
import { outingStart } from '../library/outingsView';
import type { TrackStore } from '../library/outingTrackStore';
import { previewKey } from '../library/previewTracks';
import type { LibrarySession, SessionRecord } from '../library/record';
import { runInWorker } from '../library/trackWorkerClient';
import { createTrackQueue, type TrackSource } from './outingTrackQueue';
import { usePreviewCleanup } from './usePreviewCleanup';
import { useRecorderStatus } from './useRecorder';
import { readSessionWithRecord, useLibraryFields } from './useSessionLibrary';

/**
 * Traces de la comparaison des sorties (élément 388) : celles gardées sur l'appareil, puis les autres calculées une par
 * une hors du fil de l'affichage, par la file de la carte des sorties. Rien ne démarre tant qu'aucun écran n'emploie
 * `useComparePaths` ; pendant un enregistrement, les traces gardées se montrent mais aucun GPX n'est lu ; tout s'arrête
 * quand l'écran se ferme.
 */

/** File de la comparaison ; `readSession` : le GPX et la fiche entière, pour l'altitude du terrain et la FC de la montre. */
export const createComparePathQueue = (
  store: TrackStore<EncodedPath>, readSession: (file: string) => Promise<{ gpx: string; record: SessionRecord } | null>
) =>
  createTrackQueue<TrackSource, { gpx: string; options: ComparePathOptions }, EncodedPath, ComparePath | null>({
    store,
    read: async ({ file }) => {
      const read = await readSession(file);
      const options = read && comparePathOptions(read.record);
      return options && { gpx: read.gpx, options };
    },
    reduce: ({ gpx, options }) => runInWorker('comparePath', gpx, options),
    decode: decodeComparePath,
    empty: EMPTY_PATH,
    // Aucune trace ne se dessine en route : chaque sortie prête fait avancer le compteur, rien d'autre.
  }, { publishEvery: 1 });

const comparePathQueue = createComparePathQueue(comparePathStore, readSessionWithRecord);

/**
 * Sorties à préparer parmi `files`, dans leur ordre : celles de la bibliothèque dont le calcul se compare et qui ont une
 * trace.
 */
export const compareSources = (
  files: readonly string[], sessions: readonly Pick<LibrarySession, 'file' | 'record'>[], folderLabel: string | null
): TrackSource[] => {
  const byFile = new Map(sessions.map((s) => [s.file, s]));
  return files.flatMap((file) => {
    const session = byFile.get(file);
    if (!session || compareRules(session.record.sport) === null || outingStart(session) === null) return [];
    return [{ file, key: previewKey(folderLabel, file), fp: compareFingerprint(session.record) }];
  });
};

export interface ComparePathsData {
  /** Traces prêtes, par fichier ; une sortie lue sans rien à comparer n'y est pas. */
  paths: ReadonlyMap<string, ComparePath>;
  /** Parmi les sorties qui n'étaient pas gardées sur l'appareil : celles réglées, sur toutes. */
  done: number;
  total: number;
  /** Il en reste, et un enregistrement les fait attendre. */
  paused: boolean;
  /** Rien à attendre : une sortie absente de `paths` n'y viendra plus. Faux au premier rendu, même si tout est déjà prêt. */
  settled: boolean;
}

/**
 * Traces des sorties `files` (les plus utiles d'abord ; celles qui ne se comparent pas sont écartées), `first` avant les
 * autres. `files` : stable (`useMemo`).
 */
export const useComparePaths = (files: readonly string[], first: string | null = null): ComparePathsData => {
  const { sessions, status, scanning, folderLabel } = useLibraryFields('sessions', 'status', 'scanning', 'folderLabel');
  const { tracks, done, total } = useSyncExternalStore(comparePathQueue.subscribe, comparePathQueue.state);
  const recording = useRecorderStatus() !== 'idle';
  const ready = status === 'ready';

  const sources = useMemo(() => compareSources(files, sessions, folderLabel), [files, sessions, folderLabel]);
  // Lu pour les sorties de ce rendu : les compteurs, eux, sont ceux de la visite d'avant jusqu'au passage de `want`.
  const settled = useSyncExternalStore(comparePathQueue.subscribe, () => comparePathQueue.isSettled(sources));
  useEffect(() => comparePathQueue.want(sources, new Set(first === null ? [] : [first])), [sources, first]);

  // Avant `start` : ouvert pendant un enregistrement, l'écran ne lit aucun GPX.
  useEffect(() => comparePathQueue.pause(recording), [recording]);
  useEffect(() => {
    if (!ready) return undefined;
    comparePathQueue.start();
    return comparePathQueue.stop;
  }, [ready]);

  // La bibliothèque complète : les traces gardées des sessions qu'elle ne porte plus sont oubliées.
  const complete = ready && scanning === null;
  usePreviewCleanup('comparaison', folderLabel, useMemo(() => (complete ? sessions.map((s) => s.file) : null), [complete, sessions]));

  return {
    paths: useMemo(() => new Map([...tracks].filter((entry): entry is [string, ComparePath] => entry[1] !== null)), [tracks]),
    done,
    total,
    paused: recording && done < total,
    settled: ready && settled,
  };
};
