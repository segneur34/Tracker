import { useMemo } from 'react';
import { activityFamily } from '../core/activities';
import type { BackdropVariant } from '../core/backdropPattern';
import { preferredFamily } from '../library/profile';
import { useRunnerProfile } from './useRunnerProfile';
import { useVisibility } from './useSportSettings';
import { useVisibleStatSessions } from './useVisibleStatSessions';

/**
 * Fond des pages hors sport (accueil, Profil, Réglages, Statistiques dans
 * « Tout ») : le motif de la famille du sport préféré (celui choisi dans
 * Réglages › Pratiquant, sinon de toutes les sessions classées et visibles),
 * comme la photo par défaut du Profil ; les courbes de niveau tant qu'il n'y en
 * a pas (demande du 22/10, choix du 23/10). Les fiches sont déjà en mémoire :
 * rien n'est lu en plus.
 */
export function useFavoriteBackdrop(): BackdropVariant {
  const { all } = useVisibleStatSessions();
  const { activities } = useVisibility();
  const choice = useRunnerProfile().profile.favoriteActivityId;
  return useMemo(() => {
    const familyOf = (id: string) => {
      const a = activities.find((x) => x.id === id);
      return a ? activityFamily(a) : null;
    };
    return preferredFamily(choice, all, activities.map((a) => a.id), familyOf) ?? 'contours';
  }, [all, activities, choice]);
}
