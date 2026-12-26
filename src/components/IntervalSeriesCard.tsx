import { useState } from 'react';
import { meanOf } from '../core/basics';
import {
  editSpeedUnit, formatDecimal, formatLandSpeed, formatShortDistance, isInverseUnit, shownGap, signedPercent, SPEED_UNIT_LABEL, speedUnitLabel, speedUnitSymbol, toDisplaySpeed,
} from '../core/units';
import { formatIntervalClock, workoutLabel } from '../recording/intervalTimer';
import type { IntervalSeriesCharts as SeriesCurves } from '../running/intervalCharts';
import { heartDropText, meanRestDrop, signedBpm, speedGap, trendVerdict } from '../running/intervalSeries';
import { keptReps } from '../running/intervalStats';
import { targetFromText, targetTally } from '../running/intervalTargets';
import { IconBack, IconChart, IconChevronRight, IconMap } from './icons';
import IntervalRepsTable, { RepDot } from './IntervalRepsTable';
import { BASE_CURVE_COLOR, HeartRateSteps, MiniBars, RepCurves, SHOWN_CURVE_COLOR, SpeedBars } from './IntervalSeriesCharts';
import { hasHeartRates, seriesReference, showsDurations, speedValue, type IntervalSeriesView, type IntervalUnits } from './intervalSeriesView';
import Button from './ui/Button';
import SegmentedControl from './ui/SegmentedControl';
import StatTile from './ui/StatTile';

/** Vue d'une série ouverte, une à la fois. */
type SeriesMode = 'vitesse' | 'coeur' | 'courbes' | 'tableau';

export interface IntervalSeriesCardProps {
  view: IntervalSeriesView;
  /** Rang de la série dans la session, depuis 0. */
  index: number;
  curves: SeriesCurves;
  /** Demi-échelle des barres, commune à toutes les séries. */
  spread: number;
  /** Pas du profil de vitesse, en secondes. */
  stepS: number;
  units: IntervalUnits;
  /** Écart du début à la fin sous lequel la série est régulière, en part. */
  trendTolerance: number;
  /** Part de la visée admise en dessous d'elle. */
  targetTolerance: number;
  /** Vitesses qu'une saisie de visée peut vouloir dire, en m/s. */
  targetRangeMs: { min: number; max: number };
  open: boolean;
  onToggle: () => void;
  /** Répétition de cette série montrée sur la carte. */
  shownRep: number | null;
  /** Montre une répétition sur la carte (`null` : l'efface) ; `reveal` : ramène aussi la carte à l'écran. */
  onShowRep: (rep: number | null, reveal: boolean) => void;
  /** Vitesse visée de la série, en m/s, ou `null` pour la retirer ; en brouillon jusqu'à « Enregistrer la session ». */
  onTarget: (speedMs: number | null) => void;
  /** Change avec la série : le zoom des courbes revient à tout voir. */
  resetKey: string;
}

/**
 * Vitesse visée d'une série, saisie dans l'unité de l'activité (km/h, ou
 * allure en « 4:30 »). Texte local : une frappe intermédiaire ne doit pas être
 * réécrite par le rendu suivant, et le champ vidé pour retaper reste là tant
 * qu'on ne l'a pas quitté. Rien de visé, un lien seul.
 */
function TargetField({ targetMs, meanMs, units, rangeMs, onTarget }: {
  targetMs: number | null;
  meanMs: number | null;
  units: IntervalUnits;
  /** Vitesses qu'une saisie peut vouloir dire, en m/s. */
  rangeMs: { min: number; max: number };
  onTarget: (speedMs: number | null) => void;
}) {
  const textOf = (ms: number | null): string => (ms === null ? '' : speedValue(ms, units));
  const read = (value: string) => targetFromText(value, units.speed, units.distance, rangeMs);
  const [editing, setEditing] = useState(false);
  /** Visée d'avant la frappe : un texte illisible la rend, plutôt que d'en laisser le début (« 43 » de « 430 »). */
  const [before, setBefore] = useState(targetMs);
  const [text, setText] = useState(() => textOf(targetMs));
  const key = `${targetMs}|${units.speed}|${units.distance}`;
  const [prevKey, setPrevKey] = useState(key);
  if (key !== prevKey) {
    setPrevKey(key);
    if (!editing && read(text) !== targetMs) setText(textOf(targetMs));
  }
  if (targetMs === null && !editing) {
    return <button type="button" className="an-ivl-link" onClick={() => { setEditing(true); setBefore(null); setText(''); }}>Indiquer une vitesse visée</button>;
  }
  return (
    <div className="an-ivl-target">
      <label className="ui-row-6 ui-center">
        {isInverseUnit(units.speed) ? 'Allure visée' : 'Vitesse visée'}
        {/* Le champ paraît sous le doigt qui vient de le demander : il prend la frappe tout de suite. */}
        <input type="text" inputMode={isInverseUnit(units.speed) ? 'text' : 'decimal'} autoFocus={editing} value={text} placeholder={textOf(meanMs)}
          className="ui-field num an-ivl-target__field" aria-invalid={text.trim() !== '' && read(text) === null}
          onFocus={() => { setEditing(true); setBefore(targetMs); }}
          onChange={(e) => {
            setText(e.target.value);
            onTarget(read(e.target.value) ?? (e.target.value.trim() === '' ? null : before));
          }}
          onBlur={() => {
            setEditing(false);
            if (read(text) === null) setText(textOf(targetMs));
          }} />
        {speedUnitLabel(units.speed, units.distance)}
      </label>
      <button type="button" className="an-ivl-link" onClick={() => { setEditing(false); setText(''); onTarget(null); }}>Retirer</button>
    </div>
  );
}

/**
 * Carte d'une série de l'onglet « fractionné » (lot 330). Fermée : la moyenne
 * (ou la visée tenue), l'écart du début à la fin, la baisse du cœur au repos,
 * et les barres d'écart. Ouverte : une vue à la fois (vitesse, cœur, courbes,
 * tableau), la répétition choisie, qui se compare et se montre sur la carte,
 * puis les autres chiffres de la série et sa vitesse visée.
 */
export default function IntervalSeriesCard({
  view, index, curves, spread, stepS, units, trendTolerance, targetTolerance, targetRangeMs, open, onToggle, shownRep, onShowRep, onTarget, resetKey,
}: IntervalSeriesCardProps) {
  const [mode, setMode] = useState<SeriesMode>('vitesse');
  const [picked, setPicked] = useState<number | null>(null);
  const [comparing, setComparing] = useState(false);
  const [other, setOther] = useState<number | null>(null);
  const [more, setMore] = useState(false);

  const { reps, summary, workout, targetMs } = view;
  const speed = (ms: number | null) => formatLandSpeed(ms, units.speed, units.distance);
  const withHr = hasHeartRates(view);
  const shownMode: SeriesMode = mode === 'coeur' && !withHr ? 'vitesse' : mode;
  // Un recalcul (seuil d'effort) peut faire disparaître une répétition choisie : elle ne l'est plus, tout simplement.
  const at = reps.findIndex((r) => r.rep === picked);
  const selected = at < 0 ? null : reps[at].rep;
  const compared = comparing && selected !== null && other !== selected && reps.some((r) => r.rep === other) ? other : null;
  const refMs = seriesReference(view);
  const refName = targetMs === null ? 'moyenne' : 'visée';

  /** Choisit une répétition ; celle montrée sur la carte la suit, sans y ramener la page. */
  const choose = (rep: number | null) => {
    setPicked(rep);
    if (shownRep !== null) onShowRep(rep, false);
  };
  const pick = (rep: number) => choose(rep === selected ? null : rep);

  const change = trendVerdict(summary.trend, trendTolerance);
  const drop = withHr ? meanRestDrop(view.rests ?? [], reps) : null;
  const tally = targetMs === null ? null : targetTally(keptReps(reps).map((r) => r.work.speedMs), targetMs, targetTolerance);
  const name = `Série ${index + 1} · ${view.detected ? '≈ ' : ''}${workoutLabel(workout)}`;

  const legend = () => {
    if (shownMode === 'vitesse') {
      return refMs !== null && <span>Écart à la {refName} ({speed(refMs)}).{summary.trend && ' Pointillé : la tendance.'}</span>;
    }
    if (shownMode === 'coeur') {
      return (
        <>
          <span><svg width={11} height={11} aria-hidden="true"><circle cx={5.5} cy={5.5} r={5} fill="var(--ink)" /></svg>fin de l'effort</span>
          <span><svg width={11} height={11} aria-hidden="true"><circle cx={5.5} cy={5.5} r={4} fill="none" stroke="var(--ink)" strokeWidth={2} /></svg>fin du repos</span>
        </>
      );
    }
    const stroke = (color: string) => <svg width={16} height={3} aria-hidden="true"><rect width={16} height={3} rx={1.5} fill={color} /></svg>;
    return (
      <>
        {selected !== null && <span>{stroke(SHOWN_CURVE_COLOR)}rép. {selected}</span>}
        <span>{stroke(BASE_CURVE_COLOR)}{compared === null ? 'moyenne' : `rép. ${compared}`}</span>
        {reps.length > 1 && <span className="ui-muted">{selected === null ? 'chaque répétition' : 'les autres'} en fin, de la première (verte) à la dernière (rouge)</span>}
      </>
    );
  };

  const graph = () => {
    switch (shownMode) {
      case 'vitesse':
        return <SpeedBars view={view} spread={spread} units={units} selected={selected} onPick={pick} />;
      case 'coeur':
        return <HeartRateSteps view={view} selected={selected} onPick={pick} />;
      case 'courbes':
        return curves.rows.length > 1
          ? <RepCurves view={view} curves={curves} stepS={stepS} units={units} selected={selected} compared={compared} resetKey={resetKey} />
          : <div className="ui-muted">Répétitions trop courtes pour une courbe.</div>;
      case 'tableau':
        return <IntervalRepsTable view={view} units={units} selected={selected} onPick={pick} />;
    }
  };

  /** Écart à la référence, en mots : « 0,7 sous la moyenne », « 0:05 plus lent que la visée » en allure. */
  const gapText = (speedMs: number | null): string | undefined => {
    const gap = speedGap(speedMs, refMs, units.speed, units.distance);
    if (!gap) return undefined;
    if (gap.sense === 0) return `égale à la ${refName}`;
    if (isInverseUnit(units.speed)) return `${gap.text} plus ${gap.sense > 0 ? 'vite' : 'lent'} que la ${refName}`;
    return `${gap.text} ${gap.sense > 0 ? 'au-dessus de' : 'sous'} la ${refName}`;
  };

  const chosenRep = () => {
    if (selected === null) {
      return <p className="ui-muted">Touchez une répétition pour la détailler, la comparer ou la voir sur la carte.</p>;
    }
    const { work, rest, launchS, holdRatio } = reps[at];
    const hr = view.heartRates?.[at] ?? null;
    const heart = view.rests?.[at] ?? null;
    const cadence = view.cadences?.[at] ?? null;
    const shown = shownRep === selected;
    const restClock = rest === null ? undefined : formatIntervalClock(Math.round(rest.durationS));
    return (
      <>
        <div className="an-ivl-rep">
          <button type="button" className="an-ivl-round" disabled={at === 0} aria-label="Répétition précédente" onClick={() => choose(reps[at - 1].rep)}><IconBack size={18} /></button>
          <strong aria-live="polite"><RepDot index={at} count={reps.length} />Rép. {selected} sur {reps.length}</strong>
          <button type="button" className="an-ivl-round" disabled={at === reps.length - 1} aria-label="Répétition suivante" onClick={() => choose(reps[at + 1].rep)}><IconChevronRight size={18} /></button>
        </div>
        <div className="an-ivl-figs">
          <StatTile label={isInverseUnit(units.speed) ? 'Allure' : 'Vitesse'} value={speed(work.speedMs)} detail={gapText(work.speedMs)} />
          {withHr && <StatTile label="Cœur" value={hr ? `${hr.avgBpm} bpm` : '—'} detail={hr ? `max ${hr.maxBpm}` : undefined} />}
          {withHr && heart?.dropBpm != null
            ? <StatTile label="Repos ensuite" value={heartDropText(heart.dropBpm)} detail={`en ${formatIntervalClock(Math.round(heart.restS))}`} />
            : <StatTile label="Repos ensuite" value={restClock ?? '—'} detail={rest === null ? (at === reps.length - 1 ? 'dernière' : undefined) : rest.distanceM === null ? undefined : formatShortDistance(rest.distanceM, units.distance)} />}
          {launchS !== null && <StatTile label="Mise en vitesse" value={`${formatDecimal(launchS, 1)} s`} />}
          {holdRatio !== null && <StatTile label="Fin de l'effort" value={signedPercent(holdRatio - 1, { decimals: 0 })} detail="sur son début" />}
          {work.distanceM !== null && <StatTile label="Distance" value={formatShortDistance(work.distanceM, units.distance)} />}
          {showsDurations(view) && <StatTile label="Durée" value={formatIntervalClock(Math.round(work.durationS))} />}
          {cadence && <StatTile label="Cadence" value={Math.round(cadence.spm)} detail="pas par min" />}
          {cadence?.stepLengthM != null && <StatTile label="Pas" value={`${formatDecimal(cadence.stepLengthM, 2)} m`} />}
        </div>
        <div className="an-ivl-actions">
          <Button className={shown ? 'an-ivl-action is-shown' : 'an-ivl-action'} aria-pressed={shown} disabled={work.path.length < 2} onClick={() => onShowRep(shown ? null : selected, true)}>
            <IconMap size={16} />{shown ? 'Masquer sur la carte' : 'Voir sur la carte'}
          </Button>
          {reps.length > 1 && (
            <Button className="an-ivl-action" aria-expanded={comparing} onClick={() => {
              setComparing(!comparing);
              // Comparer se lit sur les courbes ; refermer rend la moyenne pour référence.
              if (comparing) setOther(null);
              else setMode('courbes');
            }}>
              <IconChart size={16} />Comparer
            </Button>
          )}
        </div>
        {comparing && comparison(work.speedMs, hr?.avgBpm ?? null)}
      </>
    );
  };

  const comparison = (speedMs: number | null, avgBpm: number | null) => {
    const against = reps.findIndex((r) => r.rep === compared);
    const otherMs = against < 0 ? summary.meanSpeedMs : reps[against].work.speedMs;
    const heartRates = view.heartRates ?? [];
    const otherBpm = against < 0
      // La moyenne du cœur se fait sur les mêmes répétitions que celle de la vitesse.
      ? meanOf(heartRates.flatMap((h, i) => (h && !reps[i].cutShort ? [h.avgBpm] : [])))
      : heartRates[against]?.avgBpm ?? null;
    const gap = speedGap(speedMs, otherMs, units.speed, units.distance);
    // En allure, plus vite se lit en moins de minutes : le mot le dit, plutôt qu'un signe à retourner.
    const gapWords = gap && (gap.sense === 0 ? 'même vitesse'
      : isInverseUnit(units.speed) ? `${gap.text} ${speedUnitSymbol(units.speed, units.distance)} plus ${gap.sense > 0 ? 'vite' : 'lent'}`
        : `${gap.sense > 0 ? '+' : '−'}${gap.text} ${speedUnitSymbol(units.speed, units.distance)}`);
    const compare = (rep: number | null) => {
      setOther(rep);
      setMode('courbes');
    };
    return (
      <>
        <div className="an-ivl-chips" role="group" aria-label="Comparer à">
          <span className="ui-muted">à</span>
          <button type="button" aria-pressed={compared === null} onClick={() => compare(null)}>la moyenne</button>
          {reps.filter((r) => r.rep !== selected).map(({ rep }) => (
            <button key={rep} type="button" aria-pressed={compared === rep} aria-label={`Répétition ${rep}`} onClick={() => compare(rep)}>{rep}</button>
          ))}
        </div>
        <p className="an-ivl-versus" aria-live="polite">
          Rép. {selected} contre {compared === null ? 'la moyenne' : `rép. ${compared}`} : <strong>{gapWords ?? '—'}</strong>
          {avgBpm !== null && otherBpm !== null && <>, cœur <strong>{signedBpm(shownGap(avgBpm, otherBpm, 0))}</strong></>}.
        </p>
      </>
    );
  };

  /** Accélération : en km/h par seconde pour une allure, comme les tops. */
  const rateUnit = editSpeedUnit(units.speed);
  const rate = (ms2: number): string =>
    rateUnit === 'ms' ? `${formatDecimal(ms2, 2)} m/s²` : `${formatDecimal(toDisplaySpeed(ms2, rateUnit), 1)} ${SPEED_UNIT_LABEL[rateUnit]} par s`;

  return (
    <section className={open ? 'an-ivl-card is-open' : 'an-ivl-card'} aria-label={name}>
      <div className="an-ivl-card__head">
        <button type="button" className="an-ivl-card__toggle" aria-expanded={open} title={open ? 'Replier cette série' : 'Déplier cette série'} onClick={onToggle}>
          <IconChevronRight size={16} />{name}
        </button>
        <div className={withHr ? 'an-ivl-three' : 'an-ivl-three an-ivl-three--two'}>
          {tally && targetMs !== null
            ? <StatTile label={`Visée ${speedValue(targetMs, units)} tenue`} value={`${tally.held} sur ${tally.of}`} detail={`moy. ${speed(summary.meanSpeedMs)}`} />
            : <StatTile label="Moyenne" value={speed(summary.meanSpeedMs)} detail={summary.regularity !== null ? `± ${formatDecimal(summary.regularity * 100, 1)} %` : undefined} />}
          <StatTile label="Début → fin" value={change ? signedPercent(change.change) : '—'} detail={change?.verdict} />
          {withHr && <StatTile label="Cœur au repos" value={drop ? heartDropText(drop.dropBpm) : '—'} detail={drop ? `en ${formatIntervalClock(Math.round(drop.restS))}` : undefined} />}
        </div>
        {!open && <MiniBars view={view} spread={spread} />}
      </div>
      {open && (
        <div className="an-ivl-card__body">
          <SegmentedControl<SeriesMode> label={`Vue de la série ${index + 1}`} className="an-ivl-modes" fit accent="var(--fractionne-ink)" value={shownMode} onChange={setMode}
            items={[
              { key: 'vitesse', label: isInverseUnit(units.speed) ? 'Allure' : 'Vitesse' },
              ...(withHr ? [{ key: 'coeur' as const, label: 'Cœur' }] : []),
              { key: 'courbes', label: 'Courbes' },
              { key: 'tableau', label: 'Tableau' },
            ]} />
          <div className={shownMode === 'tableau' ? 'an-ivl-split an-ivl-split--wide' : 'an-ivl-split'}>
            <div>
              {shownMode !== 'tableau' && <div className="an-ivl-legend">{legend()}</div>}
              {graph()}
            </div>
            <div className="an-ivl-choice">{chosenRep()}</div>
          </div>
          <div className="an-ivl-more">
            <button type="button" className="an-ivl-link" aria-expanded={more} onClick={() => setMore(!more)}><IconChevronRight size={16} />Plus de chiffres</button>
            {more && (
              <div className="an-ivl-figs">
                <StatTile label="Répétitions" value={view.detected ? summary.count : `${summary.count} / ${workout.reps}`} detail={view.detected ? 'détectées' : undefined} />
                <StatTile label={isInverseUnit(units.speed) ? 'Allure moyenne' : 'Vitesse moyenne'} value={speed(summary.meanSpeedMs)} />
                {summary.best && <StatTile label="La plus rapide" value={speed(summary.best.speedMs)} detail={`rép. ${summary.best.rep}`} />}
                {summary.worst && <StatTile label="La plus lente" value={speed(summary.worst.speedMs)} detail={`rép. ${summary.worst.rep}`} />}
                {summary.trend && (
                  <StatTile label="Tendance" value={signedPercent(summary.trend.perRep)} detail={`par répétition, de ${speedValue(summary.trend.firstMs, units)} à ${speed(summary.trend.lastMs)}`} />
                )}
                {summary.regularity !== null && <StatTile label="Régularité" value={`± ${formatDecimal(summary.regularity * 100, 1)} %`} />}
                {summary.launchS !== null && (
                  <StatTile label="Mise en vitesse" value={`${formatDecimal(summary.launchS, 1)} s`} detail={summary.accelMs2 !== null ? rate(summary.accelMs2) : undefined} />
                )}
                {summary.holdRatio !== null && <StatTile label="Fin de l'effort" value={signedPercent(summary.holdRatio - 1)} detail="par rapport à son début" />}
              </div>
            )}
          </div>
          <TargetField targetMs={targetMs} meanMs={summary.meanSpeedMs} units={units} rangeMs={targetRangeMs} onTarget={onTarget} />
        </div>
      )}
    </section>
  );
}
