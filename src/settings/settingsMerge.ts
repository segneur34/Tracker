import { readActivities } from '../core/activities';
import { isObject } from '../core/basics';
import { isSportType } from '../core/sportProfiles';
import { STORAGE_KEYS } from '../core/storageKeys';
import { EMPTY_RUNNER_PROFILE, sanitizeRunnerProfile, type RunnerProfile } from '../library/athleteProfile';
import { gearNameKey } from '../library/gearMatch';
import type { GearGroup } from '../library/notes';
import { ROOT_GOAL } from '../library/rootGrowth';
import { normalizedJson, readSettingsEdits, shortHash, type AnsweredState, type SettingsEdit, type SettingsEdits } from '../library/settingsFile';
import { MAX_INTERVAL_PRESETS, sanitizePresets, type IntervalPreset, type WorkoutKind } from '../recording/intervalTimer';
import { DEFAULT_INTERVAL_PRESETS } from './activityPresets';
import { upgradedStoredSettings, type StoredSettings } from './activitySettings';
import { sanitizeGearGroups } from './gear';

/**
 * Fusion sans question des réglages de deux appareils (lot 361), pure : la liste de matériel, la case « Zones » du
 * graphe du cœur, les séances gardées, les réglages des tests et le profil. Chaque élément (une pièce, un groupe, une
 * séance, un test, un champ du profil) a son chemin et la date de son dernier changement, retrait compris
 * (`SettingsEdits`, dans le fichier de réglages de l'appareil) ; le plus récent l'emporte. Rien ne se perd ni ne
 * revient en silence :
 * - une pièce ajoutée d'un côté est toujours reprise, et ramène son groupe s'il avait été retiré de l'autre ;
 * - un retrait n'est connu que par sa date : une pièce simplement absente d'un fichier (version d'avant, activité que
 *   l'autre n'a pas) n'est jamais prise pour retirée ;
 * - un élément sans date (changé avant cette version, ou par un appareil resté en 1.1.21) est ajouté s'il manque ici,
 *   et ne remplace une valeur d'ici que s'il a changé dans ce fichier depuis la dernière lecture (`OtherSettings.seen`).
 *
 * Les deux appareils, chacun de son côté, arrivent aux mêmes éléments ; refaite, la fusion ne change plus rien.
 */

const SPORT_KEY = STORAGE_KEYS.sportSettings;
const PROFILE_KEY = STORAGE_KEYS.runnerProfile;

type Values = Record<string, unknown>;

// --- Éléments ---

const pathOf = (...parts: string[]): string => parts.map(encodeURIComponent).join('/');

const partsOf = (path: string): string[] => {
  try {
    return path.split('/').map(decodeURIComponent);
  } catch {
    return [];
  }
};

/** La liste de matériel d'une activité : l'option elle-même, ses groupes, ses pièces. */
const GEAR_KINDS = ['materiel', 'groupe', 'piece'];
/** Éléments rangés sous une activité : son matériel, sa case « Zones ». */
const ACTIVITY_KINDS = [...GEAR_KINDS, 'zones'];

/** Séances gardées de chaque genre : où elles se rangent, et celles d'une liste jamais écrite. */
const PRESET_LISTS: Record<WorkoutKind, { field: 'intervalPresets' | 'timerPresets'; defaults: IntervalPreset[] }> = {
  fractionne: { field: 'intervalPresets', defaults: DEFAULT_INTERVAL_PRESETS },
  timer: { field: 'timerPresets', defaults: [] },
};
const PRESET_KINDS = Object.keys(PRESET_LISTS) as WorkoutKind[];

const KINDS = new Set([...ACTIVITY_KINDS, ...PRESET_KINDS, 'test', 'profil']);

/** Champ du profil où se range chaque donnée : une FC va avec son origine, les seuils avec les anciennes zones qu'ils remplacent. */
const PROFILE_FIELD: Record<keyof RunnerProfile, keyof RunnerProfile> = {
  name: 'name', avatar: 'avatar', weightKg: 'weightKg', heightCm: 'heightCm', birthYear: 'birthYear', sex: 'sex',
  hrMax: 'hrMax', hrMaxSource: 'hrMax', hrRest: 'hrRest', hrRestSource: 'hrRest', hrThresholds: 'hrThresholds', hrZones: 'hrThresholds',
  economyMlKgKm: 'economyMlKgKm', rootWeeklyGoalMin: 'rootWeeklyGoalMin', favoriteActivityId: 'favoriteActivityId',
};
const PROFILE_KEYS = Object.keys(PROFILE_FIELD) as (keyof RunnerProfile)[];

interface Piece {
  groupe: string;
  nom: string;
}

interface Elements {
  /** Valeur de chaque élément par son chemin, dans l'ordre où l'appareil les range. */
  byPath: Map<string, unknown>;
  /** Activités de la liste de l'appareil. */
  activities: Set<string>;
  /** Genres de séances dont la liste n'a jamais été écrite : ce sont celles de départ. */
  unwritten: Set<WorkoutKind>;
  /** Identifiant de chaque séance dans la liste de l'appareil, par son chemin (`presetId` en tire le chemin). */
  presetIds: Map<string, string>;
}

/**
 * Identifiant d'une séance dans son chemin : le sien, sauf un numéro d'avant (`s4`), que deux appareils donnaient à deux
 * séances différentes ; son contenu s'y ajoute alors, le même des deux côtés pour la même séance. La séance garde son
 * numéro dans la liste (`listIds`).
 */
const presetId = ({ id, name, workout }: IntervalPreset): string =>
  /^s\d+$/.test(id) ? `${id}-${shortHash(normalizedJson({ name, workout }) ?? '')}` : id;

/**
 * La séance `shown`, qu'une page montre ou modifie, dans la liste d'à présent : une fusion a pu la modifier, ou lui
 * donner un autre identifiant quand un autre appareil avait le même numéro pour une autre. `null` si elle n'y est plus.
 */
export const currentPreset = (presets: readonly IntervalPreset[], shown: IntervalPreset): IntervalPreset | null => {
  const content = ({ name, workout }: IntervalPreset): string => textOf({ name, workout });
  return presets.find((p) => presetId(p) === presetId(shown))
    ?? presets.find((p) => content(p) === content(shown))
    ?? presets.find((p) => p.id === shown.id)
    ?? null;
};

const sportOf = (values: Values): Values => {
  const sport = values[SPORT_KEY];
  return isObject(sport) ? sport : {};
};

const activityIds = (sport: Values): Set<string> => {
  let upgraded = sport as StoredSettings;
  try {
    upgraded = upgradedStoredSettings(upgraded);
  } catch {
    // Réglages d'une forme inattendue : tels quels.
  }
  return new Set(readActivities(upgraded.activities).map((a) => a.id));
};

const readElements = (values: Values): Elements => {
  const byPath = new Map<string, unknown>();
  const unwritten = new Set<WorkoutKind>();
  const presetIds = new Map<string, string>();
  const sport = sportOf(values);
  for (const [activity, raw] of Object.entries(isObject(sport.gearGroups) ? sport.gearGroups : {})) {
    const groups = sanitizeGearGroups(raw);
    if (!groups) continue;
    byPath.set(pathOf('materiel', activity), true);
    for (const group of groups) {
      byPath.set(pathOf('groupe', activity, group.id), group.name);
      for (const item of group.items) byPath.set(pathOf('piece', activity, item.id), { groupe: group.id, nom: item.name } satisfies Piece);
    }
  }
  for (const [activity, on] of Object.entries(isObject(sport.hrZoneLines) ? sport.hrZoneLines : {})) {
    if (on === true) byPath.set(pathOf('zones', activity), true);
  }
  for (const kind of PRESET_KINDS) {
    const { field, defaults } = PRESET_LISTS[kind];
    if (!Array.isArray(sport[field])) unwritten.add(kind);
    for (const preset of sanitizePresets(sport[field] ?? defaults)) {
      const path = pathOf(kind, presetId(preset));
      byPath.set(path, { name: preset.name, workout: preset.workout });
      presetIds.set(path, preset.id);
    }
  }
  for (const [test, settings] of Object.entries(isObject(sport.fitnessTests) ? sport.fitnessTests : {})) {
    if (normalizedJson(settings) !== undefined) byPath.set(pathOf('test', test), settings);
  }
  const profiles = values[PROFILE_KEY];
  for (const [key, raw] of Object.entries(isObject(profiles) ? profiles : {})) {
    const profile = sanitizeRunnerProfile(raw, ROOT_GOAL);
    for (const field of PROFILE_KEYS) {
      if (profile[field] === null) continue;
      const path = pathOf('profil', key, PROFILE_FIELD[field]);
      byPath.set(path, { ...(byPath.get(path) as Values | undefined), [field]: profile[field] });
    }
  }
  return { byPath, activities: activityIds(sport), unwritten, presetIds };
};

const textOf = (value: unknown): string => normalizedJson(value) ?? '';

/** Réglage du fichier (`answeredStates`) qui porte un élément, et s'il ne porte que lui. */
const leafOf = ([kind, a, b]: string[]): { path: string[]; exact: boolean } => {
  switch (kind) {
    case 'zones': return { path: [SPORT_KEY, 'hrZoneLines', a], exact: true };
    case 'test': return { path: [SPORT_KEY, 'fitnessTests', a], exact: true };
    case 'profil': return { path: [PROFILE_KEY, a, b], exact: true };
    case 'fractionne':
    case 'timer': return { path: [SPORT_KEY, PRESET_LISTS[kind].field], exact: false };
    default: return { path: [SPORT_KEY, 'gearGroups', a], exact: false };
  }
};

/** Réglages d'un fichier et leurs dates, de quoi en lire les éléments. */
export interface DatedSettings {
  values: Values;
  edits?: SettingsEdits;
}

/** Les éléments d'un fichier, retraits compris, chacun avec sa valeur et sa date ; les séances de départ, jamais écrites, n'en sont pas. */
const datedElements = ({ values, edits = {} }: DatedSettings): Map<string, string> => {
  const { byPath, unwritten } = readElements(values);
  const dated = new Map<string, string>();
  for (const [path, value] of byPath) {
    if (!PRESET_KINDS.some((kind) => unwritten.has(kind) && path.startsWith(`${kind}/`))) dated.set(path, `${edits[path]?.at ?? 0} ${textOf(value)}`);
  }
  for (const [path, edit] of Object.entries(edits)) if (edit.removed && !byPath.has(path)) dated.set(path, `${edit.at} retiré`);
  return dated;
};

/**
 * Vrai si `mine` porte un élément (pièce, séance, champ du profil…, daté ou non) qu'aucun de `others` ne porte à
 * l'identique, date comprise : la fusion avec eux peut le changer, et sa valeur ne serait plus nulle part. Faux pour un
 * appareil où rien n'a été saisi, comme pour celui qui n'a encore que ce qu'il a reçu.
 */
export const hasOwnElements = (mine: DatedSettings, others: readonly DatedSettings[]): boolean => {
  const received = others.map(datedElements);
  return [...datedElements(mine)].some(([path, element]) => !received.some((o) => o.get(path) === element));
};

// --- Dates des changements faits ici ---

/**
 * Dates après un changement fait ici : chaque élément ajouté, changé ou retiré entre `before` et `after` prend `now`,
 * et jamais moins que la date qu'il avait (horloge d'un autre appareil en avance). Le matériel d'une activité supprimée
 * n'est pas retiré, il part avec elle : ses dates sont oubliées. Rend `edits` lui-même si rien n'a changé.
 */
export const trackSettingsEdits = (edits: SettingsEdits, before: Values, after: Values, now: number): SettingsEdits => {
  const a = readElements(before);
  const b = readElements(after);
  const isGone = (path: string): boolean => {
    const [kind, activity] = partsOf(path);
    return ACTIVITY_KINDS.includes(kind) && a.activities.has(activity) && !b.activities.has(activity);
  };
  const next: Record<string, SettingsEdit> = { ...edits };
  let changed = false;
  for (const path of Object.keys(edits)) {
    if (!isGone(path)) continue;
    delete next[path];
    changed = true;
  }
  for (const path of new Set([...a.byPath.keys(), ...b.byPath.keys()])) {
    if (isGone(path)) continue;
    const present = b.byPath.has(path);
    if (present && a.byPath.has(path) && textOf(a.byPath.get(path)) === textOf(b.byPath.get(path))) continue;
    const at = Math.max(now, (edits[path]?.at ?? 0) + 1);
    next[path] = present ? { at } : { at, removed: true };
    changed = true;
  }
  return changed ? next : edits;
};

// --- Ce que l'appareil retient ---

/** Le fichier d'un autre appareil à sa dernière lecture. */
export interface SeenSettings {
  /** Sa date (`savedAt`). */
  at: number;
  /** Ses éléments sans date : empreinte de leur valeur, par chemin. */
  paths: Readonly<Record<string, string>>;
}

/** Dates des éléments d'ici, et ce qu'il faut pour lire ceux des autres (`tracker.settingsEdits`) ; ne voyage pas tel quel. */
export interface LocalSettingsEdits {
  edits: SettingsEdits;
  /** Dernière lecture du fichier de chaque autre appareil. */
  seen: Readonly<Record<string, SeenSettings>>;
  /** Instant des derniers « Réglages d'usine », 0 sans : rien d'antérieur, hors du profil, ne revient d'un autre appareil. */
  floor: number;
}

export const readLocalSettingsEdits = (raw: unknown): LocalSettingsEdits => {
  const from = isObject(raw) ? raw : {};
  const seen: Record<string, SeenSettings> = {};
  for (const [device, read] of Object.entries(isObject(from.seen) ? from.seen : {})) {
    if (!isObject(read) || typeof read.at !== 'number' || !isObject(read.paths)) continue;
    seen[device] = { at: read.at, paths: Object.fromEntries(Object.entries(read.paths).filter((e): e is [string, string] => typeof e[1] === 'string')) };
  }
  return { edits: readSettingsEdits(from.edits), seen, floor: typeof from.floor === 'number' && from.floor > 0 ? from.floor : 0 };
};

/** Après « Réglages d'usine » : seules les dates du profil, qui reste, sont gardées ; le reste repart de `now`. */
export const editsAfterFactoryReset = ({ edits, seen }: LocalSettingsEdits, now: number): LocalSettingsEdits => {
  const profileOnly = <T,>(table: Readonly<Record<string, T>>): Record<string, T> =>
    Object.fromEntries(Object.entries(table).filter(([path]) => path.startsWith('profil/')));
  return { edits: profileOnly(edits), seen: Object.fromEntries(Object.entries(seen).map(([device, { at, paths }]) => [device, { at, paths: profileOnly(paths) }])), floor: now };
};

// --- Fusion ---

/** Date d'une valeur changée on ne sait quand : après 0, avant toute vraie date. */
const SUPPOSED = 1;

/** Le fichier d'un autre appareil, et ce qu'on en sait. */
export interface OtherSettings {
  values: Values;
  edits: SettingsEdits;
  /** Instant de son dernier réglage changé, quel qu'il soit. */
  savedAt: number;
  /** Sa dernière lecture (`LocalSettingsEdits.seen`) ; absent : fichier jamais fondu. */
  seen?: SeenSettings;
  /** Sans `seen` : ce que la réponse au bandeau savait de ce fichier (`answeredStates`). */
  answered?: (path: readonly string[]) => AnsweredState;
  /** Ses réglages sont ceux d'ici, pris tels quels : ses éléments sans date sont les nôtres, d'avant. */
  takenFromHere?: boolean;
  /**
   * Ce que la même réponse sait des réglages d'ici, et l'instant de leur dernier changement : au premier rapprochement,
   * d'une valeur changée des deux côtés en 1.1.21, sans date ni ici ni là-bas, celle des réglages les plus récents reste.
   */
  mine?: { answered: (path: readonly string[]) => AnsweredState; savedAt: number };
}

export interface MergedSettings {
  /** Réglages d'ici après la fusion : l'objet reçu si rien ne change. */
  values: Values;
  edits: SettingsEdits;
  /** À retenir pour la prochaine lecture de ce fichier. */
  seen: Record<string, string>;
}

/** Ce qu'un côté dit d'un élément : présent ou retiré, et depuis quand (0 : sans date). */
interface State {
  alive: boolean;
  at: number;
}

const stateOf = (elements: Elements, edits: SettingsEdits, path: string): State | null => {
  const edit = Object.hasOwn(edits, path) ? edits[path] : undefined;
  // Présent malgré une date de retrait : remis sans que ce soit suivi, il l'emporte sur ce retrait.
  if (elements.byPath.has(path)) return { alive: true, at: edit ? edit.at + (edit.removed ? 1 : 0) : 0 };
  return edit?.removed ? { alive: false, at: edit.at } : null;
};

/**
 * Ordre des éléments présents : ceux d'ici dans leur ordre, puis chacun des autres juste après celui qui le précède
 * chez l'autre appareil, à défaut juste avant celui qui le suit, sinon en fin de liste.
 */
const mergedOrder = (mine: readonly string[], theirs: readonly string[], alive: ReadonlyMap<string, unknown>): string[] => {
  const order = mine.filter((path) => alive.has(path));
  theirs.forEach((path, i) => {
    if (!alive.has(path) || order.includes(path)) return;
    const previous = theirs.slice(0, i).reverse().find((p) => order.includes(p));
    const next = previous === undefined ? theirs.slice(i + 1).find((p) => order.includes(p)) : undefined;
    order.splice(previous !== undefined ? order.indexOf(previous) + 1 : next !== undefined ? order.indexOf(next) : order.length, 0, path);
  });
  return order;
};

const smallest = (paths: readonly string[]): string => paths.reduce((a, b) => (b < a ? b : a));

/**
 * Réglages d'ici (`mine`, ses dates `mineEdits`) après avoir pris du fichier d'un autre appareil ce qui y est plus
 * récent, élément par élément. `floor` : instant des derniers « Réglages d'usine » faits ici.
 */
export const mergeSettings = (mine: Values, mineEdits: SettingsEdits, other: OtherSettings, floor = 0): MergedSettings => {
  const a = readElements(mine);
  const b = readElements(other.values);
  const before = new Map(a.byPath);

  /** Activité connue des deux côtés, ou calcul de base que ni l'un ni l'autre n'a en liste : sinon, son matériel attend. */
  const isShared = (activity: string): boolean =>
    a.activities.has(activity) === b.activities.has(activity) && (a.activities.has(activity) || isSportType(activity));

  /** Éléments de l'autre sans effet ici, à cause de « Réglages d'usine » : pas retenus comme lus, ils pourront l'être. */
  const passed = new Set<string>();

  const theirState = (path: string): State | null => {
    const state = stateOf(b, other.edits, path);
    if (!state) return null;
    const at = Object.hasOwn(other.edits, path) ? state.at : undatedAt(path);
    if (floor > 0 && (at ?? 0) <= floor && !path.startsWith('profil/')) {
      passed.add(path);
      return null;
    }
    return at === null ? null : { alive: state.alive, at };
  };

  /**
   * Date supposée d'un élément qui n'en porte pas : 0 s'il est neuf dans ce fichier, `null` s'il n'apprend rien. S'il y a
   * changé, le plus tôt qu'il ait pu le faire, juste après la date du dernier fichier lu (celle du nouveau est celle d'un réglage
   * quelconque) : il l'emporte sur ce qui date d'avant, jamais sur une saisie plus récente. Fichier jamais fondu,
   * `SUPPOSED` : il ne l'emporte que sur une valeur sans date.
   */
  const undatedAt = (path: string): number | null => {
    if (other.takenFromHere) return null;
    if (other.seen) {
      if (!Object.hasOwn(other.seen.paths, path)) return 0;
      return other.seen.paths[path] === shortHash(textOf(b.byPath.get(path))) ? null : Math.min(other.seen.at, other.savedAt) + SUPPOSED;
    }
    const leaf = leafOf(partsOf(path));
    const state = other.answered?.(leaf.path) ?? 'unknown';
    if (state !== 'changed' || !leaf.exact) return state === 'same' ? null : 0;
    return isMineLater(path, leaf.path) ? 0 : SUPPOSED;
  };

  /** Une valeur sans date changée ici aussi depuis la même réponse, dans des réglages plus récents que ceux du fichier. */
  const isMineLater = (path: string, leaf: readonly string[]): boolean => {
    if (!other.mine || Object.hasOwn(mineEdits, path) || !a.byPath.has(path) || other.mine.answered(leaf) !== 'changed') return false;
    const lead = other.mine.savedAt - other.savedAt;
    return lead > 0 || (lead === 0 && textOf(a.byPath.get(path)) > textOf(b.byPath.get(path)));
  };

  const alive = new Map<string, { value: unknown; at: number }>();
  const removed = new Map<string, number>();
  const seen: Record<string, string> = {};

  // Séances : une liste jamais écrite n'est pas un choix. Celle de l'autre ne dit rien ; celle d'ici laisse la place.
  const kept = new Set<string>();
  const taken = new Set<string>();
  for (const kind of PRESET_KINDS) {
    const isKind = (path: string): boolean => path.startsWith(`${kind}/`);
    if (b.unwritten.has(kind) && !Object.keys(other.edits).some(isKind)) kept.add(kind);
    else if (a.unwritten.has(kind) && floor === 0 && !Object.keys(mineEdits).some(isKind)) {
      if (![...b.byPath.keys(), ...Object.keys(other.edits)].some((path) => isKind(path) && theirState(path) !== null)) continue;
      taken.add(kind);
      for (const path of [...a.byPath.keys()]) if (isKind(path)) a.byPath.delete(path);
    }
  }

  for (const path of new Set([...a.byPath.keys(), ...Object.keys(mineEdits), ...b.byPath.keys(), ...Object.keys(other.edits)])) {
    const [kind, scope] = partsOf(path);
    if (!KINDS.has(kind)) continue;
    const ours = stateOf(a, mineEdits, path);
    const foreign = kept.has(kind) || (ACTIVITY_KINDS.includes(kind) && !isShared(scope));
    const theirs = foreign ? null : theirState(path) ?? (taken.has(kind) && b.byPath.has(path) ? { alive: true, at: 0 } : null);
    if (!foreign && b.byPath.has(path) && !Object.hasOwn(other.edits, path) && !passed.has(path)) seen[path] = shortHash(textOf(b.byPath.get(path)));
    if (!ours && !theirs) continue;
    const mineText = textOf(a.byPath.get(path));
    const theirText = textOf(b.byPath.get(path));
    const takeTheirs = !ours || (theirs !== null && (theirs.at !== ours.at ? theirs.at > ours.at
      : ours.at > 0 && (theirs.alive !== ours.alive ? theirs.alive : theirs.alive && theirText > mineText)));
    const winner = (takeTheirs ? theirs : ours) as State;
    if (winner.alive) alive.set(path, { value: (takeTheirs ? b : a).byPath.get(path), at: Math.max(winner.at, theirText === mineText ? ours?.at ?? 0 : 0) });
    else removed.set(path, winner.at);
  }

  const drop = (path: string, at: number): void => {
    alive.delete(path);
    removed.set(path, at);
  };

  const listOf = (elements: Elements, prefix: string): string[] => [...elements.byPath.keys()].filter((path) => path.startsWith(prefix));

  /** De deux éléments de même nom, l'un d'ici seul et l'autre de là-bas seul, garde le plus petit identifiant des deux. */
  const joinTwins = (prefix: string, nameOf: (value: unknown) => string, onJoin: (from: string, into: string) => void): void => {
    const only = (own: Elements, others: Elements) => {
      const byName = new Map<string, string[]>();
      for (const path of listOf(own, prefix)) {
        const entry = alive.get(path);
        if (!entry || others.byPath.has(path)) continue;
        const name = nameOf(entry.value);
        byName.set(name, [...(byName.get(name) ?? []), path]);
      }
      return byName;
    };
    const here = only(a, b);
    const there = only(b, a);
    for (const [name, paths] of here) {
      const twins = there.get(name);
      if (!twins) continue;
      const pair = [smallest(paths), smallest(twins)];
      const into = smallest(pair);
      const from = pair[0] === into ? pair[1] : pair[0];
      // Un instant après les deux : l'autre appareil, qui a encore celui-ci, arrive au même résultat.
      const at = Math.max(alive.get(from)?.at ?? 0, alive.get(into)?.at ?? 0) + 1;
      onJoin(from, into);
      drop(from, at);
    }
  };

  /** Remet un élément retiré dont un autre, gardé, a besoin (le groupe d'une pièce) : la valeur la plus récente des deux côtés. */
  const revive = (path: string, fallback: unknown): void => {
    if (alive.has(path)) return;
    const states = [{ side: a, state: stateOf(a, mineEdits, path) }, { side: b, state: stateOf(b, other.edits, path) }]
      .filter((s) => s.state?.alive)
      .sort((x, y) => (y.state?.at ?? 0) - (x.state?.at ?? 0) || (textOf(y.side.byPath.get(path)) > textOf(x.side.byPath.get(path)) ? 1 : -1));
    alive.set(path, { value: states[0]?.side.byPath.get(path) ?? fallback, at: Math.max(removed.get(path) ?? 0, states[0]?.state?.at ?? 0) });
    removed.delete(path);
  };

  const gearActivities = new Set([...b.byPath.keys(), ...Object.keys(other.edits)].map(partsOf)
    .filter(([kind, activity]) => GEAR_KINDS.includes(kind) && isShared(activity)).map(([, activity]) => activity));
  for (const activity of gearActivities) {
    const groups = `${pathOf('groupe', activity)}/`;
    const pieces = `${pathOf('piece', activity)}/`;
    const idOf = (path: string): string => partsOf(path)[2];
    const alivePieces = () => [...alive].filter(([path]) => path.startsWith(pieces)) as [string, { value: Piece; at: number }][];
    joinTwins(groups, (name) => gearNameKey(name as string), (from, into) => {
      for (const [path, { value, at }] of alivePieces()) {
        if (value.groupe === idOf(from)) alive.set(path, { value: { ...value, groupe: idOf(into) }, at: at + 1 });
      }
    });
    joinTwins(pieces, (piece) => `${(piece as Piece).groupe}/${gearNameKey((piece as Piece).nom)}`, () => undefined);
    for (const [, { value }] of alivePieces()) revive(pathOf('groupe', activity, value.groupe), 'Matériel');
    if ([...alive.keys()].some((path) => path.startsWith(groups))) revive(pathOf('materiel', activity), true);
  }

  // Une liste pleine n'accueille plus rien : ce qui n'y tient pas reste sur l'autre appareil, et entrera quand il y aura de la place.
  const presetOrder = {} as Record<WorkoutKind, string[]>;
  for (const kind of PRESET_KINDS) {
    const own = listOf(a, `${kind}/`);
    const order = mergedOrder(own, listOf(b, `${kind}/`), alive);
    let room = MAX_INTERVAL_PRESETS - order.filter((path) => a.byPath.has(path)).length;
    presetOrder[kind] = order.filter((path) => {
      if (a.byPath.has(path) || room-- > 0) return true;
      alive.delete(path);
      delete seen[path];
      return false;
    });
  }

  const edits: Record<string, SettingsEdit> = {};
  for (const [path, { at }] of alive) if (at > 0) edits[path] = { at };
  for (const [path, at] of removed) edits[path] = { at, removed: true };

  const presetIds = new Map(PRESET_KINDS.flatMap((kind) => [...listIds(kind, presetOrder[kind], { before, alive, edits, sides: [a, b] })]));
  const values = writeElements(mine, before, alive, { activities: gearActivities, orders: [a, b], presetOrder, presetIds });
  return { values, edits, seen };
};

/**
 * Identifiant de chaque séance dans la liste écrite, par son chemin. Une page qui la montre la cherche par lui : la
 * séance garde le sien d'ici, une séance reçue garde celui de l'autre appareil, et celui du chemin ne sert que si ce
 * numéro est, ici, celui d'une autre séance (deux séances au même numéro d'avant), même retirée à l'instant.
 */
const listIds = (
  kind: WorkoutKind, order: readonly string[],
  { before, alive, edits, sides: [a, b] }: {
    before: ReadonlyMap<string, unknown>; alive: ReadonlyMap<string, { value: unknown }>; edits: SettingsEdits; sides: [Elements, Elements];
  }
): Map<string, string> => {
  type Content = Omit<IntervalPreset, 'id'>;
  const valueOf = (path: string) => alive.get(path)?.value as Content;
  /** Cet identifiant, relu dans la liste, redonne bien ce chemin. */
  const fits = (path: string, id: string | undefined): id is string => id !== undefined && pathOf(kind, presetId({ id, ...valueOf(path) })) === path;
  const holders = new Map([...a.presetIds].filter(([path]) => path.startsWith(`${kind}/`)).map(([path, id]) => [id, path]));
  /** `path` est la séance d'ici `holder`, modifiée là-bas : retirée et ajoutée du même geste, ou de même nom. */
  const continues = (holder: string, path: string): boolean => !alive.has(holder)
    && ((edits[path] !== undefined && edits[path].at === edits[holder]?.at) || (before.get(holder) as Content).name === valueOf(path).name);
  const ids = new Map<string, string>();
  const used = new Set<string>();
  const give = (path: string, id: string): void => {
    ids.set(path, id);
    used.add(id);
  };
  for (const path of order) {
    const own = a.presetIds.get(path);
    if (fits(path, own)) give(path, own);
  }
  for (const path of order) {
    if (ids.has(path)) continue;
    const theirs = b.presetIds.get(path);
    const holder = theirs === undefined ? undefined : holders.get(theirs);
    give(path, fits(path, theirs) && !used.has(theirs) && (holder === undefined || continues(holder, path)) ? theirs : partsOf(path)[1]);
  }
  return ids;
};

/** `mine` où les éléments passent de `before` à `alive` ; seul ce qui a changé est récrit, `mine` lui-même si rien n'a bougé. */
const writeElements = (
  mine: Values, before: ReadonlyMap<string, unknown>, alive: ReadonlyMap<string, { value: unknown }>,
  { activities, orders, presetOrder, presetIds }: {
    activities: ReadonlySet<string>; orders: [Elements, Elements]; presetOrder: Record<WorkoutKind, string[]>; presetIds: ReadonlyMap<string, string>;
  }
): Values => {
  const isChanged = (path: string): boolean =>
    before.has(path) !== alive.has(path) || (before.has(path) && textOf(before.get(path)) !== textOf(alive.get(path)?.value));
  const changes = [...new Set([...before.keys(), ...alive.keys()])].filter(isChanged).map((path) => ({ path, parts: partsOf(path) }));
  if (changes.length === 0) return mine;
  const sport = { ...sportOf(mine) };
  const profiles: Values = { ...(isObject(mine[PROFILE_KEY]) ? mine[PROFILE_KEY] : {}) };
  /** Pose ou retire (`undefined`) l'entrée `id` d'une table de réglages. */
  const setIn = (field: string, id: string, value: unknown): void => {
    const table: Values = { ...(isObject(sport[field]) ? sport[field] : {}) };
    if (value === undefined) delete table[id];
    else table[id] = value;
    sport[field] = table;
  };
  const gearOf = (activity: string): GearGroup[] | undefined => {
    if (!alive.has(pathOf('materiel', activity))) return undefined;
    const ordered = (kind: string) => {
      const list = (elements: Elements) => [...elements.byPath.keys()].filter((path) => path.startsWith(`${pathOf(kind, activity)}/`));
      return mergedOrder(list(orders[0]), list(orders[1]), alive);
    };
    const pieces = ordered('piece').map((path) => ({ id: partsOf(path)[2], ...(alive.get(path)?.value as Piece) }));
    return ordered('groupe').map((path) => {
      const id = partsOf(path)[2];
      return { id, name: alive.get(path)?.value as string, items: pieces.filter((p) => p.groupe === id).map((p) => ({ id: p.id, name: p.nom })) };
    });
  };
  for (const activity of activities) {
    if (changes.some(({ parts: [kind, id] }) => id === activity && GEAR_KINDS.includes(kind))) setIn('gearGroups', activity, gearOf(activity));
  }
  for (const { path, parts: [kind, id, field] } of changes) {
    const value = alive.get(path)?.value;
    if (kind === 'zones') setIn('hrZoneLines', id, value);
    if (kind === 'test') setIn('fitnessTests', id, value);
    if (kind === 'profil') {
      const profile: Values = { ...EMPTY_RUNNER_PROFILE, ...(isObject(profiles[id]) ? profiles[id] : {}) };
      for (const key of PROFILE_KEYS) if (PROFILE_FIELD[key] === field) profile[key] = (value as Values | undefined)?.[key] ?? null;
      profiles[id] = profile;
    }
  }
  for (const kind of PRESET_KINDS) {
    if (!changes.some(({ parts }) => parts[0] === kind)) continue;
    sport[PRESET_LISTS[kind].field] = presetOrder[kind].map((path) => ({ id: presetIds.get(path) ?? partsOf(path)[1], ...(alive.get(path)?.value as Omit<IntervalPreset, 'id'>) }));
  }
  const ofProfile = changes.filter(({ parts }) => parts[0] === 'profil').length;
  return {
    ...mine, ...(changes.length > ofProfile ? { [SPORT_KEY]: sport } : {}), ...(ofProfile > 0 ? { [PROFILE_KEY]: profiles } : {}),
  };
};
