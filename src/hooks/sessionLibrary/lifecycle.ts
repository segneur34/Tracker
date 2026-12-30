import {
  MARKER_FILE, MEMORY_VERSION, README_FILE, markerText, readMarkerVersion, readmeText, sessionPath,
} from '../../library/folderLayout';
import { describeRefresh } from '../../library/importReport';
import { folderId } from '../../library/libraryCache';
import { imuFileName } from '../../library/record';
import { markerTextWithDevice } from '../../library/syncBase';
import { createSyncMarkerWatch, pollWhileVisible } from '../../library/syncWatch';
import {
  canChooseFolder, chooseMemoryFolder, fileErrorCode, FolderRefusedError, forgetChosenFolder, inspectDesktopFolder,
  openMemoryFolder, readOnlyFolder, reconnectMemoryFolder,
  type ChosenFolder, type DesktopCandidate, type DesktopChoiceStart, type FolderPlacement, type MemoryFolder,
} from '../../platform/memoryFolder';
import type { FolderRefusal } from '../../platform/folderRefusal';
import { isDesktopApp, isNativeApp } from '../../platform/runtime';
import { jsonStore, settleStoredWrites, storageStartupFailure } from '../../platform/storage';
import { errorMessage } from '../../core/basics';
import { launchMark } from '../../core/launchTiming';
import { libraryState, reportError, setState } from './store';
import { holdUnwritten, lib, publish, resetSessions, takeUnwritten, writableFolder } from './memory';
import { noteSettingsGestures, readGestures, refreshFailed } from './summarySettings';
import { cancelRecordWrite, carryUnwritten, recordEdits, recordTimers, settleRecordWrites } from './recordWrites';
import { cancelCacheUpdate } from './cache';
import { scan } from './scan';
import { completeScan } from './summaryQueue';
import {
  applySettingsChange, deviceId, flushWrites, forgetSettingsEntries, libraryUiStarted, syncSettingsSafely, watchDeviceSettings,
} from './deviceSettings';
import { addGpx, countPending } from './addSession';
import { flushPending } from './pending';
import { recordToCopy } from './sessionRecords';
import { queuePlaces } from './placeQueue';
import { routeDraftStore } from '../routeDraftStore';
import { sessionDraftStore } from '../sessionDraftStore';
import { reloadTrash, startTrash } from './trash';
import { settleReturnedTrash } from './trashSettle';

/**
 * Ouverture de la mémoire (lot 113) : le dossier mis en service ou quitté, le lancement, le choix d'un autre
 * dossier, le retour à la mémoire du navigateur et la relecture (« Mettre à jour »).
 */

/**
 * Le dossier désigné, en lecture seule si son marqueur dit une disposition plus récente : il pourrait
 * ne plus se ranger comme on le croit (`MEMORY_VERSION`). Marqueur illisible ou non lu : dossier ordinaire.
 * Rend aussi le texte du marqueur lu.
 */
const guardedFolder = async (f: MemoryFolder): Promise<{ folder: MemoryFolder; marker: string | null }> => {
  const marker = await f.readText(MARKER_FILE).catch(() => null);
  return { folder: readMarkerVersion(marker) > MEMORY_VERSION ? readOnlyFolder(f) : f, marker };
};

/** Relecture de la mémoire quand une synchronisation faite par l'ordinateur l'a changée (`library/syncWatch.ts`). */
const syncWatch = createSyncMarkerWatch(() => refreshLibrary());

/** Arrêt de la relecture lente du marqueur en cours (`pollWhileVisible`) : une seule à la fois. */
let stopMarkerPolling: (() => void) | null = null;

/**
 * Retour de l'application au premier plan, relecture lente, ou relecture rapprochée pendant un échange avec
 * l'ordinateur (`followComputerExchanges`, lot 269) : le marqueur de la mémoire est relu, et la mémoire aussi si une
 * synchronisation l'a changée entre-temps. Rien pendant une ouverture ou une relecture, qui le relisent elles-mêmes.
 */
export const checkSyncMarker = async (): Promise<void> => {
  const f = lib.folder;
  if (!f || libraryState().status !== 'ready' || lib.refreshing) return;
  await syncWatch.check(folderId(f), () => f.readText(MARKER_FILE));
};

/**
 * Marqueur écrit s'il manque, et complété de l'identifiant de cet appareil s'il ne le porte pas : l'ordinateur qui
 * synchronise ce dossier y reconnaît le fichier de réglages propre au téléphone (`readMarkerDevice`). L'identifiant est
 * celui du dernier appareil qui a ouvert le dossier, remplacé à dessein : seul le téléphone ouvre son dossier, et un
 * dossier recopié d'un appareil à l'autre se corrige à la première ouverture. Le marqueur d'un dossier partagé entre
 * deux ordinateurs change de main à chaque ouverture sans dommage : l'ordinateur ne lit que celui du téléphone. Mode
 * d'emploi récrit s'il manque ou a changé. Rien en lecture seule.
 */
const ensureLayout = async (f: MemoryFolder): Promise<void> => {
  if (f.readOnly) return;
  const read = await f.readText(MARKER_FILE);
  const marker = read ?? markerText();
  const text = markerTextWithDevice(marker, deviceId()) ?? (read === null ? marker : null);
  if (text !== null) await f.writeText(MARKER_FILE, text);
  if ((await f.readText(README_FILE)) !== readmeText()) await f.writeText(README_FILE, readmeText());
};

/**
 * Met un dossier en service. Rend vrai si des réglages du dossier ont
 * remplacé ceux de l'appareil. Seule la lecture de `sessions/` est
 * indispensable : marqueur, réglages et sessions en attente, s'ils échouent,
 * sont dits, et l'ouverture continue ; une fiche qu'on ne peut lire laisse
 * sa session en lecture seule (`NOT_READ_RECORD_WARNING`). Un dossier d'une
 * disposition plus récente est ouvert en lecture seule (`guardedFolder`). Dossier
 * fermé ou remplacé pendant la lecture de son marqueur : il n'est pas ouvert.
 */
const attach = async (opened: MemoryFolder): Promise<boolean> => {
  lib.generation += 1;
  cancelCacheUpdate();
  const gen = lib.generation;
  const { folder: f, marker } = await guardedFolder(opened);
  if (gen !== lib.generation) return false;
  // Fiches pas écrites de l'ancien dossier : mises de côté, pour le report dans un dossier désigné (`carryUnwritten`).
  holdUnwritten();
  lib.folder = f;
  syncWatch.note(folderId(f), marker);
  sessionDraftStore.enterMemory(folderId(f));
  resetSessions();
  refreshFailed.clear();
  recordEdits.clear();
  setState({
    status: 'opening',
    folderKind: f.kind,
    folderLabel: f.label,
    memoryReadOnly: f.readOnly === true,
    reason: null,
    sessions: [],
    duplicates: [],
    otherTracks: [],
    unreadable: [],
    tooLarge: [],
    scanning: null,
    toUpdate: 0,
    error: null,
  });
  try {
    await ensureLayout(f);
  } catch (err) {
    reportError(`Marqueur du dossier non écrit : ${errorMessage(err, 'erreur inconnue')}`);
  }
  const settingsChanged = await syncSettingsSafely(f);
  noteSettingsGestures(settingsChanged);
  const jobs = await scan(f, gen);
  if (gen !== lib.generation) return settingsChanged;
  launchMark('liste-complete');
  setState({ status: 'ready' });
  // Programme Windows et téléphone : la corbeille perd ce qu'elle garde depuis plus de 30 jours, adopte les dépôts de
  // l'ordinateur, puis règle les sessions revenues d'elles-mêmes (corbeilles jumelles) ; sans effet ailleurs.
  void startTrash(f).then(settleReturnedTrash);
  // `sessions/` lu en entier : les brouillons faits dans cette mémoire, dont elle ne porte plus la session, sont jetés
  // (lot 234). Jamais avant (une session pas encore lue n'est pas une session supprimée), jamais ceux d'une autre
  // mémoire (un dossier désigné à l'instant ne porte pas encore les sessions recopiées), et aucun si le dossier est vide.
  if (lib.knownNames.size > 0) sessionDraftStore.keepOnly(folderId(f), lib.knownNames);
  // Le balayage d'abord : une session en attente déjà rangée, mais coupée avant sa fiche, est retrouvée
  // (`scanCompletion`, attendu par `addGpx`) au lieu d'être rangée une seconde fois sous un autre nom.
  // Le lieu des sessions, cherché en fond une fois les fiches faites (lot 215).
  void completeScan(f, gen, jobs).then(queuePlaces, (err) =>
    setState({ scanning: null, toUpdate: 0, error: `Lecture du dossier interrompue : ${errorMessage(err, 'erreur inconnue')}` })
  );
  await flushPending();
  return settingsChanged;
};

const detach = (status: 'needs-permission' | 'unavailable', label: string | null, reason: string | null): void => {
  lib.generation += 1;
  cancelCacheUpdate();
  // Accès perdu (« needs-permission ») ou dossier inutilisable : les fiches pas écrites attendent le dossier désigné ensuite.
  holdUnwritten();
  lib.folder = null;
  sessionDraftStore.enterMemory(null);
  resetSessions();
  forgetSettingsEntries();
  refreshFailed.clear();
  recordEdits.clear();
  setState({
    status,
    folderKind: null,
    folderLabel: label,
    memoryReadOnly: false,
    reason,
    sessions: [],
    duplicates: [],
    otherTracks: [],
    unreadable: [],
    tooLarge: [],
    scanning: null,
    toUpdate: 0,
    settingsFiles: [],
    settingsOffer: null,
  });
  void reloadTrash();
};

/**
 * Remise à zéro (lot 252) : la mémoire cesse tout ce qu'elle fait (balayage, résumés, écritures différées des fiches,
 * cache des fiches), comme si elle quittait son dossier, mais le dossier reste désigné et la liste affichée telle
 * quelle jusqu'au rechargement. Rend le dossier qu'elle tenait, `null` s'il n'y en avait aucun. Une remise à zéro
 * interrompue rouvre la mémoire (`openLibrary`).
 */
export const stopForReset = (): MemoryFolder | null => {
  const f = lib.folder;
  lib.generation += 1;
  cancelCacheUpdate();
  [...recordTimers.keys()].forEach(cancelRecordWrite);
  lib.folder = null;
  lib.publishPending = false;
  return f;
};

/**
 * Stockage de l'appareil illisible au démarrage (`storageStartupFailure`) : les réglages touchés valent par
 * défaut, en mémoire seulement. Dit dès l'interface affichée, et redit après l'ouverture de la mémoire, qui
 * efface les erreurs précédentes.
 */
const reportStorageStartupFailure = (): void => {
  const failure = storageStartupFailure();
  if (!failure) return;
  reportError(failure.all
    ? "Réglages de l'appareil illisibles au démarrage : les réglages par défaut valent jusqu'à la fermeture, et les changements faits d'ici là ne seront pas gardés. Relancez l'application"
    : "Une partie des réglages de l'appareil n'a pas pu être lue au démarrage : elle vaut par défaut jusqu'à la fermeture, et ses changements ne seront pas gardés. Relancez l'application");
};

/**
 * Ouvre la mémoire : le dossier choisi s'il est accessible, sinon celle du
 * navigateur. À lancer au démarrage, avant le premier rendu si possible : les
 * réglages repris du dossier sont alors en place pour les pages.
 */
export const openLibrary = (): Promise<void> => {
  // Première comparaison de l'appareil posée tout de suite, sur ses réglages d'avant : une mise à jour des pré-réglages,
  // faite au démarrage sans attendre une ouverture lente, y reste un geste au lieu de devenir la référence.
  if (readGestures() === null) noteSettingsGestures();
  lib.opening = (async () => {
    setState({ status: 'opening' });
    const access = await openMemoryFolder();
    launchMark('dossier-ouvert');
    if (access.state === 'ready') {
      const settingsChanged = await attach(access.folder);
      if (access.notice) reportError(access.notice);
      if (libraryUiStarted()) reportStorageStartupFailure();
      await applySettingsChange(settingsChanged);
      return;
    }
    detach(
      access.state,
      access.state === 'needs-permission' ? access.label : null,
      access.reason ?? null
    );
    await countPending();
  })().catch((err) => {
    detach('unavailable', null, errorMessage(err, 'Ouverture de la mémoire impossible.'));
  });
  return lib.opening;
};

/**
 * À appeler une fois l'interface affichée. `isBusy` dit si un rechargement
 * interromprait quelque chose (un enregistrement).
 */
export const startLibraryUi = (isBusy: () => boolean): void => {
  watchDeviceSettings(isBusy);
  reportStorageStartupFailure();
  // Un réglage que l'appareil refuse de garder vaut jusqu'à la fermeture : dit une fois par lancement.
  let storageFailureShown = false;
  jsonStore.subscribeFailure(() => {
    if (storageFailureShown) return;
    storageFailureShown = true;
    reportError('Stockage de l\'appareil plein ou bloqué : les derniers changements de réglages valent jusqu\'à la fermeture de l\'application, sans être gardés');
  });
  // Écritures différées vidées dès que l'application passe en arrière-plan ; au retour, le marqueur dit si une
  // synchronisation a changé la mémoire entre-temps.
  const flushAll = () => void flushWrites();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAll();
    else void checkSyncMarker();
  });
  // Application restée à l'écran pendant une synchronisation par le câble : le marqueur est aussi relu à rythme lent.
  stopMarkerPolling?.();
  stopMarkerPolling = pollWhileVisible(() => void checkSyncMarker(), {
    visible: () => document.visibilityState === 'visible',
    subscribe: (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
  });
  window.addEventListener('pagehide', flushAll);
};

/** Vrai si l'on peut désigner un vrai dossier comme mémoire (Chrome et Edge sur ordinateur). */
export const canChooseMemoryFolder = canChooseFolder;

/** Ce qu'a donné le choix d'un dossier : retenu, renoncé, refusé (avec un dossier conseillé ou non), ou une panne. */
export type FolderChoice =
  | { outcome: 'chosen'; label: string; placed: FolderPlacement }
  | { outcome: 'cancelled' }
  | RefusedChoice
  | { outcome: 'failed'; text: string };

/** Dossier refusé : la phrase entière, le dossier conseillé, et le refus lui-même s'il vient d'un essai d'écriture. */
type RefusedChoice = { outcome: 'refused'; text: string; advised: string | null; refusal?: FolderRefusal };

/** Ce qu'a donné la lecture d'un dossier avant de l'adopter (`inspectFolder`). */
export type FolderInspection =
  | { outcome: 'found'; folder: DesktopCandidate }
  | { outcome: 'cancelled' }
  | RefusedChoice
  | { outcome: 'failed'; text: string };

/** Publie pourquoi un dossier désigné n'a pas été pris (carte de la mémoire), et rend l'issue. */
const folderNotTaken = (err: unknown): RefusedChoice | { outcome: 'failed'; text: string } => {
  if (err instanceof FolderRefusedError) {
    setState({ message: null, error: err.message, advisedFolder: err.advised });
    return { outcome: 'refused', text: err.message, advised: err.advised, refusal: err.refusal ?? undefined };
  }
  const text = `Dossier inaccessible : ${errorMessage(err, 'erreur inconnue')}`;
  setState({ error: text });
  return { outcome: 'failed', text };
};

/**
 * Lit le dossier proposé, ou celui choisi dans la fenêtre de Windows, sans l'adopter ni rien y écrire (programme
 * Windows, premier lancement) ; `chooseFolder('candidate')` l'adopte. Un refus est aussi publié, comme par `chooseFolder`.
 */
export const inspectFolder = async (start: 'proposed' | 'documents'): Promise<FolderInspection> => {
  try {
    const folder = await inspectDesktopFolder(start);
    return folder ? { outcome: 'found', folder } : { outcome: 'cancelled' };
  } catch (err) {
    return folderNotTaken(err);
  }
};

/**
 * Dit où la mémoire a été mise quand ce n'est pas le dossier désigné lui-même (`Tracker` créé ou trouvé dedans), puis
 * `more` ; ce qu'une ouverture vient de publier (réglages repris du dossier) reste dit à la suite. Rien à dire, ou dossier
 * remplacé pendant son ouverture : le message en place n'est pas touché.
 */
const sayPlaced = ({ folder, placed }: ChosenFolder, more: string | null = null): void => {
  if (!lib.folder || folderId(lib.folder) !== folderId(folder)) return;
  const where = folder.kind === 'disk' ? folder.label : `le ${folder.label}`;
  const said = placed === 'asIs' ? null
    : `Dossier Tracker ${placed === 'created' ? 'créé' : 'trouvé'}. Vos sessions sont gardées dans ${where}.`;
  if (said === null && more === null) return;
  setState({ message: [said, more, libraryState().message].filter((text) => text !== null).join(' ') });
};

/**
 * Désigne un dossier comme mémoire, depuis un clic. Les sessions de la
 * mémoire du navigateur y sont recopiées ; les changements qu'on n'avait pas
 * pu écrire dans l'ancien dossier sont reportés dans le nouveau. Dans le programme Windows, `desktop` dit
 * comment le désigner : le dossier proposé (« Utiliser ce dossier »), ou la fenêtre de Windows ouverte sur Documents
 * ou sur le dossier retenu, ou celui que le dernier refus a conseillé ; la mémoire du navigateur du programme n'y est
 * pas recopiée. L'issue est aussi publiée (`message`, `error`, `advisedFolder`), pour la carte de la mémoire.
 */
export const chooseFolder = async (desktop: DesktopChoiceStart = 'window'): Promise<FolderChoice> => {
  let choice: ChosenFolder | null;
  try {
    choice = await chooseMemoryFolder(desktop);
  } catch (err) {
    return folderNotTaken(err);
  }
  // Renoncement : le refus d'avant et son conseil restent à l'écran.
  if (!choice) return { outcome: 'cancelled' };
  const picked = choice.folder;
  setState({ message: null, error: null });
  const previous = lib.folder;
  // Les saisies en attente partent dans l'ancienne mémoire avant qu'on la quitte.
  await flushWrites();
  const carried = takeUnwritten();
  const previousSessions = previous?.kind === 'browser' ? [...lib.all] : [];
  let settingsChanged: boolean;
  try {
    settingsChanged = await attach(picked);
  } catch (err) {
    const text = `Dossier inutilisable : ${errorMessage(err, 'erreur inconnue')}`;
    detach('unavailable', picked.label, text);
    await carryUnwritten(carried);
    return { outcome: 'failed', text };
  }

  // Dossier en lecture seule, ou remplacé pendant son ouverture : rien n'y entre, les sessions restent dans la mémoire du navigateur.
  const target = writableFolder();
  let copied = 0;
  if (previous && previousSessions.length > 0 && target && folderId(target) === folderId(picked)) {
    for (const session of previousSessions) {
      try {
        const text = await previous.readText(sessionPath(session.file));
        if (text === null) continue;
        const motion = await previous.readBytes(sessionPath(imuFileName(session.file)));
        const result = await addGpx(text, session.record.source, { ...await recordToCopy(previous, session), motion: motion ?? undefined });
        if (result.status === 'added') copied += 1;
      } catch (err) {
        reportError(`${session.file} non recopiée dans le dossier : ${errorMessage(err, 'erreur inconnue')}`);
      }
    }
  }
  sayPlaced(choice, copied > 0
    ? `${copied} session${copied > 1 ? 's' : ''} de la mémoire du navigateur recopiée${copied > 1 ? 's' : ''} dans le dossier.`
    : null);
  // Après la recopie : une session de la mémoire du navigateur que le dossier n'avait pas y est maintenant.
  await carryUnwritten(carried);
  await applySettingsChange(settingsChanged);
  return { outcome: 'chosen', label: picked.label, placed: choice.placed };
};

/** Redonne l'autorisation au dossier choisi, depuis un clic. */
export const reconnectFolder = async (): Promise<void> => {
  let choice: ChosenFolder | null;
  try {
    choice = await reconnectMemoryFolder();
  } catch (err) {
    if (err instanceof FolderRefusedError) {
      // Dossier retenu écarté (un sous-dossier d'une mémoire) : retour à la mémoire du navigateur. Au téléphone, le
      // dossier désigné à l'instant ne convient pas : l'état relu est celui d'avant.
      const carried = takeUnwritten();
      await openLibrary();
      setState({ error: err.message });
      await carryUnwritten(carried);
      return;
    }
    if (isDesktopApp()) {
      // Programme Windows : la carte suit l'état relu du dossier retenu (toujours introuvable, illisible, ou oublié).
      const carried = takeUnwritten();
      await openLibrary();
      await carryUnwritten(carried);
    } else if (!isNativeApp() && fileErrorCode(err) === 'NOT_FOUND') {
      // Navigateur : autorisation redonnée, mais le dossier `Tracker` a disparu du dossier désigné. L'état relu le dit et
      // offre d'en choisir un autre, au lieu d'une reconnexion qui échouerait à chaque fois.
      const carried = takeUnwritten();
      setState({ error: null });
      await openLibrary();
      await carryUnwritten(carried);
      return;
    }
    setState({ error: `Dossier inaccessible : ${errorMessage(err, 'erreur inconnue')}` });
    return;
  }
  if (!choice) {
    setState({ error: 'Autorisation refusée : le dossier reste inaccessible.' });
    return;
  }
  const f = choice.folder;
  setState({ message: null, error: null });
  // Sur le téléphone, le dossier est désigné de nouveau : les changements pas encore écrits y sont reportés,
  // même mis de côté quand l'accès a été perdu (`detach` en « needs-permission »).
  const carried = takeUnwritten();
  let settingsChanged = false;
  try {
    settingsChanged = await attach(f);
    sayPlaced(choice);
  } catch (err) {
    detach('unavailable', f.label, `Dossier inutilisable : ${errorMessage(err, 'erreur inconnue')}`);
  }
  await carryUnwritten(carried);
  await applySettingsChange(settingsChanged);
};

/** Oublie le dossier choisi et revient à la mémoire du navigateur, où sont reportés les changements pas encore écrits. */
export const switchToBrowserMemory = async (): Promise<void> => {
  await flushWrites();
  const carried = takeUnwritten();
  await forgetChosenFolder();
  await openLibrary();
  await carryUnwritten(carried);
};

/**
 * Relit le dossier mémoire sans le refermer (« Mettre à jour ») : sessions et
 * itinéraires copiés depuis un autre appareil, réglages plus récents (qui
 * rechargent la page, comme au lancement). La liste reste affichée pendant la
 * relecture ; les écritures en attente partent d'abord, celles qui avaient
 * échoué comprises, pour qu'une fiche modifiée ne soit pas remplacée par
 * celle du disque (une fiche toujours pas écrite garde sa version en mémoire,
 * et son erreur reste dite). Le compte rendu dit combien de sessions sont
 * apparues.
 */
export const refreshLibrary = (): Promise<void> => {
  if (lib.refreshing) return lib.refreshing;
  const scanned = (async () => {
    await lib.opening;
    const f = lib.folder;
    if (!f || libraryState().status !== 'ready') return null;
    setState({ refreshing: true, message: null, error: null });
    // Balayage en cours : ce qu'il n'a pas encore publié compte parmi les sessions d'avant.
    if (lib.publishPending) publish();
    const before = new Set(libraryState().sessions.map((s) => s.record.summary.startMs));
    // Une saisie faite à partir d'ici garde sa version en mémoire (`keptInMemory`).
    const editsBefore = lib.editCount;
    await flushWrites();
    lib.generation += 1;
    cancelCacheUpdate();
    const gen = lib.generation;
    // Relecture voulue : les résumés qu'on n'avait pas su refaire sont retentés.
    refreshFailed.clear();
    // Ce que dit le marqueur avant la relecture : une synchronisation que la relecture couvre ne la relance pas.
    const marker = await f.readText(MARKER_FILE).catch(() => undefined);
    if (marker !== undefined) syncWatch.note(folderId(f), marker);
    const settingsChanged = await syncSettingsSafely(f);
    noteSettingsGestures(settingsChanged);
    const jobs = await scan(f, gen, editsBefore);
    if (gen !== lib.generation) return null;
    setState({ revision: libraryState().revision + 1 });
    // Les dépôts de l'ordinateur arrivés depuis entrent dans la corbeille du téléphone.
    void startTrash(f, false);
    // Le balayage avant les sessions en attente, comme à l'ouverture (`attach`) ; son échec est dit plus bas.
    const completion = completeScan(f, gen, jobs);
    completion.catch(() => undefined);
    await flushPending();
    return { gen, completion, before, settingsChanged };
  })();
  // Les écritures (enregistrement, import) attendent la lecture du dossier, pas le calcul des fiches.
  lib.opening = scanned.then(() => undefined, () => undefined);
  lib.refreshing = scanned
    .then(async (read) => {
      if (!read) return;
      await read.completion;
      if (read.gen !== lib.generation) return;
      queuePlaces();
      // Sessions et itinéraires revenus (restaurés sur l'autre appareil) : leur jumeau quitte la corbeille.
      void settleReturnedTrash();
      const after = new Set(libraryState().sessions.map((s) => s.record.summary.startMs));
      setState({ message: describeRefresh(read.before, after) });
      await applySettingsChange(read.settingsChanged);
    })
    .catch((err: unknown) => {
      setState({ scanning: null, toUpdate: 0, error: `Relecture du dossier impossible : ${errorMessage(err, 'erreur inconnue')}` });
    })
    .finally(() => {
      lib.refreshing = null;
      setState({ refreshing: false });
    });
  return lib.refreshing;
};

/**
 * Relit la mémoire après une écriture faite dans son dossier sans passer par elle (synchronisation, « Restaurer »). Une
 * relecture déjà en cours a pu lister le dossier avant cette écriture : elle s'attend, puis une autre part (lot 309).
 * Jamais appelée depuis la relecture elle-même, qui s'attendrait.
 */
export const rereadLibrary = async (): Promise<void> => {
  if (lib.refreshing) await lib.refreshing;
  await refreshLibrary();
};

/**
 * Juste avant que l'application se ferme (touche retour, croix du programme Windows ; lot 232) : écrit tout de suite
 * ce qui attendait son délai (fiches, réglages, cache, brouillons des analyses et itinéraire en cours gardés sur l'appareil),
 * attend les écritures de fiche déjà en vol, puis celles du stockage de l'appareil. Ne lève pas : un échec est déjà
 * dit, et la fermeture continue.
 */
export const flushBeforeExit = async (): Promise<void> => {
  try {
    sessionDraftStore.flush();
    routeDraftStore.flush();
  } catch {
    // Un brouillon non écrit ne retient pas la fermeture.
  }
  await flushWrites().catch(() => undefined);
  await settleRecordWrites();
  await settleStoredWrites();
};

/**
 * Dossier mémoire en service, une fois l'ouverture en cours terminée ; `null`
 * s'il n'y en a aucun d'accessible. Pour ce qui se range à côté des sessions :
 * les itinéraires (`useRouteLibrary`).
 */
export const currentMemoryFolder = async (): Promise<MemoryFolder | null> => {
  await lib.opening;
  return lib.folder;
};
