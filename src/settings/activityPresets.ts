import type { SpeedRangeMs } from '../core/speedGradient';
import { DEFAULT_RECORDING } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import { kmhToMs, knotsToMs, type SpeedUnit } from '../core/units';
import type { BikeType } from '../core/domainTypes';
import type { PaceLevel } from '../planning/duration';
import type { WayType } from '../planning/brouterProfile';
import type { IntervalPreset } from '../recording/intervalTimer';
import type { JumpSettings } from '../recording/jumpSettings';
import type { LiveFieldKey } from '../recording/liveFields';
import type { MarkGuideSettings } from '../recording/markGuide';
import type { EnergyModel } from '../running/energy';
import type { GradeRange } from '../land/grade';

/**
 * Pré-réglages des activités (21/10) : ce que Réglages montre comme « défaut »
 * tant que l'utilisateur n'a rien changé, repris du téléphone de l'utilisateur
 * (sa référence en cas de doute). Un champ absent garde le défaut du calcul
 * (`sportProfiles.ts`) ; une surcharge de Réglages prime toujours.
 */
export interface ActivityPreset {
  /** Seuil d'activité, dans l'unité du profil du calcul (nœuds en voile, km/h ailleurs) ; 0 : aucun seuil réglé, arrêts complets ôtés d'office (`stillThreshold`). */
  threshold?: number;
  /** Seuil de vague sur foil (calcul surf), dans l'unité du profil ; absent : celui du calcul. Celui d'une session prime. */
  waveThreshold?: number;
  speedUnit?: SpeedUnit;
  /** Bornes de couleur de la trace, fixes : en voile, elles remplacent la suggestion tirée de l'allure. */
  speedRangeMs?: SpeedRangeMs;
  gradeRange?: GradeRange;
  autoPause?: { speedMs: number; delayS: number };
  liveFields?: LiveFieldKey[];
  notificationFields?: LiveFieldKey[];
  markGuide?: MarkGuideSettings;
  jumps?: JumpSettings;
  /** Virages du surf mesurés par le gyroscope (case « Mesurer les virages »). */
  turns?: boolean;
  /** Mesure du pumping cochée d'office (calcul surf, lot 234 : sans effet tant que le foil n'est pas coché). */
  pumping?: boolean;
  heartRate?: boolean;
  bikeType?: BikeType;
  bikeKg?: number;
  wayTypes?: WayType[];
  terrainStepM?: number;
  /** Onglets des analyses montrés ou cachés à l'écart de ceux du module. */
  tabs?: Record<string, boolean>;
  /** Temps estimé des itinéraires : niveau, et vitesse sur le plat du niveau « Personnalisé », en m/s. */
  pace?: { level: PaceLevel; customFlatSpeedMs: number | null };
  /** Décalage des seuils cardio par rapport à la course, en bpm. */
  hrThresholdOffsetBpm?: number;
  /** Modèle de dépense à pied (réglage « Dépense ») ; absent : course. */
  energyModel?: EnergyModel;
}

/**
 * Notification de l'Entraînement (26/10) : l'étape (répétition du compteur,
 * palier d'un test) d'office, avec la FC (Q9, 28/10), dans la limite des deux chiffres.
 */
const TRAINING_NOTIFICATION: LiveFieldKey[] = ['step', 'heartRate'];

/** Pause automatique à la vitesse du calcul (`DEFAULT_RECORDING`), au bout de ce temps. */
const pauseAfter = (delayS: number) => ({ speedMs: DEFAULT_RECORDING.autoPauseSpeedMs, delayS });

/** Fractionné et tests à pied : les mêmes réglages. */
const RUN_TRAINING: ActivityPreset = {
  threshold: 0,
  speedUnit: 'kmh',
  speedRangeMs: { minMs: kmhToMs(4), maxMs: kmhToMs(20) },
  gradeRange: { min: 0, max: 0.1 },
  liveFields: ['speed', 'average', 'heartRate', 'heartRateZone'],
  notificationFields: TRAINING_NOTIFICATION,
  heartRate: true,
};

/** Wingfoil, que la planche reprend : 8 nœuds partout (seuil et bas de la couleur), sans suggestion selon l'allure. */
const WING: ActivityPreset = {
  threshold: 8,
  speedRangeMs: { minMs: knotsToMs(8), maxMs: knotsToMs(24) },
  autoPause: { speedMs: kmhToMs(1.5), delayS: 60 },
  liveFields: ['speed', 'average', 'recentTopShort', 'distance'],
  markGuide: {
    curve: [{ distanceM: 5, intervalMs: 100 }, { distanceM: 25, intervalMs: 530 }, { distanceM: 34, intervalMs: 950 }],
    vibrate: true,
  },
  jumps: { enabled: true, placement: 'poitrine', minHeightM: 0.5 },
};

/**
 * Muscu (lot I du 25/10) : la ceinture d'office (facultative depuis le lot 210 : sans elle, la séance est chronométrée,
 * FC retirées du direct et de la notification), la FC et la durée en direct, l'étape du compteur et la FC dans la
 * notification (ni vitesse ni distance sans position).
 */
const MUSCU_PRESET: ActivityPreset = {
  liveFields: ['heartRate', 'heartRateZone', 'averageHeartRate', 'duration'],
  notificationFields: ['step', 'heartRate'],
  heartRate: true,
};

/**
 * FC de nuit (lot 213) : la ceinture d'office, comme la muscu, mais ni zone visée ni étape (pas de compteur ni de
 * guidage) : la durée, la FC et la FC moyenne en direct ; la FC et la FC moyenne dans la notification (pas la durée :
 * le chronomètre d'Android la montre déjà).
 */
const NIGHT_HR_PRESET: ActivityPreset = {
  liveFields: ['duration', 'heartRate', 'averageHeartRate'],
  notificationFields: ['heartRate', 'averageHeartRate'],
  heartRate: true,
};

/** Par calcul : toute activité faite sur lui, créée par l'utilisateur comprise. */
const BASE_PRESETS: Partial<Record<SportType, ActivityPreset>> = {
  wingfoil: WING,
  windsurf: WING,
  // Sauts mesurés d'office en voile (05/11), à la hauteur du calcul ; le reste du kite suit son calcul.
  kite: { jumps: { enabled: true, placement: 'poitrine', minHeightM: 1 } },
  // Pumping mesuré d'office en surf, montré sur foil seulement (lot 234, repris de Gtracker) : Surf foil, et toute activité du surf passée sur foil.
  surf: { pumping: true },
  running: {
    threshold: 0,
    speedUnit: 'kmh',
    speedRangeMs: { minMs: kmhToMs(1), maxMs: kmhToMs(13) },
    gradeRange: { min: 0, max: 0.17 },
    autoPause: { speedMs: kmhToMs(0.5), delayS: 20 },
    liveFields: ['speed', 'average', 'gain', 'remaining'],
    heartRate: true,
    wayTypes: ['sentier', 'piste'],
    terrainStepM: 5,
    tabs: { sauts: false },
  },
  cycling: {
    threshold: 0,
    speedRangeMs: { minMs: kmhToMs(8), maxMs: kmhToMs(45) },
    gradeRange: { min: 0, max: 0.1 },
    autoPause: pauseAfter(30),
    liveFields: ['speed', 'average', 'remainingTime', 'distance'],
    heartRate: true,
    bikeKg: 12,
    wayTypes: ['route', 'grandeRoute'],
    // Onglet « sauts » décoché de base, sauf au VTT qui les mesure d'office (Q61, 06/11).
    tabs: { sauts: false },
  },
  'run-intervals': RUN_TRAINING,
  'run-test': RUN_TRAINING,
  'bike-intervals': {
    threshold: 0,
    speedRangeMs: { minMs: kmhToMs(10), maxMs: kmhToMs(30) },
    gradeRange: { min: 0, max: 0.1 },
    liveFields: ['speed', 'average', 'heartRate', 'heartRateZone'],
    notificationFields: TRAINING_NOTIFICATION,
  },
  muscu: MUSCU_PRESET,
  'night-hr': NIGHT_HR_PRESET,
};

/**
 * Par activité de départ (`core/activities.ts`), ou créée sous ce nom (`newActivityId` tire l'identifiant du nom) :
 * remplace en entier celui de son calcul.
 */
const ACTIVITY_PRESETS: Partial<Record<string, ActivityPreset>> = {
  // Virages mesurés d'office en surf (lot 40) ; le paddle, le kayak, le downwind, créés sur le même calcul, non.
  surf: { ...BASE_PRESETS.surf, turns: true },
  'a-surf-foil': { ...BASE_PRESETS.surf, turns: true },
  // Vague à 10 km/h, comptée quand le GPS a mesuré 11 (3 m/s) : sur la sortie du 20/12, les trois vraies vagues passent
  // 11,8 et la rame 9,4 au plus ; à plat, un départ poussé à la rame monte à 10,2. Le vol garde le seuil du calcul.
  'a-sup-foil': { ...BASE_PRESETS.surf, waveThreshold: 10 },
  'a-marche': {
    // Aucun seuil (28/10) : le plancher d'arrêt ôte déjà les arrêts complets, comme en course.
    threshold: 0,
    speedUnit: 'kmh',
    speedRangeMs: { minMs: kmhToMs(1), maxMs: kmhToMs(8) },
    gradeRange: { min: 0, max: 0.2 },
    autoPause: { speedMs: kmhToMs(0.5), delayS: 20 },
    liveFields: ['speed', 'average', 'recentDistanceSpeed', 'heartRate'],
    notificationFields: ['speed', 'heartRate'],
    wayTypes: ['sentier', 'piste'],
    terrainStepM: 5,
    pace: { level: 'perso', customFlatSpeedMs: kmhToMs(5) },
    // Pas de phase de vol, moins de muscles à la fois que la course (Gemini, 25/10).
    hrThresholdOffsetBpm: -4,
    // Pandolf, pas Minetti (28/10).
    energyModel: 'marche',
    tabs: { sauts: false },
  },
  'a-gravel': {
    threshold: 0,
    speedRangeMs: { minMs: kmhToMs(5), maxMs: kmhToMs(40) },
    autoPause: pauseAfter(20),
    liveFields: ['speed', 'average', 'remaining', 'distance'],
    bikeType: 'gravel',
    bikeKg: 13,
    wayTypes: ['piste', 'route', 'grandeRoute'],
    terrainStepM: 5,
    tabs: { sauts: false },
  },
  'a-vtt': {
    threshold: 0,
    autoPause: pauseAfter(20),
    liveFields: ['speed', 'average', 'gain', 'remaining'],
    bikeType: 'vtt',
    terrainStepM: 5,
    tabs: { tops: false },
    // Seule activité hors voile à mesurer les sauts d'office (05/11), à la hauteur du calcul.
    jumps: { enabled: true, placement: 'poitrine', minHeightM: 0.3 },
  },
};

const NO_PRESET: ActivityPreset = {};

/** Pré-réglage d'une activité : le sien (`ACTIVITY_PRESETS`) si elle en a un, sinon celui de son calcul. */
export const presetOf = (activity: { id: string; base: SportType }): ActivityPreset =>
  ACTIVITY_PRESETS[activity.id] ?? BASE_PRESETS[activity.base] ?? NO_PRESET;

/** Calculs dont les activités ont un pré-réglage (effacement une fois à la mise à jour, `PRESET_RESETS`). */
export const PRESET_BASES = Object.keys(BASE_PRESETS) as SportType[];

/** Séances du compteur gardées au départ, communes aux activités. */
export const DEFAULT_INTERVAL_PRESETS: IntervalPreset[] = [
  { id: 's1', name: '20 × 10-10', workout: { reps: 20, workS: 10, restS: 10 } },
  { id: 's2', name: '20 × 20-20', workout: { reps: 20, workS: 20, restS: 20 } },
  { id: 's3', name: '20 × 30-30', workout: { reps: 20, workS: 30, restS: 30 } },
];
