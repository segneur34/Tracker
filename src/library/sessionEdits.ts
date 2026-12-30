import type { SessionMark } from '../core/sessionMarks';
import { sportFamily, type SportFamily } from '../core/sportProfiles';
import { lapsWithin, type IntervalSeries } from '../recording/intervalTimer';
import { EMPTY_NOTES, type GearChoice, type SailingSessionNotes } from './notes';
import {
  ANALYSIS_FIELDS,
  ANALYSIS_KEYS,
  WATCH_DIRECTIONS,
  WATCH_DIRECTION_KEYS,
  isFromWatch,
  mapAnalysis,
  type AnalysisField,
  type AnalysisKey,
  type AnalysisPart,
  type AnalysisValues,
  type RecordPatch,
  type SessionAnalysis,
  type SessionRecord,
  type StoredSessionNotes,
  type WatchDirectionKey,
} from './record';

/**
 * Ce que l'utilisateur change sur une session dans le module d'analyse : les
 * réglages d'analyse de la fiche (`ANALYSIS_FIELDS` : vent saisi, seuil
 * d'activité, allure imposée, couleurs de la trace, seuil d'effort du
 * fractionné, foil, pumping, seuil de vague en foil, poids du vélo et charge
 * portée, vitesses visées des séries), notes, repères du bouton « Note » (nommés ou supprimés). Les
 * changements restent en brouillon jusqu'à « Enregistrer la session », qui les
 * écrit dans la fiche.
 */
export type SessionEdits = AnalysisValues & {
  notes: SailingSessionNotes;
  /** Repères de la session, dans l'ordre du temps. */
  marks: SessionMark[];
};

/** Copie d'un champ de `source` dans `target`. */
const copyKey = <T, K extends keyof T>(target: T, source: T, key: K): void => {
  target[key] = source[key];
};

const NOTE_FIELDS = Object.keys(EMPTY_NOTES) as (keyof SailingSessionNotes)[];

/** Même matériel choisi, au contenu près : une fiche relue en donne une copie. */
const sameGear = (a: readonly GearChoice[] | null, b: readonly GearChoice[] | null): boolean =>
  a === b || ((a?.length ?? 0) === 0 && (b?.length ?? 0) === 0) || (a !== null && b !== null && a.length === b.length && a.every((g, i) => {
    const o = b[i];
    return g.groupId === o.groupId && g.groupName === o.groupName && g.itemId === o.itemId && g.itemName === o.itemName;
  }));

/** Égalité d'un champ des notes : le matériel par son contenu, le reste tel quel. */
const sameNoteField = <F extends keyof SailingSessionNotes>(field: F, a: SailingSessionNotes[F], b: SailingSessionNotes[F]): boolean =>
  field === 'gear' ? sameGear(a as GearChoice[] | null, b as GearChoice[] | null) : a === b;

const sameNotes = (a: SailingSessionNotes, b: SailingSessionNotes): boolean =>
  NOTE_FIELDS.every((field) => sameNoteField(field, a[field], b[field]));

/**
 * État enregistré d'une session, tel que le module l'affiche. Ce que sa fiche
 * ne porte pas reste vide : aucune session n'emprunte le matériel d'une autre
 * (décision du 27/10, « vide si pas donné »).
 */
export const savedEdits = (record: SessionRecord | null): SessionEdits => {
  const analysis: AnalysisValues | null | undefined = record?.analysis;
  return {
    notes: record?.notes ? pickNotes(record.notes) : EMPTY_NOTES,
    ...mapAnalysis((key) => analysis?.[key] ?? null),
    marks: record?.marks ?? NO_MARKS,
  };
};

const NO_MARKS: SessionMark[] = [];

const pickNotes = (notes: SailingSessionNotes): SailingSessionNotes => {
  const out: SailingSessionNotes = { ...EMPTY_NOTES };
  for (const field of NOTE_FIELDS) copyKey(out, notes, field);
  return out;
};

export type EditedPart = AnalysisPart | 'notes' | 'reperes';

/** Nom de chaque partie, tel que l'écran l'annonce. */
export const EDITED_PART_LABEL: Record<EditedPart, string> = {
  vent: 'vent',
  seuil: "seuil d'activité",
  allure: 'allure de la session',
  couleurs: 'couleurs de la trace',
  effort: "seuil d'effort",
  foil: 'foil',
  pumping: 'pumping',
  vague: 'seuil de vague',
  sensVagues: 'sens des vagues',
  charge: 'charge',
  visee: 'vitesse visée',
  notes: 'notes',
  reperes: 'repères',
};

/** Égalité d'un réglage d'analyse, selon sa ligne de la table (`===` par défaut). */
const sameValue = <K extends AnalysisKey>(key: K, a: AnalysisValues[K], b: AnalysisValues[K]): boolean => {
  const field: AnalysisField<K> = ANALYSIS_FIELDS[key];
  return field.same ? field.same(a, b) : a === b;
};

/** Réglage d'analyse de `values` mis en forme pour la fiche, selon sa ligne de la table (tel quel par défaut). */
const writtenValue = <K extends AnalysisKey>(values: AnalysisValues, key: K): AnalysisValues[K] => {
  const field: AnalysisField<K> = ANALYSIS_FIELDS[key];
  return field.write ? field.write(values[key]) : values[key];
};

const sameMarks = (a: readonly SessionMark[], b: readonly SessionMark[]): boolean =>
  a === b || (a.length === b.length && a.every((m, i) => {
    const o = b[i];
    return m.timeMs === o.timeMs && m.lat === o.lat && m.lon === o.lon && m.label === o.label;
  }));

/** Parties qui diffèrent entre deux états, dans l'ordre de l'écran. */
export const changedParts = (saved: SessionEdits, edits: SessionEdits): EditedPart[] => {
  const parts: EditedPart[] = [];
  for (const key of ANALYSIS_KEYS) {
    // Une partie à plusieurs champs (« charge » : poids du vélo et charge portée) n'est annoncée qu'une fois.
    const { part } = ANALYSIS_FIELDS[key];
    if (!parts.includes(part) && !sameValue(key, saved[key], edits[key])) parts.push(part);
  }
  if (!sameNotes(saved.notes, edits.notes)) parts.push('notes');
  if (!sameMarks(saved.marks, edits.marks)) parts.push('reperes');
  return parts;
};

/**
 * Brouillon reporté sur une fiche qui a changé sous lui (activité changée,
 * qui efface le seuil ; fiche relue par « Mettre à jour ») : fusion à trois,
 * partie par partie et note par note. Ce que le brouillon n'avait pas changé
 * depuis `prevSaved` suit `nextSaved` ; ce qu'il avait changé est gardé. Rend
 * `draft` lui-même quand rien ne bouge.
 */
export const rebaseDraft = (prevSaved: SessionEdits, nextSaved: SessionEdits, draft: SessionEdits): SessionEdits => {
  if (prevSaved === nextSaved) return draft;
  const next: SessionEdits = { ...draft };
  let changed = false;
  for (const key of ANALYSIS_KEYS) {
    if (sameValue(key, draft[key], prevSaved[key]) && !sameValue(key, draft[key], nextSaved[key])) {
      copyKey(next, nextSaved, key);
      changed = true;
    }
  }
  if (sameMarks(draft.marks, prevSaved.marks) && !sameMarks(draft.marks, nextSaved.marks)) {
    next.marks = nextSaved.marks;
    changed = true;
  }
  const notes: SailingSessionNotes = { ...draft.notes };
  for (const field of NOTE_FIELDS) {
    if (sameNoteField(field, draft.notes[field], prevSaved.notes[field]) && !sameNoteField(field, draft.notes[field], nextSaved.notes[field])) {
      copyKey(notes, nextSaved.notes, field);
      changed = true;
    }
  }
  return changed ? { ...next, notes } : draft;
};

export interface EditsPatch {
  notes?: StoredSessionNotes;
  analysis?: SessionAnalysis;
  /** Repères ; une liste vide les retire de la fiche. */
  marks?: SessionMark[];
}

/**
 * Ce qu'il faut écrire dans la fiche pour enregistrer `edits` : seulement les
 * parties changées, datées de `now`. Les champs inconnus des notes et des
 * réglages d'analyse déjà présents sont gardés.
 */
export const editsPatch = (record: SessionRecord, saved: SessionEdits, edits: SessionEdits, now: number): EditsPatch => {
  const parts = changedParts(saved, edits);
  const patch: EditsPatch = {};
  if (parts.includes('notes')) patch.notes = { ...record.notes, ...edits.notes, savedAt: now };
  if (parts.includes('reperes')) patch.marks = edits.marks.map((m) => ({ ...m, label: m.label?.trim() || null }));
  if (parts.some((part) => part !== 'notes' && part !== 'reperes')) {
    patch.analysis = {
      ...record.analysis,
      ...mapAnalysis((key) => writtenValue(edits, key)),
      savedAt: now,
    };
  }
  return patch;
};

/** Matériel des notes : il se reporte d'un bloc, pour ne pas mêler celui de deux sessions. */
const GEAR_FIELDS = ['foil', 'mast', 'wing', 'gear1', 'gear2', 'gear'] as const satisfies readonly (keyof SailingSessionNotes)[];

const isBlankNote = (value: SailingSessionNotes[keyof SailingSessionNotes]): boolean =>
  value === null || (typeof value === 'string' ? value.trim() === '' : Array.isArray(value) && value.length === 0);

/** Notes de `target` complétées par celles de `from`, champ par champ là où il n'y a rien ; `null` si rien n'y manque. */
const filledNotes = (target: SessionRecord['notes'], from: SessionRecord['notes'], now: number): StoredSessionNotes | null => {
  if (!from) return null;
  const notes = pickNotes(target ?? EMPTY_NOTES);
  const keepsGear = GEAR_FIELDS.some((field) => !isBlankNote(notes[field]));
  const missing = NOTE_FIELDS.filter((field) =>
    isBlankNote(notes[field]) && !isBlankNote(from[field]) && !(keepsGear && (GEAR_FIELDS as readonly string[]).includes(field)));
  if (missing.length === 0) return null;
  for (const field of missing) copyKey(notes, from, field);
  return { ...target, ...notes, savedAt: now };
};

/** Ce qui se reporte d'une session à l'autre de la même sortie (`missingEdits`). */
export type CarriedEdits = Pick<SessionRecord, 'name' | 'notes' | 'place' | 'analysis' | 'intervals'>;

/** Vent et sens des vagues saisis au poignet (`WatchSession`), `null` pour celui qui ne l'est pas. */
export type WatchDirections = Readonly<Record<WatchDirectionKey, number | null>>;

/** Les directions saisies au poignet, chacune dite de la montre (`WATCH_DIRECTIONS`), pour les réglages d'une fiche ; vide : aucune. */
export const watchDirectionSettings = (watch: WatchDirections): Partial<Omit<SessionAnalysis, 'savedAt'>> => {
  const settings: Partial<Omit<SessionAnalysis, 'savedAt'>> = {};
  for (const key of WATCH_DIRECTION_KEYS) {
    const deg = watch[key];
    if (deg !== null) Object.assign(settings, { [key]: deg, [WATCH_DIRECTIONS[key]]: deg });
  }
  return settings;
};

/** Les directions saisies au poignet et les répétitions du timer, seules, telles qu'un FIT de la montre les apporte. */
export const watchDirectionEdits = (watch: WatchDirections, intervals: IntervalSeries[] = []): CarriedEdits => ({
  name: null, notes: null, analysis: { ...mapAnalysis(() => null), ...watchDirectionSettings(watch), savedAt: 0 }, intervals,
});

/** Les répétitions du timer de la montre seules, sans vent ni vagues (`missingEdits`). */
export const watchIntervalEdits = (intervals: IntervalSeries[]): CarriedEdits => ({ name: null, notes: null, analysis: null, intervals });

/** Des répétitions bornées à la trace qui les reçoit ; une séance sans phase dans cette trace tombe (élément 355). */
export const intervalsWithin = (intervals: readonly IntervalSeries[], { startMs, endMs }: { startMs: number; endMs: number }): IntervalSeries[] =>
  intervals
    .map((series) => ({ ...series, laps: lapsWithin(series.laps, startMs, endMs) }))
    .filter((series) => series.laps.length > 0);

/**
 * Les répétitions de `from`, bornées à la trace de `target`, si `target` n'en a aucune (élément 355) ; `null` sinon : une
 * session du téléphone garde toujours les siennes.
 */
const missingIntervals = (target: SessionRecord, from: CarriedEdits): IntervalSeries[] | null => {
  if (target.intervals?.length) return null;
  const intervals = intervalsWithin(from.intervals ?? [], target.summary);
  return intervals.length > 0 ? intervals : null;
};

/** La famille où chaque direction a un sens : le vent en voile, les vagues en surf. */
const DIRECTION_FAMILY: Readonly<Record<WatchDirectionKey, SportFamily>> = { windDeg: 'voile', waveDirectionDeg: 'surf' };

/** La direction `key` de `from` et son origine, si elle manque à `target`, session de la famille qui s'en sert ; `null` sinon. */
const missingDirection = (key: WatchDirectionKey, target: SessionRecord, from: CarriedEdits): Partial<SessionAnalysis> | null => {
  const deg = from.analysis?.[key] ?? null;
  if (deg === null || (target.analysis?.[key] ?? null) !== null) return null;
  if (target.sport === null || sportFamily(target.sport) !== DIRECTION_FAMILY[key]) return null;
  const origin = WATCH_DIRECTIONS[key];
  if (!isFromWatch(from.analysis, key, deg)) return { [key]: deg };
  // Datée par `withEditTimes` quand elle a été donnée, puis quand elle a été retirée : elle ne revient pas.
  return target.editedAt?.[`analysis.${origin}`] !== undefined ? null : { [key]: deg, [origin]: deg };
};

/** Réglages de la session qui disent le matériel du jour, pas la trace : ils peuvent passer de l'une à l'autre. */
export const GEAR_SETTINGS = ['foil', 'bikeWeightKg', 'loadKg'] as const satisfies readonly (keyof SessionAnalysis)[];

/** Les réglages de matériel de `from` qui manquent à `target` ; vide : aucun. */
const missingGear = (target: SessionRecord, from: CarriedEdits): Partial<SessionAnalysis> =>
  Object.fromEntries(GEAR_SETTINGS.flatMap((key) => {
    const value = from.analysis?.[key] ?? null;
    return value === null || (target.analysis?.[key] ?? null) !== null ? [] : [[key, value]];
  }));

/**
 * Ce que l'utilisateur a saisi sur `from` et qui manque à `target`, deux sessions de la même sortie dont `from` va
 * partir (lot 341) : le nom, les notes, le lieu corrigé et la direction saisie, vent si `target` est à voile, vagues si
 * elle est en surf, avec son origine (`isFromWatch`). Rien de saisi sur `target` n'est remplacé ; seuil, allure et
 * couleurs, propres à la trace de `from`, ne passent pas ; une direction de la montre déjà donnée une fois, puis retirée
 * par l'utilisateur, ne revient pas. Les répétitions de fractionné passent aussi, si `target` n'en a aucune
 * (`missingIntervals`). `from` peut être ce qu'apporte un FIT (`watchDirectionEdits`). À écrire par `applyRecordPatch` (une
 * direction ou des répétitions y font refaire le résumé) ; `null` : rien à reporter. `gear` : le matériel des réglages aussi
 * (`GEAR_SETTINGS`), pour deux sessions parties au même instant (lot 377).
 */
export const missingEdits = (target: SessionRecord, from: CarriedEdits, now: number, { gear = false } = {}): RecordPatch | null => {
  const patch: RecordPatch = {};
  if (target.name === null && from.name !== null) patch.name = from.name;
  const notes = filledNotes(target.notes, from.notes, now);
  if (notes) patch.notes = notes;
  if (from.place?.source === 'user' && target.place?.source !== 'user') patch.place = from.place;
  const settings: Partial<SessionAnalysis> = gear ? missingGear(target, from) : {};
  for (const key of WATCH_DIRECTION_KEYS) Object.assign(settings, missingDirection(key, target, from));
  if (Object.keys(settings).length > 0) {
    patch.analysis = { ...(target.analysis ?? mapAnalysis(() => null)), ...settings, savedAt: Math.max(target.analysis?.savedAt ?? 0, now) };
  }
  const intervals = missingIntervals(target, from);
  if (intervals) patch.intervals = intervals;
  return Object.keys(patch).length > 0 ? patch : null;
};

/**
 * Brouillon après un changement, fait sur le brouillon du moment (`current`,
 * `null` sans brouillon : l'état enregistré) et non sur celui du dernier
 * rendu : deux changements d'un même geste se cumulent. `patch` reçoit les
 * réglages du moment, pour fusionner un morceau (notes).
 */
export const patchedDraft = (
  current: SessionEdits | null,
  saved: SessionEdits,
  patch: (edits: SessionEdits) => Partial<SessionEdits>
): SessionEdits => {
  const edits = current ?? saved;
  return { ...edits, ...patch(edits) };
};
