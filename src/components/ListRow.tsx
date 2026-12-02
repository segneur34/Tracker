import type { CSSProperties, ReactNode } from 'react';
import type { Activity } from '../core/activities';
import { useThemedShade } from '../hooks/useTheme';
import ActivityIcon from './ActivityIcon';
import './ListRow.css';

/**
 * Ligne d'une liste de la bibliothèque (lot 282), commune aux sessions
 * (`SessionLibrary`) et aux itinéraires planifiés (`RouteList`) : à gauche,
 * le nom s'il y en a un, l'activité (son icône, puis `label`) et `date` sur
 * une ligne, les chiffres, puis ce que la ligne ajoute (`children` : note,
 * avertissement) ; un toucher ouvre la ligne (`onOpen`). À droite, la
 * vignette (`preview`, `TrackPreviewFrame`), aussi haute que la ligne. Dessous,
 * les actions (`actions`), et entre les deux ce qui s'ouvre de la ligne
 * (`sheet`). Sous un nom, l'activité passe en second.
 */
export default function ListRow({
  name, activity, label, date, stats, onOpen, preview, sheet, actions, current = false, accent, menu = false, children,
}: {
  /** Nom donné ; sans lui, `label` tient la première ligne. */
  name?: string | null;
  /** Activité de la ligne, son icône devant `label` ; `null` : sans icône. */
  activity: Activity | null;
  label: ReactNode;
  date: ReactNode;
  stats: ReactNode;
  onOpen: () => void;
  preview?: ReactNode;
  sheet?: ReactNode;
  actions: ReactNode;
  /** Ligne ouverte ailleurs sur la page (itinéraire sur la carte) : son nom souligné. */
  current?: boolean;
  /** Couleur du liseré gauche, sinon celle de la page (`--lib-accent`). */
  accent?: string;
  /** Actions avec un menu flottant (« … » des itinéraires) : la ligne ne le rogne pas. */
  menu?: boolean;
  children?: ReactNode;
}) {
  const shown = useThemedShade();
  const className = ['lib-row', current && 'lib-row--current', menu && 'lib-row--menu'].filter(Boolean).join(' ');
  return (
    <li className={className}
      style={accent ? ({ '--lib-accent': accent } as CSSProperties) : undefined}>
      <div className="lib-row__head-line">
        <button type="button" className="lib-row__main" onClick={onOpen}>
          {name && <span className="lib-row__name">{name}</span>}
          <span className="lib-row__head">
            <span className={name ? 'lib-row__sport lib-row__sport--sub' : 'lib-row__sport'}>
              {activity && <ActivityIcon activity={activity} className="lib-row__icon" style={{ color: shown(activity.color) }} />}
              {label}
            </span>
            <span className="lib-row__date">{date}</span>
          </span>
          <span className="lib-row__stats num">{stats}</span>
          {children}
        </button>
        {preview}
      </div>
      {sheet}

      <div className="lib-row__actions">{actions}</div>
    </li>
  );
}
