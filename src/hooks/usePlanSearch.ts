import { useEffect, useRef, useState } from 'react';
import { isAbortError } from '../planning/fetchJson';
import { searchPlaces, type Place } from '../planning/geocoding';
import type { Waypoint } from '../planning/route';
import { plainError } from '../platform/errorText';

export interface PlanSearch {
  /** Texte du champ. */
  query: string;
  setQuery: (query: string) => void;
  /** Lieux trouvés, montrés sous le champ ; `null` : liste fermée. */
  results: Place[] | null;
  closeResults: () => void;
  searching: boolean;
  searchError: string | null;
  /** Cherche le texte du champ. */
  search: () => Promise<void>;
}

/**
 * Recherche d'un lieu au-dessus de la carte de planification. `center` : le centre de la carte au moment de la demande,
 * pour les lieux proches d'abord. Le lieu choisi, lui, est à la page.
 */
export const usePlanSearch = (center: () => Waypoint | undefined): PlanSearch => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Une recherche en cours est abandonnée quand une autre part, ou en quittant la page : une réponse périmée ne remplace pas la dernière demande.
  const searchControl = useRef<AbortController | null>(null);
  useEffect(() => () => searchControl.current?.abort(), []);

  const search = async () => {
    const text = query.trim();
    if (text === '') return;
    searchControl.current?.abort();
    const controller = new AbortController();
    searchControl.current = controller;
    setSearching(true);
    setSearchError(null);
    try {
      const found = await searchPlaces(text, center(), controller.signal);
      if (controller.signal.aborted) return;
      setResults(found);
      if (found.length === 0) setSearchError('Aucun lieu trouvé.');
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setResults(null);
      setSearchError(plainError(err, 'Recherche impossible.'));
    } finally {
      if (searchControl.current === controller) setSearching(false);
    }
  };

  return { query, setQuery, results, closeResults: () => setResults(null), searching, searchError, search };
};
