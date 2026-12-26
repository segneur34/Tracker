import { describe, expect, it } from 'vitest';
import { smoothHeartRate, type HeartRatePoint } from '../core/heartRate';
import { kmhToMs } from '../core/units';
import { barGap, barSpread, barStep, heartDropText, meanRestDrop, restHeartRates, signedBpm, speedGap, trendVerdict, type RestHeartRate } from './intervalSeries';
import type { IntervalPhaseStats, IntervalRep } from './intervalStats';

const START = Date.parse('2026-12-20T09:00:00Z');

describe('du début à la fin de la série', () => {
  it('a faibli, régulier ou a accéléré, à la tolérance près', () => {
    const at = (lastMs: number) => trendVerdict({ perRep: 0, firstMs: 5, lastMs }, 0.02);
    expect(at(4.8)).toEqual({ change: 4.8 / 5 - 1, verdict: 'a faibli' });
    expect(at(4.95)?.verdict).toBe('régulier');
    expect(at(5.05)?.verdict).toBe('régulier');
    expect(at(5.2)?.verdict).toBe('a accéléré');
  });

  it('aucun mot sans tendance (moins de trois répétitions)', () => {
    expect(trendVerdict(null, 0.02)).toBeNull();
    expect(trendVerdict({ perRep: 0, firstMs: 0, lastMs: 1 }, 0.02)).toBeNull();
  });
});

/** Phase datée en secondes depuis le départ. */
const phase = (kind: 'travail' | 'repos', rep: number, fromS: number, toS: number): IntervalPhaseStats => ({
  kind, rep, startMs: START + fromS * 1000, endMs: START + toS * 1000, durationS: toS - fromS, coveredS: toS - fromS, distanceM: 1, speedMs: 1, path: [],
});

type Phases = Pick<IntervalRep, 'work' | 'rest'>;

/** 30/30 : le cœur monte de 1 bpm par seconde d'effort, et redescend d'autant au repos. */
const REPS: Phases[] = [0, 1, 2].map((k) => ({ work: phase('travail', k + 1, k * 60, k * 60 + 30), rest: k < 2 ? phase('repos', k + 1, k * 60 + 30, (k + 1) * 60) : null }));
const triangle = (s: number): number => 130 + (s % 60 <= 30 ? s % 60 : 60 - (s % 60));

const track = (bpmAt: (s: number) => number | undefined, durationS: number, stepS = 1): HeartRatePoint[] =>
  Array.from({ length: Math.round(durationS / stepS) + 1 }, (_, i) => {
    const s = i * stepS;
    // La ceinture donne une FC par seconde, quel que soit le pas du GPS.
    const hr = Math.abs(s - Math.round(s)) < 1e-6 ? bpmAt(Math.round(s)) : undefined;
    return { timeMs: START + s * 1000, ...(hr !== undefined ? { hr } : {}) };
  });

const read = (points: HeartRatePoint[], reps: Phases[], seriesRestS = 30) => restHeartRates(reps, points, smoothHeartRate(points, 1, 10), seriesRestS, 10);

describe('baisse du cœur lue à la fin du repos', () => {
  for (const stepS of [1, 0.2]) {
    it(`30/30, un point toutes les ${stepS} s : la baisse du repos, rien après la dernière`, () => {
      expect(read(track(triangle, 150, stepS), REPS)).toEqual([
        { endBpm: 160, restBpm: 130, dropBpm: 30, restS: 30 },
        { endBpm: 160, restBpm: 130, dropBpm: 30, restS: 30 },
        { endBpm: 160, restBpm: null, dropBpm: null, restS: 0 },
      ]);
    });
  }

  it('dernière répétition : la fin de son repos enregistré, au plus le repos de la série', () => {
    const last = (toS: number): Phases[] => [{ work: phase('travail', 1, 0, 30), rest: phase('repos', 1, 30, toS) }];
    const down = track((s) => (s <= 30 ? 160 : 160 - (s - 30)), 120);
    expect(read(down, last(90))).toEqual([{ endBpm: 160, restBpm: 130, dropBpm: 30, restS: 30 }]);
    expect(read(down, last(45))).toEqual([{ endBpm: 160, restBpm: 145, dropBpm: 15, restS: 15 }]);
  });

  it('un repos plus long que prévu se lit à sa vraie fin, sauf après la dernière', () => {
    const reps: Phases[] = [{ work: phase('travail', 1, 0, 30), rest: phase('repos', 1, 30, 90) }, { work: phase('travail', 2, 90, 120), rest: null }];
    expect(read(track((s) => (s <= 30 ? 160 : 160 - (s - 30)), 120), reps)[0]).toEqual({ endBpm: 160, restBpm: 100, dropBpm: 60, restS: 60 });
  });

  it('sans FC, trou de ceinture ou trace arrêtée : pas de baisse inventée', () => {
    expect(read([], REPS)[0]).toEqual({ endBpm: null, restBpm: null, dropBpm: null, restS: 30 });
    // Ceinture perdue de 45 s à 75 s : rien à moins de 10 s de la fin du repos.
    const hole = read(track((s) => (s > 45 && s < 75 ? undefined : triangle(s)), 150), REPS);
    expect(hole[0]).toEqual({ endBpm: 160, restBpm: null, dropBpm: null, restS: 30 });
    expect(hole[1].dropBpm).toBe(30);
    // Trace arrêtée à la fin de l'effort : le même point aux deux instants ne dit rien.
    const stop = read(track(triangle, 30), [{ work: phase('travail', 1, 0, 30), rest: phase('repos', 1, 30, 38) }]);
    expect(stop[0]).toEqual({ endBpm: 160, restBpm: null, dropBpm: null, restS: 8 });
  });

  const rest = (dropBpm: number | null, restS: number): RestHeartRate => ({ endBpm: 160, restBpm: dropBpm === null ? null : 160 - dropBpm, dropBpm, restS });

  it('moyenne de la série, sans le dernier repos s’il a été coupé', () => {
    const drop = (rests: RestHeartRate[], cut: number[] = []) => meanRestDrop(rests, rests.map((_, i) => ({ cutShort: cut.includes(i) })));
    expect(drop([rest(20, 30), rest(23, 30), rest(null, 0)])).toEqual({ dropBpm: 22, restS: 30 });
    expect(drop([rest(20, 30), rest(20, 30), rest(2, 5)])).toEqual({ dropBpm: 20, restS: 30 });
    expect(drop([rest(20, 30), rest(20, 30), rest(26, 30)])).toEqual({ dropBpm: 22, restS: 30 });
    expect(drop([rest(12, 25)])).toEqual({ dropBpm: 12, restS: 25 });
    expect(drop([rest(null, 0)])).toBeNull();
    expect(drop([])).toBeNull();
    // Répétitions abandonnées, au milieu ou à la fin : leur repos ne compte pas.
    expect(drop([rest(30, 30), rest(2, 30), rest(30, 30), rest(1, 30)], [1, 3])).toEqual({ dropBpm: 30, restS: 30 });
  });

  it('écrite avec son signe', () => {
    expect([20, -3, 0].map(heartDropText)).toEqual(['−20 bpm', '+3 bpm', '0 bpm']);
    expect(signedBpm(6.6)).toBe('+7 bpm');
  });
});

describe('barres d’écart', () => {
  it('5 % au moins, sinon le plus grand écart de toutes les séries', () => {
    expect(barSpread([])).toBeCloseTo(0.052, 9);
    expect(barSpread([{ speedsMs: [5, 5.1, null], refMs: 5 }])).toBeCloseTo(0.052, 9);
    expect(barSpread([{ speedsMs: [5], refMs: 5 }, { speedsMs: [3, 4], refMs: 4 }])).toBeCloseTo(0.26, 9);
    expect(barSpread([{ speedsMs: [5], refMs: null }])).toBeCloseTo(0.052, 9);
  });

  it('hauteur d’une barre : l’écart à la référence, borné à l’échelle (répétition écourtée)', () => {
    expect(barGap(5.25, 5, 0.26)).toBeCloseTo(0.05, 9);
    expect(barGap(4, 5, 0.26)).toBeCloseTo(-0.2, 9);
    expect(barGap(0.8, 5, 0.26)).toBe(-0.26);
    expect(barGap(12, 5, 0.26)).toBe(0.26);
  });

  it('repère : le plus large qui tient', () => {
    expect([0.052, 0.09, 0.11, 0.26, 0.9].map(barStep)).toEqual([0.05, 0.05, 0.1, 0.2, 0.5]);
  });
});

describe('écart de vitesse dans l’unité affichée', () => {
  it('en km/h et en allure, sans signe, avec son sens', () => {
    expect(speedGap(kmhToMs(17.4), kmhToMs(18.1), 'kmh', 'km')).toEqual({ text: '0,7', sense: -1 });
    expect(speedGap(kmhToMs(18.12), kmhToMs(18.1), 'kmh', 'km')).toEqual({ text: '0,0', sense: 0 });
    expect(speedGap(1000 / 240, 1000 / 252, 'minkm', 'km')).toEqual({ text: '0:12', sense: 1 });
    expect(speedGap(1000 / 240, 1000 / 240, 'minkm', 'km')).toEqual({ text: '0:00', sense: 0 });
  });

  it('différence des valeurs affichées, pas des valeurs exactes', () => {
    // 17,8 à côté de 18,4, puis de 19,0 : exactes, elles diffèrent de 0,66 et de 1,27.
    expect(speedGap(kmhToMs(17.77), kmhToMs(18.43), 'kmh', 'km')).toEqual({ text: '0,6', sense: -1 });
    expect(speedGap(kmhToMs(17.77), kmhToMs(19.04), 'kmh', 'km')).toEqual({ text: '1,2', sense: -1 });
    expect(speedGap(kmhToMs(18.06), kmhToMs(18.04), 'kmh', 'km')).toEqual({ text: '0,1', sense: 1 });
    // 4:00 et 4:12 au kilomètre (240,4 s et 251,6 s) ; de même au mille.
    expect(speedGap(1000 / 240.4, 1000 / 251.6, 'minkm', 'km')).toEqual({ text: '0:12', sense: 1 });
    expect(speedGap(1852 / 420.4, 1852 / 489.6, 'minkm', 'nm')).toEqual({ text: '1:10', sense: 1 });
  });

  it('rien à dire sans vitesse, ou sous l’allure affichable', () => {
    expect(speedGap(0.01, 4, 'minkm', 'km')).toBeNull();
    expect(speedGap(null, 4, 'kmh', 'km')).toBeNull();
    expect(speedGap(4, null, 'kmh', 'km')).toBeNull();
  });
});
