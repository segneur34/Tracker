import type { LocationFix } from '../../platform/location';
import type { SessionTest } from '../../recording/fitnessTest';
import { headingFixes, shownLiveFix } from '../../recording/livePosition';
import { segmentCount, splitIntoSegments, type HeartRateFix } from '../../recording/session';
import { rec } from './session';
import { isBusy, pausePositionListeners, subscribe } from './store';

/** Lecture de l'enregistrement en cours, pour la carte et les chiffres du direct ; vide au repos. */

/**
 * Vrai pendant le calage du GPS au départ (`recording/gpsSettle.ts`, lot 232) : lu par un abonné aux positions, la
 * position qu'il reçoit n'est pas gardée dans la trace. Le guidage des balises et le test l'écartent : après une
 * coupure, ils se rejouent sur la trace gardée seule, et le direct doit partir du même instant.
 */
export const isGpsSettling = (): boolean => rec.settlingFix !== null;

/**
 * Vrai entre la levée d'une pause manuelle (« Continuer » compris) et le premier point gardé ensuite : la durée des
 * statistiques ne retranche pas encore cette pause (`chronoStartMs`, le chronomètre de la notification).
 */
export const isManualResumePending = (): boolean => rec.manualBreakAutoPartMs !== null;

/**
 * Départ de la session en cours, celui de l'en-tête de son journal : le même après une reprise ou une page relancée ;
 * `null` au repos.
 */
export const getRecordingStartMs = (): number | null => (isBusy() ? rec.startedAtMs : null);

/** Test relu du journal ou tenu à jour, pour le guidage repris (`useFitnessTest`) ; `null` sans test. */
export const getRecordedTest = (): SessionTest | null => rec.currentTest;

/**
 * Mesures de la ceinture d'une session sans position (muscu) en cours, un
 * tableau par segment continu : la FC moyenne du direct. Vide sinon.
 */
export const getLiveHeartSegments = (): HeartRateFix[][] => (isBusy() && rec.heartOnly ? splitIntoSegments(rec.heartFixes, rec.heartBreaks) : []);

/** Trace de l'enregistrement en cours, un tableau par segment continu : la carte et les statistiques en direct. */
export const getLiveSegments = (): LocationFix[][] => (isBusy() ? splitIntoSegments(rec.fixes, rec.segmentBreaks) : []);

/** Positions de l'enregistrement en cours, toutes pauses confondues, sans recopie : à ne pas modifier. */
export const getLiveFixes = (): ReadonlyArray<LocationFix> => (isBusy() ? rec.fixes : []);

/** Dernière position gardée de l'enregistrement en cours. */
export const getLastFix = (): LocationFix | null => (isBusy() && rec.fixes.length > 0 ? rec.fixes[rec.fixes.length - 1] : null);

/**
 * Position de la carte du direct : la dernière gardée, ou en pause manuelle la dernière reçue (`shownLiveFix`) ;
 * pendant le calage du GPS au départ, la dernière reçue, que la trace ne garde pas encore (lot 232).
 */
export const getLivePosition = (): LocationFix | null =>
  (isBusy() ? shownLiveFix(rec.fixes[rec.fixes.length - 1] ?? rec.settlingFix, rec.pauseFixes) : null);

export const subscribeToLivePosition = (listener: () => void): (() => void) => {
  const fromState = subscribe(listener);
  const fromPause = pausePositionListeners.subscribe(listener);
  return () => {
    fromState();
    fromPause();
  };
};

/** Positions d'où la carte tire le cap de sa flèche : en pause manuelle, celles reçues depuis le point de la pause. */
export const getLiveHeadingFixes = (): ReadonlyArray<LocationFix> => (isBusy() ? headingFixes(rec.fixes, rec.pauseFixes) : []);

/** Nombre de segments de l'enregistrement en cours : la dernière position gardée est dans le dernier. */
export const getLiveSegmentCount = (): number => (isBusy() ? segmentCount(rec.fixes.length, rec.segmentBreaks) : 0);
