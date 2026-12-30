import type { Activity } from '../../core/activities';
import { errorMessage } from '../../core/basics';
import { DEFAULT_RECORDING, getSportProfile, hasPositions } from '../../core/sportProfiles';
import type { SportType } from '../../core/types';
import { JOURNALS_DIR } from '../../library/folderLayout';
import { recordingJournal } from '../../platform/files';
import { RECORDING_BELT_HOLDER, adoptBelt, savedBelt } from '../../platform/heartRate';
import {
  attachDeviceLocation, clearLoggedFixes, deviceLocationSource, deviceLocationState, type LocationFix, type LocationSource,
} from '../../platform/location';
import {
  findMotionCapture, motionCapturePath, pauseMotionCapture, resumeMotionCapture, runningMotionCapture, stopMotionCapture, type MotionCapture,
} from '../../platform/motion';
import { readRecoveryServices, type RecoveryServices } from '../../platform/recovery';
import { START_GPS_WATCH, beltWatchSettings, gpsWatchOnFix, gpsWatchOnPause } from '../../recording/gpsWatch';
import { journalSessionActivity, parseJournal, type ParsedJournal } from '../../recording/journal';
import type { NativeCatchUp } from '../../recording/nativeLog';
import { NO_ALERTS, SENSORS_PAUSE_ERROR, SENSORS_RESUME_ERROR } from '../../recording/recorderAlerts';
import {
  NO_RECOVERY_SERVICES, interruptedAtMs, journalExtras, rebuildRecordingStats, recordedWithPositions, recoveryDecision, resumedPhase,
  tracklessEndMs, type RecordedTrack, type RecoveryJournal,
} from '../../recording/resume';
import { splitIntoSegments, type RecordingStats } from '../../recording/session';
import { effectiveRecordingProfile, readStoredActivities } from '../../settings/storedSettings';
import { noteHeartDevice, rememberRecordingBelt, takeBelt, takeBeltOrWarn, watchResumedBelt, wireBelt } from './belt';
import { continueCapture } from './capture';
import { applyCatchUpPhase, catchUpJournal } from './catchUp';
import { flushJournal } from './journalWriter';
import { abandonResume, beginSession, heartSourceLabel, stopOrphans } from './lifecycle';
import { buildPendingSession, startRanging } from './pending';
import { runCommand, running } from './queue';
import { onSourceError, onSourceLocationOn, receiveFix, startClock, tellSourcePaused } from './reception';
import { rec } from './session';
import { isBusy, setAlert, setState, state, type PendingSession, type RecorderState } from './store';
import { applyBeltWatch, applyGpsWatch } from './watches';

/**
 * Reprise d'un enregistrement interrompu, d'après son journal : seule si un service a survécu à la page, en attente avec
 * « Continuer » s'il est frais, rangée d'office sinon, ou journal mis de côté s'il est illisible. La reprise en cours
 * vit dans le module : un second appel la rejoint.
 */

/**
 * Ce qu'est devenu le journal laissé par une session interrompue :
 * `free` : rien à reprendre, session reprise, rangée ou remise en attente ; `setAside` :
 * journal illisible (ou session impossible à reconstruire) mis de côté, et
 * dit ; `blocked` : journal illisible resté en place, qu'aucun départ ne doit
 * écraser.
 */
export type JournalRecovery = 'free' | 'setAside' | 'blocked';

/**
 * Met de côté le journal d'une session interrompue qui ne se reprend pas,
 * sous un autre nom dans le dossier privé de l'application, et le dit : un
 * nouvel enregistrement peut démarrer sans l'écraser. Il est retenté au
 * lancement suivant (`hooks/setAsideJournals.ts`), ou copié dans le dossier
 * mémoire s'il reste illisible. `why` : ce qui n'a pas marché, en clair. Au repos seulement (aucun enregistrement en
 * cours) : son avis remplace ce que l'alerte disait d'une session finie.
 */
const setJournalAside = async (why: string): Promise<JournalRecovery> => {
  try {
    const name = await recordingJournal.setAside();
    setState({
      alerts: {
        journal: `${why} : son journal est mis de côté (${name}), un nouvel enregistrement peut démarrer. Il sera repris au prochain `
          + `lancement de l'application, ou rendu dans le dossier mémoire (sous-dossier ${JOURNALS_DIR}) s'il reste illisible.`,
      },
    });
    return 'setAside';
  } catch (err) {
    setState({
      alerts: {
        journal: `${why}, et son journal n'a pas pu être mis de côté (${errorMessage(err, 'erreur inconnue')}) : `
          + "aucun enregistrement ne démarre, pour ne pas l'écraser. Relancez l'application.",
      },
    });
    return 'blocked';
  }
};

/** Calcul et activité d'un journal relu (`journalSessionActivity`) ; `null` sans calcul lisible. */
const journalSession = (parsed: ParsedJournal): { sport: SportType; activity: Activity } | null => {
  const activity = journalSessionActivity(parsed, readStoredActivities());
  return activity && { sport: activity.base, activity };
};

/**
 * Ce que `recoveryDecision` lit d'un journal, et le délai de l'offre de « Continuer ». `aliveMs` : dernière position du
 * service de position (`NativeCatchUp.caughtUpToMs`), gardée ou non. L'âge se compte depuis la coupure, donc depuis la
 * plus tardive des deux heures : pendant une pause, manuelle ou automatique, le journal de la page n'a plus de ligne
 * alors que le service écrit toujours. Sans position (muscu), pas de journal du service : la dernière ligne seule.
 */
const recoveryFactsOf = (parsed: ParsedJournal, aliveMs: number | null = null): { journal: RecoveryJournal; offerMaxAgeS: number } => {
  const session = journalSession(parsed);
  const { lastLineMs } = parsed;
  return {
    journal: {
      hasHeader: parsed.header !== null,
      stopped: parsed.stoppedAtMs !== null,
      lastLineMs: aliveMs === null ? lastLineMs : Math.max(aliveMs, lastLineMs ?? aliveMs),
      withPositions: session === null || hasPositions(session.sport),
    },
    offerMaxAgeS: (session ? effectiveRecordingProfile(session.activity) : DEFAULT_RECORDING).resumeOfferMaxAgeS,
  };
};

/**
 * Remet en mémoire la session d'un journal relu et passe en `starting`, `resuming` : les abonnés rejouent leurs
 * guidages sur ces positions. Le journal n'est jamais récrit, seulement complété, et le saut de ligne d'abord écrit
 * le protège d'une dernière ligne tronquée par la coupure ; la dernière position fait écarter ses redélivrances.
 */
/**
 * Points et segments d'un journal relu, posés dans la session ; rend ses statistiques. Une position rattrapée du
 * journal du service y entre comme les autres : sans fréquence cardiaque, sans bip ni veille.
 */
const loadPointsFromJournal = (parsed: ParsedJournal, withPositions: boolean): RecordingStats => {
  const list = withPositions ? parsed.fixes : parsed.heartFixes;
  rec.fixes = parsed.fixes;
  rec.segmentBreaks = parsed.breaks;
  rec.heartFixes = parsed.heartFixes;
  rec.heartBreaks = parsed.heartBreaks;
  const last = list[list.length - 1] ?? null;
  rec.lastReceivedMs = last?.timeMs ?? null;
  rec.lastReceivedFix = rec.fixes[rec.fixes.length - 1] ?? null;
  // Un repère posé avant la position suivante suit le temps écoulé depuis la dernière, trou compris.
  rec.lastReceivedAtMs = rec.lastReceivedFix?.timeMs ?? null;
  return rebuildRecordingStats(
    list,
    parsed.manualBreaks.map((b) => ({ index: withPositions ? b.fixIndex : b.heartIndex, autoPartMs: b.autoPartMs }))
  );
};

export const restoreFromJournal = (parsed: ParsedJournal, activity: Activity, source: LocationSource | null): void => {
  const withPositions = hasPositions(activity.base);
  beginSession({ withPositions, source: withPositions ? source : null, profile: effectiveRecordingProfile(activity), startedAtMs: parsed.header?.startedAtMs ?? Date.now() });
  rec.pendingLines = '\n';
  // Déjà coupée une fois, sans trace encore (n° 390) : ce qui est mesuré va tout de suite au journal.
  rec.heldLines = null;
  const stats = loadPointsFromJournal(parsed, withPositions);
  rec.intervalRuns = new Map(parsed.intervalRuns.map((run) => [run.startedAtMs, run]));
  rec.marks = parsed.marks;
  rec.currentTest = parsed.test;
  rec.resumedSession = true;
  // Muscu partie sans la ceinture : ses points d'heure seule reprennent (lot 210).
  rec.withoutBelt = !withPositions && parsed.header?.withoutBelt === true;
  rec.hrDevice = parsed.hrDevice;
  setState({
    status: 'starting', resuming: true, sport: activity.base, activity, sourceLabel: withPositions ? source?.label ?? null : heartSourceLabel(!rec.withoutBelt), pausedReason: null, pauseClock: null,
    measuringMotion: false, motionSetup: null, heartRate: null, marks: rec.marks, stats, pending: null, rangeFailed: false, saved: null, alerts: NO_ALERTS, gpsLost: false, beltLost: false,
    beltAside: null, beltRetrying: false, awaitingFix: withPositions, awaitingSinceMs: withPositions ? Date.now() : null, firstFixWaitMs: null,
    locationOff: false, settlingAccuracyM: null, gpsRetrying: false,
  });
};

/**
 * Reprise silencieuse : un service de l'enregistrement a survécu à la page (moteur de rendu tombé ; sur le téléphone,
 * application balayée puis rouverte, lot 232 étape 2). Il n'est jamais relancé. Session à positions : le journal est
 * d'abord complété de ce que le service de position a reçu sans la page (`catchUpJournal`) ; la session revient
 * entière, sans frontière de segment tant que son journal est continu, pauses manuelle et automatique comprises, et
 * le calage du GPS au départ suit son cours. Capture et ceinture sont rebranchées telles qu'elles tournent (une
 * ceinture que le téléphone ne tient plus est redemandée, une capture qui ne tourne plus est relancée en complétant son
 * fichier). Puis la page écoute de nouveau le service, en tampon, relit la fin de son journal, et vide son tampon : une
 * position arrivée pendant cette relecture n'est ni perdue ni doublée. Session sans position (muscu) : la ceinture et
 * le chronomètre reprennent, le point suivant ouvre un segment. Faux, enregistreur au repos, si un maillon manque, ou
 * si la garde du service l'a arrêtée entre-temps : la session passe alors en attente, où le rattrapage est refait.
 */
const resumeSilently = async (text: string, read: ParsedJournal, activity: Activity): Promise<boolean> => {
  const sport = activity.base;
  const withPositions = hasPositions(sport);
  try {
    const first = withPositions ? await catchUpJournal(text, read, activity) : null;
    // Arrêté par sa garde entre-temps : plus rien à rejoindre, la session se range.
    if (first?.catchUp.guardStop) throw new Error('enregistrement arrêté par la garde du service');
    const parsed = first?.parsed ?? read;
    restoreFromJournal(parsed, activity, withPositions ? deviceLocationSource() : null);
    let pause: Pick<RecorderState, 'pausedReason' | 'pauseClock'>;
    if (first) pause = applyCatchUpPhase(first.catchUp);
    else {
      const phase = resumedPhase(parsed);
      rec.pendingBreak = phase.pendingBreak;
      rec.manualBreakAutoPartMs = phase.manualBreakAutoPartMs;
      pause = { pausedReason: phase.pauseClock ? 'manual' : null, pauseClock: phase.pauseClock };
    }
    // Aucune position depuis le départ : le service, jamais arrêté, cherche depuis ce départ et non depuis la reprise.
    if (withPositions && rec.lastReceivedMs === null) setState({ awaitingSinceMs: rec.startedAtMs });
    // Une pause manuelle ne s'ouvre ni ne se lève sans la page : celle-ci vaut jusqu'au bout de la reprise.
    const manualPaused = pause.pausedReason === 'manual';
    // Capteurs et ceinture ne valent pas la trace : leur lecture en échec ne fait pas renoncer à la reprise.
    const capture = await runningMotionCapture().catch(() => null);
    const ours = capture?.path === motionCapturePath(rec.startedAtMs) ? capture : null;
    // Celle d'une autre session n'a rien à faire là.
    if (capture && !ours) await stopMotionCapture().catch(() => null);
    else if (ours) {
      setState({ measuringMotion: true, motionSetup: ours.setup });
      // Un ordre de pause ou de reprise perdu avec la page : la capture suit la session.
      if (manualPaused && ours.listening) await pauseMotionCapture().catch(() => setAlert('sensors', SENSORS_PAUSE_ERROR));
      if (!manualPaused && !ours.listening) await resumeMotionCapture().catch(() => setAlert('sensors', SENSORS_RESUME_ERROR));
    }
    const beltMaxAgeS = getSportProfile(sport).heartRate.maxAgeS;
    // Ceinture reprise telle quelle (liaison tenue par le téléphone), ou prise d'office en muscu : sa veille repart
    // comme avant la chute. Sinon, une ceinture redemandée est veillée selon ce qu'elle mesurait (`watchResumedBelt`).
    let beltRewired = false;
    // Muscu partie sans la ceinture (lot 210) : aucune à reprendre, le minuteur repart plus bas.
    // Retenue pour « Réessayer » et « Reprendre la ceinture » (lot 232), même cessée d'être cherchée en route.
    if (withPositions && parsed.header?.belt) rememberRecordingBelt(parsed.header.belt, beltMaxAgeS, parsed.beltStopped);
    if (!rec.withoutBelt) {
      const release = await adoptBelt(RECORDING_BELT_HOLDER).catch(() => null);
      if (release) {
        wireBelt(release, beltMaxAgeS, true);
        beltRewired = true;
      } else if (!withPositions) {
        const belt = savedBelt();
        if (belt === null) throw new Error('ceinture introuvable');
        noteHeartDevice(belt);
        await takeBelt(belt, beltMaxAgeS);
        beltRewired = true;
      } else if (parsed.header?.belt && !parsed.beltStopped) {
        // Le téléphone ne tient plus la liaison (greffon neuf) : la ceinture du départ est redemandée, sauf si
        // l'utilisateur a cessé de la chercher en route. Un refus est dit, et la reprise continue sans elle.
        await takeBeltOrWarn(parsed.header.belt, beltMaxAgeS);
      }
    }
    // La capture du départ ne tourne plus (fermée avec l'activité) : relancée en complétant son fichier, après la
    // ceinture. Un journal d'avant, qui ne la porte pas, la laisse arrêtée.
    if (!ours && parsed.header?.motion) await continueCapture(parsed.header.motion, manualPaused);
    // La page écoute de nouveau : le service la sait revenue. Ses positions attendent dans un tampon, le temps de
    // relire ce qu'il a écrit pendant que capteurs et ceinture se rebranchaient.
    const buffered: LocationFix[] = [];
    let live = false;
    let lastLineMs = parsed.lastLineMs;
    if (first) {
      rec.stopSource = await attachDeviceLocation((fix) => {
        if (live) receiveFix(fix);
        else buffered.push(fix);
      }, onSourceError, onSourceLocationOn);
      // Le journal est relu tel qu'il est sur le disque, lignes de la ceinture comprises.
      await flushJournal();
      const textNow = (await recordingJournal.read()) ?? first.text;
      const second = await catchUpJournal(textNow, parseJournal(textNow), activity);
      if (second.catchUp.guardStop) throw new Error('enregistrement arrêté par la garde du service');
      if (second.catchUp.lines.length > 0) setState({ stats: loadPointsFromJournal(second.parsed, true) });
      pause = applyCatchUpPhase(second.catchUp);
      lastLineMs = second.parsed.lastLineMs;
    }
    setState({ status: pause.pauseClock ? 'paused' : 'recording', resuming: false, landOnRecording: true, ...pause });
    // Hors pause, le premier point ouvre le segment neuf ; en pause, il attend la reprise.
    startClock();
    if (rec.gpsWatchOn && rec.currentProfile) {
      // Rien n'est dû avant une position, mais le service peut se taire dès maintenant : le minuteur repart d'ici.
      const armedStep = gpsWatchOnFix(START_GPS_WATCH, Date.now(), rec.currentProfile);
      applyGpsWatch(manualPaused ? gpsWatchOnPause(armedStep.state) : armedStep);
    }
    if (beltRewired && rec.beltWatchOn && rec.currentProfile) {
      // Comme le GPS : le minuteur de la page tombée est repris par une veille qui saura lire son échéance.
      const armedBelt = gpsWatchOnFix(START_GPS_WATCH, Date.now(), beltWatchSettings(rec.currentProfile));
      applyBeltWatch(manualPaused ? gpsWatchOnPause(armedBelt.state) : armedBelt);
    } else {
      // Une ceinture redemandée est veillée dès maintenant si elle mesurait avant la coupure, sinon dès sa première
      // mesure ; jamais pendant la pause manuelle : sa veille l'attend, et la reprise manuelle la rend.
      watchResumedBelt(parsed, manualPaused);
    }
    if (first) {
      // Tampon vidé d'un trait, puis l'écoute passe en direct : ce que la relecture a déjà pris est écarté par son heure.
      live = true;
      for (const fix of buffered) receiveFix(fix);
      // Un ordre de pause perdu avec la page : le service suit la session, à l'heure que porte le journal.
      const service = await deviceLocationState().catch(() => null);
      if (service?.running && service.paused !== manualPaused) {
        await tellSourcePaused(manualPaused, (manualPaused ? state.pauseClock?.frozenAtMs : lastLineMs) ?? Date.now());
      }
    }
    console.info(`[reprise] enregistrement repris seul, service resté en route : ${rec.fixes.length || rec.heartFixes.length} points relus`);
    return true;
  } catch (err) {
    console.warn(`[reprise] impossible, la session retourne en attente : ${errorMessage(err, 'erreur inconnue')}`);
    await abandonResume();
    return false;
  }
};

/**
 * La reprise tient la place des commandes, comme un départ : « Arrêter » attend sa fin (`afterCurrent`), pour trouver la
 * session reprise, journal et service rebranchés ; une pause ou un second départ sont ignorés (`exclusive`). Appelée
 * depuis un départ, qui tient déjà cette place, elle ne la reprend pas : il la rendrait trop tôt.
 */
const resumeHoldingCommands = async (text: string, parsed: ParsedJournal, activity: Activity): Promise<boolean> => {
  if (running) return resumeSilently(text, parsed, activity);
  let resumed = false;
  await runCommand(async () => {
    resumed = await resumeSilently(text, parsed, activity);
  });
  return resumed;
};

/** Reprise en cours : un départ qui arrive pendant celle du lancement l'attend, au lieu de la doubler. */
let recovering: Promise<JournalRecovery> | null = null;

/**
 * Session en attente reconstruite d'un journal relu, complété du rattrapage : points, repères (comptés depuis le plus
 * tôt du départ et du premier point), séances du compteur et test coupé, capture retrouvée ; `null` s'il n'y a rien à
 * garder (journal effacé). Ni en-tête ni changement lisibles : aucun calcul deviné, rangée « à classer ».
 */
export const recoveredPending = async (parsed: ParsedJournal, activity: Activity | null, motion: MotionCapture | null): Promise<PendingSession | null> => {
  const recorded: RecordedTrack = {
    segments: splitIntoSegments(parsed.fixes, parsed.breaks),
    heart: splitIntoSegments(parsed.heartFixes, parsed.heartBreaks),
  };
  const { intervals, marks: recoveredMarks, test } = journalExtras(parsed, recordedWithPositions(activity?.base ?? null, recorded));
  return buildPendingSession(
    activity, recorded, true, intervals, recoveredMarks, motion, test, parsed.header?.startedAtMs ?? null, parsed.hrDevice, tracklessEndMs(parsed)
  );
};

/**
 * Range d'office une session interrompue qui ne continue plus, sans mener à Enregistrer ni ouvrir l'analyse (lot 212).
 * Coupée par le téléphone, ou arrêtée seule par la garde du service (pas par « Arrêter ») : sa carte de fin et son
 * analyse disent l'heure de l'arrêt, et sa raison.
 */
export const rangeInterrupted = async (pending: PendingSession, parsed: ParsedJournal, guardStop: NativeCatchUp['guardStop']): Promise<void> => {
  const ranged: PendingSession = {
    ...pending, canContinue: false, interruptedAtMs: interruptedAtMs(parsed, guardStop), stopReason: guardStop?.reason ?? null,
  };
  setState({ pending: ranged, rangeFailed: false, analyzing: true, saved: null, alerts: NO_ALERTS, landOnRecording: false });
  await startRanging(ranged, 'recovery');
};

const recoverOnce = async (): Promise<JournalRecovery> => {
  if (isBusy() || state.pending) return 'free';
  let text: string | null;
  try {
    text = await recordingJournal.read();
  } catch (err) {
    // Lus quand même : la page répond ainsi au téléphone, qui ne la recharge plus (`MainActivity.pageAnswered`).
    await readRecoveryServices(null);
    await stopOrphans();
    return setJournalAside(`Session interrompue illisible (${errorMessage(err, 'erreur inconnue')})`);
  }
  const nowMs = Date.now();
  if (text === null) {
    // Un service sans journal : rien à reprendre, et son propre journal n'a plus de session à compléter.
    const services: RecoveryServices = await readRecoveryServices(null);
    if (recoveryDecision({ journal: null, services, nowMs, offerMaxAgeS: 0 }) === 'stopServices') await stopOrphans();
    await clearLoggedFixes();
    return 'free';
  }
  const read = parseJournal(text);
  const session = journalSession(read);
  // Le service de position ne compte que s'il enregistre la session de ce journal.
  const services: RecoveryServices = await readRecoveryServices(read.header?.startedAtMs ?? null);
  if (recoveryDecision({ ...recoveryFactsOf(read), services, nowMs }) === 'resume' && session) {
    if (await resumeHoldingCommands(text, read, session.activity)) return 'free';
    // La reprise manquée a pu compléter le journal : il est relu tel qu'il est.
    text = (await recordingJournal.read().catch(() => null)) ?? text;
  }
  // Le service est arrêté d'abord : son journal, fermé, se relit en entier.
  await stopOrphans();
  // Capture restée ouverte après un rechargement de la page : fermée, elle attend avec la session.
  const orphan = await stopMotionCapture().catch(() => null);
  try {
    // Ce que le service a reçu sans la page, jusqu'à sa mort ou son arrêt par la garde, entre dans la session.
    const { parsed, catchUp } = await catchUpJournal(text, parseJournal(text), session?.activity ?? null);
    const { header } = parsed;
    const motion = header ? (orphan?.path.endsWith(`/${header.startedAtMs}.imu`) ? orphan : await findMotionCapture(header.startedAtMs)) : null;
    const pending = await recoveredPending(parsed, session?.activity ?? null, motion);
    // Services arrêtés à présent : seul l'âge de la coupure décide, reprise échouée comprise. Arrêtée par la garde, la
    // session porte une ligne `stop` : elle se range sans « Continuer ». L'heure est relue : pendant une reprise échouée,
    // le service a pu écrire des positions d'après `nowMs`, et un âge négatif se lirait comme une horloge reculée.
    const decidedAtMs = Date.now();
    const facts = recoveryFactsOf(parsed, catchUp.caughtUpToMs);
    const canContinue = recoveryDecision({ ...facts, services: NO_RECOVERY_SERVICES, nowMs: decidedAtMs }) === 'offer';
    if (!pending) {
      setState({ alerts: { outcome: "Enregistrement interrompu avant d'avoir rien mesuré : rien n'est rangé." } });
      return 'free';
    }
    if (canContinue) {
      // Pas rangée : rangée puis continuée, elle passerait pour un doublon d'elle-même (même instant de départ).
      // « Continuer l'enregistrement » est sur la page Enregistrer : y mener, sinon l'offre reste invisible depuis l'accueil.
      setState({ pending: { ...pending, canContinue }, rangeFailed: false, saved: null, alerts: NO_ALERTS, landOnRecording: true });
      return 'free';
    }
    await rangeInterrupted(pending, parsed, catchUp.guardStop);
    return 'free';
  } catch (err) {
    return setJournalAside(`Session interrompue non récupérée (${errorMessage(err, 'erreur inconnue')})`);
  }
};

/**
 * Reprend un enregistrement que l'application n'a pas vu se conclure : relit le journal et, selon les services
 * encore vivants et son âge (`recoveryDecision`), reprend la session seule, la remet en attente avec « Continuer »,
 * ou la range d'office (lot 212). À appeler au démarrage de l'application. Un journal présent mais illisible, ou dont la session ne
 * se reconstruit pas, n'est jamais pris pour absent : il est mis de côté (`setJournalAside`), jamais écrasé par le
 * départ suivant. Idempotent : un second appel pendant le premier le rejoint.
 */
export const recoverInterruptedRecording = (): Promise<JournalRecovery> => {
  recovering ??= recoverOnce().finally(() => {
    recovering = null;
  });
  return recovering;
};
