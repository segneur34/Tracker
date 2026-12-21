import { describe, expect, it } from 'vitest';
import { computeKinematics } from '../core/kinematics';
import { kinematicsOptionsOf } from '../core/sessionSpeed';
import { buildCumulativeTrack } from '../core/sessionStats';
import { SPORT_PROFILES } from '../core/sportProfiles';
import type { RawTrackPoint } from '../core/types';
import { ORIGIN, T0, mPerDegLon } from '../test/geo.fixture';
import { runSurfSession, surfProfileOf, type SurfSessionSettings } from './surfSession';

/**
 * Vagues sur foil, prises avec ou sans décollage, de la trace brute au
 * découpage (vitesse perdue reprise comprise). Tout va vers l'est.
 */

/** Une phase : durée en s, vitesse en m/s, et `lost` quand le GPS avance mais écrit une vitesse de 0. */
interface Leg {
  s: number;
  speed: number;
  lost?: boolean;
}

/** Cadences : pas en secondes, répétés dans l'ordre. */
const CADENCES: [string, number[]][] = [['1 Hz', [1]], ['5 Hz', [0.2]], ['variable', [1, 2, 0.4, 1, 3, 0.6, 1.5]]];

const profile = surfProfileOf(SPORT_PROFILES.surf)!;

const rawTrack = (legs: Leg[], stepsS: number[], withSpeed: boolean): RawTrackPoint[] => {
  const totalS = legs.reduce((s, l) => s + l.s, 0);
  /** Phase et distance parcourue à l'instant `t`. */
  const at = (t: number): { leg: Leg; meters: number } => {
    let from = 0;
    let meters = 0;
    for (const leg of legs) {
      if (t <= from + leg.s + 1e-9) return { leg, meters: meters + leg.speed * (t - from) };
      from += leg.s;
      meters += leg.speed * leg.s;
    }
    return { leg: legs[legs.length - 1], meters };
  };
  const points: RawTrackPoint[] = [];
  for (let t = 0, k = 0; t <= totalS + 1e-9; t += stepsS[k++ % stepsS.length]) {
    const { leg, meters } = at(t);
    points.push({
      lat: ORIGIN.lat, lon: ORIGIN.lon + meters / mPerDegLon(ORIGIN.lat), time: new Date(T0 + Math.round(t * 1000)).toISOString(),
      ...(withSpeed ? { speedMs: leg.lost ? 0 : leg.speed } : {}),
    });
  }
  return points;
};

/** Sup foil : vague à 10 km/h (11 pour entrer, 8 pour sortir) ; vol à 14, au-dessus d'une planche qui glisse. */
const SUP_FOIL: SurfSessionSettings = { threshold: 14, foil: true, waveThreshold: 10 };

const run = (legs: Leg[], stepsS: number[], settings: Partial<SurfSessionSettings> = {}, { withSpeed = true, usedProfile = profile } = {}) => {
  // Filtres du surf, jamais accordés à l'allure de la session : la référence ne sert pas.
  const options = kinematicsOptionsOf(profile, { scaleToSession: false, referenceMs: 0 });
  const track = computeKinematics(rawTrack(legs, stepsS, withSpeed), options);
  return runSurfSession(track, buildCumulativeTrack(track), usedProfile, { ...SUP_FOIL, ...settings });
};

const PADDLE: Leg = { s: 40, speed: 1.4 };
const FLYING_WAVE: Leg = { s: 12, speed: 5 };
/** Glisse sur la planche, puis chute : 11,9 km/h, sous le seuil de vol. */
const BOARD_WAVE: Leg = { s: 14, speed: 3.3 };

describe.each(CADENCES)('vagues sur foil, %s', (_name, stepsS) => {
  it('une vague avec vol : une vague, un vol, qui la porte', () => {
    const { analysis, summary } = run([PADDLE, FLYING_WAVE, PADDLE], stepsS);
    expect(analysis.waves.map((w) => w.flight)).toEqual([1]);
    expect(analysis.flights.map((f) => f.waveCount)).toEqual([1]);
    expect(Math.abs(analysis.waves[0].durationS - 12)).toBeLessThanOrEqual(3);
    expect(summary.maxWaveSpeedMs).toBeCloseTo(5, 1);
  });

  it('une vague sans vol compte, et son temps est de la glisse', () => {
    const { analysis, summary } = run([PADDLE, BOARD_WAVE, PADDLE], stepsS);
    expect(analysis.flights).toEqual([]);
    expect(analysis.waves.map((w) => w.flight)).toEqual([null]);
    expect(Math.abs(analysis.waves[0].durationS - 14)).toBeLessThanOrEqual(3);
    expect(summary.glisseS).toBeCloseTo(summary.waveS, 6);
    expect(summary.flightS).toBe(0);
    expect(summary.maxWavesInFlight).toBeNull();
  });

  it('une vague trop courte ne compte pas', () => {
    expect(run([PADDLE, { s: 2, speed: 3.3 }, PADDLE], stepsS).summary.waveCount).toBe(0);
  });

  it('des positions qui filent sans vitesse mesurée ne font pas une vague', () => {
    expect(run([PADDLE, { s: 12, speed: 5.5, lost: true }, PADDLE], stepsS).summary.waveCount).toBe(0);
  });

  it('une pointe des positions suivie de rame vive mesurée non plus : le GPS doit avoir mesuré le seuil', () => {
    const legs: Leg[] = [PADDLE, { s: 8, speed: 3.6, lost: true }, { s: 8, speed: 2.4 }, PADDLE];
    expect(run(legs, stepsS).summary.waveCount).toBe(0);
    // La même trace, sans rien demander au GPS : une vague. C'est bien la mesure qui l'écarte.
    const unasked = { ...profile, surf: { ...profile.surf, minMeasuredShare: 0 } };
    expect(run(legs, stepsS, {}, { usedProfile: unasked }).summary.waveCount).toBe(1);
  });

  it('une vague dont le GPS a perdu puis retrouvé la vitesse compte', () => {
    expect(run([PADDLE, { s: 5, speed: 3.3, lost: true }, { s: 7, speed: 3.3 }, PADDLE], stepsS).summary.waveCount).toBe(1);
  });

  it('ni la marche, ni un trajet lisse sous le seuil ou sans vitesse mesurée', () => {
    const legs: Leg[] = [{ s: 120, speed: 1.4 }, { s: 60, speed: 2.7 }, { s: 60, speed: 3.2, lost: true }, { s: 60, speed: 1.4 }];
    expect(run(legs, stepsS).summary.waveCount).toBe(0);
  });

  it('une vague prise avant de décoller : le vol est tout entier porté, la glisse ne compte pas deux fois', () => {
    const { analysis, summary } = run([PADDLE, { s: 8, speed: 3.3 }, { s: 10, speed: 5 }, PADDLE], stepsS);
    expect(analysis.waves).toHaveLength(1);
    const [flight] = analysis.flights;
    expect(analysis.waves[0].startMs).toBeLessThan(flight.startMs);
    expect(flight.waveS).toBeCloseTo(flight.durationS, 6);
    expect(flight.pumpS).toBeCloseTo(0, 6);
    expect(summary.glisseS).toBeCloseTo(analysis.waves[0].durationS, 6);
  });

  it('une remontée suit un vol, ou une vague prise sans décoller, sous son propre numéro', () => {
    const { analysis } = run([PADDLE, FLYING_WAVE, PADDLE, BOARD_WAVE, PADDLE, FLYING_WAVE, PADDLE], stepsS);
    expect(analysis.waves.map((w) => w.flight)).toEqual([1, null, 2]);
    expect(analysis.returns.filter((r) => r.after > 0).map((r) => r.afterRide)).toEqual([{ kind: 'vol', n: 1 }, { kind: 'vague', n: 2 }]);
  });

  it('contre le sens saisi des vagues, un passage sans vol est de la rame', () => {
    const legs = [PADDLE, BOARD_WAVE, PADDLE];
    expect(run(legs, stepsS, { waveDirectionDeg: 90 }).summary.waveCount).toBe(1);
    const against = run(legs, stepsS, { waveDirectionDeg: 270 }).summary;
    expect(against.waveCount).toBe(0);
    expect(against.glisseS).toBe(0);
  });

  it('une trace sans aucune vitesse de l\'appareil garde ses vagues', () => {
    expect(run([PADDLE, BOARD_WAVE, PADDLE], stepsS, {}, { withSpeed: false }).summary.waveCount).toBe(1);
  });

  it('surf sans foil : le seuil de vague en foil n\'y change rien', () => {
    const legs = [PADDLE, FLYING_WAVE, PADDLE, BOARD_WAVE, PADDLE];
    const bare = run(legs, stepsS, { foil: false, threshold: 9, waveThreshold: null });
    expect(bare.analysis.waves).toHaveLength(2);
    expect(run(legs, stepsS, { foil: false, threshold: 9, waveThreshold: 10 })).toEqual(bare);
  });
});
