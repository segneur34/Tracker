import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { activityFamily, findActivity, type Activity } from '../core/activities';
import { parseGpxPath } from '../core/gpxParser';
import { getSportProfile, usesMarkCourse } from '../core/sportProfiles';
import { ROUTES_DIR } from '../library/folderLayout';
import { guessSport } from '../library/naming';
import { routeDisplayName, type RouteNameSource } from '../library/routeName';
import { hasImportedLeg, isSettledElevation } from '../planning/importedElevation';
import {
  DEFAULT_ROUTE_MODE, EMPTY_ROUTE, acceptLoopReturn, isLooped, routeFromTrack, straightenRoute, type PlannedRoute, type RouteMode,
} from '../planning/route';
import { isOpenedRouteChanged, type RouteDraft } from '../planning/routeDraft';
import { recordToRoute, routeImportedElevation, routeMarkGuide } from '../planning/routeRecord';
import { waysMode } from '../planning/wayTypes';
import { plainError } from '../platform/errorText';
import { readPickedFile } from '../platform/files';
import type { MarkGuideSettings } from '../recording/markGuide';
import { resolveTerrainStepM } from '../settings/activitySettings';
import { askThen } from './confirmDialog';
import { routeDraftStore } from './routeDraftStore';
import { findRoutePlace } from './routePlace';
import type { RoutePlanner } from './usePlannedRoute';
import type { SavedRoute, useRouteLibrary } from './useRouteLibrary';
import { effectiveWayTypes, readStoredSettings } from './useSportSettings';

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

/** Gestes qui remplacent l'itinéraire en cours. */
interface ReplacingGestures {
  openSaved: (saved: SavedRoute) => void;
  startNew: () => void;
  openLoaded: (loaded: PlannedRoute, trackType: string | undefined, loadedName: string) => void;
}

/** Types de voie cochés à l'arrivée sur une activité : les siens ; sans eux (voile), le mode par défaut. */
export const activityMode = (activity: Activity | null): RouteMode => (activity ? waysMode(effectiveWayTypes(activity)) : null) ?? DEFAULT_ROUTE_MODE;

/** Pas des altitudes demandées à l'IGN pour une trace chargée : celui de l'activité, `null` en voile et en surf ; sans activité, celui de la course. */
const terrainStepOf = (activity: Activity | null): number | null =>
  activity ? resolveTerrainStepM(readStoredSettings(), activity) : getSportProfile('running').terrainElevationStepM;

/** Gestes de la page qui suivent un itinéraire ouvert, chargé, neuf ou effacé ; appelés plus tard, jamais pendant le rendu. */
export interface PlanFileView {
  /** Ferme le bandeau du point touché. */
  closePoint: () => void;
  /** Ferme le lieu proposé et la liste des lieux trouvés. */
  closePlace: () => void;
  /** Replie la balise dépliée. */
  closeMark: () => void;
  /** Profil et graphes à « tout voir ». */
  resetZooms: () => void;
  /** Cadre la carte sur un itinéraire. */
  fitTo: (route: PlannedRoute) => void;
}

export interface PlanFileOptions {
  /** Itinéraire resté en cours à la dernière visite, lu une fois par la page. */
  draft: RouteDraft | null;
  planner: RoutePlanner;
  library: ReturnType<typeof useRouteLibrary>;
  activities: Activity[];
  activity: Activity | null;
  setActivityId: (id: string) => void;
  /** Activité que la page propose : ni cachée, ni de l'Entraînement. */
  plannable: (a: Activity | null) => a is Activity;
  /** Tronçons en échec du tracé. */
  errorLegs: number;
  /** Un itinéraire supprimé part à la corbeille. */
  toTrash: boolean;
  /** Verrou de la carte, à la page : gardé avec le brouillon, posé à l'ouverture, levé sur un itinéraire neuf. */
  locked: boolean;
  setLocked: (locked: boolean) => void;
  view: PlanFileView;
}

/**
 * L'itinéraire de Planifier en tant que fichier : celui qui est ouvert et son état enregistré, le travail non enregistré
 * gardé sur l'appareil (`routeDraftStore.ts`), et les gestes qui l'enregistrent, l'ouvrent, l'effacent, le suppriment ou
 * chargent un GPX. Le tracé lui-même est à `usePlannedRoute`, la carte et ses bandeaux à la page (`view`), comme le
 * téléchargement et le partage du GPX. L'ouverture par l'adresse est à part (`useRequestedRoute`), pour sa place parmi
 * les effets de la page.
 */
export const usePlanFile = ({
  draft, planner, library, activities, activity, setActivityId, plannable, errorLegs, toTrash, locked, setLocked, view,
}: PlanFileOptions) => {
  const { route, mode } = planner;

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
  /** Nombre d'itinéraires effacés que « Précédent » a rendus : une écriture en cours sait ainsi que le tracé a changé de fiche. */
  const [restored, setRestored] = useState(0);
  /**
   * Geste fait pendant une écriture, le dernier seulement : il part quand elle est finie. Sans cette attente, sa fin
   * rattacherait le nouveau tracé à l'itinéraire qu'elle vient de ranger, et l'enregistrement suivant le remplacerait.
   */
  const afterSave = useRef<((now: ReplacingGestures) => void) | null>(null);
  /** Dernier itinéraire rangé ici : la liste, relue ensuite, peut encore montrer son ancienne fiche. */
  const lastSaved = useRef<SavedRoute | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** Échec du chargement d'un GPX, montré dans le bloc Tracé. */
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Bips d'approche propres au parcours (`null` : ceux de l'activité). */
  const [courseGuide, setCourseGuide] = useState<MarkGuideSettings | null>(draft?.markGuide ?? null);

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
   * Altitude de l'IGN reçue : les copies de l'itinéraire gardées ici la prennent aussi. Sans cela, la fiche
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

  // --- Enregistrement ---

  /**
   * Tronçons restés en ligne droite faute de calcul : on demande avant de les
   * enregistrer ou de les exporter tels quels (« Partir » suivrait la ligne droite).
   */
  const failedLegsQuestion = (verb: string): string | null => {
    const n = errorLegs;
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
      lastSaved.current = saved;
      setMessage(`Enregistré dans ${ROUTES_DIR}/${saved.base}.json, avec son GPX.`);
      // « Précédent » a rendu un autre itinéraire pendant l'écriture : il garde sa propre fiche.
      if (latestRestored.current !== restored) return;
      setCurrent(saved);
      // Altitude reçue pendant l'écriture : l'itinéraire rangé la prend aussi, sinon il passerait pour modifié.
      const adopted = adoptedWhileSaving.current as ((r: PlannedRoute) => PlannedRoute) | null;
      setSavedRoute(adopted ? adopted(route) : route);
      setOpenedActivityId(saved.record.activityId);
      // Un nom tapé pendant l'écriture reste, à enregistrer.
      setName((typed) => (typed === name ? finalName : typed));
      locatePlace(saved);
    } catch (err) {
      setMessage(plainError(err, 'Enregistrement impossible.'));
    } finally {
      setSaving(false);
    }
  };

  /** Fait `go` si l'itinéraire en cours peut être abandonné : rien à perdre, ou confirmé. */
  const askDiscard = (go: () => void) =>
    askThen(dirty ? 'L\'itinéraire en cours n\'est pas enregistré. L\'abandonner ?' : null, go, { danger: true });

  const openSaved = (saved: SavedRoute) => {
    if (saving) {
      afterSave.current = (now) => now.openSaved(saved);
      return;
    }
    const written = lastSaved.current;
    const newer = written?.base === saved.base && written.record.updatedAt > saved.record.updatedAt ? written : saved;
    askDiscard(() => showSaved(newer));
  };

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
    view.closePoint();
    setMessage(null);
    view.resetZooms();
    view.fitTo(opened);
    locatePlace(saved);
  };

  /** Itinéraire rangé quitté : ce qui suit sur la carte est un itinéraire neuf, sans nom ni bips propres. */
  const detachSaved = () => {
    setCurrent(null);
    setAwaited(null);
    setSavedRoute(EMPTY_ROUTE);
    setName('');
    setCourseGuide(null);
    view.resetZooms();
  };

  /** Page rendue à un itinéraire neuf et vide, sans « Précédent » possible. */
  const blankPage = () => {
    planner.replace(EMPTY_ROUTE);
    detachSaved();
    setLocked(false);
    view.closePoint();
    setMessage(null);
  };

  const startNew = () => {
    if (saving) afterSave.current = (now) => now.startNew();
    else askDiscard(blankPage);
  };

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
    view.closePoint();
    view.closeMark();
  };
  /** Rien à effacer, ou un enregistrement en cours : il rattacherait la carte vidée à l'itinéraire qu'il range. */
  const cannotErase = route.waypoints.length === 0 || saving;
  // « Précédent » a rendu l'itinéraire rangé effacé : son rattachement se refait comme à la reprise de la page (`awaited`).
  if (erased !== null && route === erased.route) {
    setErased(null);
    setRestored((n) => n + 1);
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
    view.closePoint();
    view.closePlace();
    setMessage(null);
    view.resetZooms();
    view.fitTo(loaded);
  };

  const openLoaded: ReplacingGestures['openLoaded'] = (loaded, trackType, loadedName) => {
    if (saving) afterSave.current = (now) => now.openLoaded(loaded, trackType, loadedName);
    else askDiscard(() => showLoaded(loaded, trackType, loadedName));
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
      // Geste du dernier rendu : une écriture a pu partir pendant la lecture du fichier.
      latestGestures.current?.openLoaded(loaded, parsed.trackType, parsed.name ?? file.name.replace(/\.gpx$/i, ''));
    } catch (err) {
      setLoadError(plainError(err, 'Lecture du fichier impossible.'));
    }
  };

  /** Supprime un itinéraire enregistré ; celui qui est ouvert laisse la place à une carte vide. */
  const deleteSaved = async (saved: SavedRoute) => {
    try {
      await library.remove(saved);
      // Celui du dernier rendu : un autre a pu être ouvert pendant la suppression, qui attend une écriture en cours.
      if (latestCurrent.current?.base === saved.base) {
        blankPage();
        setMessage(toTrash ? 'Itinéraire mis à la corbeille.' : 'Itinéraire supprimé.');
      }
    } catch (err) {
      setMessage(plainError(err, 'Suppression impossible.'));
    }
  };

  /** Écriture du dernier rendu : l'altitude ou un tronçon a pu arriver pendant que la question était posée. */
  const latestSave = useRef(save);
  useEffect(() => {
    latestSave.current = save;
  });
  const latestGestures = useRef<ReplacingGestures | null>(null);
  const latestRestored = useRef(restored);
  const latestCurrent = useRef(current);
  useEffect(() => {
    latestGestures.current = { openSaved, startNew, openLoaded };
    latestRestored.current = restored;
    latestCurrent.current = current;
  });
  // Écriture finie, réussie ou non : le geste en attente part, avec sa question si le tracé n'est toujours pas enregistré.
  useEffect(() => {
    if (saving) return;
    const go = afterSave.current;
    afterSave.current = null;
    if (latestGestures.current) go?.(latestGestures.current);
  }, [saving]);
  const handleSave = () => askThen(failedLegsQuestion('enregistré'), () => void latestSave.current());

  return {
    /** Itinéraire rangé ouvert ; `null` : un itinéraire neuf. */
    current,
    /** Itinéraire rangé dont le rattachement attend la lecture de la liste. */
    awaited,
    /** À poser à `undefined` quand l'activité est choisie à la main. */
    setOpenedActivityId,
    name,
    setName,
    nameSource,
    composedName,
    courseGuide,
    setCourseGuide,
    /** Vrai si l'itinéraire en cours n'est pas enregistré. */
    dirty,
    keptAside,
    elevationToSave,
    saving,
    /** Phrase de l'onglet « enregistrer » : issue d'une écriture, d'un partage ou d'un téléchargement. */
    message,
    setMessage,
    loadError,
    failedLegsQuestion,
    handleSave,
    openSaved,
    startNew,
    forgetRoute,
    eraseRoute,
    cannotErase,
    loadGpx,
    deleteSaved,
  };
};

/**
 * Itinéraire demandé par l'adresse (`?itineraire=<base>`) : ouvert une fois la liste lue et la carte prête, puis l'adresse est
 * nettoyée, pour qu'un retour sur la page ne le rouvre pas par-dessus un tracé en cours. Rend celui qui est demandé. À
 * appeler après l'avertissement en quittant (`useLeaveWarning`) et avant le centrage de la carte sur soi, qui s'en efface.
 * De la carte, seule compte sa présence : `hooks/` n'importe pas `leaflet`.
 */
export const useRequestedRoute = (map: object | null, routes: SavedRoute[], openSaved: (saved: SavedRoute) => void): string | null => {
  const [params, setParams] = useSearchParams();
  const requestedBase = params.get('itineraire');
  useEffect(() => {
    if (!requestedBase || !map) return;
    const saved = routes.find((r) => r.base === requestedBase);
    if (!saved) return;
    openSaved(saved);
    setParams({}, { replace: true });
    // openSaved n'est pas stable ; seuls la demande, la liste et la carte comptent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedBase, map, routes]);
  return requestedBase;
};
