import { sessionPath } from '../../library/folderLayout';
import { DAMAGED_RECORD_WARNING, FUTURE_RECORD_WARNING, isBlankRecordText } from '../../library/recordText';
import {
  applyRecordPatch, carryRecordEdits, completeRecord, isOtherTrack, isWritableRecord, parseRecordParts, parseRecordWithRaw, recordFileName, sameJson,
  serializeRecord, type LibrarySession, type RecordPatch, type SessionRecord,
} from '../../library/record';
import { addRecordEdits, conflictLabels, mergeChangedRecord, sameStamp, withEditTimes } from '../../library/recordMerge';
import { missingEdits, watchIntervalEdits, type CarriedEdits } from '../../library/sessionEdits';
import { ANALYSIS_SUMMARY_FIELDS } from '../../library/summarySeals';
import { summarizeGpxOptions } from '../../library/summarizeGpx';
import { withSummary, type AnalyzedGpx } from '../../library/summaryOptions';
import { runInWorker } from '../../library/trackWorkerClient';
import type { FileStat, MemoryFolder } from '../../platform/memoryFolder';
import type { IntervalSeries } from '../../recording/intervalTimer';
import { errorMessage } from '../../core/basics';
import { libraryState, reportError } from './store';
import {
  cacheDirty, dateChange, findSession, heldStamp, holdStamp, hydrateSession, lib, rememberUnreadable,
  removing, replaceSession, unreadableOf, unwritten,
} from './memory';
import {
  MAX_SUMMARY_RETRIES, refreshFailed, sessionSummarySettings, summaryInputsChanged, summaryOutdatedTest, withSealedAnalysis,
} from './summarySettings';

/**
 * Écritures des fiches (lot 113) : différées et regroupées, une à la fois par fiche, fondues avec le disque si le
 * fichier a changé depuis sa lecture (`library/recordMerge.ts`) ; résumé refait après un changement de réglage
 * de la session, et saisies reportées dans un nouveau dossier.
 */

const RECORD_WRITE_DELAY_MS = 800;

export const recordTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Écritures en cours, par fiche. */
export const writing = new Map<string, number>();

/**
 * Ce qui a changé ici dans chaque fiche depuis sa dernière écriture (`library/recordMerge.ts`) : c'est tout ce
 * qu'on y garde contre le disque. Vidé à l'écriture réussie et au changement de dossier.
 */
export const recordEdits = new Map<string, Map<string, unknown>>();

const NO_EDITS: ReadonlyMap<string, unknown> = new Map();

/**
 * Vrai si la mémoire a de quoi écrire dans cette fiche : écriture différée, en cours, ou en échec. Tant que c'est vrai,
 * ni le cache ni une relecture ne croient le disque sur elle.
 */
export const isWritePending = (file: string): boolean => recordTimers.has(file) || writing.has(file) || unwritten.has(file);

/**
 * À appeler à tout changement de fiche fait par l'application, d'où qu'il vienne : ce qui a changé, pour l'écriture, et
 * sa date (`dateChange`), pour qu'une relecture en cours garde la version en mémoire (lot 309).
 */
export const noteRecordEdits = (file: string, before: SessionRecord, after: SessionRecord): void => {
  dateChange(file);
  const edits = recordEdits.get(file) ?? new Map<string, unknown>();
  addRecordEdits(edits, before, after);
  if (edits.size > 0) recordEdits.set(file, edits);
};

/**
 * Écrit le texte d'une fiche et retient sa taille et sa date. Date illisible : plus de tampon, et la fiche
 * sera relue avant sa prochaine écriture.
 */
export const writeRecordFile = async (f: MemoryFolder, file: string, text: string): Promise<void> => {
  const path = sessionPath(recordFileName(file));
  await f.writeText(path, text);
  const stamp = await f.stat(path).catch(() => null);
  if (lib.folder !== f) return;
  holdStamp(file, stamp);
};

/**
 * Juste avant d'écrire une fiche : si son fichier a changé depuis qu'on l'a lu, il est relu et fondu avec
 * ce qui a été changé ici (`mergeChangedRecord`), silencieusement, sauf si un même champ a changé des deux
 * côtés. Rend `write` s'il reste à écrire la session en mémoire ; `same` si le disque a déjà tout ;
 * `stop` si rien n'est à écrire : relu illisible ou d'une version plus récente, la session passe en lecture seule, dit
 * par son avertissement. Une fiche disparue s'écrit, comme avant. Une lecture qui lève remonte : rien n'est écrit à l'aveugle.
 */
const reconcileWithDisk = async (f: MemoryFolder, file: string): Promise<'write' | 'same' | 'stop'> => {
  const path = sessionPath(recordFileName(file));
  let seen: FileStat | null = null;
  let statFailed = false;
  try {
    seen = await f.stat(path);
  } catch {
    statFailed = true;
  }
  if (!statFailed && seen === null) return 'write';
  if (sameStamp(heldStamp(file), seen)) return 'write';
  const text = await f.readText(path);
  if (lib.folder !== f || removing.has(file)) return 'stop';
  if (text === null || isBlankRecordText(text)) return 'write';
  const current = findSession(file);
  if (!current || current.readOnly || current.partial) return 'stop';
  const quiet = libraryState().scanning !== null;
  // Lue à l'instant : une relecture qui tenait la session d'avant (`held` de `scan`) ne la remet pas.
  dateChange(file);
  const parsed = parseRecordWithRaw(text);
  if (!parsed || !isWritableRecord(parsed.parts)) {
    const warning = parsed ? FUTURE_RECORD_WARNING : DAMAGED_RECORD_WARNING;
    const record = parsed ? { ...parsed.parts, summary: parsed.parts.summary ?? current.record.summary, gpx: file } : current.record;
    replaceSession({ ...current, record, readOnly: true, warning }, quiet);
    if (recordEdits.delete(file)) reportError(`Changements de ${file} non enregistrés. ${warning}`);
    return 'stop';
  }
  rememberUnreadable(f, file, parsed.unreadable);
  holdStamp(file, seen);
  const { record, conflicts } = mergeChangedRecord(parsed.parts, current.record, recordEdits.get(file) ?? NO_EDITS);
  if (!sameJson(record, current.record)) replaceSession({ ...current, record }, quiet);
  if (conflicts.length > 0) {
    reportError(`${file} a aussi changé sur un autre appareil (${conflictLabels(conflicts).join(', ')}) : la saisie la plus récente est gardée`);
  }
  // Réglages changés sur le disque, ou résumé d'un calcul plus récent gardé : la session est peut-être à refaire. Dans le
  // second cas, ce calcul-ci ne le remplacerait jamais : pas de nouvel essai avant la prochaine ouverture.
  if (summaryOutdatedTest()(record)) {
    const diskAhead = parsed.parts.summary !== null && parsed.parts.summary.calcVersion > current.record.summary.calcVersion;
    if (diskAhead) refreshFailed.add(file);
    else lib.onOutdated();
  }
  if (!sameJson(record, parsed.parts)) return 'write';
  recordEdits.delete(file);
  return 'same';
};

/**
 * Une écriture de fiche : voir `writeRecordNow`. Ce qui a été changé ici n'est oublié qu'une fois écrit ;
 * ce qui est changé pendant l'écriture reste à écrire.
 */
const writeRecordOnce = async (f: MemoryFolder, file: string): Promise<boolean> => {
  let session: LibrarySession | undefined;
  try {
    await hydrateSession(f, file);
    session = findSession(file);
    if (lib.folder !== f) return false;
    if (!session || session.readOnly) {
      // Fiche devenue impossible à écrire (version plus récente, illisible) : l'avertissement de la session le dit.
      unwritten.delete(file);
      return false;
    }
    if (removing.has(file) || session.partial) return false;
    const disk = await reconcileWithDisk(f, file);
    session = findSession(file);
    if (lib.folder !== f) return false;
    if (!session || session.readOnly) {
      unwritten.delete(file);
      return false;
    }
    if (removing.has(file) || session.partial) return false;
    if (disk === 'stop') return false;
    if (disk === 'same') {
      unwritten.delete(file);
      return true;
    }
    const edits = recordEdits.get(file);
    recordEdits.delete(file);
    try {
      await writeRecordFile(f, file, serializeRecord(session.record, unreadableOf(f, file)));
    } catch (err) {
      // Pas écrit : ce qui a été changé ici compte encore, avec ce qui a pu s'y ajouter entre-temps. Sur un même chemin, la
      // valeur d'avant la plus ancienne reste (`edits` en dernier), comme dans `addRecordEdits` : sinon un faux conflit.
      if (edits) recordEdits.set(file, new Map([...(recordEdits.get(file) ?? []), ...edits]));
      throw err;
    }
    if (lib.folder === f) unwritten.delete(file);
    return true;
  } catch (err) {
    // Écriture d'un dossier quitté entre-temps (son nom n'y désigne plus la même fiche) : rien n'est retenté
    // dans le nouveau, mais les saisies y sont reportées (`carryUnwritten`).
    if (lib.folder !== f) {
      if (session && !session.readOnly) void carryUnwritten([session]);
      return false;
    }
    unwritten.add(file);
    reportError(`Fiche de ${file} non enregistrée : ${errorMessage(err, 'erreur inconnue')}`);
    return false;
  } finally {
    // Fichier récrit, ou fiche qui n'entre plus dans le cache : son entrée est à refaire.
    cacheDirty.add(file);
  }
};

/** Dernière écriture demandée pour chaque fiche : une à la fois, chacune relit ce que la précédente a écrit. */
const writeQueue = new Map<string, Promise<boolean>>();

/**
 * Écrit la fiche telle qu'elle est en mémoire, fondue d'abord avec le disque si son fichier a changé
 * (`reconcileWithDisk`). Une fiche allégée est d'abord relue en entier : on n'écrit jamais une fiche
 * privée de son altitude, de ses voies ou de ses sauts. Rend vrai si la fiche est écrite (ou que le disque
 * l'a déjà) ; un échec est dit en clair.
 */
export const writeRecordNow = (file: string): Promise<boolean> => {
  recordTimers.delete(file);
  const f = lib.folder;
  if (!f || removing.has(file)) return Promise.resolve(false);
  if (!findSession(file)) {
    // Plus de session à écrire : rien à retenter.
    unwritten.delete(file);
    return Promise.resolve(false);
  }
  writing.set(file, (writing.get(file) ?? 0) + 1);
  const once = () => writeRecordOnce(f, file);
  const run: Promise<boolean> = (writeQueue.get(file) ?? Promise.resolve(true)).then(once, once).finally(() => {
    const left = (writing.get(file) ?? 1) - 1;
    if (left > 0) writing.set(file, left);
    else writing.delete(file);
    if (writeQueue.get(file) === run) writeQueue.delete(file);
  });
  writeQueue.set(file, run);
  return run;
};

/**
 * Attend la fin de toutes les écritures de fiche lancées, celles déjà en vol comprises, que `flushWrites`
 * n'attend pas, et celles qui s'y enchaînent pendant l'attente (lot 232). Ne lève pas : un échec est déjà dit.
 */
export const settleRecordWrites = async (): Promise<void> => {
  while (writeQueue.size > 0) await Promise.all([...writeQueue.values()].map((run) => run.catch(() => false)));
};

export const scheduleRecordWrite = (file: string): void => {
  const timer = recordTimers.get(file);
  if (timer !== undefined) clearTimeout(timer);
  recordTimers.set(file, setTimeout(() => void writeRecordNow(file), RECORD_WRITE_DELAY_MS));
};

export const cancelRecordWrite = (file: string): void => {
  const timer = recordTimers.get(file);
  if (timer !== undefined) clearTimeout(timer);
  recordTimers.delete(file);
};

/**
 * Avant d'effacer une copie qui a complété cette fiche (session en attente, journal de l'enregistreur, corbeille) : vrai
 * si le disque a tout ce que la mémoire en tient, ce qui restait à écrire l'étant tout de suite. Se lit sur l'écriture,
 * pas sur ce que la copie vient d'apporter : à un second essai après un échec, la fiche est déjà complète en mémoire,
 * rien ne lui manque plus, et rien n'est pourtant écrit (lot 338). Faux si l'écriture échoue : la copie reste. Une
 * session en lecture seule ne s'écrit plus et n'a donc rien en attente : c'est son fichier qui répond (`heldOnDisk`).
 */
export const ensureRecordWritten = async (file: string): Promise<boolean> => {
  if (isWritePending(file)) {
    cancelRecordWrite(file);
    return writeRecordNow(file);
  }
  const session = findSession(file);
  return !session?.readOnly || heldOnDisk(session);
};

/**
 * Vrai si la fiche du disque se lit et a déjà tout ce que `session` porte. Passée en lecture seule parce que sa fiche
 * est devenue illisible (`reconcileWithDisk`), une session garde en mémoire ce qu'elle venait de recevoir et qui n'a pas
 * pu être écrit : faux alors, à chaque essai. Une fiche d'une version plus récente et entière rend vrai.
 */
export const heldOnDisk = async (session: LibrarySession): Promise<boolean> => {
  const text = await lib.folder?.readText(sessionPath(recordFileName(session.file))).catch(() => null) ?? null;
  const parts = text === null || isBlankRecordText(text) ? null : parseRecordParts(text);
  if (!parts) return false;
  const onDisk: SessionRecord = { ...parts, summary: parts.summary ?? session.record.summary };
  return completeRecord(onDisk, session.record).record === onDisk;
};

/**
 * Résumé recalculé avec les réglages de la fiche, pris après la lecture du
 * GPX : un second changement fait pendant ce temps n'est pas recouvert par un
 * résumé calculé avant lui. La fiche est relue en entier d'abord : l'altitude
 * du terrain entre dans le dénivelé. Le calcul se fait hors du fil de l'affichage (worker des traces,
 * en ligne sans worker, mêmes chiffres, comme la file des résumés) : une donnée du calcul changée pendant
 * qu'il tourne le fait refaire (au plus `MAX_SUMMARY_RETRIES` fois), et la fiche est reprise telle qu'elle est
 * au retour, pour que les saisies faites entre-temps (nom, notes) ne soient pas écrasées.
 */
export const resummarize = async (file: string): Promise<void> => {
  const f = lib.folder;
  if (!f || !findSession(file)) return;
  try {
    const text = await f.readText(sessionPath(file));
    await hydrateSession(f, file);
    let session = findSession(file);
    if (text === null || !session || session.readOnly || session.partial || lib.folder !== f) return;
    let analyzed: AnalyzedGpx | null = null;
    for (let attempt = 0; ; attempt++) {
      analyzed = await runInWorker('summarize', text, summarizeGpxOptions(session.record, sessionSummarySettings(session.record)));
      // Pendant le calcul : dossier quitté, session supprimée, passée en lecture seule ou changée de réglages.
      const now = findSession(file);
      if (lib.folder !== f || !now || now.readOnly || now.partial) return;
      const changed = summaryInputsChanged(session.record, now.record);
      session = now;
      if (!changed || attempt >= MAX_SUMMARY_RETRIES) break;
    }
    if (!analyzed || removing.has(file)) return;
    const record = withSummary(session.record, analyzed.summary);
    noteRecordEdits(file, session.record, record);
    replaceSession({ ...session, record });
    scheduleRecordWrite(file);
  } catch {
    // Trace ou fiche illisible : le résumé précédent reste affiché.
  }
};

/**
 * Le changement `patch` sur la fiche d'une session qui s'écrit : la liste suit, le fichier est écrit un instant plus
 * tard, le résumé refait s'il le faut. Rend vrai si quelque chose a changé.
 */
export const writeRecordPatch = (session: LibrarySession, patch: RecordPatch): boolean => {
  const { file } = session;
  const { record: applied, resummarize: stale } = applyRecordPatch(session.record, patch);
  const patched = ANALYSIS_SUMMARY_FIELDS.some((field) => patch[field] !== undefined) ? withSealedAnalysis(applied) : applied;
  if (patched === session.record) return false;
  const record = withEditTimes(session.record, patched, Date.now());
  noteRecordEdits(file, session.record, record);
  replaceSession({ ...session, record });
  scheduleRecordWrite(file);
  if (stale) void resummarize(file);
  return true;
};

/**
 * Reporte sur la session `to` ce que l'utilisateur a saisi sur `from` et qui lui manque (`missingEdits`), avant que
 * `from` ne parte : deux sessions de la même sortie, l'une de la montre, l'autre du téléphone (lot 341). Vrai si la fiche
 * de `to` est écrite et qu'il ne lui manque plus rien de `from`, saisie faite pendant l'écriture comprise ; faux sinon,
 * et `from` doit rester : un nouvel essai reprend où celui-ci s'est arrêté. L'appelant s'assure avant qu'aucune des deux
 * n'a de brouillon. `intervals` : les répétitions du fichier de la montre, pas encore bornées à une trace (élément 355) ; la
 * fiche de `from` n'en a que ce qui tombe dans la sienne. `gear` : comme `missingEdits`.
 */
export const carrySessionEdits = (from: string, to: string, intervals: IntervalSeries[] = [], gear = false): Promise<boolean> =>
  carryEdits(() => {
    const record = findSession(from)?.record;
    return record && intervals.length > 0 ? { ...record, intervals } : record;
  }, to, gear);

/** Donne à la session `to` les répétitions du fichier de la montre qui tombent dans sa trace, si elle n'en a aucune ; rend comme `carrySessionEdits`. */
export const carryIntervals = (intervals: IntervalSeries[], to: string): Promise<boolean> => carryEdits(() => watchIntervalEdits(intervals), to);

/** Le report commun ; `editsNow` est relu après l'écriture, `undefined` : sa session est partie. */
const carryEdits = async (editsNow: () => CarriedEdits | undefined, to: string, gear = false): Promise<boolean> => {
  const source = editsNow();
  const target = findSession(to);
  if (!source || !target) return false;
  const patch = missingEdits(target.record, source, Date.now(), { gear });
  if (patch) {
    if (target.readOnly) return false;
    writeRecordPatch(target, patch);
  }
  // Même sans rien à reporter : un essai d'avant a pu compléter la fiche en mémoire sans pouvoir l'écrire.
  if (!(await ensureRecordWritten(to))) return false;
  const [sourceNow, targetNow] = [editsNow(), findSession(to)];
  return sourceNow !== undefined && targetNow !== undefined && missingEdits(targetNow.record, sourceNow, Date.now(), { gear }) === null;
};

/**
 * Au changement de dossier (décision du 01/11) : les saisies des fiches qu'on n'avait pas pu écrire
 * dans l'ancien (`carried`) sont reportées sur la même session du nouveau, retrouvée par le début de
 * trace (`carryRecordEdits`), puis écrites. Une session absente du nouveau dossier, ou dont la fiche ne
 * s'y écrit pas (lecture seule), est dite. Sans dossier ouvert (accès refusé, dossier inutilisable),
 * elles restent de côté pour le prochain (`heldUnwritten`).
 */
export const carryUnwritten = async (carried: readonly LibrarySession[]): Promise<void> => {
  if (carried.length === 0) return;
  if (!lib.folder) {
    lib.heldUnwritten = [...carried, ...lib.heldUnwritten];
    return;
  }
  // Les GPX sans fiche du nouveau dossier n'entrent dans la liste qu'une fois leur fiche créée.
  if (lib.scanCompletion) await lib.scanCompletion.then(() => undefined, () => undefined);
  const missed: string[] = [];
  for (const old of carried) {
    // La même trace, pas une autre du même instant (la montre à côté du téléphone, lot 389).
    const target = lib.all.find((s) => s.record.summary.startMs === old.record.summary.startMs && !isOtherTrack(s.record, old.record));
    if (!target || target.readOnly) {
      missed.push(old.file);
      continue;
    }
    const { record, resummarize: stale } = carryRecordEdits(target.record, old.record);
    if (record === target.record) continue;
    noteRecordEdits(target.file, target.record, record);
    replaceSession({ ...target, record });
    scheduleRecordWrite(target.file);
    if (stale) void resummarize(target.file);
  }
  if (missed.length > 0) {
    reportError(`Changements non reportés dans le nouveau dossier, la session n'y est pas ou sa fiche ne s'y écrit pas : ${missed.join(', ')}`);
  }
};
