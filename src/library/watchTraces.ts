import { isFiniteNumber, isObject, parseJson, stringifyJson } from '../core/basics';
import { WATCH_DIR } from '../core/folderNames';
import { WATCH_DISTANCE_TAG, WATCH_INTERVALS_TAG, unescapeXml } from '../core/xml';
import { readIntervalSeries, type IntervalSeries } from '../recording/intervalTimer';
import { TRASH_KEEP_MS } from './trash';
import type { WatchMemorySpan } from './watchIntake';

/**
 * Traces de la montre des sorties que le téléphone a enregistrées aussi (lot 296) : la session est celle du téléphone,
 * la trace de la montre est gardée à côté, pour comparer. Pur ; les gestes sur le dossier sont dans
 * `hooks/sessionLibrary/watchTraces.ts`.
 *
 *     montre/                          dans la mémoire de l'ordinateur seul : la synchronisation l'ignore
 *       <début>-<fin>.gpx-montre       le GPX de la montre, début et fin en millisecondes
 *       suivi.json                     ce qui reste à faire de ces traces (`WatchTraceLog`)
 *
 * Aucune référence dans les fiches : une trace est celle des sessions dont l'heure la recouvre (`watchTracesOf`). Son
 * extension n'est pas `.gpx` : « Ajouter les sessions d'un dossier » prend tous les `.gpx` d'une mémoire recopiée,
 * sous-dossiers compris, et un ancien programme en ferait une session de plus. Une trace n'en redevient jamais une.
 */

/** Extension d'une trace de la montre ; `-montre` retiré, c'est un GPX ordinaire. */
const TRACE_SUFFIX = '.gpx-montre';

/** Une trace rangée : son nom dans `montre/`, son début et sa fin. */
export interface WatchTrace extends WatchMemorySpan {
  name: string;
}

const TRACE_NAME = /^(\d{1,15})-(\d{1,15})\.gpx-montre$/;

export const watchTraceName = ({ startMs, endMs }: WatchMemorySpan): string => `${Math.round(startMs)}-${Math.round(endMs)}${TRACE_SUFFIX}`;

export const watchTracePath = (name: string): string => `${WATCH_DIR}/${name}`;

/** Le début et la fin que dit le nom d'une trace ; `null` pour tout autre fichier. */
export const readWatchTraceName = (name: string): WatchTrace | null => {
  const m = TRACE_NAME.exec(name);
  if (!m) return null;
  const [startMs, endMs] = [Number(m[1]), Number(m[2])];
  return endMs >= startMs ? { name, startMs, endMs } : null;
};

/** Les traces du listage de `montre/`. */
export const watchTracesIn = (listing: readonly { name: string; kind: 'file' | 'directory' }[]): WatchTrace[] =>
  listing.flatMap((e) => (e.kind === 'file' ? readWatchTraceName(e.name) ?? [] : []));

/** Les traces d'une session : celles que son heure recouvre. Une même trace peut valoir pour deux sessions du téléphone. */
export const watchTracesOf = <T extends WatchMemorySpan>(session: WatchMemorySpan, traces: readonly T[]): T[] =>
  traces.filter((t) => session.startMs <= t.endMs && t.startMs <= session.endMs);

/** Les traces rangées de ce même enregistrement de la montre : même début, et une fin au moins aussi tardive. */
export const sameWatchTraces = <T extends WatchMemorySpan>(span: WatchMemorySpan, traces: readonly T[]): T[] =>
  traces.filter((t) => t.startMs === Math.round(span.startMs) && t.endMs >= Math.round(span.endMs));

const WATCH_DISTANCE = new RegExp(`<${WATCH_DISTANCE_TAG}(?: [^<>]*)?>(\\d+(?:\\.\\d+)?)</${WATCH_DISTANCE_TAG}>`);

/**
 * Distance que la montre affichait au poignet, en mètres, écrite dans le GPX à la conversion de son FIT
 * (`GpxMeta.watchDistanceM`) ; `null` sans elle : trace d'avant le lot 296, ou FIT qui ne la dit pas. Pour la comparaison
 * seule, jamais la distance d'une analyse. Cherchée avant les points, où elle est écrite.
 */
export const watchDistanceOf = (gpx: string): number | null => {
  const points = gpx.indexOf('<trkseg');
  const found = WATCH_DISTANCE.exec(points < 0 ? gpx : gpx.slice(0, points));
  return found ? Number(found[1]) : null;
};

const WATCH_INTERVALS = new RegExp(`<${WATCH_INTERVALS_TAG}(?: [^<>]*)?>([^<>]*)</${WATCH_INTERVALS_TAG}>`);

/**
 * Répétitions de fractionné du fichier de la montre, écrites dans le GPX à la conversion de son FIT
 * (`GpxMeta.watchIntervals`, élément 355), à borner à la trace qui les reçoit (`intervalsWithin`) ; vide sans elles, ou si
 * elles ne se lisent pas. Cherchées avant les points.
 */
export const watchIntervalsOf = (gpx: string): IntervalSeries[] => {
  const points = gpx.indexOf('<trkseg');
  const found = WATCH_INTERVALS.exec(points < 0 ? gpx : gpx.slice(0, points));
  return found ? readIntervalSeries(parseJson(unescapeXml(found[1]))) ?? [] : [];
};

const pointCount = (gpx: string): number => gpx.split('<trkpt').length - 1;

/**
 * Vrai si la trace rangée (`filed`, `null` : absente) vaut celle qu'on rangerait : identique, plus de points, ou autant
 * et elle seule a la distance de la montre ou ses répétitions (la même sortie, reprise d'un GPX converti avant qu'on les garde).
 */
export const keepsFiledTrace = (filed: string | null, gpx: string): boolean => {
  if (filed === null || filed === gpx) return filed !== null;
  const more = pointCount(filed) - pointCount(gpx);
  if (more !== 0) return more > 0;
  return (watchDistanceOf(filed) !== null && watchDistanceOf(gpx) === null) || (watchIntervalsOf(filed).length > 0 && watchIntervalsOf(gpx).length === 0);
};

// --- Suivi : ce qui reste à lire de la corbeille d'avant, et depuis quand une trace n'a plus de session ---

export const WATCH_TRACE_LOG_FILE = 'suivi.json';
export const WATCH_TRACE_LOG_PATH = watchTracePath(WATCH_TRACE_LOG_FILE);
const LOG_FORMAT = 'tracker-montre';
const LOG_VERSION = 1;

export interface WatchTraceLog {
  /**
   * Reprise de la corbeille d'avant le lot 296 : les sous-dossiers de ses sessions pas encore lues, arrêtés au premier
   * passage, `[]` s'il n'y en avait pas. Une session supprimée ensuite n'en est jamais. `null` : rien d'arrêté encore.
   */
  trashLeft: string[] | null;
  /** Traces qu'aucune session ne recouvre plus, par nom, et l'instant où on l'a vu la première fois. */
  alone: Record<string, number>;
}

/**
 * Suivi lu dans son texte. Absent ou abîmé : neuf (tout se refait sans dommage, les décomptes repartent de zéro) ;
 * d'une version plus récente : `null`, à ne pas réécrire.
 */
export const parseWatchTraceLog = (text: string | null): WatchTraceLog | null => {
  const value = text === null ? null : parseJson(text);
  if (!isObject(value) || value.format !== LOG_FORMAT || !isFiniteNumber(value.version)) return { trashLeft: null, alone: {} };
  if (value.version > LOG_VERSION) return null;
  const alone = Object.entries(isObject(value.seules) ? value.seules : {}).filter((e): e is [string, number] => isFiniteNumber(e[1]));
  const left = Array.isArray(value.corbeilleALire) ? value.corbeilleALire.filter((dir): dir is string => typeof dir === 'string') : null;
  return { trashLeft: left, alone: Object.fromEntries(alone) };
};

export const serializeWatchTraceLog = ({ trashLeft, alone }: WatchTraceLog): string =>
  `${stringifyJson({ format: LOG_FORMAT, version: LOG_VERSION, corbeilleALire: trashLeft, seules: alone })}\n`;

/** Une trace reste tant qu'une session la recouvre, puis le temps d'une corbeille. */
export const WATCH_TRACE_KEEP_MS = TRASH_KEEP_MS;

/**
 * Ce que devient chaque trace à `nowMs`. `sessions` : début et fin de toutes les sessions, de la mémoire et de la
 * corbeille. Une trace qu'aucune ne recouvre est notée (`alone`), et effacée `keepMs` après la première fois ; une
 * session revenue annule le décompte. Une date dans le futur (horloge reculée) attend, comme à la corbeille.
 */
export const watchTracePurge = (
  traces: readonly WatchTrace[], sessions: readonly WatchMemorySpan[], { alone }: WatchTraceLog, nowMs: number, keepMs: number = WATCH_TRACE_KEEP_MS,
): { remove: string[]; alone: Record<string, number> } => {
  const held = new Set(sessions.flatMap((s) => watchTracesOf(s, traces)).map((t) => t.name));
  const remove: string[] = [];
  const next: Record<string, number> = {};
  for (const { name } of traces) {
    if (held.has(name)) continue;
    const since = Object.hasOwn(alone, name) ? alone[name] : nowMs;
    if (nowMs - since > keepMs) remove.push(name);
    else next[name] = since;
  }
  return { remove, alone: next };
};
