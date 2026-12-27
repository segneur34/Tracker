import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { SportFamily } from '../core/sportProfiles';
import { OUTING_PLACE_DEFAULTS, outingPlaces, type OutingPlace } from '../library/outingPlaces';
import { outingFingerprint, type OutingTrack } from '../library/outingTrack';
import { isTraced, outingsOf, outingsView, type OutingFilters, type OutingsReading, type OutingsView, type TracedOuting } from '../library/outingsView';
import { previewKey } from '../library/previewTracks';
import type { LibrarySession } from '../library/record';
import { outingTrackQueue, type OutingSource } from './outingTrackQueue';
import { useNow } from './useNow';
import { usePreviewCleanup } from './usePreviewCleanup';
import { useRecorderStatus } from './useRecorder';
import { useLibraryFields } from './useSessionLibrary';
import { useVisibility } from './useSportSettings';

/**
 * Carte des sorties (lot 345) : assemble la bibliothèque, les activités
 * visibles, les traces gardées ou lues (`outingTrackQueue`) et les filtres. Une
 * sortie supprimée, renommée, changée d'activité ou reçue par synchronisation
 * suit la liste publiée ; pendant un enregistrement, les traces gardées se
 * montrent mais aucun GPX n'est lu ; tout s'arrête quand on quitte la page.
 */

const EMPTY_SEPARATOR = '\n';
const emptyFilesKey = (): string => {
  const files: string[] = [];
  for (const [file, track] of outingTrackQueue.state().tracks) if (track.length < 4) files.push(file);
  return files.sort().join(EMPTY_SEPARATOR);
};

/** Sorties dont le GPX, lu pour la carte, n'a pas de trace malgré leur fiche ; le même ensemble tant qu'il ne change pas. */
export const useEmptyOutings = (): ReadonlySet<string> => {
  const key = useSyncExternalStore(outingTrackQueue.subscribe, emptyFilesKey);
  return useMemo(() => new Set(key === '' ? [] : key.split(EMPTY_SEPARATOR)), [key]);
};

export interface OutingsMapData {
  /** Mémoire ouverte. */
  ready: boolean;
  /** Toutes les sorties qui ont une trace, filtres mis à part, de la plus récente à la plus ancienne. */
  traced: TracedOuting<LibrarySession>[];
  view: OutingsView<LibrarySession>;
  /** Sorties sans trace. */
  traceless: number;
  /** Familles visibles qui ont au moins une sortie avec trace. */
  families: SportFamily[];
  /** Endroits de toutes les sorties : les filtres n'en changent que les nombres. */
  places: OutingPlace[];
  /** Endroit de `placeFile`, sinon de la dernière sortie. */
  place: OutingPlace | null;
  /** Traces prêtes, par fichier. */
  tracks: ReadonlyMap<string, OutingTrack>;
  /** Lecture en cours, `null` quand tout est là. */
  reading: OutingsReading | null;
  /** Rien à attendre : ni GPX à lire, ni traces gardées encore à chercher (`reading` est alors aussi `null`). */
  settled: boolean;
}

export const useOutingsMap = (filters: OutingFilters, placeFile: string | null): OutingsMapData => {
  const { sessions, status, scanning, folderLabel } = useLibraryFields('sessions', 'status', 'scanning', 'folderLabel');
  const { activities, families, isShown } = useVisibility();
  const nowMs = useNow();
  const empty = useEmptyOutings();
  const { tracks, done, total } = useSyncExternalStore(outingTrackQueue.subscribe, outingTrackQueue.state);
  const recording = useRecorderStatus() !== 'idle';
  const ready = status === 'ready';

  const outings = useMemo(() => outingsOf(sessions, activities, isShown), [sessions, activities, isShown]);
  const traced = useMemo(() => outings.filter((outing) => isTraced(outing, empty)) as TracedOuting<LibrarySession>[], [outings, empty]);
  const view = useMemo(() => outingsView(traced, filters, nowMs), [traced, filters, nowMs]);
  const places = useMemo(() => outingPlaces(traced, OUTING_PLACE_DEFAULTS), [traced]);
  const anchor = placeFile ?? traced[0]?.file ?? null;
  const place = useMemo(() => (anchor === null ? null : places.find((p) => p.files.includes(anchor)) ?? null), [places, anchor]);

  const sources = useMemo<OutingSource[]>(
    () => outings.filter(({ start }) => start !== null).map(({ file, session }) => ({
      file, key: previewKey(folderLabel, file), fp: outingFingerprint(session.record.summary), sport: session.record.sport,
    })),
    [outings, folderLabel]
  );
  useEffect(() => outingTrackQueue.want(sources, new Set(place?.files)), [sources, place]);

  // Avant `start` : ouverte pendant un enregistrement, la page ne lit aucun GPX.
  useEffect(() => outingTrackQueue.pause(recording), [recording]);
  useEffect(() => {
    if (!ready) return undefined;
    outingTrackQueue.start();
    return outingTrackQueue.stop;
  }, [ready]);

  // La bibliothèque complète : les traces gardées des sessions qu'elle ne porte plus sont oubliées.
  const complete = ready && scanning === null;
  usePreviewCleanup('carte', folderLabel, useMemo(() => (complete ? sessions.map((s) => s.file) : null), [complete, sessions]));

  return {
    ready,
    traced,
    view,
    traceless: outings.length - traced.length,
    families: useMemo(() => families.filter((family) => traced.some((outing) => outing.family === family)), [families, traced]),
    places,
    place,
    tracks,
    reading: ready && done < total ? { done, total, paused: recording } : null,
    // Compteur à zéro et une trace absente : la recherche des traces gardées n'a pas encore répondu.
    settled: ready && done >= total && (total > 0 || traced.every(({ file }) => tracks.has(file))),
  };
};
