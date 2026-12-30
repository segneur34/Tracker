import type { SessionMark } from '../../core/sessionMarks';
import { isTrashPath } from '../../library/trash';
import type { SportType } from '../../core/types';
import type { HeartDevice } from '../../core/watchHeartRate';
import { describeImport, type ImportReport } from '../../library/importReport';
import { importRecordChoice } from '../../library/importEntry';
import { fitToGpx, isFitActivity, type FitConversion } from '../../library/fitToGpx';
import { isBlankGpxText, isFitFileName, isGpxFileName } from '../../library/record';
import { MAX_LISTED_FILE_BYTES, MAX_LISTED_FILE_MB } from '../../library/reconcile';
import { unbundleSessionGpx } from '../../library/sessionBundle';
import { readPickedBytes, readPickedFile } from '../../platform/files';
import { pickFolderToImport, type ImportEntry } from '../../platform/memoryFolder';
import type { IntervalSeries } from '../../recording/intervalTimer';
import type { SessionTest } from '../../recording/fitnessTest';
import type { SpeedAccuracy } from '../../recording/nativeLog';
import { errorMessage } from '../../core/basics';
import { libraryState, reportError, setState, type LibraryState } from './store';
import { findSessionAt, hasSessionMotion, lib } from './memory';
import type { WatchSession } from '../../library/watchActivities';
import { intervalsWithin, watchDirectionSettings } from '../../library/sessionEdits';
import { scheduleCacheUpdate } from './cache';
import { addGpx, type AddResult } from './addSession';
import { ensureRecordWritten } from './recordWrites';

/**
 * Import de sessions et rangement d'un enregistrement (lot 113) : GPX ou FIT choisis, dossier mémoire entier, session
 * qui vient d'être enregistrée.
 */

/**
 * Range une session qui vient d'être enregistrée, avec les séances du
 * compteur faites pendant elle, ses repères (`marks`), ses capteurs (`motion`, le contenu du
 * `.imu`), le foil de son activité (`foil`, `null` hors voile et surf) son test guidé (`test`) et la précision de sa vitesse
 * (`speedAccuracy`, en voile), avec l'appareil qui a donné sa FC s'il est marqué (`hrDevice`, lot 341). Rend son nom dans la mémoire et, en clair, l'endroit où elle se
 * trouve. Ne lève d'erreur que si l'écriture échoue : l'enregistreur garde
 * alors son journal. Une session mise en attente faute de dossier y attend
 * avec ses capteurs et sa fiche (activité, foil, séances, repères, test),
 * rangées avec elle dès qu'un dossier est là (`flushPending`). Une autre trace
 * partie à la même seconde (la montre) n'est pas elle : la session est rangée
 * à côté (`AddOptions.lastCopy`, lot 389). Une session
 * déjà dans la mémoire (fiche coupée par un arrêt de l'application) reçoit
 * de l'enregistrement ce qui manque à sa fiche (`completeRecord`), écrite
 * avant de rendre la main ; en échec, une erreur, même à un second essai où
 * plus rien ne lui manque en mémoire (`ensureRecordWritten`). `kept` : faux si la
 * session n'a été rangée nulle part (ni mémoire ni attente), seulement rendue pour être téléchargée. Une session
 * refusée pour son contenu lève une erreur marquée `refused: true` : un nouvel essai n'y changerait rien,
 * contrairement à une écriture en échec (lot 232, journaux mis de côté).
 */
export const saveRecordedSession = async (
  text: string,
  sport: SportType | null,
  activityId: string | null,
  intervals: IntervalSeries[] = [],
  motion: Uint8Array | null = null,
  marks: SessionMark[] = [],
  foil: boolean | null = null,
  test: SessionTest | null = null,
  speedAccuracy: SpeedAccuracy | null = null,
  hrDevice: HeartDevice | null = null
): Promise<{ file: string | null; location: string; kept: boolean }> => {
  await lib.opening;
  const result = await addGpx(text, 'enregistrement', {
    // Calcul inconnu (journal sans en-tête) : rien de deviné, la session est rangée « à classer ».
    sport, activityId: activityId ?? undefined, intervals, marks, motion: motion ?? undefined, foil: foil ?? undefined, test: test ?? undefined,
    speedAccuracy: speedAccuracy ?? undefined, hrDevice: hrDevice ?? undefined, lastCopy: true,
  });
  switch (result.status) {
    case 'added':
      return { file: result.file, location: libraryState().folderLabel ?? 'mémoire', kept: true };
    case 'duplicate':
      // Fiche de la session déjà rangée non relue ou en lecture seule : rien n'y est ajouté, l'enregistreur garde son journal.
      if (result.recordNotRead) throw new Error('session déjà dans la mémoire, mais sa fiche n\'a pas pu être relue pour la compléter');
      if (result.recordReadOnly) throw new Error('session déjà dans la mémoire, mais sa fiche y est en lecture seule (non lue, illisible ou plus récente)');
      // Complétée en mémoire, elle doit l'être sur le disque avant que l'enregistreur efface son journal (lot 338). Un
      // nouvel essai peut réussir : pas `refused`.
      if (result.file !== null && !(await ensureRecordWritten(result.file))) throw new Error('session déjà dans la mémoire, mais sa fiche n\'a pas pu être écrite');
      return { file: result.file, location: 'déjà dans la mémoire', kept: true };
    case 'pending':
      return { file: null, location: 'en attente d\'un dossier mémoire (dossier privé de l\'application)', kept: true };
    case 'unsaved':
      return { file: null, location: 'non rangée, aucune mémoire accessible : à télécharger', kept: false };
    default:
      // Refusée pour son contenu (trop peu de points horodatés…) : la retenter ne changera rien.
      throw Object.assign(new Error(result.message ?? 'session illisible'), { refused: true });
  }
};

/** Fichier choisi dans le navigateur, lu seulement au moment de le ranger. */
const pickedEntry = (file: File): ImportEntry => ({
  name: file.name,
  key: (file.webkitRelativePath || file.name).replace(/\.(gpx|fit|json|imu)$/i, '').toLowerCase(),
  size: file.size,
  readText: () => readPickedFile(file),
  readBytes: () => readPickedBytes(file),
});

/** Réponse attendue à la question de `importQuestion`. */
let importAnswer: ((yes: boolean) => void) | null = null;

/** Répond à la question posée avant d'importer un dossier (`ImportQuestion`). */
export const answerImportQuestion = (yes: boolean): void => {
  const answer = importAnswer;
  importAnswer = null;
  setState({ importQuestion: null });
  answer?.(yes);
};

/**
 * Plusieurs activités de montre dans un dossier : on demande avant de tout prendre. La montre peut être prêtée, et les
 * activités de la personne qui la prête ne doivent pas entrer par mégarde. Chaque FIT est lu pour son type, puis relâché.
 */
const confirmWatchFolder = async (entries: ImportEntry[]): Promise<boolean> => {
  const fits = entries.filter((entry) => isFitFileName(entry.name));
  if (fits.length < 2) return true;
  let watchActivities = 0;
  for (const entry of fits) {
    const bytes = await entry.readBytes().catch(() => null);
    if (bytes && isFitActivity(bytes)) watchActivities += 1;
  }
  if (watchActivities < 2) return true;
  return new Promise<boolean>((resolve) => {
    importAnswer = resolve;
    setState({ importQuestion: { watchActivities } });
  });
};

/** Réponse attendue à la question de `activityQuestion`. */
let activityAnswer: ((choice: { sport: SportType; activityId: string } | null) => void) | null = null;

/**
 * Répond à la question posée à l'import d'un FIT de la montre (`WatchActivityQuestion`) : l'activité choisie, ou
 * `null` pour garder la présélection (fenêtre fermée, ou présélection validée telle quelle).
 */
export const answerActivityQuestion = (choice: { sport: SportType; activityId: string } | null): void => {
  const answer = activityAnswer;
  activityAnswer = null;
  setState({ activityQuestion: null });
  answer?.(choice);
};

/** Demande l'activité d'une session de la montre ; rend le choix, `null` si la présélection est gardée. */
const askWatchActivity = (fileName: string, watch: WatchSession): Promise<{ sport: SportType; activityId: string } | null> =>
  new Promise((resolve) => {
    // Une question encore ouverte (deux imports à la fois) garde sa présélection plutôt que d'attendre sans fin.
    activityAnswer?.(null);
    activityAnswer = resolve;
    setState({ activityQuestion: { fileName, sport: watch.sport, activityId: watch.activityId } });
  });

/** Porte au compte rendu ce que `addGpx` a fait d'un fichier. */
const noteAddResult = (report: ImportReport, result: AddResult, name: string): void => {
  // GPX trop gros (lot 239) ou trop long à lire (lot 245) : refusé avec sa raison, sans nouvel essai.
  if (result.status === 'invalid' && (result.tooLarge || result.timedOut) && result.message) {
    report.failed.push(`${name} : ${result.message}`);
    return;
  }
  if (result.status === 'added' && result.file) report.added.push(result.file);
  else if (result.status === 'duplicate') {
    report.duplicates += 1;
    if (result.file) report.existing.push(result.file);
    if (result.motionAdded) report.motionAdded += 1;
    if (result.recordCompleted) report.recordCompleted += 1;
    if (result.recordNotRead) report.recordNotRead += 1;
  }
  else if (result.status === 'invalid') report.invalid.push(name);
  else report.unsaved += 1;
};

/** Compte rendu vide d'un import. */
export const emptyImportReport = (): ImportReport => ({
  added: [], existing: [], duplicates: 0, invalid: [], ignored: [], notActivities: [], unsaved: 0, failed: [], retryable: [], motionAdded: 0, motionFailed: [], recordCompleted: 0, recordNotRead: 0,
});

/**
 * Range un FIT déjà lu, et porte au compte rendu ce qui en est fait ; lève si l'écriture dans la mémoire échoue (à
 * l'appelant de le compter à retenter). Le corps commun d'`importEntries` et de la montre branchée au PC (lot 295), qui
 * tient lui-même `importing`. Un fichier qui n'est pas un FIT ne le deviendra pas : refusé pour de bon. Un profil natif
 * d'une montre range son calcul d'après le sport du FIT, et son activité s'il en désigne une (« Marche », lot 295).
 * `askActivity` : un FIT de notre application de montre, seul fichier de l'import et session pas encore rangée, fait
 * demander son activité, présélectionnée (lot 247) ; sinon la présélection est gardée sans fenêtre. `fromWatch` : le
 * fichier est lu sur la montre branchée, sa FC est donc celle du poignet (`hrDevice`, lot 341) ; d'un FIT choisi à la
 * main, on ne sait pas.
 */
export const importFitBytes = async (
  bytes: Uint8Array,
  name: string,
  report: ImportReport,
  { askActivity = false, fromWatch = false }: { askActivity?: boolean; fromWatch?: boolean } = {},
): Promise<void> => {
  let fit: FitConversion;
  try {
    fit = fitToGpx(bytes);
  } catch (err) {
    report.failed.push(`${name} : ${errorMessage(err, 'fichier illisible')}`);
    return;
  }
  const origin = fromWatch && fit.kind === 'session' && fit.gpx.includes(':hr>') ? { hrDevice: 'montre' as const } : {};
  if (fit.kind === 'not-activity') report.notActivities.push(name);
  else if (fit.kind === 'refused') report.failed.push(`${name} : ${fit.reason}`);
  else if (!fit.watch) noteAddResult(report, await addGpx(fit.gpx, 'import', { ...(fit.activityId ? { activityId: fit.activityId } : {}), ...origin }), name);
  else {
    // FIT de la montre (lot 247) : calcul, activité, vent et vagues de son code, et les répétitions de son timer (355).
    const { watch } = fit;
    const intervals = intervalsWithin(fit.intervals, fit);
    const choice = askActivity && !findSessionAt(fit.startMs) ? await askWatchActivity(name, watch) : null;
    const sport = choice ? choice.sport : watch.sport;
    const activityId = choice ? choice.activityId : watch.activityId ?? undefined;
    noteAddResult(report, await addGpx(fit.gpx, 'import', { sport, activityId, analysis: watchDirectionSettings(watch), intervals, ...origin }), name);
  }
};

/**
 * Importe des fichiers : des GPX, des FIT, ou un dossier mémoire entier, dont chaque
 * fiche accompagne son GPX (notes et support compris). Chaque session est lue
 * juste avant d'être rangée, GPX, fiche et capteurs, puis relâchée : un
 * dossier entier n'est jamais chargé d'un coup (E-B1). Une session déjà
 * présente n'est pas dupliquée ; si elle n'avait pas ses capteurs, elle reçoit
 * ceux du dossier (`.imu`). Un fichier qu'on ne peut lire ou ranger n'arrête
 * pas les autres : il est nommé, avec la raison, dans une erreur. Des capteurs
 * illisibles ne retiennent ni le GPX ni la fiche : comptés à part
 * (`motionFailed`), un nouvel import les ajoute (`motionAdded`). Sans
 * dossier mémoire, rien n'est rangé ni mis en attente (décision du 27/10).
 *
 * Les GPX passent d'abord, les FIT ensuite : le GPX d'une session garde sa fiche, et le FIT
 * de la même sortie compte alors « déjà présente », rien n'est écrasé. Un FIT est converti
 * en GPX (`library/fitToGpx.ts`) puis rangé comme lui ; un FIT qui n'est pas une activité
 * est écarté sans bruit (`notActivities`). `fromFolder` : les fichiers forment un dossier,
 * dont plusieurs activités de montre demandent d'abord confirmation (refus : rien n'est importé).
 * `quiet` : rien dans le message de la mémoire, l'appelant dit lui-même le résultat (fichier reçu d'une autre application).
 */
export const importEntries = async (
  entries: ImportEntry[],
  { fromFolder = false, quiet = false }: { fromFolder?: boolean; quiet?: boolean } = {},
): Promise<ImportReport> => {
  setState({ importing: true });
  const report = emptyImportReport();
  try {
    await lib.opening;
    if (fromFolder && !(await confirmWatchFolder(entries))) {
      setState({ message: 'Import annulé : rien n\'a été importé.' });
      return report;
    }
    const records = new Map<string, ImportEntry>();
    const motions = new Map<string, ImportEntry>();
    for (const entry of entries) {
      if (/\.json$/i.test(entry.name)) records.set(entry.key, entry);
      else if (/\.imu$/i.test(entry.name)) motions.set(entry.key, entry);
    }

    for (const entry of entries) {
      if (!isGpxFileName(entry.name)) continue;
      try {
        const text = await entry.readText();
        if (text === null) {
          report.failed.push(`${entry.name} : illisible`);
          continue;
        }
        // GPX vide : pas une session, ni illisible.
        if (isBlankGpxText(text)) {
          report.ignored.push(entry.name);
          continue;
        }
        // GPX complet (`library/sessionBundle.ts`) : la fiche et les capteurs qu'il porte servent
        // à défaut de fichiers posés à côté ; la mémoire range le GPX sans eux.
        const bundle = unbundleSessionGpx(text);
        const recordText = await records.get(entry.key)?.readText();
        // Fiche posée à côté, sinon celle du paquet ; gardée telle quelle si on ne sait pas la réécrire.
        const { record, unreadable, keepRecordText } = importRecordChoice(recordText, bundle);
        // Capteurs illisibles : la session est rangée sans eux, et comptée à part ; ceux du paquet les remplacent s'il en porte.
        let motionFailed = false;
        const sideMotion = await motions.get(entry.key)?.readBytes().catch(() => {
          motionFailed = true;
          return null;
        });
        const motion = sideMotion ?? bundle.motion ?? undefined;
        const result = await addGpx(bundle.gpx, 'import', { record, motion, unreadable, keepRecordText });
        noteAddResult(report, result, entry.name);
        // Une session qui a déjà ses capteurs n'a rien perdu.
        if (motionFailed && !motion && result.file && !hasSessionMotion(result.file)) report.motionFailed.push(entry.name);
      } catch (err) {
        report.failed.push(`${entry.name} : ${errorMessage(err, 'erreur inconnue')}`);
        report.retryable.push(entry.name);
      }
    }
    // Un seul fichier de session dans l'import : un FIT de la montre y fait demander son activité.
    const singleFit = entries.filter((e) => isFitFileName(e.name)).length === 1 && !entries.some((e) => isGpxFileName(e.name));
    for (const entry of entries) {
      if (!isFitFileName(entry.name)) continue;
      try {
        // FIT plus gros que la plus grosse session rangée : refusé sans être lu, une lecture d'un bloc pourrait faire
        // tomber l'application (repris de Gtracker, lot 239).
        if (entry.size !== undefined && entry.size > MAX_LISTED_FILE_BYTES) {
          report.failed.push(`${entry.name} : il dépasse ${MAX_LISTED_FILE_MB} Mo`);
          continue;
        }
        const bytes = await entry.readBytes();
        if (bytes === null) {
          report.failed.push(`${entry.name} : illisible`);
          continue;
        }
        await importFitBytes(bytes, entry.name, report, { askActivity: singleFit });
      } catch (err) {
        report.failed.push(`${entry.name} : ${errorMessage(err, 'erreur inconnue')}`);
        report.retryable.push(entry.name);
      }
    }
    if (lib.folder) scheduleCacheUpdate(lib.folder);
    if (quiet) return report;
    if (report.failed.length === 0) {
      setState({ message: describeImport(report) });
    } else {
      // Le compte rendu va avec l'échec : le bandeau d'erreur cacherait sinon le message.
      const n = report.failed.length;
      reportError(`${describeImport(report)} ${n} fichier${n > 1 ? 's' : ''} non rangé${n > 1 ? 's' : ''} (${report.failed.join(' ; ')})`);
    }
  } catch (err) {
    if (!quiet) reportError(`Import interrompu : ${errorMessage(err, 'erreur inconnue')}`);
  } finally {
    setState({ importing: false });
  }
  return report;
};

/** Importe des fichiers choisis dans le navigateur (`importEntries`), ou le contenu d'un dossier (chemin relatif posé par le navigateur). */
export const importFiles = (files: File[]): Promise<ImportReport> =>
  importEntries(
    // Le dossier mémoire choisi lui-même : sa corbeille (programme Windows) n'est pas réimportée (`isTrashPath`).
    files.filter((file) => !isTrashPath(file.webkitRelativePath || '')).map(pickedEntry),
    { fromFolder: files.some((file) => file.webkitRelativePath !== '') },
  );

/**
 * Sur le téléphone, ajoute les sessions d'un dossier que l'utilisateur désigne
 * (un dossier Tracker copié depuis le PC) : `importEntries` sur ses GPX, ses FIT, ses
 * fiches et ses capteurs, lus un par un. L'import est annoncé dès le
 * sélecteur, boutons grisés. `null` si l'utilisateur renonce.
 */
export const importFromFolder = async (): Promise<ImportReport | null> => {
  setState({ importing: true });
  let entries: ImportEntry[] | null;
  try {
    entries = await pickFolderToImport();
  } catch (err) {
    setState({ importing: false, message: `Lecture du dossier impossible : ${errorMessage(err, String(err))}` });
    return null;
  }
  if (!entries) {
    setState({ importing: false });
    return null;
  }
  return importEntries(entries, { fromFolder: true });
};

/**
 * Peut-on importer : seulement dans une mémoire ouverte, où l'on peut écrire.
 * Sans dossier, un import est refusé plutôt que mis en attente (décision du
 * 27/10) : seuls les enregistrements attendent un dossier.
 */
export const canImportSessions = (s: Pick<LibraryState, 'status' | 'memoryReadOnly'>): boolean => s.status === 'ready' && !s.memoryReadOnly;
