import { useSyncExternalStore } from 'react';
import { errorMessage } from '../../core/basics';
import { SYNC_DIR, parseSyncBase, syncBasePath } from '../../library/syncBase';
import { syncListingKnowsPhone, syncListingPhones, type PhoneLinkNow } from '../../library/syncChoice';
import type { SyncOutcome, SyncSessionCount } from '../../library/syncOutcome';
import type { SyncPlan } from '../../library/syncPlan';
import {
  describeSyncQuestion, mergeSyncPasses, syncHasChangedItems, type PhoneCableHold, type PhoneLinkChannel,
  type PhoneNotReady, type PhoneSyncResult, type SyncQuestion, type SyncWait, type SyncWaitReason,
} from '../../library/syncReport';
import { authorizationOutcomeText, firewallNotice } from '../../library/wirelessPhone';
import { noteJournal } from '../../platform/desktopBridge';
import { fileErrorCode } from '../../platform/memoryFolder';
import {
  keepReplacedFile, openSafetyCopy, phoneCanWrite, phoneChannel, phoneMemoryFolder, phoneState, type PhoneState,
} from '../../platform/phoneCable';
import {
  announceSync, authorizeWireless, onWirelessArrival, onWirelessDeparture, phoneDeparture, wirelessAvailable, wirelessPhones, wirelessState,
  type WirelessPhone,
} from '../../platform/wirelessPhone';
import { createStore } from '../createStore';
import { lib } from './memory';
import { libraryState, subscribe } from './store';
import { holdExchangeDuring, synchronizePhone, type SyncDeletionKey, type SyncHeldAnswer, type SyncLockOptions, type SyncRouteDeletionKey } from './sync';
import { watchGiftCount, watchGiftsSince, withdrawWatchDuplicates } from './watchDuplicates';

/**
 * « Synchroniser avec le téléphone », dans Réglages › Mémoire du programme Windows (lot 242-2, d'après la fenêtre de
 * Gtracker validée par l'utilisateur le 22/11, décisions A2, B1 et C1) : la couche du bouton, sous la fenêtre. Un
 * clic : elle cherche le téléphone, relié par le Wi-Fi (lot 250-6) sinon branché par câble, ouvre son dossier
 * `Documents/Tracker` comme un dossier mémoire,
 * et lance la synchronisation des deux appareils (`synchronizePhone`), dont elle publie les étapes hors des composants
 * (`usePhoneSync`) : la fenêtre peut être fermée et rouverte pendant la synchronisation, qui continue.
 *
 * - Téléphone pas là ou pas prêt, liaison tombée en route, ordinateur occupé par un import ou un enregistrement :
 *   l'étape `waiting` attend et repart seule, à l'arrivée d'un téléphone par le sans-fil ou sur un relevé toutes les
 *   `WAIT_POLL_MS` (le câble, l'ordinateur) ; un départ relit l'écran. Ce qui est fait est gardé. « Annuler » arrête
 *   l'attente (`cancelPhoneSyncWait`). Une liaison perdue reprend seule `MAX_LOST_RESUMES` fois au plus. Le pare-feu
 *   de Windows qui bloque se dit pendant l'attente, avec « Autoriser Tracker » (`authorizePhoneSyncFirewall`). Aucun
 *   téléphone relié par le Wi-Fi, ni branché : l'étape `noPhone`.
 * - Tant qu'elle est en route (attente et question comprises), le téléphone relié par le Wi-Fi en est averti
 *   (`announceSync`, lot 369) : il garde son écran allumé, silences de l'ordinateur compris. Un téléphone qui a fermé la
 *   liaison lui-même se dit pendant l'attente (`SyncWait.departure`).
 * - L'ordinateur qui crée encore des fiches est attendu, avancement montré (`computerBusy`) ; un passage qui ne fait
 *   que refaire des résumés cède à la synchronisation (`holdSummaryPasses`, dans l'exécutant).
 * - Gardé de Tracker : rien ne se fait si le téléphone enregistre (refus de l'exécutant, avant toute écriture), une
 *   session à brouillon n'est jamais mise à la corbeille, et chaque retrait est relu octet pour octet. Un téléphone que
 *   le PC ne sait pas écrire (`ecriture` faux) ne synchronise pas (`cannotWrite`).
 * - La première synchronisation d'un téléphone part comme les autres, sans clic de plus : rien n'y est supprimé, et
 *   l'ancienne version de chaque fichier qu'elle remplace est gardée dans le dossier des copies de sécurité
 *   (`keepReplacedFile`, lot 368), que son compte rendu ouvre (`openSafetyCopyFolder`). Sur un ordinateur neuf, rien
 *   n'est remplacé, donc rien n'est copié.
 * - Une question (suppressions en nombre, sessions de la corbeille encore sur le téléphone) arrête sur l'étape
 *   `question`. Ses deux réponses la règlent pour de bon (`answerPhoneSyncQuestion`) : la synchronisation repart sans
 *   repasser par la recherche du téléphone, et son compte rendu reprend ce que la première passe avait fait. Fermer la
 *   question ne décide rien (`leavePhoneSyncQuestion`) : le compte rendu de ce qui est fait le dit, et elle revient.
 * - Une session, un itinéraire ou un fichier changé pendant l'opération est repris une fois, seul, avant le compte
 *   rendu : il n'est dit que s'il a encore changé.
 * - Après une passe complète, une fois, les sessions de la montre que le téléphone avait aussi enregistrées sont
 *   retirées de l'ordinateur (`withdrawWatchDuplicates`, lot 306), et la FC de la montre est posée dans leur fiche,
 *   attendue au plus 90 s (`watchGiftsSince`, lot 348) ; s'il y a l'un ou l'autre, une seconde passe porte le tout au
 *   téléphone avant le compte rendu.
 * - Le passage à blanc (`dryRun`) reste dans l'exécutant ; la fenêtre ne s'en sert plus : rien ne se perd sans question.
 * - Chaque étape est notée au journal du programme (`noteJournal`), sans nom ni chemin.
 */

/** Rythme du relevé pendant une attente : l'état du câble et l'occupation de l'ordinateur ne s'annoncent pas. */
export const WAIT_POLL_MS = 3000;

type SyncedResult = Extract<PhoneSyncResult, { kind: 'synced' }>;

/** Où en est la synchronisation ; `phone` : le nom du téléphone, `channel` : par où il est lu. */
export type PhoneSyncStep =
  | { step: 'idle' }
  | { step: 'searching' }
  /**
   * La fenêtre attend (`wait`) ; `firewallMessage` : l'issue d'une demande d'autorisation refusée ou en échec ;
   * `atMs` : l'heure du dernier relevé, pour dire « relié pour la dernière fois à 14 h 32 » ou « hier ».
   */
  | { step: 'waiting'; wait: SyncWait; firewallMessage: string | null; atMs: number }
  /** Cet ordinateur ne connaît encore aucun téléphone relié par le Wi-Fi, et aucun n'est branché. */
  | { step: 'noPhone' }
  /** L'ordinateur finit de créer les fiches de ses sessions (`done` sur `total`) avant l'échange. */
  | { step: 'computerBusy'; phone: string; channel: PhoneLinkChannel; done: number; total: number }
  | { step: 'comparing'; phone: string; channel: PhoneLinkChannel }
  /**
   * `done` fichiers de sessions traités sur `total` ; `first` : première synchronisation, rien n'est supprimé ;
   * `sessions` : le même avancement en sessions, passes d'avant une coupure comprises, absent avant le premier compte.
   */
  | { step: 'syncing'; phone: string; channel: PhoneLinkChannel; done: number; total: number; first: boolean; sessions?: SyncSessionCount }
  /** Une question attend sa réponse ; `result` : ce qui a déjà été fait. */
  | { step: 'question'; question: SyncQuestion; result: SyncedResult }
  /**
   * L'issue ; `unanswered` : la question fermée sans réponse, ou dont la réponse n'a pas pu s'appliquer, que le compte
   * rendu rappelle ; `answerFailed` : la passe de cette réponse, qui n'a rien pu faire (le compte rendu dit pourquoi).
   */
  | { step: 'over'; result: PhoneSyncResult; unanswered?: SyncQuestion; answerFailed?: PhoneSyncResult };

/**
 * Réponse à une question : aux suppressions en nombre, `keepAll` (« Tout garder » : chacune est défaite là où elle a
 * été faite) ou `deleteBoth` (« Supprimer des deux côtés ») ; aux sessions de la corbeille encore sur le téléphone,
 * `keepHeld` (« Les garder » : elles sortent de la corbeille) ou `removeHeld` (« Les retirer du téléphone »).
 */
export type PhoneSyncAnswer = 'keepAll' | 'deleteBoth' | 'keepHeld' | 'removeHeld';

const progress = createStore<PhoneSyncStep>({ step: 'idle' });

/** Étapes où rien n'est en route : le téléphone n'a pas à garder son écran allumé. */
const RESTING_STEPS: ReadonlySet<PhoneSyncStep['step']> = new Set(['idle', 'noPhone', 'over']);

/** Le téléphone est averti quand la synchronisation commence et quand elle finit, jamais à chaque étape. */
let announced = false;
progress.subscribe(() => {
  const active = !RESTING_STEPS.has(progress.get().step);
  if (active === announced) return;
  announced = active;
  announceSync(active);
});

/** Étape de la synchronisation, lue hors d'un composant. */
export const phoneSyncStep = progress.get;

/** Étape de la synchronisation, suivie par le composant. */
export const usePhoneSync = (): PhoneSyncStep => useSyncExternalStore(progress.subscribe, progress.get);

/** Ce que permet une passe : les réponses déjà données pendant cette synchronisation, et l'enregistreur de l'appelant. */
interface RunOptions {
  recording?: () => boolean;
  confirmDeletions?: boolean;
  /** Les suppressions que la question a montrées, seules couvertes par « Supprimer des deux côtés ». */
  confirmedDeletions?: SyncDeletionKey[];
  /** Les suppressions d'itinéraires que la même question a montrées. */
  confirmedRouteDeletions?: SyncRouteDeletionKey[];
  /** « Tout garder » : les suppressions montrées, que l'utilisateur refuse. */
  keepRefused?: { sessions: SyncDeletionKey[]; routes: SyncRouteDeletionKey[] };
  heldOnPhone?: SyncHeldAnswer;
  /** Les sessions de la corbeille que la question a montrées, seules à retirer du téléphone. */
  heldToRemove?: number[];
  /** Les itinéraires de la corbeille que la même question a montrés (leurs identités). */
  heldRoutesToRemove?: string[];
  /** « Les garder » : les sessions et les itinéraires de la corbeille que la question a montrés. */
  heldToKeep?: number[];
  heldRoutesToKeep?: string[];
}

/** Comment une passe part : `resume`, téléphone déjà trouvé, sans repasser par sa recherche ; `previous`, ce qu'avait fait la passe d'avant. */
interface LaunchHow {
  resume?: { phone: string; channel: PhoneLinkChannel };
  previous?: SyncOutcome;
  /** La question à laquelle cette passe répond, et ce qui avait été fait : rendus tels quels si la réponse ne s'applique pas. */
  answering?: { question: SyncQuestion; result: SyncedResult; before: RunOptions };
}

/** Vrai si une passe n'a rien pu faire : téléphone pas prêt, panne avant la synchronisation, ou synchronisation refusée. */
const passFailed = (pass: PhoneSyncResult): boolean => pass.kind !== 'synced' || pass.outcome.refusal !== null;

/** Les réponses de la synchronisation en cours ou de la dernière, reprises par la passe suivante. */
let current: RunOptions = {};

let running: Promise<void> | null = null;

/** L'attente en cours : l'arrêter (« Annuler »), ou relever tout de suite (autorisation demandée). */
let waiting: { cancel: () => void; poke: () => void } | null = null;

/** Pose l'issue d'une demande d'autorisation dans l'attente en cours. */
let authorizeHook: ((message: string | null) => void) | null = null;

/**
 * Vrai si l'outil du câble manque alors que le téléphone peut venir par le Wi-Fi : le câble n'est pas une chose à faire,
 * la fenêtre attend le téléphone comme s'il était absent (le mode d'emploi du câble reste replié dans Réglages ›
 * Connexion).
 */
const cableToolOptional = (state: PhoneState | null): boolean => state?.etat === 'adbIntrouvable' && wirelessAvailable();

/**
 * Le téléphone relié en ce moment, comme `phoneLinkedNow`, en distinguant l'outil du câble absent sans sans-fil
 * (`toolMissing`) : le clic l'ouvre (la fenêtre dit quoi faire), la synchronisation lancée seule après l'import d'une
 * montre (lot 297) le tient pour injoignable.
 */
export const phoneLinkNow = async (): Promise<PhoneLinkNow> => {
  // Un programme qui ne lit pas le téléphone lève avant toute promesse : la panne se lit comme une absence.
  const state = await Promise.resolve().then(phoneState).catch(() => null);
  if (state !== null && state.etat !== 'absent' && !cableToolOptional(state)) return state.etat === 'adbIntrouvable' ? 'toolMissing' : 'linked';
  if (!wirelessAvailable()) return 'none';
  const phones = await Promise.resolve().then(wirelessPhones).catch(() => []);
  return phones.some((p) => p.relie) ? 'linked' : 'none';
};

/**
 * Vrai si un téléphone est relié en ce moment : prêt (par le Wi-Fi ou le câble), branché par câble même pas encore prêt
 * (autorisation, plusieurs appareils, outil du câble absent sans sans-fil…), ou tenu par le sans-fil. Faux pour un
 * téléphone seulement connu, écran éteint. Sert au bouton « Synchroniser » de la barre du haut quand la montre est
 * branchée (lot 304) : sans téléphone relié, la montre seule, sans la fenêtre du téléphone.
 */
export const phoneLinkedNow = async (): Promise<boolean> => (await phoneLinkNow()) !== 'none';

/**
 * Vrai si cet ordinateur connaît déjà un téléphone : relié une fois par le Wi-Fi (gardé par la coquille, même écran
 * éteint), ou déjà synchronisé, par le Wi-Fi ou le câble (la base d'un téléphone dans `synchro/` de sa mémoire). Sert
 * après l'import d'une montre branchée (lot 297) : un téléphone connu mais injoignable se dit en une phrase.
 */
export const phoneKnownNow = async (): Promise<boolean> => {
  if (wirelessAvailable()) {
    const phones = await Promise.resolve().then(wirelessPhones).catch(() => []);
    if (phones.length > 0) return true;
  }
  const folder = lib.folder;
  if (!folder) return false;
  // Selon la sorte du dossier, lister `synchro/` absent rend une liste vide ou lève : les deux valent « jamais synchronisé ».
  const entries = await Promise.resolve().then(() => folder.list(SYNC_DIR)).catch(() => []);
  return syncListingKnowsPhone(entries);
};

/** Ce que la mémoire de l'ordinateur sait d'un échange avec un téléphone, pour la fenêtre du premier lancement (lot 367). */
export interface PhoneHistory {
  /** Vrai si `synchro/` tient déjà la base d'un téléphone (ou ne se lit pas) : une suppression peut alors se transmettre. */
  met: boolean;
  /** Fin de la dernière synchronisation entière, d'après ces bases ; `null` si aucune. */
  syncedAtMs: number | null;
}

/** Lit `synchro/` de la mémoire ouverte ; `null` sans mémoire. Ne lève pas. */
export const phoneHistory = async (): Promise<PhoneHistory | null> => {
  const folder = lib.folder;
  if (!folder) return null;
  let phones: string[];
  try {
    phones = syncListingPhones(await folder.list(SYNC_DIR));
  } catch (err) {
    return { met: fileErrorCode(err) !== 'NOT_FOUND', syncedAtMs: null };
  }
  const ends = await Promise.all(phones.map(async (id) => {
    const read = parseSyncBase(await folder.readText(syncBasePath(id)).catch(() => null));
    return read.state === 'ok' ? read.base.syncedAtMs : null;
  }));
  const known = ends.filter((at) => at !== null);
  return { met: phones.length > 0, syncedAtMs: known.length > 0 ? Math.max(...known) : null };
};

const notReady = (state: Exclude<PhoneState, { etat: 'pret' }>): PhoneNotReady => {
  if (cableToolOptional(state)) return { kind: 'phone', state: 'absent' };
  switch (state.etat) {
    case 'plusieurs':
      return { kind: 'phone', state: 'plusieurs', count: state.nombre };
    case 'adbIntrouvable':
      return { kind: 'phone', state: 'adbIntrouvable', folder: state.dossier };
    default:
      return { kind: 'phone', state: state.etat };
  }
};

/** Attend que l'ordinateur ait fini de créer les fiches de ses sessions, en montrant où il en est. */
const awaitComputerScan = async (phone: string, channel: PhoneLinkChannel): Promise<void> => {
  const pending = lib.scanCompletion;
  if (!pending) return;
  noteJournal("Synchroniser : attente de l'ordinateur, qui crée ses fiches");
  const show = (): void => {
    const scanning = libraryState().scanning;
    progress.set({ step: 'computerBusy', phone, channel, done: scanning?.done ?? 0, total: scanning?.total ?? 0 });
  };
  show();
  const stop = subscribe(show);
  try {
    await pending.then(() => undefined, () => undefined);
  } finally {
    stop();
  }
};

/** Le compte des sessions d'une passe, plus celles faites avant elle (`earlier`) que son plan n'a plus à faire. */
const withEarlierSessions = (now: SyncSessionCount, earlier: SyncOutcome | undefined, plan: SyncPlan | null): SyncSessionCount => {
  const again = new Set(plan?.items?.filter((item) => item.ops.length > 0).map((item) => item.startMs));
  const before = (earlier?.done ?? []).filter((item) => item.ops.length > 0 && !again.has(item.startMs)).length;
  return { done: before + now.done, total: before + now.total };
};

/**
 * Une passe : état du téléphone, puis la synchronisation. `resume` : l'étape « Comparaison » n'est pas montrée.
 * `earlier` : ce qu'ont fait les passes d'avant. L'une a écrit sur le téléphone : celle-ci repose le marqueur `synchro`,
 * que la passe d'avant, coupée par la liaison, n'a peut-être pas pu écrire (une écriture de trop est sans effet).
 */
const synchronize = async (options: RunOptions, resume: boolean, earlier: SyncOutcome | undefined): Promise<PhoneSyncResult> => {
  let channel: PhoneLinkChannel | undefined;
  try {
    const state = await phoneState();
    if (state.etat !== 'pret') return notReady(state);
    // Par le Wi-Fi, un téléphone qui enregistre se dit `ecriture: false, enregistrement: true` : ce n'est pas un
    // téléphone sans écriture, la synchronisation le refuse elle-même, avec sa phrase et « Réessayer » (`phoneRecording`).
    if (!phoneCanWrite(state) && state.enregistrement !== true) return { kind: 'cannotWrite' };
    const phone = state.nom;
    const link = phoneChannel(state);
    channel = link;
    const folder = phoneMemoryFolder(phone);
    if (!resume) progress.set({ step: 'comparing', phone, channel: link });
    await awaitComputerScan(phone, link);
    let first = false;
    let planned: SyncPlan | null = null;
    const lock: SyncLockOptions = {
      recording: options.recording,
      phoneRecording: () => folder.recording(),
      confirmDeletions: options.confirmDeletions,
      confirmedDeletions: options.confirmedDeletions,
      confirmedRouteDeletions: options.confirmedRouteDeletions,
      keepRefused: options.keepRefused,
      heldOnPhone: options.heldOnPhone,
      heldToRemove: options.heldToRemove,
      heldRoutesToRemove: options.heldRoutesToRemove,
      heldToKeep: options.heldToKeep,
      heldRoutesToKeep: options.heldRoutesToKeep,
      phoneRoutes: true,
      phoneChangedBefore: earlier?.phoneChanged === true,
      keepReplaced: keepReplacedFile,
      onPlanned: (plan, reason) => {
        first = reason !== null;
        planned = plan;
        progress.set({ step: 'syncing', phone, channel: link, done: 0, total: 0, first });
      },
      onProgress: (done, total, sessions) => progress.set({
        step: 'syncing', phone, channel: link, done, total, first,
        ...(sessions ? { sessions: withEarlierSessions(sessions, earlier, planned) } : {}),
      }),
    };
    noteJournal(`Synchroniser : échange avec le téléphone (${link === 'sansFil' ? 'Wi-Fi' : 'câble'})`);
    return { kind: 'synced', phone, channel: link, outcome: await synchronizePhone(folder, lock) };
  } catch (err) {
    return { kind: 'error', detail: errorMessage(err, 'erreur inconnue'), ...(channel ? { channel } : {}) };
  }
};

/** L'issue d'une passe, jointe à ce qu'avait fait la passe d'avant quand les deux ont synchronisé. */
const joined = (previous: SyncOutcome | undefined, pass: PhoneSyncResult): PhoneSyncResult =>
  previous && pass.kind === 'synced' ? { ...pass, outcome: mergeSyncPasses(previous, pass.outcome) } : pass;

/** Ce qui fait attendre après une passe, `null` si rien : `midway`, la synchronisation avait déjà commencé. */
interface WaitCause {
  reason: SyncWaitReason;
  midway: boolean;
  cable: PhoneCableHold | null;
  count: number | null;
  folder: string | null;
  detail: string | null;
  /** Où en étaient les sessions, si on le sait. */
  sessions?: SyncSessionCount;
}

/**
 * Ce qui fait attendre après une passe, `null` si rien : un téléphone pas prêt, une liaison réellement perdue (le
 * téléphone ne se dit plus prêt : `phoneGone`), un ordinateur occupé. Une panne avec un téléphone présent (erreur de
 * lecture ou d'écriture, liaison coupée alors qu'il se dit encore prêt) n'attend pas : elle se dit, avec « Recommencer ».
 */
const waitCauseOf = (pass: PhoneSyncResult, started: boolean, phoneGone: boolean): WaitCause | null => {
  const none = { cable: null, count: null, folder: null, detail: null };
  if (pass.kind === 'phone') {
    return {
      ...none, reason: started ? 'lost' : 'absent', midway: started, cable: pass.state === 'absent' ? null : pass.state,
      count: pass.count ?? null, folder: pass.folder ?? null,
    };
  }
  if (pass.kind !== 'synced') return null;
  if (pass.outcome.linkLost !== null) return phoneGone ? { ...none, reason: 'lost', midway: true, detail: pass.outcome.linkLost } : null;
  if (pass.outcome.refusal === 'busy') return { ...none, reason: 'busy', midway: started };
  return null;
};

/** Reprises seules au plus après une liaison perdue, pour une même synchronisation : au-delà, l'arrêt se dit, avec « Recommencer ». */
export const MAX_LOST_RESUMES = 3;

/** Vrai si le téléphone ne se dit plus prêt : la liaison est réellement perdue. */
const phoneGoneNow = async (): Promise<boolean> => {
  const state = await phoneState().catch(() => null);
  return state?.etat !== 'pret';
};

/** Le téléphone branché qui attend, d'après un état lu pendant l'attente. */
const holdOf = (state: PhoneState | null): Pick<SyncWait, 'cable' | 'count' | 'folder'> => {
  if (state === null || state.etat === 'pret' || state.etat === 'absent' || cableToolOptional(state)) return { cable: null, count: null, folder: null };
  if (state.etat === 'plusieurs') return { cable: 'plusieurs', count: state.nombre, folder: null };
  if (state.etat === 'adbIntrouvable') return { cable: 'adbIntrouvable', count: null, folder: state.dossier };
  return { cable: state.etat, count: null, folder: null };
};

/** Le sans-fil vu pendant une attente : le téléphone le plus récemment vu, le pare-feu, et si le sans-fil est éteint. */
interface WirelessView {
  /** Téléphones reliés ; `null` sans sans-fil, ou s'il ne répond pas. */
  phones: WirelessPhone[] | null;
  phone: string | null;
  lastSeenMs: number | null;
  /** Pourquoi ce téléphone est parti, `null` s'il est relié ou si aucun départ n'est connu. */
  departure: SyncWait['departure'];
  firewall: SyncWait['firewall'];
  off: boolean;
}

const lastSeenOf = (phone: WirelessPhone): number | null => phoneDeparture(phone)?.atMs ?? phone.vuLe ?? null;

const readWireless = async (): Promise<WirelessView> => {
  const none: WirelessView = { phones: null, phone: null, lastSeenMs: null, departure: null, firewall: null, off: false };
  if (!wirelessAvailable()) return none;
  try {
    const state = await wirelessState();
    const phones = await wirelessPhones();
    const latest = [...phones].sort((a, b) => (lastSeenOf(b) ?? b.ajouteLe) - (lastSeenOf(a) ?? a.ajouteLe))[0];
    return {
      phones, phone: latest?.nom ?? null, lastSeenMs: latest ? lastSeenOf(latest) : null,
      departure: latest ? phoneDeparture(latest)?.reason ?? null : null, firewall: firewallNotice(state), off: !state.actif && phones.length > 0,
    };
  } catch {
    return none;
  }
};

/**
 * Attend que la cause disparaisse : rend vrai quand la synchronisation peut repartir, faux si l'attente est annulée.
 * L'écran est relu à chaque relevé (`WAIT_POLL_MS`), à chaque arrivée et à chaque départ d'un téléphone par le Wi-Fi.
 */
const waitUntilReady = (cause: WaitCause, options: RunOptions, phoneHint: string | null): Promise<boolean> =>
  new Promise<boolean>((resolve) => {
    let done = false;
    let reading = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let firewallMessage: string | null = null;
    let wait: SyncWait = {
      reason: cause.reason, phone: phoneHint, wireless: wirelessAvailable(), lastSeenMs: null, firewall: null, wirelessOff: false,
      cable: cause.cable, count: cause.count, folder: cause.folder, midway: cause.midway, departure: null, detail: cause.detail,
      ...(cause.sessions ? { sessions: cause.sessions } : {}),
    };
    const stops: (() => void)[] = [];
    const finish = (go: boolean): void => {
      if (done) return;
      done = true;
      if (timer !== null) clearTimeout(timer);
      stops.forEach((stop) => stop());
      waiting = null;
      noteJournal(go ? "Synchroniser : fin de l'attente, reprise" : 'Synchroniser : attente annulée');
      resolve(go);
    };
    const show = (): void => progress.set({ step: 'waiting', wait, firewallMessage, atMs: Date.now() });
    /** `mayGo` faux : le relevé ne fait que remplir l'écran (premier relevé d'une liaison perdue, qui peut encore se dire prête). */
    const tick = async (mayGo = true): Promise<void> => {
      if (done || reading) return;
      reading = true;
      try {
        if (cause.reason === 'busy') {
          if (mayGo && !libraryState().importing && !options.recording?.()) return finish(true);
          return show();
        }
        const state = await phoneState().catch(() => null);
        if (done) return;
        if (state?.etat === 'pret') {
          if (mayGo) return finish(true);
          return show();
        }
        const hold = holdOf(state);
        const wireless = await readWireless();
        if (done) return;
        if (cause.reason === 'absent' && hold.cable === null && wireless.phones !== null && wireless.phones.length === 0) {
          progress.set({ step: 'noPhone' });
          return;
        }
        wait = {
          ...wait, ...hold, firewall: wireless.firewall, wirelessOff: wireless.off, departure: wireless.departure,
          phone: wireless.phone ?? wait.phone, lastSeenMs: wireless.lastSeenMs ?? wait.lastSeenMs,
        };
        show();
      } finally {
        reading = false;
        if (!done) {
          if (timer !== null) clearTimeout(timer);
          timer = setTimeout(() => void tick(), WAIT_POLL_MS);
        }
      }
    };
    waiting = { cancel: () => finish(false), poke: () => void tick() };
    authorizeHook = (message) => {
      firewallMessage = message;
      if (!done) show();
    };
    stops.push(onWirelessArrival(() => void tick()), onWirelessDeparture(() => void tick()), () => {
      authorizeHook = null;
    });
    noteJournal(`Synchroniser : attente (${cause.reason === 'busy' ? 'ordinateur occupé' : cause.reason === 'lost' ? 'liaison perdue' : 'téléphone absent'})`);
    show();
    // Une liaison qui vient de tomber peut encore se dire prête : la reprise attend au moins un relevé, sans boucler.
    void tick(cause.reason === 'absent');
  });

/**
 * Une synchronisation, de la recherche du téléphone (ou de la reprise, `how.resume`) à la question ou au compte rendu,
 * en attendant ce qui manque (téléphone, liaison, ordinateur) sans rien perdre de ce qui est fait. Ce qui a changé
 * pendant l'opération est repris par une seconde passe, une seule fois. Une réponse qui ne peut pas s'appliquer
 * (téléphone parti avant, synchronisation refusée) rend le compte rendu de ce qui était fait, la raison
 * (`answerFailed`), et la question laissée sans réponse, à laquelle « Répondre » revient.
 */
const launch = (options: RunOptions, how: LaunchHow = {}): Promise<void> => {
  current = options;
  progress.set(how.resume
    ? { step: 'syncing', phone: how.resume.phone, channel: how.resume.channel, done: 0, total: 0, first: false }
    : { step: 'searching' });
  if (!how.resume) noteJournal('Synchroniser : recherche du téléphone');
  const run = async (): Promise<void> => {
    let previous = how.previous;
    let resume = how.resume !== undefined;
    let retried = false;
    /** Doublons de la montre cherchés (lot 306) : une fois par synchronisation. */
    let watchChecked = false;
    let lostResumes = 0;
    /** Le dernier compte des sessions, gardé quand la reprise suivante est coupée avant d'avoir compté. */
    let reachedSessions: SyncSessionCount | undefined;
    let phoneHint = how.resume?.phone ?? null;
    /** Ce qui est fait jusqu'ici, avec le téléphone : le compte rendu d'un arrêt en route. */
    let lastSynced: SyncedResult | null = how.answering?.result ?? null;
    /** Arrêt en route (attente annulée, panne, reprises épuisées) : le compte rendu de ce qui est fait, avec la note de l'arrêt. */
    const stopWith = (detail: string | null, kind: 'linkLost' | 'error'): boolean => {
      // Une passe refusée (ordinateur occupé…) n'a rien fait : rien à rapporter.
      if (!lastSynced || !previous || previous.refusal !== null) return false;
      const note = detail ?? '';
      const outcome: SyncOutcome = kind === 'linkLost'
        ? { ...previous, linkLost: previous.linkLost ?? note }
        : { ...previous, error: previous.error ?? note };
      progress.set({ step: 'over', result: { ...lastSynced, outcome } });
      noteJournal('Synchroniser : arrêt en route, compte rendu de ce qui est fait');
      return true;
    };
    for (;;) {
      const giftsBefore = watchGiftCount();
      const pass = await synchronize(options, resume, previous);
      // Où en étaient les sessions, pour l'attente qui suit une liaison perdue (l'étape « en cours » la porte encore ici).
      const reached = progress.get();
      const sessions = reached.step === 'syncing' ? reached.sessions : undefined;
      if (how.answering && passFailed(pass)) {
        // La réponse n'a rien réglé : la suivante repart des choix d'avant elle.
        current = how.answering.before;
        progress.set({ step: 'over', result: how.answering.result, unanswered: how.answering.question, answerFailed: pass });
        noteJournal("Synchroniser : la réponse n'a pas pu s'appliquer");
        return;
      }
      if (pass.kind === 'synced') {
        phoneHint = pass.phone;
        // Ce que la passe a fait est gardé pour le compte rendu, même coupée ; une reprise ne refait que le reste.
        const merged = previous ? mergeSyncPasses(previous, pass.outcome) : pass.outcome;
        lastSynced = { ...pass, outcome: merged };
      }
      // Panne de lecture avec ce qui était déjà fait : son compte rendu, avec l'arrêt et « Recommencer ».
      if (pass.kind === 'error' && stopWith(pass.detail, 'error')) return;
      const gone = pass.kind === 'synced' && pass.outcome.linkLost !== null ? await phoneGoneNow() : false;
      const cause = waitCauseOf(pass, previous !== undefined && previous.refusal === null, gone);
      if (cause) {
        if (pass.kind === 'synced') previous = lastSynced?.outcome ?? pass.outcome;
        if (cause.reason === 'lost' && ++lostResumes > MAX_LOST_RESUMES && stopWith(cause.detail, 'linkLost')) return;
        if (sessions) reachedSessions = sessions;
        if (!(await waitUntilReady({ ...cause, sessions: reachedSessions }, options, phoneHint))) {
          if (!stopWith(cause.detail, cause.reason === 'lost' ? 'linkLost' : 'error')) progress.set({ step: 'idle' });
          return;
        }
        resume = false;
        continue;
      }
      const result = joined(previous, pass);
      const question = result.kind === 'synced' ? describeSyncQuestion(result.outcome) : null;
      if (question === null && result.kind === 'synced' && pass.kind === 'synced') {
        // Tout le plan fait : les sessions du téléphone sont sur l'ordinateur, ses doublons de la montre se voient.
        const checksWatch = !watchChecked && pass.outcome.refusal === null && pass.outcome.complete;
        if (checksWatch) watchChecked = true;
        // La FC de la montre se pose après la passe qui apporte la session : attendue, elle part avec la suivante.
        const { withdrawn, given } = !checksWatch ? { withdrawn: 0, given: false } : await holdExchangeDuring(async () => ({
          withdrawn: await withdrawWatchDuplicates().catch(() => 0),
          given: await watchGiftsSince(giftsBefore),
        }));
        const changed = !retried && syncHasChangedItems(pass.outcome);
        if (changed) retried = true;
        if (withdrawn > 0 || given || changed) {
          previous = result.outcome;
          resume = true;
          progress.set({ step: 'syncing', phone: result.phone, channel: result.channel, done: 0, total: 0, first: false });
          noteJournal(withdrawn > 0 ? 'Synchroniser : doublons de la montre retirés, seconde passe'
            : given ? 'Synchroniser : données de la montre posées, seconde passe' : 'Synchroniser : reprise des éléments changés en route');
          continue;
        }
      }
      progress.set(question && result.kind === 'synced' ? { step: 'question', question, result } : { step: 'over', result });
      noteJournal(question ? 'Synchroniser : question posée' : 'Synchroniser : compte rendu');
      return;
    }
  };
  running = run().finally(() => {
    running = null;
  });
  return running;
};

/**
 * Lance « Synchroniser » ; pendant qu'elle tourne (attente comprise), un nouvel appel rend la même. `recording` : vrai
 * pendant un enregistrement sur cet appareil (l'enregistreur dépend de la bibliothèque : l'appelant le passe), qui fait
 * attendre.
 */
export const synchronizeWithPhone = (options: { recording?: () => boolean } = {}): Promise<void> =>
  running ?? launch({ recording: options.recording });

/**
 * « Annuler » de l'attente : la synchronisation s'arrête là, ce qui était fait reste fait. Après une passe partielle,
 * l'étape passe au compte rendu de ce qui est fait, avec la note de l'arrêt ; sinon, au repos. Rend la promesse de la
 * synchronisation, résolue une fois l'étape posée. Sans effet hors d'une attente.
 */
export const cancelPhoneSyncWait = (): Promise<void> => {
  waiting?.cancel();
  return running ?? Promise.resolve();
};

/**
 * « Autoriser Tracker » de l'attente : demande à Windows d'autoriser Tracker sur le réseau, puis relit l'écran ; un
 * refus ou un échec y est dit. Sans effet hors d'une attente.
 */
export const authorizePhoneSyncFirewall = async (): Promise<void> => {
  if (!waiting) return;
  let message: string | null;
  try {
    const result = await authorizeWireless();
    message = authorizationOutcomeText(result.issue, result.detail);
  } catch (err) {
    message = authorizationOutcomeText('echec', errorMessage(err, 'erreur inconnue'));
  }
  noteJournal(`Synchroniser : autorisation du pare-feu ${message === null ? 'accordée' : 'non accordée'}`);
  authorizeHook?.(message);
  waiting?.poke();
};

/**
 * Répond à la question posée (étape `question`) : la synchronisation repart avec ce que la réponse règle, en gardant
 * les réponses déjà données (une confirmation donnée avant « Les retirer du téléphone » ne couvre pas ces retraits,
 * qui peuvent rouvrir le garde-fou). Chaque réponse ne vaut que pour ce que sa question a montré : l'exécutant reçoit
 * leur liste, et une suppression apparue depuis reste soumise au garde-fou. Sans effet hors de l'étape `question`, ou
 * pour une réponse qui n'est pas celle de la question posée.
 */
export const answerPhoneSyncQuestion = (answer: PhoneSyncAnswer): Promise<void> => {
  const step = progress.get();
  if (step.step !== 'question' || running) return running ?? Promise.resolve();
  const { question, result } = step;
  const forGuard = answer === 'keepAll' || answer === 'deleteBoth';
  if (forGuard !== (question.kind === 'guard')) return Promise.resolve();
  const how: LaunchHow = { resume: { phone: result.phone, channel: result.channel }, previous: result.outcome, answering: { question, result, before: current } };
  const sessions = question.sessions.map((s) => ({ startMs: s.startMs, side: s.side }));
  const routes = question.routes.map((r) => ({ id: r.id, side: r.side }));
  switch (answer) {
    case 'keepAll':
      return launch({
        ...current, keepRefused: { sessions, routes }, confirmDeletions: false, confirmedDeletions: undefined, confirmedRouteDeletions: undefined,
      }, how);
    case 'deleteBoth':
      return launch({ ...current, confirmDeletions: true, confirmedDeletions: sessions, confirmedRouteDeletions: routes }, how);
    case 'keepHeld':
      return launch({
        ...current, heldOnPhone: 'keep', heldToKeep: question.sessions.map((s) => s.startMs), heldRoutesToKeep: question.routes.map((r) => r.id),
        heldToRemove: undefined, heldRoutesToRemove: undefined,
      }, how);
    default:
      // Des retraits qui dépassent le garde-fou rouvrent sa fenêtre : une confirmation donnée avant ne les couvre pas.
      return launch({
        ...current, heldOnPhone: 'remove', heldToRemove: question.sessions.map((s) => s.startMs), heldRoutesToRemove: question.routes.map((r) => r.id),
        heldToKeep: undefined, heldRoutesToKeep: undefined, confirmDeletions: false, confirmedDeletions: undefined, confirmedRouteDeletions: undefined,
      }, how);
  }
};

/**
 * La question est fermée sans réponse : rien n'est décidé. L'étape passe au compte rendu de ce qui est fait, qui
 * rappelle ce qui attend la réponse (`unanswered`) ; la prochaine synchronisation repose la question.
 */
export const leavePhoneSyncQuestion = (): void => {
  const step = progress.get();
  if (step.step === 'question') progress.set({ step: 'over', result: step.result, unanswered: step.question });
};

/** Revient à la question fermée sans réponse (« Répondre » du compte rendu). Sans effet sans question laissée. */
export const reopenPhoneSyncQuestion = (): void => {
  const step = progress.get();
  if (step.step === 'over' && step.unanswered && step.result.kind === 'synced' && !running) {
    progress.set({ step: 'question', question: step.unanswered, result: step.result });
  }
};

/**
 * « Ouvrir le dossier » du compte rendu : ouvre les anciennes versions gardées (`path`, le dossier rendu par la garde)
 * dans l'explorateur ; rend la phrase d'un échec, `null` s'il s'est ouvert.
 */
export const openSafetyCopyFolder = async (path: string): Promise<string | null> => {
  try {
    await openSafetyCopy(path);
    return null;
  } catch (err) {
    return errorMessage(err, 'erreur inconnue');
  }
};

/** Efface le compte rendu (« Fermer ») ; sans effet pendant la synchronisation. */
export const dismissPhoneSync = (): void => {
  if (progress.get().step === 'over') progress.set({ step: 'idle' });
};
