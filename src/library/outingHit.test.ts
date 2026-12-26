import { describe, expect, it } from 'vitest';
import { metersPerPixel } from '../core/displayConfig';
import type { LatLon } from '../core/types';
import { ORIGIN, at } from '../test/geo.fixture';
import { HIT_DEFAULTS, outingsUnder, worldLine } from './outingHit';

const ZOOM = 14;
/** Mètres d'un pixel de l'écran, à ce zoom et à cette latitude. */
const PX = metersPerPixel(ZOOM, ORIGIN.lat);

const line = (file: string, startMs: number, points: LatLon[]) => worldLine(file, startMs, Float64Array.from(points.flatMap((p) => [p.lat, p.lon])));
/** Trace est-ouest de 2 km, `northPx` pixels au nord de l'origine. */
const eastWest = (file: string, startMs: number, northPx: number) => line(file, startMs, [at(-1000, northPx * PX), at(1000, northPx * PX)]);
const under = (lines: ReturnType<typeof line>[], point: LatLon, kind: 'touch' | 'mouse' = 'touch') =>
  outingsUnder(lines, point.lat, point.lon, 2 ** ZOOM, HIT_DEFAULTS[kind]);

describe('traces sous le doigt', () => {
  it('trois traces : la plus proche d’abord ; aussi proches, la plus récente', () => {
    const lines = [eastWest('proche-ancienne', 1, 1), eastWest('loin', 3, 12), eastWest('proche-recente', 2, -2)];
    expect(under(lines, at(0, 0))).toEqual(['proche-recente', 'proche-ancienne', 'loin']);
    // À la souris, la cible est plus fine.
    expect(under(lines, at(0, 0), 'mouse')).toEqual(['proche-recente', 'proche-ancienne']);
  });

  it('entre deux points d’une trace, pas seulement sur eux ; au-delà de la tolérance, rien', () => {
    const lines = [eastWest('a', 1, 0)];
    expect(under(lines, at(500, 17 * PX))).toEqual(['a']);
    expect(under(lines, at(500, 20 * PX))).toEqual([]);
    expect(under(lines, at(1000 + 30 * PX, 0))).toEqual([]);
  });

  it('dans l’emprise d’une boucle mais loin de son trait, rien', () => {
    const loop = line('boucle', 1, [at(-500, -500), at(500, -500), at(500, 500), at(-500, 500), at(-500, -500)]);
    expect(under([loop], at(0, 0))).toEqual([]);
    expect(under([loop], at(500, 0))).toEqual(['boucle']);
  });

  it('la même cible à tous les zooms', () => {
    const [a] = [eastWest('a', 1, 0)];
    const point = at(0, 10 * PX);
    expect(outingsUnder([a], point.lat, point.lon, 2 ** ZOOM, HIT_DEFAULTS.touch)).toEqual(['a']);
    expect(outingsUnder([a], point.lat, point.lon, 2 ** (ZOOM + 1), HIT_DEFAULTS.touch)).toEqual([]);
    expect(outingsUnder([a], point.lat, point.lon, 2 ** (ZOOM - 3), HIT_DEFAULTS.mouse)).toEqual(['a']);
  });

  it('une trace vide n’est jamais touchée', () => {
    expect(under([line('vide', 1, [])], at(0, 0))).toEqual([]);
  });
});
