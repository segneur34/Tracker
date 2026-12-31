import { useEffect, useMemo, useState } from 'react';
import { PROFILE_MAP_SHAPES, shownProfileMap, type ProfileMapFrames } from '../library/profileMap';
import { profileMapOutings, readProfileMap, startProfileMapJob } from './profileMapJob';
import { useRecorderStatus } from './useRecorder';
import { useLibraryFields } from './useSessionLibrary';
import { useVisibility } from './useSportSettings';

/**
 * Carte des activités du Profil (élément 381) : celle gardée sur l'appareil,
 * lue une fois à l'ouverture de la page (`useProfileMap`), et son calcul de
 * temps en temps, l'application ouverte (`useProfileMapJob`).
 */

/**
 * Carte à montrer, `null` tant qu'il n'y en a pas : la page garde alors son dessin. Une carte calculée page ouverte
 * n'apparaît qu'à l'ouverture suivante, jamais sous les yeux ; une sortie supprimée ou cachée en disparaît tout de suite.
 */
export const useProfileMap = (): ProfileMapFrames | null => {
  const [doc] = useState(readProfileMap);
  const { sessions, status, folderLabel } = useLibraryFields('sessions', 'status', 'folderLabel');
  const { activities, isShown } = useVisibility();
  return useMemo(() => {
    if (!doc?.frames) return null;
    // Bibliothèque pas encore lue : la carte gardée, sans attendre ; mémoire fermée : rien, comme le reste de la page.
    if (status === 'opening') return shownProfileMap(doc, null, null);
    if (status !== 'ready') return null;
    // Seules ses quelques sorties se cherchent dans la bibliothèque.
    const { frames } = doc;
    const files = new Set(PROFILE_MAP_SHAPES.flatMap((shape) => frames[shape].tracks.map(({ file }) => file)));
    const own = sessions.filter(({ file }) => files.has(file));
    return shownProfileMap(doc, folderLabel, profileMapOutings({ sessions: own, activities, isShown, folderLabel }));
  }, [doc, status, sessions, activities, isShown, folderLabel]);
};

/**
 * Refait la carte quand il le faut, à un moment calme : bibliothèque lue, fiches calculées, aucun enregistrement
 * (`startProfileMapJob`). À monter une fois, hors des pages.
 */
export const useProfileMapJob = (): void => {
  const { sessions, status, scanning, folderLabel } = useLibraryFields('sessions', 'status', 'scanning', 'folderLabel');
  const { activities, isShown } = useVisibility();
  const recording = useRecorderStatus() !== 'idle';
  const calm = status === 'ready' && scanning === null && !recording;
  useEffect(
    () => (calm ? startProfileMapJob({ sessions, activities, isShown, folderLabel }) : undefined),
    [calm, sessions, activities, isShown, folderLabel]
  );
};
