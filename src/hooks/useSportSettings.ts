import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import {
  ACTIVITIES_VERSION, activitiesOfFamily, activityFamily, findActivity, newActivityId, insertActivity, withHidden, type Activity,
} from '../core/activities';
import type { ActivityIconId } from '../core/activityIcons';
import { defaultActiveThresholdOf, getSportProfile, type SportFamily } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import { setBeepPitch } from '../platform/beeper';
import { DEFAULT_BEEP_SOUND, beepSoundHz, isBeepSound, type BeepSound } from '../recording/beepSound';
import type { FitnessTestId, FitnessTestSettings } from '../recording/fitnessTest';
import type { WorkoutKind } from '../recording/intervalTimer';
import { isValidCarriedLoad } from '../running/energy';
import type { GearGroup } from '../library/notes';
import { resolveGearGroups, resolveGearLabels } from '../settings/gear';
import {
  DEFAULT_LONG_PRESS_MS, DEFAULT_STOP_HOLD_MS, defaultSpeedRangeOf, effectiveHrZoneLines, isValidLongPress, isValidStopHold,
  moduleActivity, readHiddenFamilies, resetOverrides, resolveBikeKg, resolveBikeType,
  resolveDistanceUnit, resolveEnergyModel, resolveFoil, resolveGradeRange, resolveHrOffset,
  resolvePumping, resolveSpeedRange, resolveSpeedUnit,
  resolveTerrainStepM, resolveThresholdOverride, settingsView, withSetting, withVisibility,
  withoutOverrides, type SettingField, type SportSettingsView, type StoredSettings,
} from '../settings/activitySettings';
import {
  fitnessTestSettings, gearGroupsMap, intervalSettings, readStoredSettings, storedActivities, subscribeStoredSettings, updateStoredSettings, visibility,
  type IntervalSettings, type Visibility,
} from '../settings/storedSettings';

/**
 * Hooks des réglages par activité (`tracker.sportSettings`), lus par
 * `useSyncExternalStore`. Le magasin lui-même, lisible hors d'un composant, est
 * dans `settings/storedSettings.ts` ; il est réexporté ici pour les composants
 * et les pages. Le calcul pur d'un réglage (défauts, valeurs effectives, vue de
 * Réglages) est dans `settings/activitySettings.ts`.
 *
 * Le seuil est volontairement modifiable : 8 nœuds ne vaut qu'en wingfoil, et
 * le réglage fin dépend du matériel et du pratiquant.
 */

export {
  activitySpeedRanges, addGearItem, effectiveBikeSetup, effectiveCadence, effectiveDistanceUnit, effectiveDurationSettings, effectiveEnergyModel,
  effectiveFoil, effectiveGradeRange, effectiveHeartRate, effectiveHrOffset, effectiveJumpSettings, effectiveLiveFields, effectiveLongPressMs,
  effectiveLoopReturnRatio, effectiveMarkGuide, effectiveNotificationFields, effectivePace, effectivePumping, effectiveRecordingProfile,
  effectiveSpeedUnit, effectiveStopHoldMs, effectiveTabChoices, effectiveThresholdOverride, effectiveTurns, effectiveWayTypes, lastRecordActivity,
  lastRecordedOrFirst, muscuActivity, readFitnessTestSettings, readHeartBandPicks, readStoredActivities, readStoredSettings, rememberHeartBandPicks,
  rememberIntervalWorkout, rememberRecordActivity, removeShownPreset, saveFitnessTestSettings, saveIntervalPreset,
  saveShownPreset, subscribeStoredSettings, updateStoredSettings, upgradeStoredActivities, upgradeStoredPresets, type IntervalSettings, type Visibility,
} from '../settings/storedSettings';

/**
 * Matériel enregistré d'une activité, suivi en direct (Statistiques) ; `null`
 * sans activité, option coupée ou sans groupe. Le magasin rend la même table
 * tant que les réglages ne changent pas : la valeur ne bouge pas d'un rendu à l'autre.
 */
export const useGearGroups = (activity: Activity | null): GearGroup[] | null => {
  const map = useSyncExternalStore(gearGroupsMap.subscribe, gearGroupsMap.get);
  const id = activity?.id ?? null;
  return useMemo(() => (id === null ? null : resolveGearGroups({ gearGroups: map }, id)), [map, id]);
};

let appliedBeepHz: number | null = null;

/** Donne aux bips la hauteur du son choisi, s'il a changé depuis la dernière fois. */
const applyBeepSound = (): void => {
  const hz = beepSoundHz(readStoredSettings().beepSound);
  if (hz === appliedBeepHz) return;
  appliedBeepHz = hz;
  setBeepPitch(hz).catch(() => {
    appliedBeepHz = null;
  });
};

/**
 * Son des bips, branché une fois au démarrage : appliqué tout de suite, puis
 * à chaque changement des réglages (Réglages, réglages repris d'un autre appareil).
 */
export const startBeepSound = (): void => {
  applyBeepSound();
  subscribeStoredSettings(applyBeepSound);
};

/** Ce qui est visible, suivi en direct : la barre change dès que Réglages cache ou ré-affiche. */
export const useVisibility = (): Visibility => useSyncExternalStore(visibility.subscribe, visibility.get);

/** Séances du compteur d'un genre (Fractionné ou Timer), suivies en direct. */
export const useIntervalSettings = (kind: WorkoutKind): IntervalSettings =>
  useSyncExternalStore(intervalSettings[kind].subscribe, intervalSettings[kind].get);

/** Réglages d'un test, suivis en direct. */
export const useFitnessTestSettings = (id: FitnessTestId): FitnessTestSettings =>
  useSyncExternalStore(fitnessTestSettings.subscribe, () => fitnessTestSettings.get()[id]);

/**
 * Accès à toutes les activités à la fois, pour la page Réglages : leurs
 * réglages, et la liste elle-même (ajouter, renommer, supprimer). Chaque
 * modification est écrite immédiatement ; les modules la lisent à leur
 * prochain affichage.
 */
export const useAllSportSettings = () => {
  // Lus par `useSyncExternalStore` : une écriture d'ailleurs (compteur du fractionné, `reglages.json`
  // repris du dossier), même faite entre le rendu et l'abonnement, est vue.
  const stored = useSyncExternalStore(subscribeStoredSettings, readStoredSettings);
  const activities = storedActivities(stored);

  const view = useCallback((activity: Activity): SportSettingsView => settingsView(stored, activity), [stored]);

  /** Écrit ou efface (`null`) un réglage d'une activité ; une valeur refusée par `SETTING_FIELDS` n'écrit rien. */
  const setFor = useCallback(
    <F extends SettingField>(id: string, field: F, value: SportSettingsView[F] | null) =>
      updateStoredSettings((stored) => withSetting(stored, id, field, value)),
    []
  );

  /** Remet tous les réglages d'une activité au défaut de son calcul ; le matériel enregistré reste. */
  const resetActivity = useCallback((id: string) => updateStoredSettings((stored) => resetOverrides(stored, id)), []);

  /** Ajoute une activité, rangée avec sa famille ; rend son identifiant, `null` si le nom est vide. */
  const addActivity = useCallback(
    (name: string, base: SportType, color: string, icon?: ActivityIconId): string | null => {
      const trimmed = name.trim();
      if (trimmed === '') return null;
      let id = '';
      updateStoredSettings((stored) => {
        const activities = storedActivities(stored);
        id = newActivityId(trimmed, activities);
        const activity: Activity = { id, name: trimmed, base, color, ...(icon ? { icon } : {}) };
        return { ...stored, activities: insertActivity(activities, activity), activitiesVersion: Math.max(stored.activitiesVersion ?? 0, ACTIVITIES_VERSION) };
      });
      return id;
    },
    []
  );

  /** Renomme, recolore ou change l'icône d'une activité ; un nom vide est ignoré. */
  const updateActivity = useCallback(
    (id: string, patch: { name?: string; color?: string; icon?: ActivityIconId }) => {
      const name = patch.name?.trim();
      updateStoredSettings((stored) => ({
        ...stored,
        activitiesVersion: Math.max(stored.activitiesVersion ?? 0, ACTIVITIES_VERSION),
        activities: storedActivities(stored).map((a) =>
          a.id === id
            ? { ...a, ...(name ? { name } : {}), ...(patch.color ? { color: patch.color } : {}), ...(patch.icon ? { icon: patch.icon } : {}) }
            : a
        ),
      }));
    },
    []
  );

  /**
   * Supprime une activité et ses réglages. Ses sessions restent, rangées sous
   * l'activité de départ de leur calcul, sinon une autre du même calcul, sinon le nom du calcul (`sessionActivity`).
   */
  const removeActivity = useCallback(
    (id: string) =>
      updateStoredSettings((stored) => ({
        ...withoutOverrides(stored, id),
        activities: storedActivities(stored).filter((a) => a.id !== id),
        activitiesVersion: Math.max(stored.activitiesVersion ?? 0, ACTIVITIES_VERSION),
      })),
    []
  );

  /**
   * Cache ou ré-affiche une activité (§10, point 100) ; rien n'est effacé.
   * Ré-afficher une activité d'une famille cachée ré-affiche la famille.
   * Cacher la dernière activité visible de la dernière famille visible est refusé.
   */
  const setActivityHidden = useCallback(
    (id: string, hidden: boolean) =>
      updateStoredSettings((stored) => {
        const activities = storedActivities(stored);
        const hiddenFamilies = readHiddenFamilies(stored);
        const target = activities.find((a) => a.id === id);
        if (!target) return null;
        const nextActivities = activities.map((a) => (a.id === id ? withHidden(a, hidden) : a));
        const family = activityFamily(target);
        return withVisibility(stored, nextActivities, hidden ? hiddenFamilies : hiddenFamilies.filter((f) => f !== family));
      }),
    []
  );

  /**
   * Cache ou ré-affiche une famille. Ré-afficher une famille dont toutes les
   * activités sont cachées les ré-affiche toutes ; sinon chacune garde son
   * choix. Cacher la dernière famille visible est refusé.
   */
  const setFamilyHidden = useCallback(
    (family: SportFamily, hidden: boolean) =>
      updateStoredSettings((stored) => {
        const activities = storedActivities(stored);
        const hiddenFamilies = readHiddenFamilies(stored);
        if (hidden) return withVisibility(stored, activities, hiddenFamilies.includes(family) ? hiddenFamilies : [...hiddenFamilies, family]);
        const own = activitiesOfFamily(activities, family);
        const allHidden = own.length > 0 && own.every((a) => a.hidden);
        const nextActivities = allHidden ? activities.map((a) => (activityFamily(a) === family ? withHidden(a, false) : a)) : activities;
        return withVisibility(stored, nextActivities, hiddenFamilies.filter((f) => f !== family));
      }),
    []
  );

  const longPressMs = isValidLongPress(stored.longPressMs) ? stored.longPressMs : DEFAULT_LONG_PRESS_MS;
  /** Durée de l'appui long, en millisecondes ; `null` revient au défaut. */
  const setLongPressMs = useCallback(
    (value: number | null) => {
      if (value !== null && !isValidLongPress(value)) return;
      updateStoredSettings((stored) => {
        const next: StoredSettings = { ...stored };
        if (value === null) delete next.longPressMs;
        else next.longPressMs = value;
        return next;
      });
    },
    []
  );

  const stopHoldMs = isValidStopHold(stored.stopHoldMs) ? stored.stopHoldMs : DEFAULT_STOP_HOLD_MS;
  /** Durée de l'appui long qui arrête l'enregistrement, en millisecondes (0 : simple appui) ; `null` revient au défaut. */
  const setStopHoldMs = useCallback(
    (value: number | null) => {
      if (value !== null && !isValidStopHold(value)) return;
      updateStoredSettings((stored) => {
        const next: StoredSettings = { ...stored };
        if (value === null) delete next.stopHoldMs;
        else next.stopHoldMs = value;
        return next;
      });
    },
    []
  );

  const beepSound = isBeepSound(stored.beepSound) ? stored.beepSound : DEFAULT_BEEP_SOUND;
  /**
   * Son de tous les bips ; le choix est toujours écrit (26/10), pour qu'un
   * changement du défaut ne touche pas un son choisi.
   */
  const setBeepSound = useCallback(
    (value: BeepSound) => {
      updateStoredSettings((stored) => ({ ...stored, beepSound: value }));
    },
    []
  );

  return {
    activities, view, setFor, resetActivity, addActivity, updateActivity, removeActivity, longPressMs, setLongPressMs,
    stopHoldMs, setStopHoldMs, beepSound, setBeepSound, hiddenFamilies: readHiddenFamilies(stored), setActivityHidden, setFamilyHidden,
  };
};

/**
 * `value` lui-même, ou celui d'un rendu précédent de même texte : une valeur
 * relue du stockage à chaque écriture ne refait pas ce qui en dépend
 * (coloration de la trace) tant qu'elle ne change pas.
 */
const useStableByText = <T,>(value: T): T => {
  const text = JSON.stringify(value);
  const [kept, setKept] = useState({ text, value });
  if (kept.text === text) return kept.value;
  setKept({ text, value });
  return value;
};

/**
 * Réglages d'un module d'analyse : son activité courante, le profil de son
 * calcul et les réglages rangés sous elle. Un module ne reprend que les
 * activités de sa famille : la course n'hérite pas du seuil de vol du
 * wingfoil (règle 9).
 */
export const useSportSettings = (family: SportFamily) => {
  // Lus par `useSyncExternalStore`, abonnés aux seuls réglages : une écriture d'ailleurs (Réglages,
  // réglages repris du dossier), même faite entre le rendu et l'abonnement, est vue (E-B6, A4).
  const stored = useSyncExternalStore(subscribeStoredSettings, readStoredSettings);
  const activities = storedActivities(stored);
  // Refaite seulement si l'activité retenue ou la liste change, pas à chaque écriture d'un autre réglage.
  const remembered = stored.moduleActivity?.[family];
  const legacySport = stored.sport;
  const activity = useMemo(
    () => moduleActivity({ moduleActivity: { [family]: remembered }, sport: legacySport }, activities, family),
    [remembered, legacySport, activities, family]
  );
  const sport = activity.base;
  const profile = useMemo(() => getSportProfile(sport), [sport]);
  const id = activity.id;

  /** Change l'activité du module ; un identifiant d'une autre famille est ignoré. */
  const setActivity = useCallback(
    (nextId: string) => {
      // Relus à l'instant : une écriture d'ailleurs, faite depuis le dernier rendu, est gardée.
      updateStoredSettings((current) => {
        const next = findActivity(storedActivities(current), nextId);
        if (!next || activityFamily(next) !== family) return null;
        return { ...current, moduleActivity: { ...current.moduleActivity, [family]: next.id } };
      });
    },
    [family]
  );

  /** Support sur foil de l'activité, réglé dans Réglages ; une session peut avoir le sien. */
  const foil = resolveFoil(stored, activity) ?? false;
  /** Pumping foil de l'activité, réglé dans Réglages ; une session peut avoir le sien. */
  const pumping = resolvePumping(stored, activity) ?? false;

  /**
   * Seuil réglé ou pré-réglé pour l'activité (0 : aucun seuil réglé, arrêts complets ôtés d'office),
   * `null` sans l'un ni l'autre : en voile, la suggestion selon l'allure ; en surf, le défaut dépend du
   * foil de la session.
   */
  const thresholdOverride = resolveThresholdOverride(stored, activity);
  const activeThreshold = thresholdOverride ?? defaultActiveThresholdOf(profile, foil);
  const isThresholdOverridden = thresholdOverride !== null;

  /** Pas des échantillons d'altitude du terrain, réglé dans Réglages ; `null` en voile. */
  const terrainStepM = resolveTerrainStepM(stored, activity);

  // Lecture seule : les unités se choisissent dans Réglages, par activité.
  const speedUnit = resolveSpeedUnit(stored, activity);
  const distanceUnit = resolveDistanceUnit(stored, activity);

  // Lecture seule ici : les bornes de l'activité se règlent dans Réglages, celles
  // d'une trace dans sa fiche (brouillon du module).
  const speedRange = useStableByText(resolveSpeedRange(stored, activity));
  const gradeRange = useStableByText(resolveGradeRange(stored, activity));

  // Vélo : type et poids, réglés dans Réglages.
  const bikeType = resolveBikeType(stored, activity);
  const bikeWeightKg = resolveBikeKg(stored, activity, bikeType);
  // Course : charge portée, réglée dans Réglages.
  const storedLoad = stored.carriedLoads?.[id];
  const carriedLoadKg = isValidCarriedLoad(storedLoad) ? storedLoad : 0;
  // À pied : modèle de dépense, réglé dans Réglages.
  const energyModel = resolveEnergyModel(stored, activity);
  const gearLabels = useStableByText(resolveGearLabels(stored, id));
  const gearGroups = useStableByText(resolveGearGroups(stored, id));
  // Cardio : décalage des seuils S1 et S2, réglé dans Réglages.
  const hrOffsetBpm = resolveHrOffset(stored, activity);
  // Cardio : limites des zones sur la courbe de FC, case « Zones » de l'onglet cardio (05/11).
  const hrZoneLines = effectiveHrZoneLines(stored, activity);
  const setHrZoneLines = useCallback((on: boolean) => updateStoredSettings((current) => withSetting(current, id, 'hrZoneLines', on)), [id]);

  return {
    activity,
    setActivity,
    sport,
    profile,
    activeThreshold,
    thresholdOverride,
    isThresholdOverridden,
    terrainStepM,
    speedUnit,
    distanceUnit,
    /** Bornes du dégradé réglées pour l'activité dans Réglages ou pré-réglées, ou `null` pour le défaut du module. */
    speedRange,
    /** Bornes de la couleur de pente de la courbe d'altitude, réglées dans Réglages ou par défaut. */
    gradeRange,
    /** Bornes du dégradé à défaut de réglage, propres au traitement du calcul. */
    defaultSpeedRange: defaultSpeedRangeOf(activity),
    bikeType,
    /** Poids du vélo effectif, en kg (celui du type à défaut de réglage). */
    bikeWeightKg,
    /** Charge portée de l'activité, en kg (0 sans réglage) ; une session peut avoir la sienne. */
    carriedLoadKg,
    /** Modèle de dépense à pied de l'activité : course (Minetti) ou marche (Pandolf). */
    energyModel,
    /** Intitulés des deux champs de matériel des notes (hors voile), réglés dans Réglages ou par défaut. */
    gearLabels,
    /** Matériel enregistré de l'activité, choisi par groupe dans l'onglet du matériel ; `null` : option coupée ou aucun groupe. */
    gearGroups,
    /** Décalage des seuils cardio de l'activité, en bpm. */
    hrOffsetBpm,
    /** Limites des zones Z1 à Z5 sur la courbe de FC, et leur case (rangée pour l'activité). */
    hrZoneLines,
    setHrZoneLines,
    foil,
    pumping,
  };
};
