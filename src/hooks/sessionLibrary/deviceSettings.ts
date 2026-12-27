import { SETTINGS_DIR, SETTINGS_FILE, settingsPath } from '../../library/folderLayout';
import {
  TRAVELLING_KEYS, adoptedValues, alikeSettingsToRemember, answeredStates, answeredWithSeen, askedValues, buildSettingsFile, checkedValues,
  chooseSettings, cleanDeviceName, deviceFileName, freeDeviceName, importedSettingsFileName, isWritableSettingsFile, newestSettingsEntry,
  normalizedJson, ownSettingsEntry, parseSettingsFile, serializeSettingsFile, settingsEntryKey, settingsEntryName, settingsFileInfo,
  settingsSignature, settingsToOffer, sortedSettingsFiles, takenFromDevice, withAnsweredSettings, type SettingsEdits, type SettingsEntry,
  type SettingsFileInfo, type SportSettingsUpgrade,
} from '../../library/settingsFile';
import { ownSettingsFiles } from '../../library/resetPlan';
import { readPickedFile } from '../../platform/files';
import type { MemoryFolder } from '../../platform/memoryFolder';
import { isNativeApp } from '../../platform/runtime';
import { jsonStore, settleStoredWrites, storageStartupFailure } from '../../platform/storage';
import { upgradedStoredSettings, type StoredSettings } from '../../settings/activitySettings';
import { mergeSettings, readLocalSettingsEdits, trackSettingsEdits, type LocalSettingsEdits } from '../../settings/settingsMerge';
import { subscribeStoredSettings } from '../../settings/storedSettings';
import { syncRestingHrFile } from '../restingHrFile';
import { errorMessage, finiteOr, isObject, newId } from '../../core/basics';
import { STORAGE_KEYS } from '../../core/storageKeys';
import { libraryState, reportError, setState } from './store';
import { lib, unwritten } from './memory';
import { cancelRecordWrite, recordTimers, writeRecordNow } from './recordWrites';
import { flushCacheUpdate } from './cache';
import { queueOutdatedRefresh } from './summaryQueue';

/**
 * Réglages de l'appareil, un fichier par appareil dans `reglages/` (§10, point 90 ; lot 113) : rapprochement à
 * l'ouverture, fusion du matériel, des séances et du profil des autres appareils (lot 361), écriture différée, reprise du fichier d'un autre appareil, renommage, import ; et le vidage de
 * toutes les écritures en attente (`flushWrites`).
 */

/**
 * Écrit tout de suite les fiches et les réglages en attente d'écriture, puis le cache des fiches s'il
 * attendait. Les fiches dont la dernière écriture a échoué (`unwritten`) sont retentées : leur erreur
 * reste dite tant qu'elles ne sont pas écrites.
 */
export const flushWrites = async (): Promise<void> => {
  const files = [...new Set([...recordTimers.keys(), ...unwritten])];
  files.forEach(cancelRecordWrite);
  await Promise.all([
    ...files.map((file) => writeRecordNow(file)),
    ...(settingsTimer !== null ? [flushSettings()] : []),
  ]);
  await flushCacheUpdate();
};

/** Instant du dernier changement des réglages de l'appareil. */
const SETTINGS_SAVED_AT_KEY = STORAGE_KEYS.settingsSavedAt;

/** Identifiant et nom de l'appareil : propres à lui, ils ne voyagent pas. */
const DEVICE_ID_KEY = STORAGE_KEYS.deviceId;

const DEVICE_NAME_KEY = STORAGE_KEYS.deviceName;

/**
 * Ancienne liste des fichiers de réglages déjà vus (`settingsEntryKey`), d'avant les deux réponses du bandeau
 * (lot 242-3) : relue seulement, un fichier déjà vu étant tenu pour répondu tel qu'il est (`answeredWithSeen`).
 */
const SEEN_SETTINGS_KEY = STORAGE_KEYS.seenSettingsFiles;

/** Réponse au bandeau des réglages pour chaque fichier d'un autre appareil (`AnsweredSettings`). */
const ANSWERED_SETTINGS_KEY = STORAGE_KEYS.answeredSettings;

const SETTINGS_WRITE_DELAY_MS = 2000;

/** Après un réglage changé, les résumés périmés sont refaits ce délai écoulé depuis la dernière écriture. */
const SETTINGS_REFRESH_DELAY_MS = 1500;

let settingsTimer: ReturnType<typeof setTimeout> | null = null;

/** Vrai pendant qu'on applique des réglages repris : ce ne sont pas des changements de l'utilisateur. */
let applyingSettings = false;

/** Vrai pendant une remise à zéro (lot 252) : plus rien ne suit les réglages, ni ne réécrit le fichier de l'appareil. */
let resetting = false;

/** Remise à zéro : l'écriture différée du fichier de l'appareil est annulée, et plus rien ne suit les réglages. */
export const stopSettingsWrites = (): void => {
  resetting = true;
  if (settingsTimer !== null) clearTimeout(settingsTimer);
  settingsTimer = null;
};

/** Remise à zéro interrompue : les réglages sont de nouveau suivis. */
export const resumeSettingsWrites = (): void => {
  resetting = false;
};

const readLocalSavedAt = (): number | null => {
  const value = jsonStore.read<number>(SETTINGS_SAVED_AT_KEY);
  return finiteOr(value, null);
};

const localTravellingValues = (): Record<string, unknown> => {
  const values: Record<string, unknown> = {};
  for (const key of TRAVELLING_KEYS) {
    const value = jsonStore.read<unknown>(key);
    if (value !== null) values[key] = value;
  }
  return values;
};

/**
 * Réglages d'un fichier remis à cette version avant d'être comparés à ceux de l'appareil (lot 294) : ce que le
 * démarrage en ferait s'ils étaient pris. Un appareil mis à jour avant l'autre n'en fait plus proposer les réglages.
 */
const upgradeForComparison: SportSettingsUpgrade = (sport) =>
  upgradedStoredSettings(sport as StoredSettings) as Record<string, unknown>;

/** Empreinte au dernier rapprochement ou au dernier vrai changement. */
let lastSignature: string | null = null;

/** Dates des éléments fondus d'un appareil à l'autre (`settings/settingsMerge.ts`, lot 361) : elles voyagent dans le fichier de l'appareil. */
const SETTINGS_EDITS_KEY = STORAGE_KEYS.settingsEdits;

const readEdits = (): LocalSettingsEdits => readLocalSettingsEdits(jsonStore.read<unknown>(SETTINGS_EDITS_KEY));

const writeEdits = (next: LocalSettingsEdits): void => {
  // Texte exact : un fichier lu sans rien à retenir (`seen` vide) n'est pas un fichier jamais lu.
  if (JSON.stringify(next) !== JSON.stringify(readEdits())) jsonStore.write(SETTINGS_EDITS_KEY, next);
};

/** Réglages au dernier geste suivi (`watchDeviceSettings`) : ce qu'un geste y change prend sa date. */
let trackedValues: Record<string, unknown> = {};

/** Identifiant de l'appareil, tiré au hasard la première fois. */
export const deviceId = (): string => {
  const stored = jsonStore.read<string>(DEVICE_ID_KEY);
  if (typeof stored === 'string' && stored !== '') return stored;
  const id = newId();
  jsonStore.write(DEVICE_ID_KEY, id);
  return id;
};

/** Nom de l'appareil : celui qu'on lui a donné, sinon « Téléphone » sur Android, « PC » dans le navigateur. */
const deviceName = (): string => {
  const stored = jsonStore.read<string>(DEVICE_NAME_KEY);
  const name = typeof stored === 'string' ? cleanDeviceName(stored) : '';
  return name !== '' ? name : isNativeApp() ? 'Téléphone' : 'PC';
};

/** Dernière lecture de `reglages/`, tenue à jour par les écritures de l'appareil. */
let settingsEntries: SettingsEntry[] = [];

/** Fichiers de `reglages/` qui ne se lisent pas, à la dernière lecture : jamais écrits par-dessus. */
let unreadableSettings: string[] = [];

/** Dossier quitté (`detach`) : la dernière lecture de `reglages/` n'a plus d'objet. */
export const forgetSettingsEntries = (): void => {
  settingsEntries = [];
  unreadableSettings = [];
};

/**
 * Fichiers de `reglages/` : les lisibles, et les noms de ceux qui ne se
 * lisent pas (abîmés, ou d'un autre format). Ceux-ci ne sont ni proposés ni
 * repris, mais leur nom reste pris : on ne sait pas de quel appareil ils
 * sont, et l'appareil n'écrit jamais par-dessus (lot 143).
 */
const readSettingsListing = async (f: MemoryFolder): Promise<{ entries: SettingsEntry[]; unreadable: string[] }> => {
  const entries: SettingsEntry[] = [];
  const unreadable: string[] = [];
  for (const entry of await f.list(SETTINGS_DIR)) {
    if (entry.kind !== 'file' || !/\.json$/i.test(entry.name)) continue;
    const file = parseSettingsFile(await f.readText(settingsPath(entry.name)));
    if (file) entries.push({ fileName: entry.name, file });
    else unreadable.push(entry.name);
  }
  return { entries, unreadable };
};

/** Noms des fichiers de `reglages/` écrits par cet appareil : ceux que « Réglages d'usine » retire du dossier (lot 252). */
export const ownSettingsFileNames = async (f: MemoryFolder): Promise<string[]> => {
  const { entries } = await readSettingsListing(f);
  return ownSettingsFiles(entries.map((e) => ({ fileName: e.fileName, deviceId: e.file.device?.id ?? null })), deviceId());
};

/** Relit `reglages/` dans `settingsEntries` et `unreadableSettings`, et rend les lisibles. */
const readSettingsEntries = async (f: MemoryFolder): Promise<SettingsEntry[]> => {
  const listing = await readSettingsListing(f);
  settingsEntries = listing.entries;
  unreadableSettings = listing.unreadable;
  return listing.entries;
};

/** Liste de Réglages › Mémoire : le fichier de l'appareil en tête, puis les autres du plus récent au plus ancien. */
const publishSettingsFiles = (): void => {
  setState({ settingsFiles: sortedSettingsFiles(settingsEntries, deviceId()), deviceName: deviceName() });
};

/**
 * Un fichier de cet appareil dans `reglages/` vient d'une version plus récente : l'appareil n'écrit plus le sien
 * (ni réécrit, ni renommé, ni retiré) ; ses réglages changés ici restent sur l'appareil.
 */
const ownFileIsNewer = (id: string): boolean =>
  settingsEntries.some((e) => e.file.device?.id === id && !isWritableSettingsFile(e.file));

/**
 * Écrit le fichier de l'appareil, sous son nom, sauf s'il vient d'une version plus récente. Le fichier d'un autre
 * appareil qui porte déjà ce nom n'est jamais écrasé, ni un fichier qui ne se
 * lit pas, fût-il le sien : l'appareil prend un nom libre (« Téléphone 2 »)
 * et l'annonce. Son fichier précédent, sous un autre nom, est retiré. `takenFrom` : appareil dont les réglages
 * viennent d'être pris (`buildSettingsFile`), `partial` s'il ne s'agit que des réglages à question ; absent, le fichier
 * garde ce qu'il en disait.
 */
const writeOwnSettings = async (f: MemoryFolder, savedAt: number, takenFrom?: string | null, partial = false): Promise<void> => {
  // Stockage illisible au démarrage : les réglages en mémoire ne sont pas ceux de l'appareil, son fichier reste tel quel.
  // Mémoire en lecture seule : rien n'y est écrit.
  if (storageStartupFailure() || f.readOnly || ownFileIsNewer(deviceId())) {
    publishSettingsFiles();
    return;
  }
  const id = deviceId();
  const own = ownSettingsEntry(settingsEntries, id);
  const unreadable = new Set(unreadableSettings.map((n) => n.toLowerCase()));
  const othersFiles = new Set([...settingsEntries.filter((e) => e !== own).map((e) => e.fileName.toLowerCase()), ...unreadable]);
  const wanted = deviceName();
  const name = freeDeviceName(wanted, othersFiles);
  if (name !== wanted) {
    jsonStore.write(DEVICE_NAME_KEY, name);
    const blocked = deviceFileName(wanted);
    setState({
      message: unreadable.has(blocked) && !settingsEntries.some((e) => e !== own && e.fileName.toLowerCase() === blocked)
        ? `Cet appareil s'appelle désormais « ${name} » : le fichier de réglages ${blocked} du dossier ne se lit pas, il est gardé tel quel.`
        : `Cet appareil s'appelle désormais « ${name} » : un autre appareil du dossier s'appelle déjà « ${wanted} ».`,
    });
  }
  const fileName = deviceFileName(name);
  const file = buildSettingsFile(localTravellingValues(), savedAt, own?.file ?? null, { id, name }, takenFrom, readEdits().edits, partial);
  await f.writeText(settingsPath(fileName), serializeSettingsFile(file));
  if (own && own.fileName !== fileName) await f.remove(settingsPath(own.fileName));
  settingsEntries = [...settingsEntries.filter((e) => e !== own && e.fileName !== fileName), { fileName, file }];
  publishSettingsFiles();
};

const writeSettingsNow = async (): Promise<boolean> => {
  if (settingsTimer !== null) clearTimeout(settingsTimer);
  settingsTimer = null;
  const f = lib.folder;
  const savedAt = readLocalSavedAt();
  if (!f || savedAt === null) return true;
  try {
    await readSettingsEntries(f);
    await writeOwnSettings(f, savedAt);
    return true;
  } catch (err) {
    setState({ error: `Réglages non recopiés dans le dossier : ${errorMessage(err, 'erreur inconnue')}` });
    return false;
  }
};

/** La dernière écriture lancée du fichier de l'appareil, peut-être encore en vol ; rend faux si elle a échoué. */
let settingsWrite: Promise<boolean> = Promise.resolve(true);

const flushSettings = async (): Promise<void> => {
  settingsWrite = writeSettingsNow();
  await settingsWrite;
};

/**
 * Finit d'écrire les réglages en vigueur dans le fichier de l'appareil, avant que la synchronisation n'en garde l'ancienne
 * version (`syncReplaced.ts`) : l'écriture en vol s'attend, celle qui attendait son délai part, celle qui a échoué est
 * retentée. Lève si le fichier reste en retard.
 */
export const settleOwnSettings = async (): Promise<void> => {
  const written = await settingsWrite;
  if (settingsTimer !== null || !written) await flushSettings();
  if (!(await settingsWrite)) throw new Error('Réglages non recopiés dans le dossier.');
};

/**
 * Après la mise à jour des activités au démarrage (`upgradeStoredActivities`),
 * qui n'est pas un changement de l'utilisateur : le fichier de l'appareil est
 * récrit à la même date, et l'empreinte recalée, pour que le premier choix
 * retenu écrit ensuite ne date pas les réglages. Le bandeau est revu sur les
 * réglages mis à jour : celui proposé à l'ouverture, d'avant la mise à jour,
 * peut ne plus valoir (lot 294).
 */
export const settingsUpgraded = async (): Promise<void> => {
  await lib.opening;
  lastSignature = settingsSignature(localTravellingValues());
  await flushSettings();
  if (lib.folder) offerNewSettings();
  // Pré-réglages changés par la mise à jour : un geste comme un autre, pris en compte après l'ouverture.
  void queueOutdatedRefresh();
};

/** Ancienne liste des fichiers déjà vus (`settingsEntryKey`) ; `null` si l'appareil n'en a pas. */
const readSeenSettings = (): Set<string> | null => {
  const raw = jsonStore.read<unknown>(SEEN_SETTINGS_KEY);
  return Array.isArray(raw) ? new Set(raw.filter((key): key is string => typeof key === 'string')) : null;
};

/**
 * Réponses retenues, complétées par l'ancienne liste des fichiers vus pour les fichiers lus. Ce complément est
 * écrit aussitôt : l'empreinte d'un fichier vu est celle du jour où il est passé de l'ancienne liste aux réponses,
 * et le bandeau revient dès que l'autre appareil change ses réglages.
 */
const readAnsweredSettings = (): Record<string, string> => {
  const raw = jsonStore.read<unknown>(ANSWERED_SETTINGS_KEY);
  const answered = isObject(raw)
    ? Object.fromEntries(Object.entries(raw).filter((pair): pair is [string, string] => typeof pair[1] === 'string'))
    : null;
  const merged = answeredWithSeen(answered, readSeenSettings(), settingsEntries, upgradeForComparison);
  // `answeredWithSeen` ne fait qu'ajouter : une clé de plus est un fichier vu qui passe aux réponses.
  if (Object.keys(merged).length !== Object.keys(answered ?? {}).length) jsonStore.write(ANSWERED_SETTINGS_KEY, merged);
  return merged;
};

/** Retient la réponse donnée pour chacun de `entries`, tels qu'ils sont : ils ne reviennent que s'ils changent. */
const markSettingsAnswered = (entries: readonly SettingsEntry[]): void => {
  jsonStore.write(ANSWERED_SETTINGS_KEY, withAnsweredSettings(readAnsweredSettings(), entries, upgradeForComparison));
};

/** L'appareil vient de reprendre tout seul le plus récent : les fichiers déjà là sont tenus pour répondus. */
const markOthersAnswered = (): void => {
  const id = deviceId();
  markSettingsAnswered(settingsEntries.filter((e) => e.file.device?.id !== id));
};

/**
 * Propose, s'il y en a, les réglages d'un autre appareil qui diffèrent de ceux-ci et ont changé depuis la dernière
 * réponse (`settingsToOffer`) : le bandeau reste jusqu'à « Garder les miens » ou « Prendre ceux de … ». Une
 * proposition affichée reste la même tant qu'elle vaut.
 */
const offerNewSettings = (): void => {
  const id = deviceId();
  // Réglages identiques à ceux-ci, vus : retenus tels qu'ils sont, ils ne seront pas proposés si l'on change les siens
  // ici (lot 294). Pas sur un stockage illisible au démarrage : les réglages en mémoire ne sont pas ceux de l'appareil.
  const local = localTravellingValues();
  if (storageStartupFailure() === null) {
    const alike = alikeSettingsToRemember(settingsEntries, id, local, readAnsweredSettings(), upgradeForComparison);
    if (alike.length > 0) markSettingsAnswered(alike);
  }
  const offers = settingsToOffer(settingsEntries, id, local, readAnsweredSettings(), upgradeForComparison);
  const previous = libraryState().settingsOffer;
  const offer = (previous ? offers.find((e) => e.fileName === previous.fileName) : undefined) ?? offers[0];
  setState({ settingsOffer: offer ? settingsFileInfo(offer, id) : null });
};

/**
 * « Garder les miens » : les réglages de l'appareil restent ; la réponse est retenue pour le fichier `fileName`, tel
 * qu'il est, qui ne revient que si l'autre appareil change les siens. Le bandeau passe à un autre fichier à
 * proposer, s'il y en a.
 */
export const keepOwnSettings = (fileName: string): void => {
  const entry = settingsEntries.find((e) => e.fileName === fileName);
  if (entry) markSettingsAnswered([entry]);
  setState({ settingsOffer: null });
  offerNewSettings();
};

/** Remplace les réglages de l'appareil par `values`, clé par clé ; rend vrai si l'un d'eux a changé. */
const applySettingsValues = (values: Record<string, unknown>): boolean => {
  let changed = false;
  applyingSettings = true;
  try {
    for (const key of TRAVELLING_KEYS) {
      if (!(key in values)) continue;
      if (JSON.stringify(jsonStore.read<unknown>(key)) === JSON.stringify(values[key])) continue;
      jsonStore.write(key, values[key]);
      changed = true;
    }
  } finally {
    applyingSettings = false;
    trackedValues = localTravellingValues();
  }
  return changed;
};

/**
 * Prend des fichiers des autres appareils ce qui passe sans question (matériel, « Zones », séances gardées, tests,
 * profil ; lot 361), le plus récent l'emportant élément par élément (`mergeSettings`). Ce n'est pas un geste : ni la
 * date des réglages ni la page ne bougent, ces champs se lisent en direct. Rien sur un stockage illisible ou une mémoire
 * en lecture seule, ni pendant un enregistrement (la relecture suivante s'en charge), sauf `asked` : l'utilisateur vient
 * de prendre les réglages d'un autre appareil. Un fichier sans appareil ou d'une version plus récente est laissé.
 */
const mergeOtherSettings = (f: MemoryFolder, asked = false): void => {
  if (storageStartupFailure() || f.readOnly || (!asked && !canReload())) return;
  const id = deviceId();
  // Un appareil renommé peut avoir deux fichiers : le plus récent seul parle pour lui.
  const latest = new Map<string, SettingsEntry>();
  for (const e of [...settingsEntries].sort((a, b) => a.file.savedAt - b.file.savedAt)) {
    if (e.file.device && e.file.device.id !== id && isWritableSettingsFile(e.file)) latest.set(settingsEntryKey(e), e);
  }
  if (latest.size === 0) return;
  const answered = readAnsweredSettings();
  const mine = localTravellingValues();
  let values = mine;
  let local = readEdits();
  for (const [key, entry] of latest) {
    const { file } = entry;
    try {
      const merged = mergeSettings(values, local.edits, {
        values: file.values, edits: file.edits ?? {}, savedAt: file.savedAt, seen: local.seen[key],
        answered: answeredStates(answered[key], file.values), takenFromHere: takenFromDevice(file, id) && !file.source?.partial,
        mine: { answered: answeredStates(answered[key], mine), savedAt: readLocalSavedAt() ?? 0 },
      }, local.floor);
      values = merged.values;
      local = { ...local, edits: merged.edits, seen: { ...local.seen, [key]: { at: file.savedAt, paths: merged.seen } } };
    } catch (err) {
      // Un fichier d'une forme inattendue n'empêche ni les autres, ni l'ouverture.
      reportError(`Réglages de « ${settingsEntryName(entry)} » non relus : ${errorMessage(err, 'erreur inconnue')}`);
    }
  }
  if (values !== mine) applySettingsValues(values);
  writeEdits(local);
};

/**
 * Rapproche les réglages de l'appareil et le dossier, à l'ouverture et à
 * « Mettre à jour ». Rend vrai si des réglages du dossier ont remplacé ceux de
 * l'appareil : les pages déjà affichées ne les voient qu'après un
 * rechargement.
 * - Appareil neuf, sans réglage daté : il reprend le fichier le plus récent
 *   du dossier (l'ancien `reglages.json` à défaut), et le dit.
 * - Appareil sans fichier à lui, avec un ancien `reglages.json` : la règle
 *   d'avant le point 90 joue une dernière fois (le plus récent l'emporte).
 * - Sinon, les réglages de l'appareil sont les siens, quoi que contiennent
 *   les autres fichiers.
 * Le matériel, les séances gardées, les tests et le profil des autres appareils
 * sont ensuite fondus dans les siens (`mergeOtherSettings`, lot 361), sans que
 * cela compte pour un remplacement. L'appareil écrit son fichier s'il manque
 * ou diffère, et l'ancien `reglages.json` est retiré. Les réglages d'un autre
 * appareil qui diffèrent des siens lui sont proposés (`offerNewSettings`).
 */
const syncSettings = async (f: MemoryFolder): Promise<boolean> => {
  const id = deviceId();
  await readSettingsEntries(f);
  const own = ownSettingsEntry(settingsEntries, id);
  const legacy = parseSettingsFile(await f.readText(SETTINGS_FILE));
  let savedAt = readLocalSavedAt();
  let changed = false;
  let autoAdopted = false;
  // Stockage illisible au démarrage : l'appareil peut se croire neuf sans l'être, rien n'est repris de lui-même.
  const startupFailed = storageStartupFailure() !== null;
  if (savedAt === null && !startupFailed) {
    const newest = own ?? newestSettingsEntry(settingsEntries);
    const source = newest?.file ?? legacy;
    if (source) {
      autoAdopted = true;
      changed = applySettingsValues(adoptedValues(source.values, localTravellingValues()));
      // Avec leurs dates : un retrait fait là-bas ne revient pas ici d'un troisième appareil.
      writeEdits({ ...readEdits(), edits: source.edits ?? {} });
      savedAt = source.savedAt;
      if (newest && newest !== own) setState({ message: `Réglages repris de « ${settingsEntryName(newest)} », le fichier le plus récent du dossier.` });
    }
  } else if (!own && legacy && chooseSettings(savedAt, legacy) === 'folder') {
    changed = applySettingsValues(checkedValues(legacy.values));
    savedAt = legacy.savedAt;
  }
  if (savedAt === null) savedAt = Date.now();
  jsonStore.write(SETTINGS_SAVED_AT_KEY, savedAt);
  if (autoAdopted) markOthersAnswered();
  mergeOtherSettings(f);
  lastSignature = settingsSignature(localTravellingValues());
  const upToDate = own !== null && own.file.savedAt === savedAt && own.fileName === deviceFileName(deviceName())
    && settingsSignature(own.file.values) === lastSignature && sameEdits(own.file.edits, readEdits().edits);
  if (upToDate) publishSettingsFiles();
  else await writeOwnSettings(f, savedAt);
  if (legacy && !startupFailed && !f.readOnly) await f.remove(SETTINGS_FILE);
  offerNewSettings();
  return changed;
};

const sameEdits = (a: SettingsEdits | undefined, b: SettingsEdits): boolean => normalizedJson(a) === normalizedJson(b);

/** `syncSettings`, dont l'échec est dit sans empêcher d'ouvrir ni de relire le dossier. */
export const syncSettingsSafely = async (f: MemoryFolder): Promise<boolean> => {
  // Tests de FC repos (`fc-repos.json`) : leur échec est dit, sans empêcher les réglages ni l'ouverture.
  await syncRestingHrFile(f).catch((err: unknown) =>
    reportError(`Tests de FC repos du dossier non relus : ${errorMessage(err, 'erreur inconnue')}`));
  try {
    return await syncSettings(f);
  } catch (err) {
    reportError(`Réglages du dossier non relus : ${errorMessage(err, 'erreur inconnue')}`);
    return false;
  }
};

/**
 * Prend les réglages du fichier d'un autre appareil. `tout` (« Reprendre », Réglages › Mémoire) : ses activités et
 * leurs réglages, profil, matériel et séances du compteur remplacent ceux de cet appareil, dont seuls les choix retenus
 * restent (`adoptedValues`) ; ce qui diffère est daté de ce geste, et l'autre appareil suivra (lot 361). `question` (« Prendre
 * ceux de … », le bandeau) : ses seuls réglages à question (`askedValues`), le reste passant de lui-même, le plus récent
 * l'emportant. Le fichier de l'appareil est récrit, puis la page se recharge, sauf pendant un enregistrement.
 */
export const adoptSettingsFile = async (fileName: string, scope: 'tout' | 'question' = 'tout'): Promise<void> => {
  await lib.opening;
  const f = lib.folder;
  if (!f) return;
  try {
    const file = parseSettingsFile(await f.readText(settingsPath(fileName)));
    if (!file) {
      setState({ error: `Fichier de réglages illisible : ${fileName}.` });
      return;
    }
    if (settingsTimer !== null) clearTimeout(settingsTimer);
    settingsTimer = null;
    await readSettingsEntries(f);
    const now = Date.now();
    const before = localTravellingValues();
    applySettingsValues(scope === 'question' ? askedValues(file.values, before, upgradeForComparison) : adoptedValues(file.values, before));
    // Des réglages demandés à un autre appareil : « Réglages d'usine » ne retient plus les siens.
    const local = readEdits();
    writeEdits({ ...local, edits: trackSettingsEdits(local.edits, before, localTravellingValues(), now), floor: 0 });
    if (scope === 'question') mergeOtherSettings(f, true);
    jsonStore.write(SETTINGS_SAVED_AT_KEY, now);
    lastSignature = settingsSignature(localTravellingValues());
    // Réponse retenue : ses réglages ne sont plus proposés tant que l'autre appareil ne les change pas.
    markSettingsAnswered([{ fileName, file }]);
    // Le fichier dit de qui viennent ses réglages : cet appareil-là ne se les voit pas proposer en retour (lot 294).
    await writeOwnSettings(f, now, file.device?.id ?? null, scope === 'question');
    setState({ message: `Réglages repris de « ${settingsEntryName({ fileName, file })} ».`, settingsOffer: null });
    await applySettingsChange(true);
  } catch (err) {
    setState({ error: `Reprise des réglages impossible : ${errorMessage(err, 'erreur inconnue')}` });
  }
};

/**
 * Renomme l'appareil, et son fichier de réglages avec lui. Rend la raison
 * d'un refus (nom vide, ou déjà porté par le fichier d'un autre appareil),
 * sinon `null`.
 */
export const renameDevice = async (raw: string): Promise<string | null> => {
  const name = cleanDeviceName(raw);
  if (name === '') return 'Donnez un nom à cet appareil.';
  if (name === deviceName()) return null;
  await lib.opening;
  const f = lib.folder;
  try {
    const { entries, unreadable } = f ? await readSettingsListing(f) : { entries: [], unreadable: [] };
    const own = ownSettingsEntry(entries, deviceId());
    const clash = entries.find((e) => e !== own && e.fileName.toLowerCase() === deviceFileName(name));
    if (clash) return `Le fichier ${clash.fileName} est déjà celui de « ${settingsEntryName(clash)} » : choisissez un autre nom.`;
    const unreadableClash = unreadable.find((n) => n.toLowerCase() === deviceFileName(name));
    if (unreadableClash) return `Le fichier ${unreadableClash} du dossier ne se lit pas et porte déjà ce nom : choisissez un autre nom.`;
    // Fichier de l'appareil écrit par une version plus récente : jamais réécrit ni renommé, donc le nom reste.
    if (own && !isWritableSettingsFile(own.file)) {
      return 'Renommage impossible : le fichier de réglages de cet appareil vient d\'une version plus récente de Tracker.';
    }
    jsonStore.write(DEVICE_NAME_KEY, name);
    if (!f) {
      setState({ deviceName: name });
      return null;
    }
    settingsEntries = entries;
    unreadableSettings = unreadable;
    await writeOwnSettings(f, readLocalSavedAt() ?? Date.now());
    return null;
  } catch (err) {
    return `Renommage impossible : ${errorMessage(err, 'erreur inconnue')}`;
  }
};

/**
 * « Importer un fichier de réglages » (Réglages › Mémoire) : le fichier
 * choisi est rangé tel quel dans `reglages/`, comme s'il y avait été déposé,
 * et tenu pour répondu (le bandeau ne le propose pas : la question suit l'import). Il sert là où l'on ne peut
 * rien déposer à la main : la mémoire du navigateur (Firefox). Rend le
 * fichier rangé, ou la raison d'un refus.
 */
export const importSettingsFile = async (picked: File): Promise<{ file: SettingsFileInfo } | { refusal: string }> => {
  await lib.opening;
  const f = lib.folder;
  if (!f) return { refusal: 'Aucune mémoire ouverte.' };
  try {
    const text = await readPickedFile(picked);
    const file = parseSettingsFile(text);
    if (!file) return { refusal: `${picked.name} n'est pas un fichier de réglages de Tracker.` };
    const id = deviceId();
    if (file.device?.id === id) return { refusal: `${picked.name} est le fichier de réglages de cet appareil.` };
    await readSettingsEntries(f);
    const taken = new Set((await f.list(SETTINGS_DIR)).map((e) => e.name.toLowerCase()));
    const fileName = importedSettingsFileName(file, picked.name, settingsEntries, taken);
    // Le fichier que l'import remplacerait vient d'une version plus récente : il reste tel quel.
    const replaced = settingsEntries.find((e) => e.fileName === fileName);
    if (replaced && !isWritableSettingsFile(replaced.file)) return { refusal: 'Import impossible : une version plus récente y est déjà.' };
    await f.writeText(settingsPath(fileName), text);
    const entry: SettingsEntry = { fileName, file };
    settingsEntries = [...settingsEntries.filter((e) => e.fileName !== fileName), entry];
    markSettingsAnswered([entry]);
    publishSettingsFiles();
    return { file: settingsFileInfo(entry, id) };
  } catch (err) {
    return { refusal: `Import impossible : ${errorMessage(err, 'erreur inconnue')}` };
  }
};

/** Interface affichée (`startLibraryUi`) : des réglages repris du dossier rechargent alors la page. */
let uiStarted = false;

/** Faux pendant ce qu'un rechargement interromprait (un enregistrement). */
let canReload: () => boolean = () => true;

/** Vrai une fois l'interface affichée (`startLibraryUi`). */
export const libraryUiStarted = (): boolean => uiStarted;

/**
 * Les pages lisent les réglages à leur premier affichage : des réglages repris
 * du dossier après le démarrage ne s'appliquent qu'en rechargeant. Jamais
 * pendant un enregistrement.
 */
export const applySettingsChange = async (changed: boolean): Promise<void> => {
  if (!changed || !uiStarted) return;
  if (canReload()) {
    // Fiches et réglages en attente d'écriture d'abord : le rechargement les perdrait (E-B7). De même, sur le
    // téléphone, le stockage natif, qui écrit en arrière-plan : réglages pris et réponse retenue (lot 294).
    await flushWrites();
    await settleStoredWrites();
    window.location.reload();
  } else {
    setState({ message: 'Réglages repris du dossier : ils s\'appliqueront au prochain lancement.' });
  }
};

/**
 * Une fois l'interface affichée : un réglage qui voyage, changé ici, date les réglages de l'appareil (et l'élément
 * changé, s'il se fond d'un appareil à l'autre) et réécrit son fichier un instant plus tard ; un réglage d'activité qui change les résumés les fait refaire. `isBusy` dit si
 * un rechargement interromprait quelque chose (`applySettingsChange`).
 */
export const watchDeviceSettings = (isBusy: () => boolean): void => {
  uiStarted = true;
  canReload = () => !isBusy();
  trackedValues = localTravellingValues();
  jsonStore.subscribe((key) => {
    if (applyingSettings || resetting || !(TRAVELLING_KEYS as readonly string[]).includes(key)) return;
    const values = localTravellingValues();
    const signature = settingsSignature(values);
    if (signature === lastSignature) return;
    lastSignature = signature;
    const now = Date.now();
    // Matériel, « Zones », séances, tests ou profil changés, d'où que ce soit : leur date les fera passer (lot 361).
    const local = readEdits();
    writeEdits({ ...local, edits: trackSettingsEdits(local.edits, trackedValues, values, now) });
    trackedValues = values;
    jsonStore.write(SETTINGS_SAVED_AT_KEY, now);
    if (settingsTimer !== null) clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => void flushSettings(), SETTINGS_WRITE_DELAY_MS);
  });
  // Réglage d'activité changé (seuil, foil…) : un geste, et les résumés de l'activité sont refaits, une fois
  // la saisie posée (elle écrit à chaque touche). Pas pour des réglages repris du dossier : la page se
  // recharge, ou ils valent au prochain lancement, dont la comparaison voit le geste (`attach`).
  let settingsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  subscribeStoredSettings(() => {
    if (applyingSettings || resetting) return;
    if (settingsRefreshTimer !== null) clearTimeout(settingsRefreshTimer);
    settingsRefreshTimer = setTimeout(() => {
      settingsRefreshTimer = null;
      if (resetting) return;
      void queueOutdatedRefresh();
    }, SETTINGS_REFRESH_DELAY_MS);
  });
};
