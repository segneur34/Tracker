import { describe, expect, it } from 'vitest';
import { buildGpx } from '../recording/gpxWriter';
import { comparableWatchTexts, watchTracesToCompare, wristDistanceM } from './watchComparison';
import { watchTraceName } from './watchTraces';

const T0 = Date.UTC(2026, 11, 13, 9, 0, 0);
const MIN = 60_000;
const span = (fromMin: number, toMin: number) => ({ startMs: T0 + fromMin * MIN, endMs: T0 + toMin * MIN });
const trace = (fromMin: number, toMin: number) => ({ ...span(fromMin, toMin), name: watchTraceName(span(fromMin, toMin)) });

/** GPX de la montre tel que Tracker le range : un point par seconde ronde, sans cap. */
const watchGpx = (watchDistanceM?: number): string =>
  buildGpx([Array.from({ length: 20 }, (_, i) => ({ timeMs: T0 + i * 1000, lat: 43.6, lon: 3.8 + i * 1e-5 }))], { name: 'Course', sport: 'running', watchDistanceM });

describe('watchTracesToCompare', () => {
  it('prend la trace qui recouvre la session', () => {
    expect(watchTracesToCompare(span(0, 60), [trace(-1, 61), trace(300, 360)], 60)).toEqual([trace(-1, 61)]);
  });

  it('ne prend rien quand le temps commun est trop court, ou sans trace', () => {
    expect(watchTracesToCompare(span(0, 60), [], 60)).toEqual([]);
    expect(watchTracesToCompare(span(0, 60), [trace(-1, 61)], 61 * 60)).toEqual([]);
    expect(watchTracesToCompare(span(0, 60), [trace(120, 180)], 60)).toEqual([]);
  });

  it('additionne plusieurs traces d\'une même sortie, rendues dans l\'ordre du temps', () => {
    const [first, second] = [trace(0, 25), trace(30, 60)];
    expect(watchTracesToCompare(span(0, 60), [second, first], 50 * 60)).toEqual([first, second]);
  });
});

describe('comparableWatchTexts', () => {
  it('garde les traces d\'une montre', () => {
    const gpx = watchGpx();
    expect(comparableWatchTexts([gpx, null])).toEqual({ gpx: [gpx], problem: null });
  });

  it('dit pourquoi il n\'y a rien à comparer : trace disparue, ou d\'une autre origine', () => {
    expect(comparableWatchTexts([null]).problem).toBe('absente');
    expect(comparableWatchTexts([]).problem).toBe('absente');
    expect(comparableWatchTexts([watchGpx().replace('creator="Tracker"', 'creator="StravaGPX"')])).toEqual({ gpx: [], problem: 'douteuse' });
  });
});

describe('wristDistanceM', () => {
  it('additionne les traces, et se tait si l\'une ne la porte pas', () => {
    expect(wristDistanceM([watchGpx(6370)])).toBe(6370);
    expect(wristDistanceM([watchGpx(6000), watchGpx(370)])).toBe(6370);
    expect(wristDistanceM([watchGpx(6000), watchGpx()])).toBeNull();
    expect(wristDistanceM([])).toBeNull();
  });
});
