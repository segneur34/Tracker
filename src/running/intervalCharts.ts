/**
 * Lignes de la vue « Courbes » d'une série de l'onglet « fractionné » : la
 * vitesse de chaque répétition depuis son départ, superposées, et leur échelle.
 * Calculées une fois par série et par unité, pas à chaque rendu ; en unités
 * affichées (sortie, `core/units`), la vitesse en m/s gardée à côté
 * (`<clé>Ms`) pour les lectures.
 */
import { INTERVAL_PACE_MIN_SPEED_MS, isInverseUnit, toDisplaySpeed, type DistanceUnit, type SpeedUnit } from '../core/units';
import type { IntervalRep, IntervalSummary } from './intervalStats';

/** Lissage dont sort l'échelle des courbes, en secondes : une pointe isolée ne l'étire pas. */
export const LAUNCHED_SMOOTHING_S = 5;

/** Ce que lisent les courbes d'une série. */
export interface IntervalChartSeries {
  reps: IntervalRep[];
  summary: IntervalSummary;
}

/** Ligne des courbes : `t` en secondes depuis le départ, puis `mean`, `r<n>` et leur vitesse en m/s (`<clé>Ms`). */
export type IntervalProfileRow = Record<string, number | null>;

/** Courbes d'une série. */
export interface IntervalSeriesCharts {
  /** Pas du plus long profil : la largeur des courbes. */
  length: number;
  rows: IntervalProfileRow[];
  /** Échelle en unités affichées (`undefined` : celle de Recharts). */
  domain: [number, number] | undefined;
}

/**
 * Profil d'une répétition une fois lancée (comme le maintien), lissé sur
 * `LAUNCHED_SMOOTHING_S`. Avant la mise en vitesse, `null` : l'échelle commune
 * ne s'étire pas jusqu'au départ arrêté.
 */
export const launchedProfile = (rep: IntervalRep, stepS: number): (number | null)[] => {
  const from = rep.launchS ?? 0;
  const half = Math.max(0, Math.round(LAUNCHED_SMOOTHING_S / stepS / 2));
  const launched = (k: number) => (k + 0.5) * stepS >= from;
  return rep.profile.map((v, k) => {
    if (v === null || !launched(k)) return null;
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, k - half); j <= Math.min(rep.profile.length - 1, k + half); j++) {
      const w = rep.profile[j];
      if (w !== null && launched(j)) {
        sum += w;
        n += 1;
      }
    }
    return sum / n;
  });
};

/**
 * Courbes de chaque série, dans l'ordre de `series` : `stepS` est le pas du
 * profil de vitesse, en secondes. Une allure sous `INTERVAL_PACE_MIN_SPEED_MS`
 * laisse un trou plutôt qu'une valeur absurde.
 */
export const intervalChartData = (
  series: ReadonlyArray<IntervalChartSeries>,
  stepS: number,
  speedUnit: SpeedUnit,
  distanceUnit: DistanceUnit
): IntervalSeriesCharts[] => {
  const inverse = isInverseUnit(speedUnit);
  const display = (ms: number | null): number | null =>
    ms === null || !isFinite(ms) || (inverse && ms < INTERVAL_PACE_MIN_SPEED_MS) ? null : parseFloat(toDisplaySpeed(ms, speedUnit, distanceUnit).toFixed(2));

  return series.map(({ reps, summary }): IntervalSeriesCharts => {
    // Échelle de la partie lancée de chaque répétition : le départ arrêté sort par le bas.
    let lo = Infinity;
    let hi = -Infinity;
    let launchedCount = 0;
    let length = 0;
    for (const r of reps) {
      for (const v of launchedProfile(r, stepS)) {
        if (v === null) continue;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
        launchedCount += 1;
      }
      length = Math.max(length, r.profile.length);
    }
    let domain: [number, number] | undefined;
    if (launchedCount > 1) {
      const pad = Math.max((hi - lo) * 0.25, hi * 0.02);
      const ends = [display(Math.max(lo - pad, INTERVAL_PACE_MIN_SPEED_MS)), display(hi + pad)].filter((v): v is number => v !== null);
      if (ends.length === 2) domain = [Math.min(ends[0], ends[1]), Math.max(ends[0], ends[1])];
    }

    const rows = Array.from({ length }, (_, k) => {
      const row: IntervalProfileRow = { t: parseFloat(((k + 0.5) * stepS).toFixed(2)) };
      row.mean = display(summary.meanProfile[k] ?? null);
      row.meanMs = summary.meanProfile[k] ?? null;
      reps.forEach((r) => {
        row[`r${r.rep}`] = display(r.profile[k] ?? null);
        row[`r${r.rep}Ms`] = r.profile[k] ?? null;
      });
      return row;
    });

    return { length, rows, domain };
  });
};
