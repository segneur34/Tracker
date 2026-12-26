import { describe, expect, it } from 'vitest';
import { DANIELS_GILBERT, MINETTI_MAX_GRADE, acsmRunCostMlKgMin, danielsCostMlKgMin, danielsSpeedMs, flatEquivalentFactor, minettiCost, vo2FromEffort } from './aerobicCost';
import { DEFAULT_ENERGY_PARAMS, minettiCost as energyMinetti } from '../running/energy';
import { DANIELS_GILBERT as VDOT_DANIELS, vdotFromRace } from '../running/vdot';

describe('coût aérobie partagé (lot 263)', () => {
  it('Minetti : valeurs inchangées, la même fonction que la dépense', () => {
    expect(minettiCost(0)).toBeCloseTo(3.6, 6);
    expect(minettiCost(0.1) / minettiCost(0)).toBeCloseTo(1.658, 2);
    expect(minettiCost(-0.2)).toBeCloseTo(1.8, 1);
    expect(minettiCost(0.8)).toBe(minettiCost(MINETTI_MAX_GRADE));
    expect(energyMinetti).toBe(minettiCost);
    expect(DEFAULT_ENERGY_PARAMS.maxGrade).toBe(MINETTI_MAX_GRADE);
  });

  it('facteur équivalent plat : ×1,66 à +10 %, 1 sur le plat et sans altitude', () => {
    expect(flatEquivalentFactor(0)).toBe(1);
    expect(flatEquivalentFactor(Number.NaN)).toBe(1);
    expect(flatEquivalentFactor(0.1)).toBeCloseTo(1.658, 2);
    expect(flatEquivalentFactor(-0.2)).toBeCloseTo(0.5, 1);
  });

  it('Daniels : coût de la vitesse en ml/kg/min, le même que celui du VDOT', () => {
    // 10 km/h : 166,7 m/min, −4,6 + 0,182258·v + 0,000104·v².
    const v = 10_000 / 60;
    expect(danielsCostMlKgMin(10 / 3.6)).toBeCloseTo(-4.6 + 0.182258 * v + 0.000104 * v * v, 9);
    expect(VDOT_DANIELS).toBe(DANIELS_GILBERT);
    // VDOT 50 pour 19 min 57 s au 5 km (tables de Daniels).
    expect(vdotFromRace(5000, 1197)).toBeCloseTo(50, 0);
  });

  it('ACSM : 0,2 × v + 3,5, v en m/min', () => {
    expect(acsmRunCostMlKgMin(10 / 3.6)).toBeCloseTo(0.2 * (10_000 / 60) + 3.5, 9);
    expect(acsmRunCostMlKgMin(0)).toBe(3.5);
  });

  it('inverse du coût de Daniels : aller-retour exact, vitesse nulle sous le coût de l’arrêt', () => {
    for (const speedMs of [0.5, 1.5, 2, 2.65, 3.5, 5, 6.5]) {
      expect(danielsSpeedMs(danielsCostMlKgMin(speedMs))).toBeCloseTo(speedMs, 9);
    }
    expect(danielsSpeedMs(DANIELS_GILBERT.cost.c0)).toBe(0);
    expect(danielsSpeedMs(-10)).toBe(0);
  });

  it('6 min à 13,2 km/h : le test (46,2) et la voie des meilleurs efforts (44,4) à 2 points près, avec le coût de l’ACSM', () => {
    const distanceM = 13_200 / 10;
    const test = vo2FromEffort(distanceM, 360, { kind: 'leger', perKmh: 3.5 })!;
    expect(test).toBeCloseTo(46.2, 6);
    expect(vdotFromRace(distanceM, 360, acsmRunCostMlKgMin)).toBeCloseTo(44.4, 1);
    expect(test - vdotFromRace(distanceM, 360, acsmRunCostMlKgMin)!).toBeLessThan(2);
    // Le VDOT des tables, sans coût donné, ne bouge pas.
    expect(vdotFromRace(distanceM, 360)!).toBeLessThan(39);
  });
});

describe('vo2FromEffort (263b)', () => {
  it('Léger : 3,5 × VMA ; Cooper : (d − 504,9) ÷ 44,73 ; rien sans distance', () => {
    expect(vo2FromEffort(1500, 360, { kind: 'leger', perKmh: 3.5 })).toBeCloseTo(52.5, 9);
    expect(vo2FromEffort(2400, 720, { kind: 'cooper', offsetM: 504.9, perM: 44.73 })).toBeCloseTo(42.37, 2);
    expect(vo2FromEffort(0, 360, { kind: 'leger', perKmh: 3.5 })).toBeNull();
    expect(vo2FromEffort(400, 720, { kind: 'cooper', offsetM: 504.9, perM: 44.73 })).toBeNull();
  });
});
