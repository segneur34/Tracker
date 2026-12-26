import { getSportProfile, sportFamily } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import { formatDuration, formatSessionDate } from '../core/units';
import { roughDuration } from '../core/watchCompare';
import type { IntervalSeries } from '../recording/intervalTimer';
import type { NewRecordOptions } from './newRecord';
import type { RecordEditTimes, SessionAnalysis, SessionRecord } from './record';
import { intervalsWithin } from './sessionEdits';
import { TRASH_KEEP_DAYS } from './trash';
import {
  WATCH_SAME_OUTING_SHARE, coveredShare, mostCoveringPhone, recordedSpans, spansOverlap, type WatchMemorySpan, type WatchSourceSpan,
} from './watchIntake';

/**
 * « Prendre celle de la montre » (lot 341, décision du 24/12), côté pur : le téléphone s'est éteint en route, la montre a
 * continué. La session du téléphone reste, comme toujours, mais Tracker le dit et propose de mettre celle de la montre à
 * sa place. Quand le proposer, ce qui passe d'une fiche à l'autre, et les phrases ; le geste est dans
 * `hooks/sessionLibrary/watchTake.ts`.
 */

/** La montre a au moins ce temps de plus que le téléphone, en secondes, pour qu'on propose sa session. */
export const WATCH_EXTRA_S = 600;

/** Temps que seul le téléphone a, en secondes, à partir duquel la question le dit. */
const PHONE_LOST_S = 60;

/** Une sortie dont la montre a plus que le téléphone. */
export interface WatchOffer<T> {
  /** Temps de la montre avant la première et après la dernière session du téléphone qu'elle touche, en secondes. */
  extraS: number;
  /** Les sessions du téléphone à remplacer, celle que la montre recouvre le plus d'abord ; jamais vide. */
  replaced: T[];
}

/**
 * Ce que la montre a de plus que le téléphone sur cette sortie, si cela dépasse `minExtraS` ; `null` sinon. Un départ
 * manqué par le téléphone compte ; un trou entre deux de ses sessions, non. Seules partent les sessions du téléphone que
 * la montre couvre au moins à moitié : s'il n'y en a pas, il n'y a rien à échanger. Une session de la mémoire au début
 * de cette trace : celle de la montre y est déjà.
 */
export const watchOfferOf = <T extends WatchSourceSpan>(
  span: WatchMemorySpan, sessions: readonly T[], minExtraS = WATCH_EXTRA_S,
): WatchOffer<T> | null => {
  if (sessions.some((s) => Math.round(s.startMs) === Math.round(span.startMs))) return null;
  const touched = recordedSpans(sessions).filter((s) => spansOverlap(span, s));
  const replaced = touched.filter((s) => coveredShare(s, [span]) >= WATCH_SAME_OUTING_SHARE);
  const main = mostCoveringPhone(span, replaced);
  if (!main) return null;
  const before = Math.max(0, Math.min(...touched.map((s) => s.startMs)) - span.startMs);
  const after = Math.max(0, span.endMs - Math.max(...touched.map((s) => s.endMs)));
  const extraS = (before + after) / 1000;
  return extraS > minExtraS ? { extraS, replaced: [main, ...replaced.filter((s) => s !== main)] } : null;
};

/** « La montre a 50 min de plus que le téléphone. » */
export const watchExtraText = (extraS: number): string => `La montre a ${roughDuration(extraS)} de plus que le téléphone.`;

/** Une sortie à proposer dans un bandeau. */
export interface WatchOfferNotice {
  span: WatchMemorySpan;
  extraS: number;
}

/**
 * Le bandeau d'un branchement ou d'un retrait, `text`, avec ce que la montre a de plus. `outings` : le nombre de sorties
 * communes dont il parle. Une seule, et c'est elle : la phrase et le bouton y sont ajoutés. Plusieurs : on ne saurait pas de
 * laquelle il s'agit, chacune a son bandeau, daté.
 */
export const withWatchOffers = (
  text: string, outings: number, offers: readonly WatchOfferNotice[],
): { text: string; takeWatch?: WatchMemorySpan }[] => {
  if (outings === 1 && offers.length === 1) return [{ text: `${text} ${watchExtraText(offers[0].extraS)}`, takeWatch: offers[0].span }];
  return [
    { text },
    ...offers.map(({ span, extraS }) => ({
      text: `${formatSessionDate(span.startMs)} : ${watchExtraText(extraS).replace(/^La/, 'la')}`, takeWatch: span,
    })),
  ];
};

/**
 * Dates de ce que l'utilisateur a saisi puis effacé (nom, notes, vent…), absent de toutes ces sessions : la nouvelle les
 * reçoit, pour que l'ancienne session de la montre, encore à la corbeille, ne le ramène pas (`settleReturnedTrash`).
 */
const clearedEdits = (phones: readonly SessionRecord[]): RecordEditTimes =>
  Object.fromEntries(phones.flatMap((p) => Object.entries(p.editedAt ?? {})).filter(([path]) => {
    const [top, field] = path.split('.');
    if (top === 'name' || top === 'notes') return phones.every((p) => p[top] === null);
    return top === 'analysis' && field !== undefined && phones.every((p) => (p.analysis?.[field as keyof SessionAnalysis] ?? null) === null);
  }));

/** Réglages de la session qui disent le matériel du jour, pas la trace : ils passent de l'une à l'autre. */
const GEAR_SETTINGS = ['foil', 'bikeWeightKg', 'loadKg'] as const satisfies readonly (keyof SessionAnalysis)[];

/** Du début de la première phase d'une séance à la fin de la dernière. */
const seriesSpan = ({ laps }: IntervalSeries): WatchMemorySpan => ({ startMs: laps[0].startMs, endMs: laps[laps.length - 1].endMs });

/**
 * Séances de la session de la montre (élément 355) : celles de son fichier, bornées à sa trace, et celles du téléphone que le
 * timer de la montre n'a pas vues, dans l'ordre du temps. Deux séances qui se chevauchent sont le même timer : celle de la
 * montre, dont la trace est la plus longue, l'emporte ; elle se compare entière, avant d'être bornée.
 */
const takenIntervals = (phones: readonly SessionRecord[], { intervals, startMs, endMs }: WatchTimers): IntervalSeries[] => {
  const kept = intervals.filter((series) => intervalsWithin([series], { startMs, endMs }).length > 0);
  const own = phones.flatMap((p) => p.intervals ?? []).filter((series) => !kept.some((w) => spansOverlap(seriesSpan(w), seriesSpan(series))));
  return [...intervalsWithin(kept, { startMs, endMs }), ...own].sort((a, b) => seriesSpan(a).startMs - seriesSpan(b).startMs);
};

/** Les séances du fichier de la montre, pas encore bornées (`watchIntervalsOf`), et le début et la fin de sa trace. */
export interface WatchTimers extends WatchMemorySpan {
  intervals: IntervalSeries[];
}

/**
 * Ce que la session de la montre reçoit en entrant dans la mémoire des sessions du téléphone qu'elle remplace (`phones`,
 * la plus couverte d'abord) et que le report de la saisie (`missingEdits`) ne porte pas : calcul, activité et matériel de
 * la première, séances, repères et test de toutes. Seuil et allure, réglés sur l'autre trace, ne passent pas. `watch` :
 * les séances de son fichier (`takenIntervals`).
 */
export const watchTakeOptions = (
  phones: readonly SessionRecord[], watch: WatchTimers | null = null,
): Pick<NewRecordOptions, 'activityId' | 'intervals' | 'marks' | 'test' | 'analysis' | 'editedAt'> & { sport: SportType | null } => {
  const [main] = phones;
  const intervals = watch?.intervals.length ? takenIntervals(phones, watch) : phones.flatMap((p) => p.intervals ?? []);
  const marks = phones.flatMap((p) => p.marks ?? []).sort((a, b) => a.timeMs - b.timeMs);
  const test = phones.find((p) => p.test)?.test;
  const cleared = clearedEdits(phones);
  const gear = Object.fromEntries(GEAR_SETTINGS.flatMap((key) => {
    const value = main.analysis?.[key] ?? null;
    return value === null ? [] : [[key, value]];
  })) as NewRecordOptions['analysis'] & object;
  return {
    sport: main.sport,
    ...(main.activityId !== null ? { activityId: main.activityId } : {}),
    ...(intervals.length > 0 ? { intervals } : {}),
    ...(marks.length > 0 ? { marks } : {}),
    ...(test ? { test } : {}),
    ...(Object.keys(gear).length > 0 ? { analysis: gear } : {}),
    ...(Object.keys(cleared).length > 0 ? { editedAt: cleared } : {}),
  };
};

/** Une session du téléphone à remplacer, et si ses capteurs sont dans la mémoire. */
export interface ReplacedPhone {
  record: SessionRecord;
  motion: boolean;
}

/** « Les sauts et le pumping, mesurés par le téléphone, n'y seront pas. » ; `null` si ces sessions n'ont rien de tel. */
const sensorsLostText = (phones: readonly ReplacedPhone[]): string | null => {
  const has = (measured: (phone: ReplacedPhone, sport: SportType) => boolean): boolean =>
    phones.some((phone) => phone.record.sport !== null && measured(phone, phone.record.sport));
  const jumps = has(({ record, motion }, sport) =>
    (record.jumps?.jumps.length ?? 0) > 0 || (motion && getSportProfile(sport).jumps !== null && record.jumps?.measured !== false));
  const pumping = has(({ motion }, sport) => motion && getSportProfile(sport).pump !== null);
  if (jumps && pumping) return 'Les sauts et le pumping, mesurés par le téléphone, n\'y seront pas.';
  if (jumps) return 'Les sauts, mesurés par le téléphone, n\'y seront pas.';
  return pumping ? 'Le pumping, mesuré par le téléphone, n\'y sera pas.' : null;
};

/** Vrai si plusieurs de ces sessions ont chacune leur nom, ou chacune leurs notes : tout ne tient pas sur une seule. */
const typedTwice = (records: readonly SessionRecord[]): boolean =>
  new Set(records.flatMap(({ name }) => (name === null ? [] : [name]))).size > 1 || records.filter(({ notes }) => notes !== null).length > 1;

/** La question posée avant l'échange : ce qui passe, ce qui se perd, et où va la session du téléphone. */
export const watchTakeQuestion = (span: WatchMemorySpan, phones: readonly ReplacedPhone[]): string => {
  const many = phones.length > 1;
  const durations = phones.map(({ record: { summary } }) => summary.endMs - summary.startMs);
  const phoneMs = durations.reduce((sum, ms) => sum + ms, 0);
  const lostS = phones.reduce((sum, { record: { summary } }, k) => sum + durations[k] * (1 - coveredShare(summary, [span])), 0) / 1000;
  const [{ record: main }] = phones;
  const family = main.sport === null ? null : sportFamily(main.sport);
  const direction = family === 'voile' ? 'le vent, ' : family === 'surf' ? 'le sens des vagues, ' : '';
  return [
    `Prendre la session de la montre (${formatDuration(span.endMs - span.startMs)}) à la place ${
      many ? `des ${phones.length} sessions` : 'de celle'} du téléphone (${formatDuration(phoneMs)}) ?`,
    `Le nom, les notes, ${direction}les repères et les séances passent sur elle.`,
    ...(typedTwice(phones.map((phone) => phone.record))
      ? [`Là où vos saisies diffèrent, celles de la session de ${formatDuration(durations[0])} passent, les autres restent avec leur session.`] : []),
    ...(lostS >= PHONE_LOST_S ? [`${roughDuration(lostS)} que seul le téléphone a enregistrées n'y seront pas.`] : []),
    ...[sensorsLostText(phones)].filter((text) => text !== null),
    `${many ? 'Celles du téléphone restent' : 'Celle du téléphone reste'} ${TRASH_KEEP_DAYS} jours dans la corbeille.`,
  ].join(' ');
};
