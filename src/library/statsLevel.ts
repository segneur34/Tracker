/**
 * Onglet « niveau » des statistiques (lot 146) : les meilleurs efforts de la période (résumé des fiches,
 * `SummaryBests`) situés par rapport à des références publiées, d'après l'âge, le sexe et le poids du pratiquant.
 * À pied : la référence de l'âge sur 5 et 10 km (`running/ageGrade.ts`) et la VO2max (`vo2maxEstimate`, lot 263)
 * parmi la population de son âge (`running/vo2maxNorms.ts`) ; à vélo : la puissance au seuil rapportée au poids
 * (`cycling/powerLevels.ts`). Pur : les sessions et le profil sont donnés.
 * Aussi, pour la note de niveau du Profil (lot 230), les sources « course » et « vélo » de la forme pour l'âge
 * (`formeForAge`), que `sportLevel.ts`, neutre, ne sait pas calculer.
 */

import { acsmRunCostMlKgMin } from '../core/aerobicCost';
import { addDays, shortDate, startOfDay } from '../core/calendar';
import { formatDecimal, formatMeters, formatShortDuration } from '../core/units';
import { powerLevel, thresholdWkg } from '../cycling/powerLevels';
import { ageGradeClass, ageGradePercent } from '../running/ageGrade';
import { AGE_GRADE_DISTANCES_M, type AgeGradeSex } from '../running/ageGradeTables';
import { runnerAge, type RunnerProfile } from './athleteProfile';
import { vdotFromRace } from '../running/vdot';
import { VO2MAX_DEFAULT_TABLE, vo2maxPercentile, type Vo2maxStanding, type Vo2maxTable } from '../running/vo2maxNorms';
import { LEVEL_RULES, formeScale, plainChunk, strongChunk, type FormeScale, type FormeSource, type LevelRules, type LevelText } from './sportLevel';
import type { StatSession } from './stats';
import { VO2_RULES, aerobicEstimate, type FlatDistanceField, type FlatDurationField, type Vo2Rules } from './vo2Summary';

/** Ce que l'onglet lit du pratiquant ; `null` sans sexe ni année de naissance (`levelProfileOf`). */
export interface LevelProfile {
  sex: AgeGradeSex;
  birthYear: number;
  weightKg: number | null;
  /** FC max et FC de repos (Réglages › Pratiquant), pour la VO2max d'après la FC (lot 263) ; `null` sans elles. */
  hrMax: number | null;
  hrRest: number | null;
}

/** Profil de l'onglet, `null` s'il manque le sexe ou l'année de naissance. */
export const levelProfileOf = (
  runner: Pick<RunnerProfile, 'sex' | 'birthYear' | 'weightKg'> & Partial<Pick<RunnerProfile, 'hrMax' | 'hrRest'>>
): LevelProfile | null =>
  runner.sex === null || runner.birthYear === null
    ? null
    : {
      sex: runner.sex === 'f' ? 'f' : 'h', birthYear: runner.birthYear, weightKg: runner.weightKg,
      hrMax: runner.hrMax ?? null, hrRest: runner.hrRest ?? null,
    };

/** Âge du pratiquant l'année d'une session. */
const ageAt = (profile: LevelProfile, startMs: number): number =>
  runnerAge({ birthYear: profile.birthYear } as RunnerProfile, startMs)!;

type BestField = 'd5kmS' | 'd10kmS' | 'p20minW';

/** Session de la meilleure valeur d'un champ des meilleurs efforts : le temps le plus court, la puissance la plus haute ; à égalité, la plus ancienne. */
export const bestOf = (sessions: readonly StatSession[], field: BestField): { session: StatSession; value: number } | null => {
  let best: { session: StatSession; value: number } | null = null;
  const better = (a: number, b: number) => (field === 'p20minW' ? a > b : a < b);
  for (const session of sessions) {
    const value = session.bests?.[field];
    if (value === undefined || !Number.isFinite(value) || value <= 0) continue;
    if (!best || better(value, best.value) || (value === best.value && session.startMs < best.session.startMs)) best = { session, value };
  }
  return best;
};

/** Un meilleur temps et sa place par rapport à la référence de l'âge, l'année de la session. */
export interface RaceLevel {
  session: StatSession;
  timeS: number;
  /** Pourcentage de la référence de l'âge. */
  percent: number;
  /** Classe des calculateurs WMA et USATF (« niveau régional »). */
  classLabel: string;
}

export interface RunningLevel {
  d5km: RaceLevel | null;
  d10km: RaceLevel | null;
}

const DISTANCE_OF: Record<'d5kmS' | 'd10kmS', number> = { d5kmS: AGE_GRADE_DISTANCES_M.d5km, d10kmS: AGE_GRADE_DISTANCES_M.d10km };

const raceLevel = (sessions: readonly StatSession[], field: 'd5kmS' | 'd10kmS', profile: LevelProfile): RaceLevel | null => {
  const best = bestOf(sessions, field);
  if (!best) return null;
  const percent = ageGradePercent(profile.sex, ageAt(profile, best.session.startMs), DISTANCE_OF[field], best.value);
  return percent === null ? null : { session: best.session, timeS: best.value, percent, classLabel: ageGradeClass(percent).label };
};

/** Niveau à pied sur les sessions données (course : la marche est écartée par l'appelant). */
export const runningLevel = (sessions: readonly StatSession[], profile: LevelProfile): RunningLevel => ({
  d5km: raceLevel(sessions, 'd5kmS', profile),
  d10km: raceLevel(sessions, 'd10kmS', profile),
});

/** D'où vient la VO2max : un test guidé récent, la FC et la vitesse (voie B), le meilleur effort ramené au plat (voie A). */
export type Vo2Source = 'test' | 'fc' | 'plat';

/** Un test guidé de VO2max (263b) : sa session et la VO2max qu'il donne ; le nom du test, sa distance et sa durée pour la preuve. */
export interface Vo2Test {
  session: StatSession;
  vo2: number;
  name?: string;
  distanceM?: number;
  effortS?: number;
  hilly?: boolean;
}

/** Tests de VO2max allés au bout parmi les sessions données (résumé des fiches, `StatSession.vo2Test`). */
export const vo2TestsOf = (sessions: readonly StatSession[]): Vo2Test[] =>
  sessions.flatMap((session) => (session.vo2Test ? [{ session, ...session.vo2Test }] : []));

/** Preuve d'un test : « d'après le test demi-Cooper du 03/12, 1500 m en 6 min », et le terrain vallonné. */
const testText = (test: Vo2Test): string => {
  const detail = test.distanceM !== undefined && test.effortS !== undefined
    ? `, ${formatMeters(test.distanceM)} en ${Math.round(test.effortS / 60)} min`
    : '';
  return `d'après le test${test.name ? ` ${test.name}` : ''} du ${shortDate(test.session.startMs)}${detail}${test.hilly ? ' (terrain vallonné, résultat moins sûr)' : ''}`;
};

/** VO2max du pratiquant, sa source, la séance d'où elle vient, la preuve en clair et sa place parmi la population. */
export interface Vo2Estimate {
  vo2: number;
  source: Vo2Source;
  session: StatSession;
  /** « d'après la FC et la vitesse, pente comprise (…) », sans le chiffre. */
  text: string;
  /** Pourquoi la voie B n'a pas servi quand le chiffre vient du plat ; `null` sinon. */
  note: string | null;
  standing: Vo2maxStanding;
}

const FLAT_LABEL: Record<FlatDistanceField | FlatDurationField, string> = {
  d5kmFlatS: '5 km', d10kmFlatS: '10 km', t6minFlatM: '6 min', t12minFlatM: '12 min', t20minFlatM: '20 min',
};

const lastDaysText = (days: number): string => `des ${days} derniers jours`;

/** Médiane d'une liste rangée. */
const medianOf = (sorted: readonly number[]): number => {
  const half = sorted.length / 2;
  return sorted.length % 2 === 1 ? sorted[Math.floor(half)] : (sorted[half - 1] + sorted[half]) / 2;
};

/**
 * VO2max du pratiquant (lot 263), d'après le résumé des sorties à pied (traitement course : la famille à pied et le
 * fractionné à pied, Q79 ; un test guidé n'y range rien ; l'appelant écarte la marche), sans relire aucune trace.
 * Par ordre :
 * 1. un test guidé des `rules.testDays` derniers jours, le plus récent (`tests`, `vo2TestsOf`, 263b) ;
 * 2. la FC et la vitesse (voie B) des `rules.hrDays` derniers jours : chaque sortie lue par `aerobicEstimate` (FC
 *    max et FC de repos du profil, sans lesquelles la voie ne sert pas), la médiane des `rules.bestSessions`
 *    meilleures ;
 * 3. le meilleur effort ramené au plat (voie A) des `rules.flatDays` derniers jours : la plus haute VO2max sur les 5
 *    et 10 km et les 6, 12 et 20 min équivalent plat ; `note` dit pourquoi B n'a pas servi.
 * Les voies B et A prennent le coût de la course de l'ACSM (décision du 24/12), l'échelle du test guidé ; la voie A
 * garde la part de la VO2max tenue sur la durée de Daniels (`vdotFromRace`).
 * `null` sans rien de tout cela. `table` : la table de population qui situe la VO2max (table européenne par défaut depuis le lot 258f, Edvardsen 2013 + Rapp 2018 ; avant, Edvardsen 2013 depuis
 * le lot 258e, Q82).
 */
export const vo2maxEstimate = (
  sessions: readonly StatSession[],
  profile: LevelProfile,
  nowMs: number,
  rules: Vo2Rules = VO2_RULES,
  tests: readonly Vo2Test[] = [],
  table: Vo2maxTable = VO2MAX_DEFAULT_TABLE
): Vo2Estimate | null => {
  const today = startOfDay(nowMs);
  const since = (days: number) => addDays(today, 1 - days);
  const standingOf = (vo2: number, session: StatSession) => vo2maxPercentile(profile.sex, ageAt(profile, session.startMs), vo2, table);

  const testFrom = since(rules.testDays);
  const test = tests
    .filter((t) => t.session.startMs >= testFrom && t.session.startMs <= nowMs && Number.isFinite(t.vo2) && t.vo2 > 0)
    .reduce<Vo2Test | null>((last, t) => (last === null || t.session.startMs > last.session.startMs ? t : last), null);
  if (test) {
    return {
      vo2: test.vo2, source: 'test', session: test.session, note: null, standing: standingOf(test.vo2, test.session),
      text: testText(test),
    };
  }

  const runs = sessions.filter((s) => s.treatment === 'course' && s.startMs <= nowMs);
  const { hrMax, hrRest } = profile;
  if (hrMax !== null && hrRest !== null && hrMax > hrRest) {
    const hrFrom = since(rules.hrDays);
    const read = runs
      .filter((s) => s.startMs >= hrFrom && s.aerobic !== null)
      .flatMap((s) => {
        const estimate = aerobicEstimate(s.aerobic!, hrMax, hrRest, rules);
        return estimate ? [{ session: s, vo2: estimate.vo2 }] : [];
      })
      .sort((a, b) => b.vo2 - a.vo2 || a.session.startMs - b.session.startMs)
      .slice(0, Math.max(1, rules.bestSessions));
    if (read.length > 0) {
      const vo2 = medianOf(read.map((r) => r.vo2).reverse());
      // La séance montrée : celle du milieu (la meilleure des deux du milieu en nombre pair).
      const { session } = read[Math.ceil(read.length / 2) - 1];
      const which = read.length === 1
        ? `la meilleure sortie ${lastDaysText(rules.hrDays)}, le ${shortDate(session.startMs)}`
        : `médiane des ${read.length} meilleures sorties ${lastDaysText(rules.hrDays)}, dont celle du ${shortDate(session.startMs)}`;
      return { vo2, source: 'fc', session, note: null, standing: standingOf(vo2, session), text: `d'après la FC et la vitesse, pente comprise (${which})` };
    }
  }

  const flatFrom = since(rules.flatDays);
  let best: { session: StatSession; vo2: number; text: string } | null = null;
  for (const s of runs) {
    const bests = s.bests;
    if (s.startMs < flatFrom || !bests) continue;
    const consider = (vo2: number | null, text: () => string) => {
      if (vo2 !== null && (best === null || vo2 > best.vo2)) best = { session: s, vo2, text: text() };
    };
    for (const [field, distanceM] of Object.entries(rules.flatDistancesM) as [FlatDistanceField, number][]) {
      const timeS = bests[field];
      if (timeS !== undefined && distanceM / timeS >= rules.minRunSpeedMs) consider(vdotFromRace(distanceM, timeS, acsmRunCostMlKgMin), () => `${FLAT_LABEL[field]} en ${formatShortDuration(timeS)} ramené au plat le ${shortDate(s.startMs)}`);
    }
    for (const [field, timeS] of Object.entries(rules.flatDurationsS) as [FlatDurationField, number][]) {
      const distanceM = bests[field];
      if (distanceM !== undefined && distanceM / timeS >= rules.minRunSpeedMs) consider(vdotFromRace(distanceM, timeS, acsmRunCostMlKgMin), () => `${formatDecimal(distanceM / 1000, 2)} km en ${FLAT_LABEL[field]} ramenés au plat le ${shortDate(s.startMs)}`);
    }
  }
  const found = best as { session: StatSession; vo2: number; text: string } | null;
  if (!found) return null;
  const hasHr = hrMax !== null && hrRest !== null && hrMax > hrRest;
  return {
    vo2: found.vo2, source: 'plat', session: found.session, standing: standingOf(found.vo2, found.session),
    text: `d'après ${found.text}`,
    note: hasHr
      ? `pas assez de minutes d'allure régulière avec la FC ${lastDaysText(rules.hrDays)} pour la lire d'après la FC`
      : "FC max et FC de repos à renseigner dans Réglages › Pratiquant pour la lire d'après la FC",
  };
};

export interface CyclingLevel {
  /** Meilleure puissance estimée sur 20 min de la période, `null` sans elle. */
  best: { session: StatSession; watts: number } | null;
  /** Puissance au seuil rapportée au poids avec lequel elle a été estimée (celui du moment à défaut), `null` sans poids. */
  wkg: number | null;
  /** Niveau du barème, `null` sans W/kg. */
  levelLabel: string | null;
}

/** Niveau à vélo sur les sessions données. */
export const cyclingLevel = (sessions: readonly StatSession[], profile: LevelProfile): CyclingLevel => {
  const found = bestOf(sessions, 'p20minW');
  const best = found ? { session: found.session, watts: found.value } : null;
  const wkg = best ? thresholdWkg(best.watts, best.session.bests?.powerRiderKg ?? profile.weightKg) : null;
  return { best, wkg, levelLabel: wkg === null ? null : powerLevel(profile.sex, wkg) };
};

/** Place d'une VO2max en clair, la population étant celle de la table : « mieux que 65 % des Norvégiens de 20 à 29 ans ». */
const vo2StandingText = (standing: Vo2maxStanding, sex: AgeGradeSex, table: Vo2maxTable): LevelText => {
  const who = plainChunk(` des ${table.people[sex]} de ${standing.band.fromAge} à ${standing.band.toAge} ans`);
  if (standing.kind === 'below') return [strongChunk(`parmi les ${standing.percentile} % les plus basses`), who];
  if (standing.kind === 'above') return [strongChunk(`parmi les ${100 - standing.percentile} % les plus hautes`), who];
  return [strongChunk(`mieux que ${Math.round(standing.percentile)} %`), who];
};

/** Barre « % de la population » d'une VO2max : sa décennie de la table, repères colonne par colonne. */
const vo2Scale = (vo2: number, standing: Vo2maxStanding, sex: AgeGradeSex, table: Vo2maxTable): FormeScale => formeScale({
  value: vo2,
  unit: 'ml/kg/min',
  percentile: standing.percentile,
  position: standing.kind,
  refs: table.percentiles.map((percentile, k) => ({ percentile, value: standing.band.values[k] })),
  sex,
  fromAge: standing.band.fromAge,
  toAge: standing.band.toAge,
  lowerIsBetter: false,
  people: table.people[sex],
  table: table.name,
  reference: table.reference,
});

/** Première lettre en capitale : une preuve devient une phrase. */
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Sources « course » et « vélo » de la forme pour l'âge (note de niveau, lot 230) : la VO2max à pied
 * (`vo2maxEstimate`, avec ses propres fenêtres depuis le lot 263 ; à pied, fractionné à pied compris, sans les
 * sessions que `isRun` écarte, la marche), puis, sur les `rules.formeWindowDays` derniers jours, celle du vélo d'après la puissance au
 * seuil rapportée au poids
 * (équation de l'ACSM pour le pédalage, seuil pris à `rules.ftpShareOfMax` de la puissance maximale :
 * approximatif), chacune située parmi la table `table` (européenne par défaut, Q82) de son âge et de son sexe ;
 * points = ce rang. Chaque source porte sa barre « % de la population » (`scale`) et d'où vient sa mesure (`origin`).
 */
export const formeForAge = (
  sessions: readonly StatSession[],
  profile: LevelProfile,
  nowMs: number,
  rules: LevelRules = LEVEL_RULES,
  isRun: (session: StatSession) => boolean = () => true,
  vo2Rules: Vo2Rules = VO2_RULES,
  tests: readonly Vo2Test[] = [],
  table: Vo2maxTable = VO2MAX_DEFAULT_TABLE
): FormeSource[] => {
  const fromMs = addDays(startOfDay(nowMs), 1 - rules.formeWindowDays);
  const recent = sessions.filter((s) => s.startMs >= fromMs && s.startMs <= nowMs);
  const sources: FormeSource[] = [];

  const vo2 = vo2maxEstimate(sessions.filter(isRun), profile, nowMs, vo2Rules, tests, table);
  if (vo2) {
    sources.push({
      kind: 'course',
      points: vo2.standing.percentile,
      atMs: vo2.session.startMs,
      file: vo2.session.file,
      text: [
        strongChunk(`VO2max estimée ${formatDecimal(vo2.vo2, 0)}`),
        plainChunk(` ${vo2.text}${vo2.note ? ` ; ${vo2.note}` : ''}, `),
        ...vo2StandingText(vo2.standing, profile.sex, table),
      ],
      scale: vo2Scale(vo2.vo2, vo2.standing, profile.sex, table),
      origin: `${sentence(vo2.text)}${vo2.note ? ` ; ${vo2.note}` : ''}`,
    });
  }

  const cycling = cyclingLevel(recent.filter((s) => s.family === 'velo'), profile);
  if (cycling.best && cycling.wkg !== null) {
    const { session } = cycling.best;
    const vo2Bike = rules.acsmCycle.perWkg * (cycling.wkg / rules.ftpShareOfMax) + rules.acsmCycle.restMlKgMin;
    const standing = vo2maxPercentile(profile.sex, ageAt(profile, session.startMs), vo2Bike, table);
    sources.push({
      kind: 'velo',
      points: standing.percentile,
      atMs: session.startMs,
      file: session.file,
      text: [
        plainChunk(`Sortie vélo du ${shortDate(session.startMs)}, `),
        strongChunk(`${formatDecimal(cycling.wkg, 1)} W/kg`),
        plainChunk(' au seuil, '),
        strongChunk(`VO2max estimée ${formatDecimal(vo2Bike, 0)}`),
        plainChunk(' (approximatif), '),
        ...vo2StandingText(standing, profile.sex, table),
      ],
      scale: vo2Scale(vo2Bike, standing, profile.sex, table),
      origin: `Sortie vélo du ${shortDate(session.startMs)}, ${formatDecimal(cycling.wkg, 1)} W/kg au seuil, VO2max estimée par l'équation de l'ACSM (approximatif)`,
    });
  }
  return sources;
};
