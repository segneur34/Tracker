import { TRASH_DIR } from '../core/folderNames';
import { bridgePart } from './bridgePart';
import type { BridgeAnswer, DesktopPhoneChannel, DesktopPhoneFile, DesktopPhoneState } from './desktopBridge';
import { bridgeValue } from './diskMemory';
import { folderRefusalText } from './folderRefusal';
import type { FolderEntry, MemoryFolder } from './memoryFolder';

/** Dossier de la corbeille à la racine de la mémoire (`core/folderNames.ts`, lu aussi par `library/trash.ts`). */
export const PHONE_TRASH_DIR = TRASH_DIR;

/**
 * Le téléphone lu par le programme Windows, par le Wi-Fi s'il y est relié (`wirelessPhone.ts`, lot 250-6), sinon par
 * le câble (le canal se lit sur l'état prêt : `phoneChannel`) : son état, le contenu de son dossier `Documents/Tracker`
 * (racine, `sessions/`, `itineraires/`, `reglages/`, `journaux/`), sous la forme d'un dossier mémoire
 * (`phoneMemoryFolder`, sorte `phone`) qui écrit par la coquille et dépose dans la corbeille de la mémoire du
 * téléphone. Rien n'efface jamais un fichier du téléphone : le pont n'en a pas le moyen. Ailleurs (navigateur,
 * téléphone), rien de cela n'existe.
 */

export type PhoneState = DesktopPhoneState;

/** Par où le téléphone est lu : le Wi-Fi (`sansFil`, `wirelessPhone.ts`) ou le câble. */
export type PhoneChannel = DesktopPhoneChannel;

/** Canal d'un téléphone prêt ; une coquille qui ne le dit pas lit par le câble (lot 250-6, Gtracker `phoneCable.ts:21`). */
export const phoneChannel = (state: Extract<PhoneState, { etat: 'pret' }>): PhoneChannel => state.canal ?? 'cable';

const cable = bridgePart('telephone', 'Ce programme ne sait pas lire un téléphone branché.');

/** Vrai dans le programme Windows, dont la coquille lit le téléphone (branché ou relié par le Wi-Fi). */
export const phoneCableAvailable = cable.available;

const requirePhone = cable.require;

/** État du téléphone ; lève sur une panne imprévue, avec la phrase à montrer. */
export const phoneState = (): Promise<PhoneState> => bridgeValue(requirePhone().etat());

/** Le listage de la coquille, date comprise ; `null` sans dossier `Documents/Tracker`. */
const listedFiles = async (): Promise<DesktopPhoneFile[] | null> => {
  const answer = await requirePhone().lister();
  if (!answer.ok && answer.code === 'NOT_FOUND') return null;
  return phoneValue(Promise.resolve(answer));
};

/**
 * Vrai si le téléphone prêt (`state`) se lit par un canal qui sait aussi écrire et déposer (son état le dit :
 * `ecriture`, posé par la coquille) ; faux pour un téléphone qui n'est pas prêt.
 */
export const phoneCanWrite = (state: PhoneState): boolean => state.etat === 'pret' && state.ecriture === true && phoneCableAvailable();

/**
 * Phrase de la coquille quand le téléphone enregistre une session (`MESSAGE_ENREGISTREMENT` de `bureau/telephone.ts`,
 * tenue égale par un test) : une écriture ou un retrait refusé pour cette raison la porte.
 */
export const PHONE_RECORDING_MESSAGE = "Le téléphone enregistre une session : rien n'y est écrit pendant ce temps.";

/**
 * Valeur d'une réponse de la coquille pour une écriture ou un retrait. Un refus garde la phrase de la coquille et son
 * code : `bridgeValue` mettrait un `PERMISSION` en « Autorisation refusée », qui ne veut rien dire pour le téléphone.
 * Un refus parce que le téléphone enregistre est marqué (`isPhoneRecordingError`).
 */
const phoneValue = async <T,>(call: Promise<BridgeAnswer<T>>): Promise<T> => {
  const answer = await call;
  if (answer.ok) return answer.valeur;
  throw Object.assign(new Error(answer.message), { code: answer.code, phoneRecording: answer.message === PHONE_RECORDING_MESSAGE });
};

/** Vrai si l'erreur dit que le téléphone enregistre une session : rien n'y a été écrit ni retiré. */
export const isPhoneRecordingError = (err: unknown): boolean =>
  err instanceof Error && (err as Error & { phoneRecording?: unknown }).phoneRecording === true;

/**
 * Garde l'ancienne version `bytes` du fichier `path`, sur le point d'être remplacé sur l'ordinateur (`computer`) ou sur
 * le téléphone (`phone`), dans le dossier des copies de sécurité (lot 368) ; rend le dossier de la copie. Lève si rien
 * n'a pu être gardé.
 */
export const keepReplacedFile = async (side: 'computer' | 'phone', path: string, bytes: Uint8Array): Promise<string> => {
  const phone = requirePhone();
  return phoneValue(phone.garderRemplace({ cote: side === 'phone' ? 'telephone' : 'ordinateur', chemin: cleanPath(path), octets: exactBytes(bytes) }));
};

/** Les copies de sécurité interrompues d'une version précédente : combien, et leur poids. */
export interface InterruptedCopies {
  count: number;
  bytes: number;
}

/** Les copies interrompues du dossier des copies ; aucune hors du programme Windows. */
export const interruptedSafetyCopies = async (): Promise<InterruptedCopies> => {
  if (!phoneCableAvailable()) return { count: 0, bytes: 0 };
  const phone = requirePhone();
  const found = await phoneValue(phone.copiesInterrompues());
  return { count: found.nombre, bytes: found.octets };
};

/** Met les copies interrompues à la corbeille de Windows, d'où elles se récupèrent ; rend combien. Lève si l'une reste. */
export const trashInterruptedCopies = async (): Promise<number> => {
  const phone = requirePhone();
  return phoneValue(phone.jeterCopiesInterrompues());
};

/**
 * Le dossier des copies de sécurité, chemin absolu, tel que le programme le retient (lot 242-3) ; `null` hors du
 * programme Windows. Lève sur une panne, avec la phrase à montrer.
 */
export const safetyCopyFolder = async (): Promise<string | null> => {
  if (!phoneCableAvailable()) return null;
  const phone = requirePhone();
  return phoneValue(phone.dossierCopies());
};

/**
 * Issue du choix du dossier des copies : retenu (`chosen`), fenêtre fermée sans choix (`cancelled`), refusé parce
 * qu'il est dans la mémoire ou la contient (`insideMemory`), ou parce que rien ne s'y écrit (`refused`, lot 366) ;
 * `folder` est le dossier des copies après le choix. Un refus porte sa phrase (`reason`) et, s'il y en a un, le dossier
 * conseillé (`advised`), que `chooseSafetyCopyFolder(titre, true)` fait retenir.
 */
export interface SafetyCopyFolderChoice {
  outcome: 'chosen' | 'cancelled' | 'insideMemory' | 'refused';
  folder: string;
  reason?: string;
  advised?: string | null;
}

const CHOICE_OUTCOME = { choisi: 'chosen', annule: 'cancelled', memoire: 'insideMemory' } as const;

/**
 * Ouvre la fenêtre de choix d'un dossier de Windows (`title` en titre) et rend ce qu'elle a donné ; le programme
 * retient lui-même le dossier choisi. `advised` : sans fenêtre, le dossier conseillé par le dernier refus. Lève hors du
 * programme Windows et sur une panne, avec la phrase à montrer.
 */
export const chooseSafetyCopyFolder = async (title?: string, advised = false): Promise<SafetyCopyFolderChoice> => {
  const phone = requirePhone();
  const choice = await phoneValue(phone.choisirDossierCopies(advised ? { conseil: true } : title ? { titre: title } : {}));
  if (choice.issue === 'refuse') {
    return {
      outcome: 'refused',
      folder: choice.dossier,
      reason: folderRefusalText({ reason: choice.raison, folder: choice.chemin, advised: choice.conseil, kept: choice.garde, use: 'copies' }),
      advised: choice.conseil,
    };
  }
  return { outcome: CHOICE_OUTCOME[choice.issue] ?? 'cancelled', folder: choice.dossier };
};

/**
 * Ouvre dans l'explorateur de Windows une copie de sécurité (le chemin rendu par `keepReplacedFile`) ou le dossier des
 * copies. Lève hors du programme Windows, pour un chemin que le programme refuse ou un dossier qui ne s'ouvre pas,
 * avec la phrase à montrer.
 */
export const openSafetyCopy = async (path: string): Promise<void> => {
  const phone = requirePhone();
  await phoneValue(phone.ouvrirCopie({ chemin: path }));
};

/**
 * Le dossier `Documents/Tracker` du téléphone branché, sous la forme d'un dossier mémoire, et ce qu'il sait de plus :
 * déposer un fichier dans la corbeille de sa mémoire, dire les sous-dossiers qu'elle tient, dire si le téléphone
 * enregistre.
 */
export interface PhoneMemoryFolder extends MemoryFolder {
  kind: 'phone';
  /**
   * Déplace un fichier du dernier listage (`sessions/` ou `itineraires/`) dans un dépôt de la corbeille, sous `to`
   * (`corbeille/<dépôt>/<même nom>`, voir `phoneDepositPaths`), sans jamais écraser ce qui y est ; la coquille le
   * refuse si le dépôt ne tient pas déjà `depose.json`. Sans effet pour un fichier que le dernier listage ne porte pas.
   */
  moveAside(path: string, to: string): Promise<void>;
  /** Noms des sous-dossiers de la corbeille de la mémoire du téléphone, pour y choisir un dépôt neuf (`trashDirName`). */
  asideTaken(): Promise<string[]>;
  /** Vrai si l'application du téléphone enregistre une session : rien n'y est alors écrit ni retiré. */
  recording(): Promise<boolean>;
}

/** Chemin relatif sans barre en trop (`/sessions/` comme `sessions`). */
const cleanPath = (path: string): string => path.split('/').filter((part) => part !== '').join('/');

/** Octets à envoyer : la vue seule, jamais le reste du tampon qui la porte. */
const exactBytes = (bytes: Uint8Array): Uint8Array =>
  bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();

/**
 * Le dossier `Documents/Tracker` du téléphone branché, sous la forme de tout dossier mémoire (sorte `phone`), pour le
 * comparer au dossier du PC et y recopier des fichiers. Il tient le dernier listage du téléphone :
 * - `list` relit le téléphone à chaque appel (les dossiers se déduisent des fichiers : un dossier vide n'apparaît pas) ;
 * - `readBytes`, `readText` et `stat` répondent d'après ce listage, fait au premier besoin : `null` pour un fichier
 *   qu'il ne porte pas ;
 * - `writeBytes` et `writeText` écrivent par la coquille (`nom.tracker-new`, taille relue, `mv -f`) et tiennent le
 *   listage à jour, date du téléphone comprise ;
 * - `remove` lève toujours : rien ne s'efface du téléphone, un retrait passe par `moveAside`.
 * La coquille n'admet l'écriture que dans sa liste fermée (`sessions/`, `itineraires/`, `reglages/`, `tracker.json`,
 * `fc-repos.json`, et `corbeille/<dépôt>/depose.json` seul), le retrait que de `sessions/` et d'`itineraires/` vers un
 * dépôt qui tient `depose.json`, et rien pendant un enregistrement : ailleurs, ces appels lèvent.
 */
export const phoneMemoryFolder = (label: string): PhoneMemoryFolder => {
  const phone = requirePhone();
  let listed: Map<string, DesktopPhoneFile> | null = null;

  const refresh = async (): Promise<Map<string, DesktopPhoneFile>> => {
    listed = null;
    const fresh = new Map(((await listedFiles()) ?? []).map((f) => [f.chemin, f]));
    listed = fresh;
    return fresh;
  };
  const current = (): Promise<Map<string, DesktopPhoneFile>> => (listed ? Promise.resolve(listed) : refresh());

  const readBytes = async (path: string): Promise<Uint8Array | null> => {
    const chemin = cleanPath(path);
    if (!(await current()).has(chemin)) return null;
    return phoneValue(phone.lireOctets({ chemin }));
  };

  const writeBytes = async (path: string, bytes: Uint8Array): Promise<void> => {
    const chemin = cleanPath(path);
    const files = await current();
    const written = await phoneValue(phone.ecrireOctets({ chemin, octets: exactBytes(bytes) }));
    files.set(chemin, written);
  };

  return {
    kind: 'phone',
    label,
    list: async (dir) => {
      const prefix = cleanPath(dir) === '' ? '' : `${cleanPath(dir)}/`;
      const entries: FolderEntry[] = [];
      const dirs = new Set<string>();
      for (const f of (await refresh()).values()) {
        if (!f.chemin.startsWith(prefix)) continue;
        const rest = f.chemin.slice(prefix.length);
        const cut = rest.indexOf('/');
        if (cut < 0) entries.push({ name: rest, kind: 'file', size: f.taille, mtimeMs: f.dateMs });
        else dirs.add(rest.slice(0, cut));
      }
      for (const name of dirs) entries.push({ name, kind: 'directory', size: 0, mtimeMs: 0 });
      return entries;
    },
    readBytes,
    readText: async (path) => {
      const bytes = await readBytes(path);
      return bytes === null ? null : new TextDecoder().decode(bytes);
    },
    stat: async (path) => {
      const f = (await current()).get(cleanPath(path));
      return f ? { size: f.taille, mtimeMs: f.dateMs } : null;
    },
    writeBytes,
    writeText: (path, text) => writeBytes(path, new TextEncoder().encode(text)),
    remove: async (path) => {
      throw Object.assign(new Error(`Rien ne s'efface du téléphone (${path}) : un retrait passe par sa corbeille.`), { code: 'UNKNOWN' });
    },
    moveAside: async (path, to) => {
      const chemin = cleanPath(path);
      const files = await current();
      if (!files.has(chemin)) return;
      await phoneValue(phone.mettreDeCote({ chemin, vers: to }));
      files.delete(chemin);
    },
    asideTaken: () => phoneValue(phone.listerCorbeille({ dossier: PHONE_TRASH_DIR })),
    recording: async () => {
      await current();
      return phoneValue(phone.enregistrement());
    },
  };
};
