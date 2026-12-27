import { worldPx } from '../core/shareImage';
import type { SportFamily } from '../core/sportProfiles';
import type { OutingPlace } from './outingPlaces';

/**
 * Anneaux de la carte des sorties qui se toucheraient à l'écran, fondus en un
 * seul avec le total (lot 371). Le plus fréquenté absorbe ses voisins, grossit,
 * recommence ; puis le suivant ; puis tout le tour tant qu'une fusion a eu lieu.
 * Les distances sont en pixels du monde au zoom de la carte, jamais de l'écran :
 * glisser la carte ne change pas les groupes. Pur ; le résultat ne dépend pas
 * de l'ordre des anneaux reçus.
 */

/** Un endroit et ses sorties montrées, par famille. */
export interface PlaceRing {
  place: OutingPlace;
  count: number;
  byFamily: Partial<Record<SportFamily, number>>;
  /** Départ de la plus récente de ses sorties montrées. */
  lastMs: number;
}

/** Un anneau de la carte : un endroit, ou plusieurs fondus. */
export interface PlaceCluster {
  /** Endroits, du plus au moins fréquenté : l'anneau est au centre et sous le nom du premier. */
  places: OutingPlace[];
  count: number;
  byFamily: Partial<Record<SportFamily, number>>;
}

export interface PlaceClusterOptions {
  /** Diamètre de l'anneau d'un nombre de sorties, en pixels. */
  diameterPx: (count: number) => number;
  /** Largeur du nom écrit sous un anneau et centré sur lui, en pixels. */
  nameWidthPx: (name: string) => number;
  /** Hauteur du nom, avec son écart à l'anneau, en pixels. */
  nameHeightPx: number;
  /** Vide au moins entre deux anneaux, et entre un anneau et le nom d'un autre, en pixels. */
  gapPx: number;
}

/** Diamètres, en pixels, et nombre de sorties du plus grand. */
const RING_SIZE = { min: 52, max: 98, narrowMax: 82, fullCount: 200 } as const;

/** Diamètre d'un anneau, en pixels : du plus petit au plus grand selon la racine du nombre, comme une surface. */
export const ringSize = (count: number, narrow: boolean): number => {
  const max = narrow ? RING_SIZE.narrowMax : RING_SIZE.max;
  return Math.round(RING_SIZE.min + (max - RING_SIZE.min) * Math.sqrt(Math.min(1, count / RING_SIZE.fullCount)));
};

/** Nom sous un anneau (`.outings-ring__name`) : largeur au plus et ligne de son style ; une lettre, estimée large. */
const RING_NAME = { maxWidthPx: 160, letterPx: 10, heightPx: 25 } as const;

/** Mesures des anneaux tels que la carte les dessine. */
export const ringClusterOptions = (narrow: boolean): PlaceClusterOptions => ({
  diameterPx: (count) => ringSize(count, narrow),
  nameWidthPx: (name) => Math.min(RING_NAME.maxWidthPx, name.length * RING_NAME.letterPx),
  nameHeightPx: RING_NAME.heightPx,
  gapPx: 4,
});

/** Du plus au moins fréquenté ; à égalité, le plus récemment fréquenté, puis par nom de fichier. */
const byFrequency = (a: PlaceRing, b: PlaceRing): number =>
  b.count - a.count || b.lastMs - a.lastMs || (a.place.id < b.place.id ? -1 : a.place.id > b.place.id ? 1 : 0);

interface Group {
  /** Du plus au moins fréquenté. */
  rings: PlaceRing[];
  count: number;
  x: number;
  y: number;
  radius: number;
  nameHalfWidth: number;
}

/** Groupes à montrer à ce zoom, du plus au moins fréquenté ; un anneau que rien ne touche reste tel quel. */
export const clusterPlaces = (rings: readonly PlaceRing[], zoom: number, { diameterPx, nameWidthPx, nameHeightPx, gapPx }: PlaceClusterOptions): PlaceCluster[] => {
  const groupOf = (members: PlaceRing[]): Group => {
    const sorted = [...members].sort(byFrequency);
    const { center, name } = sorted[0].place;
    const count = sorted.reduce((sum, ring) => sum + ring.count, 0);
    return { rings: sorted, count, ...worldPx(center.lat, center.lon, zoom), radius: diameterPx(count) / 2, nameHalfWidth: nameWidthPx(name) / 2 };
  };
  /** L'anneau de `other` atteint le nom de `named` : distance d'un centre à un rectangle. */
  const reachesName = (other: Group, named: Group): boolean => {
    const top = named.y + named.radius;
    const dx = Math.max(0, Math.abs(other.x - named.x) - named.nameHalfWidth);
    const dy = Math.max(0, top - other.y, other.y - top - nameHeightPx);
    return Math.hypot(dx, dy) < other.radius + gapPx;
  };
  const touch = (a: Group, b: Group): boolean =>
    Math.hypot(a.x - b.x, a.y - b.y) < a.radius + b.radius + gapPx || reachesName(a, b) || reachesName(b, a);

  const groups = rings.map((ring) => groupOf([ring]));
  const byCount = (a: Group, b: Group): number => b.count - a.count || byFrequency(a.rings[0], b.rings[0]);
  // Chaque fusion retire un groupe : la boucle finit, et son dernier tour a vu toutes les paires sans contact.
  for (let merged = true; merged;) {
    merged = false;
    groups.sort(byCount);
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length;) {
        if (!touch(groups[i], groups[j])) {
          j++;
          continue;
        }
        groups[i] = groupOf([...groups[i].rings, ...groups[j].rings]);
        groups.splice(j, 1);
        merged = true;
        // Il a grossi : ceux déjà vus peuvent le toucher.
        j = i + 1;
      }
    }
  }
  return groups.map(({ rings: members, count }) => {
    const places = members.map((ring) => ring.place);
    if (members.length === 1) return { places, count, byFamily: members[0].byFamily };
    const byFamily: PlaceCluster['byFamily'] = {};
    for (const ring of members) {
      for (const [family, n] of Object.entries(ring.byFamily) as [SportFamily, number][]) byFamily[family] = (byFamily[family] ?? 0) + n;
    }
    return { places, count, byFamily };
  });
};
