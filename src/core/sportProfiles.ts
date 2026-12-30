import type { JumpDetection } from './jumps';
import type { HeartRateZoneModel, TrimpProfile } from './heartRate';
import type { AttitudeParams } from './imuVertical';
import type { PumpDetection } from './pumping';
import type { CadenceDetection } from './domainTypes';
import type { SpeedRangeMs } from './speedGradient';
import type { SportType, TopTarget } from './types';
import { DEFAULT_MAX_DETOUR_RATIO, type FalseStartOptions } from './kinematics';
import type { LostSpeedOptions } from './lostSpeed';
import type { LowSpeedOptions } from './lowSpeed';
import type { CompareProfile } from './pathMatch';
import type { PositionSpeedOptions } from './positionSpeed';
import type { WatchCompareProfile } from './watchCompare';
import { fromDisplaySpeed, J_PER_KCAL, kmhToMs, knotsToMs, METERS_PER_DISTANCE_UNIT, type SpeedUnit } from './units';

/**
 * Profil d'un support. Regroupe tout ce qui varie d'une activité à l'autre :
 * unité d'affichage, seuils d'activité, fenêtres de filtrage, cibles de
 * meilleurs segments.
 *
 * Aucune de ces valeurs n'est figée dans le code de calcul. Le profil ne
 * fournit qu'un défaut : la valeur réellement utilisée est passée en paramètre
 * aux fonctions, et l'utilisateur peut la surcharger à tout moment.
 */

/** D'où vient l'altitude d'une trace : le terrain (IGN), propre, ou le GPS, qui dérive de plusieurs mètres en une minute. */
export type ElevationOrigin = 'terrain' | 'gps';

/** Réglage du calcul de dénivelé et de pente. */
export interface ElevationProfile {
  /** Lissage de l'altitude dont se tirent la pente (donc l'énergie, les zones, la VO2max) et la courbe d'altitude, en secondes, quelle que soit la source. */
  gradeSmoothingS: number;
  /** Lissage de l'altitude dont se tirent les mètres de montée et de descente, en secondes, selon la source. */
  gainSmoothingS: Record<ElevationOrigin, number>;
  /**
   * Écart minimal, en mètres, entre un creux local et l'altitude courante pour
   * qu'une montée soit comptabilisée. Sans ce seuil, le bruit de l'altitude
   * GPS suffit à doubler le dénivelé réel.
   */
  minGainM: number;
}

/**
 * Retour d'une boucle qui évite l'aller : au plus 1,5 fois l'aller, choix de
 * l'utilisateur (06/10/2026, §10, point 87).
 */
export const DEFAULT_LOOP_RETURN_MAX_RATIO = 1.5;
/** Bornes du réglage du retour de boucle, en fois l'aller. */
export const LOOP_RETURN_RATIO_RANGE = { min: 1, max: 3 } as const;

/**
 * Pas plus long que cette durée : trou de la trace (arrêt sans point, GPS
 * perdu), en secondes, commun à tous les supports (décision du 27/10).
 */
export const MAX_GAP_S = 10;

/** Pas proposés pour l'altitude du terrain, en mètres. */
export const TERRAIN_STEP_CHOICES_M = [5, 10, 20] as const;

/**
 * Lissages de l'altitude et plus petit dénivelé compté. Le réglage « route »
 * sert partout depuis le 21/10 : le choix du terrain par activité et par session
 * a été retiré. Le dénivelé a depuis le 24/12 un lissage par source : 20 s
 * rabotaient de 9 % celui de l'altitude du terrain (contre la montre, sept sorties),
 * et laissaient du bruit dans celui du GPS (10 % de trop, 34 sorties, contre l'IGN
 * à 5 s). À 35 s, le GPS rend le total de l'IGN et reste au plus près de la montre ;
 * à 60 s, il en perdait 11 %.
 */
export const ELEVATION_PRESETS: Record<'route', ElevationProfile> = {
  route: { gradeSmoothingS: 20, gainSmoothingS: { terrain: 5, gps: 35 }, minGainM: 3 },
};

/** Pente locale et zones de pente (`running/runningAnalytics.ts`). */
export interface GradeProfile {
  /**
   * Demi-largeur, en mètres, de la fenêtre sur laquelle la pente est mesurée :
   * entre deux points voisins, quelques dizaines de centimètres d'erreur
   * d'altitude font dix pour cent ; sur cinquante mètres, elles s'effacent.
   */
  halfWindowM: number;
  /** Pente, en fraction, au-dessous de laquelle le terrain est considéré plat. */
  flatMaxGrade: number;
  /** Pente, en fraction, à partir de laquelle une montée ou une descente est raide. */
  steepMinGrade: number;
}

/**
 * Pente et zones de pente, communes à tous les supports : course, vélo,
 * énergie, cadence selon la pente, profil d'altitude de la planification.
 */
export const GRADE_ANALYSIS: GradeProfile = { halfWindowM: 25, flatMaxGrade: 0.03, steepMinGrade: 0.1 };

/**
 * Réglage de l'enregistrement GPS sur téléphone. L'enregistreur ne filtre
 * rien : il demande au système une position par intervalle et garde tout ce
 * qui arrive, l'intelligence restant dans le pipeline d'analyse ; seule
 * exception, au départ, les positions d'un GPS qui se cale encore.
 */
export interface RecordingProfile {
  /** Intervalle demandé entre deux positions, en millisecondes. */
  intervalMs: number;
  /** Déplacement minimal avant une nouvelle position, en mètres ; 0 n'en impose aucun. */
  distanceFilterM: number;
  /**
   * Écart de temps de trace, en secondes, au-delà duquel les positions reçues
   * sont écrites dans le journal. C'est la perte maximale en cas d'arrêt brutal.
   */
  journalFlushS: number;
  /**
   * Vitesse système en dessous de laquelle une immobilité prolongée déclenche
   * la pause automatique, en m/s ; 0 la désactive.
   */
  autoPauseSpeedMs: number;
  /** Temps réel, en secondes, sous ce seuil avant que la pause se déclenche. */
  autoPauseDelayS: number;
  /**
   * Temps réel sans position, en secondes, au bout duquel le GPS est dit
   * perdu (alerte, son, notification ; `recording/gpsWatch.ts`).
   */
  gpsLostDelayS: number;
  /**
   * Temps réel, en secondes, pendant lequel le GPS revenu doit livrer ses
   * positions sans trou avant qu'une nouvelle perte soit signalée.
   */
  gpsLostRearmS: number;
  /**
   * Temps réel sans mesure lisible d'une ceinture qui en donnait, en secondes, au
   * bout duquel la fréquence cardiaque est dite perdue (`hooks/useRecorder.ts`).
   */
  beltLostDelayS: number;
  /** Temps réel de mesures revenues, en secondes, avant qu'une nouvelle perte de la FC soit signalée. */
  beltLostRearmS: number;
  /**
   * Temps réel depuis la dernière ligne du journal, en secondes, en deçà duquel
   * une application tuée puis rouverte propose « Continuer l'enregistrement »
   * (`recording/resume.ts`) ; au-delà, la session attend sa décision.
   */
  resumeOfferMaxAgeS: number;
  /**
   * Enregistrement silencieux (test « FC de nuit », lot 213) : ni son ni
   * vibration (bips de départ et de fin, alerte sonore de FC perdue), écran
   * non gardé allumé. Lu par `isSilentSport`, jamais par le nom du calcul.
   */
  silent: boolean;
  /**
   * Intervalle minimal entre deux envois de la notification sans changement
   * d'état, en secondes (`hooks/recordingNotification.ts`) ; un changement
   * d'état (pause, GPS ou ceinture perdus) part toujours tout de suite.
   */
  notificationMinUpdateS: number;
  /**
   * Calage du GPS au départ (`recording/gpsSettle.ts`) : incertitude annoncée, en mètres, sous laquelle une position
   * est jugée calée ; avant elle, la trace ne commence pas.
   */
  settleAccuracyM: number;
  /**
   * Attente minimale, en secondes depuis la première position reçue, avant que la trace commence, même sur une
   * position déjà sous `settleAccuracyM` : un GPS juste allumé ou déjà calé flotte encore quelques secondes (lot 286,
   * l'utilisateur : « au moins 3 s, 5 mieux »). La flèche de la carte suit la position pendant ce temps.
   */
  settleMinWaitS: number;
  /**
   * Délai, en secondes depuis la première position reçue, au bout duquel la trace commence quand même : un GPS qui
   * ne descend jamais sous `settleAccuracyM` ne bloque pas l'enregistrement. 0 : aucun calage.
   */
  settleMaxWaitS: number;
  /**
   * Garde contre un enregistrement jamais repris, application fermée (lot 232) : rayon, en mètres, dont le téléphone
   * ne s'est pas éloigné pendant `guardStillDelayS`, sans bouger : aucune vraie vitesse vue pendant ce temps
   * (`guardMovingSpeedMs`, tenue `guardMovingHoldS`) ; l'enregistrement s'arrête alors seul. Commun à tous les supports.
   */
  guardStillRadiusM: number;
  /** Temps réel, en secondes, sans sortir de `guardStillRadiusM` ni bouger, application fermée, avant l'arrêt par la garde. */
  guardStillDelayS: number;
  /**
   * Temps réel, en secondes, pendant lequel la vitesse Doppler des positions doit tenir au-dessus du seuil de vraie
   * vitesse (`guardMovingSpeedMs`) pour relancer le compte de `guardStillDelayS` : une pointe isolée du GPS ne compte pas.
   */
  guardMovingHoldS: number;
  /** Temps réel, en secondes, depuis la fermeture de l'application, au bout duquel la garde arrête l'enregistrement. */
  guardMaxClosedS: number;
}

/**
 * Identique pour tous les supports au départ : 1 Hz, sans filtre de distance.
 * Le 1 Hz tient aussi le coût du recalcul du vent (`docs/HISTORIQUE.md`, point 23).
 * Pause automatique sous 0,3 m/s (environ 1 km/h, sous le bruit GPS au repos)
 * pendant 60 s. GPS perdu après 1 min sans position, signalé de nouveau
 * seulement après 2 min de positions revenues (décision du 01/11). Calage du
 * GPS au départ (lot 232, valeurs de Gtracker) : la trace commence à la
 * première position annoncée à 10 m près, ou 10 s après la première reçue.
 * Application fermée (lot 232, valeurs de Gtracker), la garde arrête
 * l'enregistrement après 1 h sans bouger (ni s'éloigner de 200 m, ni une vraie
 * vitesse tenue 5 s), ou 12 h après la fermeture.
 */
export const DEFAULT_RECORDING: RecordingProfile = {
  intervalMs: 1000,
  distanceFilterM: 0,
  journalFlushS: 10,
  autoPauseSpeedMs: 0.3,
  autoPauseDelayS: 60,
  gpsLostDelayS: 60,
  gpsLostRearmS: 120,
  beltLostDelayS: 60,
  beltLostRearmS: 120,
  resumeOfferMaxAgeS: 600,
  silent: false,
  notificationMinUpdateS: 5,
  settleAccuracyM: 10,
  settleMinWaitS: 5,
  settleMaxWaitS: 10,
  guardStillRadiusM: 200,
  guardStillDelayS: 3600,
  guardMovingHoldS: 5,
  guardMaxClosedS: 12 * 3600,
};

/**
 * Fractionné : pause automatique coupée, un repos immobile de plus de 60 s
 * couperait la trace (§10, point 89). Le délai reste, pour qui la rallume.
 * Le surf la reprend : l'attente au pic est immobile.
 */
const INTERVAL_RECORDING: RecordingProfile = { ...DEFAULT_RECORDING, autoPauseSpeedMs: 0 };

/**
 * Bateau (21/10) : pause automatique sous 0,2 km/h pendant 60 s, plus bas que
 * le défaut : un bord lent, sous 1 km/h, ne doit pas mettre la trace en pause.
 */
const BOAT_RECORDING: RecordingProfile = { ...DEFAULT_RECORDING, autoPauseSpeedMs: kmhToMs(0.2) };

/**
 * FC de nuit (lot 213) : celui de l'Entraînement (pause automatique coupée),
 * silencieux : le téléphone est posé près du lit, la nuit ne doit pas sonner.
 * Notification récrite au plus toutes les 5 min (lot 218 : toutes les 6 s,
 * écran éteint compris, elle tenait le téléphone éveillé pour rien).
 */
const NIGHT_RECORDING: RecordingProfile = { ...INTERVAL_RECORDING, silent: true, notificationMinUpdateS: 300 };

/**
 * Répétitions retrouvées dans la vitesse d'une session faite sans le compteur
 * (`running/intervalDetection.ts`). Le seuil d'effort, lui, est tiré de la
 * session, et se surcharge par session (`SessionAnalysis.effortThresholdMs`).
 */
export interface IntervalDetectionProfile {
  /** Pas de lecture de la vitesse sur la distance cumulée, en secondes. */
  stepS: number;
  /** Lissage de la vitesse avant la recherche des efforts, en secondes. */
  smoothingS: number;
  /** On sort d'un effort sous le seuil diminué de cette fraction (hystérésis). */
  exitFraction: number;
  /** Effort plus court écarté, en secondes. */
  minWorkS: number;
  /** Effort plus court que cette part de la durée médiane de sa séance écarté (accélération d'échauffement). */
  minWorkFraction: number;
  /** Creux plus court fondu dans l'effort qui l'entoure, en secondes. */
  minDipS: number;
  /** Recherche du creux de vitesse qui précède un effort, d'où il part, en secondes. */
  launchSearchS: number;
  /**
   * Hauteur, entre ce creux et la vitesse médiane des `launchSearchS` premières secondes de l'effort, où il part, sans dimension ; `null` : au creux.
   * À pied, la vitesse des positions, lue sur une corde de 4 s, monte 2 s avant le vrai départ : au creux, l'effort
   * commençait 2 à 5 s trop tôt.
   */
  launchRiseFraction: number | null;
  /**
   * Rapport minimal entre la vitesse moyenne des efforts et celle du reste ;
   * en dessous, la session n'a pas l'allure d'un fractionné.
   */
  minContrast: number;
  /**
   * Rapport à partir duquel les rapides se séparent encore en deux (footing
   * d'approche et efforts) : le seuil monte alors entre eux. Plus haut que
   * `minContrast`, pour ne pas couper entre deux allures d'effort.
   */
  upperContrast: number;
  /** Repos minimal qui ouvre une nouvelle séance (10/10 puis 20/20), en secondes. */
  blockMinGapS: number;
  /** …et en fois le repos médian de la session. */
  blockGapFactor: number;
  /**
   * Rapport de durée qui ouvre aussi une séance sans long repos (10/10 enchaîné
   * sur un 20/20) : deux efforts de suite aussi éloignés de la durée médiane de
   * la séance en cours, plus longs ou plus courts.
   */
  blockWorkFactor: number;
}

/**
 * Ceinture cardio Bluetooth à l'enregistrement (`platform/heartRate.ts`) et
 * analyse de la FC (`core/heartRate.ts`), dans tous les sports.
 */
export interface HeartRateProfile {
  /**
   * Écart de temps au-delà duquel une mesure de la ceinture n'est plus jointe
   * à une position, en secondes : une ceinture émet environ une fois par seconde.
   */
  maxAgeS: number;
  /** Lissage de la FC, en secondes. */
  smoothS: number;
  /** Intervalle sans FC au-delà duquel c'est un trou, ni compté ni tracé, en secondes. */
  gapS: number;
  /**
   * Temps pendant lequel une FC lue au poignet doit tenir pour compter comme FC max, en secondes (`heldMaxBpm`, lot
   * 341) : un pic faux de la montre dure quelques secondes. La ceinture garde son pic.
   */
  wristHoldS: number;
  /** Temps couvert par la FC au-dessous duquel la session est dite sans FC, en secondes. */
  minCoverageS: number;
  /** Seuils S1 et S2, et zones 1 à 5 calées dessus (`heartRateZones`). */
  zoneModel: HeartRateZoneModel;
  /**
   * Décalage de S1 et de S2 pour ce calcul, en bpm, par rapport à la course
   * (Gemini, 25/10 : masse musculaire, posture, contraction) ; surchargeable
   * par activité dans Réglages, la Marche a le sien en pré-réglage.
   */
  thresholdOffsetBpm: number;
  /**
   * Charge d'entraînement : TRIMP de Banister (choix de l'utilisateur du
   * 08/12, à la place de la charge d'Edwards), coefficients des hommes et des
   * femmes, FC de repos supposée sans saisie (`banisterTrimp`).
   */
  trimp: TrimpProfile;
  /** Temps actif à FC au-dessous duquel la dérive n'est pas donnée, en secondes. */
  driftMinS: number;
  /** Dérive sous laquelle la FC est dite stable, en %. */
  driftStablePct: number;
  /** Délai de la récupération d'une répétition, en secondes. */
  recoveryS: number;
  /** Durée d'un bloc du nuage FC / vitesse, en secondes. */
  scatterBlockS: number;
}

/**
 * Seuils et zones (25/10, d'après la synthèse demandée à Gemini) : S1 à 70 %
 * et S2 à 85 % de la réserve cardiaque (Karvonen), 78 et 89 % de la FC max
 * sans FC de repos. Z3 commence à S1, Z4 aux 2/3 de S1 à S2 (seuil lactique
 * stable), Z5 un peu au-dessus de S2. Z1 et Z2 sous S1, placées pour tomber
 * au même endroit avec et sans FC de repos (Z2 environ 15 bpm sous S1).
 */
export const HEART_RATE_ZONE_MODEL: HeartRateZoneModel = {
  reserveThresholds: [0.7, 0.85],
  maxThresholds: [0.78, 0.89],
  belowS1Reserve: [0.65, 0.85],
  belowS1Max: [0.77, 0.9],
  z4: 0.68,
  z5: 0.22,
};

const HEART_RATE: HeartRateProfile = {
  maxAgeS: 3,
  smoothS: 5,
  gapS: 10,
  wristHoldS: 10,
  minCoverageS: 60,
  zoneModel: HEART_RATE_ZONE_MODEL,
  thresholdOffsetBpm: 0,
  // Banister (1991) : 0,64 × e^(1,92 x) chez l'homme, 0,86 × e^(1,67 x) chez la femme ; repos supposé à 60 bpm.
  trimp: { male: { a: 0.64, b: 1.92 }, female: { a: 0.86, b: 1.67 }, defaultRestBpm: 60 },
  driftMinS: 20 * 60,
  driftStablePct: 5,
  recoveryS: 60,
  scatterBlockS: 30,
};

/**
 * Réglage cardio de référence, sans décalage (lot 187) : celui du Pratiquant (seuils et zones affichés dans Réglages
 * et dans Statistiques hors activité), et la base que chaque calcul décale de `thresholdOffsetBpm`. C'est le même
 * objet que celui de la course, qui reste la référence des décalages ; le transverse le lit ici, sans nommer un calcul.
 */
export const REFERENCE_HEART_RATE: HeartRateProfile = HEART_RATE;

/** Coefficients d'une équation de Keytel : débit en kJ/min = intercept + hr·FC + weight·poids + age·âge (bpm, kg, ans). */
export interface KeytelCoefficients {
  intercept: number;
  hr: number;
  weight: number;
  age: number;
}

/**
 * Énergie estimée par la FC (`core/hrEnergy.ts`), en voile et en surf, où la
 * vitesse ne dit rien de l'effort. Un ordre de grandeur : la formule n'est
 * validée sur aucun de ces sports (recherche du lot 96).
 */
export interface HrEnergyProfile {
  /** Équations sans VO2max, homme et femme ; sans sexe connu, la moyenne des deux. */
  keytel: { m: KeytelCoefficients; f: KeytelCoefficients };
  /** FC sous laquelle la formule n'est plus suivie : le débit retombe au repos, en bpm. */
  floorBpm: number;
  /** Plafond de la FC sans FC max saisie : base − âge + marge, en bpm. */
  ageHrMax: { baseBpm: number; marginBpm: number };
  /** Débit de repos (1 MET), en W par kg : jamais moins. */
  restWPerKg: number;
  /** Part du temps de session couverte par la FC à partir de laquelle le total est extrapolé à la session entière. */
  coverageForTotal: number;
  /** Arrondi de l'affichage, en kcal. */
  displayStepKcal: number;
}

/**
 * Keytel et al. 2005 (J Sports Sci 23(3):289-297, doi 10.1080/02640410470001730089),
 * sans VO2max, coefficients recoupés dans deux sources secondaires ; validée de
 * 18 à 45 ans, en effort stable. Plancher à 90 bpm : la formule n'est pas
 * testée au-dessous et s'effondre près du repos. Repos : 1 kcal/kg/h.
 */
const HR_ENERGY: HrEnergyProfile = {
  keytel: {
    m: { intercept: -55.0969, hr: 0.6309, weight: 0.1988, age: 0.2017 },
    f: { intercept: -20.4022, hr: 0.4472, weight: -0.1263, age: 0.074 },
  },
  floorBpm: 90,
  ageHrMax: { baseBpm: 220, marginBpm: 10 },
  restWPerKg: J_PER_KCAL / 3600,
  coverageForTotal: 0.8,
  displayStepKcal: 10,
};

/** Sauts mesurés par les capteurs du téléphone (`core/jumps.ts`) : voile, course, vélo. */
export interface JumpProfile {
  /** Hauteur minimale d'un saut montré, en mètres, surchargeable par activité. */
  defaultMinHeightM: number;
  detection: JumpDetection;
}

/**
 * Grille et verticale des capteurs, communes aux sauts et au pumping : pas de
 * la grille, trou toléré, repos qui amorce la gravité, filtre d'attitude.
 */
const ATTITUDE = {
  gridStepS: 0.01, maxGapS: 0.05, captureBreakS: 5,
  calmForceFraction: 0.15, calmRotationRadS: 0.3, minCalmS: 1,
  attitudeTauS: 3, attitudeMaxRotationRadS: 1.5, attitudeInitS: 1,
};

/**
 * Détection et mesure des sauts, communes aux supports qui sautent. Réglées sur
 * les séances de wingfoil du 08/10/2026, téléphone sur la poitrine : la séance
 * témoin ne donne aucun vol de 0,2 m, l'autre ses 10 sauts (0,66 à 1,72 m) et
 * rien d'autre au-dessus de 0,33 m. Les longs vols du kite restent à vérifier
 * sur une séance de kite. À pied et à vélo (VTT), les mêmes seuils écartent
 * la foulée (vol d'environ 0,1 s) ; ils restent à vérifier sur le terrain.
 * Rebonds (n° 27, 06/11) : sur les wings des 08/10 et 21/10, les 7 petits vols
 * de 0,20 à 0,37 m trouvés à 1 à 3 s d'un vrai saut (0,75 à 1,70 m) sont son
 * appel ou son rebond ; aucun vrai saut n'en a un autre à moins de 3 s.
 */
export const JUMP_DETECTION: JumpDetection = {
  ...ATTITUDE,
  smoothingS: 0.1, pushG: 0.4, pushSearchS: 0.5, landingG: 0.3, edgeSearchS: 0.05,
  minFlightS: 0.2, maxFlightS: 8, minFallG: 0.2, biasWindowS: 10,
  keepMinFlightS: 0.4, keepMinHeightM: 0.2, satelliteGapS: 3, satelliteHeightRatio: 0.5,
  pruneMinFlightS: 0.4, pruneMinHeightM: 0.15, pruneMarginS: 15, pruneChunkS: 300, pruneChunkMarginS: 20,
  dubiousBallisticFactor: 1.1, saturationFraction: 0.98, doubtMarginS: 2, attitudeMaxErrorM: 0.1,
  curveStepS: 0.05, curveMarginS: 0.5,
};

/**
 * Pumping sur foil, téléphone sur la poitrine (point 104) : verticale calculée
 * comme pour les sauts ; coups, séries et décollage provisoires, à régler sur
 * une première session réelle. Cadence qui valide une série (lot 50) : fenêtre
 * de 6 s, corrélation 0,5, de 40 à 130 coups par minute, provisoires aussi (n° 27).
 */
const PUMP_DETECTION: PumpDetection = {
  ...ATTITUDE,
  strokeSmoothingS: 0.15, strokeBaselineS: 2, strokeMinG: 0.12, strokeMinPeriodS: 0.3, strokeMaxGapS: 2.5, minSeriesStrokes: 3,
  // Décision du 25/12 : moins de 5 s, c'est une relance, pas un pumping.
  minSeriesS: 5,
  seriesEdgeGapRatio: Infinity, jumpMaskBeforeS: 0.5, jumpMaskAfterS: 1,
  cadenceGridS: 0.05, cadenceWindowS: 6, cadenceStepS: 0.5, cadenceMinCorrelation: 0.5, cadencePeakFraction: 0.85,
  cadenceMinCoverage: 0.5, cadenceMinPerMin: 40, cadenceMaxPerMin: 130,
  liftoffHighPassS: 0.1, liftoffRoughWindowS: 0.5, liftoffCalmG: 0.08, liftoffCalmS: 1.5,
  liftoffSearchBeforeS: 10, liftoffSearchAfterS: 5,
  pruneCapture: false, pruneMarginS: 30,
  // Le surf a ses vols à lui (`SurfFlight`) : tous listés.
  minFlightS: 0,
  // Le cœur monte 10 à 30 s après l'effort : la courbe va jusque-là.
  curves: { beforeS: 10, afterS: 30, stepS: 0.5, cadenceWindowS: 3 },
};

/**
 * Pumping en voile sur foil (wing, planche, kite ; lot 22, décision du 28/10) :
 * ceux du surf, réglés le 06/11 sur la wing du 02/11, capturée entière (n° 27).
 * Deux groupes bien séparés : les vrais coups de 90 à 130 par minute, amples et
 * réguliers ; le clapot de 20 à 70, trois fois plus faible ; presque rien entre
 * les deux, d'où le bas de la plage à 75. Le haut à 150 laisse de la marge, aucun
 * coup plus rapide n'ayant été capté. Une série compte 5 coups au moins (règle
 * de l'utilisateur : « 4 ou 5 coups bien marqués »). Le seuil de coup reste bas :
 * le relever perd de vrais coups sans rien écarter de plus. Pas d'élagage propre
 * au pumping : Pumping coché, la capture est rangée entière
 * (`keepsWholeCaptureForPumping`). Un vol est une suite au-dessus du seuil
 * d'activité ; ceux de moins de 10 s ne sont pas listés (`minFlightS`).
 */
const SAILING_PUMP_DETECTION: PumpDetection = {
  ...PUMP_DETECTION,
  cadenceMinPerMin: 75, cadenceMaxPerMin: 150, minSeriesStrokes: 5, seriesEdgeGapRatio: 1.4,
  minFlightS: 10,
};

/**
 * Cadence à pied (`running/cadence.ts`, demande du 16/10) : provisoire, à
 * régler sur de vraies sorties, téléphone porté comme d'habitude. De 70 pas
 * par minute (marche lente) à 240 (sprint).
 */
const CADENCE: CadenceDetection = {
  gridStepS: 0.02, maxGapS: 0.2, gravityWindowS: 2, windowS: 6, stepS: 1,
  // Foulée de course au-dessus de 5 m/s² (06/11, n° 26, six courses et une marche sur la poitrine) : à 10, une
  // foulée de course à 8 m/s² passait pour un pas (76 pas/min sur 30 % de la course du 25/10, 64 % de celle du
  // 29/10) ; les fenêtres de marche qui ont la période d'un pas restent à 2,6 m/s².
  minSpm: 70, maxSpm: 240, minCorrelation: 0.3, peakFraction: 0.85, halfPeriodFraction: 0.5, strideRmsMs2: 5,
  minRmsMs2: 0.5, minCoverage: 0.8, chartSmoothingS: 5, minCoverageS: 60, gapS: 10,
  walkBands: [90, 100, 110, 120, 130], runBands: [150, 160, 170, 180, 190], runAboveSpm: 140,
  maxWindowS: 30, speedBinKmh: 1, minBinS: 30, driftMinS: 10 * 60,
  // Unité de `cad` d'un GPX (décision du 27/10) : longueur de pas ÷ fréquence des pas vraisemblable,
  // marche 0,3 à 0,45, course 0,35 à 0,65 ; un facteur 2 faux la multiplie ou la divise par 4.
  stepLengthPerHz: { min: 0.2, max: 0.8 }, spmAbove: 130,
  keepCapture: true,
};

/** Libellé du ratio de temps actif d'une session sur foil, quel que soit le calcul. */
export const FOIL_RATIO_LABEL = 'Ratio de vol';

/** Analyse des répétitions (fractionné, §10, point 89). */
export interface IntervalProfile {
  /** Pas du profil de vitesse d'une répétition, en secondes. */
  profileStepS: number;
  /** Fin de la mise en vitesse : la répétition atteint cette part de sa vitesse. */
  launchFraction: number;
  /**
   * Part de la durée prévue au compteur sous laquelle une répétition est écourtée (abandon, « Passer ») : montrée, mais
   * hors de la synthèse de sa série et de l'échelle des barres. Sans compteur, rien n'est prévu, rien n'est écarté.
   */
  minRepShare: number;
  /** Écart de vitesse du début à la fin d'une série sous lequel elle est dite régulière, en part. */
  trendTolerance: number;
  /** Part de la vitesse visée admise en dessous d'elle pour une répétition qui l'a tenue. */
  targetTolerance: number;
  /** Vitesses qu'une saisie de visée peut vouloir dire, en m/s, bornes comprises ; au-delà, une faute de frappe (« 430 » pour 4:30). */
  targetRangeMs: { min: number; max: number };
  detection: IntervalDetectionProfile;
}

/**
 * Commun à pied et à vélo : seuils relatifs et durées, aucun en vitesse
 * absolue. Efforts de 3 s au moins : sur une trace Komoot, un 10/10 ne montre
 * que 3 à 6 s de points rapides, le reste tombant dans le long segment de la
 * récupération (essai du 08/10).
 */
const INTERVAL_ANALYSIS: IntervalProfile = {
  profileStepS: 1,
  launchFraction: 0.9,
  // Six séances au compteur (24/12) : 10 répétitions sur 195 sous 97 % de leur durée, toutes à 56 % ou moins.
  minRepShare: 0.8,
  trendTolerance: 0.02,
  targetTolerance: 0.02,
  // De 0,9 à 108 km/h, soit de 66:40 à 0:33 au kilomètre : à pied comme à vélo.
  targetRangeMs: { min: 0.25, max: 30 },
  detection: {
    stepS: 1, smoothingS: 3, exitFraction: 0.05, minWorkS: 3, minWorkFraction: 0.4, minDipS: 5, launchSearchS: 8, launchRiseFraction: null,
    // 1,4 (lot 342) : un 20/20 enchaîné sur un 30/25 est à 1,5 fois, deux séances ; 1,6 : le seuil ne monte plus entre
    // deux allures d'effort. Mesuré sur les six séances au compteur, 22/12 : 20/20 puis 30/25 retrouvés, plus 34 × 20/20.
    minContrast: 1.25, upperContrast: 1.6, blockMinGapS: 60, blockGapFactor: 3, blockWorkFactor: 1.4,
  },
};

/**
 * Analyse d'une session de surf (`surfing/`, §10, point 97) : vagues, rame,
 * attente, vols sur foil. Les seuils de vitesse de la vague et du vol sont le
 * seuil d'activité (`defaultActiveThreshold`, `foilActiveThreshold`) ; le
 * reste est ici. Défauts provisoires, à valider sur des sessions réelles.
 */
export interface SurfProfile {
  /** Arrêt plus court ignoré (canard, série qui passe) : pas encore l'attente au pic, en secondes. */
  minWaitS: number;
  /** Vague plus courte écartée, en secondes… */
  minWaveS: number;
  /** …ou plus courte que cette distance, en mètres. */
  minWaveM: number;
  /**
   * Glisse ou vague dont le GPS a mesuré la vitesse sur moins que cette part de
   * sa durée, écartée : là où la vitesse est reprise des positions, leur bruit
   * dessine des glisses qui n'ont pas eu lieu. Sans dimension ; sans objet sur
   * une trace qui n'a jamais de vitesse de l'appareil.
   */
  minMeasuredShare: number;
  /** Rame de départ : le mouvement continu qui précède la vague, cherché au plus cette durée, en secondes. */
  takeoffSearchS: number;
  /** Seuil de vol sur foil, dans `thresholdUnit` : le seuil d'activité par défaut d'une session sur foil. */
  foilActiveThreshold: number;
  /**
   * Seuil de vague sur foil, dans `thresholdUnit` : au-dessus, mesuré par le GPS, une vague est prise, que la planche
   * décolle ou non ; hors des vagues, un vol est pompé. Une activité peut avoir le sien (`ActivityPreset.waveThreshold`).
   */
  foilWaveThreshold: number;
  /** Changement de direction compté par le GPS : rotation d'au moins cette valeur depuis l'extrême précédent, en degrés. */
  turnMinDeg: number;
  /** Virages mesurés par le gyroscope du téléphone (`surfing/gyroTurns.ts`). */
  gyroTurns: GyroTurnDetection;
  /** Début d'une glisse remonté jusqu'à la détente basse du masque, tant que la vitesse monte (`riseStartOf`). */
  rise: SurfRise;
  /** Départ d'une vague sans foil : la mise en vitesse depuis presque l'arrêt, comptée dans la vague (`departStartOf`). */
  depart: SurfDepart;
  /** Règles d'un virage, au GPS comme au gyroscope (`surfing/gpsTurns.ts`). */
  turnRules: SurfTurnRules;
  /** Sens des vagues estimé sur la session (`surfing/waveSense.ts`). */
  waveSense: SurfWaveSense;
  /** Zone du pic, où se mesure le retour au pic (`surfing/peakZone.ts`). */
  peakZone: SurfPeakZone;
}

/**
 * Sens des vagues d'une session (`surfing/waveSense.ts`) : le cap vers lequel
 * elles déferlent, moyenne vectorielle des descentes des vagues.
 */
export interface SurfWaveSense {
  /** Fenêtre de la mesure, en secondes depuis le début de la glisse : la descente, avant que la vague ne tourne le long de la ligne de déferlement. */
  windowS: number;
  /** Nombre de mesures sous lequel le sens n'est pas jugé fiable : trois vagues ne disent pas où va la houle. */
  minWaves: number;
  /**
   * Concentration (`R` de `circularMean`) sous laquelle le sens n'est pas jugé
   * fiable : des vagues parties dans tous les sens. Des gauches et des droites à
   * 50° de part et d'autre du sens donnent environ 0,64.
   */
  minR: number;
  /**
   * Écart au sens des vagues, en degrés, au-delà duquel une vague sur foil va
   * contre lui : une remontée pompée vers le large. Large, pour qu'une vague
   * prise très en biais reste une vague.
   */
  againstDeg: number;
  /**
   * Nombre minimal de départs gardés (ceux de la zone du pic) pour recaler le
   * sens sur leur ligne : deux points font toujours une ligne parfaite sans rien
   * prouver. La zone, elle, suit la ligne dès deux départs.
   */
  lineMinDepartures: number;
}

/**
 * Zone du pic (`surfing/peakZone.ts`) : une ellipse mince qui contient les
 * départs des glisses, allongée le long de la plage.
 */
export interface SurfPeakZone {
  /** Marge ajoutée aux demi-axes, en mètres : une zone d'un seul départ n'est pas un point, ni un départ au bord hors zone pour le bruit du GPS. */
  marginM: number;
  /**
   * Marge côté plage, en mètres, quand le sens des vagues dit où est la plage :
   * une vague courte finit à quelques dizaines de mètres de son départ, et une
   * marge pleine avalerait sa fin (retour au pic nul).
   */
  beachMarginM: number;
  /** Rapport minimal du grand axe au petit : la zone reste oblongue, jamais ronde. */
  minAspect: number;
  /** Distance vers la plage, en mètres le long du sens des vagues, depuis la médiane des départs, au-delà de laquelle un départ est une vague de l'intérieur. */
  insideM: number;
  /** Étendue des départs le long de leur axe, en mètres, à partir de laquelle ils dessinent une ligne. */
  lineMinM: number;
  /** Écart maximal, en degrés, entre la ligne des départs et la perpendiculaire au sens des vagues pour que la zone la suive. */
  maxTiltDeg: number;
}

/**
 * Recul du début d'une glisse (`surfing/surfAnalysis.ts`, `riseStartOf`) : le
 * masque n'entre en glisse qu'à sa détente haute, et la mise en vitesse entre
 * ses deux détentes resterait de la rame au départ, alors que la même plage de
 * vitesse est de la glisse à la fin.
 */
export interface SurfRise {
  /** Recul le plus long, en secondes : une mise en vitesse entre les deux détentes en dure quelques-unes. */
  maxS: number;
  /**
   * Fenêtre de la montée, en secondes : la vitesse d'un point se compare à
   * celle de la trace cette durée plus tôt. Assez longue pour qu'une mise en
   * vitesse lente (planche à pagaie, de 8 à 11 km/h en 8 s) y gagne nettement
   * plus que le bruit de la vitesse lissée sur une rame plate.
   */
  windowS: number;
  /**
   * Un point est dans la montée si la vitesse de la fenêtre d'avant ne dépasse
   * pas cette part de la sienne (0,95 : au moins 5 % gagnés). Un rapport, pas
   * une pente : la même règle à 8 km/h et à 20 km/h.
   */
  maxRatio: number;
}

/** Départ d'une vague (`surfing/surfAnalysis.ts`, `departStartOf`), remonté comme le début, jusqu'au plancher d'arrêt. */
export interface SurfDepart {
  /** Durée la plus longue du départ, en secondes, depuis le début compté : de 5 à 10 s sur une planche à pagaie. */
  maxS: number;
  /**
   * Gain minimal sur la fenêtre de la montée, en m/s : deux fois le bruit de
   * la vitesse lissée (± 0,15 m/s). À quelques km/h, le rapport seul se laisse
   * tromper par le bruit d'une rame à allure constante ; ce gain l'arrête.
   */
  minGainMs: number;
}

/**
 * Règles d'un virage du surf (`surfing/gpsTurns.ts`) : un virage relie deux
 * glisses, et la sortie de la vague n'en est pas un.
 */
export interface SurfTurnRules {
  /** Plancher de lecture du cap, en m/s : dessous, le cap saute de dizaines de degrés d'une seconde à l'autre. */
  courseMinSpeedMs: number;
  /** Glisse minimale après la fin de la rotation, en secondes, au GPS comme au gyroscope : sinon, c'est la sortie. */
  minRideAfterS: number;
  /** Mise en vitesse, en secondes : après le passage du plancher, le cap du GPS n'est pas encore lu. */
  settleS: number;
  /** Une rotation dure tant que le cap avance encore, dans son sens, d'au moins ce taux, en degrés par seconde… */
  pauseRateDegS: number;
  /** …sur cette fenêtre, en secondes ; dessous, c'est une pause, et la rotation est finie. */
  pauseWindowS: number;
  /**
   * Corde du cap des positions, en secondes : sans cap de l'appareil, le cap
   * d'un point est celui de la corde qui remonte d'à peu près cette durée. À
   * 1 Hz, le pas lui-même ; à 5 Hz, cinq pas, sur lesquels le bruit de position
   * pèse cinq fois moins (règle 2). Un peu moins d'une seconde, pour qu'un pas
   * de 1 Hz qui arrive quelques millisecondes en avance reste un seul pas.
   */
  courseStrideS: number;
  /**
   * Marge, en secondes, en deçà de la première corde possible, où les sauts de
   * position se cherchent aussi : un saut écarte le point qui le suit du test
   * suivant, et la recherche doit voir le même enchaînement que le noyau.
   */
  spikeSearchMarginS: number;
}

/**
 * Virages d'une vague vus par le gyroscope, téléphone sur la poitrine : la
 * verticale comme pour les sauts et le pumping (`core/imuVertical.ts`), puis la
 * rotation du buste autour d'elle.
 */
export interface GyroTurnDetection extends AttitudeParams {
  /** Virage compté : rotation d'au moins cette valeur depuis l'extrême précédent, en degrés. */
  minDeg: number;
  /** …et seulement si la rotation lissée a atteint cette vitesse pendant le virage, en °/s : le buste qui tourne, pas une dérive lente. */
  minRateDegS: number;
  /** Largeur de la moyenne glissante de la vitesse de rotation, en secondes. */
  smoothingS: number;
  /** Mesures lues avant et après la vague pour la verticale, en secondes : le filtre est déjà posé au départ de la vague. */
  leadS: number;
}

export interface SportProfile {
  id: SportType;
  label: string;
  /** Unité d'affichage principale des vitesses. */
  speedUnit: SpeedUnit;
  /** Unité dans laquelle le seuil d'activité est saisi, stocké et comparé. */
  thresholdUnit: SpeedUnit;
  /**
   * Calcul sans seuil d'activité (bateau, 21/10) : toute la session compte en
   * navigation, sans temps actif, ratio ni moyenne active ; la réussite des
   * manœuvres se lit à ce seuil fixe, non réglable, dans `thresholdUnit`.
   * `null` : seuil d'activité réglable (`defaultActiveThreshold`).
   */
  withoutActiveThreshold: { maneuverSuccess: number } | null;
  /**
   * Seuil séparant « en action » de « à l'arrêt », exprimé dans `thresholdUnit`.
   * Selon l'activité il correspond au début de vol, au début de planing ou à
   * la sortie de l'arrêt : ces notions ne se recouvrent pas, d'où un réglage
   * par support.
   */
  defaultActiveThreshold: number;
  /**
   * Écarts appliqués au seuil pour obtenir les deux détentes.
   * Démarrage au-dessus de seuil + `enterOffset`, arrêt en dessous de
   * seuil + `exitOffset`, ce dernier étant négatif. Quand seuil + `exitOffset`
   * n'est pas positif (seuil bas, la marche à 0,5 km/h), l'arrêt se fait sous
   * seuil × `EXIT_FLOOR_RATIO` : la détente basse n'est jamais nulle
   * (`getActiveThresholds`).
   */
  activeHysteresis: { enterOffset: number; exitOffset: number };
  /**
   * Plancher d'arrêt, dans `thresholdUnit` : quand aucun seuil d'activité
   * n'est réglé (seuil 0), un arrêt complet est ôté d'office du temps en
   * mouvement sous ce plancher (décision du 27/10). En bateau, sans seuil, il
   * ne sert qu'à juger un trou de la trace immobile.
   */
  stillThreshold: number;
  /** Pas plus long que cette durée : trou de la trace (arrêt sans point, GPS perdu), en secondes. */
  maxGapS: number;
  /**
   * Vitesse max : la meilleure moyenne sur cette durée, en secondes, partout
   * (voile, vagues du surf, résumé de la bibliothèque ; Q34, lot 81), jamais
   * le pic d'un point (`bestWindowSpeedMs`).
   */
  maxSpeedWindowS: number;
  /** Durée de confirmation avant tout changement d'état d'activité, en secondes. */
  minStateDurationS: number;
  /** Largeur du filtre médian appliqué à la vitesse, en secondes. */
  medianWindowSeconds: number;
  /**
   * Détour maximal par un point, en fois le chemin direct entre ses voisins :
   * au-delà, si la vitesse qu'il donne est impossible, sa position a sauté
   * (`detourSpikes`). Rapport sans dimension, le même pour tous les supports.
   */
  maxDetourRatio: number;
  /**
   * Vitesse maximale physiquement plausible pour ce support, en m/s. Au-delà,
   * c'est une aberration GPS, quelle que soit l'accélération qui y mène.
   */
  maxPlausibleSpeedMs: number;
  /**
   * Plafond de vitesse accordé à l'allure de la session : jamais sous ce
   * multiple du seuil d'activité du profil (`defaultActiveThreshold`), pour
   * qu'une sortie peu volée garde son seul vol (lot 339) ; rapport sans
   * dimension. `null` : aucun plancher (bateau, sans seuil ; hors voile, où le
   * plafond ne s'accorde pas).
   */
  minCeilingPerThreshold: number | null;
  /**
   * Faux départ du GPS, écarté des vitesses au tout début de l'enregistrement
   * (`findFalseStart`, lot 298) : durées, écart à la référence et rapport corde
   * sur distance annoncée. Les mêmes pour tous les calculs.
   */
  falseStart: FalseStartOptions;
  /**
   * Vitesse perdue par le téléphone, un 0 pile du fichier alors que les
   * positions avancent (`recoverLostSpeeds`) : durées des côtés et de la suite
   * reprise ; l'avance minimale est le plancher d'arrêt (`stillThreshold`).
   * `null` hors voile et surf : un 0 y est un arrêt.
   */
  lostSpeed: Omit<LostSpeedOptions, 'minSpeedMs'> | null;
  /**
   * Vitesse écrite trop basse alors que les positions avancent toujours
   * (`raisedSpeedsFrom`, lot 339) : en voile, sauf le bateau, dont la vitesse
   * est juste. `null` ailleurs ; en surf aussi, où les positions d'une vague
   * sont trop douteuses pour en inventer une.
   */
  lowSpeed: LowSpeedOptions | null;
  /**
   * Vitesse retenue tirée des positions, même quand l'appareil en écrit une
   * (`positionSpeedsFrom`, lots 327 et 329) : à pied seulement ; `null`
   * ailleurs, où celle de l'appareil est juste. Le plancher et la reprise d'un
   * arrêt sont ceux du profil (`positionSpeedOptionsOf`).
   */
  positionSpeed: Omit<PositionSpeedOptions, 'stillMs' | 'resumeMs'> | null;
  /** Trace de la montre comparée à celle du téléphone (`core/watchCompare.ts`) : ce qui fait un écart à regarder. */
  watchCompare: WatchCompareProfile;
  /** Sorties comparées entre elles, section par section (`core/pathMatch.ts`) ; `null` hors du pied et du vélo. */
  compare: CompareProfile | null;
  /** Vitesse minimale, dans `thresholdUnit`, pour qu'un point alimente le diagramme polaire. */
  defaultPolarMinSpeed: number;
  /**
   * Bornes de couleur de la trace du calcul, en m/s, à défaut de pré-réglage et
   * de réglage ; en voile, celles d'une trace trop courte pour suggérer les siennes.
   */
  speedRange: SpeedRangeMs;
  /**
   * Couleurs suggérées selon l'allure de chaque session tant que le pré-réglage
   * n'en fixe pas (voile, sauf le bateau) ; le seuil d'activité de même.
   */
  speedRangeFollowsPace: boolean;
  /**
   * Libellé du ratio de temps actif, propre au vocabulaire du support, hors
   * foil : sur foil, c'est `FOIL_RATIO_LABEL` (`activeRatioLabel`).
   */
  activeRatioLabel: string;
  /**
   * Support sur foil par défaut. Surchargeable par activité (Réglages) et par
   * session (onglet réglages de l'analyse) ; sans objet hors voile.
   */
  foilDefault: boolean;
  /** Réglage du dénivelé. */
  elevation: ElevationProfile;
  /** Pente locale et zones de pente. */
  grade: GradeProfile;
  /**
   * Pas des échantillons d'altitude du terrain (IGN), en mètres, surchargeable
   * par activité ; `null` : pas d'altitude du terrain (voile).
   */
  terrainElevationStepM: number | null;
  /**
   * Mode « Boucle » de la planification : longueur maximale du retour qui
   * évite l'aller, en fois l'aller ; au-delà, le retour le plus court.
   * Surchargeable par activité ; `null` : pas de boucle (voile, fractionné, qui ne planifie pas).
   */
  loopReturnMaxRatio: number | null;
  /**
   * Cibles de recherche des meilleurs segments. L'onglet « tops » est natif en
   * voile et à vélo, générique à pied et en surf (`core/analysisTabs.ts`).
   */
  topTargets: readonly TopTarget[];
  /**
   * Part de la durée d'un segment des tops que les trous de la trace peuvent couvrir (`maxGapS`), entre 0 et 1 : au-delà,
   * il est écarté. Un trou de plus de 10 s pèse toujours plus de 5 % d'un segment de moins de 200 s.
   */
  topMaxGapShare: number;
  /** Réglage de l'enregistrement GPS. */
  recording: RecordingProfile;
  /**
   * Analyse des répétitions du compteur, et leur détection en famille
   * Fractionné ; `null` en voile, où le compteur ne sert pas.
   */
  intervals: IntervalProfile | null;
  /** Sauts mesurés par les capteurs du téléphone ; `null` en bateau, en fractionné et en surf. */
  jumps: JumpProfile | null;
  /** Ceinture cardio proposée à l'enregistrement et analyse de la FC, dans tous les sports. */
  heartRate: HeartRateProfile;
  /**
   * Énergie estimée par la FC, dans l'onglet « cardio » : voile et surf seulement ;
   * `null` à pied, à vélo et en Entraînement, où l'énergie mécanique reste seule.
   */
  hrEnergy: HrEnergyProfile | null;
  /** Cadence à pied mesurée par les capteurs du téléphone ; `null` hors course, marche et fractionné à pied. */
  cadence: CadenceDetection | null;
  /** Analyse des vagues ; `null` hors surf. */
  surf: SurfProfile | null;
  /**
   * Pumping sur foil, mesuré par les capteurs du téléphone (`core/pumping.ts`) :
   * surf (point 104) et voile sur foil (lot 22) ; `null` en bateau, à pied, à vélo.
   */
  pump: PumpDetection | null;
  /**
   * Session comptée dans les cumuls : charge d'entraînement, volumes et durées
   * de Statistiques, progression du Profil, FC max observée, dernière activité.
   * Faux pour la FC de nuit seulement (lot 213) ; lu par `countsInTotals`.
   */
  inTotals: boolean;
}

/** Cibles de tops utilisées par tous les supports à voile ; leurs clés font le type des tops de la voile (`SailingTopKey`). */
export const SAILING_TOP_TARGETS = [
  { key: 't2s', label: '2 s', value: 2, kind: 'time' },
  { key: 't5s', label: '5 s', value: 5, kind: 'time' },
  { key: 't10s', label: '10 s', value: 10, kind: 'time' },
  { key: 'd100m', label: '100 m', value: 100, kind: 'distance' },
  { key: 'd500m', label: '500 m', value: 500, kind: 'distance' },
  { key: 'd1000m', label: '1000 m', value: 1000, kind: 'distance' },
  { key: 'd1NM', label: '1 mille', value: METERS_PER_DISTANCE_UNIT.nm, kind: 'distance' },
] as const satisfies readonly TopTarget[];

/** Clé d'une cible de tops de la voile (`t2s` … `d1NM`). */
export type SailingTopKey = (typeof SAILING_TOP_TARGETS)[number]['key'];

/** Cibles de tops du vélo : les durées des tests d'effort, les distances des segments usuels. */
export const CYCLING_TOP_TARGETS: TopTarget[] = [
  { key: 't1min', label: '1 min', value: 60, kind: 'time' },
  { key: 't5min', label: '5 min', value: 300, kind: 'time' },
  { key: 't20min', label: '20 min', value: 1200, kind: 'time' },
  { key: 't60min', label: '1 h', value: 3600, kind: 'time' },
  { key: 'd1km', label: '1 km', value: 1000, kind: 'distance' },
  { key: 'd5km', label: '5 km', value: 5000, kind: 'distance' },
  { key: 'd10km', label: '10 km', value: 10000, kind: 'distance' },
  { key: 'd20km', label: '20 km', value: 20000, kind: 'distance' },
  { key: 'd40km', label: '40 km', value: 40000, kind: 'distance' },
];

/**
 * Cibles de tops à pied, course et marche : les durées des tests (Cooper sur
 * 12 min) et les distances des courses usuelles. Onglet caché tant que
 * l'activité ne le coche pas dans Réglages.
 */
export const RUNNING_TOP_TARGETS: TopTarget[] = [
  { key: 't1min', label: '1 min', value: 60, kind: 'time' },
  { key: 't5min', label: '5 min', value: 300, kind: 'time' },
  { key: 't12min', label: '12 min', value: 720, kind: 'time' },
  { key: 't30min', label: '30 min', value: 1800, kind: 'time' },
  { key: 't60min', label: '1 h', value: 3600, kind: 'time' },
  { key: 'd400m', label: '400 m', value: 400, kind: 'distance' },
  { key: 'd1km', label: '1 km', value: 1000, kind: 'distance' },
  { key: 'd5km', label: '5 km', value: 5000, kind: 'distance' },
  { key: 'd10km', label: '10 km', value: 10000, kind: 'distance' },
  { key: 'dsemi', label: 'semi', value: 21097.5, kind: 'distance' },
  { key: 'dmarathon', label: 'marathon', value: 42195, kind: 'distance' },
];

/**
 * Cibles de tops de la famille surf (surf, paddle, SUP foil, kayak,
 * downwind) : la pointe et la glisse d'une vague, les distances du kayak
 * (200, 500, 1000 m) et celles d'un downwind. Onglet caché tant que
 * l'activité ne le coche pas dans Réglages.
 */
export const SURF_TOP_TARGETS: TopTarget[] = [
  { key: 't2s', label: '2 s', value: 2, kind: 'time' },
  { key: 't10s', label: '10 s', value: 10, kind: 'time' },
  { key: 't1min', label: '1 min', value: 60, kind: 'time' },
  { key: 't10min', label: '10 min', value: 600, kind: 'time' },
  { key: 'd100m', label: '100 m', value: 100, kind: 'distance' },
  { key: 'd200m', label: '200 m', value: 200, kind: 'distance' },
  { key: 'd500m', label: '500 m', value: 500, kind: 'distance' },
  { key: 'd1km', label: '1 km', value: 1000, kind: 'distance' },
  { key: 'd5km', label: '5 km', value: 5000, kind: 'distance' },
  { key: 'd10km', label: '10 km', value: 10000, kind: 'distance' },
];

/**
 * Comparaison de la montre et du téléphone ; 15 battements, 12 m et 3 km/h à pied viennent de la maquette choisie le
 * 22/12. Éprouvé sur onze vraies sorties : 0 à 3 écarts chacune. Un emballement demande 2 fois la vitesse de l'autre et
 * 2 m/s de plus, comme un saut de position à pied (`positionSpeed`) : à 1,5, une reprise de marche en passait pour un.
 */
const WATCH_COMPARE: WatchCompareProfile = {
  minOverlapS: 60,
  minMissingS: 60,
  maxOutsideShare: 0.1,
  alignToleranceS: 3,
  speedSmoothS: 10,
  mergeS: 20,
  heart: { minBpm: 15, minS: 60 },
  track: { minM: 12, minS: 20 },
  speed: { minMs: 1.5, minS: 20 },
  runaway: { chordS: 4, ratio: 2, minExcessMs: 2, marginS: 5 },
  distanceAgreement: 0.02,
};

/**
 * Comparaison des sorties entre elles, à pied et à vélo. Mesuré le 30/12 sur 45 vraies sorties
 * (`docs/backlog/388-etude.md`) : à 25 m de couloir le découpage ne bouge pas, à 35 m il commence à changer. Les 5 s de
 * « pareil » sont la précision d'un temps de section, prouvée à pied seulement.
 */
const COMPARE: CompareProfile = {
  stepM: 10,
  match: { corridorM: 25, minCos: 0.5, maxGapM: 50, headingHalfM: 20, leadM: 30, minAdvanceShare: 0.7 },
  lengths: { neighbourM: 500, sectionM: 300, drawnM: 200, splitM: 1000 },
  climb: {
    minGainM: 20, minLengthM: 200, flatGrade: GRADE_ANALYSIS.flatMaxGrade, reversalM: 5, countedGainM: ELEVATION_PRESETS.route.minGainM,
  },
  gate: { maxSideM: 40, searchM: 20, maxShiftM: 100, maxShiftShare: 0.25, minStraightness: 0.8, stopS: 3, stopClearM: 10 },
  hrMinShare: 0.5,
  display: { stopS: 10, sameS: 5, smallS: 10 },
};

/** Réglages communs à tous les calculs, surchargés au cas par cas. */
const COMMON_DEFAULTS = {
  watchCompare: WATCH_COMPARE,
  compare: null,
  maxGapS: MAX_GAP_S,
  topMaxGapShare: 0.05,
  maxSpeedWindowS: 2,
  maxDetourRatio: DEFAULT_MAX_DETOUR_RATIO,
  // Faux départ cherché dans les 15 premières secondes (celui de la montre du 07/12 en durait 15), contre la médiane
  // des 20 s qui suivent ; très loin : plus de 2 fois la référence et plus de 1 m/s au-dessus ; écarté seulement si
  // les positions ont avancé de moins de la moitié de ce que la vitesse annonce (0,2 et 0,4 sur les traces du 07/12).
  falseStart: { windowS: 15, referenceS: 20, minExcessMs: 1, minRatio: 2, maxChordRatio: 0.5 },
  minCeilingPerThreshold: null,
  lostSpeed: null,
  lowSpeed: null,
  positionSpeed: null,
  withoutActiveThreshold: null,
  speedRangeFollowsPace: false,
  elevation: ELEVATION_PRESETS.route,
  grade: GRADE_ANALYSIS,
  foilDefault: false,
  recording: DEFAULT_RECORDING,
  inTotals: true,
};

/**
 * Profil d'une session sans calcul connu (`sport` null : fiche non classée, lot 187) pour le peu que son résumé
 * calcule : dénivelé, fenêtre de la vitesse max et FC. Les valeurs communes à tous les calculs, et le cardio de
 * référence : le même résumé qu'avec le calcul de la course, qui tenait ce rôle avant (test d'identité).
 */
export const UNCLASSIFIED_PROFILE: Pick<SportProfile, 'elevation' | 'maxSpeedWindowS' | 'heartRate'> = {
  elevation: COMMON_DEFAULTS.elevation,
  maxSpeedWindowS: COMMON_DEFAULTS.maxSpeedWindowS,
  heartRate: HEART_RATE,
};

/**
 * Sur l'eau, le corps cache le signal GPS (téléphone sur la poitrine) : la vitesse perdue se reprend des positions
 * (20/12). 30 s au plus de suite, choix de l'utilisateur : au-delà, on n'invente rien et tout le passage reste à 0.
 */
const WATER_LOST_SPEED: SportProfile['lostSpeed'] = { sideS: 3, minRunS: 3, maxRunS: 30 };

/**
 * Vitesse trop basse en vol (lot 339), mesuré sur 14 vraies sorties de wing, dont une avec la montre pour témoin : 20 %
 * d'écart sur 10 s retrouvent 1,4 à 2 % de la distance ; le contrôle inverse, une vitesse trop haute, reste sous 0,2 %.
 */
const SAILING_LOW_SPEED: SportProfile['lowSpeed'] = { windowS: 10, minExcessRatio: 1.2, minNetMs: 2, jumpRatio: 2, jumpMarginMs: 2, chordS: 4 };

/** Réglages communs aux supports à voile, surchargés au cas par cas. */
const SAILING_DEFAULTS = {
  ...COMMON_DEFAULTS,
  minCeilingPerThreshold: 2,
  lostSpeed: WATER_LOST_SPEED,
  lowSpeed: SAILING_LOW_SPEED,
  // Gris sous 8 nœuds, rouge à 28, puis violet et noir au-dessus (noir dès 38) ; en voile, la suggestion tirée de l'allure prime.
  speedRange: { minMs: knotsToMs(8), maxMs: knotsToMs(28) },
  speedRangeFollowsPace: true,
  speedUnit: 'kn' as SpeedUnit,
  thresholdUnit: 'kn' as SpeedUnit,
  activeHysteresis: { enterOffset: 0.5, exitOffset: -1 },
  stillThreshold: 1,
  minStateDurationS: 0,
  medianWindowSeconds: 3,
  // 30 m/s font 58 nœuds : hors de portée en session ordinaire.
  maxPlausibleSpeedMs: 30,
  defaultPolarMinSpeed: 5,
  terrainElevationStepM: null,
  loopReturnMaxRatio: null,
  topTargets: SAILING_TOP_TARGETS,
  intervals: null,
  heartRate: HEART_RATE,
  hrEnergy: HR_ENERGY,
  cadence: null,
  surf: null,
  pump: SAILING_PUMP_DETECTION,
};

/** Seuils cardio d'un calcul décalés de `offsetBpm` par rapport à la course. */
const heartRateOffset = (offsetBpm: number): HeartRateProfile => ({ ...HEART_RATE, thresholdOffsetBpm: offsetBpm });

const RUNNING_PROFILE: SportProfile = {
  ...COMMON_DEFAULTS,
  id: 'running',
  label: 'À pied',
  // 4 km/h, la marche, et 15 km/h.
  speedRange: { minMs: kmhToMs(4), maxMs: kmhToMs(15) },
  speedUnit: 'minkm',
  thresholdUnit: 'kmh',
  // Reprise au-dessus de 4 km/h, pause en dessous de 2 km/h, confirmée sur 3 s.
  defaultActiveThreshold: 3,
  activeHysteresis: { enterOffset: 1, exitOffset: -1 },
  // Sans seuil réglé : arrêt complet sous 0,5 km/h, reprise au-dessus de 2 km/h.
  stillThreshold: 1,
  minStateDurationS: 3,
  medianWindowSeconds: 5,
  // Réglé sur dix sorties faites avec le téléphone et la montre (étude du lot 327) : 11 s couvrent le retard de la
  // vitesse écrite du téléphone, et 2 fois elle plus 2 m/s laisse passer tout départ réel.
  // Dérive (lot 342) : au-delà de 1,7 fois la vitesse écrite sur 10 s, 21 s de la course du 19/12, 2 s au plus ailleurs.
  positionSpeed: {
    chordS: 4, jumpSpanS: 1, jumpRatio: 2, jumpMarginMs: 2, jumpBeforeS: 2, jumpAfterS: 11, driftSpanS: 10, driftMinMs: 3, driftRatio: 1.7, stopHalfS: 5,
  },
  watchCompare: { ...WATCH_COMPARE, speed: { ...WATCH_COMPARE.speed, minMs: kmhToMs(3) } },
  compare: COMPARE,
  // 12 m/s font 43 km/h, au-delà du sprint humain.
  maxPlausibleSpeedMs: 12,
  defaultPolarMinSpeed: 0,
  activeRatioLabel: 'Ratio en mouvement',
  terrainElevationStepM: 10,
  loopReturnMaxRatio: DEFAULT_LOOP_RETURN_MAX_RATIO,
  topTargets: RUNNING_TOP_TARGETS,
  intervals: { ...INTERVAL_ANALYSIS, detection: { ...INTERVAL_ANALYSIS.detection, launchRiseFraction: 0.5 } },
  jumps: { defaultMinHeightM: 0.3, detection: JUMP_DETECTION },
  heartRate: HEART_RATE,
  hrEnergy: null,
  cadence: CADENCE,
  surf: null,
  pump: null,
};

const CYCLING_PROFILE: SportProfile = {
  ...COMMON_DEFAULTS,
  id: 'cycling',
  label: 'Vélo',
  compare: COMPARE,
  // 10 km/h, l'allure de balade, et 40 km/h.
  speedRange: { minMs: kmhToMs(10), maxMs: kmhToMs(40) },
  speedUnit: 'kmh',
  thresholdUnit: 'kmh',
  // Reprise au-dessus de 6 km/h, pause en dessous de 3 km/h, confirmée sur 3 s.
  defaultActiveThreshold: 5,
  activeHysteresis: { enterOffset: 1, exitOffset: -2 },
  // Sans seuil réglé : arrêt complet sous 1 km/h, reprise au-dessus de 3 km/h.
  stillThreshold: 2,
  minStateDurationS: 3,
  medianWindowSeconds: 3,
  // 25 m/s font 90 km/h, au-delà d'une descente de col ordinaire.
  maxPlausibleSpeedMs: 25,
  defaultPolarMinSpeed: 0,
  activeRatioLabel: 'Ratio en mouvement',
  terrainElevationStepM: 10,
  loopReturnMaxRatio: DEFAULT_LOOP_RETURN_MAX_RATIO,
  topTargets: CYCLING_TOP_TARGETS,
  intervals: INTERVAL_ANALYSIS,
  jumps: { defaultMinHeightM: 0.3, detection: JUMP_DETECTION },
  heartRate: heartRateOffset(-7),
  hrEnergy: null,
  cadence: null,
  surf: null,
  pump: null,
};

/**
 * Surf : pause automatique coupée, l'attente au pic est immobile. Seuil de
 * vague à 9 km/h (entrée à 10, sortie à 7) : la rame la plus vive reste sous
 * 7 km/h, une vague se surfe au-dessus de 10. Sur foil, le vol commence à
 * 11 km/h et finit sous 8 ; une vague y est prise au-dessus de 18 km/h, le
 * reste du vol est pompé. Valeurs de départ, à valider sur des sessions réelles.
 */
const SURF_PROFILE: SportProfile = {
  ...COMMON_DEFAULTS,
  id: 'surf',
  label: 'Surf',
  lostSpeed: WATER_LOST_SPEED,
  // 5 à 30 km/h : la rame, sous 5 km/h, reste grise ; la vague ressort en couleur.
  speedRange: { minMs: kmhToMs(5), maxMs: kmhToMs(30) },
  speedUnit: 'kmh',
  thresholdUnit: 'kmh',
  defaultActiveThreshold: 9,
  activeHysteresis: { enterOffset: 1, exitOffset: -2 },
  stillThreshold: 2,
  minStateDurationS: 0,
  medianWindowSeconds: 3,
  // 20 m/s font 72 km/h, au-delà d'une grosse vague ordinaire.
  maxPlausibleSpeedMs: 20,
  defaultPolarMinSpeed: 0,
  activeRatioLabel: 'Ratio sur la vague',
  terrainElevationStepM: null,
  loopReturnMaxRatio: null,
  topTargets: SURF_TOP_TARGETS,
  recording: INTERVAL_RECORDING,
  intervals: null,
  jumps: null,
  heartRate: heartRateOffset(-10),
  hrEnergy: HR_ENERGY,
  cadence: null,
  surf: {
    // Part mesurée : 0 sur les fausses glisses de la sortie de paddle foil du 20/12, 0,23 et plus sur les vraies.
    minWaitS: 10, minWaveS: 3, minWaveM: 15, minMeasuredShare: 0.15, takeoffSearchS: 15,
    foilActiveThreshold: 10, foilWaveThreshold: 18, turnMinDeg: 60,
    // Valeurs provisoires, à régler sur une vraie sortie avec des vagues (essai 46).
    gyroTurns: { ...ATTITUDE, minDeg: 60, minRateDegS: 30, smoothingS: 0.3, leadS: 2 },
    // Valeurs réglées avec l'utilisateur sur ses sessions de paddle (lot 233, reprises le 25/11).
    rise: { maxS: 10, windowS: 4, maxRatio: 0.95 },
    depart: { maxS: 15, minGainMs: 0.3 },
    turnRules: { courseMinSpeedMs: 2, minRideAfterS: 3, settleS: 2, pauseRateDegS: 15, pauseWindowS: 1, courseStrideS: 0.9, spikeSearchMarginS: 2 },
    waveSense: { windowS: 5, minWaves: 4, minR: 0.5, againstDeg: 120, lineMinDepartures: 3 },
    peakZone: { marginM: 15, beachMarginM: 5, minAspect: 1.5, insideM: 40, lineMinM: 30, maxTiltDeg: 45 },
  },
  pump: PUMP_DETECTION,
};

export const SPORT_PROFILES: Record<SportType, SportProfile> = {
  wingfoil: {
    ...SAILING_DEFAULTS,
    id: 'wingfoil',
    label: 'Wingfoil',
    defaultActiveThreshold: 8,
    // Sans foil (case décochée), un wing se dit « en navigation » ; sur foil, « Ratio de vol ».
    activeRatioLabel: 'Ratio de navigation',
    foilDefault: true,
    heartRate: heartRateOffset(-8),
    jumps: { defaultMinHeightM: 0.5, detection: JUMP_DETECTION },
  },
  windsurf: {
    ...SAILING_DEFAULTS,
    id: 'windsurf',
    label: 'Planche à voile',
    defaultActiveThreshold: 10,
    activeRatioLabel: 'Ratio de planing',
    heartRate: heartRateOffset(-5),
    jumps: { defaultMinHeightM: 0.5, detection: JUMP_DETECTION },
  },
  kite: {
    ...SAILING_DEFAULTS,
    id: 'kite',
    label: 'Kitesurf',
    defaultActiveThreshold: 8,
    activeRatioLabel: 'Ratio de navigation',
    heartRate: heartRateOffset(-8),
    jumps: { defaultMinHeightM: 1, detection: JUMP_DETECTION },
  },
  bateau: {
    ...SAILING_DEFAULTS,
    id: 'bateau',
    label: 'Bateau',
    // Sans seuil (21/10) : un bord peut passer sous 1 nœud ; une manœuvre sous 1 nœud est ratée.
    defaultActiveThreshold: 1,
    withoutActiveThreshold: { maneuverSuccess: 1 },
    minCeilingPerThreshold: null,
    lowSpeed: null,
    defaultPolarMinSpeed: 2,
    // Couleurs de 1 à 15 nœuds, fixes, plutôt que selon l'allure (21/10).
    speedRange: { minMs: knotsToMs(1), maxMs: knotsToMs(15) },
    speedRangeFollowsPace: false,
    recording: BOAT_RECORDING,
    activeRatioLabel: 'Ratio de navigation',
    // Voile au rappel, comme la planche (25/10).
    heartRate: heartRateOffset(-5),
    jumps: null,
    // Ni foil pompé ni capteurs du pumping.
    pump: null,
  },
  running: RUNNING_PROFILE,
  cycling: CYCLING_PROFILE,
  // Fractionné : les calculs de la course et du vélo, sans pause automatique, planification ni sauts.
  'run-intervals': {
    ...RUNNING_PROFILE, id: 'run-intervals', label: 'Fractionné à pied', loopReturnMaxRatio: null, recording: INTERVAL_RECORDING, jumps: null,
  },
  'bike-intervals': {
    ...CYCLING_PROFILE, id: 'bike-intervals', label: 'Fractionné vélo', loopReturnMaxRatio: null, recording: INTERVAL_RECORDING, jumps: null,
  },
  // Tests guidés à pied (FC max, 24/10) : la course sans pause automatique, ni planification, ni sauts, ni répétitions.
  'run-test': {
    ...RUNNING_PROFILE, id: 'run-test', label: 'Test à pied', loopReturnMaxRatio: null, recording: INTERVAL_RECORDING, jumps: null, intervals: null,
  },
  surf: SURF_PROFILE,
  // Muscu (lot I du 25/10) : la ceinture cardio seule, sans position ni GPS ; la course pour le
  // reste (FC, zones), sans pause automatique, planification, sauts, cadence ni répétitions
  // retrouvées. Décalage de S1 et S2 à 0, faute de référence, surchargeable par activité.
  muscu: {
    ...RUNNING_PROFILE, id: 'muscu', label: 'Muscu', loopReturnMaxRatio: null, recording: INTERVAL_RECORDING, compare: null,
    positionSpeed: null, jumps: null, intervals: null, cadence: null, terrainElevationStepM: null, topTargets: [], heartRate: heartRateOffset(0),
  },
  // FC de nuit (lot 213) : un test sans position, la ceinture seule, comme la muscu ; silencieux
  // (`recording.silent`) et hors des cumuls (`inTotals`). Pas une activité qu'on crée : la session
  // prend l'activité de base de ce calcul (`baseActivity('night-hr')`).
  'night-hr': {
    ...RUNNING_PROFILE, id: 'night-hr', label: 'FC de nuit', loopReturnMaxRatio: null, recording: NIGHT_RECORDING, compare: null,
    positionSpeed: null, jumps: null, intervals: null, cadence: null, terrainElevationStepM: null, topTargets: [], heartRate: heartRateOffset(0),
    inTotals: false,
  },
};

/** Supports dont l'analyse repose sur le vent. */
export const SAILING_SPORTS: SportType[] = ['wingfoil', 'windsurf', 'kite', 'bateau'];

export const getSportProfile = (sport: SportType): SportProfile => SPORT_PROFILES[sport];

/** Vrai si la valeur est l'identifiant d'un calcul de support (lecture d'une fiche, d'un journal, d'un nom de fichier). */
export const isSportType = (value: unknown): value is SportType =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(SPORT_PROFILES, value);

/**
 * Seuil d'activité par défaut d'un calcul, dans `thresholdUnit`. En surf, il dépend du foil : le
 * seuil de vague sans lui, le seuil de vol avec (point 97). En voile, le foil n'y touche pas.
 */
export const defaultActiveThresholdOf = (profile: SportProfile, foil: boolean): number =>
  foil && profile.surf ? profile.surf.foilActiveThreshold : profile.defaultActiveThreshold;

/**
 * Calcul au seuil d'activité réglable : tous sauf le bateau (`withoutActiveThreshold`).
 * Un seuil réglé à 0 veut dire « aucun seuil réglé » ; les arrêts complets sont
 * pourtant ôtés d'office, sous le plancher `stillThreshold` (`thresholdActivityMask`).
 */
export const hasActiveThreshold = (profile: SportProfile): boolean => profile.withoutActiveThreshold === null;

/** Libellé du ratio de temps actif d'une session : « Ratio de vol » sur foil, sinon celui du calcul. */
export const activeRatioLabel = (profile: SportProfile, foil: boolean): string =>
  foil ? FOIL_RATIO_LABEL : profile.activeRatioLabel;

/**
 * Traitement d'un calcul : la façon dont ses sessions se calculent et
 * s'affichent (unités, énergie, vélo, altitude du terrain, chiffres du direct,
 * module d'analyse). À ne pas confondre avec la famille, qui les range.
 */
export type Treatment = 'voile' | 'course' | 'velo' | 'surf' | 'muscu';

/** Traitement à pied ou à vélo : dénivelé, altitude du terrain, pente, énergie. */
export const isLandTreatment = (treatment: Treatment): boolean => treatment === 'course' || treatment === 'velo';

/**
 * Famille d'un calcul : où ses sessions se rangent (bibliothèque, accueil,
 * barre de navigation, listes d'activités, Réglages). Une famille de
 * traitement porte son nom ; `fractionne`, nommée « Entraînement » depuis le
 * 24/10, range des calculs traités à pied ou à vélo (§10, point 89).
 */
export type SportFamily = 'voile' | 'course' | 'velo' | 'surf' | 'fractionne';

/** Les familles, dans l'ordre de l'interface. */
export const SPORT_FAMILIES: SportFamily[] = ['voile', 'course', 'velo', 'surf', 'fractionne'];

const SPORT_TREATMENT: Record<SportType, Treatment> = {
  wingfoil: 'voile',
  windsurf: 'voile',
  kite: 'voile',
  bateau: 'voile',
  running: 'course',
  cycling: 'velo',
  'run-intervals': 'course',
  'bike-intervals': 'velo',
  'run-test': 'course',
  surf: 'surf',
  muscu: 'muscu',
  'night-hr': 'muscu',
};

const SPORT_FAMILY: Record<SportType, SportFamily> = {
  wingfoil: 'voile',
  windsurf: 'voile',
  kite: 'voile',
  bateau: 'voile',
  running: 'course',
  cycling: 'velo',
  'run-intervals': 'fractionne',
  'bike-intervals': 'fractionne',
  'run-test': 'fractionne',
  surf: 'surf',
  muscu: 'fractionne',
  'night-hr': 'fractionne',
};

export const sportTreatment = (sport: SportType): Treatment => SPORT_TREATMENT[sport];

export const sportFamily = (sport: SportType): SportFamily => SPORT_FAMILY[sport];

/**
 * Calcul du fractionné, à pied ou à vélo : le seul de la famille Entraînement
 * à avoir l'onglet « fractionné », la détection des répétitions et le compteur
 * proposé d'office (24/10).
 */
export const isIntervalSport = (sport: SportType): boolean => sport === 'run-intervals' || sport === 'bike-intervals';

/**
 * Type d'entraînement d'un calcul de la famille Entraînement (24/10) : la
 * rangée « Fractionné · Tests · Muscu » d'Enregistrer, au-dessus des
 * activités du type (à pied, vélo). `null` hors de la famille.
 */
export type TrainingKind = 'fractionne' | 'tests' | 'muscu';

export const TRAINING_KINDS: readonly TrainingKind[] = ['fractionne', 'tests', 'muscu'];

export const TRAINING_KIND_LABEL: Record<TrainingKind, string> = { fractionne: 'Fractionné', tests: 'Tests', muscu: 'Muscu' };

export const trainingKind = (sport: SportType): TrainingKind | null =>
  isIntervalSport(sport) ? 'fractionne' : sport === 'run-test' || sport === 'night-hr' ? 'tests' : sport === 'muscu' ? 'muscu' : null;

/**
 * Calcul enregistré avec des positions (GPS) : tous sauf la muscu et la FC de
 * nuit (lot 213), faites de la ceinture cardio seule (lot I du 25/10). Une
 * session sans position n'a ni trace, ni carte, ni cinématique : son GPX ne
 * porte que l'heure et la FC (`ParsedGpx.timedPoints`). C'est ce prédicat
 * qu'on teste, pas le nom du calcul, pour qu'un autre calcul sans trace s'y range.
 */
export const hasPositions = (sport: SportType): boolean => sport !== 'muscu' && sport !== 'night-hr';

/**
 * Calcul enregistré en silence (FC de nuit, lot 213, `RecordingProfile.silent`) :
 * ni son ni vibration, écran non gardé allumé. Seul point où ce choix se lit.
 */
export const isSilentSport = (sport: SportType): boolean => SPORT_PROFILES[sport].recording.silent;

/**
 * Session comptée dans les cumuls (`SportProfile.inTotals`) : tous les calculs
 * sauf la FC de nuit (lot 213), qui ne compte ni dans la charge, ni dans les
 * volumes de Statistiques, ni dans le Profil, ni comme FC max observée.
 */
export const countsInTotals = (sport: SportType): boolean => SPORT_PROFILES[sport].inTotals;

/** Calcul d'un test guidé (`recording/fitnessTest.ts`) : la rangée « Test » d'Enregistrer, l'onglet « test » de l'analyse. */
export const isTestSport = (sport: SportType): boolean => trainingKind(sport) === 'tests';

/**
 * Famille qui navigue sur un parcours de balises (voile, surf) : itinéraire
 * de balises numérotées en ligne droite, validées dans l'ordre avec des bips
 * d'approche. Le vent, les bords et les manœuvres restent propres à la voile.
 */
export const usesMarkCourse = (family: SportFamily): boolean => family === 'voile' || family === 'surf';

/** Calculs d'une famille, dans l'ordre de `SPORT_PROFILES`. */
export const familySports = (family: SportFamily): SportType[] =>
  (Object.keys(SPORT_PROFILES) as SportType[]).filter((sport) => SPORT_FAMILY[sport] === family);

/**
 * Détente basse d'un seuil plus petit que l'écart `exitOffset`, en fois le
 * seuil (rapport sans dimension, règle 4) : sans elle, la détente vaudrait 0 et
 * le masque d'activité ne sortirait plus jamais une fois entré (27/10).
 */
export const EXIT_FLOOR_RATIO = 0.5;

/**
 * Les deux détentes du seuil d'activité, dans l'unité du profil. La détente
 * basse vaut seuil + `exitOffset` si elle reste positive, sinon seuil ×
 * `EXIT_FLOOR_RATIO` ; un seuil de 0 donne une détente basse nulle.
 */
export const getActiveThresholds = (
  profile: Pick<SportProfile, 'activeHysteresis'>,
  threshold: number
): { enter: number; exit: number } => {
  const exit = threshold + profile.activeHysteresis.exitOffset;
  return {
    enter: threshold + profile.activeHysteresis.enterOffset,
    exit: exit > 0 ? exit : threshold * EXIT_FLOOR_RATIO,
  };
};

/**
 * Vraie vitesse de la garde d'un enregistrement application fermée, en m/s (lot 232) : la détente haute du plancher
 * d'arrêt (`stillThreshold`), là où le masque d'activité sort d'un arrêt complet (`thresholdActivityMask`). Au-dessus,
 * tenue `guardMovingHoldS`, le téléphone bouge, même sans s'éloigner de `guardStillRadiusM`. Aussi la reprise d'un arrêt
 * dans la vitesse des positions (`positionSpeedOptionsOf`).
 */
export const guardMovingSpeedMs = (profile: Pick<SportProfile, 'activeHysteresis' | 'stillThreshold' | 'thresholdUnit'>): number =>
  fromDisplaySpeed(getActiveThresholds(profile, profile.stillThreshold).enter, profile.thresholdUnit);
