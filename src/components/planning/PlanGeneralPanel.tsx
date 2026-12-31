import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { toFixedNumber } from '../../core/basics';
import {
  DISTANCE_UNIT_SYMBOL, commaDecimal, formatDistance, formatDuration, formatLandSpeed, formatMeters, toDisplayDistance, type DistanceUnit, type SpeedUnit,
} from '../../core/units';
import type { effectivePace } from '../../hooks/useSportSettings';
import { PACE_LEVEL_LABEL, type DurationSettings } from '../../planning/duration';
import { hasImportedLeg, type ImportedElevationStatus } from '../../planning/importedElevation';
import { isLooped, type GradeRange, type PlannedRoute, type RouteTotals } from '../../planning/route';
import GradeLegendRow from '../GradeLegendRow';
import { HelpText } from '../Help';
import { DepartureSunset } from '../SunsetLine';
import { zoomHint } from '../zoomHint';
import PlanBlock from './PlanBlock';

const IMPORTED_ELEVATION_TEXT: Record<ImportedElevationStatus, string> = {
  searching: 'Altitude IGN en cours… (celle du GPS en attendant)',
  ign: 'Altitude IGN.',
  outside: "Altitude du GPS : le tracé est hors de la couverture de l'IGN.",
  error: "Altitude du GPS : l'IGN n'a pas répondu.",
};

/** Onglet « général » de la planification : distance, dénivelés, temps estimé, coucher du soleil et profil d'altitude. */
export default function PlanGeneralPanel({
  open, onToggle, route, totals, durationS, durationSettings, pace, distanceUnit, speedUnit, importedElevation, narrow, gradeRange, hasElevation,
  profileChart, gradeOnMap, onToggleGrade,
}: {
  open: boolean;
  onToggle: () => void;
  route: PlannedRoute;
  totals: RouteTotals;
  /** Temps estimé ; `null` : aucun. */
  durationS: number | null;
  durationSettings: DurationSettings | null;
  /** Niveau de l'activité dans Réglages, dit dans l'aide. */
  pace: ReturnType<typeof effectivePace>;
  distanceUnit: DistanceUnit;
  speedUnit: SpeedUnit;
  /** État de la demande d'altitude de la dernière trace chargée. */
  importedElevation: ImportedElevationStatus | null;
  narrow: boolean;
  gradeRange: GradeRange | null;
  hasElevation: boolean;
  /** Profil compact, monté aussi sous la carte en plein écran. */
  profileChart: ReactNode;
  gradeOnMap: boolean;
  onToggleGrade: () => void;
}) {
  /** Le kilomètre-effort (100 m de D+ comptent 1 km), dit dans l'unité de distance de l'activité. */
  const effortDistance = `${commaDecimal(toFixedNumber(toDisplayDistance(1000, distanceUnit), 2))} ${DISTANCE_UNIT_SYMBOL[distanceUnit]}`;
  /** Source de l'altitude d'une trace chargée, dite tant qu'une trace importée est sur la carte. */
  const importedElevationText = importedElevation !== null && hasImportedLeg(route) ? IMPORTED_ELEVATION_TEXT[importedElevation] : null;
  return (
    <PlanBlock id="planning.profil" label="Général" open={open} onToggle={onToggle}
      helpKey={(hasElevation && gradeRange) || (durationSettings && pace) ? 'plan:general' : undefined}>
      <HelpText helpKey="plan:general" note>
        {hasElevation && gradeRange && `${zoomHint(narrow, 'la courbe')}${narrow ? ' « +carte » la montre sur la carte en plein écran.' : ''} `}
        {durationSettings && pace && (
          <>
            Temps estimé {pace.level === 'sorties' ? "d'après vos dernières sorties" : `au niveau ${PACE_LEVEL_LABEL[pace.level].toLowerCase()}`}, {formatLandSpeed(pace.flatSpeedMs, speedUnit, distanceUnit)} sur le plat
            {durationSettings.family === 'course' ? `, chaque 100 m de D+ comptant ${effortDistance}` : ''} : à régler dans <Link to="/parametres">Réglages</Link>.
          </>
        )}
      </HelpText>
      <div className={durationSettings ? 'plan-stats plan-stats--four' : 'plan-stats'}>
        {/* Au-delà de 100 km, une décimale : le chiffre tient dans sa case sur téléphone. */}
        <div className="plan-stat"><span>Distance</span><strong className="num">{formatDistance(totals.distanceM, distanceUnit, toDisplayDistance(totals.distanceM, distanceUnit) >= 100 ? 1 : 2)}</strong></div>
        <div className="plan-stat"><span>D+</span><strong className="num">{formatMeters(totals.gainM)}</strong></div>
        <div className="plan-stat"><span>D−</span><strong className="num">{formatMeters(totals.lossM)}</strong></div>
        {durationSettings && (
          <div className="plan-stat">
            <span>Temps</span>
            <strong className="num">{durationS !== null ? `≈ ${formatDuration(durationS * 1000)}` : '—'}</strong>
          </div>
        )}
      </div>

      {durationS !== null && route.waypoints.length > 0 && (
        <DepartureSunset start={route.waypoints[0]} durationS={durationS} loop={isLooped(route)} />
      )}

      {importedElevationText && <p className="plan-note">{importedElevationText}</p>}

      {hasElevation && gradeRange ? (
        <div>
          {profileChart}
          <GradeLegendRow label="Pente, montée ou descente :" gradeRange={gradeRange} onMap={gradeOnMap} onToggleMap={onToggleGrade} />
        </div>
      ) : (
        route.waypoints.length >= 2 && totals.pendingLegs === 0 && (
          <p className="plan-note">Pas d'altitude sur ce tracé (lignes droites seulement) : pas de courbe de dénivelé.</p>
        )
      )}
    </PlanBlock>
  );
}
