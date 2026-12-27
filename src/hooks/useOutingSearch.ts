import { useCallback, useMemo, useState } from 'react';
import { worldLine, type WorldLine } from '../library/outingHit';
import { hasSimilarOutings, similarTo } from '../library/outingSimilarity';
import type { OutingTrack } from '../library/outingTrack';
import { outingsInZone, type Zone, type ZoneKind } from '../library/outingZone';
import { OUTING_FILTERS_DEFAULT, outingsView, type OutingFilters, type OutingsView, type TracedOuting } from '../library/outingsView';
import type { LibrarySession } from '../library/record';
import { useNow } from './useNow';

/**
 * Recherche sur la carte des sorties : la zone que l'on trace (lot 373), les sorties semblables à une autre (lot 374),
 * et la liste de résultats, d'où qu'elle vienne. L'état et les sorties trouvées ; la page tient la carte, son cadrage
 * et la touche retour.
 */

/** Vue de la carte, à rendre en fermant la liste. */
export interface MapView {
  lat: number;
  lon: number;
  zoom: number;
}

/** Liste ouverte. */
interface OpenResults {
  /** Sortie de départ (« celle-ci »), `null` pour les sorties d'une zone. */
  sourceFile: string | null;
  /** Filtres propres à la liste, `null` : ceux de la carte, que la liste partage. */
  filters: OutingFilters | null;
  before: MapView;
}

/** Gardé par la page pour le retour d'une analyse. */
export interface OutingSearchState {
  /** Mode tracé : le prochain trait pose une zone. */
  drawing: boolean;
  /** Forme choisie, retenue le temps de la page. */
  kind: ZoneKind;
  zone: Zone | null;
  results: OpenResults | null;
  /** Ligne choisie dans la liste, sa trace en relief. */
  selected: string | null;
}

const SEARCH_OFF: OutingSearchState = { drawing: false, kind: 'rect', zone: null, results: null, selected: null };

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

export interface OutingSearch {
  state: OutingSearchState;
  /** Filtres de la liste ouverte : ceux de la carte, ou les siens. */
  filters: OutingFilters;
  /** Sorties trouvées que les filtres laissent, et compte par famille ; `null` sans zone ni liste. Se complète avec les traces lues. */
  found: OutingsView<LibrarySession> | null;
  setFilters: (filters: OutingFilters) => void;
  /** Passe en mode tracé, sans zone. */
  draw: () => void;
  setKind: (kind: ZoneKind) => void;
  /** Pose la zone tracée, ou celle que ses poignées ont changée. */
  place: (zone: Zone) => void;
  /** Quitte le mode tracé et oublie la zone. */
  leaveZone: () => void;
  /** Ouvre la liste des sorties de la zone ; `before` : la vue à rendre en la fermant. */
  openResults: (before: MapView) => void;
  /**
   * Ouvre la liste des sorties semblables à `file`, toutes familles et depuis le début, à la place de la zone ou de la
   * liste ouverte, dont la vue à rendre est alors gardée.
   */
  openSimilar: (file: string, before: MapView) => void;
  /** Ferme la liste ; la zone reste posée. */
  closeResults: () => void;
  select: (file: string | null) => void;
}

/** `filters` et `onFilters` : ceux de la carte. `restored` : l'état gardé au départ vers une analyse. */
export const useOutingSearch = ({ traced, tracks, filters: mapFilters, onFilters, restored }: {
  traced: TracedOuting<LibrarySession>[];
  tracks: ReadonlyMap<string, OutingTrack>;
  filters: OutingFilters;
  onFilters: (filters: OutingFilters) => void;
  restored: OutingSearchState | null;
}): OutingSearch => {
  const [state, setState] = useState(restored ?? SEARCH_OFF);
  const nowMs = useNow();
  const { zone, results } = state;
  const sourceFile = results?.sourceFile ?? null;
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

  const own = results?.filters ?? null;
  const filters = own ?? mapFilters;
  const found = useMemo(
    () => files && outingsView(traced.filter(({ file }) => files.has(file)), filters, nowMs),
    [files, traced, filters, nowMs]
  );

  const setFilters = useCallback((next: OutingFilters): void => {
    if (own) setState((s) => ({ ...s, results: s.results && { ...s.results, filters: next } }));
    else onFilters(next);
  }, [own, onFilters]);
  const actions = useMemo(() => ({
    draw: () => setState((s) => ({ ...s, drawing: true, zone: null })),
    setKind: (kind: ZoneKind) => setState((s) => ({ ...s, kind })),
    place: (next: Zone) => setState((s) => ({ ...s, drawing: false, zone: next })),
    leaveZone: () => setState((s) => ({ ...s, drawing: false, zone: null })),
    openResults: (before: MapView) => setState((s) => ({ ...s, results: { sourceFile: null, filters: null, before }, selected: null })),
    openSimilar: (sourceFile: string, before: MapView) => setState((s) => ({
      ...s, drawing: false, zone: null, selected: null,
      results: { sourceFile, filters: OUTING_FILTERS_DEFAULT, before: s.results?.before ?? before },
    })),
    closeResults: () => setState((s) => ({ ...s, results: null, selected: null })),
    select: (file: string | null) => setState((s) => ({ ...s, selected: file })),
  }), []);

  return { state, filters, found, setFilters, ...actions };
};
