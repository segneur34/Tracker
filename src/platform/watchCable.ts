import { desktopBridge, type DesktopWatchBridge, type DesktopWatchIssue } from './desktopBridge';
import { bridgeValue } from './diskMemory';
import { isDesktopApp } from './runtime';

/**
 * La montre Garmin branchée au programme Windows (lot 295), côté page : la coquille la guette, en recopie les fichiers
 * d'activité jamais vus et annonce chaque branchement ; la page lit ces copies, puis dit quoi en marquer ; elle peut
 * aussi la faire relire tout de suite (« Synchroniser » de la barre du haut, lot 304 : `rereadWatch`). Rien n'est
 * jamais écrit sur la montre. Seul lecteur de `desktopBridge().montre` ; rien n'existe ailleurs (navigateur, téléphone,
 * coquille plus ancienne) : `watchCableAvailable()` est faux.
 */

/** Un fichier de la montre recopié sur l'ordinateur : son nom sur la montre et sa taille. */
export interface WatchCableFile {
  name: string;
  size: number;
}

/** Un branchement : la montre (son nom vu dans Windows), ses fichiers jamais vus, ou l'erreur de sa lecture, en clair. */
export interface WatchAnnounce {
  id: number;
  watch: string;
  files: WatchCableFile[];
  error: string | null;
}

/** Ce qu'on fait d'un fichier annoncé : vu, gardé en attente sur l'ordinateur, ou rien (il revient au branchement suivant). */
export type WatchMark = 'seen' | 'waiting' | 'later';

const ISSUES: Record<WatchMark, DesktopWatchIssue> = { seen: 'vu', waiting: 'attente', later: 'plusTard' };

const watchBridge = (): DesktopWatchBridge | null => {
  if (!isDesktopApp()) return null;
  const bridge = desktopBridge()?.montre;
  return bridge && typeof bridge.etat === 'function' && typeof bridge.lireOctets === 'function'
    && typeof bridge.marquer === 'function' && typeof bridge.surAnnonce === 'function'
    ? bridge
    : null;
};

const requireWatch = (): DesktopWatchBridge => {
  const bridge = watchBridge();
  if (!bridge) throw Object.assign(new Error('Ce programme ne sait pas lire une montre branchée.'), { code: 'UNKNOWN' });
  return bridge;
};

/** Vrai dans le programme Windows dont la coquille guette la montre. */
export const watchCableAvailable = (): boolean => watchBridge() !== null;

/** Annonce lue avec méfiance : ce qui n'a pas la forme attendue est ignoré. */
export const watchAnnounceOf = (notice: unknown): WatchAnnounce | null => {
  if (typeof notice !== 'object' || notice === null) return null;
  const { id, montre, fichiers, erreur } = notice as Record<string, unknown>;
  if (typeof id !== 'number' || typeof montre !== 'string' || !Array.isArray(fichiers) || (erreur !== null && typeof erreur !== 'string')) return null;
  const files: WatchCableFile[] = [];
  for (const f of fichiers as unknown[]) {
    const { nom, octets } = (typeof f === 'object' && f !== null ? f : {}) as Record<string, unknown>;
    if (typeof nom === 'string' && typeof octets === 'number') files.push({ name: nom, size: octets });
  }
  return { id, watch: montre, files, error: erreur };
};

/** Le branchement qui attend la page (`null` : aucun), pour une page ouverte après l'annonce. */
export const pendingWatchAnnounce = async (): Promise<WatchAnnounce | null> =>
  watchAnnounceOf((await bridgeValue(requireWatch().etat())).annonce);

/** Appelle `listener` à chaque branchement ; rend la fonction qui se désabonne. Sans effet hors du programme Windows. */
export const onWatchAnnounce = (listener: (announce: WatchAnnounce) => void): (() => void) => {
  const bridge = watchBridge();
  if (!bridge) return () => undefined;
  return bridge.surAnnonce((notice) => {
    const announce = watchAnnounceOf(notice);
    if (announce) listener(announce);
  });
};

/** La copie d'un fichier annoncé ; lève si elle a disparu. */
export const readWatchFile = async (name: string): Promise<Uint8Array> => new Uint8Array(await bridgeValue(requireWatch().lireOctets({ nom: name })));

/** Marque des fichiers de l'annonce en cours ; `names` vide referme une annonce d'erreur. Rend combien l'ont été. */
export const markWatchFiles = (names: string[], mark: WatchMark): Promise<number> =>
  bridgeValue(requireWatch().marquer({ noms: names, issue: ISSUES[mark] }));

/**
 * Une relecture demandée (lot 304) : aucune montre branchée, Windows qui n'a pas pu le dire, ou la montre lue ;
 * `fresh` : une annonce est partie (fichiers jamais traités, ou erreur de lecture), faux s'il n'y avait rien de nouveau.
 */
export type WatchReread = { kind: 'absent' } | { kind: 'unknown' } | { kind: 'read'; fresh: boolean };

/** Vrai dans le programme Windows dont la coquille sait relire la montre à la demande (lot 304). */
export const watchRereadAvailable = (): boolean => typeof watchBridge()?.relire === 'function';

/** Relit la montre tout de suite, comme à un branchement ; l'annonce éventuelle arrive aussi par `onWatchAnnounce`. */
export const rereadWatch = async (): Promise<WatchReread> => {
  const bridge = requireWatch();
  if (typeof bridge.relire !== 'function') return { kind: 'unknown' };
  const answer = (await bridgeValue(bridge.relire())) as unknown;
  const { montre, inconnu, annonce } = (typeof answer === 'object' && answer !== null ? answer : {}) as Record<string, unknown>;
  if (inconnu === true) return { kind: 'unknown' };
  if (typeof montre !== 'string') return { kind: 'absent' };
  return { kind: 'read', fresh: watchAnnounceOf(annonce) !== null };
};

/**
 * « Tout supprimer » (lot 252) : la coquille oublie ce qu'elle a gardé de la montre (fichiers déjà vus, copies, FIT en
 * attente) ; ses fichiers redeviendront nouveaux au prochain branchement. Sans effet hors du programme Windows ou avec
 * une coquille plus ancienne, qui n'a pas ce canal ; lève si la coquille n'a pas pu effacer.
 */
export const forgetWatchFiles = async (): Promise<void> => {
  const bridge = watchBridge();
  if (!bridge || typeof bridge.oublier !== 'function') return;
  await bridgeValue(bridge.oublier());
};

/** Ce dont la page a besoin de la montre branchée (`hooks/sessionLibrary/watchPlug.ts`), remplaçable dans les tests. */
export interface WatchCablePort {
  /** Le branchement qui attend la page, `null` sans. */
  pending(): Promise<WatchAnnounce | null>;
  /** Appelle `listener` à chaque branchement annoncé. */
  subscribe(listener: () => void): unknown;
  /** La copie d'un fichier annoncé ; lève si elle a disparu. */
  read(name: string): Promise<Uint8Array>;
  /** Marque des fichiers de l'annonce en cours ; rend combien l'ont été. */
  mark(names: string[], mark: WatchMark): Promise<number>;
  /** Relit la montre tout de suite (lot 304). */
  reread(): Promise<WatchReread>;
}

export const watchCable: WatchCablePort = {
  pending: pendingWatchAnnounce,
  subscribe: (listener) => onWatchAnnounce(() => listener()),
  read: readWatchFile,
  mark: markWatchFiles,
  reread: rereadWatch,
};
