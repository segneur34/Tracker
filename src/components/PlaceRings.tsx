import { useMemo } from 'react';
import L from 'leaflet';
import { FAMILY_SHADES } from '../core/activities';
import { SPORT_FAMILIES, type SportFamily } from '../core/sportProfiles';
import type { OutingPlace } from '../library/outingPlaces';
import Marker from './map/Marker';

/** Un endroit et ses sorties montrées, par famille. */
export interface PlaceRing {
  place: OutingPlace;
  count: number;
  byFamily: Partial<Record<SportFamily, number>>;
}

/** Diamètre d'un anneau, en pixels : du plus petit au plus grand selon la racine du nombre, comme une surface. */
const RING_SIZE = { min: 52, max: 98, narrowMax: 82, fullCount: 200 } as const;
const RING_WIDTH = 8;
const SVG = 'http://www.w3.org/2000/svg';

const ringSize = (count: number, narrow: boolean): number => {
  const max = narrow ? RING_SIZE.narrowMax : RING_SIZE.max;
  return Math.round(RING_SIZE.min + (max - RING_SIZE.min) * Math.sqrt(Math.min(1, count / RING_SIZE.fullCount)));
};

/** Anneau d'un endroit : un arc par famille, le nombre au milieu, le nom dessous. Le nom est posé en texte, jamais en HTML. */
const ringElement = ({ place, count, byFamily }: PlaceRing, size: number): HTMLElement => {
  const element = document.createElement('div');
  element.className = 'outings-ring';
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  const middle = size / 2;
  const radius = middle - RING_WIDTH / 2;
  const disc = document.createElementNS(SVG, 'circle');
  for (const [name, value] of Object.entries({ cx: middle, cy: middle, r: radius, class: 'outings-ring__disc' })) disc.setAttribute(name, String(value));
  svg.append(disc);
  const length = 2 * Math.PI * radius;
  let before = 0;
  for (const family of SPORT_FAMILIES) {
    const share = (byFamily[family] ?? 0) / count;
    if (share === 0) continue;
    const arc = document.createElementNS(SVG, 'circle');
    const attributes = {
      cx: middle, cy: middle, r: radius, fill: 'none', stroke: FAMILY_SHADES[family][0], 'stroke-width': RING_WIDTH,
      // Le premier arc part du haut, dans le sens des aiguilles.
      'stroke-dasharray': `${share * length} ${length}`, 'stroke-dashoffset': -before * length, transform: `rotate(-90 ${middle} ${middle})`,
    };
    for (const [name, value] of Object.entries(attributes)) arc.setAttribute(name, String(value));
    svg.append(arc);
    before += share;
  }
  const number = document.createElement('span');
  number.className = 'outings-ring__count num';
  number.style.height = `${size}px`;
  number.textContent = String(count);
  const label = document.createElement('span');
  label.className = 'outings-ring__name';
  label.textContent = place.name;
  element.append(svg, number, label);
  return element;
};

function Ring({ ring, narrow, onChoose }: { ring: PlaceRing; narrow: boolean; onChoose: (place: OutingPlace) => void }) {
  const { place, count } = ring;
  const icon = useMemo(() => {
    const size = ringSize(ring.count, narrow);
    return L.divIcon({ html: ringElement(ring, size), className: 'outings-ring-icon', iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
  }, [ring, narrow]);
  const handlers = useMemo<L.LeafletEventHandlerFnMap>(() => ({
    click: () => onChoose(place),
    // Au clavier : Entrée, sur un anneau atteint par la tabulation.
    keypress: (e) => {
      if (e.originalEvent.key === 'Enter') onChoose(place);
    },
  }), [place, onChoose]);
  // Deux anneaux qui se chevauchent : le plus fréquenté au-dessus.
  return <Marker position={[place.center.lat, place.center.lon]} icon={icon} zIndexOffset={count * 100} eventHandlers={handlers} />;
}

/** Endroits de la carte des sorties (lot 345), un anneau chacun ; un toucher y mène. */
function PlaceRings({ rings, narrow, onChoose }: { rings: readonly PlaceRing[]; narrow: boolean; onChoose: (place: OutingPlace) => void }) {
  return rings.map((ring) => <Ring key={ring.place.id} ring={ring} narrow={narrow} onChoose={onChoose} />);
}

export default PlaceRings;
