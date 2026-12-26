import { useMemo } from 'react';
import { findLibrarySession, useLibrarySelector } from '../hooks/useSessionLibrary';
import { effectiveDistanceUnit, effectiveFoil, useVisibility } from '../hooks/useSportSettings';
import { librarySessionHighlight } from '../library/sessionHighlight';

/**
 * Phrase de fin de sortie, en tête de « général » (lot 344) : « 1 h 27 en vol, votre record ». Rien les jours sans
 * record. Seul abonné de l'analyse à la liste des sessions, pour qu'elle ne suive pas le balayage. Ni tuile, ni image
 * de partage.
 */
function SessionHighlightLine({ file }: { file: string | null }) {
  const sessions = useLibrarySelector((s) => s.sessions);
  const { activities } = useVisibility();
  const text = useMemo(() => {
    const current = findLibrarySession(sessions, file)?.record;
    return current ? librarySessionHighlight(current, sessions, activities, { foilOf: effectiveFoil, unitOf: effectiveDistanceUnit }) : null;
  }, [sessions, file, activities]);
  return text && <div className="ui-text-s ui-semibold" data-phrase>{text}</div>;
}

export default SessionHighlightLine;
