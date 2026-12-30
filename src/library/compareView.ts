import type { Activity } from '../core/activities';
import { plural } from '../core/basics';
import { dayMonthLong, shortDate, startOfDay, timeOfDayShort } from '../core/calendar';
import type { CompareFamily } from '../core/parentPage';
import type { CompareProfile } from '../core/pathMatch';
import { trainingKind } from '../core/sportProfiles';
import { DISTANCE_UNIT_SYMBOL, formatDecimal, formatDistance, formatShortDuration, shownGap, toDisplayDistance, type DistanceUnit } from '../core/units';
import { compareRules } from './comparePath';
import { gapKind, type CompareSection, type GapKind } from './compareTable';
import type { StatSession } from './stats';

/**
 * Comparaison des sorties mise en mots pour l'écran (élément 388), pur : sorties qui se comparent, celles cochées, dates
 * des colonnes, sections, écarts.
 */

/** Sorties cochées au plus : quatre à la fois, celle de départ comprise (décision du 30/12). */
export const COMPARED_MAX = 3;

/** Une sortie de la comparaison, d'après sa fiche. */
export interface CompareOuting {
  file: string;
  startMs: number;
  /** Du premier au dernier point, arrêts compris, comme le temps d'une section. */
  durationS: number;
  distanceM: number;
  gainM: number | null;
  avgBpm: number | null;
  activity: Activity;
  /** Nom de l'activité, minuscule en tête comme dans une phrase. */
  activityName: string;
  /** Étiquette d'un entraînement, qui passe par les mêmes chemins sans être une sortie ordinaire. */
  tag: 'fractionné' | 'test' | null;
  rules: CompareProfile;
}

/** « Course » devient « course » ; un sigle (« VTT ») reste tel quel. */
const inSentence = (name: string): string =>
  (name.slice(1) === name.slice(1).toLocaleLowerCase('fr') ? name.charAt(0).toLocaleLowerCase('fr') + name.slice(1) : name);

/** Sorties qui se comparent, à pied ou à vélo, fractionnés et tests compris, de la plus récente à la plus ancienne. */
export const compareOutings = (sessions: readonly StatSession[], activityById: ReadonlyMap<string, Activity>, family: CompareFamily): CompareOuting[] =>
  sessions
    .flatMap((s): CompareOuting[] => {
      const activity = activityById.get(s.activityId);
      const rules = activity ? compareRules(activity.base) : null;
      if (!activity || !rules || !s.positions || s.treatment !== family) return [];
      const kind = trainingKind(activity.base);
      return [{
        file: s.file,
        startMs: s.startMs,
        durationS: (s.endMs - s.startMs) / 1000,
        distanceM: s.distanceM,
        gainM: s.elevationGainM,
        avgBpm: s.heartRate?.avgBpm ?? null,
        activity,
        activityName: inSentence(activity.name),
        tag: kind === 'fractionne' ? 'fractionné' : kind === 'tests' ? 'test' : null,
        rules,
      }];
    })
    .sort((a, b) => b.startMs - a.startMs);

/** Sorties cochées parmi les voisines, dans l'ordre de celles-ci. */
export const comparedFiles = (neighbours: readonly string[], others: readonly string[]): string[] =>
  neighbours.filter((file) => others.includes(file)).slice(0, COMPARED_MAX);

/**
 * Coches à montrer : tant que des voisines sont encore attendues (`awaited`), celles qui manquent restent cochées et
 * comptent ; ensuite, une sortie qui n'est pas une voisine ne l'est plus.
 */
export const keptChecks = (neighbours: readonly string[], others: readonly string[], awaited: boolean): readonly string[] =>
  (awaited ? others : others.filter((file) => neighbours.includes(file))).slice(0, COMPARED_MAX);

/** Ce qu'une voisine a de commun, et son étiquette si le nom de son activité ne la dit pas : « 7,2 km en commun · fractionné ». */
export const sharedText = (sharedM: number, { tag, activityName }: Pick<CompareOuting, 'tag' | 'activityName'>, unit: DistanceUnit): string =>
  `${tableDistance(sharedM, unit)} en commun${tag && !activityName.toLocaleLowerCase('fr').includes(tag) ? ` · ${tag}` : ''}`;

const yearOf = (ms: number): number => new Date(ms).getFullYear();

/** En-tête d'une colonne : le jour, et ce qui le distingue quand il ne suffit pas. */
export interface ColumnDate {
  day: string;
  /** Année passée, heure de deux sorties du même jour ; `null` : rien à ajouter. */
  detail: string | null;
}

export const columnDates = (starts: readonly number[], nowMs: number): ColumnDate[] =>
  starts.map((ms) => {
    const twice = starts.filter((other) => startOfDay(other) === startOfDay(ms)).length > 1;
    const detail = [...(yearOf(ms) === yearOf(nowMs) ? [] : [String(yearOf(ms))]), ...(twice ? [timeOfDayShort(ms)] : [])];
    return { day: shortDate(ms), detail: detail.length > 0 ? detail.join(', ') : null };
  });

/** Distance d'un tableau : une décimale, dans l'unité de l'activité. */
export const tableDistance = (m: number, unit: DistanceUnit): string => formatDistance(m, unit, 1);

/** Nom d'une section : sa montée, sinon sa longueur. */
export const sectionName = ({ climb, gainM, fromM, toM }: CompareSection, unit: DistanceUnit): string =>
  (climb && gainM !== null ? `Montée, +${Math.round(gainM)} m` : tableDistance(toM - fromM, unit));

/** Où elle est sur la sortie de départ : « du km 1,4 à 2,3 ». */
export const sectionPlace = ({ fromM, toM }: CompareSection, unit: DistanceUnit): string => {
  const [from, to] = [fromM, toM].map((m) => formatDecimal(toDisplayDistance(m, unit)));
  return unit === 'km' ? `du km ${from} à ${to}` : `de ${from} à ${to} ${DISTANCE_UNIT_SYMBOL[unit]}`;
};

/** Écart d'un temps à celui de la sortie de départ, tombant juste avec les deux temps affichés. */
export const timeGap = (clockS: number, baseS: number, rules: CompareProfile): { kind: GapKind; text: string } => {
  const deltaS = shownGap(clockS, baseS, 0);
  const kind = gapKind(deltaS, rules);
  return { kind, text: kind === 'same' ? 'pareil' : `${deltaS < 0 ? '−' : '+'}${formatShortDuration(Math.abs(deltaS))}` };
};

/** Pied du tableau : face à qui, et ce que les autres n'ont pas fait (rien à dire sous une décimale). */
export const tableNote = (startMs: number, aloneM: number, unit: DistanceUnit): string => {
  const alone = tableDistance(aloneM, unit);
  const reference = `Écarts face au ${dayMonthLong(startMs)}.`;
  return alone === tableDistance(0, unit) ? reference : `${reference} ${alone} de cette sortie ne sont dans aucune des autres.`;
};

/** Fiches de sorties encore attendues : relecture du dossier, import ou synchronisation, GPX sans fiche. Un résumé à refaire n'en est pas. */
export const outingsArriving = ({ scanning, importing, refreshing }: {
  scanning: { creating: { done: number; total: number } } | null;
  importing: boolean;
  refreshing: boolean;
}): boolean => importing || (scanning ? scanning.creating.done < scanning.creating.total : refreshing);

/** Ce que la recherche des voisines attend encore ; `null` : plus rien, son compte est le bon. */
export type Awaited = { from: 'recording'; missing: number } | { from: 'reading' } | null;

/** Où en est la recherche des voisines d'une sortie. */
export type ComparisonStage =
  /** Mémoire ou traces gardées en lecture, voisines en recherche. */
  | { step: 'searching' }
  /** Mémoire inaccessible : `MemoryStatus` dit pourquoi. */
  | { step: 'closed' }
  /** Pas de sortie de départ, ou elle n'est plus dans la mémoire. */
  | { step: 'lost' }
  /** Son GPX ne donne pas de trace. */
  | { step: 'unreadable' }
  /** `paused` : un enregistrement fait attendre les traces. */
  | { step: 'preparing'; done: number; total: number; paused: boolean }
  /** Des voisines, ou aucune, et alors `awaited` est nul. */
  | { step: 'ready'; awaited: Awaited };

/**
 * Étape de la recherche. « Rien à comparer » (`ready` sans voisine) ne se dit que lorsque plus aucune sortie n'est
 * attendue ; des voisines déjà trouvées se montrent, avec ce qui manque encore.
 */
export const comparisonStage = ({ memory, hasBase, hasPath, found, upToDate, arriving, settled, paused, done, total }: {
  memory: 'opening' | 'ready' | 'closed';
  /** La sortie de départ est dans la mémoire, et sa trace est prête. */
  hasBase: boolean;
  hasPath: boolean;
  /** Voisines de la dernière recherche finie ; `null` : aucune ne l'est. */
  found: number | null;
  /** Cette recherche a porté sur toutes les traces prêtes. */
  upToDate: boolean;
  /** Des fiches manquent encore (`outingsArriving`). */
  arriving: boolean;
  /** État des traces (`useComparePaths`). */
  settled: boolean;
  paused: boolean;
  done: number;
  total: number;
}): ComparisonStage => {
  if (memory === 'opening') return { step: 'searching' };
  if (memory === 'closed') return { step: 'closed' };
  if (!hasBase) return { step: arriving ? 'searching' : 'lost' };
  const missing = total - done;
  const awaited: Awaited = paused && missing > 0 ? { from: 'recording', missing } : arriving || !settled || !upToDate ? { from: 'reading' } : null;
  if (found !== null && (found > 0 || !awaited)) return { step: 'ready', awaited };
  // Des traces prêtes pas encore toutes cherchées : la réponse arrive aussitôt, enregistrement ou non.
  if (awaited?.from === 'recording') return hasPath && !upToDate ? { step: 'searching' } : { step: 'preparing', done, total, paused };
  if (!settled) return missing > 0 ? { step: 'preparing', done, total, paused } : { step: 'searching' };
  return { step: hasPath ? 'searching' : 'unreadable' };
};

/** Réserve à dire sous des voisines quand d'autres peuvent venir. */
export const awaitedText = (awaited: NonNullable<Awaited>): string => (awaited.from === 'recording'
  ? `Il manque ${plural(awaited.missing, 'sortie')} : la préparation reprendra après l'enregistrement en cours.`
  : 'D\'autres sorties sont en cours de lecture.');

/** Aucune voisine : la longueur est celle du calcul. */
export const noNeighbourText = ({ lengths }: CompareProfile): string =>
  `Aucune autre sortie ne suit ces chemins dans le même sens sur ${lengths.neighbourM} m d'affilée.`;

/** « 6 sorties prêtes sur 10. » */
export const preparedText = (done: number, total: number): string => `${plural(done, 'sortie')} ${done > 1 ? 'prêtes' : 'prête'} sur ${total}.`;
