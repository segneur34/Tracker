import type { WatchMemorySpan } from '../../library/watchIntake';
import { useWatchExtraS, useWatchTake } from '../../hooks/useWatchTake';
import Button from '../ui/Button';

/**
 * « Prendre celle de la montre » (lot 341), dans le bandeau de l'arrivée et sous la carte de l'analyse ; rien quand
 * l'échange n'est plus possible (déjà fait, session du téléphone partie).
 */
export default function WatchTakeButton({ span }: { span: WatchMemorySpan }) {
  const offered = useWatchExtraS(span) !== null;
  const { busy, take } = useWatchTake();
  return offered || busy ? (
    <Button size="s" variant="primary" disabled={busy} onClick={() => take(span)}>Prendre celle de la montre</Button>
  ) : null;
}
