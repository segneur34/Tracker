import { sessionPath } from '../../library/folderLayout';
import { isBlankRecordText, recordToKeep } from '../../library/recordText';
import {
  imuFileName, leavesWith, mergeLightRecord, parseRecordWithRaw, recordFileName, type LibrarySession,
  type RecordPatch, type RecordUnreadable, type SessionRecord,
} from '../../library/record';
import { READ_ONLY_MEMORY_MESSAGE, type MemoryFolder } from '../../platform/memoryFolder';
import { afterBoth, errorMessage } from '../../core/basics';
import { reportError, setState } from './store';
import {
  cacheDirty, dropSessions, findSession, hasSessionMotion, holdStamp, hydrateSession, isServedFolder, lib,
  noteFile, publish, rememberUnreadable, removing, unreadableOf, unwritten,
} from './memory';
import { cancelRecordWrite, recordEdits, recordTimers, writeRecordNow, writeRecordPatch } from './recordWrites';
import { scheduleCacheUpdate } from './cache';
import type { AddOptions } from './addSession';
import { spreadLearnedPlace } from './placeQueue';
import { sessionDraftStore } from '../sessionDraftStore';
import { stashSession, trashFolderOf } from './trash';

/**
 * Une session de la mémoire (lot 113) : son GPX, sa fiche entière, ses capteurs, le changement de sa fiche et sa
 * suppression ; sa fiche à recopier dans un autre dossier.
 */

/** Contenu du GPX d'une session, `null` s'il n'est pas lisible. */
export const readSessionGpx = async (file: string): Promise<string | null> => {
  await lib.opening;
  return lib.folder ? lib.folder.readText(sessionPath(file)) : null;
};

/**
 * Relit en entier la fiche d'une session tirée du cache allégé : altitude du
 * terrain, voies et sauts rangés. Sans effet sur une fiche déjà entière ; un
 * échec est dit, et la session reste partielle.
 */
export const loadFullSession = async (file: string): Promise<void> => {
  await lib.opening;
  const f = lib.folder;
  if (!f) return;
  try {
    await hydrateSession(f, file);
    // Déjà relue par le balayage de fond, pas encore publiée : l'analyse la voit entière tout de suite.
    if (lib.publishPending) publish();
  } catch (err) {
    reportError(`Fiche de ${file} non relue : ${errorMessage(err, 'erreur inconnue')}`);
  }
};

/**
 * GPX d'une session à ouvrir dans une analyse, `null` s'il n'est pas
 * lisible. Sa fiche est relue en entier (`loadFullSession`) en même temps que
 * le GPX, mais rendue comme si elle l'était avant (`afterBoth`) : la trace
 * n'existe qu'une fois l'altitude, les voies et les sauts rangés connus, et
 * l'analyse ne les redemande pas.
 */
export const loadSessionGpx = (file: string): Promise<string | null> => afterBoth(loadFullSession(file), readSessionGpx(file));

/**
 * GPX d'une session, tel que rangé, et sa fiche entière, avec ses champs illisibles à la lecture ; `null` si le GPX n'est
 * pas lisible. Rien n'en reste en mémoire et la liste n'est pas publiée, à la différence de `loadSessionGpx` : un calcul
 * de fond lit ainsi toutes les sorties une à une.
 */
export const readSessionWithRecord = async (
  file: string
): Promise<{ gpx: string; record: SessionRecord; unreadable: RecordUnreadable | undefined } | null> => {
  await lib.opening;
  const f = lib.folder;
  const session = findSession(file);
  if (!f || !session) return null;
  const gpx = await f.readText(sessionPath(file));
  return gpx === null ? null : { gpx, ...await fullRecordIn(f, session) };
};

/**
 * GPX complet d'une session, pour « Télécharger la session » : le GPX, sa fiche entière (`readSessionWithRecord`) et ses
 * capteurs (`library/sessionBundle.ts`). `null` si le GPX n'est pas lisible.
 */
export const readSessionExport = async (
  file: string
): Promise<{ gpx: string; record: SessionRecord; unreadable: RecordUnreadable | undefined; motion: Uint8Array | null } | null> => {
  const read = await readSessionWithRecord(file);
  return read && { ...read, motion: await readSessionMotion(file) };
};

/** Capteurs d'une session (`.imu`), `null` si elle n'en a pas ou hors de la mémoire. */
export const readSessionMotion = async (file: string): Promise<Uint8Array | null> => {
  await lib.opening;
  return lib.folder && hasSessionMotion(file) ? lib.folder.readBytes(sessionPath(imuFileName(file))) : null;
};

/**
 * Modifie la fiche d'une session (`applyRecordPatch`) : support, activité,
 * nom, notes, réglages d'analyse, pumping et puissance. La liste suit tout de
 * suite ; le fichier est écrit un instant plus tard, et le résumé recalculé
 * si le changement le demande. Chaque champ saisi changé est daté de maintenant (`withEditTimes`) : la
 * synchronisation y lit quelle saisie est la plus récente. Les chiffres posés par l'analyse sont scellés pour les
 * réglages de la fiche (`withSealedAnalysis`).
 */
export const updateSessionRecord = (file: string, patch: RecordPatch): void => {
  const session = findSession(file);
  if (!session || session.readOnly || !writeRecordPatch(session, patch)) return;
  // Lieu corrigé (lot 215) : il vaut pour les sessions parties du même endroit, et renomme celles du même nom tout près (lot 246).
  if (patch.place?.source === 'user') spreadLearnedPlace(file, session.record.place);
};

/**
 * Supprime une session : son GPX, sa fiche et ses capteurs, ainsi que les copies de la même
 * sortie sous un autre nom (`leavesWith`), qui sans cela prendraient sa place dans la liste. Elles quittent
 * la liste avant les suppressions sur le disque, et restent dans `removing` jusqu'à la fin :
 * un recalcul de fond qui les traite ne les y remet pas (E-B4, 27/10). Dans le programme Windows, tout cela est
 * d'abord recopié dans la corbeille (`stashSession`), qui le garde 30 jours ; si la copie échoue, rien n'est retiré.
 * `alone` : ce fichier seul, les autres sessions du même instant restent (celle de la montre à côté de celle du téléphone,
 * `watchDuplicates.ts`).
 */
export const removeSession = async (file: string, { alone = false } = {}): Promise<void> => {
  const f = lib.folder;
  const session = findSession(file);
  if (!f || !session) return;
  if (f.readOnly) {
    setState({ error: READ_ONLY_MEMORY_MESSAGE });
    return;
  }
  // La trace de la montre cachée par l'enregistrement du même instant part avec lui ; sinon, l'autre trace reste et reparaît.
  const files = alone ? [file] : lib.all
    .filter((s) => s.record.summary.startMs === session.record.summary.startMs && leavesWith(s.record, session.record)).map((s) => s.file);
  // Programme Windows : une copie part d'abord à la corbeille ; si elle échoue, rien n'est retiré.
  const trash = trashFolderOf(f);
  if (trash) {
    const ordered = [file, ...files.filter((name) => name !== file)];
    const paths = ordered.flatMap((name) => [sessionPath(name), sessionPath(recordFileName(name)), sessionPath(imuFileName(name))]);
    // Une saisie pas encore écrite part avec la session : la corbeille garde la fiche telle qu'on la voyait.
    for (const name of ordered) {
      if (recordTimers.has(name) || unwritten.has(name)) await writeRecordNow(name);
    }
    try {
      await stashSession(trash, session, paths, sessionPath(file));
    } catch (err) {
      setState({ error: `Suppression impossible : ${errorMessage(err, 'erreur inconnue')}` });
      return;
    }
    if (lib.folder !== f) return;
  }
  for (const name of files) {
    removing.add(name);
    cancelRecordWrite(name);
    unwritten.delete(name);
  }
  dropSessions(files);
  publish();
  // Chaque fichier effacé est noté aussitôt : une relecture qui l'avait listé ne le fait pas revenir (lot 309), et un GPX
  // qui n'a pas pu l'être revient à la suivante.
  const erase = async (name: string): Promise<void> => {
    await f.remove(sessionPath(name));
    if (isServedFolder(f)) noteFile(name, false);
  };
  try {
    for (const name of files) {
      // Le GPX d'abord : il fait l'identité. Un échec ensuite laisse une fiche ou des capteurs orphelins,
      // ignorés, et non un GPX sans fiche qui reviendrait, sans ses notes, au lancement suivant.
      await erase(name);
      // GPX effacé : la session ne reviendra pas, son brouillon gardé sur l'appareil ne servirait plus (lot 234). Un GPX resté le garde.
      sessionDraftStore.forget([name]);
      await erase(recordFileName(name));
      await erase(imuFileName(name));
      rememberUnreadable(f, name, undefined);
      holdStamp(name, null);
      recordEdits.delete(name);
    }
  } catch (err) {
    setState({ error: `Suppression incomplète : ${errorMessage(err, 'erreur inconnue')}` });
  } finally {
    for (const name of files) removing.delete(name);
  }
  // Dossier quitté pendant la suppression : la liste est celle d'un autre, qui peut avoir une session de même nom.
  if (!isServedFolder(f)) return;
  dropSessions(files);
  publish();
  for (const name of files) cacheDirty.add(name);
  scheduleCacheUpdate(f);
};

/**
 * Fiche entière d'une session de la mémoire `f`, pour la recopier ailleurs :
 * une fiche allégée est complétée par celle du disque. Avec ses champs
 * illisibles à la lecture (`RecordUnreadable`), à réécrire tels quels.
 */
const fullRecordIn = async (
  f: MemoryFolder, session: LibrarySession
): Promise<{ record: SessionRecord; unreadable: RecordUnreadable | undefined }> => {
  if (!session.partial) return { record: session.record, unreadable: unreadableOf(f, session.file) };
  const text = await f.readText(sessionPath(recordFileName(session.file)));
  const parsed = text === null ? null : parseRecordWithRaw(text);
  const summary = parsed?.parts.summary;
  return parsed && summary
    ? { record: mergeLightRecord({ ...parsed.parts, summary }, session.record), unreadable: parsed.unreadable }
    : { record: session.record, unreadable: undefined };
};

/**
 * Fiche d'une session de la mémoire `f` à recopier dans une autre : entière (`fullRecordIn`), sauf celle
 * d'une session en lecture seule, relue sur le disque et rangée telle quelle si on ne sait pas la
 * réécrire (version plus récente, illisible : `keepRecordText`).
 */
export const recordToCopy = async (f: MemoryFolder, session: LibrarySession): Promise<Pick<AddOptions, 'record' | 'unreadable' | 'keepRecordText'>> => {
  if (!session.readOnly) return fullRecordIn(f, session);
  const text = await f.readText(sessionPath(recordFileName(session.file)));
  if (text === null || isBlankRecordText(text)) return { record: null };
  const parsed = parseRecordWithRaw(text);
  const keepRecordText = recordToKeep(text, parsed);
  return keepRecordText ? { record: null, keepRecordText } : { record: parsed?.parts ?? null, unreadable: parsed?.unreadable };
};
