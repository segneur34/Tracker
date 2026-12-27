import { pointSegmentDistanceM } from '../core/geoPlane';
import type { WorldLine } from './outingHit';

/**
 * Zone tracée sur la carte des sorties (lot 373), et les sorties qui y passent. Tout est dans le plan de
 * `outingHit.ts`, en pixels du monde au zoom 0 : les traces y sont déjà projetées, et un carré ou un rond de l'écran y
 * reste un carré ou un rond à tous les zooms. Une trace réduite n'a que deux points sur une ligne droite : ce sont ses
 * segments qui sont cherchés, jamais ses seuls points. Pur.
 */

/** Forme de la zone ; le « carré » se tire librement, d'un coin à l'autre. */
export type ZoneKind = 'rect' | 'circle';

/**
 * Zone, par les deux points qui l'ont tracée et que ses poignées déplacent : deux coins opposés du carré, dans
 * n'importe quel sens ; le centre du rond, puis un point de son bord.
 */
export interface Zone {
  kind: ZoneKind;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface ZoneBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Rayon d'une zone ronde. */
const zoneRadius = ({ x0, y0, x1, y1 }: Zone): number => Math.hypot(x1 - x0, y1 - y0);

/** Emprise de la zone. */
export const zoneBounds = (zone: Zone): ZoneBounds => {
  const { kind, x0, y0, x1, y1 } = zone;
  if (kind === 'rect') return { minX: Math.min(x0, x1), minY: Math.min(y0, y1), maxX: Math.max(x0, x1), maxY: Math.max(y0, y1) };
  const radius = zoneRadius(zone);
  return { minX: x0 - radius, minY: y0 - radius, maxX: x0 + radius, maxY: y0 + radius };
};

/** Contour de la zone à dessiner : les coins du carré, ou `sides` points du rond. */
export const zoneOutline = (zone: Zone, sides: number): { x: number; y: number }[] => {
  const { kind, x0, y0, x1, y1 } = zone;
  if (kind === 'rect') return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const radius = zoneRadius(zone);
  return Array.from({ length: sides }, (_, i) => {
    const angle = (2 * Math.PI * i) / sides;
    return { x: x0 + radius * Math.cos(angle), y: y0 + radius * Math.sin(angle) };
  });
};

/** Zone dont la poignée `handle` est tirée au point `(x, y)` ; le centre d'un rond l'emmène en entier. */
export const zoneWithHandle = (zone: Zone, handle: 0 | 1, x: number, y: number): Zone => {
  if (handle === 1) return { ...zone, x1: x, y1: y };
  if (zone.kind === 'rect') return { ...zone, x0: x, y0: y };
  return { ...zone, x0: x, y0: y, x1: zone.x1 + x - zone.x0, y1: zone.y1 + y - zone.y0 };
};

/** Le segment de `(ax, ay)` à `(bx, by)` passe-t-il dans le rectangle ? (Liang-Barsky) */
const segmentInRect = (ax: number, ay: number, bx: number, by: number, { minX, minY, maxX, maxY }: ZoneBounds): boolean => {
  /** Part du segment, de 0 à 1, encore dans le rectangle. */
  let from = 0;
  let to = 1;
  for (const [start, delta, low, high] of [[ax, bx - ax, minX, maxX], [ay, by - ay, minY, maxY]]) {
    if (delta === 0) {
      if (start < low || start > high) return false;
      continue;
    }
    const enter = ((delta > 0 ? low : high) - start) / delta;
    const leave = ((delta > 0 ? high : low) - start) / delta;
    from = Math.max(from, enter);
    to = Math.min(to, leave);
    if (from > to) return false;
  }
  return true;
};

/** Fichiers des traces qui passent dans la zone, bord compris, dans l'ordre reçu. Une trace d'un seul point compte pour ce point. */
export const outingsInZone = (lines: readonly WorldLine[], zone: Zone): string[] => {
  const bounds = zoneBounds(zone);
  const radius = zoneRadius(zone);
  const center = { x: zone.x0, y: zone.y0 };
  return lines.filter(({ world, minX, minY, maxX, maxY }) => {
    if (minX > bounds.maxX || maxX < bounds.minX || minY > bounds.maxY || maxY < bounds.minY) return false;
    for (let i = 0; i + 1 < world.length; i += 2) {
      const next = Math.min(i + 2, world.length - 2);
      const crosses = zone.kind === 'rect'
        ? segmentInRect(world[i], world[i + 1], world[next], world[next + 1], bounds)
        : pointSegmentDistanceM(center, { x: world[i], y: world[i + 1] }, { x: world[next], y: world[next + 1] }) <= radius;
      if (crosses) return true;
    }
    return false;
  }).map(({ file }) => file);
};
