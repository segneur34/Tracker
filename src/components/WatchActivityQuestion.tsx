import { useState } from 'react';
import { activitiesOfFamily, sessionActivity, type Activity } from '../core/activities';
import { sportFamily } from '../core/sportProfiles';
import { answerActivityQuestion, useLibraryFields } from '../hooks/useSessionLibrary';
import { useVisibility } from '../hooks/useSportSettings';
import ActivitySelect from './ActivitySelect';
import Button from './ui/Button';
import Dialog from './ui/Dialog';
import './WatchActivityQuestion.css';

/**
 * Activité d'une session de la montre, demandée à l'import d'un seul FIT (lot 247), dans le cadre de toutes les
 * pages : la montre ne connaît que ses codes, pas les activités du téléphone. Les activités de la famille du code,
 * présélectionnées sur celle que le code donne (l'activité de départ de son calcul : « Voile » pour un wing).
 * Fermer la fenêtre garde la présélection : la session est rangée quand même.
 */
function WatchActivityQuestion() {
  const { activityQuestion } = useLibraryFields('activityQuestion');
  if (!activityQuestion) return null;
  return <Question key={activityQuestion.fileName} {...activityQuestion} />;
}

function Question({ fileName, sport, activityId }: { fileName: string; sport: Activity['base']; activityId: string | null }) {
  const { activities } = useVisibility();
  const preselected = sessionActivity(activities, activityId, sport);
  const [chosen, setChosen] = useState<Activity | null>(null);
  const current = chosen ?? preselected;
  const keep = () => answerActivityQuestion(null);
  const confirm = () =>
    answerActivityQuestion(chosen && chosen.id !== preselected?.id ? { sport: chosen.base, activityId: chosen.id } : null);
  return (
    <Dialog title="Activité de la session" onClose={keep}>
      <p className="ui-hint">Session de la montre ({fileName}) : sous quelle activité la ranger ?</p>
      <div className="watch-activity__select">
        <ActivitySelect
          activities={activitiesOfFamily(activities, sportFamily(sport))}
          value={current?.id ?? null}
          extra={preselected}
          families={[sportFamily(sport)]}
          label="Activité"
          onChange={setChosen} />
      </div>
      <div className="watch-activity__actions">
        <Button variant="primary" onClick={confirm}>Ranger</Button>
      </div>
    </Dialog>
  );
}

export default WatchActivityQuestion;
