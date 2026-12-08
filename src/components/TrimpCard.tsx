import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { trackTrimp, type HeartRatePoint, type TrimpBasis } from '../core/heartRate';
import CardioLoadHelp from './CardioLoadHelp';
import { HelpToggle } from './Help';
import { useHelp } from './helpContext';
import './TrimpCard.css';

interface Props {
  track: readonly HeartRatePoint[];
  /** FC lissée de la session (`SessionHeartRate.smoothed`). */
  smoothed: readonly (number | null)[];
  gapS: number;
  /** Base du TRIMP du pratiquant pour l'activité (`trimpBasis`) ; `null` sans FC max connue. */
  basis: TrimpBasis | null;
}

/**
 * Encart de la charge (TRIMP de Banister, lot 301) dans l'onglet « énergie »
 * à pied et à vélo : la même valeur que l'onglet « cardio » et les
 * statistiques, la FC de repos et la FC max qui la fondent, son aide « ? ».
 * Sans FC max connue, le dit et renvoie au Pratiquant ; rien sans FC.
 */
function TrimpCard({ track, smoothed, gapS, basis }: Props) {
  const help = useHelp('analyse:charge-energie');
  const trimp = useMemo(() => (basis ? trackTrimp(track, smoothed, gapS, basis) : null), [basis, track, smoothed, gapS]);
  if (basis && trimp === null) return null;
  return (
    <div className="trimp-card ui-no-shrink">
      <div className="trimp-card__head">
        <span className="trimp-card__label">
          Charge d'entraînement (TRIMP) <HelpToggle helpKey="analyse:charge-energie" label="Qu'est-ce que la charge ?" />
        </span>
        <span className="trimp-card__value num">{trimp === null ? '—' : Math.round(trimp)}</span>
      </div>
      {basis ? (
        <span className="trimp-card__note">
          D'après la FC : repos {basis.restBpm} bpm{basis.restAssumed ? ' (supposé)' : ''}, FC max {basis.maxBpm} bpm
          {basis.maxEstimated ? ' (estimée par l\'âge)' : ''}.
        </span>
      ) : (
        <span className="trimp-card__note">
          Pour la charge, saisir la FC max ou l'année de naissance dans <Link to="/parametres">Réglages › Pratiquant</Link>.
        </span>
      )}
      {help?.open && basis && <CardioLoadHelp basis={basis} />}
    </div>
  );
}

export default TrimpCard;
