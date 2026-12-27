import { useMemo } from 'react';
import { worldLine, type WorldLine } from '../library/outingHit';
import { hasSimilarOutings, similarTo } from '../library/outingSimilarity';
import type { OutingTrack } from '../library/outingTrack';
import { outingsInZone, type Zone } from '../library/outingZone';
import { outingsView, type OutingFilters, type OutingsView, type TracedOuting } from '../library/outingsView';
import type { LibrarySession } from '../library/record';
import { useNow } from './useNow';

/** Traces déjà projetées, tant que leur trace vit. */
const worldLines = new WeakMap<OutingTrack, WorldLine>();

/** Trace d'une sortie dans le plan des tuiles, projetée une seule fois. */
export const worldLineOf = (file: string, startMs: number, track: OutingTrack): WorldLine => {
  const known = worldLines.get(track);
  if (known) return known;
  const line = worldLine(file, startMs, track);
  worldLines.set(track, line);
  return line;
};

/**
 * Sorties d'une zone, ou semblables à `sourceFile`, qui l'emporte, elle comprise : une seule règle pour la carte
 * (`useOutingSearch`) et la page qui les liste (lot 378). Celles que `filters` laisse et leur compte par famille ;
 * `null` sans rien à chercher. Se complète avec les traces lues.
 */
export const useFoundOutings = ({ traced, tracks, zone, sourceFile, filters }: {
  traced: readonly TracedOuting<LibrarySession>[];
  tracks: ReadonlyMap<string, OutingTrack>;
  zone: Zone | null;
  sourceFile: string | null;
  filters: OutingFilters;
}): OutingsView<LibrarySession> | null => {
  const nowMs = useNow();
  const sourceTrack = sourceFile === null ? undefined : tracks.get(sourceFile);
  /** Gardée tant que la sortie de départ est la même : seules les traces lues depuis sont comparées. */
  const isSimilar = useMemo(() => (sourceTrack ? similarTo(sourceTrack) : null), [sourceTrack]);

  /** Fichiers trouvés, filtres mis à part ; `null` sans rien à chercher. */
  const files = useMemo<ReadonlySet<string> | null>(() => {
    if (sourceFile !== null) {
      return new Set(traced.flatMap(({ file, family }) => {
        if (file === sourceFile) return [file];
        const track = hasSimilarOutings(family) ? tracks.get(file) : undefined;
        return track && isSimilar?.(track) ? [file] : [];
      }));
    }
    if (!zone) return null;
    const lines = traced.flatMap(({ file, startMs }) => {
      const track = tracks.get(file);
      return track ? [worldLineOf(file, startMs, track)] : [];
    });
    return new Set(outingsInZone(lines, zone));
  }, [sourceFile, isSimilar, zone, traced, tracks]);

  return useMemo(
    () => files && outingsView(traced.filter(({ file }) => files.has(file)), filters, nowMs),
    [files, traced, filters, nowMs]
  );
};
