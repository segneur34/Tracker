import type { FormEvent } from 'react';
import type { PlanSearch as PlanSearchState } from '../../hooks/usePlanSearch';
import type { Place } from '../../planning/geocoding';
import Button from '../ui/Button';

/** Recherche d'un lieu au-dessus de la carte : le champ, son échec, celui de « Ma position », puis les lieux trouvés. */
export default function PlanSearch({ search: { query, setQuery, results, searching, searchError, search }, locateError, onChoose }: {
  search: PlanSearchState;
  /** Échec de « Ma position ». */
  locateError: string | null;
  onChoose: (place: Place) => void;
}) {
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void search();
  };
  return (
    <>
      <form className="plan-search" onSubmit={onSubmit}>
        <input
          type="search"
          className="ui-field"
          placeholder="Chercher un lieu : commune, sommet, refuge…"
          aria-label="Chercher un lieu"
          value={query}
          onChange={(e) => setQuery(e.target.value)} />
        <Button type="submit" disabled={searching || query.trim() === ''}>{searching ? 'Recherche…' : 'Chercher'}</Button>
      </form>
      {searchError && <div className="ui-alert ui-alert--warning">{searchError}</div>}
      {locateError && <div className="ui-alert ui-alert--warning">{locateError}</div>}
      {results && results.length > 0 && (
        <ul className="plan-results">
          {results.map((place, i) => (
            <li key={i}>
              <button type="button" onClick={() => onChoose(place)}>
                <strong>{place.label}</strong>
                {place.detail && <span>{place.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
