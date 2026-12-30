import { Link, useLocation } from 'react-router-dom';
import { sessionActivity } from '../core/activities';
import { analysisOrigin, comparePagePath, isCompareFamily } from '../core/parentPage';
import { hasPositions, sportFamily, sportTreatment } from '../core/sportProfiles';
import { useVisibility } from '../hooks/useSportSettings';
import { compareRules } from '../library/comparePath';
import type { SessionRecord } from '../library/record';
import { IconRoute } from './icons';

/**
 * « Comparer avec d'autres sorties » (élément 393), dans le « … » d'une analyse : la comparaison s'ouvre sur cette
 * sortie, son retour ramène ici. Rien pour une session qui ne se compare pas (voile, surf, muscu) ou d'une activité
 * cachée. Un lien : un brouillon pas enregistré pose sa question comme pour tout autre départ (`hooks/leaveGuard.ts`).
 */
export default function SessionCompareEntry({ file, record }: { file: string; record: Pick<SessionRecord, 'sport' | 'activityId'> }) {
  const { pathname, search } = useLocation();
  const { activities, isShown } = useVisibility();
  const { sport } = record;
  if (sport === null || compareRules(sport) === null || !hasPositions(sport)) return null;
  const family = sportTreatment(sport);
  const activity = sessionActivity(activities, record.activityId, sport);
  if (!isCompareFamily(family) || !activity || !isShown(activity)) return null;
  return (
    <Link to={comparePagePath({ family, file, from: analysisOrigin(pathname, search, sportFamily(sport), file) })} className="ui-btn ui-btn--secondary">
      <IconRoute size={18} />
      Comparer avec d'autres sorties
    </Link>
  );
}
