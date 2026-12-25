import { describe, expect, it } from 'vitest';
import type { PumpCurve } from '../core/pumpingCurves';
import { OVERLAY_MAX, pumpChartRange, pumpChartRows, pumpMetricNumber, pumpMetricText, toggleSlot, type OverlaySlots } from './pumpingRankingView';

describe('textes d\'un classement', () => {
  it('dit chaque valeur dans l\'unité de l\'activité, la vitesse gagnée avec son signe', () => {
    expect(pumpMetricText(80.4, 'distance', 'kn')).toBe('80 m');
    expect(pumpMetricText(75, 'duration', 'kn')).toBe('1 min 15');
    expect(pumpMetricText(5, 'speed', 'kmh')).toBe('18,0 km/h');
    expect(pumpMetricText(101.4, 'cadence', 'kn')).toBe('101 /min');
    expect(pumpMetricNumber(1, 'speedGain', 'kmh')).toBe('+3,6');
    expect(pumpMetricNumber(-1, 'speedGain', 'kmh')).toBe('−3,6');
    expect(pumpMetricNumber(-0.001, 'speedGain', 'kmh')).toBe('0,0');
  });
});

describe('pumpings superposés', () => {
  it('un pumping retiré libère sa place, les autres gardent la leur ; le suivant la prend', () => {
    const slots = [11, 14, 2].reduce<OverlaySlots>((s, n) => toggleSlot(s, n), []);
    expect(slots).toEqual([11, 14, 2]);
    expect(toggleSlot(slots, 14)).toEqual([11, null, 2]);
    expect(toggleSlot(toggleSlot(slots, 14), 8)).toEqual([11, 8, 2]);
  });

  it('au-delà de la dernière couleur, rien ne s\'ajoute', () => {
    const full = Array.from({ length: OVERLAY_MAX }, (_, k) => k + 1);
    expect(toggleSlot(full, 99)).toEqual(full);
  });
});

describe('lignes des graphes', () => {
  const curve = (speedMs: (number | null)[]): PumpCurve => ({ speedMs, perMin: speedMs.map(() => null), bpm: speedMs.map(() => 120) });
  const rows = pumpChartRows([{ key: '1', curve: curve([5, null, 5]) }, { key: '2', curve: curve([4]) }], 3, 1, 0.5, 'kmh');

  it('pose les courbes sur le même temps, vide après la fin de la plus courte', () => {
    expect(rows.map((r) => r.t)).toEqual([-1, -0.5, 0]);
    expect(rows.map((r) => r.v1)).toEqual([18, null, 18]);
    expect(rows.map((r) => r.h2)).toEqual([120, null, null]);
  });

  it('l\'échelle garde une hauteur minimale, et manque sans valeur', () => {
    expect(pumpChartRange(rows, ['h1'], 20)).toEqual({ min: 110, max: 130 });
    expect(pumpChartRange(rows, ['c1', 'c2'], 20)).toBeNull();
  });
});
