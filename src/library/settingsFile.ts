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
 * autre appareil quand ils diffèrent (`settingsToOffer`, lot 242-3). Seul un appareil neuf, sans réglage à lui,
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
}

export interface SettingsFile {
  format: typeof SETTINGS_FORMAT;
  version: number;
  /** Instant du dernier changement de réglage, en millisecondes. */
  savedAt: number;
  /** Appareil qui l'a écrit ; `null` pour un fichier de la version 1. */
  device: SettingsDevice | null;
  /** Appareil dont ces réglages ont été pris, s'il y en a un (lot 294) ; absent des fichiers d'avant. */
  source?: SettingsSource;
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
    ? { device: raw.device, fingerprint: raw.fingerprint }
    : null;

export const parseSettingsFile = (text: string | null): SettingsFile | null => {
  if (text === null) return null;
  const raw = parseJson(text);
  if (!isObject(raw) || raw.format !== SETTINGS_FORMAT) return null;
  if (typeof raw.version !== 'number' || typeof raw.savedAt !== 'number' || !isFinite(raw.savedAt)) return null;
  if (!isObject(raw.values)) return null;
  const source = readSource(raw.source);
  return {
    format: SETTINGS_FORMAT, version: raw.version, savedAt: raw.savedAt, device: readDevice(raw.device), ...(source ? { source } : {}),
    values: raw.values,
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
 * absent, celui de `previous` reste tant que son empreinte est encore celle des valeurs : un réglage changé depuis,
 * le fichier ne se dit plus pris d'un autre appareil (lot 309).
 */
export const buildSettingsFile = (
  values: Record<string, unknown>,
  savedAt: number,
  previous: SettingsFile | null = null,
  device: SettingsDevice | null = null,
  takenFrom?: string | null
): SettingsFile => {
  const merged = { ...previous?.values, ...values };
  const fingerprint = rawSettingsFingerprint(merged);
  const kept = previous?.source?.fingerprint === fingerprint ? previous.source : undefined;
  const source = takenFrom === undefined ? kept : takenFrom === null ? undefined : { device: takenFrom, fingerprint };
  return { format: SETTINGS_FORMAT, version: SETTINGS_VERSION, savedAt, device, ...(source ? { source } : {}), values: merged };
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
const normalizedJson = (value: unknown): string | undefined => {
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

/**
 * Tenue des réglages, qui n'en est pas un : versions de la liste d'activités et des pré-réglages (posées par toute
 * écriture, ou par la mise à jour d'une version), ancienne allure imposée par support, abandonnée.
 */
const BOOKKEEPING = ['activitiesVersion', 'presetsVersion', 'referenceSpeeds'];

/** `tracker.sportSettings` sans les choix retenus ni la tenue. */
const settingsProper = (sport: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(sport).filter(([k]) => !REMEMBERED_CHOICES.includes(k) && !BOOKKEEPING.includes(k)));

/**
 * Ce que « Prendre ceux de … » donnerait sur cet appareil : les réglages qui voyagent, contrôlés comme à la reprise
 * (`checkedValues`), remis à la version de cette application (`upgrade` : ce que son démarrage ferait), sans les
 * choix retenus, qui restent ceux de l'appareil (`adoptedValues`), ni la tenue ; la liste des activités relue
 * (`readActivities` : absente, celle du premier lancement). Une remise qui lève (réglages d'une forme inattendue)
 * laisse les réglages tels quels.
 */
const comparableSettings = (values: Record<string, unknown>, upgrade: SportSettingsUpgrade): Record<string, unknown> => {
  const checked = checkedValues(values);
  const picked: Record<string, unknown> = {};
  for (const key of TRAVELLING_KEYS) {
    if (!(key in checked)) continue;
    const value = checked[key];
    if (key !== SPORT_KEY || !isObject(value)) {
      picked[key] = value;
      continue;
    }
    let sport = value;
    try {
      sport = upgrade(value);
    } catch {
      // Tels quels.
    }
    picked[key] = { ...settingsProper(sport), activities: readActivities(sport.activities) };
  }
  return picked;
};

/**
 * Les réglages d'un autre appareil (`theirs`, valeurs de son fichier)
 * changeraient ceux de cet appareil (`mine`) s'ils étaient pris : une clé qui
 * voyage, présente dans son fichier, a une autre valeur ici, une fois les deux
 * remis à la version de cette application (`upgrade`). Ni les choix retenus, ni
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
const shortHash = (text: string): string => {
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
    picked[key] = key === SPORT_KEY && isObject(value)
      ? Object.fromEntries(Object.entries(value).filter(([k]) => !REMEMBERED_CHOICES.includes(k)))
      : value;
  }
  return hashText(canonicalJson(picked));
};

/** Le fichier n'a pas changé depuis la réponse `answer` (`AnsweredSettings`) : l'une de ses empreintes y est encore. */
const stillAnswered = (answer: string | undefined, values: Record<string, unknown>, upgrade: SportSettingsUpgrade): boolean => {
  if (answer === undefined) return false;
  const kept = new Set(answer.split(' '));
  return settingsFingerprint(values, upgrade).split(' ').some((fp) => kept.has(fp)) || kept.has(legacyFingerprint(values));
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
  const kept = new Map<string, string>();
  for (const word of answer.split(' ')) {
    const match = /^p:([0-9a-z]+)\.([0-9a-z]+)$/.exec(word);
    if (match) kept.set(match[1], match[2]);
  }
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

/**
 * Choix retenus d'une fois sur l'autre, qui ne sont pas des réglages : le
 * support ou l'activité du module (`sport`, l'ancienne clé, et
 * `moduleActivity`), l'activité proposée à l'enregistrement, la dernière
 * séance lancée au compteur, du fractionné comme du Timer, et les dernières
 * bornes de la course à bornes.
 */
const REMEMBERED_CHOICES = ['sport', 'moduleActivity', 'recordActivity', 'lastIntervalWorkout', 'lastTimerWorkout', 'heartBands'];

/**
 * Empreinte des réglages qui voyagent, sans les choix retenus : ouvrir une
 * session de kite ou choisir l'activité d'un enregistrement n'est pas changer
 * un réglage, et ne doit pas dater les réglages de l'appareil.
 */
export const settingsSignature = (values: Record<string, unknown>): string => {
  const sportSettings = values[SPORT_KEY];
  if (!isObject(sportSettings)) return JSON.stringify(values);
  const settings = Object.fromEntries(Object.entries(sportSettings).filter(([key]) => !REMEMBERED_CHOICES.includes(key)));
  return JSON.stringify({ ...values, [SPORT_KEY]: settings });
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
 * Valeurs à prendre en reprenant le fichier d'un autre appareil : les
 * siennes, sauf les choix retenus, qui restent ceux de cet appareil.
 */
export const adoptedValues = (raw: Record<string, unknown>, mine: Record<string, unknown>): Record<string, unknown> => {
  const theirs = checkedValues(raw);
  const theirSport = theirs[SPORT_KEY];
  if (!isObject(theirSport)) return theirs;
  const mySport = mine[SPORT_KEY];
  const settings: Record<string, unknown> = Object.fromEntries(Object.entries(theirSport).filter(([key]) => !REMEMBERED_CHOICES.includes(key)));
  if (isObject(mySport)) for (const key of REMEMBERED_CHOICES) if (key in mySport) settings[key] = mySport[key];
  return { ...theirs, [SPORT_KEY]: settings };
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
