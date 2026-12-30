import { describe, expect, it } from 'vitest';
import type { Activity } from '../core/activities';
import type { SportType } from '../core/types';
import type { LibrarySession } from '../library/record';
import { sailingSealOf } from '../library/summarySeals';
import { rowStats, rowTiles } from './sessionRowStats';

/** Une heure, 10 km en 50 min de mouvement, 5 m/s au plus vite. */
const session = (sport: SportType, summary: object = {}) => ({
  record: {
    sport,
    summary: { startMs: 0, endMs: 3_600_000, distanceM: 10_000, movingTimeS: 3000, elevationGainM: null, maxSpeedMs: 5, ...summary },
  },
}) as unknown as LibrarySession;
const activity = (base: SportType): Activity => ({ id: base, name: base, base, color: '#000000' });
const line = (sport: SportType, withAverage = false, withMax = false, summary = {}) =>
  rowStats(session(sport, summary), activity(sport), withAverage, withMax).join(' · ').replace(/\u00a0/g, ' ');

describe('chiffres d’une ligne, selon le tri de la liste', () => {
  it('à pied et à vélo, la vitesse max s’ajoute après la moyenne, dans l’unité de l’activité, quand la liste est triée par elle', () => {
    for (const sport of ['running', 'cycling'] as const) {
      const usual = line(sport);
      expect(usual).not.toContain('max');
      // Triée par vitesse moyenne : elle y est déjà.
      expect(line(sport, true)).toBe(usual);
      expect(line(sport, false, true)).toMatch(new RegExp(`^${usual} · max `));
      expect(line(sport, false, true)).toContain('max 18,0 km/h');
    }
  });

  it('un test guidé la montre aussi ; une vitesse max nulle, jamais', () => {
    expect(line('running', false, true, { test: { hrMaxBpm: 190, hrHeldBpm: null, lastStepSpeedMs: null } })).toMatch(/FC max 190 · max 18,0 km\/h$/);
    expect(line('running', false, true, { maxSpeedMs: 0 })).toBe(line('running'));
  });

  it('en voile, la vitesse max y est toujours ; la moyenne s’ajoute, triée par elle', () => {
    expect(line('wingfoil', false, true)).toBe(line('wingfoil'));
    expect(line('wingfoil')).toContain('max ');
    expect(line('wingfoil', true)).toContain('moy. ');
  });

  it('en surf et sur un test guidé, la vitesse qui classe s’écrit toujours', () => {
    expect(line('surf', true)).toContain('moy. ');
    expect(line('surf', false, true)).toContain('max ');
    expect(line('surf', false, true, { maxSpeedMs: 0 })).toBe(line('surf'));
    expect(line('running', true, false, { test: { hrMaxBpm: 190, hrHeldBpm: null, lastStepSpeedMs: 4 } })).toContain('moy. ');
  });
});

describe('deuxième rangée de chiffres (lot 383)', () => {
  const tiles = (sport: SportType, summary: object = {}, foil?: boolean) => {
    const shown = session(sport, summary);
    if (foil !== undefined) shown.record.analysis = { foil } as typeof shown.record.analysis;
    return rowTiles(shown, activity(sport)).map((t) => `${t.value} ${t.label}`.replace(/\u00a0/g, ' '));
  };
  const maneuverResults = { tackSuccess: 8, tackFail: 4, jibeSuccess: 11, jibeFail: 3 };

  it('en voile : virements et empannages réussis sur comptés, temps en vol sur foil, temps actif sinon', () => {
    expect(tiles('wingfoil', { maneuverResults }, true)).toEqual(['8/12 virements', '11/14 empannages', '50 min en vol']);
    expect(tiles('windsurf', { maneuverResults }, false)).toEqual(['8/12 virements', '11/14 empannages', '50 min temps actif']);
    expect(tiles('wingfoil', { maneuverResults: { tackSuccess: 0, tackFail: 1, jibeSuccess: 0, jibeFail: 0 } }, true)).toEqual(['0/1 virement', '50 min en vol']);
    expect(tiles('wingfoil', { movingTimeS: 0 }, true)).toEqual([]);
    expect(tiles('wingfoil', { movingTimeS: 40 }, true)).toEqual(['40 s en vol']);
  });

  it('des manœuvres réécrites sous leur sceau par une version ancienne ne se montrent pas', () => {
    const sailingSeal = sailingSealOf({ maneuverResults });
    expect(tiles('wingfoil', { maneuverResults, sailingSeal }, true)).toHaveLength(3);
    expect(tiles('wingfoil', { maneuverResults: { ...maneuverResults, tackSuccess: 9 }, sailingSeal }, true)).toEqual(['50 min en vol']);
  });

  it('en bateau : le temps en mouvement, sauf s’il répète la durée', () => {
    expect(tiles('bateau', { inMotionS: 3000, movingTimeS: 3600 })).toEqual(['50 min en mouvement']);
    expect(tiles('bateau', { inMotionS: 3600, movingTimeS: 3600 })).toEqual([]);
  });

  it('à pied : meilleur km et FC moyenne ; sans FC, le meilleur km seul', () => {
    expect(tiles('running', { best1kmS: 272, heartRate: { avgBpm: 152, maxBpm: 180 }, cadence: { avgSpm: 170 } })).toEqual(['4 min 32 meilleur km', '152 bpm FC moyenne']);
    expect(tiles('running', { best1kmS: 272 })).toEqual(['4 min 32 meilleur km']);
    expect(tiles('running')).toEqual([]);
  });

  it('à vélo : meilleures 5 min et puissance encore valable, sans FC', () => {
    const summary = { best5minMs: 10, avgPowerW: 180.4, calcVersion: 29, heartRate: { avgBpm: 140, maxBpm: 170 } };
    expect(tiles('cycling', summary)).toEqual(['36,0 km/h meilleures 5 min', '180 W puissance']);
    // Un résumé d'après les sceaux, sans le sien : puissance périmée.
    expect(tiles('cycling', { ...summary, calcVersion: 36 })).toEqual(['36,0 km/h meilleures 5 min']);
  });

  it('en surf : temps à l’eau, et temps en vol sur foil', () => {
    expect(tiles('surf', { waterTimeS: 3480, flightS: 92 })).toEqual(["58 min à l'eau", '1 min 32 en vol']);
    expect(tiles('surf', { waterTimeS: 3480, flightS: null })).toEqual(["58 min à l'eau"]);
  });

  it('rien sans trace, sur un test guidé, ni à classer', () => {
    expect(tiles('muscu', { heartRate: { avgBpm: 120, maxBpm: 150 } })).toEqual([]);
    expect(tiles('running', { best1kmS: 272, test: { hrMaxBpm: 190, hrHeldBpm: null, lastStepSpeedMs: null } })).toEqual([]);
    expect(rowTiles(session('running', { best1kmS: 272 }), null)).toEqual([]);
  });
});
