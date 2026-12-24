import { describe, expect, it } from 'vitest';
import { computeKinematics } from './kinematics';
import { lowSpeedReachS } from './lowSpeed';
import { kinematicsOptionsOf } from './sessionSpeed';
import { buildCumulativeTrack } from './sessionStats';
import { SPORT_PROFILES, type SportProfile } from './sportProfiles';
import type { RawTrackPoint, TrackPoint } from './types';
import { sampled, type Sample } from '../test/sampled.fixture';

const wing = SPORT_PROFILES.wingfoil;
const without: SportProfile = { ...wing, lowSpeed: null };

const trackOf = (raw: RawTrackPoint[], profile: SportProfile = wing): TrackPoint[] =>
  computeKinematics(raw, kinematicsOptionsOf(profile, { scaleToSession: false, referenceMs: 0 }));
const distanceM = (track: TrackPoint[]): number => buildCumulativeTrack(track).cumDist.at(-1)!;
/** Secondes d'un point depuis le départ. */
const secondsOf = (track: TrackPoint[], i: number): number => (track[i].timeMs - track[0].timeMs) / 1000;
const speedsBetween = (track: TrackPoint[], fromS: number, toS: number): number[] =>
  track.filter((_, i) => secondsOf(track, i) >= fromS && secondsOf(track, i) <= toS).map((p) => p.speedMs);

/** Vol à 8 m/s dont l'appareil écrit 3,7 m/s de `fromS` à `toS` ; `shiftM` : positions décalées d'un coup à `shiftS`. */
const flight = (fromS: number, toS: number, shiftS = Infinity, shiftM = 0) => (t: number): Sample =>
  ({ eastM: 8 * t + (t >= shiftS ? shiftM : 0), speedMs: t >= fromS && t < toS ? 3.7 : 8 });

describe('réglages de la vitesse trop basse', () => {
  it('voile sauf bateau ; ni surf, ni à pied, ni vélo', () => {
    for (const profile of Object.values(SPORT_PROFILES)) {
      expect(profile.lowSpeed, profile.id).toEqual(['wingfoil', 'windsurf', 'kite'].includes(profile.id)
        ? { windowS: 10, minExcessRatio: 1.2, minNetMs: 2, jumpRatio: 2, jumpMarginMs: 2, chordS: 4 }
        : null);
    }
    expect(lowSpeedReachS(wing.lowSpeed!)).toBe(9);
  });

  it('surf, bateau, vélo et à pied : la vitesse écrite est crue, comme avant', () => {
    const raw = sampled(180, 1, flight(60, 120));
    for (const id of ['surf', 'bateau', 'cycling'] as const) {
      expect(Math.min(...speedsBetween(trackOf(raw, SPORT_PROFILES[id]), 70, 110)), id).toBeCloseTo(3.7, 9);
    }
    expect(kinematicsOptionsOf(SPORT_PROFILES.running, { scaleToSession: false, referenceMs: 0 }).lowSpeed).toBeUndefined();
  });
});

describe.each([1, 5])('vitesse trop basse en vol, à %d Hz', (hz) => {
  it('60 s écrites à 3,7 m/s alors que les positions avancent à 8 : la distance entière, points dits tirés des positions', () => {
    const track = trackOf(sampled(180, hz, flight(60, 120)));
    expect(Math.abs(distanceM(track) - 1440)).toBeLessThan(1);
    expect(distanceM(trackOf(sampled(180, hz, flight(60, 120)), without))).toBeLessThan(1190);
    track.forEach((p, i) => expect(p.speedSource).toBe(secondsOf(track, i) >= 60 && secondsOf(track, i) < 120 ? 'derived' : 'doppler'));
  });

  it('un saut de position au milieu : rien n\'est relevé autour de lui, aucune vitesse inventée', () => {
    const track = trackOf(sampled(180, hz, flight(60, 120, 90, 60)));
    for (const speed of speedsBetween(track, 86, 94)) expect(speed).toBeCloseTo(3.7, 9);
    expect(Math.max(...track.map((p) => p.speedMs))).toBeLessThan(8 + 1e-6);
    expect(Math.min(...speedsBetween(track, 70, 80))).toBeCloseTo(8, 6);
  });

  it('un point seul parti à 60 m puis revenu : de même', () => {
    const raw = sampled(180, hz, (t) => ({ ...flight(60, 120)(t), eastM: 8 * t + (t === 90 ? 60 : 0) }));
    const track = trackOf(raw);
    for (const speed of speedsBetween(track, 86, 94)) expect(speed).toBeCloseTo(3.7, 9);
    expect(Math.max(...track.map((p) => p.speedMs))).toBeLessThan(8 + 1e-6);
  });

  it('positions recalées de 10 m au moment où la vitesse décroche : pas plus que le déplacement net sur 10 s', () => {
    const track = trackOf(sampled(180, hz, flight(60, 120, 60, 10)));
    // La corde de 4 s seule donnerait 10,5 m/s.
    expect(Math.max(...track.map((p) => p.speedMs))).toBeLessThan(9 + 1e-6);
    expect(Math.min(...speedsBetween(track, 66, 119))).toBeCloseTo(8, 6);
  });

  it('une vraie chute, écrite juste : rien ne bouge', () => {
    let eastM = 0;
    const raw = sampled(120, hz, (t) => {
      const speedMs = t >= 50 && t < 62 ? 2 : 8;
      eastM += t > 0 ? speedMs / hz : 0;
      return { eastM, speedMs };
    });
    expect(trackOf(raw)).toEqual(trackOf(raw, without));
  });

  it('une vraie chute au milieu d\'un passage trop bas : son creux reste', () => {
    let eastM = 0;
    const raw = sampled(160, hz, (t) => {
      const speedMs = t >= 80 && t < 92 ? 2 : 8;
      eastM += t > 0 ? speedMs / hz : 0;
      return { eastM, speedMs: t >= 40 && t < 130 ? speedMs * 0.45 : speedMs };
    });
    const track = trackOf(raw);
    expect(Math.min(...speedsBetween(track, 50, 74))).toBeCloseTo(8, 6);
    // Au plus la vitesse des positions, au milieu de la chute.
    expect(Math.max(...speedsBetween(track, 83, 88))).toBeLessThan(2 + 1e-6);
  });

  it('un 0 pile de 60 s reste à 0, et n\'accuse pas la vitesse juste de ses voisins', () => {
    const raw = sampled(200, hz, (t) => ({ eastM: 8 * t, speedMs: t >= 60 && t < 120 ? 0 : 8 }));
    const track = trackOf(raw);
    // Le premier 0, un arrêt net, est jugé par l'écrêtage.
    expect(Math.max(...speedsBetween(track, 64, 119))).toBe(0);
    expect(track).toEqual(trackOf(raw, without));
  });

  it('une pause dans le passage : rien à moins de 5 s d\'elle, le reste relevé', () => {
    const raw = sampled(180, hz, flight(60, 120)).map((p, k) =>
      (k === 90 * hz ? { ...p, segmentStart: true as const } : p));
    const track = trackOf(raw);
    for (const speed of speedsBetween(track, 86, 94)) expect(speed).toBeCloseTo(3.7, 9);
    expect(Math.min(...speedsBetween(track, 61, 83))).toBeCloseTo(8, 6);
    expect(Math.min(...speedsBetween(track, 96, 119))).toBeCloseTo(8, 6);
  });
});

it('cadence lâche, un point toutes les 5 ou 8 s : inchangé', () => {
  for (const stepS of [5, 8]) {
    const raw = sampled(400, 1 / stepS, flight(80, 240));
    expect(trackOf(raw), `${stepS} s`).toEqual(trackOf(raw, without));
  }
});

it('sans vitesse de l\'appareil : rien à démentir', () => {
  const raw = sampled(120, 1, (t) => ({ eastM: 8 * t }));
  expect(trackOf(raw)).toEqual(trackOf(raw, without));
});
