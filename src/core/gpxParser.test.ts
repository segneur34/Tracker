// @vitest-environment node
// xmldom ne sert plus qu'au test du lot 56, qui relit les points par le DOM pour comparer : le lecteur s'en passe (lot 126).
import { DOMParser as XmlDomParser } from '@xmldom/xmldom';
import { describe, expect, it } from 'vitest';
import { holdsTrack, parseGpx, parseGpxPath } from './gpxParser';

const MALFORMED = 'Fichier GPX illisible : le XML est mal formé.';

const NS = 'xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"';
const gpx = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="test" ${NS}>${body}</gpx>`;
const pt = (lat: number, lon: number, time: string | null, inner = '') =>
  `<trkpt lat="${lat}" lon="${lon}">${time ? `<time>${time}</time>` : ''}${inner}</trkpt>`;

describe('parseGpx', () => {
  it('lit position, altitude, heure, FC et cadence des extensions Garmin préfixées', () => {
    const xml = gpx(
      `<trk><name>Sortie</name><type>running</type><trkseg>${pt(
        45, 5, '2026-10-01T10:00:00Z', '<ele>120.5</ele><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>152</gpxtpx:hr><gpxtpx:cad>84</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions>'
      )}</trkseg></trk>`
    );
    const r = parseGpx(xml);
    expect(r.rawPoints).toHaveLength(1);
    expect(r.rawPoints[0]).toMatchObject({ lat: 45, lon: 5, time: '2026-10-01T10:00:00Z', ele: 120.5, hr: 152, cadence: 84 });
    expect(r.trackName).toBe('Sortie');
    expect(r.trackType).toBe('running');
    expect(r.hasDeviceSpeed).toBe(false);
  });

  it('lit la vitesse directe de l\'extension (m/s) et le cap, et écarte les valeurs absurdes', () => {
    const xml = gpx(
      `<trk><trkseg>${pt(45, 5, '2026-10-01T10:00:00Z', '<extensions><speed>6.5</speed><course>270</course></extensions>')}${pt(
        45, 5.001, '2026-10-01T10:00:01Z', '<extensions><speed>-2</speed><course>400</course></extensions>'
      )}${pt(45, 5.002, '2026-10-01T10:00:02Z', '<extensions><speed>250</speed></extensions>')}</trkseg></trk>`
    );
    const r = parseGpx(xml);
    expect(r.hasDeviceSpeed).toBe(true);
    expect(r.rawPoints.map((p) => p.speedMs)).toEqual([6.5, undefined, undefined]);
    expect(r.rawPoints.map((p) => p.courseDeg)).toEqual([270, undefined, undefined]);
  });

  it('marque le premier point de chaque <trkseg> après le premier, sur un ou plusieurs <trk>', () => {
    const xml = gpx(
      `<trk><trkseg>${pt(45, 5, '2026-10-01T10:00:00Z')}${pt(45, 5.001, '2026-10-01T10:00:01Z')}</trkseg>` +
        `<trkseg>${pt(45, 5.002, '2026-10-01T10:05:00Z')}${pt(45, 5.003, '2026-10-01T10:05:01Z')}</trkseg></trk>` +
        `<trk><trkseg>${pt(45, 5.004, '2026-10-01T10:10:00Z')}</trkseg></trk>`
    );
    const r = parseGpx(xml);
    expect(r.rawPoints.map((p) => p.segmentStart === true)).toEqual([false, false, true, false, true]);
  });

  it('écarte un point sans heure ou sans position, sans casser la suite', () => {
    const xml = gpx(
      `<trk><trkseg>${pt(45, 5, '2026-10-01T10:00:00Z')}${pt(45, 5.001, null)}<trkpt lat="x" lon="5"><time>2026-10-01T10:00:02Z</time></trkpt>${pt(
        45, 5.003, '2026-10-01T10:00:03Z'
      )}</trkseg></trk>`
    );
    expect(parseGpx(xml).rawPoints.map((p) => p.lon)).toEqual([5, 5.003]);
  });

  it('un point écarté en tête d\'un segment ne fait pas perdre la reprise', () => {
    const xml = gpx(`<trk><trkseg>${pt(45, 5, '2026-10-01T10:00:00Z')}</trkseg><trkseg>${pt(45, 5.001, null)}${pt(45, 5.002, '2026-10-01T10:05:00Z')}</trkseg></trk>`);
    expect(parseGpx(xml).rawPoints.map((p) => p.segmentStart === true)).toEqual([false, true]);
  });

  it('garde un nom de trace et un type absents indéfinis', () => {
    const r = parseGpx(gpx(`<trk><trkseg>${pt(45, 5, '2026-10-01T10:00:00Z')}</trkseg></trk>`));
    expect(r.trackName).toBeUndefined();
    expect(r.trackType).toBeUndefined();
  });

  it('A-B7 : le nom d\'un point ne devient pas le nom de la trace', () => {
    const r = parseGpx(gpx(`<trk><trkseg>${pt(45, 5, '2026-10-01T10:00:00Z', '<name>Départ</name>')}</trkseg></trk>`));
    expect(r.trackName).toBeUndefined();
  });

  it('le nom de la trace est celui de son enfant direct, même avec un point nommé', () => {
    const r = parseGpx(gpx(`<trk><name>Sortie</name><trkseg>${pt(45, 5, '2026-10-01T10:00:00Z', '<name>Départ</name>')}</trkseg></trk>`));
    expect(r.trackName).toBe('Sortie');
  });

  it('refuse un XML mal formé', () => {
    expect(() => parseGpx('<gpx><trk><trkseg></gpx>')).toThrow(MALFORMED);
  });

  it('un fichier vide de points rend une liste vide', () => {
    expect(parseGpx(gpx('')).rawPoints).toEqual([]);
  });
});

describe('parseGpxPath', () => {
  it('n\'exige pas l\'heure, lit l\'altitude et le nom de la trace', () => {
    const r = parseGpxPath(gpx(`<trk><name>Rando</name><trkseg>${pt(45, 5, null, '<ele>10</ele>')}${pt(45, 5.001, null)}</trkseg></trk>`));
    expect(r.points).toEqual([{ lat: 45, lon: 5, eleM: 10 }, { lat: 45, lon: 5.001 }]);
    expect(r.name).toBe('Rando');
  });

  it('se rabat sur les points de route quand la trace en a moins de deux', () => {
    const r = parseGpxPath(gpx('<rte><name>Route</name><rtept lat="45" lon="5"/><rtept lat="45" lon="5.01"/></rte>'));
    expect(r.points).toHaveLength(2);
    expect(r.name).toBe('Route');
  });

  it('refuse un XML mal formé', () => {
    expect(() => parseGpxPath('<gpx>')).toThrow(MALFORMED);
  });
});

describe('parseGpx : points sans position (muscu, lot I du 25/10)', () => {
  const hrPt = (time: string | null, bpm?: number) =>
    `<trkpt>${time ? `<time>${time}</time>` : ''}${bpm === undefined ? '' : `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${bpm}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>`}</trkpt>`;

  it('range dans timedPoints les points à l’heure sans position, FC comprise ; rawPoints vide', () => {
    const r = parseGpx(gpx(`<trk><type>muscu</type><trkseg>${hrPt('2026-10-01T10:00:00Z', 90)}${hrPt('2026-10-01T10:00:01Z')}</trkseg></trk>`));
    expect(r.rawPoints).toEqual([]);
    expect(r.timedPoints).toEqual([{ time: '2026-10-01T10:00:00Z', hr: 90 }, { time: '2026-10-01T10:00:01Z' }]);
  });

  it('un second <trkseg> pose segmentStart ; un point sans heure reste jeté', () => {
    const r = parseGpx(gpx(
      `<trk><trkseg>${hrPt('2026-10-01T10:00:00Z', 90)}${hrPt(null, 91)}</trkseg><trkseg>${hrPt(null, 92)}${hrPt('2026-10-01T10:05:00Z', 110)}</trkseg></trk>`
    ));
    expect(r.timedPoints.map((p) => p.hr)).toEqual([90, 110]);
    expect(r.timedPoints.map((p) => p.segmentStart === true)).toEqual([false, true]);
  });

  it('un GPX à positions garde les mêmes rawPoints, et des timedPoints vides', () => {
    // `rawTimeMs` : la date lue une fois (lot 56).
    const xml = gpx(`<trk><trkseg>${pt(45, 5, '2026-10-01T10:00:00Z', '<ele>3</ele>')}${pt(45, 5.001, '2026-10-01T10:00:01Z')}</trkseg>`
      + `<trkseg>${pt(45, 5.002, '2026-10-01T10:05:00Z')}</trkseg></trk>`);
    const r = parseGpx(xml);
    expect(r.timedPoints).toEqual([]);
    expect(r.rawPoints).toEqual([
      { lat: 45, lon: 5, time: '2026-10-01T10:00:00Z', rawTimeMs: Date.parse('2026-10-01T10:00:00Z'), ele: 3, speedMs: undefined, courseDeg: undefined, hr: undefined, cadence: undefined },
      { lat: 45, lon: 5.001, time: '2026-10-01T10:00:01Z', rawTimeMs: Date.parse('2026-10-01T10:00:01Z'), ele: undefined, speedMs: undefined, courseDeg: undefined, hr: undefined, cadence: undefined },
      { lat: 45, lon: 5.002, time: '2026-10-01T10:05:00Z', rawTimeMs: Date.parse('2026-10-01T10:05:00Z'), ele: undefined, speedMs: undefined, courseDeg: undefined, hr: undefined, cadence: undefined, segmentStart: true },
    ]);
  });

  it('date lue une fois : rawTimeMs vaut la date relue ; un point à la date illisible est écarté (C2-2)', () => {
    const r = parseGpx(gpx(`<trk><trkseg>${pt(45, 5, '2026-10-01T10:00:00.123+02:00')}${pt(45, 5.001, 'pas une date')}${pt(45, 5.002, '20261001T100002Z')}${pt(45, 5.003, '2026-10-01T10:00:03Z')}</trkseg></trk>`));
    expect(r.rawPoints.map((p) => p.lon)).toEqual([5, 5.003]);
    expect(r.rawPoints.map((p) => p.rawTimeMs)).toEqual(r.rawPoints.map((p) => new Date(p.time).getTime()));
    expect(r.rawPoints.every((p) => isFinite(p.rawTimeMs!))).toBe(true);
  });
});

describe.each([1, 5])('holdsTrack : une trace n’est déjà là que par ses points (lot 389), à %i Hz', (hz) => {
  const T0 = Date.parse('2026-10-01T10:00:00Z');
  /** Trace de `seconds` secondes partie à T0, `decimals` décimales écrites, décalée de `offset` degrés. */
  const track = (seconds: number, { decimals = 9, offset = 0, extra = '' } = {}): string => gpx(`<trk><trkseg>${
    Array.from({ length: seconds * hz + 1 }, (_, i) =>
      `<trkpt lat="${(43.512345678 + offset + i * 1.23e-6).toFixed(decimals)}" lon="${(-0.000012345 + i * 2.34e-6).toFixed(decimals)}">`
      + `<time>${new Date(T0 + (i * 1000) / hz).toISOString()}</time>${extra}</trkpt>`).join('')
  }</trkseg></trk>`);

  it('la même trace, à l’octet, avec une FC de plus ou de moins, ou écrite avec moins de décimales, dans les deux sens', () => {
    const hr = { extra: '<ele>3</ele><extensions><gpxtpx:hr>120</gpxtpx:hr></extensions>' };
    expect(holdsTrack(track(20), track(20))).toBe(true);
    expect(holdsTrack(track(20), track(20, hr))).toBe(true);
    expect(holdsTrack(track(20, hr), track(20))).toBe(true);
    for (const decimals of [6, 7]) {
      expect(holdsTrack(track(20, { decimals }), track(20))).toBe(true);
      expect(holdsTrack(track(20), track(20, { decimals }))).toBe(true);
    }
  });

  it('une trace plus longue tient la plus courte, jamais l’inverse : la fin serait perdue', () => {
    expect(holdsTrack(track(30), track(20))).toBe(true);
    expect(holdsTrack(track(20), track(30))).toBe(false);
  });

  it('même départ, même durée, un mètre à côté : une autre trace ; un GPX illisible n’a rien', () => {
    expect(holdsTrack(track(20, { offset: 0.00001 }), track(20))).toBe(false);
    expect(holdsTrack('<gpx', track(20))).toBe(false);
  });

  it('une longitude ronde n’est pas une longitude arrondie : 3,8 et 3,8001 restent deux traces', () => {
    const along = (lon: string): string => gpx(`<trk><trkseg>${Array.from({ length: 3 * hz }, (_, i) =>
      `<trkpt lat="${(43.6 + i * 0.0003).toFixed(4)}" lon="${lon}"><time>${new Date(T0 + (i * 1000) / hz).toISOString()}</time></trkpt>`).join('')}</trkseg></trk>`);
    expect(holdsTrack(along('3.8001'), along('3.8'))).toBe(false);
    expect(holdsTrack(along('3.8000'), along('3.8'))).toBe(true);
  });

  it('sans position (muscu) : les dates ; une trace à positions n’est jamais dans une séance sans position', () => {
    const timed = (seconds: number): string => gpx(`<trk><trkseg>${
      Array.from({ length: seconds * hz + 1 }, (_, i) => `<trkpt><time>${new Date(T0 + (i * 1000) / hz).toISOString()}</time></trkpt>`).join('')}</trkseg></trk>`);
    expect(holdsTrack(`${timed(20)}\n`, timed(20))).toBe(true);
    expect(holdsTrack(timed(20), timed(21))).toBe(false);
    expect(holdsTrack(timed(20), track(20))).toBe(false);
    expect(holdsTrack(track(20), timed(20))).toBe(false);
  });
});

describe('parseGpx : la trace ne remonte jamais le temps (lot 149, C2-1, C1-4)', () => {
  const T = (s: number) => `2026-10-01T10:00:${String(s).padStart(2, '0')}Z`;

  it('écarte un point daté avant le dernier gardé, et garde une date égale (répartie ensuite par spreadEqualTimes)', () => {
    // Dates 0, 1, 2, 1 (recule), 3, 3 (égale), 4.
    const xml = gpx(`<trk><trkseg>${pt(45, 5.000, T(0))}${pt(45, 5.001, T(1))}${pt(45, 5.002, T(2))}${pt(45, 5.003, T(1))}${pt(45, 5.004, T(3))}${pt(45, 5.005, T(3))}${pt(45, 5.006, T(4))}</trkseg></trk>`);
    const r = parseGpx(xml);
    expect(r.rawPoints.map((p) => p.lon)).toEqual([5, 5.001, 5.002, 5.004, 5.005, 5.006]);
    expect(r.rawPoints.map((p) => p.rawTimeMs)).toEqual([0, 1, 2, 3, 3, 4].map((s) => Date.parse(T(s))));
  });

  it('deux points permutés : le second, daté avant, est écarté ; la suite reprend', () => {
    const xml = gpx(`<trk><trkseg>${pt(45, 5.000, T(0))}${pt(45, 5.002, T(2))}${pt(45, 5.001, T(1))}${pt(45, 5.003, T(3))}</trkseg></trk>`);
    expect(parseGpx(xml).rawPoints.map((p) => p.lon)).toEqual([5, 5.002, 5.003]);
  });

  it('un point écarté pour sa date en tête d’un segment ne fait pas perdre la reprise', () => {
    const xml = gpx(`<trk><trkseg>${pt(45, 5, T(5))}</trkseg><trkseg>${pt(45, 5.001, T(4))}${pt(45, 5.002, T(9))}</trkseg></trk>`);
    const r = parseGpx(xml);
    expect(r.rawPoints.map((p) => p.lon)).toEqual([5, 5.002]);
    expect(r.rawPoints.map((p) => p.segmentStart === true)).toEqual([false, true]);
  });

  it('même règle pour les points sans position (muscu) : date illisible ou qui recule écartée, reprise reportée', () => {
    const hr = (time: string, bpm: number) => `<trkpt><time>${time}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${bpm}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`;
    const xml = gpx(`<trk><trkseg>${hr(T(0), 100)}${hr('pas une date', 101)}${hr(T(2), 102)}${hr(T(1), 103)}${hr(T(2), 104)}</trkseg><trkseg>${hr(T(1), 105)}${hr(T(9), 106)}</trkseg></trk>`);
    const r = parseGpx(xml);
    expect(r.rawPoints).toEqual([]);
    expect(r.timedPoints.map((p) => p.hr)).toEqual([100, 102, 104, 106]);
    expect(r.timedPoints.map((p) => p.segmentStart === true)).toEqual([false, false, false, true]);
  });
});

describe('parseGpx : un point daté trop tard n’efface pas la suite', () => {
  const LATE = '2026-10-01T22:00:00Z';
  /** Date du point `t`, en secondes depuis 10 h. */
  const at = (t: number) => new Date(Date.parse('2026-10-01T10:00:00Z') + t * 1000).toISOString();
  const lons = (from: number, to: number) => Array.from({ length: to - from }, (_, k) => 5 + (from + k) / 1000);
  const run = (from: number, to: number) => lons(from, to).map((lon, k) => pt(45, lon, at(from + k))).join('');

  it('au milieu : tous les autres points sont lus, sans fausse reprise', () => {
    const r = parseGpx(gpx(`<trk><trkseg>${run(0, 30)}${pt(45, 6, LATE, '<speed>9</speed>')}${run(31, 60)}</trkseg></trk>`));
    expect(r.rawPoints.map((p) => p.lon)).toEqual([...lons(0, 30), ...lons(31, 60)]);
    expect(r.rawPoints.some((p) => p.segmentStart)).toBe(false);
    // La vitesse de l'appareil se cherche sur les seuls points gardés.
    expect(r.hasDeviceSpeed).toBe(false);
  });

  it('en tête de segment : la reprise passe au suivant gardé', () => {
    const r = parseGpx(gpx(`<trk><trkseg>${run(0, 30)}</trkseg><trkseg>${pt(45, 6, LATE)}${run(300, 330)}</trkseg></trk>`));
    expect(r.rawPoints.map((p) => p.lon)).toEqual([...lons(0, 30), ...lons(300, 330)]);
    expect(r.rawPoints.flatMap((p, k) => (p.segmentStart ? [k] : []))).toEqual([30]);
  });

  it('en fin de segment, ou seul dans le sien : une seule reprise, au segment suivant', () => {
    for (const between of [`${pt(45, 6, LATE)}</trkseg><trkseg>`, `</trkseg><trkseg>${pt(45, 6, LATE)}</trkseg><trkseg>`]) {
      const r = parseGpx(gpx(`<trk><trkseg>${run(0, 30)}${between}${run(300, 330)}</trkseg></trk>`));
      expect(r.rawPoints.map((p) => p.lon)).toEqual([...lons(0, 30), ...lons(300, 330)]);
      expect(r.rawPoints.flatMap((p, k) => (p.segmentStart ? [k] : []))).toEqual([30]);
    }
  });

  it('en tête du fichier : le premier point gardé ouvre la trace, sans reprise', () => {
    const r = parseGpx(gpx(`<trk><trkseg>${pt(45, 6, LATE)}</trkseg><trkseg>${run(0, 30)}</trkseg></trk>`));
    expect(r.rawPoints.map((p) => p.lon)).toEqual(lons(0, 30));
    expect(r.rawPoints.some((p) => p.segmentStart)).toBe(false);
  });

  it('un point écarté pour sa position ne compte pas dans l’ordre du temps', () => {
    const zeros = Array.from({ length: 5 }, () => pt(0, 0, at(1))).join('');
    const r = parseGpx(gpx(`<trk><trkseg>${run(0, 4)}${zeros}${run(4, 8)}</trkseg></trk>`));
    expect(r.rawPoints.map((p) => p.lon)).toEqual(lons(0, 8));
  });

  it('points sans position (muscu) : même règle, reprise comprise', () => {
    const timed = (from: number, to: number) => Array.from({ length: to - from }, (_, k) => `<trkpt><time>${at(from + k)}</time></trkpt>`).join('');
    const late = `<trkpt><time>${LATE}</time></trkpt>`;
    const r = parseGpx(gpx(`<trk><trkseg>${timed(0, 10)}${late}${timed(11, 20)}</trkseg><trkseg>${late}${timed(60, 70)}</trkseg></trk>`));
    expect(r.timedPoints.map((p) => p.time)).toEqual([...Array.from({ length: 10 }, (_, k) => at(k)), ...Array.from({ length: 9 }, (_, k) => at(11 + k)), ...Array.from({ length: 10 }, (_, k) => at(60 + k))]);
    expect(r.timedPoints.flatMap((p, k) => (p.segmentStart ? [k] : []))).toEqual([19]);
  });

  it('une trace avec et sans position : un intrus d’une liste ne touche pas l’autre', () => {
    const r = parseGpx(gpx(`<trk><trkseg>${run(0, 10)}<trkpt><time>${LATE}</time></trkpt>${run(10, 20)}</trkseg></trk>`));
    expect(r.rawPoints).toHaveLength(20);
    expect(r.timedPoints).toHaveLength(1);
  });
});

describe('parseGpx : un seul parcours des descendants par point (lot 56)', () => {
  /** Copie gelée de la recherche d'avant le lot 56 : nom qualifié, sinon premier descendant de ce nom local, champ par champ. */
  const frozenFind = (element: Element, localName: string): Element | null => {
    const direct = element.getElementsByTagName(localName)[0];
    if (direct) return direct;
    const all = element.getElementsByTagName('*');
    for (let i = 0; i < all.length; i++) if (all[i].localName === localName) return all[i];
    return null;
  };
  const frozenNumber = (element: Element, name: string): number | undefined => {
    const node = frozenFind(element, name);
    if (!node || node.textContent === null) return undefined;
    const value = parseFloat(node.textContent.trim());
    return isFinite(value) ? value : undefined;
  };

  it('mêmes champs que la recherche champ par champ : préfixes, doublons, nom qualifié imbriqué, champ illisible', () => {
    const inners = [
      '<ele>3</ele><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>150</gpxtpx:hr><gpxtpx:cad>80</gpxtpx:cad><gpxtpx:speed>4.5</gpxtpx:speed><gpxtpx:course>91</gpxtpx:course></gpxtpx:TrackPointExtension></extensions>',
      // Un champ préfixé avant le même sans préfixe, imbriqué : le nom qualifié l'emporte.
      '<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>140</gpxtpx:hr><x><hr>141</hr></x></gpxtpx:TrackPointExtension></extensions><ele>7</ele>',
      // Deux champs préfixés : le premier ; un premier illisible ne cède pas au suivant.
      '<extensions><gpxdata:speed xmlns:gpxdata="urn:x">abc</gpxdata:speed><gpxtpx:speed>5</gpxtpx:speed><a:cad xmlns:a="urn:a">70</a:cad><b:cad xmlns:b="urn:b">71</b:cad></extensions>',
      '<speed>6.2</speed><course>400</course><ele> 12.5 </ele>',
      '<extensions><gpxtpx:TrackPointExtension><gpxtpx:speed>3</gpxtpx:speed></gpxtpx:TrackPointExtension><speed>2</speed></extensions>',
    ];
    const xml = gpx(`<trk><trkseg>${inners.map((inner, k) => pt(45, 5 + k * 0.001, `2026-10-01T10:00:0${k}Z`, inner)).join('')}</trkseg></trk>`);
    const r = parseGpx(xml);
    const trkpts = new XmlDomParser().parseFromString(xml, 'application/xml').getElementsByTagName('trkpt');
    expect(r.rawPoints).toHaveLength(inners.length);
    r.rawPoints.forEach((p, k) => {
      const trkpt = trkpts[k] as unknown as Element;
      const speed = frozenNumber(trkpt, 'speed');
      const course = frozenNumber(trkpt, 'course');
      expect(p).toEqual({
        lat: 45, lon: 5 + k * 0.001, time: `2026-10-01T10:00:0${k}Z`, rawTimeMs: Date.parse(`2026-10-01T10:00:0${k}Z`),
        ele: frozenNumber(trkpt, 'ele'),
        speedMs: speed === undefined || speed < 0 || speed > 100 ? undefined : speed,
        courseDeg: course !== undefined && course >= 0 && course <= 360 ? course : undefined,
        hr: frozenNumber(trkpt, 'hr'),
        cadence: frozenNumber(trkpt, 'cad'),
      });
    });
    // Les cas voulus sont bien là.
    expect(r.rawPoints.map((p) => p.hr)).toEqual([150, 141, undefined, undefined, undefined]);
    expect(r.rawPoints.map((p) => p.speedMs)).toEqual([4.5, undefined, undefined, 6.2, 2]);
    expect(r.rawPoints[2].cadence).toBe(70);
  });
});

describe('parseGpx : lecture du XML sans DOMParser (lot 126)', () => {
  const T = (s: number) => `2026-10-01T10:00:${String(s).padStart(2, '0')}Z`;
  const trk = (points: string, head = '') => gpx(`<trk>${head}<trkseg>${points}</trkseg></trk>`);

  it('décode entités et CDATA dans le nom et dans l’heure', () => {
    const r = parseGpx(trk(`<trkpt lat="45" lon="5"><time>2026-10-01T10:00:0&#48;Z</time></trkpt><trkpt lat="45" lon="5.001"><time><![CDATA[${T(1)}]]></time></trkpt>`,
      '<name>A &amp; B &lt;&#233;&#x45;&gt; &quot;&apos; <![CDATA[<c> & d]]></name>'));
    expect(r.trackName).toBe(`A & B <éE> "' <c> & d`);
    expect(r.rawPoints.map((p) => p.time)).toEqual([T(0), T(1)]);
  });

  it('saute un commentaire dans l’heure, garde le texte d’un élément dans l’heure', () => {
    const r = parseGpx(trk(`<trkpt lat="45" lon="5"><time>2026-10-01T10:00<!-- :59 -->:02Z</time></trkpt><trkpt lat="45" lon="5.001"><time>2026-10-01<b>T10:00:03</b>Z</time></trkpt>`));
    expect(r.rawPoints.map((p) => p.time)).toEqual([T(2), T(3)]);
  });

  it('ramène CRLF et CR à une fin de ligne dans le nom', () => {
    expect(parseGpx(trk(`<trkpt lat="45" lon="5"><time>${T(0)}</time></trkpt>`, '<name> Ligne 1\r\nLigne 2\rLigne 3 </name>')).trackName).toBe('Ligne 1\nLigne 2\nLigne 3');
  });

  it('lit lat et lon entre apostrophes, dans l’autre ordre, avec des blancs autour de =', () => {
    const r = parseGpx(trk(`<trkpt lon='5' lat='45'><time>${T(0)}</time></trkpt><trkpt lon = "5.001"  lat= '45.5' ><time>${T(1)}</time></trkpt >`));
    expect(r.rawPoints.map((p) => [p.lat, p.lon])).toEqual([[45, 5], [45.5, 5.001]]);
  });

  it('un point fermé sur lui-même : sans heure pour la trace, gardé pour le tracé', () => {
    const xml = trk(`<trkpt lat="45" lon="5"/><trkpt lat="45" lon="5.001" /><trkpt lat="45" lon="5.002"><time>${T(2)}</time></trkpt>`);
    expect(parseGpx(xml).rawPoints.map((p) => p.lon)).toEqual([5.002]);
    expect(parseGpxPath(xml).points.map((p) => p.lon)).toEqual([5, 5.001, 5.002]);
  });

  it('un point préfixé (gpx:trkpt) n’est pas lu, comme par le DOM', () => {
    const xml = gpx(`<trk><trkseg><g:trkpt xmlns:g="urn:g" lat="1" lon="1"><time>${T(0)}</time></g:trkpt><trkpt lat="45" lon="5"><time>${T(1)}</time></trkpt></trkseg></trk>`);
    expect(parseGpx(xml).rawPoints.map((p) => p.lon)).toEqual([5]);
  });

  it('un <parsererror> dans un fichier bien formé le fait refuser, comme avant', () => {
    expect(() => parseGpx(gpx('<parsererror>x</parsererror>'))).toThrow(MALFORMED);
    expect(() => parseGpxPath(gpx('<parsererror>x</parsererror>'))).toThrow(MALFORMED);
  });

  it('ignore le BOM, avec ou sans déclaration XML', () => {
    const body = `<gpx ${NS}><trk><name>Bom</name><trkseg><trkpt lat="45" lon="5"><time>${T(0)}</time></trkpt></trkseg></trk></gpx>`;
    const bom = String.fromCharCode(0xfeff);
    for (const xml of [`${bom}<?xml version="1.0" encoding="UTF-8"?>${body}`, bom + body]) {
      const r = parseGpx(xml);
      expect(r.rawPoints).toHaveLength(1);
      expect(r.trackName).toBe('Bom');
    }
  });

  it.each([
    ['vide', ''],
    ['blancs seuls', ' \n\t '],
    ['texte seul', 'pas du XML'],
    ['texte avant la racine', `x<gpx ${NS}/>`],
    ['tronqué', gpx(`<trk><trkseg><trkpt lat="45" lon="5"><time>${T(0)}</time></trkpt>`).slice(0, -20)],
    ['balises croisées', gpx('<trk><name>a</trk></name>')],
    ['balise non fermée', '<gpx><trk></gpx>'],
    ['contenu après la racine', `${gpx('')}<gpx/>`],
    ['texte après la racine', `${gpx('')}x`],
    ['préfixe non déclaré', gpx('<trk><x:name>a</x:name></trk>')],
    ['préfixe d’attribut non déclaré', gpx('<trk x:a="1"/>')],
    ['attribut en double', gpx('<trk><trkseg><trkpt lat="45" lat="46" lon="5"/></trkseg></trk>')],
    ['attribut sans guillemets', gpx('<trk><trkseg><trkpt lat=45 lon="5"/></trkseg></trk>')],
    ['attributs sans blanc entre eux', gpx('<trk><trkseg><trkpt lat="45"lon="5"/></trkseg></trk>')],
    ['< dans une valeur', gpx('<trk a="<"/>')],
    ['< seul dans un texte', gpx('<trk><name>a < b</name></trk>')],
    ['déclaration pas en tête', ` ${gpx('')}`],
    ['déclaration dans la racine', `<gpx><?xml version="1.0"?></gpx>`],
    ['commentaire à double tiret', gpx('<!-- a -- b -->')],
    ['commentaire non fermé', gpx('<!-- a')],
    ['CDATA hors de la racine', `<![CDATA[x]]>${gpx('')}`],
    ['DOCTYPE après la racine', `${gpx('')}<!DOCTYPE gpx>`],
    ['caractère de contrôle', gpx('<trk><name>a\u0001</name></trk>')],
    ['UTF-16 lu en UTF-8 (octets nuls)', '<\u0000g\u0000p\u0000x\u0000/\u0000>\u0000'],
    // Lus par xmldom, refusés par Chrome : on suit Chrome.
    [']]> dans un texte', gpx('<trk><name>a ]]> b</name></trk>')],
    ['référence à un caractère interdit dans un texte', gpx('<trk><name>a&#0;</name></trk>')],
    ['référence à un caractère interdit dans un attribut', gpx('<trk><trkseg><trkpt lat="45&#x1;" lon="5"/></trkseg></trk>')],
  ])('refuse avec le message de l’application : %s', (_, xml) => {
    expect(() => parseGpx(xml)).toThrow(MALFORMED);
    expect(() => parseGpxPath(xml)).toThrow(MALFORMED);
  });

  it(']]> et une référence interdite sont permis là où le navigateur les permet : attribut, commentaire, CDATA', () => {
    const r = parseGpx(gpx(`<trk desc="a ]]> b"><!-- &#0; ]]> --><name><![CDATA[&#0;]]> &#233;</name><trkseg><trkpt lat="4&#53;" lon="5"><time>${T(0)}</time></trkpt></trkseg></trk>`));
    expect(r.trackName).toBe('&#0; é');
    expect(r.rawPoints.map((p) => p.lat)).toEqual([45]);
  });

  it('une entité inconnue ou un & seul restent tels quels (décision 2 du 04/11)', () => {
    expect(parseGpx(gpx('<trk><name>Pêche & voile &inconnue;</name></trk>')).trackName).toBe('Pêche & voile &inconnue;');
  });

  it.each([1, 5])('une trace de 10 min à %i Hz : chaque point lu, segments et extensions compris', (hz) => {
    const n = 600 * hz;
    const t0 = Date.parse(T(0));
    const points = Array.from({ length: n }, (_, i) =>
      `<trkpt lat="${45 + i * 1e-5}" lon="5"><ele>${i % 50}</ele><time>${new Date(t0 + (i * 1000) / hz).toISOString()}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${100 + (i % 60)}</gpxtpx:hr><gpxtpx:speed>${(i % 30) / 10}</gpxtpx:speed></gpxtpx:TrackPointExtension></extensions></trkpt>`);
    const half = n / 2;
    const r = parseGpx(gpx(`<trk><trkseg>\n${points.slice(0, half).join('\n')}\n</trkseg><trkseg>\r\n${points.slice(half).join('\r\n')}</trkseg></trk>`));
    expect(r.rawPoints).toHaveLength(n);
    expect(r.rawPoints.flatMap((p, i) => (p.segmentStart ? [i] : []))).toEqual([half]);
    expect(r.rawPoints[n - 1]).toMatchObject({ ele: (n - 1) % 50, hr: 100 + ((n - 1) % 60), speedMs: ((n - 1) % 30) / 10 });
    expect(r.rawPoints[n - 1].rawTimeMs! - r.rawPoints[0].rawTimeMs!).toBe(((n - 1) * 1000) / hz);
  });
});

/** Heure du point à la seconde `s` (moins d'une minute). */
const at = (s: number) => `2026-10-01T10:00:${String(s).padStart(2, '0')}Z`;

describe('parseGpx : positions hors du globe et (0, 0) (lot 239)', () => {
  it('écarte les (0, 0) de tête et les positions hors de la Terre, garde un zéro seul', () => {
    const xml = gpx(`<trk><trkseg>${[
      pt(0, 0, at(0)), pt(0, 0, at(1)), pt(0, 0, at(2)), pt(43.5, 3.9, at(3)), pt(200, 3.9, at(4)), pt(43.5, 400, at(5)), pt(0, 3.9, at(6)), pt(43.5, 0, at(7)),
    ].join('')}</trkseg></trk>`);
    expect(parseGpx(xml).rawPoints.map((p) => [p.lat, p.lon])).toEqual([[43.5, 3.9], [0, 3.9], [43.5, 0]]);
    expect(parseGpxPath(xml).points.map((p) => [p.lat, p.lon])).toEqual([[43.5, 3.9], [0, 3.9], [43.5, 0]]);
  });

  it('un (0, 0) écarté en tête d’un segment ne fait pas perdre la reprise', () => {
    const xml = gpx(`<trk><trkseg>${pt(43.5, 3.9, at(0))}</trkseg><trkseg>${pt(0, 0, at(5))}${pt(43.5, 3.901, at(6))}</trkseg></trk>`);
    expect(parseGpx(xml).rawPoints.map((p) => [p.lat, p.segmentStart])).toEqual([[43.5, undefined], [43.5, true]]);
  });

  it('un point sans position reste dans timedPoints, à côté d’un (0, 0) écarté', () => {
    const xml = gpx(`<trk><trkseg>${pt(43.5, 3.9, at(0))}<trkpt><time>${at(1)}</time></trkpt>${pt(0, 0, at(2))}</trkseg></trk>`);
    const r = parseGpx(xml);
    expect(r.rawPoints.map((p) => p.time)).toEqual([at(0)]);
    expect(r.timedPoints.map((p) => p.time)).toEqual([at(1)]);
  });

  it('une vraie position sans heure ne compte pas : le fichier reste lu comme avant', () => {
    const xml = gpx(`<trk><trkseg>${pt(43.5, 3.9, null)}${pt(0, 0, at(1))}${pt(0, 0, at(2))}</trkseg></trk>`);
    expect(parseGpx(xml).rawPoints.map((p) => [p.lat, p.lon])).toEqual([[0, 0], [0, 0]]);
  });

  it('un fichier sans aucune position valable (tapis, salle) est lu comme avant : tous ses points gardés', () => {
    const xml = gpx(`<trk><trkseg>${[pt(0, 0, at(0)), pt(0, 0, at(1)), pt(200, 3.9, at(2))].join('')}</trkseg></trk>`);
    expect(parseGpx(xml).rawPoints.map((p) => [p.lat, p.lon])).toEqual([[0, 0], [0, 0], [200, 3.9]]);
    expect(parseGpxPath(xml).points.map((p) => [p.lat, p.lon])).toEqual([[0, 0], [0, 0], [200, 3.9]]);
  });

  it.each([1, 5])('à %i Hz, les mêmes instants gardés : 10 s de (0, 0) en tête, puis 20 s de trace', (hz) => {
    const t0 = Date.parse(at(0));
    const points = Array.from({ length: 30 * hz }, (_, i) => {
      const time = new Date(t0 + (i * 1000) / hz).toISOString();
      return i < 10 * hz ? pt(0, 0, time) : pt(43.5 + i * 1e-5, 3.9, time);
    });
    const kept = parseGpx(gpx(`<trk><trkseg>${points.join('')}</trkseg></trk>`)).rawPoints;
    expect(kept).toHaveLength(20 * hz);
    expect(kept[0].rawTimeMs! - t0).toBe(10_000);
  });
});

describe('plafonds du lecteur : un fichier fabriqué exprès est refusé vite (repris de Gtracker, lot 239)', () => {
  /** Lecture chronométrée : refus « mal formé », en moins de 2 s (une machine chargée par d'autres tests en parallèle). */
  const refusedQuickly = (xml: string) => {
    const t0 = performance.now();
    expect(() => parseGpx(xml)).toThrow(MALFORMED);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(2000);
    return ms;
  };
  const attributes = (n: number) => Array.from({ length: n }, (_, k) => `a${k}="${k}"`).join(' ');

  it('une balise à 65 attributs est refusée, à 64 elle passe', () => {
    const tag = (n: number) => gpx(`<trk><trkseg><trkpt lat="45" lon="5" ${attributes(n - 2)}><time>${at(0)}</time></trkpt></trkseg></trk>`);
    expect(parseGpx(tag(64)).rawPoints).toHaveLength(1);
    refusedQuickly(tag(65));
    // La forme de l'attaque : des dizaines de milliers d'attributs sur une seule balise.
    refusedQuickly(gpx(`<trk ${attributes(80_000)}/>`));
  });

  it('des points imbriqués sur cinq niveaux sont refusés, sur quatre ils passent', () => {
    const nested = (depth: number) =>
      gpx(`<trk><trkseg>${'<trkpt lat="45" lon="5">'.repeat(depth)}<time>${at(0)}</time>${'</trkpt>'.repeat(depth)}</trkseg></trk>`);
    expect(parseGpx(nested(4)).rawPoints).toHaveLength(4);
    refusedQuickly(nested(5));
    refusedQuickly(nested(32_000));
  });

  it('65 déclarations d’espace de noms en portée sont refusées, 64 passent', () => {
    // La racine en déclare une (`gpxtpx`) ; chaque élément imbriqué en ajoute une.
    const doc = (count: number) => {
      const extra = count - 1;
      const open = Array.from({ length: extra }, (_, k) => `<e${k} xmlns:n${k}="urn:${k}">`).join('');
      const close = Array.from({ length: extra }, (_, k) => `</e${extra - 1 - k}>`).join('');
      return gpx(`<extensions>${open}${close}</extensions><trk><trkseg>${pt(45, 5, at(0))}</trkseg></trk>`);
    };
    expect(parseGpx(doc(64)).rawPoints).toHaveLength(1);
    refusedQuickly(doc(65));
    const deep = 50_000;
    refusedQuickly(gpx(`${Array.from({ length: deep }, (_, k) => `<e xmlns:n${k}="u">`).join('')}${'</e>'.repeat(deep)}`));
  });

  it('un GPX honnête de 4 h à 5 points par seconde passe : Doppler, FC, cap, 12 espaces de noms, un par point', () => {
    const roots = Array.from({ length: 10 }, (_, k) => `xmlns:ns${k}="http://example.com/ns${k}"`).join(' ');
    const head = `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="montre" ${NS} ${roots}><trk><name>4 h</name><trkseg>`;
    const n = 4 * 3600 * 5;
    const t0 = Date.parse(at(0));
    const parts: string[] = [head];
    for (let i = 0; i < n; i++) {
      parts.push(
        `<trkpt lat="${(43.5 + i * 1e-6).toFixed(7)}" lon="3.9"><ele>1.2</ele><time>${new Date(t0 + i * 200).toISOString()}</time>` +
          `<extensions><gpxtpx:TrackPointExtension xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">` +
          `<gpxtpx:hr>${120 + (i % 40)}</gpxtpx:hr><gpxtpx:speed>${(5 + (i % 30) / 10).toFixed(1)}</gpxtpx:speed><gpxtpx:course>${i % 360}</gpxtpx:course>` +
          `</gpxtpx:TrackPointExtension></extensions></trkpt>\n`,
      );
    }
    parts.push('</trkseg></trk></gpx>');
    const r = parseGpx(parts.join(''));
    expect(r.rawPoints).toHaveLength(n);
    expect(r.hasDeviceSpeed).toBe(true);
    expect(r.rawPoints[n - 1]).toMatchObject({ hr: 120 + ((n - 1) % 40), courseDeg: (n - 1) % 360 });
  }, 30_000);
});
