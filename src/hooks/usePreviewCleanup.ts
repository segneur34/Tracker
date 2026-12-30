import { useEffect } from 'react';
import { comparePathStore } from '../library/comparePathStore';
import { outingTrackStore } from '../library/outingTrackStore';
import { previewImageStore } from '../library/previewImageStore';
import { previewStore } from '../library/previewStore';

/** Attente avant le ménage (ms), la page restant ouverte : après les premières vignettes (lot 272b). */
const CLEANUP_DELAY_MS = 5000;

/** Ce que chaque ménage oublie : jamais les vignettes de l'autre sorte. */
const CLEANUPS = {
  sessions: async (folderLabel: string | null, files: readonly string[]) => {
    await previewImageStore.prune(folderLabel, files);
    await previewStore.prune(folderLabel, files);
  },
  itineraires: (folderLabel: string | null, bases: readonly string[]) => previewImageStore.pruneRoutes(folderLabel, bases),
  // Traces de la carte des sorties (lot 345) : le ménage se fait depuis elle.
  carte: (folderLabel: string | null, files: readonly string[]) => outingTrackStore.prune(folderLabel, files),
  // Traces de la comparaison (élément 388) : de même, depuis elle.
  comparaison: (folderLabel: string | null, files: readonly string[]) => comparePathStore.prune(folderLabel, files),
} as const;

const cleaned = new Set<keyof typeof CLEANUPS>();

/**
 * Une fois par lancement et par sorte, oublie les vignettes (et les traces de
 * la carte des sorties et de la comparaison) gardées des sessions (fichiers), ou celles des itinéraires (`SavedRoute.base`), que la liste
 * complète `names` ne porte plus. `names` : stable (`useMemo`), `null` tant que
 * la liste n'est pas complète ; vide, elle n'oublie rien (dossier mémoire mal
 * ouvert), la borne du magasin finit par les écarter.
 */
export const usePreviewCleanup = (kind: keyof typeof CLEANUPS, folderLabel: string | null, names: readonly string[] | null): void => {
  useEffect(() => {
    if (!names || names.length === 0 || cleaned.has(kind)) return undefined;
    const timer = setTimeout(() => {
      cleaned.add(kind);
      void CLEANUPS[kind](folderLabel, names);
    }, CLEANUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [kind, folderLabel, names]);
};
