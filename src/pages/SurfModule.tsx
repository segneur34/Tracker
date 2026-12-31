import { useCallback, useMemo, useState } from 'react';
import AnalysisBaseLayers from '../components/AnalysisBaseLayers';
import './analysisMobile.css';
import CardioTab from '../components/CardioTab';
import NotesTab from '../components/NotesTab';
import { ANALYSIS_MAP_ANCHOR } from '../components/AnalysisMap';
import { SessionMarksList } from '../components/SessionMarks';
import { PanelHeading, SessionDate } from '../components/PanelTitle';
import ResizablePanel from '../components/ResizablePanel';
import { gearFieldsFor } from '../components/gearFields';
import GeneralStats, { type TileLink } from '../components/GeneralStats';
import { speedShareLegend, type ShareStat } from '../core/shareImage';
import SpeedGradientLegend from '../components/SpeedGradientLegend';
import TrackSpanLayer, { type TrackSpanShown } from '../components/TrackSpanLayer';
import PeakZoneLayer from '../components/PeakZoneLayer';
import WaveSenseLayer from '../components/WaveSenseLayer';
import Pane from '../components/map/Pane';
import { pumpingHighlightSpans } from '../components/pumpingHighlight';
import { FlightsPanel, PumpingPanel, type FlightColumn } from '../components/FlightPumpingPanel';
import PumpingHelp from '../components/PumpingHelp';
import TopsPanel, { TopsHighlight } from '../components/TopsPanel';
import { useAnalysisHeart, useHeartRateZoneHighlight } from '../hooks/useAnalysisHeart';
import TrackArrows from '../components/TrackArrows';
import TrackSegmentsLayer, { type TrackSegment } from '../components/TrackSegmentsLayer';
import { HIGHLIGHT_PODIUM_COLORS, HIGHLIGHT_SHOWN_COLOR, WAVE_DEPART_COLOR } from '../components/highlightColors';
import { ANALYSIS_PANEL_STYLE } from '../components/styles';
import Button from '../components/ui/Button';
import { SURF_TABS, SURF_TILE_TABS, tabAnchorId, tabDefaults, tileTab } from '../core/analysisTabs';
import { trackBounds } from '../core/displayConfig';
import { defaultActiveThresholdOf, sportTreatment } from '../core/sportProfiles';
import { nearestIndexAtTime } from '../core/search';
import { computeAllTopSegments } from '../core/topSegments';
import { effectiveSpeedRange, trackColorSegments } from '../core/trackColor';
import {
  SPEED_UNIT_LABEL, formatDistance, formatDuration, formatShortDuration, formatSpeed, formatSpeedValue, formatTimeOfDay, toDisplaySpeed, formatDecimal,
  orDash,
} from '../core/units';
import { useTimeChartAxis } from '../hooks/useTimeChartAxis';
import { useGpxSession } from '../hooks/useGpxSession';
import { useAnalysisSession } from '../hooks/useAnalysisSession';
import { defaultWaveThresholdOf } from '../settings/activitySettings';
import { isFromWatch } from '../library/record';
import { sessionActivitySettings } from '../library/summaryOptions';
import { useAnalysisTabs } from '../hooks/useAnalysisTabs';
import { useExpandedAnalysisMap } from '../hooks/useExpandedAnalysisMap';
import { shownMarkOf, useSessionMarks } from '../hooks/useSessionMarks';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import { useOpenSections } from '../hooks/useOpenSections';
import { useFlightPumping, useSessionPumping, type PumpingStatus } from '../hooks/useSessionPumping';
import { useSportSettings } from '../hooks/useSportSettings';
import { useSurfChartRows } from '../hooks/useSurfChartRows';
import type { SurfFlight, SurfReturn, SurfSpan, SurfWave } from '../surfing/surfAnalysis';
import { effectiveWaveThreshold, runSurfSession, surfProfileOf } from '../surfing/surfSession';
import { gyroWaveTurns } from '../surfing/gyroTurns';
import PaddlePanel from '../components/surf/PaddlePanel';
import { SurfCompanionCharts } from '../components/surf/SurfCharts';
import SurfGraphsPanel from '../components/surf/SurfGraphsPanel';
import SurfPhaseBar from '../components/surf/SurfPhaseBar';
import SurfSettingsPanel from '../components/surf/SurfSettingsPanel';
import WavesPanel from '../components/surf/WavesPanel';
import WaveSenseOverlay from '../components/surf/WaveSenseOverlay';
import { ACCENT, GRAPH_FOLDS_DEFAULT, STORAGE_ID, panelId, rideText, type WaveSort } from '../components/surf/surfPanelParts';
import { useSurfCharts } from '../components/surf/useSurfCharts';
import { waveSenseOrigin, waveSenseView } from '../components/surf/waveSenseView';
import WindCompass from '../components/WindCompass';
import StatTile from '../components/ui/StatTile';
import { SPEED_COLOR } from '../components/chartStyle';
import AnalysisShell from '../components/AnalysisShell';
import WatchTraceLayers from '../components/watch/WatchTraceLayers';
import { watchCharts } from '../components/watch/watchChartParts';
import { watchTileNotes } from '../components/watch/watchTexts';
import { useWatchCompare } from '../hooks/useWatchCompare';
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
 * Les gros onglets sont dans `components/surf/` ; leurs états restent ici.
 */

const SURF_SECTION_DEFAULTS = tabDefaults(SURF_TABS);
/** Tuiles de « général » gardées côte à côte : les deux du pumping. */
const GENERAL_PAIRS: ReadonlyArray<readonly [string, string]> = [['pumpCadence', 'pumpShare']];

/** Capteurs coupés pour le pumping (case décochée) : ni mesures, ni lecture en cours. */
const SENSORS_OFF: { status: PumpingStatus; error: string | null; recording: null } = { status: 'none', error: null, recording: null };

/**
 * Calque de la zone du pic et du sens des vagues, au-dessus de la trace colorée (390, `TrackSegmentsLayer`), qui les
 * cachait, et sous celui des surbrillances (400).
 */
const PEAK_ZONE_PANE = { name: 'surfZonePic', style: { zIndex: 395 } };

/** Colonnes des vols propres au surf : vagues du vol, temps de vol hors des vagues vu par le GPS (lot 50 : ce n'est pas du pumping). */
const SURF_FLIGHT_PODIUM_COLUMNS: FlightColumn<SurfFlight>[] = [
  { header: 'Vagues', cell: (f) => f.waveCount },
  { header: 'Hors vague', cell: (f) => formatShortDuration(f.pumpS) },
];
const SURF_FLIGHT_ALL_COLUMNS: FlightColumn<SurfFlight>[] = [{ header: 'Vagues', cell: (f) => f.waveCount }];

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
  const { chartDataAt, chartsShown } = useSurfChartRows({
    open: open.graphiques, track, trackMinutes, speedSeries, heart, waves, speedUnit, watchedCurves,
  });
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
  /** Graphes de « graphiques », pour l'onglet et pour la carte en plein écran. */
  const chartsKit = useSurfCharts({
    track, timeChart, heart, hrZones, marks, shownMark, foil, flights, waves, speedUnit, watchedCharts, chartDataAt, onShowOnMap: showGraphsOnMap,
  });
  /** Onglet d'où vient « +carte », dont les graphes se posent sous la carte en plein écran (téléphone). */
  const companionPanel = zoomOnMap.companionPanel;

  /** Sens saisi lu dans le brouillon (à jour tout de suite) ; seul l'estimé vient de l'analyse, qui retarde pendant un recalcul. */
  const waveSense = waveSenseView(
    draft.edits.waveDirectionDeg, analysis?.estimatedWaveSense ?? null, surfProfile?.surf.waveSense.minR ?? 0
  );
  const { shownDeg: shownWaveDeg, manual: waveManual, reliable: waveReliable, autoDeg: autoWaveDeg } = waveSense;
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
        companion: (companionPanel === 'graphiques' && chartsShown) || companionPanel === 'cardio' ? (
          <SurfCompanionCharts panel={companionPanel} kit={chartsKit} folds={graphFolds.open} minutes={trackMinutes} heart={heart}
            cardioZoom={cardioZoom} onShowCardioOnMap={showCardioOnMap} />
        ) : null,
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
                {summary.totalS > 0 && <SurfPhaseBar summary={summary} foil={foil} />}
                <SessionMarksList view={marks} distanceUnit={distanceUnit} shownMs={shownMark} accent={ACCENT}
                  onShow={(ms) => highlight.show('general', ms === null ? null : String(ms))} />
              </ResizablePanel>
            )}

            {open.vagues && (
              <WavesPanel open={open.vagues} onToggle={toggleOf('vagues')} waves={waves} sort={waveSort} onSort={setWaveSort} gyroTurns={gyroTurns}
                foil={foil} threshold={threshold} waveThreshold={waveThreshold} surfProfile={surfProfile} speedUnit={speedUnit}
                shown={waveShown} onShow={(key) => highlight.show('vagues', key)} />
            )}

            {open.rame && (
              <PaddlePanel open={open.rame} onToggle={toggleOf('rame')} summary={summary} returns={returns} foil={foil} surfProfile={surfProfile}
                speedUnit={speedUnit} speedCell={speedCell} shown={returnShown} onShow={(key) => highlight.show('rame', key)} />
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
                  speedCell={speedCell} unitLabel={SPEED_UNIT_LABEL[speedUnit]}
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
                  help={<PumpingHelp detection={pumpDetection} />}
                  pumping={flightPumping} pumpSummary={pumpSummary} series={pumpSeriesList} sessionKey={shownFile}
                  shown={pumpingShown} onShow={(key) => highlight.show('pumping', key)} accent={ACCENT}
                  ranking={{
                    track, bpm: heart.smoothed, curveParams: pumpDetection!.curves, gapS: profile.maxGapS,
                    speedUnit, speedColor: SPEED_COLOR,
                  }}
                  pumpingOn={pumping} sensors={pumpSensors} flightTimeS={flights.reduce((sum, f) => sum + f.durationS, 0)} />
              </ResizablePanel>
            )}

            {open.tops && tops && (
              <ResizablePanel id={panelId('tops')} anchorId={tabAnchorId('tops')} style={ANALYSIS_PANEL_STYLE}>
                <TopsPanel targets={profile.topTargets} tops={tops} unit={speedUnit} selected={topShown}
                  onSelect={(key) => highlight.show('tops', key)} accent={ACCENT} open={open.tops} onToggle={toggleOf('tops')} />
              </ResizablePanel>
            )}

            {chartsShown && (
              <SurfGraphsPanel open={open.graphiques} onToggle={toggleOf('graphiques')} kit={chartsKit} graphFolds={graphFolds}
                heartPresent={heart.present} foil={foil} narrow={narrow} />
            )}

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
              <SurfSettingsPanel open={open.reglages} onToggle={toggleOf('reglages')} draft={draft} draftRecord={draftRecord} track={track}
                hasDeviceSpeed={gpx.hasDeviceSpeed} deviceSpeedUnit={gpx.deviceSpeedUnit} activities={allActivities} activity={activity}
                sessionFile={sessionFile} onChangeActivity={(next) => changeSessionActivity(sessionFile, next)} surfProfile={surfProfile}
                foil={foil} activityPumping={activityPumping} pumping={pumping} threshold={threshold} defaultThreshold={sessionDefaultThreshold}
                deviceThreshold={thresholdOverride} waveThreshold={waveThreshold} activityWaveThreshold={activityWaveThreshold}
                waveSense={waveSense} waveFromWatch={waveFromWatch} waveAdjust={waveAdjust} onAdjustWave={startWaveAdjust}
                speedUnit={speedUnit} colorRange={range} />
            )}
          </>
        ),
      } : null} />
  );
}

export default SurfModule;
