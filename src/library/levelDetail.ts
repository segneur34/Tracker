/**
 * Détail d'une part de la note de niveau (lot 258c, fenêtre posée sur le Profil) : les phrases et les repères des
 * graphes, tirés des entrées de la note (`LevelInputs`) et de ses règles (`LEVEL_RULES`, règle 3), sans rien
 * recalculer de la note. Neutre (aucun sport) et pur.
 */

import { plural } from '../core/basics';
import { formatDecimal } from '../core/units';
import {
  LEVEL_RULES, countedForme, plainChunk, strongChunk,
  type FormeScale, type FormeSource, type LevelEffortInput, type LevelRegularityInput, type LevelRules, type LevelText,
} from './sportLevel';

/** Repères montrés sous la barre « % de la population », en « mieux que x % » : 5, 25, la médiane, 75, 95. */
export const LEVEL_BAR_MARKS: readonly number[] = [5, 25, 50, 75, 95];

/** Part pleine, et 100 % de la population : une unité, pas un repère. */
const FULL = 100;

/** Nombre sans « ,0 » final : « 3 », « 2,5 ». */
const short = (value: number): string => formatDecimal(value, 1).replace(/,0$/, '');

/** Poids d'une part en pourcentage court : « 50 % », « 62,5 % ». */
export const weightText = (weight: number): string => `${short(weight * FULL)} %`;

/** Un repère de la barre : sa place (mieux que `betterThan` % de la tranche) et la mesure qui y correspond. */
export interface BarMark {
  betterThan: number;
  value: number;
}

/**
 * Repères d'une barre : ceux de la table dont la place, lue en « mieux que x % » (100 moins le percentile quand une
 * valeur basse vaut mieux), est dans `marks` ; de gauche à droite.
 */
export const barMarks = (scale: FormeScale, marks: readonly number[] = LEVEL_BAR_MARKS): BarMark[] =>
  scale.refs
    .map((ref) => ({ betterThan: scale.lowerIsBetter ? FULL - ref.percentile : ref.percentile, value: ref.value }))
    .filter((mark) => marks.some((m) => Math.abs(m - mark.betterThan) < 1e-9))
    .sort((a, b) => a.betterThan - b.betterThan);

/**
 * Place d'une mesure en une phrase : « Mieux que 55 % des Norvégiens de 30 à 39 ans » ; aux bouts de la table,
 * « Parmi les 5 % les meilleurs » ou « les moins bons » (rien n'est extrapolé hors des tables).
 */
export const standingPhrase = (scale: FormeScale): LevelText => {
  const atEdge = scale.position !== 'within';
  const favorable = scale.position === (scale.lowerIsBetter ? 'below' : 'above');
  if (atEdge) {
    const share = `${short(favorable ? FULL - scale.betterThan : scale.betterThan)} %`;
    return [plainChunk('Parmi les '), strongChunk(share), plainChunk(` ${favorable ? 'les meilleurs' : 'les moins bons'} des ${scale.groupText}`)];
  }
  return [plainChunk('Mieux que '), strongChunk(`${Math.round(scale.betterThan)} %`), plainChunk(` des ${scale.groupText}`)];
};

/** Ce qu'une minute de chaque classe vaut en minutes modérées : « compte double », « moitié ». */
const factorWord = (factor: number): string => (factor === 2 ? 'double' : factor === 1 / 2 ? 'moitié' : `${short(factor)} fois`);

/** « Une minute vigoureuse compte double, une tranquille moitié. » */
export const intensityText = (rules: LevelRules = LEVEL_RULES): string =>
  `Une minute vigoureuse compte ${factorWord(rules.intensityFactors.vigoureux / rules.intensityFactors.modere)}, une tranquille ${factorWord(rules.intensityFactors.leger / rules.intensityFactors.modere)}.`;

/** Lignes du graphe des efforts : les repères intermédiaires (ni 0, ni la part pleine), à l'échelle de l'âge. */
export const effortRefLines = (youthFactor: number, rules: LevelRules = LEVEL_RULES): { minutes: number; points: number }[] =>
  rules.effortRefs.filter((ref) => ref.points > 0 && ref.points < FULL).map((ref) => ({ minutes: ref.minutes * youthFactor, points: ref.points }));

/**
 * Barème des efforts en clair : « 150 min par semaine donnent 50 points, 300 en donnent 75, 600 le maximum ;
 * au-delà de 300, seules les vigoureuses font encore monter. »
 */
export const effortRefsText = (youthFactor: number, rules: LevelRules = LEVEL_RULES): string => {
  const refs = rules.effortRefs.filter((ref) => ref.points > 0);
  const min = (minutes: number) => formatDecimal(minutes * youthFactor, 0);
  const steps = refs.map((ref, k) => {
    if (ref.points >= FULL) return `${min(ref.minutes)} le maximum`;
    return k === 0 ? `${min(ref.minutes)} min par semaine donnent ${plural(ref.points, 'point')}` : `${min(ref.minutes)} en donnent ${ref.points}`;
  });
  return `${steps.join(', ')} ; au-delà de ${min(rules.effortVigorousOnlyAboveMin)}, seules les vigoureuses font encore monter.`;
};

/** Barres du graphe des efforts, de la plus ancienne à la plus récente. */
export const effortBars = (e: LevelEffortInput) => [...e.byWeek].reverse();

/** Semaines de la régularité qui ont leur compte de jours actifs. */
export const fullWeeks = (r: LevelRegularityInput, rules: LevelRules = LEVEL_RULES): number =>
  r.activeBySlice.filter((active) => active >= rules.activeDaysTarget).length;

/** Suite de la preuve de la régularité : « ; 6 semaines sur 12 atteignent 3 jours. » */
export const fullWeeksText = (r: LevelRegularityInput, rules: LevelRules = LEVEL_RULES): LevelText => {
  const n = fullWeeks(r, rules);
  const slices = r.activeBySlice.length;
  const target = plural(rules.activeDaysTarget, 'jour');
  if (n === 0) return [plainChunk(' ; '), strongChunk(`aucune semaine sur ${slices}`), plainChunk(` n'atteint ${target}.`)];
  return [plainChunk(' ; '), strongChunk(`${plural(n, 'semaine')} sur ${slices}`), plainChunk(` ${n > 1 ? 'atteignent' : 'atteint'} ${target}.`)];
};

const COUNT_WORD = ['', 'une', 'deux', 'trois'];

/**
 * Preuve de la forme : « La moyenne de tes deux mesures. La barre dit… » ; seules les mesures comptées
 * (`countedForme`) sont dites, la moins bonne des deux VO2max n'entrant pas dans la moyenne.
 */
export const formeProofText = (sources: readonly FormeSource[]): string => {
  const count = countedForme(sources).length;
  return `${count === 1 ? 'Ta mesure' : `La moyenne de tes ${COUNT_WORD[count] ?? count} mesures`}. `
    + 'La barre dit quelle part des gens de ton âge et de ton sexe tu dépasses.';
};

/**
 * « Un jour actif compte au moins 20 min d'effort. Chaque semaine à 3 jours ou plus vaut 1/12 de la part, une
 * semaine plus creuse à proportion de ses jours. »
 */
export const regularityRefText = (slices: number, rules: LevelRules = LEVEL_RULES): string =>
  `Un jour actif compte au moins ${formatDecimal(rules.activeDayMin, 0)} min d'effort. Chaque semaine à ${plural(rules.activeDaysTarget, 'jour')} ou plus vaut 1/${slices} de la part, une semaine plus creuse à proportion de ses jours.`;
