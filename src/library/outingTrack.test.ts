import { describe, expect, it } from 'vitest';
import { distanceToSegmentM } from '../core/geoPlane';
import type { LatLon } from '../core/types';
import { T0, at, fixesAlong } from '../test/geo.fixture';
import {
  OUTING_TRACK_DEFAULTS, OUTING_TRACK_VERSION, decodeOutingTrack, encodeOutingTrack, outingFingerprint, outingTrackFromGpx, parseOutingDocument,
  reduceOutingTrack, type OutingTrack,
} from './outingTrack';

/** Bords de voile de 400 m, à 5 m/s. */
const VERTICES: [number, number][] = [[0, 0], [280, 280], [560, 0], [840, 280], [1120, 0]];

const gpxOf = (points: LatLon[], hz: number): string => {
  const rows = points.map((p, i) =>
    `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}"><time>${new Date(T0 + (i * 1000) / hz).toISOString()}</time></trkpt>`);
  return `<?xml version="1.0"?><gpx version="1.1" creator="test"><trk><trkseg>${rows.join('')}</trkseg></trk></gpx>`;
};

const pointsOf = (track: OutingTrack): LatLon[] => Array.from({ length: track.length / 2 }, (_, i) => ({ lat: track[2 * i], lon: track[2 * i + 1] }));

/** Plus grand écart des points de `a` au tracé `b`, en mètres. */
const farthestM = (a: LatLon[], b: LatLon[]): number =>
  Math.max(...a.map((p) => Math.min(...b.slice(1).map((q, i) => distanceToSegmentM(p, b[i], q)))));

describe('trace réduite d’une sortie', () => {
  it('à 1 Hz et à 5 Hz, le même dessin à la tolérance près', () => {
    const [one, five] = [1, 5].map((hz) => pointsOf(decodeOutingTrack(outingTrackFromGpx(gpxOf(fixesAlong(VERTICES, 5 / hz), hz), 'wingfoil'))));
    const { toleranceM } = OUTING_TRACK_DEFAULTS;
    expect(farthestM(one, five)).toBeLessThan(toleranceM + 2);
    expect(farthestM(five, one)).toBeLessThan(toleranceM + 2);
    // Les cinq sommets, et rien de plus que quelques points.
    expect(one.length).toBeLessThan(15);
    expect(five.length).toBeLessThan(15);
  });

  it('reste à la tolérance de la trace, bouts compris', () => {
    const points = Array.from({ length: 600 }, (_, i) => at(300 * Math.cos(i / 60), 300 * Math.sin(i / 60)));
    const kept = reduceOutingTrack(points);
    expect(kept.length).toBeLessThan(80);
    expect(kept[0]).toEqual(points[0]);
    expect(kept.at(-1)).toEqual(points.at(-1));
    expect(farthestM(points, kept)).toBeLessThan(OUTING_TRACK_DEFAULTS.toleranceM + 0.1);
  });

  it('au-delà du nombre de points permis, la tolérance double jusqu’à y tenir', () => {
    const zigzag = Array.from({ length: 400 }, (_, i) => at(20 * i, i % 2 === 0 ? 0 : 5 + (i % 40)));
    expect(reduceOutingTrack(zigzag, { toleranceM: 3, maxPoints: 1000 }).length).toBeGreaterThan(300);
    expect(reduceOutingTrack(zigzag, { toleranceM: 3, maxPoints: 50 }).length).toBeLessThanOrEqual(50);
  });

  it('code et décode sans perdre plus d’un mètre, points confondus une fois', () => {
    const points = [at(0, 0), at(0.1, 0.1), at(120.4, -33.7), at(-5000, 9000)];
    const encoded = encodeOutingTrack(points);
    expect(encoded).toHaveLength(6);
    const decoded = pointsOf(decodeOutingTrack(encoded));
    expect(farthestM(decoded, points)).toBeLessThan(1);
    expect(decodeOutingTrack([])).toHaveLength(0);
  });

  it('sans trace, rien ; illisible, lève', () => {
    expect(outingTrackFromGpx(gpxOf([at(0, 0)], 1), 'running')).toEqual([]);
    expect(() => outingTrackFromGpx('pas un gpx', 'running')).toThrow();
  });

  it('empreinte : les bornes et les points du GPX, pas l’activité ni le nom', () => {
    const summary = { startMs: 1, endMs: 2, pointCount: 3 };
    expect(outingFingerprint(summary)).toBe(`1|2|3|${OUTING_TRACK_VERSION}`);
    expect(outingFingerprint({ ...summary, pointCount: 4 })).not.toBe(outingFingerprint(summary));
  });

  it('document d’une autre version ou illisible : vide ; entrée abîmée oubliée seule', () => {
    const good = { fp: 'a', p: [1, 2, 3, 4] };
    const doc = { version: OUTING_TRACK_VERSION, entries: { bon: good, vide: { fp: 'b', p: [] }, impair: { fp: 'c', p: [1] }, texte: { fp: 'd', p: ['1', 2] }, rien: null } };
    expect([...parseOutingDocument(doc).keys()]).toEqual(['bon', 'vide']);
    expect(parseOutingDocument({ ...doc, version: OUTING_TRACK_VERSION + 1 }).size).toBe(0);
    for (const raw of [null, 'x', 3, [], { version: OUTING_TRACK_VERSION }]) expect(parseOutingDocument(raw).size).toBe(0);
  });
});
