import type { AgeGradeSex } from './ageGradeTables';

/**
 * Normes de VO2max de la population générale (lot 146) : table européenne par défaut depuis le lot 258f
 * (`VO2MAX_EUROPE`, mélange d'Edvardsen 2013 et de Rapp 2018, plus bas) ; Edvardsen 2013 (`VO2MAX_EDVARDSEN_2013`),
 * HUNT 2013 (`VO2MAX_HUNT_2013`) et FRIEND 2022 (`VO2MAX_FRIEND_2022`) gardées.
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
 * (question Q82, tranchée le 03/12 : HUNT, puis Edvardsen au lot 258e, puis Europe au lot 258f ; les autres gardées).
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
export interface MeanSdBand {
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

/** La table Edvardsen 2013 (Oslo, tirée au sort), celle de l'application au lot 258e (HUNT, trop dure : volontaires actifs) ; entre dans la table européenne. */
export const VO2MAX_EDVARDSEN_2013: Vo2maxTable = Object.freeze({
  name: 'Edvardsen 2013',
  reference: 'adultes norvégiens tirés au sort (Oslo, Edvardsen 2013)',
  people: { h: 'Norvégiens', f: 'Norvégiennes' },
  percentiles: VO2MAX_PERCENTILES,
  norms: { h: EDVARDSEN_2013_MEAN_SD.h.map(normalBand), f: EDVARDSEN_2013_MEAN_SD.f.map(normalBand) },
});

/**
 * Une classe d'âge de Rapp 2018 : ses âges (le texte de l'article : [21,30), [30,40)… ; [60,83] sert de « 60 à 69 »
 * face à la décennie d'Edvardsen), son effectif (figure 1 de l'article) et ses 13 quantiles de VO2peak relative
 * mesurée sur ergocycle, en ml/kg/min.
 */
export interface RappBand {
  fromAge: number;
  toAge: number;
  n: number;
  quantiles: readonly number[];
}

/** Niveaux (fractions) des 13 quantiles de Rapp 2018 : 5, 10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90 et 95 %. */
export const RAPP_2018_LEVELS = [0.05, 0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 0.95] as const;

/**
 * Rapp D, Scharhag J, Wagenpfeil S, Scholl J, « Reference values for peak oxygen uptake: cross-sectional analysis of
 * cycle ergometry-based cardiopulmonary exercise tests of 10 090 adult German volunteers from the Prevention First
 * Registry », BMJ Open 2018;8:e018697, doi 10.1136/bmjopen-2017-018697 : salariés allemands en bilan de prévention,
 * ergocycle, gaz mesurés. Supplementary Table 2 « Quantiles of relative VO2peak by gender and age group » (lue le 03/12
 * dans le supplément) ; effectifs de la figure 1. Sources et lecture : `docs/backlog/258-table-europe-chiffres.md`.
 */
export const RAPP_2018: Record<AgeGradeSex, readonly RappBand[]> = {
  h: [
    { fromAge: 20, toAge: 29, n: 35, quantiles: [29.1, 29.9, 33.1, 33.6, 34.1, 36.7, 37.7, 39.6, 40.4, 41.3, 42.9, 46.3, 50.0] },
    { fromAge: 30, toAge: 39, n: 705, quantiles: [26.2, 29.0, 31.8, 33.1, 34.1, 36.2, 38.5, 40.3, 42.6, 43.4, 44.8, 47.9, 51.0] },
    { fromAge: 40, toAge: 49, n: 3878, quantiles: [25.2, 27.3, 30.4, 31.5, 32.6, 34.4, 36.2, 38.2, 40.0, 41.2, 42.6, 45.8, 48.6] },
    { fromAge: 50, toAge: 59, n: 1572, quantiles: [21.3, 23.7, 26.5, 27.5, 28.5, 30.3, 32.1, 33.9, 36.0, 37.0, 38.5, 41.9, 45.3] },
    { fromAge: 60, toAge: 69, n: 272, quantiles: [18.5, 21.4, 23.3, 24.3, 25.2, 26.9, 28.2, 29.6, 31.3, 31.9, 33.0, 36.8, 39.8] },
  ],
  f: [
    { fromAge: 20, toAge: 29, n: 22, quantiles: [22.9, 23.3, 24.8, 26.3, 26.9, 28.5, 33.5, 34.6, 36.8, 38.2, 39.0, 40.7, 41.3] },
    { fromAge: 30, toAge: 39, n: 206, quantiles: [22.7, 24.9, 26.6, 27.1, 28.5, 30.1, 31.9, 33.7, 34.9, 36.2, 37.8, 40.5, 44.4] },
    { fromAge: 40, toAge: 49, n: 2402, quantiles: [19.9, 22.1, 24.5, 25.5, 26.5, 28.2, 29.7, 31.4, 33.1, 34.0, 35.1, 38.0, 40.3] },
    { fromAge: 50, toAge: 59, n: 856, quantiles: [17.0, 19.0, 21.4, 22.3, 23.1, 24.7, 26.3, 27.7, 29.4, 30.3, 31.4, 34.0, 36.5] },
    { fromAge: 60, toAge: 69, n: 142, quantiles: [14.9, 16.9, 19.0, 19.6, 19.8, 21.1, 22.7, 24.0, 25.1, 26.1, 26.9, 29.3, 31.8] },
  ],
};

/**
 * Passage du vélo à la course : la VO2max sur tapis dépasse celle sur ergocycle de 5 à 10 % (ATS/ACCP 2003, cité par
 * Rapp lui-même) ; milieu de la fourchette retenu. Les quantiles de Rapp sont multipliés par ce facteur.
 */
export const RAPP_TO_TREADMILL_FACTOR = 1.075;

/** Une classe de Rapp de moins de personnes que cela n'entre pas dans le mélange : Edvardsen seule (20 à 29 ans). */
export const EUROPE_MIN_RAPP_N = 100;

/** Part de Rapp dans le mélange (Edvardsen 2013 : le reste) : à parts égales. */
export const EUROPE_RAPP_WEIGHT = 0.5;

/** Nombre de bissections de l'inversion de la répartition (largement sous le centième de ml/kg/min). */
const INVERSION_STEPS = 60;

/** Bornes de recherche de l'inversion, en ml/kg/min. */
const INVERSION_RANGE: readonly [number, number] = [0, 120];

/** Fonction d'erreur, Abramowitz et Stegun 7.1.26 (erreur au plus 1,5e-7) : de quoi tirer une répartition normale. */
const erf = (x: number): number => {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const poly = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  const y = 1 - poly * Math.exp(-x * x);
  return x >= 0 ? y : -y;
};

/** Répartition de la loi normale : part de la population sous `x`. */
export const normalCdf = (x: number, mean: number, sd: number): number => 0.5 * (1 + erf((x - mean) / (sd * Math.SQRT2)));

/**
 * Répartition d'une classe de Rapp (déjà convertie à la course ou non : `factor`) : linéaire par morceaux entre ses
 * quantiles ; hors de [P5, P95], prolongée par la pente du segment extrême, bornée à [0, 1].
 */
export const rappCdf = (x: number, quantiles: readonly number[], levels: readonly number[] = RAPP_2018_LEVELS, factor = RAPP_TO_TREADMILL_FACTOR): number => {
  const last = quantiles.length - 1;
  const q = (k: number) => quantiles[k] * factor;
  // Segment du x ; sous le premier quantile, le premier segment, au-dessus du dernier, le dernier : leur pente prolonge.
  let k = 0;
  while (k < last - 1 && x >= q(k + 1)) k++;
  const span = q(k + 1) - q(k);
  const slope = span > 0 ? (levels[k + 1] - levels[k]) / span : 0;
  return Math.min(1, Math.max(0, levels[k] + (x - q(k)) * slope));
};

/** Répartition du mélange : Edvardsen (loi normale) et Rapp converti, à parts `1 - weight` et `weight`. */
export const europeCdf = (x: number, edvardsen: MeanSdBand, rapp: RappBand | undefined, weight = EUROPE_RAPP_WEIGHT, minRappN = EUROPE_MIN_RAPP_N): number => {
  const normal = normalCdf(x, edvardsen.mean, edvardsen.sd);
  if (!rapp || rapp.n < minRappN) return normal;
  return (1 - weight) * normal + weight * rappCdf(x, rapp.quantiles);
};

/** VO2max au percentile `percentile` (en %) du mélange, par bissection de `europeCdf` ; non arrondie. */
export const europeQuantile = (percentile: number, edvardsen: MeanSdBand, rapp: RappBand | undefined, weight = EUROPE_RAPP_WEIGHT, minRappN = EUROPE_MIN_RAPP_N): number => {
  let [lo, hi] = INVERSION_RANGE;
  for (let i = 0; i < INVERSION_STEPS; i++) {
    const mid = (lo + hi) / 2;
    if (europeCdf(mid, edvardsen, rapp, weight, minRappN) < percentile / 100) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
};

/**
 * Table européenne : pour chaque décennie d'Edvardsen, la classe de Rapp de mêmes âges (s'il y en a une d'au moins
 * `minRappN` personnes) est mêlée à elle ; sinon (20-29 ans, 70 ans et plus) Edvardsen seule, au dixième comme sa table.
 */
export const buildEuropeNorms = (
  edvardsen: Record<AgeGradeSex, readonly MeanSdBand[]> = EDVARDSEN_2013_MEAN_SD,
  rapp: Record<AgeGradeSex, readonly RappBand[]> = RAPP_2018,
  weight = EUROPE_RAPP_WEIGHT,
  minRappN = EUROPE_MIN_RAPP_N
): Record<AgeGradeSex, readonly Vo2maxBand[]> => {
  const build = (sex: AgeGradeSex): Vo2maxBand[] =>
    edvardsen[sex].map((band) => {
      const match = rapp[sex].find((r) => r.fromAge === band.fromAge);
      if (!match || match.n < minRappN) return normalBand(band);
      return {
        fromAge: band.fromAge,
        toAge: band.toAge,
        values: VO2MAX_PERCENTILES.map((p) => Math.round(europeQuantile(p, band, match, weight, minRappN) * 10) / 10),
      };
    });
  return { h: build('h'), f: build('f') };
};

/**
 * Table européenne, celle de l'application depuis le lot 258f : mélange à parts égales d'Edvardsen 2013 (Oslo, tapis,
 * loi normale) et de Rapp 2018 (Allemagne, ergocycle, converti à la course), calculé une fois au chargement.
 * Contrôle à la main, homme de 35 ans à 44 ml/kg/min : Edvardsen 39,8 % ; Rapp converti : 44 / 1,075 = 40,93 sur le
 * vélo, entre 40,3 (60 %) et 42,6 (70 %), soit 62,7 % ; mélange 0,5 × 39,8 + 0,5 × 62,7 ≈ 51 %.
 */
export const VO2MAX_EUROPE: Vo2maxTable = Object.freeze({
  name: 'Europe (Edvardsen 2013 + Rapp 2018)',
  reference: 'adultes norvégiens tirés au sort et salariés allemands (Edvardsen 2013, Rapp 2018)',
  people: { h: 'Européens', f: 'Européennes' },
  percentiles: VO2MAX_PERCENTILES,
  norms: buildEuropeNorms(),
});

/** La table par défaut, partout (Profil et Statistiques). */
export const VO2MAX_DEFAULT_TABLE: Vo2maxTable = VO2MAX_EUROPE;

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
