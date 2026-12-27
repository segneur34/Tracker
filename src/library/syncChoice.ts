import { isSyncId } from './syncBase';

/**
 * « Synchroniser », dans la barre du haut du programme Windows, en bouton à flèche (lot 304, demande du 09/12) : ce que
 * fait chaque choix selon ce qui est relié. Pur : la lecture de la montre, le téléphone relié et la synchronisation en
 * cours sont lus par l'appelant (`hooks/sessionLibrary/syncConnected.ts`). Aussi la synchronisation lancée seule après
 * l'import d'une montre branchée (lot 297, `watchPlugNeedsProbe`, `watchPlugSyncPlan`).
 *
 * - Le bouton (`all`) traite tout ce qui est relié : la montre branchée est relue (question « Tout importer / Pas
 *   maintenant / Ignorer celles-ci » comprise, comme à son branchement), puis le téléphone se synchronise comme avant.
 *   Montre seule, sans téléphone relié (ni câble ni Wi-Fi) : la montre seule, sans la fenêtre du téléphone. Sans montre
 *   branchée : le téléphone, comme avant (fenêtre « Aucun téléphone relié » comprise quand rien n'est relié).
 * - « Téléphone seulement » (`phone`) : la synchronisation d'avant, rien de la montre.
 * - « Montre seulement » (`watch`) : la montre relue ; sans montre, une phrase le dit, sans fenêtre du téléphone.
 * - Une synchronisation déjà en route (ou sa question, son écran de départ) : le bouton rouvre sa fenêtre, sans relire
 *   la montre ni rien doubler.
 */

/** Ce que l'utilisateur demande : tout ce qui est relié (le bouton), ou une seule chose (le menu de la flèche). */
export type SyncChoice = 'all' | 'phone' | 'watch';

/**
 * Ce qu'a donné la lecture de la montre : `absent` (aucune montre branchée), `unknown` (Windows n'a pas pu le dire),
 * `read` (`fresh` : quelque chose de nouveau, traité), `busy` (un branchement était déjà en cours de traitement, mené
 * à son terme) ; `null` : pas lue.
 */
export type SyncWatchReading =
  | { kind: 'absent' }
  | { kind: 'unknown' }
  | { kind: 'read'; fresh: boolean }
  | { kind: 'busy' }
  | null;

/** Phrase à dire dans un bandeau après la lecture de la montre. */
export type SyncWatchNotice = 'noWatch' | 'unreadable' | 'nothingNew';

export interface SyncClickPlan {
  /** Ouvrir la fenêtre du téléphone (elle lance la synchronisation, ou rouvre celle en route). */
  phone: boolean;
  notice: SyncWatchNotice | null;
}

/**
 * Faut-il lire la montre ? Jamais pour « Téléphone seulement », ni là où la montre ne se lit pas (`watchAvailable`
 * faux) ; pour le bouton, pas pendant une synchronisation en route (`phoneBusy`), dont il rouvre seulement la fenêtre.
 */
export const syncReadsWatch = (choice: SyncChoice, watchAvailable: boolean, phoneBusy: boolean): boolean =>
  watchAvailable && (choice === 'watch' || (choice === 'all' && !phoneBusy));

/** Vrai si la montre a été vue branchée : le bouton doit alors savoir si un téléphone est relié. */
export const syncWatchSeen = (reading: SyncWatchReading): boolean => reading?.kind === 'read' || reading?.kind === 'busy';

/** Faut-il demander si un téléphone est relié ? Seulement pour le bouton, montre vue. */
export const syncNeedsPhoneProbe = (choice: SyncChoice, reading: SyncWatchReading): boolean => choice === 'all' && syncWatchSeen(reading);

/**
 * Ce que fait un choix, la montre lue (ou non). `phoneLinked` : un téléphone relié en ce moment, `null` quand il n'a pas
 * été demandé (`syncNeedsPhoneProbe` faux).
 */
export const syncClickPlan = (choice: SyncChoice, reading: SyncWatchReading, phoneLinked: boolean | null): SyncClickPlan => {
  const nothingNew = reading?.kind === 'read' && !reading.fresh;
  if (choice === 'phone') return { phone: true, notice: null };
  if (choice === 'watch') {
    const notice = reading === null || reading.kind === 'absent' ? 'noWatch' : reading.kind === 'unknown' ? 'unreadable' : nothingNew ? 'nothingNew' : null;
    return { phone: false, notice };
  }
  // Le bouton : sans montre vue (ou illisible), le téléphone comme avant ; montre vue, le téléphone s'il est relié.
  if (!syncWatchSeen(reading)) return { phone: true, notice: null };
  return { phone: phoneLinked !== false, notice: nothingNew ? 'nothingNew' : null };
};

/** Mode USB de la montre, à dire quand Windows ne la voit pas. */
export const WATCH_USB_MODE_HINT = 'Si elle est branchée, mettez-la en mode USB « MTP » : dans les réglages de la montre, souvent sous Système, puis Mode USB.';

/** La phrase du bandeau. */
export const syncWatchNoticeText = (notice: SyncWatchNotice): string => {
  switch (notice) {
    case 'noWatch':
      return `Aucune montre branchée. ${WATCH_USB_MODE_HINT}`;
    case 'unreadable':
      return "La montre n'a pas pu être lue. Réessayez dans un instant.";
    default:
      return 'Rien de nouveau sur la montre.';
  }
};

/** Le bandeau dit-il un ennui (rien n'a été fait) ? */
export const syncWatchNoticeTrouble = (notice: SyncWatchNotice): boolean => notice !== 'nothingNew';

/**
 * Montre branchée au programme Windows, sans clic (lot 297, demande du 07/12) : quand l'import de son branchement a
 * rangé au moins une session, la synchronisation avec le téléphone part seule, par le même chemin que le bouton (sa
 * fenêtre, ouverte par-dessus la page). Ce qui se lit au moment où l'import finit :
 * - `imported` : sessions rangées par ce branchement (0 après « Pas maintenant », « Ignorer celles-ci », ou rien de neuf) ;
 * - `clickReading` : le bouton « Synchroniser » lit la montre (sa question comprise) : il enchaîne lui-même le téléphone ;
 * - `phoneBusy` : une synchronisation est déjà en route (ou sa question, son écran de départ) ;
 * - `importing` : un autre import tient la mémoire ;
 * - `writesSuspended` : la remise à zéro (lot 252) a suspendu les écritures.
 */
export interface WatchPlugMoment {
  imported: number;
  clickReading: boolean;
  phoneBusy: boolean;
  importing: boolean;
  writesSuspended: boolean;
}

/** Faut-il demander si un téléphone est relié ? Seulement après un import qui a rangé quelque chose, rien d'autre en route. */
export const watchPlugNeedsProbe = (moment: WatchPlugMoment): boolean =>
  moment.imported > 0 && !moment.clickReading && !moment.phoneBusy && !moment.importing && !moment.writesSuspended;

/** Ce qui suit l'import d'un branchement : la synchronisation, une phrase discrète, ou rien. */
export type WatchPlugSyncPlan = 'sync' | 'notice' | 'nothing';

/**
 * Le téléphone relié en ce moment : `linked` (prêt, ou câble branché pas encore prêt, ou tenu par le sans-fil),
 * `toolMissing` (câble sans son outil, adb, et pas de sans-fil), `none` (rien de relié). Le bouton ouvre la fenêtre pour
 * `linked` comme pour `toolMissing` ; la synchronisation lancée seule, pour `linked` seulement.
 */
export type PhoneLinkNow = 'linked' | 'toolMissing' | 'none';

/**
 * La suite d'un import de branchement. `needsProbe` : `watchPlugNeedsProbe` ; `phoneLink` : le téléphone relié en ce
 * moment (même test que le bouton, câble branché pas encore autorisé compris), `null` s'il n'a pas été demandé ; l'outil
 * du câble absent compte comme injoignable (la fenêtre ne s'ouvre pas seule sur « outil manquant ») ;
 * `phoneKnown` : cet ordinateur connaît déjà un téléphone (relié une fois par le Wi-Fi, ou déjà synchronisé), `null`
 * s'il n'a pas été demandé. Téléphone injoignable : une phrase seulement s'il en connaît un ; sinon rien.
 */
export const watchPlugSyncPlan = (needsProbe: boolean, phoneLink: PhoneLinkNow | null, phoneKnown: boolean | null): WatchPlugSyncPlan => {
  if (!needsProbe || phoneLink === null) return 'nothing';
  if (phoneLink === 'linked') return 'sync';
  return phoneKnown === true ? 'notice' : 'nothing';
};

/**
 * Les téléphones dont le dossier `synchro/` de la mémoire de l'ordinateur (`entries`, sa liste) tient la base
 * (`<identifiant>.json`, `syncBasePath`) : leurs identifiants. Le témoin d'une synchronisation en cours
 * (`en-cours.json`) et les sous-dossiers ne comptent pas.
 */
export const syncListingPhones = (entries: readonly { name: string; kind: string }[]): string[] =>
  entries.flatMap((e) => {
    if (e.kind !== 'file' || !/\.json$/i.test(e.name)) return [];
    const id = e.name.slice(0, -'.json'.length);
    // « en-cours » a la forme d'un identifiant : le témoin est écarté par son nom.
    return id.toLowerCase() !== 'en-cours' && isSyncId(id) ? [id] : [];
  });

/** Vrai si `synchro/` tient la base d'au moins un téléphone : cet ordinateur en a déjà synchronisé un, par le Wi-Fi ou le câble. */
export const syncListingKnowsPhone = (entries: readonly { name: string; kind: string }[]): boolean => syncListingPhones(entries).length > 0;

/** Phrase discrète d'un téléphone connu mais injoignable après l'import de la montre (pas un ennui : tout est rangé). */
export const WATCH_PHONE_LATER_TEXT = 'Le téléphone sera mis à jour à la prochaine synchronisation.';
