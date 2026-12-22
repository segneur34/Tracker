import { describe, expect, it } from 'vitest';
import { computeKinematics, pointTimeMs } from './kinematics';
import { recoverLostSpeeds } from './lostSpeed';
import { kinematicsOptionsOf, lostSpeedOptionsOf } from './sessionSpeed';
import { buildCumulativeTrack } from './sessionStats';
import { SPORT_PROFILES, sportTreatment, type SportProfile } from './sportProfiles';
import type { RawTrackPoint } from './types';
import { sampled, type Sample } from '../test/sampled.fixture';

const surf = SPORT_PROFILES.surf;
const lostSpeed = lostSpeedOptionsOf(surf)!;

const trackOf = (raw: RawTrackPoint[], profile: SportProfile = surf) =>
  computeKinematics(raw, kinematicsOptionsOf(profile, { scaleToSession: false, referenceMs: 0 }));
const distanceM = (raw: RawTrackPoint[], profile?: SportProfile): number => buildCumulativeTrack(trackOf(raw, profile)).cumDist.at(-1)!;

/** Points repris d'une trace, lue d'un bout à l'autre. */
const recoveredOf = (raw: RawTrackPoint[], spikes: number[] = [], maxGapS = surf.maxGapS) =>
  recoverLostSpeeds(raw, raw.map((p) => pointTimeMs(p.time)), lostSpeed, { from: { next: 0, runStart: -1 }, end: raw.length, maxGapS, maxDetourRatio: surf.maxDetourRatio, spikes }).recovered;

/** Avance à `speedMs`, dont l'appareil perd la vitesse de `fromS` à `toS` (exclu). */
const moving = (speedMs: number, fromS: number, toS: number) => (t: number): Sample => ({ eastM: speedMs * t, speedMs: t >= fromS && t < toS ? 0 : speedMs });

describe('réglages de la vitesse perdue', () => {
  it('voile et surf seulement, 30 s au plus de suite, au plancher d\'arrêt du calcul', () => {
    for (const profile of Object.values(SPORT_PROFILES)) {
      const water = sportTreatment(profile.id) === 'voile' || sportTreatment(profile.id) === 'surf';
      expect(profile.lostSpeed, profile.id).toEqual(water ? { sideS: 3, minRunS: 3, maxRunS: 30 } : null);
      expect(lostSpeedOptionsOf(profile) === undefined, profile.id).toBe(!water);
    }
    expect(lostSpeed.minSpeedMs).toBeCloseTo(2 / 3.6, 9);
    expect(lostSpeedOptionsOf(SPORT_PROFILES.wingfoil)!.minSpeedMs).toBeCloseTo(0.514, 3);
  });
});

/** Un point par seconde, cinq par seconde, un toutes les 5 s. */
describe.each([1, 5, 0.2])('vitesse perdue, à %d Hz', (hz) => {
  const stepS = 1 / hz;

  it('avance à 2 m/s, vitesse perdue une tranche de 20 s sur deux : la distance entière', () => {
    // Finie dans une tranche mesurée : une suite encore ouverte au dernier point n'est pas reprise.
    const raw = sampled(1215, hz, (t) => ({ eastM: 2 * t, speedMs: Math.floor(t / 20) % 2 === 1 ? 0 : 2 }));
    expect(Math.abs(distanceM(raw) - 2430)).toBeLessThan(1);
    // Sans la reprise, comme à vélo, la moitié du chemin manque.
    expect(distanceM(raw, SPORT_PROFILES.cycling)).toBeLessThan(1300);
  });

  it('30 s de suite sont reprises, 35 s restent à 0 tout entières', () => {
    expect(Math.abs(distanceM(sampled(200, hz, moving(2, 60, 90))) - 400)).toBeLessThan(1);
    const raw = sampled(200, hz, moving(2, 60, 95));
    expect(recoveredOf(raw)).toEqual([]);
    expect(Math.abs(distanceM(raw) - (400 - 70))).toBeLessThan(1);
  });

  it('un point repris se dit tiré des positions, les autres de l\'appareil', () => {
    const track = trackOf(sampled(200, hz, moving(2, 60, 90)));
    track.forEach((p, i) => expect(p.speedSource).toBe(i * stepS >= 60 && i * stepS < 90 ? 'derived' : 'doppler'));
  });

  it('la plus basse des deux vitesses, jamais plus que celle des positions', () => {
    // 3 m/s jusqu'à 70 s, puis 1,5 m/s, dans un passage perdu de 60 à 80 s.
    const raw = sampled(150, hz, (t) => ({ eastM: t <= 70 ? 3 * t : 210 + 1.5 * (t - 70), speedMs: t >= 60 && t < 80 ? 0 : t <= 70 ? 3 : 1.5 }));
    const at70 = recoveredOf(raw).find((r) => r.index * stepS === 70)!;
    expect(at70.speedMs).toBeCloseTo(1.5, 6);
    expect(Math.max(...recoveredOf(raw).map((r) => r.speedMs))).toBeLessThan(3 + 1e-6);
  });

  it('immobile, position qui dérive de quelques mètres : rien n\'est inventé', () => {
    const raw = sampled(600, hz, (t) => ({ eastM: 3 * Math.sin(t / 25), northM: 2 * Math.cos(t / 31), speedMs: 0 }));
    expect(distanceM(raw)).toBe(0);
  });

  it('immobile, position recalée de 30 m d\'un coup : rien n\'est inventé', () => {
    const raw = sampled(300, hz, (t) => ({ eastM: t < 150 ? 0 : 30, speedMs: 0 }));
    expect(distanceM(raw)).toBe(0);
  });

  it('un silence plus long que le trou permis borne les côtés, et rien n\'y est compté', () => {
    const raw = sampled(120, hz, moving(2, 40, 80)).filter((_, i) => i * stepS <= 50 || i * stepS > 65);
    const arrival = raw.findIndex((_, i) => i > 0 && pointTimeMs(raw[i].time) - pointTimeMs(raw[i - 1].time) > 10_000);
    const recovered = recoveredOf(raw).map((r) => r.index);
    expect(recovered.length).toBeGreaterThan(0);
    expect(recovered).not.toContain(arrival);
    expect(recovered).not.toContain(arrival - 1);
    expect(trackOf(raw)[arrival].gapDistanceM).toBe(0);
  });

  it('une suite encore ouverte à une pause ou à la fin de la trace n\'est pas reprise', () => {
    expect(recoveredOf(sampled(80, hz, moving(2, 60, 200)))).toEqual([]);
    const paused = sampled(200, hz, moving(2, 60, 80));
    const resume = 75 / stepS;
    expect(recoveredOf(paused.map((p, i) => (i === resume ? { ...p, segmentStart: true } : p))).filter((r) => r.index < resume)).toEqual([]);
  });

  it('un saut de position isolé n\'est pas repris', () => {
    const raw = sampled(200, hz, (t) => ({ eastM: t === 100 ? 60 : 0, speedMs: 0 }));
    expect(recoveredOf(raw)).toEqual([]);
    expect(distanceM(raw)).toBe(0);
    // Même en avançant, le point signalé par le filtre des sauts garde son 0.
    const spike = Math.round(100 * hz);
    const going = recoveredOf(sampled(200, hz, moving(2, 90, 110)), [spike]).map((r) => r.index);
    expect(going).toContain(spike - 1);
    expect(going).not.toContain(spike);
    // Il ne coupe pas la suite : un passage de 40 s, trop long, n'en devient pas deux de 20 s.
    expect(recoveredOf(sampled(200, hz, moving(2, 80, 120)), [spike])).toEqual([]);
  });

  it('un demi-tour serré n\'est pas un aller-retour de la position : la distance reste entière', () => {
    // 4 m/s, un demi-cercle de 8 m de rayon au milieu d'un passage perdu de 90 à 110 s.
    const arc = Math.PI * 8;
    const raw = sampled(200, hz, (t) => {
      const s = 4 * (t - 100);
      const speedMs = t >= 90 && t < 110 ? 0 : 4;
      if (s <= -arc / 2) return { eastM: s + arc / 2, northM: 0, speedMs };
      if (s >= arc / 2) return { eastM: arc / 2 - s, northM: 16, speedMs };
      const angle = (s + arc / 2) / 8;
      return { eastM: 8 * Math.sin(angle), northM: 8 * (1 - Math.cos(angle)), speedMs };
    });
    expect(recoveredOf(raw).length * stepS).toBeCloseTo(20, 6);
  });

  it('à vélo, un 0 reste un arrêt', () => {
    trackOf(sampled(200, hz, moving(2, 60, 90)), SPORT_PROFILES.cycling).forEach((p, i) => {
      expect(p.speedSource).toBe('doppler');
      if (i * stepS >= 65 && i * stepS < 85) expect(p.speedMs).toBe(0);
    });
  });

  it('à pied, la vitesse vient des positions (lots 327 et 329) : un 0 alors qu\'on avance n\'est plus un arrêt', () => {
    trackOf(sampled(200, hz, moving(1.8, 60, 90)), SPORT_PROFILES.running).forEach((p, i) => {
      expect(p.speedMs).toBeCloseTo(1.8, 6);
      if (i * stepS >= 60 && i * stepS < 90) expect(p.speedSource).toBe('derived');
    });
  });
});

describe('vitesse perdue, suites courtes', () => {
  it('moins de 3 s de suite restent à 0', () => {
    expect(recoveredOf(sampled(120, 1, moving(2, 60, 62)))).toEqual([]);
    expect(recoveredOf(sampled(120, 5, moving(2, 60, 62.8)))).toEqual([]);
    expect(recoveredOf(sampled(120, 1, moving(2, 60, 63))).map((r) => r.index)).toEqual([60, 61, 62]);
  });

  it('cadence lâche : un seul point peut porter 5 s perdues (règle 10)', () => {
    expect(recoveredOf(sampled(120, 0.2, moving(2, 60, 65))).map((r) => r.index)).toEqual([12]);
  });
});
