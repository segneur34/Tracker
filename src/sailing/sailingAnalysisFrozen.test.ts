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

/**
 * Longueur et empreinte de `JSON.stringify(sailingAnalysisResult(...))`, relevées avant le lot 253 (commit 9badc17),
 * puis au lot 340, chaque différence lue champ par champ :
 * - partout sauf `wingEconomique` (ni VMG ni vent), les seules moyennes de VMG, sans le travers, et la tendance du
 *   vent, retirée sous 30 min ;
 * - `wingLent` : le vent estimé passe de 31° à 298° (300° en vrai), et tout ce qui en dépend ;
 * - `wingEconomique`, `wingEconomiqueVentSaisi` et `bateauEconomiqueVentSaisi` : la seule estimation du vent, de 28°
 *   à 299°, non fiable avant comme après ; mêmes manœuvres.
 */
const FROZEN: Record<keyof typeof CASES, string> = {
  wing1Hz: '58675:8ecf6d7eccd65e11c797d0c7d048e3f67c2fb28471c26b6c32a52870ad5cd4b8',
  wing5Hz: '227173:fb7dac0f4e4703ebec86f667633e807e3cc6e7ffcfcb7515aa6cc7a88c6e153f',
  wingEconomique: '3243:edee5d6d36f6810a49e8dc5963e5409e981bd06f2a587d956ab0dbd4610fcccc',
  wingEconomiqueVentSaisi: '10361:c4acc58bd84f807aad99243762cb42252e8bbd4a2fcff7f72a357dec19f87be7',
  wingVentSaisi: '58678:fa23ab0a49c4f74120f4d749651a822633fa3898c4354b866207bc82aeb66120',
  wingLent: '54531:d4d2778a94bb44597b8f2eef08c8005ef6dab8bd871c4b551ba05a41f5f87da9',
  kite1Hz: '53360:e332befde7800e767b959c0e3cabf5f0b5fc7f73f05b8a105c54fc3c44a9e6d2',
  kite5HzVentSaisi: '227148:9e4401b33db7982b592a9768b7c76f7199538f01be9963fedc404385e6e30208',
  planche1Hz: '55965:fc14ad51ceb351634796b6528f6d164eabf8b5d6aaf7860f4d6fe68e638ddcba',
  planche5HzVentSaisi: '271680:9f1228bf2728bfad3a5af50f50444bc20ffac4af01bace2ad5f877d902f1e8e3',
  bateau1Hz: '54150:89d083a7193d6e0e2cc2baf756e60217540f0639748d0146fda14908652c7c07',
  bateauEconomiqueVentSaisi: '12370:84c7f2076cc717ad75925d7110e7c4c1fb25a59a790df36ac07ffc5ad802d543',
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
