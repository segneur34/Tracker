import { useCallback, useId, useMemo } from 'react';
import { toFixedNumber } from '../core/basics';
import { lastByRange, sampledIndices, visibleIndexRange, type XRange } from '../core/chartZoom';
import { CHART_MAX_POINTS } from '../core/displayConfig';
import type { GradientStop } from '../core/speedGradient';
import { DISTANCE_UNIT_SYMBOL, commaDecimal, toDisplayDistance, type DistanceUnit, type SpeedUnit } from '../core/units';
import { useChartZoomSource, useZoomState, type ChartZoom, type ChartZoomSource } from '../hooks/useChartZoom';
import { profileGradeStops, type GradeRange, type ProfileRow } from '../planning/route';
import { routeChartRows, type RouteChartRow } from '../planning/routeChartRows';
import type { Readout } from './ChartReadout';
import { inChartView } from './chartHover';
import { ALTITUDE_COLOR } from './chartStyle';
import type { ElevationProfileRow } from './ElevationProfileMini';

export interface RouteProfileChart {
  zoom: ChartZoom;
  /** Le même zoom, hors de l'état de la page : « Afficher » et « +carte » le lisent (`useZoomOnMap`). */
  zoomSource: ChartZoomSource;
  /** Distance de chaque ligne du profil, dans l'unité affichée : l'axe du graphe, de son zoom et du tronçon montré. */
  profileDist: number[];
  /** Lignes tracées : celles de la plage visible, au plus `CHART_MAX_POINTS` : zoomer montre plus de détail. */
  chartRows: ElevationProfileRow[];
  gradeStops: GradientStop[];
  gradientId: string;
  /** Altitude et pente lues au-dessus du profil (`HoverReadout`), à la ligne survolée de la plage zoomée. */
  readProfile: (index: number) => Readout | null;
}

/** Altitude et pente d'une ligne du profil, « 412 m, pente 6 % », ou « — » sans altitude. */
export const profileAltitudeText = (row: Pick<ProfileRow, 'eleM' | 'grade'>): string =>
  row.eleM !== null
    ? `${Math.round(row.eleM)} m${row.grade !== null && isFinite(row.grade) ? `, pente ${Math.round(row.grade * 100)} %` : ''}`
    : '—';

/** Distance d'une ligne, au centième, avec son unité. */
export const profileDistanceText = (dist: number, distanceUnit: DistanceUnit): string =>
  `${commaDecimal(toFixedNumber(dist, 2))} ${DISTANCE_UNIT_SYMBOL[distanceUnit]}`;

/**
 * Ce qu'il faut à `ElevationProfileMini` pour tracer un profil à pas régulier
 * (`routeProfileRows`) : le zoom, les lignes de sa plage, les couleurs de la
 * pente et la lecture. L'`index` d'une ligne tracée est son rang dans `profile`,
 * dont la position sert donc au repère de survol sur la carte. `resetKey` :
 * ce qui remet le zoom à « tout voir » quand il change.
 */
export const useRouteProfileChart = (
  profile: ProfileRow[],
  distanceUnit: DistanceUnit,
  gradeRange: GradeRange | null,
  resetKey?: unknown
): RouteProfileChart => {
  /** Distance de chaque ligne du profil, dans l'unité affichée : l'axe du graphe et de son zoom. */
  const profileDist = useMemo(() => profile.map((row) => toDisplayDistance(row.distM, distanceUnit)), [profile, distanceUnit]);
  const zoomSource = useChartZoomSource(profileDist.length > 1 ? { min: profileDist[0], max: profileDist[profileDist.length - 1] } : null, resetKey);
  const zoom = useZoomState(zoomSource);
  const profileEle = useMemo(() => profile.map((row) => row.eleM), [profile]);
  const chartRows = useMemo<ElevationProfileRow[]>(() => {
    const [first, last] = visibleIndexRange(profileDist, zoom.view);
    return sampledIndices(first, last, CHART_MAX_POINTS, profileEle).map((i) => {
      const { eleM, grade } = profile[i];
      return { index: i, dist: toFixedNumber(profileDist[i], 3), altitude: eleM !== null ? Math.round(eleM) : null, grade };
    });
  }, [profile, profileDist, profileEle, zoom.view]);
  /** La nuit, le bout du dégradé passe au blanc cassé sur le graphe (le noir s'y perdrait). */
  const gradeStops = useMemo(
    () => (gradeRange ? profileGradeStops(chartRows.filter((r) => r.altitude !== null), gradeRange) : []),
    [chartRows, gradeRange]
  );
  const gradientId = `${useId()}-profil`;
  const view = zoom.view;
  const readProfile = useCallback((i: number): Readout | null => {
    const row = profile[i];
    if (!row || !inChartView(view, profileDist[i])) return null;
    return {
      values: [{ text: profileAltitudeText(row), color: ALTITUDE_COLOR }],
      at: profileDistanceText(profileDist[i], distanceUnit),
    };
  }, [profile, profileDist, view, distanceUnit]);
  return { zoom, zoomSource, profileDist, chartRows, gradeStops, gradientId, readProfile };
};

/** Pile de graphes de l'onglet « graphiques » de la planification (`TrackChartStack`) : son zoom, ses lignes et sa pente. */
export interface RouteCharts {
  /** Zoom de la pile, à part de celui du profil compact : zoomer l'un ne zoome pas l'autre. */
  zoom: ChartZoomSource;
  /** Lignes d'une plage, gardées pour la dernière (`lastByRange`) : le panneau et le plein écran les partagent. */
  rowsAt: (view: XRange | null) => RouteChartRow[];
  /** Arrêts du dégradé de pente d'une plage, sur les lignes qui portent une altitude. */
  stopsAt: (view: XRange | null) => GradientStop[];
}

/**
 * Lignes et zoom des graphes de la planification (altitude et vitesse prévue,
 * `routeChartRows`), sur l'axe du profil (`profileDist`, celui du profil
 * compact). `needed` : calculées seulement quand la pile est montrée, dans son
 * panneau ou sous la carte en plein écran.
 */
export const useRouteCharts = ({ profile, profileDist, speedMs, speedUnit, distanceUnit, inverse, gradeRange, needed }: {
  profile: ProfileRow[];
  profileDist: number[];
  /** Vitesse prévue à chaque ligne du profil, en m/s (`estimatedSpeedProfile`) ; `null` sans temps estimé. */
  speedMs: number[] | null;
  speedUnit: SpeedUnit;
  distanceUnit: DistanceUnit;
  inverse: boolean;
  gradeRange: GradeRange | null;
  needed: boolean;
}): RouteCharts => {
  const zoom = useChartZoomSource(profileDist.length > 1 ? { min: profileDist[0], max: profileDist[profileDist.length - 1] } : null);
  const rowsAt = useMemo(
    () => lastByRange((view): RouteChartRow[] => (needed
      ? routeChartRows({ profile, dist: profileDist, view, speedMs, speedUnit, distanceUnit, inverse })
      : [])),
    [needed, profile, profileDist, speedMs, speedUnit, distanceUnit, inverse]
  );
  const stopsAt = useMemo(
    () => lastByRange((view) => (gradeRange ? profileGradeStops(rowsAt(view).filter((r) => r.altitude !== null), gradeRange) : [])),
    [rowsAt, gradeRange]
  );
  return { zoom, rowsAt, stopsAt };
};
