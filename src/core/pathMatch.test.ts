import { describe, expect, it } from 'vitest';
import { walk, winding, type Vertex, type Walk } from '../test/comparePath.fixture';
import { median } from './basics';
import { crossingAt, gateAt, gateCrossing, pathRuns, runTime, slicePath, stoppedNear, straightAt } from './pathMatch';
import { SPORT_PROFILES } from './sportProfiles';

const rules = SPORT_PROFILES.running.compare!;
const road = winding(0, 2000);
/** Allure qui va et vient de 2 à 4 m/s, autrement que le pas de la trace. */
const uneven = (m: number) => 3 + Math.sin(m / 37);
const base = walk(road);

/** Temps mesuré de `path` entre les cases `i0` et `i1` de la base, par les portes de la base. */
const timed = (path: ReturnType<typeof walk>['path'], i0: number, i1: number) => {
  const run = pathRuns(base.path, path, rules).find((r) => r.i0 <= i0 && r.i1 >= i1);
  if (!run) return null;
  const [from, to] = [i0, i1].map((i) => gateCrossing(path, gateAt(base.path, i, rules), run.map[i - run.i0], rules));
  return from && to && runTime(path, from, to, rules);
};
const spanM = (r: { i0: number; i1: number }) => (r.i1 - r.i0) * 10;

describe('pathRuns', () => {
  it('retrouve tout le chemin refait, dans le même sens seulement', () => {
    const [run, ...more] = pathRuns(base.path, walk(road, { speedMs: 2.4, noiseM: 3, seed: 5 }).path, rules);
    expect(more).toEqual([]);
    expect(spanM(run)).toBeGreaterThan(base.lengthM - 40);
    expect(run.map).toHaveLength(run.i1 - run.i0 + 1);
    expect(pathRuns(base.path, walk([...road].reverse()).path, rules)).toEqual([]);
  });

  it('une sortie d’ailleurs, vide ou d’un seul point ne partage rien', () => {
    expect(pathRuns(base.path, walk(winding(5000, 6000)).path, rules)).toEqual([]);
    expect(pathRuns(base.path, slicePath(base.path, 0, 0), rules)).toEqual([]);
    expect(pathRuns(slicePath(base.path, 0, -1), base.path, rules)).toEqual([]);
  });

  it('une sortie qui rejoint le chemin par le milieu n’en refait que la suite', () => {
    const joining = walk([[1000, 700], ...winding(1000, 2000)]);
    const [run, ...more] = pathRuns(base.path, joining.path, rules);
    expect(more).toEqual([]);
    // La base est au même endroit que l'est 1000 un peu après 1 000 m : le chemin est sinueux.
    const joinM = walk(winding(0, 1000)).lengthM;
    expect(Math.abs(run.i0 * 10 - joinM)).toBeLessThan(50);
    expect(run.i1 * 10).toBeGreaterThan(base.lengthM - 40);
  });

  it('un petit écart ne coupe rien, un détour coupe en deux', () => {
    const straight: Vertex[] = [[0, 0], [2000, 0]];
    const line = walk(straight).path;
    const around = (halfM: number, outM: number) => walk([[0, 0], [1000 - halfM, 0], [1000 - halfM, outM], [1000 + halfM, outM], [1000 + halfM, 0], [2000, 0]]).path;
    expect(pathRuns(line, around(15, 35), rules)).toHaveLength(1);
    expect(pathRuns(line, around(100, 200), rules)).toHaveLength(2);
  });

  it('deux tours de l’autre : deux passages, et un seul par arrivée', () => {
    const lap: Vertex[] = [[0, 0], [400, 0], [400, 300], [0, 300], [0, 0]];
    const one = walk(lap).path;
    const two = walk([...lap, ...lap.slice(1)], { noiseM: 2 }).path;
    const runs = pathRuns(slicePath(one, 5, 135), two, rules);
    expect(runs).toHaveLength(2);
    expect(Math.abs(runs[1].map[0] - runs[0].map[0]) * 10).toBeGreaterThan(1300);
  });

  it('ressortir du départ puis y rentrer ne compte pas la même montée deux fois', () => {
    const climb = walk([[0, 0], [800, 0]]).path;
    for (const outM of [15, 30, 40, 80, 200]) {
      const hesitant = walk([[0, 0], [10, 0], [10, outM], [-10, outM], [-10, 0], [800, 0]]).path;
      expect(pathRuns(climb, hesitant, rules), `sortie à ${outM} m`).toHaveLength(1);
    }
  });
});

describe('portes et temps', () => {
  it('même temps à 1 Hz, à 5 Hz et avec une position toutes les 5 s', () => {
    // La même allure partout sur 1 km, un arrêt au milieu : le temps vrai est connu.
    for (const [everyS, tolerance] of [[1, 0.3], [0.2, 0.3], [5, 0.6]] as const) {
      const other = walk(road, { everyS, speedMs: uneven, stops: [{ atM: 1003, s: 42 }] });
      const time = timed(other.path, 50, 150)!;
      expect(Math.abs(time.clockS - (other.trueTimeAt(1500) - other.trueTimeAt(500))), `${everyS} s`).toBeLessThan(tolerance);
      expect(Math.abs(time.stopS - 42), `${everyS} s`).toBeLessThanOrEqual(everyS + 0.5);
    }
  });

  it('l’erreur d’une porte lue sur la grille de 10 m reste loin sous 0,5 s, sur un chemin sinueux à allure changeante', () => {
    const errors = (options: Walk) => {
      const other = walk(road, { speedMs: uneven, ...options });
      const run = pathRuns(base.path, other.path, rules)[0];
      return Array.from({ length: 180 }, (_, k) => 10 + k).map((i) => {
        const crossing = gateCrossing(other.path, gateAt(base.path, i, rules), run.map[i - run.i0], rules)!;
        return Math.abs(crossing.tS - other.trueTimeAt(i * 10));
      });
    };
    for (const everyS of [1, 0.2]) {
      const all = errors({ everyS });
      expect(median(all)).toBeLessThan(0.1);
      expect(Math.max(...all)).toBeLessThan(0.3);
    }
    // Décalée du pas de la base, la grille de l'autre ne tombe plus sur les portes.
    const shifted = walk([[-7, -2.8], ...road], { speedMs: uneven });
    const lead = shifted.lengthM - base.lengthM;
    const run = pathRuns(base.path, shifted.path, rules)[0];
    const off = Array.from({ length: 180 }, (_, k) => 10 + k).map((i) =>
      Math.abs(gateCrossing(shifted.path, gateAt(base.path, i, rules), run.map[i - run.i0], rules)!.tS - shifted.trueTimeAt(i * 10 + lead)));
    expect(median(off)).toBeLessThan(0.1);
    expect(Math.max(...off)).toBeLessThan(0.5);
  });

  it('une pause de l’enregistrement compte dans le temps, et en arrêt', () => {
    const other = walk(road, { stops: [{ atM: 1004, s: 120, paused: true }] });
    const time = timed(other.path, 50, 150)!;
    expect(time.clockS).toBeCloseTo(1000 / 3 + 120, 0);
    expect(time.stopS).toBeGreaterThan(118);
    expect(time.stopS).toBeLessThan(124);
  });

  it('pas de porte franchie trop de côté, à l’envers, ni loin de la case attendue', () => {
    const line = walk([[0, 0], [600, 0]]).path;
    const gate = gateAt(line, 30, rules);
    const beside = (northM: number, reverse = false) => {
      const path: Vertex[] = [[0, northM], [600, northM]];
      return walk(reverse ? path.reverse() : path).path;
    };
    expect(gateCrossing(beside(35), gate, 30, rules)?.tS).toBeCloseTo(100, 1);
    expect(gateCrossing(beside(45), gate, 30, rules)).toBeNull();
    expect(gateCrossing(beside(0, true), gate, 30, rules)).toBeNull();
    expect(gateCrossing(beside(0), gate, 36, rules)).toBeNull();
    // Arrivée par le côté : elle passe la ligne de la porte 38 m avant de rejoindre le chemin, ce n'est pas la franchir.
    const joining = walk([[200, -38], [301, -38], [301, 0], [600, 0]]).path;
    expect(gateCrossing(joining, gate, 14, rules)).toBeNull();
  });

  it('une porte se pose en ligne droite, dans un large virage ou sur un petit tour, pas dans un angle droit ni sur un demi-tour', () => {
    const straightCells = (vertices: Vertex[]) => {
      const { path } = walk(vertices);
      return Array.from(path.lat, (_, i) => straightAt(path, i, rules));
    };
    const circle: Vertex[] = Array.from({ length: 41 }, (_, i) => [64 * Math.cos((i * Math.PI) / 20), 64 * Math.sin((i * Math.PI) / 20)]);
    for (const shape of [road, circle]) expect(straightCells(shape).every(Boolean)).toBe(true);
    // Seules les cases voisines du virage, à 300 m, sont écartées.
    for (const shape of [[[0, 0], [300, 0], [300, 300]], [[0, 0], [300, 0], [300, 4], [0, 4]]] as Vertex[][]) {
      expect(straightCells(shape).flatMap((ok, i) => (ok ? [] : [i]))).toEqual([29, 30, 31]);
    }
  });

  it('un arrêt de 3 s et plus interdit une porte à 10 m de lui, pas plus loin', () => {
    const { path } = walk(road, { stops: [{ atM: 1005, s: 8 }] });
    expect(stoppedNear(path, 100, rules)).toBe(true);
    expect(stoppedNear(path, 101, rules)).toBe(true);
    expect(stoppedNear(path, 97, rules)).toBe(false);
    expect(stoppedNear(path, 104, rules)).toBe(false);
    expect(stoppedNear(walk(road, { stops: [{ atM: 1005, s: 2 }] }).path, 100, rules)).toBe(false);
  });

  it('la FC moyenne est pondérée par le temps, et manque si la moitié du temps n’en a pas', () => {
    // 500 m à 5 m/s et 100 battements, puis 500 m à 2 m/s et 160.
    const heart = (m: number) => (m < 1000 ? 100 : 160);
    const run = walk(road, { speedMs: (m) => (m < 1000 ? 5 : 2), hr: heart }).path;
    const between = (path: typeof run, a: number, b: number) => runTime(path, crossingAt(path, a), crossingAt(path, b), rules)!;
    expect(between(run, 50, 150).hrBpm).toBeCloseTo((100 * 100 + 250 * 160) / 350, 0);
    expect(between(walk(road, { hr: (m) => (m < 1600 ? 150 : NaN) }).path, 50, 150).hrBpm).toBeCloseTo(150, 6);
    expect(between(walk(road, { hr: (m) => (m < 800 ? 150 : NaN) }).path, 50, 150).hrBpm).toBeNull();
    expect(between(base.path, 50, 150).hrBpm).toBeNull();
    expect(runTime(run, crossingAt(run, 80), crossingAt(run, 80), rules)).toBeNull();
  });
});

describe('profil', () => {
  it('la comparaison est réservée au pied et au vélo', () => {
    const compared = Object.values(SPORT_PROFILES).filter((p) => p.compare !== null).map((p) => p.id);
    expect(compared.sort()).toEqual(['bike-intervals', 'cycling', 'run-intervals', 'run-test', 'running']);
  });
});
