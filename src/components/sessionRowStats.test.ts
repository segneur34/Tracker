import { describe, expect, it } from 'vitest';
import type { Activity } from '../core/activities';
import type { SportType } from '../core/types';
import type { LibrarySession } from '../library/record';
import { rowStats } from './sessionRowStats';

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
