import { isFiniteNumber, isObject, median } from '../core/basics';
import { DAY_MS } from '../core/calendar';
import { EARTH_RADIUS_M } from '../core/geo';
import { toRad } from '../core/angles';
import { SHARE_IMAGE, type ShareView } from '../core/shareImage';
import { simplifyPlane } from '../core/simplify';
import { SPORT_FAMILIES, type SportFamily, type Treatment } from '../core/sportProfiles';
import { worldLine } from './outingHit';
import { decodeOutingTrack, encodeOutingTrack, isEncodedTrack, type EncodedTrack, type OutingTrack } from './outingTrack';

/**
 * Carte des activités du Profil (élément 381) : l'endroit où les sorties se
 * recoupent le plus, et trois d'entre elles à y dessiner, un peu de chaque
 * activité. Calculs purs, faits de temps en temps dans le worker des traces
 * (`profileMapFrames`), document gardé sur l'appareil, et cadrage de l'image.
 *
 * Les positions sont dans le plan des tuiles, en pixels du monde au zoom 0
 * (`worldPx`) ; les longueurs y passent des mètres par la latitude médiane des
 * départs. Le nombre de traces ne grossit pas avec la bibliothèque.
 */

/** Les deux cadres : `debout`, contre le bord gauche sur ordinateur ; `couchee`, en bas de page. */
export type ProfileMapShape = 'debout' | 'couchee';

export const PROFILE_MAP_SHAPES: readonly ProfileMapShape[] = ['debout', 'couchee'];

export interface ProfileMapFrameOptions {
  /** Zone cherchée, en mètres. */
  widthM: number;
  heightM: number;
  /** Largeur gardée des traces, en hauteurs de zone : au-delà, aucune image ne va. */
  keptRatio: number;
}

export interface ProfileMapOptions {
  /** Côté d'une cellule : une sortie y compte une fois. */
  cellM: number;
  /**
   * Au-delà, deux points qui se suivent ne sont pas reliés (trou de trace). Plus que la diagonale d'une zone : une trace
   * réduite ne garde que les deux bouts d'une ligne droite, et un long bord pris pour un trou en sortirait la sortie.
   */
  maxSegmentM: number;
  /** La zone se cherche par pas d'un `blocks`-ième de sa largeur et de sa hauteur. */
  blocks: number;
  frames: Record<ProfileMapShape, ProfileMapFrameOptions>;
  /** Traces dessinées. */
  tracks: number;
  /** Cases dans la largeur de la zone, pour juger de ce qu'une trace couvre. */
  coverColumns: number;
  /** Cases sous lesquelles une trace est trop petite pour se lire : prise seulement s'il en manque. */
  minCells: number;
  /** Écart au plus entre une trace et son dessin. */
  simplifyM: number;
  /** Attente avant le calcul suivant, et la même tant qu'il manque des traces. */
  refreshMs: number;
  retryMs: number;
}

export const PROFILE_MAP_DEFAULTS: ProfileMapOptions = {
  cellM: 25,
  maxSegmentM: 10_000,
  blocks: 10,
  frames: {
    debout: { widthM: 3400, heightM: 7370, keptRatio: 2 },
    couchee: { widthM: 3700, heightM: 1850, keptRatio: 14 },
  },
  tracks: 3,
  coverColumns: 22,
  minCells: 6,
  simplifyM: 10,
  refreshMs: 30 * DAY_MS,
  retryMs: DAY_MS,
};

/** Une sortie proposée au calcul, avec sa trace réduite. */
export interface ProfileMapSource {
  file: string;
  /** Empreinte de sa trace (`outingFingerprint`). */
  fp: string;
  /** Sa famille : la couleur de son trait, rien d'autre. */
  family: SportFamily;
  /**
   * Sport pratiqué (`sportTreatment`), qui la compte dans la zone et le choix : un fractionné ou un test couru est de la
   * course. Par famille, la course y compterait deux fois et prendrait la place d'un autre sport.
   */
  practice: Treatment;
  activityId: string;
  track: OutingTrack;
}

/** Centre et hauteur de la zone, en pixels du monde au zoom 0 ; la largeur montrée suit celle du cadre. */
export interface ProfileMapZone {
  x: number;
  y: number;
  h: number;
}

export interface ProfileMapTrack {
  file: string;
  fp: string;
  family: SportFamily;
  /** Morceaux de la trace dans l'image, allégés et codés. */
  runs: EncodedTrack[];
}

export interface ProfileMapFrame {
  zone: ProfileMapZone;
  /** La plus représentative d'abord. */
  tracks: ProfileMapTrack[];
}

export type ProfileMapFrames = Record<ProfileMapShape, ProfileMapFrame>;

// --- Calcul ---

/** Sortie projetée. */
interface Line {
  source: ProfileMapSource;
  world: Float64Array;
}

/** Segment entre deux points, en pixels du monde. */
type Visit = (x0: number, y0: number, x1: number, y1: number) => void;

/** Trou de trace : le segment qui finit à la position `i` est plus long que `maxLength`. */
const isGap = (world: Float64Array, i: number, maxLength: number): boolean =>
  (world[i] - world[i - 2]) ** 2 + (world[i + 1] - world[i - 1]) ** 2 > maxLength * maxLength;

/** Chaque segment d'une trace, trous de plus de `maxLength` laissés. */
const eachSegment = (world: Float64Array, maxLength: number, visit: Visit): void => {
  for (let i = 2; i + 1 < world.length; i += 2) {
    if (!isGap(world, i, maxLength)) visit(world[i - 2], world[i - 1], world[i], world[i + 1]);
  }
};

/** Écart entre deux colonnes dans la clé d'une case : plus que les cases de 25 m du tour de la Terre. */
const COLUMN = 2 ** 22;

/**
 * Cases de côté `size` que traverse un segment, l'une après l'autre : les mêmes que le segment soit d'un seul tenant ou
 * coupé en points alignés, donc à 1 Hz comme à 5 Hz.
 */
const addCells = (cells: Set<number>, size: number, x0: number, y0: number, x1: number, y1: number): void => {
  let column = Math.floor(x0 / size);
  let row = Math.floor(y0 / size);
  const steps = Math.abs(Math.floor(x1 / size) - column) + Math.abs(Math.floor(y1 / size) - row);
  const right = x1 > x0;
  const down = y1 > y0;
  const perColumn = size / Math.abs(x1 - x0);
  const perRow = size / Math.abs(y1 - y0);
  /** Part du segment parcourue à la prochaine colonne et à la prochaine rangée. */
  let atColumn = x1 === x0 ? Infinity : ((right ? column + 1 : column) * size - x0) / (x1 - x0);
  let atRow = y1 === y0 ? Infinity : ((down ? row + 1 : row) * size - y0) / (y1 - y0);
  cells.add(column * COLUMN + row);
  for (let i = 0; i < steps; i++) {
    if (atColumn < atRow) {
      column += right ? 1 : -1;
      atColumn += perColumn;
    } else {
      row += down ? 1 : -1;
      atRow += perRow;
    }
    cells.add(column * COLUMN + row);
  }
};

/** Poids d'un sport entier : partagé entre ses sorties, en entiers, pour des sommes exactes. */
const PRACTICE_WEIGHT = 1e6;

/** Sports, dans l'ordre des familles : départage deux sports aussi présents. */
const PRACTICES: readonly Treatment[] = ['voile', 'course', 'velo', 'surf', 'muscu'];

/** Case où des sorties passent, par son centre. */
interface Cell {
  x: number;
  y: number;
  weight: number;
}

/**
 * Cases où deux sorties au moins se recoupent, ou toutes à défaut. Une sortie compte une fois par case, et pèse d'autant
 * moins que son sport en a : le sport le plus pratiqué n'écrase pas les autres.
 */
const sharedCells = (lines: readonly Line[], cell: number, maxLength: number): Cell[] => {
  const practices = new Map<Treatment, number>();
  for (const { source } of lines) practices.set(source.practice, (practices.get(source.practice) ?? 0) + 1);
  const found = new Map<number, { outings: number; weight: number }>();
  for (const { source, world } of lines) {
    const weight = Math.max(1, Math.round(PRACTICE_WEIGHT / practices.get(source.practice)!));
    const cells = new Set<number>();
    eachSegment(world, maxLength, (x0, y0, x1, y1) => addCells(cells, cell, x0, y0, x1, y1));
    for (const key of cells) {
      const known = found.get(key);
      if (known) {
        known.outings++;
        known.weight += weight;
      } else found.set(key, { outings: 1, weight });
    }
  }
  const cellsOf = (least: number): Cell[] => [...found].filter(([, { outings }]) => outings >= least).map(([key, { weight }]) => ({
    x: (Math.floor(key / COLUMN) + 0.5) * cell, y: (key % COLUMN + 0.5) * cell, weight,
  }));
  const shared = cellsOf(2);
  return shared.length > 0 ? shared : cellsOf(1);
};

/** Somme des `count` valeurs qui suivent chaque clé, de `step` en `step` : une fenêtre glissée dans un sens. */
const slideSum = (values: ReadonlyMap<number, number>, count: number, step: number): Map<number, number> => {
  const sums = new Map<number, number>();
  for (const [key, value] of values) {
    for (let i = 0; i < count; i++) sums.set(key - i * step, (sums.get(key - i * step) ?? 0) + value);
  }
  return sums;
};

/**
 * Centre de la zone de `w` × `h` au plus grand total : cherchée par blocs d'un dixième, à égalité la première dans un
 * ordre fixe, puis recentrée sur ce qu'elle contient (rien n'en sort : il y tient).
 */
const bestZone = (cells: readonly Cell[], w: number, h: number, blocks: number): { x: number; y: number } => {
  const blockW = w / blocks;
  const blockH = h / blocks;
  // Décalés de `blocks` : une fenêtre qui commence avant le premier bloc du monde garde une clé positive.
  const columnOf = (c: Cell) => Math.floor(c.x / blockW) + blocks;
  const rowOf = (c: Cell) => Math.floor(c.y / blockH) + blocks;
  const totals = new Map<number, number>();
  for (const c of cells) {
    const key = columnOf(c) * COLUMN + rowOf(c);
    totals.set(key, (totals.get(key) ?? 0) + c.weight);
  }
  let best = { key: 0, weight: -1 };
  for (const [key, weight] of slideSum(slideSum(totals, blocks, COLUMN), blocks, 1)) {
    if (weight > best.weight || (weight === best.weight && key < best.key)) best = { key, weight };
  }
  const column = Math.floor(best.key / COLUMN);
  const row = best.key % COLUMN;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of cells) {
    if (columnOf(c) < column || columnOf(c) >= column + blocks || rowOf(c) < row || rowOf(c) >= row + blocks) continue;
    minX = Math.min(minX, c.x);
    maxX = Math.max(maxX, c.x);
    minY = Math.min(minY, c.y);
    maxY = Math.max(maxY, c.y);
  }
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
};

/** Rectangle, en pixels du monde. */
interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const rectAround = ({ x, y }: { x: number; y: number }, w: number, h: number): Rect =>
  ({ left: x - w / 2, top: y - h / 2, right: x + w / 2, bottom: y + h / 2 });

/** Part d'un segment dans un rectangle, du début à la fin (0 à 1) ; `null` s'il n'y passe pas. */
const partInside = (x0: number, y0: number, x1: number, y1: number, { left, top, right, bottom }: Rect): [number, number] | null => {
  let from = 0;
  let to = 1;
  for (const [start, delta, low, high] of [[x0, x1 - x0, left, right], [y0, y1 - y0, top, bottom]]) {
    if (delta === 0) {
      if (start < low || start > high) return null;
      continue;
    }
    const a = (low - start) / delta;
    const b = (high - start) / delta;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  return from <= to ? [from, to] : null;
};

/** Une sortie qui passe dans la zone : les cases qu'elle y couvre, et combien de fois elle y repasse (1 : jamais). */
interface Candidate {
  line: Line;
  cells: Set<number>;
  mess: number;
}

const candidateIn = (line: Line, rect: Rect, size: number, maxLength: number): Candidate | null => {
  const cells = new Set<number>();
  let length = 0;
  eachSegment(line.world, maxLength, (x0, y0, x1, y1) => {
    const part = partInside(x0, y0, x1, y1, rect);
    if (!part) return;
    const [a, b] = part;
    const dx = x1 - x0;
    const dy = y1 - y0;
    length += (b - a) * Math.hypot(dx, dy);
    addCells(cells, size, x0 + a * dx, y0 + a * dy, x0 + b * dx, y0 + b * dy);
  });
  return cells.size === 0 ? null : { line, cells, mess: Math.max(1, length / (cells.size * size)) };
};

/** Compte de chaque valeur, la plus fréquente d'abord ; à égalité, dans l'ordre de `rank`. */
const byPresence = <K>(values: readonly K[], rank: (a: K, b: K) => number): K[] => {
  const counts = new Map<K, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort(([a, n], [b, m]) => m - n || rank(a, b)).map(([value]) => value);
};

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Les `count` traces à dessiner parmi `candidates` : d'abord une par sport, le plus présent dans la zone en premier ;
 * puis une par activité pas encore montrée, de même ; puis n'importe laquelle. À chaque fois celle qui couvre le plus de
 * neuf en restant lisible. Les traces trop petites (`minCells`) ne servent qu'à compléter.
 */
const pickTracks = (candidates: readonly Candidate[], count: number, minCells: number): Line[] => {
  const picked: Candidate[] = [];
  /** Traces déjà choisies qui passent dans chaque case. */
  const seen = new Map<number, number>();
  const score = ({ cells, mess }: Candidate): number => {
    let fresh = 0;
    for (const cell of cells) fresh += 1 / (1 + 3 * (seen.get(cell) ?? 0));
    return (fresh * fresh) / cells.size / mess;
  };
  const pickFrom = (pool: readonly Candidate[]): void => {
    while (picked.length < count) {
      const left = pool.filter((c) => !picked.includes(c));
      if (left.length === 0) return;
      const practiceOf = (c: Candidate) => c.line.source.practice;
      const activityOf = (c: Candidate) => c.line.source.activityId;
      const newPractice = left.filter((c) => !picked.some((p) => practiceOf(p) === practiceOf(c)));
      const newActivity = left.filter((c) => !picked.some((p) => activityOf(p) === activityOf(c)));
      let among = left;
      if (newPractice.length > 0) {
        const [practice] = byPresence(newPractice.map(practiceOf), (a, b) => PRACTICES.indexOf(a) - PRACTICES.indexOf(b));
        among = newPractice.filter((c) => practiceOf(c) === practice);
      } else if (newActivity.length > 0) {
        const [activity] = byPresence(newActivity.map(activityOf), byText);
        among = newActivity.filter((c) => activityOf(c) === activity);
      }
      const best = among.map((c) => ({ c, score: score(c) })).reduce((a, b) => (b.score > a.score ? b : a)).c;
      picked.push(best);
      for (const cell of best.cells) seen.set(cell, (seen.get(cell) ?? 0) + 1);
    }
  };
  pickFrom(candidates.filter(({ cells }) => cells.size >= minCells));
  pickFrom(candidates);
  return picked.map(({ line }) => line);
};

/** Morceaux d'une trace qui passent dans `rect`, coupés à ses trous (`maxLength`), allégés à `tolerance` près (pixels du monde) et codés. */
const keptRuns = ({ source: { track }, world }: Line, rect: Rect, maxLength: number, tolerance: number): EncodedTrack[] => {
  const runs: { x: number; y: number; lat: number; lon: number }[][] = [];
  let open = false;
  const pointAt = (i: number) => ({ x: world[i], y: world[i + 1], lat: track[i], lon: track[i + 1] });
  for (let i = 2; i + 1 < world.length; i += 2) {
    const inside = !isGap(world, i, maxLength) && partInside(world[i - 2], world[i - 1], world[i], world[i + 1], rect) !== null;
    if (inside && !open) runs.push([pointAt(i - 2)]);
    if (inside) runs[runs.length - 1].push(pointAt(i));
    open = inside;
  }
  return runs.map((run) => encodeOutingTrack(simplifyPlane(run, tolerance))).filter((run) => run.length >= 4);
};

/**
 * Zone et traces de chacun des deux cadres ; `null` si aucune sortie n'a de trace. Le résultat ne dépend pas de l'ordre
 * des sorties.
 */
export const profileMapFrames = (sources: readonly ProfileMapSource[], options: ProfileMapOptions = PROFILE_MAP_DEFAULTS): ProfileMapFrames | null => {
  const lines = sources
    .filter(({ track }) => track.length >= 4)
    .sort((a, b) => byText(a.file, b.file))
    .map((source): Line => ({ source, world: worldLine(source.file, 0, source.track).world }));
  if (lines.length === 0) return null;
  const latitude = median(lines.map(({ source }) => source.track[0]));
  /** Pixels du monde au zoom 0 pour un mètre. */
  const perM = SHARE_IMAGE.tileSizePx / (2 * Math.PI * EARTH_RADIUS_M * Math.cos(toRad(latitude)));
  const maxLength = options.maxSegmentM * perM;
  const cells = sharedCells(lines, options.cellM * perM, maxLength);
  // Que des trous de trace : rien à situer.
  if (cells.length === 0) return null;
  const frameOf = (shape: ProfileMapShape): ProfileMapFrame => {
    const { widthM, heightM, keptRatio } = options.frames[shape];
    const w = widthM * perM;
    const h = heightM * perM;
    const center = bestZone(cells, w, h, options.blocks);
    const rect = rectAround(center, w, h);
    const candidates = lines.flatMap((line) => candidateIn(line, rect, w / options.coverColumns, maxLength) ?? []);
    const kept = rectAround(center, keptRatio * h, h);
    return {
      zone: { ...center, h },
      tracks: pickTracks(candidates, options.tracks, options.minCells).map((line) => ({
        file: line.source.file, fp: line.source.fp, family: line.source.family, runs: keptRuns(line, kept, maxLength, options.simplifyM * perM),
      })),
    };
  };
  return { debout: frameOf('debout'), couchee: frameOf('couchee') };
};

// --- Document gardé sur l'appareil ---

/** Version du document et du choix des traces : l'augmenter refait la carte au prochain moment calme. */
export const PROFILE_MAP_VERSION = 1;

export interface ProfileMapDocument {
  version: number;
  /** Dossier mémoire d'où viennent les sorties. */
  folder: string | null;
  /** Instant à partir duquel la carte se refait. */
  nextAtMs: number;
  /** `null` : aucune trace lisible au dernier calcul. */
  frames: ProfileMapFrames | null;
}

/** Document à garder pour un calcul fait à `nowMs`. */
export const profileMapDocument = (
  frames: ProfileMapFrames | null, folder: string | null, nowMs: number, { tracks, refreshMs, retryMs }: ProfileMapOptions = PROFILE_MAP_DEFAULTS
): ProfileMapDocument => {
  const full = frames !== null && PROFILE_MAP_SHAPES.every((shape) => frames[shape].tracks.length >= tracks);
  return { version: PROFILE_MAP_VERSION, folder, nextAtMs: nowMs + (full ? refreshMs : retryMs), frames };
};

const isTrack = (value: unknown): value is ProfileMapTrack =>
  isObject(value) && typeof value.file === 'string' && typeof value.fp === 'string'
  && SPORT_FAMILIES.includes(value.family as SportFamily) && Array.isArray(value.runs) && value.runs.every(isEncodedTrack);

const isFrame = (value: unknown): value is ProfileMapFrame =>
  isObject(value) && isObject(value.zone) && isFiniteNumber(value.zone.x) && isFiniteNumber(value.zone.y)
  && isFiniteNumber(value.zone.h) && value.zone.h > 0 && Array.isArray(value.tracks) && value.tracks.every(isTrack);

/** Document lu sur l'appareil ; `null` s'il manque, s'il est abîmé ou d'une autre version : la carte se refait. */
export const parseProfileMap = (raw: unknown): ProfileMapDocument | null => {
  if (!isObject(raw) || raw.version !== PROFILE_MAP_VERSION || !isFiniteNumber(raw.nextAtMs)) return null;
  if (raw.folder !== null && typeof raw.folder !== 'string') return null;
  const { frames } = raw;
  if (frames !== null && !(isObject(frames) && isFrame(frames.debout) && isFrame(frames.couchee))) return null;
  return raw as unknown as ProfileMapDocument;
};

/** Sorties d'aujourd'hui, par fichier : l'empreinte de leur trace et leur famille. */
export type CurrentOutings = ReadonlyMap<string, Pick<ProfileMapTrack, 'fp' | 'family'>>;

/** La carte est-elle à refaire ? Jamais faite, échéance passée, autre dossier, ou une de ses sorties n'est plus là. */
export const profileMapDue = (doc: ProfileMapDocument | null, folder: string | null, current: CurrentOutings, nowMs: number): boolean => {
  // Le dossier d'abord : « pas de carte possible » ne vaut que pour celui où on l'a cherchée.
  if (!doc || nowMs >= doc.nextAtMs || doc.folder !== folder) return true;
  const { frames } = doc;
  return frames !== null && PROFILE_MAP_SHAPES.some((shape) => frames[shape].tracks.some(({ file, fp }) => current.get(file)?.fp !== fp));
};

/**
 * Carte à montrer : les traces des seules sorties encore là, à la couleur de leur famille d'aujourd'hui ; `null` s'il
 * n'en reste pas dans un cadre. `current` `null` : bibliothèque pas encore lue, la carte gardée telle quelle.
 */
export const shownProfileMap = (doc: ProfileMapDocument | null, folder: string | null, current: CurrentOutings | null): ProfileMapFrames | null => {
  if (!doc?.frames) return null;
  if (current && doc.folder !== folder) return null;
  const shown = (frame: ProfileMapFrame): ProfileMapFrame => ({
    zone: frame.zone,
    tracks: current === null ? frame.tracks : frame.tracks.flatMap((track) => {
      const outing = current.get(track.file);
      return outing?.fp === track.fp ? [{ ...track, family: outing.family }] : [];
    }),
  });
  const frames = { debout: shown(doc.frames.debout), couchee: shown(doc.frames.couchee) };
  return PROFILE_MAP_SHAPES.every((shape) => frames[shape].tracks.length > 0) ? frames : null;
};

// --- Image ---

/** Zoom des tuiles, tout cadre confondu : une trentaine de tuiles au plus, quelle que soit la hauteur de l'écran. */
const TILE_ZOOM = 14;

/** Pas de la hauteur et de la largeur de l'image, et largeur de celle de `debout` en hauteurs, en pixels. */
const IMAGE_STEPS = { heightPx: 100, widthPx: 200, standingRatio: 0.9 } as const;

const roundUp = (value: number, step: number): number => Math.ceil(value / step) * step;

/**
 * Taille de l'image d'un cadre de `width` × `height`, montrée centrée et rognée (`object-fit: cover`). Debout, sa largeur
 * ne dépend que de sa hauteur : élargir ou rétrécir la fenêtre ne la redessine pas (sauf cadre presque carré, d'un écran
 * bas, qui la veut plus large).
 */
export const profileMapImageSize = (shape: ProfileMapShape, width: number, height: number): { width: number; height: number } => {
  const { heightPx, widthPx, standingRatio } = IMAGE_STEPS;
  if (width < 1 || height < 1) return { width: 0, height: 0 };
  if (shape === 'couchee') return { width: roundUp(width, widthPx), height };
  const tall = roundUp(height, heightPx);
  const usual = Math.round(standingRatio * tall);
  const wanted = (width * tall) / height;
  return { width: wanted <= usual ? usual : roundUp(wanted, widthPx), height: tall };
};

/** Cadrage de l'image : sa hauteur montre toujours celle de la zone, sa largeur ce qui y tient autour du même centre. */
export const profileMapView = ({ x, y, h }: ProfileMapZone, widthPx: number, heightPx: number): ShareView => {
  const factor = 2 ** TILE_ZOOM;
  const scale = heightPx / (h * factor);
  return {
    zoom: TILE_ZOOM, scale, widthPx, heightPx, originX: x * factor - widthPx / 2 / scale, originY: y * factor - heightPx / 2 / scale,
  };
};

/** Points `[lat, lon]` d'un morceau de trace. */
export const runPositions = (run: EncodedTrack): [number, number][] => {
  const track = decodeOutingTrack(run);
  return Array.from({ length: track.length / 2 }, (_, i) => [track[2 * i], track[2 * i + 1]]);
};

/** Version du dessin de l'image, à augmenter s'il change (couleurs, traits, fond). */
const PROFILE_MAP_IMAGE_VERSION = 1;

/** Clé de l'image finie : tout ce dont elle dépend. */
export const profileMapImageKey = (
  { zone, tracks }: ProfileMapFrame, { width, height, pixelRatio }: { width: number; height: number; pixelRatio: number }
): string => [
  `${width}x${height}@${pixelRatio}`, zone.x, zone.y, zone.h, ...tracks.flatMap(({ file, fp, family }) => [file, fp, family]),
  `v${PROFILE_MAP_VERSION}.${PROFILE_MAP_IMAGE_VERSION}`,
].join('|');
