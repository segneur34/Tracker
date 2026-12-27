import { bridgePart } from './bridgePart';
import type {
  DesktopAuthorizationOutcome,
  DesktopDepartureReason,
  DesktopWirelessAuthorization,
  DesktopWirelessPairing,
  DesktopWirelessPhone,
  DesktopWirelessState,
} from './desktopBridge';
import { bridgeValue } from './diskMemory';

/**
 * Le sans-fil du programme Windows (lot 250-6, porté de Gtracker f72f238) : le PC attend le téléphone sur le Wi-Fi de
 * la maison, relié une fois par un code, et range ensuite les sessions qu'il n'a pas (`phoneCable.ts` lit le téléphone
 * par l'un ou l'autre canal). Ici : allumer ou éteindre, ouvrir la fenêtre de liaison, lister et retirer les
 * téléphones reliés, savoir quand l'un d'eux se présente ou s'en va (et depuis quand, pourquoi), et demander à Windows
 * d'autoriser Tracker sur le réseau. Rien n'existe ailleurs (navigateur, téléphone) :
 * `wirelessAvailable()` est faux et aucune des autres fonctions ne s'exécute. Les phrases de la coquille (`erreur`,
 * `detail`) sont déjà en français.
 */

export type WirelessState = DesktopWirelessState;
export type WirelessPairing = DesktopWirelessPairing;
export type WirelessPhone = DesktopWirelessPhone;
export type WirelessAuthorization = DesktopWirelessAuthorization;
export type AuthorizationOutcome = DesktopAuthorizationOutcome;

/** Un téléphone qui se présente au PC ; `isNew` : il vient d'être relié par le code. */
export interface WirelessArrival {
  id: string;
  name: string;
  isNew: boolean;
}

/**
 * Pourquoi un téléphone relié est parti : il a fermé la liaison lui-même (`closedByPhone` : Tracker a quitté l'écran du
 * téléphone), il ne répondait plus (`noAnswer` : écran éteint, Wi-Fi perdu), il a été retiré de ce PC (`removed`), le
 * sans-fil du PC a été éteint (`wirelessOff`), ou la liaison a cassé autrement (`broken`, aussi pour une raison qu'une
 * coquille plus récente ajouterait).
 */
export type WirelessDepartureReason = 'closedByPhone' | 'noAnswer' | 'removed' | 'wirelessOff' | 'broken';

/** Un téléphone relié qui s'en va ; `atMs` : heure du départ, en millisecondes depuis 1970 (horloge du PC). */
export interface WirelessDeparture {
  id: string;
  name: string;
  reason: WirelessDepartureReason;
  atMs: number;
}

const DEPARTURE_REASONS: Record<DesktopDepartureReason, WirelessDepartureReason> = {
  ferme: 'closedByPhone',
  silence: 'noAnswer',
  retire: 'removed',
  eteint: 'wirelessOff',
  coupure: 'broken',
};

const departureReasonOf = (raison: unknown): WirelessDepartureReason =>
  typeof raison === 'string' && Object.hasOwn(DEPARTURE_REASONS, raison) ? DEPARTURE_REASONS[raison as DesktopDepartureReason] : 'broken';

const wireless = bridgePart('sansFil', 'Ce programme ne sait pas recevoir un téléphone par le Wi-Fi.');
const wirelessBridge = wireless.part;
const requireWireless = wireless.require;

/** Vrai dans le programme Windows, qui sait recevoir un téléphone par le Wi-Fi. */
export const wirelessAvailable = wireless.available;

/** État du sans-fil ; lève sur une panne imprévue, avec la phrase à montrer. */
export const wirelessState = (): Promise<WirelessState> => bridgeValue(requireWireless().etat());

/** Allume ou éteint le sans-fil (le choix est retenu) ; rend l'état qui suit. */
export const setWirelessActive = (active: boolean): Promise<WirelessState> => bridgeValue(requireWireless().activer({ actif: active }));

/** Ouvre la fenêtre de liaison d'un téléphone ; lève si le sans-fil est éteint ou sans réseau. */
export const openWirelessPairing = (): Promise<WirelessPairing> => bridgeValue(requireWireless().ouvrirAppairage());

/** Téléphones reliés au PC, et lesquels le sont en ce moment. */
export const wirelessPhones = (): Promise<WirelessPhone[]> => bridgeValue(requireWireless().telephones());

/**
 * Dernier départ d'un téléphone de la liste, pendant ce lancement du programme : heure et raison ; `null` s'il est relié
 * en ce moment, s'il n'est pas parti depuis le lancement, ou si le PC ne l'a pas noté.
 */
export const phoneDeparture = (phone: WirelessPhone): { atMs: number; reason: WirelessDepartureReason } | null =>
  !phone.relie && typeof phone.partiLe === 'number' ? { atMs: phone.partiLe, reason: departureReasonOf(phone.raisonDepart) } : null;

/** Retire un téléphone : il ne pourra plus se présenter sans être relié de nouveau par un code. Vrai s'il était relié. */
export const removeWirelessPhone = (id: string): Promise<boolean> => bridgeValue(requireWireless().retirer({ id }));

/**
 * Demande à Windows d'autoriser Tracker sur le réseau (Windows demande de confirmer) ; rend l'issue et l'état relu
 * aussitôt. Lève si le sans-fil est éteint.
 */
export const authorizeWireless = (): Promise<WirelessAuthorization> => bridgeValue(requireWireless().autoriser());

/**
 * Dit aux téléphones reliés par le Wi-Fi qu'une synchronisation commence ou finit, pour que leur écran reste allumé
 * pendant les silences de l'ordinateur (lot 369). Sans effet hors du programme Windows ; un échec est tu, comme une
 * coquille plus ancienne qui ne sait pas le dire : le téléphone garde alors l'écran selon les seules demandes qu'il reçoit.
 */
export const announceSync = (active: boolean): void => {
  const bridge = wirelessBridge();
  if (bridge && typeof bridge.synchro === 'function') void bridgeValue(bridge.synchro({ actif: active })).catch(() => undefined);
};

/** Avis lu avec méfiance : ce qui n'a pas la forme attendue est ignoré. */
const arrivalOf = (notice: unknown): WirelessArrival | null => {
  if (typeof notice !== 'object' || notice === null) return null;
  const { id, nom, nouveau } = notice as Record<string, unknown>;
  return typeof id === 'string' && typeof nom === 'string' && typeof nouveau === 'boolean' ? { id, name: nom, isNew: nouveau } : null;
};

/**
 * Appelle `listener` chaque fois qu'un téléphone se présente au PC ; rend la fonction qui se désabonne. Sans effet (et
 * sans rien à désabonner) hors du programme Windows.
 */
export const onWirelessArrival = (listener: (arrival: WirelessArrival) => void): (() => void) => {
  const bridge = wirelessBridge();
  if (!bridge) return () => undefined;
  return bridge.surArrivee((notice) => {
    const arrival = arrivalOf(notice);
    if (arrival) listener(arrival);
  });
};

/** Avis de départ lu avec méfiance : ce qui n'a pas la forme attendue est ignoré ; une raison inconnue devient `broken`. */
const departureOf = (notice: unknown): WirelessDeparture | null => {
  if (typeof notice !== 'object' || notice === null) return null;
  const { id, nom, raison, heure } = notice as Record<string, unknown>;
  return typeof id === 'string' && typeof nom === 'string' && typeof heure === 'number' && Number.isFinite(heure)
    ? { id, name: nom, reason: departureReasonOf(raison), atMs: heure }
    : null;
};

/**
 * Appelle `listener` chaque fois qu'un téléphone relié s'en va (pas quand il revient aussitôt par une liaison plus
 * récente) ; rend la fonction qui se désabonne. Sans effet hors du programme Windows.
 */
export const onWirelessDeparture = (listener: (departure: WirelessDeparture) => void): (() => void) => {
  const bridge = wirelessBridge();
  if (!bridge) return () => undefined;
  return bridge.surDepart((notice) => {
    const departure = departureOf(notice);
    if (departure) listener(departure);
  });
};
