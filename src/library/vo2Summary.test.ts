import { describe, expect, it } from 'vitest';
import { danielsCostMlKgMin, flatEquivalentFactor } from '../core/aerobicCost';
import { buildCumulativeTrack } from '../core/sessionStats';
import type { TrackPoint } from '../core/types';
import { eastwardTrack } from '../test/track.fixture';
import type { IntervalSeries } from '../core/domainTypes';
import { T0 } from '../test/geo.fixture';
import { VO2_RULES, aerobicBins, aerobicEstimate, flatBests, flatEquivalentCum, repSpansS, vo2ReadingOf } from './vo2Summary';

/** VO2max préparée au résumé (lot 263) : cases FC × coût (voie B) et meilleurs efforts équivalent plat (voie A). */

/** Course régulière de `durationS` à `speedMs`, `hz` points par seconde, FC `hr` (ou rien) sur chaque point. */
const run = (durationS: number, speedMs: number, hz: number, hr: number | null = 152): TrackPoint[] =>
  eastwardTrack(Array.from({ length: Math.round(durationS * hz) + 1 }, () => speedMs), 1 / hz)
    .map((p) => (hr === null ? p : { ...p, hr }));

const binsOf = (track: TrackPoint[], grade = 0) => {
  const cum = buildCumulativeTrack(track);
  return aerobicBins(track, cum, flatEquivalentCum(cum, track.map(() => grade)));
};

describe('voie B : cases FC × coût des fenêtres d’allure stable', () => {
  it('20 min au plat à 3 m/s et FC 152 : une case, le coût de Daniels, 18 fenêtres de 60 s ; 1 Hz = 5 Hz', () => {
    // Fenêtres à partir de 120 s (vitesse stable avant), jusqu'à 1 200 s : 18 × 60 s.
    const at1 = binsOf(run(1200, 3, 1))!;
    expect(at1.bins).toHaveLength(1);
    const [bpm, cost, seconds] = at1.bins[0];
    expect(bpm).toBe(150);
    expect(cost).toBeCloseTo(danielsCostMlKgMin(3), 1);
    expect(seconds).toBe(18 * VO2_RULES.windowS);
    expect(binsOf(run(1200, 3, 5))).toEqual(at1);
  });

  it('en montée à 10 % : le coût de la vitesse ×1,66 ramenée au plat', () => {
    const [[, cost]] = binsOf(run(1200, 2, 1), 0.1)!.bins;
    expect(cost).toBeCloseTo(danielsCostMlKgMin(2 * flatEquivalentFactor(0.1)), 1);
    expect(flatEquivalentFactor(0.1)).toBeCloseTo(1.66, 2);
  });

  it('écartées : FC absente, cadence clairsemée, allure irrégulière, arrêt', () => {
    expect(binsOf(run(1200, 3, 1, null))).toBeUndefined();
    // Un point toutes les 15 s (règle 10 : pas plus long que `maxStepS`).
    expect(binsOf(run(1200, 3, 1 / 15))).toBeUndefined();
    // 2 puis 4 m/s toutes les 30 s : jamais stable.
    const jerky = eastwardTrack(Array.from({ length: 1201 }, (_, i) => (Math.floor(i / 30) % 2 === 0 ? 2 : 4))).map((p) => ({ ...p, hr: 152 }));
    expect(binsOf(jerky)).toBeUndefined();
    // Debout, FC haute : aucune vitesse.
    expect(binsOf(run(1200, 0, 1))).toBeUndefined();
  });

  it('FC trop peu couverte : la fenêtre ne compte pas', () => {
    // La ceinture ne donne qu'un point sur trois : pas couverts sous 80 %.
    const sparseHr = run(1200, 3, 1).map((p, i) => (i % 3 === 0 ? p : { ...p, hr: undefined }));
    expect(binsOf(sparseHr)).toBeUndefined();
  });

  it('FC aberrante (255 d’une montre qui décroche, 10) : hors des cases, à 1 Hz comme à 5 Hz', () => {
    for (const hz of [1, 5]) {
      const dropped = run(1200, 3, hz).map((p, i) => {
        const t = i / hz;
        return t >= 300 && t < 305 ? { ...p, hr: 255 } : t >= 600 && t < 605 ? { ...p, hr: 10 } : p;
      });
      expect(binsOf(dropped)).toEqual(binsOf(run(1200, 3, hz)));
    }
  });

  it('une pause coupe les fenêtres qui la chevauchent', () => {
    const track = run(1200, 3, 1);
    const paused = track.map((p, i) => (i === 600 ? { ...p, segmentStart: true as const } : p));
    // 18 fenêtres sans pause ; celles dont la durée (120 s avant comprises) contient le pas 599 → 600 tombent.
    expect(binsOf(paused)!.bins[0][2]).toBeLessThan(binsOf(track)!.bins[0][2]);
  });
});

describe('fractionné à pied (Q79, 01/12) : les répétitions du compteur seulement', () => {
  /**
   * Séance au plat, `hz` points par seconde : 10 min d'échauffement à 2,5 m/s (FC 130), puis des répétitions de
   * `repsS` à 4 m/s séparées de 2 min à 1,8 m/s (FC 140) ; dans chaque répétition, FC 150 les 90 premières
   * secondes (elle rattrape l'effort), 172 ensuite. Rend la trace et les répétitions, en secondes.
   */
  const session = (repsS: number[], hz: number) => {
    const phases: [number, number, (t: number) => number][] = [[600, 2.5, () => 130]];
    const reps: [number, number][] = [];
    let t = 600;
    repsS.forEach((d, k) => {
      if (k > 0) { phases.push([120, 1.8, () => 140]); t += 120; }
      phases.push([d, 4, (x) => (x < 90 ? 150 : 172)]);
      reps.push([t, t + d]);
      t += d;
    });
    phases.push([300, 2, () => 135]);
    const speeds = [0];
    const hrs = [130];
    for (const [d, v, hr] of phases) {
      for (let i = 1; i <= Math.round(d * hz); i++) { speeds.push(v); hrs.push(hr((i - 0.5) / hz)); }
    }
    const track = eastwardTrack(speeds, 1 / hz).map((p, i) => ({ ...p, hr: hrs[i] }));
    return { track, reps };
  };
  const repBins = (repsS: number[], hz: number, rules = VO2_RULES) => {
    const { track, reps } = session(repsS, hz);
    const cum = buildCumulativeTrack(track);
    return aerobicBins(track, cum, flatEquivalentCum(cum, []), rules, reps);
  };

  it('4 × 4 min et une de 2 min : 2 fenêtres par répétition de 4 min, passé 90 s ; ni échauffement, ni récupération, ni la courte ; 1 Hz = 5 Hz', () => {
    const at1 = repBins([240, 240, 240, 240, 120], 1)!;
    expect(at1.bins).toHaveLength(1);
    const [bpm, cost, seconds] = at1.bins[0];
    expect(bpm).toBe(170);
    expect(cost).toBeCloseTo(danielsCostMlKgMin(4), 1);
    expect(seconds).toBe(4 * 2 * VO2_RULES.windowS);
    expect(repBins([240, 240, 240, 240, 120], 5)).toEqual(at1);
    // La même trace lue comme une sortie : l'échauffement compte, les répétitions trop courtes pour 2 min stables non.
    const { track } = session([240, 240, 240, 240, 120], 1);
    const cum = buildCumulativeTrack(track);
    expect(aerobicBins(track, cum, flatEquivalentCum(cum, []))!.bins.map(([b]) => b)).toContain(130);
  });

  it('seuils surchargeables : dès 100 s, 30 s sautées, la répétition de 2 min compte', () => {
    const rules = { ...VO2_RULES, repMinS: 100, repSkipS: 30 };
    const [[, , seconds]] = repBins([120], 1, rules)!.bins.filter(([b]) => b === 150);
    // Fenêtre de 30 à 90 s : FC 150.
    expect(seconds).toBe(VO2_RULES.windowS);
    expect(repBins([120], 1)).toBeUndefined();
  });

  it('répétitions du compteur : phases de travail seules, en secondes depuis le premier point', () => {
    const series: IntervalSeries[] = [{
      workout: { reps: 2, workS: 240, restS: 120 },
      laps: [
        { kind: 'libre', rep: 0, startMs: T0, endMs: T0 + 600_000 },
        { kind: 'travail', rep: 1, startMs: T0 + 600_000, endMs: T0 + 840_000 },
        { kind: 'repos', rep: 1, startMs: T0 + 840_000, endMs: T0 + 960_000 },
        { kind: 'travail', rep: 2, startMs: T0 + 960_000, endMs: T0 + 1_200_000 },
      ],
    }];
    expect(repSpansS(series, T0)).toEqual([[600, 840], [960, 1200]]);
    expect(repSpansS([], T0)).toEqual([]);
  });

  it('ce que lit chaque calcul : la course entière, les répétitions du fractionné à pied, rien ailleurs', () => {
    expect(vo2ReadingOf('running')).toBe('sortie');
    expect(vo2ReadingOf('run-intervals')).toBe('repetitions');
    expect(vo2ReadingOf('bike-intervals')).toBeNull();
    expect(vo2ReadingOf('run-test')).toBeNull();
    expect(vo2ReadingOf('cycling')).toBeNull();
    expect(vo2ReadingOf('wingfoil')).toBeNull();
  });
});

describe('voie A : meilleurs efforts équivalent plat', () => {
  it('12 min à 3 m/s : 1 080 m en 6 min, 2 160 m en 12 min au plat, ×1,66 à 10 % ; ni 20 min ni 5 km', () => {
    const track = run(720, 3, 1);
    const cum = buildCumulativeTrack(track);
    const flat = flatBests(track, cum, flatEquivalentCum(cum, []));
    expect(flat.t6minFlatM).toBeCloseTo(1080, 0);
    expect(flat.t12minFlatM).toBeCloseTo(2160, 0);
    expect(flat.t20minFlatM).toBeUndefined();
    expect(flat.d5kmFlatS).toBeUndefined();
    const up = flatBests(track, cum, flatEquivalentCum(cum, track.map(() => 0.1)));
    expect(up.t6minFlatM! / flat.t6minFlatM!).toBeCloseTo(flatEquivalentFactor(0.1), 2);
    // En montée, 3 × 1,66 m/s équivalent plat : 20 min font plus de 5 km.
    const long = run(1200, 3, 1);
    const longCum = buildCumulativeTrack(long);
    expect(flatBests(long, longCum, flatEquivalentCum(longCum, long.map(() => 0.1))).d5kmFlatS).toBeCloseTo(5000 / (3 * flatEquivalentFactor(0.1)), 0);
  });

  it('1 Hz = 5 Hz', () => {
    const at = (hz: number) => {
      const track = run(1500, 3, hz);
      const cum = buildCumulativeTrack(track);
      return flatBests(track, cum, flatEquivalentCum(cum, track.map(() => 0.05)));
    };
    const [a, b] = [at(1), at(5)];
    for (const field of ['d5kmFlatS', 't6minFlatM', 't12minFlatM', 't20minFlatM'] as const) expect(b[field]).toBeCloseTo(a[field]!, 0);
  });
});

describe('lecture de la voie B (Swain, réserve cardiaque)', () => {
  it('VO2max = repos + (coût − repos) ÷ part de la réserve, au milieu de la tranche, pondérée par le temps', () => {
    // FC max 189, repos 45 : la tranche 150 (milieu 152,5) est à 74,7 % de la réserve.
    const share = (152.5 - 45) / 144;
    // Case rangée au coût de Daniels pour 2,8 m/s, lue au coût de l'ACSM pour cette vitesse : 0,2 × 168 + 3,5.
    const cost = danielsCostMlKgMin(2.8);
    const estimate = aerobicEstimate({ bins: [[150, cost, 600]] }, 189, 45)!;
    expect(estimate.vo2).toBeCloseTo(3.5 + (0.2 * 168) / share, 6);
    expect(estimate.countedS).toBe(600);
    // Une tranche sous 60 % de la réserve (110 : 46,2 %) ne compte pas, ni au-dessus de la FC max.
    expect(aerobicEstimate({ bins: [[110, 25, 3000], [150, cost, 600], [195, 40, 600]] }, 189, 45)!.vo2).toBeCloseTo(estimate.vo2, 6);
  });

  it('une tranche à une allure de marche (sous 2 m/s) ne compte pas, même à FC haute', () => {
    const walk = danielsCostMlKgMin(1.8);
    const run = danielsCostMlKgMin(2.8);
    const alone = aerobicEstimate({ bins: [[150, run, 600]] }, 189, 45)!;
    expect(aerobicEstimate({ bins: [[140, walk, 900], [150, run, 600]] }, 189, 45)).toEqual(alone);
    expect(aerobicEstimate({ bins: [[140, walk, 900]] }, 189, 45)).toBeNull();
    // Seuil des règles, surchargeable.
    expect(aerobicEstimate({ bins: [[140, walk, 900]] }, 189, 45, { ...VO2_RULES, minRunSpeedMs: 1.5 })).not.toBeNull();
  });

  it('rien sous 5 min comptées, ni sans réserve', () => {
    expect(aerobicEstimate({ bins: [[150, 27, 240]] }, 189, 45)).toBeNull();
    expect(aerobicEstimate({ bins: [[150, 27, 600]] }, 45, 45)).toBeNull();
  });
});
