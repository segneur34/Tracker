import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Link, NavigationType, useLocation, useNavigationType } from 'react-router-dom';
import L from 'leaflet';
import BaseTileLayer from '../components/BaseTileLayer';
import MapAutoResize from '../components/MapAutoResize';
import MemoryStatus from '../components/MemoryStatus';
import OutingCard from '../components/OutingCard';
import OutingMenu from '../components/OutingMenu';
import OutingResults from '../components/OutingResults';
import OutingZoneLayer from '../components/OutingZoneLayer';
import { ZoneActions, ZoneButton, ZoneDrawBar } from '../components/OutingZoneTools';
import OutingsFilters from '../components/OutingsFilters';
import OutingsLayer from '../components/OutingsLayer';
import PlaceChips, { type PlaceChoice } from '../components/PlaceChips';
import PlaceRings from '../components/PlaceRings';
import { IconCorners, IconPin } from '../components/icons';
import MapContainer from '../components/map/MapContainer';
import { useMap, useMapEvents } from '../components/map/mapContext';
import type { OutingLine } from '../components/outingsPath';
import { FAMILY_SHADES, FAMILY_SHADES_DARK } from '../core/activities';
import { plural } from '../core/basics';
import { weekdayDayMonthYear } from '../core/calendar';
import { DEFAULT_MAP_CENTER, trackBounds, type TrackBounds } from '../core/displayConfig';
import { FROM_MAP, TRACELESS_PATH, isMapResume } from '../core/parentPage';
import type { SportFamily } from '../core/sportProfiles';
import { useCloseOnEscapeOrBack } from '../hooks/useDismiss';
import { useOpenSession } from '../hooks/useLibraryNavigation';
import { useMapBase } from '../hooks/useMapBase';
import { useNarrowScreen, usePhoneLandscape } from '../hooks/useNarrowScreen';
import { useOutingSearch, worldLineOf, type MapView, type OutingSearchState } from '../hooks/useOutingSearch';
import { useOutingsMap, type OutingsReading } from '../hooks/useOutingsMap';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { HIT_DEFAULTS, outingsUnder } from '../library/outingHit';
import { OUTING_PLACE_DEFAULTS, boundsAround, placeBounds, type OutingPlace } from '../library/outingPlaces';
import { hasSimilarOutings } from '../library/outingSimilarity';
import type { OutingTrack } from '../library/outingTrack';
import { zoneBounds, type Zone } from '../library/outingZone';
import { OUTINGS_MAP_TITLE, OUTING_FILTERS_DEFAULT, outingName, type OutingFilters, type TracedOuting } from '../library/outingsView';
import { clusterPlaces, ringClusterOptions, type PlaceCluster, type PlaceRing } from '../library/placeClusters';
import type { LibrarySession } from '../library/record';
import { pushBackLayer } from '../platform/backButton';
import './OutingsMapPage.css';

/**
 * Carte des sorties (lot 345, maquette acceptée le 26/12) : toutes les traces,
 * un trait fin et transparent à la couleur de leur famille, sur l'endroit de la
 * dernière sortie à l'ouverture. Sur ordinateur, un panneau flottant porte les
 * filtres et la liste des endroits ; sur un téléphone, une bande en haut et des
 * pastilles au bas de la carte ; sur un téléphone tourné, le panneau est à côté
 * de la carte. « Tout voir », ou un zoom d'ensemble, montre un anneau par
 * endroit ; ceux qui se toucheraient n'en font qu'un, et le toucher s'en
 * approche (lot 371). Toucher une trace ouvre sa fiche.
 *
 * « Zone » (lot 373) : un carré ou un rond tracé sur la carte, puis la liste
 * des sorties qui y passent (`useOutingSearch`, `OutingResults`), et elles
 * seules sur la carte ; à la place du panneau sur ordinateur et téléphone
 * tourné, sous la carte sur un téléphone droit. « Sorties semblables »
 * (lot 374), par clic droit ou appui long sur une trace (`OutingMenu`) ou dans
 * sa fiche : la même liste.
 */

const VIEW = {
  /** À ce zoom et en dessous, un endroit tient dans son anneau : les anneaux remplacent les traces. */
  ringsMaxZoom: 10,
  /** « Tout voir » ne s'approche pas plus : des endroits voisins restent des endroits. */
  allMaxZoom: 12,
  /** Zoom au plus d'un endroit cadré. */
  placeMaxZoom: 16,
  /** Zoom de la carte sans aucune sortie : le pays. */
  emptyZoom: 6,
  /** Demi-côté cadré autour d'un endroit dont aucune trace n'est encore lue, en mètres. */
  unreadHalfM: 1500,
  /** Marge du cadrage, en pixels, et place des boutons de la carte à droite (sur un téléphone debout, ils n'en couvrent que le coin). */
  marginPx: 20,
  controlsPx: 60,
  /** Marge de « Tout voir » : un demi-anneau, qui déborde du centre de son endroit, en pixels. */
  ringPx: 46,
} as const;

/** Épaisseur d'une trace, en pixels. */
const LINE_WEIGHT = { narrow: 2.5, wide: 3 } as const;

/** Ce que la page rend au retour d'une sortie ouverte de là, ou de la liste des sorties sans trace. */
interface KeptView {
  filters: OutingFilters;
  placeFile: string | null;
  all: boolean;
  card: Card | null;
  /** Zone, liste ouverte et ligne choisie. */
  search: OutingSearchState;
  center: L.LatLng;
  zoom: number;
}
/** Le temps de l'application, et d'un seul retour : ouverte autrement, la carte repart de la dernière sortie. */
let keptView: KeptView | null = null;

/** Fiche ouverte : les sorties qui passent sous le toucher, et celle que l'on lit. */
interface Card {
  files: string[];
  file: string;
  /** Point touché. */
  at: L.LatLng;
}

/** Menu ouvert : la sortie sous le clic droit ou l'appui long, et le point touché, en pixels de la carte. */
interface Menu {
  file: string;
  at: L.Point;
}

/** Emprise à montrer ; `all` : tous les endroits. */
interface Frame {
  bounds: TrackBounds;
  all: boolean;
}

/** Ce qui recouvre la carte, à éviter en la cadrant : panneau d'un ordinateur, pastilles d'un téléphone. */
interface Covers {
  panel: RefObject<HTMLElement | null>;
  foot: RefObject<HTMLElement | null>;
}

const fitOptions = ({ panel, foot }: Covers, all: boolean): L.FitBoundsOptions => {
  const { marginPx, controlsPx, ringPx } = VIEW;
  const floating = panel.current?.classList.contains('outings-panel--floating') ? panel.current : null;
  const margin = all ? ringPx : marginPx;
  // La ligne des sorties sans trace quitte la carte avec « Tout voir » : un endroit ne compte que les pastilles.
  const covered = all ? foot.current : foot.current?.querySelector<HTMLElement>('.outings-chips');
  return {
    paddingTopLeft: [margin + (floating ? floating.offsetLeft + floating.offsetWidth : 0), margin],
    // Le nom d'un endroit est sous son anneau.
    paddingBottomRight: [margin + (panel.current ? controlsPx - marginPx : 0), margin + (all ? marginPx : 0) + (covered?.offsetHeight ?? 0)],
    maxZoom: all ? VIEW.allMaxZoom : VIEW.placeMaxZoom,
  };
};

/** Zoom où une emprise tient dans ses marges, sans passer `maxZoom`, et ces marges. */
const fitZoom = (map: L.Map, bounds: TrackBounds, options: L.FitBoundsOptions): { zoom: number; topLeft: L.Point; bottomRight: L.Point } => {
  const topLeft = L.point(options.paddingTopLeft as [number, number]);
  const bottomRight = L.point(options.paddingBottomRight as [number, number]);
  return { zoom: Math.min(options.maxZoom ?? Infinity, map.getBoundsZoom(bounds, false, topLeft.add(bottomRight))), topLeft, bottomRight };
};

/** Cadre une emprise comme `fitBounds`, mais toujours un cran plus près au moins : le toucher d'un anneau ne reste jamais sans effet. */
const fitCloser = (map: L.Map, bounds: TrackBounds, options: L.FitBoundsOptions): void => {
  const { zoom: fitted, topLeft, bottomRight } = fitZoom(map, bounds, options);
  const zoom = Math.max(fitted, map.getZoom() + 1);
  const [southWest, northEast] = bounds.map((corner) => map.project(corner, zoom));
  // Le milieu de l'emprise, au milieu de ce que les marges laissent.
  map.setView(map.unproject(southWest.add(northEast).add(bottomRight).subtract(topLeft).divideBy(2), zoom), zoom);
};

/** Emprise d'une zone et de ce qu'on en montre : ses sorties, sans leurs lointains, comme pour un endroit. */
const zoneFrame = (map: L.Map, zone: Zone, outings: readonly { file: string }[], tracks: ReadonlyMap<string, OutingTrack>): L.LatLngBounds => {
  const { minX, minY, maxX, maxY } = zoneBounds(zone);
  const bounds = L.latLngBounds(map.unproject([minX, maxY], 0), map.unproject([maxX, minY], 0));
  const { lat, lng } = bounds.getCenter();
  const around = placeBounds({ lat, lon: lng }, outings.flatMap(({ file }) => tracks.get(file) ?? []), OUTING_PLACE_DEFAULTS);
  return around ? bounds.extend(around) : bounds;
};

/** Emprise entière des traces lues de ces sorties ; `null` si aucune ne l'est encore. */
const wholeFrame = (map: L.Map, outings: readonly TracedOuting<LibrarySession>[], tracks: ReadonlyMap<string, OutingTrack>): L.LatLngBounds | null => {
  const bounds = L.latLngBounds([]);
  for (const { file, startMs } of outings) {
    const track = tracks.get(file);
    if (!track || track.length < 4) continue;
    const { minX, minY, maxX, maxY } = worldLineOf(file, startMs, track);
    bounds.extend(map.unproject([minX, maxY], 0)).extend(map.unproject([maxX, minY], 0));
  }
  return bounds.isValid() ? bounds : null;
};

/**
 * Cadre la carte sur `frame` tant que l'utilisateur ne l'a pas prise en main (les traces arrivent une à une), et
 * suit son zoom. + et − en haut à droite, au-dessus du bouton du fond.
 */
function MapDriver({ frame, asked, follow, covers, onZoom, onClick, onMenu, onMove }: {
  frame: Frame | null;
  /** Demandes de cadrage de l'utilisateur : une de plus recadre, même sur l'endroit déjà choisi. */
  asked: number;
  follow: RefObject<boolean>;
  covers: Covers;
  /** Zoom de la carte, et celui auquel « Tout voir » l'a cadrée. */
  onZoom: (zoom: number, allZoom: number | null) => void;
  onClick: (event: L.LeafletMouseEvent) => void;
  /** Clic droit, ou appui long que le système envoie comme tel ; Leaflet retient alors le menu du navigateur. */
  onMenu: (event: L.LeafletMouseEvent) => void;
  /** La carte commence à glisser ou à zoomer. */
  onMove: () => void;
}) {
  const map = useMap();
  useMapEvents({ click: onClick, contextmenu: onMenu, movestart: onMove, zoomend: () => onZoom(map.getZoom(), null) });
  useEffect(() => {
    map.zoomControl?.setPosition('topright');
    const container = map.getContainer();
    const release = (): void => {
      follow.current = false;
    };
    const events = ['pointerdown', 'wheel', 'keydown'] as const;
    for (const name of events) container.addEventListener(name, release, { capture: true, passive: true });
    return () => {
      for (const name of events) container.removeEventListener(name, release, { capture: true });
    };
  }, [map, follow]);
  useEffect(() => {
    if (!frame) return;
    const options = fitOptions(covers, frame.all);
    if (frame.all) onZoom(map.getZoom(), fitZoom(map, frame.bounds, options).zoom);
    if (follow.current) map.fitBounds(frame.bounds, options);
  }, [map, frame, asked, follow, covers, onZoom]);
  return null;
}

/** Ce que dit la carte quand rien ne s'y montre encore, ou pas tout ; `null` : rien. */
const statusText = (ready: boolean, reading: OutingsReading | null, traced: number, shown: number): string | null => {
  if (!ready) return null;
  if (traced === 0) return "Aucune sortie avec une trace pour l'instant.";
  if (reading?.paused) return `Lecture des sorties en pause pendant l'enregistrement : ${reading.done} sur ${reading.total}`;
  if (reading) return `Lecture des sorties : ${reading.done} sur ${reading.total}`;
  return shown === 0 ? 'Aucune sortie pour ces choix.' : null;
};

function OutingsMapPage() {
  const { search: query } = useLocation();
  const navigation = useNavigationType();
  const [restored] = useState(() => (isMapResume(query) || navigation === NavigationType.Pop ? keptView : null));
  // Lue une fois : ouverte plus tard par sa tuile, la carte repart de la dernière sortie.
  useEffect(() => {
    keptView = null;
  }, []);
  const [filters, setFilters] = useState(restored?.filters ?? OUTING_FILTERS_DEFAULT);
  /** Sortie de l'endroit choisi, `null` : celui de la dernière sortie. */
  const [placeFile, setPlaceFile] = useState(restored?.placeFile ?? null);
  const [all, setAll] = useState(restored?.all ?? false);
  const [asked, setAsked] = useState(0);
  const [card, setCard] = useState(restored?.card ?? null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [zoom, setZoom] = useState<{ now: number; all: number }>({ now: restored?.zoom ?? Infinity, all: 0 });
  /** Vrai tant que la carte se cadre d'elle-même. */
  const follow = useRef(restored === null);

  const { status } = useLibraryFields('status');
  const { ready, traced, view, traceless, families, places, place, tracks, reading } = useOutingsMap(filters, placeFile);
  const [base] = useMapBase('toutes');
  const satellite = base === 'satellite';
  const narrow = useNarrowScreen();
  const landscape = usePhoneLandscape();
  const compact = narrow && !landscape;

  const mapRef = useRef<L.Map>(null);
  const panelRef = useRef<HTMLElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const covers = useMemo<Covers>(() => ({ panel: panelRef, foot: footRef }), []);

  const search = useOutingSearch({ traced, tracks, filters, onFilters: setFilters, restored: restored?.search ?? null });
  const { drawing, kind, zone, results, selected } = search.state;
  const zoneOpen = drawing || zone !== null;
  /** Résultats de la liste ouverte ; `null` : la carte entière. */
  const listed = results ? search.found : null;

  const { shown, counts } = view;
  /** Sorties dessinées : la liste ouverte seule, sinon toutes. */
  const mapped = listed?.shown ?? shown;
  const lines = useMemo<OutingLine[]>(() => {
    const shades = satellite ? FAMILY_SHADES_DARK : FAMILY_SHADES;
    // De la plus ancienne à la plus récente : celle-ci au-dessus.
    return [...mapped].reverse().flatMap(({ file, startMs, family }) => {
      const track = tracks.get(file);
      return track && track.length >= 4 ? [{ line: worldLineOf(file, startMs, track), color: shades[family][0] }] : [];
    });
  }, [mapped, tracks, satellite]);

  const byFile = useMemo(() => new Map(shown.map((outing) => [outing.file, outing])), [shown]);
  const rings = useMemo<PlaceRing[]>(() => places.flatMap((p) => {
    const byFamily: Partial<Record<SportFamily, number>> = {};
    let count = 0;
    let lastMs = -Infinity;
    for (const file of p.files) {
      const outing = byFile.get(file);
      if (!outing) continue;
      byFamily[outing.family] = (byFamily[outing.family] ?? 0) + 1;
      count++;
      lastMs = Math.max(lastMs, outing.startMs);
    }
    return count > 0 ? [{ place: p, count, byFamily, lastMs }] : [];
  }), [places, byFile]);

  /** Emprise de l'endroit choisi, ou de tous : elle grandit avec les traces lues, sans dépendre des filtres. */
  const placeFrame = useMemo<Frame | null>(() => {
    if (!place) return null;
    const read = place.files.flatMap((file) => tracks.get(file) ?? []);
    return { bounds: placeBounds(place.center, read, OUTING_PLACE_DEFAULTS) ?? boundsAround(place.center, VIEW.unreadHalfM), all: false };
  }, [place, tracks]);
  const allFrame = useMemo<Frame | null>(() => {
    const bounds = trackBounds(places.map((p) => p.center));
    return bounds && { bounds, all: true };
  }, [places]);
  const frame = all ? allFrame : placeFrame;
  /** Premier cadrage : la carte naît dessus, elle ne montre jamais un autre lieu avant. */
  const [firstView, setFirstView] = useState<{ center: L.LatLngExpression; zoom: number } | null>(
    restored ? { center: restored.center, zoom: restored.zoom } : null
  );
  if (firstView === null && ready) {
    const now = place ? 13 : VIEW.emptyZoom;
    setFirstView({ center: place ? [place.center.lat, place.center.lon] : DEFAULT_MAP_CENTER, zoom: now });
    // Sans aucune trace, rien ne cadre la carte ensuite, donc rien ne dirait son zoom.
    setZoom((z) => ({ ...z, now }));
  }

  const ringsShown = listed === null && (zoom.now <= VIEW.ringsMaxZoom || (all && zoom.now <= zoom.all));
  /** Anneaux de la carte ; le panneau et les pastilles restent par endroit. */
  const clusters = useMemo(() => (ringsShown ? clusterPlaces(rings, zoom.now, ringClusterOptions(narrow)) : []), [ringsShown, rings, zoom.now, narrow]);
  const onZoom = useCallback((now: number, allZoom: number | null) => setZoom((z) => ({ now, all: allZoom ?? z.all })), []);

  /** Cadre un endroit, ou tous (`null`). */
  const choose = useCallback((target: OutingPlace | null) => {
    follow.current = true;
    setCard(null);
    setAll(target === null);
    // Sa sortie la plus récente : une sortie ajoutée peut déplacer le centre, pas perdre l'endroit.
    if (target) setPlaceFile(target.files[0]);
    setAsked((n) => n + 1);
  }, []);
  const chooseAll = (): void => choose(null);
  /** Un anneau touché : son endroit ; plusieurs endroits fondus, la carte s'en approche, rien d'autre ne change. */
  const chooseCluster = useCallback(({ places: [first, ...others] }: PlaceCluster): void => {
    const map = mapRef.current;
    const bounds = trackBounds([first, ...others].map((p) => p.center));
    if (others.length === 0) choose(first);
    else if (map && bounds) {
      follow.current = false;
      setCard(null);
      fitCloser(map, bounds, fitOptions(covers, true));
    }
  }, [choose, covers]);

  const { draw, leaveZone, openResults, openSimilar, closeResults: closeList, select } = search;
  const toggleZone = (): void => {
    if (zoneOpen) leaveZone();
    else {
      setCard(null);
      draw();
    }
  };
  /** Vue à poser une fois la liste ouverte ou fermée : la carte a alors sa nouvelle taille. */
  const nextView = useRef<'results' | MapView | null>(null);
  /** Ouvre une liste par `show`, avec la vue à rendre en la fermant. */
  const openList = (show: (before: MapView) => void): void => {
    const map = mapRef.current;
    if (!map) return;
    follow.current = false;
    nextView.current = 'results';
    const { lat, lng } = map.getCenter();
    show({ lat, lon: lng, zoom: map.getZoom() });
  };
  /** « Sorties semblables » d'une sortie ; rien pour une famille qui n'en a pas. */
  const similarOf = ({ file, family }: TracedOuting<LibrarySession>): (() => void) | undefined => (hasSimilarOutings(family) ? () => {
    setCard(null);
    closeMenu();
    openList((before) => openSimilar(file, before));
  } : undefined);
  const closeResults = (): void => {
    nextView.current = results?.before ?? null;
    closeList();
  };
  // Une seule fois par ouverture : ni un filtre, ni une trace de plus ne recadrent.
  useEffect(() => {
    const map = mapRef.current;
    const next = nextView.current;
    nextView.current = null;
    if (!map || !next) return;
    map.invalidateSize({ animate: false, pan: false });
    if (next !== 'results') {
      map.setView([next.lat, next.lon], next.zoom, { animate: false });
      return;
    }
    const bounds = listed && (zone ? zoneFrame(map, zone, listed.shown, tracks) : wholeFrame(map, listed.shown, tracks));
    if (bounds) map.fitBounds(bounds, { ...fitOptions(covers, false), animate: false });
  }, [results, listed, zone, tracks, covers]);
  // Échap et retour d'Android : la liste d'abord, puis la zone.
  useCloseOnEscapeOrBack(leaveZone, zoneOpen);
  useCloseOnEscapeOrBack(closeResults, results !== null);

  /** Sortie du menu ouvert ; `null` aussi si elle vient de quitter la carte. */
  const menuOuting = menu ? mapped.find(({ file }) => file === menu.file) ?? null : null;
  /** Sorties dessinées sous la souris ou sous le doigt. */
  const outingsAt = ({ originalEvent, latlng: { lat, lng }, target }: L.LeafletMouseEvent): string[] => {
    const { pointerType } = originalEvent as PointerEvent;
    const touch = pointerType ? pointerType !== 'mouse' : window.matchMedia('(pointer: coarse)').matches;
    return outingsUnder(lines.map(({ line }) => line), lat, lng, 2 ** (target as L.Map).getZoom(), HIT_DEFAULTS[touch ? 'touch' : 'mouse']);
  };
  const onMapClick = (event: L.LeafletMouseEvent): void => {
    // Zone en main : le relâcher d'un trait ou d'une poignée n'ouvre rien. Menu ouvert : un autre toucher l'aurait déjà
    // fermé en se posant, c'est le relâcher de l'appui long.
    if (ringsShown || (zoneOpen && !results) || menuOuting) return;
    const files = outingsAt(event);
    if (results) select(files[0] ?? null);
    else setCard(files.length > 0 ? { files, file: files[0], at: event.latlng } : null);
  };
  const onMapMenu = (event: L.LeafletMouseEvent): void => {
    // Une poignée tenue avant de glisser n'ouvre pas de menu.
    if (ringsShown || drawing || (event.originalEvent.target as Element).closest('.leaflet-marker-icon')) return;
    const [file] = outingsAt(event);
    if (!file) return;
    // Le doigt encore posé ne glisse plus la carte : un tremblement avant de le lever fermerait le menu.
    const { dragging } = event.target as L.Map;
    dragging.disable();
    dragging.enable();
    setCard(null);
    setMenu({ file, at: event.containerPoint });
  };

  // Une sortie supprimée ou écartée par un filtre quitte la fiche ; la suivante prend sa place.
  const under = card && !ringsShown ? card.files.flatMap((file) => byFile.get(file) ?? []) : [];
  const index = Math.max(0, under.findIndex(({ file }) => file === card?.file));
  const chosen = under.length > 0 ? under[index] : null;
  /** Trace en relief : celle du menu, de la fiche, ou de la ligne choisie dans la liste. */
  const raised = menuOuting ?? (listed ? listed.shown.find(({ file }) => file === selected) ?? null : chosen);
  const raisedTrack = raised ? tracks.get(raised.file) : undefined;
  const chosenLine = useMemo(
    () => (raised && raisedTrack ? { file: raised.file, track: raisedTrack, color: FAMILY_SHADES[raised.family][0] } : null),
    [raised, raisedTrack]
  );
  const open = chosen !== null;
  const closeCard = useCallback(() => setCard(null), []);
  // Retour d'Android et Échap : la fiche d'abord.
  useEffect(() => {
    if (!open) return undefined;
    const release = pushBackLayer(closeCard);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeCard();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      release();
      window.removeEventListener('keydown', onKey);
    };
  }, [open, closeCard]);
  // Le point touché reste en vue : la carte glisse s'il est passé sous la fiche.
  const touched = open ? card?.at : undefined;
  useEffect(() => {
    const map = mapRef.current;
    const box = cardRef.current?.getBoundingClientRect();
    if (!map || !box || !touched) return;
    const frameBox = map.getContainer().getBoundingClientRect();
    const point = map.latLngToContainerPoint(touched);
    const x = frameBox.left + point.x;
    const y = frameBox.top + point.y;
    if (x >= box.left && x <= box.right && y >= box.top - VIEW.marginPx && y <= box.bottom) map.panBy([0, y - box.top + 2 * VIEW.marginPx]);
  }, [touched]);

  /** Garde la vue pour le retour, quand on part voir une sortie ou la liste de celles sans trace. */
  const keepView = (): void => {
    const map = mapRef.current;
    if (map) keptView = { filters, placeFile, all, card, search: search.state, center: map.getCenter(), zoom: map.getZoom() };
  };
  const openSession = useOpenSession();
  const openOuting = ({ file, family }: TracedOuting<LibrarySession>): void => {
    keepView();
    openSession(file, family, FROM_MAP);
  };
  // La même fonction d'un rendu à l'autre : choisir une ligne ne redessine qu'elle et la précédente.
  const latestOpen = useRef(openOuting);
  useLayoutEffect(() => {
    latestOpen.current = openOuting;
  });
  const openResult = useCallback((outing: TracedOuting<LibrarySession>) => latestOpen.current(outing), []);

  const activePlace = ringsShown || all ? null : place;
  const choices: PlaceChoice[] = rings.map((ring) => ({ id: ring.place.id, name: ring.place.name, count: ring.count, active: ring.place === activePlace }));
  const allActive = ringsShown;
  const chooseId = (id: string): void => {
    const target = places.find((p) => p.id === id);
    if (target) choose(target);
  };

  const message = statusText(ready, reading, traced.length, mapped.length);
  const filterPart = <OutingsFilters families={families} counts={counts} filters={filters} compact={narrow} panel={!compact} onChange={setFilters} />;
  const tracelessLine = traceless > 0 && (
    <p className="outings-traceless">
      {plural(traceless, 'sortie')} sans trace (muscu, tests au repos) {traceless > 1 ? 'ne sont' : "n'est"} pas sur la carte.{' '}
      <Link to={TRACELESS_PATH} onClick={keepView}>{traceless > 1 ? 'Les voir' : 'La voir'}</Link>
    </p>
  );
  const opening = status === 'opening' && <p className="ui-hint">Lecture de la mémoire…</p>;
  /** Sortie de départ des semblables ; `null` pour la liste d'une zone. */
  const source = results?.sourceFile ? traced.find(({ file }) => file === results.sourceFile) ?? null : null;
  const listedCount = listed?.shown.length ?? 0;
  const listedFamilies = listed ? families.filter((family) => listed.counts[family] > 0) : [];
  /** La liste n'a que la sortie de départ, tous sports montrés. */
  const onlySource = source !== null && listedFamilies.reduce((sum, family) => sum + (listed?.counts[family] ?? 0), 0) === 1;
  const resultsPart = results && listed && (
    <OutingResults
      title={`${plural(listedCount, 'sortie')} ${results.sourceFile === null ? 'dans la zone' : listedCount > 1 ? 'semblables' : 'semblable'}`}
      note={source && `Même trajet que ${outingName(source)}, ${weekdayDayMonthYear(source.startMs)}, dans un sens ou dans l'autre`}
      message={message ?? (onlySource ? 'Aucune autre sortie sur ce trajet.' : null)}
      outings={listed.shown} families={listedFamilies} counts={listed.counts}
      filters={search.filters} sourceFile={results.sourceFile} selected={selected}
      onFilters={search.setFilters} onSelect={select} onOpen={openResult} onClose={closeResults} />
  );

  const panelClass = `outings-panel${landscape ? '' : ' outings-panel--floating'}`;

  return (
    <div className={`outings${landscape ? ' outings--side' : ''}`}>
      {compact ? !resultsPart && (
        <header className="outings-head">
          <div className="outings-head__row">
            <h1 className="outings-title">{OUTINGS_MAP_TITLE}</h1>
            <p className="outings-count num">{plural(shown.length, 'sortie')}</p>
          </div>
          <MemoryStatus compact />
          {opening}
          {filterPart}
        </header>
      ) : resultsPart ? (
        <aside key="resultats" ref={panelRef} className={panelClass}>{resultsPart}</aside>
      ) : (
        <aside key="carte" ref={panelRef} className={panelClass} aria-label={OUTINGS_MAP_TITLE}>
          <div>
            <h1 className="outings-title">{OUTINGS_MAP_TITLE}</h1>
            <p className="outings-count num">{plural(shown.length, 'sortie')} sur la carte</p>
          </div>
          <MemoryStatus compact />
          {opening}
          {filterPart}
          {choices.length > 0 && (
            <div>
              <h2 className="ui-eyebrow outings-places__title">Endroits</h2>
              <ul className="outings-places">
                {choices.map(({ id, name, count, active }) => (
                  <li key={id}>
                    <button type="button" className="outings-place" aria-pressed={active} onClick={() => chooseId(id)}>
                      <IconPin size={16} /><span className="outings-place__name">{name}</span><span className="num">{count}</span>
                    </button>
                  </li>
                ))}
                <li>
                  <button type="button" className="outings-place" aria-pressed={allActive} onClick={chooseAll}>
                    <IconCorners size={16} /><span className="outings-place__name">Tout voir</span><span className="num">{shown.length}</span>
                  </button>
                </li>
              </ul>
            </div>
          )}
          {!narrow && tracelessLine}
        </aside>
      )}

      <div className="outings-stage">
        {firstView && (
          <MapContainer ref={mapRef} className="outings-map" center={firstView.center} zoom={firstView.zoom}>
            <MapDriver frame={frame} asked={asked} follow={follow} covers={covers} onZoom={onZoom} onClick={onMapClick} onMenu={onMapMenu} onMove={closeMenu} />
            <MapAutoResize />
            <BaseTileLayer family="toutes" position="topright" />
            <OutingsLayer lines={lines} weight={narrow ? LINE_WEIGHT.narrow : LINE_WEIGHT.wide} satellite={satellite} hidden={ringsShown} chosen={chosenLine} />
            {ringsShown && <PlaceRings clusters={clusters} narrow={narrow} onChoose={chooseCluster} />}
            <OutingZoneLayer drawing={drawing} kind={kind} zone={zone} editable={!results} onZone={search.place} />
            {traced.length > 0 && !results && <ZoneButton active={zoneOpen} onToggle={toggleZone} />}
          </MapContainer>
        )}
        {/* Ce que dit la carte passe sous la barre du tracé, ou en tête de la liste. */}
        {message && !drawing && !results && <p className="outings-status num" role="status">{message}</p>}
        {drawing && <ZoneDrawBar kind={kind} message={message} onKind={search.setKind} />}
        {zone && !results && <ZoneActions count={search.found?.shown.length ?? 0} onClear={draw} onShow={() => openList(openResults)} />}
        {narrow && !chosen && !zoneOpen && !results && (
          <div ref={footRef} className="outings-foot">
            {/* Au téléphone, dans la vue « Tout voir » seulement ; sa place est déjà comptée quand la carte s'y cadre. */}
            {(ringsShown || all) && tracelessLine && <div className="outings-foot__line" data-shown={ringsShown}>{tracelessLine}</div>}
            {compact && choices.length > 0 && <PlaceChips places={choices} allActive={allActive} onChoose={chooseId} onAll={chooseAll} />}
          </div>
        )}
        {chosen && card && (
          <OutingCard ref={cardRef} outing={chosen} index={index} count={under.length} onClose={closeCard}
            onStep={(step) => setCard({ ...card, file: under[(index + step + under.length) % under.length].file })}
            onOpen={() => openOuting(chosen)} onSimilar={similarOf(chosen)} />
        )}
        {menu && menuOuting && (
          <OutingMenu outing={menuOuting} at={menu.at} onOpen={() => openOuting(menuOuting)} onSimilar={similarOf(menuOuting)} onClose={closeMenu} />
        )}
      </div>
      {compact && resultsPart && <div className="outings-sheet">{resultsPart}</div>}
    </div>
  );
}

export default OutingsMapPage;
