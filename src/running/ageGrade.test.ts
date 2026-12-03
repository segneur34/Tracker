import { describe, expect, it } from 'vitest';
import { ageGradeClass, ageGradePercent, ageGradeStandardS } from './ageGrade';
import { AGE_GRADE_STANDARDS } from './ageGradeTables';
import { vdotFromRace } from './vdot';
import {
  RAPP_2018, RAPP_2018_LEVELS, RAPP_TO_TREADMILL_FACTOR, VO2MAX_DEFAULT_TABLE, VO2MAX_EDVARDSEN_2013, VO2MAX_EUROPE, VO2MAX_FRIEND_2022, VO2MAX_HUNT_2013, VO2MAX_PERCENTILES,
  buildEuropeNorms, europeCdf, europeQuantile, normalCdf, rappCdf, vo2maxBand, vo2maxPercentile, type MeanSdBand,
} from './vo2maxNorms';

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

describe('normes de VO2max Edvardsen 2013, gardées comme table possible (lots 258e et 258f)', () => {
  const EDV = VO2MAX_EDVARDSEN_2013;
  it('Edvardsen reste exportée, distincte de la table par défaut', () => {
    expect(VO2MAX_DEFAULT_TABLE).not.toBe(VO2MAX_EDVARDSEN_2013);
    expect(VO2MAX_EDVARDSEN_2013.name).toBe('Edvardsen 2013');
    expect(VO2MAX_EDVARDSEN_2013.reference).toBe('adultes norvégiens tirés au sort (Oslo, Edvardsen 2013)');
    expect(VO2MAX_EDVARDSEN_2013.people).toEqual({ h: 'Norvégiens', f: 'Norvégiennes' });
  });

  it('centiles = moyenne + z × écart-type, arrondis au dixième (moyennes et écarts de la fiche d\'Oslo)', () => {
    // Homme de 20 à 29 ans : 48,6 - 1,645 × 9,6 = 32,8 au 5e ; 48,6 + 0,674 × 9,6 = 55,1 au 75e.
    expect(VO2MAX_EDVARDSEN_2013.norms.h.map((b) => [b.fromAge, b.toAge, ...b.values])).toEqual([
      [20, 29, 32.8, 42.1, 48.6, 55.1, 64.4],
      [30, 39, 32.2, 40.5, 46.2, 51.9, 60.2],
      [40, 49, 27.4, 36.4, 42.7, 49.0, 58.0],
      [50, 59, 25.9, 32.4, 36.8, 41.2, 47.7],
      [60, 69, 21.9, 28.1, 32.4, 36.7, 42.9],
      [70, 89, 22.2, 26.9, 30.1, 33.3, 38.0],
    ]);
    expect(VO2MAX_EDVARDSEN_2013.norms.f.map((b) => [b.fromAge, b.toAge, ...b.values])).toEqual([
      [20, 29, 28.6, 35.5, 40.3, 45.1, 52.0],
      [30, 39, 25.3, 32.5, 37.6, 42.7, 49.9],
      [40, 49, 22.5, 28.7, 33.0, 37.3, 43.5],
      [50, 59, 22.0, 27.0, 30.4, 33.8, 38.8],
      [60, 69, 17.8, 24.3, 28.7, 33.1, 39.6],
      [70, 89, 16.8, 20.7, 23.5, 26.3, 30.2],
    ]);
  });

  it('le 50e percentile exact : la moyenne publiée', () => {
    expect(vo2maxPercentile('h', 45, 42.7, EDV)).toMatchObject({ kind: 'within', percentile: 50 });
    expect(vo2maxPercentile('f', 25, 40.3, EDV)).toMatchObject({ kind: 'within', percentile: 50 });
  });

  it('interpole entre deux colonnes', () => {
    // Hommes de 40 à 49 ans : 50e à 42,7, 75e à 49,0 ; à mi-chemin, le 62,5e.
    expect(vo2maxPercentile('h', 40, (42.7 + 49.0) / 2, EDV).percentile).toBeCloseTo(62.5, 6);
    // Homme de 35 ans à 44 : entre 40,5 (25e) et 46,2 (50e), le 25 + (3,5 / 5,7) × 25 = 40,4e.
    expect(vo2maxPercentile('h', 35, 44, EDV).percentile).toBeCloseTo(25 + (3.5 / 5.7) * 25, 6);
  });

  it('sous le 5e et au-dessus du 95e : les bornes, dites comme telles', () => {
    expect(vo2maxPercentile('h', 40, 25, EDV)).toMatchObject({ kind: 'below', percentile: 5 });
    expect(vo2maxPercentile('h', 40, 60, EDV)).toMatchObject({ kind: 'above', percentile: 95 });
    expect(vo2maxPercentile('h', 40, 27.4, EDV)).toMatchObject({ kind: 'within', percentile: 5 });
    expect(vo2maxPercentile('h', 40, 58.0, EDV)).toMatchObject({ kind: 'within', percentile: 95 });
  });

  it('avant 20 ans, la tranche des 20 à 29 ans ; « 70 ans et plus » de 70 à 89 ans, puis la dernière', () => {
    expect(vo2maxBand('f', 16, EDV)).toMatchObject({ fromAge: 20, toAge: 29 });
    expect(vo2maxBand('h', 75, EDV)).toMatchObject({ fromAge: 70, toAge: 89 });
    expect(vo2maxBand('h', 95, EDV)).toMatchObject({ fromAge: 70, toAge: 89 });
    expect(vo2maxBand('h', 49, EDV)).toMatchObject({ fromAge: 40, toAge: 49 });
  });
});

describe('table européenne, la table par défaut : Edvardsen 2013 + Rapp 2018 à parts égales (lot 258f)', () => {
  const edvardsen30h: MeanSdBand = { fromAge: 30, toAge: 39, mean: 46.2, sd: 8.5 };
  const rapp = (sex: 'h' | 'f', fromAge: number) => RAPP_2018[sex].find((b) => b.fromAge === fromAge)!;

  it('la table par défaut est l\'européenne, avec son nom, sa référence et ses gens', () => {
    expect(VO2MAX_DEFAULT_TABLE).toBe(VO2MAX_EUROPE);
    expect(VO2MAX_EUROPE.name).toBe('Europe (Edvardsen 2013 + Rapp 2018)');
    expect(VO2MAX_EUROPE.reference).toBe('adultes norvégiens tirés au sort et salariés allemands (Edvardsen 2013, Rapp 2018)');
    expect(VO2MAX_EUROPE.people).toEqual({ h: 'Européens', f: 'Européennes' });
    expect(VO2MAX_EUROPE.percentiles).toEqual([5, 25, 50, 75, 95]);
  });

  it('quantiles de Rapp recopiés sans faute (quelques cases du supplément, Table 2)', () => {
    expect(RAPP_2018_LEVELS).toHaveLength(13);
    for (const sex of ['h', 'f'] as const) for (const b of RAPP_2018[sex]) expect(b.quantiles).toHaveLength(13);
    expect(rapp('h', 30).quantiles).toEqual([26.2, 29.0, 31.8, 33.1, 34.1, 36.2, 38.5, 40.3, 42.6, 43.4, 44.8, 47.9, 51.0]);
    expect(rapp('h', 60).quantiles[12]).toBe(39.8);
    expect(rapp('f', 40).quantiles.slice(0, 3)).toEqual([19.9, 22.1, 24.5]);
    expect(rapp('f', 50).quantiles[6]).toBe(26.3);
    expect(RAPP_2018.h.map((b) => b.n)).toEqual([35, 705, 3878, 1572, 272]);
    expect(RAPP_2018.f.map((b) => b.n)).toEqual([22, 206, 2402, 856, 142]);
    // Croissants dans chaque classe.
    for (const sex of ['h', 'f'] as const) for (const b of RAPP_2018[sex]) for (let k = 1; k < 13; k++) expect(b.quantiles[k]).toBeGreaterThan(b.quantiles[k - 1]);
  });

  it('répartition de Rapp : linéaire par morceaux, prolongée hors de [P5, P95] par la pente extrême, bornée à [0, 1]', () => {
    const q = rapp('h', 30).quantiles;
    const at = (k: number) => q[k] * RAPP_TO_TREADMILL_FACTOR;
    expect(rappCdf(at(6), q)).toBeCloseTo(0.5, 12);
    expect(rappCdf((at(7) + at(8)) / 2, q)).toBeCloseTo(0.65, 12);
    // Sous P5 : pente du segment P5-P10 ; au-dessus de P95 : pente du segment P90-P95.
    const slopeLow = 0.05 / (at(1) - at(0));
    expect(rappCdf(at(0) - 1, q)).toBeCloseTo(0.05 - slopeLow, 12);
    const slopeHigh = 0.05 / (at(12) - at(11));
    expect(rappCdf(at(12) + 1, q)).toBeCloseTo(Math.min(1, 0.95 + slopeHigh), 12);
    expect(rappCdf(-50, q)).toBe(0);
    expect(rappCdf(500, q)).toBe(1);
  });

  it('contrôle à la main : homme de 35 ans à 44 → Edvardsen 39,8 %, Rapp converti 62,7 %, mélange ≈ 51 %', () => {
    // Rapp : 44 / 1,075 = 40,93 sur le vélo, entre 40,3 (0,6) et 42,6 (0,7) : 0,6 + 0,1 × 0,63 / 2,3 = 62,7 %.
    expect(rappCdf(44, rapp('h', 30).quantiles)).toBeCloseTo(0.627, 3);
    expect(normalCdf(44, 46.2, 8.5)).toBeCloseTo(0.398, 3);
    expect(europeCdf(44, edvardsen30h, rapp('h', 30))).toBeCloseTo(0.5125, 3);
    const standing = vo2maxPercentile('h', 35, 44);
    expect(standing.kind).toBe('within');
    expect(standing.percentile).toBeGreaterThan(48);
    expect(standing.percentile).toBeLessThan(54);
  });

  it('la répartition du mélange, prise à la valeur de la table, rend le percentile demandé', () => {
    for (const sex of ['h', 'f'] as const) {
      const edvBands = sex === 'h' ? [
        { fromAge: 30, toAge: 39, mean: 46.2, sd: 8.5 }, { fromAge: 40, toAge: 49, mean: 42.7, sd: 9.3 },
      ] : [
        { fromAge: 30, toAge: 39, mean: 37.6, sd: 7.5 }, { fromAge: 40, toAge: 49, mean: 33.0, sd: 6.4 },
      ];
      for (const edv of edvBands) for (const p of VO2MAX_PERCENTILES) {
        const x = europeQuantile(p, edv, rapp(sex, edv.fromAge));
        expect(europeCdf(x, edv, rapp(sex, edv.fromAge))).toBeCloseTo(p / 100, 6);
      }
    }
  });

  it('table croissante dans chaque bande ; 20-29 ans et 70 ans et plus : Edvardsen seule, au dixième près', () => {
    for (const sex of ['h', 'f'] as const) {
      for (const b of VO2MAX_EUROPE.norms[sex]) for (let k = 1; k < b.values.length; k++) expect(b.values[k]).toBeGreaterThan(b.values[k - 1]);
      const edv = VO2MAX_EDVARDSEN_2013.norms[sex];
      const eur = VO2MAX_EUROPE.norms[sex];
      expect(eur).toHaveLength(edv.length);
      expect(eur.map((b) => [b.fromAge, b.toAge])).toEqual(edv.map((b) => [b.fromAge, b.toAge]));
      expect(eur[0]).toEqual(edv[0]);
      expect(eur[eur.length - 1]).toEqual(edv[edv.length - 1]);
      // Les bandes mêlées diffèrent d'Edvardsen.
      for (let i = 1; i < eur.length - 1; i++) expect(eur[i].values).not.toEqual(edv[i].values);
    }
  });

  it('une classe de Rapp de moins de 100 personnes n\'entre pas ; le seuil est un paramètre', () => {
    const edv30 = VO2MAX_EDVARDSEN_2013.norms.h[1].values;
    const small = buildEuropeNorms(undefined, { h: [{ ...rapp('h', 30), n: 99 }], f: [] }, 0.5, 100);
    expect(small.h[1].values).toEqual(edv30);
    const open = buildEuropeNorms(undefined, { h: [{ ...rapp('h', 30), n: 99 }], f: [] }, 0.5, 50);
    expect(open.h[1].values).not.toEqual(edv30);
    // Poids nul : Edvardsen seule, même avec Rapp.
    expect(buildEuropeNorms(undefined, undefined, 0).h[1].values).toEqual(edv30);
  });

  it('hommes et femmes de 30 à 39 et de 40 à 49 ans : repères du mélange (relevés à la livraison)', () => {
    const rows = (sex: 'h' | 'f') => VO2MAX_EUROPE.norms[sex].filter((b) => b.fromAge === 30 || b.fromAge === 40).map((b) => [b.fromAge, ...b.values]);
    expect(rows('h')).toEqual([[30, 29.6, 37.6, 43.7, 49.6, 57.6], [40, 27.2, 35, 40.7, 46.8, 54.9]]);
    expect(rows('f')).toEqual([[30, 24.7, 30.9, 36, 41.2, 49], [40, 21.8, 28.1, 32.5, 37, 43.4]]);
  });
});

describe('normes de VO2max HUNT 2013, gardées comme table possible (lot 258c)', () => {
  it('centiles = moyenne + z × écart-type, arrondis au dixième : la table de la recherche (258-normes-vo2max-recherche.md, §7)', () => {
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
    expect(vo2maxPercentile('h', 45, 47.2, VO2MAX_HUNT_2013)).toMatchObject({ kind: 'within', percentile: 50 });
    expect(vo2maxPercentile('f', 25, 43.0, VO2MAX_HUNT_2013)).toMatchObject({ kind: 'within', percentile: 50 });
  });

  it('interpole entre deux colonnes', () => {
    // Hommes de 40 à 49 ans : 50e à 47,2, 75e à 52,4 ; à mi-chemin, le 62,5e.
    expect(vo2maxPercentile('h', 40, (47.2 + 52.4) / 2, VO2MAX_HUNT_2013).percentile).toBeCloseTo(62.5, 6);
    // Homme de 35 ans à 50 : entre 49,1 (50e) et 54,2 (75e), le 54,4e.
    expect(vo2maxPercentile('h', 35, 50, VO2MAX_HUNT_2013).percentile).toBeCloseTo(50 + (0.9 / 5.1) * 25, 6);
  });

  it('sous le 5e et au-dessus du 95e : les bornes, dites comme telles', () => {
    expect(vo2maxPercentile('h', 40, 30, VO2MAX_HUNT_2013)).toMatchObject({ kind: 'below', percentile: 5 });
    expect(vo2maxPercentile('h', 40, 65, VO2MAX_HUNT_2013)).toMatchObject({ kind: 'above', percentile: 95 });
    expect(vo2maxPercentile('h', 40, 34.5, VO2MAX_HUNT_2013)).toMatchObject({ kind: 'within', percentile: 5 });
    expect(vo2maxPercentile('h', 40, 59.9, VO2MAX_HUNT_2013)).toMatchObject({ kind: 'within', percentile: 95 });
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
