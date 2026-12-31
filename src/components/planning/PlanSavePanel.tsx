import type { SavedRoute } from '../../hooks/useRouteLibrary';
import { ROUTES_DIR } from '../../library/folderLayout';
import { canDownloadFiles } from '../../platform/files';
import { HelpText } from '../Help';
import Button from '../ui/Button';
import PlanBlock from './PlanBlock';

/** Onglet « enregistrer » de la planification : le nom, l'enregistrement, « Partir » et « Nouvel itinéraire ». */
export default function PlanSavePanel({
  open, onToggle, name, onName, composedName, current, dirty, elevationToSave, hasPoints, libraryReady, canSave, saving, waitTitle, onSave, canGo, onGo, onNew,
  message,
}: {
  open: boolean;
  onToggle: () => void;
  name: string;
  onName: (name: string) => void;
  /** Nom donné d'office, montré dans le champ tant qu'aucun nom n'est saisi. */
  composedName: string;
  /** Itinéraire rangé en cours d'édition ; `null` : un neuf. */
  current: SavedRoute | null;
  dirty: boolean;
  /** Altitude de l'IGN reçue à l'ouverture, que « Enregistrer » peut garder sans autre modification. */
  elevationToSave: boolean;
  hasPoints: boolean;
  /** Un dossier mémoire est choisi. */
  libraryReady: boolean;
  /** L'itinéraire peut être rangé maintenant (points, calcul fini, fiche modifiable). */
  canSave: boolean;
  saving: boolean;
  waitTitle: string | undefined;
  onSave: () => void;
  canGo: boolean;
  onGo: (saved: SavedRoute) => void;
  onNew: () => void;
  /** Issue de la dernière action. */
  message: string | null;
}) {
  return (
    <PlanBlock id="planning.ranger" label={current ? 'Itinéraire enregistré' : 'Enregistrer l\'itinéraire'} open={open} onToggle={onToggle}
      helpKey={canDownloadFiles() ? undefined : 'plan:ranger'}>
      <HelpText helpKey="plan:ranger" note>
        Le GPX est enregistré avec l'itinéraire, dans le dossier Tracker/{ROUTES_DIR}, pour l'emporter dans une autre application.
      </HelpText>
      <div className="plan-form">
        <label className="plan-form__field">
          <span className="ui-eyebrow">Nom</span>
          <input className="ui-field" value={name} placeholder={composedName} onChange={(e) => onName(e.target.value)} />
        </label>
      </div>
      {!libraryReady && (
        <div className="ui-alert ui-alert--warning">Aucun dossier mémoire : choisissez-le dans Réglages pour enregistrer vos itinéraires.</div>
      )}
      {current?.readOnly && (
        <div className="ui-alert ui-alert--warning">Cet itinéraire vient d'une version plus récente de l'application : il se consulte sans se modifier.</div>
      )}
      <div className="plan-actions">
        <Button variant="primary" onClick={onSave} disabled={!canSave || (current !== null && !dirty && !elevationToSave)} title={waitTitle}>
          {saving ? 'Enregistrement…' : current ? 'Enregistrer les modifications' : 'Enregistrer'}
        </Button>
        {current !== null && (
          <Button variant="record" onClick={() => onGo(current)} disabled={dirty || !canGo}
            title={dirty ? "Enregistrez d'abord les modifications" : canGo ? undefined : 'Un enregistrement est en cours'}>
            Partir
          </Button>
        )}
        {(current !== null || hasPoints) && <Button variant="ghost" onClick={onNew}>Nouvel itinéraire</Button>}
      </div>
      {message && <p className="plan-note">{message}</p>}
    </PlanBlock>
  );
}
