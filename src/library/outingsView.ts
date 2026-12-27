import type { Activity } from '../core/activities';
import { plural } from '../core/basics';
import { isTrackPosition } from '../core/geo';
import { SPORT_FAMILIES, hasPositions, sportFamily, type SportFamily } from '../core/sportProfiles';
import type { LatLon } from '../core/types';
import { CHART_PERIODS, type ChartRange } from './activityChart';
import { OUTING_PLACE_DEFAULTS, outingPlaces, type OutingPlaceOptions, type OutingStart } from './outingPlaces';
import { recentActivities, type RecentActivity } from './recentActivities';
import type { LibrarySession } from './record';
import { sessionDisplayName } from './sessionName';
import { inBounds, statsPeriodBounds } from './stats';

/**
 * Ce que la carte des sorties montre (lot 345) : sorties de la bibliothèque,
 * filtres par famille et par période, comptes, et sorties sans trace. Pur,
 * tiré des fiches seules.
 */

/** Nom de la page, de sa tuile et du retour d'une analyse ouverte de là. */
export const OUTINGS_MAP_TITLE = 'Carte des sorties';

/** Nom de la liste des sorties sans trace (« Les voir »). */
export const TRACELESS_TITLE = 'Sorties sans trace';

/** Une sortie de la carte ; `start` `null` : sans trace. */
export interface Outing<S> extends Omit<OutingStart, 'start'> {
  session: S;
  activity: Activity;
  family: SportFamily;
  start: LatLon | null;
}

/** Une sortie qui a une trace. */
export type TracedOuting<S> = Outing<S> & { start: LatLon };

type OutingSession = Pick<LibrarySession, 'file' | 'record'>;

/** Nom montré d'une sortie (fiche, menu, listes) ; à défaut, celui de son activité. */
export const outingName = ({ session, activity }: Pick<Outing<OutingSession>, 'session' | 'activity'>): string =>
  sessionDisplayName(session.record, activity.name) ?? activity.name;

/** Départ d'une sortie d'après sa fiche ; `null` pour une séance sans GPS (muscu, nuit) ou dont le départ manque. */
export const outingStart = ({ record }: OutingSession): LatLon | null => {
  const { start } = record.summary;
  if (record.sport === null || !hasPositions(record.sport) || !start) return null;
  return isTrackPosition(start.lat, start.lon) ? start : null;
};

/**
 * Sorties de la bibliothèque, de la plus récente à la plus ancienne : classées, d'une activité et d'une famille
 * visibles, comme les activités récentes (`recentActivities`).
 */
export const outingsOf = <S extends OutingSession>(sessions: readonly S[], activities: Activity[], isShown: (activity: Activity) => boolean): Outing<S>[] =>
  recentActivities<S, never>(sessions, [], activities, isShown, Infinity).flatMap((entry) => (entry.kind === 'session' ? [{
    session: entry.session,
    activity: entry.activity,
    family: sportFamily(entry.activity.base),
    file: entry.session.file,
    startMs: entry.atMs,
    start: outingStart(entry.session),
    placeName: entry.session.record.place?.name ?? null,
  }] : []));

const NO_FILES: ReadonlySet<string> = new Set();

/** Une sortie a-t-elle une trace ? `empty` : fichiers dont le GPX, lu, n'en a pas malgré leur fiche. */
export const isTraced = <S>(outing: Outing<S>, empty: ReadonlySet<string> = NO_FILES): outing is TracedOuting<S> =>
  outing.start !== null && !empty.has(outing.file);

/** Sorties en lignes des activités récentes, dans leur ordre. */
export const outingEntries = <S>(outings: readonly Outing<S>[]): (RecentActivity<S, never> & { kind: 'session' })[] =>
  outings.map(({ session, activity, startMs }) => ({ kind: 'session', session, activity, atMs: startMs }));

/** Lecture des GPX qui manquent, celles gardées non comptées ; `paused` : un enregistrement tourne. */
export interface OutingsReading {
  done: number;
  total: number;
  paused: boolean;
}

/** Ce que disent la carte, sa liste et la page d'une sélection pendant la lecture. */
export const outingsReadingText = ({ done, total, paused }: OutingsReading): string =>
  `Lecture des sorties${paused ? " en pause pendant l'enregistrement" : ''} : ${done} sur ${total}`;

/** Sorties sans trace (« Les voir »), en lignes des activités récentes, de la plus récente à la plus ancienne. */
export const tracelessActivities = <S extends OutingSession>(
  sessions: readonly S[], activities: Activity[], isShown: (activity: Activity) => boolean, empty: ReadonlySet<string> = NO_FILES
): RecentActivity<S, never>[] =>
  outingEntries(outingsOf(sessions, activities, isShown).filter((outing) => !isTraced(outing, empty)));

/** Périodes de la carte : celles du Profil, « 30 j » en court pour le panneau d'un ordinateur. */
export const outingPeriods = (short: boolean): { key: ChartRange; label: string }[] =>
  [
    ...CHART_PERIODS.map(({ id, label }) => ({ key: id, label: short ? label.replace('jours', 'j') : label })),
    { key: 'tout' as const, label: 'Depuis le début' },
  ].map(({ key, label }) => ({ key, label: label.replace(/ /g, '\u00a0').replace('Depuis\u00a0', 'Depuis ') }));

/** Filtres de la carte : familles éteintes et période. */
export interface OutingFilters {
  off: readonly SportFamily[];
  period: ChartRange;
}

export const OUTING_FILTERS_DEFAULT: OutingFilters = { off: [], period: 'tout' };

export interface OutingsView<S> {
  /** Sorties montrées, de la plus récente à la plus ancienne. */
  shown: TracedOuting<S>[];
  /** Sorties de chaque famille dans la période, qu'elle soit allumée ou non. */
  counts: Record<SportFamily, number>;
}

/** Sorties que les filtres laissent, et compte de chaque famille. */
export const outingsView = <S>(traced: readonly TracedOuting<S>[], { off, period }: OutingFilters, nowMs: number): OutingsView<S> => {
  const bounds = statsPeriodBounds(period, nowMs);
  const inPeriod = traced.filter((outing) => inBounds(outing.startMs, bounds));
  const counts = Object.fromEntries(SPORT_FAMILIES.map((family) => [family, 0])) as Record<SportFamily, number>;
  for (const { family } of inPeriod) counts[family]++;
  return { shown: inPeriod.filter(({ family }) => !off.includes(family)), counts };
};

/**
 * Pastilles d'endroits qui tiennent, avec la dernière (« Tout voir », de largeur `last`), en `rows` rangées de `width`
 * pixels espacées de `gap`, dans leur ordre. Aucune si rien ne se mesure encore.
 */
export const chipsThatFit = (widths: readonly number[], last: number, width: number, gap: number, rows: number): number => {
  /** Rangées qu'occupent ces pastilles, posées à la suite. */
  const rowsOf = (chips: readonly number[]): number => {
    let count = 1;
    let used = 0;
    for (const chip of chips) {
      const next = used === 0 ? chip : used + gap + chip;
      if (used > 0 && next > width) {
        count++;
        used = chip;
      } else used = next;
    }
    return count;
  };
  let n = width > 0 ? widths.length : 0;
  while (n > 0 && rowsOf([...widths.slice(0, n), last]) > rows) n--;
  return n;
};

/** Compte de la tuile du Profil : toutes les sorties, sans trace comprises, et leurs endroits. Aucun GPX lu. */
export const outingsTotals = (
  sessions: readonly OutingSession[], activities: Activity[], isShown: (activity: Activity) => boolean,
  options: OutingPlaceOptions = OUTING_PLACE_DEFAULTS
): { outings: number; places: number } => {
  const outings = outingsOf(sessions, activities, isShown);
  return { outings: outings.length, places: outingPlaces(outings.filter((outing) => isTraced(outing)), options).length };
};

/** « 318 sorties, 4 endroits » ; sans endroit, les sorties seules, et rien sans sortie. */
export const outingsTotalsText = ({ outings, places }: { outings: number; places: number }): string =>
  outings === 0 ? '' : places === 0 ? plural(outings, 'sortie') : `${plural(outings, 'sortie')}, ${plural(places, 'endroit')}`;
