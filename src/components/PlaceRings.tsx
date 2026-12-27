import { useMemo } from 'react';
import L from 'leaflet';
import { FAMILY_SHADES } from '../core/activities';
import { SPORT_FAMILIES } from '../core/sportProfiles';
import { ringSize, type PlaceCluster } from '../library/placeClusters';
import Marker from './map/Marker';

const RING_WIDTH = 8;
const SVG = 'http://www.w3.org/2000/svg';

/** Un arc par famille, le nombre au milieu, le nom dessous. Le nom est posé en texte, jamais en HTML. */
const ringElement = (name: string, count: number, byFamily: PlaceCluster['byFamily'], size: number): HTMLElement => {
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
  for (const [key, value] of Object.entries({ cx: middle, cy: middle, r: radius, class: 'outings-ring__disc' })) disc.setAttribute(key, String(value));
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
    for (const [key, value] of Object.entries(attributes)) arc.setAttribute(key, String(value));
    svg.append(arc);
    before += share;
  }
  const number = document.createElement('span');
  number.className = 'outings-ring__count num';
  number.style.height = `${size}px`;
  number.textContent = String(count);
  const label = document.createElement('span');
  label.className = 'outings-ring__name';
  label.textContent = name;
  element.append(svg, number, label);
  return element;
};

function Ring({ cluster, narrow, onChoose }: { cluster: PlaceCluster; narrow: boolean; onChoose: (cluster: PlaceCluster) => void }) {
  const { places: [{ name, center }], count, byFamily } = cluster;
  // Un endroit que rien ne touche garde son icône d'un zoom à l'autre.
  const icon = useMemo(() => {
    const size = ringSize(count, narrow);
    return L.divIcon({ html: ringElement(name, count, byFamily, size), className: 'outings-ring-icon', iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
  }, [name, count, byFamily, narrow]);
  const handlers = useMemo<L.LeafletEventHandlerFnMap>(() => ({
    click: () => onChoose(cluster),
    // Au clavier : Entrée, sur un anneau atteint par la tabulation.
    keypress: (e) => {
      if (e.originalEvent.key === 'Enter') onChoose(cluster);
    },
  }), [cluster, onChoose]);
  // Le temps d'un zoom, deux anneaux peuvent se chevaucher : le plus fréquenté au-dessus.
  return <Marker position={[center.lat, center.lon]} icon={icon} zIndexOffset={count * 100} eventHandlers={handlers} />;
}

/**
 * Endroits de la carte des sorties (lot 345), un anneau chacun, ou un seul pour
 * ceux qui se toucheraient (`clusterPlaces`) ; un toucher y mène.
 */
function PlaceRings({ clusters, narrow, onChoose }: { clusters: readonly PlaceCluster[]; narrow: boolean; onChoose: (cluster: PlaceCluster) => void }) {
  return clusters.map((cluster) => <Ring key={cluster.places[0].id} cluster={cluster} narrow={narrow} onChoose={onChoose} />);
}

export default PlaceRings;
