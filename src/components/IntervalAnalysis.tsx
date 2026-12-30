import { useMemo, useState } from 'react';
import { tabAnchorId } from '../core/analysisTabs';
import { formatDecimal, isInverseUnit } from '../core/units';
import { intervalChartData } from '../running/intervalCharts';
import { barSpread } from '../running/intervalSeries';
import { keptReps } from '../running/intervalStats';
import { HelpText } from './Help';
import './IntervalAnalysis.css';
import IntervalSeriesCard from './IntervalSeriesCard';
import { seriesReference, type IntervalSeriesView, type IntervalUnits } from './intervalSeriesView';
import PanelTitle, { PanelHeading } from './PanelTitle';
import ResizablePanel from './ResizablePanel';
import { ANALYSIS_PANEL_STYLE } from './styles';
import Button from './ui/Button';

/**
 * Onglet « fractionné » des analyses (§10, point 89 ; une carte par série
 * depuis le lot 330) : les séries viennent du compteur, ou des répétitions
 * retrouvées dans la vitesse (`running/intervalDetection.ts`). Les calculs sont
 * dans `running/intervalStats.ts` et `running/intervalSeries.ts` ; ici, le
 * titre de l'onglet, ses avertissements et ce qui est ouvert.
 */

interface IntervalAnalysisProps {
  series: IntervalSeriesView[];
  /** Pas du profil de vitesse, en secondes. */
  stepS: number;
  /** Fin de la mise en vitesse, en part de la vitesse de la répétition. */
  launchFraction: number;
  /** Part de la durée prévue sous laquelle une répétition du compteur ne compte pas dans les chiffres de sa série. */
  minRepShare: number;
  /** Écart du début à la fin sous lequel une série est dite régulière, en part. */
  trendTolerance: number;
  /** Part de la vitesse visée admise en dessous d'elle. */
  targetTolerance: number;
  /** Vitesses qu'une saisie de visée peut vouloir dire, en m/s. */
  targetRangeMs: { min: number; max: number };
  /** Intervalle médian entre deux points de la trace, en secondes. */
  samplingS: number;
  units: IntervalUnits;
  /** Clé de la taille mémorisée du panneau. */
  panelId: (name: string) => string;
  open: boolean;
  onToggle: () => void;
  /** Répétition montrée sur la carte : `série-répétition`. */
  selectedLap: string | null;
  /** Montre une répétition sur la carte, ou l'efface ; `reveal` : ramène aussi la carte à l'écran, cadrée sur elle. */
  onSelectLap: (key: string | null, reveal: boolean) => void;
  /** Vitesse visée d'une série changée, en m/s, ou retirée (`null`). */
  onTarget: (series: number, speedMs: number | null) => void;
  /** Rien à montrer : la phrase qui le dit, à la place des cartes. */
  emptyText: string | null;
  /** Clé de la session : une autre session remet tout replié. */
  sessionKey: string | null;
}

/**
 * Au-delà de ce pas médian entre deux points, la trace est trop clairsemée pour
 * le détail d'une répétition : on le dit (trace Komoot du 21/07, un point
 * toutes les 4 s, un toutes les 20 s à l'arrêt).
 */
const SPARSE_SAMPLING_S = 2;

/** Toute la largeur de la page, sans cadre : chaque carte porte le sien. */
const SERIES_PANEL_STYLE = { flex: '1 1 100%', minWidth: 'min(100%, 420px)', boxSizing: 'border-box', fontSize: 'var(--text-s)' } as const;

function IntervalAnalysis({
  series, stepS, launchFraction, minRepShare, trendTolerance, targetTolerance, targetRangeMs, samplingS, units, panelId, open, onToggle, selectedLap, onSelectLap, onTarget,
  emptyText, sessionKey,
}: IntervalAnalysisProps) {
  /**
   * Séries dépliées, par rang ; aucune à l'ouverture. Rattachées à la session, pas à `series` : un recalcul de la
   * même session ne referme rien, une autre session repart repliée.
   */
  const [unfolding, setUnfolding] = useState<{ of: string | null; opened: ReadonlySet<number> }>(
    () => ({ of: sessionKey, opened: new Set() })
  );
  // Autre session : oubli pendant ce rendu, pour ne rien retrouver ouvert en revenant à la première.
  if (unfolding.of !== sessionKey) setUnfolding({ of: sessionKey, opened: new Set() });
  const opened: ReadonlySet<number> = unfolding.of === sessionKey ? unfolding.opened : new Set();
  const [shownSeries, shownRep] = selectedLap === null ? [null, null] : selectedLap.split('-').map(Number);
  const unfold = (next: ReadonlySet<number>) => {
    setUnfolding({ of: sessionKey, opened: next });
    // Le bouton qui efface une répétition de la carte est dans la série : la replier l'efface aussi.
    if (shownSeries !== null && !next.has(shownSeries)) onSelectLap(null, false);
  };
  const toggleFold = (index: number) => {
    const next = new Set(opened);
    if (!next.delete(index)) next.add(index);
    unfold(next);
  };
  /** Toutes les séries sont repliées : « Tout replier » devient « Tout déplier ». */
  const allFolded = series.length > 0 && series.every((_, i) => !opened.has(i));
  const { speed, distance } = units;
  /** Courbes de chaque série, refaites seulement quand les séries ou l'unité changent. */
  const curves = useMemo(() => intervalChartData(series, stepS, speed, distance), [series, stepS, speed, distance]);
  const spread = useMemo(
    () => barSpread(series.map((s) => ({ speedsMs: keptReps(s.reps).map((r) => r.work.speedMs), refMs: seriesReference(s) }))),
    [series]
  );

  if (emptyText !== null) {
    return (
      <ResizablePanel id={panelId('fractionne')} anchorId={tabAnchorId('fractionne')} style={ANALYSIS_PANEL_STYLE}>
        <PanelHeading label="Fractionné" open={open} onToggle={onToggle} padRight />
        <div className="ui-muted">{emptyText}</div>
      </ResizablePanel>
    );
  }

  const detected = series.some((s) => s.detected);
  const percent = (part: number) => formatDecimal(part * 100, 0);
  return (
    <ResizablePanel id={panelId('fractionne')} anchorId={tabAnchorId('fractionne')} style={SERIES_PANEL_STYLE}>
      <div className="an-ivl-top">
        <PanelTitle label="Fractionné" open={open} onToggle={onToggle} helpKey="analyse:repetitions" />
        {series.length >= 2 && (
          <Button onClick={() => unfold(new Set(allFolded ? series.keys() : []))}>{allFolded ? 'Tout déplier' : 'Tout replier'}</Button>
        )}
      </div>
      <HelpText helpKey="analyse:repetitions" note>
        {detected
          ? "Répétitions retrouvées dans la vitesse : efforts au-dessus du seuil d'effort, réglable dans l'onglet réglages, chacun parti du creux de vitesse qui le précède. "
          : "Répétitions du compteur, datées par l'horloge du téléphone ; une pause du compteur compte dans la durée de sa phase. "}
        {!detected && `Une répétition arrêtée avant ${percent(minRepShare)} % de sa durée prévue reste dans les graphes et le tableau, mais ne compte pas dans les chiffres de sa série. `}
        Barres : une par répétition, vers le haut plus vite que la moyenne de la série (ou que la vitesse visée, si vous l'indiquez), vers le
        bas plus lent, à la même échelle pour toutes les séries. Le ± de la moyenne dit la régularité : l'écart habituel des répétitions
        autour d'elle. Début → fin : écart de vitesse le long de la tendance, « régulier » sous {percent(trendTolerance)} %. Visée tenue :
        au plus {percent(targetTolerance)} % sous elle. Cœur au repos : la baisse de la fin de l'effort à la fin du repos qui le suit, pas à un
        délai fixe ; deux séries ne se comparent qu'à repos égal. Mise en vitesse : temps pour atteindre {percent(launchFraction)} % de la
        vitesse de la répétition. Fin de l'effort : vitesse de la seconde moitié rapportée à la première, une fois lancé (négatif : on finit
        moins vite). Courbes : la vitesse depuis le départ de chaque répétition{isInverseUnit(speed) ? ', axe inversé, plus haut plus vite' : ''} ;
        le départ, plus lent, sort par le bas, et le pointillé marque la mise en vitesse moyenne.
      </HelpText>
      {samplingS > SPARSE_SAMPLING_S && (
        <div className="ui-alert ui-alert--warning ui-mb-10 ui-text-xs">
          Un point toutes les {formatDecimal(samplingS, 1)} s en médiane : la trace est trop clairsemée pour le détail d'une
          répétition. Les efforts paraissent plus courts et plus lents qu'ils ne l'étaient, une partie tombant dans le long
          segment de la récupération ; mise en vitesse, fin de l'effort et courbes sont approximatives.
        </div>
      )}
      {detected && (
        <p className="an-ivl-note">
          Répétitions retrouvées dans la vitesse : la fiche de cette session n'a pas les séances du compteur. Si elle a été
          faite avec lui, « Télécharger la session » sur le téléphone, puis « Importer des GPX ou FIT » ici, les reprend.
        </p>
      )}
      <div className="an-ivl-list">
        <div className="an-ivl-cards">
          {series.map((s, i) => (
            <IntervalSeriesCard key={`${sessionKey ?? ''}|${i}`} view={s} index={i} curves={curves[i]} spread={spread} stepS={stepS} units={units}
              trendTolerance={trendTolerance} targetTolerance={targetTolerance} targetRangeMs={targetRangeMs} open={opened.has(i)} onToggle={() => toggleFold(i)}
              shownRep={shownSeries === i ? shownRep : null}
              onShowRep={(rep, reveal) => onSelectLap(rep === null ? null : `${i}-${rep}`, reveal)}
              onTarget={(speedMs) => onTarget(i, speedMs)}
              resetKey={`${sessionKey ?? ''}|${i}-${s.reps.length}-${curves[i].length}`} />
          ))}
        </div>
      </div>
    </ResizablePanel>
  );
}

export default IntervalAnalysis;
