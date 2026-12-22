/**
 * Conversions d'unités. Le noyau travaille en m/s, l'affichage se fait ici.
 */
import { toFixedNumber } from './basics';

export const MS_TO_KNOTS = 1.94384;
export const MS_TO_KMH = 3.6;

/** Pesanteur normale, en m/s² : l'unité des seuils exprimés en g. */
export const STANDARD_G = 9.80665;

/** Unité dans laquelle une vitesse est présentée à l'utilisateur. */
export type SpeedUnit = 'kn' | 'kmh' | 'ms' | 'minkm';

export const msToKnots = (ms: number): number => ms * MS_TO_KNOTS;
export const knotsToMs = (kn: number): number => kn / MS_TO_KNOTS;

export const msToKmh = (ms: number): number => ms * MS_TO_KMH;
export const kmhToMs = (kmh: number): number => kmh / MS_TO_KMH;

/**
 * Valeur absente à l'affichage (lot 245) : un tiret long, partout, rendu par les formateurs de ce fichier et
 * écrit par lui seul ailleurs (jamais « - » à la main, `units.test.ts` y veille). Affichage seulement :
 * aucun fichier, aucune fiche ni aucun nom de fichier ne l'écrit.
 */
export const MISSING = '—';

/** Une valeur mise en forme par `format`, ou `MISSING` quand elle manque (`null`). */
export const orDash = (value: number | null, format: (v: number) => string): string => (value === null ? MISSING : format(value));

/**
 * Nombre décimal à l'affichage : virgule française, `decimals` chiffres fixes
 * (« 12,40 »). Le seul formateur des décimales d'écran : les valeurs passées aux
 * bibliothèques, aux fichiers et aux fiches restent des nombres à point.
 */
export const formatDecimal = (value: number, decimals = 1): string => (isFinite(value) ? value.toFixed(decimals).replace('.', ',') : MISSING);

/**
 * Écart entre deux valeurs telles qu'elles s'affichent, à `decimals` décimales : à côté d'elles, il
 * tombe juste (17,77 et 18,43 s'écrivent 17,8 et 18,4 : l'écart est −0,6, pas −0,7).
 */
export const shownGap = (value: number, reference: number, decimals: number): number =>
  toFixedNumber(toFixedNumber(value, decimals) - toFixedNumber(reference, decimals), decimals);

/** Texte décimal déjà arrondi (« 12.4 ») mis à la virgule pour l'affichage ; tout autre texte est rendu tel quel. */
export const commaDecimal = (text: string | number): string => String(text).replace(/^(-?\d+)\.(\d+)$/, '$1,$2');

/** Nombre lu dans un texte d'affichage (virgule ou point) : l'inverse de `formatDecimal`. */
export const parseDecimal = (text: string): number => parseFloat(text.replace(',', '.'));

/** Entier sur deux chiffres, « 05 ». */
export const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Minutes décimales en `m:ss`, avec le report de 60 s (5,999 donne « 6:00 ») ; « — » si `NaN` ou infinie (un écart négatif s'écrit « -2:30 »). */
export const minutesSeconds = (totalMinutes: number): string => {
  if (!isFinite(totalMinutes)) return MISSING;
  const min = Math.floor(totalMinutes);
  const sec = Math.round((totalMinutes - min) * 60);
  return sec === 60 ? `${min + 1}:00` : `${min}:${pad2(sec)}`;
};

/**
 * Écart signé, en pourcentage, d'une fraction : « +1,2 % », « −3.0 % ». Un écart
 * nul s'écrit « 0 % » ; avec `zeroSign`, il garde son signe (« +0,0 % »).
 */
export const signedPercent = (fraction: number, { decimals = 1, zeroSign = false }: { decimals?: number; zeroSign?: boolean } = {}): string => {
  const value = formatDecimal(Math.abs(fraction * 100), decimals);
  if (!zeroSign && parseDecimal(value) === 0) return '0 %';
  return `${zeroSign ? (fraction >= 0 ? '+' : '−') : fraction < 0 ? '−' : '+'}${value} %`;
};

/** Sous cette vitesse (m/s), une allure tend vers l'infini : `msToPace` rend `null`. */
export const PACE_MIN_SPEED_MS = 0.1;
/** Graphes des analyses à pied et à vélo : sous cette vitesse en allure, un trou plutôt qu'une valeur absurde. */
export const CHART_PACE_MIN_SPEED_MS = 0.3;
/** Même seuil dans l'analyse des répétitions du fractionné. */
export const INTERVAL_PACE_MIN_SPEED_MS = 0.3;

/**
 * Allure en minutes par kilomètre, ou par mille nautique (1 852 m) si la
 * distance de l'activité est en `nm`. Grandeur inverse de la vitesse : elle
 * tend vers l'infini à l'arrêt, d'où le `null` en dessous d'un seuil de mouvement.
 */
export const msToPace = (ms: number, distanceUnit: DistanceUnit = 'km', minSpeedMs = PACE_MIN_SPEED_MS): number | null => {
  if (ms <= minSpeedMs) return null;
  return METERS_PER_DISTANCE_UNIT[distanceUnit] / ms / 60;
};

/** Formate une allure en `m:ss`, ou « — » si la vitesse est trop faible. */
export const formatPace = (ms: number, distanceUnit: DistanceUnit = 'km'): string => {
  const pace = msToPace(ms, distanceUnit);
  if (pace === null || !isFinite(pace)) return MISSING;
  return minutesSeconds(pace);
};

/** Convertit une vitesse en m/s vers une unité d'affichage. */
export function toDisplaySpeed(ms: number, unit: SpeedUnit, distanceUnit: DistanceUnit = 'km'): number {
  switch (unit) {
    case 'kn':
      return msToKnots(ms);
    case 'kmh':
      return msToKmh(ms);
    case 'ms':
      return ms;
    case 'minkm':
      return msToPace(ms, distanceUnit) ?? 0;
  }
}

/** Convertit une vitesse saisie dans une unité d'affichage vers des m/s. */
export const fromDisplaySpeed = (value: number, unit: SpeedUnit, distanceUnit: DistanceUnit = 'km'): number => {
  switch (unit) {
    case 'kn':
      return knotsToMs(value);
    case 'kmh':
      return kmhToMs(value);
    case 'ms':
      return value;
    case 'minkm':
      return value > 0 ? METERS_PER_DISTANCE_UNIT[distanceUnit] / (value * 60) : 0;
  }
};

/**
 * Vitesse saisie (`text`, dans l'unité d'affichage `unit`, virgule ou point)
 * rendue dans `thresholdUnit`, l'unité où elle est rangée ; `null` pour un
 * texte vide, illisible (« 12a »), nul ou négatif. Le texte entier doit être
 * un nombre : `parseFloat` lirait « 12 » dans « 12a ».
 */
export const speedFromText = (text: string, unit: SpeedUnit, thresholdUnit: SpeedUnit): number | null => {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed.replace(',', '.'));
  if (!isFinite(parsed) || parsed <= 0) return null;
  const next = toDisplaySpeed(fromDisplaySpeed(parsed, unit), thresholdUnit);
  return isFinite(next) && next > 0 ? next : null;
};

export const SPEED_UNIT_LABEL: Record<SpeedUnit, string> = {
  kn: 'nœuds',
  kmh: 'km/h',
  ms: 'm/s',
  minkm: 'min/km',
};

/**
 * Origine de la vitesse d'une trace, pour l'aide de l'onglet réglages : celle de
 * l'appareil (avec son unité si ce n'est pas le m/s, lue puis convertie) ou
 * dérivée des positions.
 */
export const speedSourceText = (hasDeviceSpeed: boolean, deviceSpeedUnit: SpeedUnit | null | undefined): string =>
  hasDeviceSpeed
    ? `fournie par l'appareil${deviceSpeedUnit && deviceSpeedUnit !== 'ms' ? `, lue en ${SPEED_UNIT_LABEL[deviceSpeedUnit]} et convertie` : ''}`
    : 'dérivée des positions, filtrée';

/** Libellé d'une unité de vitesse ; l'allure suit l'unité de distance (« min/km », « min/NM »). */
export const speedUnitLabel = (unit: SpeedUnit, distanceUnit: DistanceUnit = 'km'): string =>
  unit === 'minkm' ? `min/${DISTANCE_UNIT_SYMBOL[distanceUnit]}` : SPEED_UNIT_LABEL[unit];

/** Symbole court d'une unité de vitesse ; l'allure suit l'unité de distance (« /km », « /NM »). */
export const speedUnitSymbol = (unit: SpeedUnit, distanceUnit: DistanceUnit = 'km'): string =>
  unit === 'minkm' ? `/${DISTANCE_UNIT_SYMBOL[distanceUnit]}` : SPEED_UNIT_SYMBOL[unit];

/** Symbole court, accolé à une valeur (« 12,4 nds »). */
export const SPEED_UNIT_SYMBOL: Record<SpeedUnit, string> = {
  kn: 'nds',
  kmh: 'km/h',
  ms: 'm/s',
  minkm: '/km',
};

/** Vrai si, dans cette unité, une valeur plus grande signifie plus lent. */
export const isInverseUnit = (unit: SpeedUnit): boolean => unit === 'minkm';

/**
 * Unité de saisie d'une vitesse (bornes de couleur, seuils) : celle de
 * l'activité, sauf une allure, saisie en km/h (des minutes décimales se liraient
 * mal : « 5.30 » vaudrait 5 min 18 s).
 */
export const editSpeedUnit = (unit: SpeedUnit): SpeedUnit => (isInverseUnit(unit) ? 'kmh' : unit);

/** Formate une vitesse en m/s dans l'unité choisie, avec son symbole. */
export function formatSpeed(ms: number | null, unit: SpeedUnit, distanceUnit: DistanceUnit = 'km'): string {
  if (ms === null || !isFinite(ms)) return MISSING;
  switch (unit) {
    case 'kn':
      return `${formatDecimal(msToKnots(ms), 1)} ${SPEED_UNIT_SYMBOL.kn}`;
    case 'kmh':
      return `${formatDecimal(msToKmh(ms), 1)} ${SPEED_UNIT_SYMBOL.kmh}`;
    case 'ms':
      return `${formatDecimal(ms, 2)} ${SPEED_UNIT_SYMBOL.ms}`;
    case 'minkm':
      return `${formatPace(ms, distanceUnit)} ${speedUnitSymbol(unit, distanceUnit)}`;
  }
}

/**
 * Comme `formatSpeed`, pour les modules à pied et à vélo (et la bibliothèque,
 * Statistiques, intervalles) où l'unité peut être une allure : l'unité de
 * distance est obligatoire au type, faute de quoi l'allure serait fausse en
 * silence en milles. Voile et surf gardent `formatSpeed`.
 */
export const formatLandSpeed = (ms: number | null, unit: SpeedUnit, distanceUnit: DistanceUnit): string =>
  formatSpeed(ms, unit, distanceUnit);

/** Formate une valeur déjà exprimée dans l'unité, pour les axes de graphe. */
export const formatSpeedValue = (value: number, unit: SpeedUnit): string => {
  if (!isFinite(value)) return MISSING;
  if (unit === 'minkm') return minutesSeconds(value);
  return formatDecimal(value, unit === 'ms' ? 2 : 1);
};

/**
 * Vitesse en nœuds convertie dans une unité d'affichage. Le module voile
 * calcule en nœuds (règle 5) : il ne convertit qu'en sortie.
 */
export const knotsToDisplay = (kn: number, unit: SpeedUnit): number => toDisplaySpeed(knotsToMs(kn), unit);

/**
 * Valeur en nœuds, nombre ou texte déjà arrondi (tops, VMG), formatée dans
 * l'unité, sans symbole. Un texte qui n'est pas un nombre (`MISSING`) est rendu
 * tel quel. En nœuds, le texte reçu est rendu inchangé.
 */
export const formatKnots = (kn: number | string, unit: SpeedUnit): string => {
  const value = typeof kn === 'number' ? kn : parseFloat(kn);
  if (!isFinite(value)) return String(kn);
  if (unit === 'kn') return commaDecimal(typeof kn === 'string' ? kn : value.toFixed(1));
  return formatSpeedValue(knotsToDisplay(value, unit), unit);
};

/**
 * Vitesse en nœuds pour un graphe, dans l'unité : le nombre que rend la
 * lecture de `formatKnots`, au même arrondi que l'affichage, sans passer par
 * le texte. L'allure garde la lecture du texte « m:ss », telle quelle.
 */
export const knotsToChartValue = (kn: number, unit: SpeedUnit): number => {
  if (!isFinite(kn)) return kn;
  if (unit === 'kn') return toFixedNumber(kn, 1);
  const value = knotsToDisplay(kn, unit);
  if (unit === 'minkm' || !isFinite(value)) return parseDecimal(formatSpeedValue(value, unit));
  return toFixedNumber(value, unit === 'ms' ? 2 : 1);
};

/** Unité dans laquelle une distance est présentée : kilomètres ou milles nautiques. */
export type DistanceUnit = 'km' | 'nm';

export const DISTANCE_UNIT_LABEL: Record<DistanceUnit, string> = {
  km: 'kilomètres',
  nm: 'milles nautiques',
};

export const DISTANCE_UNIT_SYMBOL: Record<DistanceUnit, string> = {
  km: 'km',
  nm: 'NM',
};

/** Longueur d'une unité de distance, en mètres. */
export const METERS_PER_DISTANCE_UNIT: Record<DistanceUnit, number> = {
  km: 1000,
  nm: 1852,
};

/** Convertit une distance en mètres vers une unité d'affichage. */
export const toDisplayDistance = (m: number, unit: DistanceUnit): number => m / METERS_PER_DISTANCE_UNIT[unit];

/** Formate une distance en mètres dans l'unité choisie, avec son symbole. */
export const formatDistance = (m: number, unit: DistanceUnit, decimals = 2): string =>
  isFinite(m) ? `${formatDecimal(toDisplayDistance(m, unit), decimals)} ${DISTANCE_UNIT_SYMBOL[unit]}` : MISSING;

/** Distance dans l'unité, deux décimales sous 10 unités et une au-delà (bibliothèque, statistiques). */
export const formatDistanceAuto = (m: number, unit: DistanceUnit): string => formatDistance(m, unit, toDisplayDistance(m, unit) < 10 ? 2 : 1);

/** Mètres entiers, « 120 m » ; « — » sans valeur ou sans valeur finie. */
export const formatMeters = (m: number | null): string => (m === null || !isFinite(m) ? MISSING : `${Math.round(m)} m`);

/** Distance d'approche (une balise) : en mètres sous 1 000 m, quelle que soit l'unité ; au-delà, dans l'unité. */
export const formatShortDistance = (m: number, unit: DistanceUnit): string =>
  isFinite(m) && m < 1000 ? `${Math.round(m)} m` : formatDistance(m, unit);

/**
 * Formate une durée en millisecondes, par exemple `1 h 24` ou `37 min` : la
 * seule écriture des durées. « — » pour une durée négative, `NaN` ou infinie
 * (C2-6) : aucune durée de l'application n'est négative, et une telle valeur
 * ne s'écrit pas comme un chiffre.
 */
export const formatDuration = (ms: number): string => {
  if (!isFinite(ms) || ms < 0) return MISSING;
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h.toLocaleString('fr-FR')} h ${pad2(m)}` : `${m} min`;
};

/**
 * Durée courte, en secondes : « 45 s », « 1 min 05 », puis comme `formatDuration`
 * au-delà d'une heure ; « — » si `NaN` ou infinie. Une durée négative garde son
 * plancher à 0 : un reste de soustraction (temps pompé) s'écrit « 0 s ».
 */
export const formatShortDuration = (s: number): string => {
  if (!isFinite(s)) return MISSING;
  const total = Math.max(0, Math.round(s));
  if (total < 60) return `${total} s`;
  if (total >= 3600) return formatDuration(total * 1000);
  return `${Math.floor(total / 60)} min ${pad2(total % 60)}`;
};

/**
 * Durée en `h:mm:ss`, pour un chronomètre ; « — » si `NaN` ou infinie. Une
 * durée négative garde son plancher à 0 : le chrono du direct ne doit jamais
 * montrer un signe moins sur un reste de soustraction (pause, reprise).
 */
export const formatClock = (ms: number): string => {
  if (!isFinite(ms)) return MISSING;
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 3600)}:${pad2(Math.floor((total % 3600) / 60))}:${pad2(total % 60)}`;
};

/** Axe de temps d'un graphe, donné en minutes : `h:mm`, ou `h:mm:ss` hors de la minute ronde (graphe zoomé). */
export const formatClockMinutes = (minutes: number): string => formatClock(minutes * 60_000).replace(/:00$/, '');

/**
 * Secondes entières en `m:ss`, `h:mm:ss` à partir d'une heure ; `secondSuffix`
 * s'accroche aux secondes (les dixièmes d'un chronomètre).
 */
export const formatMinSecHours = (totalSeconds: number, secondSuffix = ''): string => {
  if (!isFinite(totalSeconds) || totalSeconds < 0) return MISSING;
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor(totalSeconds / 60) % 60;
  const s = `${pad2(totalSeconds % 60)}${secondSuffix}`;
  return h > 0 ? `${h}:${pad2(m)}:${s}` : `${m}:${s}`;
};

/** Joules par kilocalorie. */
export const J_PER_KCAL = 4184;

/** Durée en secondes au format `m:ss` (de 0 à 59 min), pour un décompte ; « — » si `NaN` ou infinie, plancher à 0 pour un reste négatif. */
export const formatMinSec = (s: number): string => {
  if (!isFinite(s)) return MISSING;
  const total = Math.max(0, Math.round(s));
  return `${Math.floor(total / 60)}:${pad2(total % 60)}`;
};

/** Heure locale `hh:mm:ss` d'un instant, pour désigner un moment de la session. */
export const formatTimeOfDay = (ms: number): string => {
  const date = new Date(ms);
  if (isNaN(date.getTime())) return MISSING;
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
};

const WEEKDAYS_FR = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

/** Date et heure de départ d'une session, en heure locale : « mer. 14/10/2026 · 10:02 ». */
export const formatSessionDate = (ms: number): string => {
  const date = new Date(ms);
  if (isNaN(date.getTime())) return MISSING;
  return `${WEEKDAYS_FR[date.getDay()]} ${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()} · ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};
