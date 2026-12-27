import { isFiniteNumber, isObject, plural } from '../core/basics';
import { folderRefusalReason, parentFolder, type FolderRefusal } from '../platform/folderRefusal';
import type { DesktopMemoryPlace, FolderEntry } from '../platform/memoryFolder';
import type { WirelessDepartureReason } from '../platform/wirelessPhone';
import { isGpxFileName } from './record';
import type { SyncSessionCount } from './syncOutcome';

/**
 * La fenêtre du premier lancement du programme Windows (lot 367), partie pure : quand elle s'ouvre, quelle étape reste à
 * faire, si l'étape d'avant un rechargement de la page vaut encore, et les phrases qui comptent ou qui dépendent d'un
 * état. Aucun fichier n'est ouvert ici.
 */

/** Les trois étapes, dans l'ordre : le dossier, le téléphone, la première synchronisation. */
export type InstallStep = 'folder' | 'phone' | 'sync';

/**
 * Vrai si la fenêtre s'ouvre d'elle-même : programme Windows, mémoire ouverte sans dossier retenu, et pas encore fermée
 * pendant ce lancement. Un dossier retenu mais introuvable ou illisible n'est pas un premier lancement.
 */
export const firstRunOpens = (now: { desktop: boolean; status: string; place: DesktopMemoryPlace['state'] | null; closed: boolean }): boolean =>
  now.desktop && !now.closed && now.status === 'unavailable' && now.place === 'none';

/** Ce qui est fait de l'installation. */
export interface InstallFacts {
  /** La mémoire est ouverte sur un dossier du PC. */
  folder: boolean;
  /** `known` : ce PC connaît un téléphone relié sans câble ; `unavailable` : programme sans liaison sans câble. */
  phone: 'known' | 'unknown' | 'unavailable';
  /** Une synchronisation entière a eu lieu depuis le début de l'installation. */
  synced: boolean;
}

/** L'étape qui reste à faire, `null` si l'installation est finie. */
export const nextInstallStep = (facts: InstallFacts): InstallStep | null =>
  !facts.folder ? 'folder' : facts.synced ? null : facts.phone === 'unknown' ? 'phone' : 'sync';

/** Durée pendant laquelle une page rechargée reprend l'installation où elle en était. */
export const RESUME_WINDOW_MS = 120_000;

/** Vrai si la page vient d'être rechargée pendant l'installation : ni trop vieux, ni daté dans le futur. */
export const resumeStillValid = (resumeAt: number | null, nowMs: number): boolean =>
  resumeAt !== null && resumeAt <= nowMs && nowMs - resumeAt <= RESUME_WINDOW_MS;

/** L'installation commencée, rangée sur le PC : l'heure de sa première ouverture, et celle d'un dossier qu'on adopte. */
export interface StoredFirstRun {
  /** `null` : pas commencée, ou finie. */
  pending: number | null;
  resumeAt: number | null;
}

/** Relit ce qui est rangé ; une valeur d'une autre forme vaut « rien ». */
export const parseStoredFirstRun = (value: unknown): StoredFirstRun => {
  const at = (v: unknown): number | null => (isFiniteNumber(v) ? v : null);
  return isObject(value) ? { pending: at(value.pending), resumeAt: at(value.resumeAt) } : { pending: null, resumeAt: null };
};

/** Nombre de sorties d'un dossier `sessions/`, d'après sa seule liste : ses GPX non vides. */
export const countSessions = (entries: readonly FolderEntry[]): number =>
  entries.filter((e) => e.kind === 'file' && e.size > 0 && isGpxFileName(e.name)).length;

/** Un dossier déjà rempli : ce qui s'y trouve. */
export const foundSessionsText = (count: number): string =>
  `Tracker y a trouvé ${plural(count, 'sortie')}. ${count > 1 ? "Elles s'afficheront" : "Elle s'affichera"} dès que vous l'utiliserez ; rien n'y est effacé.`;

const NOTHING_CREATED = "Rien n'y a été créé.";

/**
 * Pourquoi un dossier ne convient pas. `added` : le refus porte sur le `Tracker` que Tracker voulait y créer, et c'est le
 * dossier choisi qui se dit.
 */
export const firstRunRefusalText = (refusal: FolderRefusal, added: boolean): string => {
  const denied = refusal.reason === 'systeme' || refusal.reason === 'acces' || refusal.reason === 'protege';
  return denied
    // Espaces insécables : un long chemin passe à la ligne avec son guillemet.
    ? `Windows ne laisse pas Tracker écrire dans «\u00a0${added ? parentFolder(refusal.folder) : refusal.folder}\u00a0». ${NOTHING_CREATED}`
    : `${folderRefusalReason(refusal)} ${NOTHING_CREATED}`;
};

/** Un dossier dans OneDrive, dit partout où l'on montre le dossier de la mémoire. */
export const IN_ONEDRIVE_TEXT = "Ce dossier est dans OneDrive, qui peut gêner l'enregistrement des fichiers : un dossier hors de OneDrive est plus sûr.";

/** Où les sorties seront gardées, quand ce n'est pas le dossier proposé. */
export const keptInText = (folder: string): string => `Vos sorties seront gardées dans ${folder}.`;

/** Ce que va faire la première synchronisation ; `filled` : le dossier du PC tient déjà des sorties. */
export const beforeSyncText = (filled: boolean): string =>
  filled ? 'Chaque appareil va recevoir ce qui lui manque.' : 'Le PC va recevoir les sorties, les itinéraires et le profil du téléphone.';

/** Avancement de l'échange : la sortie en cours, puis le reste. */
export const firstSyncProgressText = ({ done, total }: SyncSessionCount): string =>
  done < total ? `Sortie ${done + 1} sur ${total}` : 'Itinéraires et réglages…';

/** La liaison est tombée : ce qui est arrivé, d'après le dernier compte connu, et pourquoi si le téléphone l'a dit. */
export const phoneLostText = (sessions: SyncSessionCount | undefined, departure: WirelessDepartureReason | null): string => {
  const cause = departure === 'closedByPhone'
    ? 'Il a été verrouillé, ou Tracker a été quitté.'
    : 'Il a été verrouillé, Tracker a été quitté, ou le Wi-Fi a été coupé.';
  const kept = sessions && sessions.total > 0 ? ` : ${plural(sessions.done, 'sortie')} sur ${sessions.total}` : '';
  return `${cause} Ce qui est déjà arrivé est gardé${kept}. La suite repart toute seule.`;
};

/** Une tuile de « Tout est prêt ». */
export interface ReadyTile {
  /** Le nombre, ou « … » tant qu'il se compte encore. */
  count: string;
  label: string;
}

/**
 * Ce que tient la mémoire après la première synchronisation ; `sessions` nul : la liste se lit encore. Des itinéraires
 * pas encore lus et un profil vide n'ont pas de tuile.
 */
export const readyTiles = (now: { sessions: number | null; routes: number | null; profile: boolean }): ReadyTile[] => {
  const tile = (count: number, word: string): ReadyTile => ({ count: String(count), label: count > 1 ? `${word}s` : word });
  return [
    now.sessions === null ? { count: '…', label: 'sorties' } : tile(now.sessions, 'sortie'),
    ...(now.routes === null ? [] : [tile(now.routes, 'itinéraire')]),
    ...(now.profile ? [tile(1, 'profil')] : []),
  ];
};
