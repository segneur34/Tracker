import { describe, expect, it } from 'vitest';
import { RESTING_HR_NHANES } from '../library/restingHrNorms';
import { VO2MAX_EDVARDSEN_2013, VO2MAX_EUROPE, VO2MAX_FRIEND_2022, VO2MAX_HUNT_2013 } from '../running/vo2maxNorms';
import { bandForAge, rankAmong } from './normTables';

const BANDS = [
  { fromAge: 10, toAge: 19, tag: 'a' },
  { fromAge: 20, toAge: 39, tag: 'b' },
  { fromAge: 40, toAge: Infinity, tag: 'c' },
];

describe('bandForAge', () => {
  it('prend la tranche qui contient l\'âge, bornes comprises', () => {
    expect(bandForAge(BANDS, 20).tag).toBe('b');
    expect(bandForAge(BANDS, 39).tag).toBe('b');
    expect(bandForAge(BANDS, 40).tag).toBe('c');
  });

  it('sous la première tranche la première, au-delà de la dernière la dernière', () => {
    expect(bandForAge(BANDS, 3).tag).toBe('a');
    expect(bandForAge([{ fromAge: 10, toAge: 19, tag: 'a' }], 90).tag).toBe('a');
  });
});

describe('rankAmong', () => {
  const PERCENTILES = [5, 25, 50, 75, 95];

  it('interpole entre deux colonnes, et dit « sous » ou « au-dessus » hors des valeurs publiées', () => {
    const values = [20, 30, 40, 50, 60];
    expect(rankAmong(PERCENTILES, values, 35)).toEqual({ kind: 'within', percentile: 37.5 });
    expect(rankAmong(PERCENTILES, values, 20)).toEqual({ kind: 'within', percentile: 5 });
    expect(rankAmong(PERCENTILES, values, 60)).toEqual({ kind: 'within', percentile: 95 });
    expect(rankAmong(PERCENTILES, values, 19)).toEqual({ kind: 'below', percentile: 5 });
    expect(rankAmong(PERCENTILES, values, 61)).toEqual({ kind: 'above', percentile: 95 });
  });

  it('saute une case vide : on interpole entre ses voisines publiées', () => {
    expect(rankAmong(PERCENTILES, [null, 30, 40, 50, 60], 20)).toEqual({ kind: 'below', percentile: 25 });
    expect(rankAmong(PERCENTILES, [20, 30, null, 50, 60], 40)).toEqual({ kind: 'within', percentile: 50 });
    expect(rankAmong(PERCENTILES, [20, 30, 40, 50, null], 70)).toEqual({ kind: 'above', percentile: 75 });
  });

  it('deux colonnes de même valeur : le milieu de leurs percentiles', () => {
    expect(rankAmong(PERCENTILES, [20, 30, 30, 50, 60], 30)).toEqual({ kind: 'within', percentile: 25 });
  });
});

describe('tables publiées', () => {
  it('aucune n\'a deux colonnes de même valeur (le garde-fou ne sert à aucune lecture réelle)', () => {
    const tables = [VO2MAX_EUROPE, VO2MAX_EDVARDSEN_2013, VO2MAX_FRIEND_2022, VO2MAX_HUNT_2013, RESTING_HR_NHANES];
    for (const table of tables) {
      for (const sex of ['h', 'f'] as const) {
        for (const band of table.norms[sex]) {
          const values = band.values.filter((v): v is number => v !== null);
          values.slice(1).forEach((v, k) => expect(v, `${table.name} ${sex} ${band.fromAge}`).toBeGreaterThan(values[k]));
        }
      }
    }
  });
});
