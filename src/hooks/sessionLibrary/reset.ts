import { STORAGE_KEYS } from '../../core/storageKeys';
import { settingsPath } from '../../library/folderLayout';
import {
  FOLDER_CLOSED_REFUSAL, RESET_RUNNING_REFUSAL, eraseAppFiles, eraseKeyPlan, factoryKeyPlan, forgetSyncId, memoryResetTargets,
  readMemoryListings, resetInterruptedText, type EraseCounts, type EraseResult,
} from '../../library/resetPlan';
import { clearDeviceFiles } from '../../platform/appReset';
import { holdComputerWrites } from '../../platform/computerLink';
import { plainError } from '../../platform/errorText';
import { browserMemoryCopy, isFolderDesignated, type MemoryFolder } from '../../platform/memoryFolder';
import { isDesktopApp } from '../../platform/runtime';
import {
  jsonStore, removeStoredKeys, resumeWrites, settleStoredWrites, storedKeys, suspendWrites,
} from '../../platform/storage';
import { editsAfterFactoryReset, readLocalSettingsEdits } from '../../settings/settingsMerge';
import { routeDraftStore } from '../routeDraftStore';
import { sessionDraftStore } from '../sessionDraftStore';
import { libraryState, setState } from './store';
import { lib, writableFolder } from './memory';
import { flushWrites, ownSettingsFileNames, resumeSettingsWrites, stopSettingsWrites } from './deviceSettings';
import { openLibrary, stopForReset } from './lifecycle';
import { settleRecordWrites } from './recordWrites';
import { restartSettingsGestures } from './summarySettings';
import { watchTracesSettled } from './watchTraces';

/**
 * Remise à zéro (Réglages › Mémoire, lot 252) : « Réglages d'usine » et « Tout supprimer ». Ce que chacun efface est
 * décidé par `library/resetPlan.ts` ; ici, l'ordre des gestes. Avant tout effacement, plus rien ne s'écrit
 * (`suspendWrites`) : ce qui tourne encore dans la page réécrirait derrière. Les deux finissent par recharger
 * l'application sur le Profil. Le dossier mémoire reste désigné.
 */

/** Progression de « Tout supprimer » : fichiers du dossier effacés sur leur nombre. */
export interface ResetProgress {
  done: number;
  total: number;
}

/** Vrai dès qu'une remise à zéro commence : une seconde, d'où qu'elle vienne, est refusée jusqu'au rechargement. */
let resetRunning = false;

/** Garde des écritures de l'ordinateur pendant « Tout supprimer » au téléphone, renouvelée toutes les 30 s. */
const COMPUTER_HOLD_MS = 120_000;
const COMPUTER_HOLD_RENEW_MS = 30_000;

/** Recharge l'application à l'adresse `path`, comme à son ouverture. */
const reloadAt = (path: string): void => window.location.replace(path);

/** Ce que « Tout supprimer » effacera, compté dans le dossier à l'instant (la liste publiée, s'il ne se lit pas). */
export const countErasable = async (): Promise<EraseCounts> => {
  await lib.opening;
  const state = libraryState();
  const counts: EraseCounts = { sessions: state.sessions.length, pending: state.pendingCount, routes: 0 };
  const f = lib.folder;
  if (!f) return counts;
  try {
    const targets = memoryResetTargets(await readMemoryListings(f));
    return { ...counts, sessions: targets.sessions, routes: targets.routes, trash: targets.trash };
  } catch {
    return counts;
  }
};

/** Écritures en attente parties avant la remise à zéro : brouillons de session, fiches, réglages, cache des fiches. */
const flushBeforeReset = async (): Promise<void> => {
  try {
    sessionDraftStore.flush();
    routeDraftStore.flush();
  } catch {
    // Un brouillon non écrit n'arrête pas la remise à zéro.
  }
  await flushWrites().catch(() => undefined);
  await settleRecordWrites();
};

/**
 * « Réglages d'usine » : les écritures en attente partent d'abord, puis l'instant des réglages est posé à maintenant
 * (jamais retiré : l'appareil se croirait neuf et reprendrait de lui-même le fichier d'un autre), les réglages sont
 * remis à leur défaut, la comparaison des résumés repart d'eux sans rien faire refaire, et le fichier de réglages de
 * cet appareil quitte le dossier ; ceux des autres appareils restent (le bandeau les proposera, sans les prendre
 * d'office). Un échec sur ce fichier n'arrête rien : il est réécrit au lancement depuis les réglages d'usine. Puis
 * l'application se recharge sur le Profil.
 */
export const factoryReset = async (): Promise<string | null> => {
  if (resetRunning) return RESET_RUNNING_REFUSAL;
  resetRunning = true;
  await lib.opening;
  await flushBeforeReset();
  stopSettingsWrites();
  const now = Date.now();
  const plan = factoryKeyPlan(now);
  // Avant d'effacer : le matériel et les séances des autres appareils ne reviendront pas d'eux-mêmes (lot 361), et ceux
  // d'ici ne sont pas retirés chez eux ; le profil, qui reste, garde ses dates.
  jsonStore.write(STORAGE_KEYS.settingsEdits, editsAfterFactoryReset(readLocalSettingsEdits(jsonStore.read<unknown>(STORAGE_KEYS.settingsEdits)), now));
  for (const [key, value] of Object.entries(plan.write)) jsonStore.write(key, value);
  restartSettingsGestures();
  suspendWrites();
  await settleStoredWrites();
  await removeStoredKeys(plan.remove);
  const f = writableFolder();
  if (f) {
    try {
      for (const name of await ownSettingsFileNames(f)) await f.remove(settingsPath(name));
    } catch {
      // Laissé : réécrit au lancement, avec les réglages d'usine.
    }
  }
  reloadAt('/');
  return null;
};

/**
 * « Tout supprimer » : la mémoire s'arrête, le marqueur de chaque dossier perd son identifiant de synchronisation
 * (`forgetSyncId`, avant la suspension des écritures), puis le dossier perd les fichiers de l'application (la mémoire
 * du navigateur aussi quand un dossier du PC est désigné, ou dans le programme Windows : elle en garde une copie, ou
 * les essais d'avant le dossier du disque), puis les fichiers de l'appareil hors du dossier, puis les clés de
 * l'appareil ; l'application se recharge comme à sa première ouverture. Un échec dans le dossier arrête tout, sans
 * rien toucher d'autre : les écritures reprennent, la mémoire est relue, et le compte rendu est rendu (et dit dans la
 * carte de la mémoire). `onProgress` suit l'effacement du dossier.
 */
export const eraseEverything = async (onProgress: (progress: ResetProgress) => void = () => undefined): Promise<string | null> => {
  if (resetRunning) return RESET_RUNNING_REFUSAL;
  resetRunning = true;
  await lib.opening;
  // Dossier désigné mais pas ouvert : ses sessions resteraient, et reviendraient au lancement suivant.
  if (lib.folder === null && await isFolderDesignated()) {
    resetRunning = false;
    return FOLDER_CLOSED_REFUSAL;
  }
  // Au téléphone, l'ordinateur relié sans fil n'écrit plus rien dans le dossier (son serveur ne passe pas par la
  // suspension des écritures) : une garde bornée, renouvelée pendant l'effacement, levée à la fin ou sur un échec.
  await holdComputerWrites(COMPUTER_HOLD_MS);
  let heldAt = Date.now();
  const progress = (done: number, total: number): void => {
    onProgress({ done, total });
    if (Date.now() - heldAt > COMPUTER_HOLD_RENEW_MS) {
      heldAt = Date.now();
      void holdComputerWrites(COMPUTER_HOLD_MS);
    }
  };
  await flushBeforeReset();
  stopSettingsWrites();
  const folder = stopForReset();
  // Dossier du PC choisi, ou programme Windows (dossier retenu ou non) : la mémoire du navigateur, gardée à part, part aussi.
  const copy = folder?.kind === 'picked' || isDesktopApp() ? await browserMemoryCopy() : null;
  const folders = [folder, copy].filter((f): f is MemoryFolder => f !== null);
  /** Arrêt sur un échec du dossier : les écritures reprennent, la mémoire est relue, le compte rendu est dit. */
  const interrupt = async (result: EraseResult): Promise<string> => {
    await holdComputerWrites(0);
    resumeWrites();
    resumeSettingsWrites();
    resetRunning = false;
    await openLibrary();
    const message = resetInterruptedText(result, plainError(result.error, 'le dossier ne répond pas'));
    setState({ error: message });
    return message;
  };
  // Le marqueur perd son identifiant tant qu'on peut encore écrire ; s'il ne se réécrit pas, rien n'est effacé.
  for (const f of folders) {
    try {
      await forgetSyncId(f);
    } catch (error) {
      return interrupt({ sessionsDone: 0, sessionsTotal: 0, error });
    }
  }
  suspendWrites();
  // Une trace de la montre en train de s'écrire ne doit pas se poser derrière le listage de `montre/` (lot 296).
  await watchTracesSettled();
  for (const f of folders) {
    const result = await eraseAppFiles(f, progress);
    if (result.error !== null) return interrupt(result);
  }
  await clearDeviceFiles();
  // Une écriture partie avant la suspension ne doit pas reposer une clé derrière son retrait.
  await settleStoredWrites();
  await removeStoredKeys(eraseKeyPlan(await storedKeys()));
  // Dossier vidé, marqueur sans identifiant : l'ordinateur peut y écrire de nouveau, comme dans un dossier neuf.
  await holdComputerWrites(0);
  reloadAt('/');
  return null;
};
