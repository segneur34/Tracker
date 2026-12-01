import { isManualPause, isRecordingSession } from '../recording/session';
import { useSyncExternalStore } from 'react';
import type { Activity } from '../core/activities';
import { getSportProfile, hasPositions, isTestSport } from '../core/sportProfiles';
import { playPattern } from '../platform/beeper';
import type { LocationFix } from '../platform/location';
import {
  FITNESS_TESTS, closeFitnessTest, finishRamp, fixSpeedMs, guideReadings, phaseRemainingS, replayFitnessTest, resolveFitnessTestParams,
  startEffortNow, startFitnessTest, stepFitnessTest, stepTargetMs, testBegun,
  type FitnessTestId, type FitnessTestParams, type FitnessTestState, type SessionTest, type TestPhase, type TestRunner,
} from '../recording/fitnessTest';
import { TEST_SIGNAL_TONES, type TestSignal } from '../recording/signalTones';
import { getLiveSegments, getRecordedTest, getRecorderState, isGpsSettling, noteFitnessTest, subscribeToFixes, subscribeToRecorder } from './useRecorder';
import { readRunnerProfile } from './useRunnerProfile';
import { runnerAge, type RunnerProfile } from '../library/athleteProfile';
import { effectiveHrOffset, readFitnessTestSettings } from './useSportSettings';
import { createStore } from './createStore';

/**
 * Guidage d'un test (Entraînement › Tests : FC max, VO2max) pendant
 * l'enregistrement, hors des composants comme l'enregistreur et les balises
 * (`useMarkGuide`) : il tourne écran éteint, page fermée, sur les positions
 * reçues (`subscribeToFixes`), la seule boucle sûre écran éteint.
 *
 * Il démarre quand l'enregistrement porte une activité de test, au départ ou
 * en cours de route, avec les réglages du test armé (`armFitnessTest`, le
 * choix de la rangée « Test ») et les zones du cardio de Pratiquant ; il
 * s'arrête à l'arrêt ou au passage à une activité qui n'est pas un test, et
 * ce qui est fait reste dans la fiche. Un test qui a atteint sa rampe ou son effort n'est pas
 * refait dans le même enregistrement. « Partir maintenant » (`startFitnessEffortNow`) avance le
 * départ de l'effort minuté de la VO2max.
 *
 * À chaque position, l'état avance (`stepFitnessTest`) avec la FC jointe par
 * l'enregistreur et la vitesse du GPS (sinon celle des deux dernières
 * positions) ; une pause manuelle vue depuis la position précédente compte
 * comme reprise. Chaque signal est joué une fois (`playPattern`, vibreur
 * compris) et consigné en `console.debug` (« [test] … ») pour le banc. Le
 * test va à l'enregistreur à chaque position (`noteFitnessTest`), au journal
 * à chaque phase, palier et fin. Session reprise après une chute du moteur de
 * la page (lot 156) : le test armé se relit du journal, et son état se refait en
 * silence sur les positions relues (`replayFitnessTest`).
 */

export interface FitnessTestView {
  /** Vrai pendant un enregistrement d'une activité de test. */
  active: boolean;
  params: FitnessTestParams | null;
  phase: TestPhase;
  /** Temps restant de la phase, en secondes ; `null` hors d'une phase minutée. */
  remainingS: number | null;
  /** Palier en cours, ou minute de l'effort, comptés depuis 1 ; 0 avant la rampe ou l'effort. */
  step: number;
  /** Minutes de l'effort minuté, `null` pour la rampe. */
  stepOf: number | null;
  /** Durée de l'effort minuté, en secondes ; `null` pour la rampe. */
  effortS: number | null;
  /** Distance de l'effort depuis son départ, pour le direct ; `null` avant lui et pour la rampe. */
  effortDistanceM: number | null;
  /** Vitesse cible du palier en cours, `null` hors de la rampe. */
  targetMs: number | null;
  /** FC et vitesse lissées que lit le guidage. */
  hrBpm: number | null;
  speedMs: number | null;
  lastSignal: { signal: TestSignal; timeMs: number } | null;
}

const INACTIVE: FitnessTestView = {
  active: false,
  params: null,
  phase: 'attente',
  remainingS: null,
  step: 0,
  stepOf: null,
  effortS: null,
  effortDistanceM: null,
  targetMs: null,
  hrBpm: null,
  speedMs: null,
  lastSignal: null,
};

interface Session {
  state: FitnessTestState;
  /** Position précédente, pour la vitesse quand le GPS n'en donne pas. */
  previous: LocationFix | null;
  /** Pause manuelle vue depuis la position précédente. */
  sawPause: boolean;
}

/** Ce que le test lit de Pratiquant : âge, FC et seuils ; modèle des zones et décalage de l'activité de test (celui du calcul de test sans elle). */
export const fitnessTestRunner = (profile: RunnerProfile, activity: Activity | null = null): TestRunner => ({
  athlete: profile,
  age: runnerAge(profile),
  zoneModel: getSportProfile(activity?.base ?? 'run-test').heartRate.zoneModel,
  offsetBpm: activity ? effectiveHrOffset(activity) : getSportProfile('run-test').heartRate.thresholdOffsetBpm,
});

let armed: FitnessTestId = 'fc-max';
let session: Session | null = null;
/** Dernier test fini dans cet enregistrement, pour ne pas en relancer un après sa rampe ; effacé au repos. */
let closed: SessionTest | null = null;
const store = createStore<FitnessTestView>(INACTIVE);

const publish = () => {
  if (!session) {
    store.set(INACTIVE);
    return;
  }
  const { state } = session;
  const readings = guideReadings(state);
  const { protocol, effortS } = state.params;
  const minutes = protocol.kind === 'effort' && effortS !== null ? Math.round(effortS / protocol.minuteS) : null;
  const effortBegun = state.effortStartActiveMs !== null;
  store.set({
    active: true,
    params: state.params,
    phase: state.phase,
    remainingS: phaseRemainingS(state),
    step: state.phase === 'rampe' ? state.step + 1 : state.phase === 'effort' && minutes !== null ? Math.min(minutes, state.effortMinute + 1) : 0,
    stepOf: minutes,
    effortS,
    effortDistanceM: effortBegun ? state.effortDistM : null,
    targetMs: state.phase === 'rampe' ? stepTargetMs(state) : null,
    hrBpm: readings.hrBpm,
    speedMs: readings.speedMs,
    lastSignal: state.lastSignal,
  });
};

const play = (signal: TestSignal, timeMs: number) => {
  console.debug(`[test] ${signal} à ${timeMs}`);
  void playPattern(TEST_SIGNAL_TONES[signal], true).catch(() => {});
};

/** Le test avance d'un état à l'autre : signal joué, enregistreur tenu à jour, journal aux phases et paliers. */
const advance = (current: Session, next: { state: FitnessTestState; signal: TestSignal | null }) => {
  const before = current.state;
  if (next.state === before) return;
  current.state = next.state;
  if (next.signal && next.state.lastSignal) play(next.signal, next.state.lastSignal.timeMs);
  const milestone = next.state.phase !== before.phase || next.state.test?.steps.length !== before.test?.steps.length;
  if (next.state.test) noteFitnessTest(next.state.test, milestone);
};

const onFix = (fix: LocationFix) => {
  const current = session;
  // Position du calage du GPS au départ (lot 232), que la trace ne garde pas : le test part du premier point gardé,
  // comme son rejeu après une coupure (`replayFitnessTest`, sur la trace gardée).
  if (!current || isGpsSettling()) return;
  const resumed = current.sawPause;
  current.sawPause = false;
  // Vitesse du GPS, sinon celle tirée de la position précédente, proche (protocole du test).
  const speedMs = fixSpeedMs(fix, current.previous, current.state.params.protocol.derivedSpeedMaxGapS);
  current.previous = fix;
  advance(current, stepFitnessTest(current.state, { timeMs: fix.timeMs, speedMs, hrBpm: fix.heartRateBpm }, { resumed }));
  publish();
};

/** Ferme le test en cours : son dernier état va à l'enregistreur et au journal. */
const end = () => {
  if (!session) return;
  const test = closeFitnessTest(session.state);
  if (test) {
    noteFitnessTest(test, true);
    closed = test;
  }
  session = null;
  publish();
};

/** Démarre ou arrête le guidage selon l'état de l'enregistreur. */
const sync = () => {
  const recorder = getRecorderState();
  const recording = isRecordingSession(recorder);
  if (recorder.status === 'idle') closed = null;
  // Un test guidé suit la vitesse du GPS : un test sans position (FC de nuit, lot 213) n'est pas guidé, ni bip ni palier.
  const testing = recording && recorder.activity !== null && isTestSport(recorder.activity.base) && hasPositions(recorder.activity.base);
  const kept = recorder.resuming ? getRecordedTest() : null;
  if (!testing) {
    // Reprise sur une autre activité : le test fait avant ne se refait pas si elle revient au test.
    if (kept) closed = kept;
    end();
    return;
  }
  if (!session) {
    if (closed && testBegun(closed)) return;
    if (kept) armed = kept.protocol;
    const protocol = FITNESS_TESTS[armed];
    // Repris : la durée d'effort rangée dans le test, même si le réglage a changé depuis.
    const settings = readFitnessTestSettings(armed);
    const keptEffortS = kept?.settings.effortS;
    const params = resolveFitnessTestParams(
      protocol, keptEffortS !== undefined ? { ...settings, effortS: keptEffortS } : settings, fitnessTestRunner(readRunnerProfile(), recorder.activity!)
    );
    session = kept
      ? { ...replayFitnessTest(params, getLiveSegments(), kept), sawPause: false }
      : { state: startFitnessTest(params), previous: null, sawPause: false };
    // Le dernier état refait, plus récent que la dernière ligne du journal ; sans le réécrire.
    if (kept && session.state.test) noteFitnessTest(session.state.test, false);
    publish();
  }
  if (isManualPause(recorder)) session.sawPause = true;
};

let started = false;

/** Branche le guidage des tests sur l'enregistreur ; à appeler une fois au démarrage de l'application. */
export const startFitnessTestGuide = (): void => {
  if (started) return;
  started = true;
  subscribeToRecorder(sync);
  subscribeToFixes(onFix);
  sync();
};

/** Test à guider au prochain départ d'une activité de test (rangée « Test » d'Enregistrer). */
export const armFitnessTest = (id: FitnessTestId): void => {
  armed = id;
};

/** « Finir la rampe », à l'heure de la dernière position ; sans effet hors de la rampe. */
export const finishFitnessRamp = (): void => {
  const current = session;
  if (!current) return;
  advance(current, finishRamp(current.state));
  publish();
};

/** « Partir maintenant » : l'effort minuté part à l'heure de la dernière position ; sans effet hors de son échauffement. */
export const startFitnessEffortNow = (): void => {
  const current = session;
  if (!current) return;
  advance(current, startEffortNow(current.state));
  publish();
};

/** État du guidage, hors React (notification de l'enregistrement : le palier). */
export const getFitnessTestView = (): FitnessTestView => store.get();

/** État du guidage, relu à chaque position. */
export const useFitnessTest = (): FitnessTestView => useSyncExternalStore(store.subscribe, store.get);
