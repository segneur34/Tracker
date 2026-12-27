import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import Button from '../components/ui/Button';
import Card from '../components/ui/Card';
import Dialog from '../components/ui/Dialog';
import PageHeader from '../components/ui/PageHeader';
import WorkoutBlocksEditor from '../components/WorkoutBlocksEditor';
import { IconClose } from '../components/icons';
import { FAMILY_ACCENT } from '../core/activities';
import { leaveWithoutAsking, useLeaveWarning } from '../hooks/leaveGuard';
import { saveShownPreset, useIntervalSettings } from '../hooks/useSportSettings';
import {
  MAX_INTERVAL_PRESETS, workoutBlocks, workoutFromBlocks, workoutLabel,
  type IntervalBlock, type IntervalPreset, type WorkoutKind,
} from '../recording/intervalTimer';
import { WORKOUT_LISTS } from '../recording/workoutLists';
import './TrainingPages.css';

/**
 * Seconde page des séances du Fractionné et du Timer (25/10) : le détail
 * d'une séance, nouvelle (sans `?id=`) ou gardée (`?id=`), bloc par bloc.
 * « Enregistrer » garde et ramène à la liste ; la croix et le retour
 * d'Android y renvoient aussi. S'il y a des changements à perdre, tout départ
 * demande d'abord : la croix par sa fenêtre, le retour et les liens comme les
 * autres brouillons (`useLeaveWarning`). La séance est prise à l'ouverture :
 * une fusion avec un autre appareil pendant la saisie (lot 361) ne ferme ni
 * ne vide l'éditeur, et « Enregistrer » la retrouve (`saveShownPreset`).
 */

const snapshot = (name: string, blocks: IntervalBlock[]) => JSON.stringify([name, blocks]);

/** Rien à défaire en quittant : la séance non enregistrée ne vit que dans la page. */
const noop = () => {};

interface EditorProps {
  kind: WorkoutKind;
  /** La séance modifiée, telle qu'à l'ouverture ; `null` pour une nouvelle. */
  preset: IntervalPreset | null;
}

function Editor({ kind, preset }: EditorProps) {
  const navigate = useNavigate();
  const list = WORKOUT_LISTS[kind];
  const [name, setName] = useState(preset?.name ?? '');
  const [blocks, setBlocks] = useState(() => (preset ? workoutBlocks(preset.workout) : list.newBlocks));
  const [initial] = useState(() => snapshot(name, blocks));
  const [askClose, setAskClose] = useState(false);
  const [full, setFull] = useState(false);
  const workout = workoutFromBlocks(blocks);
  const accent = FAMILY_ACCENT.fractionne;

  const changed = snapshot(name, blocks) !== initial;
  useLeaveWarning(changed ? { message: 'La séance a des changements non enregistrés. Quitter sans les enregistrer ?', discard: noop } : null);

  const leave = () => leaveWithoutAsking(() => navigate(list.listPath, { replace: true }));
  const save = () => {
    if (!workout) return;
    if (saveShownPreset(kind, preset, name, workout)) {
      leave();
      return;
    }
    // La liste s'est remplie pendant la saisie : elle reste à l'écran.
    setAskClose(false);
    setFull(true);
  };
  // La croix ferme tout de suite s'il n'y a rien à perdre, sinon demande.
  const requestClose = () => {
    if (changed) setAskClose(true);
    else leave();
  };

  return (
    <div className="ui-page train-page" style={{ '--help-accent': accent } as React.CSSProperties}>
      <PageHeader title={preset ? list.editTitle : list.newTitle} back={{ to: list.listPath, label: list.title }} />
      <Card className="train-editor">
        <button type="button" className="train-editor__close" aria-label="Fermer l'éditeur" onClick={requestClose}><IconClose size={18} /></button>
        <label className="train-editor__name">
          <span className="ui-eyebrow">Nom</span>
          <input value={name} maxLength={40} placeholder={workout ? workoutLabel(workout) : ''} aria-label="Nom de la séance"
            className="ui-field" onChange={(e) => setName(e.target.value)} />
        </label>
        <WorkoutBlocksEditor blocks={blocks} onChange={setBlocks} />
        <div className="ivl-actions">
          <Button variant="primary" disabled={!workout} onClick={save}>Enregistrer</Button>
          <Button variant="ghost" onClick={leave}>Annuler</Button>
          {full && <span className="ui-hint">{MAX_INTERVAL_PRESETS} séances au plus : supprimez-en une.</span>}
        </div>
      </Card>

      {askClose && (
        <Dialog title="Fermer l'éditeur ?" onClose={() => setAskClose(false)}>
          <p className="ui-hint">La séance a des changements non enregistrés.</p>
          <div className="ivl-actions">
            <Button variant="primary" disabled={!workout} onClick={save}>Enregistrer</Button>
            <Button onClick={leave}>Ne pas enregistrer</Button>
            <Button variant="ghost" onClick={() => setAskClose(false)}>Continuer</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** L'éditeur de la séance `id`, prise dans la liste à l'ouverture seulement. */
function OpenedEditor({ kind, id }: { kind: WorkoutKind; id: string | null }) {
  const { presets } = useIntervalSettings(kind);
  const [preset] = useState(() => (id ? presets.find((p) => p.id === id) ?? null : null));
  // Séance inconnue, ou liste pleine à la création : retour à la liste.
  const [refused] = useState(id ? preset === null : presets.length >= MAX_INTERVAL_PRESETS);
  return refused ? <Navigate to={WORKOUT_LISTS[kind].listPath} replace /> : <Editor kind={kind} preset={preset} />;
}

function TrainingSessionEditPage({ kind }: { kind: WorkoutKind }) {
  const [params] = useSearchParams();
  const id = params.get('id');
  return <OpenedEditor key={`${kind}/${id ?? ''}`} kind={kind} id={id} />;
}

export default TrainingSessionEditPage;
