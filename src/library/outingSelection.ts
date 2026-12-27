import { FAMILY_LABEL } from '../core/activities';
import { weekdayDayMonthYear } from '../core/calendar';
import { SPORT_FAMILIES } from '../core/sportProfiles';
import { windowOf, windowParam, windowText } from './outingWindow';
import type { Zone, ZoneKind } from './outingZone';
import { outingName, type OutingFilters, type TracedOuting } from './outingsView';
import type { LibrarySession } from './record';

/**
 * Sélection de la carte des sorties (lot 378) : les sorties d'une zone, ou celles semblables à une autre. L'adresse la
 * porte en entier, celle de la page qui les liste comme celle de la carte qui les montre seules : elle survit à un
 * rechargement et au retour. Pur. `core/parentPage.ts` recopie ces paramètres sans les lire.
 */
export type OutingSelection =
  /** `filters` : ceux de la carte, qui valent pour la zone. */
  | { kind: 'zone'; zone: Zone; filters: OutingFilters }
  /** `file` : la sortie de départ. */
  | { kind: 'similar'; file: string };

/** Paramètres d'adresse d'une sélection. */
export const selectionParams = (selection: OutingSelection): URLSearchParams => {
  if (selection.kind === 'similar') return new URLSearchParams({ semblables: selection.file });
  const { zone: { kind, x0, y0, x1, y1 }, filters: { off, period } } = selection;
  // `String` d'un nombre se relit au même nombre : la zone, donc ses sorties, sont celles de la carte.
  const params = new URLSearchParams({ zone: [kind, x0, y0, x1, y1].join(',') });
  if (off.length > 0) params.set('sans', off.join(','));
  const days = windowParam(period);
  if (days !== null) params.set('periode', days);
  return params;
};

const isZoneKind = (kind: string): kind is ZoneKind => kind === 'rect' || kind === 'circle';

const zoneOf = (text: string): Zone | null => {
  const [kind, ...values] = text.split(',');
  const numbers = values.map((value) => (value.trim() === '' ? NaN : Number(value)));
  if (!isZoneKind(kind) || numbers.length !== 4 || !numbers.every(Number.isFinite)) return null;
  const [x0, y0, x1, y1] = numbers;
  return { kind, x0, y0, x1, y1 };
};

/** Sélection d'une adresse ; `null` si elle n'en a pas ou si sa zone est abîmée. Un filtre inconnu est ignoré. */
export const selectionOf = (search: string): OutingSelection | null => {
  const params = new URLSearchParams(search);
  const file = params.get('semblables');
  if (file) return { kind: 'similar', file };
  const zone = zoneOf(params.get('zone') ?? '');
  if (!zone) return null;
  const off = (params.get('sans') ?? '').split(',');
  return {
    kind: 'zone', zone,
    filters: { off: SPORT_FAMILIES.filter((family) => off.includes(family)), period: windowOf(params.get('periode')) },
  };
};

/** Nom de la page d'une sélection, et du retour d'une analyse ouverte de là. */
export const selectionTitle = (kind: OutingSelection['kind'] | undefined): string => (kind === 'similar' ? 'Sorties semblables' : 'Sorties de la zone');

/** « Filtres de la carte : d'aujourd'hui au 3 mars 2026, sans Vélo » ; `null` sans filtre. */
export const mapFiltersText = ({ off, period }: OutingFilters): string | null => {
  const parts = [windowParam(period) === null ? null : windowText(period).toLowerCase(), off.length > 0 ? `sans ${off.map((family) => FAMILY_LABEL[family]).join(' ni ')}` : null].filter(Boolean);
  return parts.length > 0 ? `Filtres de la carte : ${parts.join(', ')}` : null;
};

/** Ce que les sorties semblables ont en commun avec celle de départ. */
export const sameRouteText = (source: TracedOuting<LibrarySession>): string =>
  `Même trajet que ${outingName(source)}, ${weekdayDayMonthYear(source.startMs)}, dans un sens ou dans l'autre`;

/** Liste réduite à la sortie de départ. */
export const NO_SIMILAR_TEXT = 'Aucune autre sortie sur ce trajet.';
