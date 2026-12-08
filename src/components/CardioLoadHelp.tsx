import { trimpPerMinute, type TrimpBasis } from '../core/heartRate';
import { commaDecimal } from '../core/units';

interface Props {
  /** Base du TRIMP montrée (`trimpBasis`) : FC de repos, FC max, coefficients. */
  basis: TrimpBasis;
  /** Statistiques et Profil : la charge est la somme des sessions de la période. */
  period?: boolean;
}

/** Charge d'une heure à une FC donnée, arrondie : l'exemple de l'aide. */
const hourAt = (bpm: number, basis: TrimpBasis): number => Math.round(60 * trimpPerMinute(bpm, basis));

/**
 * Explication de la charge (TRIMP de Banister), dépliée par le « ? » de sa
 * case : onglets « cardio » et « énergie » d'une session, Statistiques, Profil.
 */
function CardioLoadHelp({ basis, period = false }: Props) {
  const { restBpm, maxBpm, coefficients } = basis;
  const easy = Math.round(restBpm + 0.5 * (maxBpm - restBpm));
  const hard = Math.round(restBpm + 0.85 * (maxBpm - restBpm));
  return (
    <div style={{ color: 'var(--muted)', fontSize: 'var(--text-xs)', lineHeight: 1.45, margin: '8px 0 4px' }}>
      La charge (TRIMP de Banister) résume en un chiffre l'effort cardiaque {period ? 'de la période' : 'de la sortie'}, sa durée et son
      intensité ensemble : chaque minute compte, d'autant plus que la FC s'approche de la FC max. Une minute vaut la part de la
      réserve cardiaque atteinte (FC − repos, sur FC max − repos), multipliée par {commaDecimal(coefficients.a)} × e
      <sup>{commaDecimal(coefficients.b)} × part</sup>
      {basis.sexAssumed ? ' (coefficients des hommes, faute de sexe renseigné)' : ''}.
      {' '}Repos {restBpm} bpm{basis.restAssumed ? ' (supposé : saisir le vôtre dans Réglages › Pratiquant)' : ''}, FC max {maxBpm} bpm
      {basis.maxEstimated ? ' (estimée par l\'âge)' : ''}.
      {' '}Ainsi 1 h à {easy} bpm donne {hourAt(easy, basis)} ; 1 h à {hard} bpm, {hourAt(hard, basis)}.
      {period && ' Ici, somme des sessions ; chacune compte avec la FC max de son activité.'}
    </div>
  );
}

export default CardioLoadHelp;
