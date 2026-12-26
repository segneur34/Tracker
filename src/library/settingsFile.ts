import { readActivities } from '../core/activities';
import { isObject, parseJson, stringifyJson } from '../core/basics';
import { STORAGE_KEYS } from '../core/storageKeys';
import { sanitizeRunnerProfile } from './athleteProfile';
import { ROOT_GOAL } from './rootGrowth';

/**
 * Fichiers de réglages du dossier mémoire (§10, point 90) : un par appareil,
 * `reglages/<nom de l'appareil>.json`. Ils portent ce qui voyage : activités
 * et leurs réglages, séances du compteur, barre du bas, profil du pratiquant.
 * La disposition de l'écran (sections ouvertes, tailles des blocs) reste
 * propre à chaque appareil.
 *
 * Chaque appareil écrit le sien et ne remplace jamais ses réglages par ceux
 * d'un autre de lui-même : on choisit dans Réglages › Mémoire le fichier à
 * reprendre (« Reprendre »), ou l'on répond au bandeau qui propose ceux d'un
 * autre appareil quand ils diffèrent (`settingsToOffer`, lot 242-3). Par exception (lot 361), le matériel, la case
 * « Zones », les séances gardées, les réglages des tests et le profil passent d'eux-mêmes, le plus récent l'emportant
 * (`SPORT_FIELD_CLASSES`, `settings/settingsMerge.ts`) : le bandeau ne les compte pas. Seul un appareil neuf, sans réglage à lui,
 * reprend tout seul le plus récent. L'appareil reconnaît son fichier à son
 * identifiant, tiré au hasard, et non à son nom : deux téléphones nommés
 * « Téléphone » ne s'écrasent pas.
 *
 * Avant le point 90, un seul `reglages.json` à la racine, sans appareil
 * (version 1), et le plus récent l'emportait (`chooseSettings`) : cette règle
 * ne joue plus qu'une fois, au passage vers `reglages/`.
 */

export const SETTINGS_FORMAT = 'tracker-reglages';
/** 2 : appareil qui a écrit le fichier (`device`). */
export const SETTINGS_VERSION = 2;

/** Clés de `jsonStore` recopiées dans le dossier. */
export const TRAVELLING_KEYS = [STORAGE_KEYS.sportSettings, STORAGE_KEYS.runnerProfile] as const;

/** Clé des réglages des activités, la seule des deux dont on trie les choix retenus. */
const SPORT_KEY = STORAGE_KEYS.sportSettings;

/** Appareil qui a écrit un fichier : identifiant tiré au hasard, nom choisi par l'utilisateur. */
export interface SettingsDevice {
  id: string;
  name: string;
}

/**
 * Réglages pris d'un autre appareil (« Prendre ceux de … », lot 294) : son identifiant, et l'empreinte
 * (`rawSettingsFingerprint`) des réglages du fichier tels qu'écrits juste après. Tant que l'empreinte du fichier est
 * encore celle-là, ses réglages sont ceux de cet autre appareil, sans changement depuis : ils ne lui sont jamais
 * proposés en retour, même s'il a changé les siens depuis (`settingsToOffer`).
 */
export interface SettingsSource {
  device: string;
  fingerprint: string;
  /**
   * Seuls les réglages à question ont été pris (lot 361) : matériel, séances et profil du fichier restent ceux de
   * l'appareil qui l'a écrit, et passent à l'autre comme d'habitude. Absent des fichiers d'avant, où tout l'était.
   */
  partial?: true;
}

/** Dernier changement d'un élément fondu (une pièce, une séance, un champ du profil) : son instant ; `removed` : c'est un retrait. */
export interface SettingsEdit {
  at: number;
  removed?: true;
}

/** Derniers changements des éléments fondus, par chemin d'élément (`settings/settingsMerge.ts`). */
export type SettingsEdits = Readonly<Record<string, SettingsEdit>>;

/** Dates relues d'un fichier ou de l'appareil : celles qui ont un instant, les autres écartées. */
export const readSettingsEdits = (raw: unknown): SettingsEdits => {
  if (!isObject(raw)) return {};
  const edits: Record<string, SettingsEdit> = {};
  for (const [path, edit] of Object.entries(raw)) {
    if (!isObject(edit) || typeof edit.at !== 'number' || !isFinite(edit.at) || edit.at <= 0) continue;
    edits[path] = edit.removed === true ? { at: edit.at, removed: true } : { at: edit.at };
  }
  return edits;
};

/**
 * Sort de chaque réglage de `tracker.sportSettings` d'un appareil à l'autre (décision du 26/12, lot 361) :
 * - `question` : ce qui se règle dans Réglages, comparé par le bandeau et pris par lui seulement ;
 * - `fondu` : passe sans question, élément par élément, le plus récent l'emportant (`settings/settingsMerge.ts`) ;
 * - `choix` : choix retenu d'une fois sur l'autre, qui n'est pas un réglage et reste à l'appareil : le support ou
 *   l'activité du module (`sport`, l'ancienne clé, et `moduleActivity`), l'activité proposée à l'enregistrement, la
 *   dernière séance lancée au compteur, du fractionné comme du Timer, et les dernières bornes de la course à bornes ;
 * - `tenue` : versions de la liste d'activités et des pré-réglages (posées par toute écriture, ou par la mise à jour
 *   d'une version), ancienne allure imposée par support, abandonnée.
 * Un réglage absent d'ici (d'une version future, ou disparu de l'application) est gardé, sans jamais de question.
 */
export type SportFieldClass = 'question' | 'fondu' | 'choix' | 'tenue';
export const SPORT_FIELD_CLASSES = {
  sport: 'choix', moduleActivity: 'choix', recordActivity: 'choix', lastIntervalWorkout: 'choix', lastTimerWorkout: 'choix', heartBands: 'choix',
  activitiesVersion: 'tenue', presetsVersion: 'tenue', referenceSpeeds: 'tenue',
  gearGroups: 'fondu', hrZoneLines: 'fondu', intervalPresets: 'fondu', timerPresets: 'fondu', fitnessTests: 'fondu',
  activities: 'question', hiddenFamilies: 'question', thresholds: 'question', terrainSteps: 'question', speedUnits: 'question',
  distanceUnits: 'question', speedRanges: 'question', gradeRanges: 'question', autoPause: 'question', liveFields: 'question',
  notificationFields: 'question', markGuide: 'question', foils: 'question', pumping: 'question', turns: 'question', jumps: 'question',
  heartRate: 'question', cadence: 'question', bikeTypes: 'question', bikeWeights: 'question', carriedLoads: 'question', energyModels: 'question',
  hrOffsets: 'question', gearLabels: 'question', tabs: 'question', paceLevels: 'question', customFlatSpeeds: 'question', wayTypes: 'question',
  loopReturnRatios: 'question', longPressMs: 'question', stopHoldMs: 'question', beepSound: 'question',
} as const satisfies Record<string, SportFieldClass>;

const sportFieldClass = (field: string): SportFieldClass | undefined =>
  Object.hasOwn(SPORT_FIELD_CLASSES, field) ? SPORT_FIELD_CLASSES[field as keyof typeof SPORT_FIELD_CLASSES] : undefined;

/** Les réglages de `sport` dont `keep` accepte le sort (`undefined` : réglage inconnu). */
const pickSportFields = (sport: Record<string, unknown>, keep: (c: SportFieldClass | undefined) => boolean): Record<string, unknown> =>
  Object.fromEntries(Object.entries(sport).filter(([field]) => keep(sportFieldClass(field))));

export interface SettingsFile {
  format: typeof SETTINGS_FORMAT;
  version: number;
  /** Instant du dernier changement de réglage, en millisecondes. */
  savedAt: number;
  /** Appareil qui l'a écrit ; `null` pour un fichier de la version 1. */
  device: SettingsDevice | null;
  /** Appareil dont ces réglages ont été pris, s'il y en a un (lot 294) ; absent des fichiers d'avant. */
  source?: SettingsSource;
  /**
   * Dates des éléments fondus (lot 361), à côté des valeurs et sans changer de version : une application d'avant les
   * ignore et lit le reste comme toujours. Absentes : aucun changement daté.
   */
  edits?: SettingsEdits;
  /** Valeur de chaque clé, telle que `jsonStore` la garde. */
  values: Record<string, unknown>;
}

const readDevice = (raw: unknown): SettingsDevice | null => {
  if (!isObject(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  const name = cleanDeviceName(raw.name);
  return raw.id !== '' && name !== '' ? { id: raw.id, name } : null;
};

const readSource = (raw: unknown): SettingsSource | null =>
  isObject(raw) && typeof raw.device === 'string' && raw.device !== '' && typeof raw.fingerprint === 'string'
    ? { device: raw.device, fingerprint: raw.fingerprint, ...(raw.partial === true ? { partial: true } : {}) }
    : null;

export const parseSettingsFile = (text: string | null): SettingsFile | null => {
  if (text === null) return null;
  const raw = parseJson(text);
  if (!isObject(raw) || raw.format !== SETTINGS_FORMAT) return null;
  if (typeof raw.version !== 'number' || typeof raw.savedAt !== 'number' || !isFinite(raw.savedAt)) return null;
  if (!isObject(raw.values)) return null;
  const source = readSource(raw.source);
  const edits = readSettingsEdits(raw.edits);
  return {
    format: SETTINGS_FORMAT, version: raw.version, savedAt: raw.savedAt, device: readDevice(raw.device), ...(source ? { source } : {}),
    ...(Object.keys(edits).length > 0 ? { edits } : {}), values: raw.values,
  };
};

/**
 * Faux pour un fichier écrit par une version plus récente : on le lit (on peut reprendre ses réglages), sans
 * jamais le réécrire ni le renommer ; cette version y perdrait ce qu'elle ne connaît pas (lot 242-3, d'après
 * Gtracker).
 */
export const isWritableSettingsFile = (file: Pick<SettingsFile, 'version'>): boolean => file.version <= SETTINGS_VERSION;

/**
 * Fichier à écrire, toujours à la version de cette application. Les clés qu'elle ne connaît pas, prises de
 * `previous`, sont gardées plutôt que perdues. L'appelant ne passe jamais un `previous` d'une version plus
 * récente (`isWritableSettingsFile`) : il ne l'écrit pas du tout. `takenFrom` : identifiant de l'appareil dont les
 * réglages viennent d'être pris (`SettingsSource`, empreinte des valeurs écrites), `null` pour n'en dire aucun ;
 * absent, celui de `previous` reste tant qu'aucun réglage à question n'a changé depuis (lot 309), son empreinte refaite :
 * une pièce ou un poids fondu (lot 361) ne fait pas proposer de nouveau à un appareil ses propres réglages d'avant.
 * `edits` : dates des éléments fondus. `partial` : avec `takenFrom`, seuls les réglages à question en viennent.
 */
export const buildSettingsFile = (
  values: Record<string, unknown>,
  savedAt: number,
  previous: SettingsFile | null = null,
  device: SettingsDevice | null = null,
  takenFrom?: string | null,
  edits: SettingsEdits = {},
  partial = false
): SettingsFile => {
  const merged = { ...previous?.values, ...values };
  const fingerprint = rawSettingsFingerprint(merged);
  const stillFrom = previous?.source && previous.source.fingerprint === rawSettingsFingerprint(previous.values)
    && askedText(previous.values) === askedText(merged) ? { ...previous.source, fingerprint } : null;
  const source: SettingsSource | null = takenFrom === undefined ? stillFrom
    : takenFrom === null ? null : { device: takenFrom, fingerprint, ...(partial ? { partial: true } : {}) };
  return {
    format: SETTINGS_FORMAT, version: SETTINGS_VERSION, savedAt, device, ...(source ? { source } : {}),
    ...(Object.keys(edits).length > 0 ? { edits } : {}), values: merged,
  };
};

/** Texte du fichier, indenté, tableaux de nombres sur une ligne (`stringifyJson`). */
export const serializeSettingsFile = (file: SettingsFile): string => `${stringifyJson(file)}\n`;

// --- Appareils et noms de fichier ---

export const DEVICE_NAME_MAX = 40;

/** Nom d'appareil tel qu'on le garde : sans espaces en trop, 40 caractères au plus. */
export const cleanDeviceName = (name: string): string => name.trim().replace(/\s+/g, ' ').slice(0, DEVICE_NAME_MAX).trim();

/** Fichier d'un appareil, tiré de son nom : « Téléphone de Léa » donne `telephone-de-lea.json`. */
export const deviceFileName = (name: string): string => {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'appareil'}.json`;
};

/**
 * Nom libre pour un appareil : le nom voulu si aucun fichier d'un autre
 * appareil ne le porte déjà, sinon suivi de 2, 3…
 */
export const freeDeviceName = (name: string, takenFiles: ReadonlySet<string>): string => {
  const taken = (candidate: string) => takenFiles.has(deviceFileName(candidate));
  if (!taken(name)) return name;
  for (let n = 2; ; n++) {
    const candidate = `${name.slice(0, DEVICE_NAME_MAX - String(n).length - 1)} ${n}`;
    if (!taken(candidate)) return candidate;
  }
};

/** Un fichier du dossier `reglages/`, lu. */
export interface SettingsEntry {
  fileName: string;
  file: SettingsFile;
}

/** Un fichier de réglages du dossier, tel que Réglages › Mémoire le montre. */
export interface SettingsFileInfo {
  fileName: string;
  /** Nom de l'appareil qui l'a écrit, sinon celui du fichier. */
  name: string;
  /** Instant du dernier changement de ses réglages. */
  savedAt: number;
  activityCount: number;
  /** Fichier de cet appareil. */
  own: boolean;
}

/** Ce que Réglages › Mémoire montre d'un fichier, pour l'appareil d'identifiant `deviceId`. */
export const settingsFileInfo = (e: SettingsEntry, deviceId: string): SettingsFileInfo => ({
  fileName: e.fileName,
  name: settingsEntryName(e),
  savedAt: e.file.savedAt,
  activityCount: settingsActivityCount(e.file),
  own: e.file.device?.id === deviceId,
});

/** Liste de Réglages › Mémoire : le fichier de l'appareil en tête, puis les autres du plus récent au plus ancien. */
export const sortedSettingsFiles = (entries: readonly SettingsEntry[], deviceId: string): SettingsFileInfo[] =>
  entries
    .map((e) => settingsFileInfo(e, deviceId))
    .sort((a, b) => Number(b.own) - Number(a.own) || b.savedAt - a.savedAt);

/** Fichier de l'appareil : celui qui porte son identifiant. */
export const ownSettingsEntry = (entries: readonly SettingsEntry[], deviceId: string): SettingsEntry | null =>
  entries.find((e) => e.file.device?.id === deviceId) ?? null;

/** Le plus récent des fichiers, `null` s'il n'y en a aucun. */
export const newestSettingsEntry = (entries: readonly SettingsEntry[]): SettingsEntry | null =>
  entries.reduce<SettingsEntry | null>((best, e) => (best === null || e.file.savedAt > best.file.savedAt ? e : best), null);

/** Nom affiché d'un fichier : celui de l'appareil qui l'a écrit, sinon le nom du fichier. */
export const settingsEntryName = (entry: SettingsEntry): string =>
  entry.file.device?.name ?? entry.fileName.replace(/\.json$/i, '');

/**
 * Ce qui fait reconnaître un fichier d'un lancement à l'autre : l'identifiant
 * de l'appareil qui l'a écrit, qui ne change pas quand il se renomme ; à
 * défaut, le nom du fichier.
 */
export const settingsEntryKey = (entry: SettingsEntry): string =>
  entry.file.device ? `appareil:${entry.file.device.id}` : `fichier:${entry.fileName.toLowerCase()}`;

/**
 * Réponse retenue pour chaque fichier d'un autre appareil (« Garder les miens »
 * ou « Prendre ceux de … »), rangée sous sa clé `settingsEntryKey` : les
 * empreintes de ses réglages au moment de la réponse (`settingsFingerprint`),
 * séparées par une espace ; une seule, d'avant le lot 294 (`legacyFingerprint`) ;
 * depuis le lot 303, suivies de la valeur de chacun de ses réglages
 * (`answeredLeaves`, mots `p:`).
 */
export type AnsweredSettings = Readonly<Record<string, string>>;

/**
 * Remise d'une valeur de `tracker.sportSettings` à la version de cette application, comme le démarrage la ferait
 * (liste d'activités et pré-réglages d'une version d'avant ; `upgradedStoredSettings`, passée par l'appelant, qui lit
 * `settings/`). Sans elle, les réglages se comparent tels quels.
 */
export type SportSettingsUpgrade = (sport: Record<string, unknown>) => Record<string, unknown>;

const asIs: SportSettingsUpgrade = (sport) => sport;

/** Texte JSON dont l'ordre des clés ne compte pas : deux appareils rangent les mêmes réglages dans un ordre différent. */
const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (isObject(value)) {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

/**
 * `canonicalJson` où ce qui vaut le défaut ne compte pas (lot 294) : une valeur `null` ou absente, un objet vide
 * (une table de réglages dont la dernière surcharge a été effacée) ; `undefined` si rien ne reste. Un champ neuf rangé
 * à `null` par une version (`favoriteActivityId`) et absent chez l'autre ne fait donc pas de différence. Les tableaux
 * restent tels quels, vides compris : une liste vide de matériel n'est pas une liste absente.
 */
export const normalizedJson = (value: unknown): string | undefined => {
  if (value === null || value === undefined) return undefined;
  if (Array.isArray(value)) return `[${value.map((item) => normalizedJson(item) ?? 'null').join(',')}]`;
  if (isObject(value)) {
    const parts: string[] = [];
    for (const key of Object.keys(value).sort()) {
      const text = normalizedJson(value[key]);
      if (text !== undefined) parts.push(`${JSON.stringify(key)}:${text}`);
    }
    return parts.length > 0 ? `{${parts.join(',')}}` : undefined;
  }
  return JSON.stringify(value);
};

/** `tracker.sportSettings` sans les choix retenus ni la tenue. */
const settingsProper = (sport: Record<string, unknown>): Record<string, unknown> =>
  pickSportFields(sport, (c) => c !== 'choix' && c !== 'tenue');

/** Texte des seuls réglages à question, tels qu'écrits : ce qui doit tenir pour qu'un fichier se dise encore pris d'un autre appareil. */
const askedText = (values: Record<string, unknown>): string => {
  const sport = values[SPORT_KEY];
  return normalizedJson(isObject(sport) ? pickSportFields(sport, (c) => c === 'question') : undefined) ?? '';
};

/** `upgrade`, dont une remise qui lève (réglages d'une forme inattendue) laisse les réglages tels quels. */
const safeUpgrade = (sport: Record<string, unknown>, upgrade: SportSettingsUpgrade): Record<string, unknown> => {
  try {
    return upgrade(sport);
  } catch {
    return sport;
  }
};

/**
 * Ce que « Prendre ceux de … » donnerait sur cet appareil (`askedValues`) : les réglages à question
 * (`SPORT_FIELD_CLASSES`), remis à la version de cette application (`upgrade` : ce que son démarrage ferait) ; la
 * liste des activités relue (`readActivities` : absente, celle du premier lancement). Ni le profil ni les autres
 * éléments fondus, qui passent d'eux-mêmes (lot 361), ni les choix retenus, ni la tenue, ni un réglage inconnu.
 */
const comparableSettings = (values: Record<string, unknown>, upgrade: SportSettingsUpgrade): Record<string, unknown> => {
  if (!(SPORT_KEY in values)) return {};
  const value = values[SPORT_KEY];
  if (!isObject(value)) return { [SPORT_KEY]: value };
  const sport = safeUpgrade(value, upgrade);
  return { [SPORT_KEY]: { ...pickSportFields(sport, (c) => c === 'question'), activities: readActivities(sport.activities) } };
};

/**
 * Les réglages d'un autre appareil (`theirs`, valeurs de son fichier)
 * changeraient ceux de cet appareil (`mine`) s'ils étaient pris : un réglage à question,
 * dans son fichier, a une autre valeur ici, une fois les deux
 * remis à la version de cette application (`upgrade`). Ni ce qui passe sans question (lot 361), ni les choix retenus, ni
 * la tenue (versions), ni l'ordre des clés, ni une valeur par défaut présente
 * d'un côté et absente de l'autre (`normalizedJson`) ne comptent.
 */
export const settingsDiffer = (theirs: Record<string, unknown>, mine: Record<string, unknown>, upgrade: SportSettingsUpgrade = asIs): boolean => {
  const a = comparableSettings(theirs, upgrade);
  // Une clé jamais écrite ici vaut ses défauts, comme à la lecture (`readStoredSettings`, `readStoredRecord`).
  const b = comparableSettings(withDefaultKeys(mine), upgrade);
  return Object.keys(a).some((key) => normalizedJson(a[key]) !== normalizedJson(b[key]));
};

const withDefaultKeys = (mine: Record<string, unknown>): Record<string, unknown> =>
  ({ ...Object.fromEntries(TRAVELLING_KEYS.map((key) => [key, {}])), ...mine });

/**
 * Chemins (`settingsLeaves`) des réglages où ceux d'un autre appareil diffèrent de ceux-ci, comparés comme par
 * `settingsDiffer` : vide si et seulement si `settingsDiffer` est faux.
 */
const differingSettings = (theirs: Record<string, unknown>, mine: Record<string, unknown>, upgrade: SportSettingsUpgrade): string[] => {
  const a = comparableSettings(theirs, upgrade);
  const b = comparableSettings(withDefaultKeys(mine), upgrade);
  const paths: string[] = [];
  for (const key of Object.keys(a)) {
    const ours = settingsLeaves({ [key]: b[key] });
    const their = settingsLeaves({ [key]: a[key] });
    for (const path of new Set([...their.keys(), ...ours.keys()])) if (their.get(path) !== ours.get(path)) paths.push(path);
  }
  return paths;
};

/** Empreinte courte d'un texte (FNV-1a sur 32 bits, deux passes de graines différentes, et sa longueur). */
const hashText = (text: string): string => {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}-${text.length.toString(36)}`;
};

/**
 * Empreinte des réglages d'un fichier tels qu'écrits, sans les choix retenus ni la tenue, valeurs par défaut écartées
 * (`normalizedJson`) : elle ne dépend pas de la version de l'application qui la calcule, et ne change que si
 * l'appareil qui a écrit le fichier y range autre chose. Préfixée « b: » ; son calcul ne doit pas changer (elle est
 * écrite dans les fichiers, `SettingsSource`).
 */
export const rawSettingsFingerprint = (values: Record<string, unknown>): string =>
  `b:${hashText(normalizedJson(rawSettings(values)) ?? '')}`;

/** Réglages d'un fichier tels qu'écrits, sans les choix retenus ni la tenue (`rawSettingsFingerprint`). */
const rawSettings = (values: Record<string, unknown>): Record<string, unknown> => {
  const picked: Record<string, unknown> = {};
  for (const key of TRAVELLING_KEYS) {
    if (!(key in values)) continue;
    const value = values[key];
    picked[key] = key === SPORT_KEY && isObject(value) ? settingsProper(value) : value;
  }
  return picked;
};

/**
 * Chaque réglage, deux niveaux sous sa clé qui voyage (un réglage par activité, un champ du profil : `[clé, réglage,
 * activité]`, `[clé, profil, champ]`), rangé sous son chemin, valeur normalisée (`normalizedJson`) ; ce qui vaut le
 * défaut n'y est pas. Plus bas, une valeur compte tout entière (la liste des activités, une séance).
 */
const settingsLeaves = (picked: Record<string, unknown>): Map<string, string> => {
  const leaves = new Map<string, string>();
  const put = (path: string[], value: unknown): void => {
    const text = normalizedJson(value);
    if (text !== undefined) leaves.set(JSON.stringify(path), text);
  };
  for (const [key, value] of Object.entries(picked)) {
    if (!isObject(value)) {
      put([key], value);
      continue;
    }
    for (const [setting, inner] of Object.entries(value)) {
      if (!isObject(inner)) put([key, setting], inner);
      else for (const [sub, leaf] of Object.entries(inner)) put([key, setting, sub], leaf);
    }
  }
  return leaves;
};

/** Empreinte très courte (FNV-1a sur 32 bits) : celle d'un réglage, rangée par centaines dans une réponse. */
export const shortHash = (text: string): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
};

/**
 * Valeur de chaque réglage d'un fichier au moment de la réponse (lot 303) : un mot `p:<chemin>.<valeur>` par
 * réglage (`settingsLeaves` des réglages tels qu'écrits), empreintes courtes.
 */
const answeredLeaves = (values: Record<string, unknown>): string[] =>
  [...settingsLeaves(rawSettings(values))].map(([path, text]) => `p:${shortHash(path)}.${shortHash(text)}`);

/**
 * Empreintes que la réponse retient, séparées d'une espace : celle des réglages tels qu'écrits
 * (`rawSettingsFingerprint`), qui tient quand cette application change de version, et celle de ce qu'ils donneraient
 * ici (`comparableSettings`, préfixée « s: »), qui tient quand l'autre appareil ne fait que récrire les mêmes réglages
 * autrement (sa mise à jour, une table vidée). Le fichier est tenu pour répondu tant que l'une des deux reste la même :
 * un vrai changement de réglage là-bas change les deux.
 */
export const settingsFingerprint = (values: Record<string, unknown>, upgrade: SportSettingsUpgrade = asIs): string =>
  `${rawSettingsFingerprint(values)} s:${hashText(normalizedJson(comparableSettings(values, upgrade)) ?? '')}`;

/** Empreinte d'avant le lot 294, encore reconnue : un fichier répondu avant la mise à jour reste répondu. */
const legacyFingerprint = (values: Record<string, unknown>): string => {
  const checked = checkedValues(values);
  const picked: Record<string, unknown> = {};
  for (const key of TRAVELLING_KEYS) {
    if (!(key in checked)) continue;
    const value = checked[key];
    picked[key] = key === SPORT_KEY && isObject(value) ? withoutChoices(value) : value;
  }
  return hashText(canonicalJson(picked));
};

/** Le fichier n'a pas changé depuis la réponse `answer` (`AnsweredSettings`) : l'une de ses empreintes y est encore. */
const stillAnswered = (answer: string | undefined, values: Record<string, unknown>, upgrade: SportSettingsUpgrade): boolean => {
  if (answer === undefined) return false;
  const kept = new Set(answer.split(' '));
  return settingsFingerprint(values, upgrade).split(' ').some((fp) => kept.has(fp)) || kept.has(legacyFingerprint(values));
};

/** Valeur de chaque réglage au moment de la réponse `answer` (`answeredLeaves`), par empreinte de son chemin ; vide avant le lot 303. */
const answeredLeafHashes = (answer: string): Map<string, string> => {
  const kept = new Map<string, string>();
  for (const word of answer.split(' ')) {
    const match = /^p:([0-9a-z]+)\.([0-9a-z]+)$/.exec(word);
    if (match) kept.set(match[1], match[2]);
  }
  return kept;
};

/** Réglage d'un fichier par rapport à la dernière réponse : le même qu'alors, changé depuis, ou réponse muette. */
export type AnsweredState = 'same' | 'changed' | 'unknown';

/**
 * Ce que la réponse `answer` sait de chaque réglage du fichier (`settingsLeaves` : `[clé, réglage]` ou `[clé, réglage,
 * activité]`), pour dater un élément sans date au premier rapprochement (lot 361).
 */
export const answeredStates = (answer: string | undefined, values: Record<string, unknown>): ((path: readonly string[]) => AnsweredState) => {
  if (answer === undefined) return () => 'unknown';
  if (answer.split(' ').includes(rawSettingsFingerprint(values))) return () => 'same';
  const kept = answeredLeafHashes(answer);
  if (kept.size === 0) return () => 'unknown';
  const now = settingsLeaves(rawSettings(values));
  return (path) => {
    const text = now.get(JSON.stringify(path));
    return kept.get(shortHash(JSON.stringify(path))) === (text === undefined ? undefined : shortHash(text)) ? 'same' : 'changed';
  };
};

/**
 * Le fichier a changé depuis la réponse `answer`, mais aucun des réglages où il diffère de ceux-ci (`mine`) n'y a
 * bougé (lot 303) : ces différences-là ont déjà été montrées et la réponse les couvre. L'autre appareil n'a changé
 * que des réglages où les deux s'accordent (ou qu'il a rendus égaux à ceux-ci) ; il n'y a rien de neuf à prendre.
 * Sans la valeur de chaque réglage dans la réponse (réponse d'avant le lot 303), faux.
 */
const onlyAnsweredDifferences = (
  answer: string | undefined,
  values: Record<string, unknown>,
  mine: Record<string, unknown>,
  upgrade: SportSettingsUpgrade
): boolean => {
  if (answer === undefined) return false;
  const kept = answeredLeafHashes(answer);
  if (kept.size === 0) return false;
  const now = settingsLeaves(rawSettings(values));
  // Un réglage absent de la réponse n'avait pas de valeur là-bas : il n'a pas bougé s'il n'en a toujours pas.
  return differingSettings(values, mine, upgrade).every((path) => {
    const text = now.get(path);
    const before = kept.get(shortHash(path));
    return text === undefined ? before === undefined : before === shortHash(text);
  });
};

/**
 * Le fichier porte des réglages pris de l'appareil `deviceId`, sans changement depuis (`SettingsSource`) : ce sont
 * les siens, d'avant peut-être, jamais à lui proposer.
 */
export const takenFromDevice = (file: SettingsFile, deviceId: string): boolean =>
  file.source?.device === deviceId && file.source.fingerprint === rawSettingsFingerprint(file.values);

/**
 * Réponses retenues, complétées par l'ancienne liste des fichiers vus
 * (`seen`, clés `settingsEntryKey`, d'avant les deux réponses) : un fichier
 * déjà vu, encore là, est tenu pour répondu tel qu'il est ; il ne revient que
 * s'il change.
 */
export const answeredWithSeen = (
  answered: AnsweredSettings | null,
  seen: ReadonlySet<string> | null,
  entries: readonly SettingsEntry[],
  upgrade: SportSettingsUpgrade = asIs
): Record<string, string> => {
  const merged: Record<string, string> = { ...answered };
  if (seen === null) return merged;
  for (const e of entries) {
    const key = settingsEntryKey(e);
    if (seen.has(key) && !(key in merged)) merged[key] = settingsFingerprint(e.file.values, upgrade);
  }
  return merged;
};

/**
 * Réponses retenues avec celle donnée à l'instant pour chacun de `entries`, tels qu'ils sont : ses empreintes
 * (`settingsFingerprint`), puis la valeur de chacun de ses réglages (`answeredLeaves`, lot 303).
 */
export const withAnsweredSettings = (
  answered: AnsweredSettings,
  entries: readonly SettingsEntry[],
  upgrade: SportSettingsUpgrade = asIs
): Record<string, string> => ({
  ...answered,
  ...Object.fromEntries(entries.map((e) => [
    settingsEntryKey(e), [settingsFingerprint(e.file.values, upgrade), ...answeredLeaves(e.file.values)].join(' '),
  ])),
});

/**
 * Fichiers d'autres appareils à proposer (bandeau « Garder les miens » ou
 * « Prendre ceux de … »), le plus récent en tête : ceux dont les réglages
 * diffèrent de ceux de l'appareil (`mine`, `settingsDiffer`), et ont changé
 * depuis la dernière réponse (`answered`). Des réglages identiques ne sont
 * jamais proposés ; un fichier répondu ne revient que si l'autre appareil a
 * changé un réglage où il diffère de celui-ci (`onlyAnsweredDifferences`,
 * lot 303 : une différence déjà répondue ne fait pas revenir le bandeau à
 * chaque autre changement là-bas) ; des réglages pris de cet appareil,
 * inchangés depuis (`takenFromDevice`), jamais.
 */
export const settingsToOffer = (
  entries: readonly SettingsEntry[],
  deviceId: string,
  mine: Record<string, unknown>,
  answered: AnsweredSettings,
  upgrade: SportSettingsUpgrade = asIs
): SettingsEntry[] =>
  entries
    .filter((e) => e.file.device?.id !== deviceId
      && !takenFromDevice(e.file, deviceId)
      && settingsDiffer(e.file.values, mine, upgrade)
      && !stillAnswered(answered[settingsEntryKey(e)], e.file.values, upgrade)
      && !onlyAnsweredDifferences(answered[settingsEntryKey(e)], e.file.values, mine, upgrade))
    .sort((a, b) => b.file.savedAt - a.file.savedAt);

/**
 * Fichiers d'autres appareils aux réglages identiques à ceux-ci (`settingsDiffer`), pas encore retenus tels qu'ils
 * sont : à tenir pour répondus (lot 294). Un réglage changé ensuite ici ne les fait pas proposer (ce serait proposer
 * de revenir en arrière) ; ils ne reviennent que si l'autre appareil change les siens.
 */
export const alikeSettingsToRemember = (
  entries: readonly SettingsEntry[],
  deviceId: string,
  mine: Record<string, unknown>,
  answered: AnsweredSettings,
  upgrade: SportSettingsUpgrade = asIs
): SettingsEntry[] =>
  entries.filter((e) => e.file.device?.id !== deviceId
    && !settingsDiffer(e.file.values, mine, upgrade)
    && !stillAnswered(answered[settingsEntryKey(e)], e.file.values, upgrade));

/**
 * Nom sous lequel ranger dans `reglages/` un fichier choisi à la main
 * (« Importer un fichier de réglages ») : celui du fichier du même appareil,
 * qu'il remplace ; sinon tiré du nom de l'appareil (du nom du fichier choisi
 * à défaut), suivi de 2, 3… s'il est déjà pris (`taken`, en minuscules).
 */
export const importedSettingsFileName = (
  file: SettingsFile,
  pickedName: string,
  entries: readonly SettingsEntry[],
  taken: ReadonlySet<string>
): string => {
  const sameDevice = file.device ? entries.find((e) => e.file.device?.id === file.device?.id) : undefined;
  if (sameDevice) return sameDevice.fileName;
  const base = deviceFileName(file.device?.name ?? pickedName.replace(/\.json$/i, '')).replace(/\.json$/, '');
  if (!taken.has(`${base}.json`)) return `${base}.json`;
  for (let n = 2; ; n++) {
    if (!taken.has(`${base}-${n}.json`)) return `${base}-${n}.json`;
  }
};

/** Nombre d'activités d'un fichier ; sans liste rangée, celles du premier lancement. */
export const settingsActivityCount = (file: SettingsFile): number => {
  const sport = file.values[SPORT_KEY];
  return readActivities(isObject(sport) ? sport.activities : undefined).length;
};

// --- Choix retenus ---

/** `tracker.sportSettings` sans les choix retenus (`SPORT_FIELD_CLASSES`). */
const withoutChoices = (sport: Record<string, unknown>): Record<string, unknown> => pickSportFields(sport, (c) => c !== 'choix');

/**
 * Empreinte des réglages qui voyagent, sans les choix retenus : ouvrir une
 * session de kite ou choisir l'activité d'un enregistrement n'est pas changer
 * un réglage, et ne doit pas dater les réglages de l'appareil.
 */
export const settingsSignature = (values: Record<string, unknown>): string => {
  const sportSettings = values[SPORT_KEY];
  if (!isObject(sportSettings)) return JSON.stringify(values);
  return JSON.stringify({ ...values, [SPORT_KEY]: withoutChoices(sportSettings) });
};

/**
 * Valeurs d'un fichier relues avec contrôle avant d'être reprises : chaque
 * profil du pratiquant (`tracker.runnerProfile`, rangé par clé) champ par
 * champ (`sanitizeRunnerProfile`) ; un profil qui n'a pas la forme d'une liste
 * rangée par clé n'est pas repris (celui de l'appareil reste).
 */
export const checkedValues = (values: Record<string, unknown>): Record<string, unknown> => {
  const key = STORAGE_KEYS.runnerProfile;
  if (!(key in values)) return values;
  const { [key]: profiles, ...rest } = values;
  if (!isObject(profiles)) return rest;
  return { ...rest, [key]: Object.fromEntries(Object.entries(profiles).map(([k, v]) => [k, sanitizeRunnerProfile(v, ROOT_GOAL)])) };
};

/**
 * Valeurs à prendre en reprenant le fichier d'un autre appareil (« Reprendre ») : les
 * siennes, sauf les choix retenus, qui restent ceux de cet appareil.
 */
export const adoptedValues = (raw: Record<string, unknown>, mine: Record<string, unknown>): Record<string, unknown> => {
  const theirs = checkedValues(raw);
  const theirSport = theirs[SPORT_KEY];
  if (!isObject(theirSport)) return theirs;
  const mySport = mine[SPORT_KEY];
  const myChoices = isObject(mySport) ? pickSportFields(mySport, (c) => c === 'choix') : {};
  return { ...theirs, [SPORT_KEY]: { ...withoutChoices(theirSport), ...myChoices } };
};

/**
 * Valeurs à prendre par « Prendre ceux de … » (le bandeau, lot 361) : les réglages à question de l'autre appareil, et
 * la tenue qui va avec sa liste d'activités ; le reste ne bouge pas ici (éléments fondus, choix retenus, réglages
 * inconnus, dont ceux que l'autre a seul sont ajoutés), hors du matériel et de la case « Zones » d'une activité que
 * sa liste n'a plus : elle est supprimée ici aussi. `{}` si son fichier n'a pas de réglages.
 */
export const askedValues = (theirs: Record<string, unknown>, mine: Record<string, unknown>, upgrade: SportSettingsUpgrade = asIs): Record<string, unknown> => {
  const theirSport = theirs[SPORT_KEY];
  if (!isObject(theirSport)) return {};
  const mySport = isObject(mine[SPORT_KEY]) ? mine[SPORT_KEY] : {};
  const listed = (sport: Record<string, unknown>) => new Set(readActivities(safeUpgrade(sport, upgrade).activities).map((a) => a.id));
  const kept = listed(theirSport);
  const gone = new Set([...listed(mySport)].filter((id) => !kept.has(id)));
  const settings: Record<string, unknown> = {
    ...pickSportFields(theirSport, (c) => c === undefined),
    ...pickSportFields(mySport, (c) => c !== 'question' && c !== 'tenue'),
    ...pickSportFields(theirSport, (c) => c === 'question' || c === 'tenue'),
  };
  if (gone.size > 0) {
    for (const field of ['gearGroups', 'hrZoneLines']) {
      const table = settings[field];
      if (isObject(table)) settings[field] = Object.fromEntries(Object.entries(table).filter(([id]) => !gone.has(id)));
    }
  }
  return { [SPORT_KEY]: settings };
};

// --- Ancien `reglages.json` ---

/** `folder` : reprendre le fichier ; `local` : l'écrire ; `same` : rien à faire. */
export type SettingsChoice = 'folder' | 'local' | 'same';

/** Règle d'avant le point 90, entre l'ancien `reglages.json` et l'appareil : le plus récent l'emporte. */
export const chooseSettings = (localSavedAt: number | null, folder: SettingsFile | null): SettingsChoice => {
  if (folder === null) return 'local';
  if (localSavedAt === null || folder.savedAt > localSavedAt) return 'folder';
  return folder.savedAt < localSavedAt ? 'local' : 'same';
};
