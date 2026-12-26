import { baseActivity, sessionActivity, type Activity } from '../../core/activities';
import { STORAGE_KEYS } from '../../core/storageKeys';
import type { SportType } from '../../core/types';
import {
  newRecord as buildNewRecord, recordFor as buildRecordFor, type NewRecordContext, type NewRecordOptions,
} from '../../library/newRecord';
import {
  SUMMARY_CALC_VERSION, sameJson, type RecordWithoutSummary, type SessionRecord, type SessionSource, type SessionSummary,
  type SummaryActivitySettings,
} from '../../library/record';
import {
  activityValues, noteGestures, readSummaryGestures, settleGestures, waitingGestureActivities, type SummaryGestures,
} from '../../library/summaryGestures';
import { summarizeGpxOptions } from '../../library/summarizeGpx';
import {
  isSummaryOutdated, recordOptionsKey, sessionActivitySettings, type ActivitySummarySettings, type AnalyzedGpx,
} from '../../library/summaryOptions';
import { withAnalysisSeal } from '../../library/summarySeals';
import { runInWorker } from '../../library/trackWorkerClient';
import type { MemoryFolder } from '../../platform/memoryFolder';
import { jsonStore, storageStartupFailure } from '../../platform/storage';
import { sportTreatment } from '../../core/sportProfiles';
import { defaultWaveThresholdOf } from '../../settings/activitySettings';
import { readRunnerProfile } from '../../settings/storedProfile';
import { effectiveBikeSetup, effectiveFoil, effectiveThresholdOverride, readStoredActivities } from '../../settings/storedSettings';
import { lib } from './memory';

/**
 * Réglages des résumés (lot 113) : ceux de l'activité d'une session, les gestes dans Réglages qui les changent
 * (`library/summaryGestures.ts`), le test « résumé à refaire » et la fiche neuve d'une session.
 */

/** Activité d'une session : la sienne, sinon la première de son calcul, sinon le calcul lui-même. */
export const activityOfSession = (sport: SportType, activityId: string | null | undefined): Activity =>
  sessionActivity(readStoredActivities(), activityId, sport) ?? baseActivity(sport);

/**
 * Réglages de l'activité d'une session qui changent son résumé (seuil, foil, seuil de vague pré-réglé),
 * lus dans Réglages pour le calcul retenu (`analyzeGpx`, `summaryOptions`) ;
 * à vélo, son vélo et le poids du pratiquant (meilleurs 20 min, lot 146).
 */
export const activitySummarySettings = (activityId: string | null | undefined) => (sport: SportType): ActivitySummarySettings => {
  const activity = activityOfSession(sport, activityId);
  const waveThreshold = defaultWaveThresholdOf(activity);
  const settings: ActivitySummarySettings = {
    thresholdOverride: effectiveThresholdOverride(activity), foil: effectiveFoil(activity), ...(waveThreshold !== null ? { waveThreshold } : {}),
  };
  if (sportTreatment(sport) !== 'velo') return settings;
  const { bikeType, bikeKg } = effectiveBikeSetup(activity);
  return { ...settings, cycling: { bikeType, bikeKg, riderKg: readRunnerProfile().weightKg } };
};

/**
 * Résumé d'un GPX hors de la mémoire (image de partage d'une session en
 * attente), avec les réglages de son activité, comme la fiche le calculerait.
 * Calculé hors du fil de l'affichage (worker des traces, en ligne sans worker : mêmes chiffres qu'`analyzeGpx`).
 * `null` si la trace a moins de deux points ; rejeté si le XML est illisible.
 */
export const summarizeGpxText = async (text: string, sport: SportType, activityId: string | null): Promise<SessionSummary | null> =>
  (await runInWorker('summarize', text, summarizeGpxOptions({ sport, analysis: null }, activitySummarySettings(activityId))))?.summary ?? null;

/** Un résumé calculé sur une fiche dont une donnée du calcul a changé pendant qu'il tournait est refait, au plus ce nombre de fois. */
export const MAX_SUMMARY_RETRIES = 2;

/**
 * Vrai si une donnée de la fiche qui change son résumé a changé (calcul, activité, analyse, altitude, test, FC de la montre),
 * par identité : une saisie qui n'y touche pas (nom, notes) garde les mêmes objets.
 */
export const summaryInputsChanged = (before: RecordWithoutSummary, after: RecordWithoutSummary): boolean =>
  before.sport !== after.sport
  || before.activityId !== after.activityId
  || before.analysis !== after.analysis
  || before.terrainElevation !== after.terrainElevation
  || before.elevationSource !== after.elevationSource
  || before.test !== after.test
  || before.intervals !== after.intervals
  || before.hrSource !== after.hrSource
  || before.watchHr !== after.watchHr;

/** Gestes dans Réglages qui changent les résumés (`library/summaryGestures.ts`), rangés sur l'appareil : ils ne voyagent pas. */
const GESTURES_KEY = STORAGE_KEYS.summaryGestures;

export const readGestures = (): SummaryGestures | null => readSummaryGestures(jsonStore.read<unknown>(GESTURES_KEY));

/**
 * Compare les réglages de l'appareil à la dernière comparaison : un changement devient un geste à appliquer
 * aux sessions de l'activité, gardé jusqu'à ce qu'elles soient refaites, même d'un lancement à l'autre.
 * `adopted` : réglages repris d'eux-mêmes (appareil neuf), pas un geste. Stockage illisible au démarrage : aucune
 * comparaison, des défauts passeraient pour un geste.
 */
export const noteSettingsGestures = (adopted = false): void => {
  if (storageStartupFailure()) return;
  const before = readGestures();
  const values = activityValues(readStoredActivities(), (activity) => ({ thresholdOverride: effectiveThresholdOverride(activity), foil: effectiveFoil(activity) }));
  const next = noteGestures(before, values, adopted);
  if (!before || !sameJson(before, next)) jsonStore.write(GESTURES_KEY, next);
};

/**
 * « Réglages d'usine » (lot 252) : la comparaison repart des réglages de l'appareil tels qu'ils sont maintenant, sans
 * rien à refaire, gestes en attente compris. Revenir aux réglages de départ n'est pas changer un seuil : les sessions
 * gardent les chiffres que portent leurs fiches.
 */
export const restartSettingsGestures = (): void => {
  const values = activityValues(readStoredActivities(), (activity) => ({ thresholdOverride: effectiveThresholdOverride(activity), foil: effectiveFoil(activity) }));
  jsonStore.write(GESTURES_KEY, noteGestures(null, values));
};

/**
 * Activité dont un geste s'applique à une session : celle sous laquelle elle est rangée (`sessionActivity` :
 * la sienne, l'activité de départ de son calcul, sinon une autre du même, si la sienne a disparu, la première de
 * son calcul sans activité choisie) ; `null` si aucune n'existe plus dans la liste : elle ne suit plus aucun geste et garde
 * ce qu'elle porte.
 */
const gestureActivityId = (sport: SportType, activityId: string | null | undefined): string | null => {
  const found = activityOfSession(sport, activityId);
  if (!activityId) return found.id;
  return readStoredActivities().some((a) => a.id === found.id) ? found.id : null;
};

/**
 * Réglages de l'appareil et geste en attente pour chaque activité, lus une fois chacun : à reprendre à
 * chaque passage, les réglages ayant pu changer.
 */
const activitySettingsReader = () => {
  const gestures = readGestures();
  const withPending = gestures !== null && Object.keys(gestures.pending).length > 0;
  const read = new Map<string, { device: ActivitySummarySettings; pending: SummaryActivitySettings | undefined }>();
  return (activityId: string | null | undefined, sport: SportType) => {
    const key = `${activityId ?? ''}|${sport}`;
    let settings = read.get(key);
    if (!settings) {
      const gesture = withPending ? gestureActivityId(sport, activityId) : null;
      settings = { device: activitySummarySettings(activityId)(sport), pending: gesture === null ? undefined : gestures?.pending[gesture] };
      read.set(key, settings);
    }
    return settings;
  };
};

/**
 * Réglages du résumé d'une session (`analyzeGpx`) : le geste en attente, ceux que sa fiche porte, sinon ceux de
 * l'appareil (`sessionActivitySettings`). Sans fiche (session neuve, hors de la mémoire) : ceux de l'appareil.
 */
export const sessionSummarySettings = (
  record: RecordWithoutSummary | null | undefined,
  activityId: string | null | undefined = record?.activityId
) => (sport: SportType): ActivitySummarySettings => {
  const { device, pending } = activitySettingsReader()(activityId, sport);
  return sessionActivitySettings(record, device, pending);
};

/** Test « résumé à refaire » (`isSummaryOutdated`) pour tout un passage sur la liste. */
export const summaryOutdatedTest = (): ((record: SessionRecord) => boolean) => {
  const reader = activitySettingsReader();
  return (record) => isSummaryOutdated(
    record,
    (sport) => reader(record.activityId, sport).device,
    (sport) => reader(record.activityId, sport).pending
  );
};

/**
 * Fiche dont l'analyse ouverte vient de poser des chiffres, scellés (`library/summarySeals.ts`) pour le calcul du jour et
 * les réglages avec lesquels elle les a faits : ceux de la fiche et de son activité. C'est l'empreinte qu'aura le résumé
 * une fois refait, pas celle qu'il a : après un seuil enregistré, l'analyse écrit avant que le résumé refait n'arrive. Un
 * geste en attente dans Réglages n'y entre pas : l'analyse ne le suit qu'une fois la session refaite.
 */
export const withSealedAnalysis = (record: SessionRecord): SessionRecord => {
  const optionsKey = recordOptionsKey(record, activitySummarySettings(record.activityId));
  const summary = withAnalysisSeal(record.summary, { calcVersion: SUMMARY_CALC_VERSION, optionsKey });
  return summary === record.summary ? record : { ...record, summary };
};

/**
 * Traces dont le résumé n'a pas pu être refait depuis l'ouverture de la mémoire (GPX illisible,
 * fiche non relue) : elles ne sont pas retentées par le recalcul qui suit un réglage changé, mais
 * le sont à la prochaine ouverture ou à « Mettre à jour ».
 */
export const refreshFailed = new Set<string>();

/** Gestes dont plus aucune session n'est à refaire, ni en échec (reprises à la prochaine ouverture), retirés. Rien en lecture seule : rien n'a été réécrit. */
export const settleSettingsGestures = (f: MemoryFolder): void => {
  const gestures = readGestures();
  if (!gestures || Object.keys(gestures.pending).length === 0 || f.readOnly) return;
  const isOutdated = summaryOutdatedTest();
  const waiting = waitingGestureActivities(lib.all, (session) => refreshFailed.has(session.file) || isOutdated(session.record), gestureActivityId);
  const next = settleGestures(gestures, (id) => waiting.has(id));
  if (!sameJson(next, gestures)) jsonStore.write(GESTURES_KEY, next);
};

const LEGACY_NOTES_KEY = STORAGE_KEYS.sailingNotes;

/** Horloge et notes anciennes d'une fiche neuve (`library/newRecord.ts`). */
const recordContext: NewRecordContext = {
  now: () => Date.now(),
  legacyNotes: () => jsonStore.read<Record<string, unknown>>(LEGACY_NOTES_KEY),
};

export const newRecord = (gpx: string, analyzed: AnalyzedGpx, source: SessionSource, activityId: string | null = null): SessionRecord =>
  buildNewRecord(gpx, analyzed, source, activityId, recordContext);

/** Fiche d'une session qui entre dans la mémoire sous le nom `gpx` (`library/newRecord.ts`). */
export const recordFor = (gpx: string, analyzed: AnalyzedGpx, source: SessionSource, options: NewRecordOptions): SessionRecord =>
  buildRecordFor(gpx, analyzed, source, options, recordContext);
