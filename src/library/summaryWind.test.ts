import { describe, expect, it } from 'vitest';
import { prepareTrack } from '../core/prepareTrack';
import { getSportProfile } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import { msToKnots } from '../core/units';
import { resolveSailingThresholds } from '../sailing/sailingConfig';
import { runSailingAnalysis } from '../sailing/sailingSession';
import { gpxOf, komootRaw, sailRaw, slowPolar, upDownLegs, type SailSpec } from '../test/sailing.fixture';
import type { SessionAnalysis } from './record';
import { analyzeGpx } from './summaryOptions';

/**
 * Le résumé d'une session de voile et son analyse donnent le même vent et les mêmes manœuvres, chacun par sa propre voie
 * depuis le même GPX : `analyzeGpx` d'un côté ; de l'autre la lecture de la page (`prepareTrack`), les seuils du hook
 * (`resolveSailingThresholds`) et la chaîne du calcul en arrière-plan (`runSailingAnalysis`).
 */

interface Settings {
  /** Seuil de l'activité, `null` : aucun, la suggestion. */
  activityKn?: number | null;
  /** Réglages propres à la session. */
  own?: Partial<SessionAnalysis>;
}

const summaryOf = (gpx: string, sport: SportType, { activityKn = null, own = {} }: Settings) => {
  const { windDirDeg, maneuverCount, maneuverResults } = analyzeGpx(gpx, sport, own as SessionAnalysis, () => ({
    thresholdOverride: activityKn ?? undefined, foil: null,
  }))!.summary;
  return { windDirDeg, maneuverCount, maneuverResults };
};

const analysisOf = (gpx: string, sport: SportType, { activityKn = null, own = {} }: Settings) => {
  const profile = getSportProfile(sport);
  const { track, cumulative, referenceSpeedMs } = prepareTrack(gpx, { profile, referenceSpeedOverrideMs: own.referenceSpeedMs ?? undefined });
  const { activeKn } = resolveSailingThresholds(profile, activityKn, own.activeThreshold ?? null, msToKnots(referenceSpeedMs));
  const { currentWindValue, maneuverStats } = runSailingAnalysis(track, { sport, profile, referenceSpeedMs, cumulative }, activeKn, own.windDeg ?? null).wind;
  if (currentWindValue === null || !maneuverStats) return { windDirDeg: undefined, maneuverCount: undefined, maneuverResults: undefined };
  const { tackSuccess, tackFail, jibeSuccess, jibeFail, undecided } = maneuverStats;
  return {
    windDirDeg: Math.round(currentWindValue) % 360,
    maneuverCount: tackSuccess + tackFail + jibeSuccess + jibeFail + undecided,
    maneuverResults: { tackSuccess, tackFail, jibeSuccess, jibeFail },
  };
};

const WIND = 20;
const fast: SailSpec = { windDeg: WIND, legs: upDownLegs(6, 60), seed: 5 };
const slow: SailSpec = { ...fast, polar: slowPolar };

const CASES: [string, SportType, SailSpec, Settings][] = [
  ['wing, sans réglage', 'wingfoil', fast, {}],
  ['wing, seuil de l’activité', 'wingfoil', fast, { activityKn: 11 }],
  ['wing, seuil de la session devant celui de l’activité', 'wingfoil', fast, { activityKn: 11, own: { activeThreshold: 4 } }],
  ['wing, vent saisi', 'wingfoil', fast, { own: { windDeg: 50 } }],
  ['wing, vent saisi à l’envers', 'wingfoil', fast, { own: { windDeg: 200 } }],
  ['wing, allure imposée', 'wingfoil', fast, { own: { referenceSpeedMs: 4 } }],
  ['planche lente : seuil suggéré par l’allure', 'windsurf', slow, {}],
  ['bateau : seuil fixe de réussite, celui d’une ancienne vie en wing ignoré', 'bateau', slow, { activityKn: 8, own: { activeThreshold: 12 } }],
];

describe.each([1, 5])('résumé et analyse d’une session de voile : même vent, mêmes manœuvres (%s Hz)', (hz) => {
  const files = new Map<SailSpec, string>([fast, slow].map((spec) => [spec, gpxOf(sailRaw({ ...spec, hz }))]));

  it.each(CASES)('%s', (_name, sport, spec, settings) => {
    const gpx = files.get(spec)!;
    const summary = summaryOf(gpx, sport, settings);
    expect(summary).toEqual(analysisOf(gpx, sport, settings));
    // Garde-fou du test : un vent retenu et des manœuvres à comparer.
    expect(summary.windDirDeg).toBeTypeOf('number');
    expect(summary.maneuverCount).toBeGreaterThan(0);
  });

  it('le vent saisi est celui du résumé, et il reclasse ses manœuvres', () => {
    const gpx = files.get(fast)!;
    const estimated = summaryOf(gpx, 'wingfoil', {});
    const reversed = summaryOf(gpx, 'wingfoil', { own: { windDeg: 200 } });
    expect(reversed.windDirDeg).toBe(200);
    expect(reversed.maneuverResults).not.toEqual(estimated.maneuverResults);
  });
});

describe('vent du résumé', () => {
  it('sans vent retenu (un seul bord), ni vent ni manœuvres, comme l’analyse ; un vent saisi les rend', () => {
    const gpx = gpxOf(sailRaw({ windDeg: WIND, legs: [{ twa: 45, durationS: 600 }] }));
    const none = summaryOf(gpx, 'wingfoil', {});
    expect(none).toEqual({ windDirDeg: undefined, maneuverCount: undefined, maneuverResults: undefined });
    expect(none).toEqual(analysisOf(gpx, 'wingfoil', {}));
    expect(summaryOf(gpx, 'wingfoil', { own: { windDeg: WIND } })).toMatchObject({ windDirDeg: WIND, maneuverCount: 0 });
  });

  it('arrondi dans [0 ; 360[ : 359,7° s’écrit 0', () => {
    const gpx = gpxOf(sailRaw(fast));
    expect(summaryOf(gpx, 'wingfoil', { own: { windDeg: 359.7 } }).windDirDeg).toBe(0);
  });

  it('un demi-tour de sens incertain compte dans le nombre de manœuvres, pas dans la réussite (T1-6)', () => {
    // Trois demi-tours de 176°, chacun dans un silence de 20 s de l'enregistreur : ni virement ni empannage.
    const legs = [88, -88, 88, -88].map((twa) => ({ twa, durationS: 120 }));
    const summary = summaryOf(gpxOf(komootRaw(WIND, legs, 20)), 'wingfoil', { own: { windDeg: WIND } });
    expect(summary.maneuverResults).toEqual({ tackSuccess: 0, tackFail: 0, jibeSuccess: 0, jibeFail: 0 });
    expect(summary.maneuverCount).toBe(3);
  });

  it('hors de la voile, un vent resté dans la fiche ne donne rien', () => {
    const gpx = gpxOf(sailRaw(fast));
    for (const sport of ['running', 'surf'] as const) {
      expect(summaryOf(gpx, sport, { own: { windDeg: 50 } })).toEqual({ windDirDeg: undefined, maneuverCount: undefined, maneuverResults: undefined });
    }
  });
});
