import { pointSegmentDistanceM } from '../core/geoPlane';
import { worldPx } from '../core/shareImage';
import type { OutingTrack } from './outingTrack';

/**
 * Traces de la carte des sorties dans le plan des tuiles, et celles qui passent
 * sous le doigt (lot 345). Une trace y est projetée une fois, en pixels du
 * monde au zoom 0 : à tout autre zoom, le pixel vaut ce point fois l'échelle.
 * Pur.
 */

export interface WorldLine {
  file: string;
  startMs: number;
  /** Abscisse puis ordonnée de chaque point, à plat, en pixels du monde au zoom 0. */
  world: Float64Array;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Trace projetée, avec son emprise. */
export const worldLine = (file: string, startMs: number, track: OutingTrack): WorldLine => {
  const world = new Float64Array(track.length);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < track.length; i += 2) {
    const { x, y } = worldPx(track[i], track[i + 1], 0);
    world[i] = x;
    world[i + 1] = y;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { file, startMs, world, minX, minY, maxX, maxY };
};

export interface HitOptions {
  /** Distance au plus du toucher à une trace, en pixels de l'écran. */
  tolerancePx: number;
  /** Deux traces à moins d'un pas l'une de l'autre sont aussi proches : la plus récente passe devant. */
  stepPx: number;
}

/** Au doigt, une cible large ; à la souris, une cible fine. */
export const HIT_DEFAULTS: Record<'touch' | 'mouse', HitOptions> = {
  touch: { tolerancePx: 18, stepPx: 4 },
  mouse: { tolerancePx: 8, stepPx: 4 },
};

/** Distance d'un point à une trace, dans son plan ; s'arrête dès qu'elle est nulle. */
const lineDistance = ({ world }: WorldLine, point: { x: number; y: number }): number => {
  let best = Infinity;
  const at = (i: number) => ({ x: world[i], y: world[i + 1] });
  for (let i = 0; i + 1 < world.length && best > 0; i += 2) {
    best = Math.min(best, pointSegmentDistanceM(point, at(i), at(Math.min(i + 2, world.length - 2))));
  }
  return best;
};

/**
 * Fichiers des traces qui passent sous un toucher au point `(lat, lon)`, à l'échelle `scale` (2 puissance zoom) : la
 * plus proche d'abord, par pas de `stepPx`, puis la plus récente.
 */
export const outingsUnder = (lines: readonly WorldLine[], lat: number, lon: number, scale: number, { tolerancePx, stepPx }: HitOptions): string[] => {
  const point = worldPx(lat, lon, 0);
  const reach = tolerancePx / scale;
  const found: { line: WorldLine; step: number }[] = [];
  for (const line of lines) {
    if (point.x < line.minX - reach || point.x > line.maxX + reach || point.y < line.minY - reach || point.y > line.maxY + reach) continue;
    const distancePx = lineDistance(line, point) * scale;
    if (distancePx <= tolerancePx) found.push({ line, step: Math.floor(distancePx / stepPx) });
  }
  return found
    .sort((a, b) => a.step - b.step || b.line.startMs - a.line.startMs || (a.line.file < b.line.file ? -1 : 1))
    .map(({ line }) => line.file);
};
