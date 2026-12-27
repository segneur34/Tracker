import { describe, expect, it } from 'vitest';
import { worldPx } from '../core/shareImage';
import type { LatLon } from '../core/types';
import { at, fixesAlong } from '../test/geo.fixture';
import { worldLine } from './outingHit';
import { decodeOutingTrack, encodeOutingTrack, reduceOutingTrack } from './outingTrack';
import { outingsInZone, zoneBounds, zoneOutline, zoneWithHandle, type Zone, type ZoneKind } from './outingZone';

const line = (file: string, points: LatLon[]) => worldLine(file, 0, Float64Array.from(points.flatMap((p) => [p.lat, p.lon])));
const xy = (east: number, north: number) => {
  const p = at(east, north);
  return worldPx(p.lat, p.lon, 0);
};
/** Zone tirée de `(e0, n0)` à `(e1, n1)`, en mètres autour de l'origine. */
const zone = (kind: ZoneKind, [e0, n0]: [number, number], [e1, n1]: [number, number]): Zone => {
  const a = xy(e0, n0);
  const b = xy(e1, n1);
  return { kind, x0: a.x, y0: a.y, x1: b.x, y1: b.y };
};
const rect = (from: [number, number], to: [number, number]) => zone('rect', from, to);
/** Rond de `radiusM` autour de `(east, north)`. */
const circle = ([east, north]: [number, number], radiusM: number) => zone('circle', [east, north], [east + radiusM, north]);
const passes = (points: LatLon[], z: Zone) => outingsInZone([line('a', points)], z).length === 1;

describe('sorties qui passent dans une zone', () => {
  it('une ligne droite de deux points traverse la zone sans aucun point dedans', () => {
    const straight = [at(-2000, 30), at(2000, 30)];
    expect(passes(straight, rect([-100, -100], [100, 100]))).toBe(true);
    expect(passes(straight, circle([0, 0], 100))).toBe(true);
    // En diagonale : l'emprise de la trace couvre la zone, son trait passe à côté.
    const diagonal = [at(-1000, -1000), at(1000, 1000)];
    expect(passes(diagonal, rect([400, -600], [600, -400]))).toBe(false);
    expect(passes(diagonal, circle([500, -500], 100))).toBe(false);
    expect(passes(diagonal, rect([400, 300], [600, 500]))).toBe(true);
  });

  it('toute la trace dans la zone ; la zone dans une boucle, loin de son trait', () => {
    const loop = [at(-50, -50), at(50, -50), at(50, 50), at(-50, 50), at(-50, -50)];
    expect(passes(loop, rect([-200, -200], [200, 200]))).toBe(true);
    expect(passes(loop, circle([0, 0], 200))).toBe(true);
    expect(passes(loop, rect([-20, -20], [20, 20]))).toBe(false);
    expect(passes(loop, circle([0, 0], 20))).toBe(false);
  });

  it('à 5 m du bord, dehors puis dedans', () => {
    for (const [northM, inside] of [[105, false], [95, true]] as const) {
      const tangent = [at(-1000, northM), at(1000, northM)];
      expect(passes(tangent, rect([-100, -100], [100, 100]))).toBe(inside);
      expect(passes(tangent, circle([0, 0], 100))).toBe(inside);
    }
  });

  it('un coin du carré est dans la zone, pas dans le rond qu’il entoure', () => {
    const corner = [at(60, 120), at(120, 60)];
    const square = rect([-100, -100], [100, 100]);
    expect(passes(corner, square)).toBe(true);
    expect(passes(corner, circle([0, 0], 100))).toBe(false);
    expect(passes([at(90, 120), at(120, 90)], square)).toBe(false);
  });

  it('un carré tiré dans les quatre sens donne la même zone', () => {
    const near = [at(-1000, 80), at(1000, 80)];
    const far = [at(-1000, 120), at(1000, 120)];
    for (const [from, to] of [[[-100, -100], [100, 100]], [[100, 100], [-100, -100]], [[-100, 100], [100, -100]], [[100, -100], [-100, 100]]] as [[number, number], [number, number]][]) {
      expect(passes(near, rect(from, to))).toBe(true);
      expect(passes(far, rect(from, to))).toBe(false);
    }
  });

  it('une trace réduite à un point compte pour ce point, une trace vide jamais', () => {
    expect(passes([at(10, 10)], rect([0, 0], [20, 20]))).toBe(true);
    expect(passes([at(10, 10)], circle([0, 0], 20))).toBe(true);
    expect(passes([at(30, 10)], rect([0, 0], [20, 20]))).toBe(false);
    expect(passes([], rect([0, 0], [20, 20]))).toBe(false);
  });

  it('garde l’ordre reçu', () => {
    const through = [at(-1000, 0), at(1000, 0)];
    const lines = [line('b', through), line('loin', [at(-1000, 900), at(1000, 900)]), line('a', through)];
    expect(outingsInZone(lines, circle([0, 0], 50))).toEqual(['b', 'a']);
  });

  it('même réponse sur la trace d’origine et sur la trace gardée, à 5 m près du bord', () => {
    // Boucle qui ondule, un point tous les 3 m (1 Hz à pied), puis réduite et codée comme sur l'appareil.
    const vertices = Array.from({ length: 181 }, (_, i): [number, number] => {
      const a = (2 * Math.PI * i) / 180;
      const r = 600 * (1 + 0.2 * Math.sin(5 * a)) + 4 * Math.sin(37 * a);
      return [r * Math.cos(a), r * Math.sin(a)];
    });
    const original = fixesAlong(vertices, 3);
    const kept = worldLine('a', 0, decodeOutingTrack(encodeOutingTrack(reduceOutingTrack(original))));
    expect(kept.world.length).toBeLessThan(original.length);
    let compared = 0;
    for (let east = -800; east <= 800; east += 37) {
      for (let north = -800; north <= 800; north += 41) {
        for (const make of [(half: number) => rect([east - half, north - half], [east + half, north + half]), (half: number) => circle([east, north], half)]) {
          const sure = passes(original, make(20));
          // Près du bord, les 3 m de la réduction peuvent changer la réponse : ni comptée dedans, ni dehors.
          if (passes(original, make(25)) !== sure || passes(original, make(15)) !== sure) continue;
          expect(outingsInZone([kept], make(20)).length === 1).toBe(sure);
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(3000);
  });
});

describe('forme de la zone', () => {
  it('emprise et contour d’un carré et d’un rond', () => {
    expect(zoneBounds({ kind: 'rect', x0: 5, y0: 1, x1: 2, y1: 3 })).toEqual({ minX: 2, minY: 1, maxX: 5, maxY: 3 });
    const round: Zone = { kind: 'circle', x0: 10, y0: 10, x1: 13, y1: 14 };
    expect(zoneBounds(round)).toEqual({ minX: 5, minY: 5, maxX: 15, maxY: 15 });
    const outline = zoneOutline(round, 72);
    expect(outline).toHaveLength(72);
    for (const { x, y } of outline) expect(Math.hypot(x - 10, y - 10)).toBeCloseTo(5, 9);
    expect(zoneOutline({ kind: 'rect', x0: 0, y0: 0, x1: 2, y1: 1 }, 72)).toHaveLength(4);
  });

  it('les poignées : un coin bouge seul, le centre emmène le rond, le bord change son rayon', () => {
    const square: Zone = { kind: 'rect', x0: 0, y0: 0, x1: 4, y1: 4 };
    expect(zoneWithHandle(square, 0, 1, 2)).toEqual({ ...square, x0: 1, y0: 2 });
    expect(zoneWithHandle(square, 1, 6, 7)).toEqual({ ...square, x1: 6, y1: 7 });
    const round: Zone = { kind: 'circle', x0: 0, y0: 0, x1: 3, y1: 4 };
    expect(zoneWithHandle(round, 0, 10, 20)).toEqual({ kind: 'circle', x0: 10, y0: 20, x1: 13, y1: 24 });
    expect(zoneWithHandle(round, 1, 0, 2)).toEqual({ ...round, x1: 0, y1: 2 });
  });
});
