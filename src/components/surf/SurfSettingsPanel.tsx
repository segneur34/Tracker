/**
 * Onglet « réglages » du surf : vitesse et cap lus, activité de la session (d'une famille à l'autre comprise), foil et
 * pumping, seuils, sens des vagues et bornes des couleurs de la trace, tous propres à la session et gardés en brouillon
 * jusqu'à « Enregistrer la session », sauf l'activité qui se change aussitôt.
 */
import type { Activity } from '../../core/activities';
import { tabAnchorId } from '../../core/analysisTabs';
import type { effectiveSpeedRange } from '../../core/trackColor';
import type { TrackPoint } from '../../core/types';
import { SPEED_UNIT_LABEL, formatDecimal, fromDisplaySpeed, speedSourceText, toDisplaySpeed, type SpeedUnit } from '../../core/units';
import type { useAnalysisSession } from '../../hooks/useAnalysisSession';
import type { useSessionDraft } from '../../hooks/useSessionDraft';
import { carriedSettings } from '../../library/record';
import { carriedThresholdNote } from '../../library/summaryOptions';
import { effectiveWaveThreshold } from '../../surfing/surfSession';
import FoilPumpingFields from '../FoilPumpingFields';
import ResizablePanel from '../ResizablePanel';
import SessionActivityField from '../SessionActivityField';
import SessionSettingsHeader from '../SessionSettingsHeader';
import SessionThresholdField from '../SessionThresholdField';
import { SessionColorRangeField } from '../SpeedRangeEditor';
import { ANALYSIS_PANEL_STYLE } from '../styles';
import WaveSenseField from './WaveSenseField';
import { panelId, type SurfSportProfile } from './surfPanelParts';
import type { WaveSenseView } from './waveSenseView';

interface SurfSettingsPanelProps {
  open: boolean;
  onToggle: () => void;
  /** Brouillon de la session : seuils, foil, pumping, sens des vagues et couleurs y restent jusqu'à l'enregistrement. */
  draft: ReturnType<typeof useSessionDraft>;
  /** Fiche de la session, pour le seuil avec lequel elle a été calculée. */
  draftRecord: ReturnType<typeof useAnalysisSession>['record'];
  track: TrackPoint[];
  /** Vitesse donnée par l'appareil, et l'unité où elle a été lue. */
  hasDeviceSpeed: boolean;
  deviceSpeedUnit: SpeedUnit | null | undefined;
  /** Activités proposées, toutes pour une session de la mémoire. */
  activities: Activity[];
  activity: Activity;
  /** Fichier de la session dans la mémoire, `null` hors de la mémoire (activités du surf seules). */
  sessionFile: string | null;
  onChangeActivity: (next: Activity) => void;
  surfProfile: SurfSportProfile;
  /** Foil effectif de la session, et pumping de l'activité et de la session. */
  foil: boolean;
  activityPumping: boolean;
  pumping: boolean;
  /** Seuils de la glisse, dans l'unité du profil : effectif, défaut, et celui réglé sur l'appareil. */
  threshold: number;
  defaultThreshold: number;
  deviceThreshold: number | null;
  /** Seuils de vague sur foil, dans l'unité du profil : effectif, et celui du pré-réglage de l'activité. */
  waveThreshold: number;
  activityWaveThreshold: number | null;
  /** Sens des vagues montré ; `waveFromWatch` : il a été saisi au poignet. */
  waveSense: WaveSenseView;
  waveFromWatch: boolean;
  /** Réglage du sens en cours sur la carte. */
  waveAdjust: boolean;
  onAdjustWave: () => void;
  speedUnit: SpeedUnit;
  colorRange: ReturnType<typeof effectiveSpeedRange>;
}

export default function SurfSettingsPanel({
  open, onToggle, draft, draftRecord, track, hasDeviceSpeed, deviceSpeedUnit, activities, activity, sessionFile, onChangeActivity, surfProfile,
  foil, activityPumping, pumping, threshold, defaultThreshold, deviceThreshold, waveThreshold, activityWaveThreshold, waveSense, waveFromWatch,
  waveAdjust, onAdjustWave, speedUnit, colorRange,
}: SurfSettingsPanelProps) {
  return (
    <ResizablePanel id={panelId('reglages')} anchorId={tabAnchorId('reglages')} style={ANALYSIS_PANEL_STYLE}>
      <SessionSettingsHeader helpKey="surf:reglages" open={open} onToggle={onToggle}>
        Vitesse : {speedSourceText(hasDeviceSpeed, deviceSpeedUnit)}
        {' · '}Cap : {track.some((p) => p.courseDeg !== undefined) ? "fourni par l'appareil" : 'tiré des positions'}.
      </SessionSettingsHeader>
      <div className="ui-row-18 ui-center ui-wrap">
        <SessionActivityField activities={activities} activity={activity} withPositions families={sessionFile ? undefined : ['surf']}
          onChange={onChangeActivity} />
        <FoilPumpingFields
          foilTitle="Surf foil pour cette session, enregistré avec elle. Celui de l'activité se règle dans Réglages."
          foil={foil} foilIsDefault={draft.edits.foil === null} onFoilChange={(next) => draft.update({ foil: next })}
          showPumping={foil} pumping={pumping} pumpingIsDefault={draft.edits.pumping === null}
          onPumpingChange={(next) => draft.update({ pumping: next === activityPumping ? null : next })} />
      </div>
      <div className="ui-stack-10 ui-mt-12">
        <SessionThresholdField
          label={foil ? 'Seuil de vol' : 'Seuil de vague'}
          title={foil
            ? 'Au-dessus, la planche vole. Seuil propre à cette session, enregistré avec elle. Sans lui, elle garde celui avec lequel elle a été calculée ; le changer dans Réglages recalcule les sessions de l\'activité.'
            : 'Au-dessus, la planche est sur la vague. Seuil propre à cette session, enregistré avec elle. Sans lui, elle garde celui avec lequel elle a été calculée ; le changer dans Réglages recalcule les sessions de l\'activité.'}
          value={threshold}
          defaultValue={defaultThreshold}
          isOverridden={draft.edits.activeThreshold !== null}
          note={draftRecord && carriedThresholdNote(carriedSettings(draftRecord).threshold, deviceThreshold, (value) =>
            `${formatDecimal(toDisplaySpeed(fromDisplaySpeed(value, surfProfile.thresholdUnit), speedUnit), 1)} ${SPEED_UNIT_LABEL[speedUnit]}`)}
          unit={speedUnit}
          thresholdUnit={surfProfile.thresholdUnit}
          onChange={(next) => draft.update({ activeThreshold: next })} />
        {foil && (
          <SessionThresholdField
            label="Seuil de vague en foil"
            title="Au-dessus, une vague est prise, que la planche décolle ou non ; hors des vagues, un vol est pompé."
            value={waveThreshold}
            defaultValue={effectiveWaveThreshold(surfProfile.surf, activityWaveThreshold)}
            isOverridden={draft.edits.waveThreshold !== null}
            unit={speedUnit}
            thresholdUnit={surfProfile.thresholdUnit}
            onChange={(next) => draft.update({ waveThreshold: next })} />
        )}
        <WaveSenseField directionDeg={waveSense.shownDeg} autoDeg={waveSense.autoDeg} manual={waveSense.manual} reliable={waveSense.reliable} fromWatch={waveFromWatch}
          adjusting={waveAdjust} onAdjust={onAdjustWave} />
        {track.length > 0 && (
          <SessionColorRangeField unit={speedUnit} range={colorRange} isOverridden={draft.edits.speedRange !== null}
            onChange={(next) => draft.update({ speedRange: next })} />
        )}
      </div>
    </ResizablePanel>
  );
}
