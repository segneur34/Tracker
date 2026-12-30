import { describe, expect, it } from 'vitest';
import { slicePath } from '../core/pathMatch';
import { SPORT_PROFILES } from '../core/sportProfiles';
import { walk, winding, type Vertex, type Walk } from '../test/comparePath.fixture';
import { compareTable, gapKind, neighboursBySlices, neighboursOf, passagesOn } from './compareTable';

const rules = SPORT_PROFILES.running.compare!;
const DAY_S = 86_400;
const road = winding(0, 3000);
/** Une sortie d'un autre jour sur ce chemin. */
const outing = (vertices: Vertex[], day: number, options: Walk = {}) => walk(vertices, { startS: day * DAY_S, ...options }).path;
const base = outing(road, 0);
const borders = (table: ReturnType<typeof compareTable>) => table.sections.map((s) => [s.fromM, s.toM]);

describe('neighboursOf', () => {
  it('range les sorties par chemin commun, sans celles d’ailleurs, en sens inverse ou trop courtes', () => {
    const others = [
      outing(winding(0, 1000), 1), outing([...road].reverse(), 2), outing(winding(500, 2900), 3), outing(winding(9000, 9900), 4), outing(winding(0, 350), 5),
    ];
    const found = neighboursOf(base, others, rules);
    expect(found.map((n) => n.index)).toEqual([2, 0]);
    expect(found[0].sharedM).toBeGreaterThan(found[1].sharedM);
    expect(Math.abs(found[1].sharedM - walk(winding(0, 1000)).lengthM)).toBeLessThan(50);
  });

  it('deux fichiers de la même sortie : jamais comparée à elle-même, et proposée une seule fois', () => {
    const twin = outing(road, 0, { noiseM: 3, startS: 20 });
    expect(neighboursOf(base, [base, twin], rules)).toEqual([]);
    expect(compareTable(base, [twin], rules).sections).toEqual([]);
    const other = outing(road, 3);
    const cut = outing(winding(0, 2500), 3, { noiseM: 3, startS: 3 * DAY_S + 12 });
    expect(neighboursOf(base, [cut, other], rules).map((n) => n.index)).toEqual([1]);
  });

  it('par tranches : le même résultat, deux fichiers de la même sortie dans la même tranche ; abandon en route', async () => {
    // Dans le désordre des jours ; les rangs 1 et 4, puis 3 et 6, sont deux fichiers de la même sortie, de même longueur.
    const candidates = [
      outing(road, 5), outing(road, 2, { startS: 2 * DAY_S + 30 }), outing(winding(0, 1000), 9), outing(winding(500, 2900), 3),
      outing(road, 2), outing(winding(9000, 9900), 4), outing(winding(500, 2900), 3, { startS: 3 * DAY_S - 40 }), base,
    ];
    const whole = neighboursOf(base, candidates, rules);
    expect(whole).toHaveLength(4);
    for (const size of [1, 2, 3, 100]) {
      let turns = 0;
      const breathe = async () => { turns++; };
      expect(await neighboursBySlices(base, candidates, rules, { size, breathe, isCancelled: () => false }), `${size}`).toEqual(whole);
      expect(turns, `${size}`).toBe({ 1: 6, 2: 4, 3: 3, 100: 1 }[size]);
      expect(await neighboursBySlices(base, candidates, rules, { size, breathe, isCancelled: () => true })).toBeNull();
    }
  });
});

describe('compareTable', () => {
  it('une ligne par kilomètre environ, les mêmes portes pour toutes, des temps justes', () => {
    const slower = outing(road, 1, { speedMs: 2.5, noiseM: 2 });
    const { sections, aloneM } = compareTable(base, [slower], rules);
    expect(sections).toHaveLength(3);
    // Deux lignes qui se suivent partagent leur porte : rien ne se perd entre elles.
    expect(sections.slice(1).map((s) => s.fromM)).toEqual(sections.slice(0, -1).map((s) => s.toM));
    for (const { fromM, toM, cells: [own, other], climb, gainM } of sections) {
      expect(own!.clockS).toBeCloseTo((toM - fromM) / 3, 1);
      expect(Math.abs(other!.clockS - (toM - fromM) / 2.5)).toBeLessThan(5);
      expect([climb, gainM, own!.hrBpm]).toEqual([false, null, null]);
    }
    expect(aloneM).toBeLessThanOrEqual(30);
  });

  it('même tableau à 1 Hz, à 5 Hz et avec une position toutes les 5 s', () => {
    const table = (everyS: number) => {
      // Les autres partent avant et finissent après : aucune porte ne tombe sur leur premier ou leur dernier point.
      const wider = (day: number, speedMs: number) => outing(winding(-100, 3100), day, { everyS, speedMs });
      return compareTable(outing(road, 0, { everyS }), [wider(1, 2.6), wider(2, 3.3)], rules);
    };
    const reference = table(1);
    for (const everyS of [0.2, 5]) {
      const other = table(everyS);
      expect(borders(other)).toEqual(borders(reference));
      other.sections.forEach((s, k) => s.cells.forEach((cell, c) =>
        expect(Math.abs(cell!.clockS - reference.sections[k].cells[c]!.clockS)).toBeLessThan(0.5)));
    }
  });

  it('une case vide pour la sortie qui n’y est pas passée, et ce que la première a fait seule', () => {
    const half = outing(winding(0, 1500), 1);
    const last = outing(winding(1500, 2200), 2);
    const { sections, aloneM } = compareTable(base, [half, last], rules);
    const missing = sections.map((s) => s.cells.map((c) => c === null));
    expect(missing[0]).toEqual([false, false, true]);
    expect(missing[missing.length - 1]).toEqual([false, true, false]);
    const alone = walk(road).lengthM - walk(winding(0, 2200)).lengthM;
    expect(Math.abs(aloneM - alone)).toBeLessThan(60);
    expect(compareTable(base, [], rules)).toEqual({ sections: [], aloneM: Math.floor(walk(road).lengthM / 10) * 10 });
  });

  it('coupe au pied et au sommet d’une montée ; le faux plat d’avant n’en est pas', () => {
    // 1 200 m à 1 %, 600 m à 10 %, puis plat.
    const ele = (m: number) => 0.01 * Math.min(m, 1200) + 0.1 * Math.min(600, Math.max(0, m - 1200));
    const { sections } = compareTable(outing(road, 0, { ele }), [outing(road, 1)], rules);
    const climbs = sections.filter((s) => s.climb);
    expect(climbs.map((s) => [s.fromM, s.toM])).toEqual([[1200, 1800]]);
    expect(climbs[0].gainM).toBeCloseTo(60, 0);
    // Une bosse de 15 m n'est pas une montée.
    const bump = (m: number) => 0.1 * Math.min(150, Math.max(0, m - 1200));
    expect(compareTable(outing(road, 0, { ele: bump }), [outing(road, 1)], rules).sections.some((s) => s.climb)).toBe(false);
  });

  it('un reste trop court rejoint le voisin qui n’est pas une montée', () => {
    // Montée de 1 000 à 1 400 m, replat de 100 m, descente douce ensuite : le replat ne fait pas une ligne.
    const ele = (m: number) => 0.1 * Math.min(400, Math.max(0, m - 1000)) + 0.1 * Math.min(400, Math.max(0, m - 1500));
    const { sections } = compareTable(outing(road, 0, { ele }), [outing(road, 1)], rules);
    expect(sections.every((s) => s.toM - s.fromM >= rules.lengths.sectionM)).toBe(true);
    expect(sections.filter((s) => s.climb).length).toBeGreaterThan(0);
  });

  it('aucune porte près d’un arrêt, dans aucune des sorties', () => {
    const free = compareTable(base, [outing(road, 1)], rules);
    const [, cutM] = borders(free)[0];
    const stop = { atM: cutM, s: 60 };
    for (const [own, other] of [[[stop], []], [[], [stop]]]) {
      const table = compareTable(outing(road, 0, { stops: own }), [outing(road, 1, { stops: other })], rules);
      expect(table.sections).toHaveLength(free.sections.length);
      for (const edge of borders(table).flat()) expect(Math.abs(edge - cutM)).toBeGreaterThanOrEqual(rules.gate.stopClearM);
      // L'arrêt entier tombe dans une seule ligne : pas une seconde de perdue entre les deux.
      const stops = table.sections.map((s) => s.cells[own.length > 0 ? 0 : 1]!.stopS).filter((s) => s > 1);
      expect(stops).toHaveLength(1);
      expect(stops[0]).toBeGreaterThan(58);
    }
  });

  describe('demi-tour : aucune porte dessus, pas d’écart inventé à allure égale', () => {
    const noRule = { ...rules, gate: { ...rules.gate, minStraightness: 0 } };
    /** Plus grande erreur sur un temps de section, sur vingt tirages du bruit des deux GPS ; `rows` : les lignes vues. */
    const trials = (vertices: Vertex[], options: Walk, used = rules) => {
      const rows: ReturnType<typeof compareTable>['sections'] = [];
      let worstS = 0;
      for (let seed = 61; seed <= 80; seed++) {
        const own = walk(vertices, { ...options, noiseM: 3, seed });
        const other = walk(vertices, { ...options, noiseM: 3, seed: seed + 1000, startS: DAY_S });
        for (const s of compareTable(own.path, [other.path], used).sections) {
          rows.push(s);
          worstS = Math.max(worstS, Math.abs(s.cells[1]!.clockS - (other.trueTimeAt(s.toM) - other.trueTimeAt(s.fromM))));
        }
      }
      return { rows, worstS };
    };

    it('aller-retour de 2 × 1 km, retour 4 m à côté, à 1 Hz et à 5 Hz', () => {
      const thereAndBack: Vertex[] = [[0, 0], [1000, 0], [1000, 4], [0, 4]];
      for (const everyS of [1, 0.2]) {
        const { rows, worstS } = trials(thereAndBack, { everyS });
        expect(rows, `${everyS} s`).toHaveLength(40);
        expect(worstS, `${everyS} s`).toBeLessThan(rules.display.sameS);
        // La coupe voulue tombe sur le demi-tour, à 1 000 m : la porte s'en écarte, sans aller loin.
        for (const s of rows.filter((r) => r.fromM < 500)) {
          expect(Math.abs(s.toM - 1002)).toBeGreaterThan(10);
          expect(Math.abs(s.toM - 1002)).toBeLessThan(40);
        }
      }
      expect(trials(thereAndBack, {}, noRule).worstS).toBeGreaterThan(rules.display.sameS);
    });

    it('côte montée puis redescendue par le même chemin', () => {
      // Pied à 700 m, sommet au demi-tour, à 1 300 m : 60 m de montée.
      const ele = (m: number) => 0.1 * Math.max(0, Math.min(m, 2604 - m) - 700);
      const hill: Vertex[] = [[0, 0], [1300, 0], [1300, 4], [0, 4]];
      const { rows, worstS } = trials(hill, { ele });
      const climbs = rows.filter((s) => s.climb);
      expect(climbs).toHaveLength(20);
      for (const s of climbs) {
        expect(Math.abs(s.fromM - 700)).toBeLessThanOrEqual(10);
        expect(Math.abs(s.toM - 1302)).toBeLessThan(40);
        expect(s.gainM).toBeGreaterThan(55);
      }
      expect(worstS).toBeLessThan(rules.display.sameS);
      expect(trials(hill, { ele }, noRule).worstS).toBeGreaterThan(worstS);
    });
  });

  it('un arrêt au bout du chemin commun fait reculer la porte vers l’intérieur', () => {
    const other = outing(road, 1, { stops: [{ atM: 5, s: 90 }] });
    const [first] = compareTable(base, [other], rules).sections;
    expect(first.fromM).toBeGreaterThanOrEqual(20);
    expect(first.fromM).toBeLessThanOrEqual(rules.gate.maxShiftM);
    expect(first.cells[1]!.stopS).toBeLessThan(3);
  });

  it('deux tours face à deux tours : le premier avec le premier, le second avec le second', () => {
    // Tours séparés par un aller-retour à l'écart, plus long chez l'autre.
    const lap: Vertex[] = [[0, 0], [600, 0], [600, 400], [0, 400], [0, 0]];
    const twoLaps = (awayM: number): Vertex[] => [...lap, [-awayM, 0], [-awayM, -40], [0, -40], ...lap];
    const twice = outing(twoLaps(200), 0);
    // Le premier tour de l'autre à 3 m/s, le second à 2 m/s ; elle prend le premier en route : son second tour, plus
    // long, ne doit pas pour autant passer devant.
    const lapM = 2000;
    const other = outing([[500, 0], ...twoLaps(300).slice(1)], 1, { speedMs: (m) => (m < lapM ? 3 : 2) });
    const { sections } = compareTable(twice, [other], rules);
    const speed = (s: (typeof sections)[number]) => (s.toM - s.fromM) / s.cells[1]!.clockS;
    // Avant 500 m, l'autre n'est passée qu'à son second tour : c'est lui qui remplit la ligne.
    expect(speed(sections[0])).toBeCloseTo(2, 1);
    expect(sections[0].toM).toBeLessThanOrEqual(500);
    const firstLap = sections.filter((s) => s.fromM >= 490 && s.toM <= lapM + 20);
    const secondLap = sections.filter((s) => s.fromM > lapM + 200);
    expect(firstLap.length).toBeGreaterThan(0);
    expect(secondLap.length).toBeGreaterThan(0);
    for (const s of firstLap) expect(speed(s)).toBeCloseTo(3, 1);
    for (const s of secondLap) expect(speed(s)).toBeCloseTo(2, 1);
  });
});

describe('passagesOn', () => {
  const line = slicePath(base, 100, 150);

  it('tous les passages complets, du plus récent au plus ancien ; ni l’inverse, ni une arrivée par le milieu, ni un second fichier', () => {
    const paths = [
      outing(road, 1, { speedMs: 2.5 }),
      outing([...road].reverse(), 2),
      outing([[1100, 600], ...winding(1100, 3000)], 3),
      outing(road, 4, { speedMs: 3.5 }),
      outing(winding(0, 2000), 4, { speedMs: 3.5, noiseM: 3, startS: 4 * DAY_S + 5 }),
    ];
    const passages = passagesOn(line, paths, rules);
    expect(passages.map((p) => p.index)).toEqual([3, 0]);
    expect(passages[0].clockS).toBeCloseTo(500 / 3.5, 0);
    expect(passages[1].clockS).toBeCloseTo(500 / 2.5, 0);
    // L'heure est celle du passage sur la section, pas du départ de la sortie.
    expect((passages[1].startMs - paths[0].startMs) / 1000).toBeCloseTo(1000 / 2.5, 0);
  });

  it('deux passages dans la même sortie en donnent deux', () => {
    const lap: Vertex[] = [[0, 0], [600, 0], [600, 400], [0, 400], [0, 0]];
    const twice = outing([...lap, ...lap.slice(1)], 0);
    const passages = passagesOn(slicePath(twice, 10, 50), [twice], rules);
    expect(passages).toHaveLength(2);
    for (const p of passages) expect(p.clockS).toBeCloseTo(400 / 3, 0);
  });

  it('un arrêt au pied fait reculer la porte pour tous : les temps restent comparables', () => {
    const paths = [outing(road, 1, { stops: [{ atM: 1000, s: 45 }] }), outing(road, 2)];
    const [plain, stopped] = passagesOn(line, paths, rules);
    expect(stopped.stopS).toBeLessThan(3);
    expect(Math.abs(stopped.clockS - plain.clockS)).toBeLessThan(1);
    expect(plain.clockS).toBeLessThan(500 / 3);
  });

  it('une section tracée jusqu’à un demi-tour, ou juste après, garde ses passages et leurs temps', () => {
    const thereAndBack: Vertex[] = [[0, 0], [1000, 0], [1000, 4], [0, 4]];
    const paths = [1, 2, 3].map((day) => outing(thereAndBack, day, { speedMs: 2 + day / 2, noiseM: 1, seed: day }));
    for (const end of [100, 102]) {
      const passages = passagesOn(slicePath(outing(thereAndBack, 0), 50, end), paths, rules);
      expect(passages.map((p) => p.index), `fin à ${end * 10} m`).toEqual([2, 1, 0]);
      // Même distance pour les trois : allure fois temps.
      const metres = passages.map((p) => p.clockS * (2 + (p.index + 1) / 2));
      expect(Math.max(...metres) - Math.min(...metres), `fin à ${end * 10} m`).toBeLessThan(8);
    }
  });

  it('une section vide ne donne rien', () => {
    expect(passagesOn(slicePath(base, 0, 0), [base], rules)).toEqual([]);
    expect(passagesOn(line, [], rules)).toEqual([]);
  });
});

describe('gapKind', () => {
  it('pareil sous 5 s, mince sous 10 s, puis plus rapide ou plus lent', () => {
    expect([0, 4.9, -4.9, 5, -9.9, 10, -10].map((s) => gapKind(s, rules))).toEqual(['same', 'same', 'same', 'small', 'small', 'slower', 'faster']);
  });
});
