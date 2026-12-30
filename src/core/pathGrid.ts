/**
 * Trace d'une sortie ramenée à un pas fixe de distance, pour comparer des sorties entre elles (élément 388) : une case
 * tous les `stepM` mètres de distance retenue. Colonnes de même longueur, de la première case à la dernière.
 */
export interface ComparePath {
  startMs: number;
  endMs: number;
  stepM: number;
  lat: Float64Array;
  lon: Float64Array;
  /** Temps écoulé depuis le départ, arrêts compris, en secondes. */
  tS: Float64Array;
  /** Part de `tS` passée à l'arrêt, cumulée, en secondes. */
  stopS: Float64Array;
  /** Altitude lissée en mètres, `NaN` sans altitude. */
  ele: Float64Array;
  /** Fréquence cardiaque, `NaN` sans mesure. */
  hr: Float64Array;
}

/** Part de case perdue aux arrondis de la distance cumulée, rendue à la dernière case. */
const LAST_CELL_SLACK = 1e-9;

/**
 * Colonnes d'une trace lues tous les `stepM` mètres de sa distance cumulée `alongM`, chaque case interpolée entre les
 * deux points qui l'encadrent. À l'endroit d'un arrêt, la case est à l'heure d'arrivée : l'arrêt tombe entier dans le pas
 * suivant. `NaN` si l'un des deux points n'a pas la valeur ; aucune case sans point.
 */
export const gridColumns = <K extends string>(
  alongM: ArrayLike<number>, columns: Record<K, ArrayLike<number>>, stepM: number
): Record<K, Float64Array> => {
  const last = alongM.length - 1;
  const cells = last < 0 ? 0 : Math.floor(alongM[last] / stepM + LAST_CELL_SLACK) + 1;
  // Place de chaque case dans la trace : rang du point d'avant, et part du pas qui suit.
  const before = new Int32Array(cells);
  const share = new Float64Array(cells);
  let k = 0;
  for (let i = 0; i < cells; i++) {
    const d = i * stepM;
    while (k < last - 1 && alongM[k + 1] < d) k++;
    const span = last > 0 ? alongM[k + 1] - alongM[k] : 0;
    before[i] = k;
    share[i] = span > 0 ? Math.min(1, (d - alongM[k]) / span) : 0;
  }
  // Une case tombée juste sur un point en a la valeur, même si l'autre n'en a pas.
  const read = (values: ArrayLike<number>): Float64Array =>
    Float64Array.from(before, (p, i) => (share[i] === 0 ? values[p] : share[i] === 1 ? values[p + 1] : values[p] + share[i] * (values[p + 1] - values[p])));
  return Object.fromEntries(Object.entries<ArrayLike<number>>(columns).map(([name, values]) => [name, read(values)])) as Record<K, Float64Array>;
};
