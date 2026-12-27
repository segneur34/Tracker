import type { DesktopRefusalReason } from './desktopBridge';

/**
 * Phrases d'un dossier désigné où Tracker ne peut pas écrire (lots 365 et 366), communes au dossier mémoire et au dossier
 * des copies de sécurité : ce qui ne va pas, puis ce qu'il y a à faire. Calcul pur : l'essai d'écriture est fait par la
 * coquille du programme Windows (`bureau/essaiEcriture.ts`), et par `memoryFolder.ts` sur le téléphone et dans le
 * navigateur.
 */

/** Pourquoi un dossier est refusé, une phrase chacune. */
export type FolderRefusalReason = DesktopRefusalReason;

export interface FolderRefusal {
  reason: FolderRefusalReason;
  /** Le dossier refusé : son chemin complet sous Windows, `Documents/Tracker` ailleurs. */
  folder: string;
  /** Qui refuse l'accès, hors du programme Windows : « Android » ou « le navigateur ». */
  system?: string;
  /** Dossier où l'écriture marche, offert par un bouton « Utiliser ce dossier ». */
  advised?: string | null;
  /** Dossier resté en service, `null` s'il n'y en a pas. */
  kept?: string | null;
  /** Ce qui y est rangé : les sessions, ou les copies de sécurité. */
  use?: 'memory' | 'copies';
}

/** Dernier nom d'un chemin et dossier qui le porte (`D:\` pour la racine d'un disque). */
const splitLast = (path: string): { parent: string; name: string } => {
  const cut = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  const parent = path.slice(0, Math.max(cut, 0));
  return { parent: parent.endsWith(':') ? `${parent}\\` : parent, name: path.slice(cut + 1) };
};

/** Le dossier qui porte ce chemin (`C:\Program Files` pour `C:\Program Files\Tracker`, `D:\` pour `D:\Tracker`). */
export const parentFolder = (path: string): string => splitLast(path).parent;

/** Le refus en clair, sans ce qu'il reste à faire. */
export const folderRefusalReason = ({ reason, folder, system, use }: FolderRefusal): string => {
  /** Un chemin de Windows s'écrit tel quel ; ailleurs, on n'a que des noms : ils sont mis entre guillemets. */
  const shown = (path: string) => (system === undefined ? path : `« ${path} »`);
  const cannot = `Tracker ne peut rien enregistrer dans ${system === undefined ? '' : 'le dossier '}${shown(folder)} : `;
  const denied = `${cannot}${system ?? 'Windows'} en refuse l'accès.`;
  switch (reason) {
    case 'systeme':
      return `${cannot}Windows réserve ce dossier aux programmes.`;
    case 'lectureSeule':
      return `${cannot}ce disque est en lecture seule.`;
    case 'plein':
      return `${cannot}ce disque est plein.`;
    case 'protege':
      return `${denied} Sa protection contre les rançongiciels en est peut-être la cause.`;
    case 'nomPris': {
      const { parent, name } = splitLast(folder);
      return `Un fichier porte déjà le nom ${name} dans ${shown(parent)}.`;
    }
    case 'introuvable':
      return system === undefined
        ? `Le dossier ${folder} n'existe plus, ou son disque est débranché.`
        : `Le dossier ${shown(folder)} n'existe plus.`;
    case 'programme':
      return `${folder} appartient au programme Tracker : vos ${use === 'copies' ? 'copies' : 'sessions'} pourraient y être effacées par une mise à jour.`;
    case 'copies':
      return `${folder} est réservé aux copies de sécurité.`;
    default:
      return denied;
  }
};

/** Le refus en clair, suivi du dossier conseillé, du dossier resté en service, ou de ce qu'il reste à faire. */
export const folderRefusalText = (refusal: FolderRefusal): string => {
  const { advised = null, kept = null, use = 'memory' } = refusal;
  const next = advised !== null ? `Dossier conseillé : ${advised}.`
    : kept === null ? 'Choisissez un autre dossier.'
      : use === 'copies' ? `Les copies restent dans ${kept}.` : `Rien n'a changé : vos sessions restent dans ${kept}.`;
  return `${folderRefusalReason(refusal)} ${next}`;
};
