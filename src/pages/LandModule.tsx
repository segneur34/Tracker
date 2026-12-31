import { toFixedNumber } from '../core/basics';
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import AnalysisBaseLayers from '../components/AnalysisBaseLayers';
import './analysisMobile.css';
import ElevationSource from '../components/land/ElevationSource';
import EnergyChart from '../components/land/EnergyChart';
import EnergyPanel from '../components/land/EnergyPanel';
import GradeZonesPanel from '../components/land/GradeZonesPanel';
import LandGraphStack from '../components/land/LandGraphStack';
import LandGraphsPanel from '../components/land/LandGraphsPanel';
import LandProfile from '../components/land/LandProfile';
import LandSettingsPanel from '../components/land/LandSettingsPanel';
import LandSurfacePanel from '../components/land/LandSurfacePanel';
import ZonesAltitude from '../components/land/ZonesAltitude';
import { GRAPH_FOLDS_DEFAULT, landGraphCharts, landGraphReaders, type GraphFold } from '../components/land/landGraphs';
import { LAND_PAGES, LAND_TREATMENTS, type LandFamily, type LandTreatment } from '../components/land/landModules';
import { ENERGY_FIGURES_DEFAULT, ZONES_FOLDS_DEFAULT, type EnergyChartMode } from '../components/land/landPanelParts';
import GradeLegendRow from '../components/GradeLegendRow';
import CardioTab from '../components/CardioTab';
import NotesTab from '../components/NotesTab';
import CadencePanel from '../components/CadencePanel';
import { HoverReadout } from '../components/ChartReadout';
import { CHART_HEIGHT_PX, chartBox, shownCharts, type ChartMode } from '../components/chartStack';
import { ANALYSIS_MAP_ANCHOR } from '../components/AnalysisMap';
import GradeGradientLegend from '../components/GradeGradientLegend';
import FitnessTestPanel, { FitnessTestCurves } from '../components/FitnessTestPanel';
import { CardioCompanion, type HeartRateEfficiency } from '../components/HeartRatePanel';
import { useTimeChartAxis } from '../hooks/useTimeChartAxis';
import IntervalAnalysis from '../components/IntervalAnalysis';
import HighlightPath from '../components/HighlightPath';
import JumpMapLayer from '../components/JumpMapLayer';
import JumpsPanel from '../components/JumpsPanel';
import { PanelHeading, SessionDate } from '../components/PanelTitle';
import EmptyTabPanel from '../components/EmptyTabPanel';
import ResizablePanel from '../components/ResizablePanel';
import { gearFieldsFor } from '../components/gearFields';
import { HIGHLIGHT_SHOWN_COLOR } from '../components/highlightColors';
import GeneralStats, { type TileLink } from '../components/GeneralStats';
import type { ElevationProfileRow } from '../components/ElevationProfileMini';
import { speedShareLegend, type ShareStat } from '../core/shareImage';
import SessionHighlightLine from '../components/SessionHighlightLine';
import { SessionMarksList } from '../components/SessionMarks';
import { markReferenceLines } from '../components/markReferenceLines';
import SpeedGradientLegend from '../components/SpeedGradientLegend';
import SurfaceHighlight from '../components/SurfaceHighlight';
import SurfaceLayer from '../components/SurfaceLayer';
import TopsPanel, { TopsHighlight } from '../components/TopsPanel';
import KilometerSplitsTable from '../components/KilometerSplitsTable';
import { kilometerSplits } from '../running/kilometerSplits';
import TrackArrows from '../components/TrackArrows';
import TrackSegmentsLayer, { type TrackSegment } from '../components/TrackSegmentsLayer';
import { ANALYSIS_PANEL_STYLE } from '../components/styles';
import { LAND_TABS, LAND_TILE_TABS, tabAnchorId, tabDefaults, tileTab, type LandTab } from '../core/analysisTabs';
import { lastByRange, sampledIndices, visibleIndexRange, type XRange } from '../core/chartZoom';
import { trackChartRows, type TrackChartRow } from '../land/chartRows';
import { trackBounds } from '../core/displayConfig';
import { computeElevationStats } from '../core/elevation';
import { buildBaseSessionStats, thresholdActivityMask } from '../core/sessionStats';
import { nearestIndexAtTime } from '../core/search';
import { trimpBasis } from '../core/heartRate';
import { ELEVATION_PRESETS, defaultActiveThresholdOf, getActiveThresholds, isTestSport, sportTreatment } from '../core/sportProfiles';
import { computeAllTopSegments } from '../core/topSegments';
import { meanFilterByTime } from '../core/speedFilter';
import { effectiveSpeedRange, trackColorSegments } from '../core/trackColor';
import {
  editSpeedUnit,
  DISTANCE_UNIT_SYMBOL, formatDistance, formatLandSpeed, fromDisplaySpeed,
  isInverseUnit, METERS_PER_DISTANCE_UNIT, toDisplayDistance, toDisplaySpeed, commaDecimal
} from '../core/units';
import { useChartZoomSource, type ChartZoom } from '../hooks/useChartZoom';
import ZoomView from '../components/ZoomView';
import { useNarrowScreen, usePhoneLandscape } from '../hooks/useNarrowScreen';
import { useGpxSession } from '../hooks/useGpxSession';
import { useAnalysisSession } from '../hooks/useAnalysisSession';
import { sessionActivitySettings } from '../library/summaryOptions';
import { useAnalysisTabs } from '../hooks/useAnalysisTabs';
import { useOpenSections } from '../hooks/useOpenSections';
import { useExpandedAnalysisMap } from '../hooks/useExpandedAnalysisMap';
import type { MapFocus } from '../hooks/useZoomOnMap';
import { traceColorToggles } from '../hooks/useMapHighlight';
import { useAnalysisHeart, useHeartRateZoneHighlight } from '../hooks/useAnalysisHeart';
import { updateSessionRecord, useLibrarySession } from '../hooks/useSessionLibrary';
import { shareExtraStats } from '../library/shareStats';
import { shownHeartOrigin } from '../library/watchHeart';
import { useShownJumps } from '../hooks/useSessionJumps';
import { shownMarkOf, useSessionMarks } from '../hooks/useSessionMarks';
import { useSessionSurfaces } from '../hooks/useSessionSurfaces';
import { useTerrainElevation } from '../hooks/useTerrainElevation';
import { useEnergyChart } from '../hooks/useEnergyChart';
import { useLandIntervals } from '../hooks/useLandIntervals';
import { useSportSettings } from '../hooks/useSportSettings';
import { computeGrades, gradeColorPaths, gradeGradientStops, type GradeZoneKey } from '../land/grade';
import { computeZoneStats, gradeZonePaths, ungradedMovingS } from '../running/runningAnalytics';
import { analyzeCadence, cadenceBandPaths, sessionCadence } from '../running/cadence';
import type { BaseSessionStats } from '../core/types';
import type { IntervalSeries } from '../recording/intervalTimer';
import type { SurfaceCategory } from '../planning/surface';
import { ALTITUDE_COLOR } from '../components/chartStyle';
import AnalysisShell from '../components/AnalysisShell';
import WatchTraceLayers from '../components/watch/WatchTraceLayers';
import { watchCharts } from '../components/watch/watchChartParts';
import { watchTileNotes } from '../components/watch/watchTexts';
import { useWatchCompare } from '../hooks/useWatchCompare';

/** Lissage supplémentaire de la vitesse pour le graphe, en secondes. */
const CHART_SPEED_SMOOTHING_S = 10;

/**
 * Sections du module, rangées dans `LAND_TABS` (`core/analysisTabs.ts`), où
 * chaque activité choisit dans Réglages celles qu'elle montre. Pour en ajouter
 * une : une entrée là (ouverte par défaut si elle est `primary`, `tabDefaults`),
 * et un bloc `{open.maCle && (...)}` dans le rendu, son panneau dans
 * `components/land/`. Le premier onglet, « général », porte la synthèse (repliable
 * pour gagner de la place, comme en voile), le dernier les réglages de la
 * session. La carte n'en fait pas partie : comme en voile, elle
 * s'affiche en permanence, jamais derrière un onglet qu'on pourrait fermer
 * et oublier rouvert. « tops » est natif à vélo ; à pied, il n'apparaît que
 * si l'activité le coche dans Réglages (course, marche). « surface » demande les voies à
 * OpenStreetMap à sa première ouverture : fermé par défaut, il ne coûte rien
 * tant qu'on ne l'ouvre pas. À vélo, elles sont demandées dès l'ouverture de
 * l'analyse, pour le roulement de l'énergie (`surfacesAtOpening`).
 * « fractionné » n'apparaît que pour une session qui a des répétitions du
 * compteur dans sa fiche, ou qui est de la famille Fractionné : ses
 * répétitions sont alors retrouvées dans la vitesse (§10, point 89).
 * « sauts » n'apparaît que pour une session aux sauts mesurés par les
 * capteurs du téléphone, comme en voile. « matériel et notes » porte le
 * matériel (deux champs nommés par activité dans Réglages), les conditions,
 * l'appréciation et le commentaire, comme « matos et conditions » en voile.
 */

/** Onglets ouverts à la première visite, les mêmes à pied et à vélo (« cadence » n'est qu'à pied). */
const LAND_SECTION_DEFAULTS = tabDefaults(LAND_TABS.course, LAND_TABS.velo);

/** Clés de surbrillance typées par onglet : une zone de pente, un revêtement. */
type LandHighlightKeys = { zones: GradeZoneKey; surface: SurfaceCategory };
/** Onglets dont le graphe d'altitude porte la case de la pente. */
const GRADE_TABS = ['graphiques', 'zones'] as const;

/** Session sans séances du compteur : un tableau constant, pour ne pas relancer les calculs qui en dépendent. */
const NO_INTERVALS: IntervalSeries[] = [];


/** Vitesse moyenne montrée : `null` (« — ») sans distance ni temps. */
const positiveSpeed = (ms: number | null): number | null => (ms !== null && ms > 0 ? ms : null);

/** Meilleurs segments repris dans l'onglet « général », par traitement (22/10). */
const OVERVIEW_TOP_KEYS: Record<LandTreatment, readonly string[]> = { course: ['d1km'], velo: ['t5min', 'd10km'] };
/** Lignes du profil compact de l'onglet « général ». */
const PROFILE_MAX_POINTS = 400;

/**
 * Module des familles terrestres, course à pied, vélo et fractionné
 * (`components/land/landModules.tsx`) : trace colorée par la vitesse, graphes de vitesse et
 * d'altitude séparés ou superposés et zoomables, vitesses par zone de pente,
 * énergie, meilleurs segments. La page suit la famille, le modèle (énergie,
 * libellés) le calcul de l'activité courante.
 */
function LandModule({ family }: { family: LandFamily }) {
  const page = LAND_PAGES[family];
  const panelId = (name: string) => `${page.storageId}.${name}`;
  const {
    activity, setActivity, sport,
    profile, thresholdOverride, terrainStepM,
    speedUnit, distanceUnit,
    speedRange, gradeRange, defaultSpeedRange, bikeType, bikeWeightKg: activityBikeKg, carriedLoadKg, energyModel, gearLabels, gearGroups, hrOffsetBpm,
    hrZoneLines, setHrZoneLines,
  } = useSportSettings(family);
  const model = LAND_TREATMENTS[sportTreatment(sport) === 'velo' ? 'velo' : 'course'];
  const gpx = useGpxSession({ profile });
  /** Case « Zones » de l'onglet cardio : limites des zones sur ses courbes de FC, rangée pour l'activité (05/11). */
  const zoneLinesChoice = useMemo(() => ({ on: hrZoneLines, onChange: setHrZoneLines }), [hrZoneLines, setHrZoneLines]);
  /** Cadence à pied (`cad` du GPX : capteurs du téléphone, montre) : sa courbe dans les graphes et l'onglet « cadence ». */
  const cadenceParams = profile.cadence;
  const cadence = useMemo(
    () => (cadenceParams && gpx.track.length > 1 ? sessionCadence(gpx.track, cadenceParams) : null),
    [cadenceParams, gpx.track]
  );
  const cadencePresent = cadence?.present === true;

  // Session de l'adresse, et brouillon de la session affichée (couleurs de la trace), écrit dans sa fiche
  // par « Enregistrer la session ». Changer d'activité l'écrit aussi dans la fiche de la session (comme en
  // voile) ; vers une activité de voile, la session part dans le module voile.
  const {
    sessionFile, requested: requestedFile, shownFile, error: sessionError, reading, draft, record: draftRecord, allActivities, changeActivity: changeSessionActivity,
  } = useAnalysisSession({ family, activity, setActivity, load: gpx.loadGpxContent, loadedFile: gpx.fileName, preparing: gpx.reading });
  /**
   * Seuil d'activité : celui de la session, comme sa ligne dans la liste, sinon celui que sa fiche porte, sinon
   * celui de cet appareil (Q57), sinon le défaut du calcul. Pas de champ à l'écran : il ne se règle que dans Réglages.
   */
  const activeThreshold = draft.edits.activeThreshold
    ?? sessionActivitySettings(draftRecord, { thresholdOverride: thresholdOverride ?? undefined, foil: null }).thresholdOverride
    ?? defaultActiveThresholdOf(profile, false);
  /**
   * Répétitions du compteur rangées dans la fiche de la session affichée, s'il y en a, suivies en direct :
   * une fiche complétée par un import (« Télécharger la session » du téléphone) s'applique sans rouvrir l'analyse.
   */
  const shownRecord = useLibrarySession(shownFile)?.record;
  /** Appareil d'où vient la FC (lot 341). */
  const heartOrigin = shownHeartOrigin(gpx.hrFromWatch, shownRecord);
  /** FC de la session (ceinture, montre) et zones du pratiquant : l'onglet « cardio » et sa courbe dans les graphes. */
  const { runner, age, retainHr, retainSessionHrMax, heart, hrZones } = useAnalysisHeart(gpx.track, profile.heartRate, hrOffsetBpm, heartOrigin);
  /** Charge (TRIMP, lot 301) de l'encart de l'onglet « énergie » : la base du pratiquant pour l'activité. */
  const trimpBase = useMemo(() => trimpBasis(runner, hrZones, profile.heartRate.trimp), [runner, hrZones, profile.heartRate.trimp]);
  const sessionIntervals = shownRecord?.intervals ?? NO_INTERVALS;
  /** Test guidé de la fiche (Entraînement › Tests) : l'onglet « test ». */
  const sessionTest = shownRecord?.test ?? null;
  /** Poids du vélo et des bagages, charge portée : ceux de la session (brouillon, puis fiche), sinon ceux de l'activité. */
  const bikeWeightKg = draft.edits.bikeWeightKg ?? activityBikeKg;
  const loadKg = draft.edits.loadKg ?? carriedLoadKg;
  /** Lissages de l'altitude (pente et courbe ; dénivelé, selon la source) et plus petit dénivelé compté : les mêmes partout. */
  const elevationProfile = ELEVATION_PRESETS.route;

  // Onglets de l'activité, rangée « avancé », point survolé effacé à chaque session. Une seule surbrillance
  // sur la carte : un top, une zone de pente, une répétition ou un revêtement ; choisir l'une retire les
  // autres, fermer son onglet l'efface.
  const { open, toggle, toggleOf, closeAll, openAll, toggleFromGeneral, advanced, shown, highlight } = useAnalysisTabs<LandTab, LandHighlightKeys>({
    tabs: LAND_TABS[model.treatment], defaults: LAND_SECTION_DEFAULTS, activity, sessionKey: gpx.sessionKey,
  });
  /** Répétitions retrouvées dans la vitesse : en famille Fractionné, pour une session faite sans le compteur. */
  const detectionOn = family === 'fractionne' && sessionIntervals.length === 0 && profile.intervals !== null;
  // Onglet « fractionné » en famille Fractionné seulement (19/10) : une sortie à pied ou à vélo faite avec le compteur
  // garde ses répétitions dans sa fiche, et les retrouve si elle passe en Fractionné.
  const hasIntervals = family === 'fractionne' && (sessionIntervals.length > 0 || detectionOn);
  // Sauts mesurés par les capteurs du téléphone : ceux de la fiche, sinon calculés depuis le `.imu`.
  const thresholdMs = fromDisplaySpeed(activeThreshold, profile.thresholdUnit);
  const jumps = useShownJumps({ file: shownFile, track: gpx.track, profile, activity, thresholdMs, highlight });
  const jumpsVisible = jumps.visible;
  const sections = useMemo(
    () => shown((s) => (s.key !== 'tops' || profile.topTargets.length > 0) && (s.key !== 'fractionne' || hasIntervals) && (s.key !== 'test' || isTestSport(profile.id))
      && (s.key !== 'sauts' || jumpsVisible) && (s.key !== 'cardio' || heart.present) && (s.key !== 'cadence' || cadencePresent)),
    [shown, profile.topTargets, profile.id, hasIntervals, jumpsVisible, heart.present, cadencePresent]
  );
  const selectedTop = highlight.shownIn('tops');
  const selectedZone = highlight.shownIn('zones');
  const selectedLap = highlight.shownIn('fractionne');
  const setSelectedTop = (key: string | null) => highlight.show('tops', key);
  const setSelectedZone = (key: GradeZoneKey | null) => highlight.show('zones', key);
  const setSelectedLap = (key: string | null) => highlight.show('fractionne', key);
  const selectedSurface = highlight.shownIn('surface');
  const setSelectedSurface = (key: SurfaceCategory | null) => highlight.show('surface', key);
  const shownCadenceBand = highlight.shownIn('cadence');
  const selectedCadenceBand = shownCadenceBand === null ? null : Number(shownCadenceBand);
  const setSelectedCadenceBand = (band: number | null) => highlight.show('cadence', band === null ? null : String(band));
  const [chartMode, setChartMode] = useState<ChartMode>('separate');
  const [energyMode, setEnergyMode] = useState<EnergyChartMode>('power');

  const narrow = useNarrowScreen();
  const landscape = usePhoneLandscape();
  const shownUnits = useMemo(() => ({ speed: speedUnit, distance: distanceUnit }), [speedUnit, distanceUnit]);
  const inverse = isInverseUnit(speedUnit);

  const { cumulative } = gpx;
  // Repères du bouton « Note » : fanions, liste de « Général », traits des graphes.
  const marks = useSessionMarks(draft, gpx.track, cumulative.cumDist);
  const shownMark = shownMarkOf(highlight);

  /**
   * Altitude du terrain (IGN), demandée à l'ouverture et gardée dans la fiche,
   * sauf si la session garde celle du GPS ; seule l'altitude des points change.
   */
  const terrainElevation = useTerrainElevation(
    gpx.track,
    cumulative.cumDist,
    shownFile,
    terrainStepM
  );

  const elevation = useMemo(
    () => computeElevationStats(terrainElevation.track, elevationProfile, terrainElevation.origin),
    [terrainElevation.track, elevationProfile, terrainElevation.origin]
  );

  // Seuil à 0 : aucun seuil réglé ; pauses de l'enregistrement, arrêts complets et trous immobiles ôtés d'office.
  const activityMask = useMemo(() => thresholdActivityMask(gpx.track, profile, activeThreshold), [gpx.track, profile, activeThreshold]);

  const stats: BaseSessionStats | null = useMemo(() => {
    if (gpx.track.length === 0) return null;
    const thresholds = getActiveThresholds(profile, activeThreshold);
    return buildBaseSessionStats(gpx.track, {
      enterThresholdMs: fromDisplaySpeed(thresholds.enter, profile.thresholdUnit),
      exitThresholdMs: fromDisplaySpeed(thresholds.exit, profile.thresholdUnit),
      minStateDurationS: profile.minStateDurationS,
      cumulative,
      activityMask,
      elevationStats: elevation,
    });
  }, [gpx.track, profile, activeThreshold, cumulative, activityMask, elevation]);

  const grades = useMemo(
    () => (stats?.hasElevation ? computeGrades(elevation.gradeEleM, cumulative, profile.grade.halfWindowM, gpx.track) : []),
    [stats, elevation, cumulative, profile.grade.halfWindowM, gpx.track]
  );

  /**
   * Revêtement des voies suivies, demandé à OpenStreetMap à la première
   * ouverture de l'onglet, ou dès l'ouverture de l'analyse à vélo (roulement
   * de l'énergie), puis gardé dans la fiche.
   */
  const surfaces = useSessionSurfaces(
    gpx.track,
    shownFile,
    open.surface || model.surfacesAtOpening
  );
  /**
   * « Voir sur la carte » de l'onglet surface, et celui de la pente sous le
   * graphe d'altitude : la trace prend les couleurs du revêtement ou de la
   * pente. Un seul à la fois : en allumer un éteint l'autre. Cases rattachées
   * à leur onglet (`traceColorToggles`) : la pente, montrée par « graphiques » et
   * « zones de pente », reste tant que l'un l'est.
   */
  const { surfaceOnMap, gradeOnMap, toggleSurfaceOnMap, toggleGradeOnMap } = traceColorToggles(highlight, open, GRADE_TABS);
  /** Graphes dépliés de l'onglet « graphiques », et celui de l'onglet « zones de pente ». */
  const graphFolds = useOpenSections(`${page.storageId}.graphes`, GRAPH_FOLDS_DEFAULT);
  const zonesFold = useOpenSections(`${page.storageId}.zones`, ZONES_FOLDS_DEFAULT);
  /**
   * Un graphe d'altitude est montré, avec son « Voir sur la carte » : dans
   * « graphiques », altitude dépliée, ou dans « zones de pente », graphe déplié.
   */
  const altitudeChartShown = (open.graphiques && graphFolds.open.altitude) || (open.zones && zonesFold.open.graphe);
  const surfaceMapPaths = open.surface && surfaceOnMap ? surfaces.paths : null;

  /** Trace colorée par la pente, au palier près (`gradeColorPaths`), tant qu'un graphe d'altitude est montré. */
  const gradeMapPaths = useMemo(
    () => (gradeOnMap && altitudeChartShown && !surfaceMapPaths && grades.length > 0
      ? gradeColorPaths(gpx.track.map((p): [number, number] => [p.lat, p.lon]), grades, gradeRange)
      : null),
    [gradeOnMap, altitudeChartShown, surfaceMapPaths, grades, gpx.track, gradeRange]
  );

  /** Zones de pente ; vide si aucune n'a de temps (pentes toutes inconnues) : l'onglet dit alors pourquoi. */
  const zoneStats = useMemo(() => {
    if (grades.length === 0) return [];
    const zones = computeZoneStats(gpx.track, grades, activityMask, profile.grade);
    return zones.some((z) => z.timeMs > 0) ? zones : [];
  }, [gpx.track, grades, activityMask, profile.grade]);
  /** Temps en mouvement sans altitude : hors des zones, compté au plat par l'énergie ; dit sous le tableau (Q42). */
  const ungradedS = useMemo(
    () => (open.zones && zoneStats.length > 0 ? ungradedMovingS(gpx.track, grades, activityMask, profile.grade) : 0),
    [open.zones, zoneStats, gpx.track, grades, activityMask, profile.grade]
  );
  /** Onglet « cadence » : chiffres, tranches, selon la vitesse et la pente, dérive ; sa moyenne va aussi à l'image de partage, onglets fermés compris. */
  const cadenceAnalysis = useMemo(
    () => (cadencePresent && cadenceParams && cadence
      ? analyzeCadence(gpx.track, cadence.spm, activityMask, grades.length > 0 ? { values: grades, zones: profile.grade } : null, cadenceParams)
      : null),
    [cadencePresent, cadenceParams, cadence, gpx.track, activityMask, grades, profile.grade]
  );
  /** Passages de la tranche de cadence choisie, tracés sur la carte tant que l'onglet « cadence » est ouvert. */
  const cadencePaths = useMemo(
    () => (selectedCadenceBand !== null && cadenceAnalysis && cadence && cadenceParams
      ? cadenceBandPaths(gpx.track, cadence.spm, activityMask, cadenceAnalysis.bands.bounds, selectedCadenceBand, cadenceParams.gapS)
      : []),
    [selectedCadenceBand, cadenceAnalysis, cadence, cadenceParams, gpx.track, activityMask]
  );
  /** Passages de la zone cardiaque choisie, tracés sur la carte tant que l'onglet « cardio » est ouvert. */
  const hrZone = useHeartRateZoneHighlight(highlight, open.cardio, heart, hrZones, gpx.track, profile.heartRate.gapS);
  /** Passages de la zone de pente choisie, tracés sur la carte tant que son onglet est ouvert. */
  const zonePaths = useMemo(
    () => (selectedZone !== null && open.zones && grades.length > 0 ? gradeZonePaths(gpx.track, grades, activityMask, selectedZone, profile.grade) : []),
    [selectedZone, open.zones, gpx.track, grades, activityMask, profile.grade]
  );

  /**
   * Énergie dépensée, selon le modèle du traitement (`landModules.tsx`) :
   * pente, résistance de l'air, roulement selon le revêtement à vélo, et repos
   * sur toute la durée. Recalculée quand le revêtement arrive. Calculée
   * seulement onglet « énergie » ouvert, ou à vélo, dont « général » montre la
   * dépense totale.
   */
  const surfaceStatus = surfaces.status;
  const surfaceStretches = surfaces.stretches;
  const energyNeeded = open.energie || model.treatment === 'velo';
  const energy = useMemo(
    () => (energyNeeded && gpx.track.length > 1
      ? model.energy({
          track: gpx.track, grades, gradeZones: profile.grade, activityMask, runner, age, bikeType, bikeWeightKg, loadKg, energyModel,
          surfaces: { status: surfaceStatus, stretches: surfaceStretches },
        })
      : null),
    [energyNeeded, model, gpx.track, grades, profile.grade, activityMask, runner, age, bikeType, bikeWeightKg, loadKg, energyModel, surfaceStatus, surfaceStretches]
  );

  /** Chiffres du panneau Énergie repliés ou dépliés, choix gardé sur l'appareil. */
  const energyFold = useOpenSections(`${page.storageId}.energie`, ENERGY_FIGURES_DEFAULT);
  /** Temps écoulé de chaque point, en minutes : l'axe du graphe d'énergie (`energyZoom`), de la courbe « cardio » (`cardioZoom`) et des courbes du test. */
  const { minutes: trackMinutes, fullRange: timeRange, zoom: energyZoom, cardioZoom } = useTimeChartAxis(gpx.track, gpx.sessionKey);
  /** Puissance lissée et lignes du graphe d'énergie, partagées par l'onglet et le plein écran. */
  const energyRows = useEnergyChart({ energy, open: open.energie, track: gpx.track, minutes: trackMinutes, grades });

  /** Meilleurs segments, dans l'unité affichée (km/h pour une allure). */
  const topUnit = editSpeedUnit(speedUnit);
  const tops = useMemo(
    () => (profile.topTargets.length > 0 && gpx.track.length > 1 && open.tops
      ? computeAllTopSegments(gpx.track, cumulative, profile.topTargets, (ms) => toDisplaySpeed(ms, topUnit), { decimals: 1, maxGapShare: profile.topMaxGapShare })
      : null),
    [profile.topTargets, profile.topMaxGapShare, gpx.track, cumulative, open.tops, topUnit]
  );
  /** Tranches d'un kilomètre, ou d'un mille, sous les tops ; à pied et à vélo, pas en Entraînement (05/11). */
  const splits = useMemo(
    () => (family !== 'fractionne' && open.tops && gpx.track.length > 1
      ? kilometerSplits(gpx.track, {
        splitM: METERS_PER_DISTANCE_UNIT[distanceUnit],
        elevation: stats?.hasElevation ? elevation.gainEleM : null,
        minGainM: elevationProfile.minGainM,
        active: activityMask,
        heartRate: heart.present ? { smoothed: heart.smoothed, gapS: profile.heartRate.gapS } : null,
      })
      : null),
    [family, open.tops, gpx.track, distanceUnit, stats?.hasElevation, elevation.gainEleM, elevationProfile.minGainM, activityMask, heart, profile.heartRate.gapS]
  );

  /** Meilleurs segments de l'onglet « général », en m/s : ceux de `OVERVIEW_TOP_KEYS`, onglet « tops » caché compris ; l'image de partage les reprend, « général » fermé compris. */
  const overviewTargets = useMemo(
    () => profile.topTargets.filter((t) => OVERVIEW_TOP_KEYS[model.treatment].includes(t.key)),
    [profile.topTargets, model.treatment]
  );
  const overviewTops = useMemo(
    () => (overviewTargets.length > 0 && gpx.track.length > 1
      ? computeAllTopSegments(gpx.track, cumulative, overviewTargets, (ms) => ms, { decimals: 3, maxGapShare: profile.topMaxGapShare })
      : null),
    [overviewTargets, profile.topMaxGapShare, gpx.track, cumulative]
  );

  /** Répétitions de l'onglet « fractionné », et celle que montre la carte. */
  const intervals = useLandIntervals({
    open: open.fractionne, detectionOn, sessionIntervals, profile, track: gpx.track, cumulative, activityMask, heart, cadence, draft, speedUnit, distanceUnit,
    selectedLap,
  });

  /** Bornes du dégradé de couleur, en m/s : celles de la session, sinon de Réglages, sinon le défaut de l'activité. */
  const range = effectiveSpeedRange({ sessionRange: draft.edits.speedRange, activityRange: speedRange, suggested: null, fallback: defaultSpeedRange });

  /** Vitesse des graphes, lissée une fois pour toute la trace. */
  const chartSpeed = useMemo(
    () => meanFilterByTime(gpx.track.map((p) => p.smoothedSpeedMs), gpx.track.map((p) => p.timeMs), CHART_SPEED_SMOOTHING_S),
    [gpx.track]
  );
  /** Distance de chaque point dans l'unité choisie : l'axe des graphes et de leur zoom. */
  const trackDist = useMemo(() => cumulative.cumDist.map((m) => toDisplayDistance(m, distanceUnit)), [cumulative, distanceUnit]);
  /**
   * Zoom des graphes de vitesse et d'altitude, qui partagent leur axe ; « tout voir » à chaque session. Les zooms sont
   * hors de l'état du module, lus par les blocs de graphes (`ZoomView`) : zoomer ne redessine qu'eux (lot 127).
   */
  const zoom = useChartZoomSource(trackDist.length > 1 ? { min: trackDist[0], max: trackDist[trackDist.length - 1] } : null, gpx.sessionKey);
  /** Zoom du profil de « général », à part : zoomer « général » ne zoome pas « graphiques ». */
  const profileZoom = useChartZoomSource(trackDist.length > 1 ? { min: trackDist[0], max: trackDist[trackDist.length - 1] } : null, gpx.sessionKey);
  /** Zoom des courbes de l'onglet « test », sur le temps. */
  const testZoom = useChartZoomSource(timeRange, gpx.sessionKey);
  /**
   * Carte en plein écran (téléphone), seule ou avec les graphes d'un onglet, et « +carte » des graphes zoomés : tronçon
   * en violet, cadrage, plein écran carte + graphes au téléphone.
   */
  const { mapExpanded, setMapExpanded, zoomOnMap } = useExpandedAnalysisMap({
    highlight,
    points: gpx.track,
    charts: {
      general: { zoom: profileZoom, axis: trackDist },
      graphiques: { zoom, axis: trackDist },
      zones: { zoom, axis: trackDist },
      energie: { zoom: energyZoom, axis: trackMinutes },
      cardio: { zoom: cardioZoom, axis: trackMinutes },
      test: { zoom: testZoom, axis: trackMinutes },
    },
    narrow,
    mapAnchorId: ANALYSIS_MAP_ANCHOR,
  });
  /**
   * Interrupteur « Montre » (`useWatchCompare`) : `null` sans trace de la montre, ou au téléphone. Allumé, la carte,
   * « général » et « graphiques » montrent les deux appareils (`watched`) ; la trace y est en bleu uni, d'où l'absence des
   * « Voir sur la carte » de la pente et du revêtement.
   */
  const watchView = useWatchCompare({
    file: shownFile, source: shownRecord?.source ?? null, track: gpx.track, settled: gpx.analysis.settled, profile,
    referenceSpeedMs: gpx.referenceSpeedMs, threshold: activeThreshold, heartOrigin, chartSmoothingS: CHART_SPEED_SMOOTHING_S,
    charts: [{ zoom, axis: trackDist }], highlight,
  });
  const watched = watchView?.result ?? null;
  const watchedCurves = watched?.curves ?? null;
  /** Cadrage demandé par « Voir sur la carte » d'une répétition, tant qu'elle est montrée. */
  const [lapFocus, setLapFocus] = useState<MapFocus | null>(null);
  /**
   * Répétition montrée sur la carte. `reveal` : la carte se cadre dessus et revient à l'écran, en plein écran au
   * téléphone droit, où elle est loin au-dessus ; tourné, elle est déjà à côté des panneaux.
   */
  const showLap = (key: string | null, reveal: boolean) => {
    setSelectedLap(key);
    if (key === null || !reveal) {
      setLapFocus(null);
      return;
    }
    const [series, rep] = key.split('-').map(Number);
    const path = intervals.views[series]?.reps.find((r) => r.rep === rep)?.work.path ?? [];
    const bounds = trackBounds(path.map(([lat, lon]) => ({ lat, lon })));
    setLapFocus(bounds && { bounds });
    if (narrow && !landscape) setMapExpanded(true);
    else zoomOnMap.scrollToMap();
  };

  /**
   * Lignes des graphes de « graphiques » et de « zones de pente », sur la plage
   * zoomée : calculées seulement quand l'un d'eux est ouvert, dans son panneau
   * ou sous la carte en plein écran.
   */
  const chartRowsNeeded = open.graphiques || open.zones
    || zoomOnMap.companionPanel === 'graphiques' || zoomOnMap.companionPanel === 'zones';
  /** Lignes d'une plage, gardées pour la dernière (`lastByRange`) : « graphiques », « zones » et le plein écran les partagent. */
  const chartDataAt = useMemo(
    () => lastByRange((view): TrackChartRow[] => (chartRowsNeeded
      ? trackChartRows({
          pointCount: gpx.track.length, dist: trackDist, view, speedMs: chartSpeed, altitude: elevation.gradeEleM,
          hasElevation: Boolean(stats?.hasElevation), grades, speedUnit, distanceUnit, inverse, heartRate: heart.smoothed,
          cadence: cadencePresent ? cadence!.smoothed : null, alongside: watchedCurves ? [watchedCurves.speedMs, watchedCurves.bpm] : undefined,
        })
      : [])),
    [chartRowsNeeded, gpx.track, trackDist, chartSpeed, elevation, stats, grades, speedUnit, distanceUnit, inverse, heart.smoothed, cadence, cadencePresent, watchedCurves]
  );
  /**
   * Les graphes ont des lignes, quelle que soit la plage : au moins deux points, la plage zoomée en garde toujours deux
   * (`visibleIndexRange` prend un voisin de chaque côté). Lu hors des blocs du zoom : les panneaux ne dépendent pas de la plage.
   */
  const chartRowsShown = chartRowsNeeded && gpx.track.length > 1 && trackDist.length > 1;
  /** Rappel de l'onglet « cardio », stable : le panneau, mémoïsé, ne se redessine pas au zoom d'un autre graphe. */
  const { show: showZoomOnMap } = zoomOnMap;
  const showCardioOnMap = useCallback(() => showZoomOnMap('cardio'), [showZoomOnMap]);
  /** Dérive et nuage FC / vitesse de l'onglet « cardio » : vitesse des graphes, temps en mouvement. */
  const heartEfficiency = useMemo((): HeartRateEfficiency => ({ speedsMs: chartSpeed, active: activityMask, speedUnit }), [chartSpeed, activityMask, speedUnit]);

  /** Arrêts du dégradé de pente, sur l'étendue des lignes qui portent une altitude (celle de l'aire tracée). */
  const gradeStopsAt = useMemo(
    () => lastByRange((view) => gradeGradientStops(chartDataAt(view).filter((row) => row.altitude !== null), gradeRange)),
    [chartDataAt, gradeRange]
  );
  /** Profil compact de l'onglet « général » : sa plage zoomée, au plus `PROFILE_MAX_POINTS` lignes. */
  const profileRowsAt = useMemo(() => lastByRange((view): ElevationProfileRow[] => {
    if (!open.general || !stats?.hasElevation || gpx.track.length < 2) return [];
    const [first, last] = visibleIndexRange(trackDist, view);
    return sampledIndices(first, last, PROFILE_MAX_POINTS, elevation.gradeEleM).map((i) => {
      const altitude = elevation.gradeEleM[i];
      return {
        index: i,
        dist: toFixedNumber(trackDist[i], 3),
        altitude: isFinite(altitude) ? Math.round(altitude) : null,
        grade: isFinite(grades[i]) ? grades[i] : null,
      };
    });
  }), [open.general, stats, gpx.track, elevation, trackDist, grades]);
  /** Le profil a des lignes, quelle que soit la plage (deux points au moins). */
  const profileShown = open.general && Boolean(stats?.hasElevation) && gpx.track.length > 1 && trackDist.length > 1;
  const profileStopsAt = useMemo(
    () => lastByRange((view) => gradeGradientStops(profileRowsAt(view).filter((row) => row.altitude !== null), gradeRange)),
    [profileRowsAt, gradeRange]
  );
  const gradientId = useId();
  const profileGradientId = `${gradientId}-profil`;
  const zonesGradientId = `${gradientId}-zones`;

  /** Traits de la trace colorée par la vitesse, mémorisés : le survol d'un graphe ne les redessine pas (`TrackSegmentsLayer`). */
  const treatment = sportTreatment(sport);
  const mapSegments = useMemo(
    (): TrackSegment[] => trackColorSegments(gpx.track, treatment, { minMs: range.minMs, maxMs: range.maxMs }),
    [gpx.track, treatment, range.minMs, range.maxMs]
  );

  const mapBounds = useMemo(() => trackBounds(gpx.track), [gpx.track]);

  /** Chiffres de l'onglet « général », proposés aussi pour l'image de partage. */
  const generalStats: ShareStat[] = stats ? [
    { key: 'distance', label: 'Distance', value: formatDistance(stats.distanceM, distanceUnit) },
    { key: 'activeDistance', label: 'Distance en mouvement', value: formatDistance(stats.activeDistanceM, distanceUnit) },
    { key: 'totalTime', label: 'Temps de parcours', value: stats.totalTime },
    { key: 'activeTime', label: `Temps en mouvement (${commaDecimal(stats.activeRatio)} %)`, value: stats.activeTime },
    { key: 'movingAverage', label: 'Moyenne en mouvement', value: formatLandSpeed(positiveSpeed(stats.activeAvgSpeedMs), speedUnit, distanceUnit) },
    { key: 'overallAverage', label: 'Moyenne sur le temps total', value: formatLandSpeed(positiveSpeed(stats.avgSpeedMs), speedUnit, distanceUnit) },
    { key: 'elevationGain', label: 'Dénivelé', value: stats.hasElevation ? `+${stats.elevationGain} / -${stats.elevationLoss} m` : '—' },
    { key: 'altitude', label: 'Altitude', value: stats.hasElevation ? `${stats.elevationMin} à ${stats.elevationMax} m` : '—' },
    ...(heart.present && heart.stats ? [{ key: 'heartRate', label: 'FC moyenne', value: `${Math.round(heart.stats.avgBpm)} bpm` }] : []),
    // Cadence à pied (05/11), sous la clé du résumé (`summaryShareStats`).
    ...(cadenceAnalysis ? [{ key: 'cadence', label: 'Cadence', value: `${Math.round(cadenceAnalysis.averageSpm)} pas/min` }] : []),
    // Lignes ajoutées le 05/11 (lot 145), les mêmes que celles du résumé d'une fiche.
    ...shareExtraStats(model.treatment, {
      best1kmS: (() => { const s = overviewTops?.d1km?.[0]?.speed ?? null; return s !== null && s > 0 ? 1000 / s : null; })(),
      best5minMs: overviewTops?.t5min?.[0]?.speed ?? null,
      avgPowerW: energy?.avgPowerW ?? null,
      rating: draft.edits.notes.rating,
    }, { foil: false, units: { speed: speedUnit, distance: distanceUnit } }),
  ] : [];

  // Puissance moyenne (vélo) recopiée dans le résumé de la fiche, pour l'image de partage d'une session dont
  // l'analyse n'est pas ouverte ; pas pendant un brouillon (poids du vélo non enregistré), ni sans poids.
  const avgPowerW = model.treatment === 'velo' ? energy?.avgPowerW ?? null : null;
  const powerFile = shownFile !== null && gpx.fileName === shownFile && !draft.dirty ? shownFile : null;
  useEffect(() => {
    if (powerFile === null || model.treatment !== 'velo' || energy === null) return;
    updateSessionRecord(powerFile, { avgPowerW: avgPowerW === null ? null : Math.round(avgPowerW) });
  }, [powerFile, model.treatment, energy, avgPowerW]);

  /**
   * Chiffres de l'onglet « général » (22/10) : l'essentiel, le détail restant dans « avancé ».
   * L'image de partage garde la liste entière (`generalStats`).
   */
  const energyTotal = model.treatment === 'velo' ? energy?.stats.find((stat) => stat.key === 'total' && stat.value !== '—') ?? null : null;
  const overviewStats: ShareStat[] = stats ? [
    { key: 'distance', label: 'Distance', value: formatDistance(stats.distanceM, distanceUnit) },
    { key: 'totalTime', label: 'Temps de parcours', value: stats.totalTime },
    { key: 'activeTime', label: `Temps en mouvement (${commaDecimal(stats.activeRatio)} %)`, value: stats.activeTime },
    { key: 'movingAverage', label: 'Moyenne en mouvement', value: formatLandSpeed(positiveSpeed(stats.activeAvgSpeedMs), speedUnit, distanceUnit) },
    { key: 'elevationGain', label: 'Dénivelé', value: stats.hasElevation ? `+${stats.elevationGain} / -${stats.elevationLoss} m` : '—' },
    ...overviewTargets.map((target) => {
      const top = overviewTops?.[target.key]?.[0];
      return {
        key: `top-${target.key}`,
        label: `${target.kind === 'time' ? 'Meilleures' : 'Meilleur'} ${target.label}`,
        value: top && top.speed !== null ? formatLandSpeed(top.speed, speedUnit, distanceUnit) : '—',
      };
    }),
    ...(heart.present && heart.stats ? [{ key: 'heartRate', label: 'FC moyenne', value: `${Math.round(heart.stats.avgBpm)} bpm` }] : []),
    ...(cadenceAnalysis ? [{ key: 'cadence', label: 'Cadence moyenne', value: `${Math.round(cadenceAnalysis.averageSpm)} pas/min` }] : []),
    ...(energyTotal ? [{ key: 'energy', label: 'Dépense totale', value: energyTotal.value }] : []),
  ] : [];
  /**
   * Tuile de « général » reliée à son onglet (lot 234) : la toucher l'ouvre, la retoucher le ferme ; meilleurs
   * segments, dénivelé, FC, cadence et dépense ; onglet non montré pour la session : un simple bloc.
   */
  const generalLinkOf = (statKey: string): TileLink | null => {
    const tab = tileTab([LAND_TILE_TABS], statKey, sections);
    return tab && { tabLabel: tab.label, open: open[tab.key], onToggle: () => toggleFromGeneral(tab.key) };
  };


  /** Point de trace le plus proche d'un instant : relie la courbe d'un saut à la carte. */
  const trackIndexAt = useCallback((ms: number): number => nearestIndexAtTime(gpx.track, ms), [gpx.track]);


  /** Lectures des graphes sur la distance, au point survolé. */
  const { distanceAt, graphValue, graphReadout } = landGraphReaders({
    trackDist, chartSpeed, altitudes: elevation.gradeEleM, hasElevation: stats?.hasElevation === true, grades, hrSmoothed: heart.smoothed,
    cadenceSmoothed: cadence?.smoothed ?? null, speedUnit, distanceUnit, inverse,
  });
  /** Lecture de l'altitude seule : profil de « général » et « zones de pente ». */
  const readAltitude = (view: XRange | null) => graphReadout(['altitude'], view);

  /** Traits des repères sur les graphes, en abscisse de distance, sur l'axe vertical nommé. */
  const markLines = (yAxisId?: string) =>
    markReferenceLines(marks.located, (m) => toDisplayDistance(m.distanceM, distanceUnit), shownMark, yAxisId);

  /** Sous le graphe d'altitude : légende de la pente et « Voir sur la carte ». */
  const gradeLegend = stats?.hasElevation ? (
    <GradeLegendRow label="Altitude colorée par la pente, montée ou descente :" gradeRange={gradeRange} onMap={gradeOnMap}
      onToggleMap={watched ? undefined : toggleGradeOnMap} />
  ) : null;

  /** D'où vient l'altitude affichée. */
  const elevationSource = gpx.track.length > 1 ? <ElevationSource terrain={terrainElevation} /> : null;

  /** « +carte » des graphes de « graphiques ». */
  const showGraphsOnMap = () => zoomOnMap.show('graphiques');

  /** « Montre » allumé : ce qui s'ajoute aux graphes de vitesse et de cœur (courbe, écarts, lecture à deux valeurs). */
  const watchedCharts = watched && watchCharts({
    result: watched, gap: watchView?.gap ?? null, track: gpx.track, maxGapS: profile.maxGapS, axis: trackDist, atLabel: distanceAt, units: shownUnits,
    speedMs: chartSpeed, bpm: heart.smoothed,
  });

  /** Graphes de l'onglet « graphiques » que la session peut montrer, dans l'ordre de la pile. */
  const graphCharts = landGraphCharts({
    value: graphValue, speedUnit, distanceUnit, inverse, hasElevation: stats?.hasElevation === true, heartPresent: heart.present, cadencePresent,
    hrZones, hrZoneLines, watchedCharts, markLines, gradeLegend, syncId: page.storageId, onShowOnMap: showGraphsOnMap,
  });
  /** Un seul graphe (ni altitude ni FC) : pas de repli, il reste montré. */
  const graphFoldable = graphCharts.length > 1;
  const shownGraphs = shownCharts(graphCharts, graphFolds.open);
  const graphShown = (key: GraphFold) => shownGraphs.some((c) => c.key === key);
  /** « Montre » allumé : graphes séparés, deux courbes chacun suffisent ; le choix de l'utilisateur revient à l'extinction. */
  const shownChartMode: ChartMode = watched ? 'separate' : chartMode;

  /**
   * Pile des graphes de « graphiques », Séparés ou Superposés, replis
   * compris : dans le panneau, et sous la carte en plein écran (`idSuffix`
   * y distingue leurs dégradés).
   */
  const graphStack = (idSuffix: string) => (
    <LandGraphStack charts={graphCharts} folds={graphFolds} mode={shownChartMode} zoom={zoom} rowsAt={chartDataAt} stopsAt={gradeStopsAt} trackDist={trackDist}
      distanceUnit={distanceUnit} atLabel={distanceAt} syncId={page.storageId} onShowOnMap={showGraphsOnMap} markLines={markLines} watchedCharts={watchedCharts}
      gradientId={gradientId} idSuffix={idSuffix} />
  );

  /** Graphe de l'onglet énergie, dans le panneau et sous la carte en plein écran ; `null` sans lignes. */
  const energyChart = energy && energyRows.shown ? (
    <EnergyChart energy={energy} chart={energyRows} mode={energyMode} zoom={energyZoom} minutes={trackMinutes} track={gpx.track} grades={grades}
      speedUnit={speedUnit} distanceUnit={distanceUnit} onShowOnMap={() => zoomOnMap.show('energie')} />
  ) : null;

  /** Graphe d'altitude de l'onglet « zones de pente », et sa légende, à la plage de `z` (`ZoomView`). */
  const zonesAltitude = (z: ChartZoom, idSuffix: string) => (
    <ZonesAltitude view={{ z, rows: chartDataAt(z.view), stops: gradeStopsAt(z.view) }} gradientId={`${zonesGradientId}${idSuffix}`}
      distanceUnit={distanceUnit} syncId={page.storageId} onShowOnMap={() => zoomOnMap.show('zones')} markLines={markLines} gradeLegend={gradeLegend} />
  );

  /** Profil d'altitude de « général », dans son panneau ou sous la carte en plein écran (`gradientSuffix`). */
  const generalProfile = (gradientSuffix: string) => (
    <LandProfile zoom={profileZoom} rowsAt={profileRowsAt} stopsAt={profileStopsAt} gradientId={`${profileGradientId}${gradientSuffix}`}
      distanceSymbol={DISTANCE_UNIT_SYMBOL[distanceUnit]} readAt={readAltitude} onShowOnMap={() => zoomOnMap.show('general')} />
  );

  /** Graphes sous la carte en plein écran, ceux de l'onglet d'où vient « +carte » ; `null` : la carte seule. */
  const companionCharts = (panel: LandTab | null): ReactNode => {
    switch (panel) {
      case 'general':
        return profileShown ? generalProfile('-plein') : null;
      case 'graphiques':
        return graphStack('-plein');
      case 'zones':
        return (
          <ZoomView zoom={zoom}>
            {(z) => (
              <>
                <HoverReadout line read={readAltitude(z.view)} label="Altitude" color={ALTITUDE_COLOR} />
                {zonesAltitude(z, '-plein')}
              </>
            )}
          </ZoomView>
        );
      case 'energie':
        return energyChart;
      case 'cardio':
        return <CardioCompanion minutes={trackMinutes} heart={heart} zoom={cardioZoom} zones={hrZones} zoneLines={hrZoneLines} onShowOnMap={() => zoomOnMap.show('cardio')} style={chartBox(CHART_HEIGHT_PX)} />;
      case 'test':
        return sessionTest ? (
          <FitnessTestCurves track={gpx.track} test={sessionTest} minutes={trackMinutes} speedsMs={chartSpeed} hrSmoothed={heart.smoothed}
            speedUnit={speedUnit} zoom={testZoom} 
            onShowOnMap={() => zoomOnMap.show('test')} />
        ) : null;
      default:
        return null;
    }
  };

  /** Couches de la carte, partagées par la carte compacte et sa vue agrandie (tap, écran étroit). */
  const mapLayers = (
    <AnalysisBaseLayers family={family} file={sessionFile} track={gpx.track} zonePaths={hrZone.paths} zonePathsKey={hrZone.selectedZone}
      zoomPath={zoomOnMap.path} marks={marks.located} shownMark={shownMark}>
      {/* Pente : ses tronçons colorés sur le même canevas que la vitesse, pas en milliers de traits SVG (27/10). */}
      {watched ? <WatchTraceLayers track={gpx.track} comparison={watched.comparison} gap={watchView?.gap ?? null} family={family} />
        : surfaceMapPaths ? <SurfaceLayer paths={surfaceMapPaths} /> : <TrackSegmentsLayer segments={gradeMapPaths ?? mapSegments} weight={5} family={family} />}
      <TrackArrows track={gpx.track} />
      {/* Surbrillances : une seule à la fois (`useMapHighlight`), leur ordre ne se voit pas. */}
      {zonePaths.map((path, idx) => (
        <HighlightPath key={`zone-${selectedZone}-${idx}`} positions={path} color={HIGHLIGHT_SHOWN_COLOR} />
      ))}
      {cadencePaths.map((path, idx) => (
        <HighlightPath key={`cadence-${selectedCadenceBand}-${idx}`} positions={path} color={HIGHLIGHT_SHOWN_COLOR} />
      ))}
      {selectedSurface && surfaces.paths && <SurfaceHighlight paths={surfaces.paths} category={selectedSurface} />}
      {intervals.lapPath.length > 1 && (
        <HighlightPath key={`fractionne-${selectedLap}`} positions={intervals.lapPath} color={HIGHLIGHT_SHOWN_COLOR} />
      )}
      <TopsHighlight tops={tops} selected={selectedTop} />
      {jumpsVisible && <JumpMapLayer track={gpx.track} jumps={jumps.jumps} shownJump={jumps.shownJump} podiumShown={jumps.podiumShown} />}
    </AnalysisBaseLayers>
  );

  return (
    <AnalysisShell title={isTestSport(profile.id) ? 'Analyse test' : page.title} family={family} backLabel={page.backLabel} file={gpx.fileName} frameColor={activity.color}
      share={{ segments: mapSegments, legend: gpx.track.length > 0 ? speedShareLegend(range, speedUnit, distanceUnit) : null, stats: generalStats }} error={sessionError} draft={draft} loadError={gpx.error}
      empty={!stats && !gpx.error && requestedFile === null}
      reading={reading}
      map={{
        panelId: panelId('carte'),
        expanded: mapExpanded,
        onExpandedChange: setMapExpanded,
        focus: zoomOnMap.focus ?? (selectedLap !== null ? lapFocus : null),
        companion: companionCharts(zoomOnMap.companionPanel),
        sessionKey: gpx.sessionKey,
        bounds: mapBounds,
        layers: mapLayers,
        defaultHeight: 480,
        legend: gpx.track.length === 0 || surfaceMapPaths ? null
          : gradeMapPaths ? <GradeGradientLegend range={gradeRange} />
            : <SpeedGradientLegend unit={speedUnit} distanceUnit={distanceUnit} range={range} slowLabel={model.slowLabel} />,
      }}
      watch={{ view: watchView, units: shownUnits }}
      // Onglets sous la carte, et leurs panneaux deux par ligne sur ordinateur (`docs/MISE_EN_PAGE.md`).
      tabs={stats ? {
        sections, open, onToggle: toggle, onCloseAll: closeAll, onOpenAll: openAll, advanced, accent: page.accent, panels: (
          <>
            {open.general && (
              <ResizablePanel id={panelId('general')} anchorId={tabAnchorId('general')} style={ANALYSIS_PANEL_STYLE}>
                <PanelHeading label="Général" extra={<SessionDate track={gpx.track} />} open={open.general} onToggle={toggleOf('general')} />
                <SessionHighlightLine file={shownFile} />
                <GeneralStats stats={overviewStats} linkOf={generalLinkOf} notes={watched && watchTileNotes(watched.comparison, watched.wristM, shownUnits)} />
                {profileShown && generalProfile('')}
                {!stats.hasElevation && (
                  <div className="ui-danger-text ui-text-s">Le fichier ne porte pas d'altitude sur assez de points : pas de dénivelé ni de zones de pente.</div>
                )}
                <SessionMarksList view={marks} distanceUnit={distanceUnit} shownMs={shownMark} accent={page.accent}
                  onShow={(ms) => highlight.show('general', ms === null ? null : String(ms))} />
              </ResizablePanel>
            )}

            {open.fractionne && hasIntervals && profile.intervals && (intervals.views.length > 0 || intervals.emptyText !== null) && (
              <IntervalAnalysis
                series={intervals.views}
                stepS={profile.intervals.profileStepS}
                launchFraction={profile.intervals.launchFraction}
                minRepShare={profile.intervals.minRepShare}
                trendTolerance={profile.intervals.trendTolerance}
                targetTolerance={profile.intervals.targetTolerance}
                targetRangeMs={profile.intervals.targetRangeMs}
                samplingS={gpx.samplingS}
                units={shownUnits}
                panelId={panelId}
                open={open.fractionne}
                onToggle={toggleOf('fractionne')}
                selectedLap={selectedLap}
                onSelectLap={showLap}
                onTarget={intervals.setTarget}
                emptyText={intervals.emptyText}
                sessionKey={gpx.sessionKey} />
            )}

            {open.test && isTestSport(profile.id) && (sessionTest ? (
              <ResizablePanel id={panelId('test')} anchorId={tabAnchorId('test')} style={ANALYSIS_PANEL_STYLE}>
                <FitnessTestPanel track={gpx.track} test={sessionTest} minutes={trackMinutes} speedsMs={chartSpeed} hrSmoothed={heart.smoothed}
                  speedUnit={speedUnit} grades={grades} profileHrMax={runner.hrMax} onRetainHrMax={(bpm) => retainHr('hrMax', bpm, { kind: 'test', atMs: sessionTest.startMs })}
                  hrFromWatch={heartOrigin === 'montre'} zoom={testZoom}
                  onShowOnMap={() => zoomOnMap.show('test')} open={open.test} onToggle={toggleOf('test')} />
              </ResizablePanel>
            ) : (
              <EmptyTabPanel id={panelId('test.vide')} anchorId={tabAnchorId('test')} label="Test" open={open.test} onToggle={toggleOf('test')}>
                Cette session n'a pas de test guidé dans sa fiche : un test se lance depuis Entraînement › Tests, et ses résultats arrivent ici.
              </EmptyTabPanel>
            ))}

            {open.tops && tops && (
              <ResizablePanel id={panelId('tops')} anchorId={tabAnchorId('tops')} style={ANALYSIS_PANEL_STYLE}>
                <TopsPanel targets={profile.topTargets} tops={tops} unit={topUnit} selected={selectedTop} onSelect={setSelectedTop}
                  accent={page.accent} open={open.tops} onToggle={toggleOf('tops')}>
                  {splits && <KilometerSplitsTable splits={splits} speedUnit={speedUnit} distanceUnit={distanceUnit} />}
                </TopsPanel>
              </ResizablePanel>
            )}

            {open.graphiques && chartRowsShown && (
              <LandGraphsPanel panelId={panelId} open={open.graphiques} onToggle={toggleOf('graphiques')} accent={page.accent} mode={chartMode} onMode={setChartMode}
                watched={watched !== null} inverse={inverse} foldable={graphFoldable} narrow={narrow} stack={graphStack('')}
                source={(!stats.hasElevation || graphShown('altitude')) && elevationSource} />
            )}

            {open.cardio && heart.present && (
              <CardioTab id={panelId('cardio')} anchorId={tabAnchorId('cardio')} track={gpx.track} minutes={trackMinutes} heart={heart} params={profile.heartRate} hrEnergy={profile.hrEnergy} zones={hrZones} runner={runner}
                onRetainHrMax={retainSessionHrMax} zone={hrZone}
                efficiency={heartEfficiency} zoneLines={zoneLinesChoice}
                zoom={cardioZoom} onShowOnMap={showCardioOnMap}
                open={open.cardio} onToggle={toggleOf('cardio')} />
            )}

            {open.cadence && cadenceAnalysis && (
              <ResizablePanel id={panelId('cadence')} anchorId={tabAnchorId('cadence')} style={ANALYSIS_PANEL_STYLE}>
                <CadencePanel analysis={cadenceAnalysis} speedUnit={speedUnit} distanceUnit={distanceUnit} selectedBand={selectedCadenceBand} onSelectBand={setSelectedCadenceBand}
                  storagePrefix={page.storageId} open={open.cadence} onToggle={toggleOf('cadence')} />
              </ResizablePanel>
            )}

            {open.surface && (
              <LandSurfacePanel panelId={panelId} open={open.surface} onToggle={toggleOf('surface')} surfaces={surfaces} distanceUnit={distanceUnit}
                onMap={surfaceOnMap} onToggleMap={watched ? undefined : toggleSurfaceOnMap} selected={selectedSurface} onSelect={setSelectedSurface} />
            )}

            {open.energie && energy && (
              <EnergyPanel panelId={panelId} open={open.energie} onToggle={toggleOf('energie')} model={model} energy={energy} hasElevation={stats.hasElevation}
                accent={page.accent} mode={energyMode} onMode={setEnergyMode} folds={energyFold} track={gpx.track} heart={heart} gapS={profile.heartRate.gapS}
                trimpBase={trimpBase} chart={energyChart} />
            )}

            {open.zones && (
              <GradeZonesPanel panelId={panelId} open={open.zones} onToggle={toggleOf('zones')} title={model.zonesTitle} zones={zoneStats} ungradedS={ungradedS}
                halfWindowM={profile.grade.halfWindowM} speedUnit={speedUnit} distanceUnit={distanceUnit} hasElevation={stats.hasElevation}
                terrain={terrainElevation} folds={zonesFold} selected={selectedZone} onSelect={setSelectedZone}
                chart={chartRowsShown ? { zoom, readAt: readAltitude, altitude: (z) => zonesAltitude(z, '') } : null} source={elevationSource} />
            )}

            {open.sauts && jumpsVisible && (
              <JumpsPanel
                anchorId={tabAnchorId('sauts')}
                status={jumps.status}
                error={jumps.error}
                jumps={jumps.jumps}
                hiddenCount={jumps.hiddenCount}
                minHeightM={jumps.minHeightM}
                thresholdLabel={formatLandSpeed(thresholdMs, editSpeedUnit(speedUnit), distanceUnit)}
                speedUnit={speedUnit}
                distanceUnit={distanceUnit}
                open={open.sauts}
                onToggle={toggleOf('sauts')}
                shownJump={jumps.shownJump}
                onShowJump={jumps.showJump}
                podiumShown={jumps.podiumShown}
                onTogglePodium={jumps.togglePodium}
                trackIndexAt={trackIndexAt}
                panelPrefix={page.storageId}
                accent={page.accent}
                sailing={false}
              />
            )}

            {stats && open.notes && (
              <NotesTab id={panelId('notes')} anchorId={tabAnchorId('notes')} draft={draft} family={family} conditions="libre"
                gearFields={gearFieldsFor(gearLabels)} gearGroups={gearGroups} activityId={activity.id} open={open.notes} onToggle={toggleOf('notes')} />
            )}

            {stats && open.reglages && (
              <LandSettingsPanel panelId={panelId} open={open.reglages} onToggle={toggleOf('reglages')} draft={draft} family={family} treatment={model.treatment}
                hasDeviceSpeed={gpx.hasDeviceSpeed} deviceSpeedUnit={gpx.deviceSpeedUnit} weightKg={runner.weightKg} activities={allActivities} activity={activity}
                sessionFile={sessionFile} onChangeActivity={(next) => changeSessionActivity(sessionFile, next)} terrain={terrainElevation}
                bikeType={bikeType} activityBikeKg={activityBikeKg} carriedLoadKg={carriedLoadKg} hasTrack={gpx.track.length > 0} speedUnit={speedUnit}
                colorRange={range} detected={intervals.detected} />
            )}
          </>
        ),
      } : null} />
  );
}

export default LandModule;
