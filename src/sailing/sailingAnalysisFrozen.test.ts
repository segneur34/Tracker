import { describe, expect, it } from 'vitest';
import { getSportProfile } from '../core/sportProfiles';
import type { RawTrackPoint, SportType } from '../core/types';
import { msToKnots } from '../core/units';
import { komootRaw, sailRaw, sailTrackOf, slowPolar, upDownLegs, wingPolar } from '../test/sailing.fixture';
import { resolveSailingThresholds } from './sailingConfig';
import { runSailingAnalysis, sailingAnalysisResult, sailingAnalysisShown } from './sailingSession';

/**
 * Garde de l'analyse de voile (lot 253) : ce que le calcul rend à la page (`sailingAnalysisResult`) est figé à
 * l'octet pour les quatre calculs de voile, à 1 Hz, à 5 Hz et en cadence économique, vent estimé et vent saisi, tel
 * que le code d'avant le nettoyage du lot 253 le rendait. Un nettoyage du code ne doit rien y changer. Les chaînes
 * sont longues (une valeur de VMG par point) : on en garde la longueur et l'empreinte SHA-256. Si un calcul change
 * pour de bon, on relève les empreintes neuves, et le résumé suit sa propre garde (`library/summaryFrozen.test.ts`).
 */

interface FrozenCase {
  raw: () => RawTrackPoint[];
  sport: SportType;
  /** Vent saisi, en degrés ; `null` : vent estimé. */
  windDeg: number | null;
  /** Seuil propre de la session, en nœuds ; `null` : celui que la page retient sans fiche (la suggestion). */
  sessionKn: number | null;
}

const WIND = 300;
const legs = upDownLegs(4, 60);

const CASES: Record<string, FrozenCase> = {
  wing1Hz: { raw: () => sailRaw({ windDeg: WIND, legs, seed: 11 }), sport: 'wingfoil', windDeg: null, sessionKn: null },
  wing5Hz: { raw: () => sailRaw({ windDeg: WIND, legs, seed: 11, hz: 5 }), sport: 'wingfoil', windDeg: null, sessionKn: null },
  wingEconomique: { raw: () => komootRaw(WIND, legs, 12), sport: 'wingfoil', windDeg: null, sessionKn: null },
  wingEconomiqueVentSaisi: { raw: () => komootRaw(WIND, legs, 12), sport: 'wingfoil', windDeg: WIND, sessionKn: null },
  wingVentSaisi: { raw: () => sailRaw({ windDeg: WIND, legs, seed: 11 }), sport: 'wingfoil', windDeg: 305, sessionKn: 9 },
  wingLent: { raw: () => sailRaw({ windDeg: WIND, legs, seed: 12, polar: slowPolar }), sport: 'wingfoil', windDeg: null, sessionKn: null },
  kite1Hz: { raw: () => sailRaw({ windDeg: WIND, legs, seed: 13 }), sport: 'kite', windDeg: null, sessionKn: null },
  kite5HzVentSaisi: { raw: () => sailRaw({ windDeg: WIND, legs, seed: 13, hz: 5 }), sport: 'kite', windDeg: 295, sessionKn: null },
  planche1Hz: { raw: () => sailRaw({ windDeg: WIND, legs, seed: 14, polar: (twa) => wingPolar(twa) * 0.8 }), sport: 'windsurf', windDeg: null, sessionKn: null },
  planche5HzVentSaisi: { raw: () => sailRaw({ windDeg: WIND, legs, seed: 14, hz: 5, polar: (twa) => wingPolar(twa) * 0.8 }), sport: 'windsurf', windDeg: 300, sessionKn: 7 },
  bateau1Hz: { raw: () => sailRaw({ windDeg: WIND, legs, seed: 15, polar: slowPolar }), sport: 'bateau', windDeg: null, sessionKn: null },
  bateauEconomiqueVentSaisi: { raw: () => komootRaw(WIND, legs.map((l) => ({ ...l, durationS: 90 })), 14), sport: 'bateau', windDeg: 300, sessionKn: null },
};

/** Ce que la page reçoit, chaîné comme le calcul en arrière-plan (`library/analysisStore.ts`), au seuil résolu comme la page. */
const resultOf = (c: FrozenCase) => {
  const sport = c.sport;
  const profile = getSportProfile(sport);
  const { track, cumulative, referenceSpeedMs } = sailTrackOf(c.raw(), sport);
  const thresholds = resolveSailingThresholds(profile, null, c.sessionKn, msToKnots(referenceSpeedMs));
  return sailingAnalysisResult(runSailingAnalysis(track, { sport, profile, referenceSpeedMs, cumulative }, thresholds.activeKn, c.windDeg));
};

const sha256 = async (text: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
};

/** Longueur et empreinte de `JSON.stringify(sailingAnalysisResult(...))`, relevées avant le lot 253 (commit 9badc17). */
const FROZEN: Record<keyof typeof CASES, string> = {
  wing1Hz: '58690:db994658e3f411b637f5e158f6e1edb2966037653e822e4c96c7864859fbe820',
  wing5Hz: '227188:70c6c8018686714d5cf2308c11b2edbdfc47bd03716b6bb8a0449f4a28d66afb',
  wingEconomique: '3237:b85c4dc4b1cdf9eb1fb117bdd9625c50b0b67a355e6bca0a5a024159961f535a',
  wingEconomiqueVentSaisi: '10340:0b77f2477d7b41731268ff3354c5186dc757f0497e752a25679cb770ffd5c689',
  wingVentSaisi: '58693:44222d3f246b7b58a53f6cef9dc36dcceefdfafd6f74cd0acc63679d799bd72a',
  wingLent: '51070:a5e2f726502361da83715a3fd493eb5410cf239f006dc39f556372937b7aba8d',
  kite1Hz: '53374:704f312e8048266069fa2c67207e7337736704b11a141f37dd21ee89654e0e0e',
  kite5HzVentSaisi: '227163:ef47644d6bea0e765a4ace4b89d632a7a330700f1c7dc512a8238a78a5158ea0',
  planche1Hz: '55977:2802603ae68fb49bd2c8794e0264858f48cb286c3019eb45f27cd7cbcc8522a6',
  planche5HzVentSaisi: '271694:351958787348243d495b1457229b1018d08dec54507ad393fca88e93022d7d18',
  bateau1Hz: '54162:9f7e6ac2a8624ed3dc8a9c07b15fc0b276a9b2370853445835d494730896d5e4',
  bateauEconomiqueVentSaisi: '12348:dac09e7ef834b0c5c900c5e5455ef8d356a8fcd42cd97169004ad507b904216d',
};

describe('analyse de voile figée à l\'octet (garde du lot 253)', () => {
  for (const [name, c] of Object.entries(CASES)) {
    it(name, async () => {
      const json = JSON.stringify(resultOf(c));
      expect(`${json.length}:${await sha256(json)}`).toBe(FROZEN[name]);
    });
  }

  it('les cas figés couvrent manœuvres, vent estimé fiable, VMG et vols (garde-fou du test lui-même)', () => {
    const wing = sailingAnalysisShown(resultOf(CASES.wing1Hz));
    expect(wing.windEstimate?.reliable).toBe(true);
    expect(wing.maneuverStats?.locations.length).toBeGreaterThan(0);
    expect(wing.vmgStats).not.toBeNull();
    expect(wing.flights.length).toBeGreaterThan(0);
    const boat = resultOf(CASES.bateauEconomiqueVentSaisi);
    expect(boat.maneuverStats?.locations.length).toBeGreaterThan(0);
  });
});
