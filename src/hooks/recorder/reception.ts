import { errorMessage } from '../../core/basics';
import { DEFAULT_RECORDING, type RecordingProfile } from '../../core/sportProfiles';
import { latestHeartRate, type HeartRateSample } from '../../platform/heartRate';
import type { LocationErrorCause, LocationFix } from '../../platform/location';
import { judgeSettle } from '../../recording/gpsSettle';
import { gpsWatchOnFix } from '../../recording/gpsWatch';
import { heartRateAt } from '../../recording/heartRate';
import { journalBreakLine, journalFixLine, journalHeartRateLine, journalResumeLine } from '../../recording/journal';
import { MIN_TRACK_POSITIONS } from '../../recording/resume';
import {
  addFixAfterManualPause, addFixToStats, evaluateAutoPause, isNewerFix, keepClockTick, keepHeartRateSample, receivedFixRole, roundFix, shouldFlushJournal,
  type HeartRateFix,
} from '../../recording/session';
import { flushJournal } from './journalWriter';
import { rec } from './session';
import { alertsWith, fixListeners, pausePositionListeners, setAlert, setState, state } from './store';
import { applyGpsWatch } from './watches';

/**
 * Réception : positions de la source, mesures de la ceinture sans position, points d'heure seule ; ce qui est gardé va
 * en mémoire, au journal et aux statistiques.
 */

/**
 * Reprise d'une pause manuelle : le prochain point gardé ouvre un segment et ne compte pas la pause dans la durée.
 * Rend l'heure de la ligne écrite au journal : c'est elle que le service du téléphone reçoit avec l'ordre.
 */
export const markManualResume = (): number => {
  rec.pendingBreak = true;
  const clock = state.pauseClock;
  rec.manualBreakAutoPartMs = clock?.frozenAtMs != null ? Math.max(0, clock.frozenAtMs - clock.sinceMs) : 0;
  // Écrit tout de suite : une reprise après une chute doit savoir la pause levée, même sans point gardé depuis.
  const atMs = Date.now();
  rec.pendingLines += journalResumeLine(atMs);
  noteTracklessResume(atMs);
  void flushJournal();
  return atMs;
};

/**
 * Dit au service du téléphone la pause manuelle ouverte ou levée, à l'heure de la ligne du journal (lot 232). Sans
 * objet pour une source qui n'est pas ce service. Un ordre perdu ne coûte que la veille du GPS, application fermée :
 * les positions restent gardées par le journal de la page, qui fait foi.
 */
export const tellSourcePaused = async (paused: boolean, atMs: number): Promise<void> => {
  try {
    await rec.currentSource?.setPaused?.(paused, atMs);
  } catch (err) {
    console.warn(`Pause non transmise au service de position : ${errorMessage(err, 'erreur inconnue')}`);
  }
};

/**
 * Échec dit par la source : son message est la cause `source` de l'alerte (les autres restent), et la localisation
 * coupée est retenue pour la page (lot 232).
 */
export const onSourceError = (message: string, cause?: LocationErrorCause): void => {
  rec.sourceError = message;
  setState({ alerts: alertsWith('source', message), locationOff: cause === 'locationOff' });
};

/**
 * Localisation du téléphone rendue, dite par le service (lot 232, étape 2) : le message de la source s'efface, sans
 * attendre la première position ; les autres causes de l'alerte restent. Avant toute position, la page revient à
 * l'attente ordinaire de la première (`awaitingFix`, gardé depuis le départ), comptée de maintenant : le GPS ne
 * cherchait pas pendant la coupure ; après, la veille du GPS reprend son cours (« GPS perdu » reste affiché : seule la
 * position suivante le lève). Sans effet si la localisation n'était pas dite coupée.
 */
export const onSourceLocationOn = (): void => {
  if (!state.locationOff) return;
  rec.sourceError = null;
  setState({
    locationOff: false, awaitingSinceMs: state.awaitingFix ? Date.now() : state.awaitingSinceMs, alerts: alertsWith('source', null),
  });
};

/**
 * Garde un point (position, ou mesure de la ceinture sans position) : un
 * nouveau segment s'ouvre après une pause, le point va au journal, les
 * statistiques suivent, et le journal s'écrit par paquets.
 */
const keepPoint = <P extends HeartRateFix>(fix: P, kept: P[], breaks: number[], line: string, journalFlushS: number): void => {
  if (rec.pendingBreak) {
    breaks.push(kept.length);
    rec.pendingLines += journalBreakLine(fix.timeMs);
    rec.pendingBreak = false;
    // Premier point gardé après une pause manuelle : la carte reprend la trace, ses positions de pause ne servent plus.
    rec.pauseFixes = [];
  }
  kept.push(fix);
  rec.pendingLines += line;
  // Retombé avant de prévenir les abonnés : la notification cale son chronomètre dès ce point (`isManualResumePending`).
  const autoPartMs = rec.manualBreakAutoPartMs;
  rec.manualBreakAutoPartMs = null;
  setState({ stats: autoPartMs === null ? addFixToStats(state.stats, fix) : addFixAfterManualPause(state.stats, fix, autoPartMs) });
  if (shouldFlushJournal(rec.lastFlushMs, fix.timeMs, journalFlushS)) {
    rec.lastFlushMs = fix.timeMs;
    void flushJournal();
  }
};

/**
 * Sortie à positions qui n'a pas encore de trace (n° 390) : le cœur et l'heure se gardent à part, sans toucher à ce que
 * la page affiche, pour la ranger sans trace si le GPS ne vient jamais (`withoutTrack`). Dès que la trace existe, tout
 * cela est oublié (`receiveFix`) : une sortie normale n'en garde rien.
 */
const isTrackless = (): boolean => !rec.heartOnly && rec.fixes.length < MIN_TRACK_POSITIONS;

/** Écrit au journal les points d'une sortie sans trace retenus jusque-là (`heldLines`), les suivants tout de suite. */
export const releaseHeldLines = (): void => {
  rec.pendingLines += rec.heldLines ?? '';
  rec.heldLines = null;
};

const lastHeartMs = (): number | null => rec.heartFixes[rec.heartFixes.length - 1]?.timeMs ?? null;

/** Garde un point à l'heure d'une sortie sans trace ; au journal une fois le délai ordinaire du GPS passé, ou une pause. */
const keepTracklessPoint = (point: HeartRateFix | null): void => {
  const recording = rec.currentProfile;
  if (point === null || recording === null || !isTrackless() || point.timeMs <= (lastHeartMs() ?? -Infinity)) return;
  rec.heartFixes.push(point);
  const line = journalHeartRateLine(point);
  if (rec.heldLines !== null && point.timeMs - rec.startedAtMs < recording.gpsLostDelayS * 1000) {
    rec.heldLines += line;
    return;
  }
  releaseHeldLines();
  rec.pendingLines += line;
  if (shouldFlushJournal(rec.lastTracklessFlushMs, point.timeMs, recording.journalFlushS)) {
    rec.lastTracklessFlushMs = point.timeMs;
    void flushJournal();
  }
};

/** Pause manuelle d'une sortie sans trace : son segment va jusqu'à elle. À appeler avant la ligne de la pause. */
export const noteTracklessPause = (atMs: number): void => {
  if (!isTrackless()) return;
  releaseHeldLines();
  keepTracklessPoint({ timeMs: atMs });
};

/** Fin de cette pause, ou coupure continuée : un segment s'ouvre. À appeler après la ligne de la levée. */
export const noteTracklessResume = (atMs: number): void => {
  if (!isTrackless()) return;
  rec.heartBreaks.push(rec.heartFixes.length);
  keepTracklessPoint({ timeMs: atMs });
};

/**
 * Calage du GPS au départ (`judgeSettle`, lot 232), tant qu'aucune position n'est gardée : vrai si la position n'est
 * pas encore calée. Elle ne sert alors qu'à la carte du direct (`settlingFix`), comme une position de pause manuelle :
 * ni journal, ni statistiques, ni pause automatique ; le chrono ne part qu'avec la trace. La première jugée calée clôt
 * le calage pour la session ; une session reprise avec des positions gardées ne se recale pas.
 */
const stillSettling = (fix: LocationFix, recording: RecordingProfile): boolean => {
  if (rec.settled) return false;
  if (rec.fixes.length > 0) {
    rec.settled = true;
    return false;
  }
  const verdict = judgeSettle(rec.settleFirstMs, fix, recording);
  if (!verdict.settled) {
    rec.settleFirstMs = verdict.firstSeenMs;
    rec.settlingFix = fix;
    // Reprise d'une pause manuelle posée pendant le calage : rien n'est gardé, `keepPoint` ne videra pas ses positions ;
    // la carte suit la position du calage, plus la dernière de la pause.
    if (rec.pauseFixes.length > 0) rec.pauseFixes = [];
    // Posé à chaque position, même incertitude comprise : la carte du direct suit l'état pour la redessiner.
    setState({ settlingAccuracyM: fix.accuracyM ?? null });
    return true;
  }
  rec.settled = true;
  rec.settleFirstMs = null;
  rec.settlingFix = null;
  if (state.settlingAccuracyM !== null) setState({ settlingAccuracyM: null });
  return false;
};

/** Reçoit une position de la source. Le réglage est relu à chaque fois : l'activité peut changer en route. */
export const receiveFix = (received: LocationFix): void => {
  const role = receivedFixRole(state);
  const recording = rec.currentProfile;
  if (role === 'ignore' || recording === null) return;
  if (!isNewerFix(rec.lastReceivedMs, received)) return;
  // Une position est venue, pause manuelle comprise : plus d'attente, et la localisation est rallumée. Sa durée n'est
  // dite que si c'est la première de la session : une reprise qui avait déjà des positions n'attendait que la suivante.
  if (state.awaitingFix || state.locationOff) {
    const sinceMs = rec.lastReceivedMs === null ? state.awaitingSinceMs : null;
    setState({
      awaitingFix: false, awaitingSinceMs: null, locationOff: false,
      firstFixWaitMs: sinceMs === null ? state.firstFixWaitMs : Math.max(0, Date.now() - sinceMs),
    });
  }
  // Veille du GPS, hors pause manuelle : le minuteur est repoussé, ou l'alerte de perte s'efface (avant les abonnés :
  // le guidage des balises reprend son rythme à cette position).
  if (role === 'evaluate' && rec.gpsWatchOn) applyGpsWatch(gpsWatchOnFix(rec.gpsWatch, Date.now(), recording));
  // La source envoie de nouveau : son erreur, encore affichée, n'a plus lieu d'être ; les autres causes restent.
  if (rec.sourceError !== null) {
    setAlert('source', null);
    rec.sourceError = null;
  }
  // Comparée à l'heure de réception, pas à celle de la position : la même horloge que la ceinture, et un rejeu marche aussi.
  const heartRateBpm = rec.heartRateMaxAgeS === null ? undefined : heartRateAt(latestHeartRate(), Date.now(), rec.heartRateMaxAgeS);
  const fix = roundFix(heartRateBpm === undefined ? received : { ...received, heartRateBpm });
  rec.lastReceivedMs = fix.timeMs;
  rec.lastReceivedFix = fix;
  rec.lastReceivedAtMs = Date.now();
  if (role === 'show') {
    // Pause manuelle : le GPS reste allumé pour la carte du direct seule ; rien n'est gardé, compté ni évalué (la
    // reprise reste manuelle), et les abonnés aux positions (notification, guidage, test) n'en voient rien.
    rec.pauseFixes.push(fix);
    pausePositionListeners.notify();
    return;
  }
  // Jugée avant les abonnés : ceux qui rejouent la trace gardée après une coupure (guidage des balises, test) écartent
  // les positions du calage (`isGpsSettling`), et partent avec elle ; la notification les voit toutes.
  const settling = stillSettling(fix, recording);
  fixListeners.notify(fix);
  if (settling) return;

  const auto = evaluateAutoPause(state.status === 'paused', rec.belowSinceMs, fix, {
    speedMs: recording.autoPauseSpeedMs,
    delayS: recording.autoPauseDelayS,
  });
  rec.belowSinceMs = auto.belowSinceMs;
  if (auto.event === 'pause') {
    setState({ status: 'paused', pausedReason: 'auto', pauseClock: { sinceMs: Date.now(), frozenAtMs: null } });
    void flushJournal();
    return;
  }
  if (auto.event === 'resume') {
    rec.pendingBreak = true;
    setState({ status: 'recording', pausedReason: null, pauseClock: null });
  }
  if (state.status === 'paused') return;
  keepPoint(fix, rec.fixes, rec.segmentBreaks, journalFixLine(fix), recording.journalFlushS);
  if (rec.fixes.length === MIN_TRACK_POSITIONS) {
    // La trace existe : ce qui l'aurait remplacée ne sert plus, et n'est pas écrit s'il ne l'était pas.
    stopClock();
    rec.heartFixes = [];
    rec.heartBreaks = [];
    rec.heldLines = '';
  }
};

/**
 * Reçoit une mesure de la ceinture d'une session sans position (muscu) : une
 * par seconde au plus, gardée comme une position l'est. Ignorée en pause.
 * D'une sortie à positions, gardée à part tant qu'elle n'a pas de trace
 * (n° 390), pause automatique comprise.
 */
export const receiveHeartSample = (sample: HeartRateSample): void => {
  const recording = rec.currentProfile;
  if (recording !== null && isTrackless() && receivedFixRole(state) === 'evaluate') {
    keepTracklessPoint(keepHeartRateSample(lastHeartMs(), sample, recording.intervalMs));
  }
  if (!rec.heartOnly || recording === null || (state.status !== 'starting' && state.status !== 'recording')) return;
  const fix = keepHeartRateSample(rec.lastReceivedMs, sample, recording.intervalMs);
  if (fix === null) return;
  rec.lastReceivedMs = fix.timeMs;
  keepPoint(fix, rec.heartFixes, rec.heartBreaks, journalHeartRateLine(fix), recording.journalFlushS);
};

/**
 * Garde un point d'heure seule à cet instant, dans une session sans position : comme une mesure de la ceinture l'est
 * (journal compris), un par intervalle au plus ; ignoré en pause. Avec la ceinture, il ne sert qu'à la pause et à la
 * reprise (lot 338) : le segment va jusqu'à la pause même si elle s'était tue, et repart de la reprise sans attendre sa
 * mesure suivante, pour que ni le temps d'avant ne se perde, ni la pause ne se compte. Jamais avant une première
 * mesure : une séance où la ceinture n'a rien donné n'a rien à garder.
 */
export const keepTimePoint = (): void => {
  const recording = rec.currentProfile;
  if (!rec.heartOnly || recording === null || (state.status !== 'starting' && state.status !== 'recording')) return;
  if (!rec.withoutBelt && rec.heartFixes.length === 0) return;
  const fix = keepClockTick(rec.lastReceivedMs, Date.now(), recording.intervalMs);
  if (fix === null) return;
  rec.lastReceivedMs = fix.timeMs;
  keepPoint(fix, rec.heartFixes, rec.heartBreaks, journalHeartRateLine(fix), recording.journalFlushS);
};

/** Battement du minuteur d'une session sans ceinture (lot 210) : un point d'heure seule. Avec la ceinture, sans effet. */
const receiveClockTick = (): void => {
  if (rec.withoutBelt) keepTimePoint();
};

/** Battement du minuteur d'une sortie sans trace : un point d'heure seule, sauf si la ceinture vient d'en donner un. */
const receiveTracklessTick = (): void => {
  if (rec.currentProfile === null || receivedFixRole(state) !== 'evaluate') return;
  keepTracklessPoint(keepClockTick(lastHeartMs(), Date.now(), rec.currentProfile.journalFlushS * 1000));
};

/**
 * Lance le minuteur d'une session sans ceinture, avec un point tout de suite. Écran éteint, il peut ralentir : la
 * durée vient de l'heure des points et du point de l'arrêt, jamais de leur nombre (règle 10). D'une sortie à
 * positions, jusqu'à ce qu'elle ait une trace, un point par paquet du journal seulement (n° 390) : après une coupure,
 * il dit combien de temps elle a duré. Muscu à la ceinture : sans objet.
 */
export const startClock = (): void => {
  stopClock();
  const recording = rec.currentProfile ?? DEFAULT_RECORDING;
  if (isTrackless()) {
    rec.clockTimer = setInterval(receiveTracklessTick, recording.journalFlushS * 1000);
  } else if (rec.withoutBelt) {
    receiveClockTick();
    rec.clockTimer = setInterval(receiveClockTick, recording.intervalMs);
  }
};

/** Arrête le minuteur de `startClock`, s'il tourne. */
export const stopClock = (): void => {
  if (rec.clockTimer !== null) clearInterval(rec.clockTimer);
  rec.clockTimer = null;
};
