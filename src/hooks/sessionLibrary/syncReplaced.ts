import { sameBytes } from '../../core/basics';
import { settingsPath, SETTINGS_DIR } from '../../library/folderLayout';
import { parseSettingsFile, type SettingsFile } from '../../library/settingsFile';
import { syncFileRole, type SyncFileRole, type SyncSideName } from '../../library/syncBase';
import type { MemoryFolder } from '../../platform/memoryFolder';
import { hasOwnElements } from '../../settings/settingsMerge';

/**
 * L'ancienne version des fichiers que remplace la première synchronisation d'un téléphone (lot 368) : lue et gardée
 * juste avant chaque remplacement, d'un côté comme de l'autre, et rien d'autre. Sur un ordinateur neuf, rien n'est
 * remplacé, donc rien n'est gardé. La garde se pose sous les écritures elles-mêmes (`guarded`) : aucun chemin de la
 * synchronisation ne peut remplacer un fichier sans y passer. Elle n'arrête jamais la synchronisation : ce qui n'a pas
 * pu être gardé est dit (`SyncOutcome.notKept`).
 */

/** Garde l'ancienne version `bytes` du fichier `path` de ce côté ; rend le dossier où elle est. */
export type KeepReplaced = (side: SyncSideName, path: string, bytes: Uint8Array) => Promise<string>;

/** Ce que la synchronisation peut remplacer et qui porte des données de l'utilisateur ; le marqueur, la base et la corbeille n'en sont pas. */
const KEPT_ROLES: ReadonlySet<SyncFileRole> = new Set<SyncFileRole>(['session', 'route', 'settings', 'restingHr']);

export interface ReplacedKeeper {
  /** À poser une fois la paire connue : vrai pour une première synchronisation, même reprise après une coupure. */
  activate: (active: boolean) => void;
  /** Le même dossier, dont chaque écriture garde d'abord ce qu'elle remplace. */
  guarded: <F extends MemoryFolder>(side: SyncSideName, folder: F) => F;
  /**
   * À appeler avant d'écrire sur le téléphone le fichier de réglages `text` d'un autre appareil. Un fichier qui porte des
   * changements datés se fond dans les réglages du téléphone quand celui-ci relit sa mémoire (lot 361) : son propre
   * fichier (celui de `phoneDevice`, ou, si on ne le connaît pas, tous sauf ceux de `computerDevice`) change alors sans
   * que l'ordinateur l'écrive. Il est donc gardé aussi, une fois.
   */
  beforeSettings: (phone: MemoryFolder, text: string, phoneDevice: string | null, computerDevice: string | null) => Promise<void>;
  /**
   * De même, à appeler avant d'écrire sur l'ordinateur le fichier de réglages `text` d'un autre appareil : l'ordinateur
   * relit sa mémoire après la synchronisation, coupée ou non, et récrit alors son propre fichier (`computerDevice`),
   * fondu. Ce fichier est gardé, une fois, s'il porte quelque chose que les fichiers reçus n'ont pas (`hasOwnElements`) :
   * un ordinateur neuf, ou qui n'a encore que ce qu'une passe coupée lui a donné, ne garde rien. `settle` finit d'abord
   * d'écrire les réglages en vigueur dans ce fichier ; s'il lève, la version gardée peut être en retard, et c'est dit.
   */
  beforeOwnSettings: (computer: MemoryFolder, text: string, computerDevice: string | null, settle?: () => Promise<void>) => Promise<void>;
}

export const replacedKeeper = (
  keep: KeepReplaced | undefined, report: { kept: (folder: string) => void; failed: (path: string) => void },
): ReplacedKeeper => {
  let active = false;
  let phoneSettingsKept = false;
  let ownSettingsSeen = false;
  const save = async (side: SyncSideName, path: string, bytes: Uint8Array): Promise<void> => {
    if (!keep) return;
    try {
      report.kept(await keep(side, path, bytes));
    } catch {
      report.failed(path);
    }
  };
  return {
    activate: (on) => {
      active = on && keep !== undefined;
    },
    guarded: (side, folder) => {
      // Une lecture en échec remonte : ce qui ne se lit pas n'est pas remplacé.
      const before = async (path: string, next: Uint8Array): Promise<void> => {
        if (!active || !KEPT_ROLES.has(syncFileRole(path)) || (await folder.stat(path)) === null) return;
        const old = await folder.readBytes(path);
        if (old !== null && !sameBytes(old, next)) await save(side, path, old);
      };
      return {
        ...folder,
        writeBytes: async (path: string, bytes: Uint8Array) => {
          await before(path, bytes);
          await folder.writeBytes(path, bytes);
        },
        writeText: async (path: string, text: string) => {
          await before(path, new TextEncoder().encode(text));
          await folder.writeText(path, text);
        },
      };
    },
    beforeSettings: async (phone, text, phoneDevice, computerDevice) => {
      if (!active || phoneSettingsKept || Object.keys(parseSettingsFile(text)?.edits ?? {}).length === 0) return;
      phoneSettingsKept = true;
      for (const entry of await phone.list(SETTINGS_DIR)) {
        const path = settingsPath(entry.name);
        if (entry.kind !== 'file' || syncFileRole(path) !== 'settings') continue;
        const bytes = await phone.readBytes(path);
        if (bytes === null) continue;
        const device = parseSettingsFile(new TextDecoder().decode(bytes))?.device?.id ?? null;
        if (phoneDevice !== null ? device === phoneDevice : device === null || device !== computerDevice) await save('phone', path, bytes);
      }
    },
    beforeOwnSettings: async (computer, text, computerDevice, settle) => {
      if (!active || ownSettingsSeen || computerDevice === null) return;
      const late = await (settle?.() ?? Promise.resolve()).then(() => false, () => true);
      const own: { path: string; bytes: Uint8Array; file: SettingsFile }[] = [];
      const others = [parseSettingsFile(text)];
      for (const entry of await computer.list(SETTINGS_DIR)) {
        const path = settingsPath(entry.name);
        if (entry.kind !== 'file' || syncFileRole(path) !== 'settings') continue;
        const bytes = await computer.readBytes(path);
        const file = bytes && parseSettingsFile(new TextDecoder().decode(bytes));
        if (!file) continue;
        if (file.device?.id === computerDevice) own.push({ path, bytes, file });
        else others.push(file);
      }
      const received = others.filter((file) => file !== null);
      for (const { path, bytes, file } of own) {
        if (late) report.failed(path);
        if (hasOwnElements(file, received)) await save('computer', path, bytes);
      }
      // Une lecture en échec a levé avant : le fichier reçu n'est pas écrit, rien n'est à fondre.
      ownSettingsSeen = true;
    },
  };
};
