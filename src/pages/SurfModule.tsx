import { memo, useCallback, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { toFixedNumber } from '../core/basics';
import AnalysisBaseLayers from '../components/AnalysisBaseLayers';
import './analysisMobile.css';
import { ReferenceArea } from 'recharts';
import Swatch from '../components/ui/Swatch';
import SessionActivityField from '../components/SessionActivityField';
import SessionSettingsHeader from '../components/SessionSettingsHeader';
import CardioTab from '../components/CardioTab';
import NotesTab from '../components/NotesTab';
import FoilPumpingFields from '../components/FoilPumpingFields';
import { GraphFoldHead } from '../components/ChartFold';
import { HoverReadout, type Readout } from '../components/ChartReadout';
import { HEART_RATE_COLOR } from '../components/heartRateColors';
import { ANALYSIS_MAP_ANCHOR } from '../components/AnalysisMap';
import { SessionMarksList } from '../components/SessionMarks';
import { markReferenceLines } from '../components/markReferenceLines';
import { HelpText } from '../components/Help';
import PanelTitle, { PanelHeading, SessionDate } from '../components/PanelTitle';
import ResizablePanel from '../components/ResizablePanel';
import { gearFieldsFor } from '../components/gearFields';
import GeneralStats, { type TileLink } from '../components/GeneralStats';
import { speedShareLegend, type ShareStat } from '../core/shareImage';
import SpeedGradientLegend from '../components/SpeedGradientLegend';
import SessionThresholdField from '../components/SessionThresholdField';
import { SessionColorRangeField } from '../components/SpeedRangeEditor';
import TrackSpanLayer, { type TrackSpanShown } from '../components/TrackSpanLayer';
import PeakZoneLayer from '../components/PeakZoneLayer';
import WaveSenseLayer from '../components/WaveSenseLayer';
import Pane from '../components/map/Pane';
import { pumpingHighlightSpans } from '../components/pumpingHighlight';
import { FlightsPanel, PumpingPanel, type FlightColumn } from '../components/FlightPumpingPanel';
import TopsPanel, { TopsHighlight } from '../components/TopsPanel';
import HeartRateChart from '../components/HeartRateChart';
import { CardioCompanion } from '../components/HeartRatePanel';
import { heartRateReadout, speedReadout } from '../components/chartReadouts';
import { useAnalysisHeart, useHeartRateZoneHighlight } from '../hooks/useAnalysisHeart';
import TrackArrows from '../components/TrackArrows';
import TrackSegmentsLayer, { type TrackSegment } from '../components/TrackSegmentsLayer';
import TrackChart, { type TrackSeries } from '../components/TrackChart';
import { zoomHint } from '../components/zoomHint';
import { HIGHLIGHT_PODIUM_COLORS, HIGHLIGHT_SHOWN_COLOR, WAVE_DEPART_COLOR } from '../components/highlightColors';
import { ANALYSIS_PANEL_STYLE, PANEL_BLOCK_STYLE } from '../components/styles';
import Button from '../components/ui/Button';
import { SURF_TABS, SURF_TILE_TABS, tabAnchorId, tabDefaults, tileTab, type SurfTab } from '../core/analysisTabs';
import { lastByRange, sampledIndicesKeeping, visibleIndexRange } from '../core/chartZoom';
import { CHART_MAX_POINTS, trackBounds } from '../core/displayConfig';
import { defaultActiveThresholdOf, sportTreatment } from '../core/sportProfiles';
import { nearestIndexAtTime } from '../core/search';
import { markMinutes } from '../core/sessionMarks';
import { computeAllTopSegments } from '../core/topSegments';
import { effectiveSpeedRange, trackColorSegments } from '../core/trackColor';
import {
  SPEED_UNIT_LABEL, speedSourceText, formatDistance, formatDuration, formatShortDuration, formatSpeed, formatSpeedValue, formatTimeOfDay,
  fromDisplaySpeed, toDisplaySpeed, formatDecimal, orDash, type SpeedUnit
} from '../core/units';
import { useTimeChartAxis } from '../hooks/useTimeChartAxis';
import { useGpxSession } from '../hooks/useGpxSession';
import { useAnalysisSession } from '../hooks/useAnalysisSession';
import { defaultWaveThresholdOf } from '../settings/activitySettings';
import { carriedSettings, isFromWatch } from '../library/record';
import { carriedThresholdNote, sessionActivitySettings } from '../library/summaryOptions';
import { useAnalysisTabs } from '../hooks/useAnalysisTabs';
import { useExpandedAnalysisMap } from '../hooks/useExpandedAnalysisMap';
import { shownMarkOf, useSessionMarks } from '../hooks/useSessionMarks';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import { useOpenSections } from '../hooks/useOpenSections';
import { useFlightPumping, useSessionPumping, type PumpingStatus } from '../hooks/useSessionPumping';
import { useSportSettings } from '../hooks/useSportSettings';
import type { SurfFlight, SurfPhase, SurfReturn, SurfSpan, SurfWave } from '../surfing/surfAnalysis';
import { effectiveWaveThreshold, runSurfSession, surfProfileOf } from '../surfing/surfSession';
import { gyroWaveTurns } from '../surfing/gyroTurns';
import WaveSenseField from '../components/surf/WaveSenseField';
import WaveSenseOverlay from '../components/surf/WaveSenseOverlay';
import { waveSenseOrigin, waveSenseView } from '../components/surf/waveSenseView';
import WindCompass from '../components/WindCompass';
import StatTile from '../components/ui/StatTile';
import MapToggle from '../components/ui/MapToggle';
import SegmentedControl from '../components/ui/SegmentedControl';
import { SPEED_COLOR } from '../components/chartStyle';
import AnalysisShell from '../components/AnalysisShell';
import WatchTraceLayers from '../components/watch/WatchTraceLayers';
import { PAIR_AXIS_COLOR, PHONE_CURVE_COLOR, watchCharts } from '../components/watch/watchChartParts';
import { watchTileNotes } from '../components/watch/watchTexts';
import { useWatchCompare } from '../hooks/useWatchCompare';
import ZoomView from '../components/ZoomView';
import type { ChartZoom } from '../hooks/useChartZoom';
import { pumpingTiles, shareExtraStats } from '../library/shareStats';
import { shownHeartOrigin } from '../library/watchHeart';

/**
 * Analyse d'une session de surf (§10, point 97), selon le patron commun
 * (`docs/MISE_EN_PAGE.md`) : carte colorée par la vitesse, puis les onglets.
 * « général » porte la synthèse ; « vagues » le tableau des vagues ; « rame »
 * les remontées et le retour au pic ; « vols », sur foil seulement, les vols
 * qui relient plusieurs vagues en pompant (point 104), et à part « pumping »,
 * les séries de coups mesurées par les capteurs si la session les a ; « tops », si l'activité le coche
 * dans Réglages (paddle, kayak, downwind), les meilleurs passages sur chaque
 * durée ou distance ; « graphiques » la vitesse au fil
 * de la session, vagues en bandes ; « matériel et notes » le matériel (deux
 * champs nommés par activité dans Réglages), les conditions, l'appréciation et
 * le commentaire ; « réglages » ceux de la session. Leur liste est `SURF_TABS`
 * (`core/analysisTabs.ts`), où chaque activité choisit dans Réglages ceux qu'elle montre.
 */

const SURF_SECTION_DEFAULTS = tabDefaults(SURF_TABS);
/** Tuiles de « général » gardées côte à côte : les deux du pumping. */
const GENERAL_PAIRS: ReadonlyArray<readonly [string, string]> = [['pumpCadence', 'pumpShare']];

/** Préfixe des identifiants mémorisés (tailles des panneaux, onglets ouverts) : ne pas le renommer. */
const STORAGE_ID = 'surf';
const panelId = (name: string) => `${STORAGE_ID}.${name}`;

/**
 * Graphes de l'onglet « graphiques » dépliés : avec la FC, chacun se replie à
 * part pour ne comparer que ceux qui restent ouverts (16/10). Choix gardé sur l'appareil.
 */
const GRAPH_FOLDS_DEFAULT = { vitesse: true, fc: true };
/** Hauteur de base d'un graphe : le panneau suit le nombre de graphes dépliés. */
const CHART_HEIGHT_PX = 170;
const chartBox = (heightPx: number): CSSProperties => ({ width: '100%', flex: `1 0 ${heightPx}px`, height: `${heightPx}px`, marginTop: '4px' });
const ACCENT = 'var(--surf)';
/** Capteurs coupés pour le pumping (case décochée) : ni mesures, ni lecture en cours. */
const SENSORS_OFF: { status: PumpingStatus; error: string | null; recording: null } = { status: 'none', error: null, recording: null };

/** Couleurs de la répartition du temps (données, en dur) : glisse, rame, attente, sans signal. */
const PHASE_COLORS: Record<SurfPhase, string> = { glisse: '#1e88e5', rame: '#8d6e63', attente: '#bdbdbd', trou: '#eceff1' };
const PHASE_LABELS: Record<SurfPhase, string> = { glisse: 'sur la vague', rame: 'rame', attente: 'attente', trou: 'sans signal' };
/** Bandes des vagues et des vols sur le graphe de vitesse. */
const WAVE_BAND_COLOR = '#1e88e5';
const FLIGHT_BAND_COLOR = '#7e57c2';

/**
 * Calque de la zone du pic et du sens des vagues, au-dessus de la trace colorée (390, `TrackSegmentsLayer`), qui les
 * cachait, et sous celui des surbrillances (400).
 */
const PEAK_ZONE_PANE = { name: 'surfZonePic', style: { zIndex: 395 } };

type WaveSort = 'ordre' | 'distance' | 'vitesse' | 'duree';
const WAVE_SORT_LABEL: Record<WaveSort, string> = { ordre: 'Ordre', distance: 'Distance', vitesse: 'Vitesse', duree: 'Durée' };


const thStyle = { padding: '0.4em 0.5em', whiteSpace: 'nowrap' } as const;
const tdStyle = { padding: '0.35em 0.5em', textAlign: 'center', whiteSpace: 'nowrap' } as const;

/** « le vol 2 », « la vague 3 » : sur foil, une remontée suit un vol, ou une vague prise sans décoller. */
const rideText = ({ kind, n }: NonNullable<SurfReturn['afterRide']>): string => `${kind === 'vol' ? 'le vol' : 'la vague'} ${n}`;

/** Colonnes des vols propres au surf : vagues du vol, temps de vol hors des vagues vu par le GPS (lot 50 : ce n'est pas du pumping). */
const SURF_FLIGHT_PODIUM_COLUMNS: FlightColumn<SurfFlight>[] = [
  { header: 'Vagues', cell: (f) => f.waveCount },
  { header: 'Hors vague', cell: (f) => formatShortDuration(f.pumpS) },
];
const SURF_FLIGHT_ALL_COLUMNS: FlightColumn<SurfFlight>[] = [{ header: 'Vagues', cell: (f) => f.waveCount }];

/** Bouton « Voir » d'une ligne de tableau : montre ou masque son passage sur la carte. */
const ShowButton = ({ shown, onClick, disabled }: { shown: boolean; onClick: () => void; disabled?: boolean }) => (
  <MapToggle shown={shown} disabled={disabled} color={ACCENT} onClick={onClick} />
);

/** Une ligne du graphe : `index` renvoie au point de trace d'origine. */
/** Curseur commun aux graphes de vitesse et de FC (Q38) : ils lisent les mêmes lignes. */
const SURF_SYNC_ID = 'surf';
/** Graphes mémoïsés : sans changement de leurs props, un clic d'onglet ou un tri ne refait pas le dessin Recharts. */
const MemoTrackChart = memo(TrackChart) as typeof TrackChart;
const MemoHeartRateChart = memo(HeartRateChart) as typeof HeartRateChart;
const CHART_STYLE = chartBox(CHART_HEIGHT_PX);
const FILL_STYLE: CSSProperties = { width: '100%', flex: 1, minHeight: 0 };
/** Vitesse, puis sa montée pendant le départ de chaque vague, tracée par-dessus en orange. */
const SPEED_SERIES: TrackSeries<ChartRow>[] = [
  { kind: 'line', key: 'speed', name: 'Vitesse', color: SPEED_COLOR, width: 1.5, activeDotR: 4 },
  { kind: 'line', key: 'depart', name: 'Départ', color: WAVE_DEPART_COLOR, width: 2.5, activeDotR: false },
];

/** Vitesse d'une ligne du graphe, dans l'unité de l'activité. */
const chartSpeed = (ms: number, unit: SpeedUnit): number => toFixedNumber(toDisplaySpeed(ms, unit), 2);

/** Index de `extra` ajoutés aux index croissants `indices`, sans doublon, dans l'ordre. */
const withIndices = (indices: number[], extra: number[]): number[] =>
  extra.length === 0 ? indices : [...new Set([...indices, ...extra])].sort((a, b) => a - b);

interface ChartRow {
  index: number;
  /** Temps écoulé depuis le départ, en minutes : l'axe et son zoom. */
  minutes: number;
  speed: number;
  /** Vitesse affichée pendant le départ d'une vague, `null` ailleurs. */
  depart: number | null;
  speedMs: number;
  /** FC lissée, `null` là où elle manque. */
  hr: number | null;
}

function SurfModule() {
  const {
    activity, setActivity, profile, thresholdOverride, speedUnit, distanceUnit, speedRange, defaultSpeedRange, foil: activityFoil,
    pumping: activityPumping, gearLabels, gearGroups, hrOffsetBpm,
  } = useSportSettings('surf');
  const gpx = useGpxSession({ profile });

  // Session de l'adresse et son brouillon : seuils, foil, couleurs ; écrit dans sa fiche par « Enregistrer la session ».
  const {
    sessionFile, requested: requestedFile, shownFile, error: sessionError, reading, draft, record: draftRecord, allActivities, changeActivity: changeSessionActivity,
  } = useAnalysisSession({ family: 'surf', activity, setActivity, load: gpx.loadGpxContent, loadedFile: gpx.fileName, preparing: gpx.reading });

  /** Seuil et foil de l'activité : ceux que la fiche de la session porte, sinon ceux de cet appareil (Q57). */
  const carried = sessionActivitySettings(draftRecord, { thresholdOverride: thresholdOverride ?? undefined, foil: activityFoil });
  /** Foil de la session (brouillon, puis fiche), sinon celui de l'activité. */
  const foil = draft.edits.foil ?? carried.foil ?? false;
  /** Pumping foil de la session (brouillon, puis fiche), sinon celui de l'activité ; sur foil seulement. */
  const pumping = foil && (draft.edits.pumping ?? activityPumping);
  /** Seuil de la glisse : celui de la session, sinon de l'activité, sinon le défaut, de vague ou de vol selon le foil. */
  const defaultThreshold = defaultActiveThresholdOf(profile, foil);
  const sessionDefaultThreshold = carried.thresholdOverride ?? defaultThreshold;
  const threshold = draft.edits.activeThreshold ?? sessionDefaultThreshold;
  const surfProfile = surfProfileOf(profile);
  /** Seuil de vague en foil : celui de la session, sinon du pré-réglage de l'activité, sinon du calcul (`null`). */
  const activityWaveThreshold = defaultWaveThresholdOf(activity);
  const chosenWaveThreshold = draft.edits.waveThreshold ?? activityWaveThreshold;
  const waveThreshold = surfProfile ? effectiveWaveThreshold(surfProfile.surf, chosenWaveThreshold) : 0;

  // Onglets de l'activité, rangée « avancé », surbrillance unique de la carte, point survolé effacé à chaque session.
  const { open, toggle, toggleOf, closeAll, openAll, toggleFromGeneral, advanced, shown, highlight } = useAnalysisTabs({
    tabs: SURF_TABS, defaults: SURF_SECTION_DEFAULTS, activity, sessionKey: gpx.sessionKey,
  });
  const graphFolds = useOpenSections(`${STORAGE_ID}.graphes`, GRAPH_FOLDS_DEFAULT);
  /** Appareil d'où vient la FC (lot 341). */
  const heartOrigin = shownHeartOrigin(gpx.hrFromWatch, draftRecord);
  /** FC de la session (ceinture, montre) et zones du pratiquant : l'onglet « cardio » et sa courbe sous la vitesse. */
  const { runner, retainSessionHrMax, heart, hrZones } = useAnalysisHeart(gpx.track, profile.heartRate, hrOffsetBpm, heartOrigin);
  // Pumping des vols, par les capteurs de la session : il suit les vols, donc le seuil du brouillon.
  // Capteurs lus à l'ouverture de l'onglet « vols » ou « pumping », Pumping coché, comme en voile : une capture entière pèse plusieurs Mo ;
  // et à celle de l'onglet « vagues », pour les virages du gyroscope (lot 40). Lus aussi avec « général », pour ses tuiles
  // de pumping, si l'activité montre l'onglet « pumping » (lot 234) : après le premier affichage (lecture asynchrone),
  // les tuiles arrivant quand le calcul est prêt.
  const pumpingTabChosen = useMemo(() => shown((s) => s.key === 'pumping').length > 0, [shown]);
  const sensors = useSessionPumping(
    shownFile, (pumping && (open.vols || open.pumping || (open.general && pumpingTabChosen))) || open.vagues
  );
  const pumpDetection = surfProfile?.pump ?? null;
  /** Capteurs vus du pumping : rien tant que Pumping est décoché, même lus pour les virages de l'onglet « vagues ». */
  const pumpSensors = pumping ? sensors : SENSORS_OFF;
  /** Onglet « pumping » : sur foil, pour un calcul qui le mesure, si la session a ses capteurs ; Pumping décoché, il le dit. */
  const pumpingVisible = foil && pumpDetection !== null && sensors.hasMotion;
  const sections = useMemo(
    () => shown((s) => (s.key !== 'vols' || foil) && (s.key !== 'pumping' || pumpingVisible) && (s.key !== 'cardio' || heart.present)),
    [shown, foil, pumpingVisible, heart.present]
  );
  const [waveSort, setWaveSort] = useState<WaveSort>('ordre');
  const narrow = useNarrowScreen();

  const { track, cumulative } = gpx;
  // Repères du bouton « Note » : fanions, liste de « Général », traits du graphe.
  const marks = useSessionMarks(draft, track, cumulative.cumDist);
  const shownMark = shownMarkOf(highlight);
  /** Zone cardiaque montrée sur la carte (onglet « cardio »). */
  const hrZone = useHeartRateZoneHighlight(highlight, open.cardio, heart, hrZones, track, profile.heartRate.gapS);
  const result = useMemo(
    () => (surfProfile && track.length > 1
      ? runSurfSession(track, cumulative, surfProfile, {
        threshold, foil, waveThreshold: chosenWaveThreshold, waveDirectionDeg: draft.edits.waveDirectionDeg,
      })
      : null),
    [surfProfile, track, cumulative, threshold, foil, chosenWaveThreshold, draft.edits.waveDirectionDeg]
  );
  const summary = result?.summary ?? null;
  const analysis = result?.analysis ?? null;
  /** Meilleurs segments, calculés à l'ouverture de leur onglet. */
  const tops = useMemo(
    () => (open.tops && track.length > 1
      ? computeAllTopSegments(track, cumulative, profile.topTargets, (ms) => toDisplaySpeed(ms, speedUnit), { decimals: 1, maxGapShare: profile.topMaxGapShare })
      : null),
    [open.tops, track, cumulative, profile.topTargets, profile.topMaxGapShare, speedUnit]
  );
  const topShown = highlight.shownIn('tops');
  const totalDistanceM = cumulative.cumDist[cumulative.cumDist.length - 1] ?? 0;

  /** Bornes du dégradé de couleur, en m/s : celles de la session, sinon de Réglages, sinon le défaut de l'activité. */
  const range = effectiveSpeedRange({ sessionRange: draft.edits.speedRange, activityRange: speedRange, suggested: null, fallback: defaultSpeedRange });
  const treatment = sportTreatment(activity.base);
  const mapSegments = useMemo(
    (): TrackSegment[] => trackColorSegments(track, treatment, { minMs: range.minMs, maxMs: range.maxMs }),
    [track, treatment, range.minMs, range.maxMs]
  );
  const mapBounds = useMemo(() => trackBounds(track), [track]);

  /** Chiffres de l'onglet « général », proposés aussi pour l'image de partage. */
  const generalStats: ShareStat[] = summary ? [
    { key: 'totalTime', label: 'Durée de la session', value: formatDuration(summary.totalS * 1000) },
    { key: 'waveTime', label: `Sur la vague (${summary.totalS > 0 ? formatDecimal((summary.waveS / summary.totalS) * 100, 1) : '0'} %)`, value: formatShortDuration(summary.waveS) },
    { key: 'waves', label: 'Vagues', value: `${summary.waveCount}${summary.wavesPerHour !== null && summary.waveCount > 0 ? ` (${formatDecimal(summary.wavesPerHour, 1)} / h)` : ''}` },
    { key: 'averageWave', label: 'Distance moyenne', value: orDash(summary.avgWaveDistanceM, (m) => `${Math.round(m)} m`) },
    { key: 'longestWave', label: 'Plus longue vague', value: orDash(summary.longestWaveM, (m) => `${Math.round(m)} m`) },
    { key: 'maxSpeed', label: 'Vitesse max', value: orDash(summary.maxWaveSpeedMs, (v) => formatSpeed(v, speedUnit)) },
    { key: 'waveSpeed', label: 'Moyenne sur la vague', value: orDash(summary.avgWaveSpeedMs, (v) => formatSpeed(v, speedUnit)) },
    { key: 'paddleSpeed', label: 'Vitesse de rame', value: orDash(summary.paddleSpeedMs, (v) => formatSpeed(v, speedUnit)), title: 'Moyenne en mouvement, arrêts courts exclus' },
    { key: 'return', label: 'Retour au pic (moyen)', value: orDash(summary.avgReturnS, formatShortDuration), title: "De la fin d'une vague à l'entrée dans la zone du pic" },
    ...(foil ? [
      { key: 'longestFlight', label: 'Plus long vol', value: orDash(summary.longestFlightS, formatShortDuration) },
      { key: 'flightTime', label: `Ratio de vol (${summary.totalS > 0 ? formatDecimal((summary.flightS / summary.totalS) * 100, 1) : '0'} %)`, value: formatShortDuration(summary.flightS) },
      { key: 'wavesInFlight', label: 'Vagues en un vol', value: String(summary.maxWavesInFlight ?? '—'), title: 'Le plus de vagues reliées par un même vol' },
    ] : []),
    { key: 'distance', label: 'Distance totale', value: formatDistance(totalDistanceM, distanceUnit) },
    ...(heart.present && heart.stats ? [{ key: 'heartRate', label: 'FC moyenne', value: `${Math.round(heart.stats.avgBpm)} bpm` }] : []),
    // Appréciation (05/11), comme le résumé d'une fiche.
    ...shareExtraStats('surf', { rating: draft.edits.notes.rating }),
  ] : [];

  /**
   * Chiffres de l'onglet « général » (22/10) : l'essentiel, le détail restant dans « avancé ».
   * L'image de partage garde la liste entière (`generalStats`).
   */
  const overviewKeys = [
    'totalTime', 'waves', 'waveTime', 'longestWave', 'maxSpeed', ...(foil ? ['flightTime', 'longestFlight', 'pumpCadence', 'pumpShare'] : []), 'heartRate',
  ];

  // Une seule surbrillance : une vague (son numéro) ou le podium, un vol, une remontée.
  const waveShown = highlight.shownIn('vagues');
  const flightShown = highlight.shownIn('vols');
  const pumpingShown = highlight.shownIn('pumping');
  const returnShown = highlight.shownIn('rame');
  const waves = useMemo(() => analysis?.waves ?? [], [analysis]);
  const flights = useMemo(() => analysis?.flights ?? [], [analysis]);
  const returns = useMemo(() => analysis?.returns ?? [], [analysis]);
  /** Virages du gyroscope de chaque vague (lot 40) ; absente : vague sans capture, qui garde ceux du GPS. */
  const gyroTurns = useMemo(() => {
    const byWave = new Map<SurfWave, number>();
    if (!sensors.recording || !surfProfile) return byWave;
    // Mêmes règles qu'au GPS, lues depuis le début compté : un virage ne compte que suivi d'assez de glisse, et le
    // départ n'en ajoute aucun.
    const counted = waves.map((w) => ({ startMs: w.rideStartMs, endMs: w.endMs, turnRideEndMs: w.turnRideEndMs }));
    const counts = gyroWaveTurns(sensors.recording, surfProfile.surf.gyroTurns, counted, surfProfile.surf.turnRules);
    waves.forEach((w, i) => {
      const n = counts[i];
      if (n !== null) byWave.set(w, n);
    });
    return byWave;
  }, [sensors.recording, surfProfile, waves]);

  const {
    byFlight: flightPumping, summary: pumpSummary, podium: podiumFlights, series: pumpSeriesList, seriesPodium,
  } = useFlightPumping(pumpSensors.recording, pumpDetection, track, cumulative, flights);
  /**
   * Tuiles de pumping de « général » (lot 234, hors image de partage), si l'activité montre l'onglet « pumping »,
   * Pumping coché et mesuré sur au moins un vol : décocher l'onglet les retire.
   */
  const pumpTiles = pumping && sections.some((s) => s.key === 'pumping') ? pumpingTiles(pumpSummary) : [];
  const overviewStats = overviewKeys.flatMap((key) => [...generalStats, ...pumpTiles].filter((stat) => stat.key === key));
  /** Tuile de « général » reliée à son onglet (lot 234) : la toucher l'ouvre, la retoucher le ferme ; onglet non montré : un bloc. */
  const generalLinkOf = (statKey: string): TileLink | null => {
    const tab = tileTab([SURF_TILE_TABS], statKey, sections);
    return tab && { tabLabel: tab.label, open: open[tab.key], onToggle: () => toggleFromGeneral(tab.key) };
  };
  const speedCell = (ms: number | null): string => (ms === null ? '—' : formatSpeedValue(toDisplaySpeed(ms, speedUnit), speedUnit));
  /** Colonnes « Tous les vols » du GPS, sans pumping mesuré : temps et vitesse hors des vagues (unité de l'activité). */
  const surfFlightGpsColumns: FlightColumn<SurfFlight>[] = [
    { header: 'Hors vague', cell: (f) => formatShortDuration(f.pumpS) },
    { header: `Vitesse hors vague (${SPEED_UNIT_LABEL[speedUnit]})`, cell: (f) => speedCell(f.pumpSpeedMs) },
  ];

  /** Point d'arrivée d'une remontée sur la carte : l'entrée dans la zone du pic, sinon la glisse suivante. */
  const returnEnd = useCallback(
    (r: SurfReturn): number => nearestIndexAtTime(track, r.entryMs ?? r.endMs),
    [track]
  );
  const shownSpans = useMemo((): TrackSpanShown[] => {
    const spanLabel = (kind: string, s: SurfSpan) =>
      `${kind} ${s.n} · ${formatTimeOfDay(s.startMs)} · ${formatShortDuration(s.durationS)} · ${Math.round(s.distanceM)} m · max ${formatSpeed(s.maxSpeedMs, speedUnit)}`;
    if (waveShown === 'podium') {
      return [...waves].sort((a, b) => b.distanceM - a.distanceM).slice(0, 3)
        .map((w, k) => ({ key: `vague-${w.n}`, start: w.start, end: w.end, color: HIGHLIGHT_PODIUM_COLORS[k], label: spanLabel('Vague', w) }));
    }
    if (waveShown !== null) {
      const w = waves.find((x) => String(x.n) === waveShown);
      // Vague montrée seule : son départ en orange. Pas dans le podium, dont la deuxième marche est déjà orange.
      return w ? [{
        key: `vague-${w.n}`, start: w.start, end: w.end, color: HIGHLIGHT_SHOWN_COLOR, label: spanLabel('Vague', w),
        ...(w.departS > 0 ? { lead: { end: w.rideStart, color: WAVE_DEPART_COLOR } } : {}),
      }] : [];
    }
    // Onglets « vols » et « pumping » : un vol, une série de coups, ou l'un des deux podiums (`PumpingHighlightKey`).
    const flightOrSeries = flightShown ?? pumpingShown;
    if (flightOrSeries !== null) return pumpingHighlightSpans(flightOrSeries, flights, podiumFlights, pumpSeriesList, seriesPodium, (f) => spanLabel('Vol', f));
    if (returnShown !== null) {
      const r = returns.find((x) => String(x.after) === returnShown);
      if (!r) return [];
      const start = nearestIndexAtTime(track, r.startMs);
      const label = r.afterRide === null ? 'Première sortie' : `Remontée après ${rideText(r.afterRide)}`;
      return [{ key: `remontee-${r.after}`, start, end: returnEnd(r), color: HIGHLIGHT_SHOWN_COLOR, label: `${label} · ${formatTimeOfDay(r.startMs)}` }];
    }
    return [];
  }, [waveShown, flightShown, pumpingShown, returnShown, waves, flights, podiumFlights, pumpSeriesList, seriesPodium, returns, track, returnEnd, speedUnit]);

  const sortedWaves = useMemo(() => {
    const list = [...waves];
    if (waveSort === 'distance') list.sort((a, b) => b.distanceM - a.distanceM);
    if (waveSort === 'vitesse') list.sort((a, b) => b.maxSpeedMs - a.maxSpeedMs);
    if (waveSort === 'duree') list.sort((a, b) => b.durationS - a.durationS);
    return list;
  }, [waves, waveSort]);

  // Graphe de vitesse au fil de la session, en heure du jour, zoomable.
  const timeChart = useTimeChartAxis(track, gpx.sessionKey);
  const { minutes: trackMinutes, zoom, cardioZoom } = timeChart;
  const speedSeries = useMemo(() => track.map((p) => p.smoothedSpeedMs), [track]);
  /**
   * Interrupteur « Montre » (`useWatchCompare`) : `null` sans trace de la montre, ou au téléphone. Allumé, la carte,
   * « général » et « graphiques » montrent les deux appareils (`watched`).
   */
  const watchView = useWatchCompare({
    file: shownFile, source: draftRecord?.source ?? null, track, settled: gpx.analysis.settled, profile,
    referenceSpeedMs: gpx.referenceSpeedMs, threshold, heartOrigin, charts: [{ zoom, axis: trackMinutes }], highlight,
  });
  const watched = watchView?.result ?? null;
  const watchedCurves = watched?.curves ?? null;
  const watchGap = watchView?.gap ?? null;
  const shownUnits = useMemo(() => ({ speed: speedUnit, distance: distanceUnit }), [speedUnit, distanceUnit]);
  /** Ce que la montre ajoute aux graphes : gardé tel quel d'un rendu à l'autre, ils sont mémoïsés. */
  const watchedCharts = useMemo(() => watched && watchCharts({
    result: watched, gap: watchGap, track, maxGapS: profile.maxGapS, axis: trackMinutes, atLabel: timeChart.readAt, units: shownUnits,
    speedMs: speedSeries, bpm: heart.smoothed,
  }), [watched, watchGap, track, profile.maxGapS, trackMinutes, timeChart.readAt, shownUnits, speedSeries, heart.smoothed]);
  /** Seuls chiffres de « général » qui se comparent : les autres sont ceux des vagues et des vols, que la montre n'a pas. */
  const watchNotes = useMemo(() => {
    if (!watched) return null;
    const { totalTime, heartRate } = watchTileNotes(watched.comparison, watched.wristM, shownUnits);
    return { totalTime, heartRate };
  }, [watched, shownUnits]);
  /** Points des départs des vagues sur la courbe, et leurs bornes, gardées à l'échantillonnage. */
  const departPoints = useMemo(() => {
    const inDepart = new Uint8Array(track.length);
    const bounds: number[] = [];
    for (const w of waves) {
      if (w.departS <= 0) continue;
      inDepart.fill(1, w.start, w.rideStart + 1);
      bounds.push(w.start, w.rideStart);
    }
    return { inDepart, bounds };
  }, [track.length, waves]);
  /**
   * Lignes des graphes sur une plage, au plus `CHART_MAX_POINTS` : lues dans le bloc qui suit le zoom (`ZoomView`),
   * gardées pour la dernière plage (`lastByRange`) : le panneau et la carte en plein écran ne les refont pas.
   */
  const chartDataAt = useMemo(() => lastByRange((view): ChartRow[] => {
    if (track.length === 0 || !open.graphiques) return [];
    const [first, last] = visibleIndexRange(trackMinutes, view);
    // Les extrêmes de la vitesse et de la FC restent : un pic bref de FC ne disparaît pas ; les bornes des départs aussi.
    const sampled = sampledIndicesKeeping(first, last, CHART_MAX_POINTS, [
      speedSeries, heart.smoothed, ...(watchedCurves ? [watchedCurves.speedMs, watchedCurves.bpm] : []),
    ]);
    const indices = withIndices(sampled, departPoints.bounds.filter((i) => i >= first && i <= last));
    return indices.map((i): ChartRow => {
      const speed = chartSpeed(track[i].smoothedSpeedMs, speedUnit);
      return {
        index: i,
        minutes: trackMinutes[i],
        speed,
        depart: departPoints.inDepart[i] ? speed : null,
        speedMs: track[i].smoothedSpeedMs,
        hr: heart.smoothed[i] === null || heart.smoothed[i] === undefined ? null : Math.round(heart.smoothed[i]!),
      };
    });
  }), [track, open.graphiques, trackMinutes, speedUnit, heart.smoothed, speedSeries, departPoints, watchedCurves]);
  /**
   * Les graphes ont des lignes, quelle que soit la plage : au moins deux points, la plage zoomée en garde toujours deux
   * (`visibleIndexRange` prend un voisin de chaque côté). Lu hors du bloc du zoom : le panneau ne dépend pas de la plage.
   */
  const chartsShown = open.graphiques && track.length > 1;
  /** Point survolé lu au-dessus des graphes (`HoverReadout`), s'il est dans la plage zoomée `z`. */
  const readAt = timeChart.readAt;
  const readSpeed = (z: ChartZoom) => (i: number): Readout | null => (timeChart.readable(z, i)
    ? speedReadout(formatSpeed(track[i].smoothedSpeedMs, speedUnit), readAt(i))
    : null);
  const readHeart = (z: ChartZoom) => (i: number): Readout | null => (timeChart.readable(z, i) ? heartRateReadout(heart.smoothed[i], readAt(i)) : null);
  /**
   * Carte en plein écran (téléphone), réglage du sens des vagues posé sur la carte, et « +carte » des graphes zoomés :
   * tronçon en violet, cadrage, plein écran carte + graphes au téléphone.
   */
  const {
    mapExpanded, setMapExpanded, adjusting: waveAdjust, startAdjust: startWaveAdjust, endAdjust: endWaveAdjust, zoomOnMap,
  } = useExpandedAnalysisMap({
    highlight,
    points: track,
    charts: {
      graphiques: { zoom, axis: trackMinutes },
      cardio: { zoom: cardioZoom, axis: trackMinutes },
    },
    narrow,
    mapAnchorId: ANALYSIS_MAP_ANCHOR,
  });
  /** Rappels des onglets, stables : un panneau mémoïsé ne se redessine pas au zoom d'un autre graphe. */
  const { show: showZoomOnMap } = zoomOnMap;
  const showCardioOnMap = useCallback(() => showZoomOnMap('cardio'), [showZoomOnMap]);
  const showGraphsOnMap = useCallback(() => showZoomOnMap('graphiques'), [showZoomOnMap]);
  /** Axes, repères et bandes des graphes : stables tant que la session, l'unité et les repères ne changent pas. */
  const speedYAxes = useMemo(
    () => [{
      color: watchedCharts ? PAIR_AXIS_COLOR : SPEED_COLOR, unit: SPEED_UNIT_LABEL[speedUnit], domain: [0, 'auto'] as [number, 'auto'], width: 46,
      tickFormatter: (v: number) => formatSpeedValue(v, speedUnit),
    }],
    [speedUnit, watchedCharts]
  );
  /** « Montre » allumé : la montre sous le téléphone, sans la montée des départs, dont l'orange serait celui de la montre. */
  const shownSpeedSeries = useMemo((): TrackSeries<ChartRow>[] => (watchedCharts
    ? [watchedCharts.speed.under('speed', undefined, (ms) => chartSpeed(ms, speedUnit)), { ...SPEED_SERIES[0], color: PHONE_CURVE_COLOR }]
    : SPEED_SERIES), [watchedCharts, speedUnit]);
  const speedOverlays = useMemo(() => {
    const t0 = track.length > 0 ? track[0].timeMs : 0;
    const minutes = (ms: number) => (track.length > 0 ? (ms - t0) / 60000 : 0);
    return [
      watchedCharts?.speed.areas(),
      ...markReferenceLines(marks.located, (m) => markMinutes(m.mark, track[0]?.timeMs), shownMark),
      // « Montre » allumé, le violet est aux écarts et l'orange à la montre : restent les vagues, en bleu.
      ...(foil && !watchedCharts ? flights : []).map((f) => (
        <ReferenceArea key={`vol-${f.n}`} x1={minutes(f.startMs)} x2={minutes(f.endMs)} fill={FLIGHT_BAND_COLOR} fillOpacity={0.1} ifOverflow="hidden" />
      )),
      // Le départ d'une vague en orange, puis la vague depuis son début compté.
      ...waves.flatMap((w) => [
        ...(w.departS > 0 && !watchedCharts ? [
          <ReferenceArea key={`depart-${w.n}`} x1={minutes(w.startMs)} x2={minutes(w.rideStartMs)} fill={WAVE_DEPART_COLOR} fillOpacity={0.18} ifOverflow="hidden" />,
        ] : []),
        <ReferenceArea key={`vague-${w.n}`} x1={minutes(w.rideStartMs)} x2={minutes(w.endMs)} fill={WAVE_BAND_COLOR} fillOpacity={0.18} ifOverflow="hidden" />,
      ]),
    ];
  }, [track, marks.located, shownMark, foil, flights, waves, watchedCharts]);
  const heartOverlays = useMemo(() => {
    return [watchedCharts?.heart?.areas, ...markReferenceLines(marks.located, (m) => markMinutes(m.mark, track[0]?.timeMs), shownMark, 'hr')];
  }, [track, marks.located, shownMark, watchedCharts]);
  const hrThresholds = useMemo(() => (hrZones ? { s1: hrZones.s1, s2: hrZones.s2 } : null), [hrZones]);

  /** Graphe de vitesse : bandes des vagues et des vols, repères ; dans l'onglet, et sous la carte en plein écran. */
  const speedChart = (z: ChartZoom, chartData: ChartRow[], style: CSSProperties) => (
    <MemoTrackChart rows={chartData} zoom={z} x={timeChart.timeX} series={shownSpeedSeries} syncId={SURF_SYNC_ID}
      yAxes={speedYAxes} onShowOnMap={showGraphsOnMap} style={style}>
      {speedOverlays}
    </MemoTrackChart>
  );
  /** Courbe de FC de « graphiques » ; ses boutons de zoom quand la vitesse est repliée. */
  const heartChart = (z: ChartZoom, chartData: ChartRow[], speedShown: boolean) => (
    <MemoHeartRateChart data={chartData} zoom={z} x={timeChart.timeX} zones={hrZones?.bounds ?? null} thresholds={hrThresholds}
      compare={watchedCharts?.heart?.compare} syncId={SURF_SYNC_ID} showReset={!speedShown} onShowOnMap={showGraphsOnMap} style={CHART_STYLE}>
      {heartOverlays}
    </MemoHeartRateChart>
  );
  /** Graphes de l'onglet d'où vient « +carte », sous la carte en plein écran (téléphone). */
  const companionCharts = (panel: SurfTab | null): ReactNode => {
    switch (panel) {
      case 'graphiques': {
        const speedShown = !heart.present || graphFolds.open.vitesse;
        return chartsShown ? (
          <ZoomView zoom={zoom}>
            {(z) => {
              const chartData = chartDataAt(z.view);
              return chartData.length > 1 ? (
                <>
                  {speedShown && (
                    <>
                      <HoverReadout line read={readSpeed(z)} label="Vitesse" color={SPEED_COLOR} />
                      {speedChart(z, chartData, CHART_STYLE)}
                    </>
                  )}
                  {heart.present && graphFolds.open.fc && (
                    <>
                      <HoverReadout line read={readHeart(z)} label="FC" color={HEART_RATE_COLOR} />
                      {heartChart(z, chartData, speedShown)}
                    </>
                  )}
                </>
              ) : null;
            }}
          </ZoomView>
        ) : null;
      }
      case 'cardio':
        return <CardioCompanion minutes={trackMinutes} heart={heart} zoom={cardioZoom} zones={hrZones} onShowOnMap={() => zoomOnMap.show('cardio')} style={chartBox(CHART_HEIGHT_PX)} />;
      default:
        return null;
    }
  };

  /** Sens saisi lu dans le brouillon (à jour tout de suite) ; seul l'estimé vient de l'analyse, qui retarde pendant un recalcul. */
  const { shownDeg: shownWaveDeg, manual: waveManual, reliable: waveReliable, autoDeg: autoWaveDeg } = waveSenseView(
    draft.edits.waveDirectionDeg, analysis?.estimatedWaveSense ?? null, surfProfile?.surf.waveSense.minR ?? 0
  );
  /** Sens saisi au poignet, tant que personne ne l'a changé (lot 341). */
  const waveFromWatch = isFromWatch(draftRecord?.analysis, 'waveDirectionDeg', draft.edits.waveDirectionDeg);
  /** La zone du pic et le sens des vagues se montrent avec l'onglet rame, et pendant le réglage du sens à la boussole. */
  const shownPeakZone = open.rame || waveAdjust ? analysis?.peakZone ?? null : null;

  const mapLayers = (
    <AnalysisBaseLayers family="surf" file={sessionFile} track={track} zonePaths={hrZone.paths} zonePathsKey={hrZone.selectedZone}
      zoomPath={zoomOnMap.path} marks={marks.located} shownMark={shownMark}>
      <Pane {...PEAK_ZONE_PANE}>
        <PeakZoneLayer zone={shownPeakZone} />
        <WaveSenseLayer zone={shownPeakZone} directionDeg={shownWaveDeg} />
      </Pane>
      {watched ? <WatchTraceLayers track={track} comparison={watched.comparison} gap={watchGap} family="surf" />
        : <TrackSegmentsLayer segments={mapSegments} weight={5} family={'surf'} />}
      <TrackArrows track={track} />
      <TrackSpanLayer track={track} spans={shownSpans} />
      <TopsHighlight tops={tops} selected={topShown} />
    </AnalysisBaseLayers>
  );

  const unitLabel = SPEED_UNIT_LABEL[speedUnit];
  const measuredReturns = returns.filter((r) => r.after > 0);
  const firstOut = returns.find((r) => r.after === 0) ?? null;

  return (
    <AnalysisShell title="Analyse Surf" family="surf" backLabel="Surf" file={gpx.fileName} frameColor={activity.color}
      share={{ segments: mapSegments, legend: track.length > 0 ? speedShareLegend(range, speedUnit) : null, stats: generalStats }} error={sessionError} draft={draft} loadError={gpx.error}
      reading={reading}
      empty={!summary && !gpx.error && requestedFile === null}
      map={{
        panelId: panelId('carte'),
        expanded: mapExpanded,
        onExpandedChange: setMapExpanded,
        overlay: waveAdjust && track.length > 0 ? (
          <WaveSenseOverlay directionDeg={shownWaveDeg} autoDeg={autoWaveDeg} manual={waveManual} reliable={waveReliable} fromWatch={waveFromWatch}
            onChange={(deg) => draft.update({ waveDirectionDeg: deg })} onClose={endWaveAdjust} />
        ) : undefined,
        focus: zoomOnMap.focus,
        companion: companionCharts(zoomOnMap.companionPanel),
        sessionKey: gpx.sessionKey,
        bounds: mapBounds,
        layers: mapLayers,
        defaultHeight: 480,
        legend: track.length === 0 ? null : <SpeedGradientLegend unit={speedUnit} range={range} slowLabel="rame et attente" />,
      }}
      // « Général » n'a pas de tuile de distance en surf : la bande la dit, avec celle du poignet.
      watch={{ view: watchView, units: shownUnits, phoneDistanceM: totalDistanceM }}
      tabs={summary && analysis && surfProfile ? {
        sections, open, onToggle: toggle, onCloseAll: closeAll, onOpenAll: openAll, advanced, accent: ACCENT, panels: (
          <>
            {open.general && (
              <ResizablePanel id={panelId('general')} anchorId={tabAnchorId('general')} style={ANALYSIS_PANEL_STYLE}>
                <PanelHeading label="Général" extra={<SessionDate track={gpx.track} />} open={open.general} onToggle={toggleOf('general')} />
                <GeneralStats stats={overviewStats} pairs={GENERAL_PAIRS} linkOf={generalLinkOf} notes={watchNotes} />
                {/* Mini-boussole du sens des vagues ; « Régler » ouvre la grande sur la carte. */}
                {track.length > 0 && (
                  <div className="an-sheet__wave">
                    <WindCompass windAngle={shownWaveDeg} size={64} waves />
                    <div className="an-sheet__wave-text">
                      <strong className="ui-block ui-text-m">
                        {shownWaveDeg !== null ? `Vagues ${shownWaveDeg}°` : 'Sens des vagues non estimé'}
                      </strong>
                      {shownWaveDeg !== null && (
                        <span className="ui-muted ui-text-xs">{waveSenseOrigin({ manual: waveManual, reliable: waveReliable, autoDeg: autoWaveDeg, fromWatch: waveFromWatch })}</span>
                      )}
                    </div>
                    <Button size="s" onClick={startWaveAdjust} disabled={waveAdjust}>Régler</Button>
                  </div>
                )}
                {draft.edits.foil === null && (
                  <div className="ui-muted ui-text-xs ui-mt-8">
                    {foil ? 'Sur foil' : 'Sans foil'}, supposé d'après l'activité : la session ne le dit pas. Il se règle dans l'onglet réglages.
                  </div>
                )}
                {summary.totalS > 0 && (
                  <div className="ui-mt-12">
                    <div className="an-surf-bar"
                      title="Répartition du temps de la session">
                      {(Object.keys(PHASE_COLORS) as SurfPhase[]).map((phase) => {
                        const s = phase === 'glisse' ? summary.glisseS : phase === 'rame' ? summary.rameS : phase === 'attente' ? summary.attenteS : summary.trouS;
                        return s > 0 ? <span key={phase} style={{ width: `${(s / summary.totalS) * 100}%`, backgroundColor: PHASE_COLORS[phase] }} /> : null;
                      })}
                    </div>
                    <div className="an-surf-legend">
                      {(Object.keys(PHASE_COLORS) as SurfPhase[]).map((phase) => {
                        const s = phase === 'glisse' ? summary.glisseS : phase === 'rame' ? summary.rameS : phase === 'attente' ? summary.attenteS : summary.trouS;
                        if (s <= 0) return null;
                        const label = phase === 'glisse' && foil ? 'en vol ou sur la vague' : PHASE_LABELS[phase];
                        // Sans foil, la glisse est faite des vagues : son temps est déjà « Sur la vague » au-dessus,
                        // la légende ne le redit pas (demande du 19/10). Sur foil, vols et vagues réunis sont une autre durée.
                        const repeated = phase === 'glisse' && !foil;
                        return (
                          <span key={phase} className="ui-inline-row-4 ui-center">
                            <Swatch color={PHASE_COLORS[phase]} bordered />
                            {label}{repeated ? '' : ` ${Math.round((s / summary.totalS) * 100)} %`}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
                <SessionMarksList view={marks} distanceUnit={distanceUnit} shownMs={shownMark} accent={ACCENT}
                  onShow={(ms) => highlight.show('general', ms === null ? null : String(ms))} />
              </ResizablePanel>
            )}

            {open.vagues && (
              <ResizablePanel id={panelId('vagues')} anchorId={tabAnchorId('vagues')} style={ANALYSIS_PANEL_STYLE}>
                <div className="ui-row-10 ui-center ui-wrap ui-mb-10">
                  <PanelTitle label={`Vagues (${waves.length})`} open={open.vagues} onToggle={toggleOf('vagues')} helpKey="surf:vagues" />
                  <span className="ui-grow" />
                  {waves.length > 1 && (
                    <>
                      <label className="ui-text-xs ui-row-4 ui-center">
                        Tri
                        <SegmentedControl<WaveSort> label="Tri des vagues" accent={ACCENT} value={waveSort} onChange={setWaveSort}
                          items={(Object.keys(WAVE_SORT_LABEL) as WaveSort[]).map((k) => ({ key: k, label: WAVE_SORT_LABEL[k] }))} />
                      </label>
                      <Button size="s" aria-pressed={waveShown === 'podium'} onClick={() => highlight.show('vagues', waveShown === 'podium' ? null : 'podium')}>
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
                    Aucune vague : rien n'a dépassé le seuil {foil ? 'de vague en foil' : 'de vague'} ({formatSpeed(fromDisplaySpeed(foil ? waveThreshold : threshold, profile.thresholdUnit), speedUnit)}) pendant {surfProfile.surf.minWaveS} s. Il se règle dans l'onglet réglages.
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
                                <ShowButton shown={shown} onClick={() => highlight.show('vagues', shown ? null : String(w.n))} />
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
            )}

            {open.rame && (
              <ResizablePanel id={panelId('rame')} anchorId={tabAnchorId('rame')} style={ANALYSIS_PANEL_STYLE}>
                <PanelHeading label="Rame et retour au pic" open={open.rame} onToggle={toggleOf('rame')} helpKey="surf:rame" />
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
                                <ShowButton shown={shown} onClick={() => highlight.show('rame', shown ? null : String(r.after))} />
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
            )}

            {open.vols && foil && (
              <ResizablePanel id={panelId('vols')} anchorId={tabAnchorId('vols')} style={ANALYSIS_PANEL_STYLE}>
                <FlightsPanel
                  helpKey="surf:vols" open={open.vols} onToggle={toggleOf('vols')}
                  help={<>
                    Vol : au-dessus du seuil de vol, d'une traite ; ses vagues sont celles de l'onglet vagues qu'il a portées, même en partie.
                    {flightPumping
                      ? " Décollage : vitesse GPS quand les chocs de la planche sur l'eau cessent (expérimental) ; séries et temps pompé : ceux de l'onglet pumping."
                      : " Hors vague : le temps du vol passé hors des vagues, vu par le GPS ; sans les capteurs, rien ne dit s'il est pompé."}
                  </>}
                  flights={flights} podium={podiumFlights}
                  extraFlightTiles={<StatTile label="Vagues en un vol" value={summary.maxWavesInFlight ?? '—'} />}
                  pumping={flightPumping} pumpSummary={pumpSummary}
                  shown={flightShown} onShow={(key) => highlight.show('vols', key)} accent={ACCENT}
                  speedCell={speedCell} unitLabel={unitLabel}
                  podiumColumns={SURF_FLIGHT_PODIUM_COLUMNS}
                  allColumns={SURF_FLIGHT_ALL_COLUMNS}
                  allColumnsWithoutPumping={surfFlightGpsColumns}
                  sensors={pumpSensors} />
              </ResizablePanel>
            )}

            {open.pumping && pumpingVisible && (
              <ResizablePanel id={panelId('pumping')} anchorId={tabAnchorId('pumping')} style={ANALYSIS_PANEL_STYLE}>
                <PumpingPanel
                  helpKey="surf:pumping" open={open.pumping} onToggle={toggleOf('pumping')}
                  help={<>
                    Pumping : en vol seulement (onglet vols), compté par séries de coups mesurées par les capteurs du téléphone ;
                    {pumpDetection
                      ? <> une série ne compte que si ses coups suivent une cadence régulière, de {pumpDetection.cadenceMinPerMin} à {pumpDetection.cadenceMaxPerMin} coups
                        par minute.</>
                      : null}
                    {' '}Un pumping est une de ces séries, d'au moins {pumpDetection?.minSeriesS} s : plus court, c'est une relance, qui ne compte pas. Une barre par pumping, classée au choix ; touchez-la pour ses courbes, de {pumpDetection?.curves.beforeS} s avant
                    à {pumpDetection?.curves.afterS} s après, le cœur montant en retard sur l'effort. Vitesse gagnée : celle de la fin moins celle du début. Au
                    téléphone, les 10 premiers du classement ; sur ordinateur, tous, et jusqu'à cinq se superposent.
                  </>}
                  pumping={flightPumping} pumpSummary={pumpSummary} series={pumpSeriesList} sessionKey={shownFile}
                  shown={pumpingShown} onShow={(key) => highlight.show('pumping', key)} accent={ACCENT}
                  ranking={{
                    track, bpm: heart.smoothed, curveParams: pumpDetection!.curves, gapS: profile.maxGapS,
                    speedUnit, speedColor: SPEED_COLOR,
                  }}
                  pumpingOn={pumping} sensors={pumpSensors} flightTimeS={flights.reduce((sum, f) => sum + f.durationS, 0)}
                  offNote="Cochez « Pumping » dans l'onglet réglages pour compter les séries de coups en vol, téléphone fixé sur la poitrine." />
              </ResizablePanel>
            )}

            {open.tops && tops && (
              <ResizablePanel id={panelId('tops')} anchorId={tabAnchorId('tops')} style={ANALYSIS_PANEL_STYLE}>
                <TopsPanel targets={profile.topTargets} tops={tops} unit={speedUnit} selected={topShown}
                  onSelect={(key) => highlight.show('tops', key)} accent={ACCENT} open={open.tops} onToggle={toggleOf('tops')} />
              </ResizablePanel>
            )}

            {chartsShown && (() => {
              // Sans FC, un seul graphe : pas de repli. Avec, chacun le sien, « Tout voir » sur le premier montré.
              const folds = heart.present;
              const speedShown = !folds || graphFolds.open.vitesse;
              const hrShown = heart.present && graphFolds.open.fc;
              return (
              <ResizablePanel id={panelId('graphiques')} anchorId={tabAnchorId('graphiques')} defaultHeight={folds ? undefined : 360} minHeight={folds ? 120 : 200} direction="vertical"
                style={{ ...PANEL_BLOCK_STYLE, display: 'flex', flexDirection: 'column', overflow: folds ? 'auto' : 'hidden' }}>
                {/* Le panneau suit le zoom, pas le module (lot 127). */}
                <ZoomView zoom={zoom}>
                  {(z) => {
                    const chartData = chartDataAt(z.view);
                    return (
                      <>
                        <div className="chart-head ui-mb-8 ui-pr-28">
                          <PanelTitle label="Vitesse" open={open.graphiques} onToggle={toggleOf('graphiques')} helpKey="surf:graphiques" />
                          {!folds && (watchedCharts ? watchedCharts.speed.readout(z.view) : <HoverReadout read={readSpeed(z)} />)}
                        </div>
                        <HelpText helpKey="surf:graphiques" note>
                          Le survol déplace le repère sur la carte.
                          {foil || watched ? '' : ' En bleu, les vagues ; en orange, leur départ.'}
                          {folds ? ' Chaque graphe se replie par son nom.' : ''}
                          {` ${zoomHint(narrow)}`}
                        </HelpText>
                        {folds && (
                          <GraphFoldHead label="Vitesse" color={SPEED_COLOR} open={graphFolds.open.vitesse} onToggle={() => graphFolds.toggle('vitesse')}
                            read={speedShown ? readSpeed(z) : undefined} readout={watchedCharts?.speed.readout(z.view)}
                            title={graphFolds.open.vitesse ? 'Replier le graphe de vitesse' : 'Montrer le graphe de vitesse'} />
                        )}
                        {speedShown && speedChart(z, chartData, folds ? CHART_STYLE : FILL_STYLE)}
                        {folds && (
                          <GraphFoldHead label="FC" color={HEART_RATE_COLOR} open={graphFolds.open.fc} onToggle={() => graphFolds.toggle('fc')}
                            read={hrShown ? readHeart(z) : undefined} readout={watchedCharts?.heart?.readout(z.view)} style={{ marginTop: '8px' }}
                            title={graphFolds.open.fc ? 'Replier le graphe de FC' : 'Montrer le graphe de FC'} />
                        )}
                        {hrShown && heartChart(z, chartData, speedShown)}
                      </>
                    );
                  }}
                </ZoomView>
                <div className="ui-muted ui-text-xs ui-mt-6 ui-no-shrink">
                  Bandes bleues : les vagues{watched ? ', violettes : les écarts entre la montre et le téléphone' : foil ? ', violettes : les vols' : ''}.
                </div>
              </ResizablePanel>
              );
            })()}

            {open.cardio && heart.present && (
              <CardioTab id={panelId('cardio')} anchorId={tabAnchorId('cardio')} track={track} minutes={trackMinutes} heart={heart} params={profile.heartRate} hrEnergy={profile.hrEnergy} zones={hrZones} runner={runner}
                onRetainHrMax={retainSessionHrMax} zone={hrZone}
                zoom={cardioZoom} onShowOnMap={showCardioOnMap}
                open={open.cardio} onToggle={toggleOf('cardio')} />
            )}

            {open.notes && (
              <NotesTab id={panelId('notes')} anchorId={tabAnchorId('notes')} draft={draft} family="surf" conditions="libre"
                gearFields={gearFieldsFor(gearLabels)} gearGroups={gearGroups} activityId={activity.id} open={open.notes} onToggle={toggleOf('notes')} />
            )}

            {open.reglages && (
              <ResizablePanel id={panelId('reglages')} anchorId={tabAnchorId('reglages')} style={ANALYSIS_PANEL_STYLE}>
                <SessionSettingsHeader helpKey="surf:reglages" open={open.reglages} onToggle={toggleOf('reglages')}>
                  Vitesse : {speedSourceText(gpx.hasDeviceSpeed, gpx.deviceSpeedUnit)}
                  {' · '}Cap : {track.some((p) => p.courseDeg !== undefined) ? "fourni par l'appareil" : 'tiré des positions'}.
                </SessionSettingsHeader>
                <div className="ui-row-18 ui-center ui-wrap">
                  <SessionActivityField activities={allActivities} activity={activity} withPositions families={sessionFile ? undefined : ['surf']}
                    onChange={(next) => changeSessionActivity(sessionFile, next)} />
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
                    defaultValue={sessionDefaultThreshold}
                    isOverridden={draft.edits.activeThreshold !== null}
                    note={draftRecord && carriedThresholdNote(carriedSettings(draftRecord).threshold, thresholdOverride, (value) =>
                      `${formatDecimal(toDisplaySpeed(fromDisplaySpeed(value, profile.thresholdUnit), speedUnit), 1)} ${SPEED_UNIT_LABEL[speedUnit]}`)}
                    unit={speedUnit}
                    thresholdUnit={profile.thresholdUnit}
                    onChange={(next) => draft.update({ activeThreshold: next })} />
                  {foil && (
                    <SessionThresholdField
                      label="Seuil de vague en foil"
                      title="Au-dessus, une vague est prise, que la planche décolle ou non ; hors des vagues, un vol est pompé."
                      value={waveThreshold}
                      defaultValue={effectiveWaveThreshold(surfProfile.surf, activityWaveThreshold)}
                      isOverridden={draft.edits.waveThreshold !== null}
                      unit={speedUnit}
                      thresholdUnit={profile.thresholdUnit}
                      onChange={(next) => draft.update({ waveThreshold: next })} />
                  )}
                  <WaveSenseField directionDeg={shownWaveDeg} autoDeg={autoWaveDeg} manual={waveManual} reliable={waveReliable} fromWatch={waveFromWatch}
                    adjusting={waveAdjust} onAdjust={startWaveAdjust} />
                  {track.length > 0 && (
                    <SessionColorRangeField unit={speedUnit} range={range} isOverridden={draft.edits.speedRange !== null}
                      onChange={(next) => draft.update({ speedRange: next })} />
                  )}
                </div>
              </ResizablePanel>
            )}
          </>
        ),
      } : null} />
  );
}

export default SurfModule;
