/**
 * Note de niveau sportif du Profil (lot 230, étude `docs/backlog/230-etude.md`,
 * plan `230-plan.md`) : une note sur 100 faite de trois parts visibles,
 * valable pour tous les sports.
 *
 * - Efforts : minutes équivalentes modérées par semaine sur 6 semaines
 *   (intensité par les zones de FC, sinon celle du sport, Compendium 2024),
 *   comparées aux repères de l'OMS.
 * - Régularité : jours actifs par tranche de 7 jours, sur 12 semaines.
 * - Forme pour l'âge : rang parmi les gens de son âge et de son sexe, d'après
 *   les sources données (`FormeSource` : course et vélo par `statsLevel.ts`,
 *   FC de repos par `restingHrForme`) ; de la course et du vélo, la meilleure
 *   des deux VO2max seule compte (`countedForme`, décision du 24/12).
 *
 * Une part impossible à calculer est retirée et les autres remises à
 * l'échelle ; une part à zéro parce que rien n'a été fait reste à zéro. Sans
 * forme mesurée, la note s'arrête sous les paliers qui la demandent.
 *
 * En deux temps (lot 258b) : les sessions donnent des entrées (`levelInputs`),
 * les entrées la note (`levelFromInputs`) ; une piste pour progresser est la
 * note recalculée avec une entrée changée (`levelPistes`). Chaque source de
 * forme porte de quoi dessiner sa barre « % de la population » (`FormeScale`).
 *
 * Fenêtres fixes, en jours du calendrier finissant aujourd'hui (règle 2),
 * comptées depuis la première session si elle est plus récente. Tout repère
 * vient de `LEVEL_RULES`, passé en paramètre (règle 3). Neutre : ne lit que des
 * résumés, aucun calcul propre à un sport. Pur.
 */

import { plural } from '../core/basics';
import { addDays, daysBetween, shortDate, startOfDay } from '../core/calendar';
import { histogramZoneTimes, type HeartRateHistogram } from '../core/heartRate';
import type { SportType } from '../core/types';
import { formatDecimal } from '../core/units';
import { rootSessionTimeS } from './profile';
import { RESTING_HR_NHANES, restingHrRank, type NormSex, type RestingHrTable } from './restingHrNorms';
import type { StatSession } from './stats';

/** Classes d'intensité de l'OMS : légère (moins de 3 MET), modérée (3 à 6), vigoureuse (6 et plus). */
export type IntensityClass = 'leger' | 'modere' | 'vigoureux';

/**
 * Intensité d'un calcul sans ceinture : une classe fixe, celle de la vitesse
 * moyenne en mouvement à pied (`pied`) ou à vélo (`velo`), ou `null` : ce
 * n'est pas un effort (FC de nuit), la session n'est pas comptée.
 */
export type SportIntensity = IntensityClass | 'pied' | 'velo' | null;

/** Un palier de la note : sa borne basse, son nom, et s'il demande une forme mesurée. */
export interface LevelPalier {
  min: number;
  label: string;
  needsForme: boolean;
}

export type LevelPartId = 'efforts' | 'regularite' | 'forme';

export interface LevelRules {
  /** Poids des parts, avant remise à l'échelle quand une part manque. */
  weights: Record<LevelPartId, number>;
  /** Note la plus haute sans forme mesurée. */
  capWithoutForme: number;
  /** Paliers, par borne basse croissante, le premier à 0. */
  paliers: readonly LevelPalier[];
  /** Fenêtre des efforts, en jours, et sa plus courte (nouvel utilisateur). */
  effortWindowDays: number;
  effortMinDays: number;
  /** Fenêtre de la régularité, en jours, et sa plus courte. */
  regularityWindowDays: number;
  regularityMinDays: number;
  /** Jours d'une semaine : tranches de la régularité, minutes par semaine des efforts. */
  weekDays: number;
  /** Fenêtre de la forme d'après la course et le vélo, en jours. */
  formeWindowDays: number;
  /** Fenêtre du test de FC de repos, en jours. */
  restHrWindowDays: number;
  /** Minutes équivalentes modérées par minute de chaque classe (l'OMS compte une minute vigoureuse pour deux modérées). */
  intensityFactors: Record<IntensityClass, number>;
  /** Classe des secondes de chaque zone de FC : sous Z1, puis Z1 à Z5 (`histogramZoneTimes`). */
  intensityByZone: readonly IntensityClass[];
  /** Intensité de chaque calcul sans ceinture (Compendium 2024). */
  sportIntensity: Record<SportType, SportIntensity>;
  /** Classe d'une session à pied ou à vélo sans vitesse connue. */
  unknownSpeedIntensity: IntensityClass;
  /** À pied : légère sous la première borne, modérée jusqu'à la seconde, vigoureuse au-delà (m/s). */
  footSpeedBoundsMs: readonly [number, number];
  /** À vélo : vigoureuse dès cette vitesse moyenne (m/s), modérée en dessous. */
  bikeVigorousMs: number;
  /** Points des efforts, par segments droits entre ces repères (minutes équivalentes par semaine). */
  effortRefs: readonly { minutes: number; points: number }[];
  /** Au-delà de ces minutes par semaine, seules les minutes vigoureuses font monter (`Ec = min(E, ceci + V)`). */
  effortVigorousOnlyAboveMin: number;
  /** Sous cet âge, repères des efforts multipliés par `youthFactor` (l'OMS demande 60 min par jour de 5 à 17 ans). */
  youthAgeBelow: number;
  youthFactor: number;
  /** Jour actif dès ces minutes équivalentes. */
  activeDayMin: number;
  /** Jours actifs par tranche de 7 jours qui la remplissent. */
  activeDaysTarget: number;
  /** Ajouté à la FC du test avant de la situer dans les tables (mesure couchée contre assise) : 0, aucune correction. */
  restHrTableOffsetBpm: number;
  /** Puissance au seuil rapportée à la puissance maximale (VO2max du vélo). */
  ftpShareOfMax: number;
  /** Équation de l'ACSM pour le pédalage : VO2 = `perWkg` × W/kg + `restMlKgMin` (ml/kg/min). */
  acsmCycle: { perWkg: number; restMlKgMin: number };
  /** Pistes pour progresser (lot 258b, `levelPistes`) : le changement simulé de chacune, et le plus petit gain montré. */
  pistes: LevelPisteRules;
}

export interface LevelPisteRules {
  /** Minutes équivalentes ajoutées à chaque semaine de la fenêtre des efforts. */
  effortMinPerWeek: number;
  /** Jours actifs ajoutés aux tranches de la régularité qui n'ont pas leur compte. */
  activeDaysPerWeek: number;
  /** VO2max ajoutée à une source « course » ou « vélo », en ml/kg/min. */
  vo2Gain: number;
  /** Battements retirés à la FC de repos. */
  restHrDropBpm: number;
  /** Rang simulé d'une première mesure de forme (50 : la médiane de sa tranche). */
  firstFormePercentile: number;
  /** Plus petit gain montré, en points de la note. */
  minGain: number;
}

/** Règles de la note, fixes (étude du 25/11, plan du 26/11). */
export const LEVEL_RULES: LevelRules = Object.freeze({
  weights: { efforts: 0.5, regularite: 0.3, forme: 0.2 },
  capWithoutForme: 74,
  paliers: [
    { min: 0, label: 'Au repos', needsForme: false },
    { min: 20, label: 'En route', needsForme: false },
    { min: 40, label: 'Actif', needsForme: false },
    { min: 60, label: 'Sportif', needsForme: false },
    { min: 75, label: 'Très sportif', needsForme: true },
    { min: 90, label: 'Athlète', needsForme: true },
  ],
  effortWindowDays: 42,
  effortMinDays: 14,
  regularityWindowDays: 84,
  regularityMinDays: 42,
  weekDays: 7,
  formeWindowDays: 365,
  restHrWindowDays: 180,
  intensityFactors: { leger: 0.5, modere: 1, vigoureux: 2 },
  intensityByZone: ['leger', 'modere', 'modere', 'vigoureux', 'vigoureux', 'vigoureux'],
  sportIntensity: {
    wingfoil: 'modere',
    windsurf: 'modere',
    kite: 'modere',
    bateau: 'leger',
    running: 'pied',
    cycling: 'velo',
    'run-intervals': 'vigoureux',
    'bike-intervals': 'vigoureux',
    // Test de FC max : un effort vigoureux (26/11).
    'run-test': 'vigoureux',
    surf: 'modere',
    muscu: 'modere',
    // FC de nuit : pas un effort (26/11).
    'night-hr': null,
  },
  unknownSpeedIntensity: 'modere',
  footSpeedBoundsMs: [1.11, 1.94],
  bikeVigorousMs: 5.28,
  effortRefs: [
    { minutes: 0, points: 0 },
    { minutes: 150, points: 50 },
    { minutes: 300, points: 75 },
    { minutes: 600, points: 100 },
  ],
  effortVigorousOnlyAboveMin: 300,
  youthAgeBelow: 18,
  youthFactor: 420 / 150,
  activeDayMin: 20,
  activeDaysTarget: 3,
  // Notre mesure est couchée au réveil, NHANES est un pouls assis au cabinet : l'étude UK Fenland (PLoS One 2023,
  // doi 10.1371/journal.pone.0285272, mêmes personnes : 67 bpm assis, 64 couché, 57 endormi) et l'écart États-Unis /
  // Europe donnent environ 7 bpm (lot 258e, 03/12).
  restHrTableOffsetBpm: 7,
  ftpShareOfMax: 0.75,
  acsmCycle: { perWkg: 11, restMlKgMin: 7 },
  pistes: { effortMinPerWeek: 30, activeDaysPerWeek: 1, vo2Gain: 2, restHrDropBpm: 5, firstFormePercentile: 50, minGain: 1 },
} satisfies LevelRules);

/** Unités, pas des repères : points d'une part pleine (et 100 % de la population), secondes par minute. */
const FULL_POINTS = 100;
const SECONDS_PER_MIN = 60;

/** Noms des parts, dans l'ordre d'affichage. */
export const LEVEL_PART_LABEL: Record<LevelPartId, string> = {
  efforts: 'Efforts',
  regularite: 'Régularité',
  forme: 'Forme pour l\'âge',
};

const PART_ORDER: readonly LevelPartId[] = ['efforts', 'regularite', 'forme'];

/** Morceau d'une phrase de preuve ; `strong` : le chiffre à mettre en gras. */
export interface LevelChunk {
  text: string;
  strong?: boolean;
}

/** Phrase de preuve en morceaux. */
export type LevelText = LevelChunk[];

/** La phrase recollée, en texte plat. */
export const levelPlainText = (chunks: readonly LevelChunk[]): string => chunks.map((c) => c.text).join('');

export const strongChunk = (text: string): LevelChunk => ({ text, strong: true });
export const plainChunk = (text: string): LevelChunk => ({ text });

/** Un repère d'une table de population : la valeur à ce percentile. */
export interface ScaleRef {
  percentile: number;
  value: number;
}

/** Place d'une valeur dans les repères : sous le premier, au-dessus du dernier, ou entre deux. */
export type ScalePosition = 'below' | 'within' | 'above';

/**
 * Rang d'une valeur dans des repères rangés par percentile croissant : la part, en %, des gens dont la valeur est
 * plus basse, interpolée linéairement entre deux repères (le milieu entre deux repères égaux) ; hors des repères,
 * le premier ou le dernier percentile, rien n'est extrapolé (comme `restingHrRank` et `vo2maxPercentile`).
 * `null` sans repère.
 */
export const rankOnScale = (refs: readonly ScaleRef[], value: number): { position: ScalePosition; percentile: number } | null => {
  const first = refs[0];
  const last = refs[refs.length - 1];
  if (!first || !last) return null;
  if (value < first.value) return { position: 'below', percentile: first.percentile };
  if (value > last.value) return { position: 'above', percentile: last.percentile };
  for (let k = 1; k < refs.length; k++) {
    const lo = refs[k - 1];
    const hi = refs[k];
    if (value > hi.value) continue;
    const t = hi.value > lo.value ? (value - lo.value) / (hi.value - lo.value) : 1 / 2;
    return { position: 'within', percentile: lo.percentile + t * (hi.percentile - lo.percentile) };
  }
  return { position: 'within', percentile: first.percentile };
};

/**
 * De quoi dessiner la barre « % de la population » d'une source de forme (lot 258) sans rien recalculer :
 * la mesure, son rang, les repères de sa tranche et le sens de lecture.
 */
export interface FormeScale {
  /** La mesure : VO2max en ml/kg/min, FC de repos en bpm. */
  value: number;
  unit: string;
  /** Rang dans la tranche : part des gens dont la valeur est plus basse, en %, borné aux repères. */
  percentile: number;
  position: ScalePosition;
  /** Mieux que cette part des gens de la tranche, en % : les points de la source. */
  betterThan: number;
  /** Repères de la tranche, par percentile croissant, déjà dans l'unité de `value` (cases vides des tables sautées). */
  refs: readonly ScaleRef[];
  /** La tranche : sexe et âges, bornes comprises (`toAge` infini pour la dernière). */
  sex: NormSex;
  fromAge: number;
  toAge: number;
  /** Les gens de la population de la table, au sexe de la tranche : « Norvégiens », « Américaines ». */
  people: string;
  /** « Norvégiens de 30 à 39 ans ». */
  groupText: string;
  /** Vrai quand une valeur plus basse vaut mieux (FC de repos). */
  lowerIsBetter: boolean;
  /** Nom de la table : « Edvardsen 2013 », « NHANES 1999-2008 ». */
  table: string;
  /** La population de la table en clair : « adultes norvégiens tirés au sort (Oslo, Edvardsen 2013) ». */
  reference: string;
}

/** Une source de la forme pour l'âge, en points de 0 à 100 (son rang parmi les gens de son âge et de son sexe). */
export interface FormeSource {
  kind: 'course' | 'velo' | 'coeur';
  points: number;
  /** Date de la mesure. */
  atMs: number;
  /** Session d'où elle vient, `null` pour un test hors session (FC de repos). */
  file: string | null;
  /** Preuve en clair : « 5 km en 20 min 00, VO2max estimée 50, mieux que 65 % des Norvégiens de 20 à 29 ans ». */
  text: LevelText;
  /** Barre « % de la population » et pistes de la source ; absente, la source n'a ni barre ni piste. */
  scale?: FormeScale;
  /** D'où vient la mesure, en une phrase sans le rang (fenêtre du détail, lot 258c) : « Test du 28/11 ». */
  origin?: string;
}

/**
 * Sources comptées dans la forme : entre la course et le vélo, la seule meilleure VO2max (`scale.value`, pas le rang ;
 * à égalité, la course), un trajet tranquille ne dit rien du maximum ; les autres telles quelles. Une VO2max sans
 * barre ne se compare pas : elle compte.
 */
export const countedForme = (sources: readonly FormeSource[]): readonly FormeSource[] => {
  const measured = (kind: FormeSource['kind']) => sources.find((f) => f.kind === kind && f.scale !== undefined);
  const run = measured('course');
  const ride = measured('velo');
  if (!run || !ride) return sources;
  const dropped = ride.scale!.value > run.scale!.value ? run : ride;
  return sources.filter((f) => f !== dropped);
};

/** Tranche d'âge en clair : « de 20 à 39 ans », « de 80 ans et plus ». */
const ageBandText = (fromAge: number, toAge: number): string =>
  toAge === Infinity ? `de ${fromAge} ans et plus` : fromAge === toAge ? `de ${plural(fromAge, 'an')}` : `de ${fromAge} à ${toAge} ans`;

/** La barre d'une source, d'après son rang déjà calculé par sa table : `betterThan` et le nom de la tranche s'en déduisent. */
export const formeScale = (fields: Omit<FormeScale, 'betterThan' | 'groupText'>): FormeScale => ({
  ...fields,
  betterThan: fields.lowerIsBetter ? FULL_POINTS - fields.percentile : fields.percentile,
  groupText: `${fields.people} ${ageBandText(fields.fromAge, fields.toAge)}`,
});

/** Vrai quand la source est déjà au bout favorable de sa table : aucune mesure meilleure n'y ferait monter son rang. */
const scaleAtBest = (scale: FormeScale): boolean => scale.position === (scale.lowerIsBetter ? 'below' : 'above');

/** Session non comptée : test de FC de repos ou de nuit, déjà marqués par l'appelant (`excluded`) ou par leur calcul. */
export type LevelExclusion = 'fc-repos' | 'fc-nuit';

/** Ce que la note lit d'une session. */
export interface LevelSession {
  file: string;
  startMs: number;
  /** Temps compté, en secondes : celui de la racine (`rootSessionTimeS`). */
  timeS: number;
  sport: SportType;
  /** Vitesse moyenne en mouvement, en m/s, `null` sans elle. */
  speedMs: number | null;
  /** FC du résumé, `null` sans ceinture. */
  hr: { coveredS: number; histogram: HeartRateHistogram } | null;
  /** Bornes basses des zones 1 à 5 de l'activité de la session (`zonesFor`), `null` sans zones. */
  zoneBounds: readonly number[] | null;
  excluded: LevelExclusion | null;
}

/**
 * Session de la note d'après celle des statistiques : temps de la racine, vitesse
 * moyenne en mouvement (distance et temps en mouvement), FC du résumé. `sport` :
 * le calcul de son activité ; `zoneBounds` : les zones de son activité (`zonesFor`).
 */
export const levelSessionOf = (
  stat: StatSession,
  sport: SportType,
  zoneBounds: readonly number[] | null,
  excluded: LevelExclusion | null = null
): LevelSession => ({
  file: stat.file,
  startMs: stat.startMs,
  timeS: rootSessionTimeS(stat),
  sport,
  speedMs: stat.movingDistanceM !== null && stat.movingTimeS !== null && stat.movingTimeS > 0 ? stat.movingDistanceM / stat.movingTimeS : null,
  hr: stat.heartRate ? { coveredS: stat.heartRate.coveredS, histogram: stat.heartRate.histogram } : null,
  zoneBounds,
  excluded,
});

export interface LevelPart {
  id: LevelPartId;
  /** De 0 à 100, non arrondi ; `null` : part impossible à calculer, retirée de la note. */
  points: number | null;
  /** Poids effectif, remis à l'échelle sur les parts présentes ; 0 pour une part absente. */
  weight: number;
  /** Phrase de preuve, `null` pour une part absente. */
  proof: LevelText | null;
  /** Ce qui donnerait une part absente, `null` pour une part présente. */
  missingHint: string | null;
}

export interface SportLevel {
  /** Note de 0 à 100, arrondie, plafonnée sans forme ; `null` sans aucune part. */
  note: number | null;
  /** Note avant le plafond. */
  uncapped: number | null;
  palier: LevelPalier | null;
  /** Vrai quand le plafond sans forme a abaissé la note. */
  capped: boolean;
  parts: LevelPart[];
  /** Sessions de la fenêtre de la régularité qui ne comptent pas, et pourquoi. */
  uncounted: { file: string; startMs: number; reason: LevelExclusion }[];
}

/** Classe d'une session sans FC : celle du calcul, à pied et à vélo selon sa vitesse moyenne en mouvement. */
export const sportIntensityClass = (session: Pick<LevelSession, 'sport' | 'speedMs'>, rules: LevelRules = LEVEL_RULES): IntensityClass | null => {
  const rule = rules.sportIntensity[session.sport];
  if (rule !== 'pied' && rule !== 'velo') return rule;
  const speed = session.speedMs;
  if (speed === null || !Number.isFinite(speed)) return rules.unknownSpeedIntensity;
  if (rule === 'velo') return speed >= rules.bikeVigorousMs ? 'vigoureux' : 'modere';
  const [light, vigorous] = rules.footSpeedBoundsMs;
  return speed < light ? 'leger' : speed < vigorous ? 'modere' : 'vigoureux';
};

/** Minutes équivalentes modérées d'une session, et leur partie vigoureuse. */
export interface SessionEffort {
  equivalentMin: number;
  vigorousMin: number;
}

/**
 * Effort d'une session, `null` si elle n'est pas un effort. Avec FC et zones,
 * les secondes couvertes sont rangées par zone, ramenées au temps compté si
 * elles le dépassent (arrêts compris dans la FC) ; le reste du temps compté
 * prend l'intensité du sport.
 */
export const sessionEffort = (session: LevelSession, rules: LevelRules = LEVEL_RULES): SessionEffort | null => {
  if (session.excluded !== null) return null;
  const sportClass = sportIntensityClass(session, rules);
  if (sportClass === null) return null;
  const countedS = Math.max(0, session.timeS);
  const effort: SessionEffort = { equivalentMin: 0, vigorousMin: 0 };
  const add = (seconds: number, cls: IntensityClass) => {
    const min = (seconds / SECONDS_PER_MIN) * rules.intensityFactors[cls];
    effort.equivalentMin += min;
    if (cls === 'vigoureux') effort.vigorousMin += min;
  };
  let restS = countedS;
  if (session.hr && session.zoneBounds) {
    const zones = histogramZoneTimes(session.hr.histogram, session.zoneBounds);
    const heardS = zones.reduce((n, s) => n + s, 0);
    const scale = heardS > countedS ? countedS / heardS : 1;
    const lastClass = rules.intensityByZone[rules.intensityByZone.length - 1];
    zones.forEach((s, k) => add(s * scale, rules.intensityByZone[k] ?? lastClass));
    restS = Math.max(0, countedS - heardS * scale);
  }
  add(restS, sportClass);
  return effort;
};

/**
 * Jours d'une fenêtre finissant aujourd'hui (aujourd'hui compris) : `maxDays`,
 * ramenés aux jours depuis la première session si elle est plus récente, sans
 * descendre sous `minDays`.
 */
export const windowDays = (firstStartMs: number | null, nowMs: number, maxDays: number, minDays: number): number => {
  if (firstStartMs === null) return maxDays;
  const since = daysBetween(startOfDay(firstStartMs), startOfDay(nowMs)) + 1;
  return Math.min(maxDays, Math.max(minDays, since));
};

/** Points des efforts : segments droits entre les repères (multipliés par `factor`), le dernier au-delà. */
const effortPoints = (minutes: number, refs: LevelRules['effortRefs'], factor: number): number => {
  const first = refs[0];
  if (minutes <= first.minutes * factor) return first.points;
  for (let k = 1; k < refs.length; k++) {
    const lo = refs[k - 1];
    const hi = refs[k];
    if (minutes <= hi.minutes * factor) return lo.points + ((minutes - lo.minutes * factor) / ((hi.minutes - lo.minutes) * factor)) * (hi.points - lo.points);
  }
  return refs[refs.length - 1].points;
};

/** Nombre décimal sans « ,0 » final : « 3 », « 2,3 ». */
const shortDecimal = (value: number): string => formatDecimal(value, 1).replace(/,0$/, '');

/** Durée d'une fenêtre en clair : « 6 semaines », sinon en jours. */
const windowText = (days: number, weekDays: number): string =>
  days % weekDays === 0 ? plural(days / weekDays, 'semaine') : plural(days, 'jour');

const NO_SESSION_HINT = 'Pas encore de session : enregistre ou importe une sortie.';
const FORME_HINT = 'Pas encore mesurée. Cours un 5 km ou fais un test de FC de repos.';

/** Minutes d'une tranche de la fenêtre des efforts (graphe du détail, lot 258c). */
export interface LevelEffortWeek {
  /** Premier jour de la tranche, minuit local. */
  fromMs: number;
  /** Jours de la tranche : `weekDays`, moins pour la plus ancienne d'une fenêtre qui n'est pas un compte de semaines. */
  days: number;
  equivalentMin: number;
  vigorousMin: number;
}

/** Efforts de la note : minutes équivalentes modérées par semaine sur la fenêtre, et leur partie vigoureuse. */
export interface LevelEffortInput {
  /** Jours de la fenêtre des efforts. */
  days: number;
  perWeek: number;
  vigorousPerWeek: number;
  /** Multiplicateur des repères : `youthFactor` sous `youthAgeBelow` ans, 1 sinon ou sans âge. */
  youthFactor: number;
  /** Minutes de chaque tranche de `weekDays` jours finissant aujourd'hui, la plus récente d'abord ; pour l'affichage seulement. */
  byWeek: readonly LevelEffortWeek[];
}

/** Régularité de la note : jours actifs de chaque tranche de `weekDays` jours, la plus récente d'abord. */
export interface LevelRegularityInput {
  activeBySlice: readonly number[];
}

/**
 * Ce dont la note est faite, tiré des sessions (`levelInputs`) : efforts et régularité, `null` sans session
 * comptée ; les sources de la forme telles quelles ; les sessions non comptées, pour la ligne qui les nomme.
 * Changer une entrée et recalculer la note (`levelFromInputs`) donne une piste (`levelPistes`).
 */
export interface LevelInputs {
  efforts: LevelEffortInput | null;
  regularite: LevelRegularityInput | null;
  forme: readonly FormeSource[];
  uncounted: SportLevel['uncounted'];
}

/**
 * Entrées de la note d'après les sessions. `ageYears` : âge du pratiquant
 * (repères des moins de 18 ans), `null` s'il est inconnu (repères des adultes).
 * `forme` : sources déjà prises dans leurs fenêtres (`formeForAge`,
 * `restingHrForme`).
 */
export const levelInputs = (
  sessions: readonly LevelSession[],
  ageYears: number | null,
  forme: readonly FormeSource[],
  nowMs: number,
  rules: LevelRules = LEVEL_RULES
): LevelInputs => {
  const today = startOfDay(nowMs);

  // Sessions passées, comptées ou non ; la première d'entre elles ouvre les fenêtres.
  const past = sessions.filter((s) => s.startMs <= nowMs);
  const counted: { session: LevelSession; effort: SessionEffort }[] = [];
  const skipped: SportLevel['uncounted'] = [];
  let first: number | null = null;
  for (const session of past) {
    first = first === null ? session.startMs : Math.min(first, session.startMs);
    const effort = sessionEffort(session, rules);
    if (effort) counted.push({ session, effort });
    // Seul calcul sans intensité : la FC de nuit.
    else skipped.push({ file: session.file, startMs: session.startMs, reason: session.excluded ?? 'fc-nuit' });
  }
  const regularityDays = windowDays(first, nowMs, rules.regularityWindowDays, rules.regularityMinDays);
  const regularityFromMs = addDays(today, 1 - regularityDays);
  const uncounted = skipped.filter((u) => u.startMs >= regularityFromMs);
  if (counted.length === 0) return { efforts: null, regularite: null, forme, uncounted };

  // Efforts.
  const days = windowDays(first, nowMs, rules.effortWindowDays, rules.effortMinDays);
  const fromMs = addDays(today, 1 - days);
  let equivalent = 0;
  let vigorous = 0;
  // Tranches de `weekDays` jours finissant aujourd'hui, la plus récente d'abord ; la plus ancienne bornée à la fenêtre.
  const byWeek: LevelEffortWeek[] = Array.from({ length: Math.ceil(days / rules.weekDays) }, (_, k) => {
    const sliceDays = Math.min(rules.weekDays, days - k * rules.weekDays);
    return { fromMs: addDays(today, 1 - k * rules.weekDays - sliceDays), days: sliceDays, equivalentMin: 0, vigorousMin: 0 };
  });
  for (const { session, effort } of counted) {
    if (session.startMs < fromMs) continue;
    equivalent += effort.equivalentMin;
    vigorous += effort.vigorousMin;
    const week = byWeek[Math.floor(Math.max(0, daysBetween(startOfDay(session.startMs), today)) / rules.weekDays)];
    if (week) {
      week.equivalentMin += effort.equivalentMin;
      week.vigorousMin += effort.vigorousMin;
    }
  }
  const weeks = days / rules.weekDays;
  const efforts: LevelEffortInput = {
    days,
    perWeek: equivalent / weeks,
    vigorousPerWeek: vigorous / weeks,
    youthFactor: ageYears !== null && ageYears < rules.youthAgeBelow ? rules.youthFactor : 1,
    byWeek,
  };

  // Régularité.
  const slices = Math.ceil(regularityDays / rules.weekDays);
  const minutesByDay = new Map<number, number>();
  for (const { session, effort } of counted) {
    const ago = daysBetween(startOfDay(session.startMs), today);
    if (ago >= slices * rules.weekDays) continue;
    minutesByDay.set(ago, (minutesByDay.get(ago) ?? 0) + effort.equivalentMin);
  }
  const activeBySlice = new Array<number>(slices).fill(0);
  for (const [ago, min] of minutesByDay) if (min >= rules.activeDayMin) activeBySlice[Math.floor(ago / rules.weekDays)] += 1;

  return { efforts, regularite: { activeBySlice }, forme, uncounted };
};

/** Minutes gardées par les efforts : au-delà de `effortVigorousOnlyAboveMin`, seules les vigoureuses font monter. */
const keptEffortMin = (e: LevelEffortInput, rules: LevelRules): number =>
  Math.min(e.perWeek, rules.effortVigorousOnlyAboveMin * e.youthFactor + e.vigorousPerWeek);

/** « 1 jour actif », « 2,3 jours actifs ». */
const activeDaysText = (days: number, decimals: (n: number) => string = String): string =>
  `${decimals(days)} jour${days >= 2 ? 's' : ''} actif${days >= 2 ? 's' : ''}`;

/** La note d'après ses entrées : parts, poids remis à l'échelle sur les parts présentes, plafond sans forme, arrondi. */
export const levelFromInputs = (inputs: LevelInputs, rules: LevelRules = LEVEL_RULES): SportLevel => {
  const { uncounted } = inputs;
  const forme = countedForme(inputs.forme);

  // Efforts.
  let efforts: Omit<LevelPart, 'weight'>;
  if (!inputs.efforts) {
    efforts = { id: 'efforts', points: null, proof: null, missingHint: NO_SESSION_HINT };
  } else {
    const e = inputs.efforts;
    const proof: LevelText = [
      strongChunk(`${formatDecimal(e.perWeek, 0)} min`),
      plainChunk(" d'effort par semaine"),
      ...(Math.round(e.vigorousPerWeek) > 0 ? [plainChunk(', dont '), strongChunk(`${formatDecimal(e.vigorousPerWeek, 0)} vigoureuses`)] : []),
      plainChunk(`, sur ${windowText(e.days, rules.weekDays)}`),
    ];
    efforts = { id: 'efforts', points: effortPoints(keptEffortMin(e, rules), rules.effortRefs, e.youthFactor), proof, missingHint: null };
  }

  // Régularité.
  let regularite: Omit<LevelPart, 'weight'>;
  if (!inputs.regularite) {
    regularite = { id: 'regularite', points: null, proof: null, missingHint: NO_SESSION_HINT };
  } else {
    const { activeBySlice } = inputs.regularite;
    const slices = activeBySlice.length;
    const filled = activeBySlice.reduce((n, active) => n + Math.min(1, active / rules.activeDaysTarget), 0);
    const activeDays = activeBySlice.reduce((n, active) => n + active, 0) / slices;
    const proof: LevelText = [
      strongChunk(activeDaysText(activeDays, shortDecimal)),
      plainChunk(` par semaine en moyenne, sur ${plural(slices, 'semaine')}`),
    ];
    regularite = { id: 'regularite', points: (filled / slices) * FULL_POINTS, proof, missingHint: null };
  }

  // Forme pour l'âge : moyenne des sources comptées.
  const formePart: Omit<LevelPart, 'weight'> = forme.length === 0
    ? { id: 'forme', points: null, proof: null, missingHint: FORME_HINT }
    : {
      id: 'forme',
      points: forme.reduce((n, f) => n + f.points, 0) / forme.length,
      proof: forme.flatMap((f, k) => (k === 0 ? f.text : [plainChunk(' · '), ...f.text])),
      missingHint: null,
    };

  const byId: Record<LevelPartId, Omit<LevelPart, 'weight'>> = { efforts, regularite, forme: formePart };
  const present = PART_ORDER.filter((id) => byId[id].points !== null);
  const totalWeight = present.reduce((n, id) => n + rules.weights[id], 0);
  const parts: LevelPart[] = PART_ORDER.map((id) => ({
    ...byId[id],
    weight: byId[id].points !== null && totalWeight > 0 ? rules.weights[id] / totalWeight : 0,
  }));
  if (present.length === 0 || totalWeight <= 0) return { note: null, uncapped: null, palier: null, capped: false, parts, uncounted };

  const uncapped = Math.round(present.reduce((n, id) => n + rules.weights[id] * byId[id].points!, 0) / totalWeight);
  const hasForme = formePart.points !== null;
  const capped = !hasForme && uncapped > rules.capWithoutForme;
  const note = capped ? rules.capWithoutForme : uncapped;
  const palier = rules.paliers.reduce<LevelPalier | null>((best, p) => (note >= p.min && (hasForme || !p.needsForme) ? p : best), null);
  return { note, uncapped, palier, capped, parts, uncounted };
};

/** La note des sessions : leurs entrées (`levelInputs`), puis la note de ces entrées (`levelFromInputs`). */
export const sportLevel = (
  sessions: readonly LevelSession[],
  ageYears: number | null,
  forme: readonly FormeSource[],
  nowMs: number,
  rules: LevelRules = LEVEL_RULES
): SportLevel => levelFromInputs(levelInputs(sessions, ageYears, forme, nowMs, rules), rules);

/** Ce qu'une piste change. */
export type LevelPisteKind = 'efforts' | 'jours' | 'vo2' | 'fc-repos' | 'premiere-forme';

/** Une piste pour progresser : la note recalculée avec une entrée changée (lot 258b). */
export interface LevelPiste {
  kind: LevelPisteKind;
  part: LevelPartId;
  /** Source de forme changée, `null` hors de la forme et pour une première mesure. */
  source: FormeSource['kind'] | null;
  /** Points gagnés sur la note affichée (arrondie, plafonnée), au moins `rules.pistes.minGain`. */
  gain: number;
  /** La note atteinte. */
  note: number;
  /** Semaines pendant lesquelles tenir le changement pour qu'il compte en entier (fenêtre de la part) ; `null` pour une mesure. */
  holdWeeks: number | null;
  text: LevelText;
}

/** Pistes d'une part. */
export interface LevelPartPistes {
  /** Part pleine (ou forme dont chaque source est au bout favorable de sa table) : aucune piste, « au maximum ». */
  atMax: boolean;
  /** Par gain décroissant. */
  pistes: LevelPiste[];
  /** « Au maximum » ; sans forme mesurée, ce qu'une première mesure lèverait quand elle ne ferait pas monter la note ; sinon `null`. */
  notice: LevelText | null;
}

/** Ce qui manque pour le palier suivant. */
export interface LevelNextPalier {
  palier: LevelPalier;
  /** Points qui manquent. */
  missing: number;
  /** Vrai quand le palier demande une forme mesurée et qu'il n'y en a pas. */
  needsForme: boolean;
  /** Plus petit ajout de minutes d'effort par semaine (multiple de `effortMinPerWeek`) qui l'atteint, `null` s'il n'y suffit pas. */
  effortMinPerWeek: number | null;
  /** Plus petit ajout de jours actifs par semaine qui l'atteint, `null` s'il n'y suffit pas. */
  activeDaysPerWeek: number | null;
  text: LevelText;
}

export interface LevelPistes {
  parts: Record<LevelPartId, LevelPartPistes>;
  /** `null` sans note ou au dernier palier. */
  nextPalier: LevelNextPalier | null;
}

const FIRST_FORME_WAYS = 'un 5 km couru ou un test de FC de repos';

/** « +4 points ». */
const gainChunk = (gain: number): LevelChunk => strongChunk(`+${plural(gain, 'point')}`);

/** « « Très sportif » et « Athlète » ». */
const palierList = (paliers: readonly LevelPalier[]): string => {
  const names = paliers.map((p) => `« ${p.label} »`);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`;
};

/** Minutes d'effort ajoutées à chaque semaine ; vigoureuses aussi quand `vigorous`. */
const withEffort = (inputs: LevelInputs, e: LevelEffortInput, addMin: number, vigorous: boolean): LevelInputs => ({
  ...inputs,
  efforts: { ...e, perWeek: e.perWeek + addMin, vigorousPerWeek: e.vigorousPerWeek + (vigorous ? addMin : 0) },
});

/** Jours actifs ajoutés aux tranches qui n'ont pas leur compte. */
const withActiveDays = (inputs: LevelInputs, r: LevelRegularityInput, extraDays: number, target: number): LevelInputs => ({
  ...inputs,
  regularite: { activeBySlice: r.activeBySlice.map((active) => (active < target ? active + extraDays : active)) },
});

/**
 * Pistes pour faire monter la note (lot 258b) : chacune est la note recalculée
 * avec une seule entrée changée, moins la note affichée ; un gain de moins de
 * `rules.pistes.minGain` est tu, une part pleine porte « au maximum ».
 * - Efforts : `effortMinPerWeek` minutes de plus chaque semaine, vigoureuses
 *   quand seules les vigoureuses font encore monter, tenues sur la fenêtre des
 *   efforts.
 * - Régularité : `activeDaysPerWeek` jours actifs de plus dans chaque tranche
 *   qui n'a pas son compte, tenus sur la fenêtre de la régularité.
 * - Forme : chaque source qui a sa barre (`scale`), VO2max plus haute de
 *   `vo2Gain`, FC de repos plus basse de `restHrDropBpm`, rang relu dans les
 *   repères de sa tranche ; la VO2max non comptée (`countedForme`) n'en donne
 *   une que si ce gain la fait passer devant l'autre. Sans forme, une première mesure simulée au rang
 *   `firstFormePercentile` (la médiane) : piste si elle fait monter la note,
 *   sinon seulement ce qu'elle lève (le plafond, les paliers qui la demandent).
 * - Palier suivant : les points qui manquent, et le plus petit ajout d'efforts
 *   ou de jours actifs qui l'atteint.
 */
export const levelPistes = (inputs: LevelInputs, rules: LevelRules = LEVEL_RULES): LevelPistes => {
  const base = levelFromInputs(inputs, rules);
  const p = rules.pistes;
  const parts: Record<LevelPartId, LevelPartPistes> = {
    efforts: { atMax: false, pistes: [], notice: null },
    regularite: { atMax: false, pistes: [], notice: null },
    forme: { atMax: false, pistes: [], notice: null },
  };
  if (base.note === null) return { parts, nextPalier: null };
  const baseNote = base.note;
  const noteOf = (changed: LevelInputs): number => levelFromInputs(changed, rules).note ?? baseNote;
  const offer = (piste: Omit<LevelPiste, 'gain' | 'note' | 'text'>, changed: LevelInputs, text: (gain: number) => LevelText) => {
    const note = noteOf(changed);
    const gain = note - baseNote;
    if (gain >= p.minGain) parts[piste.part].pistes.push({ ...piste, gain, note, text: text(gain) });
  };
  const pointsOf = (id: LevelPartId) => base.parts.find((part) => part.id === id)?.points ?? null;
  const effortWeeks = Math.ceil(rules.effortWindowDays / rules.weekDays);
  const regularityWeeks = Math.ceil(rules.regularityWindowDays / rules.weekDays);

  // Efforts.
  const e = inputs.efforts;
  const effortsFull = (pointsOf('efforts') ?? 0) >= FULL_POINTS;
  const vigorousOnly = e !== null && e.perWeek >= rules.effortVigorousOnlyAboveMin * e.youthFactor + e.vigorousPerWeek;
  if (e && !effortsFull) {
    offer({ kind: 'efforts', part: 'efforts', source: null, holdWeeks: effortWeeks }, withEffort(inputs, e, p.effortMinPerWeek, vigorousOnly), (gain) => [
      strongChunk(`+${formatDecimal(p.effortMinPerWeek, 0)} min`),
      plainChunk(`${vigorousOnly ? ' vigoureuses' : " d'effort"} par semaine, pendant ${plural(effortWeeks, 'semaine')} : `),
      gainChunk(gain),
    ]);
  }

  // Régularité.
  const r = inputs.regularite;
  const regularityFull = (pointsOf('regularite') ?? 0) >= FULL_POINTS;
  if (r && !regularityFull && r.activeBySlice.some((active) => active < rules.activeDaysTarget)) {
    const someFull = r.activeBySlice.some((active) => active >= rules.activeDaysTarget);
    offer({ kind: 'jours', part: 'regularite', source: null, holdWeeks: regularityWeeks }, withActiveDays(inputs, r, p.activeDaysPerWeek, rules.activeDaysTarget), (gain) => [
      strongChunk(`+${activeDaysText(p.activeDaysPerWeek)}`),
      plainChunk(` (${formatDecimal(rules.activeDayMin, 0)} min d'effort au moins) par semaine`),
      ...(someFull ? [plainChunk(` dans les semaines qui en comptent moins de ${formatDecimal(rules.activeDaysTarget, 0)}`)] : []),
      plainChunk(`, pendant ${plural(regularityWeeks, 'semaine')} : `),
      gainChunk(gain),
    ]);
  }

  // Forme : chaque source qui a sa barre.
  const forme = inputs.forme;
  for (const [k, source] of forme.entries()) {
    const scale = source.scale;
    if (!scale || scaleAtBest(scale)) continue;
    const step = source.kind === 'coeur' ? -p.restHrDropBpm : p.vo2Gain;
    const rank = rankOnScale(scale.refs, scale.value + step);
    if (!rank) continue;
    const points = scale.lowerIsBetter ? FULL_POINTS - rank.percentile : rank.percentile;
    // La mesure changée avec son rang : c'est elle que la note compare entre course et vélo.
    const moved: FormeSource = { ...source, points, scale: { ...scale, value: scale.value + step, ...rank, betterThan: points } };
    const changed = { ...inputs, forme: forme.map((f, j) => (j === k ? moved : f)) };
    const from = formatDecimal(scale.value, 0);
    const to = formatDecimal(scale.value + step, 0);
    offer({ kind: source.kind === 'coeur' ? 'fc-repos' : 'vo2', part: 'forme', source: source.kind, holdWeeks: null }, changed, (gain) => (source.kind === 'coeur'
      ? [plainChunk('FC de repos '), strongChunk(`−${formatDecimal(p.restHrDropBpm, 0)} bpm`), plainChunk(` (de ${from} à ${to}) : `), gainChunk(gain)]
      : [
        plainChunk(source.kind === 'course' ? 'VO2max à pied ' : 'VO2max estimée au vélo '),
        strongChunk(`+${formatDecimal(p.vo2Gain, 0)}`),
        plainChunk(` (de ${from} à ${to}) : `),
        gainChunk(gain),
      ]));
  }
  const formeAtMax = forme.length > 0 && countedForme(forme).every((f) => f.scale !== undefined && scaleAtBest(f.scale));

  // Sans forme : une première mesure, simulée à la médiane de sa tranche.
  if (forme.length === 0) {
    const median: FormeSource = { kind: 'course', points: p.firstFormePercentile, atMs: 0, file: null, text: [] };
    const changed = { ...inputs, forme: [median] };
    const note = noteOf(changed);
    const gain = note - baseNote;
    const lifted = rules.paliers.filter((palier) => palier.needsForme);
    if (gain >= p.minGain) {
      parts.forme.pistes.push({
        kind: 'premiere-forme', part: 'forme', source: null, gain, note, holdWeeks: null,
        text: [
          plainChunk(`Une première mesure de forme (${FIRST_FORME_WAYS}), au niveau moyen de ton âge : `),
          gainChunk(gain),
          ...(base.capped ? [plainChunk(', et le plafond de '), strongChunk(formatDecimal(rules.capWithoutForme, 0)), plainChunk(' levé')] : []),
        ],
      });
    } else {
      parts.forme.notice = [
        plainChunk(`Une première mesure de forme (${FIRST_FORME_WAYS}) lèverait le plafond de `),
        strongChunk(formatDecimal(rules.capWithoutForme, 0)),
        plainChunk(lifted.length > 0 ? ` et ouvrirait ${lifted.length > 1 ? 'les paliers' : 'le palier'} ${palierList(lifted)}` : ''),
        plainChunk(' ; à un niveau moyen pour ton âge, elle ne ferait pas monter la note.'),
      ];
    }
  }

  const atMax: Record<LevelPartId, boolean> = { efforts: effortsFull, regularite: regularityFull, forme: formeAtMax };
  for (const id of PART_ORDER) {
    parts[id].pistes.sort((a, b) => b.gain - a.gain);
    if (atMax[id]) {
      parts[id].atMax = true;
      parts[id].pistes = [];
      parts[id].notice = [strongChunk('Au maximum')];
    }
  }

  return { parts, nextPalier: nextPalierOf(inputs, baseNote, rules) };
};

/** Ce qui manque pour le palier suivant : les points, puis le plus petit ajout d'efforts ou de jours actifs qui l'atteint. */
const nextPalierOf = (inputs: LevelInputs, note: number, rules: LevelRules): LevelNextPalier | null => {
  const palier = rules.paliers.find((candidate) => candidate.min > note);
  if (!palier) return null;
  const missing = palier.min - note;
  const needsForme = palier.needsForme && inputs.forme.length === 0;
  const reaches = (changed: LevelInputs) => (levelFromInputs(changed, rules).note ?? note) >= palier.min;
  const p = rules.pistes;

  let effortMin: number | null = null;
  const e = inputs.efforts;
  const vigorous = e !== null && e.perWeek >= rules.effortVigorousOnlyAboveMin * e.youthFactor + e.vigorousPerWeek;
  if (!needsForme && e && p.effortMinPerWeek > 0) {
    // Au-delà du dernier repère, la part est pleine : rien de plus à chercher.
    const top = rules.effortRefs[rules.effortRefs.length - 1].minutes * e.youthFactor;
    const steps = Math.ceil(Math.max(0, top - e.perWeek) / p.effortMinPerWeek) + 1;
    for (let n = 1; n <= steps && effortMin === null; n++) if (reaches(withEffort(inputs, e, n * p.effortMinPerWeek, vigorous))) effortMin = n * p.effortMinPerWeek;
  }

  let activeDays: number | null = null;
  const r = inputs.regularite;
  if (!needsForme && r && p.activeDaysPerWeek > 0) {
    const steps = Math.ceil(rules.activeDaysTarget / p.activeDaysPerWeek);
    for (let n = 1; n <= steps && activeDays === null; n++) if (reaches(withActiveDays(inputs, r, n * p.activeDaysPerWeek, rules.activeDaysTarget))) activeDays = n * p.activeDaysPerWeek;
  }

  const effortWeeks = Math.ceil(rules.effortWindowDays / rules.weekDays);
  const regularityWeeks = Math.ceil(rules.regularityWindowDays / rules.weekDays);
  const levers: LevelText[] = [
    ...(effortMin !== null ? [[strongChunk(`+${formatDecimal(effortMin, 0)} min`), plainChunk(`${vigorous ? ' vigoureuses' : " d'effort"} par semaine pendant ${plural(effortWeeks, 'semaine')}`)]] : []),
    ...(activeDays !== null ? [[strongChunk(`+${activeDaysText(activeDays)}`), plainChunk(` par semaine pendant ${plural(regularityWeeks, 'semaine')}`)]] : []),
  ];
  const text: LevelText = [
    plainChunk('Encore '),
    strongChunk(plural(missing, 'point')),
    plainChunk(` pour « ${palier.label} »`),
    ...(needsForme ? [plainChunk(`, et une mesure de forme (${FIRST_FORME_WAYS})`)] : []),
    ...(levers.length > 0 ? [plainChunk(' : '), ...levers.flatMap((lever, k) => (k === 0 ? lever : [plainChunk(', ou '), ...lever]))] : []),
    plainChunk('.'),
  ];
  return { palier, missing, needsForme, effortMinPerWeek: effortMin, activeDaysPerWeek: activeDays, text };
};

/** Une FC de repos mesurée par le test (`StoredRestingResult` : `startedAtMs`, `lowestBpm`). */
export interface RestingHrMeasure {
  atMs: number;
  bpm: number;
}

/**
 * Source « cœur » de la forme : le dernier test de FC de repos de la fenêtre,
 * points = 100 moins son rang dans la table `table` (NHANES par défaut ; une FC
 * basse est bonne). Âge du pratiquant l'année du test ; `null` sans test dans
 * la fenêtre.
 */
export const restingHrForme = (
  tests: readonly RestingHrMeasure[],
  sex: NormSex,
  birthYear: number,
  nowMs: number,
  rules: LevelRules = LEVEL_RULES,
  table: RestingHrTable = RESTING_HR_NHANES
): FormeSource | null => {
  const fromMs = addDays(startOfDay(nowMs), 1 - rules.restHrWindowDays);
  const last = tests
    .filter((t) => t.atMs >= fromMs && t.atMs <= nowMs && Number.isFinite(t.bpm))
    .reduce<RestingHrMeasure | null>((best, t) => (best === null || t.atMs > best.atMs ? t : best), null);
  if (!last) return null;
  const age = new Date(last.atMs).getFullYear() - birthYear;
  const standing = restingHrRank(sex, age, last.bpm, rules.restHrTableOffsetBpm, table);
  const { band } = standing;
  const scale = formeScale({
    value: last.bpm,
    unit: 'bpm',
    percentile: standing.percentile,
    position: standing.kind,
    // Repères ramenés à l'échelle de la mesure : la table compare la FC plus l'écart, la barre la FC seule.
    refs: table.percentiles.flatMap((percentile, k) => {
      const value = band.values[k];
      return value === null || value === undefined ? [] : [{ percentile, value: value - rules.restHrTableOffsetBpm }];
    }),
    sex,
    fromAge: band.fromAge,
    toAge: band.toAge,
    lowerIsBetter: true,
    people: table.people[sex],
    table: table.name,
    reference: table.reference,
  });
  const who = `des ${scale.groupText}`;
  const place: LevelText = standing.kind === 'below'
    ? [strongChunk(`parmi les ${shortDecimal(standing.percentile)} % les plus basses`), plainChunk(` ${who}`)]
    : standing.kind === 'above'
      ? [strongChunk(`parmi les ${shortDecimal(FULL_POINTS - standing.percentile)} % les plus hautes`), plainChunk(` ${who}`)]
      : [strongChunk(`plus basse que celle de ${formatDecimal(FULL_POINTS - standing.percentile, 0)} %`), plainChunk(` ${who}`)];
  return {
    kind: 'coeur',
    points: FULL_POINTS - standing.percentile,
    atMs: last.atMs,
    file: null,
    text: [strongChunk(`FC de repos ${formatDecimal(last.bpm, 0)}`), plainChunk(` le ${shortDate(last.atMs)}, `), ...place],
    scale,
    origin: `Test du ${shortDate(last.atMs)}`,
  };
};
