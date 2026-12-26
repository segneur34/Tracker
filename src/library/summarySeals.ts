import { parseJson } from '../core/basics';
import type { SessionSummary } from './record';

/**
 * Sceaux du résumé d'une fiche : de quoi reconnaître une valeur périmée. Une fiche peut être écrite par deux versions de
 * l'application (synchronisation, dossier partagé), et une version ancienne y pose ou y recopie ses valeurs à elle sans
 * rien connaître du sceau, qu'elle laisse tel quel : le sceau contient donc les valeurs qu'il garantit, et une valeur
 * changée sans lui ne lui correspond plus.
 *
 * - `sailingSeal` : vent et manœuvres, calculés avec le résumé. Démenti, le résumé est à refaire (`isSummaryOutdated`).
 * - `analysisSeal` : part du vol pompée et puissance moyenne, que seule l'analyse ouverte sait calculer (elles demandent
 *   les capteurs, ou le revêtement et le poids du pratiquant). Il dit aussi de quel calcul et de quels réglages elles
 *   sortent : périmées, elles ne sont ni montrées ni gardées, jusqu'à la prochaine ouverture de l'analyse.
 */

/** Chiffres du résumé posés par l'analyse ouverte, pas par le calcul du GPX, sous un seul sceau. */
export const ANALYSIS_SUMMARY_FIELDS = ['pumpingShare', 'avgPowerW'] as const;

/** Ces chiffres et leur sceau : ils se gardent, se retirent et se fondent ensemble. */
export const SEALED_ANALYSIS_FIELDS = [...ANALYSIS_SUMMARY_FIELDS, 'analysisSeal'] as const;

export type AnalysisSummaryValues = Pick<SessionSummary, (typeof ANALYSIS_SUMMARY_FIELDS)[number]>;

/** Première version du calcul dont les résumés portent les sceaux : avant elle, leur absence ne dit rien. */
const SEALED_SINCE_VERSION = 30;

const analysisValuesText = (values: AnalysisSummaryValues): string => JSON.stringify(ANALYSIS_SUMMARY_FIELDS.map((field) => values[field] ?? null));

const hasAnalysisValues = (values: AnalysisSummaryValues): boolean => ANALYSIS_SUMMARY_FIELDS.some((field) => values[field] !== undefined);

/**
 * Ce dont ces chiffres dépendent, tiré de l'empreinte du résumé (`summaryOptionsKey`) : seuil, allure imposée, vélo. Pas le
 * vent saisi, qui ne classe que les manœuvres : il change l'empreinte, et le chiffre reste bon.
 */
const analysisSettingsText = (optionsKey: string | undefined): string => {
  const key = optionsKey === undefined ? null : parseJson(optionsKey);
  if (!Array.isArray(key)) return '';
  const [threshold, referenceSpeed, , , bike] = key as unknown[];
  return JSON.stringify([threshold, referenceSpeed, Array.isArray(bike) ? bike : null]);
};

/**
 * Versions de suite du calcul qui donnent les mêmes chiffres de l'analyse : un seul sceau, celui de la première. La 32 n'a
 * changé que le dénivelé, ni la pente ni la puissance ; la 33, que la voile ; la 34, que la FC ; la 35, que le pumping ; la 36, que
 * la vitesse à pied et les meilleurs efforts. Une version de plus n'y entre que si elle ne les touche pas non plus. La part du vol pompée, que la voile seule pose, suit les siennes : la 33
 * change les vols dont elle est tirée, l'ancienne tombe jusqu'à la prochaine ouverture de l'analyse et une nouvelle suite
 * commence, de même à la 35, sans les relances ; la puissance, à vélo, reste. Chaque suite : sa première et sa dernière version.
 */
const SAME_VALUES_VERSIONS: Record<'pumpingShare' | 'others', readonly (readonly [number, number])[]> = {
  pumpingShare: [[31, 32], [33, 34], [35, 36]],
  others: [[31, 36]],
};

const sealVersionOf = (calcVersion: number, { pumpingShare }: AnalysisSummaryValues): number => {
  const runs = SAME_VALUES_VERSIONS[pumpingShare === undefined ? 'others' : 'pumpingShare'];
  return runs.find(([first, last]) => calcVersion >= first && calcVersion <= last)?.[0] ?? calcVersion;
};

/** Sceau des chiffres de l'analyse : version du calcul, réglages dont ils dépendent, valeurs. */
const analysisSealOf = (source: Pick<SessionSummary, 'calcVersion' | 'optionsKey'>, values: AnalysisSummaryValues): string =>
  `${sealVersionOf(source.calcVersion, values)}|${analysisSettingsText(source.optionsKey)}|${analysisValuesText(values)}`;

/** Vrai si les chiffres de l'analyse de `from` valent pour le résumé `target` : même calcul, mêmes réglages, valeurs scellées. */
export const analysisValuesFit = (from: SessionSummary, target: SessionSummary): boolean =>
  hasAnalysisValues(from) && from.analysisSeal === analysisSealOf(target, from);

/** Vrai si un sceau garantit ces chiffres, de quelque réglage qu'ils sortent ; vrai aussi sans aucun chiffre. */
export const areAnalysisValuesSealed = (summary: SessionSummary): boolean =>
  !hasAnalysisValues(summary) || (summary.analysisSeal?.endsWith(`|${analysisValuesText(summary)}`) ?? false);

/** Chiffres de l'analyse à montrer : ceux du calcul et des réglages du résumé ; d'une fiche d'avant les sceaux, tels quels. */
export const shownAnalysisValues = (summary: SessionSummary): AnalysisSummaryValues => {
  const { pumpingShare, avgPowerW } = summary;
  const legacy = summary.analysisSeal === undefined && summary.calcVersion < SEALED_SINCE_VERSION;
  return legacy || analysisValuesFit(summary, summary) ? { pumpingShare, avgPowerW } : {};
};

/**
 * Le résumé, les chiffres que l'analyse vient d'y poser scellés pour le calcul et les réglages `source` (ceux que le
 * résumé a, ou aura une fois refait) ; sans chiffre, sans sceau. Le même objet si le sceau est déjà le bon.
 */
export const withAnalysisSeal = (summary: SessionSummary, source: Pick<SessionSummary, 'calcVersion' | 'optionsKey'>): SessionSummary => {
  const seal = hasAnalysisValues(summary) ? analysisSealOf(source, summary) : undefined;
  if (summary.analysisSeal === seal) return summary;
  const { analysisSeal: _previous, ...others } = summary;
  return seal === undefined ? others : { ...others, analysisSeal: seal };
};

/**
 * Résumé `fresh`, tout juste refait, avec les chiffres que l'analyse avait posés dans `previous` s'ils valent encore pour
 * lui. D'une fiche d'avant les sceaux, à réglages inchangés, seule la puissance moyenne est reprise, et scellée : la
 * version qui les apporte ne touche pas le vélo, alors que la part du vol a changé depuis (vitesse perdue par le
 * téléphone, version 29).
 */
export const withKeptAnalysisValues = (fresh: SessionSummary, previous: SessionSummary | null): SessionSummary => {
  if (!previous || !hasAnalysisValues(previous)) return fresh;
  if (analysisValuesFit(previous, fresh)) {
    return {
      ...fresh, analysisSeal: previous.analysisSeal,
      ...(previous.pumpingShare !== undefined ? { pumpingShare: previous.pumpingShare } : {}),
      ...(previous.avgPowerW !== undefined ? { avgPowerW: previous.avgPowerW } : {}),
    };
  }
  const legacyPower = previous.analysisSeal === undefined && previous.calcVersion < SEALED_SINCE_VERSION
    && previous.avgPowerW !== undefined && previous.optionsKey !== undefined && previous.optionsKey === fresh.optionsKey;
  return legacyPower ? withAnalysisSeal({ ...fresh, avgPowerW: previous.avgPowerW }, fresh) : fresh;
};

/** Sceau du vent et des manœuvres d'un résumé de voile : leurs valeurs, `null` sans vent retenu. */
export const sailingSealOf = ({ windDirDeg, maneuverCount, maneuverResults: r }: Pick<SessionSummary, 'windDirDeg' | 'maneuverCount' | 'maneuverResults'>): string =>
  JSON.stringify([windDirDeg ?? null, maneuverCount ?? null, r ? [r.tackSuccess, r.tackFail, r.jibeSuccess, r.jibeFail] : null]);

/** Vrai si le vent ou les manœuvres d'un résumé ne sont plus ceux qu'il a calculés : une version ancienne les a réécrits. */
export const isSailingSealBroken = (summary: SessionSummary): boolean =>
  summary.sailingSeal !== undefined && summary.sailingSeal !== sailingSealOf(summary);
