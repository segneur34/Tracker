import { useCallback, useMemo, useState } from 'react';
import type { OutingSelection } from '../library/outingSelection';
import type { OutingTrack } from '../library/outingTrack';
import type { Zone, ZoneKind } from '../library/outingZone';
import { OUTING_FILTERS_DEFAULT, type OutingFilters, type OutingsView, type TracedOuting } from '../library/outingsView';
import type { LibrarySession } from '../library/record';
import { useFoundOutings } from './useFoundOutings';

/**
 * Recherche sur la carte des sorties : la zone que l'on trace (lot 373), les sorties semblables à une autre (lot 374),
 * et la liste de résultats, d'où qu'elle vienne. L'état et les sorties trouvées ; la page tient la carte, son cadrage
 * et la touche retour. La liste s'ouvre avec la page, par son adresse (`searchOn`, lot 378).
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
  /** `null` : la carte n'était pas ouverte avant, elle reste où elle est. */
  before: MapView | null;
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

/**
 * Liste ouverte sur une sélection : la zone, avec les filtres de la carte, ou les semblables d'une sortie, toutes
 * familles et depuis le début, sans zone.
 */
export const searchOn = (selection: OutingSelection, before: MapView | null): OutingSearchState =>
  selection.kind === 'zone'
    ? { ...SEARCH_OFF, kind: selection.zone.kind, zone: selection.zone, results: { sourceFile: null, filters: null, before } }
    : { ...SEARCH_OFF, results: { sourceFile: selection.file, filters: OUTING_FILTERS_DEFAULT, before } };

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
  /** Ferme la liste ; la zone reste posée. */
  closeResults: () => void;
  select: (file: string | null) => void;
}

/** `filters` et `onFilters` : ceux de la carte. `initial` : l'état gardé au départ vers une autre page, ou celui de `searchOn`. */
export const useOutingSearch = ({ traced, tracks, filters: mapFilters, onFilters, initial }: {
  traced: TracedOuting<LibrarySession>[];
  tracks: ReadonlyMap<string, OutingTrack>;
  filters: OutingFilters;
  onFilters: (filters: OutingFilters) => void;
  initial: OutingSearchState | null;
}): OutingSearch => {
  const [state, setState] = useState(initial ?? SEARCH_OFF);
  const { zone, results } = state;
  const own = results?.filters ?? null;
  const filters = own ?? mapFilters;
  const found = useFoundOutings({ traced, tracks, zone, sourceFile: results?.sourceFile ?? null, filters });

  const setFilters = useCallback((next: OutingFilters): void => {
    if (own) setState((s) => ({ ...s, results: s.results && { ...s.results, filters: next } }));
    else onFilters(next);
  }, [own, onFilters]);
  const actions = useMemo(() => ({
    draw: () => setState((s) => ({ ...s, drawing: true, zone: null })),
    setKind: (kind: ZoneKind) => setState((s) => ({ ...s, kind })),
    place: (next: Zone) => setState((s) => ({ ...s, drawing: false, zone: next })),
    leaveZone: () => setState((s) => ({ ...s, drawing: false, zone: null })),
    closeResults: () => setState((s) => ({ ...s, results: null, selected: null })),
    select: (file: string | null) => setState((s) => ({ ...s, selected: file })),
  }), []);

  return { state, filters, found, setFilters, ...actions };
};
