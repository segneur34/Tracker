import { useId, type CSSProperties, type ReactNode } from 'react';
import type { Activity } from '../core/activities';
import { useThemedShade } from '../hooks/useTheme';
import ActivityIcon from './ActivityIcon';
import { IconCheck } from './icons';
import './ListRow.css';

/**
 * Ligne d'une liste où l'on choisit (élément 393) : toute la ligne se touche, vignette comprise, sans rien ouvrir.
 * `pick` : la toucher la choisit ; `check` : une case ; `off` : montrée en gris, sans case ; `fixed` : le rappel d'un
 * choix déjà fait, avec ses actions.
 */
export interface RowChoice {
  kind: 'pick' | 'check' | 'off' | 'fixed';
  /** Case cochée. */
  selected?: boolean;
  /** Case qui ne se coche pas pour l'instant (limite atteinte). */
  blocked?: boolean;
  /** Ce que la page dit de la ligne, à côté de la case. */
  note?: string;
  onChoose?: () => void;
}

/**
 * Ligne d'une liste de la bibliothèque (lot 282), commune aux sessions
 * (`SessionLibrary`) et aux itinéraires planifiés (`RouteList`) : à gauche,
 * le nom s'il y en a un, l'activité (son icône, puis `label`) et `date` sur
 * une ligne, les chiffres, puis ce que la ligne ajoute (`children` : note,
 * avertissement) ; un toucher ouvre la ligne (`onOpen`). À droite, la
 * vignette (`preview`, `TrackPreviewFrame`), aussi haute que la ligne. Dessous,
 * les actions (`actions`), et entre les deux ce qui s'ouvre de la ligne
 * (`sheet`). Sous un nom, l'activité passe en second. Avec `choice`, la ligne se choisit au lieu de s'ouvrir.
 */
export default function ListRow({
  name, activity, label, date, stats, onOpen, preview, sheet, actions, current = false, accent, menu = false, choice, children,
}: {
  /** Nom donné ; sans lui, `label` tient la première ligne. */
  name?: string | null;
  /** Activité de la ligne, son icône devant `label` ; `null` : sans icône. */
  activity: Activity | null;
  label: ReactNode;
  date: ReactNode;
  stats: ReactNode;
  /** Ouvre la ligne ; sans objet avec `choice`. */
  onOpen?: () => void;
  preview?: ReactNode;
  sheet?: ReactNode;
  /** Boutons sous la ligne ; avec `choice`, seule une ligne `fixed` les montre. */
  actions: ReactNode;
  /** Ligne ouverte ailleurs sur la page (itinéraire sur la carte) : son nom souligné. */
  current?: boolean;
  /** Couleur du liseré gauche, sinon celle de la page (`--lib-accent`). */
  accent?: string;
  /** Actions avec un menu flottant (« … » des itinéraires) : la ligne ne le rogne pas. */
  menu?: boolean;
  choice?: RowChoice;
  children?: ReactNode;
}) {
  const shown = useThemedShade();
  const noteId = useId();
  const check = choice?.kind === 'check';
  const still = choice?.kind === 'off' || choice?.kind === 'fixed';
  const faded = choice?.kind === 'off' || choice?.blocked === true;
  const className = ['lib-row', current && 'lib-row--current', menu && 'lib-row--menu', choice && `lib-row--${choice.kind}`,
    choice?.selected && 'lib-row--selected', faded && 'lib-row--faded'].filter(Boolean).join(' ');
  const content = (
    <>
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
    </>
  );
  return (
    <li className={className}
      // Une ligne à choisir : le toucher de son bouton (doigt, souris ou clavier) remonte jusqu'ici, comme celui de la vignette.
      onClick={choice && !still && !choice.blocked ? choice.onChoose : undefined}
      style={accent ? ({ '--lib-accent': accent } as CSSProperties) : undefined}>
      <div className="lib-row__head-line">
        {still ? <div className="lib-row__main">{content}</div> : (
          <button type="button" className="lib-row__main" onClick={choice ? undefined : onOpen}
            {...(check ? { role: 'checkbox', 'aria-checked': choice.selected === true, 'aria-disabled': choice.blocked || undefined, 'aria-describedby': choice.note ? noteId : undefined } : undefined)}>
            {content}
          </button>
        )}
        {preview}
      </div>
      {sheet}

      {(check || choice?.note) && (
        <div className="lib-row__choice">
          {check && <i aria-hidden="true">{choice.selected && <IconCheck size={18} strokeWidth={4} />}</i>}
          <span id={noteId} className="num">{choice?.note}</span>
        </div>
      )}
      {(!choice || choice.kind === 'fixed') && <div className="lib-row__actions">{actions}</div>}
    </li>
  );
}
