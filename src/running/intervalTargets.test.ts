import { describe, expect, it } from 'vitest';
import { SPORT_PROFILES } from '../core/sportProfiles';
import { formatLandSpeed, kmhToMs, type DistanceUnit, type SpeedUnit } from '../core/units';
import { readIntervalTargets, sameIntervalTargets, seriesSpan, seriesTarget, targetFromText, targetTally, withSeriesTarget } from './intervalTargets';

const FIRST = { startMs: 1_000, endMs: 101_000 };
const SECOND = { startMs: 200_000, endMs: 400_000 };

describe('vitesse visée d’une série', () => {
  it('se pose, se change et se retire sans toucher à celle des autres', () => {
    const one = withSeriesTarget(null, SECOND, 4);
    expect(one).toEqual([{ atMs: 300_000, speedMs: 4 }]);
    const both = withSeriesTarget(one, FIRST, 5);
    expect(both).toEqual([{ atMs: 51_000, speedMs: 5 }, { atMs: 300_000, speedMs: 4 }]);
    expect(seriesTarget(both, FIRST)).toBe(5);
    expect(seriesTarget(both, SECOND)).toBe(4);
    const changed = withSeriesTarget(both, FIRST, 5.5);
    expect(changed).toEqual([{ atMs: 51_000, speedMs: 5.5 }, { atMs: 300_000, speedMs: 4 }]);
    expect(withSeriesTarget(changed, FIRST, null)).toEqual([{ atMs: 300_000, speedMs: 4 }]);
    expect(withSeriesTarget(one, SECOND, null)).toBeNull();
  });

  it('suit la série quand ses bornes bougent, et se tait quand la série n’existe plus', () => {
    const targets = withSeriesTarget(null, FIRST, 5);
    expect(seriesTarget(targets, { startMs: 9_000, endMs: 90_000 })).toBe(5);
    expect(seriesTarget(targets, SECOND)).toBeNull();
    expect(seriesTarget(targets, null)).toBeNull();
    expect(seriesTarget(null, FIRST)).toBeNull();
    expect(seriesTarget(undefined, FIRST)).toBeNull();
    // Gardée quand une autre série reçoit la sienne.
    expect(withSeriesTarget(targets, SECOND, 3)).toHaveLength(2);
  });

  it('deux séries fondues : la visée la plus proche du milieu', () => {
    const targets = withSeriesTarget(withSeriesTarget(null, FIRST, 5), SECOND, 4);
    expect(seriesTarget(targets, { startMs: 0, endMs: 500_000 })).toBe(4);
  });

  it('étendue d’une série : de sa première phase à la fin de la dernière', () => {
    expect(seriesSpan([FIRST, SECOND])).toEqual({ startMs: 1_000, endMs: 400_000 });
    expect(seriesSpan([])).toBeNull();
  });

  it('relue de la fiche : le mal formé est écarté', () => {
    expect(readIntervalTargets(undefined)).toBeNull();
    expect(readIntervalTargets({ atMs: 1, speedMs: 2 })).toBeNull();
    expect(readIntervalTargets([])).toBeNull();
    expect(readIntervalTargets([null, 3, { atMs: 1 }, { atMs: 1, speedMs: 0 }, { atMs: '1', speedMs: 2 }, { atMs: 1, speedMs: Infinity }])).toBeNull();
    expect(readIntervalTargets([{ atMs: 1, speedMs: 2 }, { atMs: 3, speedMs: -1 }])).toEqual([{ atMs: 1, speedMs: 2 }]);
  });

  it('égalité par les valeurs ; aucune visée et `null` se valent', () => {
    expect(sameIntervalTargets(null, undefined)).toBe(true);
    expect(sameIntervalTargets([], null)).toBe(true);
    expect(sameIntervalTargets([{ atMs: 1, speedMs: 2 }], [{ atMs: 1, speedMs: 2 }])).toBe(true);
    expect(sameIntervalTargets([{ atMs: 1, speedMs: 2 }], [{ atMs: 1, speedMs: 3 }])).toBe(false);
    expect(sameIntervalTargets([{ atMs: 1, speedMs: 2 }], null)).toBe(false);
  });
});

describe('visée tenue', () => {
  it('compte les répétitions au moins à la visée, à la tolérance près', () => {
    expect(targetTally([5, 4.91, 4.89, 6], 5, 0.02)).toEqual({ held: 3, of: 4 });
    expect(targetTally([5, null, 4], 5, 0)).toEqual({ held: 1, of: 2 });
    expect(targetTally([], 5, 0.02)).toEqual({ held: 0, of: 0 });
  });
});

describe('saisie de la visée', () => {
  const range = SPORT_PROFILES['run-intervals'].intervals!.targetRangeMs;
  const read = (text: string, unit: SpeedUnit, distanceUnit: DistanceUnit = 'km') => targetFromText(text, unit, distanceUnit, range);

  it('en km/h, virgule ou point', () => {
    expect(read('18,5', 'kmh')).toBeCloseTo(kmhToMs(18.5), 9);
    expect(read(' 18.5 ', 'kmh')).toBeCloseTo(kmhToMs(18.5), 9);
    expect(read('18,', 'kmh')).toBeCloseTo(kmhToMs(18), 9);
    for (const text of ['', '0', '-3', '18a', '4:30']) expect(read(text, 'kmh')).toBeNull();
  });

  it('en allure, minutes et secondes, au kilomètre ou au mille', () => {
    expect(read('4:30', 'minkm')).toBeCloseTo(1000 / 270, 9);
    expect(read('4', 'minkm')).toBeCloseTo(1000 / 240, 9);
    expect(formatLandSpeed(read('8:20', 'minkm', 'nm'), 'minkm', 'nm')).toBe('8:20 /NM');
    for (const text of ['', '4:', '4:3', '4:75', '4,30', '0:00']) expect(read(text, 'minkm')).toBeNull();
  });

  it('refuse une valeur invraisemblable, faute de frappe plutôt que visée', () => {
    for (const text of ['430', '820', '99', '0:20']) expect(read(text, 'minkm')).toBeNull();
    expect(read('430', 'minkm', 'nm')).toBeNull();
    for (const text of ['185', '430', '0,5']) expect(read(text, 'kmh')).toBeNull();
    expect(read('185', 'kn')).toBeNull();
    // Du marcheur au sprinteur à vélo, tout passe.
    for (const text of ['3', '12', '75']) expect(read(text, 'kmh')).not.toBeNull();
    for (const text of ['20:00', '2:50', '1:00']) expect(read(text, 'minkm')).not.toBeNull();
    expect(read('25', 'minkm', 'nm')).not.toBeNull();
  });
});
