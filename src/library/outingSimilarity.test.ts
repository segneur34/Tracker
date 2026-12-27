import { describe, expect, it } from 'vitest';
import { SPORT_FAMILIES } from '../core/sportProfiles';
import { at, mPerDegLon, ORIGIN } from '../test/geo.fixture';
import { gaussOf, seededRandom } from '../test/sailing.fixture';
import { OUTING_SIMILARITY_DEFAULTS, hasSimilarOutings, similarTo } from './outingSimilarity';
import { decodeOutingTrack, encodeOutingTrack, reduceOutingTrack, type OutingTrack } from './outingTrack';

/** Est puis nord, en mètres autour du départ. */
type Vertex = [number, number];

interface Recording {
  hz?: number;
  speedMs?: number;
  /** Écart type du bruit du GPS, qui dérive d'une seconde à l'autre, en mètres. */
  noiseM?: number;
  seed?: number;
  lat?: number;
}

/** Trace gardée d'une sortie le long de `path` : positions bruitées à 1 ou 5 Hz, réduites puis codées comme dans l'application. */
const record = (path: Vertex[], { hz = 1, speedMs = 3, noiseM = 4, seed = 1, lat = ORIGIN.lat }: Recording = {}): OutingTrack => {
  const gauss = gaussOf(seededRandom(seed));
  const keep = 0.95 ** (1 / hz);
  const fresh = Math.sqrt(1 - keep * keep) * noiseM;
  const origin = { lat, lon: ORIGIN.lon };
  const points = [];
  let [driftE, driftN, carryM] = [0, 0, 0];
  for (let i = 1; i < path.length; i++) {
    const [[e0, n0], [e1, n1]] = [path[i - 1], path[i]];
    const lengthM = Math.hypot(e1 - e0, n1 - n0);
    for (; carryM < lengthM; carryM += speedMs / hz) {
      driftE = keep * driftE + fresh * gauss();
      driftN = keep * driftN + fresh * gauss();
      const t = carryM / lengthM;
      points.push(at(e0 + (e1 - e0) * t + driftE, n0 + (n1 - n0) * t + driftN, origin));
    }
    carryM -= lengthM;
  }
  return decodeOutingTrack(encodeOutingTrack(reduceOutingTrack(points)));
};

const SIDES = 120;
/** Boucle bosselée de rayon moyen `radiusM` : 5,6 km pour 700 m ; `shape` change ses bosses. */
const loop = (radiusM: number, shape = 1): Vertex[] => Array.from({ length: SIDES + 1 }, (_, i) => {
  const a = (2 * Math.PI * i) / SIDES;
  const r = radiusM * (1 + 0.25 * Math.sin(3 * a + shape) + 0.12 * Math.sin(7 * a + 2 * shape));
  return [r * Math.cos(a), r * Math.sin(a)];
});
const reversed = (path: Vertex[]): Vertex[] => [...path].reverse();
/** La même boucle, partie plus loin d'une part `share` du tour. */
const startedAt = (path: Vertex[], share: number): Vertex[] => {
  const k = Math.round(share * (path.length - 1));
  return [...path.slice(k, -1), ...path.slice(0, k + 1)];
};
/** Le tour s'écarte de la boucle sur une part `share` de ses côtés. */
const detour = (path: Vertex[], share: number): Vertex[] => path.map(([e, n], i) => {
  const t = (i - 30) / (share * SIDES);
  const k = t > 0 && t < 1 ? 1 + 0.45 * Math.sin(Math.PI * t) : 1;
  return [e * k, n * k];
});
/** Même tour, `offsetM` plus loin du centre. */
const beside = (path: Vertex[], offsetM: number): Vertex[] => path.map(([e, n]) => {
  const k = 1 + offsetM / Math.hypot(e, n);
  return [e * k, n * k];
});
const laps = (path: Vertex[], count: number): Vertex[] => [path[0], ...Array.from({ length: count }, () => path.slice(1)).flat()];
const withApproach = (path: Vertex[], approachM: number): Vertex[] => {
  const gate: Vertex = [path[0][0] + approachM, path[0][1]];
  return [gate, ...path, gate];
};
/** Piste de 400 m : deux lignes droites et deux virages. */
const TRACK_400: Vertex[] = [
  [-42.2, -36.5], ...Array.from({ length: 9 }, (_, i): Vertex => { const a = Math.PI * (i / 8 - 0.5); return [42.2 + 36.5 * Math.cos(a), 36.5 * Math.sin(a)]; }),
  ...Array.from({ length: 9 }, (_, i): Vertex => { const a = Math.PI * (i / 8 + 0.5); return [-42.2 + 36.5 * Math.cos(a), 36.5 * Math.sin(a)]; }),
];

const HOME = loop(700);
const halfWay = HOME.slice(0, SIDES / 2 + 1);

/** Le verdict, qui doit être le même dans les deux sens de la comparaison. */
const similar = (a: OutingTrack, b: OutingTrack): boolean => {
  const verdict = similarTo(a)(b);
  expect(similarTo(b)(a)).toBe(verdict);
  return verdict;
};

const CASES: [name: string, from: Vertex[], to: Vertex[], expected: boolean][] = [
  ['le même parcours un autre jour', HOME, HOME, true],
  ['sens inverse', HOME, reversed(HOME), true],
  ['départ à l’opposé de la boucle', HOME, startedAt(HOME, 0.5), true],
  ['départ ailleurs et sens inverse', HOME, reversed(startedAt(HOME, 0.4)), true],
  ['300 m d’approche, aller et retour', HOME, withApproach(HOME, 300), true],
  ['l’autre trottoir, à 8 m', HOME, beside(HOME, 8), true],
  ['détour sur un dixième du tour', HOME, detour(HOME, 0.1), true],
  ['détour sur trois dixièmes du tour', HOME, detour(HOME, 0.3), false],
  ['parcours commun pour moitié', HOME, detour(HOME, 0.5), false],
  ['voie parallèle à 60 m', HOME, beside(HOME, 60), false],
  ['autre boucle du même départ', HOME, loop(700, 2.2), false],
  ['la boucle, et la même faite deux fois', HOME, laps(HOME, 2), false],
  ['deux fois la boucle, deux jours', laps(HOME, 2), laps(HOME, 2), true],
  ['aller seul, et aller-retour', halfWay, [...halfWay, ...reversed(halfWay).slice(1)], false],
  ['aller-retour, deux jours', [...halfWay, ...reversed(halfWay).slice(1)], [...halfWay, ...reversed(halfWay).slice(1)], true],
  ['le même tour, ailleurs', HOME, HOME.map(([e, n]) => [e + 5000, n]), false],
  ['piste : 10 et 11 tours', laps(TRACK_400, 10), laps(TRACK_400, 11), true],
  ['piste : 10 et 20 tours', laps(TRACK_400, 10), laps(TRACK_400, 20), false],
];

describe('sorties semblables', () => {
  for (const lat of [0, ORIGIN.lat, 60]) {
    it.each(CASES)(`latitude ${lat} : %s`, (_, from, to, expected) => {
      // Une cadence, puis l'autre, puis les deux mêlées.
      for (const [hzFrom, hzTo] of [[1, 1], [5, 5], [1, 5]]) {
        expect(similar(record(from, { hz: hzFrom, lat }), record(to, { hz: hzTo, lat, noiseM: 6, seed: 2 }))).toBe(expected);
      }
    });
  }

  it('un GPS mauvais, à 15 m près, ne change pas la réponse', () => {
    const [one, two] = [1, 5].map((hz) => record(HOME, { hz, noiseM: 15, seed: 9 }));
    expect(similar(record(HOME), one)).toBe(true);
    expect(similar(record(HOME), two)).toBe(true);
    expect(similar(record(laps(HOME, 2)), one)).toBe(false);
  });

  it('60 km à vélo : le même tour, à l’envers, et un autre', () => {
    const tour = loop(8200);
    const from = record(tour, { speedMs: 8 });
    expect(similar(from, record(reversed(tour), { speedMs: 8, noiseM: 6, seed: 2 }))).toBe(true);
    expect(similar(from, record(startedAt(tour, 0.3), { speedMs: 7, seed: 3 }))).toBe(true);
    expect(similar(from, record(loop(8200, 2.2), { speedMs: 8, seed: 4 }))).toBe(false);
  });

  it('une ligne droite de deux points se compare par ses segments', () => {
    const straight = Float64Array.from([at(0, 0), at(5000, 0)].flatMap(({ lat, lon }) => [lat, lon]));
    const dotted = Float64Array.from(Array.from({ length: 51 }, (_, i) => at(100 * i, 10)).flatMap(({ lat, lon }) => [lat, lon]));
    expect(similar(straight, dotted)).toBe(true);
    expect(straight[1]).toBeCloseTo(straight[3] - 5000 / mPerDegLon(ORIGIN.lat), 9);
  });

  it('trace vide, d’un seul point ou de moins de 100 m : semblable à rien, elle-même comprise', () => {
    const none = new Float64Array(0);
    const dot = Float64Array.from([ORIGIN.lat, ORIGIN.lon]);
    const short = record([[0, 0], [80, 0]], { noiseM: 0 });
    // Immobile une demi-heure : le GPS dérive, la trace ne va nulle part.
    const still = record(Array.from({ length: 1800 }, (_, i): Vertex => [i % 2, 0]), { noiseM: 5, speedMs: 1 });
    const walk = record([[0, 0], [120, 0]], { noiseM: 0 });
    for (const track of [none, dot, short, still]) for (const other of [none, dot, short, still, walk]) expect(similar(track, other)).toBe(false);
    expect(similar(walk, walk)).toBe(true);
  });

  it('les seuils sont ceux qu’on lui donne', () => {
    const [from, near] = [record(HOME), record(beside(HOME, 60), { seed: 2 })];
    expect(similarTo(from, { ...OUTING_SIMILARITY_DEFAULTS, corridorM: 90 })(near)).toBe(true);
    const half = record(detour(HOME, 0.3), { seed: 2 });
    expect(similarTo(from, { ...OUTING_SIMILARITY_DEFAULTS, minShare: 0.5, minLengthRatio: 0.5 })(half)).toBe(true);
    expect(similarTo(from, { ...OUTING_SIMILARITY_DEFAULTS, minLengthRatio: 0.4 })(record(laps(HOME, 2)))).toBe(true);
    expect(similarTo(from, { ...OUTING_SIMILARITY_DEFAULTS, minLengthM: 10_000 })(from)).toBe(false);
  });

  it('une trace déjà jugée garde son verdict', () => {
    const judge = similarTo(record(HOME));
    const other = record(HOME, { seed: 2 });
    expect(judge(other)).toBe(true);
    // La trace est vidée sous ses pieds : elle n'est pas relue.
    other.fill(0);
    expect(judge(other)).toBe(true);
  });

  it('ni la voile ni le surf n’en ont', () => {
    expect(SPORT_FAMILIES.filter(hasSimilarOutings)).toEqual(['course', 'velo', 'fractionne']);
  });
});
