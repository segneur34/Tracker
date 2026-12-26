import { useLayoutEffect, useRef, useState } from 'react';
import { chipsThatFit } from '../library/outingsView';

/** Un endroit de la carte des sorties, avec le nombre de ses sorties montrées. */
export interface PlaceChoice {
  id: string;
  name: string;
  count: number;
  active: boolean;
}

/** Rangées de pastilles au plus au bas de la carte d'un téléphone. */
const MAX_ROWS = 2;

const chipContent = ({ name, count }: PlaceChoice) => (
  <>
    <span className="outings-chip__name">{name}</span>
    <span className="num">{count}</span>
  </>
);

/**
 * Endroits de la carte des sorties sur un téléphone (lot 345) : des pastilles
 * au bas de la carte, deux rangées au plus. Au-delà, les plus fréquentés, plus
 * celui que l'on regarde ; « Tout voir », toujours là, montre les autres. La
 * place se mesure sur une rangée invisible, les mêmes pastilles une à une.
 */
function PlaceChips({ places, allActive, onChoose, onAll }: {
  places: readonly PlaceChoice[];
  allActive: boolean;
  onChoose: (id: string) => void;
  onAll: () => void;
}) {
  const ruler = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(places.length);
  const content = places.map(({ name, count }) => `${name} ${count}`).join('|');
  useLayoutEffect(() => {
    const row = ruler.current;
    if (!row) return undefined;
    const measure = (): void => {
      const widths = [...row.children].map((chip) => (chip as HTMLElement).offsetWidth);
      const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
      setFits(chipsThatFit(widths.slice(0, -1), widths.at(-1) ?? 0, row.clientWidth, gap, MAX_ROWS));
    };
    measure();
    // Écran tourné, police chargée.
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    for (const chip of row.children) observer.observe(chip);
    return () => observer.disconnect();
  }, [content]);
  const first = places.slice(0, fits);
  const current = places.find((p) => p.active);
  const shown = current && !first.includes(current) ? [...first.slice(0, -1), current] : first;
  return (
    <div className="outings-chips" role="group" aria-label="Endroits">
      <div className="outings-chips__ruler" ref={ruler} aria-hidden="true">
        {places.map((place) => <span key={place.id} className="outings-chip">{chipContent(place)}</span>)}
        <span className="outings-chip">Tout voir</span>
      </div>
      {shown.map((place) => (
        <button key={place.id} type="button" className="outings-chip" aria-pressed={place.active} onClick={() => onChoose(place.id)}>{chipContent(place)}</button>
      ))}
      <button type="button" className="outings-chip" aria-pressed={allActive} onClick={onAll}>Tout voir</button>
    </div>
  );
}

export default PlaceChips;
