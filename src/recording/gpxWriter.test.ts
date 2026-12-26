// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseGpx } from '../core/gpxParser';
import { INVALID_XML_CHARS } from '../core/xml';
import { buildGpx, buildHeartRateGpx } from './gpxWriter';

const T0 = Date.UTC(2026, 8, 23, 12, 0, 0);

describe('buildGpx', () => {
  const gpx = buildGpx(
    [[
      { timeMs: T0, lat: 43.1234567, lon: 3.7654321, accuracyM: 4.2, altitudeM: 2.5, speedMs: 5.43, bearingDeg: 270.1 },
      { timeMs: T0 + 1000, lat: 43.1234667, lon: -3.5 },
    ]],
    { name: 'Voile & vent <fort>', sport: 'windsurf' }
  );

  it('un nom collé avec des caractères invisibles interdits en XML : retirés, le GPX se relit (lot 232)', () => {
    const pasted = buildGpx([[
      { timeMs: T0, lat: 43, lon: 3, speedMs: 3 },
      { timeMs: T0 + 1000, lat: 43.0001, lon: 3, speedMs: 3 },
    ]], { name: 'Wing\u0000 \u0007du\u001F matin￿', sport: 'wingfoil' });
    expect(pasted).not.toMatch(INVALID_XML_CHARS);
    const read = parseGpx(pasted);
    expect(read.trackName).toBe('Wing du matin');
    expect(read.rawPoints).toHaveLength(2);
  });

  it('écrit un point par position, en GPX 1.1', () => {
    expect(gpx.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(gpx).toContain('xmlns="http://www.topografix.com/GPX/1/1"');
    expect(gpx.match(/<trkpt /g)).toHaveLength(2);
    expect(gpx).toContain('<trkpt lat="43.1234667" lon="-3.5"><time>2026-09-23T12:00:01.000Z</time></trkpt>');
  });

  it('porte vitesse en m/s, cap et altitude du premier point, sans précision', () => {
    expect(gpx).toContain(
      '<trkpt lat="43.1234567" lon="3.7654321"><ele>2.5</ele><time>2026-09-23T12:00:00.000Z</time>'
      + '<extensions><gpxtpx:TrackPointExtension><gpxtpx:speed>5.43</gpxtpx:speed><gpxtpx:course>270.1</gpxtpx:course>'
      + '</gpxtpx:TrackPointExtension></extensions></trkpt>'
    );
    expect(gpx).not.toContain('tracker:accuracy');
  });

  it("n'écrit pas le cap d'une position immobile ou sans vitesse", () => {
    const still = buildGpx([[
      { timeMs: T0, lat: 43, lon: 3, speedMs: 0, bearingDeg: 12 },
      { timeMs: T0 + 1000, lat: 43, lon: 3, bearingDeg: 12 },
    ]], { name: 'Arrêt', sport: 'surf' });
    expect(still).not.toContain('gpxtpx:course');
  });

  it('écrit la fréquence cardiaque avant la vitesse, là où le lecteur la cherche', () => {
    const hr = buildGpx([[
      { timeMs: T0, lat: 43, lon: 3, speedMs: 3.2, heartRateBpm: 142 },
      { timeMs: T0 + 1000, lat: 43.0001, lon: 3, speedMs: 3.1 },
    ]], { name: 'Footing', sport: 'running' });
    expect(hr).toContain('<gpxtpx:TrackPointExtension><gpxtpx:hr>142</gpxtpx:hr><gpxtpx:speed>3.2</gpxtpx:speed>');
    expect(hr.match(/gpxtpx:hr>/g)).toHaveLength(2);
  });

  it('écrit la cadence en foulées par minute, entre FC et vitesse', () => {
    const cad = buildGpx([[
      { timeMs: T0, lat: 43, lon: 3, speedMs: 3.2, heartRateBpm: 150, cadenceSpm: 171.2 },
      { timeMs: T0 + 1000, lat: 43.0001, lon: 3, speedMs: 3.1 },
    ]], { name: 'Footing', sport: 'running' });
    expect(cad).toContain('<gpxtpx:hr>150</gpxtpx:hr><gpxtpx:cad>86</gpxtpx:cad><gpxtpx:speed>3.2</gpxtpx:speed>');
    expect(cad.match(/gpxtpx:cad>/g)).toHaveLength(2);
  });

  it('échappe le nom de la trace et indique le support', () => {
    expect(gpx).toContain('<name>Voile &amp; vent &lt;fort&gt;</name>');
    expect(gpx).toContain('<type>windsurf</type>');
    expect(gpx).not.toContain('<fort>');
  });

  it('reste un GPX valide sans aucune position', () => {
    const empty = buildGpx([], { name: 'Vide', sport: 'bateau' });
    expect(empty).toContain('<trkseg>');
    expect(empty).not.toContain('<trkpt');
    expect(empty.match(/<trkseg>/g)).toHaveLength(1);
  });

  it('écrit un <trkseg> par segment, dans l\'ordre', () => {
    const multi = buildGpx(
      [
        [{ timeMs: T0, lat: 1, lon: 1 }, { timeMs: T0 + 1000, lat: 1.1, lon: 1 }],
        [{ timeMs: T0 + 100_000, lat: 2, lon: 2 }, { timeMs: T0 + 101_000, lat: 2.1, lon: 2 }],
      ],
      { name: 'Deux segments', sport: 'kite' }
    );
    expect(multi.match(/<trkseg>/g)).toHaveLength(2);
    expect(multi.match(/<trkpt /g)).toHaveLength(4);
    const firstSegment = multi.split('<trkseg>')[1];
    expect(firstSegment).toContain('lat="1"');
    expect(firstSegment).not.toContain('lat="2"');
  });

  it('distance de la montre (lot 296) : une ligne d\'extension après le type, tout le reste à l\'octet', () => {
    const fixes = [[{ timeMs: T0, lat: 43, lon: 3, speedMs: 3 }, { timeMs: T0 + 1000, lat: 43.0001, lon: 3, speedMs: 3 }]];
    const line = (meters: string) => '    <extensions><tracker:watchDistanceM xmlns:tracker="https://github.com/segneur34/Tracker/session">'
      + `${meters}</tracker:watchDistanceM></extensions>\n`;
    for (const sport of ['running', null]) {
      const plain = buildGpx(fixes, { name: 'Footing', sport });
      expect(buildGpx(fixes, { name: 'Footing', sport, watchDistanceM: undefined })).toBe(plain);
      expect(plain).not.toContain('tracker:');
      for (const [meters, text] of [[5240.06, '5240.06'], [0.1 + 0.2, '0.3'], [0, '0'], [42_195, '42195']] as const) {
        const written = buildGpx(fixes, { name: 'Footing', sport, watchDistanceM: meters });
        expect(written).toBe(plain.replace('    <trkseg>\n', `${line(text)}    <trkseg>\n`));
        expect(parseGpx(written)).toStrictEqual(parseGpx(plain));
      }
    }
  });

  it('répétitions de la montre (élément 355) : sur la même ligne, échappées ; aucune : la sortie d\'avant à l\'octet', () => {
    const fixes = [[{ timeMs: T0, lat: 43, lon: 3, speedMs: 3 }, { timeMs: T0 + 1000, lat: 43.0001, lon: 3, speedMs: 3 }]];
    const meta = { name: 'Footing', sport: 'running' };
    const series = { workout: { reps: 1, workS: 30, restS: 20, label: '<a>&"' }, laps: [{ kind: 'travail' as const, rep: 1, startMs: T0, endMs: T0 + 1000 }] };
    const plain = buildGpx(fixes, meta);
    expect(buildGpx(fixes, { ...meta, watchIntervals: [] })).toBe(plain);
    expect(buildGpx(fixes, { ...meta, watchDistanceM: 12, watchIntervals: [] })).toBe(buildGpx(fixes, { ...meta, watchDistanceM: 12 }));
    for (const watchDistanceM of [undefined, 12]) {
      const written = buildGpx(fixes, { ...meta, watchDistanceM, watchIntervals: [series] });
      expect(written.match(/<extensions><tracker:/g)).toHaveLength(1);
      expect(written).toContain('&lt;a&gt;&amp;');
      expect(parseGpx(written)).toStrictEqual(parseGpx(plain));
    }
  });

  it('filtre un segment vide intercalé', () => {
    const withEmpty = buildGpx(
      [[{ timeMs: T0, lat: 1, lon: 1 }], [], [{ timeMs: T0 + 1000, lat: 2, lon: 2 }]],
      { name: 'Segment vide', sport: 'kite' }
    );
    expect(withEmpty.match(/<trkseg>/g)).toHaveLength(2);
  });
});

describe('buildHeartRateGpx (muscu, lot I du 25/10)', () => {
  const segments = [
    [{ timeMs: T0, heartRateBpm: 92 }, { timeMs: T0 + 1000, heartRateBpm: 95 }],
    [{ timeMs: T0 + 60_000, heartRateBpm: 120 }, { timeMs: T0 + 61_000 }],
  ];
  const gpx = buildHeartRateGpx(segments, { name: 'Muscu du soir', sport: 'muscu' });

  it('écrit des points sans position, un <trkseg> par pause, le type muscu', () => {
    expect(gpx).not.toContain('lat=');
    expect(gpx.match(/<trkseg>/g)).toHaveLength(2);
    expect(gpx.match(/<trkpt>/g)).toHaveLength(4);
    expect(gpx).toContain('<type>muscu</type>');
  });

  it('relu par parseGpx, redonne heures et FC, pauses comprises, sans aucune position', () => {
    const parsed = parseGpx(gpx);
    expect(parsed.rawPoints).toEqual([]);
    expect(parsed.trackType).toBe('muscu');
    expect(parsed.timedPoints.map((p) => Date.parse(p.time))).toEqual([T0, T0 + 1000, T0 + 60_000, T0 + 61_000]);
    expect(parsed.timedPoints.map((p) => p.hr)).toEqual([92, 95, 120, undefined]);
    expect(parsed.timedPoints.map((p) => p.segmentStart === true)).toEqual([false, false, true, false]);
  });

  it('sans ceinture (lot 210) : des points d’heure seule, sans FC, deux segments relus avec leur pause', () => {
    const clock = [[{ timeMs: T0 }, { timeMs: T0 + 1000 }, { timeMs: T0 + 2000 }], [{ timeMs: T0 + 60_000 }, { timeMs: T0 + 65_000 }]];
    const written = buildHeartRateGpx(clock, { name: 'Muscu chronométrée', sport: 'muscu' });
    expect(written).not.toContain('lat=');
    expect(written).not.toContain('gpxtpx:hr');
    expect(written.match(/<trkseg>/g)).toHaveLength(2);
    const parsed = parseGpx(written);
    expect(parsed.timedPoints.map((p) => Date.parse(p.time))).toEqual([T0, T0 + 1000, T0 + 2000, T0 + 60_000, T0 + 65_000]);
    expect(parsed.timedPoints.every((p) => p.hr === undefined)).toBe(true);
    expect(parsed.timedPoints.map((p) => p.segmentStart === true)).toEqual([false, false, false, true, false]);
  });
});
