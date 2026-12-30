import { holdsTrack, parseGpx } from '../../core/gpxParser';
import { decodeImuHeader } from '../../core/imuFile';
import { pruneImuFile } from '../../core/imuPrune';
import { keepsWholeCaptureForPumping } from '../../core/pumping';
import { pruneSurfImu } from '../../surfing/imuPrune';
import { getSportProfile, sportTreatment } from '../../core/sportProfiles';
import type { SportType } from '../../core/types';
import { sessionPath } from '../../library/folderLayout';
import { uniqueSessionFileName } from '../../library/naming';
import type { NewRecordOptions } from '../../library/newRecord';
import { isBlankRecordText, type KeptRecordText } from '../../library/recordText';
import { exceedsListedSize, MAX_LISTED_FILE_MB } from '../../library/reconcile';
import {
  completeRecord, imuFileName, isGpxFileName, readAnalysis, recordFileName, serializeRecord, type LibrarySession, type RecordUnreadable,
  type SessionAnalysis, type SessionRecord, type SessionSource,
} from '../../library/record';
import { surfRides } from '../../library/summary';
import { summarizeGpxOptions } from '../../library/summarizeGpx';
import { summaryOptions, withSummary, type AnalyzedGpx } from '../../library/summaryOptions';
import { isTrackJobTimeout, runInWorker } from '../../library/trackWorkerClient';
import { pendingFolder, type MemoryFolder } from '../../platform/memoryFolder';
import { sessionFileName } from '../../recording/session';
import { effectivePumping } from '../../settings/storedSettings';
import { errorMessage } from '../../core/basics';
import { setState } from './store';
import {
  endArrival, findSession, findSessionAt, hasSessionMotion, hydrateSession, isServedFolder, lib, noteFile,
  rememberUnreadable, removing, replaceSession, startArrival, writableFolder,
} from './memory';
import { activityOfSession, activitySummarySettings, newRecord, recordFor, sessionSummarySettings } from './summarySettings';
import { noteRecordEdits, resummarize, scheduleRecordWrite, writeRecordFile } from './recordWrites';
import { queuePlaces } from './placeQueue';
import { forgetTrashEntries, recordOptionsFromText, trashCopyOf } from './trash';

/**
 * Entrée d'une session dans la mémoire (lot 113) : son GPX, sa fiche et ses capteurs, ou ce qui manque à une
 * session déjà là ; mise en attente d'un dossier pour un enregistrement.
 */

/**
 * GPX dont l'écriture dans le dossier en attente est en cours (`addGpx`) : la reprise des
 * temporaires (`planPendingTemps`) ne touche pas aux leurs.
 */
export const pendingWriting = new Set<string>();

export const countPending = async (): Promise<void> => {
  const pending = pendingFolder();
  if (!pending) return;
  try {
    const files = await pending.list('');
    setState({ pendingCount: files.filter((e) => e.kind === 'file' && isGpxFileName(e.name)).length });
  } catch {
    // Dossier privé illisible : le compte précédent reste affiché.
  }
};

export type AddStatus = 'added' | 'duplicate' | 'pending' | 'unsaved' | 'invalid';

export interface AddResult {
  status: AddStatus;
  /** Nom du GPX dans la mémoire : la session ajoutée, ou celle qui existait déjà. */
  file: string | null;
  message?: string;
  /** Session déjà présente, qui n'avait pas ses capteurs : ceux apportés lui ont été ajoutés. */
  motionAdded?: boolean;
  /** Session déjà présente dont la fiche a reçu ce qui lui manquait (`completeRecord`). */
  recordCompleted?: boolean;
  /** Session déjà présente, à compléter, dont la fiche du disque n'a pas pu être relue : rien n'y est ajouté. */
  recordNotRead?: boolean;
  /**
   * Session déjà présente en lecture seule (fiche non lue, illisible, d'une version plus récente), à qui
   * la fiche apportée donnerait quelque chose : rien n'y est ajouté.
   */
  recordReadOnly?: boolean;
  /** Import refusé (`invalid`) : son GPX dépasse `MAX_LISTED_FILE_BYTES`, `message` le dit (lot 239). */
  tooLarge?: boolean;
  /** Import refusé (`invalid`) : son résumé a passé le délai du calcul de fond, `message` le dit (lot 245). */
  timedOut?: boolean;
}

/** Ce qu'une session apporte en entrant dans la mémoire : sa fiche (`NewRecordOptions`), et comment la ranger. */
export interface AddOptions extends NewRecordOptions {
  /** Support imposé ; absent : celui de la fiche importée, sinon deviné ; `null` : aucun (session à classer). */
  sport?: SportType | null;
  /** Champs illisibles de la fiche apportée à sa lecture, réécrits tels quels (`parseRecordWithRaw`). */
  unreadable?: RecordUnreadable;
  /** Fiche qui accompagne le GPX mais qu'on ne sait pas réécrire : rangée telle quelle (`KeptRecordText`). */
  keepRecordText?: KeptRecordText;
  /**
   * Interne à `addGpx` : la corbeille du programme Windows a déjà été consultée pour cette session, et ce sont les
   * entrées à en retirer une fois la session rangée (sa fiche ou ses capteurs en ont été repris).
   */
  fromTrash?: readonly string[];
  /**
   * L'appelant efface sa copie (journal, session en attente) une fois la session dite rangée (lot 389) : elle n'est
   * « déjà là » que si une session du même instant tient tous ses points (`holdsTrack`). Une autre trace partie à la même
   * seconde (la montre) ne suffit pas : celle-ci est alors rangée à côté, rien de ce qui est là n'étant écrasé. Absent :
   * le début fait foi, comme pour un import, dont le fichier reste à l'utilisateur.
   */
  lastCopy?: boolean;
  /**
   * Session en attente à ranger dans ce dossier-là (`flushPending`) : s'il n'est plus en service, ou plus en écriture,
   * elle reste où elle est (`unsaved`), et le rangement du dossier suivant s'en charge.
   */
  into?: MemoryFolder;
}

/**
 * Capteurs d'un enregistrement à leur entrée dans la mémoire : élagués autour
 * des vols si le calcul de la session mesure les sauts, autour des glisses en
 * surf (vols sur foil, vagues sinon, au seuil de la fiche ou de l'activité)
 * si son profil le demande (`pump.pruneCapture`), sinon gardés entiers. En
 * voile sur foil, Pumping coché (fiche, sinon activité), gardés entiers aussi :
 * le pumping se mesure sur tout le vol (décision du 28/10).
 * Une capture qui mesurait la cadence (déjà écrite dans le GPX) est gardée
 * entière tant que la mesure se règle (`cadence.keepCapture`) ; ensuite, sans
 * sauts mesurés, elle n'est pas rangée (`null`).
 * En cas d'échec, la capture complète : on ne perd jamais de mesure par erreur.
 */
const prunedMotion = async (
  motion: Uint8Array, sport: SportType | null, text: string, analysis?: SessionAnalysis | null, activityId?: string | null
): Promise<Uint8Array | null> => {
  if (!sport) return motion;
  const profile = getSportProfile(sport);
  try {
    const setup = decodeImuHeader(motion)?.setup;
    if (setup?.cadence && profile.cadence) {
      if (profile.cadence.keepCapture) return motion;
      if (setup.jumps === false) return null;
    }
    if (profile.surf) {
      if (!profile.pump?.pruneCapture) return motion;
      const rides = surfRides(parseGpx(text).rawPoints, sport, summaryOptions(sport, analysis, activitySummarySettings(activityId)(sport)));
      return rides ? await pruneSurfImu(motion, rides, profile.pump.pruneMarginS, profile.pump.captureBreakS) : motion;
    }
    if (sportTreatment(sport) === 'voile') {
      const activity = activityOfSession(sport, activityId);
      const foil = analysis?.foil ?? setup?.foil ?? false;
      const pumping = analysis?.pumping ?? effectivePumping(activity) ?? false;
      if (keepsWholeCaptureForPumping(profile.pump, foil, pumping)) return motion;
    }
    const detection = profile.jumps?.detection;
    return detection ? await pruneImuFile(motion, detection) : motion;
  } catch {
    return motion;
  }
};

/**
 * GPX de la session de la mémoire qui tient déjà cette trace (`AddOptions.lastCopy`), partie à `startMs` ; `null` sans
 * elle. Un GPX qui manque ou ne se lit pas ne prouve rien : la trace sera rangée à côté, au pire en double, jamais perdue.
 * `mislabeled` : dite « import » alors qu'elle a exactement ces points, ceux de l'enregistrement (lot 391).
 */
const fileHolding = async (startMs: number, text: string): Promise<{ file: string; mislabeled: boolean } | null> => {
  for (const { file, record } of lib.all.filter((s) => s.record.summary.startMs === startMs)) {
    const filed = await lib.folder?.readText(sessionPath(file)).catch(() => null) ?? null;
    if (filed !== null && findSession(file) && holdsTrack(filed, text)) {
      return { file, mislabeled: record.source === 'import' && holdsTrack(text, filed) };
    }
  }
  return null;
};

/** Noms pris dans `sessions/` par l'application : connus, ou en cours de retrait. */
const takenNames = (): string[] => [...lib.knownNames, ...removing];

/**
 * Fichiers que la mémoire ne connaît pas encore et que la session `name` écraserait : la synchronisation a pu copier,
 * depuis la dernière lecture du dossier, une session du même instant, donc du même nom.
 */
const unlistedNames = async (f: MemoryFolder, name: string): Promise<string[]> => {
  const found: string[] = [];
  for (;;) {
    const gpx = uniqueSessionFileName(name, [...takenNames(), ...found]);
    const before = found.length;
    for (const one of [gpx, recordFileName(gpx), imuFileName(gpx)]) {
      if (await f.stat(sessionPath(one)).catch(() => null)) found.push(one);
    }
    if (found.length === before) return found;
  }
};

/** Range un GPX dans la mémoire, avec sa fiche. */
export const addGpx = async (text: string, source: SessionSource, options: AddOptions): Promise<AddResult> => {
  const kept = options.keepRecordText;
  // Fiche qui dit le calcul, les réglages et l'activité du résumé : celle qui accompagne le GPX, même gardée telle quelle.
  const from = options.record ?? kept?.parts ?? null;
  // GPX importé trop gros (tiré d'un FIT compris) : rangé, il disparaîtrait de la liste au lancement suivant. Le GPX
  // seul est mesuré, sans les capteurs ni la fiche d'un paquet ; un enregistrement n'est jamais refusé pour sa taille
  // (repris de Gtracker, lot 239).
  if (source === 'import' && exceedsListedSize(text)) {
    return { status: 'invalid', file: null, tooLarge: true, message: `il dépasse ${MAX_LISTED_FILE_MB} Mo` };
  }
  let analyzed: AnalyzedGpx | null;
  try {
    const sport = options.sport !== undefined ? options.sport : from?.sport ?? undefined;
    // Test guidé et séances du compteur d'un enregistrement : le résumé en tient compte (VO2max du fractionné, lot 263).
    // Fiche neuve avec ses réglages (sens des vagues saisi sur la montre, lot 247) : le résumé les lit déjà.
    const newAnalysis = !from && options.analysis ? readAnalysis({ ...options.analysis }) : null;
    const fields = options.test || options.intervals?.length || newAnalysis
      ? {
        ...from,
        ...(options.test ? { test: options.test } : {}),
        ...(options.intervals?.length ? { intervals: options.intervals } : {}),
        ...(newAnalysis ? { analysis: newAnalysis } : {}),
      }
      : from;
    // Hors du fil de l'affichage (lot 161) : « Rangement… » se peint et la page répond pendant le calcul. Réglages lus
    // avant l'envoi ; le GPX seul part, jamais les capteurs ; mêmes chiffres et mêmes erreurs qu'en ligne (`runTrackJob`).
    analyzed = await runInWorker('summarize', text, summarizeGpxOptions({ ...fields, sport }, sessionSummarySettings(from, options.activityId ?? from?.activityId)));
  } catch (err) {
    // Résumé arrêté au bout du délai du calcul de fond (lot 245) : un import est refusé, mais un enregistrement n'est
    // jamais dit illisible pour cela. L'erreur remonte, le journal ou la session en attente sont gardés et retentés.
    if (isTrackJobTimeout(err)) {
      if (source === 'enregistrement') throw err;
      return { status: 'invalid', file: null, timedOut: true, message: errorMessage(err, 'GPX illisible.') };
    }
    return { status: 'invalid', file: null, message: errorMessage(err, 'GPX illisible.') };
  }
  if (!analyzed) return { status: 'invalid', file: null, message: 'Pas assez de points horodatés.' };

  const startMs = analyzed.summary.startMs;
  let holder = options.lastCopy ? await fileHolding(startMs, text) : null;
  // Prise dans la liste une fois toute lecture finie : une saisie faite entre-temps y est.
  const alreadyHere = (): LibrarySession | undefined =>
    (!options.lastCopy ? findSessionAt(startMs) : holder === null ? undefined : findSession(holder.file));
  let existing = alreadyHere();
  // Première lecture du dossier en cours : sa session n'est peut-être pas encore publiée, on l'attend (aucune attente sinon).
  if (!existing && lib.scanCompletion) {
    await lib.scanCompletion.then(() => undefined, () => undefined);
    if (options.lastCopy) holder = await fileHolding(startMs, text);
    existing = alreadyHere();
  }
  // Fiche qui accompagne la session, à défaut celle de l'enregistrement (activité, foil, séances, repères,
  // test) : une session déjà là en reçoit ce qui lui manque. Application tuée entre le GPX et sa fiche : le
  // balayage a donné à la session une fiche neuve, que l'enregistrement repris (journal, attente) complète.
  // Une fiche gardée telle quelle (`keepRecordText`) ne complète rien.
  const incoming = !existing || kept
    ? null
    : options.record ?? (source === 'enregistrement' ? recordFor(existing.file, analyzed, source, options) : null);
  // Fiche du cache allégé : relue en entier, pour ne pas croire absents ses sauts, ses voies ou son altitude.
  if (existing?.partial && incoming && lib.folder) {
    await hydrateSession(lib.folder, existing.file).catch(() => undefined);
    existing = findSession(existing.file) ?? existing;
  }
  if (existing) {
    // Fiche du disque toujours pas relue : rien n'est complété, et c'est dit (`recordNotRead`).
    const recordNotRead = incoming !== null && existing.partial === true;
    // Session en lecture seule (fiche non lue, illisible, d'une version plus récente) à qui la fiche apportée
    // donnerait quelque chose : rien n'y est ajouté, et c'est dit (`recordReadOnly`).
    const recordReadOnly = incoming !== null && existing.readOnly && !existing.partial
      && completeRecord(existing.record, incoming).record !== existing.record;
    // Session entrée sans sa fiche complète (GPX importé seul) : celle de la copie lui donne ce qui
    // lui manque, sans rien écraser ; de même ses capteurs, s'ils ne sont pas encore là.
    let recordCompleted = false;
    if (incoming && !existing.readOnly && !existing.partial) {
      const { record: completed, resummarize: stale } = completeRecord(existing.record, incoming);
      // Fiche refaite par le balayage sans savoir d'où venait la trace : l'enregistrement repris le prouve (lot 391).
      const record: SessionRecord = holder?.mislabeled ? { ...completed, source: 'enregistrement' } : completed;
      if (record !== existing.record) {
        noteRecordEdits(existing.file, existing.record, record);
        replaceSession({ ...existing, record });
        scheduleRecordWrite(existing.file);
        recordCompleted = true;
        if (stale) void resummarize(existing.file);
      }
    }
    const duplicate: AddResult = {
      status: 'duplicate', file: existing.file, recordCompleted, ...(recordNotRead ? { recordNotRead } : {}), ...(recordReadOnly ? { recordReadOnly } : {}),
    };
    const f = writableFolder();
    if (!options.motion || !f || hasSessionMotion(existing.file)) return duplicate;
    const motion = source === 'enregistrement'
      ? await prunedMotion(options.motion, analyzed.sport, text, existing.record.analysis, existing.record.activityId)
      : options.motion;
    if (!motion) return duplicate;
    await f.writeBytes(sessionPath(imuFileName(existing.file)), motion);
    if (isServedFolder(f)) noteFile(imuFileName(existing.file), true);
    // Publiée de nouveau : une analyse ouverte sur elle relit `hasSessionMotion` (onglets « sauts » et « pumping »).
    const withMotion = findSession(existing.file);
    if (withMotion) replaceSession({ ...withMotion });
    return { ...duplicate, motionAdded: true };
  }

  const f = writableFolder();
  if (options.into && (!f || !isServedFolder(options.into))) return { status: 'unsaved', file: null };
  const name = sessionFileName(startMs, analyzed.sport);
  if (!f) {
    // Seul un enregistrement attend un dossier ; un import sans dossier est refusé (décision du 27/10).
    const pending = source === 'enregistrement' ? pendingFolder() : null;
    if (!pending) return { status: 'unsaved', file: null };
    // Les capteurs, puis la fiche, avant le GPX : un GPX en attente a toujours les siens complets à côté de lui.
    // La fiche garde ce que le GPX ne dit pas (activité, foil, séances, repères, test), repris au rangement.
    pendingWriting.add(name);
    try {
      if (options.motion) await pending.writeBytes(imuFileName(name), options.motion);
      await pending.writeText(recordFileName(name), serializeRecord(recordFor(name, analyzed, source, options), options.record ? options.unreadable : undefined));
      await pending.writeText(name, text);
    } finally {
      pendingWriting.delete(name);
    }
    await countPending();
    return { status: 'pending', file: null };
  }

  // Programme Windows (lot 217, 3a) : la session revient alors qu'elle est dans la corbeille de l'ordinateur. Arrivée
  // sans sa fiche, elle reprend celle de son entrée la plus récente, comme une restauration ; sans ses capteurs, ceux
  // de l'entrée. Ce n'est qu'une fois la session rangée que l'entrée quitte la corbeille : aucune fiche qui n'existait
  // que là n'est perdue. Une fiche apportée par l'import prime : toutes ses entrées partent, comme avant.
  // Mais aucune entrée ne part si l'import n'a pas tous les points de sa trace : elle en serait la seule copie (lot 391).
  // Rangée à côté d'une autre trace du même instant : la corbeille, qui ne connaît que l'instant, peut tenir l'une ou
  // l'autre ; elle n'est ni lue ni vidée.
  let trashDrop: readonly string[] = options.fromTrash ?? [];
  if (options.fromTrash === undefined && !findSessionAt(startMs)) {
    const copy = await trashCopyOf(startMs, text, options.lastCopy);
    if (copy !== null && copy !== 'unreadable') {
      const bringsRecord = options.record != null || kept !== undefined;
      const takeRecord = !bringsRecord && copy.recordText !== null && !isBlankRecordText(copy.recordText);
      const takeMotion = !options.motion && copy.motion !== null;
      // Sans fiche apportée, seule l'entrée reprise part : une plus ancienne de la même session reste dans la corbeille.
      const drop = bringsRecord ? copy.heldDirs : copy.heldDirs.filter((dir) => dir === copy.dir);
      if (takeRecord || takeMotion) {
        return addGpx(text, source, {
          ...options,
          ...(takeRecord ? recordOptionsFromText(copy.recordText) : {}),
          ...(takeMotion && copy.motion ? { motion: copy.motion } : {}),
          fromTrash: drop,
        });
      }
      trashDrop = drop;
    }
  }

  // Un nom en cours de retrait n'est pas repris : la session n'entrerait pas dans la liste (`replaceSession`).
  // Un fichier arrivé sous ce nom sans être listé non plus, import compris (lot 391) : il serait écrasé.
  const gpx = uniqueSessionFileName(name, [...await unlistedNames(f, name), ...takenNames()]);
  // Dossier quitté pendant l'écriture : ce qui y est rangé n'est ni un nom ni une session du suivant.
  const note = (names: readonly string[], present: boolean): void => {
    if (isServedFolder(f)) for (const n of names) noteFile(n, present);
  };
  // Dite en route et son nom réservé avant la première écriture (lot 309) : une relecture qui liste entre le GPX et sa
  // fiche n'en crée pas une neuve, et aucune autre arrivée ne prend ce nom.
  const names = [gpx, recordFileName(gpx)];
  /** Fichiers que cet ajout crée : absents du disque juste avant qu'il les écrive. */
  const created: string[] = [];
  /** Fichiers arrivés sous ces noms sans avoir été listés (autre appareil, copie à chaud), ou dont on ne sait rien. */
  const foreign: string[] = [];
  const create = async (name: string, write: (path: string) => Promise<void>): Promise<void> => {
    const path = sessionPath(name);
    const before = await f.stat(path).catch(() => undefined);
    (before === null ? created : foreign).push(name);
    await write(path);
  };
  startArrival(f, gpx);
  try {
    let record: SessionRecord;
    try {
      note(names, true);
      // Fiche gardée telle quelle : la session la montre lue (version plus récente) ou sur une fiche neuve (illisible).
      record = kept
        ? kept.parts ? withSummary({ ...kept.parts, gpx, sport: analyzed.sport }, analyzed.summary) : newRecord(gpx, analyzed, source)
        : recordFor(gpx, analyzed, source, options);
      // Un enregistrement est élagué en entrant ; un dossier importé est rangé tel quel.
      const motion = options.motion && source === 'enregistrement'
        ? await prunedMotion(options.motion, analyzed.sport, text, from?.analysis, options.activityId ?? from?.activityId)
        : options.motion;
      if (motion) names.push(imuFileName(gpx));
      const recordText = kept ? kept.text : serializeRecord(record, options.record ? options.unreadable : undefined);
      await create(gpx, (path) => f.writeText(path, text));
      await create(recordFileName(gpx), () => writeRecordFile(f, gpx, recordText));
      if (motion) await create(imuFileName(gpx), (path) => f.writeBytes(path, motion));
    } catch (err) {
      // Rangée à moitié, la session reparaîtrait sans sa fiche ou ses capteurs, et un nouvel essai ferait un doublon :
      // ce que l'ajout a créé est retiré, écriture coupée comprise, et l'appelant garde de quoi recommencer (journal de
      // l'enregistreur, fichiers choisis). Un fichier qui était déjà là reste, et son nom reste pris : la mémoire le
      // croyait libre, mais il peut être la seule copie d'une session.
      for (const n of created) await f.remove(sessionPath(n)).catch(() => undefined);
      note(names.filter((n) => !foreign.includes(n)), false);
      throw err;
    }
    note(names, true);
    rememberUnreadable(f, gpx, options.record && !kept ? options.unreadable : undefined);
    if (isServedFolder(f)) replaceSession({ file: gpx, record, readOnly: kept !== undefined, warning: kept?.warning ?? null });
  } finally {
    endArrival(f, gpx);
  }
  // Son lieu, cherché en fond (lot 215).
  queuePlaces();
  // Revenue dans la mémoire, fiche et capteurs repris : ses entrées de corbeille (programme Windows) partent, pour ne
  // pas la montrer deux fois.
  void forgetTrashEntries(trashDrop);
  return { status: 'added', file: gpx };
};
