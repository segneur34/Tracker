import { describe, expect, it } from 'vitest';
import type { SportType } from '../core/types';
import { sessionRecord } from '../test/record.fixture';
import { gpxOf, sailRaw, slowPolar, upDownLegs } from '../test/sailing.fixture';
import { hillyRun } from '../test/track.fixture';
import type { SessionAnalysis, SessionRecord } from './record';
import { summarizeGpx, summarizeGpxOptions } from './summarizeGpx';
import { analyzeGpx, type ActivitySummarySettings } from './summaryOptions';

/**
 * `summarizeGpx` (lot 126 B) : le résumé de la file, réglages résolus en table avant d'aller au worker, est celui
 * d'`analyzeGpx` avec les réglages lus par une fonction, à 1 Hz et à 5 Hz. Les options traversent un clonage
 * structuré sans rien perdre.
 */

const analysis = (patch: Partial<SessionAnalysis>): SessionAnalysis => ({
  windDeg: null, activeThreshold: null, referenceSpeedMs: null, speedRange: null, effortThresholdMs: null, foil: null, waveThreshold: null, ...patch,
} as SessionAnalysis);

/** Réglages de l'activité par calcul, différents d'un calcul à l'autre : une table mal résolue se verrait. */
const activityOf = (sport: SportType): ActivitySummarySettings => ({
  thresholdOverride: sport === 'running' ? 1.5 : sport === 'wingfoil' ? 9 : sport === 'surf' ? 4 : undefined,
  foil: sport === 'surf' || sport === 'wingfoil' ? true : null,
});

/** Le même résumé par les deux chemins, options passées par un clonage structuré comme vers le worker. */
const both = (text: string, record: SessionRecord | undefined) => {
  const options = summarizeGpxOptions(record, activityOf);
  const direct = analyzeGpx(text, record ? record.sport : undefined, record?.analysis, activityOf, record);
  return { direct, viaTable: summarizeGpx(text, structuredClone(options)), options };
};

/** GPX d'une trace brute avec sa FC (`hillyRun`). */
const gpxWithHr = (raw: ReturnType<typeof hillyRun>): string => {
  const points = raw.map((p) => `<trkpt lat="${p.lat}" lon="${p.lon}"><ele>${p.ele}</ele><time>${p.time}</time><extensions><hr>${p.hr}</hr></extensions></trkpt>`).join('');
  return `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${points}</trkseg></trk></gpx>`;
};

const muscuGpx = (seconds: number): string => {
  const points = Array.from({ length: seconds }, (_, s) => {
    const time = new Date(Date.UTC(2026, 10, 4, 18, 0, s)).toISOString();
    return `<trkpt><time>${time}</time><extensions><hr>${100 + (s % 30)}</hr></extensions></trkpt>`;
  }).join('');
  return `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><type>muscu</type><trkseg>${points}</trkseg></trk></gpx>`;
};

describe('summarizeGpx : le résumé d’analyzeGpx, réglages en table', () => {
  for (const hz of [1, 5]) {
    it(`voile avec allure imposée et seuil de la session, à ${hz} Hz`, () => {
      const text = gpxOf(sailRaw({ windDeg: 20, legs: upDownLegs(4, 60), hz }));
      const record = sessionRecord({ sport: 'wingfoil', analysis: analysis({ referenceSpeedMs: 5, activeThreshold: 7 }) });
      const { direct, viaTable, options } = both(text, record);
      expect(direct).not.toBeNull();
      expect(viaTable).toStrictEqual(direct);
      expect(Object.keys(options.activitySettings)).toEqual(['wingfoil']);
    });

    it(`course avec l'altitude du terrain, à ${hz} Hz`, () => {
      const raw = sailRaw({ windDeg: 0, legs: upDownLegs(2, 120), hz, polar: slowPolar });
      const text = gpxOf(raw);
      const startMs = Date.parse(String(raw[0].time));
      const terrainElevation = {
        source: 'ign' as const, resource: 'test', version: 1, stepM: 20, fetchedAt: '2026-11-04T08:00:00Z', startMs,
        t: Array.from({ length: 24 }, (_, i) => i * 10_000), z: Array.from({ length: 24 }, (_, i) => 50 + (i % 6) * 3),
      };
      const record = sessionRecord({ sport: 'running', terrainElevation });
      const { direct, viaTable } = both(text, record);
      expect(direct).not.toBeNull();
      expect(viaTable).toStrictEqual(direct);
      // L'altitude gardée par le GPS : un autre résumé, le même par les deux chemins.
      const gps = both(text, { ...record, elevationSource: 'gps' });
      expect(gps.viaTable).toStrictEqual(gps.direct);
      expect(gps.direct).not.toStrictEqual(direct);
    });

    it(`surf sur foil, à ${hz} Hz`, () => {
      const text = gpxOf(sailRaw({ windDeg: 90, legs: upDownLegs(3, 40), hz }));
      const record = sessionRecord({ sport: 'surf', analysis: analysis({ foil: true, waveThreshold: 6 }) });
      const { direct, viaTable } = both(text, record);
      expect(direct).not.toBeNull();
      expect(viaTable).toStrictEqual(direct);
    });
  }

  it('fractionné à pied : les séances du compteur de la fiche vont au résumé (VO2max des répétitions, lot 263)', () => {
    const startMs = Date.UTC(2026, 10, 4, 8);
    // 10 min d'échauffement, puis 2 × 5 min à 4 m/s (FC 170) séparées de 2 min, et 5 min de retour au calme.
    const raw = hillyRun([[600, 2.5, 0, 130], [300, 4, 0, 170], [120, 2, 0, 140], [300, 4, 0, 170], [300, 2, 0, 135]], 1, startMs);
    const lap = (fromS: number, toS: number, kind: 'travail' | 'repos', rep: number) => ({ kind, rep, startMs: startMs + fromS * 1000, endMs: startMs + toS * 1000 });
    const intervals = [{ workout: { reps: 2, workS: 300, restS: 120 }, laps: [lap(600, 900, 'travail', 1), lap(900, 1020, 'repos', 1), lap(1020, 1320, 'travail', 2)] }];
    const record = sessionRecord({ sport: 'run-intervals', intervals });
    const { direct, viaTable, options } = both(gpxWithHr(raw), record);
    expect(options.elevation?.intervals).toEqual(intervals);
    expect(viaTable).toStrictEqual(direct);
    expect(direct!.summary.aerobic!.bins.map(([bpm, , seconds]) => [bpm, seconds])).toEqual([[170, 2 * 3 * 60]]);
    expect(both(gpxWithHr(raw), sessionRecord({ sport: 'run-intervals' })).direct!.summary.aerobic).toBeUndefined();
  });

  it('muscu : points sans position, résumé de la FC', () => {
    const record = sessionRecord({ sport: 'muscu' });
    const { direct, viaTable } = both(muscuGpx(300), record);
    expect(direct).not.toBeNull();
    expect(viaTable).toStrictEqual(direct);
  });

  it('GPX neuf, calcul deviné du type de la trace : les douze calculs en table', () => {
    const text = gpxOf(sailRaw({ windDeg: 0, legs: upDownLegs(2, 60), polar: slowPolar }), 'simple', { name: 'Footing', type: 'running' });
    const { direct, viaTable, options } = both(text, undefined);
    expect(direct?.sport).toBe('running');
    expect(viaTable).toStrictEqual(direct);
    expect(options.sport).toBeUndefined();
    expect(Object.keys(options.activitySettings)).toHaveLength(12);
    // Le calcul à deviner reste à deviner de l'autre côté du clonage.
    expect('sport' in structuredClone(options) && structuredClone(options).sport === undefined).toBe(true);
  });

  it('fiche sans calcul : aucun réglage, résumé sans calcul', () => {
    const text = gpxOf(sailRaw({ windDeg: 0, legs: upDownLegs(2, 60) }));
    const { direct, viaTable, options } = both(text, sessionRecord({ sport: null }));
    expect(options.activitySettings).toEqual({});
    expect(viaTable).toStrictEqual(direct);
  });

  it('moins de deux points : null ; XML illisible : la même erreur', () => {
    const one = gpxOf(sailRaw({ windDeg: 0, legs: [{ twa: 90, durationS: 0 }] }));
    expect(summarizeGpx(one, summarizeGpxOptions(sessionRecord({ sport: 'running' }), activityOf))).toBeNull();
    expect(() => summarizeGpx('<gpx>', summarizeGpxOptions(undefined, activityOf))).toThrow(/illisible/);
  });

  it('table qui ne porte pas le calcul retenu : erreur, pas de réglages inventés', () => {
    const text = gpxOf(sailRaw({ windDeg: 0, legs: upDownLegs(2, 60) }));
    expect(() => summarizeGpx(text, { sport: 'kite', analysis: null, activitySettings: {}, elevation: null })).toThrow(/kite/);
  });
});
