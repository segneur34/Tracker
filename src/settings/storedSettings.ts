import { STORAGE_KEYS } from '../core/storageKeys';
import { isActivityShown, readActivities, visibleActivities, visibleFamilies, type Activity } from '../core/activities';
import { trainingKind, type RecordingProfile, type SportFamily } from '../core/sportProfiles';
import type { TabChoices } from '../core/analysisTabs';
import type { DistanceUnit, SpeedUnit } from '../core/units';
import { createJsonSelector, sameJson, type JsonSelector } from '../platform/jsonSelector';
import { jsonStore } from '../platform/storage';
import { FITNESS_TESTS, defaultEffortS, sanitizeFitnessTestSettings, type FitnessTestId, type FitnessTestSettings } from '../recording/fitnessTest';
import {
  DEFAULT_INTERVAL_WORKOUT, DEFAULT_TIMER_WORKOUT, MAX_INTERVAL_PRESETS, addPreset, replacePreset, sameWorkout, sanitizePresets, sanitizeWorkout, withoutPreset,
  type IntervalPreset, type IntervalWorkout, type WorkoutKind,
} from '../recording/intervalTimer';
import type { LiveFieldKey } from '../recording/liveFields';
import { sanitizeBandPicks, type HeartBandPicks } from '../recording/zoneAlert';
import type { MarkGuideSettings } from '../recording/markGuide';
import type { JumpSettings } from '../recording/jumpSettings';
import type { BikeType } from '../cycling/energy';
import type { EnergyModel } from '../running/energy';
import type { GearItem } from '../library/notes';
import type { ActivitySpeedRanges } from '../library/sessionTrack';
import type { DurationSettings, PaceLevel } from '../planning/duration';
import type { WayType } from '../planning/brouterProfile';
import type { GradeRange } from '../land/grade';
import { DEFAULT_INTERVAL_PRESETS } from './activityPresets';
import { sanitizeGearGroups, withGearItem } from './gear';
import { currentPreset } from './settingsMerge';
import {
  DEFAULT_LONG_PRESS_MS, DEFAULT_STOP_HOLD_MS, PRESETS_VERSION, defaultSpeedRangeOf, durationSettingsOf, isValidLongPress, isValidStopHold,
  readHiddenFamilies, resetStoredPresets, resolveActivityPace, resolveBikeKg, resolveBikeType, resolveCadence,
  resolveDistanceUnit, resolveEnergyModel, resolveFoil, resolveGradeRange, resolveHeartRate, resolveHrOffset, resolveJumps, resolveLiveFields,
  resolveLoopReturnRatio, resolveMarkGuide, resolveNotificationFields, resolvePumping, resolveRecordingProfile, resolveTurns, resolveSpeedRange, resolveSpeedUnit,
  resolveTabChoices, resolveThresholdOverride, resolveWayTypes, withUpgradedActivities, type StoredSettings,
} from './activitySettings';

/**
 * Magasin des réglages par activité (`tracker.sportSettings`), hors composant :
 * sa lecture, ses écritures, relues au moment d'écrire, et la valeur effective
 * de chaque réglage. Les hooks qui le suivent sont dans
 * `hooks/useSportSettings.ts`, qui réexporte ce qui suit pour les composants et
 * les pages ; un fichier sans React de `hooks/` lit ici. Le calcul pur d'un
 * réglage (défauts, valeurs effectives, vue de Réglages) est dans
 * `activitySettings.ts`.
 */

const STORAGE_KEY = STORAGE_KEYS.sportSettings;

/** Dernières bornes de la course à bornes de l'activité (choix retenu), `null` sans elles. */
export const readHeartBandPicks = (activityId: string): HeartBandPicks | null => sanitizeBandPicks(readStoredSettings().heartBands?.[activityId]);

/** Retient les bornes de la course à bornes de l'activité, proposées pré-remplies la fois suivante. */
export const rememberHeartBandPicks = (activityId: string, picks: HeartBandPicks): void =>
  updateStoredSettings((stored) => ({ ...stored, heartBands: { ...stored.heartBands, [activityId]: picks } }));

/** Seuil fixé pour une activité, hors composant (résumés de la bibliothèque) ; `undefined` sans réglage ni pré-réglage. */
export const effectiveThresholdOverride = (activity: Activity): number | undefined =>
  resolveThresholdOverride(readStoredSettings(), activity) ?? undefined;

/** Bornes de couleur d'une activité, hors composant (vignettes, partage) : réglées ou pré-réglées, et par défaut. */
export const activitySpeedRanges = (activity: Activity): ActivitySpeedRanges => ({
  fixed: resolveSpeedRange(readStoredSettings(), activity),
  fallback: defaultSpeedRangeOf(activity),
});

/** Matériel enregistré de toutes les activités, la même table tant que son texte ne change pas. */
export const gearGroupsMap = createJsonSelector<StoredSettings['gearGroups']>(STORAGE_KEY, () => readStoredSettings().gearGroups);

/**
 * Ajoute une pièce au matériel enregistré d'une activité, tout de suite, hors
 * du brouillon de la session (« Ajouter à la liste » de l'analyse) ; le module
 * suit par `jsonStore.subscribe`. Rend la pièce, `null` si rien n'est ajouté.
 */
export const addGearItem = (activityId: string, groupId: string, name: string): GearItem | null => {
  const stored = readStoredSettings();
  const next = withGearItem(sanitizeGearGroups(stored.gearGroups?.[activityId]) ?? [], groupId, name);
  if (!next) return null;
  writeStored({ ...stored, gearGroups: { ...stored.gearGroups, [activityId]: next.groups } });
  return next.item;
};

/** Décalage des seuils cardio d'une activité, hors composant (direct, test guidé). */
export const effectiveHrOffset = (activity: Activity): number => resolveHrOffset(readStoredSettings(), activity);

/**
 * Réglages enregistrés, pour qui calcule hors d'un composant : les résumés de
 * la bibliothèque. L'ancienne allure imposée par support (`referenceSpeeds`)
 * est écartée : depuis le 24 septembre 2026, elle vit dans la fiche de chaque
 * session (§10, point 46), et la prochaine écriture la retire de l'appareil
 * et de `reglages.json`.
 */
export const readStoredSettings = (): StoredSettings => {
  const raw = jsonStore.read<StoredSettings & { referenceSpeeds?: unknown }>(STORAGE_KEY);
  // Même objet tant que la valeur enregistrée ne change pas : c'est l'instantané de `useSyncExternalStore`.
  if (storedCache && storedCache.raw === raw) return storedCache.value;
  const { referenceSpeeds: _abandoned, ...settings } = raw ?? {};
  storedCache = { raw, value: settings };
  return settings;
};

let storedCache: { raw: unknown; value: StoredSettings } | null = null;

/** Abonnement aux seules écritures des réglages : les autres clés du stockage ne réveillent personne. */
export const subscribeStoredSettings = (listener: () => void): (() => void) => jsonStore.subscribeKey(STORAGE_KEY, listener);

let activitiesCache: { raw: unknown; text: string; value: Activity[] } | null = null;

/**
 * Activités des réglages, même tableau tant que leur texte ne change pas :
 * une écriture d'un autre réglage ne refait ni la liste ni ce qui en dépend.
 */
export const storedActivities = (stored: StoredSettings): Activity[] => {
  const raw = stored.activities;
  if (activitiesCache && activitiesCache.raw === raw) return activitiesCache.value;
  const text = JSON.stringify(raw ?? null);
  if (activitiesCache && activitiesCache.text === text) {
    activitiesCache = { ...activitiesCache, raw };
    return activitiesCache.value;
  }
  activitiesCache = { raw, text, value: readActivities(raw) };
  return activitiesCache.value;
};

/**
 * Toute écriture porte la version des pré-réglages : ce qu'elle contient est choisi avec eux. Jamais
 * rabaissée : réglages repris d'une version plus récente de l'application, un numéro plus bas ferait
 * effacer de nouveau, chez elle, des réglages saisis depuis (`resetStoredPresets`).
 */
const writeStored = (settings: StoredSettings): void =>
  jsonStore.write(STORAGE_KEY, { ...settings, presetsVersion: Math.max(settings.presetsVersion ?? 0, PRESETS_VERSION) });

/**
 * Réécrit les réglages à partir de ceux du moment, relus à l'instant et non
 * figés au dernier rendu : deux écritures d'un même geste se cumulent, et une
 * écriture d'ailleurs n'est pas défaite. `change` rend `null` (ou rien) s'il
 * n'y a rien à écrire.
 */
export const updateStoredSettings = (change: (stored: StoredSettings) => StoredSettings | null | undefined): void => {
  const next = change(readStoredSettings());
  if (next) writeStored(next);
};

/**
 * Met à jour, une fois, une liste d'activités d'une version d'avant
 * (`upgradeActivities`). À appeler au démarrage, une fois les réglages du
 * dossier mémoire repris, et avant que la bibliothèque ne guette les
 * changements de réglages : ce n'est pas un changement de l'utilisateur, et
 * la date des réglages de l'appareil ne bouge pas. Rend vrai si la liste a
 * été récrite : le fichier de réglages de l'appareil est alors à récrire, à
 * la même date (`settingsUpgraded`). Sans liste rangée, rien à faire : celle
 * du premier lancement est déjà à jour.
 */
export const upgradeStoredActivities = (): boolean => {
  const stored = readStoredSettings();
  const next = withUpgradedActivities(stored);
  if (next === stored) return false;
  // Version des pré-réglages laissée telle quelle : `upgradeStoredPresets`, qui suit, a encore à effacer.
  jsonStore.write(STORAGE_KEY, next);
  return true;
};

/**
 * Efface, une fois, les réglages des calculs dont les pré-réglages ont été
 * repris (`resetStoredPresets`). À appeler au démarrage, comme
 * `upgradeStoredActivities` ; rend vrai si les réglages ont été récrits.
 */
export const upgradeStoredPresets = (): boolean => {
  const stored = readStoredSettings();
  const next = resetStoredPresets(stored);
  if (next === stored) return false;
  writeStored(next);
  return true;
};

/** Modèle de dépense d'une activité, réglé ou par défaut. Utilisable hors composant (direct). */
export const effectiveEnergyModel = (activity: Activity): EnergyModel => resolveEnergyModel(readStoredSettings(), activity);

export const readStoredActivities = (): Activity[] => readActivities(readStoredSettings().activities);

/** Dernière activité enregistrée, si elle existe encore. */
export const lastRecordActivity = (): Activity | null => {
  const stored = readStoredSettings();
  return readActivities(stored.activities).find((a) => a.id === stored.recordActivity) ?? null;
};

/** Parmi `candidates`, la dernière activité enregistrée si elle y est, sinon la première ; `null` si la liste est vide. */
export const lastRecordedOrFirst = (candidates: readonly Activity[]): Activity | null => {
  const last = lastRecordActivity();
  return candidates.find((a) => a.id === last?.id) ?? candidates[0] ?? null;
};

export const rememberRecordActivity = (id: string): void => {
  const stored = readStoredSettings();
  if (stored.recordActivity !== id) writeStored({ ...stored, recordActivity: id });
};

/** Durée effective de l'appui long, lue à chaque appui. */
export const effectiveLongPressMs = (): number => {
  const value = readStoredSettings().longPressMs;
  return isValidLongPress(value) ? value : DEFAULT_LONG_PRESS_MS;
};

/** Durée effective de l'appui long qui arrête l'enregistrement, lue à chaque appui ; 0 : un simple appui. */
export const effectiveStopHoldMs = (): number => {
  const value = readStoredSettings().stopHoldMs;
  return isValidStopHold(value) ? value : DEFAULT_STOP_HOLD_MS;
};

/** Ce qui est visible (§10, point 100) : la liste complète, les familles cachées, et de quoi filtrer. */
export interface Visibility {
  /** Toutes les activités, cachées comprises : elles nomment les sessions (`sessionActivity`). */
  activities: Activity[];
  hiddenFamilies: SportFamily[];
  /** Familles visibles, dans l'ordre de `SPORT_FAMILIES`. */
  families: SportFamily[];
  /** Activité visible : ni cachée, ni dans une famille cachée ; une activité de base suit sa famille. */
  isShown: (activity: Activity) => boolean;
  /** Activités visibles, d'une famille ou de toutes. */
  shownActivities: (family?: SportFamily) => Activity[];
}

/**
 * Ce qui est visible, la même valeur tant que le texte des activités et des
 * familles cachées ne change pas : une écriture d'un autre réglage ne refait rien.
 */
export const visibility = createJsonSelector<Visibility>(
  STORAGE_KEY,
  () => {
    const stored = readStoredSettings();
    const activities = readActivities(stored.activities);
    const hiddenFamilies = readHiddenFamilies(stored);
    return {
      activities,
      hiddenFamilies,
      families: visibleFamilies(activities, hiddenFamilies),
      isShown: (a) => isActivityShown(a, activities, hiddenFamilies),
      shownActivities: (family) => visibleActivities(activities, hiddenFamilies, family),
    };
  },
  (a, b) => sameJson([a.activities, a.hiddenFamilies], [b.activities, b.hiddenFamilies])
);

/** Activité d'une séance de muscu enregistrée depuis le Timer : la dernière enregistrée, sinon la première visible ; `null` sans muscu visible. */
export const muscuActivity = ({ shownActivities }: Visibility): Activity | null =>
  lastRecordedOrFirst(shownActivities('fractionne').filter((a) => trainingKind(a.base) === 'muscu'));

/** Séances du compteur : celles gardées, et celle à proposer (la dernière lancée, sinon la séance par défaut). */
export interface IntervalSettings {
  presets: IntervalPreset[];
  last: IntervalWorkout;
}

/** Où chaque genre range ses séances : sa liste, sa dernière lancée, et ce qu'il a avant tout choix. */
const WORKOUT_STORE = {
  fractionne: { presets: 'intervalPresets', last: 'lastIntervalWorkout', defaults: DEFAULT_INTERVAL_PRESETS, defaultLast: DEFAULT_INTERVAL_WORKOUT },
  timer: { presets: 'timerPresets', last: 'lastTimerWorkout', defaults: [] as IntervalPreset[], defaultLast: DEFAULT_TIMER_WORKOUT },
} as const satisfies Record<WorkoutKind, {
  presets: keyof StoredSettings; last: keyof StoredSettings; defaults: IntervalPreset[]; defaultLast: IntervalWorkout;
}>;

const storedPresets = (stored: StoredSettings, kind: WorkoutKind): IntervalPreset[] =>
  sanitizePresets(stored[WORKOUT_STORE[kind].presets] ?? WORKOUT_STORE[kind].defaults);

const writePresets = (kind: WorkoutKind, change: (presets: IntervalPreset[]) => IntervalPreset[]): void => {
  const stored = readStoredSettings();
  const presets = storedPresets(stored, kind);
  const next = change(presets);
  if (next !== presets) writeStored({ ...stored, [WORKOUT_STORE[kind].presets]: next });
};

/** Séances de chaque genre, rendues telles quelles tant que leur texte ne change pas (`useSyncExternalStore` compare les références). */
export const intervalSettings: Record<WorkoutKind, JsonSelector<IntervalSettings>> = {
  fractionne: createJsonSelector(STORAGE_KEY, () => readIntervalSettings('fractionne')),
  timer: createJsonSelector(STORAGE_KEY, () => readIntervalSettings('timer')),
};

const readIntervalSettings = (kind: WorkoutKind): IntervalSettings => {
  const stored = readStoredSettings();
  return { presets: storedPresets(stored, kind), last: sanitizeWorkout(stored[WORKOUT_STORE[kind].last]) ?? WORKOUT_STORE[kind].defaultLast };
};

/** Retient la séance lancée, proposée au prochain lancement de son genre. */
export const rememberIntervalWorkout = (kind: WorkoutKind, workout: IntervalWorkout): void => {
  const stored = readStoredSettings();
  const field = WORKOUT_STORE[kind].last;
  const last = sanitizeWorkout(stored[field]);
  if (!last || !sameWorkout(last, workout)) writeStored({ ...stored, [field]: workout });
};

/** Garde une séance, sous le nom donné (vide : son libellé) ; sans effet au-delà de `MAX_INTERVAL_PRESETS`. */
export const saveIntervalPreset = (kind: WorkoutKind, name: string, workout: IntervalWorkout): void =>
  writePresets(kind, (presets) => addPreset(presets, name, workout));

/**
 * Enregistre la séance d'une page ouverte : `shown`, telle qu'à l'ouverture, prend ce nom (vide : son libellé) et ces
 * blocs, où qu'une fusion avec un autre appareil l'ait rangée depuis (`currentPreset`, lot 361) ; nouvelle (`null`) ou
 * retirée entre-temps, elle s'ajoute. Rend faux, sans rien écrire, si la liste est pleine.
 */
export const saveShownPreset = (kind: WorkoutKind, shown: IntervalPreset | null, name: string, workout: IntervalWorkout): boolean => {
  let saved = true;
  writePresets(kind, (presets) => {
    const current = shown && currentPreset(presets, shown);
    if (current) return replacePreset(presets, current.id, name, workout);
    saved = presets.length < MAX_INTERVAL_PRESETS;
    return addPreset(presets, name, workout);
  });
  return saved;
};

/** Retire la séance `shown` d'une page ouverte, où qu'une fusion l'ait rangée depuis (`currentPreset`). */
export const removeShownPreset = (kind: WorkoutKind, shown: IntervalPreset): void =>
  writePresets(kind, (presets) => {
    const current = currentPreset(presets, shown);
    return current ? withoutPreset(presets, current.id) : presets;
  });

/** Réglages des tests, rendus tels quels tant que leur texte ne change pas (`useSyncExternalStore` compare les références). */
export const fitnessTestSettings = createJsonSelector<Record<FitnessTestId, FitnessTestSettings>>(STORAGE_KEY, () => {
  const stored = readStoredSettings().fitnessTests ?? null;
  return {
    'fc-max': sanitizeFitnessTestSettings(stored?.['fc-max'], FITNESS_TESTS['fc-max']),
    vo2max: sanitizeFitnessTestSettings(stored?.vo2max, FITNESS_TESTS.vo2max),
  };
});

/** Réglages d'un test, hors composant (guidage du direct). */
export const readFitnessTestSettings = (id: FitnessTestId): FitnessTestSettings => fitnessTestSettings.get()[id];

/** Change les réglages d'un test ; une valeur égale à celle du protocole n'est pas écrite. */
export const saveFitnessTestSettings = (id: FitnessTestId, patch: Partial<FitnessTestSettings>): void => {
  const stored = readStoredSettings();
  const protocol = FITNESS_TESTS[id];
  const next = sanitizeFitnessTestSettings({ ...readFitnessTestSettings(id), ...patch }, protocol);
  const own: Partial<FitnessTestSettings> = {};
  if (next.warmupS !== protocol.warmupS) own.warmupS = next.warmupS;
  if (next.warmupCeilingBpm !== protocol.warmupCeilingBpm) own.warmupCeilingBpm = next.warmupCeilingBpm;
  if (next.effortS !== undefined && protocol.kind === 'effort' && next.effortS !== defaultEffortS(protocol)) own.effortS = next.effortS;
  const tests = { ...stored.fitnessTests };
  if (Object.keys(own).length > 0) tests[id] = own;
  else delete tests[id];
  writeStored({ ...stored, fitnessTests: tests });
};

/** Réglage d'enregistrement effectif d'une activité (`resolveRecordingProfile`). Utilisable hors composant. */
export const effectiveRecordingProfile = (activity: Activity): RecordingProfile => resolveRecordingProfile(readStoredSettings(), activity);

/** Chiffres en grand de l'enregistrement, carte réduite : ceux choisis dans Réglages, sinon ceux du calcul. */
export const effectiveLiveFields = (activity: Activity): LiveFieldKey[] => resolveLiveFields(readStoredSettings(), activity);

/** Chiffres de la notification de l'enregistrement : ceux choisis dans Réglages, sinon ceux du calcul. */
export const effectiveNotificationFields = (activity: Activity): LiveFieldKey[] => resolveNotificationFields(readStoredSettings(), activity);

/** Bips d'approche des balises d'un parcours : ceux réglés pour l'activité, sinon le défaut. */
export const effectiveMarkGuide = (activity: Activity): MarkGuideSettings => resolveMarkGuide(readStoredSettings(), activity);

/** Support sur foil d'une activité de voile ou de surf, `null` ailleurs. Utilisable hors composant. */
export const effectiveFoil = (activity: Activity): boolean | null => resolveFoil(readStoredSettings(), activity);

/** Pumping foil d'une activité de surf ou de voile (bateau excepté), `null` ailleurs. Utilisable hors composant. */
export const effectivePumping = (activity: Activity): boolean | null => resolvePumping(readStoredSettings(), activity);

/** Virages du surf mesurés par le gyroscope, `null` hors surf. Utilisable hors composant. */
export const effectiveTurns = (activity: Activity): boolean | null => resolveTurns(readStoredSettings(), activity);

/** Ceinture cardio d'une activité. Utilisable hors composant. */
export const effectiveHeartRate = (activity: Activity): boolean => resolveHeartRate(readStoredSettings(), activity);

/** Cadence d'une activité à pied, `null` ailleurs. Utilisable hors composant. */
export const effectiveCadence = (activity: Activity): boolean | null => resolveCadence(readStoredSettings(), activity);

/** Réglages des sauts d'une activité, `null` si son calcul ne les mesure pas. Utilisable hors composant. */
export const effectiveJumpSettings = (activity: Activity): JumpSettings | null => resolveJumps(readStoredSettings(), activity);

/** Onglets choisis pour les analyses d'une activité, `null` sans choix. Utilisable hors composant. */
export const effectiveTabChoices = (activity: Activity): TabChoices | null => resolveTabChoices(readStoredSettings(), activity);

/** Unité de vitesse effective d'une activité : celle choisie dans Réglages, sinon celle du profil. Utilisable hors composant. */
export const effectiveSpeedUnit = (activity: Activity): SpeedUnit => resolveSpeedUnit(readStoredSettings(), activity);

/** Unité de distance effective d'une activité : celle choisie dans Réglages, sinon le kilomètre. */
export const effectiveDistanceUnit = (activity: Activity): DistanceUnit => resolveDistanceUnit(readStoredSettings(), activity);

/** Retour de boucle d'une activité en planification, en fois l'aller ; `null` en voile. Utilisable hors composant. */
export const effectiveLoopReturnRatio = (activity: Activity): number | null => resolveLoopReturnRatio(readStoredSettings(), activity);

/** Bornes de la couleur de pente d'une activité : celles de Réglages, sinon le défaut. Utilisable hors composant. */
export const effectiveGradeRange = (activity: Activity): GradeRange => resolveGradeRange(readStoredSettings(), activity);

/** Type et poids du vélo d'une activité : ceux de Réglages, sinon le type par défaut et son poids. Utilisable hors composant. */
export const effectiveBikeSetup = (activity: Activity): { bikeType: BikeType; bikeKg: number } => {
  const stored = readStoredSettings();
  const bikeType = resolveBikeType(stored, activity);
  return { bikeType, bikeKg: resolveBikeKg(stored, activity, bikeType) };
};

/** Types de voie cochés d'office en planification ; aucun en voile. Utilisable hors composant. */
export const effectiveWayTypes = (activity: Activity): WayType[] => resolveWayTypes(readStoredSettings(), activity).wayTypes;

/**
 * Niveau effectif d'une activité de course ou de vélo, `null` en voile. Utilisable hors composant. `learnedMs` :
 * vitesse apprise de ses sorties (`useLearnedPace`), exigée pour que tous les écrans donnent le même temps.
 */
export const effectivePace = (activity: Activity, learnedMs: number | null): { level: PaceLevel; flatSpeedMs: number } | null =>
  resolveActivityPace(readStoredSettings(), activity, learnedMs);

/** Réglage du temps estimé d'un itinéraire pour une activité (`durationSettingsOf`), `null` en voile. */
export const effectiveDurationSettings = (activity: Activity, riderKg: number | null, learnedMs: number | null): DurationSettings | null =>
  durationSettingsOf(readStoredSettings(), activity, riderKg, learnedMs);
