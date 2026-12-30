import { describe, expect, it } from 'vitest';
import type { ComparePath } from '../core/pathGrid';
import type { RawTrackPoint } from '../core/types';
import { encodeWatchHeartRate } from '../core/watchHeartRate';
import { T0, at } from '../test/geo.fixture';
import { sessionRecord } from '../test/record.fixture';
import { hillyRun } from '../test/track.fixture';
import {
  COMPARE_PATH_VERSION, EMPTY_PATH, compareFingerprint, comparePathFromGpx, comparePathOptions, decodeComparePath, encodeComparePath,
  parseCompareDocument, type ComparePathOptions,
} from './comparePath';

const RUN: ComparePathOptions = { sport: 'running', terrain: null, watchHeart: null };

/** GPX d'une trace brute ; `hrEveryS` : une FC toutes les tant de secondes, comme une ceinture ; `cuts` : rangs où l'enregistrement reprend. */
const gpxOf = (raw: readonly RawTrackPoint[], { hz = 1, hrEveryS = 1, ele = true, cuts = [] as number[] } = {}): string => {
  const rows = raw.map((p, i) => {
    const hr = hrEveryS > 0 && i % (hz * hrEveryS) === 0 ? `<extensions><hr>${p.hr}</hr></extensions>` : '';
    return `${cuts.includes(i) ? '</trkseg><trkseg>' : ''}<trkpt lat="${p.lat}" lon="${p.lon}">${ele ? `<ele>${p.ele}</ele>` : ''}<time>${String(p.time)}</time>${hr}</trkpt>`;
  });
  return `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${rows.join('')}</trkseg></trk></gpx>`;
};

/** 600 m à 3 m/s sur le plat, 60 s d'arrêt, puis 600 m à 3 m/s et 10 % de pente ; la FC passe de 120 à 160. */
const outing = (hz: number) => hillyRun([[200, 3, 0, 120], [60, 0, 0, 120], [200, 3, 0.1, 160]], hz);
const pathOf = (gpx: string, options = RUN): ComparePath => comparePathFromGpx(gpx, options)!;
const known = (values: Float64Array): number[] => [...values].filter((v) => !Number.isNaN(v));

describe('trace d’une sortie au pas de 10 m', () => {
  it('à 1 Hz et à 5 Hz : temps, arrêt, altitude et FC justes à chaque case', () => {
    for (const hz of [1, 5]) {
      const path = pathOf(gpxOf(outing(hz), { hz }));
      expect([path.startMs, path.endMs, path.stepM], `${hz} Hz`).toEqual([T0, T0 + 460_000, 10]);
      expect(Math.abs((path.lat.length - 1) * 10 - 1200), `${hz} Hz`).toBeLessThanOrEqual(20);
      for (const [cell, tS, stopS] of [[30, 100, 0], [90, 360, 60], [115, 443.3, 60]]) {
        expect(Math.abs(path.tS[cell] - tS), `${hz} Hz, case ${cell}`).toBeLessThan(2);
        expect(Math.abs(path.stopS[cell] - stopS), `${hz} Hz, case ${cell}`).toBeLessThan(5);
        // La position est celle de la distance retenue, vers l'est.
        expect(Math.abs(path.lon[cell] - at(cell * 10, 0).lon) * 80_000, `${hz} Hz, case ${cell}`).toBeLessThan(5);
      }
      expect(path.ele[30]).toBeCloseTo(100, 0);
      expect(Math.abs(path.ele[90] - 130)).toBeLessThan(1);
      // Une FC par seconde sur cinq positions : elle se lit quand même à chaque case.
      expect(known(path.hr).length, `${hz} Hz`).toBeGreaterThanOrEqual(path.hr.length - 1);
      expect([path.hr[30], path.hr[90]]).toEqual([120, 160]);
    }
  });

  it('une pause de l’enregistrement est un arrêt ; une FC trop espacée ou absente, une altitude absente : NaN', () => {
    const raw = outing(1);
    // Les 60 s d'arrêt manquent : l'enregistrement était en pause.
    const paused = pathOf(gpxOf([...raw.slice(0, 201), ...raw.slice(260)], { cuts: [201] }));
    const last = paused.tS.length - 1;
    expect(Math.abs(paused.stopS[last] - 59)).toBeLessThan(5);
    expect(paused.stopS[50]).toBeLessThan(3);
    const sparse = pathOf(gpxOf(raw, { hrEveryS: 30 }));
    expect(known(sparse.hr).length).toBeLessThan(sparse.hr.length / 4);
    const bare = pathOf(gpxOf(raw, { hrEveryS: 0, ele: false }));
    expect([known(bare.hr), known(bare.ele)]).toEqual([[], []]);
  });

  it('altitude du terrain et FC de la montre de la fiche, sauf GPS choisi', () => {
    const gpx = gpxOf(outing(1));
    const record = sessionRecord({
      sport: 'running',
      terrainElevation: { source: 'ign', resource: 'x', version: 1, stepM: 10, fetchedAt: '', startMs: T0, t: [0, 460_000], z: [500, 500] },
      hrSource: { kind: 'montre', startMs: T0, endMs: T0 + 460_000 },
      watchHr: encodeWatchHeartRate(Array.from({ length: 461 }, (_, s) => ({ timeMs: T0 + s * 1000, hr: 99 })))!,
    });
    const path = pathOf(gpx, structuredClone(comparePathOptions(record)!));
    expect([path.ele[90], path.hr[90]]).toEqual([500, 99]);
    expect(pathOf(gpx, comparePathOptions({ ...record, elevationSource: 'gps' })!).ele[90]).toBeLessThan(200);
  });

  it('rien pour un calcul qui ne se compare pas, une trace trop courte ou sur place ; lève sur un GPX illisible', () => {
    expect(['wingfoil', null].map((sport) => comparePathOptions(sessionRecord({ sport: sport as 'wingfoil' | null })))).toEqual([null, null]);
    expect(comparePathFromGpx(gpxOf(outing(1)), { ...RUN, sport: 'surf' })).toBeNull();
    expect(comparePathFromGpx(gpxOf(outing(1).slice(0, 1)), RUN)).toBeNull();
    expect(comparePathFromGpx(gpxOf(hillyRun([[60, 0, 0, 90]])), RUN)).toBeNull();
    expect(() => comparePathFromGpx('pas un gpx', RUN)).toThrow();
  });
});

describe('codage', () => {
  const column = (...values: number[]) => Float64Array.from(values);
  const path: ComparePath = {
    startMs: T0 + 123, endMs: T0 + 9_876_543, stepM: 10,
    lat: column(43.61234567, 43.6123999, -0.0000004), lon: column(-3.8000001, 179.9999999, -179.9999999),
    tS: column(0, 3.349, 7200.05), stopS: column(0, 0, 61.26), ele: column(NaN, 12.34, NaN), hr: column(NaN, NaN, NaN),
  };

  it('aller-retour : temps au dixième de seconde, position à une dizaine de centimètres, NaN gardés', () => {
    const encoded = encodeComparePath(path);
    const back = decodeComparePath(JSON.parse(JSON.stringify(encoded)))!;
    expect([back.startMs, back.endMs, back.stepM]).toEqual([path.startMs, path.endMs, 10]);
    for (let i = 0; i < 3; i++) {
      expect(Math.abs(back.lat[i] - path.lat[i])).toBeLessThanOrEqual(5.01e-7);
      expect(Math.abs(back.lon[i] - path.lon[i])).toBeLessThanOrEqual(5.01e-7);
      expect(Math.abs(back.tS[i] - path.tS[i])).toBeLessThanOrEqual(0.0501);
      expect(Math.abs(back.stopS[i] - path.stopS[i])).toBeLessThanOrEqual(0.0501);
    }
    expect([...back.ele]).toEqual([NaN, 12.3, NaN]);
    expect([...back.hr]).toEqual([NaN, NaN, NaN]);
    // Une colonne sans aucune valeur ne prend pas de place, et recoder ne change plus rien.
    expect(encoded.hr).toEqual([]);
    expect(encodeComparePath(back)).toEqual(encoded);
  });

  it('sans trace : vide, relu sans trace', () => {
    expect(encodeComparePath(null)).toBe(EMPTY_PATH);
    expect(decodeComparePath(EMPTY_PATH)).toBeNull();
  });

  it('document illisible ou d’une autre version : vide ; entrée abîmée oubliée seule', () => {
    const p = encodeComparePath(path);
    const entries = {
      bon: { fp: 'a', p }, vide: { fp: 'b', p: EMPTY_PATH }, rien: null, sansEmpreinte: { p }, sansTrace: { fp: 'c' },
      courte: { fp: 'd', p: { ...p, tS: p.tS.slice(1) } }, trouee: { fp: 'e', p: { ...p, lat: [null, ...p.lat.slice(1)] } },
      texte: { fp: 'f', p: { ...p, hr: ['1', 2, 3] } }, sansDate: { fp: 'g', p: { ...p, startMs: null } }, sansColonne: { fp: 'h', p: { ...p, lon: undefined } },
    };
    expect([...parseCompareDocument({ version: COMPARE_PATH_VERSION, entries }).keys()]).toEqual(['bon', 'vide']);
    for (const raw of [{ version: COMPARE_PATH_VERSION + 1, entries }, null, 'x', 3, [], { version: COMPARE_PATH_VERSION }]) expect(parseCompareDocument(raw).size).toBe(0);
  });
});

describe('empreinte', () => {
  const record = sessionRecord({ sport: 'running' }, { elevationGainM: 120.26 });
  const fp = compareFingerprint(record);

  it('un nom, une note, un lieu, une activité, un seuil ou un résumé refait à l’identique n’y changent rien', () => {
    expect(compareFingerprint({ ...record, name: 'x', activityId: 'trail', editedAt: { name: 1 } } as typeof record)).toBe(fp);
    expect(compareFingerprint(sessionRecord(
      { sport: 'running', title: 'x' }, { elevationGainM: 120.26, calcVersion: 1, movingTimeS: 5, optionsKey: 'autre' }
    ))).toBe(fp);
  });

  it('les bornes, les points, le calcul, l’altitude, sa source et la FC de la montre la changent', () => {
    const changed = [
      sessionRecord({ sport: 'running' }, { elevationGainM: 120.26, startMs: 1 }),
      sessionRecord({ sport: 'running' }, { elevationGainM: 120.26, endMs: 1 }),
      sessionRecord({ sport: 'running' }, { elevationGainM: 120.26, pointCount: 1 }),
      sessionRecord({ sport: 'cycling' }, { elevationGainM: 120.26 }),
      // Altitude du terrain arrivée : le dénivelé du résumé est refait.
      sessionRecord({ sport: 'running' }, { elevationGainM: 97.4 }),
      sessionRecord({ sport: 'running' }, { elevationGainM: null }),
      { ...record, elevationSource: 'gps' as const },
      { ...record, hrSource: { kind: 'montre' as const, startMs: 1, endMs: 2 } },
      { ...record, hrSource: { kind: 'montre' as const, startMs: 1, endMs: 3 } },
    ].map(compareFingerprint);
    expect(new Set([fp, ...changed]).size).toBe(changed.length + 1);
  });
});
