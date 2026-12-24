import { describe, expect, it } from 'vitest';
import { buildCumulativeTrack } from '../core/sessionStats';
import { getSportProfile } from '../core/sportProfiles';
import type { TrackPoint } from '../core/types';
import { knotsToMs } from '../core/units';
import { eastwardTrack } from '../test/track.fixture';
import { flightGapSummary, flightGaps, longestFlightGaps } from './flightGaps';
import { sailingFlights } from './sailingStats';

const wing = getSportProfile('wingfoil');

/** Vols à 15 nœuds sur les intervalles donnés (en secondes), 3 nœuds ailleurs, 400 s à `hz`. */
const outing = (hz: number, flying: [number, number][]): TrackPoint[] =>
  eastwardTrack(Array.from({ length: 400 * hz + 1 }, (_, k) => knotsToMs(flying.some(([from, to]) => k / hz > from && k / hz <= to) ? 15 : 3)), 1 / hz);
const flightsOf = (track: TrackPoint[]) => sailingFlights(track, buildCumulativeTrack(track), wing, 8, 10);

describe.each([1, 5])('trous entre les vols, à %d Hz', (hz) => {
  it('trois vols, deux trous : médiane et total ; un vol trop court pour être listé fait partie du trou', () => {
    const track = outing(hz, [[20, 80], [120, 180], [230, 235], [280, 340]]);
    const gaps = flightGaps(track, flightsOf(track));
    expect(gaps.map((g) => g.n)).toEqual([1, 2]);
    expect(gaps[0].durationS).toBeCloseTo(40, 6);
    expect(gaps[1].durationS).toBeCloseTo(100, 6);
    expect(gaps[1].startMs).toBe(track[gaps[1].start].timeMs);
    const summary = flightGapSummary(gaps)!;
    expect(summary.typicalS).toBeCloseTo(70, 6);
    expect(summary.totalS).toBeCloseTo(140, 6);
    expect(longestFlightGaps(gaps, 3).map((g) => g.n)).toEqual([2, 1]);
    expect(longestFlightGaps(gaps, 1)).toEqual([gaps[1]]);
  });

  it('une pause de l\'enregistrement est ôtée du trou, qui reste compté', () => {
    const track = outing(hz, [[20, 80], [120, 180]]);
    // 5 min de pause à 100 s : les points d'après sont décalés d'autant.
    const at = 100 * hz;
    const paused = track.map((p, k) => (k < at ? p : { ...p, timeMs: p.timeMs + 300_000, ...(k === at ? { segmentStart: true as const } : {}) }));
    const gaps = flightGaps(paused, flightsOf(paused));
    expect(gaps).toHaveLength(1);
    // Le pas qui enjambe la pause ne compte pas.
    expect(gaps[0].durationS).toBeCloseTo(40 - 1 / hz, 6);
  });
});

it('un seul vol, ou aucun : rien à dire', () => {
  for (const flying of [[], [[20, 80]]] as [number, number][][]) {
    const track = outing(1, flying);
    expect(flightGapSummary(flightGaps(track, flightsOf(track)))).toBeNull();
  }
});

it('deux vols que seule une pause sépare : pas de trou', () => {
  const track = outing(1, [[20, 180]]).map((p, k) => (k < 100 ? p : { ...p, timeMs: p.timeMs + 60_000, ...(k === 100 ? { segmentStart: true as const } : {}) }));
  const flights = [{ start: 20, end: 99 }, { start: 100, end: 180 }].map((r, k) => ({ n: k + 1, ...r, startMs: 0, endMs: 0, durationS: 80, distanceM: 600 }));
  expect(flightGaps(track, flights)).toEqual([]);
});
