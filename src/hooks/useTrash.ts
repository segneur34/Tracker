import { useSyncExternalStore } from 'react';
import { routeStore } from './routeFiles';
import { deleteFromTrash, emptyWholeTrash, restoreFromTrash, trashStore, useLibraryFields, type TrashState } from './useSessionLibrary';
import { deletesToTrash, type TrashEntry } from '../library/trash';

/**
 * Vrai si une suppression faite maintenant part à la corbeille : le dossier ouvert est celui du disque du programme
 * Windows, en écriture (`deletesToTrash`, la condition de `trashFolderOf`). Les phrases de confirmation le suivent ;
 * faux partout ailleurs, où elles ne changent pas.
 */
export const useDeletesToTrash = (): boolean => {
  const { folderKind, memoryReadOnly } = useLibraryFields('folderKind', 'memoryReadOnly');
  return deletesToTrash(folderKind, memoryReadOnly);
};

/**
 * Vrai si la mémoire ouverte a une corbeille : le dossier du disque du programme Windows ou le dossier mémoire du
 * téléphone, prêt et en écriture (`deletesToTrash`, la condition du magasin de la corbeille, vidé en lecture seule :
 * il dirait à tort « Corbeille vide »). Ailleurs (navigateur, dossier choisi dans le navigateur), il n'y en a pas : ni
 * section « Corbeille » dans Réglages, ni bouton dans les bibliothèques (lot 268).
 */
export const useHasTrash = (): boolean => {
  const { status, folderKind, memoryReadOnly } = useLibraryFields('status', 'folderKind', 'memoryReadOnly');
  return status === 'ready' && deletesToTrash(folderKind, memoryReadOnly);
};

/**
 * Corbeille du programme Windows et du téléphone, pour Réglages › Corbeille : ses entrées, et les gestes qui les ramènent ou les
 * effacent (`sessionLibrary/trashRestore.ts`). Vide là où il n'y a pas de corbeille.
 */
export const useTrash = (): TrashState => useSyncExternalStore(trashStore.subscribe, trashStore.get);

/** Restaure une ligne ; la liste des itinéraires est relue quand c'en est un. Rend la phrase du compte rendu. */
export const restoreTrashEntry = async (entry: TrashEntry): Promise<string> => {
  try {
    return await restoreFromTrash(entry);
  } finally {
    if (entry.kind === 'itineraire') routeStore.reload();
  }
};

export { deleteFromTrash as deleteTrashEntry, emptyWholeTrash as emptyTrash };
