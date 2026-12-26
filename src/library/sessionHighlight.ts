import { activityFamily, sessionActivity, type Activity } from '../core/activities';
import { plural, roundTo } from '../core/basics';
import { daysBetween, startOfDay } from '../core/calendar';
import { getSportProfile, hasActiveThreshold } from '../core/sportProfiles';
import { formatDistance, formatDuration, formatMinSec, toDisplayDistance, type DistanceUnit } from '../core/units';
import { isSummaryStale, type SessionRecord, type SessionSummary } from './record';
import { sessionFoil } from './summaryOptions';

/**
 * Phrase de fin de sortie (lot 344) : ce qu'une sortie a de mieux que celles d'avant, de la même activité, d'après
 * les seuls résumés des fiches. Une phrase au plus, aucune les autres jours. Les sorties d'après ne comptent pas :
 * une ancienne sortie rouverte garde la phrase de son jour.
 */

export interface HighlightRules {
  /** Sorties avant elle sous lesquelles rien n'est dit. */
  minEarlier: number;
  /** Parmi elles, sorties qui portent le chiffre comparé. */
  minCarrying: number;
  /** Rang jusqu'où un chiffre se dit (« votre 3e meilleur »). */
  maxRank: number;
  /** Ancienneté, en jours, à partir de laquelle « le meilleur depuis … » se dit. */
  minDays: number;
  /** Virements d'une session sous lesquels leur réussite ne compte pas. */
  minTacks: number;
  /** À pied, distance en dessous de laquelle celle d'une sortie ne compte pas, en mètres. */
  minDistanceM: number;
}

export const HIGHLIGHT_RULES: HighlightRules = { minEarlier: 4, minCarrying: 3, maxRank: 3, minDays: 28, minTacks: 5, minDistanceM: 2000 };

/** Chiffres comparés : ceux d'une sortie à pied, ou ceux d'une session de voile sur foil. */
export type HighlightKind = 'pied' | 'foil';

export interface HighlightSession {
  startMs: number;
  summary: SessionSummary;
}

/** Un chiffre d'une sortie : ce qui se compare, plus grand est mieux, à la précision affichée ; et son texte. */
interface Figure {
  value: number;
  text: string;
}

type Metric = (summary: SessionSummary, unit: DistanceUnit, rules: HighlightRules) => Figure | null;

const distanceText = (m: number, unit: DistanceUnit): string => formatDistance(m, unit, 1);
const distanceValue = (m: number, unit: DistanceUnit): number => roundTo(toDisplayDistance(m, unit), 1);

/** Dans l'ordre où ils passent quand deux chiffres se valent. */
const METRICS: Record<HighlightKind, readonly Metric[]> = {
  pied: [
    ({ best1kmS }) => (best1kmS ? { value: -Math.round(best1kmS), text: `Meilleur km : ${formatMinSec(best1kmS)}` } : null),
    ({ bests }) => (bests?.d5kmS ? { value: -Math.round(bests.d5kmS), text: `5 km en ${formatMinSec(bests.d5kmS)}` } : null),
    ({ distanceM }, unit, { minDistanceM }) => (distanceM >= minDistanceM ? { value: distanceValue(distanceM, unit), text: distanceText(distanceM, unit) } : null),
    ({ elevationGainM }) => (elevationGainM !== null && elevationGainM > 0
      ? { value: Math.round(elevationGainM), text: `${Math.round(elevationGainM)} m de dénivelé` } : null),
  ],
  foil: [
    ({ movingTimeS }) => (movingTimeS ? { value: Math.floor(movingTimeS / 60), text: `${formatDuration(movingTimeS * 1000)} en vol` } : null),
    ({ movingDistanceM }, unit) => (movingDistanceM
      ? { value: distanceValue(movingDistanceM, unit), text: `${distanceText(movingDistanceM, unit)} en vol` } : null),
    ({ maneuverResults }, _unit, { minTacks }) => {
      if (!maneuverResults) return null;
      const { tackSuccess, tackFail } = maneuverResults;
      const tacks = tackSuccess + tackFail;
      if (tacks < minTacks) return null;
      const percent = Math.round((100 * tackSuccess) / tacks);
      return { value: percent, text: `${plural(tackSuccess, 'virement')} ${tackSuccess > 1 ? 'réussis' : 'réussi'} sur ${tacks} (${percent} %)` };
    },
  ],
};

/** Ce qu'un chiffre vaut face aux sorties d'avant : son rang, et les jours depuis la dernière au moins aussi bonne. */
interface Standing {
  text: string;
  rank: number;
  /** Jours depuis la dernière sortie au moins aussi bonne ; 0 si aucune sortie moins bonne ne l'a suivie. */
  days: number;
}

const standingOf = (figure: Figure, startMs: number, earlier: readonly { startMs: number; value: number }[]): Standing => {
  const asGood = earlier.filter((e) => e.value >= figure.value);
  const lastMs = Math.max(...asGood.map((e) => e.startMs));
  // « Le meilleur depuis » suppose d'avoir fait mieux que quelqu'un : après une coupure d'un mois, rien ne se dit.
  const beaten = asGood.length > 0 && earlier.some((e) => e.startMs > lastMs);
  return { text: figure.text, rank: asGood.length + 1, days: beaten ? daysBetween(startOfDay(lastMs), startOfDay(startMs)) : 0 };
};

/** Record d'abord, puis le rang, puis l'ancienneté ; 0 : l'ordre des chiffres tranche. */
const compareStandings = (a: Standing, b: Standing, { maxRank }: HighlightRules): number =>
  Math.min(a.rank, maxRank + 1) - Math.min(b.rank, maxRank + 1) || (a.rank > maxRank ? b.days - a.days : 0);

const endingOf = ({ rank, days }: Standing, { maxRank }: HighlightRules): string => {
  if (rank === 1) return 'votre record';
  if (rank <= maxRank) return `votre ${rank}e meilleur`;
  return `le meilleur depuis ${Math.floor(days / 7)} semaines`;
};

/**
 * Phrase d'une sortie, sans point final (« 5 km en 34:34, le meilleur depuis 4 semaines »), ou `null` s'il n'y a rien
 * à dire. `others` : les autres sorties de la même activité, dans n'importe quel ordre, elle-même et celles d'après
 * comprises ou non. Un ex æquo, à la précision affichée, n'est pas un nouveau record.
 */
export const sessionHighlight = (
  current: HighlightSession, others: readonly HighlightSession[], kind: HighlightKind, unit: DistanceUnit, rules: HighlightRules = HIGHLIGHT_RULES
): string | null => {
  const earlier = others.filter((o) => o.startMs < current.startMs);
  if (earlier.length < rules.minEarlier) return null;
  const standings = METRICS[kind].flatMap((metric) => {
    const figure = metric(current.summary, unit, rules);
    if (!figure) return [];
    const carrying = earlier.flatMap((e) => {
      const past = metric(e.summary, unit, rules);
      return past ? [{ startMs: e.startMs, value: past.value }] : [];
    });
    if (carrying.length < rules.minCarrying) return [];
    const standing = standingOf(figure, current.startMs, carrying);
    return standing.rank <= rules.maxRank || standing.days >= rules.minDays ? [standing] : [];
  });
  if (standings.length === 0) return null;
  // Tri stable : à égalité, l'ordre des chiffres.
  const best = standings.sort((a, b) => compareStandings(a, b, rules))[0];
  return `${best.text}, ${endingOf(best, rules)}`;
};

/** Réglages de l'appareil qu'il faut pour lire une fiche : foil de l'activité (`sessionFoil`) et unité de distance. */
export interface HighlightSettings {
  foilOf: (activity: Activity) => boolean | null;
  unitOf: (activity: Activity) => DistanceUnit;
}

/**
 * Chiffres qu'une session compare aux précédentes : ceux d'une sortie à pied (course, marche), ceux du vol en voile
 * sur foil (un calcul à seuil : pas le bateau) ; `null` ailleurs.
 */
const kindOf = (record: SessionRecord, activity: Activity, { foilOf }: HighlightSettings): HighlightKind | null => {
  const family = activityFamily(activity);
  if (family === 'course') return 'pied';
  return family === 'voile' && hasActiveThreshold(getSportProfile(activity.base)) && sessionFoil(record, foilOf(activity)) ? 'foil' : null;
};

/**
 * Phrase d'une session rangée, comparée à celles de la même activité (et sur foil comme elle) ; `null` : rien à dire,
 * ou résumé d'un ancien calcul, que la phrase attend de voir refait.
 */
export const librarySessionHighlight = (
  current: SessionRecord, sessions: readonly { record: SessionRecord }[], activities: Activity[], settings: HighlightSettings
): string | null => {
  if (isSummaryStale(current)) return null;
  const activity = sessionActivity(activities, current.activityId, current.sport);
  const kind = activity && kindOf(current, activity, settings);
  if (!activity || !kind) return null;
  const others = sessions.flatMap(({ record }) => {
    const own = sessionActivity(activities, record.activityId, record.sport);
    return own?.id === activity.id && kindOf(record, own, settings) === kind ? [{ startMs: record.summary.startMs, summary: record.summary }] : [];
  });
  return sessionHighlight({ startMs: current.summary.startMs, summary: current.summary }, others, kind, settings.unitOf(activity));
};
