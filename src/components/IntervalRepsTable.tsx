import { formatDecimal, formatLandSpeed, formatShortDistance, isInverseUnit, MISSING, orDash, signedPercent, speedUnitLabel } from '../core/units';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import { formatIntervalClock } from '../recording/intervalTimer';
import { heartDropText } from '../running/intervalSeries';
import { hasCadences, hasHeartRates, repColor, showsDurations, speedValue, type IntervalSeriesView, type IntervalUnits } from './intervalSeriesView';

/** Pastille de couleur d'une répétition. */
export function RepDot({ index, count }: { index: number; count: number }) {
  return (
    <svg className="an-ivl-dot" width={10} height={10} aria-hidden="true">
      <circle cx={5} cy={5} r={5} fill={repColor(index, count)} />
    </svg>
  );
}

/**
 * Vue « Tableau » d'une série : tous les chiffres de chaque répétition et du
 * repos qui la suit. Un vrai tableau sur ordinateur ; au téléphone, deux ou
 * trois lignes par répétition. Toucher une répétition la choisit. Sans FC ni
 * cadence dans la session, leurs chiffres disparaissent.
 */
export default function IntervalRepsTable({ view, units, selected, onPick }: {
  view: IntervalSeriesView;
  units: IntervalUnits;
  selected: number | null;
  onPick: (rep: number) => void;
}) {
  const narrow = useNarrowScreen();
  const withHr = hasHeartRates(view);
  const withCadence = hasCadences(view);
  const withDuration = showsDurations(view);
  const count = view.reps.length;
  const rows = view.reps.map(({ rep, work, rest, launchS, holdRatio }, i) => {
    const hr = view.heartRates?.[i] ?? null;
    const cadence = view.cadences?.[i] ?? null;
    const stepM = cadence?.stepLengthM ?? null;
    const drop = view.rests?.[i]?.dropBpm ?? null;
    return {
      rep, i, speedMs: work.speedMs, reached: work.path.length > 1,
      duration: formatIntervalClock(Math.round(work.durationS)),
      distance: orDash(work.distanceM, (m) => formatShortDistance(m, units.distance)),
      launch: orDash(launchS, (s) => `${Math.round(s)}`),
      hold: orDash(holdRatio, (r) => signedPercent(r - 1, { decimals: 0 })),
      hr: hr ? `${hr.avgBpm} / ${hr.maxBpm}` : null,
      drop: drop === null ? null : heartDropText(drop),
      spm: cadence ? `${Math.round(cadence.spm)}` : null,
      step: stepM === null ? null : `${formatDecimal(stepM, 2)} m`,
      restClock: rest ? formatIntervalClock(Math.round(rest.durationS)) : null,
      restDistance: rest && rest.distanceM !== null ? formatShortDistance(rest.distanceM, units.distance) : null,
    };
  });

  if (narrow) {
    return (
      <div className="an-ivl-rows num">
        {rows.map((r) => (
          <button key={r.rep} type="button" className={r.reached ? 'an-ivl-row' : 'an-ivl-row is-empty'} aria-pressed={selected === r.rep} onClick={() => onPick(r.rep)}>
            <span className="an-ivl-row__rep"><RepDot index={r.i} count={count} />{r.rep}</span>
            <span>
              <strong>{formatLandSpeed(r.speedMs, units.speed, units.distance)}</strong> · {r.distance}{withDuration && ` · ${r.duration}`}
            </span>
            <span className="an-ivl-hr">{withHr && (r.hr === null ? MISSING : `${r.hr} bpm`)}</span>
            <span className="an-ivl-row__more">
              {[
                r.launch !== MISSING && `lancée en ${r.launch} s`, r.hold !== MISSING && `fin ${r.hold}`,
                r.spm !== null && `${r.spm} pas/min`, r.step !== null && `pas ${r.step}`,
              ].filter(Boolean).join(' · ')}
              {r.restClock !== null && (
                <span className="an-ivl-row__rest">{['repos ' + r.restClock, r.restDistance, r.drop !== null && `cœur ${r.drop}`].filter(Boolean).join(', ')}</span>
              )}
            </span>
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="ui-scroll-x">
      <table className="an-ivl-table num">
        <thead>
          <tr>
            <th>Rép.</th>
            <th>{isInverseUnit(units.speed) ? 'Allure' : 'Vitesse'}<br />{speedUnitLabel(units.speed, units.distance)}</th>
            <th>Distance</th>
            {withDuration && <th>Durée</th>}
            <th title="Temps pour se mettre en vitesse">Lancée<br />en s</th>
            <th title="Seconde moitié rapportée à la première, une fois lancée">Fin /<br />début</th>
            {withHr && <th title="Cœur moyen et maximal de l'effort">Cœur moy.<br />/ max</th>}
            {withHr && <th title="Baisse du cœur de la fin de l'effort à la fin du repos">Cœur à la<br />fin du repos</th>}
            {withCadence && <th>Pas<br />par min</th>}
            {withCadence && <th>Longueur<br />du pas</th>}
            <th>Repos</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.rep} className={[selected === r.rep && 'is-on', !r.reached && 'is-empty'].filter(Boolean).join(' ')} onClick={() => onPick(r.rep)}>
              {/* Le bouton n'a pas de geste à lui : son clic, clavier compris, remonte à la ligne, qui se touche en entier. */}
              <td>
                <button type="button" aria-pressed={selected === r.rep} aria-label={`Répétition ${r.rep}`}><RepDot index={r.i} count={count} />{r.rep}</button>
              </td>
              <td><strong>{orDash(r.speedMs, (v) => speedValue(v, units))}</strong></td>
              <td>{r.distance}</td>
              {withDuration && <td>{r.duration}</td>}
              <td>{r.launch}</td>
              <td>{r.hold}</td>
              {withHr && <td className="an-ivl-hr">{r.hr ?? MISSING}</td>}
              {withHr && <td className="an-ivl-rec">{r.drop ?? MISSING}</td>}
              {withCadence && <td className="an-ivl-cad">{r.spm ?? MISSING}</td>}
              {withCadence && <td className="an-ivl-step">{r.step ?? MISSING}</td>}
              <td className="ui-muted">{[r.restClock ?? MISSING, r.restDistance].filter(Boolean).join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
