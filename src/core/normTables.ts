/**
 * Lecture d'une table de normes de population (FC de repos : `library/restingHrNorms.ts` ; VO2max :
 * `running/vo2maxNorms.ts`) : la tranche d'un âge et le rang d'une valeur entre les colonnes de percentiles. Les deux
 * fichiers gardent leurs données, leurs tables et leurs phrases ; la façon de les lire est ici, écrite une fois.
 */

/** Sexe des tables : `h` hommes, `f` femmes. */
export type NormSex = 'h' | 'f';

/** Une tranche d'âge, bornes comprises (`toAge` infini pour la dernière). */
export interface AgeBand {
  fromAge: number;
  toAge: number;
}

/** Tranche d'un âge : sous la première, la première ; au-delà de la dernière, la dernière. */
export const bandForAge = <B extends AgeBand>(bands: readonly B[], age: number): B =>
  bands.find((b) => age >= b.fromAge && age <= b.toAge) ?? (age < bands[0].fromAge ? bands[0] : bands[bands.length - 1]);

/** Où se situe une valeur : sous la plus petite publiée, au-dessus de la plus grande, ou entre deux colonnes. */
export interface Rank {
  kind: 'below' | 'above' | 'within';
  percentile: number;
}

/** Le rang d'une valeur, avec la tranche d'âge de la table où il a été lu. */
export type Standing<B> = Rank & { band: B };

/**
 * Rang de `x` parmi des colonnes de percentiles croissantes : sous la plus petite valeur publiée, « parmi les plus
 * bas » (`below`) au premier percentile publié ; au-dessus de la plus grande, « parmi les plus hauts » (`above`) au
 * dernier ; entre deux colonnes, le percentile interpolé linéairement. Une case vide (`null`) est sautée : on interpole
 * entre ses voisines publiées. Deux colonnes de même valeur : le milieu de leurs percentiles (aucune table publiée ne
 * le fait, garde-fou). Rien n'est extrapolé hors des tables.
 */
export const rankAmong = (percentiles: readonly number[], values: readonly (number | null | undefined)[], x: number): Rank => {
  const columns = percentiles.flatMap((percentile, k) => {
    const value = values[k];
    return value === null || value === undefined ? [] : [{ percentile, value }];
  });
  const first = columns[0];
  const last = columns[columns.length - 1];
  if (x < first.value) return { kind: 'below', percentile: first.percentile };
  if (x > last.value) return { kind: 'above', percentile: last.percentile };
  for (let k = 1; k < columns.length; k++) {
    const lo = columns[k - 1];
    const hi = columns[k];
    if (x > hi.value) continue;
    const t = hi.value > lo.value ? (x - lo.value) / (hi.value - lo.value) : 1 / 2;
    return { kind: 'within', percentile: lo.percentile + t * (hi.percentile - lo.percentile) };
  }
  return { kind: 'within', percentile: first.percentile };
};
