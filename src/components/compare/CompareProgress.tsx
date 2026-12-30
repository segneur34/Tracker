import { preparedText } from '../../library/compareView';

/** Traces en préparation (élément 388) : une seule fois par appareil, puis à chaque sortie nouvelle. */
function CompareProgress({ done, total, paused, note }: {
  done: number;
  total: number;
  /** Un enregistrement les fait attendre. */
  paused: boolean;
  /** Ce qui reste possible pendant ce temps. */
  note?: string;
}) {
  const text = preparedText(done, total);
  return (
    <div className="compare-progress">
      <p className="compare-big">Vos sorties se préparent</p>
      <progress className="compare-meter" value={done} max={total} aria-label={text} />
      <p className="num">
        {text}{paused ? ' La suite reprendra après l’enregistrement en cours.' : note ? ` ${note}` : ''}
      </p>
    </div>
  );
}

export default CompareProgress;
