import { inRange, roundTo } from './basics';
import { SPORT_FAMILIES, sportFamily, type SportFamily } from './sportProfiles';
import type { LatLon, SportType } from './types';

const isFamily = (s: string): s is SportFamily => (SPORT_FAMILIES as string[]).includes(s);

/**
 * Profil, la page de base (lot 238, 26/11) : Tracker s'y ouvre, le logo et le retour d'Android y ramènent, première
 * case de la barre du bas. Seul endroit où l'adresse de la racine est dite.
 */
export const PROFILE_PATH = '/';

/** Accueil : les sports, « Planifier » et les itinéraires, deuxième case de la barre du bas (lot 238). */
export const HOME_PATH = '/accueil';

/**
 * Activités récentes (lot 285b) : les dernières sessions et itinéraires mêlés, ouverts par leur carte en tête des
 * familles de l'accueil, qui est leur page au-dessus, comme pour une bibliothèque.
 */
export const RECENT_PATH = '/recentes';

/**
 * Origine d'une analyse ouverte depuis les activités récentes (`analysisPath`) : son retour y ramène au lieu de la
 * bibliothèque de sa famille. Un objet, pour ne jamais se confondre avec l'identifiant d'une activité.
 */
export const FROM_RECENT: RecentOrigin = { page: 'recentes' };

/** Origine « activités récentes », filtrée ou non sur le spot préféré du Profil (lot 300). */
export interface RecentOrigin {
  page: 'recentes';
  /** Nom du lieu dont la page liste les sessions. */
  lieu?: string;
  /** Période du Profil au toucher (`StatsPeriod`), pour que la liste compte comme le médaillon. */
  periode?: string;
  /** Liste réduite aux sorties sans trace (`TRACELESS_PATH`). */
  sansTrace?: boolean;
}

/** Carte de toutes les sorties (lot 345), sous le Profil, dont la dernière tuile l'ouvre (27/12). */
export const MAP_PATH = '/carte';

/** Origine d'une analyse ouverte depuis la carte des sorties : son retour y ramène. */
export interface MapOrigin {
  page: 'carte';
}
export const FROM_MAP: MapOrigin = { page: 'carte' };

/** Sorties d'une zone de la carte, ou semblables à une autre (lot 378), en page de liste sous la carte, qui l'ouvre. */
export const SELECTION_PATH = '/carte/sorties';

/** Origine d'une analyse ouverte depuis cette liste : son retour y ramène, même sélection et même onglet d'activité. */
export interface SelectionOrigin {
  page: 'selection';
  /** Paramètres d'adresse de la liste, recopiés tels quels (`library/outingSelection.ts` les lit). */
  search: string;
}

/** Paramètres d'adresse de la liste : la sélection, puis l'onglet d'activité. */
const SELECTION_PARAMS = ['zone', 'sans', 'periode', 'semblables', 'activite'] as const;

/**
 * D'où s'ouvre une analyse, rendu au retour : le filtre d'activité de la bibliothèque (son identifiant, `null` sans
 * filtre), les activités récentes (`FROM_RECENT`), le cas échéant filtrées sur un lieu ou sur les sorties sans trace,
 * la carte des sorties (`FROM_MAP`) ou une sélection de cette carte (`selectionOriginOf`).
 */
export type AnalysisFrom = string | null | RecentOrigin | MapOrigin | SelectionOrigin;

/**
 * Paramètre d'adresse d'une analyse ouverte depuis les activités récentes, la carte ou une de ses sélections
 * (`?depuis=recentes`, `?depuis=carte`, `?depuis=selection`).
 */
const FROM_PARAM = 'depuis';
const SPOT_PARAM = 'lieu';
const SPOT_PERIOD_PARAM = 'periode';
const TRACELESS_PARAM = 'sanstrace';
const MAP_RESUME_PARAM = 'reprise';

/** Activités récentes réduites aux sorties sans trace (« Les voir » de la carte des sorties). */
export const TRACELESS_PATH = `${RECENT_PATH}?${TRACELESS_PARAM}=1`;

/** Carte des sorties telle qu'on l'a quittée (cadrage, filtres, sortie choisie) : l'adresse des retours qui y mènent. */
export const MAP_RESUME_PATH = `${MAP_PATH}?${MAP_RESUME_PARAM}=1`;

/** Cette adresse demande-t-elle la carte telle qu'on l'a quittée ? */
export const isMapResume = (search: string): boolean => new URLSearchParams(search).has(MAP_RESUME_PARAM);

/** Cette adresse est-elle celle des sorties sans trace, ou d'une analyse ouverte de là ? */
export const isTraceless = (search: string): boolean => new URLSearchParams(search).has(TRACELESS_PARAM);

/** L'analyse de cette adresse a-t-elle été ouverte depuis la carte des sorties ? */
export const isFromMap = (search: string): boolean => new URLSearchParams(search).get(FROM_PARAM) === FROM_MAP.page;

/** L'analyse de cette adresse a-t-elle été ouverte depuis une sélection de la carte des sorties ? */
export const isFromSelection = (search: string): boolean => new URLSearchParams(search).get(FROM_PARAM) === 'selection';

/** Origine tirée de l'adresse de la liste d'une sélection, ou d'une analyse qui en vient. */
export const selectionOriginOf = (search: string): SelectionOrigin => {
  const params = new URLSearchParams(search);
  const kept = SELECTION_PARAMS.flatMap((name) => { const value = params.get(name); return value === null ? [] : [[name, value]]; });
  return { page: 'selection', search: new URLSearchParams(kept).toString() };
};

/** L'analyse de cette adresse a-t-elle été ouverte depuis les activités récentes ? */
export const isFromRecent = (search: string): boolean => new URLSearchParams(search).get(FROM_PARAM) === FROM_RECENT.page;

/** Lieu (et période) d'une adresse de liste filtrée ou d'une analyse qui en vient ; `null` sans lieu. */
export const spotFilterOf = (search: string): { name: string; period: string | null } | null => {
  const params = new URLSearchParams(search);
  const name = params.get(SPOT_PARAM);
  return name ? { name, period: params.get(SPOT_PERIOD_PARAM) } : null;
};

/** Adresse des activités récentes, filtrées sur un lieu et une période (médaillon « Spot préféré » du Profil). */
export const recentSpotPath = (name: string, period: string): string => {
  const params = new URLSearchParams({ [SPOT_PARAM]: name, [SPOT_PERIOD_PARAM]: period });
  return `${RECENT_PATH}?${params.toString()}`;
};

/**
 * Retour d'une analyse (lien « ← » de son en-tête, touche retour d'Android) : les activités récentes si elle a été
 * ouverte de là (filtrées sur le lieu s'il y en avait un, ou sur les sorties sans trace), la carte des sorties telle
 * qu'on l'a quittée (lot 345) ou la liste d'une de ses sélections (lot 378), sinon la bibliothèque de sa famille, filtre
 * d'activité compris (lot 158).
 */
export const analysisBackPath = (family: SportFamily, search: string): string => {
  if (isFromMap(search)) return MAP_RESUME_PATH;
  if (isFromSelection(search)) return `${SELECTION_PATH}?${selectionOriginOf(search).search}`;
  if (!isFromRecent(search)) return libraryPath(family, new URLSearchParams(search).get('activite') ?? undefined);
  if (isTraceless(search)) return TRACELESS_PATH;
  const spot = spotFilterOf(search);
  return spot ? recentSpotPath(spot.name, spot.period ?? 'tout') : RECENT_PATH;
};

/** Chemin et paramètres d'une adresse. */
const splitAddress = (address: string): [pathname: string, search: string] => {
  const [pathname, search = ''] = address.split('?');
  return [pathname, search];
};

/**
 * Liste de sessions triable à laquelle se rattache une adresse (lot 386) : la sienne si c'est une liste, celle où son
 * retour ramène si c'est une analyse, `null` pour toute autre page. Le tri choisi dans une liste ne tient que tant que
 * l'application reste rattachée à elle : bibliothèque d'une famille (filtre d'activité indifférent), sessions d'un lieu
 * ou sans trace, sélection de la carte (onglet d'activité indifférent), résultats sur la carte, sortie de départ d'une
 * comparaison (élément 393 ; sport et onglet indifférents).
 */
export const sortedListOf = (pathname: string, search: string): string | null => {
  const path = trimPath(pathname);
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 2 && parts[1] === 'analyse' && isFamily(parts[0])) {
    return sortedListOf(...splitAddress(analysisBackPath(parts[0], search)));
  }
  if (parts.length === 1 && isFamily(parts[0])) return path;
  if (path === MAP_PATH) return path;
  if (path === SELECTION_PATH) {
    const selection = new URLSearchParams(selectionOriginOf(search).search);
    selection.delete('activite');
    return `${path}?${selection}`;
  }
  // Comparaison : la liste de départ, celle de l'analyse d'où elle a été ouverte, ou la sélection de la carte, dont elle garde les tris.
  if (path === COMPARE_PATH) {
    const address = compareAddressOf(search);
    return address.from !== null && (startsFromOrigin(address) || selectionSearchOf(address.from) !== null) ? sortedListOf(...splitAddress(address.from)) : path;
  }
  if (path !== RECENT_PATH) return null;
  const spot = spotFilterOf(search);
  if (spot) return `${path}?${new URLSearchParams({ [SPOT_PARAM]: spot.name })}`;
  return isTraceless(search) ? TRACELESS_PATH : null;
};

/** Statistiques ; sans paramètre, elles reprennent leur dernier affichage. */
export const STATISTICS_PATH = '/statistiques';

/** Comparer ses sorties (éléments 388 et 393), ouverte par le bouton de Statistiques ou le « … » d'une analyse. */
export const COMPARE_PATH = `${STATISTICS_PATH}/comparer`;

/** Familles dont les sorties se comparent. */
export type CompareFamily = Extract<SportFamily, 'course' | 'velo'>;
export const isCompareFamily = (family: string | null): family is CompareFamily => family === 'course' || family === 'velo';

/** Ce que porte l'adresse d'une comparaison : le choix de la sortie de départ, puis des autres, puis le tableau. */
export interface CompareAddress {
  /** Sport de la sortie de départ ; avant de l'avoir choisie, celui de la liste, `null` : les deux. */
  family: CompareFamily | null;
  /** Sortie de départ ; `null` : à choisir. */
  file: string | null;
  /** Sorties cochées. */
  others: readonly string[];
  /** Le tableau, sinon la liste à cocher. */
  table: boolean;
  /** La liste de départ montre les deux sports, même une fois la sortie choisie : elle se rouvre ainsi. */
  mixed: boolean;
  /** Onglet d'activité de la liste de départ. */
  activity: string | null;
  /** D'où la comparaison a été ouverte (`compareOrigin`) : une analyse, avec sa propre origine, ou une sélection de la carte des sorties ; `null` : Statistiques. */
  from: string | null;
}

/** Tout ce que l'adresse d'une analyse peut porter : sa session, et d'où elle a été ouverte. */
const ANALYSIS_PARAMS = ['session', 'activite', FROM_PARAM, SPOT_PARAM, SPOT_PERIOD_PARAM, TRACELESS_PARAM, 'zone', 'sans', 'semblables'] as const;

/** L'adresse d'une analyse ouverte sur une session, réduite à ce qu'elle peut porter ; `null` pour toute autre adresse. */
export const analysisAddress = (address: string): string | null => {
  const cut = address.indexOf('?');
  if (cut < 0) return null;
  const parts = trimPath(address.slice(0, cut)).split('/');
  if (parts.length !== 3 || parts[0] !== '' || !isFamily(parts[1]) || parts[2] !== 'analyse') return null;
  const params = new URLSearchParams(address.slice(cut));
  if (!params.get('session')) return null;
  const kept = ANALYSIS_PARAMS.flatMap((name) => { const value = params.get(name); return value === null ? [] : [[name, value]]; });
  return `/${parts[1]}/analyse?${new URLSearchParams(kept)}`;
};

/** Carte des sorties telle qu'on l'a quittée, avec la sélection `params` : elle la porte aussi, pour un rechargement. */
export const mapSelectionPath = (params: string): string => `${MAP_RESUME_PATH}&${params}`;

/** L'adresse d'une sélection de la carte des sorties, sa page de liste ou la carte, réduite à ce qu'elle peut porter ; `null` pour toute autre adresse. */
const selectionAddress = (address: string): string | null => {
  const [pathname, search] = splitAddress(address);
  if (pathname !== SELECTION_PATH && pathname !== MAP_PATH) return null;
  const kept = selectionOriginOf(search).search;
  const params = new URLSearchParams(kept);
  if (!params.get('zone') && !params.get('semblables')) return null;
  return pathname === MAP_PATH ? mapSelectionPath(kept) : `${SELECTION_PATH}?${kept}`;
};

/** D'où une comparaison peut avoir été ouverte : une analyse, ou une sélection de la carte des sorties. */
const compareOrigin = (address: string): string | null => analysisAddress(address) ?? selectionAddress(address);

/** Paramètres de la sélection d'où vient une comparaison ; `null` si elle vient d'ailleurs, d'une analyse comprise. */
export const selectionSearchOf = (from: string | null): string | null =>
  (from !== null && selectionAddress(from) !== null ? splitAddress(from)[1] : null);

/** Sortie d'où est partie l'origine d'une comparaison : la session d'une analyse, celle dont on cherchait les semblables. */
const originFile = (address: string): string | null => {
  const params = new URLSearchParams(splitAddress(address)[1]);
  return params.get('session') ?? params.get('semblables');
};

export const comparePagePath = ({ family = null, file = null, others = [], table = false, mixed = false, activity = null, from = null }: Partial<CompareAddress>): string => {
  const params = new URLSearchParams();
  if (family) params.set('famille', family);
  if (family && file) {
    params.set('depart', file);
    for (const other of others) params.append('avec', other);
    if (table) params.set('vue', 'tableau');
    if (mixed) params.set('liste', 'tout');
  }
  if (activity) params.set('activite', activity);
  if (from) params.set('retour', from);
  const query = params.toString();
  return query === '' ? COMPARE_PATH : `${COMPARE_PATH}?${query}`;
};

/** Comparaison que dit une adresse ; sans famille qui se compare, la liste de départ des deux sports. */
export const compareAddressOf = (search: string): CompareAddress => {
  const params = new URLSearchParams(search);
  const famille = params.get('famille');
  const family = isCompareFamily(famille) ? famille : null;
  const file = family && (params.get('depart') || null);
  return {
    family,
    file,
    others: file ? params.getAll('avec').filter((other) => other !== '' && other !== file) : [],
    table: file !== null && params.get('vue') === 'tableau',
    mixed: file !== null && params.get('liste') === 'tout',
    activity: params.get('activite') || null,
    from: compareOrigin(params.get('retour') ?? ''),
  };
};

/** D'où part une comparaison ouverte dans l'analyse de `file` : l'adresse de cette analyse, origine comprise. */
export const analysisOrigin = (pathname: string, search: string, family: SportFamily, file: string): string => {
  const here = analysisAddress(`${pathname}${search}`);
  return here !== null && originFile(here) === file ? here : analysisPath(family, file);
};

/** La liste où choisir la sortie de départ d'une comparaison, telle qu'elle a été quittée. */
export const compareStartPath = ({ family, mixed, activity, from }: CompareAddress): string =>
  comparePagePath({ family: mixed ? null : family, activity, from });

/** La comparaison part-elle encore de la sortie d'où elle a été ouverte ? */
const startsFromOrigin = ({ file, from }: CompareAddress): boolean => from !== null && file !== null && originFile(from) === file;

/**
 * Page au-dessus d'une comparaison : le tableau ramène à la liste cochée ; celle-ci à l'analyse ou aux sorties semblables
 * d'où elle vient, sinon à la liste de départ ; et la liste de départ à cette origine encore, sinon à Statistiques.
 */
const compareParent = (search: string): string => {
  const address = compareAddressOf(search);
  if (address.table) return comparePagePath({ ...address, table: false });
  if (address.file !== null && !startsFromOrigin(address)) return compareStartPath(address);
  return address.from ?? STATISTICS_PATH;
};

/** Ancienne adresse du Profil, avant le lot 238 : elle s'ouvre toujours, renvoyée à la racine (`legacyRedirect`). */
export const LEGACY_PROFILE_PATH = '/profil';

/** Adresse sans barre oblique finale, `/` pour la racine. */
const trimPath = (pathname: string): string => pathname.replace(/\/+$/, '') || '/';

/** Où renvoyer une ancienne adresse (`/profil`), paramètres de recherche gardés ; `null` pour toute autre. */
export const legacyRedirect = (pathname: string, search: string): string | null =>
  trimPath(pathname) === LEGACY_PROFILE_PATH ? `${PROFILE_PATH}${search}` : null;

/** Réglages. */
const SETTINGS_ROUTE = '/parametres';

/**
 * Réglages ouverts sur les ceintures du bloc « Connexion » (`?bloc=capteurs`, lot 232 ; bloc « Capteurs » jusqu'au
 * lot 250-4), où se trouve le bouton « Ajouter » d'une ceinture : le lien « Aucune ceinture choisie » de la page
 * Enregistrer.
 */
export const SETTINGS_SENSORS_PATH = `${SETTINGS_ROUTE}?bloc=capteurs`;

/** Bloc désigné par `?bloc=relier` : « Connexion » s'ouvre, et sur le programme Windows la fenêtre du code aussi (lot 250-6). */
export const SETTINGS_PAIRING_BLOCK = 'relier';

/** Réglages ouverts pour relier un téléphone : « Relier mon téléphone » de la fenêtre « Synchroniser » sans téléphone connu. */
export const SETTINGS_PAIRING_PATH = `${SETTINGS_ROUTE}?bloc=${SETTINGS_PAIRING_BLOCK}`;

/** Bloc désigné par `?bloc=corbeille` : la section « Corbeille » s'ouvre et vient en haut de l'écran (lot 268). */
export const SETTINGS_TRASH_BLOCK = 'corbeille';

/**
 * Réglages ouverts sur la corbeille depuis la bibliothèque d'une famille (bouton « Corbeille », lot 268) : la famille
 * et le filtre d'activité de la bibliothèque suivent dans l'adresse, pour que le retour d'Android y ramène.
 */
export const settingsTrashPath = (family: SportFamily, activityId?: string | null): string => {
  const params = new URLSearchParams({ bloc: SETTINGS_TRASH_BLOCK, famille: family });
  if (activityId) params.set('activite', activityId);
  return `${SETTINGS_ROUTE}?${params.toString()}`;
};

/** Bloc de Réglages désigné par l'adresse (`?bloc=`), `null` s'il n'y en a pas : les blocs gardent alors leur état. */
export const settingsBlockFromSearch = (search: string): string | null => new URLSearchParams(search).get('bloc');

/**
 * Page au-dessus d'une adresse, où renvoie la touche retour d'Android (et le
 * geste du bord de l'écran) : l'analyse d'une session renvoie à la
 * bibliothèque de sa famille, comme le lien « ← » de son en-tête, et une page
 * de l'Entraînement (séances du fractionné ou du Timer et leur édition, tests) à la page au-dessus d'elle,
 * un test à « Fractionné et tests » (`/fractionne/seances`, où sont ses tuiles depuis le lot I) ;
 * Enregistrer en mode Timer (`?minuterie`) renvoie à la liste du Timer ; une
 * leçon des tutoriels à leur liste, et celle-ci à Réglages ; les
 * Statistiques remontent d'un cran (activité, famille, vue d'ensemble), la
 * période gardée ; Réglages ouverts par le lien de la ceinture d'Enregistrer
 * (`?bloc=capteurs`) y renvoient, ceux ouverts sur la corbeille par une bibliothèque
 * (`?bloc=corbeille&famille=`) à cette bibliothèque. Depuis le lot 238, le Profil est la base : ce
 * qui s'ouvre depuis l'accueil (bibliothèque d'une famille et toute adresse sous
 * elle sans page au-dessus, Planifier, liste des itinéraires, activités récentes) y renvoie,
 * l'accueil lui-même et toute autre page (Statistiques à leur dernier cran,
 * Réglages, Enregistrer, carte des sorties) renvoient au Profil ; une analyse ouverte depuis les activités
 * récentes y revient (lot 285b). La liste d'une sélection de la carte (lot 378)
 * ramène à la carte telle qu'on l'a quittée. Une comparaison remonte étape par étape, coches gardées, jusqu'à l'analyse
 * ou à la sélection de la carte d'où elle vient, sinon à Statistiques, dernier affichage repris (`compareParent`, élément 393). `null` au Profil, ancienne adresse
 * comprise : rien au-dessus.
 */
export const parentPage = (pathname: string, search: string): string | null => {
  const path = trimPath(pathname);
  if (path === PROFILE_PATH || path === LEGACY_PROFILE_PATH) return null;
  if (path === HOME_PATH) return PROFILE_PATH;
  // Réglages ouverts par le lien de la page Enregistrer (`?bloc=capteurs`, lot 232) : retour à Enregistrer.
  if (path === SETTINGS_ROUTE && settingsBlockFromSearch(search) === 'capteurs') return '/enregistrer';
  // Réglages ouverts sur la corbeille par le bouton d'une bibliothèque (lot 268) : retour à cette bibliothèque, filtre compris.
  if (path === SETTINGS_ROUTE && settingsBlockFromSearch(search) === SETTINGS_TRASH_BLOCK) {
    const params = new URLSearchParams(search);
    const famille = params.get('famille');
    if (famille !== null && isFamily(famille)) return libraryPath(famille, params.get('activite') ?? undefined);
  }
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 2 && parts[1] === 'analyse' && isFamily(parts[0])) return analysisBackPath(parts[0], search);
  // Un test : « Fractionné et tests », où sont ses tuiles.
  if (parts[0] === 'fractionne' && parts[1] === 'tests' && parts.length > 2) return '/fractionne/seances';
  // Pages de l'Entraînement (séances du fractionné, Timer) : un cran plus haut, jusqu'à sa bibliothèque.
  if (parts[0] === 'fractionne' && ['seances', 'timer', 'tests'].includes(parts[1])) return `/${parts.slice(0, -1).join('/')}`;
  if (path === '/enregistrer' && new URLSearchParams(search).has('minuterie')) return '/fractionne/timer';
  // Tutoriels (lot 147) : une leçon remonte à la liste, d'où qu'on l'ait ouverte (carte de l'accueil comprise), la liste à Réglages.
  if (parts[0] === 'tutoriels') return parts.length > 1 ? '/tutoriels' : '/parametres';
  if (path === COMPARE_PATH) return compareParent(search);
  if (path === STATISTICS_PATH) {
    const params = new URLSearchParams(search);
    const next = new URLSearchParams();
    const famille = params.get('famille');
    const periode = params.get('periode');
    if (famille === null) return PROFILE_PATH;
    if (params.get('activite') !== null) next.set('famille', famille);
    if (periode !== null) next.set('periode', periode);
    const query = next.toString();
    return query === '' ? STATISTICS_PATH : `${STATISTICS_PATH}?${query}`;
  }
  // Ouvertes depuis l'accueil : une bibliothèque (et ce qui, sous sa famille, n'a pas de page au-dessus), Planifier, les
  // itinéraires, les activités récentes (lot 285b).
  // Liste filtrée sur un lieu (médaillon du Profil, lot 300) : ouverte du Profil, elle y ramène.
  if (path === RECENT_PATH && spotFilterOf(search) !== null) return PROFILE_PATH;
  // Sorties sans trace : ouvertes de la carte des sorties (lot 345), elles y ramènent.
  if (path === RECENT_PATH && isTraceless(search)) return MAP_RESUME_PATH;
  if (path === SELECTION_PATH) return MAP_RESUME_PATH;
  if (isFamily(parts[0]) || parts[0] === 'itineraires' || path === RECENT_PATH) return HOME_PATH;
  // Dont la carte des sorties, dont la tuile est au Profil.
  return PROFILE_PATH;
};

/** Carte des sorties (lot 345), ouverte du Profil depuis le 27/12, et ses sélections : « Profil » y reste allumé dans la barre du bas. */
export const isProfileSubpage = (path: string): boolean => path === MAP_PATH || path === SELECTION_PATH;

/** Bibliothèque d'une famille, filtrée sur une activité si `activityId` est donné. */
export const libraryPath = (family: SportFamily, activityId?: string): string =>
  `/${family}${activityId ? `?activite=${encodeURIComponent(activityId)}` : ''}`;

/**
 * Module d'analyse d'une famille, ouvert sur une session de la mémoire si `file`
 * est donné. `from` : le filtre d'activité de la bibliothèque d'où l'on
 * vient (`?activite=`), les activités récentes (`?depuis=recentes`, lot 285b), la carte des sorties
 * (`?depuis=carte`, lot 345) ou une de ses sélections (`?depuis=selection`, lot 378), que le retour rend.
 */
export const analysisPath = (family: SportFamily, file?: string | null, from?: AnalysisFrom): string => {
  if (!file) return `/${family}/analyse`;
  const recent = typeof from === 'object' && from?.page === 'recentes' ? from : null;
  const filter = recent?.lieu
    ? `&${SPOT_PARAM}=${encodeURIComponent(recent.lieu)}&${SPOT_PERIOD_PARAM}=${encodeURIComponent(recent.periode ?? 'tout')}`
    : recent?.sansTrace ? `&${TRACELESS_PARAM}=1`
    : typeof from === 'object' && from?.page === 'selection' ? `&${from.search}` : '';
  const origin = typeof from === 'object' && from !== null ? `&${FROM_PARAM}=${from.page}${filter}`
    : typeof from === 'string' && from !== '' ? `&activite=${encodeURIComponent(from)}` : '';
  return `/${family}/analyse?session=${encodeURIComponent(file)}${origin}`;
};

/** Vue d'une carte : son centre et son zoom. */
export interface PlanningView extends LatLon {
  zoom: number;
}

/** Paramètre d'adresse de Planifier ouvert sur une vue : `?vue=<lat>,<lon>,<zoom>`. */
export const PLANNING_VIEW_PARAM = 'vue';
/** Bords d'une carte web : au-delà de cette latitude, rien ne se dessine ; zoom le plus proche que Leaflet puisse demander. */
const VIEW_LIMITS = { latDeg: 85, lonDeg: 180, zoom: 22 } as const;

/** Planifier ouvert sur une vue (« Planifier ici » de la carte des activités) ; une carte qui a fait le tour du monde rend sa vraie longitude. */
export const planningViewPath = ({ lat, lon, zoom }: PlanningView): string => {
  const { latDeg } = VIEW_LIMITS;
  const place = [Math.min(latDeg, Math.max(-latDeg, lat)), lon - 360 * Math.round(lon / 360)].map((deg) => roundTo(deg, 5));
  return `/itineraires?${PLANNING_VIEW_PARAM}=${[...place, zoom].join(',')}`;
};

/** Vue que demande l'adresse de Planifier ; `null` sans elle, ou si une de ses valeurs manque ou est absurde. */
export const planningViewOf = (search: string): PlanningView | null => {
  const parts = new URLSearchParams(search).get(PLANNING_VIEW_PARAM)?.split(',') ?? [];
  if (parts.length !== 3 || !parts.every((part) => /^-?\d+(\.\d+)?$/.test(part))) return null;
  const [lat, lon, zoom] = parts.map(Number);
  const { latDeg, lonDeg, zoom: maxZoom } = VIEW_LIMITS;
  return inRange(lat, -latDeg, latDeg) && inRange(lon, -lonDeg, lonDeg) && inRange(zoom, 0, maxZoom) ? { lat, lon, zoom } : null;
};

/** Famille d'une session : celle de son support, sinon `fallback` pour une session à classer. */
export const sessionFamily = (session: { record: { sport: SportType | null } } | undefined, fallback: SportFamily): SportFamily =>
  session?.record.sport ? sportFamily(session.record.sport) : fallback;
