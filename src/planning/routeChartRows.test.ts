import { describe, expect, it } from 'vitest';
import { CHART_MAX_POINTS } from '../core/displayConfig';
import { profileDistances, routeChartRows } from './routeChartRows';

/** Profil au pas de `stepM` mètres : altitude en bosse, pente constante par moitié ; ligne droite (sans altitude) au-delà de `straightFromM`. */
const profileOf = (lengthM: number, stepM: number, straightFromM = Infinity) =>
  Array.from({ length: lengthM / stepM + 1 }, (_, i) => {
    const m = i * stepM;
    const eleM = m >= straightFromM ? null : 100 + 50 * Math.sin((Math.PI * m) / lengthM);
    return { distM: m, eleM, grade: eleM === null ? null : 0.01 };
  });

const base = { speedUnit: 'kmh' as const, distanceUnit: 'km' as const, inverse: false };

describe('lignes des graphes de la planification', () => {
  it("garde l'index du profil, la distance affichée et l'altitude arrondie", () => {
    const profile = profileOf(200, 10);
    const rows = routeChartRows({ ...base, profile, dist: profileDistances(profile, 'km'), view: null, speedMs: null });
    expect(rows).toHaveLength(21);
    expect(rows[5]).toEqual({ index: 5, dist: 0.05, altitude: Math.round(profile[5].eleM!), grade: 0.01, speed: null });
  });

  it('distance en km ou en milles nautiques', () => {
    const profile = profileOf(1852, 1852 / 10);
    expect(profileDistances(profile, 'nm')[10]).toBeCloseTo(1, 9);
    expect(profileDistances(profile, 'km')[10]).toBeCloseTo(1.852, 9);
  });

  it('au plus CHART_MAX_POINTS lignes, plus les extrêmes, sommet compris', () => {
    const profile = profileOf(20_000, 5);
    const rows = routeChartRows({ ...base, profile, dist: profileDistances(profile, 'km'), view: null, speedMs: null });
    expect(rows.length).toBeLessThanOrEqual(CHART_MAX_POINTS + 4);
    const top = Math.max(...profile.map((r) => r.eleM!));
    expect(Math.max(...rows.map((r) => r.altitude!))).toBe(Math.round(top));
  });

  it('la plage zoomée seulement', () => {
    const profile = profileOf(10_000, 10);
    const rows = routeChartRows({ ...base, profile, dist: profileDistances(profile, 'km'), view: { min: 2, max: 3 }, speedMs: null });
    expect(rows[0].dist).toBeLessThanOrEqual(2);
    expect(rows[rows.length - 1].dist).toBeGreaterThanOrEqual(3);
    expect(rows.every((r) => r.dist >= 1.99 && r.dist <= 3.01)).toBe(true);
  });

  it("pas d'altitude en ligne droite", () => {
    const profile = profileOf(1000, 10, 500);
    const rows = routeChartRows({ ...base, profile, dist: profileDistances(profile, 'km'), view: null, speedMs: null });
    expect(rows.find((r) => r.index === 60)!.altitude).toBeNull();
    expect(rows.find((r) => r.index === 60)!.grade).toBeNull();
    expect(rows.find((r) => r.index === 10)!.altitude).not.toBeNull();
  });

  it("vitesse prévue dans l'unité choisie, trou en allure pour une vitesse quasi nulle", () => {
    const profile = profileOf(100, 10);
    const speedMs = profile.map((_, i) => (i === 3 ? 0.1 : 2.5));
    const kmh = routeChartRows({ ...base, profile, dist: profileDistances(profile, 'km'), view: null, speedMs });
    expect(kmh[1].speed).toBe(9);
    const pace = routeChartRows({ ...base, speedUnit: 'minkm', inverse: true, profile, dist: profileDistances(profile, 'km'), view: null, speedMs });
    expect(pace[3].speed).toBeNull();
    expect(pace[1].speed).toBeCloseTo(6.67, 2);
  });
});
