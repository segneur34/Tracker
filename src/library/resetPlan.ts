import { plural } from '../core/basics';
import { WATCH_DIR, tempSuffixOf } from '../core/folderNames';
import { STORAGE_KEY_PREFIX, STORAGE_KEYS, type StorageKeyName } from '../core/storageKeys';
import type { FolderEntry, MemoryFolder } from '../platform/memoryFolder';
import {
  JOURNALS_DIR, MARKER_FILE, README_FILE, RESTING_HR_FILE, ROUTES_DIR, SESSIONS_DIR, SETTINGS_DIR, SETTINGS_FILE,
} from './folderLayout';
import { TRASH_DIR, TRASH_INDEX_FILE, isTrashDirName } from './trash';
import { SYNC_DIR, isSyncId, markerTextWithoutId } from './syncBase';
import { WATCH_TRACE_LOG_FILE, readWatchTraceName } from './watchTraces';

/**
 * Remise à zéro (Réglages › Mémoire, lot 252) : ce que chacun des deux boutons efface, sans rien effacer ici.
 *
 * - « Réglages d'usine » : les réglages de l'appareil reviennent à leur défaut (activités créées, listes de matériel
 *   et séances du compteur comprises), et son fichier de réglages quitte le dossier mémoire ; sessions, itinéraires,
 *   profil du pratiquant et tests de FC repos restent.
 * - « Tout supprimer » : tout ce que l'application a écrit sur cet appareil, clés et fichiers du dossier mémoire, et
 *   seulement cela : un fichier qu'elle n'a pas écrit, ou rangé hors de ses sous-dossiers, reste en place.
 *
 * Le dossier désigné reste désigné dans les deux cas (`memoryFolder`).
 */

/** Rôle d'une clé de l'appareil : réglage (effacé par les deux boutons), donnée (par « Tout supprimer » seulement), dossier désigné (jamais). */
export type KeyClass = 'reglage' | 'donnee' | 'dossier';

/**
 * Chaque clé de l'appareil, classée. Le typage oblige à classer une clé ajoutée plus tard à `STORAGE_KEYS`.
 * `settingsSavedAt` est une donnée : « Réglages d'usine » le pose à maintenant au lieu de le retirer, sans quoi
 * l'appareil se croirait neuf et reprendrait de lui-même le fichier de réglages d'un autre appareil.
 */
export const KEY_CLASSES: Record<StorageKeyName, KeyClass> = {
  sportSettings: 'reglage',
  runnerProfile: 'donnee',
  theme: 'reglage',
  sections: 'reglage',
  profil: 'reglage',
  tutoriels: 'reglage',
  statistiques: 'reglage',
  panelSizes: 'reglage',
  partage: 'reglage',
  libraryCache: 'donnee',
  settingsSavedAt: 'donnee',
  deviceId: 'donnee',
  deviceName: 'donnee',
  seenSettingsFiles: 'reglage',
  // Retirées, les réponses au bandeau des réglages laissent proposer de nouveau ceux des autres appareils : proposés, jamais repris d'office.
  answeredSettings: 'reglage',
  // Dates des réglages fondus d'un appareil à l'autre : « Réglages d'usine » les récrit au lieu de les retirer
  // (`editsAfterFactoryReset`), sans quoi la fusion ramènerait aussitôt le matériel et les séances effacés.
  settingsEdits: 'donnee',
  summaryGestures: 'donnee',
  sailingNotes: 'donnee',
  followedTrace: 'donnee',
  intervalRun: 'donnee',
  watchClosedTimer: 'donnee',
  watchDeparture: 'donnee',
  stopwatch: 'donnee',
  fondCarte: 'reglage',
  carteOrientee: 'reglage',
  restingHr: 'donnee',
  planning: 'reglage',
  routeList: 'reglage',
  // Profil de calcul des itinéraires envoyé à BRouter : un fichier fabriqué par l'application, pas un choix.
  brouterProfile: 'donnee',
  // Ceintures retenues : un réglage (réponse du 04/12).
  heartRateBelt: 'reglage',
  heartRateBelts: 'reglage',
  memoryFolder: 'dossier',
  permissionsSeenVersion: 'donnee',
  autostartOpened: 'donnee',
  tileCache: 'reglage',
  tileUrls: 'reglage',
  rechercheLieu: 'reglage',
  zoneAlertTarget: 'donnee',
  brouillons: 'donnee',
  itineraireEnCours: 'donnee',
  montreImports: 'donnee',
  premierLancement: 'donnee',
  // Morceaux de traces tirés des sessions, pas un choix.
  carteProfil: 'donnee',
};

const keysOf = (wanted: (c: KeyClass) => boolean): string[] =>
  (Object.keys(KEY_CLASSES) as StorageKeyName[]).filter((k) => wanted(KEY_CLASSES[k])).map((k) => STORAGE_KEYS[k]);

/** Clés jamais effacées : le dossier désigné. */
const KEPT_KEYS: ReadonlySet<string> = new Set(keysOf((c) => c === 'dossier'));

/**
 * Valeurs d'usine posées au lieu d'un retrait : les réglages des activités voyagent dans le fichier de l'appareil,
 * dont la réécriture garde les clés absentes de l'appareil (`buildSettingsFile`) ; une valeur vide (« rien de
 * réglé », la même que l'absence) y remplace donc les anciens réglages, même si le fichier n'a pas pu être retiré.
 */
const FACTORY_VALUES: Readonly<Record<string, unknown>> = { [STORAGE_KEYS.sportSettings]: {} };

/** Clés que « Réglages d'usine » retire, et celles qu'il écrit (valeurs d'usine, instant des réglages à `nowMs`). */
export const factoryKeyPlan = (nowMs: number): { remove: string[]; write: Record<string, unknown> } => ({
  remove: keysOf((c) => c === 'reglage').filter((key) => !(key in FACTORY_VALUES)),
  write: { ...FACTORY_VALUES, [STORAGE_KEYS.settingsSavedAt]: nowMs },
});

/**
 * Clés que « Tout supprimer » retire : réglages et données, et toute autre clé de l'application encore rangée sur
 * l'appareil (`stored`, préfixe `tracker.`, celles d'une version passée comprises), sauf le dossier désigné.
 */
export const eraseKeyPlan = (stored: readonly string[]): string[] =>
  [...new Set([...keysOf((c) => c !== 'dossier'), ...stored.filter((key) => key.startsWith(STORAGE_KEY_PREFIX))])]
    .filter((key) => !KEPT_KEYS.has(key));

// --- Dossier mémoire ---

/** Fichiers de l'application à la racine du dossier, en minuscules (le dossier d'un PC ignore la casse). */
const ROOT_FILES = [RESTING_HR_FILE, SETTINGS_FILE, README_FILE, MARKER_FILE].map((n) => n.toLowerCase());

/** Extensions des fichiers de l'application dans chacun de ses sous-dossiers. */
const DIR_FILES: Readonly<Record<string, RegExp>> = {
  [SESSIONS_DIR]: /\.(gpx|json|imu)$/i,
  [ROUTES_DIR]: /\.(json|gpx)$/i,
  [SETTINGS_DIR]: /\.json$/i,
  // Journaux d'enregistrement mis de côté, copiés tels quels sous leur nom (`hooks/setAsideJournals.ts`) :
  // `recording-journal-<horodatage>.jsonl` (`setAsideName`) ; un fichier posé à la main à côté reste.
  [JOURNALS_DIR]: /^recording-journal(-[\w-]+)?\.jsonl$/i,
};

/** Le fichier qu'une écriture interrompue remplaçait ou créait, puis son suffixe (`core/folderNames.ts`). */
const withoutTempSuffix = (name: string): string => {
  const suffix = tempSuffixOf(name);
  return suffix ? name.slice(0, name.length - suffix.length) : name;
};

/**
 * Vrai pour un fichier que l'application écrit, par son dossier (`''` pour la racine) et son nom : à la racine,
 * ses fichiers nommés ; dans `sessions/`, `itineraires/` et `reglages/`, ses extensions ; dans `journaux/`, ses
 * journaux d'enregistrement mis de côté, et dans `montre/`, les traces de la montre et leur suivi, par leur nom ; et
 * leurs temporaires. Un GPX déposé à la main dans `sessions/` est une session pour l'application : il en est. Rien
 * d'autre, ni un autre sous-dossier, ni un fichier d'un sous-dossier de ceux-ci.
 */
export const isAppMemoryFile = (dir: string, name: string): boolean => {
  const base = withoutTempSuffix(name);
  if (base === '' || base.includes('/')) return false;
  if (dir === '') return ROOT_FILES.includes(base.toLowerCase());
  if (dir === WATCH_DIR) return base === WATCH_TRACE_LOG_FILE || readWatchTraceName(base) !== null;
  const pattern = DIR_FILES[dir];
  return pattern !== undefined && pattern.test(base);
};

type Listing = readonly Pick<FolderEntry, 'name' | 'kind'>[];

/** Contenu des dossiers lus par la remise à zéro. */
export interface MemoryListings {
  /** Corbeille (`trash.ts`) : son dossier, et chacun de ses sous-dossiers d'entrée par son nom. Absente si illisible. */
  trash?: { root: Listing; dirs: Readonly<Record<string, Listing>> };
  /**
   * Synchronisation (`syncBase.ts`) : `synchro/`, et les fiches gardées de chaque téléphone
   * (`synchro/<id>/fiches/`), par identifiant. Absente si le dossier n'en a pas.
   */
  sync?: { root: Listing; fiches: Readonly<Record<string, Listing>> };
  root: Listing;
  /** `journaux/` : absent de la lecture, il n'y a rien à effacer. */
  journals?: Listing;
  /** `montre/` : absent de la lecture, il n'y a rien à effacer. */
  watch?: Listing;
  sessions: Listing;
  routes: Listing;
  settings: Listing;
}

/** Chemins à effacer, dans l'ordre, et ce qu'ils comptent. */
export interface MemoryTargets {
  paths: string[];
  /** GPX de `sessions/` : les sessions effacées. */
  sessions: number;
  /** Fiches d'itinéraire de `itineraires/`. */
  routes: number;
  /** Sous-dossiers de la corbeille qui ont encore des fichiers : ses entrées. */
  trash: number;
}

/** Fichiers d'une entrée de la corbeille : ceux d'une session ou d'un itinéraire, et le dépôt du téléphone (`depose.json`). */
const TRASH_FILES = /\.(gpx|json|imu)$/i;

/** Fichiers de la corbeille, l'index d'abord : une coupure laisse des sous-dossiers hors de l'index, effacés à la purge. */
const trashPaths = (trash: MemoryListings['trash']): { paths: string[]; entries: number } => {
  if (!trash) return { paths: [], entries: 0 };
  const index = trash.root
    .filter((e) => e.kind === 'file' && withoutTempSuffix(e.name).toLowerCase() === TRASH_INDEX_FILE)
    .map((e) => `${TRASH_DIR}/${e.name}`);
  const dirs = Object.entries(trash.dirs)
    .filter(([dir]) => isTrashDirName(dir))
    .map(([dir, entries]) => entries
      .filter((e) => e.kind === 'file' && TRASH_FILES.test(withoutTempSuffix(e.name)))
      .map((e) => `${TRASH_DIR}/${dir}/${e.name}`))
    .filter((paths) => paths.length > 0);
  return { paths: [...index, ...dirs.flat()], entries: dirs.length };
};

/** Base d'un téléphone (`<id>.json`) et témoin d'une synchronisation en cours, à la racine de `synchro/`. */
const SYNC_ROOT_FILE = /^(?:[A-Za-z0-9][A-Za-z0-9_-]{7,63}|en-cours)\.json$/;
/** Fiche gardée d'un côté (`syncAncestorPath`). */
const SYNC_ANCESTOR_FILE = /^\d+-(?:ordinateur|telephone)\.json$/;

/**
 * Fichiers de la synchronisation : les bases des téléphones d'abord, puis le témoin et les fiches gardées. Sans base,
 * la synchronisation suivante est une première rencontre, d'où rien ne se supprime : une remise à zéro coupée après
 * les bases ne peut plus faire prendre les sessions déjà effacées pour des suppressions à reporter sur l'autre appareil.
 */
const syncPaths = (sync: MemoryListings['sync']): string[] => {
  if (!sync) return [];
  const rootFiles = sync.root.filter((e) => e.kind === 'file' && SYNC_ROOT_FILE.test(withoutTempSuffix(e.name))).map((e) => e.name);
  const isBase = (name: string): boolean => withoutTempSuffix(name).toLowerCase() !== 'en-cours.json';
  const fiches = Object.entries(sync.fiches)
    .filter(([id]) => isSyncId(id))
    .flatMap(([id, entries]) => entries
      .filter((e) => e.kind === 'file' && SYNC_ANCESTOR_FILE.test(withoutTempSuffix(e.name)))
      .map((e) => `${SYNC_DIR}/${id}/fiches/${e.name}`));
  return [
    ...rootFiles.filter(isBase).map((n) => `${SYNC_DIR}/${n}`),
    ...rootFiles.filter((n) => !isBase(n)).map((n) => `${SYNC_DIR}/${n}`),
    ...fiches,
  ];
};

const filesOf = (dir: string, entries: Listing): string[] =>
  entries.filter((e) => e.kind === 'file' && isAppMemoryFile(dir, e.name)).map((e) => e.name);

const isGpx = (name: string): boolean => /\.gpx$/i.test(name);

/**
 * Fichiers de l'application à effacer pour « Tout supprimer », dans l'ordre : les bases de la synchronisation
 * (`synchro/`) avant tout, un dossier vidé, même à moitié, ne vidant jamais l'autre appareil ; puis la corbeille
 * (son index, puis les fichiers de ses entrées), les journaux gardés de côté (`journaux/`) et les traces de la montre
 * (`montre/`) ; puis les GPX des
 * sessions (une interruption laisse des sessions entières ou absentes, jamais une trace sans fiche qui se recrée),
 * leurs fiches et capteurs, les itinéraires, les fichiers de réglages, ceux de la racine, et le marqueur en dernier :
 * tant qu'il reste quelque chose, le dossier se reconnaît. Jamais un dossier : sur le téléphone, effacer un dossier
 * efface tout ce qu'il contient.
 */
export const memoryResetTargets = (listings: MemoryListings): MemoryTargets => {
  const sessions = filesOf(SESSIONS_DIR, listings.sessions);
  const gpx = sessions.filter(isGpx);
  const routes = filesOf(ROUTES_DIR, listings.routes);
  const root = filesOf('', listings.root);
  const isMarker = (name: string): boolean => withoutTempSuffix(name).toLowerCase() === MARKER_FILE.toLowerCase();
  const at = (dir: string) => (name: string): string => `${dir}/${name}`;
  const trash = trashPaths(listings.trash);
  return {
    paths: [
      ...syncPaths(listings.sync),
      ...trash.paths,
      ...filesOf(JOURNALS_DIR, listings.journals ?? []).map(at(JOURNALS_DIR)),
      ...filesOf(WATCH_DIR, listings.watch ?? []).map(at(WATCH_DIR)),
      ...gpx.map(at(SESSIONS_DIR)),
      ...sessions.filter((n) => !isGpx(n)).map(at(SESSIONS_DIR)),
      ...routes.map(at(ROUTES_DIR)),
      ...filesOf(SETTINGS_DIR, listings.settings).map(at(SETTINGS_DIR)),
      ...root.filter((n) => !isMarker(n)),
      ...root.filter(isMarker),
    ],
    sessions: gpx.length,
    routes: routes.filter((n) => /\.json$/i.test(n)).length,
    trash: trash.entries,
  };
};

/**
 * Corbeille lue pour la remise à zéro, quelle que soit la sorte du dossier (le programme Windows et le téléphone en
 * ont une, et une copie a pu l'emporter ailleurs) ; illisible ou absente, rien à effacer.
 */
const readTrashListings = async (folder: Pick<MemoryFolder, 'list'>): Promise<MemoryListings['trash']> => {
  try {
    const root = await folder.list(TRASH_DIR);
    const dirs: Record<string, Listing> = {};
    for (const e of root) {
      if (e.kind === 'directory' && isTrashDirName(e.name)) dirs[e.name] = await folder.list(`${TRASH_DIR}/${e.name}`);
    }
    return { root, dirs };
  } catch {
    return undefined;
  }
};

/** `name` est-il un sous-dossier de `listing` ? Sans égard à la casse : le dossier d'un PC l'ignore. */
const hasDir = (listing: Listing, name: string): boolean =>
  listing.some((e) => e.kind === 'directory' && e.name.toLowerCase() === name.toLowerCase());

/**
 * `synchro/` lu pour la remise à zéro, quelle que soit la sorte du dossier (une copie peut l'avoir emporté). Un
 * dossier absent vaut une liste vide, sans le demander : selon la sorte du dossier, lister un dossier absent rend une
 * liste vide ou lève. Seul un dossier présent qui ne se lit pas arrête la remise à zéro.
 */
const readSyncListings = async (folder: Pick<MemoryFolder, 'list'>, rootListing: Listing): Promise<MemoryListings['sync']> => {
  if (!hasDir(rootListing, SYNC_DIR)) return { root: [], fiches: {} };
  const root = await folder.list(SYNC_DIR);
  const fiches: Record<string, Listing> = {};
  for (const e of root) {
    if (e.kind !== 'directory' || !isSyncId(e.name)) continue;
    const base = `${SYNC_DIR}/${e.name}`;
    fiches[e.name] = hasDir(await folder.list(base), 'fiches') ? await folder.list(`${base}/fiches`) : [];
  }
  return { root, fiches };
};

/**
 * Lit les dossiers de la remise à zéro ; `journaux/` et la corbeille, facultatifs, ne bloquent pas s'ils ne se
 * lisent pas. `synchro/` doit se lire : une base laissée en place ferait prendre les sessions effacées pour des
 * suppressions à reporter sur l'autre appareil ; `montre/` aussi, dont les traces resteraient sans qu'on le dise.
 */
export const readMemoryListings = async (folder: Pick<MemoryFolder, 'list'>): Promise<MemoryListings> => {
  const root = await folder.list('');
  /** Sous-dossier de la racine : absent, une liste vide sans le demander (voir `readSyncListings`). */
  const sub = async (name: string): Promise<Listing> => (hasDir(root, name) ? folder.list(name) : []);
  return {
    sync: await readSyncListings(folder, root),
    trash: await readTrashListings(folder),
    root,
    journals: await sub(JOURNALS_DIR).catch(() => []),
    watch: await sub(WATCH_DIR),
    sessions: await sub(SESSIONS_DIR),
    routes: await sub(ROUTES_DIR),
    settings: await sub(SETTINGS_DIR),
  };
};

/** Fin de l'effacement d'un dossier : sessions effacées sur leur nombre, et l'erreur qui l'a arrêté. */
export interface EraseResult {
  sessionsDone: number;
  sessionsTotal: number;
  error: unknown;
}

/**
 * Retire du marqueur son identifiant de synchronisation (`markerTextWithoutId`), le reste gardé : un dossier vidé
 * exprès, même coupé au milieu, n'est plus celui que l'autre appareil connaît, et la synchronisation suivante, une
 * première rencontre, ne supprime rien chez lui et lui rend ses sessions. Un marqueur sans identifiant n'est pas
 * réécrit. Première étape de « Tout supprimer », avant que les écritures soient suspendues (le marqueur ne pourrait
 * plus se réécrire) : si elle lève, rien ne doit être effacé.
 */
export const forgetSyncId = async (folder: Pick<MemoryFolder, 'readText' | 'writeText'>): Promise<void> => {
  const withoutId = markerTextWithoutId(await folder.readText(MARKER_FILE));
  if (withoutId !== null) await folder.writeText(MARKER_FILE, withoutId);
};

/**
 * Efface du dossier les fichiers de l'application (`memoryResetTargets`), un par un, et s'arrête au premier échec,
 * sans rien tenter d'autre ; le marqueur, effacé en dernier, a déjà perdu son identifiant (`forgetSyncId`). Rien ne
 * s'y écrit : les écritures sont alors suspendues. `onProgress` reçoit le nombre de fichiers effacés et leur total.
 */
export const eraseAppFiles = async (
  folder: Pick<MemoryFolder, 'list' | 'remove'>,
  onProgress: (done: number, total: number) => void = () => undefined,
): Promise<EraseResult> => {
  let listings: MemoryListings;
  try {
    listings = await readMemoryListings(folder);
  } catch (error) {
    return { sessionsDone: 0, sessionsTotal: 0, error };
  }
  const { paths, sessions } = memoryResetTargets(listings);
  let sessionsDone = 0;
  for (let i = 0; i < paths.length; i++) {
    onProgress(i, paths.length);
    try {
      await folder.remove(paths[i]);
    } catch (error) {
      return { sessionsDone, sessionsTotal: sessions, error };
    }
    if (paths[i].startsWith(`${SESSIONS_DIR}/`) && isGpx(paths[i])) sessionsDone += 1;
  }
  onProgress(paths.length, paths.length);
  return { sessionsDone, sessionsTotal: sessions, error: null };
};

/** Fichiers de réglages de cet appareil (`deviceId`) : les seuls que « Réglages d'usine » retire du dossier. */
export const ownSettingsFiles = (entries: readonly { fileName: string; deviceId: string | null }[], deviceId: string): string[] =>
  entries.filter((e) => e.deviceId === deviceId).map((e) => e.fileName);

// --- Textes ---

export type ResetKind = 'usine' | 'tout';

/** Ce que « Tout supprimer » effacera, compté avant de demander. */
export interface EraseCounts {
  /** Sessions du dossier mémoire (leurs GPX). */
  sessions: number;
  /** Sessions enregistrées qui attendent un dossier, dans le dossier privé du téléphone. */
  pending: number;
  routes: number;
  /** Entrées de la corbeille ; absent quand le dossier n'a pas pu être compté. */
  trash?: number;
}

/** Question posée après l'appui tenu. */
export const resetConfirmText = (kind: ResetKind, counts: EraseCounts): string => {
  if (kind === 'usine') {
    return "Revenir aux réglages d'usine ? Les activités, les unités, les onglets, les couleurs de trace et tous les autres "
      + "réglages de cet appareil reprennent leur valeur de départ. Les activités que vous avez créées, vos listes de "
      + "matériel et vos séances du compteur sont effacées ; leurs sessions restent, rangées sous l'activité de départ "
      + "de leur calcul. Les sessions, les itinéraires, le profil et les tests de FC repos restent. "
      + "L'application va redémarrer.";
  }
  const total = counts.sessions + counts.pending;
  const sessionsText = total === 1 ? '1 session et sa fiche' : `${total} sessions et leurs fiches`;
  const sessions = total === 0 ? null
    : counts.pending > 0 ? `${sessionsText} (dont ${counts.pending} en attente d'un dossier)`
      : sessionsText;
  const items = [
    sessions,
    counts.routes > 0 ? plural(counts.routes, 'itinéraire') : null,
    (counts.trash ?? 0) > 0 ? `${plural(counts.trash ?? 0, 'élément')} de la corbeille` : null,
    'le profil', 'les tests de FC repos', 'les réglages', 'les cartes gardées',
  ].filter((item): item is string => item !== null);
  return `Tout supprimer ? Seront effacés définitivement de cet appareil : ${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}. `
    + "Les autres fichiers posés à la main dans le dossier restent. Un appareil synchronisé avec celui-ci garde tout, "
    + "et le lui rendra à la prochaine synchronisation. L'application redémarrera comme à sa première ouverture.";
};

/** Ce qui décide si les boutons sont permis. */
export interface ResetContext {
  /** Enregistrement en cours (démarrage et arrêt compris), ou test de FC repos lancé. */
  recording: boolean;
  /** Session arrêtée qui attend d'être rangée ou supprimée. */
  pendingSession: boolean;
  memoryStatus: 'opening' | 'ready' | 'needs-permission' | 'unavailable';
  readOnly: boolean;
  /** Import en cours, de la montre compris, ou question d'un import qui attend sa réponse. */
  importing: boolean;
  /** Synchronisation en cours : par le câble ou sans fil, côté ordinateur comme côté téléphone. */
  syncing: boolean;
  /** Un dossier est désigné, ouvert ou non : sans mémoire ouverte, ses sessions ne pourraient pas être effacées. */
  designated: boolean;
}

/** Phrase d'un enregistrement en cours, qui grise les deux boutons. */
export const RECORDING_REFUSAL = "Impossible pendant un enregistrement : arrêtez-le d'abord.";

/** Phrase de « Tout supprimer » refusé : un dossier est désigné, mais la mémoire ne l'a pas ouvert. */
export const FOLDER_CLOSED_REFUSAL =
  "Redonnez d'abord l'accès au dossier mémoire, plus haut : sans lui, ses sessions ne peuvent pas être effacées.";

/** Phrase d'une synchronisation en cours. */
export const SYNC_REFUSAL = 'Une synchronisation est en cours : attendez sa fin.';

/** Pourquoi un bouton est refusé, `null` s'il est permis. */
export const resetRefusal = (kind: ResetKind, c: ResetContext): string | null => {
  if (c.recording) return RECORDING_REFUSAL;
  if (c.pendingSession) return "Une session arrêtée attend d'être rangée : terminez-la d'abord, page Enregistrer.";
  if (c.importing) return 'Un import est en cours : attendez sa fin.';
  if (c.syncing) return SYNC_REFUSAL;
  if (c.memoryStatus === 'opening') return "La mémoire s'ouvre encore : patientez un instant.";
  if (kind === 'tout' && (c.memoryStatus === 'needs-permission' || (c.memoryStatus === 'unavailable' && c.designated))) {
    return FOLDER_CLOSED_REFUSAL;
  }
  if (kind === 'tout' && c.memoryStatus === 'ready' && c.readOnly) {
    return "Ce dossier vient d'une version plus récente de Tracker : mettez l'application à jour avant de tout supprimer.";
  }
  return null;
};

/** Refus d'une remise à zéro demandée pendant qu'une autre est en cours. */
export const RESET_RUNNING_REFUSAL = 'Une remise à zéro est déjà en cours.';

/** Compte rendu d'une remise à zéro arrêtée par le dossier mémoire : rien d'autre n'a été touché. */
export const resetInterruptedText = (result: Pick<EraseResult, 'sessionsDone' | 'sessionsTotal'>, reason: string): string =>
  `Remise à zéro interrompue (${reason}) : ${result.sessionsDone} ${result.sessionsDone > 1 ? 'sessions effacées' : 'session effacée'} `
  + `sur ${result.sessionsTotal} ; réglages, profil et cartes intacts. Vérifiez l'accès au dossier mémoire, puis recommencez.`;
