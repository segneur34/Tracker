import { createPortal } from 'react-dom';
import { plural } from '../core/basics';
import type { ZoneKind } from '../library/outingZone';
import { IconZone } from './icons';
import { useMapControl } from './map/useMapControl';
import Button from './ui/Button';
import SegmentedControl from './ui/SegmentedControl';
import './OutingZoneTools.css';

/** Outils de la zone de la carte des sorties (lot 373) : son bouton, le choix de la forme pendant le tracé, et ce que l'on fait de la zone posée. */

/** Bouton « Zone » de la colonne + / − / fond, dans la carte : entre dans le tracé, ou en sort et efface la zone. */
export function ZoneButton({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  const container = useMapControl('leaflet-bar outing-zone-control', 'topright');
  return createPortal(
    <button type="button" className="outing-zone-button" aria-pressed={active} title="Chercher les sorties d'une zone" onClick={onToggle}>
      <IconZone size={18} />Zone
    </button>,
    container
  );
}

const KINDS: { key: ZoneKind; label: string }[] = [{ key: 'rect', label: 'carré' }, { key: 'circle', label: 'rond' }];
const KIND_HINT: Record<ZoneKind, string> = { rect: "Tirez d'un coin à l'autre", circle: 'Tirez depuis le centre' };

/** Pendant le tracé, en haut de la carte : la forme, et le geste à faire. `message` : lecture des sorties en cours. */
export function ZoneDrawBar({ kind, message, onKind }: { kind: ZoneKind; message: string | null; onKind: (kind: ZoneKind) => void }) {
  return (
    <div className="outing-zone-bar">
      <SegmentedControl<ZoneKind> label="Forme de la zone" items={KINDS} value={kind} onChange={onKind} className="outing-zone-bar__kinds" />
      <p className="outing-zone-bar__hint" role="status">{KIND_HINT[kind]}</p>
      {message && <p className="outing-zone-bar__hint num">{message}</p>}
    </div>
  );
}

/** Zone posée, au bas de la carte : l'effacer pour en tracer une autre, ou voir ses `count` sorties. */
export function ZoneActions({ count, onClear, onShow }: { count: number; onClear: () => void; onShow: () => void }) {
  return (
    <div className="outing-zone-actions">
      <Button onClick={onClear}>Effacer</Button>
      <Button variant="primary" className="outing-zone-actions__show" disabled={count === 0} onClick={onShow}>
        {count === 0 ? 'Aucune sortie ici' : count === 1 ? 'Voir la sortie' : `Voir les ${plural(count, 'sortie')}`}
      </Button>
    </div>
  );
}
