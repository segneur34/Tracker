import { dayMonthYearTime } from '../core/calendar';
import type { ComputerLinkError, ComputerLinkRefusal, ComputerLinkStatus } from '../platform/computerLink';

/**
 * La liaison sans fil vue du téléphone, partie pure : les phrases de l'état (en français courant, sans le vocabulaire
 * du protocole), le temps écoulé depuis la dernière synchronisation, la saisie du code et de l'adresse, la règle qui
 * dit quand la liaison se tente toute seule, et le temps pendant lequel un échange garde l'écran allumé.
 */

/** Longueur du code que l'ordinateur affiche. */
export const CODE_LENGTH = 6;

/** Le code tapé réduit à ses chiffres, au plus `CODE_LENGTH`. */
export const cleanCode = (raw: string): string => raw.replace(/\D/g, '').slice(0, CODE_LENGTH);

export const codeComplete = (code: string): boolean => code.length === CODE_LENGTH;

/**
 * Adresse que l'ordinateur affiche, « 192.168.1.20:48247 » : quatre nombres de 0 à 255, et le numéro de porte
 * (1 à 65535) sans lequel le greffon prend celui par défaut. Le greffon refuse en plus toute adresse hors du réseau
 * local ; ici, seule la forme est vérifiée.
 */
export const addressWellFormed = (address: string): boolean => {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?$/.exec(address.trim());
  if (match === null) return false;
  if (match.slice(1, 5).some((part) => Number(part) > 255)) return false;
  return match[5] === undefined || (Number(match[5]) >= 1 && Number(match[5]) <= 65535);
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** « à l'instant », « il y a 2 min », « il y a 3 h », puis la date au-delà d'un jour. */
export const elapsedText = (thenMs: number, nowMs: number): string => {
  const ago = nowMs - thenMs;
  if (ago < MINUTE_MS) return "à l'instant";
  if (ago < HOUR_MS) return `il y a ${Math.floor(ago / MINUTE_MS)} min`;
  if (ago < DAY_MS) return `il y a ${Math.floor(ago / HOUR_MS)} h`;
  return `le ${dayMonthYearTime(thenMs)}`;
};

/** Chaque raison d'échec du greffon, en phrase : ce qui s'est passé, puis quoi faire. */
export const linkErrorText = (error: ComputerLinkError): string => {
  switch (error) {
    case 'code':
      return "Le code est faux. Vérifiez les 6 chiffres affichés sur l'ordinateur.";
    case 'window':
      return "Le code a expiré. Sur l'ordinateur, touchez de nouveau « Relier un téléphone » pour en avoir un nouveau.";
    case 'nonce':
      return "L'ordinateur a refusé cette tentative. Touchez de nouveau « Relier un téléphone » sur l'ordinateur, puis tapez le nouveau code.";
    case 'proof':
      return "Cet appareil ne connaît pas le code : ce n'est peut-être pas votre ordinateur. Rien n'a été gardé. Vérifiez le code et réessayez.";
    case 'token':
      return "L'ordinateur ne reconnaît plus ce téléphone. Reliez-le de nouveau : sur l'ordinateur, Réglages, Connexion, « Relier un téléphone », puis tapez ici le code affiché.";
    case 'certificate':
      return "L'ordinateur qui répond n'est plus celui que ce téléphone connaît : il a peut-être été réinstallé. Oubliez-le, puis reliez-le de nouveau.";
    case 'version':
      return "Tracker n'est pas à la même version sur le téléphone et sur l'ordinateur : mettez à jour celui des deux qui est le plus ancien.";
    case 'noLocalNetwork':
      return "Le téléphone n'est pas sur un réseau local. Mettez-le sur la même box Wi-Fi que l'ordinateur, ou sur un partage de connexion avec lui.";
    case 'localNetwork':
      return "Tracker n'a pas l'autorisation d'accéder au réseau local. Accordez-la dans les réglages du téléphone, à la page de Tracker, puis réessayez.";
    case 'protocol':
      return "L'ordinateur a répondu de façon incompréhensible : vérifiez que Tracker est à jour sur le téléphone et sur l'ordinateur.";
    default:
      return "La liaison avec l'ordinateur s'est coupée. Tracker la reprend tout seul tant qu'il est affiché.";
  }
};

/** Phrase d'un appel refusé avant toute tentative : code ou adresse mal formés. */
export const refusalText = (refusal: ComputerLinkRefusal): string =>
  refusal === 'code'
    ? 'Le code se compose de 6 chiffres, affichés sur l\'ordinateur.'
    : "L'adresse n'est pas valable : tapez celle que l'ordinateur affiche, par exemple 192.168.1.20:48247.";

/** Ce que le bloc dit de l'état : une phrase d'état, ce qui ne va pas, et la dernière synchronisation. */
export interface LinkLine {
  /** La phrase d'état, `null` quand rien n'est relié ni connu. */
  headline: string | null;
  /** Ce qui ne va pas et quoi faire, `null` sinon. */
  problem: string | null;
  /** Dernière synchronisation avec l'ordinateur, `null` si aucun ordinateur n'est connu. */
  sent: string | null;
}

/** Ordinateur connu mais introuvable : ce qu'il faut vérifier, puis où l'ordinateur dira si Windows le bloque. */
const notFoundText = (computerName: string | null): string =>
  (computerName === null
    ? "L'ordinateur est introuvable. Vérifiez qu'il est allumé, Tracker ouvert, sur le même réseau ; cliquez-y sur « Synchroniser » : il dira si Windows bloque."
    : `« ${computerName} » est introuvable. Vérifiez qu'il est allumé, Tracker ouvert, sur le même réseau ; cliquez-y sur « Synchroniser » : il dira si Windows bloque.`);

/**
 * L'état du greffon en phrases. Sans réseau local (et sans liaison en cours), la phrase du réseau passe avant toute
 * autre raison : rien d'autre ne peut aboutir.
 */
export const describeLink = (status: ComputerLinkStatus, nowMs: number): LinkLine => {
  const name = status.computerName ?? "l'ordinateur";
  const busy = status.state === 'searching' || status.state === 'pairing' || status.state === 'linked';
  let problem: string | null = status.error === null ? null : linkErrorText(status.error);
  if (!busy && !status.onLocalNetwork) problem = linkErrorText('noLocalNetwork');

  let headline: string | null = null;
  switch (status.state) {
    case 'searching':
      headline = status.paired ? `Recherche de ${name} sur le réseau…` : "Recherche de l'ordinateur sur le réseau…";
      break;
    case 'pairing':
      headline = "Liaison à l'ordinateur en cours…";
      break;
    case 'linked':
      headline = `Relié à ${name} en ce moment.`;
      break;
    case 'notFound':
      headline = status.paired ? notFoundText(status.computerName) : "Tracker n'a pas trouvé l'ordinateur sur le réseau.";
      break;
    case 'idle':
      headline = `${name} : pas relié pour l'instant.`;
      break;
    default:
      break;
  }

  let sent: string | null = null;
  if (status.paired) {
    sent = status.lastSentMs === null
      ? 'Pas encore synchronisé.'
      : `Dernière synchronisation : ${elapsedText(status.lastSentMs, nowMs)}.`;
  }
  return { headline, problem, sent };
};

/**
 * Durée pendant laquelle l'écran reste allumé après la dernière demande de l'ordinateur. Une synchronisation en
 * envoie sans cesse ; entre deux, l'ordinateur peut se taire le temps d'enregistrer ou de calculer (quelques
 * secondes). Au-delà, l'échange est fini et la mise en veille reprend.
 */
export const EXCHANGE_SCREEN_ON_MS = 30_000;

/**
 * Heure jusqu'à laquelle l'écran reste allumé pour un échange avec l'ordinateur : liaison ouverte et dernière
 * demande reçue, plus `EXCHANGE_SCREEN_ON_MS` ; `null` sans liaison ou sans demande connue (greffon plus ancien).
 */
export const exchangeScreenOnUntil = (status: ComputerLinkStatus): number | null =>
  (status.state === 'linked' && status.lastExchangeMs !== null ? status.lastExchangeMs + EXCHANGE_SCREEN_ON_MS : null);

/**
 * Durée pendant laquelle l'écran reste allumé après un signe de vie où l'ordinateur disait une synchronisation en cours
 * (lot 369) : il en envoie un toutes les 15 s, même quand il ne demande rien (question posée, calcul, copie). Elle vaut
 * aussi liaison tombée, le temps de se relier (une tentative toutes les 20 s).
 */
export const SYNC_SCREEN_ON_MS = 60_000;

/**
 * Silence au plus d'une synchronisation annoncée, sans aucune vraie demande : au-delà, l'écran se rend même si
 * l'ordinateur la dit toujours en cours (question laissée sans réponse, programme bloqué).
 */
export const SYNC_SILENCE_MAX_MS = 600_000;

/** Une synchronisation que l'ordinateur annonce : depuis quand, et son dernier signe de vie. */
export interface SyncHold {
  sinceMs: number;
  seenMs: number;
}

/**
 * La synchronisation annoncée, d'après l'état du moment : `null` si l'ordinateur la dit finie ou ne dit rien. Un signe
 * de vie qui suit le précédent de plus de `SYNC_SCREEN_ON_MS`, ou qui le précède (horloge reculée), en commence une autre.
 */
export const nextSyncHold = (hold: SyncHold | null, status: ComputerLinkStatus): SyncHold | null => {
  const seenMs = status.syncSeenMs;
  if (seenMs === null) return null;
  if (hold === null || seenMs < hold.seenMs || seenMs - hold.seenMs > SYNC_SCREEN_ON_MS) return { sinceMs: seenMs, seenMs };
  return { sinceMs: hold.sinceMs, seenMs };
};

/**
 * Heure jusqu'à laquelle une synchronisation annoncée vaut encore : `SYNC_SCREEN_ON_MS` après son dernier signe de vie,
 * jamais plus de `SYNC_SILENCE_MAX_MS` après la dernière vraie demande (ou son début) ; `null` sans annonce. Une demande
 * datée d'après `nowMs` (horloge du téléphone reculée depuis) ne compte pas.
 */
export const syncHeldUntil = (status: ComputerLinkStatus, hold: SyncHold | null, nowMs: number): number | null => {
  if (hold === null) return null;
  const asked = status.lastExchangeMs !== null && status.lastExchangeMs <= nowMs ? status.lastExchangeMs : 0;
  return Math.min(hold.seenMs + SYNC_SCREEN_ON_MS, Math.max(asked, hold.sinceMs) + SYNC_SILENCE_MAX_MS);
};

/**
 * Heure jusqu'à laquelle l'écran reste allumé pour l'ordinateur : la plus tardive entre la fin d'un échange
 * (`exchangeScreenOnUntil`, seule règle avec un ordinateur plus ancien) et celle d'une synchronisation annoncée.
 */
export const screenOnUntil = (status: ComputerLinkStatus, hold: SyncHold | null, nowMs: number): number | null => {
  const ends = [exchangeScreenOnUntil(status), syncHeldUntil(status, hold, nowMs)].filter((end) => end !== null);
  return ends.length === 0 ? null : Math.max(...ends);
};

/** Ce que le téléphone dit d'une synchronisation annoncée : elle tourne, ou sa liaison est tombée et se refait. */
export type ComputerSyncNow = 'running' | 'cut';

/** Phrase du bandeau pendant une synchronisation annoncée par l'ordinateur. */
export const computerSyncText = (now: ComputerSyncNow): string =>
  (now === 'running'
    ? "Synchronisation avec l'ordinateur en cours. Laissez Tracker à l'écran."
    : "Liaison avec l'ordinateur coupée. Elle reprend toute seule.");

/** Un état qui n'est pas une tentative en cours : celui que le bloc garde pendant une tentative automatique. */
export const linkSettled = (status: ComputerLinkStatus): boolean => status.state !== 'searching' && status.state !== 'pairing';

/**
 * L'état que le bloc montre. Une recherche lancée par la relance automatique (ordinateur connu, aucun geste du bloc
 * en cours) ne se voit pas : le bloc reste sur le dernier état posé (`settled`), phrase, champ « Adresse » et boutons
 * compris, pour ne pas fermer le clavier de qui tape une adresse. Seuls les gestes du bloc (`ownGesture`) montrent
 * « Recherche… » ; sans état posé (ouverture de Tracker), la recherche se montre aussi.
 */
export const shownLinkStatus = (
  status: ComputerLinkStatus, settled: ComputerLinkStatus | null, ownGesture: boolean,
): ComputerLinkStatus =>
  (!ownGesture && status.paired && status.state === 'searching' && settled !== null && settled.paired ? settled : status);

/** Le champ « Adresse » se montre quand l'ordinateur n'a pas été trouvé tout seul : l'adresse affichée par l'ordinateur le remplace. */
export const addressFieldShown = (status: ComputerLinkStatus): boolean =>
  status.state === 'notFound' && status.error !== 'noLocalNetwork' && status.onLocalNetwork;

/**
 * Faut-il tenter la liaison toute seule (à l'ouverture, au retour au premier plan, quand le dossier mémoire change, et
 * à intervalle régulier tant que Tracker est affiché) ?
 * Oui quand un ordinateur est connu, qu'un réseau local est là (partage de connexion compris : jamais « Wi-Fi
 * seulement »), qu'un dossier mémoire est désigné, et qu'aucune tentative n'est en cours. Jamais pendant un
 * enregistrement ni un test de FC repos (`recording`) : rien ne doit gêner le GPS ni la ceinture. Déjà relié, l'appel
 * ne fait que donner le dossier à la liaison.
 */
export const shouldAutoConnect = (input: { status: ComputerLinkStatus; hasFolder: boolean; recording: boolean }): boolean => {
  const { status } = input;
  if (input.recording || !input.hasFolder || !status.paired || !status.onLocalNetwork) return false;
  return status.state === 'idle' || status.state === 'notFound' || status.state === 'linked';
};
