/**
 * Onglet « vagues » du surf : tableau des vagues, trié au choix, et les 3 plus longues, montrables sur la carte. Le tri
 * est tenu par la page, qui le garde quand l'onglet se ferme.
 */
import { useMemo } from 'react';
import { tabAnchorId } from '../../core/analysisTabs';
import {
  SPEED_UNIT_LABEL, formatShortDuration, formatSpeed, formatSpeedValue, formatTimeOfDay, fromDisplaySpeed, toDisplaySpeed, type SpeedUnit,
} from '../../core/units';
import type { SurfWave } from '../../surfing/surfAnalysis';
import { HelpText } from '../Help';
import PanelTitle from '../PanelTitle';
import ResizablePanel from '../ResizablePanel';
import { ANALYSIS_PANEL_STYLE } from '../styles';
import Button from '../ui/Button';
import MapToggle from '../ui/MapToggle';
import SegmentedControl from '../ui/SegmentedControl';
import { ACCENT, panelId, tdStyle, thStyle, type SurfSportProfile, type WaveSort } from './surfPanelParts';

const WAVE_SORT_LABEL: Record<WaveSort, string> = { ordre: 'Ordre', distance: 'Distance', vitesse: 'Vitesse', duree: 'Durée' };

interface WavesPanelProps {
  open: boolean;
  onToggle: () => void;
  /** Vagues de la session, dans l'ordre. */
  waves: SurfWave[];
  sort: WaveSort;
  onSort: (next: WaveSort) => void;
  /** Virages du gyroscope de chaque vague ; absente : vague sans capture, qui garde ceux du GPS. */
  gyroTurns: ReadonlyMap<SurfWave, number>;
  foil: boolean;
  /** Seuils effectifs, dans l'unité du profil : de la glisse, et de vague sur foil. */
  threshold: number;
  waveThreshold: number;
  surfProfile: SurfSportProfile;
  speedUnit: SpeedUnit;
  /** Vague montrée sur la carte (son numéro) ou `podium`, sinon `null`. */
  shown: string | null;
  onShow: (key: string | null) => void;
}

export default function WavesPanel({
  open, onToggle, waves, sort: waveSort, onSort, gyroTurns, foil, threshold, waveThreshold, surfProfile, speedUnit, shown: waveShown, onShow,
}: WavesPanelProps) {
  const unitLabel = SPEED_UNIT_LABEL[speedUnit];
  const sortedWaves = useMemo(() => {
    const list = [...waves];
    if (waveSort === 'distance') list.sort((a, b) => b.distanceM - a.distanceM);
    if (waveSort === 'vitesse') list.sort((a, b) => b.maxSpeedMs - a.maxSpeedMs);
    if (waveSort === 'duree') list.sort((a, b) => b.durationS - a.durationS);
    return list;
  }, [waves, waveSort]);

  return (
    <ResizablePanel id={panelId('vagues')} anchorId={tabAnchorId('vagues')} style={ANALYSIS_PANEL_STYLE}>
      <div className="ui-row-10 ui-center ui-wrap ui-mb-10">
        <PanelTitle label={`Vagues (${waves.length})`} open={open} onToggle={onToggle} helpKey="surf:vagues" />
        <span className="ui-grow" />
        {waves.length > 1 && (
          <>
            <label className="ui-text-xs ui-row-4 ui-center">
              Tri
              <SegmentedControl<WaveSort> label="Tri des vagues" accent={ACCENT} value={waveSort} onChange={onSort}
                items={(Object.keys(WAVE_SORT_LABEL) as WaveSort[]).map((k) => ({ key: k, label: WAVE_SORT_LABEL[k] }))} />
            </label>
            <Button size="s" aria-pressed={waveShown === 'podium'} onClick={() => onShow(waveShown === 'podium' ? null : 'podium')}>
              {waveShown === 'podium' ? 'Masquer les 3 plus longues' : 'Les 3 plus longues'}
            </Button>
          </>
        )}
      </div>
      <HelpText helpKey="surf:vagues" note>
        {foil
          ? `Vague : au moins ${surfProfile.surf.minWaveS} s et ${surfProfile.surf.minWaveM} m au-dessus du seuil de vague en foil, que la planche décolle ou non ; la vitesse doit avoir été mesurée par le GPS lui-même.`
          : `Vague : au moins ${surfProfile.surf.minWaveS} s et ${surfProfile.surf.minWaveM} m au-dessus du seuil de vague.`}
        {!foil && <>{' '}Départ : la mise en vitesse qui précède la vague, depuis presque l'arrêt, en orange sur la carte (vague montrée seule) et sur la courbe de vitesse. Il compte dans la durée, la distance et la moyenne de la vague, pas dans sa vitesse max.</>}
        {gyroTurns.size > 0
          ? <>{' '}Virages : comptés par le gyroscope du téléphone, chaque rotation du buste d'au moins {surfProfile.surf.gyroTurns.minDeg}°. * Vague sans capture : seuls les grands changements de direction (au moins {surfProfile.surf.turnMinDeg}°) vus par le GPS, valeur expérimentale.</>
          : <>{' '}* Virages : seuls les grands changements de direction (au moins {surfProfile.surf.turnMinDeg}°) se voient à une position par seconde ; un bottom turn ou un top turn bref peut échapper au GPS. Valeur expérimentale.</>}
      </HelpText>
      {waves.length === 0 ? (
        <div className="ui-muted">
          Aucune vague : rien n'a dépassé le seuil {foil ? 'de vague en foil' : 'de vague'} ({formatSpeed(fromDisplaySpeed(foil ? waveThreshold : threshold, surfProfile.thresholdUnit), speedUnit)}) pendant {surfProfile.surf.minWaveS} s. Il se règle dans l'onglet réglages.
        </div>
      ) : (
        <>
        <div className="an-cadre-unite">Max et moy. en {unitLabel}</div>
        <div className="ui-overflow-x">
          <table className={`ui-table an-cadres${foil ? ' an-cadres--vol' : ''}`}>
            <thead>
              <tr className="ui-sunken">
                <th style={thStyle}>N°</th>
                <th style={thStyle}>Heure</th>
                <th style={thStyle}>Durée</th>
                <th style={thStyle}>Distance</th>
                <th style={thStyle}>Max ({unitLabel})</th>
                <th style={thStyle}>Moy.</th>
                {gyroTurns.size > 0
                  ? <th style={thStyle} title="Virages comptés par le gyroscope ; * : vague sans capture, grands changements de direction vus par le GPS">Virages</th>
                  : <th style={thStyle} title="Grands changements de direction vus par le GPS">Virages*</th>}
                {foil && <th style={thStyle}>Vol</th>}
                <th style={thStyle}>Carte</th>
              </tr>
            </thead>
            <tbody>
              {sortedWaves.map((w) => {
                const shown = waveShown === String(w.n);
                return (
                  <tr key={w.n} className="ui-table__row">
                    <td className="ui-cell-tight ui-cell--bold an-cadre__titre">
                      <span className="an-cadre-long">{w.n}</span>
                      <span className="an-cadre-court">Vague {w.n} · {formatTimeOfDay(w.startMs).slice(0, 5)}</span>
                    </td>
                    <td style={tdStyle} className="an-cadre__cache">{formatTimeOfDay(w.startMs).slice(0, 5)}</td>
                    <td style={tdStyle} data-label="Durée">{formatShortDuration(w.durationS)}</td>
                    <td className="ui-cell-tight ui-cell--bold" data-label="Dist.">{Math.round(w.distanceM)} m</td>
                    <td style={tdStyle} data-label="Max">{formatSpeedValue(toDisplaySpeed(w.maxSpeedMs, speedUnit), speedUnit)}</td>
                    <td style={tdStyle} data-label="Moy.">{formatSpeedValue(toDisplaySpeed(w.avgSpeedMs, speedUnit), speedUnit)}</td>
                    <td style={tdStyle} data-label={gyroTurns.size > 0 ? 'Vir.' : 'Vir.*'}>{gyroTurns.get(w) ?? (gyroTurns.size > 0 ? `${w.turns}*` : w.turns)}</td>
                    {foil && <td style={tdStyle} data-label="Vol">{w.flight ?? '—'}</td>}
                    <td style={tdStyle} className="an-cadre__voir">
                      <MapToggle shown={shown} color={ACCENT} onClick={() => onShow(shown ? null : String(w.n))} />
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
