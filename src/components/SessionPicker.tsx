import { useCallback, useLayoutEffect, useRef } from 'react';
import { FAMILY_ACCENT, type Activity } from '../core/activities';
import { sportFamily } from '../core/sportProfiles';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import type { LibrarySession } from '../library/record';
import { isSelectionFull, toggleSelected } from '../library/sessionSelection';
import SessionRow from './SessionRow';

/** Une sortie de la liste, et ce que la page en dit à côté de la case. */
export interface PickerEntry {
  session: LibrarySession;
  activity: Activity;
  note?: string;
}

const NO_ACTIVITIES: Activity[] = [];
const nothing = () => {};

/**
 * Sorties à cocher (élément 393), dans leur ligne habituelle, tracé compris : toute la ligne se touche ; `max` cochées,
 * les autres se grisent. Sans `onChange`, des sorties seulement montrées, en gris. Pièce commune à tout usage d'une
 * sélection : la page tient la sélection et dit quoi en faire, le plus souvent dans une `SelectionBar`.
 */
export default function SessionPicker({ entries, selected, max, onChange, withTiles }: {
  entries: readonly PickerEntry[];
  /** Fichiers cochés. */
  selected: readonly string[];
  max?: number;
  onChange?: (next: readonly string[]) => void;
  /** Deuxième rangée de chiffres (`SessionRow`). */
  withTiles?: boolean;
}) {
  const { folderLabel } = useLibraryFields('folderLabel');
  // Rappel stable pour toutes les lignes : il lit la sélection du dernier rendu.
  const latest = useRef({ selected, max, onChange });
  useLayoutEffect(() => {
    latest.current = { selected, max, onChange };
  });
  const choose = useCallback((file: string) => {
    const now = latest.current;
    const next = toggleSelected(now.selected, file, now.max);
    if (next !== now.selected) now.onChange?.(next);
  }, []);
  const full = isSelectionFull(selected, max);
  return (
    <ul className="lib-list">
      {entries.map(({ session, activity, note }) => {
        const family = sportFamily(activity.base);
        const on = selected.includes(session.file);
        return (
          <SessionRow
            key={session.file}
            session={session}
            activity={activity}
            activities={NO_ACTIVITIES}
            family={family}
            from={null}
            folderLabel={folderLabel}
            confirming={false}
            onAskDelete={nothing}
            onCancelDelete={nothing}
            accent={FAMILY_ACCENT[family]}
            withTiles={withTiles}
            choice={onChange ? 'check' : 'off'}
            selected={on}
            blocked={onChange !== undefined && full && !on}
            note={note}
            onChoose={choose} />
        );
      })}
    </ul>
  );
}
