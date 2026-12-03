import type { AgeGradeSex } from './ageGradeTables';

/**
 * Normes de VO2max de la population générale (lot 146) : Edvardsen 2013 par défaut depuis le lot 258e
 * (`VO2MAX_EDVARDSEN_2013`, plus bas), HUNT 2013 (`VO2MAX_HUNT_2013`) et FRIEND 2022 (`VO2MAX_FRIEND_2022`) gardées.
 *
 * FRIEND : registre FRIEND, standards de 2022 sur tapis (Kaminsky et al., Mayo Clinic Proceedings 2022,
 * 97(2):285-293, doi 10.1016/j.mayocp.2021.08.020) : adultes américains en bonne santé apparente, de 20 à 89 ans,
 * tests d'effort en laboratoire (RER ≥ 1,10) ; valeurs reprises de fitnessnorms.com, qui les reproduit.
 * Percentiles en ml/kg/min, par décennie et par sexe (`h` hommes, `f` femmes).
 */

/** Percentiles des colonnes des tables. */
export const VO2MAX_PERCENTILES = [5, 25, 50, 75, 95] as const;

/** Une décennie des tables : ses âges (bornes comprises) et la VO2max à chaque percentile de `VO2MAX_PERCENTILES`. */
export interface Vo2maxBand {
  fromAge: number;
  toAge: number;
  values: readonly number[];
}

export const VO2MAX_NORMS: Record<AgeGradeSex, readonly Vo2maxBand[]> = {
  h: [
    { fromAge: 20, toAge: 29, values: [24.8, 37.3, 45.4, 52.6, 62.1] },
    { fromAge: 30, toAge: 39, values: [20.6, 31.3, 38.6, 46.5, 57.9] },
    { fromAge: 40, toAge: 49, values: [19.7, 28.4, 34.8, 41.8, 53.2] },
    { fromAge: 50, toAge: 59, values: [16.5, 23.9, 29.4, 35.5, 46.8] },
    { fromAge: 60, toAge: 69, values: [13.8, 19.7, 24.4, 29.9, 40.2] },
    { fromAge: 70, toAge: 79, values: [11.6, 16.8, 20.6, 25.0, 35.2] },
    { fromAge: 80, toAge: 89, values: [12.2, 15.9, 17.7, 20.9, 25.6] },
  ],
  f: [
    { fromAge: 20, toAge: 29, values: [19.3, 28.6, 35.6, 42.2, 50.1] },
    { fromAge: 30, toAge: 39, values: [16.6, 23.1, 28.3, 34.5, 45.5] },
    { fromAge: 40, toAge: 49, values: [15.3, 21.3, 25.9, 30.9, 40.7] },
    { fromAge: 50, toAge: 59, values: [14.5, 19.5, 23.1, 27.3, 35.3] },
    { fromAge: 60, toAge: 69, values: [12.0, 16.4, 19.4, 23.1, 29.7] },
    { fromAge: 70, toAge: 79, values: [11.3, 14.8, 17.1, 20.0, 24.2] },
    { fromAge: 80, toAge: 89, values: [10.7, 12.8, 15.1, 17.2, 20.7] },
  ],
};

/**
 * Une table de VO2max : son nom, la population qu'elle décrit (dite à l'écran), ses colonnes de percentiles et ses
 * tranches d'âge par sexe. Passée en paramètre (`vo2maxPercentile`, `formeForAge`) pour pouvoir en changer
 * (question Q82, tranchée le 03/12 : HUNT, puis Edvardsen par défaut au lot 258e ; HUNT et FRIEND gardées).
 */
export interface Vo2maxTable {
  name: string;
  /** « adultes norvégiens tirés au sort (Oslo, Edvardsen 2013) » : la référence en clair. */
  reference: string;
  /** Les gens de la population, par sexe, pour les phrases de rang : « Norvégiens » / « Norvégiennes » (« mieux que 65 % des Norvégiens de 30 à 39 ans »). */
  people: Record<AgeGradeSex, string>;
  percentiles: readonly number[];
  norms: Record<AgeGradeSex, readonly Vo2maxBand[]>;
}

/** La table FRIEND 2022 (américaine), celle de l'application jusqu'au lot 258c, gardée comme table possible. */
export const VO2MAX_FRIEND_2022: Vo2maxTable = Object.freeze({
  name: 'FRIEND 2022',
  reference: 'adultes américains en bonne santé apparente (FRIEND)',
  people: { h: 'Américains', f: 'Américaines' },
  percentiles: VO2MAX_PERCENTILES,
  norms: VO2MAX_NORMS,
});

/**
 * Valeurs de la loi normale centrée réduite aux percentiles de `VO2MAX_PERCENTILES` (5, 25, 50, 75, 95), arrondies
 * au millième comme dans les tables usuelles.
 */
const NORMAL_Z = [-1.645, -0.674, 0, 0.674, 1.645] as const;

/** Une tranche publiée en moyenne et écart-type. */
interface MeanSdBand {
  fromAge: number;
  toAge: number;
  mean: number;
  sd: number;
}

/** Centiles d'une tranche, moyenne + z × écart-type, arrondis au dixième (comme la table publiée en `docs/backlog/258-normes-vo2max-recherche.md`, §7). */
const normalBand = ({ fromAge, toAge, mean, sd }: MeanSdBand): Vo2maxBand => ({
  fromAge,
  toAge,
  values: NORMAL_Z.map((z) => Math.round((mean + z * sd) * 10) / 10),
});

/**
 * HUNT3 (Norvège, Nord-Trøndelag, tests de 2006 à 2008) : Loe H, Rognmo Ø, Saltin B, Wisløff U, « Aerobic capacity
 * reference data in 3816 healthy men and women 20-90 years », PLoS One 2013;8(5):e64319, Tableau 2 : VO2max mesurée
 * sur tapis (analyseur de gaz, critère d'épuisement ou plateau), volontaires sans cancer, maladie cardiovasculaire ou
 * pulmonaire obstructive ni traitement de la tension ; moyenne ± écart-type en ml/kg/min par sexe et par décennie.
 * L'article ne donne aucun centile : ils sont tirés de la moyenne et de l'écart-type en supposant la loi normale
 * (`normalBand`), une approximation, moins sûre aux extrêmes (5 et 95). Dernière tranche publiée « 70 ans et plus »,
 * prise de 70 à 89 ans ; rien sous 20 ans (la première tranche sert, `vo2maxBand`).
 */
const HUNT_2013_MEAN_SD: Record<AgeGradeSex, readonly MeanSdBand[]> = {
  h: [
    { fromAge: 20, toAge: 29, mean: 54.4, sd: 8.4 },
    { fromAge: 30, toAge: 39, mean: 49.1, sd: 7.5 },
    { fromAge: 40, toAge: 49, mean: 47.2, sd: 7.7 },
    { fromAge: 50, toAge: 59, mean: 42.6, sd: 7.4 },
    { fromAge: 60, toAge: 69, mean: 39.2, sd: 6.7 },
    { fromAge: 70, toAge: 89, mean: 35.3, sd: 6.5 },
  ],
  f: [
    { fromAge: 20, toAge: 29, mean: 43.0, sd: 7.7 },
    { fromAge: 30, toAge: 39, mean: 40.0, sd: 6.8 },
    { fromAge: 40, toAge: 49, mean: 38.4, sd: 6.9 },
    { fromAge: 50, toAge: 59, mean: 34.4, sd: 5.7 },
    { fromAge: 60, toAge: 69, mean: 31.1, sd: 5.1 },
    { fromAge: 70, toAge: 89, mean: 28.3, sd: 5.2 },
  ],
};

/** La table HUNT 2013 (européenne), celle de l'application du lot 258c au lot 258e ; gardée comme table possible. */
export const VO2MAX_HUNT_2013: Vo2maxTable = Object.freeze({
  name: 'HUNT 2013',
  reference: 'adultes norvégiens en bonne santé (HUNT)',
  people: { h: 'Norvégiens', f: 'Norvégiennes' },
  percentiles: VO2MAX_PERCENTILES,
  norms: { h: HUNT_2013_MEAN_SD.h.map(normalBand), f: HUNT_2013_MEAN_SD.f.map(normalBand) },
});

/**
 * Oslo (Norvège), adultes tirés au sort : Edvardsen E, Hansen BH, Holme IM, Dyrstad SM, Anderssen SA, « Reference
 * values for cardiorespiratory response and fitness on the treadmill in a 20- to 85-year-old population », Chest
 * 2013;144(1):241-248, doi 10.1378/chest.12-1458. 904 adultes tirés au sort, tapis, gaz mesurés, 759 VO2max valides
 * (RER ≥ 1,10 ou Borg ≥ 17). Chiffres lus dans la fiche de l'hôpital Diakonhjemmet (Oslo, reprise autorisée),
 * recoupés avec le résumé de l'article ; moyenne ± écart-type en ml/kg/min par sexe et par décennie, n par tranche
 * en commentaire. Centiles tirés de la loi normale (`normalBand`) comme pour HUNT. Dernière tranche publiée
 * « 70 à 85 ans », prise comme « 70 ans et plus » (jusqu'à 89, comme HUNT).
 */
const EDVARDSEN_2013_MEAN_SD: Record<AgeGradeSex, readonly MeanSdBand[]> = {
  h: [
    { fromAge: 20, toAge: 29, mean: 48.6, sd: 9.6 }, // n 38
    { fromAge: 30, toAge: 39, mean: 46.2, sd: 8.5 }, // n 73
    { fromAge: 40, toAge: 49, mean: 42.7, sd: 9.3 }, // n 91
    { fromAge: 50, toAge: 59, mean: 36.8, sd: 6.6 }, // n 88
    { fromAge: 60, toAge: 69, mean: 32.4, sd: 6.4 }, // n 81
    { fromAge: 70, toAge: 89, mean: 30.1, sd: 4.8 }, // n 23
  ],
  f: [
    { fromAge: 20, toAge: 29, mean: 40.3, sd: 7.1 }, // n 37
    { fromAge: 30, toAge: 39, mean: 37.6, sd: 7.5 }, // n 63
    { fromAge: 40, toAge: 49, mean: 33.0, sd: 6.4 }, // n 86
    { fromAge: 50, toAge: 59, mean: 30.4, sd: 5.1 }, // n 79
    { fromAge: 60, toAge: 69, mean: 28.7, sd: 6.6 }, // n 59
    { fromAge: 70, toAge: 89, mean: 23.5, sd: 4.1 }, // n 41
  ],
};

/** La table Edvardsen 2013 (Oslo, tirée au sort), celle de l'application depuis le lot 258e (HUNT, trop dure : volontaires actifs). */
export const VO2MAX_EDVARDSEN_2013: Vo2maxTable = Object.freeze({
  name: 'Edvardsen 2013',
  reference: 'adultes norvégiens tirés au sort (Oslo, Edvardsen 2013)',
  people: { h: 'Norvégiens', f: 'Norvégiennes' },
  percentiles: VO2MAX_PERCENTILES,
  norms: { h: EDVARDSEN_2013_MEAN_SD.h.map(normalBand), f: EDVARDSEN_2013_MEAN_SD.f.map(normalBand) },
});

/** La table par défaut, partout (Profil et Statistiques). */
export const VO2MAX_DEFAULT_TABLE: Vo2maxTable = VO2MAX_EDVARDSEN_2013;

/** Tranche d'un âge : avant la première, la première ; après la dernière, la dernière. */
export const vo2maxBand = (sex: AgeGradeSex, age: number, table: Vo2maxTable = VO2MAX_DEFAULT_TABLE): Vo2maxBand => {
  const bands = table.norms[sex];
  return bands.find((b) => age >= b.fromAge && age <= b.toAge) ?? (age < bands[0].fromAge ? bands[0] : bands[bands.length - 1]);
};

/**
 * Situation d'une VO2max parmi la population de son âge et de son sexe : sous le premier percentile des tables,
 * « parmi les 5 % les plus bas » (`below`) ; au-dessus du dernier, « parmi les 5 % les plus hauts » (`above`) ;
 * entre deux, le percentile interpolé linéairement entre leurs colonnes.
 */
export type Vo2maxStanding =
  | { kind: 'below'; percentile: number; band: Vo2maxBand }
  | { kind: 'above'; percentile: number; band: Vo2maxBand }
  | { kind: 'within'; percentile: number; band: Vo2maxBand };

export const vo2maxPercentile = (sex: AgeGradeSex, age: number, vo2: number, table: Vo2maxTable = VO2MAX_DEFAULT_TABLE): Vo2maxStanding => {
  const band = vo2maxBand(sex, age, table);
  const v = band.values;
  const columns = table.percentiles;
  const first = columns[0];
  const last = columns[columns.length - 1];
  if (vo2 < v[0]) return { kind: 'below', percentile: first, band };
  if (vo2 > v[v.length - 1]) return { kind: 'above', percentile: last, band };
  for (let k = 1; k < v.length; k++) {
    if (vo2 <= v[k]) {
      const span = v[k] - v[k - 1];
      const t = span > 0 ? (vo2 - v[k - 1]) / span : 1;
      const percentile = columns[k - 1] + t * (columns[k] - columns[k - 1]);
      return { kind: 'within', percentile, band };
    }
  }
  return { kind: 'above', percentile: last, band };
};
