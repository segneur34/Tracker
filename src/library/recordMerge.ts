import type { FileStat } from '../platform/memoryFolder';
import {
  sameJson, summaryToRedo, withOwnWatchOrigins, type RecordEditTimes, type RecordWithoutSummary, type SessionAnalysis, type SessionRecord,
  type SessionSummary,
} from './record';
import type { SessionPlace } from './sessionPlace';
import { SEALED_ANALYSIS_FIELDS, analysisValuesFit, areAnalysisValuesSealed } from './summarySeals';

/**
 * Fiche changée sur le disque pendant qu'on la tenait en mémoire (lot 148) : deux appareils sur un
 * même dossier (Syncthing, Drive, copie à chaud). Avant d'écrire, la fiche du disque est fondue
 * champ à champ avec ce qui a été saisi ici : le disque pour tout, sauf les chemins changés ici.
 */

/**
 * Chemins changés ici depuis la dernière écriture, avec leur valeur d'avant le premier changement.
 * Un chemin : un champ de premier niveau (`name`, `marks`, `summary`), ou un champ de `notes`, d'`analysis`
 * (`notes.comment`), ou un chiffre que l'analyse pose dans le résumé (`summary.avgPowerW`).
 */
export type RecordEdits = ReadonlyMap<string, unknown>;

/** Blocs saisis, datés par leur `savedAt`, fondus champ à champ. */
const DATED_BLOCKS = ['notes', 'analysis'] as const;
type DatedBlock = (typeof DATED_BLOCKS)[number];

type Loose = Record<string, unknown>;

const loose = (value: unknown): Loose => value as Loose;

/** Le résumé tiré du GPX, vent et manœuvres compris, d'un bloc : seuls les chiffres posés à part par l'analyse se fondent. */
const summaryWithoutAnalysisValues = (summary: SessionSummary): Loose => {
  const others: Loose = { ...summary };
  for (const field of SEALED_ANALYSIS_FIELDS) delete others[field];
  return others;
};

/**
 * Ajoute à `edits` les chemins qui diffèrent entre deux états de la fiche, chacun gardant sa valeur
 * d'avant son premier changement.
 */
export const addRecordEdits = (edits: Map<string, unknown>, before: SessionRecord, after: SessionRecord): void => {
  const note = (path: string, value: unknown): void => {
    if (!edits.has(path)) edits.set(path, value);
  };
  const a = loose(before);
  const b = loose(after);
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    // Les instants de saisie suivent les saisies qu'ils datent : ils ne sont pas une saisie (`mergedEditTimes`).
    if (key === 'gpx' || key === 'summary' || key === 'editedAt' || (DATED_BLOCKS as readonly string[]).includes(key)) continue;
    if (!sameJson(a[key], b[key])) note(key, a[key]);
  }
  for (const block of DATED_BLOCKS) {
    const from = before[block];
    const to = after[block];
    if (sameJson(from, to)) continue;
    if (!from || !to) {
      note(block, from);
      continue;
    }
    const x = loose(from);
    const y = loose(to);
    for (const field of new Set([...Object.keys(x), ...Object.keys(y)])) {
      if (field !== 'savedAt' && !sameJson(x[field], y[field])) note(`${block}.${field}`, x[field]);
    }
  }
  if (!sameJson(summaryWithoutAnalysisValues(before.summary), summaryWithoutAnalysisValues(after.summary))) note('summary', before.summary);
  for (const field of SEALED_ANALYSIS_FIELDS) {
    if (!sameJson(before.summary[field], after.summary[field])) note(`summary.${field}`, before.summary[field]);
  }
};

/** Valeur d'un chemin d'`RecordEdits` dans une fiche. */
const valueAt = (record: Pick<RecordWithoutSummary, DatedBlock>, path: string): unknown => {
  const dot = path.indexOf('.');
  if (dot < 0) return loose(record)[path];
  const parent = loose(record)[path.slice(0, dot)];
  return parent ? loose(parent)[path.slice(dot + 1)] : undefined;
};

/** Réglages d'une fiche dont dépendent les chiffres posés par l'analyse (part du vol pompée, puissance). */
const ANALYSIS_VALUE_SETTINGS = [
  'sport', 'activityId', 'analysis.activeThreshold', 'analysis.referenceSpeedMs', 'analysis.foil', 'analysis.pumping', 'analysis.bikeWeightKg', 'analysis.loadKg',
] as const;

/** Vrai si le résumé fondu est celui de la mémoire : refait ici, sauf si le disque vient d'un calcul plus récent. */
const keepsMySummary = (disk: SessionSummary | null, mine: SessionSummary, edits: RecordEdits): boolean =>
  !disk || (edits.has('summary') && mine.calcVersion >= disk.calcVersion);

/** Altitude dont le résumé d'une fiche tire son dénivelé : ses échantillons du terrain, `null` à l'altitude du GPS. La date de la demande n'y compte pas. */
const summaryElevation = ({ terrainElevation: terrain, elevationSource }: RecordWithoutSummary): unknown =>
  terrain && elevationSource !== 'gps' ? [terrain.startMs, terrain.t, terrain.z] : null;

/**
 * Résumé fondu : celui de la mémoire s'il a été refait ici (`keepsMySummary`), sinon celui du disque. Les chiffres posés par l'analyse et leur sceau vont ensemble : ceux du disque, sauf si l'analyse vient de
 * les changer ici. Venus d'une version qui ne les scelle pas, ils ne remplacent pas ceux qui valent pour le résumé fondu.
 * Entre deux appareils (`otherDevice`), ceux de l'autre, faits à d'autres réglages ou retirés, ne les remplacent pas non
 * plus, sauf si la fonte apporte aussi un réglage dont ils dépendent (`settingsMoved`) : ceux du disque sont alors périmés.
 */
const mergedSummary = (
  disk: SessionSummary | null, mine: SessionSummary, edits: RecordEdits, otherDevice: { settingsMoved: boolean } | null,
): SessionSummary => {
  if (!disk) return mine;
  const base = keepsMySummary(disk, mine, edits) ? mine : disk;
  const changedHere = SEALED_ANALYSIS_FIELDS.some((field) => edits.has(`summary.${field}`));
  const [wanted, other] = changedHere ? [mine, disk] : [disk, mine];
  const trusted = otherDevice ? !changedHere || otherDevice.settingsMoved || analysisValuesFit(mine, base) : areAnalysisValuesSealed(wanted);
  const from = !trusted && analysisValuesFit(other, base) ? other : wanted;
  const out: Loose = { ...base };
  for (const field of SEALED_ANALYSIS_FIELDS) {
    if (from[field] === undefined) delete out[field];
    else out[field] = from[field];
  }
  return out as unknown as SessionSummary;
};

/**
 * Bloc daté fondu, et les champs changés des deux côtés. Sur un champ changé des deux côtés, le bloc au `savedAt` le
 * plus récent l'emporte ; sans comparer les dates (`byDate` faux), la mémoire, et le bloc garde la date du disque.
 */
const mergedBlock = (
  block: DatedBlock, disk: RecordWithoutSummary, mine: SessionRecord, edits: RecordEdits, conflicts: string[], byDate: boolean
): unknown => {
  const paths = [...edits.keys()].filter((path) => path === block || path.startsWith(`${block}.`));
  const fromDisk = disk[block];
  if (paths.length === 0) return fromDisk;
  const fromMine = mine[block];
  const diskAt = fromDisk?.savedAt ?? 0;
  const mineAt = fromMine?.savedAt ?? 0;
  let out: Loose | null = fromDisk ? { ...loose(fromDisk) } : null;
  for (const path of paths) {
    const inConflict = !sameJson(valueAt(disk, path), edits.get(path)) && !sameJson(valueAt(disk, path), valueAt(mine, path));
    if (inConflict) conflicts.push(path);
    if (inConflict && byDate && diskAt > mineAt) continue;
    if (path === block) out = fromMine ? { ...loose(fromMine) } : null;
    else if (!out) out = fromMine ? { ...loose(fromMine) } : null;
    else {
      const field = path.slice(block.length + 1);
      const value = valueAt(mine, path);
      if (value === undefined) delete out[field];
      else out[field] = value;
    }
  }
  if (!out) return null;
  // L'origine « montre » du vent ou des vagues ne reste pas d'un côté avec la direction de l'autre.
  const settled = block === 'analysis' ? withOwnWatchOrigins(out as unknown as SessionAnalysis) : out;
  return { ...settled, savedAt: byDate ? Math.max(diskAt, mineAt) : diskAt };
};

/** Rang d'un lieu à la fonte : un lieu corrigé à la main passe devant un lieu appris, qui passe devant un lieu trouvé. */
const PLACE_RANK: Readonly<Record<SessionPlace['source'], number>> = { user: 2, appris: 1, osm: 0 };

/**
 * Lieu changé des deux côtés (lot 215) : deux appareils qui cherchent le même lieu ne se contredisent pas.
 * Le lieu corrigé à la main l'emporte, puis le lieu appris, puis le lieu trouvé ; à rang égal, le plus ancien
 * (`fetchedAt`), le disque à égalité, pour que les deux appareils gardent le même. Seuls deux lieux corrigés à la
 * main différents (nom, arrivée) sont un conflit : la mémoire l'emporte alors, comme pour le nom.
 */
export const mergedPlace = (
  disk: SessionPlace | undefined, mine: SessionPlace | undefined
): { place: SessionPlace | undefined; conflict: boolean } => {
  if (!disk || !mine) return { place: mine ?? disk, conflict: false };
  const rankDisk = PLACE_RANK[disk.source];
  const rankMine = PLACE_RANK[mine.source];
  if (rankDisk !== rankMine) return { place: rankMine > rankDisk ? mine : disk, conflict: false };
  if (mine.source === 'user') {
    const differ = disk.name !== mine.name || (disk.to ?? null) !== (mine.to ?? null);
    return { place: mine, conflict: differ };
  }
  return { place: mine.fetchedAt < disk.fetchedAt ? mine : disk, conflict: false };
};

export interface MergedRecord {
  record: SessionRecord;
  /** Chemins saisis par l'utilisateur et changés aussi sur le disque, à dire (`conflictLabels`). Les autres fontes sont silencieuses. */
  conflicts: string[];
}

/**
 * Fiche `disk` (relue sur le disque), plus ce qui a été changé ici dans `mine` (`edits`). Tout le reste
 * (champs d'une version plus récente compris) vient du disque. Un champ changé des deux côtés : en
 * notes et en réglages, le bloc au `savedAt` le plus récent ; le lieu par `mergedPlace` ; ailleurs (nom, repères), la mémoire. Résumé :
 * `mergedSummary`. Si les réglages du disque ont changé, l'empreinte rend la session à refaire
 * (`isSummaryOutdated`), comme pour une allure changée ici ; de même si l'altitude reçue n'est pas celle du résumé gardé
 * (`summaryToRedo`).
 *
 * `datedByClock` faux : `disk` et `mine` viennent de deux appareils dont les horloges ne se comparent pas
 * (synchronisation, `syncRecordMerge.ts`) ; en notes et en réglages, un champ changé des deux côtés prend alors la
 * valeur de `mine`, comme ailleurs, et chaque bloc garde la date de `disk` (0 s'il n'en avait pas) : la date de
 * l'autre appareil ne passe jamais. Par défaut, les dates comptent, comme avant. Instants de saisie (`editedAt`) :
 * `mergedEditTimes`.
 */
export const mergeChangedRecord = (
  disk: RecordWithoutSummary, mine: SessionRecord, edits: RecordEdits, { datedByClock = true }: { datedByClock?: boolean } = {},
): MergedRecord => {
  const conflicts: string[] = [];
  const out: Loose = { ...disk, gpx: mine.gpx };
  const fromMine = loose(mine);
  for (const path of edits.keys()) {
    if (path.includes('.') || path === 'summary' || (DATED_BLOCKS as readonly string[]).includes(path)) continue;
    // Lieu changé aussi sur le disque : fondu à part (`mergedPlace`).
    if (path === 'place' && !sameJson(out.place, edits.get(path))) {
      const { place, conflict } = mergedPlace(out.place as SessionPlace | undefined, mine.place);
      if (conflict) conflicts.push(path);
      if (place === undefined) delete out.place;
      else out.place = place;
      continue;
    }
    if (!sameJson(out[path], edits.get(path)) && !sameJson(out[path], fromMine[path])) conflicts.push(path);
    if (fromMine[path] === undefined) delete out[path];
    else out[path] = fromMine[path];
  }
  for (const block of DATED_BLOCKS) out[block] = mergedBlock(block, disk, mine, edits, conflicts, datedByClock);
  const fused = out as unknown as RecordWithoutSummary;
  const settingsMoved = ANALYSIS_VALUE_SETTINGS.some((path) => !sameJson(valueAt(disk, path) ?? null, valueAt(fused, path) ?? null));
  const summary = mergedSummary(disk.summary, mine.summary, edits, datedByClock ? null : { settingsMoved });
  // Altitude du terrain, ou choix du GPS, venus de l'autre côté : le dénivelé du résumé gardé n'est pas celui de la fiche
  // fondue. L'altitude n'est pas dans l'empreinte (absente de la fiche allégée) : l'empreinte tombe, et le résumé se refait.
  // De même pour des séances du compteur (celles de la montre, élément 355), hors de l'empreinte elles aussi.
  const from = keepsMySummary(disk.summary, mine.summary, edits) ? mine : disk;
  const fits = sameJson(summaryElevation(from), summaryElevation(fused)) && sameJson(from.intervals ?? [], fused.intervals ?? []);
  out.summary = fits ? summary : summaryToRedo(summary, from);
  const editedAt = mergedEditTimes(disk, mine.editedAt, fused);
  if (editedAt) out.editedAt = editedAt;
  else delete out.editedAt;
  return { record: out as unknown as SessionRecord, conflicts: conflicts.filter(isSaisie) };
};

/**
 * Instants de saisie fondus : ceux du disque, et pour chaque chemin dont la fonte a changé la valeur du disque,
 * le plus grand des deux. Une saisie d'ici qui ne change rien au disque (le même nom donné des deux côtés, un champ
 * où le disque l'emporte) ne lui apporte pas sa date. `undefined` s'il n'y en a aucun.
 */
const mergedEditTimes = (
  disk: RecordWithoutSummary, mine: RecordEditTimes | undefined, merged: RecordWithoutSummary,
): RecordEditTimes | undefined => {
  let out = disk.editedAt;
  for (const [path, at] of Object.entries(mine ?? {})) {
    if (at <= (out?.[path] ?? -1) || sameJson(valueAt(disk, path), valueAt(merged, path))) continue;
    out = { ...out, [path]: at };
  }
  return out;
};

/** Vrai si le lieu a été corrigé par l'utilisateur entre ces deux états : un lieu trouvé ou appris n'est pas une saisie. */
const placeCorrected = (before: SessionPlace | undefined, after: SessionPlace | undefined): boolean =>
  after?.source === 'user' && !sameJson(before, after);

/**
 * La fiche `after`, ses instants de saisie (`SessionRecord.editedAt`) posés à `atMs` sur chaque chemin saisi changé
 * depuis `before` (champs de `SAISIE_LABEL`, chaque champ d'un bloc de notes ou de réglages né ou retiré). Le lieu ne
 * compte que corrigé par l'utilisateur. La même fiche si rien n'a changé. D'après Gtracker (lot 242-3).
 */
export const withEditTimes = (before: SessionRecord, after: SessionRecord, atMs: number): SessionRecord => {
  const edits = new Map<string, unknown>();
  addRecordEdits(edits, before, after);
  const paths: string[] = [];
  for (const path of edits.keys()) {
    if (!isSaisie(path) || (path === 'place' && !placeCorrected(before.place, after.place))) continue;
    paths.push(path);
    if ((DATED_BLOCKS as readonly string[]).includes(path)) {
      const block = path as DatedBlock;
      const fields = new Set([...Object.keys(before[block] ?? {}), ...Object.keys(after[block] ?? {})]);
      for (const field of fields) if (field !== 'savedAt') paths.push(`${block}.${field}`);
    }
  }
  if (paths.length === 0) return after;
  const editedAt: Record<string, number> = { ...after.editedAt };
  for (const path of paths) editedAt[path] = atMs;
  return { ...after, editedAt };
};

/** Ce que l'utilisateur saisit, en clair, par champ de premier niveau ; les champs calculés (voies, altitude, sauts) ne s'annoncent pas. */
const SAISIE_LABEL: Readonly<Record<string, string>> = {
  sport: 'activité', activityId: 'activité', name: 'nom', notes: 'notes', analysis: 'réglages', marks: 'repères', elevationSource: 'altitude', mapBase: 'fond de carte',
  place: 'lieu',
};

const topField = (path: string): string => path.split('.')[0];

const isSaisie = (path: string): boolean => topField(path) in SAISIE_LABEL;

/** Ce qui a changé des deux côtés, en clair, sans doublon. */
export const conflictLabels = (conflicts: readonly string[]): string[] => [...new Set(conflicts.map((path) => SAISIE_LABEL[topField(path)]))];

/**
 * Mêmes taille et date, connues : le fichier n'a pas changé. Une date nulle (téléphone : fournisseur qui
 * ne la donne pas), un tampon ou une date absents ne prouvent rien : la fiche est relue. Reste un trou
 * accepté : même taille et même date, ou changement entre cette vérification et l'écriture.
 *
 * Elle décide de relire ou non : dans le doute, une lecture de plus. À ne pas confondre avec `sameFileStat`.
 */
export const sameStamp = (a: FileStat | undefined, b: FileStat | null): boolean =>
  a !== undefined && b !== null && a.mtimeMs > 0 && b.mtimeMs > 0 && a.size === b.size && a.mtimeMs === b.mtimeMs;

/**
 * Même fichier qu'au moment du plan : même taille, et même date quand les deux en ont une. Elle décide si l'exécutant de
 * la synchronisation peut continuer : une date nulle y est tolérée, à l'inverse de `sameStamp`. Stricte, elle ferait
 * laisser toutes les sessions d'un téléphone qui ne donne pas de dates, à chaque fois : il ne se synchroniserait jamais.
 */
export const sameFileStat = (a: FileStat, b: FileStat): boolean =>
  a.size === b.size && (a.mtimeMs === 0 || b.mtimeMs === 0 || a.mtimeMs === b.mtimeMs);
