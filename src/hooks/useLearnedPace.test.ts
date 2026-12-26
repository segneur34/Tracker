import { describe, expect, it } from 'vitest';
import { DEFAULT_ACTIVITIES } from '../core/activities';
import type { SportType } from '../core/types';
import type { LibrarySession } from '../library/record';
import { sessionRecord } from '../test/record.fixture';
import { learnedPacesOf } from './useLearnedPace';

/** Sortie de 3 km en 1 000 s, sans montée, d'un calcul et d'une activité. */
const session = (day: number, sport: SportType | null, activityId: string | null): LibrarySession => {
  const record = sessionRecord({ sport, activityId, gpx: `${day}-${activityId}.gpx` }, {
    startMs: day * 86_400_000, distanceM: 3000, movingDistanceM: 3000, movingTimeS: 1000, elevationGainM: 0,
  });
  return { file: record.gpx, record, readOnly: false, warning: null };
};

describe('learnedPacesOf', () => {
  it('range chaque sortie à pied sous son activité ; ni vélo, ni voile, ni fractionné, ni session à classer', () => {
    const walk = DEFAULT_ACTIVITIES.find((a) => a.name === 'Marche')!;
    const days = [1, 2, 3, 4, 5];
    const paces = learnedPacesOf([
      ...days.map((d) => session(d, 'running', 'running')),
      ...days.slice(0, 2).map((d) => session(d, walk.base, walk.id)),
      ...days.flatMap((d) => [session(d, 'cycling', 'cycling'), session(d, 'wingfoil', 'wingfoil'), session(d, 'run-intervals', null), session(d, null, null)]),
    ], DEFAULT_ACTIVITIES);
    expect([...paces.keys()].sort()).toEqual(['running', walk.id].sort());
    expect(paces.get('running')).toEqual({ speedMs: 3, count: 5 });
    expect(paces.get(walk.id)).toEqual({ speedMs: null, count: 2 });
  });
});
