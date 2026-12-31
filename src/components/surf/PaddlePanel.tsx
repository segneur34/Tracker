/**
 * Onglet « rame » du surf : vitesse de rame, retours au pic et attente, puis le tableau des remontées, chacune montrable
 * sur la carte.
 */
import { tabAnchorId } from '../../core/analysisTabs';
import { SPEED_UNIT_LABEL, formatShortDuration, formatSpeed, orDash, type SpeedUnit } from '../../core/units';
import type { SurfReturn, SurfSummary } from '../../surfing/surfAnalysis';
import { HelpText } from '../Help';
import { PanelHeading } from '../PanelTitle';
import ResizablePanel from '../ResizablePanel';
import { ANALYSIS_PANEL_STYLE } from '../styles';
import MapToggle from '../ui/MapToggle';
import StatTile from '../ui/StatTile';
import { ACCENT, panelId, rideText, tdStyle, thStyle, type SurfSportProfile } from './surfPanelParts';

interface PaddlePanelProps {
  open: boolean;
  onToggle: () => void;
  summary: SurfSummary;
  /** Remontées de la session, première sortie comprise (`after` à 0). */
  returns: SurfReturn[];
  foil: boolean;
  surfProfile: SurfSportProfile;
  speedUnit: SpeedUnit;
  /** Vitesse dans l'unité de l'activité, sans le symbole, « — » sans valeur. */
  speedCell: (ms: number | null) => string;
  /** Remontée montrée sur la carte (`after` en chaîne), sinon `null`. */
  shown: string | null;
  onShow: (key: string | null) => void;
}

export default function PaddlePanel({
  open, onToggle, summary, returns, foil, surfProfile, speedUnit, speedCell, shown: returnShown, onShow,
}: PaddlePanelProps) {
  const unitLabel = SPEED_UNIT_LABEL[speedUnit];
  const measuredReturns = returns.filter((r) => r.after > 0);
  const firstOut = returns.find((r) => r.after === 0) ?? null;

  return (
    <ResizablePanel id={panelId('rame')} anchorId={tabAnchorId('rame')} style={ANALYSIS_PANEL_STYLE}>
      <PanelHeading label="Rame et retour au pic" open={open} onToggle={onToggle} helpKey="surf:rame" />
      <HelpText helpKey="surf:rame" note>
        {foil
          ? "Retour au pic : de la fin d'un vol, ou d'une vague prise sans décoller, à l'entrée dans la zone du pic, l'endroit d'où ils partent, allongé en travers des vagues. Une glisse prise sans être revenu dans cette zone est enchaînée."
          : "Retour au pic : de la fin d'une vague à l'entrée dans la zone du pic, l'endroit d'où partent les vagues, allongé en travers des vagues. Une vague prise sans être revenu dans cette zone (une vague de l'intérieur) est enchaînée."}
        {' '}Attente : immobile au moins {surfProfile.surf.minWaitS} s ; un arrêt plus court (canard, série) compte dans la rame.
        {' '}Remontée : distance à vol d'oiseau jusqu'à l'entrée dans la zone, divisée par ce temps. Rame : vitesse en mouvement.
      </HelpText>
      <div className="an-sheet__stats an-sheet__stats--always">
        <StatTile label="Vitesse de rame" value={orDash(summary.paddleSpeedMs, (v) => formatSpeed(v, speedUnit))} title="Moyenne en mouvement, arrêts courts exclus" />
        <StatTile label="Vitesse de remontée" value={orDash(summary.avgReturnSpeedMs, (v) => formatSpeed(v, speedUnit))} title="Distance à vol d'oiseau de la fin de la vague à l'entrée dans la zone du pic, divisée par le temps du retour" />
        <StatTile label="Retour au pic (moyen)" value={orDash(summary.avgReturnS, formatShortDuration)} />
        <StatTile label="Meilleur retour" value={orDash(summary.bestReturnS, formatShortDuration)} />
        <StatTile label="Première sortie" value={orDash(summary.firstOutS, formatShortDuration)} title="Du premier mouvement à l'entrée dans la zone du pic, marche sur la plage comprise" />
        <StatTile label={`${foil ? 'Glisses' : 'Vagues'} enchaînées`} value={summary.chainedCount} title="Prise sans être revenu dans la zone du pic depuis la précédente : pas de retour mesuré" />
        <StatTile label="Temps de rame" value={formatShortDuration(summary.rameS)} />
        <StatTile label="Temps d'attente" value={formatShortDuration(summary.attenteS)} />
      </div>
      {(measuredReturns.length > 0 || firstOut) && (
        <>
        <div className="an-cadre-unite ui-mt-10">Remontée et rame en {unitLabel}</div>
        <div className="ui-overflow-x ui-mt-10">
          <table className="ui-table an-cadres an-cadres--rame">
            <thead>
              <tr className="ui-sunken">
                <th style={thStyle}>Après</th>
                <th style={thStyle}>Retour</th>
                <th style={thStyle}>Distance</th>
                <th style={thStyle}>Remontée</th>
                <th style={thStyle}>Rame</th>
                <th style={thStyle}>Attente</th>
                <th style={thStyle}>Carte</th>
              </tr>
            </thead>
            <tbody>
              {[...(firstOut ? [firstOut] : []), ...measuredReturns].map((r) => {
                const shown = returnShown === String(r.after);
                return (
                  <tr key={r.after} className="ui-table__row">
                    <td className="ui-cell-tight ui-cell--bold an-cadre__titre">
                      <span className="an-cadre-long">{r.afterRide === null ? 'départ' : `${r.afterRide.kind} ${r.afterRide.n}`}</span>
                      <span className="an-cadre-court">{r.afterRide === null ? 'Départ' : `Après ${rideText(r.afterRide)}`}</span>
                    </td>
                    <td style={tdStyle} data-label="Retour">{r.returnS === null ? 'enchaîné' : formatShortDuration(r.returnS)}</td>
                    <td style={tdStyle} data-label="Dist.">{r.straightM === null ? '—' : `${Math.round(r.straightM)} m`}</td>
                    <td style={tdStyle} data-label="Rem.">
                      <span className="an-cadre-long">{orDash(r.returnSpeedMs, (v) => formatSpeed(v, speedUnit))}</span>
                      <span className="an-cadre-court">{speedCell(r.returnSpeedMs)}</span>
                    </td>
                    <td style={tdStyle} data-label="Rame">
                      <span className="an-cadre-long">{orDash(r.paddleSpeedMs, (v) => formatSpeed(v, speedUnit))}</span>
                      <span className="an-cadre-court">{speedCell(r.paddleSpeedMs)}</span>
                    </td>
                    <td style={tdStyle} data-label="Att.">{formatShortDuration(r.waitS)}</td>
                    <td style={tdStyle} className="an-cadre__voir">
                      <MapToggle shown={shown} color={ACCENT} onClick={() => onShow(shown ? null : String(r.after))} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
    </ResizablePanel>
  );
}
