import { firstIndexAfter } from './search';

/**
 * Mise en ordre des dates d'une trace, telles qu'un fichier les donne : quels
 * points garder pour que le temps ne recule jamais. Pur.
 */

/** Pour chaque rang, le premier rang suivant dont la date n'est pas antérieure à la sienne (`length` s'il n'y en a pas). */
const nextNotBefore = (timesMs: readonly number[]): number[] => {
  const next = new Array<number>(timesMs.length);
  for (let i = timesMs.length - 1; i >= 0; i--) {
    let j = i + 1;
    while (j < timesMs.length && timesMs[j] < timesMs[i]) j = next[j];
    next[i] = j;
  }
  return next;
};

/**
 * Rangs à garder, croissants, pour que les dates ne reculent jamais ; deux
 * dates égales sont gardées. Les dates sont toutes lisibles (finies).
 *
 * Un point daté avant le dernier gardé est d'ordinaire l'intrus : il est
 * écarté. Mais l'intrus peut être le dernier gardé, daté trop tard (horloge
 * recalée, date corrompue) : écarter tout ce qui le suit couperait la trace là,
 * sans un mot. Les derniers points gardés plus tardifs que le point qui recule
 * sont donc retirés à sa place quand :
 * - les garder ferait perdre plus de points qu'ils n'en comptent (tous ceux
 *   qui viennent avant que leur date soit rattrapée) ;
 * - le saut de date qui mène à eux dépasse leur propre durée : ils se tiennent
 *   à l'écart de la trace, ils n'en sont pas la suite. Une horloge reculée en
 *   route garde ainsi ce qui a été enregistré avant. S'ils commencent la
 *   trace, rien ne les y rattache : le saut est sans limite.
 *
 * Les deux conditions se comparent entre elles, sans seuil, à toute cadence.
 * Un intrus suivi d'aussi peu de points que lui (le dernier de la trace)
 * reste : rien ne dit lequel des deux est faux.
 */
export const indicesInTimeOrder = (timesMs: readonly number[]): number[] => {
  const caughtUpAt = nextNotBefore(timesMs);
  const kept: number[] = [];
  /** Dates des points gardés, croissantes. */
  const keptMs: number[] = [];
  for (let i = 0; i < timesMs.length; i++) {
    const last = kept.length - 1;
    if (last >= 0 && timesMs[i] < keptMs[last]) {
      const from = firstIndexAfter(keptMs, timesMs[i]);
      const lostIfKept = caughtUpAt[kept[last]] - i;
      const jumpMs = from > 0 ? keptMs[from] - keptMs[from - 1] : Infinity;
      if (lostIfKept <= kept.length - from || jumpMs <= keptMs[last] - keptMs[from]) continue;
      kept.length = from;
      keptMs.length = from;
    }
    kept.push(i);
    keptMs.push(timesMs[i]);
  }
  return kept;
};
