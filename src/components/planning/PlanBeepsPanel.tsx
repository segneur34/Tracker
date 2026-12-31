import { Link } from 'react-router-dom';
import { activityFamily, type Activity } from '../../core/activities';
import { effectiveSpeedUnit } from '../../hooks/useSportSettings';
import { beepStartM, simulatedApproachMs, validationRadiusM, type MarkGuideSettings } from '../../recording/markGuide';
import BeepCurveEditor from '../BeepCurveEditor';
import { HelpText } from '../Help';
import Button from '../ui/Button';
import PlanBlock from './PlanBlock';

/** Onglet « balises sonores » d'un parcours : les bips d'approche, ceux de l'activité ou réglés pour lui. */
export default function PlanBeepsPanel({ open, onToggle, activity, guide, courseGuide, activityGuide, onCourseGuide, editing, onToggleEditing }: {
  open: boolean;
  onToggle: () => void;
  activity: Activity;
  /** Bips du parcours : les siens, sinon ceux de l'activité. */
  guide: MarkGuideSettings;
  /** Bips propres au parcours ; `null` : ceux de l'activité. */
  courseGuide: MarkGuideSettings | null;
  activityGuide: MarkGuideSettings | null;
  onCourseGuide: (guide: MarkGuideSettings | null) => void;
  /** Éditeur de la courbe ouvert ; l'état est à la page, l'onglet rouvert le retrouve. */
  editing: boolean;
  onToggleEditing: () => void;
}) {
  return (
    <PlanBlock id="planning.parcours" label="Balises sonores" open={open} onToggle={onToggle} helpKey="plan:parcours">
      <HelpText helpKey="plan:parcours" note>
        En navigation, chaque balise, départ compris, se valide à moins de {validationRadiusM(guide)} m. Bips dès{' '}
        {beepStartM(guide)} m : {courseGuide
          ? 'propres à ce parcours.'
          : <>ceux de l'activité {activity.name}, réglés dans <Link to="/parametres">Réglages</Link>.</>}
        {' '}« Régler pour ce parcours » ouvre leur courbe : tirez un point pour le déplacer, touchez le graphe pour en ajouter un.
      </HelpText>
      <div className="plan-beeps">
        <div className="plan-beeps__head">
          <Button size="s" onClick={onToggleEditing} aria-expanded={editing}>
            {editing ? 'Fermer' : 'Régler pour ce parcours'}
          </Button>
        </div>
        {editing && activityGuide && (
          <BeepCurveEditor value={guide} overridden={courseGuide !== null} fallback={activityGuide}
            resetLabel="Comme l'activité" fallbackMark={`ceux de l'activité ${activity.name}`}
            approachMs={simulatedApproachMs(activityFamily(activity))} speedUnit={effectiveSpeedUnit(activity)}
            onChange={onCourseGuide} />
        )}
      </div>
    </PlanBlock>
  );
}
