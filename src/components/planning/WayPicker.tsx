import type { ReactNode } from 'react';
import { STRAIGHT_HINT, STRAIGHT_LABEL, isWaysMode, toggleWayType, type RouteMode } from '../../planning/route';
import { wayTypesOf } from '../../planning/wayTypes';
import WayTypeTabs from '../WayTypeTabs';

/**
 * Façon de relier les points : les types de voie cochés, et la ligne droite à
 * part. Toucher un type le coche ou le décoche (le dernier reste coché) ;
 * toucher « Ligne droite » la choisit seule. Sert à la barre au-dessus de la
 * carte (tout l'itinéraire et les points suivants) et au tronçon d'un point sélectionné ; sur
 * une trace importée, rien n'est coché, et choisir refait le tronçon. `straightOff` : mode
 * rendu quand on retouche « Ligne droite » allumée (le tronçon d'un point) ; sans lui, elle
 * reste allumée. `children` suit la ligne droite, dans la même rangée (le bouton « Boucle »,
 * au-dessus de la carte).
 */
export default function WayPicker({ mode, label, compact, className, style, straightOff, onChange, children }: {
  mode: RouteMode;
  label: string;
  compact?: boolean;
  className?: string;
  style?: React.CSSProperties;
  straightOff?: RouteMode;
  onChange: (mode: RouteMode) => void;
  children?: ReactNode;
}) {
  return (
    <WayTypeTabs checked={isWaysMode(mode) ? wayTypesOf(mode) : []} onToggle={(t) => onChange(toggleWayType(mode, t))} label={label}
      compact={compact} className={className} style={style}>
      <button type="button" className="ui-tab plan-modes__straight" aria-pressed={mode === 'straight'} title={STRAIGHT_HINT}
        onClick={() => onChange(mode === 'straight' && straightOff ? straightOff : 'straight')}>
        {STRAIGHT_LABEL}
      </button>
      {children}
    </WayTypeTabs>
  );
}
