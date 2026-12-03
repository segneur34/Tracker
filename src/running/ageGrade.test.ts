import { describe, expect, it } from 'vitest';
import { ageGradeClass, ageGradePercent, ageGradeStandardS } from './ageGrade';
import { AGE_GRADE_STANDARDS } from './ageGradeTables';
import { vdotFromRace } from './vdot';
import { VO2MAX_DEFAULT_TABLE, VO2MAX_FRIEND_2022, VO2MAX_HUNT_2013, vo2maxBand, vo2maxPercentile } from './vo2maxNorms';

describe('référence de l’âge (tables WMA et USATF, lot 146)', () => {
  it('reprend les temps standard des tables', () => {
    expect(ageGradeStandardS('h', 40, 5000)).toBe(812);
    expect(ageGradeStandardS('h', 40, 10000)).toBe(1644);
    expect(ageGradeStandardS('f', 40, 5000)).toBe(878);
    expect(ageGradeStandardS('f', 40, 10000)).toBe(1794);
    expect(ageGradeStandardS('h', 25, 10000)).toBe(1584);
    for (const sex of ['h', 'f'] as const) for (const table of Object.values(AGE_GRADE_STANDARDS[sex])) expect(table).toHaveLength(96);
  });

  it('hommes de 40 ans, 10 km en 41 min : 66,8 %, niveau local', () => {
    const percent = ageGradePercent('h', 40, 10000, 2460)!;
    expect(percent).toBeCloseTo(66.8, 1);
    expect(ageGradeClass(percent)).toEqual({ key: 'local', label: 'niveau local' });
  });

  it('femmes de 20 ans, 5 km en 834 s : 100 %', () => {
    expect(ageGradePercent('f', 20, 5000, 834)).toBeCloseTo(100, 6);
  });

  it('borne l’âge à 5 et 100 ans, garde l’âge entier', () => {
    expect(ageGradePercent('h', 120, 10000, 3000)).toBe(ageGradePercent('h', 100, 10000, 3000));
    expect(ageGradePercent('h', 2, 5000, 1500)).toBe(ageGradePercent('h', 5, 5000, 1500));
    expect(ageGradeStandardS('h', 40.9, 5000)).toBe(812);
  });

  it('rien hors des quatre distances, ni pour un temps nul', () => {
    expect(ageGradePercent('h', 40, 6000, 1500)).toBeNull();
    expect(ageGradePercent('h', 40, 5000, 0)).toBeNull();
    expect(ageGradeStandardS('f', 30, 21097.5)).not.toBeNull();
    expect(ageGradeStandardS('f', 30, 42195)).not.toBeNull();
  });

  it('classes : mondial, national, régional, local, loisir', () => {
    expect([95, 90, 85, 75, 70, 65, 59.9].map((p) => ageGradeClass(p).key)).toEqual(['mondial', 'mondial', 'national', 'regional', 'regional', 'local', 'loisir']);
  });
});

describe('VDOT de Daniels et Gilbert (lot 146)', () => {
  it('rejoint les tables de Daniels : 5 km en 19 min 57 s et 10 km en 41 min 21 s font 50', () => {
    expect(Math.abs(vdotFromRace(5000, 19 * 60 + 57)! - 50)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(vdotFromRace(10000, 41 * 60 + 21)! - 50)).toBeLessThanOrEqual(0.5);
  });

  it('plus vite, plus haut ; rien pour une course vide', () => {
    expect(vdotFromRace(5000, 1100)!).toBeGreaterThan(vdotFromRace(5000, 1200)!);
    expect(vdotFromRace(0, 1200)).toBeNull();
    expect(vdotFromRace(5000, 0)).toBeNull();
  });
});

describe('normes de VO2max HUNT 2013, la table par défaut (lot 258c, Q82)', () => {
  it('centiles = moyenne + z × écart-type, arrondis au dixième : la table de la recherche (258-normes-vo2max-recherche.md, §7)', () => {
    expect(VO2MAX_DEFAULT_TABLE).toBe(VO2MAX_HUNT_2013);
    expect(VO2MAX_HUNT_2013.reference).toBe('adultes norvégiens en bonne santé (HUNT)');
    expect(VO2MAX_HUNT_2013.norms.h.map((b) => [b.fromAge, b.toAge, ...b.values])).toEqual([
      [20, 29, 40.6, 48.7, 54.4, 60.1, 68.2],
      [30, 39, 36.8, 44.0, 49.1, 54.2, 61.4],
      [40, 49, 34.5, 42.0, 47.2, 52.4, 59.9],
      [50, 59, 30.4, 37.6, 42.6, 47.6, 54.8],
      [60, 69, 28.2, 34.7, 39.2, 43.7, 50.2],
      [70, 89, 24.6, 30.9, 35.3, 39.7, 46.0],
    ]);
    expect(VO2MAX_HUNT_2013.norms.f.map((b) => [b.fromAge, b.toAge, ...b.values])).toEqual([
      [20, 29, 30.3, 37.8, 43.0, 48.2, 55.7],
      [30, 39, 28.8, 35.4, 40.0, 44.6, 51.2],
      [40, 49, 27.0, 33.7, 38.4, 43.1, 49.8],
      [50, 59, 25.0, 30.6, 34.4, 38.2, 43.8],
      [60, 69, 22.7, 27.7, 31.1, 34.5, 39.5],
      [70, 89, 19.7, 24.8, 28.3, 31.8, 36.9],
    ]);
  });

  it('le 50e percentile exact : la moyenne publiée', () => {
    expect(vo2maxPercentile('h', 45, 47.2)).toMatchObject({ kind: 'within', percentile: 50 });
    expect(vo2maxPercentile('f', 25, 43.0)).toMatchObject({ kind: 'within', percentile: 50 });
  });

  it('interpole entre deux colonnes', () => {
    // Hommes de 40 à 49 ans : 50e à 47,2, 75e à 52,4 ; à mi-chemin, le 62,5e.
    expect(vo2maxPercentile('h', 40, (47.2 + 52.4) / 2).percentile).toBeCloseTo(62.5, 6);
    // Homme de 35 ans à 50 : entre 49,1 (50e) et 54,2 (75e), le 54,4e.
    expect(vo2maxPercentile('h', 35, 50).percentile).toBeCloseTo(50 + (0.9 / 5.1) * 25, 6);
  });

  it('sous le 5e et au-dessus du 95e : les bornes, dites comme telles', () => {
    expect(vo2maxPercentile('h', 40, 30)).toMatchObject({ kind: 'below', percentile: 5 });
    expect(vo2maxPercentile('h', 40, 65)).toMatchObject({ kind: 'above', percentile: 95 });
    expect(vo2maxPercentile('h', 40, 34.5)).toMatchObject({ kind: 'within', percentile: 5 });
    expect(vo2maxPercentile('h', 40, 59.9)).toMatchObject({ kind: 'within', percentile: 95 });
  });

  it('avant 20 ans, la tranche des 20 à 29 ans ; « 70 ans et plus » de 70 à 89 ans, puis la dernière', () => {
    expect(vo2maxBand('f', 16)).toMatchObject({ fromAge: 20, toAge: 29 });
    expect(vo2maxBand('h', 75)).toMatchObject({ fromAge: 70, toAge: 89 });
    expect(vo2maxBand('h', 95)).toMatchObject({ fromAge: 70, toAge: 89 });
    expect(vo2maxBand('h', 49)).toMatchObject({ fromAge: 40, toAge: 49 });
  });
});

describe('normes de VO2max FRIEND 2022, gardées comme table possible (lot 146)', () => {
  it('le 50e percentile exact', () => {
    expect(vo2maxPercentile('h', 45, 34.8, VO2MAX_FRIEND_2022)).toMatchObject({ kind: 'within', percentile: 50 });
    expect(vo2maxPercentile('f', 25, 35.6, VO2MAX_FRIEND_2022)).toMatchObject({ kind: 'within', percentile: 50 });
  });

  it('interpole entre deux colonnes', () => {
    // Hommes de 40 à 49 ans : 50e à 34,8, 75e à 41,8 ; à mi-chemin, le 62,5e.
    expect(vo2maxPercentile('h', 40, (34.8 + 41.8) / 2, VO2MAX_FRIEND_2022).percentile).toBeCloseTo(62.5, 6);
  });

  it('sous le 5e et au-dessus du 95e : les bornes, dites comme telles', () => {
    expect(vo2maxPercentile('h', 40, 15, VO2MAX_FRIEND_2022)).toMatchObject({ kind: 'below', percentile: 5 });
    expect(vo2maxPercentile('h', 40, 60, VO2MAX_FRIEND_2022)).toMatchObject({ kind: 'above', percentile: 95 });
    expect(vo2maxPercentile('h', 40, 19.7, VO2MAX_FRIEND_2022)).toMatchObject({ kind: 'within', percentile: 5 });
    expect(vo2maxPercentile('h', 40, 53.2, VO2MAX_FRIEND_2022)).toMatchObject({ kind: 'within', percentile: 95 });
  });

  it('avant 20 ans, la tranche des 20 à 29 ans ; après 89, la dernière', () => {
    expect(vo2maxBand('f', 16, VO2MAX_FRIEND_2022)).toMatchObject({ fromAge: 20, toAge: 29 });
    expect(vo2maxBand('h', 95, VO2MAX_FRIEND_2022)).toMatchObject({ fromAge: 80, toAge: 89 });
    expect(vo2maxBand('h', 49, VO2MAX_FRIEND_2022)).toMatchObject({ fromAge: 40, toAge: 49 });
  });
});
