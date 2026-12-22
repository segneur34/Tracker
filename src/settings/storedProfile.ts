import type { Activity } from '../core/activities';
import type { HeartRateZones } from '../core/heartRate';
import { getSportProfile } from '../core/sportProfiles';
import { STORAGE_KEYS } from '../core/storageKeys';
import { EMPTY_RUNNER_PROFILE, runnerHeartRateZones, storedRunnerProfile, type RunnerProfile } from '../library/athleteProfile';
import { ROOT_GOAL } from '../library/rootGrowth';
import { readStoredRecord } from './storedRecord';
import { effectiveHrOffset } from './storedSettings';

/**
 * Profil du pratiquant rangé sur l'appareil (`tracker.runnerProfile`), lu hors
 * composant : enregistrement, notification, statistiques du direct. Le hook qui
 * le suit et l'écrit est `hooks/useRunnerProfile.ts` ; sa forme et ses règles
 * pures sont dans `library/athleteProfile.ts` et `library/profile.ts`.
 */

/** Où le profil est rangé : son espace de noms et sa clé, communs à la lecture et au hook. */
export const RUNNER_PROFILE_NAMESPACE = STORAGE_KEYS.runnerProfile;
export const RUNNER_PROFILE_KEY = 'me';

/** Relecture contrôlée du profil rangé : il voyage par le fichier de réglages, d'où il peut revenir abîmé. */
export const checkedRunnerProfile = (raw: unknown): RunnerProfile => storedRunnerProfile(raw, ROOT_GOAL);

/** Profil du pratiquant, hors composant (statistiques du direct). */
export const readRunnerProfile = (): RunnerProfile =>
  readStoredRecord(RUNNER_PROFILE_NAMESPACE, RUNNER_PROFILE_KEY, EMPTY_RUNNER_PROFILE, checkedRunnerProfile);

/** Zones et seuils cardiaques du pratiquant pour une activité (décalage compris), hors composant. */
export const readHeartRateZones = (activity: Activity): HeartRateZones | null =>
  runnerHeartRateZones(readRunnerProfile(), getSportProfile(activity.base).heartRate, effectiveHrOffset(activity));

/** Bornes des zones cardiaques du pratiquant pour une activité, hors composant (chiffres du direct). */
export const readHeartRateZoneBounds = (activity: Activity): number[] | null => readHeartRateZones(activity)?.bounds ?? null;
