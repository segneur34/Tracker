import { describe, expect, it } from 'vitest';
import { computeKinematics } from '../core/kinematics';
import { MISSING, formatDuration, knotsToMs } from '../core/units';
import { activeRuns, buildCumulativeTrack } from '../core/sessionStats';
import { getSportProfile } from '../core/sportProfiles';
import type { TrackPoint } from '../core/types';
import { eastwardTrack, phasesTrack } from '../test/track.fixture';
import { buildSailingSessionStats, sailingActivityMask, sailingFlights, sailingRatioMask } from './sailingStats';

const START_MS = Date.parse('2026-10-21T10:00:00Z');
const wing = getSportProfile('wingfoil');
const boat = getSportProfile('bateau');

/** Trace vers l'est à `hz` points par seconde (1 d'office), à la vitesse de chaque phase (`[durée en s, vitesse en nœuds]`). */
const buildTrack = (phases: [number, number][], hz = 1) =>
  computeKinematics(phasesTrack(phases.map(([durationS, kn]): [number, number] => [durationS, knotsToMs(kn)]), hz, { startMs: START_MS }));

describe('buildSailingSessionStats', () => {
  // 10 min à 4 nœuds, puis un bord de 5 min à 0,5 nœud.
  const track = buildTrack([[600, 4], [300, 0.5]]);

  it('bateau : toute la session en navigation, bord lent compris, seuil ignoré', () => {
    for (const stats of [buildSailingSessionStats(track, { sport: 'bateau', activeThresholdKn: boat.defaultActiveThreshold })!, buildSailingSessionStats(track, { sport: 'bateau', activeThresholdKn: 3 })!]) {
      expect(stats.activeRatio).toBe('100.0');
      expect(stats.activeAvgSpeedMs!).toBeCloseTo(stats.avgSpeedMs!, 6);
    }
  });

  it('wingfoil : le seuil écarte le bord lent', () => {
    // Bord lent à 1,5 nœud : sous le seuil (3 nœuds, sortie à 2), mais en mouvement (au-dessus du
    // plancher d'arrêt, 1 nœud), donc au dénominateur du ratio depuis le 28/10.
    const stats = buildSailingSessionStats(buildTrack([[600, 4], [300, 1.5]]), { sport: 'wingfoil', activeThresholdKn: 3 })!;
    expect(parseFloat(stats.activeRatio)).toBeLessThan(80);
  });

  it('wingfoil : ratio de vol sur le temps en mouvement, 10 min d\'arrêt avant et après n\'y changent rien (28/10)', () => {
    // 10 min de vol à 15 nœuds, 5 min en archimédien à 3 nœuds : 2/3 de vol.
    const sailed = buildSailingSessionStats(buildTrack([[600, 15], [300, 3]]), { sport: 'wingfoil', activeThresholdKn: 7 })!;
    const withStops = buildSailingSessionStats(buildTrack([[600, 0], [600, 15], [300, 3], [600, 0]]), { sport: 'wingfoil', activeThresholdKn: 7 })!;
    expect(parseFloat(sailed.activeRatio)).toBeCloseTo(66.7, 0);
    expect(Math.abs(parseFloat(withStops.activeRatio) - parseFloat(sailed.activeRatio))).toBeLessThanOrEqual(0.5);
    expect(withStops.inMotionTimeS).toBeGreaterThan(890);
    expect(withStops.inMotionTimeS).toBeLessThan(910);
  });

  it('bateau : temps en mouvement à part, arrêts complets ôtés, sans toucher au ratio (lot 208)', () => {
    // Le bord à 0,5 nœud passe sous le plancher d'arrêt (1 nœud) : seules les 10 min à 4 nœuds sont en mouvement.
    const stats = buildSailingSessionStats(track, { sport: 'bateau', activeThresholdKn: boat.defaultActiveThreshold })!;
    expect(stats.inMotionTimeS).toBeGreaterThan(590);
    expect(stats.inMotionTimeS).toBeLessThan(610);
    expect(stats.activeRatio).toBe('100.0');
  });

  it.each(['wingfoil', 'windsurf', 'kite', 'bateau'] as const)("masques reçus tout faits : mêmes chiffres qu'à les refaire (%s, lot 58)", (sport) => {
    const sailed = buildTrack([[300, 0], [600, 15], [300, 3], [120, 9], [300, 0]], 5);
    const cumulative = buildCumulativeTrack(sailed);
    const profile = getSportProfile(sport);
    const ratioMask = sailingRatioMask(sailed, profile);
    for (const activeThresholdKn of [3, 7, 8.5, 12]) {
      const activityMask = sailingActivityMask(sailed, profile, activeThresholdKn);
      expect(buildSailingSessionStats(sailed, { sport, activeThresholdKn, cumulative, activityMask, ratioMask }))
        .toEqual(buildSailingSessionStats(sailed, { sport, activeThresholdKn, cumulative }));
      expect(sailingFlights(sailed, cumulative, profile, activeThresholdKn, 10, activityMask)).toEqual(sailingFlights(sailed, cumulative, profile, activeThresholdKn, 10));
    }
  });

  it("pas de dénivelé en voile, qui ne l'affiche pas, même sur une trace qui a son altitude", () => {
    const climbing = computeKinematics(phasesTrack([[600, knotsToMs(10)]], 1, { startMs: START_MS, climbPerS: 0.1 }));
    const stats = buildSailingSessionStats(climbing, { sport: 'wingfoil', activeThresholdKn: 3 })!;
    expect(stats.hasElevation).toBe(false);
    expect(stats.elevationGain).toBe(MISSING);
  });
});

describe('sailingFlights', () => {
  // Départ lent, un vol de 2 min, un rebond de 5 s, un vol de 1 min 30.
  const phases: [number, number][] = [[60, 3], [120, 15], [30, 3], [5, 15], [60, 3], [90, 15], [30, 3]];

  it.each([1, 5])('vols au-dessus du seuil, ceux de moins de 10 s écartés, numérotés dans l’ordre (%s Hz)', (hz) => {
    const track = buildTrack(phases, hz);
    const flights = sailingFlights(track, buildCumulativeTrack(track), wing, 8,10);
    expect(flights.map((f) => f.n)).toEqual([1, 2]);
    expect(Math.abs(flights[0].durationS - 120)).toBeLessThanOrEqual(2);
    expect(Math.abs(flights[1].durationS - 90)).toBeLessThanOrEqual(2);
    expect(Math.abs(flights[0].distanceM - 120 * knotsToMs(15)) / (120 * knotsToMs(15))).toBeLessThan(0.03);
    expect(sailingFlights(track, buildCumulativeTrack(track), wing, 8,0)).toHaveLength(3);
  });

  it('seuil à 0 : un arrêt coupe toujours les vols, au plancher d’arrêt (lot 339)', () => {
    const track = buildTrack([[300, 15], [600, 0], [300, 15]]);
    const flights = sailingFlights(track, buildCumulativeTrack(track), wing, 0, 10);
    expect(flights.map((f) => f.n)).toEqual([1, 2]);
    expect(Math.abs(flights[0].durationS - 300)).toBeLessThanOrEqual(3);
  });

  it('rien en bateau, sans seuil', () => {
    const track = buildTrack(phases);
    expect(sailingFlights(track, buildCumulativeTrack(track), boat, 8, 10)).toEqual([]);
  });

  it.each([1, 5])('un trou de la trace parcouru en vol reste dans le vol (Q56), un trou immobile le coupe (%s Hz)', (hz) => {
    // Un vol de 5 min ; les points de la 2e à la 3e minute manquent, la position avance pendant le silence.
    const raw = phasesTrack([[30, knotsToMs(3)], [300, knotsToMs(15)], [30, knotsToMs(3)]], hz, { startMs: START_MS });
    const t = (p: { time: string | Date }) => (new Date(p.time).getTime() - START_MS) / 1000;
    const moving = raw.filter((p) => t(p) <= 150 || t(p) >= 210);
    const profile = { medianWindowSeconds: 3, maxSpeedMs: 30, maxGapS: 10 };
    const movingTrack = computeKinematics(moving, profile);
    const movingFlights = sailingFlights(movingTrack, buildCumulativeTrack(movingTrack), wing, 8,10);
    expect(movingFlights.map((f) => f.n)).toEqual([1]);
    expect(Math.abs(movingFlights[0].durationS - 300)).toBeLessThanOrEqual(3);
    // Le même silence sans avancer (GPS coupé à l'arrêt, la trace est vers l'est) : deux vols, et le trou hors des deux.
    const lonShift = raw.find((q) => t(q) >= 210)!.lon - raw.find((q) => t(q) >= 150)!.lon;
    const still = moving.map((p) => (t(p) >= 210 ? { ...p, lon: p.lon - lonShift } : p));
    const stillTrack = computeKinematics(still, profile);
    const stillFlights = sailingFlights(stillTrack, buildCumulativeTrack(stillTrack), wing, 8,10);
    expect(stillFlights.map((f) => f.n)).toEqual([1, 2]);
    expect(Math.abs(stillFlights[0].durationS + stillFlights[1].durationS - 240)).toBeLessThanOrEqual(3);
  });

  describe.each([1, 5])('creux trop bref pour être un vol perdu (lot 339), à %s Hz', (hz) => {
    /** 20 s à 3 nœuds, vol à 15 nœuds de 20 à 140 s, 20 s à 3 nœuds ; `dips` : passages [début, fin, nœuds] plus lents. */
    const flying = (...dips: [number, number, number][]) =>
      eastwardTrack(Array.from({ length: 160 * hz + 1 }, (_, k) => {
        const t = k / hz;
        const dip = dips.find(([from, to]) => t >= from && t < to);
        return knotsToMs(t < 20 || t > 140 ? 3 : dip ? dip[2] : 15);
      }), 1 / hz);
    const flightsOf = (track: TrackPoint[], minFlightS = 10) => sailingFlights(track, buildCumulativeTrack(track), wing, 8, minFlightS);
    /** Suites du masque, celles du temps de vol de « général » : le creux les coupe bien. */
    const maskRuns = (track: TrackPoint[]) => activeRuns(track, sailingActivityMask(track, wing, 8));

    it('1,4 s à 4 nœuds au milieu : un seul vol ; le temps de vol des statistiques ne bouge pas', () => {
      const track = flying([80, 81.4, 4]);
      expect(maskRuns(track)).toHaveLength(2);
      const flights = flightsOf(track);
      expect(flights.map((f) => f.n)).toEqual([1]);
      expect(Math.abs(flights[0].durationS - 120)).toBeLessThanOrEqual(2);
      const maskMs = maskRuns(track).reduce((sum, r) => sum + track[r.end].timeMs - track[r.start].timeMs, 0);
      expect(buildSailingSessionStats(track, { sport: 'wingfoil', activeThresholdKn: 8 })!.activeTime).toBe(formatDuration(maskMs));
      expect(maskMs / 1000).toBeLessThan(flights[0].durationS);
    });

    it('3 s : deux vols', () => {
      expect(flightsOf(flying([80, 83, 4])).map((f) => f.n)).toEqual([1, 2]);
    });

    it('lu au seuil, pas à la détente basse : 6 s sous le seuil, dont 1 s seulement sous elle, coupent', () => {
      const track = flying([80, 83, 7.5], [83, 84, 6], [84, 87, 7.5]);
      expect(maskRuns(track)).toHaveLength(2);
      expect(flightsOf(track)).toHaveLength(2);
    });

    it('une pause ou un trou de la trace dans le creux : deux vols', () => {
      const track = flying([80, 81.4, 4]);
      const at = 81 * hz;
      expect(flightsOf(track.map((p, k) => (k === at ? { ...p, segmentStart: true as const } : p)))).toHaveLength(2);
      expect(flightsOf(track.map((p, k) => (k === at ? { ...p, gapDistanceM: 5 } : p)))).toHaveLength(2);
    });

    it('recousu avant d\'écarter les vols trop courts, plusieurs creux compris', () => {
      // Trois passages de 6 s environ, coupés par deux creux : un vol de 20 s.
      const track = flying([20, 100, 3], [106, 107.4, 4], [113, 114.4, 4], [120, 140.5, 3]);
      expect(flightsOf(track, 0)).toHaveLength(1);
      expect(Math.abs(flightsOf(track)[0].durationS - 20)).toBeLessThanOrEqual(1.5);
    });
  });
});
