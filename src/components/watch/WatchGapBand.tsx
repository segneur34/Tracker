import { coverageText, describeGap } from '../../core/watchCompare';
import { formatSpeed } from '../../core/units';
import type { WatchCompareView } from '../../hooks/useWatchCompare';
import { useOfferedSpan, useWatchExtraS } from '../../hooks/useWatchTake';
import { watchExtraText } from '../../library/watchTake';
import type { WatchTrace } from '../../library/watchTraces';
import { IconBack, IconChevronRight } from '../icons';
import WatchTakeButton from './WatchTakeButton';
import { gapHeading, restHint, type WatchUnits } from './watchTexts';
import './watch.css';

/** Titre et détail de la bande : l'écart choisi, sinon la synthèse, sinon ce qui se passe. */
const bandText = (
  { result, problem, gap, gapIndex }: WatchCompareView, units: WatchUnits, phoneDistanceM: number | null,
): { title: string; detail: string | null } => {
  if (problem !== null) return { title: problem, detail: null };
  if (!result) return { title: 'Lecture de la trace de la montre…', detail: null };
  const { comparison: { gaps, clipped, watch, coverage, common }, summary, startMs, wristM } = result;
  if (!gap) {
    const distances = phoneDistanceM === null ? null : { phoneM: phoneDistanceM, watchM: watch.distanceM };
    return { title: summary, detail: restHint(gaps.length, clipped, wristM, units, distances, coverageText(coverage, common)) };
  }
  const { title, detail, trust } = describeGap(gap, (ms) => formatSpeed(ms, units.speed, units.distance));
  return { title: gapHeading(gapIndex, gaps.length, gap.startMs - startMs, title), detail: `${detail} ${trust}` };
};

/**
 * Bande sous la carte d'une analyse, « Montre » allumé : la phrase de synthèse, puis, par ses deux flèches, un écart après
 * l'autre et lequel croire. Les flèches s'arrêtent au premier et au dernier ; sans écart, il n'y en a pas. Une flèche au
 * bout garde le clavier (`aria-disabled`), pour revenir en arrière sans le perdre.
 */
export default function WatchGapBand({ view, units, phoneDistanceM = null }: {
  view: WatchCompareView;
  units: WatchUnits;
  /** Distance de la session, quand « général » n'a pas la tuile qui la compare : la bande la dit au repos. */
  phoneDistanceM?: number | null;
}) {
  const { title, detail } = bandText(view, units, phoneDistanceM);
  const arrows = (view.result?.comparison.gaps.length ?? 0) > 0;
  const arrow = (direction: 1 | -1) => arrows && (
    <button type="button" className="watch-band__arrow" aria-label={direction < 0 ? 'Écart précédent' : 'Écart suivant'} aria-disabled={!view.canStep(direction)}
      onClick={() => view.step(direction)}>
      {direction < 0 ? <IconBack size={18} /> : <IconChevronRight size={18} />}
    </button>
  );
  return (
    <div className="watch-band" role="group" aria-label="Montre et téléphone">
      {arrow(-1)}
      <div className="watch-band__text" aria-live="polite">
        <strong className="watch-band__title">{title}</strong>
        {detail && <span className="watch-band__detail">{detail}</span>}
      </div>
      {arrow(1)}
      {view.result && <WatchExtra traces={view.traces} />}
    </div>
  );
}

/** Sous l'écart ou la synthèse, quand la montre a continué bien après le téléphone : de quoi prendre sa session (lot 341). */
function WatchExtra({ traces }: { traces: readonly WatchTrace[] }) {
  const offered = useOfferedSpan(traces);
  return offered && <WatchExtraRow span={offered} />;
}

function WatchExtraRow({ span }: { span: WatchTrace }) {
  const extraS = useWatchExtraS(span);
  return (
    <div className="watch-band__extra">
      {extraS !== null && <span>{watchExtraText(extraS)}</span>}
      <WatchTakeButton span={span} />
    </div>
  );
}
