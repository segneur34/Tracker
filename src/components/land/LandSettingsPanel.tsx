/**
 * Onglet « réglages » à pied, à vélo et en fractionné : vitesse lue, activité de la session (d'une famille à l'autre
 * comprise), altitude, poids du vélo ou charge portée, bornes des couleurs de la trace, seuil d'effort ; gardés en
 * brouillon jusqu'à « Enregistrer la session », sauf l'activité et l'altitude, qui se changent aussitôt.
 */
import type { Activity } from '../../core/activities';
import { tabAnchorId } from '../../core/analysisTabs';
import type { BikeType } from '../../core/domainTypes';
import type { DeviceSpeedUnit } from '../../core/kinematics';
import type { effectiveSpeedRange } from '../../core/trackColor';
import { editSpeedUnit, speedSourceText, type SpeedUnit } from '../../core/units';
import { BIKE_TYPES, isValidBikeWeight } from '../../cycling/energy';
import type { useLandIntervals } from '../../hooks/useLandIntervals';
import type { useSessionDraft } from '../../hooks/useSessionDraft';
import type { useTerrainElevation } from '../../hooks/useTerrainElevation';
import { isValidCarriedLoad } from '../../running/energy';
import EffortThresholdEditor from '../EffortThresholdEditor';
import ResizablePanel from '../ResizablePanel';
import SessionActivityField from '../SessionActivityField';
import SessionSettingsHeader from '../SessionSettingsHeader';
import SessionWeightField from '../SessionWeightField';
import { SessionColorRangeField } from '../SpeedRangeEditor';
import { ANALYSIS_PANEL_STYLE } from '../styles';
import type { LandFamily, LandTreatment } from './landModules';
import type { LandPanelProps } from './landPanelParts';

interface LandSettingsPanelProps extends LandPanelProps {
  /** Brouillon de la session : poids, charge, couleurs et seuil d'effort y restent jusqu'à l'enregistrement. */
  draft: ReturnType<typeof useSessionDraft>;
  family: LandFamily;
  treatment: LandTreatment;
  /** Vitesse de l'appareil, et l'unité que le fichier lui donne ; sinon dérivée des positions. */
  hasDeviceSpeed: boolean;
  deviceSpeedUnit: DeviceSpeedUnit | null;
  /** Poids du pratiquant ; `null` : non renseigné. */
  weightKg: number | null;
  /** Activités proposées, toutes pour une session de la mémoire. */
  activities: Activity[];
  activity: Activity;
  /** Fichier de la session dans la mémoire, `null` hors de la mémoire (activités de la famille seules). */
  sessionFile: string | null;
  onChangeActivity: (next: Activity) => void;
  terrain: ReturnType<typeof useTerrainElevation>;
  /** Vélo et charge de l'activité, là où la session n'en a pas. */
  bikeType: BikeType;
  activityBikeKg: number;
  carriedLoadKg: number;
  /** La trace a des points : ses couleurs se règlent. */
  hasTrack: boolean;
  speedUnit: SpeedUnit;
  colorRange: ReturnType<typeof effectiveSpeedRange>;
  /** Répétitions retrouvées dans la vitesse : leur seuil d'effort se règle ; `null` ailleurs. */
  detected: ReturnType<typeof useLandIntervals>['detected'];
}

export default function LandSettingsPanel({
  panelId, open, onToggle, draft, family, treatment, hasDeviceSpeed, deviceSpeedUnit, weightKg, activities, activity, sessionFile, onChangeActivity,
  terrain: terrainElevation, bikeType, activityBikeKg, carriedLoadKg, hasTrack, speedUnit, colorRange, detected,
}: LandSettingsPanelProps) {
  return (
    <ResizablePanel id={panelId('reglages')} anchorId={tabAnchorId('reglages')} style={ANALYSIS_PANEL_STYLE}>
      <SessionSettingsHeader helpKey="analyse:reglages" open={open} onToggle={onToggle}>
        Vitesse : {speedSourceText(hasDeviceSpeed && treatment === 'velo', deviceSpeedUnit)}
        {treatment === 'velo' && ` · Vélo : ${BIKE_TYPES[bikeType].noun} (Réglages)`}
        {weightKg !== null && ` · Poids : ${weightKg} kg`}.
      </SessionSettingsHeader>
      <div className="an-land-opts">
        <SessionActivityField activities={activities} activity={activity} withPositions families={sessionFile ? undefined : [family]}
          onChange={onChangeActivity} />

        <label className="ui-row-6 ui-center" title="Altitude du terrain (IGN), ou celle enregistrée par le GPS">
          <strong>Altitude :</strong>
          <select
            value={terrainElevation.source}
            disabled={!terrainElevation.canChangeSource}
            onChange={(e) => terrainElevation.setSource(e.target.value === 'gps' ? 'gps' : 'ign')}
            className="ui-field ui-field--s">
            <option value="ign">IGN</option>
            <option value="gps">GPS</option>
          </select>
        </label>
      </div>
      <div className="ui-mt-12 ui-text-s">
        {treatment === 'velo' ? (
          <SessionWeightField label="Poids du vélo et des bagages" valueKg={draft.edits.bikeWeightKg} activityKg={activityBikeKg}
            isValid={isValidBikeWeight} onChange={(kg) => draft.update({ bikeWeightKg: kg })}
            title={`Vélo ${BIKE_TYPES[bikeType].noun} ; pesanteur et roulement de l'énergie`} />
        ) : (
          <SessionWeightField label="Charge portée" valueKg={draft.edits.loadKg} activityKg={carriedLoadKg}
            isValid={isValidCarriedLoad} onChange={(kg) => draft.update({ loadKg: kg })}
            title="Sac, eau, affaires : ils augmentent le coût du déplacement dans l'énergie (pas le repos)" />
        )}
      </div>
      {hasTrack && (
        <div className="ui-mt-12 ui-text-s">
          <SessionColorRangeField unit={speedUnit} range={colorRange} isOverridden={draft.edits.speedRange !== null}
            onChange={(next) => draft.update({ speedRange: next })} />
        </div>
      )}
      {detected && (
        <div className="ui-mt-12 ui-text-s">
          <EffortThresholdEditor
            unit={editSpeedUnit(speedUnit)}
            valueMs={detected.thresholdMs}
            suggestedMs={detected.suggestedThresholdMs}
            isOverridden={draft.edits.effortThresholdMs !== null}
            onChange={(next) => draft.update({ effortThresholdMs: next })} />
        </div>
      )}
      {weightKg === null && (
        <div className="ui-muted ui-text-xs ui-mt-10">Poids non renseigné : voir Réglages › Pratiquant.</div>
      )}
    </ResizablePanel>
  );
}
