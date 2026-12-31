import { STORAGE_KEYS } from '../core/storageKeys';
import { pushBackLayer } from '../platform/backButton';
import { plainError } from '../platform/errorText';
import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from 'react';
import type L from 'leaflet';
import { useSearchParams } from 'react-router-dom';
import './PlanningPage.css';
import ActivitySelect from '../components/ActivitySelect';
import ElevationProfileMini from '../components/ElevationProfileMini';
import LeaveRouteDialog from '../components/LeaveRouteDialog';
import RouteList from '../components/RouteList';
import RouteImageShare from '../components/RouteImageShare';
import { RouteMenu, RouteRowActions } from '../components/RouteMenu';
import { downloadFailed, downloadRouteGpx, ROUTE_DOWNLOADED, shareRouteGpx } from '../components/routeShare';
import { useRouteCharts, useRouteProfileChart } from '../components/routeProfileChart';
import { shownCharts, type ChartMode } from '../components/chartStack';
import MapExpandedOverlay from '../components/MapExpandedOverlay';
import PlanBeepsPanel from '../components/planning/PlanBeepsPanel';
import PlanBlock from '../components/planning/PlanBlock';
import PlanGeneralPanel from '../components/planning/PlanGeneralPanel';
import PlanGraphStack from '../components/planning/PlanGraphStack';
import PlanGraphsPanel from '../components/planning/PlanGraphsPanel';
import PlanMap, { type PlanMapView } from '../components/planning/PlanMap';
import PlanMapLayers from '../components/planning/PlanMapLayers';
import PlanMarksPanel from '../components/planning/PlanMarksPanel';
import PlanPointsPanel from '../components/planning/PlanPointsPanel';
import type { PlanRouteActionsProps } from '../components/planning/PlanRouteActions';
import PlanSavePanel from '../components/planning/PlanSavePanel';
import PlanSearch from '../components/planning/PlanSearch';
import PlanStatus from '../components/planning/PlanStatus';
import PlanSurfacePanel from '../components/planning/PlanSurfacePanel';
import PlanTracePanel from '../components/planning/PlanTracePanel';
import WayPicker from '../components/planning/WayPicker';
import { FALLBACK_COLOR, LOOP_FILL, PLAN_MAP_ANCHOR, safeColor, toWaypoint } from '../components/planning/planMapParts';
import { ROUTE_GRAPH_FOLDS_DEFAULT, routeGraphCharts, type RouteGraph } from '../components/planning/routeGraphCharts';
import { askThen } from '../hooks/confirmDialog';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import { useExpandedAnalysisMap } from '../hooks/useExpandedAnalysisMap';
import { traceColorToggles, useMapHighlight } from '../hooks/useMapHighlight';
import SectionTabs, { type SectionDefinition } from '../components/SectionTabs';
import { useResetChartHover } from '../hooks/useChartHover';
import PageHeader from '../components/ui/PageHeader';
import { activityFamily, activityTreatment, findActivity, type Activity } from '../core/activities';
import { DEFAULT_MAP_CENTER, trackBounds } from '../core/displayConfig';
import { HOME_PATH } from '../core/parentPage';
import { parseGpxPath } from '../core/gpxParser';
import { ELEVATION_PRESETS, getSportProfile, usesMarkCourse } from '../core/sportProfiles';
import { DISTANCE_UNIT_SYMBOL, isInverseUnit } from '../core/units';
import { useLeaveWarning, type LeaveChoice } from '../hooks/leaveGuard';
import { useGoOnRoute } from '../hooks/useGoOnRoute';
import { useLearnedPace } from '../hooks/useLearnedPace';
import { useMapBase } from '../hooks/useMapBase';
import { useOpenSections } from '../hooks/useOpenSections';
import { usePlanSearch } from '../hooks/usePlanSearch';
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
import { estimateDurationFromProfile, estimatedSpeedProfile } from '../planning/duration';
import { shownRoutes } from '../planning/routeShown';
import type { Place } from '../planning/geocoding';
import { hasImportedLeg, isSettledElevation } from '../planning/importedElevation';
import { loopReturnText } from '../planning/loopReturnText';
import {
  DEFAULT_ROUTE_MODE, EMPTY_ROUTE, acceptLoopReturn, courseLegs, isLooped, routeFromTrack, routePoints, routeProfileRows, routeTotals, routeVehicle,
  setRouteMode, straightenRoute, waypointDistances, type PlannedRoute, type RouteMode, type Waypoint,
} from '../planning/route';
import { waysMode } from '../planning/wayTypes';
import { buildRouteGpx, markLabel, waypointLabel } from '../planning/routeGpx';
import { isOpenedRouteChanged, type RouteDraft } from '../planning/routeDraft';
import { recordToRoute, routeImportedElevation, routeMarkGuide } from '../planning/routeRecord';
import { END_COLOR, ROUTE_COLOR, START_COLOR } from '../planning/routeColors';
import { routeSurfacePaths, routeSurfaces, type SurfaceCategory } from '../planning/surface';
import type { MarkGuideSettings } from '../recording/markGuide';
import { gradeColorPaths } from '../land/grade';
import { canDownloadFiles, readPickedFile, safeFileName, saveToDownloads } from '../platform/files';
import { currentPosition, locationPermissionGranted } from '../platform/location';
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
 *
 * La page tient tous les états, les panneaux et la carte sont des pièces (`components/planning/`, lot 317) : un onglet
 * fermé puis rouvert retrouve ses vues.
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
  view?: PlanMapView;
  loop?: boolean;
}

/** Centrage sur soi à l'ouverture : délai accordé au GPS, et zoom minimal une fois centré. */
const AUTO_LOCATE_TIMEOUT_MS = 15_000;
const AUTO_LOCATE_MIN_ZOOM = 14;

/** Hauteur du profil d'altitude du bloc Général, en px : plus haut que celui des analyses. */
const PROFILE_HEIGHT_PX = 170;

/** Blocs dont un graphe porte « Voir sur la carte » de la pente. */
const GRADE_BLOCKS = ['profil', 'graphes'] as const;

const readPrefs = (): PlanningPrefs => jsonStore.read<PlanningPrefs>(PREFS_KEY) ?? {};
const writePrefs = (patch: PlanningPrefs): void => jsonStore.write(PREFS_KEY, { ...readPrefs(), ...patch });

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

/** Types de voie cochés à l'arrivée sur une activité : les siens ; sans eux (voile), le mode par défaut. */
const activityMode = (activity: Activity | null): RouteMode => (activity ? waysMode(effectiveWayTypes(activity)) : null) ?? DEFAULT_ROUTE_MODE;

/** Pas des altitudes demandées à l'IGN pour une trace chargée : celui de l'activité, `null` en voile et en surf ; sans activité, celui de la course. */
const terrainStepOf = (activity: Activity | null): number | null =>
  activity ? resolveTerrainStepM(readStoredSettings(), activity) : getSportProfile('running').terrainElevationStepM;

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

  // Recherche d'un lieu, puis le lieu choisi, proposé sur la carte.
  const search = usePlanSearch(() => {
    const center = map?.getCenter();
    return center ? { lat: center.lat, lon: center.lng } : undefined;
  });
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
  const returnPending = returnLeg?.status === 'pending' && returnLeg.loopReturn !== undefined;
  /** Tronçons de l'aller encore en calcul : le retour attend qu'ils le soient tous. */
  const tracePending = totals.pendingLegs - (returnPending ? 1 : 0);
  /** Ligne d'état du retour calculé : longueur, rapport à l'aller, part commune avec lui. */
  const returnStatus = loopReturnText({ leg: returnLeg, distances, distanceUnit, maxRatio: loopRatio });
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
      search.closeResults();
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

  /** Graphes que l'itinéraire peut montrer : l'altitude s'il en a, la vitesse prévue s'il a un temps estimé. */
  const graphCharts = routeGraphCharts({
    profile, hasElevation: routeHasElevation, speedProfile, speedUnit, distanceUnit, inverse, gradeRange, gradeOnMap, onToggleGrade: toggleGradeOnMap,
  });
  const altitudeGraphShown = graphsOpen && shownCharts(graphCharts, graphFolds.open).some((c) => c.key === 'altitude');
  /** Pile des graphes, dans son panneau et sous la carte en plein écran (`idSuffix` y distingue les dégradés). */
  const graphStack = (idSuffix: string) => (
    <PlanGraphStack charts={graphCharts} folds={graphFolds} mode={chartMode} routeCharts={routeCharts} profileDist={profileDist}
      distanceUnit={distanceUnit} speedProfile={speedProfile} onShowOnMap={() => zoomOnMap.show('graphes')} gradientId={graphGradientId} idSuffix={idSuffix} />
  );
  /** Profil compact de « général », dans son panneau et sous la carte en plein écran (`gradientSuffix`). */
  const profileChart = (gradientSuffix: string) => (
    <ElevationProfileMini rows={chartRows} stops={gradeStops} gradientId={`${gradientId}${gradientSuffix}`} distanceSymbol={DISTANCE_UNIT_SYMBOL[distanceUnit]}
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
    if (selected !== null || candidate !== null || search.results !== null) {
      setSelected(null);
      setCandidate(null);
      search.closeResults();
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
    search.closeResults();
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

  // --- Lieu cherché, ma position ---

  const choosePlace = (place: Place) => {
    search.closeResults();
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
      search.closeResults();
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
    search.closeResults();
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

  /** Point monté, descendu ou retiré depuis la liste : le bandeau de la carte se ferme, les points ont changé de numéro. */
  const reorderPoint = (from: number, to: number) => {
    planner.reorder(from, to, editMode);
    setSelected(null);
  };
  const removePoint = (index: number) => {
    planner.remove(index, editMode);
    setSelected(null);
  };
  /** Actions sur le tracé entier, les mêmes dans l'onglet « tracé » et dans « tracé et balises ». */
  const routeActions: PlanRouteActionsProps = {
    planner, editMode, loopOn, looped, cannotErase, onErase: eraseRoute, onLoadGpx: (e) => void loadGpx(e),
  };

  /** Calques de la carte, un seul jeu pour la carte de la page (`editable`) et sa vue plein écran. */
  const planLayers = (editable: boolean) => (
    <PlanMapLayers editable={editable} locked={locked} family={mapFamily} satellite={satellite} route={route} looped={looped} selected={selected}
      candidate={candidate} gradePaths={gradePaths} legSurfacePaths={legSurfacePaths} selectedSurface={selectedSurface} shownSurfacePaths={shownSurfacePaths}
      zoomPath={zoomOnMap.path} profile={profile} label={label} markerFill={markerFill} legHandlers={legHandlers} markerHandlers={markerHandlers} />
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
          <PlanSearch search={search} locateError={locateError} onChoose={choosePlace} />

          <PlanMap mapRef={setMap} initialView={initialView} onView={(view) => writePrefs({ view })} onTap={onMapTap} onTakeOver={takeOver}
            focus={zoomOnMap.focus} layers={planLayers(true)} planner={planner} editMode={editMode} waysMode={() => activityMode(activity)}
            markCourse={markCourse} looped={looped} loopOn={loopOn} locked={locked} onToggleLock={toggleLock} cannotErase={cannotErase} onErase={eraseRoute}
            locating={locating} onLocate={() => void locate()} selected={selected} onCloseSelected={() => setSelected(null)} pointLabel={pointLabel}
            candidate={candidate} onCloseCandidate={() => setCandidate(null)} />
          <PlanStatus loadError={loadError} tracePending={tracePending} returnPending={returnPending} returnStatus={returnStatus}
            onOtherReturn={planner.otherReturn} firstError={firstError} errorLegs={totals.errorLegs} onRetry={planner.retry} />
        </div>

        <div className="plan-panel">
          <SectionTabs sections={sections} open={open} onToggle={toggle} accent={color} />
          {markCourse && (
            <PlanMarksPanel open={open.traceBalises} onToggle={() => toggle('traceBalises')} totals={totals} distanceUnit={distanceUnit} legs={legs}
              markCount={markCount} pointLabel={pointLabel} pointFill={pointFill} openMark={openMark} setOpenMark={setOpenMark} onMove={moveMark}
              onRemove={(i) => { removePoint(i); setOpenMark(null); }} actions={routeActions} />
          )}
          {!markCourse && (
            <PlanGeneralPanel open={open.profil} onToggle={() => toggle('profil')} route={route} totals={totals} durationS={durationS}
              durationSettings={durationSettings} pace={pace} distanceUnit={distanceUnit} speedUnit={speedUnit} importedElevation={planner.importedElevation}
              narrow={narrow} gradeRange={gradeRange} hasElevation={hasElevation} profileChart={profileChart('')} gradeOnMap={gradeOnMap}
              onToggleGrade={toggleGradeOnMap} />
          )}

          {!markCourse && (
            <PlanGraphsPanel open={open.graphes} onToggle={() => toggle('graphes')} accent={color} mode={chartMode} onMode={setChartMode}
              chartCount={graphCharts.length} hasSpeed={speedProfile !== null} hasTrack={route.waypoints.length >= 2} narrow={narrow}
              stack={profile.length > 1 && graphCharts.length > 0 ? graphStack('') : null} />
          )}

          {!markCourse && (
            <PlanSurfacePanel open={open.surface} onToggle={() => toggle('surface')} surfaces={surfaces} distanceUnit={distanceUnit}
              onMap={surfaceOnMap} onToggleMap={toggleSurfaceOnMap} selected={selectedSurface}
              onSelect={(category) => highlight.show('surface', category)} onRecompute={planner.recomputeSurfaces} />
          )}

          {!markCourse && (
            <PlanTracePanel open={open.trace} onToggle={() => toggle('trace')} loopRatio={loopRatio} actions={routeActions} />
          )}

          {!markCourse && (
            <PlanPointsPanel open={open.points} onToggle={() => toggle('points')} route={route} distances={distances} distanceUnit={distanceUnit}
              looped={looped} loopOn={loopOn} selected={selected} pointLabel={pointLabel} pointName={pointName} pointFill={pointFill} onSelect={selectPoint}
              onReorder={reorderPoint} onRemove={removePoint} />
          )}

          <PlanSavePanel open={open.ranger} onToggle={() => toggle('ranger')} name={name} onName={setName} composedName={composedName} current={current}
            dirty={dirty} elevationToSave={elevationToSave} hasPoints={route.waypoints.length > 0} libraryReady={library.canSave} canSave={canSave}
            saving={saving} waitTitle={waitTitle} onSave={handleSave} canGo={canGo} onGo={go} onNew={startNew} message={message} />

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
            <PlanBeepsPanel open={open.parcours} onToggle={() => toggle('parcours')} activity={activity} guide={guide} courseGuide={courseGuide}
              activityGuide={activityGuide} onCourseGuide={setCourseGuide} editing={beepsOpen} onToggleEditing={() => setBeepsOpen((o) => !o)} />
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
