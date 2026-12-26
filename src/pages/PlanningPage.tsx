import { roundBearingDeg } from '../core/angles';
import { STORAGE_KEYS } from '../core/storageKeys';
import { toFixedNumber } from '../core/basics';
import { pushBackLayer } from '../platform/backButton';
import { plainError } from '../platform/errorText';
import { Fragment, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import L from 'leaflet';
import MapContainer from '../components/map/MapContainer';
import Marker from '../components/map/Marker';
import { CircleMarker, Polyline } from '../components/map/paths';
import { useMapEvents } from '../components/map/mapContext';
import { Link, useSearchParams } from 'react-router-dom';
import './PlanningPage.css';
import ActivitySelect from '../components/ActivitySelect';
import BeepCurveEditor from '../components/BeepCurveEditor';
import ElevationProfileMini from '../components/ElevationProfileMini';
import MapAutoResize from '../components/MapAutoResize';
import { divIconCache, haloStyle } from '../components/mapStyles';
import BaseTileLayer from '../components/BaseTileLayer';
import GradeLegendRow from '../components/GradeLegendRow';
import { HelpText } from '../components/Help';
import { useHelp } from '../components/helpContext';
import LeaveRouteDialog from '../components/LeaveRouteDialog';
import PanelTitle from '../components/PanelTitle';
import ResizablePanel from '../components/ResizablePanel';
import RouteList from '../components/RouteList';
import RouteImageShare from '../components/RouteImageShare';
import { DepartureSunset } from '../components/SunsetLine';
import { RouteMenu, RouteRowActions } from '../components/RouteMenu';
import { downloadFailed, downloadRouteGpx, ROUTE_DOWNLOADED, shareRouteGpx } from '../components/routeShare';
import { profileAltitudeText, profileDistanceText, useRouteCharts, useRouteProfileChart } from '../components/routeProfileChart';
import TrackChartStack, { ChartModeSwitch, type StackChart } from '../components/TrackChartStack';
import { shownCharts, type ChartMode } from '../components/chartStack';
import type { TrackSeries, TrackYAxis } from '../components/TrackChart';
import { distanceX } from '../components/chartAxes';
import { ALTITUDE_COLOR, SPEED_COLOR } from '../components/chartStyle';
import { zoomHint } from '../components/zoomHint';
import MapExpandedOverlay, { MapFocusControl } from '../components/MapExpandedOverlay';
import ZoomPathLayer from '../components/ZoomPathLayer';
import { askThen } from '../hooks/confirmDialog';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import { useExpandedAnalysisMap } from '../hooks/useExpandedAnalysisMap';
import { traceColorToggles, useMapHighlight } from '../hooks/useMapHighlight';
import SectionTabs, { type SectionDefinition } from '../components/SectionTabs';
import SurfaceBar from '../components/SurfaceBar';
import SurfaceHighlight from '../components/SurfaceHighlight';
import SurfaceLayer from '../components/SurfaceLayer';
import WayTypeTabs from '../components/WayTypeTabs';
import { HoveredTrackMarker } from '../components/HoverMarker';
import { useResetChartHover } from '../hooks/useChartHover';
import { IconChevronDown, IconChevronRight, IconFile, IconPencil, IconPencilOff, IconTrash, IconUndo } from '../components/icons';
import { CARD_STYLE } from '../components/styles';
import Button from '../components/ui/Button';
import PageHeader from '../components/ui/PageHeader';
import { activityFamily, activityTreatment, findActivity, type Activity } from '../core/activities';
import { DEFAULT_MAP_CENTER, trackBounds } from '../core/displayConfig';
import { HOME_PATH } from '../core/parentPage';
import { parseGpxPath } from '../core/gpxParser';
import { ELEVATION_PRESETS, getSportProfile, usesMarkCourse } from '../core/sportProfiles';
import {
  DISTANCE_UNIT_SYMBOL, formatDistance, formatDuration, formatLandSpeed, formatSpeedValue, isInverseUnit, speedUnitLabel, toDisplayDistance, formatMeters,
  commaDecimal,
} from '../core/units';
import { useLeaveWarning, type LeaveChoice } from '../hooks/leaveGuard';
import { useGoOnRoute } from '../hooks/useGoOnRoute';
import { useLearnedPace } from '../hooks/useLearnedPace';
import { useMapBase } from '../hooks/useMapBase';
import { useOpenSections } from '../hooks/useOpenSections';
import { usePlannedRoute, type InitialPlannedRoute } from '../hooks/usePlannedRoute';
import { routeDraftStore } from '../hooks/routeDraftStore';
import { getLastFix, useRecorderStatus } from '../hooks/useRecorder';
import { useRouteLibrary, type SavedRoute } from '../hooks/useRouteLibrary';
import { findRoutePlace } from '../hooks/routePlace';
import { useDeletesToTrash } from '../hooks/useTrash';
import { useRunnerProfile } from '../hooks/useRunnerProfile';
import {
  effectiveDistanceUnit, effectiveDurationSettings, effectiveGradeRange, effectiveLoopReturnRatio, effectiveMarkGuide, effectivePace, effectiveSpeedUnit, effectiveWayTypes, lastRecordActivity, readStoredSettings, useVisibility,
} from '../hooks/useSportSettings';
import { PLANNING_FAMILIES, resolveTerrainStepM } from '../settings/activitySettings';
import { ROUTES_DIR } from '../library/folderLayout';
import { guessSport } from '../library/naming';
import { routeDisplayName, routeFileLabel, type RouteNameSource } from '../library/routeName';
import { PACE_LEVEL_LABEL, estimateDurationFromProfile, estimatedSpeedProfile } from '../planning/duration';
import type { RouteChartRow } from '../planning/routeChartRows';
import { shownRoutes } from '../planning/routeShown';
import { isAbortError } from '../planning/fetchJson';
import { searchPlaces, type Place } from '../planning/geocoding';
import { hasImportedLeg, isSettledElevation, type ImportedElevationStatus } from '../planning/importedElevation';
import { WAY_TYPES } from '../planning/brouterProfile';
import {
  DEFAULT_ROUTE_MODE, EMPTY_ROUTE, STRAIGHT_HINT, STRAIGHT_LABEL, WAY_TYPE_HINT, WAY_TYPE_LABEL, acceptLoopReturn, courseLegs, isLooped, isWaysMode,
  routeFromTrack,
  routeModeLabel, routePoints, routeProfileRows, routeTotals, routeVehicle, setRouteMode, straightenRoute, toggleWayType, waypointDistances,
  type PlannedRoute, type RouteMode, type RoutePoint, type Waypoint,
} from '../planning/route';
import { wayTypesOf, waysMode } from '../planning/wayTypes';
import { buildRouteGpx, markLabel, waypointLabel } from '../planning/routeGpx';
import { isOpenedRouteChanged, type RouteDraft } from '../planning/routeDraft';
import { recordToRoute, routeImportedElevation, routeMarkGuide } from '../planning/routeRecord';
import { END_COLOR, ROUTE_COLOR, START_COLOR } from '../planning/routeColors';
import { routeSurfacePaths, routeSurfaces, type SurfaceCategory } from '../planning/surface';
import { beepStartM, simulatedApproachMs, validationRadiusM, type MarkGuideSettings } from '../recording/markGuide';
import { gradeColorPaths } from '../land/grade';
import { canDownloadFiles, readPickedFile, safeFileName, saveToDownloads } from '../platform/files';
import { currentPosition, locationPermissionGranted } from '../platform/location';
import { isNativeApp } from '../platform/runtime';
import { jsonStore } from '../platform/storage';

/**
 * Planification d'un itinéraire : on pose des points sur la carte, chaque
 * tronçon entre deux points suit la carte, par les types de voie cochés, ou
 * va en ligne droite. L'activité et les types de voie se choisissent
 * au-dessus de la carte ; choisir une activité coche les siens (Réglages,
 * `effectiveWayTypes`), que l'on change ensuite pour cet itinéraire. Les
 * changer, directement ou par l'activité, recalcule tout l'itinéraire
 * (`setRouteMode`) ; dessous, des onglets ouvrent les blocs (général, graphiques, surface, tracé,
 * points, enregistrer, mes itinéraires), comme dans les analyses ; « graphiques » reprend la pile de graphes des
 * analyses (`TrackChartStack`), et le profil de « général » comme elle montre sa partie vue sur la carte
 * (« Afficher », « +carte » et carte en plein écran, `MapExpandedOverlay`). Distance, dénivelés et profil d'altitude se mettent à jour
 * à chaque calcul, avec le temps estimé en course et à vélo (niveau choisi
 * dans Réglages) et le revêtement des voies suivies (`planning/surface.ts`). L'itinéraire s'enregistre dans `itineraires/` du dossier
 * mémoire, avec son GPX.
 *
 * En voile et en surf, c'est un parcours : des balises numérotées, reliées en ligne
 * droite, que l'enregistrement fait valider une à une, avec des bips
 * d'approche (`recording/markGuide.ts`) : ceux de l'activité (Réglages), ou
 * ceux propres au parcours, rangés dans sa fiche.
 *
 * Le calcul demande du réseau (`planning/brouter.ts`) ; un itinéraire rangé se
 * rouvre sans. On y arrive depuis l'accueil (« Planifier ») et, sur
 * ordinateur, depuis la barre du haut ; `?itineraire=<base>` ouvre un
 * itinéraire rangé (listes de l'accueil et des bibliothèques).
 *
 * Le crayon, sur la carte, verrouille l'itinéraire ; son icône dit l'état (barré :
 * verrouillé). Verrouillé, la carte ne fait
 * que se déplacer et se zoomer (ni point posé, ni point déplacé ou touché, ni
 * tronçon touché) ; le reste de la page, listes de points, « Précédent », boucle,
 * recherche, reste actif. Un nouvel itinéraire part modifiable, un itinéraire
 * rangé qu'on ouvre part verrouillé ; cet état n'est ni rangé ni une modification.
 *
 * L'itinéraire non enregistré est gardé sur l'appareil (`hooks/routeDraftStore.ts`) jusqu'à « Enregistrer », « Tout
 * effacer » (la corbeille de la carte), « Supprimer » en quittant ou un autre itinéraire ouvert : la page le reprend tel
 * quel, « Précédent » excepté. Quitter la page demande s'il faut le garder ou le supprimer (`LeaveRouteDialog`) ; la
 * recharger ou fermer l'application le garde sans rien demander. S'il modifie un
 * itinéraire rangé, il s'y rattache une fois la liste lue ; changé ou supprimé entre-temps, celui-ci n'est pas écrasé :
 * le brouillon devient un itinéraire neuf.
 */

/**
 * Préférences de la page sur l'appareil : dernière activité choisie, dernière
 * vue de la carte, dernier état choisi du bouton « Boucle ». Le mode n'y est
 * plus écrit depuis que chaque activité a ses types de voie (§10, point 81) :
 * un ancien `mode` y reste, ignoré.
 */
const PREFS_KEY = STORAGE_KEYS.planning;

interface PlanningPrefs {
  activityId?: string;
  view?: { lat: number; lon: number; zoom: number };
  loop?: boolean;
}

/** Centrage sur soi à l'ouverture : délai accordé au GPS, et zoom minimal une fois centré. */
const AUTO_LOCATE_TIMEOUT_MS = 15_000;
const AUTO_LOCATE_MIN_ZOOM = 14;

/** Hauteur du profil d'altitude du bloc Général, en px : plus haut que celui des analyses. */
const PROFILE_HEIGHT_PX = 170;

/** Ancre du bloc de la carte, que « Afficher » ramène à l'écran (`useZoomOnMap`). */
const PLAN_MAP_ANCHOR = 'plan-carte';

/**
 * Graphes de l'onglet « graphiques » dépliés (`TrackChartStack`), chacun replié
 * à part ; choix gardé sur l'appareil. Altitude d'abord : elle garde l'axe de
 * gauche du graphe superposé.
 */
const ROUTE_GRAPH_FOLDS_DEFAULT = { altitude: true, vitesse: true };
type RouteGraph = keyof typeof ROUTE_GRAPH_FOLDS_DEFAULT;

/** Blocs dont un graphe porte « Voir sur la carte » de la pente. */
const GRADE_BLOCKS = ['profil', 'graphes'] as const;

/** Axe de l'altitude des graphes, seul ou superposé (à gauche). */
const ALTITUDE_AXIS: TrackYAxis = { id: 'altitude', color: ALTITUDE_COLOR, unit: 'm', orientation: 'left', domain: ['auto', 'auto'], tickFormatter: (v) => `${v}`, width: 44 };
/** Courbe de la vitesse prévue, seule ou superposée. */
const SPEED_SERIES: TrackSeries<RouteChartRow> = { kind: 'line', key: 'speed', name: 'Vitesse prévue', yAxisId: 'speed', color: SPEED_COLOR, width: 2, activeDotR: 5 };

const readPrefs = (): PlanningPrefs => jsonStore.read<PlanningPrefs>(PREFS_KEY) ?? {};
const writePrefs = (patch: PlanningPrefs): void => jsonStore.write(PREFS_KEY, { ...readPrefs(), ...patch });

/** Tronçon en échec, sur la carte (donnée de carte, donc en dur). */
const ERROR_COLOR = '#c62828';
/** Couleur de repli si celle de l'activité n'est pas un code couleur. */
const FALLBACK_COLOR = '#6a1b9a';
/**
 * Tracé et points intermédiaires toujours en bleu, celui de la voile, quelle
 * que soit l'activité : une activité verte ou rouge se confondrait avec le
 * départ ou l'arrivée.
 */
/** Épaisseur du tracé prêt et des morceaux colorés par la pente. */
const ROUTE_WEIGHT = 5;
/** Liseré blanc sous le tracé, sur le fond satellite, le même que celui des analyses. */
const HALO_STYLE = haloStyle(ROUTE_WEIGHT);
/**
 * Styles du tracé, constants : Leaflet ne refait `setStyle` que si l'objet
 * change. Un tronçon prêt garde `dashArray` explicite : Leaflet garderait
 * sinon le pointillé du tronçon en attente.
 */
const READY_STYLE: L.PathOptions = { color: ROUTE_COLOR, weight: ROUTE_WEIGHT, opacity: 0.9, dashArray: undefined, interactive: false };
const PENDING_STYLE: L.PathOptions = { color: ROUTE_COLOR, weight: 4, opacity: 0.55, dashArray: '6 8', interactive: false };
const ERROR_STYLE: L.PathOptions = { color: ERROR_COLOR, weight: 4, opacity: 0.9, dashArray: '6 8', interactive: false };
/** Trait invisible et large : le toucher qui insère un point n'a pas à viser un trait de 5 px. */
const HIT_STYLE: L.PathOptions = { color: ROUTE_COLOR, weight: 24, opacity: 0, bubblingMouseEvents: false };
const legStyle = (status: 'pending' | 'ready' | 'error'): L.PathOptions =>
  status === 'ready' ? READY_STYLE : status === 'error' ? ERROR_STYLE : PENDING_STYLE;

/** Style d'un morceau du tracé coloré par la pente, un par couleur. */
const gradeStyles = new Map<string, L.PathOptions>();
const gradeStyle = (color: string): L.PathOptions => {
  let style = gradeStyles.get(color);
  if (!style) {
    style = { color, weight: ROUTE_WEIGHT, opacity: 0.9, interactive: false };
    gradeStyles.set(color, style);
  }
  return style;
};

/**
 * Positions Leaflet d'un tracé ou d'un point, gardées tant que la géométrie
 * ne change pas : un rendu de la page (survol du profil, saisie, onglet) ne
 * redonne pas à la carte des tableaux neufs, qu'elle reprojetterait.
 */
const pathPositions = new WeakMap<ReadonlyArray<RoutePoint>, [number, number][]>();
const latLngsOf = (points: ReadonlyArray<RoutePoint>): [number, number][] => {
  let positions = pathPositions.get(points);
  if (!positions) {
    positions = points.map((p): [number, number] => [p.lat, p.lon]);
    pathPositions.set(points, positions);
  }
  return positions;
};
const pointPositions = new WeakMap<Waypoint, [number, number]>();
const latLngOf = (w: Waypoint): [number, number] => {
  let position = pointPositions.get(w);
  if (!position) {
    position = [w.lat, w.lon];
    pointPositions.set(w, position);
  }
  return position;
};
/** Sur une boucle, un seul repère au départ, qui est aussi l'arrivée : moitié vert, moitié rouge. */
const LOOP_FILL = `linear-gradient(90deg, ${START_COLOR} 50%, ${END_COLOR} 50%)`;

const safeColor = (color: string): string => (/^#[0-9a-f]{3,8}$/i.test(color) ? color : FALLBACK_COLOR);

/**
 * Repères des points, lettrés, gardés d'un rendu à l'autre : Leaflet ne les
 * redessine que s'ils changent. `fill` : fond CSS, couleur ou dégradé.
 */
const waypointIcons = divIconCache();
const waypointIcon = (label: string, fill: string, selected: boolean): L.DivIcon => waypointIcons(`${label}|${fill}|${selected}`, () => ({
  className: 'plan-marker',
  html: `<span class="plan-marker__dot${selected ? ' plan-marker__dot--selected' : ''}" style="background:${fill}">${label}</span>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
}));

const toWaypoint = (latlng: L.LatLng): Waypoint => ({ lat: latlng.lat, lon: latlng.lng });

/** Toucher de la carte, prise en main (toucher, glisser, zoomer), et vue retenue pour la prochaine ouverture. */
function MapEvents({ onTap, onTakeOver }: { onTap: (w: Waypoint) => void; onTakeOver: () => void }) {
  useMapEvents({
    click: (e) => {
      onTakeOver();
      onTap(toWaypoint(e.latlng));
    },
    dragstart: onTakeOver,
    zoomstart: onTakeOver,
    moveend: (e) => {
      const map = e.target as L.Map;
      const center = map.getCenter();
      writePrefs({ view: { lat: center.lat, lon: center.lng, zoom: map.getZoom() } });
    },
  });
  return null;
}

/** Aucune action à mener en quittant une carte vide : ce qui reste (nom, bips) est simplement abandonné. */
const noop = () => {};

/** Itinéraire rangé quitté par « Tout effacer », tel que « Précédent » le rend. */
interface ErasedRoute {
  route: PlannedRoute;
  /** Sa fiche, à retrouver dans la liste. */
  saved: NonNullable<RouteDraft['saved']>;
  savedRoute: PlannedRoute;
  openedActivityId: string | null | undefined;
  name: string;
  courseGuide: MarkGuideSettings | null;
  locked: boolean;
}

/**
 * Onglets sous la carte. `profil` : l'onglet « général » (ex-« Dénivelé »),
 * `ranger` : « enregistrer » ; clés gardées pour l'état mémorisé. Seul le
 * premier est ouvert au départ, comme dans les analyses. En voile et en surf
 * (lot 236) : `traceBalises`, « tracé et balises », le premier ; `parcours`
 * devenu « balises sonores », le dernier, fermé au départ ; `trace` et
 * `points` n'y servent plus. `graphes` : « graphiques » (lot 293), juste après
 * « général », fermé au départ ; ni en voile ni en surf.
 */
type PlanningSection = 'profil' | 'graphes' | 'surface' | 'parcours' | 'traceBalises' | 'trace' | 'points' | 'ranger' | 'liste';

const PLANNING_SECTION_DEFAULTS: Record<PlanningSection, boolean> = {
  profil: true,
  graphes: false,
  surface: false,
  parcours: false,
  traceBalises: true,
  trace: false,
  points: false,
  ranger: false,
  liste: false,
};

/**
 * Bloc d'un onglet, montré tant que l'onglet est ouvert (état mémorisé) ; son
 * titre le ferme. Il se redimensionne en hauteur sur ordinateur
 * (`ResizablePanel`, taille mémorisée sous `id`, à ne pas renommer).
 */
function PlanBlock({ id, label, open, onToggle, aside, helpKey, children }: {
  id: string;
  label: string;
  open: boolean;
  onToggle: () => void;
  aside?: ReactNode;
  /** Le « ? » du bloc, à droite de son titre ; son texte (`HelpText`) vient en tête des enfants. */
  helpKey?: string;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <ResizablePanel id={id} direction="vertical" minHeight={80} style={CARD_STYLE}>
      <div className="plan-block__head">
        <PanelTitle label={label} open={open} onToggle={onToggle} helpKey={helpKey} />
        {aside}
      </div>
      {children}
    </ResizablePanel>
  );
}

/** Liste du « ? » du tracé, lue ici : ouvrir une aide ne redessine pas toute la page. */
function PlanTraceHelp({ children }: { children: ReactNode }) {
  return useHelp('plan:trace')?.open ? <ul className="plan-help">{children}</ul> : null;
}

/**
 * Façon de relier les points : les types de voie cochés, et la ligne droite à
 * part. Toucher un type le coche ou le décoche (le dernier reste coché) ;
 * toucher « Ligne droite » la choisit seule. Sert à la barre au-dessus de la
 * carte (tout l'itinéraire et les points suivants) et au tronçon d'un point sélectionné ; sur
 * une trace importée, rien n'est coché, et choisir refait le tronçon. `straightOff` : mode
 * rendu quand on retouche « Ligne droite » allumée (le tronçon d'un point) ; sans lui, elle
 * reste allumée. `children` suit la ligne droite, dans la même rangée (le bouton « Boucle »,
 * au-dessus de la carte).
 */
function WayPicker({ mode, label, compact, className, style, straightOff, onChange, children }: {
  mode: RouteMode;
  label: string;
  compact?: boolean;
  className?: string;
  style?: React.CSSProperties;
  straightOff?: RouteMode;
  onChange: (mode: RouteMode) => void;
  children?: ReactNode;
}) {
  return (
    <WayTypeTabs checked={isWaysMode(mode) ? wayTypesOf(mode) : []} onToggle={(t) => onChange(toggleWayType(mode, t))} label={label}
      compact={compact} className={className} style={style}>
      <button type="button" className="ui-tab plan-modes__straight" aria-pressed={mode === 'straight'} title={STRAIGHT_HINT}
        onClick={() => onChange(mode === 'straight' && straightOff ? straightOff : 'straight')}>
        {STRAIGHT_LABEL}
      </button>
      {children}
    </WayTypeTabs>
  );
}

/** Types de voie cochés à l'arrivée sur une activité : les siens ; sans eux (voile), le mode par défaut. */
const activityMode = (activity: Activity | null): RouteMode => (activity ? waysMode(effectiveWayTypes(activity)) : null) ?? DEFAULT_ROUTE_MODE;

/** Pas des altitudes demandées à l'IGN pour une trace chargée : celui de l'activité, `null` en voile et en surf ; sans activité, celui de la course. */
const terrainStepOf = (activity: Activity | null): number | null =>
  activity ? resolveTerrainStepM(readStoredSettings(), activity) : getSportProfile('running').terrainElevationStepM;

const IMPORTED_ELEVATION_TEXT: Record<ImportedElevationStatus, string> = {
  searching: 'Altitude IGN en cours… (celle du GPS en attendant)',
  ign: 'Altitude IGN.',
  outside: "Altitude du GPS : le tracé est hors de la couverture de l'IGN.",
  error: "Altitude du GPS : l'IGN n'a pas répondu.",
};

function PlanningPage() {
  // Une activité cachée dans Réglages n'est ni proposée (`ActivitySheet`) ni reprise (§10, point 100).
  const { activities, isShown } = useVisibility();
  // Le fractionné ne se planifie pas : ses activités ne sont ni proposées ni reprises.
  const plannable = (a: Activity | null): a is Activity => a !== null && PLANNING_FAMILIES.includes(activityFamily(a)) && isShown(a);
  /** Itinéraire resté en cours à la dernière visite, lu une fois : il donne l'état de départ de la page. */
  const [draft] = useState(() => routeDraftStore.get());
  const [activityId, setActivityIdState] = useState<string | null>(
    () => (findActivity(activities, draft?.activityId ?? undefined)
      ?? [findActivity(activities, readPrefs().activityId), lastRecordActivity(), ...activities].find(plannable))?.id ?? null
  );
  const setActivityId = (id: string) => {
    setActivityIdState(id);
    writePrefs({ activityId: id });
  };
  const activity = findActivity(activities, activityId) ?? activities.find(plannable) ?? null;
  /** Parcours de balises (voile, surf) : balises numérotées, tronçons en ligne droite, bloc « Parcours » au lieu du dénivelé. */
  const markCourse = activity !== null && usesMarkCourse(activityFamily(activity));
  const distanceUnit = activity ? effectiveDistanceUnit(activity) : 'km';
  const speedUnit = activity ? effectiveSpeedUnit(activity) : 'kmh';
  /** Le kilomètre-effort (100 m de D+ comptent 1 km), dit dans l'unité de distance de l'activité. */
  const effortDistance = `${commaDecimal(toFixedNumber(toDisplayDistance(1000, distanceUnit), 2))} ${DISTANCE_UNIT_SYMBOL[distanceUnit]}`;
  const minGainM = ELEVATION_PRESETS.route.minGainM;
  const gradeRange = useMemo(() => (activity ? effectiveGradeRange(activity) : null), [activity]);
  const color = safeColor(activity?.color ?? FALLBACK_COLOR);
  /** Famille de l'activité planifiée : son fond de carte, celui de ses analyses. */
  const mapFamily = activity ? activityFamily(activity) : 'course';
  const satellite = useMapBase(mapFamily)[0] === 'satellite';
  const riderKg = useRunnerProfile().profile.weightKg;
  /** Réglage du temps estimé : niveau de l'activité dans Réglages ; `null` en voile. */
  const learnedMs = useLearnedPace(activity).speedMs;
  const durationSettings = useMemo(() => (activity ? effectiveDurationSettings(activity, riderKg, learnedMs) : null), [activity, riderKg, learnedMs]);
  const pace = useMemo(() => (activity ? effectivePace(activity, learnedMs) : null), [activity, learnedMs]);

  const vehicle = routeVehicle(activity ? activityTreatment(activity) : 'course');
  /** Retour d'une boucle : au plus tant de fois l'aller (Réglages) ; `null` en voile. */
  const loopRatio = useMemo(() => (activity ? effectiveLoopReturnRatio(activity) : null), [activity]);
  // Types de voie de l'activité à l'ouverture et à chaque changement d'activité, puis ceux que l'on coche ; mode « Boucle »
  // tel que laissé la dernière fois, jamais sur un parcours de balises. Un itinéraire resté en cours garde les siens.
  const [initialRoute] = useState((): InitialPlannedRoute => draft ?? {
    route: EMPTY_ROUTE, mode: activityMode(activity), loop: readPrefs().loop === true && !markCourse, importedElevation: null,
  });
  const planner = usePlannedRoute(vehicle, initialRoute, { maxReturnRatio: loopRatio });
  const { route, mode } = planner;
  /** Mode « Boucle » : l'itinéraire reste bouclé, le retour évite l'aller. */
  const loopOn = planner.loop && !markCourse;
  /** Mode des éditions : sur un parcours de balises, toujours la ligne droite ; le type de voie choisi reste pour les autres activités. */
  const editMode: RouteMode = markCourse ? 'straight' : mode;
  const library = useRouteLibrary();
  /** Programme Windows : l'itinéraire supprimé part à la corbeille, et les boutons de confirmation le disent. */
  const toTrash = useDeletesToTrash();
  /** « Mes itinéraires » : sans ceux d'une activité cachée. */
  const listedRoutes = useMemo(() => shownRoutes(library.routes, activities, isShown), [library.routes, activities, isShown]);
  const { go, canGo } = useGoOnRoute();

  /** Types de voie cochés au-dessus de la carte : ceux de tout l'itinéraire, recalculé, et des points suivants (annulable). */
  const chooseMode = (next: RouteMode) => planner.chooseMode(next, (r) => setRouteMode(r, next, mode));

  /** Bouton « Boucle » : allumé, l'itinéraire se boucle ; éteint, le retour est retiré (annulable). Retenu pour la prochaine ouverture. */
  const toggleLoop = () => {
    planner.setLoop(!planner.loop);
    writePrefs({ loop: !planner.loop });
  };

  /**
   * Activité choisie dans le menu : ses types de voie, appliqués à tout
   * l'itinéraire avec ses règles d'accès ; passer à la voile ou au surf redresse les
   * tronçons calculés et éteint la boucle, en revenir les recalcule (annulable).
   */
  const chooseActivity = (id: string) => {
    setActivityId(id);
    // Choisie à la main : elle se compare désormais à la fiche, et s'enregistre même si la page la montrait déjà.
    setOpenedActivityId(undefined);
    const next = findActivity(activities, id);
    const nextMode = activityMode(next);
    const nextFamily = next ? activityFamily(next) : 'course';
    const nextEdit = usesMarkCourse(nextFamily) ? 'straight' : nextMode;
    const nextVehicle = routeVehicle(next ? activityTreatment(next) : 'course');
    planner.chooseMode(nextMode, (r) => setRouteMode(r, nextEdit, editMode, nextVehicle !== vehicle),
      usesMarkCourse(nextFamily) ? false : undefined);
  };

  const [map, setMap] = useState<L.Map | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  /** Carte verrouillée : un toucher ou un glissement n'y change pas l'itinéraire. */
  const [locked, setLocked] = useState(draft?.locked ?? false);
  /** Le point survolé sur le profil vit dans le magasin du survol : la page ne se redessine pas à chaque mouvement. */
  useResetChartHover(null);
  const { open, toggle } = useOpenSections<PlanningSection>('planning', PLANNING_SECTION_DEFAULTS);

  // Itinéraire enregistré en cours d'édition, et l'état enregistré, pour savoir s'il a changé.
  const [current, setCurrent] = useState<SavedRoute | null>(null);
  const [savedRoute, setSavedRoute] = useState<PlannedRoute>(EMPTY_ROUTE);
  /** Activité posée à l'ouverture de l'itinéraire rangé, connue de sa fiche ou non ; `undefined` : celle de la fiche. */
  const [openedActivityId, setOpenedActivityId] = useState<string | null | undefined>(undefined);
  /** Itinéraire rangé que modifie celui repris de l'appareil, le temps que la liste soit lue ; `null` ensuite. */
  const [awaited, setAwaited] = useState(draft?.saved ?? null);
  if (awaited !== null && (library.loaded || library.error !== null)) {
    setAwaited(null);
    // Changé ou supprimé depuis (synchronisation, autre onglet) : pas de rattachement, « Enregistrer » en fera un nouveau.
    setCurrent(library.routes.find((r) => r.base === awaited.base && r.record.updatedAt === awaited.updatedAt) ?? null);
  }
  /** Itinéraire rangé quitté par « Tout effacer », tant que « Précédent » peut le rendre ; `null` sinon. */
  const [erased, setErased] = useState<ErasedRoute | null>(null);
  const [name, setName] = useState(draft?.name ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** Itinéraire dont l'image de partage est ouverte (« Partager l'image » du menu « … » de la page). */
  const [sharingImage, setSharingImage] = useState<SavedRoute | null>(null);
  /** Échec du chargement d'un GPX, montré dans le bloc Tracé. */
  const [loadError, setLoadError] = useState<string | null>(null);

  // Recherche d'un lieu.
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [candidate, setCandidate] = useState<Place | null>(null);
  // Le retour d'Android ferme la fiche du point ou le lieu proposé avant de quitter la page (lot 158).
  const selectedOpen = selected !== null;
  const candidateOpen = candidate !== null;
  useEffect(() => (selectedOpen ? pushBackLayer(() => setSelected(null)) : undefined), [selectedOpen]);
  useEffect(() => (candidateOpen ? pushBackLayer(() => setCandidate(null)) : undefined), [candidateOpen]);

  // Ma position : celle de l'enregistrement s'il tourne (il tient le GPS), sinon une lecture unique.
  const recording = useRecorderStatus() !== 'idle';
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);

  const [initialView] = useState(() => readPrefs().view ?? { lat: DEFAULT_MAP_CENTER[0], lon: DEFAULT_MAP_CENTER[1], zoom: 13 });
  /** Vrai dès que l'utilisateur ou la page a déplacé la carte : le centrage sur soi à l'ouverture n'a plus lieu. */
  const tookOver = useRef(draft !== null);
  const takeOver = () => {
    tookOver.current = true;
  };

  const points = useMemo(() => routePoints(route), [route]);
  const totals = useMemo(() => routeTotals(route, minGainM), [route, minGainM]);
  /** Source de l'altitude d'une trace chargée, dite tant qu'une trace importée est sur la carte. */
  const importedElevationText =
    planner.importedElevation !== null && hasImportedLeg(route) ? IMPORTED_ELEVATION_TEXT[planner.importedElevation] : null;
  const surfaces = useMemo(() => routeSurfaces(route.legs), [route.legs]);
  /**
   * « Voir sur la carte » du bloc Surface, et celui de la pente sous le graphe
   * du dénivelé : le tracé prend les couleurs du revêtement ou de la pente tant
   * que leur bloc est ouvert, à la place du bleu ; un tronçon en calcul ou en
   * échec garde son pointillé. Un seul à la fois : en allumer un éteint l'autre.
   * Bloc rouvert, rien ne se rallume (`useMapHighlight`).
   */
  const graphsOpen = !markCourse && open.graphes;
  const highlightTabs = { profil: !markCourse && open.profil, graphes: graphsOpen, surface: !markCourse && open.surface };
  const highlight = useMapHighlight<keyof typeof highlightTabs, { surface: SurfaceCategory }>(highlightTabs);
  const colors = traceColorToggles(highlight, highlightTabs, GRADE_BLOCKS);
  const { surfaceOnMap, gradeOnMap } = colors;
  // Le tronçon d'un graphe montré remplace ces couleurs (le revêtement choisi, lui, partage déjà sa surbrillance).
  if (highlight.zoomPanel !== null && (surfaceOnMap || gradeOnMap)) colors.clearColors();
  /** Dans l'autre sens, allumer ces couleurs retire le tronçon montré ; le zoom du graphe reste. */
  const clearZoomPath = () => {
    if (highlight.zoomPanel !== null) highlight.show(highlight.zoomPanel, null);
  };
  const toggleSurfaceOnMap = () => {
    clearZoomPath();
    colors.toggleSurfaceOnMap();
  };
  const toggleGradeOnMap = () => {
    clearZoomPath();
    colors.toggleGradeOnMap();
  };
  /** Revêtement choisi dans la barre, en surbrillance sur la carte. */
  const selectedSurface = highlight.shownIn('surface');
  /** Morceaux du tracé par revêtement, calculés une fois pour « Voir sur la carte » et la surbrillance. */
  const surfacePathsWanted = surfaceOnMap || selectedSurface !== null;
  const allSurfacePaths = useMemo(() => (surfacePathsWanted ? routeSurfacePaths(route.legs) : null), [surfacePathsWanted, route.legs]);
  const legSurfacePaths = surfaceOnMap ? allSurfacePaths : null;
  const shownSurfacePaths = useMemo(
    () => (selectedSurface && allSurfacePaths ? allSurfacePaths.flatMap((paths) => paths ?? []) : null),
    [selectedSurface, allSurfacePaths]
  );
  const firstError = route.legs.find((l) => l.status === 'error')?.error ?? null;
  const distances = useMemo(() => waypointDistances(route), [route]);
  const looped = isLooped(route);
  /** Retour de la boucle en mode « Boucle », quand il se calcule à part (`loopReturn`). */
  const returnLeg = loopOn && looped ? route.legs[route.legs.length - 1] : undefined;
  const returnMark = returnLeg?.loopReturn;
  const returnPending = returnLeg?.status === 'pending' && returnMark !== undefined;
  /** Tronçons de l'aller encore en calcul : le retour attend qu'ils le soient tous. */
  const tracePending = totals.pendingLegs - (returnPending ? 1 : 0);
  /** Ligne d'état du retour calculé : longueur, rapport à l'aller, part commune avec lui. */
  const returnStatus = (() => {
    if (!returnMark || returnLeg?.status !== 'ready') return null;
    if (!returnMark.outcome || returnMark.sharedM === undefined) return 'Retour enregistré avec l\'itinéraire.';
    const n = route.waypoints.length;
    const returnM = distances[n - 1].legM;
    const outboundM = distances[n - 2].cumulativeM;
    const km = (m: number) => formatDistance(m, distanceUnit, 1);
    const variant = returnMark.variant > 0 ? ` (variante ${returnMark.variant + 1})` : '';
    if (returnMark.outcome === 'avoided') {
      const ratio = outboundM > 0 ? ` (${commaDecimal(toFixedNumber(returnM / outboundM, 2))} × l'aller)` : '';
      return `Retour par d'autres voies${variant} : ${km(returnM)}${ratio}, ${km(returnMark.sharedM)} sur l'aller.`;
    }
    const why = returnMark.tooLong
      ? 'Aller trop long pour éviter ses voies'
      : `Pas de retour par d'autres voies sous ${loopRatio ?? '—'} × l'aller`;
    return `${why} : retour le plus court${variant}, ${km(returnMark.sharedM)} sur l'aller. Posez des points sur le retour pour le modeler.`;
  })();
  /** Nom des points : numéros des balises (voile, surf), lettres ailleurs. */
  const label = markCourse ? markLabel : waypointLabel;
  /** Nom d'un point ; sur une boucle, l'arrivée est le départ : A, ou 1. */
  const pointLabel = (i: number) => label(looped && i === route.waypoints.length - 1 ? 0 : i);
  /** Nom d'un point au milieu du parcours, en toutes lettres. */
  const pointName = (i: number) => (markCourse ? `Balise ${label(i)}` : `Point ${label(i)}`);
  const legs = useMemo(() => (markCourse ? courseLegs(route) : []), [markCourse, route]);
  /** Bips d'approche propres au parcours (`null` : ceux de l'activité), et l'éditeur ouvert ou non. */
  const [courseGuide, setCourseGuide] = useState<MarkGuideSettings | null>(draft?.markGuide ?? null);
  const [beepsOpen, setBeepsOpen] = useState(false);
  const activityGuide = useMemo(() => (activity && markCourse ? effectiveMarkGuide(activity) : null), [activity, markCourse]);
  const guide = courseGuide ?? activityGuide;
  /** Fond d'un point de la liste : départ en vert, arrivée en rouge, les autres en bleu, comme le tracé. */
  const pointFill = (i: number) => (i === 0 ? START_COLOR : i === route.waypoints.length - 1 ? END_COLOR : ROUTE_COLOR);
  /** Fond d'un repère sur la carte : sur une boucle, le repère unique A porte départ et arrivée. */
  const markerFill = (i: number) => (i === 0 && looped ? LOOP_FILL : pointFill(i));

  const dirty = current !== null
    ? isOpenedRouteChanged(
      { record: current.record, savedRoute, openedActivityId }, { route, name, activityId: activity?.id ?? null, markGuide: courseGuide }
    )
    : route.waypoints.length > 0 || courseGuide !== null;
  /** Source de l'altitude à ranger avec l'itinéraire ; `null` : inconnue, ou sans trace importée. */
  const settledElevation = isSettledElevation(planner.importedElevation) && hasImportedLeg(route) ? planner.importedElevation : null;
  /**
   * Altitude de l'IGN reçue à l'ouverture d'un itinéraire enregistré qui ne l'avait pas : rien ne s'écrit seul, et ce n'est
   * pas une modification (aucune question en quittant), mais « Enregistrer » peut la garder.
   */
  const elevationToSave = current !== null && settledElevation === 'ign' && routeImportedElevation(current.record) !== 'ign';
  /** Itinéraire en cours gardé sur l'appareil : pas enregistré, et au moins un point. */
  const keptAside = dirty && route.waypoints.length > 0;
  /** Départ retenu par la fenêtre « Itinéraire pas enregistré » ; `null` : fenêtre fermée. */
  const [leaving, setLeaving] = useState<LeaveChoice | null>(null);
  // Sans point, rien ne serait gardé (nom, bips, itinéraire rangé vidé) : partir ou rester, sans « Garder pour plus tard ».
  useLeaveWarning(!dirty ? null
    : keptAside ? { ask: setLeaving, discard: () => forgetRoute() }
      : { message: 'L\'itinéraire en cours n\'est pas enregistré. Quitter quand même ?', discard: noop });
  useEffect(() => {
    routeDraftStore.set(keptAside
      ? {
        route, mode, loop: planner.loop, name, activityId: activity?.id ?? null, markGuide: courseGuide, locked,
        saved: current ? { base: current.base, updatedAt: current.record.updatedAt } : awaited,
        importedElevation: planner.importedElevation,
      }
      : null);
  }, [keptAside, route, mode, planner.loop, name, activity, courseGuide, locked, current, awaited, planner.importedElevation]);
  /** Altitude reçue pendant une écriture en cours ; `null` : aucune. */
  const adoptedWhileSaving = useRef<((r: PlannedRoute) => PlannedRoute) | null>(null);
  /**
   * Altitude de l'IGN reçue : les copies de l'itinéraire gardées par la page la prennent aussi. Sans cela, la fiche
   * ouverte passerait pour modifiée, et « Précédent » ne rattacherait plus l'itinéraire effacé au sien.
   */
  const adoptElevation = (change: (r: PlannedRoute) => PlannedRoute) => {
    adoptedWhileSaving.current = change;
    setSavedRoute(change);
    setErased((e) => e && { ...e, route: change(e.route), savedRoute: change(e.savedRoute) });
  };
  // Trace chargée dont l'altitude était encore demandée à la fermeture : la demande est refaite.
  useEffect(() => {
    if (draft?.importedElevation === 'searching') planner.loadImported(draft.route, terrainStepOf(activity), undefined, undefined, adoptElevation);
    // Une fois, à l'ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /**
   * Nom du tracé en cours (`routeDisplayName`) : le nom saisi, sinon le nom donné d'office, d'après le genre du
   * tracé, le lieu de l'itinéraire rangé et son jour de création (aujourd'hui s'il n'est pas rangé).
   */
  const nameSource: RouteNameSource = {
    name: name.trim(), place: current?.record.place, waypoints: route.waypoints, createdAt: current?.record.createdAt ?? new Date().toISOString(),
  };
  /** Nom donné d'office, montré dans le champ tant qu'aucun nom n'est saisi. */
  const composedName = routeDisplayName({ ...nameSource, name: '' });

  // --- Profil d'altitude ---

  /** Profil à pas régulier ; ses lignes portent la position du repère de survol sur la carte. */
  const profile = useMemo(() => routeProfileRows(points), [points]);
  /** Temps estimé, sur les totaux et le profil déjà calculés. */
  const durationS = useMemo(() => estimateDurationFromProfile(totals, profile, durationSettings), [totals, profile, durationSettings]);
  const { zoom, zoomSource: profileZoom, profileDist, chartRows, gradeStops, gradientId, readProfile } = useRouteProfileChart(profile, distanceUnit, gradeRange);
  const hasElevation = totals.gainM !== null && chartRows.some((r) => r.altitude !== null);

  // --- Graphiques (lot 293) : altitude colorée par la pente et vitesse prévue, la pile des analyses (`TrackChartStack`) ---

  /** Le tracé a une altitude quelque part (le profil compact, lui, ne voit que sa plage zoomée). */
  const routeHasElevation = useMemo(() => totals.gainM !== null && profile.some((row) => row.eleM !== null), [totals.gainM, profile]);
  /** Vitesse prévue et temps écoulé le long du profil, du modèle du temps estimé ; `null` en voile ou sans tracé. */
  const speedProfile = useMemo(
    () => (graphsOpen ? estimatedSpeedProfile(totals, profile, durationSettings) : null),
    [graphsOpen, totals, profile, durationSettings]
  );
  const inverse = isInverseUnit(speedUnit);
  const routeCharts = useRouteCharts({
    profile, profileDist, speedMs: speedProfile?.speedMs ?? null, speedUnit, distanceUnit, inverse, gradeRange, needed: graphsOpen,
  });
  const graphFolds = useOpenSections<RouteGraph>('planning.graphes', ROUTE_GRAPH_FOLDS_DEFAULT);
  const [chartMode, setChartMode] = useState<ChartMode>('separate');
  const graphGradientId = useId();
  /** Autre itinéraire (ouvert, chargé, neuf, supprimé) : le profil et les graphes reviennent à « tout voir ». */
  const resetZooms = () => {
    zoom.reset();
    routeCharts.zoom.reset();
  };

  /**
   * « Afficher » et « +carte » du profil de « général » et des graphes (`useZoomOnMap`), comme dans les analyses :
   * tronçon en violet, carte cadrée dessus, et au téléphone la carte en plein écran avec les graphes du panneau
   * dessous. Toucher la carte, lui, pose toujours un point : il ne l'agrandit pas.
   */
  const narrow = useNarrowScreen();
  const { mapExpanded, setMapExpanded, zoomOnMap } = useExpandedAnalysisMap({
    // Le point sélectionné et la recherche se ferment d'abord (leur retour d'Android avec eux).
    onOpen: () => {
      setSelected(null);
      setCandidate(null);
      setResults(null);
    },
    highlight,
    points: profile,
    charts: {
      profil: { zoom: profileZoom, axis: profileDist },
      graphes: { zoom: routeCharts.zoom, axis: profileDist },
    },
    narrow,
    mapAnchorId: PLAN_MAP_ANCHOR,
  });
  /** Emprise du tracé, où la carte plein écran se cadre faute de tronçon montré. */
  const profileBounds = useMemo(() => trackBounds(profile), [profile]);

  const distanceSymbol = DISTANCE_UNIT_SYMBOL[distanceUnit];
  const speedAxis: TrackYAxis = {
    id: 'speed', color: SPEED_COLOR, unit: speedUnitLabel(speedUnit, distanceUnit), domain: inverse ? ['auto', 'auto'] : [0, 'auto'], reversed: inverse,
    tickFormatter: (v) => formatSpeedValue(v, speedUnit), width: 46,
  };
  const altitudeGraph: StackChart<RouteChartRow, RouteGraph> = {
    key: 'altitude', label: 'Altitude', color: ALTITUDE_COLOR,
    value: (i) => ({ text: profile[i] ? profileAltitudeText(profile[i]) : '—', color: ALTITUDE_COLOR }),
    separate: {
      axis: ALTITUDE_AXIS,
      series: (v, id) => ({
        kind: 'area', key: 'altitude', name: 'Altitude', yAxisId: 'altitude', color: ALTITUDE_COLOR, width: 2, activeDotR: 5, fillOpacity: 0.35, gradient: { id, stops: v.stops },
      }),
    },
    overlay: {
      axis: ALTITUDE_AXIS,
      series: (v, id) => ({
        kind: 'area', key: 'altitude', name: 'Altitude', yAxisId: 'altitude', color: ALTITUDE_COLOR, width: 1.5, activeDotR: 4, fillOpacity: 0.3, gradient: { id, stops: v.stops },
      }),
    },
    below: gradeRange && (
      <GradeLegendRow label="Altitude colorée par la pente, montée ou descente :" gradeRange={gradeRange} onMap={gradeOnMap} onToggleMap={toggleGradeOnMap} />
    ),
  };
  const speedGraph: StackChart<RouteChartRow, RouteGraph> = {
    key: 'vitesse', label: 'Vitesse prévue', color: SPEED_COLOR,
    value: (i) => ({ text: formatLandSpeed(speedProfile?.speedMs[i] ?? null, speedUnit, distanceUnit), color: SPEED_COLOR }),
    separate: { axis: speedAxis, series: () => SPEED_SERIES },
    overlay: { axis: speedAxis, series: () => SPEED_SERIES },
  };
  /** Graphes que l'itinéraire peut montrer : l'altitude s'il en a, la vitesse prévue s'il a un temps estimé. */
  const graphCharts: StackChart<RouteChartRow, RouteGraph>[] = [
    ...(routeHasElevation ? [altitudeGraph] : []),
    ...(speedProfile ? [speedGraph] : []),
  ];
  const altitudeGraphShown = graphsOpen && shownCharts(graphCharts, graphFolds.open).some((c) => c.key === 'altitude');
  /** Distance du point survolé, et le temps écoulé estimé quand il y en a un : « 12,3 km · ≈ 1 h 05 ». */
  const graphAt = (i: number) => {
    const at = profileDistanceText(profileDist[i], distanceUnit);
    const elapsed = speedProfile?.elapsedS[i];
    return elapsed !== undefined ? `${at} · ≈ ${formatDuration(elapsed * 1000)}` : at;
  };
  /** Pile des graphes, dans son panneau et sous la carte en plein écran (`idSuffix` y distingue les dégradés). */
  const graphStack = (idSuffix: string) => (
    <TrackChartStack charts={graphCharts} folds={graphFolds} mode={chartMode} zoom={routeCharts.zoom} rowsAt={routeCharts.rowsAt}
      stopsAt={routeCharts.stopsAt} x={distanceX(distanceSymbol)} axis={profileDist} atLabel={graphAt} syncId="planning"
      onShowOnMap={() => zoomOnMap.show('graphes')} gradientId={graphGradientId} idSuffix={idSuffix} />
  );
  /** Profil compact de « général », dans son panneau et sous la carte en plein écran (`gradientSuffix`). */
  const profileChart = (gradientSuffix: string) => (
    <ElevationProfileMini rows={chartRows} stops={gradeStops} gradientId={`${gradientId}${gradientSuffix}`} distanceSymbol={distanceSymbol}
      zoom={zoom} read={readProfile} onShowOnMap={() => zoomOnMap.show('profil')}
      height={PROFILE_HEIGHT_PX} grid />
  );

  /**
   * Tracé coloré par la pente, sur les lignes du profil (tous les 10 m), tant que le bloc Général est ouvert, ou
   * « graphiques » avec l'altitude dépliée.
   */
  const gradePaths = useMemo(
    () => (!markCourse && (open.profil || altitudeGraphShown) && gradeOnMap && hasElevation && gradeRange
      ? gradeColorPaths(profile.map((row): [number, number] => [row.lat, row.lon]), profile.map((row) => row.grade), gradeRange)
      : null),
    [markCourse, open.profil, altitudeGraphShown, gradeOnMap, hasElevation, gradeRange, profile]
  );

  // --- Carte ---

  const onMapTap = (w: Waypoint) => {
    // Un toucher ferme d'abord ce qui est ouvert, sans poser de point par mégarde.
    if (selected !== null || candidate !== null || results !== null) {
      setSelected(null);
      setCandidate(null);
      setResults(null);
      return;
    }
    if (locked) return;
    planner.add(w, editMode);
  };

  /** Le verrouillage ferme le bandeau d'un point ou d'un lieu proposé : plus rien à modifier sur la carte. */
  const toggleLock = () => {
    if (!locked) {
      setSelected(null);
      setCandidate(null);
    }
    setLocked(!locked);
  };

  /** Point choisi dans la liste : même bandeau qu'au toucher sur la carte, carte centrée dessus. */
  const selectPoint = (index: number) => {
    const w = route.waypoints[index];
    if (!w) return;
    setCandidate(null);
    setResults(null);
    setSelected(index);
    map?.panTo([w.lat, w.lon]);
  };

  const fitTo = (r: PlannedRoute) => {
    const bounds = trackBounds(routePoints(r).length > 0 ? routePoints(r) : r.waypoints);
    takeOver();
    if (map && bounds) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 16 });
  };

  /**
   * Gestionnaires des tracés et des repères, gardés d'un rendu à l'autre :
   * un trait ou un repère les débranche et les rebranche dès qu'ils changent.
   */
  const legCount = route.legs.length;
  const insertPoint = planner.insert;
  const legHandlers = useMemo(() => Array.from({ length: legCount }, (_, i): L.LeafletEventHandlerFnMap => ({
    click: (e) => {
      setSelected(null);
      setCandidate(null);
      insertPoint(i, toWaypoint(e.latlng));
    },
  })), [legCount, insertPoint]);
  const waypointCount = route.waypoints.length;
  const movePoint = planner.move;
  const markerHandlers = useMemo(() => Array.from({ length: waypointCount }, (_, i): L.LeafletEventHandlerFnMap => (locked ? {} : {
    click: () => {
      setCandidate(null);
      setSelected(i);
    },
    dragend: (e) => movePoint(i, toWaypoint((e.target as L.Marker).getLatLng()), editMode),
  })), [waypointCount, movePoint, editMode, locked]);

  // --- Recherche ---

  // Une recherche en cours est abandonnée quand une autre part, ou en quittant la page : une réponse périmée ne remplace pas la dernière demande.
  const searchControl = useRef<AbortController | null>(null);
  useEffect(() => () => searchControl.current?.abort(), []);

  const onSearch = async (e: FormEvent) => {
    e.preventDefault();
    const text = query.trim();
    if (text === '') return;
    searchControl.current?.abort();
    const controller = new AbortController();
    searchControl.current = controller;
    setSearching(true);
    setSearchError(null);
    try {
      const center = map?.getCenter();
      const found = await searchPlaces(text, center ? { lat: center.lat, lon: center.lng } : undefined, controller.signal);
      if (controller.signal.aborted) return;
      setResults(found);
      if (found.length === 0) setSearchError('Aucun lieu trouvé.');
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setResults(null);
      setSearchError(plainError(err, 'Recherche impossible.'));
    } finally {
      if (searchControl.current === controller) setSearching(false);
    }
  };

  const choosePlace = (place: Place) => {
    setResults(null);
    setSelected(null);
    setCandidate(place);
    takeOver();
    map?.setView([place.lat, place.lon], Math.max(map.getZoom(), 15));
  };

  const locate = async () => {
    takeOver();
    setLocating(true);
    setLocateError(null);
    try {
      const fix = recording ? getLastFix() : await currentPosition();
      if (!fix) throw new Error('Aucune position reçue pour l\'instant.');
      setSelected(null);
      setResults(null);
      setCandidate({ label: 'Votre position', detail: '', lat: fix.lat, lon: fix.lon });
      map?.setView([fix.lat, fix.lon], Math.max(map.getZoom(), 15));
    } catch (err) {
      setLocateError(plainError(err, 'Position introuvable.'));
    } finally {
      setLocating(false);
    }
  };

  // --- Enregistrement ---

  /**
   * Tronçons restés en ligne droite faute de calcul : on demande avant de les
   * enregistrer ou de les exporter tels quels (« Partir » suivrait la ligne droite).
   */
  const failedLegsQuestion = (verb: string): string | null => {
    const n = totals.errorLegs;
    if (n === 0) return null;
    return n > 1
      ? `${n} tronçons n'ont pas pu être calculés : ils seront ${verb}s en ligne droite. Continuer ?`
      : `Un tronçon n'a pas pu être calculé : il sera ${verb} en ligne droite. Continuer ?`;
  };

  /**
   * Cherche en fond le lieu d'un itinéraire sans nom saisi (`findRoutePlace`), qui compose son nom donné d'office ;
   * l'itinéraire ouvert prend la fiche complétée s'il n'a pas été rangé de nouveau entre-temps.
   */
  const locatePlace = (saved: SavedRoute) => {
    void findRoutePlace(saved).then((found) => {
      if (found) setCurrent((c) => (c?.base === found.base && c.record.updatedAt === found.record.updatedAt ? found : c));
    });
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setMessage(null);
    adoptedWhileSaving.current = null;
    try {
      // Sans nom saisi, la fiche garde un nom vide : le nom est donné d'office à la lecture.
      const finalName = name.trim();
      const saved = await library.save(
        route, { name: finalName, activityId: activity?.id ?? null, markGuide: courseGuide, importedElevation: settledElevation }, current ?? undefined
      );
      setCurrent(saved);
      // Altitude reçue pendant l'écriture : l'itinéraire rangé la prend aussi, sinon il passerait pour modifié.
      const adopted = adoptedWhileSaving.current as ((r: PlannedRoute) => PlannedRoute) | null;
      setSavedRoute(adopted ? adopted(route) : route);
      setOpenedActivityId(saved.record.activityId);
      setName(finalName);
      locatePlace(saved);
      setMessage(`Enregistré dans ${ROUTES_DIR}/${saved.base}.json, avec son GPX.`);
    } catch (err) {
      setMessage(plainError(err, 'Enregistrement impossible.'));
    } finally {
      setSaving(false);
    }
  };

  /** Fait `go` si l'itinéraire en cours peut être abandonné : rien à perdre, ou confirmé. */
  const askDiscard = (go: () => void) =>
    askThen(dirty ? 'L\'itinéraire en cours n\'est pas enregistré. L\'abandonner ?' : null, go, { danger: true });

  const openSaved = (saved: SavedRoute) => askDiscard(() => showSaved(saved));

  const showSaved = (saved: SavedRoute) => {
    const known = findActivity(activities, saved.record.activityId);
    const openedActivity = known ?? activity;
    const openedMarkCourse = openedActivity !== null && usesMarkCourse(activityFamily(openedActivity));
    // Une boucle rouvre le mode « Boucle », son retour pris tel quel : rien à recalculer, rien à enregistrer.
    const read = recordToRoute(saved.record);
    const looping = !openedMarkCourse && isLooped(read);
    const opened = looping ? acceptLoopReturn(read) : read;
    // Un parcours de balises va de balise en balise : un tronçon calculé d'avant est redressé, à enregistrer.
    // Les cases sont celles de l'activité de l'itinéraire ; rien n'est recalculé.
    const shown = openedMarkCourse ? straightenRoute(opened) : opened;
    const openedMode = known ? activityMode(known) : undefined;
    // Trace d'un GPX dont la fiche ne dit pas d'où vient l'altitude : elle est demandée à l'IGN, comme au chargement d'un GPX.
    const elevation = routeImportedElevation(saved.record);
    const stepM = openedMarkCourse || saved.readOnly || elevation !== null || !hasImportedLeg(opened) ? null : terrainStepOf(openedActivity);
    if (stepM !== null) planner.loadImported(shown, stepM, openedMode, looping, adoptElevation);
    else planner.replace(shown, openedMode, looping, elevation);
    setCourseGuide(routeMarkGuide(saved.record));
    setLocked(true);
    setCurrent(saved);
    setSavedRoute(opened);
    setOpenedActivityId(openedActivity?.id ?? null);
    setName(saved.record.name);
    if (known) setActivityId(known.id);
    setSelected(null);
    setMessage(null);
    resetZooms();
    fitTo(opened);
    locatePlace(saved);
  };

  /** Itinéraire rangé quitté : ce qui suit sur la carte est un itinéraire neuf, sans nom ni bips propres. */
  const detachSaved = () => {
    setCurrent(null);
    setAwaited(null);
    setSavedRoute(EMPTY_ROUTE);
    setName('');
    setCourseGuide(null);
    resetZooms();
  };

  /** Page rendue à un itinéraire neuf et vide, sans « Précédent » possible. */
  const blankPage = () => {
    planner.replace(EMPTY_ROUTE);
    detachSaved();
    setLocked(false);
    setSelected(null);
    setMessage(null);
  };

  const startNew = () => askDiscard(blankPage);

  /**
   * « Supprimer » en quittant : l'itinéraire en cours est oublié pour de bon. La page est vidée avant le départ, sinon
   * un tronçon calculé entre-temps le garderait de nouveau ; l'itinéraire rangé qu'il modifiait n'est pas touché.
   */
  const forgetRoute = () => {
    blankPage();
    routeDraftStore.set(null);
  };

  /**
   * Corbeille de la carte et « Tout effacer » : carte vidée sans question, « Précédent » rend le tracé. Un itinéraire
   * rangé est quitté, jamais modifié : la carte repart sur un neuf, et « Précédent » le rend rattaché au sien.
   */
  const eraseRoute = () => {
    const saved = current ? { base: current.base, updatedAt: current.record.updatedAt } : awaited;
    if (saved) {
      setErased({ route, saved, savedRoute, openedActivityId, name, courseGuide, locked });
      detachSaved();
      setMessage(null);
    }
    planner.clear();
    setLocked(false);
    setSelected(null);
    setOpenMark(null);
  };
  /** Rien à effacer, ou un enregistrement en cours : il rattacherait la carte vidée à l'itinéraire qu'il range. */
  const cannotErase = route.waypoints.length === 0 || saving;
  // « Précédent » a rendu l'itinéraire rangé effacé : son rattachement se refait comme à la reprise de la page (`awaited`).
  if (erased !== null && route === erased.route) {
    setErased(null);
    setAwaited(erased.saved);
    setSavedRoute(erased.savedRoute);
    setOpenedActivityId(erased.openedActivityId);
    setName(erased.name);
    setCourseGuide(erased.courseGuide);
    setLocked(erased.locked);
  }

  /** Montre un tracé lu dans un fichier, à la place de l'itinéraire en cours. */
  const showLoaded = (loaded: PlannedRoute, trackType: string | undefined, loadedName: string) => {
    // Activité devinée parmi celles qui se planifient (ni cachée, ni de l'Entraînement), ses types de voie cochés avec elle.
    const sport = guessSport(trackType);
    const guessed = sport ? activities.find((a) => a.base === sport && plannable(a)) : undefined;
    // La trace reste telle quelle : pas de mode « Boucle ».
    // Son altitude est demandée à l'IGN, au pas des analyses de l'activité (rien en voile ni en surf) ; sans activité, celui de la course.
    planner.loadImported(loaded, terrainStepOf(guessed ?? activity), guessed ? activityMode(guessed) : undefined, false, adoptElevation);
    setLocked(false);
    setCurrent(null);
    setAwaited(null);
    setSavedRoute(EMPTY_ROUTE);
    setCourseGuide(null);
    setName(loadedName);
    if (guessed) setActivityId(guessed.id);
    setSelected(null);
    setCandidate(null);
    setResults(null);
    setMessage(null);
    resetZooms();
    fitTo(loaded);
  };

  /**
   * Charge un GPX téléchargé ailleurs : sa trace devient un nouvel itinéraire,
   * gardée telle quelle entre le départ et l'arrivée (`routeFromTrack`), à
   * enregistrer pour la suivre pendant un enregistrement. L'activité est devinée du
   * type de la trace s'il en porte un.
   */
  const loadGpx = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    // Vidé, le champ accepte de recharger le même fichier.
    input.value = '';
    if (!file) return;
    setLoadError(null);
    try {
      const parsed = parseGpxPath(await readPickedFile(file));
      const loaded = routeFromTrack(parsed.points);
      if (!loaded) throw new Error(`${file.name} ne contient pas de trace : aucun point de trace ou de route.`);
      askDiscard(() => showLoaded(loaded, parsed.trackType, parsed.name ?? file.name.replace(/\.gpx$/i, '')));
    } catch (err) {
      setLoadError(plainError(err, 'Lecture du fichier impossible.'));
    }
  };

  /** Supprime un itinéraire enregistré ; celui qui est ouvert laisse la place à une carte vide. */
  const deleteSaved = async (saved: SavedRoute) => {
    try {
      await library.remove(saved);
      if (current?.base === saved.base) {
        blankPage();
        setMessage(toTrash ? 'Itinéraire mis à la corbeille.' : 'Itinéraire supprimé.');
      }
    } catch (err) {
      setMessage(plainError(err, 'Suppression impossible.'));
    }
  };

  /**
   * « Télécharger le GPX » (lot 256, à la place d'« Exporter le GPX ») : un itinéraire rangé et non modifié part tel
   * que rangé, le même GPX que « Partager le GPX » ; sur ordinateur, un tracé jamais rangé ou modifié part tel qu'à
   * l'écran, comme l'ancien export. Dans Téléchargements, téléphone compris ; la phrase dit l'issue.
   */
  const download = async () => {
    setMessage(null);
    if (current && !dirty) {
      setMessage((await downloadRouteGpx(current)).text);
      return;
    }
    try {
      const fileName = `${current?.base ?? safeFileName(routeFileLabel(nameSource))}.gpx`;
      await saveToDownloads(fileName, buildRouteGpx(route, routeDisplayName(nameSource), label));
      setMessage(ROUTE_DOWNLOADED.text);
    } catch (err) {
      setMessage(downloadFailed(err).text);
    }
  };

  /** Écritures du dernier rendu : l'altitude ou un tronçon a pu arriver pendant que la question était posée. */
  const latestWrites = useRef({ save, download });
  useEffect(() => {
    latestWrites.current = { save, download };
  });
  const handleSave = () => askThen(failedLegsQuestion('enregistré'), () => void latestWrites.current.save());
  const downloadGpx = () => askThen(failedLegsQuestion('téléchargé'), () => void latestWrites.current.download());

  // Itinéraire demandé par l'adresse : ouvert une fois la liste lue et la carte prête, puis l'adresse est
  // nettoyée, pour qu'un retour sur la page ne le rouvre pas par-dessus un tracé en cours.
  const [params, setParams] = useSearchParams();
  const requestedBase = params.get('itineraire');
  useEffect(() => {
    if (!requestedBase || !map) return;
    const saved = library.routes.find((r) => r.base === requestedBase);
    if (!saved) return;
    openSaved(saved);
    setParams({}, { replace: true });
    // openSaved n'est pas stable ; seuls la demande, la liste et la carte comptent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedBase, map, library.routes]);

  // À l'ouverture, carte centrée sur soi si la position est déjà permise (jamais demandée ici) ; sans réponse,
  // en silence, la dernière vue reste. Rien si un itinéraire est demandé ou si la carte a bougé entre-temps.
  useEffect(() => {
    if (!map || requestedBase) return;
    let cancelled = false;
    void (async () => {
      try {
        const fix = recording
          ? getLastFix()
          : (await locationPermissionGranted()) ? await currentPosition(AUTO_LOCATE_TIMEOUT_MS) : null;
        if (!fix || cancelled || tookOver.current) return;
        map.setView([fix.lat, fix.lon], Math.max(map.getZoom(), AUTO_LOCATE_MIN_ZOOM));
      } catch {
        // Localisation coupée ou trop lente : la dernière vue suffit.
      }
    })();
    return () => {
      cancelled = true;
    };
    // Une fois, quand la carte est prête.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  const selectedLeg = selected !== null && selected > 0 ? route.legs[selected - 1] : undefined;
  /** Aller ou retour encore en calcul : rien à enregistrer ni à exporter avant la fin, sinon la ligne droite provisoire partirait. */
  const computing = tracePending > 0 || returnPending;
  const canSave = library.canSave && route.waypoints.length >= 2 && !saving && !current?.readOnly && !computing && awaited === null;
  const waitTitle = computing ? 'Attendez la fin du calcul du tracé' : undefined;

  /**
   * Menu « … » de l'itinéraire, en haut de la page à droite du titre (lot 236) : il se montre sur un itinéraire
   * rangé, ou sur ordinateur dès qu'un tracé peut se télécharger. Les partages portent l'itinéraire rangé : jamais
   * rangé ou modifié, il doit d'abord être enregistré, comme pour « Partir » ; le téléchargement aussi, sauf sur
   * ordinateur, où il écrit le tracé à l'écran.
   */
  const showMenu = current !== null || (canDownloadFiles() && route.waypoints.length >= 2);
  const shareBlocked = current === null || dirty;
  const shareCurrent = async () => {
    if (!current) return;
    setMessage(null);
    setMessage((await shareRouteGpx(current))?.text ?? null);
  };

  /**
   * Onglets sous la carte. En voile et en surf (lot 236) : le tracé et ses balises réunis, l'enregistrement, la
   * liste, puis les bips d'approche si l'activité en a ; ailleurs, le général, le revêtement, le tracé et les points.
   */
  const pointCount = route.waypoints.length;
  /** Balises du parcours, sans le retour au départ d'une boucle. */
  const markCount = pointCount - (looped ? 1 : 0);
  const sections: SectionDefinition<PlanningSection>[] = markCourse
    ? [
      { key: 'traceBalises', label: `tracé et balises (${markCount})` },
      { key: 'ranger', label: 'enregistrer' },
      { key: 'liste', label: `mes itinéraires (${listedRoutes.length})` },
      ...(guide && activity ? [{ key: 'parcours' as const, label: 'balises sonores' }] : []),
    ]
    : [
      { key: 'profil', label: 'général' },
      { key: 'graphes', label: 'graphiques' },
      { key: 'surface', label: 'surface' },
      { key: 'trace', label: 'tracé' },
      { key: 'points', label: `points (${pointCount})` },
      { key: 'ranger', label: 'enregistrer' },
      { key: 'liste', label: `mes itinéraires (${listedRoutes.length})` },
    ];
  /** Balise dépliée dans le bloc « tracé et balises » (Monter, Descendre, Retirer) ; `null` : aucune. */
  const [openMark, setOpenMark] = useState<number | null>(null);
  if (openMark !== null && openMark >= pointCount) setOpenMark(null);
  /** Monte ou descend une balise dépliée : elle reste dépliée à sa nouvelle place. */
  const moveMark = (from: number, to: number) => {
    planner.reorder(from, to, editMode);
    setSelected(null);
    setOpenMark(to);
  };

  /**
   * Calques de la carte, un seul jeu pour la carte de la page et sa vue plein écran. `editable` : la carte de la
   * page, où l'on touche le tracé et déplace les points (sauf verrouillée) ; la vue plein écran ne fait que montrer
   * (on modifie le tracé carte fermée).
   */
  const planLayers = (editable: boolean) => (
    <>
      {/* Fond de la famille de l'activité planifiée : celui de ses analyses, changé ici aussi. */}
      <BaseTileLayer family={mapFamily} />
      {satellite && route.legs.map((leg, i) => (
        <Polyline key={`halo-${i}`} positions={latLngsOf(leg.points)} pathOptions={HALO_STYLE} />
      ))}
      {/* Sous les tronçons : un tronçon en calcul ou en échec garde son pointillé par-dessus. */}
      {gradePaths?.map((path, idx) => (
        <Polyline key={`grade-${idx}`} positions={path.positions} pathOptions={gradeStyle(path.color)} />
      ))}
      {route.legs.map((leg, i) => {
        const positions = latLngsOf(leg.points);
        const surfacePaths = legSurfacePaths?.[i];
        return (
          <Fragment key={i}>
            {surfacePaths
              ? <SurfaceLayer paths={surfacePaths} />
              : gradePaths && leg.status === 'ready' ? null
                : <Polyline positions={positions} pathOptions={legStyle(leg.status)} />}
            {editable && !locked && <Polyline positions={positions} pathOptions={HIT_STYLE} eventHandlers={legHandlers[i]} />}
          </Fragment>
        );
      })}
      {selectedSurface && shownSurfacePaths && <SurfaceHighlight paths={shownSurfacePaths} category={selectedSurface} />}
      {/* Tronçon du graphe montré (« Afficher », « +carte »), en violet ; il suit le zoom de son graphe. */}
      {zoomOnMap.path && <ZoomPathLayer source={zoomOnMap.path} />}
      {/* Sur une boucle, l'arrivée est au départ : un seul repère, A, qui les déplace ensemble. */}
      {(looped ? route.waypoints.slice(0, -1) : route.waypoints).map((w, i) => (
        <Marker
          key={i}
          position={latLngOf(w)}
          draggable={editable && !locked}
          interactive={editable}
          icon={waypointIcon(label(i), markerFill(i), selected === i)}
          eventHandlers={editable ? markerHandlers[i] : undefined} />
      ))}
      {editable && candidate && (
        <CircleMarker center={[candidate.lat, candidate.lon]} radius={9}
          pathOptions={{ color: '#ffffff', weight: 3, fillColor: ROUTE_COLOR, fillOpacity: 0.6 }} />
      )}
      <HoveredTrackMarker points={profile} />
    </>
  );
  /** Graphes sous la carte en plein écran : ceux du panneau d'où vient « +carte ». */
  const companion = zoomOnMap.companionPanel === 'graphes' ? graphStack('-plein')
    : zoomOnMap.companionPanel === 'profil' && hasElevation && gradeRange ? profileChart('-plein')
      : null;

  return (
    <div className="ui-page ui-page--wide plan-page">
      <PageHeader
        title="Itinéraires"
        back={{ to: HOME_PATH, label: 'Sport' }}
        aside={showMenu ? (
          <RouteMenu label="Plus d'actions sur l'itinéraire" blocked={shareBlocked}
            onShareImage={() => current && setSharingImage(current)} onShareGpx={() => void shareCurrent()}
            downloadGpx={{ run: downloadGpx, title: waitTitle,
              disabled: (shareBlocked && !canDownloadFiles()) || route.waypoints.length < 2 || computing }}
            onDelete={current ? () => void deleteSaved(current) : undefined} toTrash={toTrash} />
        ) : undefined}
        subtitle={markCourse
          ? 'Posez les balises sur la carte : le parcours les relie en ligne droite.'
          : 'Posez des points sur la carte : le tracé suit les chemins entre eux.'} />

      <div className="plan-layout">
        <div className="plan-map-col">
          <div className="plan-toolbar">
            <ActivitySelect activities={activities} value={activity?.id ?? null} label="Activité" families={PLANNING_FAMILIES}
              onChange={(next) => chooseActivity(next.id)} />
            {markCourse ? (
              <span className="plan-toolbar__note">Balises reliées en ligne droite</span>
            ) : (
              <WayPicker mode={mode} label="Types de voie" compact className="plan-modes" onChange={chooseMode}
                style={{ '--tab-accent': color } as React.CSSProperties}>
                <button type="button" className="ui-tab plan-modes__loop" aria-pressed={planner.loop} onClick={toggleLoop}
                  title="L'itinéraire revient toujours au départ, par un retour qui évite les voies de l'aller">
                  Boucle
                </button>
              </WayPicker>
            )}
          </div>
          <form className="plan-search" onSubmit={(e) => void onSearch(e)}>
            <input
              type="search"
              className="ui-field"
              placeholder="Chercher un lieu : commune, sommet, refuge…"
              aria-label="Chercher un lieu"
              value={query}
              onChange={(e) => setQuery(e.target.value)} />
            <Button type="submit" disabled={searching || query.trim() === ''}>{searching ? 'Recherche…' : 'Chercher'}</Button>
          </form>
          {searchError && <div className="ui-alert ui-alert--warning">{searchError}</div>}
          {locateError && <div className="ui-alert ui-alert--warning">{locateError}</div>}
          {results && results.length > 0 && (
            <ul className="plan-results">
              {results.map((place, i) => (
                <li key={i}>
                  <button type="button" onClick={() => choosePlace(place)}>
                    <strong>{place.label}</strong>
                    {place.detail && <span>{place.detail}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <ResizablePanel id="planning.carte" anchorId={PLAN_MAP_ANCHOR} direction="vertical" minHeight={240} className="plan-map ui-overflow-hidden">
            <MapContainer ref={setMap} center={[initialView.lat, initialView.lon]} zoom={initialView.zoom} className="ui-fill">
              <MapAutoResize />
              <MapEvents onTap={onMapTap} onTakeOver={takeOver} />
              <MapFocusControl focus={zoomOnMap.focus} />
              {planLayers(true)}
            </MapContainer>
            <div className="plan-map-tools theme-light">
              <div className="plan-map-tools__row">
                <Button size="s" variant="danger" onClick={eraseRoute} disabled={cannotErase}
                  aria-label="Effacer l'itinéraire" title="Effacer l'itinéraire : « Précédent » le rend">
                  <IconTrash size={16} />
                </Button>
                <Button size="s" onClick={() => void locate()} disabled={locating}>
                  {locating ? 'Recherche…' : 'Ma position'}
                </Button>
              </div>
              <Button size="s" onClick={planner.undo} disabled={!planner.canUndo} aria-label="Précédent : défaire la dernière modification">
                <IconUndo size={16} />
                Précédent
              </Button>
              <Button size="s" onClick={toggleLock}
                aria-label={locked ? "Modifier l'itinéraire" : "Verrouiller l'itinéraire"}
                title={locked ? "Itinéraire verrouillé : toucher pour le modifier" : "Itinéraire modifiable : toucher pour le verrouiller, la carte ne posera plus de point"}>
                {/* L'icône dit l'état (crayon barré : verrouillé), pas le geste (n° 266, 29/11). */}
                {locked ? <IconPencilOff size={16} /> : <IconPencil size={16} />}
              </Button>
            </div>

            {selected !== null && route.waypoints[selected] && (
              <div className="plan-overlay theme-light">
                <strong>{markCourse ? 'Balise' : 'Point'} {pointLabel(selected)}</strong>
                {selectedLeg && !markCourse && (
                  <div className="plan-overlay__field">
                    <span>Pour y venir{selectedLeg.mode === 'imported' && ' (trace importée)'}</span>
                    <WayPicker mode={selectedLeg.mode} label={`Façon de venir au point ${pointLabel(selected)}`} compact
                      straightOff={editMode !== 'straight' ? editMode : activityMode(activity)}
                      onChange={(m) => planner.setLegMode(selected - 1, m)} />
                  </div>
                )}
                {selected === 0 && route.waypoints.length >= 2 && !looped && !loopOn && (
                  <>
                    <Button size="s" variant="primary" onClick={() => { planner.closeLoop(editMode); setSelected(null); }}>Boucler ici</Button>
                    {editMode !== 'straight' && (
                      <Button size="s" onClick={() => { planner.closeLoop('straight'); setSelected(null); }}>En ligne droite</Button>
                    )}
                  </>
                )}
                <Button size="s" variant="danger" onClick={() => { planner.remove(selected, editMode); setSelected(null); }}>Retirer</Button>
                <button type="button" className="plan-overlay__close" aria-label="Fermer" onClick={() => setSelected(null)}>×</button>
                {selectedLeg?.status === 'error' && <p className="plan-overlay__error">{selectedLeg.error}</p>}
              </div>
            )}
            {candidate && (
              <div className="plan-overlay theme-light">
                <span className="plan-overlay__place"><strong>{candidate.label}</strong>{candidate.detail && ` · ${candidate.detail}`}</span>
                <Button size="s" variant="primary" onClick={() => { planner.add(candidate, editMode); setCandidate(null); }}>
                  {markCourse ? 'Ajouter cette balise' : 'Ajouter ce point'}
                </Button>
                <button type="button" className="plan-overlay__close" aria-label="Fermer" onClick={() => setCandidate(null)}>×</button>
              </div>
            )}
          </ResizablePanel>
          {/* Hors des onglets : l'état du calcul se voit même onglet Tracé fermé. */}
          {loadError && <div className="ui-alert ui-alert--warning">{loadError}</div>}
          {tracePending > 0 && (
            <div className="plan-status">Calcul du tracé… ({tracePending} tronçon{tracePending > 1 ? 's' : ''})</div>
          )}
          {tracePending === 0 && returnPending && <div className="plan-status">Calcul du retour…</div>}
          {returnStatus && (
            <div className="plan-status plan-loop-status">
              <span>{returnStatus}</span>
              <Button size="s" onClick={planner.otherReturn}>Autre retour</Button>
            </div>
          )}
          {firstError && (
            <div className="ui-alert ui-alert--warning plan-error">
              <span>{totals.errorLegs > 1 ? `${totals.errorLegs} tronçons en ligne droite. ` : ''}{firstError}</span>
              <Button size="s" onClick={planner.retry}>Réessayer</Button>
            </div>
          )}
        </div>

        <div className="plan-panel">
          <SectionTabs sections={sections} open={open} onToggle={toggle} accent={color} />
          {markCourse && (
            <PlanBlock id="planning.trace-balises" label={`Tracé et balises (${markCount})`} open={open.traceBalises}
              onToggle={() => toggle('traceBalises')} helpKey="plan:trace">
              <PlanTraceHelp>
                  <li>Touchez la carte pour poser les balises : 1, puis 2, puis 3… Le départ est en vert, l'arrivée en rouge.</li>
                  <li>Les balises sont reliées en ligne droite : sur l'eau, pas de chemin à suivre.</li>
                  <li>Touchez le parcours pour insérer une balise entre deux autres ; faites glisser une balise pour la déplacer.</li>
                  <li>Touchez une balise pour la retirer ; touchez la 1 pour boucler, retour au départ.</li>
                  <li>« Précédent » défait la dernière modification. Touchez une balise de la liste pour la monter, la descendre ou la retirer.</li>
                  <li>Le crayon, sur la carte, verrouille le parcours pour la déplacer sans poser de balise ; un parcours rangé s'ouvre verrouillé, le crayon le rend modifiable.</li>
                  <li>
                    En navigation (« Partir »), chaque balise, départ compris, se valide en passant près d'elle, avec des bips de plus en plus
                    rapides à l'approche ; « Passer » saute une balise. Distances, rythme et vibration se règlent dans Réglages.
                  </li>
                  <li>« Charger un GPX » reprend telle quelle une trace téléchargée ailleurs ; touchez-la pour y poser des balises.</li>
              </PlanTraceHelp>
              <div className="plan-stats">
                <div className="plan-stat"><span>Distance</span><strong className="num">{formatDistance(totals.distanceM, distanceUnit, toDisplayDistance(totals.distanceM, distanceUnit) >= 100 ? 1 : 2)}</strong></div>
                <div className="plan-stat"><span>Balises</span><strong className="num">{route.waypoints.length - (looped ? 1 : 0)}</strong></div>
                <div className="plan-stat">
                  <span>Plus long bord</span>
                  <strong className="num">{legs.length > 0 ? formatDistance(Math.max(...legs.map((l) => l.distanceM)), distanceUnit) : '—'}</strong>
                </div>
              </div>
              <div className="plan-actions plan-actions--course">
                <Button size="s" onClick={planner.undo} disabled={!planner.canUndo}>
                  <IconUndo size={16} />
                  Précédent
                </Button>
                <Button size="s" onClick={planner.reverse} disabled={route.waypoints.length < 2}>Inverser</Button>
                {!loopOn && (
                  <Button size="s" onClick={() => planner.closeLoop(editMode)} disabled={route.waypoints.length < 2 || looped}>Boucler</Button>
                )}
                <label className="ui-btn ui-btn--secondary ui-btn--s">
                  <IconFile size={16} />
                  Charger un GPX
                  {/* Sur le téléphone, pas de filtre : Android grise parfois les GPX. Le contenu est vérifié à la lecture. */}
                  <input type="file" accept={isNativeApp() ? undefined : '.gpx'} hidden onChange={(e) => void loadGpx(e)} />
                </label>
                <Button size="s" variant="ghost" onClick={eraseRoute} disabled={cannotErase}>Tout effacer</Button>
              </div>
              {route.waypoints.length === 0 ? (
                <p className="plan-note">Touchez la carte pour poser le départ, puis les balises.</p>
              ) : (
                <ol className="plan-points plan-marks">
                  {route.waypoints.map((_, i) => {
                    const last = route.waypoints.length - 1;
                    const bord = i > 0 ? legs[i - 1] : undefined;
                    const leg = i > 0 ? route.legs[i - 1] : undefined;
                    const unfolded = openMark === i;
                    const end = i === last && i > 0 ? (looped ? ' · retour au départ' : ' · arrivée') : '';
                    return (
                      <li key={i} className={unfolded ? 'plan-point plan-mark plan-point--selected' : 'plan-point plan-mark'}>
                        <button type="button" className="plan-mark__main" aria-expanded={unfolded}
                          onClick={() => setOpenMark(unfolded ? null : i)}>
                          <span className="plan-point__dot" style={{ background: pointFill(i) }}>{pointLabel(i)}</span>
                          <span className="plan-mark__text num">
                            {bord ? <><strong>{formatDistance(bord.distanceM, distanceUnit)}</strong> · {roundBearingDeg(bord.bearingDeg)}°</> : <strong>Départ</strong>}
                            {end && <span className="plan-mark__end">{end}</span>}
                          </span>
                          <IconChevronDown size={16} className={unfolded ? 'plan-mark__chevron plan-mark__chevron--open' : 'plan-mark__chevron'} />
                        </button>
                        {unfolded && (
                          <span className="plan-mark__actions">
                            <Button size="s" disabled={i === 0} onClick={() => moveMark(i, i - 1)}>Monter</Button>
                            <Button size="s" disabled={i === last} onClick={() => moveMark(i, i + 1)}>Descendre</Button>
                            <Button size="s" variant="ghost" onClick={() => { planner.remove(i, editMode); setSelected(null); setOpenMark(null); }}>Retirer</Button>
                          </span>
                        )}
                        {leg?.status === 'error' && <p className="plan-point__error">{leg.error}</p>}
                        {leg?.status === 'pending' && <p className="plan-point__pending">Calcul du tronçon…</p>}
                      </li>
                    );
                  })}
                </ol>
              )}
            </PlanBlock>
          )}
          {!markCourse && (
            <PlanBlock id="planning.profil" label="Général" open={open.profil} onToggle={() => toggle('profil')}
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
                  {profileChart('')}
                  <GradeLegendRow label="Pente, montée ou descente :" gradeRange={gradeRange} onMap={gradeOnMap} onToggleMap={toggleGradeOnMap} />
                </div>
              ) : (
                route.waypoints.length >= 2 && totals.pendingLegs === 0 && (
                  <p className="plan-note">Pas d'altitude sur ce tracé (lignes droites seulement) : pas de courbe de dénivelé.</p>
                )
              )}
            </PlanBlock>
          )}

          {!markCourse && (
            <PlanBlock id="planning.graphes" label="Graphiques" open={open.graphes} onToggle={() => toggle('graphes')} helpKey="plan:graphiques"
              aside={graphCharts.length > 1 ? <ChartModeSwitch accent={color} value={chartMode} onChange={setChartMode} /> : undefined}>
              <HelpText helpKey="plan:graphiques" note>
                Altitude colorée par la pente{speedProfile
                  ? ', et vitesse prévue par le temps estimé, pente par pente ; la lecture donne aussi le temps écoulé estimé'
                  : ''}. Le survol d'un graphe déplace le repère sur l'autre graphe et sur la carte.
                {graphCharts.length > 1 && ' Chaque graphe se replie par son nom.'}
                {` ${zoomHint(narrow)}`}
              </HelpText>
              {profile.length > 1 && graphCharts.length > 0 ? graphStack('') : (
                <p className="plan-note">
                  {route.waypoints.length < 2
                    ? 'Posez au moins deux points : les graphes suivent le tracé.'
                    : "Pas d'altitude sur ce tracé (lignes droites seulement), ni de temps estimé : pas de graphe."}
                </p>
              )}
            </PlanBlock>
          )}

          {!markCourse && (
            <PlanBlock id="planning.surface" label="Surface" open={open.surface} onToggle={() => toggle('surface')} helpKey="plan:surface">
              <HelpText helpKey="plan:surface" note>
                Revêtement des voies d'OpenStreetMap. Lignes droites et traces importées : « Inconnu ». « Voir sur la carte » y colore
                le tracé selon le revêtement.
              </HelpText>
              {surfaces.totals.length > 0 ? (
                <SurfaceBar totals={surfaces.totals} distanceUnit={distanceUnit}
                  shownOnMap={surfaceOnMap} onToggleMap={toggleSurfaceOnMap}
                  selected={selectedSurface} onSelect={(category) => highlight.show('surface', category)} />
              ) : (
                <p className="plan-note">Le revêtement s'affiche dès le premier tronçon calculé.</p>
              )}
              {surfaces.pendingLegs > 0 && (
                <p className="plan-note">Tronçons en calcul : ils s'ajouteront une fois calculés.</p>
              )}
              {surfaces.missingLegs > 0 && (
                <div className="plan-surface__missing">
                  <p className="plan-note">
                    {surfaces.missingLegs > 1 ? `${surfaces.missingLegs} tronçons enregistrés` : 'Un tronçon enregistré'} avant
                    qu'on garde le revêtement : compté « Inconnu ». Le calculer de nouveau le donne, mais le tracé peut
                    changer si la carte a changé depuis.
                  </p>
                  <Button size="s" onClick={planner.recomputeSurfaces}>Calculer</Button>
                </div>
              )}
            </PlanBlock>
          )}

          {!markCourse && (
          <PlanBlock id="planning.trace" label="Tracé" open={open.trace} onToggle={() => toggle('trace')} helpKey="plan:trace">
            <PlanTraceHelp>
                <li>Touchez la carte pour poser un point : A, puis B, puis C… Le départ est en vert, l'arrivée en rouge.</li>
                <li>Touchez le tracé pour insérer un point entre deux autres.</li>
                <li>Le crayon, sur la carte, verrouille l'itinéraire pour la déplacer sans poser de point ; un itinéraire rangé s'ouvre verrouillé, le crayon le rend modifiable.</li>
                <li>Faites glisser un point pour le déplacer : seuls ses deux tronçons sont recalculés.</li>
                <li>Touchez un point pour le retirer, ou changer la façon d'y venir ; touchez A pour boucler, par les chemins ou en ligne droite.</li>
                <li>
                  « Boucle », au-dessus de la carte : posez l'aller, l'itinéraire revient toujours au départ. Le retour évite les voies de
                  l'aller tant qu'il ne dépasse pas {loopRatio ?? '—'} fois sa longueur (réglable dans Réglages) ; sinon, c'est le retour le
                  plus court. « Autre retour » en propose une variante ; touchez le retour pour y poser un point et le modeler. A reste le
                  départ : faites-le glisser pour le déplacer.
                </li>
                <li>« Précédent », sur la carte, défait la dernière modification.</li>
                <li>La liste des points permet aussi de changer leur ordre.</li>
                <li>
                  Les types de voie cochés au-dessus de la carte valent pour tout l'itinéraire, recalculé dès qu'on les change, et pour les points
                  suivants ; on peut en cocher plusieurs. Choisir une activité coche les siens, réglés dans sa carte de Réglages. Une trace importée
                  garde son tracé. Le calcul demande du réseau.
                </li>
                <li>
                  {WAY_TYPES.map((t, i) => (
                    <Fragment key={t}>
                      « {WAY_TYPE_LABEL[t]} » : {WAY_TYPE_HINT[t]}{i < WAY_TYPES.length - 1 ? ' ; ' : '. '}
                    </Fragment>
                  ))}
                  Une voie est rangée selon ce qu'elle est : une route en terre ou en gravier compte comme piste, une piste goudronnée comme route.
                </li>
                <li>
                  Le calcul suit les types cochés et prend les autres quand ils évitent un détour. À vélo, un type plus facile reste permis
                  (une route pour rejoindre une piste), un plus dur est évité d'autant plus qu'il est dur ; à pied, tous se valent.
                  Les grandes routes non cochées sont toujours évitées.
                </li>
                <li>
                  Les règles d'accès suivent l'activité : à pied, escaliers permis et sens interdits ignorés ; à vélo, sens interdits respectés,
                  et voies notées difficiles sur la carte (difficulté VTT 3 ou plus, randonnée T3 ou plus, escaliers) évitées même cochées.
                </li>
                <li>« Charger un GPX » reprend telle quelle une trace téléchargée ailleurs. Touchez-la pour y poser un point ; un point déplacé refait ses tronçons dans le mode choisi.</li>
            </PlanTraceHelp>
            <div className="plan-actions">
              <Button size="s" onClick={planner.undo} disabled={!planner.canUndo}>
                <IconUndo size={16} />
                Précédent
              </Button>
              <Button size="s" onClick={planner.reverse} disabled={route.waypoints.length < 2}>Inverser</Button>
              {/* En mode « Boucle », l'itinéraire est toujours bouclé. */}
              {!loopOn && (
                <Button size="s" onClick={() => planner.closeLoop(editMode)} disabled={route.waypoints.length < 2 || looped}>Boucler</Button>
              )}
              {!loopOn && editMode !== 'straight' && (
                <Button size="s" onClick={() => planner.closeLoop('straight')} disabled={route.waypoints.length < 2 || looped}>
                  Boucler en ligne droite
                </Button>
              )}
              <label className="ui-btn ui-btn--secondary ui-btn--s">
                <IconFile size={16} />
                Charger un GPX
                {/* Sur le téléphone, pas de filtre : Android grise parfois les GPX. Le contenu est vérifié à la lecture. */}
                <input type="file" accept={isNativeApp() ? undefined : '.gpx'} hidden onChange={(e) => void loadGpx(e)} />
              </label>
              <Button size="s" variant="ghost" onClick={eraseRoute} disabled={cannotErase}>Tout effacer</Button>
            </div>
          </PlanBlock>
          )}

          {!markCourse && (
          <PlanBlock id="planning.points" label={`Points (${route.waypoints.length})`} open={open.points} onToggle={() => toggle('points')}>
            {route.waypoints.length === 0 ? (
              <p className="plan-note">Aucun point : touchez la carte pour poser le départ.</p>
            ) : (
              <ol className="plan-points">
                {route.waypoints.map((_, i) => {
                  const leg = i > 0 ? route.legs[i - 1] : undefined;
                  const last = route.waypoints.length - 1;
                  // En mode « Boucle », A reste le départ et le retour, le dernier tronçon : ni l'un ni l'autre ne change de place.
                  const fixedLoop = loopOn && looped;
                  return (
                    <li key={i} className={selected === i ? 'plan-point plan-point--selected' : 'plan-point'}>
                      <button type="button" className="plan-point__main" onClick={() => selectPoint(i)}>
                        <span className="plan-point__dot" style={{ background: pointFill(i) }}>{pointLabel(i)}</span>
                        <span className="plan-point__text">
                          <strong>{i === 0 ? 'Départ' : i === last ? (looped ? 'Arrivée, retour au départ' : 'Arrivée') : pointName(i)}</strong>
                          <span className="num">
                            {i === 0
                              ? formatDistance(0, distanceUnit)
                              : `${formatDistance(distances[i].cumulativeM, distanceUnit)} · tronçon ${formatDistance(distances[i].legM, distanceUnit)}`}
                          </span>
                          {leg && !markCourse && <span className="plan-point__mode">{routeModeLabel(leg.mode)}</span>}
                        </span>
                      </button>
                      {!(fixedLoop && i === last) && (
                        <span className="plan-point__actions">
                          <Button size="s" variant="ghost" className="plan-point__move" aria-label={`Monter : ${pointName(i)}`}
                            disabled={i === 0 || (fixedLoop && i === 1)} onClick={() => { planner.reorder(i, i - 1, editMode); setSelected(null); }}>
                            <IconChevronRight size={16} style={{ transform: 'rotate(-90deg)' }} />
                          </Button>
                          <Button size="s" variant="ghost" className="plan-point__move" aria-label={`Descendre : ${pointName(i)}`}
                            disabled={i === last || (fixedLoop && (i === 0 || i === last - 1))}
                            onClick={() => { planner.reorder(i, i + 1, editMode); setSelected(null); }}>
                            <IconChevronRight size={16} style={{ transform: 'rotate(90deg)' }} />
                          </Button>
                          <Button size="s" variant="ghost" onClick={() => { planner.remove(i, editMode); setSelected(null); }}>Retirer</Button>
                        </span>
                      )}
                      {leg?.status === 'error' && <p className="plan-point__error">{leg.error}</p>}
                      {leg?.status === 'pending' && <p className="plan-point__pending">Calcul du tronçon…</p>}
                    </li>
                  );
                })}
              </ol>
            )}
          </PlanBlock>
          )}

          <PlanBlock id="planning.ranger" label={current ? 'Itinéraire enregistré' : 'Enregistrer l\'itinéraire'} open={open.ranger} onToggle={() => toggle('ranger')}
            helpKey={canDownloadFiles() ? undefined : 'plan:ranger'}>
            <HelpText helpKey="plan:ranger" note>
              Le GPX est enregistré avec l'itinéraire, dans le dossier Tracker/{ROUTES_DIR}, pour l'emporter dans une autre application.
            </HelpText>
            <div className="plan-form">
              <label className="plan-form__field">
                <span className="ui-eyebrow">Nom</span>
                <input className="ui-field" value={name} placeholder={composedName} onChange={(e) => setName(e.target.value)} />
              </label>
            </div>
            {!library.canSave && (
              <div className="ui-alert ui-alert--warning">Aucun dossier mémoire : choisissez-le dans Réglages pour enregistrer vos itinéraires.</div>
            )}
            {current?.readOnly && (
              <div className="ui-alert ui-alert--warning">Cet itinéraire vient d'une version plus récente de l'application : il se consulte sans se modifier.</div>
            )}
            <div className="plan-actions">
              <Button variant="primary" onClick={handleSave} disabled={!canSave || (current !== null && !dirty && !elevationToSave)} title={waitTitle}>
                {saving ? 'Enregistrement…' : current ? 'Enregistrer les modifications' : 'Enregistrer'}
              </Button>
              {current !== null && (
                <Button variant="record" onClick={() => go(current)} disabled={dirty || !canGo}
                  title={dirty ? "Enregistrez d'abord les modifications" : canGo ? undefined : 'Un enregistrement est en cours'}>
                  Partir
                </Button>
              )}
              {(current !== null || route.waypoints.length > 0) && <Button variant="ghost" onClick={startNew}>Nouvel itinéraire</Button>}
            </div>
            {message && <p className="plan-note">{message}</p>}
          </PlanBlock>

          <PlanBlock id="planning.liste" label={`Mes itinéraires (${listedRoutes.length})`} open={open.liste} onToggle={() => toggle('liste')}>
            {library.error && <div className="ui-alert ui-alert--danger">{library.error}</div>}
            {listedRoutes.length === 0 ? (
              <p className="plan-note">Aucun itinéraire enregistré pour l'instant.</p>
            ) : (
              <RouteList
                routes={listedRoutes}
                activities={activities}
                onOpen={openSaved}
                currentBase={current?.base ?? null}
                go={false}
                actions={(saved) => (
                  <RouteRowActions saved={saved} activities={activities} toTrash={toTrash}
                    onDelete={(s) => void deleteSaved(s)} onNote={(note) => setMessage(note?.text ?? null)} />
                )} />
            )}
          </PlanBlock>

          {markCourse && guide && activity && (
            <PlanBlock id="planning.parcours" label="Balises sonores" open={open.parcours} onToggle={() => toggle('parcours')} helpKey="plan:parcours">
              {guide && activity && (
                <HelpText helpKey="plan:parcours" note>
                  En navigation, chaque balise, départ compris, se valide à moins de {validationRadiusM(guide)} m. Bips dès{' '}
                  {beepStartM(guide)} m : {courseGuide
                    ? 'propres à ce parcours.'
                    : <>ceux de l'activité {activity.name}, réglés dans <Link to="/parametres">Réglages</Link>.</>}
                  {' '}« Régler pour ce parcours » ouvre leur courbe : tirez un point pour le déplacer, touchez le graphe pour en ajouter un.
                </HelpText>
              )}
              {guide && activity && (
                <div className="plan-beeps">
                  <div className="plan-beeps__head">
                    <Button size="s" onClick={() => setBeepsOpen((o) => !o)} aria-expanded={beepsOpen}>
                      {beepsOpen ? 'Fermer' : 'Régler pour ce parcours'}
                    </Button>
                  </div>
                  {beepsOpen && activityGuide && (
                    <BeepCurveEditor value={guide} overridden={courseGuide !== null} fallback={activityGuide}
                      resetLabel="Comme l'activité" fallbackMark={`ceux de l'activité ${activity.name}`}
                      approachMs={simulatedApproachMs(activityFamily(activity))} speedUnit={effectiveSpeedUnit(activity)}
                      onChange={setCourseGuide} />
                  )}
                </div>
              )}
            </PlanBlock>
          )}
        </div>
      </div>
      {mapExpanded && (
        <MapExpandedOverlay mapKey="plan-plein" bounds={profileBounds} focus={zoomOnMap.focus} layers={planLayers(false)} legend={null}
          companion={companion} onClose={() => setMapExpanded(false)} />
      )}
      {sharingImage && <RouteImageShare saved={sharingImage} activities={activities} onClose={() => setSharingImage(null)} />}
      {leaving && (
        <LeaveRouteDialog changesSaved={current !== null || awaited !== null}
          onKeep={() => { setLeaving(null); leaving.keep(); }}
          onDiscard={() => { setLeaving(null); leaving.discard(); }}
          onStay={() => setLeaving(null)} />
      )}
    </div>
  );
}

export default PlanningPage;
