import { normalizeDeg } from '../core/angles';
import type { HeartRateHistogram } from '../core/heartRate';
import { isMapBase, type MapBase } from '../core/mapBase';
import { isValidBikeWeight } from '../cycling/energy';
import { JUMP_DOUBTS, type JumpDoubt, type SessionJump } from '../core/jumps';
import { readSessionMarks, type SessionMark } from '../core/sessionMarks';
import { isValidSpeedRange, type SpeedRangeMs } from '../core/speedGradient';
import { getSportProfile, hasPositions, sportFamily, sportTreatment, type Treatment } from '../core/sportProfiles';
import type { SportType } from '../core/types';
import { readHeartDevice, readHrSource, readWatchHeartRate, type HeartDevice, type SessionHrSource, type WatchHeartRate } from '../core/watchHeartRate';
import type { TerrainSamples } from '../land/terrainElevation';
import { readSurfaceRuns, type SurfaceRuns } from '../planning/surface';
import { isFitnessTestId, readSessionTest, type SessionTest } from '../recording/fitnessTest';
import type { SummaryTest } from '../running/fitnessTestResults';
import { readIntervalSeries, type IntervalSeries } from '../recording/intervalTimer';
import type { SpeedAccuracy } from '../recording/nativeLog';
import { isSportType } from '../core/sportProfiles';
import { isValidCarriedLoad } from '../running/energy';
import { readIntervalTargets, sameIntervalTargets, type IntervalTarget } from '../running/intervalTargets';
import { EMPTY_NOTES, type GearChoice, type SailingSessionNotes } from './notes';
import { readSessionPlace, readSummaryPoint, type SessionPlace, type SummaryPoint } from './sessionPlace';
import { ANALYSIS_SUMMARY_FIELDS } from './summarySeals';
import { finiteOr, isFiniteNumber, isObject, parseJson, stringifyJson } from '../core/basics';

/**
 * Bornes de vraisemblance des meilleurs efforts relus d'une fiche (`SummaryBests`, lot 146), comprises : hors
 * d'elles, une valeur est abîmée (fichier retouché, autre version) et le champ est oublié.
 */
export const SUMMARY_BESTS_BOUNDS = {
  /** Meilleur 5 km, en secondes : de 5 min (à vélo) à 3 h. */
  d5kmS: { min: 300, max: 10_800 },
  /** Meilleur 10 km, en secondes : de 10 min (à vélo) à 6 h. */
  d10kmS: { min: 600, max: 21_600 },
  /** Meilleure puissance sur 20 min, en W. */
  p20minW: { min: 20, max: 2_000 },
  /** Poids du pratiquant de l'estimation, en kg. */
  powerRiderKg: { min: 20, max: 300 },
  /** À pied, équivalent plat (lot 263) : meilleur 5 km et 10 km, en secondes. */
  d5kmFlatS: { min: 300, max: 10_800 },
  d10kmFlatS: { min: 600, max: 21_600 },
  /** À pied, équivalent plat : mètres des meilleures 6, 12 et 20 min. */
  t6minFlatM: { min: 100, max: 5_000 },
  t12minFlatM: { min: 200, max: 10_000 },
  t20minFlatM: { min: 300, max: 15_000 },
} as const;

/** Bornes de vraisemblance d'une case de la voie B relue (`SummaryAerobic`, lot 263), comprises. */
export const SUMMARY_AEROBIC_BOUNDS = {
  /** Borne basse de la tranche de FC, en bpm. */
  bpm: { min: 30, max: 250 },
  /** Coût moyen, en ml/kg/min. */
  costMlKgMin: { min: 0, max: 120 },
  /** Temps de la case, en secondes (une journée au plus). */
  seconds: { min: 1, max: 86_400 },
} as const;

/**
 * Fiche d'une session : le fichier JSON rangé à côté de son GPX dans le
 * dossier mémoire (`docs/ETAT_DU_PROJET.md` §6).
 *
 * Le GPX fait foi. La fiche en garde un résumé, pour afficher la liste sans
 * relire les traces, et ce que l'utilisateur a saisi : support, notes,
 * réglages d'analyse (vent, seuil d'activité, couleurs). Tout se recalcule
 * depuis le GPX, sauf ces saisies.
 *
 * Deux règles de compatibilité, parce que le dossier passe d'un appareil à
 * l'autre et d'une version de l'application à l'autre :
 * - les champs inconnus sont conservés à la réécriture : une version plus
 *   récente ne perd rien en passant par une plus ancienne ;
 * - une fiche d'une version future est lue, mais jamais réécrite.
 */

export const RECORD_FORMAT = 'tracker-session';
export const RECORD_VERSION = 1;

/**
 * Version du calcul du résumé. À augmenter quand `summarizeSession` change :
 * les fiches plus anciennes sont alors recalculées depuis leur GPX, notes
 * intactes.
 *
 * 2 (24 septembre 2026) : l'allure imposée ne vient plus des réglages du
 * support mais de la fiche de la session (`analysis.referenceSpeedMs`).
 *
 * 3 (14 octobre 2026) : une position qui saute puis revient est écartée de la
 * vitesse (`detourSpikes`), même suivie d'un trou.
 *
 * 4 (15 octobre 2026) : FC de la session (`heartRate`), pour les statistiques.
 *
 * 5 (16 octobre 2026) : distance en action (`movingDistanceM`) et temps de vol
 * en surf (`flightS`), pour le graphique des statistiques.
 *
 * 6 (17 octobre 2026) : cadence à pied (`cadence`), pour les statistiques.
 *
 * 7 (21 octobre 2026) : bateau sans seuil d'activité, toute la session en
 * navigation (`movingTimeS`, `movingDistanceM`).
 *
 * 9 (27 octobre 2026) : arrêts complets ôtés d'office à seuil 0
 * (`stillThreshold`), détente basse jamais nulle, trous de trace (pas plus long
 * que `maxGapS`) hors du temps en mouvement et distance bornée par la corde,
 * points d'une même seconde répartis.
 *
 * 10 (27 octobre 2026) : cadence à pied (`cadence`) en pas par minute selon
 * la longueur de pas (un GPX déjà en pas n'est plus doublé), couverture sans
 * les pauses ni les trous.
 *
 * 11 (28 octobre 2026) : la Marche sans seuil d'activité (pré-réglage à 0) :
 * son temps en mouvement est recalculé.
 *
 * 12 (28 octobre 2026) : voile à seuil, temps en mouvement (`inMotionS`),
 * dénominateur du ratio de vol, de navigation ou de planing ; détection des
 * manœuvres refaite (les comptes de la fiche suivent à la réouverture).
 *
 * 13 (30 octobre 2026) : vitesse max sur la meilleure moyenne de 2 s, plus le
 * pic d'un point ; cadence d'enregistrement d'un fichier aux dates tronquées
 * (5 Hz : 0,2 s) ; cadence moyenne sans le pas de reprise d'une pause ; surf à
 * un seul plancher d'arrêt (2 km/h), pause manuelle hors de la rame et de l'attente.
 *
 * 14 (31 octobre 2026) : allure de la session (`referenceSpeedMs`) sans les pas
 * de reprise d'une pause ni les trous de plus de `maxGapS` ; en voile, elle
 * accorde les filtres et le seuil suggéré, donc distance, vitesses, temps en
 * mouvement et vignette (les autres familles ne bougent pas).
 *
 * 15 (4 novembre 2026) : en surf, la vitesse max est celle d'une vague, comme sa
 * page (Q34), 0 sans vague ; plus celle de toute la trace (les autres familles
 * ne bougent pas).
 *
 * 16 (4 novembre 2026, lot 149) : un trou de la trace parcouru en mouvement
 * reste dans un vol ou une glisse (Q56 : vols du surf dans le résumé) ; le
 * lecteur GPX écarte un point à la date illisible ou qui recule (tops, temps
 * actif) ; le point qui suit un trou prend le cap du pas suivant (vent).
 *
 * 17 (5 novembre 2026, lot 145) : meilleur kilomètre en temps à pied
 * (`best1kmS`) et meilleures 5 min en vitesse à vélo (`best5minMs`), pour
 * l'image de partage d'une session dont l'analyse n'est pas ouverte.
 * 18 (5 novembre 2026, lot 146, après le 17 du lot 145 dans la même APK) : meilleurs 5 km et 10 km à pied et à vélo,
 * meilleure puissance estimée sur 20 min à vélo (`bests`), pour l'onglet
 * « niveau » des statistiques (les autres chiffres ne bougent pas).
 *
 * 19 (11 novembre 2026, lot 208) : le bateau reçoit aussi son temps en
 * mouvement (`inMotionS`), ligne « Temps en mouvement » de « général » et de
 * l'image de partage (les autres chiffres ne bougent pas).
 *
 * 20 (12 novembre 2026, lot 213) : une nuit du test « FC de nuit » reçoit ses
 * chiffres (`night` : FC la plus basse et son heure, moyenne, sursauts, part
 * mesurée), pour la ligne de la bibliothèque et la suite des nuits de la page du
 * test (les autres chiffres ne bougent pas).
 *
 * 21 (18 novembre 2026, lot 219) : une session de surf reçoit son temps à l'eau
 * (`waterTimeS` : rame, attente et vagues, pauses déduites), pour la racine du
 * Profil (les autres chiffres ne bougent pas).
 *
 * 22 (21 novembre 2026, lot 218) : les chiffres d'une nuit du test « FC de nuit »
 * sont réglés sur les premières vraies nuits (protocole 2) : sursauts rangés en
 * mouvements, éveils brefs et réveils (`wakes`), creux hors des sursauts, part
 * de nuit calme (`calmShare`) et indice de régularité (`regularityBpm`).
 *
 * 23 (21 novembre 2026, lot 215) : premier et dernier point de la trace
 * (`start`, `end`), pour le lieu de la session et son nom calculé (les autres
 * chiffres ne bougent pas).
 *
 * 24 (25 novembre 2026, lot 233) : en surf, le début d'une vague ou d'un vol
 * remonte à la détente basse du masque tant que la vitesse monte, et, sans
 * foil, chaque vague compte son départ, la mise en vitesse depuis presque
 * l'arrêt : vagues plus longues (durée, distance, plus longue vague), vagues
 * molles comptées, rame plus courte, temps de vol un peu plus long sur foil ;
 * la vitesse max ne change pas. Les virages ne sont pas dans le résumé.
 *
 * 25 (25 novembre 2026, lot 233) : en surf, le sens des vagues est estimé (ou
 * saisi dans la fiche) ; sur foil, une remontée pompée qui va contre lui quand
 * il est fiable sort des vagues et reste dans le vol, comptée pompée : nombre
 * de vagues, temps et plus longue vague baissent sur certaines sessions. Le
 * retour au pic (page seulement) se mesure jusqu'à l'entrée dans la zone du pic.
 * 26 (29 novembre 2026, lot 239) : un point exactement en (0, 0) ou hors du
 * globe est écarté à la lecture d'une trace qui a aussi de vraies positions
 * (GPX et FIT) : emprise de la carte, vignette, départ (donc lieu et nom),
 * caps et manœuvres d'une trace qui en portait changent ; une trace sans
 * aucune position valable (tapis, salle) est lue comme avant.
 * 27 (29 novembre 2026, lot 263) : à pied (traitement course), la VO2max se
 * prépare au résumé : cases FC × coût des fenêtres d'allure stable (`aerobic`)
 * et meilleurs efforts équivalent plat (`bests.d5kmFlatS`… `t20minFlatM`) ;
 * au fractionné à pied (Q79), les 6, 12 et 20 min seules et les cases des
 * seules répétitions du compteur ; rien pour un test guidé.
 * 28 (13 décembre 2026, lot 298) : faux départ du GPS écarté, dans tous les
 * calculs (`findFalseStart`) : une vitesse annoncée au tout début, très loin
 * au-dessus de celle qui suit et que les positions ne confirment pas, prend
 * celle qui suit ; distance, temps en mouvement et vitesse max des sessions
 * qui en portaient un baissent.
 * 29 (21 décembre 2026) : une seule hausse pour les corrections de calcul
 * livrées dans la même version de l'application, chacune son motif ici ; en
 * ajouter un sans augmenter tant que cette version n'est pas diffusée.
 * - Trace lue en entier : un point daté trop tard n'efface plus tout ce qui le
 *   suit (`indicesInTimeOrder`) ; distance, durée, début et fin des sessions
 *   qui en portaient un changent.
 * - Un saut de position suivi d'un recalage du GPS n'écrit plus une vitesse
 *   impossible (`runKinematics`) : vitesse max et distance baissent.
 * - En voile et en surf, la vitesse perdue par le téléphone, un 0 écrit alors
 *   que les positions avancent (le corps cache le signal GPS), est reprise des
 *   positions par suites de 30 s au plus (`recoverLostSpeeds`) : distance et
 *   temps en mouvement des sorties sur l'eau montent. En surf, une glisse que
 *   le GPS n'a presque pas mesurée ne compte pas (`minMeasuredShare`).
 * - À pied, une FC aberrante (sous 25 bpm ou au-dessus de 250, ceinture ou
 *   montre qui décroche) n'entre plus dans les cases de la VO2max (`aerobic`,
 *   `validBpm`) ; les autres sessions ne bougent pas.
 * - En surf sur foil, une vague prise compte même sans décoller, dès que le
 *   GPS a mesuré le seuil de vague (`foilWaveRuns`), et « Sup foil » a le sien
 *   (`ActivityPreset.waveThreshold`) : nombre de vagues et temps en glisse montent.
 * 30 (22 décembre 2026) : en voile, le vent retenu, le nombre et la réussite des
 * manœuvres sont calculés avec le résumé, par les fonctions de l'analyse
 * (`sailingWindAndManeuvers`), au lieu d'être recopiés de la dernière analyse
 * ouverte : ils suivent le calcul et les réglages, et une session jamais ouverte
 * les a. La part du vol pompée et la puissance moyenne, toujours posées par
 * l'analyse, portent un sceau et tombent une fois périmées (`summarySeals.ts`).
 * Les autres chiffres ne bougent pas.
 * 31 (22 décembre 2026, lots 327 et 329) : à pied, la vitesse retenue vient des
 * positions, celle que l'appareil écrit y étant en retard et fausse
 * (`positionSpeedsFrom`) : distance, temps en mouvement, vitesse max, meilleurs
 * temps et VO2max des sorties à pied changent. Vélo, voile et surf ne bougent pas.
 * 32 (24 décembre 2026, lot 337) : dénivelé (`elevationGainM`) sur une altitude
 * lissée selon sa source (`ElevationProfile.gainSmoothingS`), et repris d'après
 * l'altitude du terrain, ou le choix du GPS, arrivés par la synchronisation sans
 * que le résumé suive (`summaryToRedo`). La pente garde son lissage : les autres
 * chiffres, puissance et VO2max comprises, ne bougent pas.
 * 33 (24 décembre 2026) : une seule hausse pour les corrections de la voile
 * livrées dans la même version de l'application, chacune son motif ici.
 * - En voile sauf en bateau, une vitesse écrite trop basse alors que les
 *   positions avancent toujours est reprise des positions (`raisedSpeedsFrom`,
 *   lot 339) : distance, temps en action, vent et manœuvres changent sur les
 *   sorties qui en portaient, de 0 à 5 % de la distance.
 * - Le plafond de vitesse accordé à l'allure ne passe plus sous deux fois le
 *   seuil d'activité du profil (`minCeilingPerThreshold`, lot 339) : une sortie
 *   peu volée retrouve son vol et sa vitesse max.
 * - Le sens du vent estimé se choisit en comparant la vitesse gardée aux
 *   virements et aux empannages (`orientationScore`, lot 340) : vent, nombre et
 *   réussite des manœuvres peuvent changer sans vent saisi, bateau compris.
 * - Manœuvres enchaînées à moins de 10 s toutes comptées, 360 en deux moitiés
 *   retiré, chute après l'axe du vent toujours ratée (lot 340) : nombre et
 *   réussite, vent saisi ou non.
 * Surf, à pied et vélo ne bougent pas ; en bateau, rien que le vent et les
 * manœuvres.
 * 34 (25 décembre 2026, lot 341) : la FC du résumé et celle d'un test guidé portent
 * aussi leur plus haute valeur tenue 10 s (`heldMaxBpm`), la FC max d'une session dont
 * la FC vient de la montre ; la FC posée depuis la montre (`hrSource`) alimente les
 * tests et la VO2max comme la ceinture. Rien d'autre ne bouge.
 * 35 (25 décembre 2026, lot 358) : une série de coups de moins de 5 s est une relance, plus du pumping (`minSeriesS`) :
 * la part du vol pompée d'avant tombe jusqu'à la prochaine ouverture de l'analyse. Rien d'autre ne bouge.
 * 36 (26 décembre 2026, lot 342) : une seule hausse pour deux corrections.
 * - À pied, une position qui dérive une dizaine de secondes plus vite que la vitesse écrite ne le permet ne compte plus
 *   (`positionSpeedsFrom`, seconde garde) : vitesse max, distance et meilleurs temps des rares sorties qui en portaient.
 * - Un silence du GPS de plus de 10 s n'efface plus un meilleur effort long, tant que les trous n'en couvrent pas plus de
 *   5 % (`topMaxGapShare`) : meilleur kilomètre, 5 et 10 km, 6, 12 et 20 min, meilleures 5 min et 20 min à vélo.
 * Voile et surf ne bougent pas.
 */
export const SUMMARY_CALC_VERSION = 36;

export type SessionSource = 'enregistrement' | 'import';

/** Résumé d'une session, en unités SI. */
export interface SessionSummary {
  calcVersion: number;
  /** Instant du premier point : c'est l'identité de la session. */
  startMs: number;
  endMs: number;
  /** Distance intégrée de la vitesse retenue (règle 6). */
  distanceM: number;
  /** Temps en action au sens du support, `null` tant que le support est inconnu. */
  movingTimeS: number | null;
  /**
   * Voile : temps en mouvement, en secondes, arrêts complets ôtés au plancher
   * d'arrêt ; dénominateur du ratio de vol (ou de navigation, de planing), et
   * « Temps en mouvement » du bateau (version 19). Absent ailleurs, et des
   * fiches d'avant la version 12 (19 pour le bateau).
   */
  inMotionS?: number;
  /** Distance parcourue pendant ce temps en action (en surf, en glisse) ; absente des fiches d'avant la version 5. */
  movingDistanceM?: number | null;
  /** Dénivelé positif, `null` si la trace n'a pas assez d'altitudes. */
  elevationGainM: number | null;
  /**
   * Vitesse max : la meilleure moyenne sur 2 s (`maxSpeedWindowS`, depuis la version 13) ; si aucune fenêtre ne
   * tient (trace clairsemée, pas plus longs que `maxGapS`), la plus haute vitesse lissée, comme avant. En surf,
   * celle d'une vague (`maxWaveSpeedMs`, depuis la version 15). 0 : aucune, à ne pas montrer (surf sans vague, muscu).
   */
  maxSpeedMs: number;
  pointCount: number;
  /** Intervalle médian entre deux points : la cadence d'enregistrement. */
  samplingS: number;
  /** Voile : direction du vent retenue (saisie, sinon estimée fiable), en degrés ; absente sans vent retenu (calculée depuis la version 30). */
  windDirDeg?: number;
  /** Voile : manœuvres classées sur ce vent, celles de sens incertain comprises ; absent sans vent retenu (version 30). */
  maneuverCount?: number;
  /** Voile : réussite de leurs virements et empannages (Vmin au seuil de la session). */
  maneuverResults?: ManeuverResults;
  /** Voile : sceau de ces trois champs (`sailingSealOf`), qui trahit une version ancienne les ayant réécrits. */
  sailingSeal?: string;
  /** Surf : vagues, plus longue vague, et plus long vol sur foil (`null` sans foil ou sans vague). */
  waveCount?: number;
  longestWaveM?: number | null;
  longestFlightS?: number | null;
  /** Surf sur foil : temps total en vol (`null` sans foil). */
  flightS?: number | null;
  /** Surf : temps à l'eau en secondes, pauses et trous de trace ôtés (rame, attente, vagues) ; racine du Profil (version 21). */
  waterTimeS?: number;
  /** FC de la session, si elle en a assez (`HeartRateProfile.minCoverageS`) ; indépendante des zones du pratiquant. */
  heartRate?: SummaryHeartRate;
  /** Cadence à pied, si la session en a assez (`CadenceDetection.minCoverageS`). */
  cadence?: SummaryCadence;
  /** Test guidé de la fiche (`test`) : FC max et dernier palier tenu ; absent sans test. */
  test?: SummaryTest;
  /** Nuit du test « FC de nuit » (calcul `night-hr`, version 20) ; absente ailleurs, ou sans mesure lisible. */
  night?: SummaryNight;
  /** À pied (traitement course) : temps du meilleur kilomètre, en secondes (tops, `d1km`) ; absent s'il n'est pas couru (version 17). */
  best1kmS?: number;
  /** À vélo : vitesse des meilleures 5 min, en m/s (tops, `t5min`) ; absente si la session est plus courte (version 17). */
  best5minMs?: number;
  /** Voile sur foil, posé par l'analyse (capteurs du `.imu`) : part du vol pompée, de 0 à 1 (lot 145). Se lit par `shownAnalysisValues`. */
  pumpingShare?: number;
  /**
   * Vélo, posé par l'analyse : puissance mécanique moyenne en mouvement, en watts, d'après le poids du pratiquant (lot 145).
   * Se lit par `shownAnalysisValues`.
   */
  avgPowerW?: number;
  /** Sceau de ces deux chiffres (`summarySeals.ts`) : le calcul et les réglages dont ils sortent ; périmés, ils ne se montrent plus. */
  analysisSeal?: string;
  /** Meilleurs efforts à pied et à vélo (lot 146, version 18), pour l'onglet « niveau » des statistiques. */
  bests?: SummaryBests;
  /** À pied : cases de la VO2max d'après la FC et la vitesse (lot 263, version 27) ; absentes sans ceinture ni allure stable. */
  aerobic?: SummaryAerobic;
  /** Premier et dernier point de la trace, arrondis au mètre (lot 215, version 23) : lieu de la session ; absents sans positions. */
  start?: SummaryPoint;
  end?: SummaryPoint;
  /**
   * Empreinte des réglages qui ont produit ce résumé (`summaryOptionsKey` : seuil, allure imposée,
   * foil et seuil de vague en surf), lot 37. Une empreinte qui ne correspond plus aux réglages
   * courants rend le résumé à refaire (`isSummaryOutdated`) ; absente d'une fiche d'avant, il est
   * refait une fois. Absente aussi sans calcul ou sans positions (muscu), où elle ne sert pas.
   */
  optionsKey?: string;
  /**
   * Réglages de l'activité avec lesquels ce résumé a été calculé (Q57, lot 148) : la session les
   * garde, mêmes chiffres sur tous les appareils, tant qu'un geste dans Réglages ne les change pas.
   * Absent d'une fiche d'avant : `carriedSettings` les lit alors dans `optionsKey`, sans réécriture.
   */
  activitySettings?: SummaryActivitySettings;
}

/**
 * Réglages de l'activité portés par un résumé. `null` : aucun n'était réglé (défaut du calcul, ou
 * suggestion selon l'allure, recalculée dans les hooks, jamais figée) ; composant absent : inconnu,
 * c'est celui de l'appareil qui vaut.
 */
export interface SummaryActivitySettings {
  /** Seuil, dans l'unité du profil. */
  threshold?: number | null;
  /** Foil de l'activité ; en surf seulement, comme l'empreinte : ailleurs il ne change pas le résumé. */
  foil?: boolean | null;
}

const readActivitySettings = (raw: unknown): SummaryActivitySettings | null => {
  if (!isObject(raw)) return null;
  const { threshold, foil } = raw;
  return {
    ...(threshold === null || (isFiniteNumber(threshold) && threshold >= 0) ? { threshold } : {}),
    ...(foil === null || typeof foil === 'boolean' ? { foil } : {}),
  };
};

/** Cadence d'une session à pied dans son résumé, comme l'onglet « cadence » la mesure. */
export interface SummaryCadence {
  /** Cadence moyenne en mouvement, en pas par minute. */
  avgSpm: number;
  /** Pas comptés sur la session. */
  steps: number;
}

const readSummaryCadence = (raw: unknown): SummaryCadence | null => {
  if (!isObject(raw) || !isFiniteNumber(raw.avgSpm) || !isFiniteNumber(raw.steps)) return null;
  return { avgSpm: raw.avgSpm, steps: raw.steps };
};

/** Manœuvres réussies et manquées d'une session de voile. */
export interface ManeuverResults {
  tackSuccess: number;
  tackFail: number;
  jibeSuccess: number;
  jibeFail: number;
}

const readSummaryTest = (raw: unknown): SummaryTest | null => {
  if (!isObject(raw) || !isFiniteNumber(raw.steps)) return null;
  const test: SummaryTest = { hrMaxBpm: finiteOr(raw.hrMaxBpm, null), lastStepSpeedMs: finiteOr(raw.lastStepSpeedMs, null), steps: raw.steps };
  if (isFiniteNumber(raw.hrHeldBpm)) test.hrHeldBpm = raw.hrHeldBpm;
  // Test de VO2max (263b) : ses champs, seulement s'il les porte ; une durée d'effort illisible n'en fait pas un.
  if (isFitnessTestId(raw.protocol) && isFiniteNumber(raw.effortS)) {
    Object.assign(test, {
      protocol: raw.protocol, effortS: raw.effortS, effortM: finiteOr(raw.effortM, null), vo2: finiteOr(raw.vo2, null),
      climbM: finiteOr(raw.climbM, null), hilly: raw.hilly === true,
    });
  }
  return test;
};

/** Chiffres d'une nuit du test « FC de nuit » dans son résumé (`core/nightHeartRate.ts`). */
export interface SummaryNight {
  /** Version du protocole qui les a produits (`NIGHT_HR_TEST.version`). */
  protocol: number;
  /** FC la plus basse (moyenne sur 5 min), en bpm, et le milieu de sa fenêtre ; `null` si aucune fenêtre n'est assez mesurée. */
  lowBpm: number | null;
  lowAtMs: number | null;
  /** FC moyenne de la nuit, en bpm. */
  avgBpm: number;
  /** Sursauts de FC comptés, toutes classes. */
  surges: number;
  /** Part de la nuit couverte par des mesures lisibles, de 0 à 1. */
  coverage: number;
  /** Sursauts par classe : moins d'une minute, une à trois minutes, plus de trois minutes (protocole 2, absent avant). */
  wakes?: { movements: number; brief: number; long: number };
  /** Part de nuit calme, de 0 à 1, et indice de régularité, en bpm ; `null` sans tranche assez mesurée (protocole 2, absents avant). */
  calmShare?: number | null;
  regularityBpm?: number | null;
}

/** Compte entier positif ou nul. */
const isCount = (value: unknown): value is number => isFiniteNumber(value) && Number.isInteger(value) && value >= 0;

const readNightWakes = (raw: unknown): SummaryNight['wakes'] | null =>
  isObject(raw) && isCount(raw.movements) && isCount(raw.brief) && isCount(raw.long)
    ? { movements: raw.movements, brief: raw.brief, long: raw.long }
    : null;

const readSummaryNight = (raw: unknown): SummaryNight | null => {
  if (!isObject(raw) || !isFiniteNumber(raw.protocol) || !isFiniteNumber(raw.avgBpm) || !isFiniteNumber(raw.surges) || !isFiniteNumber(raw.coverage)) {
    return null;
  }
  const lowBpm = finiteOr(raw.lowBpm, null);
  const wakes = readNightWakes(raw.wakes);
  return {
    protocol: raw.protocol,
    lowBpm,
    lowAtMs: lowBpm === null ? null : finiteOr(raw.lowAtMs, null),
    avgBpm: raw.avgBpm,
    surges: raw.surges,
    coverage: raw.coverage,
    ...(wakes ? { wakes } : {}),
    ...('calmShare' in raw ? { calmShare: finiteOr(raw.calmShare, null) } : {}),
    ...('regularityBpm' in raw ? { regularityBpm: finiteOr(raw.regularityBpm, null) } : {}),
  };
};

const readManeuverResults = (raw: unknown): ManeuverResults | null => {
  if (!isObject(raw)) return null;
  const { tackSuccess, tackFail, jibeSuccess, jibeFail } = raw;
  const counts = [tackSuccess, tackFail, jibeSuccess, jibeFail];
  if (!counts.every((n) => isFiniteNumber(n) && Number.isInteger(n) && n >= 0)) return null;
  return { tackSuccess, tackFail, jibeSuccess, jibeFail } as ManeuverResults;
};

/**
 * Chiffres du partage contrôlés à la relecture, posés par l'analyse ou par le calcul (version 17) : hors de sa
 * plage, le champ est écarté. Meilleur kilomètre de 1 min à 1 h ; meilleures 5 min de 0,5 à 40 m/s.
 */
const SHARE_NUMBER_RANGES = {
  pumpingShare: [0, 1], windDirDeg: [0, 360], avgPowerW: [0, 3000], best1kmS: [60, 3600], best5minMs: [0.5, 40],
} as const;

/** FC d'une session dans son résumé : zones et charge s'en recalculent avec le profil du moment. */
export interface SummaryHeartRate {
  avgBpm: number;
  maxBpm: number;
  /** Plus haute FC tenue 10 s (`heldMaxBpm`), retenue à la place de `maxBpm` quand la FC vient de la montre ; absente si rien n'a tenu. */
  heldMaxBpm?: number;
  /** Temps couvert par la FC, en secondes. */
  coveredS: number;
  /** Secondes par battement (`heartRateHistogram`). */
  histogram: HeartRateHistogram;
}

const readSummaryHeartRate = (raw: unknown): SummaryHeartRate | null => {
  if (!isObject(raw) || !isObject(raw.histogram)) return null;
  const { avgBpm, maxBpm, heldMaxBpm, coveredS } = raw;
  const { fromBpm, seconds } = raw.histogram;
  if (!isFiniteNumber(avgBpm) || !isFiniteNumber(maxBpm) || !isFiniteNumber(coveredS) || !isFiniteNumber(fromBpm)) return null;
  if (!Array.isArray(seconds) || !seconds.every(isFiniteNumber)) return null;
  return { avgBpm, maxBpm, ...(isFiniteNumber(heldMaxBpm) ? { heldMaxBpm } : {}), coveredS, histogram: { fromBpm, seconds: seconds as number[] } };
};

/** Notes saisies, datées de leur dernier changement. */
export type StoredSessionNotes = SailingSessionNotes & { savedAt: number };

/**
 * Réglages d'analyse propres à la session, saisis par l'utilisateur et
 * enregistrés par lui. `null` : la valeur par défaut (vent estimé, seuil du
 * support ou suggéré par l'allure, allure déduite de la trace).
 */
export interface SessionAnalysis {
  /** Direction d'où vient le vent, en degrés, dans [0, 360). */
  windDeg: number | null;
  /**
   * Le vent saisi au poignet sur la montre, tel qu'il a été posé dans `windDeg` (lot 341) : il ne vaut que tant que
   * les deux sont égaux (`isFromWatch`), donc jamais pour un vent changé depuis, même par une version ancienne, qui
   * garde ce champ sans le lire. Ce n'est pas un réglage : le brouillon ne le porte pas. Absent : saisi dans Tracker.
   */
  windWatchDeg?: number;
  /** Seuil d'activité, dans l'unité du profil du support (nœuds en voile). */
  activeThreshold: number | null;
  /**
   * Allure de la session imposée, en m/s, pour une trace que sa propre vitesse
   * décrit mal ; voile seulement. Elle décrit la trace, pas le support : un
   * changement de support la garde.
   */
  referenceSpeedMs: number | null;
  /**
   * Bornes du dégradé de couleur de la trace, en m/s, propres à la session ;
   * `null` : celles des Réglages du support, sinon le défaut du module.
   */
  speedRange: SpeedRangeMs | null;
  /**
   * Seuil d'effort de la détection des répétitions (fractionné sans compteur),
   * en m/s ; `null` : celui tiré de la session. Il décrit la trace : un
   * changement de support le garde. Absent des fiches plus anciennes.
   */
  effortThresholdMs: number | null;
  /**
   * Support sur foil pour cette session ; `null` : celui de son activité
   * (Réglages). Il décrit le matériel du jour : un changement d'activité le
   * garde. Absent des fiches plus anciennes.
   */
  foil: boolean | null;
  /**
   * Pumping foil pour cette session (surf, point 104 ; voile sur foil, lot 22) ; `null` : celui de son
   * activité (Réglages). Absent des fiches plus anciennes.
   */
  pumping: boolean | null;
  /**
   * Seuil de vague sur foil (surf, point 97), dans l'unité du profil : au-dessus,
   * une vague est prise ; `null` : celui de l'activité ou du profil. Absent des fiches plus anciennes.
   */
  waveThreshold: number | null;
  /**
   * Sens des vagues saisi (surf) : cap vers lequel elles vont, vers la plage, en
   * degrés dans [0, 360) ; `null` : le sens estimé sur la trace. Il décrit le
   * lieu : gardé d'une activité de surf à l'autre, effacé quand la session change
   * de famille. Absent des fiches plus anciennes.
   */
  waveDirectionDeg: number | null;
  /** Le sens des vagues saisi au poignet, tel qu'il a été posé dans `waveDirectionDeg` : mêmes règles que `windWatchDeg` (lot 341). */
  waveWatchDeg?: number;
  /**
   * Poids du vélo et des bagages pour cette session, en kg (vélo, énergie) ;
   * `null` : celui de son activité (Réglages). Il décrit le matériel du jour :
   * un changement d'activité le garde. Absent des fiches plus anciennes.
   */
  bikeWeightKg: number | null;
  /**
   * Charge portée (sac, affaires) pour cette session, en kg (course, énergie) ;
   * `null` : celle de son activité (Réglages). Un changement d'activité la
   * garde. Absente des fiches plus anciennes.
   */
  loadKg: number | null;
  /**
   * Vitesses visées des séries du fractionné, indiquées après la sortie (`running/intervalTargets.ts`), en m/s ;
   * `null` : aucune. Un changement d'activité les garde. Absentes des fiches plus anciennes.
   */
  intervalTargets?: IntervalTarget[] | null;
  savedAt: number;
}

/**
 * Voies suivies par la trace, demandées à OpenStreetMap (`planning/overpass.ts`)
 * à la première ouverture de l'onglet « surface », puis gardées : elles ne se
 * recalculent pas sans réseau. Les débuts des morceaux sont des décalages en
 * millisecondes depuis `startMs`, l'instant du premier point apparié.
 */
export interface SessionSurfaces extends SurfaceRuns {
  source: 'overpass';
  /** Date ISO de la demande. */
  fetchedAt: string;
  /** Version de l'appariement (`WAY_MATCH_VERSION`) : une plus ancienne est refaite. */
  matchVersion: number;
  startMs: number;
}

/**
 * Altitude du terrain, demandée à l'IGN (`planning/ignAltimetry.ts`) à la
 * première ouverture de l'analyse course ou vélo, puis gardée. Un échantillon
 * tous les `stepM` mètres, repéré par son instant (`land/terrainElevation.ts`).
 */
export interface SessionTerrainElevation extends TerrainSamples {
  source: 'ign';
  /** Modèle demandé (`IGN_RESOURCE`). */
  resource: string;
  /** Version de l'échantillonnage (`TERRAIN_ELEVATION_VERSION`) : une plus ancienne est redemandée. */
  version: number;
  /** Pas des échantillons, en mètres : un autre pas réglé est redemandé. */
  stepM: number;
  /** Date ISO de la demande. */
  fetchedAt: string;
}

/**
 * Sauts d'une session (voile, course, vélo), mesurés par les capteurs du téléphone
 * (`core/jumps.ts`) : calculés depuis le `.imu` rangé à côté du GPX à
 * l'ouverture de l'analyse, puis gardés, puisqu'ils ne se tirent pas du GPX.
 */
export interface SessionJumps {
  /** Version du calcul (`JUMPS_CALC_VERSION`) : une plus ancienne est refaite si le `.imu` est là. */
  version: number;
  /** Date ISO du calcul. */
  computedAt: string;
  /**
   * Vols assez longs et assez hauts pour être rangés, dans l'ordre du temps ;
   * la hauteur minimale de l'activité et le seuil d'activité ne filtrent
   * qu'à l'affichage.
   */
  jumps: SessionJump[];
  /**
   * `false` : la capture ne mesurait pas les sauts (cadence à pied seule,
   * `setup.jumps` de son en-tête) ; la session n'a pas d'onglet « sauts ».
   */
  measured?: false;
}

export interface SessionRecord {
  format: typeof RECORD_FORMAT;
  version: number;
  /** Nom du GPX, dans le même dossier. */
  gpx: string;
  /**
   * Calcul de la session (la base de son activité), `null` pour un GPX dont on
   * n'a pas su le deviner : il choisit le module et le résumé.
   */
  sport: SportType | null;
  /**
   * Activité choisie par l'utilisateur (`core/activities.ts`), `null` si
   * aucune : la session va alors à la première activité de son calcul
   * (`sessionActivity`). Absent des fiches d'avant les activités.
   */
  activityId: string | null;
  source: SessionSource;
  /** Instant d'entrée dans la mémoire, au format ISO. */
  addedAt: string;
  /** Nom de la trace lu dans le GPX. */
  title: string | null;
  /**
   * Nom donné par l'utilisateur, `null` s'il n'en a pas donné. Le GPX et la
   * fiche gardent leur nom de fichier. Absent des fiches plus anciennes.
   */
  name: string | null;
  summary: SessionSummary;
  notes: StoredSessionNotes | null;
  /** Absent des fiches écrites avant son introduction : lu comme `null`. */
  analysis: SessionAnalysis | null;
  /** Absent tant que l'onglet « surface » n'a rien trouvé, ou si la fiche en porte de mal formées. */
  surfaces?: SessionSurfaces;
  /** Absent tant que l'IGN n'a pas répondu, ou si la fiche en porte une mal formée. */
  terrainElevation?: SessionTerrainElevation;
  /** `'gps'` : l'utilisateur garde l'altitude du GPS ; absent : celle de l'IGN (course et vélo). */
  elevationSource?: 'gps';
  /** Fond de carte de cette session (plan ou satellite), changé tout de suite ; absent : celui de la famille (Réglages de l'appareil). */
  mapBase?: MapBase;
  /**
   * Séances du compteur faites pendant l'enregistrement (fractionné, §10,
   * point 89), datées par l'horloge du téléphone : elles ne se tirent pas du
   * GPX. Absent sans compteur, ou si la fiche en porte de mal formées.
   */
  intervals?: IntervalSeries[];
  /** Sauts mesurés (voile, course, vélo) ; absent sans `.imu`, avant leur calcul, ou si la fiche en porte de mal formés. */
  jumps?: SessionJumps;
  /**
   * Repères posés par le bouton « Note » pendant l'enregistrement, nommés ou
   * supprimés dans l'analyse ; dans l'ordre du temps. Absent sans repère.
   */
  marks?: SessionMark[];
  /**
   * Test guidé fait pendant l'enregistrement (Entraînement › Tests) : phases,
   * paliers et signaux, en heure des positions. Absent sans test, ou mal formé.
   */
  test?: SessionTest;
  /**
   * Lieu de la session (lot 215), cherché en fond ou corrigé par « Renommer » ;
   * il donne le nom calculé tant qu'aucun nom n'est saisi. Absent avant la
   * recherche, sans positions, ou si la fiche en porte un mal formé.
   */
  place?: SessionPlace;
  /**
   * D'où vient la FC de la session quand ce n'est pas de son GPX (lot 296) : la montre, posée par le programme Windows
   * quand la ceinture n'a presque rien donné. Absent : la FC du GPX. Une version ancienne le garde sans le lire.
   */
  hrSource?: SessionHrSource;
  /** Mesures de la montre qui vont avec `hrSource` (`core/watchHeartRate.ts`), lourdes ; l'un sans l'autre ne vaut rien. */
  watchHr?: WatchHeartRate;
  /**
   * Appareil qui a donné la FC du GPX (lot 341) : marqué dans Réglages au moment de l'enregistrement, ou reconnu d'après
   * la trace de la montre. Absent : non dit, la FC garde son calcul d'avant. `hrSource`, présent, l'emporte (`heartOriginOf`).
   */
  hrDevice?: HeartDevice;
  /**
   * Précision de la vitesse du GPS, point par point (lot 338), lourde : enregistrement de voile seulement, elle ne se
   * tire pas du GPX. Absente sans elle, ou mal formée. Une version ancienne la garde sans la lire.
   */
  speedAccuracy?: SpeedAccuracy;
  /**
   * Instant (ms, horloge de l'appareil) de la dernière saisie de chaque chemin de la fiche (`name`, `notes.comment` :
   * `RecordEdits`), posé à chaque changement (`withEditTimes`). La synchronisation y lit, pour un même champ changé
   * des deux côtés, la version écrite en dernier (`mergeSyncRecords`). Absent : aucune saisie datée (fiche d'avant
   * le lot 242-3, ou jamais changée).
   */
  editedAt?: RecordEditTimes;
}

/** Instant (ms) de la dernière saisie par chemin de fiche (`SessionRecord.editedAt`). */
export type RecordEditTimes = Readonly<Record<string, number>>;

/** Instants de saisie relus, les entrées mal formées écartées ; `null` s'il n'en reste aucune. */
const readEditTimes = (raw: unknown): RecordEditTimes | null => {
  if (!isObject(raw)) return null;
  const entries = Object.entries(raw).filter((e): e is [string, number] => e[0] !== '' && isFiniteNumber(e[1]) && e[1] >= 0);
  return entries.length > 0 ? Object.fromEntries(entries) : null;
};


// --- Meilleurs efforts du résumé (lot 146) ---

/**
 * Meilleurs efforts d'une session à pied ou à vélo, tirés des tops (`computeTopSegments`, distance retenue,
 * règle 6). Un champ manque quand la session est trop courte pour lui.
 */
export interface SummaryBests {
  /** Meilleur 5 km, en secondes. */
  d5kmS?: number;
  /** Meilleur 10 km, en secondes. */
  d10kmS?: number;
  /** Vélo : meilleure puissance mécanique moyenne estimée sur 20 min, en W (modèle du vélo, `cycling/energy.ts`). */
  p20minW?: number;
  /**
   * Vélo : poids du pratiquant avec lequel la puissance a été cherchée, en kg ; absent si le poids n'était pas
   * renseigné au moment du résumé (rien n'est alors estimé, et le résumé est refait une fois le poids connu).
   */
  powerRiderKg?: number;
  /** À pied, équivalent plat (lot 263, chaque mètre compté au coût de sa pente, Minetti) : meilleur 5 km, en secondes. */
  d5kmFlatS?: number;
  /** À pied, équivalent plat : meilleur 10 km, en secondes. */
  d10kmFlatS?: number;
  /** À pied, équivalent plat : mètres des meilleures 6 min. */
  t6minFlatM?: number;
  /** À pied, équivalent plat : mètres des meilleures 12 min. */
  t12minFlatM?: number;
  /** À pied, équivalent plat : mètres des meilleures 20 min. */
  t20minFlatM?: number;
}

/**
 * VO2max d'après la FC et la vitesse, préparée au résumé (lot 263, `library/vo2Summary.ts`) : par tranche de FC
 * (borne basse, tranches de `VO2_RULES.binBpm`), le coût moyen des fenêtres d'allure stable en ml/kg/min (Daniels,
 * à la vitesse équivalent plat) et leur temps en secondes. Rien du pratiquant : FC max et de repos à la lecture.
 */
export interface SummaryAerobic {
  bins: [bpm: number, costMlKgMin: number, seconds: number][];
}

const inBounds = (value: unknown, bounds: { min: number; max: number }): value is number =>
  isFiniteNumber(value) && value >= bounds.min && value <= bounds.max;

/** Cases relues : une case abîmée ou invraisemblable est oubliée ; aucune : `null`. */
const readSummaryAerobic = (raw: unknown): SummaryAerobic | null => {
  if (!isObject(raw) || !Array.isArray(raw.bins)) return null;
  const { bpm, costMlKgMin, seconds } = SUMMARY_AEROBIC_BOUNDS;
  const bins = raw.bins.filter((b): b is [number, number, number] =>
    Array.isArray(b) && b.length === 3 && inBounds(b[0], bpm) && inBounds(b[1], costMlKgMin) && inBounds(b[2], seconds)
  ).map(([b, c, t]) => [b, c, t] as [number, number, number]);
  return bins.length > 0 ? { bins } : null;
};

const readSummaryBests = (raw: unknown): SummaryBests | null => {
  if (!isObject(raw)) return null;
  const bests: SummaryBests = {};
  for (const key of Object.keys(SUMMARY_BESTS_BOUNDS) as (keyof typeof SUMMARY_BESTS_BOUNDS)[]) {
    const value = raw[key];
    const { min, max } = SUMMARY_BESTS_BOUNDS[key];
    if (isFiniteNumber(value) && value >= min && value <= max) bests[key] = value;
  }
  return Object.keys(bests).length > 0 ? bests : null;
};

const readSummary = (raw: unknown): SessionSummary | null => {
  if (!isObject(raw)) return null;
  const { calcVersion, startMs, endMs, distanceM, maxSpeedMs, pointCount, samplingS } = raw;
  if (
    !isFiniteNumber(calcVersion) ||
    !isFiniteNumber(startMs) ||
    !isFiniteNumber(endMs) ||
    !isFiniteNumber(distanceM) ||
    !isFiniteNumber(maxSpeedMs) ||
    !isFiniteNumber(pointCount) ||
    !isFiniteNumber(samplingS)
  ) {
    return null;
  }
  const summary: SessionSummary = {
    ...raw,
    calcVersion,
    startMs,
    endMs,
    distanceM,
    movingTimeS: isFiniteNumber(raw.movingTimeS) ? raw.movingTimeS : null,
    elevationGainM: isFiniteNumber(raw.elevationGainM) ? raw.elevationGainM : null,
    maxSpeedMs,
    pointCount,
    samplingS,
  };
  if (!isFiniteNumber(raw.maneuverCount)) delete summary.maneuverCount;
  if (!isFiniteNumber(raw.inMotionS) || raw.inMotionS < 0) delete summary.inMotionS;
  const maneuverResults = readManeuverResults(raw.maneuverResults);
  if (maneuverResults) summary.maneuverResults = maneuverResults;
  else delete summary.maneuverResults;
  if ('movingDistanceM' in raw) summary.movingDistanceM = isFiniteNumber(raw.movingDistanceM) ? raw.movingDistanceM : null;
  if ('flightS' in raw) summary.flightS = isFiniteNumber(raw.flightS) ? raw.flightS : null;
  if (!isFiniteNumber(raw.waterTimeS) || raw.waterTimeS < 0) delete summary.waterTimeS;
  if (!isFiniteNumber(raw.waveCount)) delete summary.waveCount;
  if ('longestWaveM' in raw) summary.longestWaveM = isFiniteNumber(raw.longestWaveM) ? raw.longestWaveM : null;
  if ('longestFlightS' in raw) summary.longestFlightS = isFiniteNumber(raw.longestFlightS) ? raw.longestFlightS : null;
  const heartRate = readSummaryHeartRate(raw.heartRate);
  if (heartRate) summary.heartRate = heartRate;
  else delete summary.heartRate;
  const cadence = readSummaryCadence(raw.cadence);
  if (cadence) summary.cadence = cadence;
  else delete summary.cadence;
  const test = readSummaryTest(raw.test);
  if (test) summary.test = test;
  else delete summary.test;
  const night = readSummaryNight(raw.night);
  if (night) summary.night = night;
  else delete summary.night;
  for (const [field, [min, max]] of Object.entries(SHARE_NUMBER_RANGES) as [keyof typeof SHARE_NUMBER_RANGES, readonly [number, number]][]) {
    const value = raw[field];
    if (!isFiniteNumber(value) || value < min || value > max) delete summary[field];
  }
  const bests = readSummaryBests(raw.bests);
  if (bests) summary.bests = bests;
  else delete summary.bests;
  const aerobic = readSummaryAerobic(raw.aerobic);
  if (aerobic) summary.aerobic = aerobic;
  else delete summary.aerobic;
  for (const field of ['start', 'end'] as const) {
    const point = readSummaryPoint(raw[field]);
    if (point) summary[field] = point;
    else delete summary[field];
  }
  for (const field of ['optionsKey', 'sailingSeal', 'analysisSeal'] as const) if (typeof raw[field] !== 'string') delete summary[field];
  const activitySettings = readActivitySettings(raw.activitySettings);
  if (activitySettings) summary.activitySettings = activitySettings;
  else delete summary.activitySettings;
  return summary;
};

/** Matériel enregistré relu : les entrées sans identifiant ou sans nom sont écartées ; aucune : `null`. */
export const readGear = (raw: unknown): GearChoice[] | null => {
  if (!Array.isArray(raw)) return null;
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  const gear = raw.flatMap((entry): GearChoice[] => {
    if (!isObject(entry)) return [];
    const choice = { groupId: text(entry.groupId), groupName: text(entry.groupName), itemId: text(entry.itemId), itemName: text(entry.itemName) };
    return choice.groupId !== '' && choice.itemId !== '' && choice.itemName.trim() !== '' ? [choice] : [];
  });
  return gear.length > 0 ? gear : null;
};

/** Notes relues, champ par champ : un champ absent ou mal formé reprend sa valeur vide. */
export const readNotes = (raw: unknown): StoredSessionNotes | null => {
  if (!isObject(raw)) return null;
  const text = (key: 'foil' | 'mast' | 'wing' | 'gear1' | 'gear2' | 'conditions' | 'comment') =>
    typeof raw[key] === 'string' ? (raw[key] as string) : EMPTY_NOTES[key];
  const rating = raw.rating;
  return {
    ...raw,
    foil: text('foil'),
    mast: text('mast'),
    wing: text('wing'),
    gear1: text('gear1'),
    gear2: text('gear2'),
    conditions: text('conditions'),
    gear: readGear(raw.gear),
    comment: text('comment'),
    windLevel: typeof raw.windLevel === 'string' ? (raw.windLevel as SailingSessionNotes['windLevel']) : null,
    waterState: typeof raw.waterState === 'string' ? (raw.waterState as SailingSessionNotes['waterState']) : null,
    rating: rating === 1 || rating === 2 || rating === 3 || rating === 4 || rating === 5 ? rating : null,
    savedAt: isFiniteNumber(raw.savedAt) ? raw.savedAt : 0,
  };
};

/** Nom de session saisi ou relu : rogné, `null` s'il est vide ou n'est pas un texte. */
export const readSessionName = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  return name === '' ? null : name;
};

/** Bornes de couleur relues : `null` si elles sont mal formées ou vides. */
const readSpeedRange = (raw: unknown): SpeedRangeMs | null =>
  isObject(raw) && isValidSpeedRange(raw) ? { minMs: raw.minMs, maxMs: raw.maxMs } : null;

/** Mêmes bornes de couleur, par leurs valeurs : une fiche relue en donne une copie. */
const sameRange = (a: SpeedRangeMs | null, b: SpeedRangeMs | null): boolean =>
  a === b || (a !== null && b !== null && a.minMs === b.minMs && a.maxMs === b.maxMs);

/** Directions qui se saisissent aussi au poignet, et le champ qui garde celle de la montre (lot 341). */
export const WATCH_DIRECTIONS = { windDeg: 'windWatchDeg', waveDirectionDeg: 'waveWatchDeg' } as const satisfies Partial<Record<keyof SessionAnalysis, keyof SessionAnalysis>>;

export type WatchDirectionKey = keyof typeof WATCH_DIRECTIONS;

/** Champ qui dit une direction « de la montre ». */
type WatchOriginKey = (typeof WATCH_DIRECTIONS)[WatchDirectionKey];

export const WATCH_DIRECTION_KEYS = Object.keys(WATCH_DIRECTIONS) as WatchDirectionKey[];

/** Réglage d'analyse saisi par l'utilisateur : tous les champs de `SessionAnalysis`, hors sa date et l'origine des directions. */
export type AnalysisKey = Exclude<keyof SessionAnalysis, 'savedAt' | WatchOriginKey>;

/** Réglages d'analyse saisis seuls, sans leur date. */
export type AnalysisValues = Pick<SessionAnalysis, AnalysisKey>;

/** Partie de l'écran où se saisit un réglage d'analyse, celle qu'annonce le brouillon (`library/sessionEdits.ts`). */
export type AnalysisPart = 'vent' | 'seuil' | 'allure' | 'couleurs' | 'effort' | 'foil' | 'pumping' | 'vague' | 'sensVagues' | 'charge' | 'visee';

/**
 * Un réglage d'analyse : sa partie à l'écran ; sa lecture depuis le JSON de
 * la fiche, une valeur mal formée revenant au défaut (`null`) ; son égalité
 * (`===` par défaut) ; sa mise en forme à l'écriture (telle quelle par défaut).
 */
export interface AnalysisField<K extends AnalysisKey> {
  part: AnalysisPart;
  read(raw: unknown): AnalysisValues[K];
  same?(a: AnalysisValues[K], b: AnalysisValues[K]): boolean;
  write?(value: AnalysisValues[K]): AnalysisValues[K];
}

/**
 * Table des réglages d'analyse, la seule place de leurs champs : lecture de la
 * fiche (`readAnalysis`), brouillon et écriture (`library/sessionEdits.ts`)
 * s'en déduisent. Un champ ajouté à `SessionAnalysis` sans sa ligne ici est
 * refusé par le compilateur. L'ordre est celui de l'écran et de la fiche.
 */
export const ANALYSIS_FIELDS: { readonly [K in AnalysisKey]: AnalysisField<K> } = {
  windDeg: {
    part: 'vent',
    read: (raw) => (isFiniteNumber(raw) ? normalizeDeg(raw) : null),
    write: (value) => (value === null ? null : normalizeDeg(value)),
  },
  activeThreshold: { part: 'seuil', read: (raw) => (isFiniteNumber(raw) && raw >= 0 ? raw : null) },
  referenceSpeedMs: { part: 'allure', read: (raw) => (isFiniteNumber(raw) && raw > 0 ? raw : null) },
  speedRange: { part: 'couleurs', read: (raw) => readSpeedRange(raw), same: sameRange },
  effortThresholdMs: { part: 'effort', read: (raw) => (isFiniteNumber(raw) && raw > 0 ? raw : null) },
  foil: { part: 'foil', read: (raw) => (typeof raw === 'boolean' ? raw : null) },
  pumping: { part: 'pumping', read: (raw) => (typeof raw === 'boolean' ? raw : null) },
  waveThreshold: { part: 'vague', read: (raw) => (isFiniteNumber(raw) && raw > 0 ? raw : null) },
  waveDirectionDeg: {
    part: 'sensVagues',
    read: (raw) => (isFiniteNumber(raw) ? normalizeDeg(raw) : null),
    write: (value) => (value === null ? null : normalizeDeg(value)),
  },
  bikeWeightKg: { part: 'charge', read: (raw) => (isValidBikeWeight(raw) ? raw : null) },
  loadKg: { part: 'charge', read: (raw) => (isValidCarriedLoad(raw) ? raw : null) },
  intervalTargets: { part: 'visee', read: readIntervalTargets, same: sameIntervalTargets },
};

/** Les clés de `ANALYSIS_FIELDS`, dans leur ordre. */
export const ANALYSIS_KEYS = Object.keys(ANALYSIS_FIELDS) as AnalysisKey[];

const setValue = <K extends AnalysisKey>(out: Partial<AnalysisValues>, key: K, value: AnalysisValues[K]): void => {
  out[key] = value;
};

/** Réglages tirés champ par champ de `value`, dans l'ordre de la table. */
export const mapAnalysis = (value: <K extends AnalysisKey>(key: K) => AnalysisValues[K]): AnalysisValues => {
  const out: Partial<AnalysisValues> = {};
  for (const key of ANALYSIS_KEYS) setValue(out, key, value(key));
  return out as AnalysisValues;
};

/** Réglages d'analyse relus, champ par champ : une valeur mal formée revient au défaut. */
export const readAnalysis = (raw: unknown): SessionAnalysis | null => {
  if (!isObject(raw)) return null;
  return {
    ...raw,
    ...mapAnalysis((key) => ANALYSIS_FIELDS[key].read(raw[key])),
    savedAt: isFiniteNumber(raw.savedAt) ? raw.savedAt : 0,
  };
};

/** Vrai si la direction saisie `deg` (celle de la fiche, ou du brouillon fait sur elle) vient de la montre (`WATCH_DIRECTIONS`). */
export const isFromWatch = (
  analysis: Pick<SessionAnalysis, WatchOriginKey> | null | undefined, key: WatchDirectionKey, deg: number | null | undefined,
): boolean => deg !== null && deg !== undefined && analysis?.[WATCH_DIRECTIONS[key]] === deg;

/** Réglages dont l'origine « montre » part avec la direction qu'elle décrivait, changée ou retirée ; les mêmes si elle vaut encore. */
export const withOwnWatchOrigins = (analysis: SessionAnalysis): SessionAnalysis => {
  const stale = WATCH_DIRECTION_KEYS.filter((key) => analysis[WATCH_DIRECTIONS[key]] !== undefined && !isFromWatch(analysis, key, analysis[key]));
  if (stale.length === 0) return analysis;
  const own = { ...analysis };
  for (const key of stale) delete own[WATCH_DIRECTIONS[key]];
  return own;
};

/** Voies relues, `null` si elles sont mal formées. */
export const readSessionSurfaces = (raw: unknown): SessionSurfaces | null => {
  if (!isObject(raw) || raw.source !== 'overpass' || typeof raw.fetchedAt !== 'string') return null;
  if (!isFiniteNumber(raw.matchVersion) || !isFiniteNumber(raw.startMs)) return null;
  const runs = readSurfaceRuns(raw, Number.MAX_SAFE_INTEGER);
  return runs ? { ...raw, ...runs, source: 'overpass', fetchedAt: raw.fetchedAt, matchVersion: raw.matchVersion, startMs: raw.startMs } : null;
};

/**
 * Altitude du terrain relue, `null` si elle est mal formée : instants entiers,
 * strictement croissants depuis 0, autant d'altitudes que d'instants.
 */
export const readTerrainElevation = (raw: unknown): SessionTerrainElevation | null => {
  if (!isObject(raw) || raw.source !== 'ign' || typeof raw.resource !== 'string' || typeof raw.fetchedAt !== 'string') return null;
  if (!isFiniteNumber(raw.version) || !isFiniteNumber(raw.stepM) || raw.stepM <= 0 || !isFiniteNumber(raw.startMs)) return null;
  const { t, z } = raw;
  if (!Array.isArray(t) || !Array.isArray(z) || t.length === 0 || t.length !== z.length) return null;
  for (let i = 0; i < t.length; i++) {
    const ti: unknown = t[i];
    if (!Number.isInteger(ti) || (i === 0 ? ti !== 0 : (ti as number) <= (t[i - 1] as number))) return null;
    if (z[i] !== null && !isFiniteNumber(z[i])) return null;
  }
  return {
    ...raw,
    source: 'ign',
    resource: raw.resource,
    version: raw.version,
    stepM: raw.stepM,
    fetchedAt: raw.fetchedAt,
    startMs: raw.startMs,
    t: t as number[],
    z: z as (number | null)[],
  };
};

const isJumpDoubt = (value: unknown): value is JumpDoubt => (JUMP_DOUBTS as readonly unknown[]).includes(value);

/** Un saut relu, `null` s'il est mal formé. */
const readSessionJump = (raw: unknown): SessionJump | null => {
  if (!isObject(raw)) return null;
  const { takeoffMs, landingMs, flightS, heightM, takeoffVerticalMs, speedMs, lengthM, doubts, curve } = raw;
  if (![takeoffMs, landingMs, flightS, heightM, takeoffVerticalMs].every(isFiniteNumber)) return null;
  if ((speedMs !== null && !isFiniteNumber(speedMs)) || (lengthM !== null && !isFiniteNumber(lengthM))) return null;
  if (!Array.isArray(doubts) || !doubts.every(isJumpDoubt)) return null;
  if (!isObject(curve) || !isFiniteNumber(curve.stepS) || curve.stepS <= 0 || !isFiniteNumber(curve.startS)) return null;
  if (!Array.isArray(curve.heightsM) || !curve.heightsM.every(isFiniteNumber)) return null;
  return {
    takeoffMs: takeoffMs as number,
    landingMs: landingMs as number,
    flightS: flightS as number,
    heightM: heightM as number,
    takeoffVerticalMs: takeoffVerticalMs as number,
    speedMs: speedMs as number | null,
    lengthM: lengthM as number | null,
    doubts,
    curve: { stepS: curve.stepS, startS: curve.startS, heightsM: curve.heightsM },
  };
};

/** Sauts relus, `null` s'ils sont mal formés : ils seront refaits depuis le `.imu`. */
export const readSessionJumps = (raw: unknown): SessionJumps | null => {
  if (!isObject(raw) || !isFiniteNumber(raw.version) || typeof raw.computedAt !== 'string' || !Array.isArray(raw.jumps)) return null;
  const jumps = raw.jumps.map(readSessionJump);
  if (jumps.some((j) => j === null)) return null;
  return { version: raw.version, computedAt: raw.computedAt, jumps: jumps as SessionJump[], ...(raw.measured === false ? { measured: false as const } : {}) };
};

/** Précision de la vitesse relue, `null` si elle est mal formée ou d'une version inconnue : son brut est alors gardé. */
export const readSpeedAccuracy = (raw: unknown): SpeedAccuracy | null => {
  if (!isObject(raw) || raw.version !== 1 || !Array.isArray(raw.cms) || raw.cms.length === 0) return null;
  if (!raw.cms.every((value: unknown) => Number.isInteger(value) && (value as number) >= -1)) return null;
  return { ...raw, version: 1, cms: raw.cms as number[] };
};

/**
 * Fiche relue sans son résumé, mal formé (un `NaN` écrit `null`, une retouche
 * à la main) : il se refait depuis le GPX, et le reste (nom, notes, réglages)
 * est gardé.
 */
export type RecordWithoutSummary = Omit<SessionRecord, 'summary'> & { summary: SessionSummary | null };

/**
 * Champ connu de la fiche que la lecture n'a pas su rendre tel quel (forme
 * nouvelle écrite par une version plus récente, valeur hors des bornes) :
 * `raw` est le texte du disque, relu en JSON, `read` ce que la lecture en a
 * fait (`undefined` : champ écarté).
 */
export interface UnreadableField {
  raw: unknown;
  read: unknown;
}

/**
 * Champs illisibles d'une fiche, par chemin : `surfaces` au premier niveau,
 * `summary.heartRate` ou `analysis.windDeg` dans un objet. Gardés hors de la
 * fiche (le cache allégé la recopie champ à champ), et rendus par
 * `serializeRecord` tant que la valeur n'a pas changé depuis la lecture : une
 * version plus ancienne qui renomme une session ne perd rien de ce qu'une plus
 * récente y avait rangé.
 */
export type RecordUnreadable = Readonly<Record<string, UnreadableField>>;

/** Champs de premier niveau dont la lecture peut perdre quelque chose. */
const GUARDED_FIELDS = [
  'sport', 'activityId', 'source', 'addedAt', 'title', 'name', 'surfaces', 'terrainElevation', 'elevationSource', 'mapBase', 'intervals', 'jumps', 'marks', 'test',
  'place', 'hrSource', 'watchHr', 'hrDevice', 'speedAccuracy',
] as const;
/** Objets relus champ par champ : un champ illisible y est gardé seul ; l'objet entier s'il est illisible (sauf le résumé, refait depuis le GPX). */
const GUARDED_OBJECTS = ['summary', 'analysis', 'notes'] as const;

/** Tri des clés, pour comparer deux valeurs JSON sans dépendre de l'ordre de leurs champs. */
const sortedJson = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sortedJson)
    : isObject(value)
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortedJson(value[key])]))
      : value;

/** Vrai si les deux valeurs s'écrivent pareil en JSON, à l'ordre des champs près (`undefined` : absent). */
export const sameJson = (a: unknown, b: unknown): boolean => {
  const textA = JSON.stringify(a);
  const textB = JSON.stringify(b);
  if (textA === undefined || textB === undefined) return textA === textB;
  return textA === textB || JSON.stringify(sortedJson(JSON.parse(textA))) === JSON.stringify(sortedJson(JSON.parse(textB)));
};

/** Champs illisibles d'une fiche relue (`parts`), d'après son JSON brut (`raw`). */
const unreadableFields = (raw: Record<string, unknown>, parts: RecordWithoutSummary): RecordUnreadable => {
  const lost: Record<string, UnreadableField> = {};
  const read: Record<string, unknown> = parts;
  for (const key of GUARDED_FIELDS) {
    if (raw[key] !== undefined && !sameJson(read[key], raw[key])) lost[key] = { raw: raw[key], read: read[key] };
  }
  for (const key of GUARDED_OBJECTS) {
    const rawObject = raw[key];
    const readObject = read[key];
    if (rawObject === undefined || rawObject === null) continue;
    if (!isObject(readObject)) {
      // Résumé illisible : refait depuis le GPX, sans garder son brut (DECISIONS §8).
      if (key !== 'summary') lost[key] = { raw: rawObject, read: readObject };
      continue;
    }
    if (!isObject(rawObject)) continue;
    for (const [field, value] of Object.entries(rawObject)) {
      if (value !== undefined && !sameJson(readObject[field], value)) lost[`${key}.${field}`] = { raw: value, read: readObject[field] };
    }
  }
  return lost;
};

/** Fiche lue, et ses champs illisibles (`RecordUnreadable`), à rendre à l'écriture. */
export interface ParsedRecord {
  parts: RecordWithoutSummary;
  unreadable: RecordUnreadable;
}

/**
 * Lit une fiche, résumé compris s'il est lisible. Rend `null` si le texte
 * n'est pas une fiche : JSON mal formé, autre format, GPX non nommé. Les
 * champs absents, ceux qu'une ancienne version ignorait, restent nuls ; les
 * champs inconnus sont gardés tels quels ; les champs connus illisibles sont
 * rendus à part, bruts (`unreadable`).
 */
export const parseRecordWithRaw = (text: string): ParsedRecord | null => {
  const raw = parseJson(text);
  const parts = readRecordParts(raw);
  return parts && isObject(raw) ? { parts, unreadable: unreadableFields(raw, parts) } : null;
};

/** Lit une fiche, résumé compris s'il est lisible (`parseRecordWithRaw`, sans les champs illisibles). */
export const parseRecordParts = (text: string): RecordWithoutSummary | null => parseRecordWithRaw(text)?.parts ?? null;

const readRecordParts = (raw: unknown): RecordWithoutSummary | null => {
  if (!isObject(raw) || raw.format !== RECORD_FORMAT || !isFiniteNumber(raw.version)) return null;
  if (typeof raw.gpx !== 'string' || raw.gpx === '') return null;
  const summary = readSummary(raw.summary);
  const { surfaces: rawSurfaces, terrainElevation: rawTerrain, elevationSource: rawSource, mapBase: rawMapBase, intervals: rawIntervals, jumps: rawJumps, marks: rawMarks, test: rawTest, place: rawPlace, hrSource: rawHrSource, watchHr: rawWatchHr, hrDevice: rawHrDevice, speedAccuracy: rawSpeedAccuracy, editedAt: rawEditedAt, ...rest } = raw;
  const surfaces = readSessionSurfaces(rawSurfaces);
  const terrainElevation = readTerrainElevation(rawTerrain);
  const intervals = readIntervalSeries(rawIntervals);
  const jumps = readSessionJumps(rawJumps);
  const marks = readSessionMarks(rawMarks);
  const test = readSessionTest(rawTest);
  const place = readSessionPlace(rawPlace);
  const hrSource = readHrSource(rawHrSource);
  const watchHr = readWatchHeartRate(rawWatchHr);
  const hrDevice = readHeartDevice(rawHrDevice);
  const speedAccuracy = readSpeedAccuracy(rawSpeedAccuracy);
  const editedAt = readEditTimes(rawEditedAt);
  return {
    ...rest,
    format: RECORD_FORMAT,
    version: raw.version,
    gpx: raw.gpx,
    sport: isSportType(raw.sport) ? raw.sport : null,
    activityId: typeof raw.activityId === 'string' && raw.activityId !== '' ? raw.activityId : null,
    source: raw.source === 'enregistrement' ? 'enregistrement' : 'import',
    // Sans date d'entrée : celle de la trace, sinon maintenant, puisqu'elle entre dans la mémoire.
    addedAt: typeof raw.addedAt === 'string' ? raw.addedAt : new Date(summary?.startMs ?? Date.now()).toISOString(),
    title: typeof raw.title === 'string' ? raw.title : null,
    name: readSessionName(raw.name),
    summary,
    notes: readNotes(raw.notes),
    analysis: readAnalysis(raw.analysis),
    ...(surfaces ? { surfaces } : {}),
    ...(terrainElevation ? { terrainElevation } : {}),
    ...(rawSource === 'gps' ? { elevationSource: 'gps' as const } : {}),
    ...(isMapBase(rawMapBase) ? { mapBase: rawMapBase } : {}),
    ...(intervals ? { intervals } : {}),
    ...(jumps ? { jumps } : {}),
    ...(marks ? { marks } : {}),
    ...(test ? { test } : {}),
    ...(place ? { place } : {}),
    ...(hrSource ? { hrSource } : {}),
    ...(watchHr ? { watchHr } : {}),
    ...(hrDevice ? { hrDevice } : {}),
    ...(speedAccuracy ? { speedAccuracy } : {}),
    ...(editedAt ? { editedAt } : {}),
  };
};

/** Lit une fiche, `null` si elle n'est pas lisible ou si son résumé ne l'est pas (`parseRecordParts`). */
export const parseRecord = (text: string): SessionRecord | null => {
  const parts = parseRecordParts(text);
  return parts?.summary ? { ...parts, summary: parts.summary } : null;
};

/**
 * Fiche à écrire, champs illisibles à la lecture (`unreadable`) rendus bruts
 * là où la valeur n'a pas changé depuis : une valeur neuve l'emporte.
 */
const withUnreadable = (record: SessionRecord, unreadable: RecordUnreadable): Record<string, unknown> => {
  const out: Record<string, unknown> = { ...record };
  for (const [path, { raw, read }] of Object.entries(unreadable)) {
    const dot = path.indexOf('.');
    if (dot < 0) {
      if (sameJson(out[path], read)) out[path] = raw;
      continue;
    }
    const key = path.slice(0, dot);
    const field = path.slice(dot + 1);
    const parent = out[key];
    if (isObject(parent) && sameJson(parent[field], read)) out[key] = { ...parent, [field]: raw };
  }
  return out;
};

/**
 * Texte de la fiche, indenté pour rester lisible dans un éditeur, tableaux de
 * nombres sur une ligne (`stringifyJson`). `unreadable` : champs illisibles à
 * sa lecture (`parseRecordWithRaw`), réécrits tels quels s'ils n'ont pas
 * changé depuis.
 */
export const serializeRecord = (record: SessionRecord, unreadable?: RecordUnreadable): string => {
  const out = unreadable && Object.keys(unreadable).length > 0 ? withUnreadable(record, unreadable) : record;
  return `${stringifyJson(out)}\n`;
};

/** Faux pour une fiche écrite par une version plus récente : on la lit sans jamais la réécrire. */
export const isWritableRecord = (record: Pick<SessionRecord, 'version'>): boolean => record.version <= RECORD_VERSION;

/** Éléments de l'empreinte `optionsKey` lue, `null` si elle n'en est pas une. */
const readOptionsKey = (key: string | undefined): unknown[] | null => {
  if (key === undefined) return null;
  const parsed = parseJson(key);
  return Array.isArray(parsed) ? parsed : null;
};

/**
 * Réglages de l'activité avec lesquels le résumé d'une fiche a été calculé : son champ, sinon (fiche
 * d'avant) son empreinte, sans réécriture. L'empreinte ne dit celui de l'activité que là où la session
 * n'a pas le sien : sinon, inconnu. Le foil, en surf seulement.
 */
export const carriedSettings = (record: Pick<RecordWithoutSummary, 'sport' | 'analysis' | 'summary'>): SummaryActivitySettings => {
  const { summary } = record;
  if (!summary) return {};
  if (summary.activitySettings) return summary.activitySettings;
  const key = readOptionsKey(summary.optionsKey);
  if (!key) return {};
  const carried: SummaryActivitySettings = {};
  const [threshold, , foil] = key;
  if ((record.analysis?.activeThreshold ?? null) === null && (threshold === null || (isFiniteNumber(threshold) && threshold >= 0))) carried.threshold = threshold;
  if (record.sport !== null && isSportType(record.sport) && getSportProfile(record.sport).surf
    && (record.analysis?.foil ?? null) === null && (foil === null || typeof foil === 'boolean')) carried.foil = foil;
  return carried;
};

/**
 * Fiche dont le résumé porte ses réglages dans son champ, figés depuis l'empreinte : à faire avant de
 * changer le seuil ou le foil propres d'une ancienne fiche, dont l'empreinte dirait ensuite autre chose
 * (un seuil propre retiré se lirait comme celui de l'activité). Même fiche si le champ y est déjà.
 */
const withCarriedSettingsFixed = <T extends SessionRecord>(record: T): T =>
  record.summary.activitySettings ? record : { ...record, summary: { ...record.summary, activitySettings: carriedSettings(record) } };

/**
 * Résumé à refaire (`isSummaryOutdated`) qui garde ses réglages portés (Q57) : sans empreinte, ces réglages figés
 * d'abord depuis elle. `from` : la fiche d'où il vient, son empreinte ne se lisant qu'avec les réglages de celle-ci.
 */
export const summaryToRedo = (summary: SessionSummary, from: Pick<RecordWithoutSummary, 'sport' | 'analysis'>): SessionSummary => {
  if (summary.optionsKey === undefined) return summary;
  const { optionsKey: _key, ...others } = summary;
  return { ...others, activitySettings: carriedSettings({ sport: from.sport, analysis: from.analysis, summary }) };
};

/** Fiche sans empreinte ni réglages portés : activité ou calcul changé, le résumé est à refaire avec ceux de l'appareil. */
export const withoutCarriedSettings = <T extends SessionRecord>(record: T): T => {
  if (record.summary.optionsKey === undefined && record.summary.activitySettings === undefined) return record;
  const { optionsKey: _key, activitySettings: _settings, ...summary } = record.summary;
  return { ...record, summary };
};

/**
 * Fiche de la mémoire complétée par celle d'une copie de la même session
 * (import d'un GPX complet, `library/sessionBundle.ts`, ou d'un GPX et de sa
 * fiche) : support et activité inconnus, séances du compteur, repères, test, nom,
 * notes, réglages, sauts, voies, altitude et précision de la vitesse qu'elle n'a pas encore. Rien de ce
 * qu'elle porte n'est écrasé ; rend la même fiche si rien ne manque.
 * `resummarize` : le résumé est à refaire (support, activité, réglages,
 * altitude ou test reçus).
 */
export const completeRecord = (
  existing: SessionRecord,
  incoming: RecordWithoutSummary
): { record: SessionRecord; resummarize: boolean } => {
  const patch: Partial<SessionRecord> = {};
  if (existing.sport === null && incoming.sport !== null) patch.sport = incoming.sport;
  if (existing.activityId === null && incoming.activityId !== null && (patch.sport ?? existing.sport) === incoming.sport) {
    patch.activityId = incoming.activityId;
  }
  if (!existing.intervals?.length && incoming.intervals?.length) patch.intervals = incoming.intervals;
  if (!existing.marks?.length && incoming.marks?.length) patch.marks = incoming.marks;
  if (!existing.test && incoming.test) patch.test = incoming.test;
  if (existing.name === null && incoming.name !== null) patch.name = incoming.name;
  if (existing.notes === null && incoming.notes !== null) patch.notes = incoming.notes;
  if (existing.analysis === null && incoming.analysis !== null) patch.analysis = incoming.analysis;
  if (!existing.jumps && incoming.jumps) patch.jumps = incoming.jumps;
  if (!existing.surfaces && incoming.surfaces) patch.surfaces = incoming.surfaces;
  if (!existing.terrainElevation && incoming.terrainElevation) patch.terrainElevation = incoming.terrainElevation;
  if (!existing.elevationSource && incoming.elevationSource) patch.elevationSource = incoming.elevationSource;
  if (!existing.mapBase && incoming.mapBase) patch.mapBase = incoming.mapBase;
  if (!existing.place && incoming.place) patch.place = incoming.place;
  if (!existing.hrSource && incoming.hrSource && incoming.watchHr) Object.assign(patch, { hrSource: incoming.hrSource, watchHr: incoming.watchHr });
  if (!existing.hrDevice && incoming.hrDevice) patch.hrDevice = incoming.hrDevice;
  if (!existing.speedAccuracy && incoming.speedAccuracy) patch.speedAccuracy = incoming.speedAccuracy;
  if (Object.keys(patch).length === 0) return { record: existing, resummarize: false };
  // Les séances du compteur aussi : la VO2 max du fractionné à pied (voie B) ne lit que leurs répétitions (lot 263).
  const resummarize = ['sport', 'activityId', 'analysis', 'terrainElevation', 'elevationSource', 'test', 'intervals', 'hrSource'].some((key) => key in patch);
  // Support ou activité reçus : ce que portait le résumé était à une autre ; réglages reçus : il garde les siens.
  const next = 'sport' in patch || 'activityId' in patch ? withoutCarriedSettings(existing) : 'analysis' in patch ? withCarriedSettingsFixed(existing) : existing;
  return { record: { ...next, ...patch }, resummarize };
};

/**
 * Champs que l'utilisateur saisit dans une fiche (support, activité, nom, notes, réglages de
 * l'analyse, repères, source de l'altitude), reportés d'une copie de la session à une autre par
 * `carryRecordEdits`.
 */
export const RECORD_EDIT_FIELDS = [
  'sport', 'activityId', 'name', 'notes', 'analysis', 'marks', 'elevationSource', 'mapBase', 'place',
] as const satisfies readonly (keyof SessionRecord)[];

/**
 * Fiche `target` qui reçoit les saisies d'une autre copie de la même session (`edited`), celle de
 * la mémoire quand sa fiche n'a pas pu être écrite et qu'on change de dossier : chaque champ de
 * `RECORD_EDIT_FIELDS` y devient celui de `edited`, retiré s'il en est absent ; le reste (résumé,
 * sauts, voies, altitude, séances, test) est celui de `target`. Rend `target` si rien ne change.
 * `resummarize` : le résumé est à refaire (support, activité, réglages ou source de l'altitude changés).
 */
export const carryRecordEdits = (target: SessionRecord, edited: SessionRecord): { record: SessionRecord; resummarize: boolean } => {
  const next: Record<string, unknown> = { ...target };
  const changed = RECORD_EDIT_FIELDS.filter((key) => !sameJson(target[key], edited[key]));
  if (changed.length === 0) return { record: target, resummarize: false };
  for (const key of changed) {
    if (edited[key] === undefined) delete next[key];
    else next[key] = edited[key];
  }
  const resummarize = changed.some((key) => key !== 'name' && key !== 'notes' && key !== 'marks' && key !== 'mapBase' && key !== 'place');
  const summary = changed.includes('sport') || changed.includes('activityId')
    ? withoutCarriedSettings(target).summary
    : changed.includes('analysis') ? withCarriedSettingsFixed(target).summary : target.summary;
  return { record: { ...(next as unknown as SessionRecord), summary }, resummarize };
};

/** Vrai si le résumé a été calculé par une version antérieure du calcul. */
export const isSummaryStale = (record: SessionRecord): boolean =>
  record.summary.calcVersion < SUMMARY_CALC_VERSION;

/** Nom de la fiche d'un GPX : même nom, extension `.json`. */
export const recordFileName = (gpxName: string): string => gpxName.replace(/\.gpx$/i, '') + '.json';

/** Nom du fichier des capteurs d'un GPX (`core/imuFile.ts`) : même nom, extension `.imu`. */
export const imuFileName = (gpxName: string): string => gpxName.replace(/\.gpx$/i, '') + '.imu';

export const isGpxFileName = (name: string): boolean => /\.gpx$/i.test(name);

/** Fichier d'une montre (`library/fitToGpx.ts`) : converti en GPX à l'import, jamais rangé tel quel. */
export const isFitFileName = (name: string): boolean => /\.fit$/i.test(name);

/**
 * Vrai pour un GPX vide ou blanc (écriture interrompue, fichier créé puis jamais rempli) : ce n'est
 * pas une session. Il est ignoré sans message, jamais effacé.
 */
export const isBlankGpxText = (text: string): boolean => text.trim() === '';

/**
 * Notes saisies avant l'existence du dossier mémoire (`tracker.sailingNotes`),
 * rangées sous `nom de trace ou de fichier|instant du premier point`. Le nom a
 * pu changer depuis, l'instant non : c'est lui qui les retrouve.
 */
export const findLegacyNotes = (
  legacy: Record<string, unknown> | null,
  startMs: number
): StoredSessionNotes | null => {
  if (!legacy) return null;
  const suffix = `|${startMs}`;
  for (const [key, value] of Object.entries(legacy)) {
    if (!key.endsWith(suffix)) continue;
    const notes = readNotes(value);
    if (notes) return notes;
  }
  return null;
};

/**
 * Champs d'une fiche gardés dans le cache de la bibliothèque : ce que la liste
 * montre et ce que l'utilisateur saisit. Le reste (altitude du terrain, voies,
 * sauts, champs d'une version future) pèse lourd et ne sert qu'à l'analyse :
 * il est relu sur le disque quand on en a besoin.
 */
export const RECORD_LIGHT_FIELDS = [
  'format', 'version', 'gpx', 'sport', 'activityId', 'source', 'addedAt', 'title', 'name',
  'summary', 'notes', 'analysis', 'elevationSource', 'mapBase', 'intervals', 'marks', 'test', 'place', 'hrSource', 'hrDevice', 'editedAt',
] as const satisfies readonly (keyof SessionRecord)[];

/**
 * Empreinte de `RECORD_LIGHT_FIELDS`, rangée avec le cache : un cache fait sous une autre liste est
 * ignoré et refait. Sans elle, un champ devenu léger alors que des fiches le portent déjà manquerait
 * aux fiches allégées du cache, et `mergeLightRecord` l'effacerait à l'écriture suivante.
 */
export const RECORD_LIGHT_FIELDS_KEY = RECORD_LIGHT_FIELDS.join(',');

/**
 * Version du lecteur des fiches (`readRecordParts` et ce qu'il appelle), rangée avec le cache : les
 * fiches du cache sont ce qu'a rendu le lecteur de la version qui l'a fait, et n'y repassent pas. À
 * augmenter dès qu'une fiche ne se lit plus pareil (nouveau défaut, champ normalisé autrement, borne) :
 * le cache d'avant est alors ignoré, toutes les fiches sont relues, puis il est refait. Un cache sans
 * ce numéro est de la version 1.
 */
export const RECORD_READER_VERSION = 1;

const LIGHT_FIELDS: ReadonlySet<string> = new Set(RECORD_LIGHT_FIELDS);

/** Fiche réduite aux champs légers (`RECORD_LIGHT_FIELDS`), pour le cache. */
export const lightRecord = (record: SessionRecord): SessionRecord =>
  Object.fromEntries(Object.entries(record).filter(([key]) => LIGHT_FIELDS.has(key))) as unknown as SessionRecord;

/**
 * Fiche entière, tirée de celle du disque (`disk`) et de la fiche allégée
 * tenue en mémoire (`light`) : les champs lourds et inconnus viennent du
 * disque, les champs légers de la mémoire seule, qui porte les saisies. Un
 * champ léger retiré en mémoire (la source de l'altitude) ne revient donc pas ;
 * un champ lourd posé en mémoire depuis (altitude trouvée) l'emporte.
 */
export const mergeLightRecord = (disk: SessionRecord, light: SessionRecord): SessionRecord => ({
  ...(Object.fromEntries(Object.entries(disk).filter(([key]) => !LIGHT_FIELDS.has(key))) as Partial<SessionRecord>),
  ...light,
});

/** Une session montrée par la bibliothèque : la fiche, et ce qu'on sait de son état. */
export interface LibrarySession {
  /** Nom du GPX dans `sessions/` : la clé de stockage. */
  file: string;
  record: SessionRecord;
  /** Vrai si la fiche ne doit pas être réécrite : version future, ou fiche illisible gardée telle quelle. */
  readOnly: boolean;
  /** Ce qui cloche, en clair, s'il y a lieu. */
  warning: string | null;
  /**
   * Vrai si la fiche vient du cache allégé (`lightRecord`) : altitude du
   * terrain, voies et sauts n'y sont pas encore. La bibliothèque la relit en
   * entier avant de l'écrire ou de l'ouvrir dans une analyse.
   */
  partial?: boolean;
}

/**
 * Part d'une session de la montre que les enregistrements du téléphone doivent couvrir pour être la même sortie,
 * enregistrée par les deux (lot 306) : au moins la moitié. Un bout de recouvrement (un enregistrement arrêté en
 * retard, une autre sortie juste après) ne suffit pas.
 */
export const WATCH_SAME_OUTING_SHARE = 0.5;

/** Vrai si ces deux positions d'un résumé (`summaryPoint`, 5 décimales) diffèrent de plus que leur arrondi, une unité de la dernière. */
const apart = (a: SummaryPoint | undefined, b: SummaryPoint | undefined): boolean =>
  a !== undefined && b !== undefined && Math.max(Math.abs(a.lat - b.lat), Math.abs(a.lon - b.lon)) > 1.5e-5;

/**
 * Vrai si ces deux sessions parties au même instant sont deux traces différentes (la montre et le téléphone, lots 377 et
 * 389), pas deux copies de la même : l'une est un enregistrement du téléphone, et leur fin, leur départ ou leur arrivée
 * ne sont pas les mêmes. D'après les seules fiches ; deux imports restent des copies, comme toujours (une autre
 * application peut avoir écourté l'un d'eux).
 */
export const isOtherTrack = (a: Pick<SessionRecord, 'source' | 'summary'>, b: Pick<SessionRecord, 'source' | 'summary'>): boolean =>
  (a.source === 'enregistrement' || b.source === 'enregistrement')
  && (a.summary.endMs !== b.summary.endMs || apart(a.summary.start, b.summary.start) || apart(a.summary.end, b.summary.end));

type TrackRecord = Pick<SessionRecord, 'source' | 'sport' | 'summary'>;

const durationMs = ({ summary }: TrackRecord): number => summary.endMs - summary.startMs;

/** Vrai si `phone`, enregistrement du téléphone, couvre au moins la moitié de `other`, la session de la montre partie au même instant : la même sortie. */
const coversWatch = (phone: TrackRecord, other: TrackRecord): boolean =>
  phone.source === 'enregistrement' && other.source === 'import' && (phone.sport === null || hasPositions(phone.sport))
  && durationMs(phone) >= WATCH_SAME_OUTING_SHARE * durationMs(other);

/**
 * Vrai si ces deux sessions du même instant sont une seule sortie : deux copies, ou deux traces ; faux seulement entre la
 * montre et un enregistrement du téléphone qui n'en couvre pas la moitié.
 */
export const isSameOuting = (a: TrackRecord, b: TrackRecord): boolean =>
  !isOtherTrack(a, b) || a.source === b.source || coversWatch(a, b) || coversWatch(b, a);

/**
 * Vrai si `other`, du même instant, part avec `removed` que l'on supprime (lot 389). On supprime une sortie : ses copies
 * partent, et la trace de la montre avec l'enregistrement qui la cachait. L'inverse, non : celui du téléphone n'a pas
 * été vu par qui supprime la montre. Sous la moitié, le téléphone n'a qu'un bout : aucune ne retire l'autre.
 */
export const leavesWith = (other: TrackRecord, removed: TrackRecord): boolean => !isOtherTrack(other, removed) || coversWatch(removed, other);

/**
 * Vrai si `a` se montre plutôt que `b`, une autre trace du même instant : l'enregistrement du téléphone s'il couvre au
 * moins la moitié de l'autre (décision du 13/12), sinon la plus longue.
 */
const shownOverOther = ({ record: a }: LibrarySession, { record: b }: LibrarySession): boolean =>
  coversWatch(a, b) || (!coversWatch(b, a) && durationMs(a) > durationMs(b));

/**
 * Une seule session par identité. Deux fichiers de la même trace arrivent
 * quand on fusionne deux dossiers où elle porte des noms différents : on garde
 * celle qui a des notes, sinon le premier nom dans l'ordre alphabétique, et
 * l'on rend les autres pour les signaler. Deux traces différentes du même instant (`isOtherTrack`) : la synchronisation
 * n'en suit qu'une par instant, une seule se montre donc aussi (`shownOverOther`) ; `leavesWith` dit si l'autre part
 * avec elle ou reparaît.
 */
export const dedupeSessions = (
  sessions: LibrarySession[]
): { kept: LibrarySession[]; duplicates: LibrarySession[] } => {
  const byStart = new Map<number, LibrarySession>();
  const duplicates: LibrarySession[] = [];
  const sorted = [...sessions].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  for (const session of sorted) {
    const key = session.record.summary.startMs;
    const current = byStart.get(key);
    if (!current) {
      byStart.set(key, session);
    } else if (isOtherTrack(session.record, current.record) ? shownOverOther(session, current) : !current.record.notes && session.record.notes) {
      byStart.set(key, session);
      duplicates.push(current);
    } else {
      duplicates.push(session);
    }
  }
  const kept = [...byStart.values()].sort((a, b) => b.record.summary.startMs - a.record.summary.startMs);
  return { kept, duplicates };
};

/** Changement demandé sur une fiche ; un champ absent n'est pas touché. */
export interface RecordPatch {
  sport?: SportType | null;
  /** Activité ; `null` : la première de son calcul. */
  activityId?: string | null;
  /** Nom donné par l'utilisateur ; vide ou `null` : plus de nom. */
  name?: string | null;
  notes?: StoredSessionNotes | null;
  analysis?: SessionAnalysis | null;
  /** Part du vol pompée (voile sur foil), posée par l'analyse ; `null` la retire. Scellée par l'appelant (`withAnalysisSeal`). */
  pumpingShare?: number | null;
  /** Puissance moyenne en mouvement (vélo), posée par l'analyse ; `null` la retire. */
  avgPowerW?: number | null;
  /** Voies trouvées pour la trace ; `null` les retire. */
  surfaces?: SessionSurfaces | null;
  /** Altitude du terrain ; `null` la retire. */
  terrainElevation?: SessionTerrainElevation | null;
  /** Source de l'altitude ; `null` : celle de l'IGN. */
  elevationSource?: 'gps' | null;
  /** Fond de carte de la session ; `null` la remet sur celui de la famille. Ne change pas le résumé. */
  mapBase?: MapBase | null;
  /** Sauts calculés ; `null` les retire. */
  jumps?: SessionJumps | null;
  /** Repères du bouton « Note » ; `null` ou une liste vide les retire. */
  marks?: SessionMark[] | null;
  /** Séances du compteur apportées par le fichier de la montre (élément 355) ; elles remplacent celles de la fiche. */
  intervals?: IntervalSeries[];
  /** Lieu de la session (lot 215) ; `null` le retire. Ne change pas le résumé. */
  place?: SessionPlace | null;
}

/** Vrai si le calcul de la session est connu et de ce traitement. */
const isTreatedAs = (sport: SessionRecord['sport'], treatment: Treatment): boolean =>
  sport !== null && isSportType(sport) && sportTreatment(sport) === treatment;

/**
 * Fiche après un changement : support, activité, nom, notes, réglages
 * d'analyse, pumping et puissance, voies suivies, altitude du terrain et sa
 * source, sauts, repères. Rend la fiche d'origine, à l'identique, si rien ne change.
 * `resummarize` : le résumé est à recalculer (support, activité, seuil, allure
 * imposée, vent saisi en voile, poids du vélo, altitude ou source de l'altitude, séances du compteur changés).
 *
 * Un changement de support efface le seuil propre à la session, exprimé dans
 * l'unité de l'ancien support ; un changement de traitement (voile ↔ course ↔
 * vélo) efface aussi ses bornes de couleur, pensées pour les vitesses de
 * l'autre sport : passer de la course au fractionné à pied les garde. Le vent saisi, l'allure imposée (elle décrit la trace) et les notes
 * restent : sans effet en course, ils reviennent si la session repasse en
 * voile.
 */
export const applyRecordPatch = (record: SessionRecord, patch: RecordPatch): { record: SessionRecord; resummarize: boolean } => {
  const original = record;
  let next = record;
  if (patch.name !== undefined) {
    const name = readSessionName(patch.name);
    if (name !== next.name) next = { ...next, name };
  }
  if (patch.notes !== undefined) next = { ...next, notes: patch.notes };
  if (patch.jumps !== undefined) {
    const { jumps: _previous, ...others } = next;
    next = patch.jumps ? { ...others, jumps: patch.jumps } : others;
  }
  if (patch.marks !== undefined) {
    const { marks: _previous, ...others } = next;
    next = patch.marks?.length ? { ...others, marks: patch.marks } : others;
  }
  // La VO2 max du fractionné à pied, au résumé, lit les répétitions.
  const intervalsChanged = patch.intervals !== undefined && !sameJson(patch.intervals, next.intervals);
  if (intervalsChanged) next = { ...next, intervals: patch.intervals };
  if (patch.surfaces !== undefined) {
    const { surfaces: _previous, ...others } = next;
    next = patch.surfaces ? { ...others, surfaces: patch.surfaces } : others;
  }
  // L'altitude change le dénivelé du résumé.
  let elevationChanged = false;
  if (patch.terrainElevation !== undefined && (patch.terrainElevation ?? undefined) !== next.terrainElevation) {
    const { terrainElevation: _previous, ...others } = next;
    next = patch.terrainElevation ? { ...others, terrainElevation: patch.terrainElevation } : others;
    elevationChanged = true;
  }
  if (patch.elevationSource !== undefined && (patch.elevationSource ?? undefined) !== next.elevationSource) {
    const { elevationSource: _previous, ...others } = next;
    next = patch.elevationSource ? { ...others, elevationSource: patch.elevationSource } : others;
    elevationChanged = true;
  }
  if (patch.mapBase !== undefined && (patch.mapBase ?? undefined) !== next.mapBase) {
    const { mapBase: _previous, ...others } = next;
    next = patch.mapBase ? { ...others, mapBase: patch.mapBase } : others;
  }
  if (patch.place !== undefined && !sameJson(patch.place ?? undefined, next.place)) {
    const { place: _previous, ...others } = next;
    next = patch.place ? { ...others, place: patch.place } : others;
  }
  const thresholdBefore = next.analysis?.activeThreshold ?? null;
  const referenceBefore = next.analysis?.referenceSpeedMs ?? null;
  // En surf, le foil, le seuil de vague et le sens des vagues changent les vagues du résumé.
  const foilBefore = next.analysis?.foil ?? null;
  const waveBefore = next.analysis?.waveThreshold ?? null;
  const waveDirectionBefore = next.analysis?.waveDirectionDeg ?? null;
  // En voile, le vent saisi classe les manœuvres ; à vélo, le poids du vélo change la puissance.
  const windBefore = next.analysis?.windDeg ?? null;
  const bikeBefore = next.analysis?.bikeWeightKg ?? null;
  if (patch.analysis !== undefined) {
    // Seuil ou foil propres changés sur une ancienne fiche : ce qu'elle portait est figé d'abord (`carriedSettings`).
    if ((patch.analysis?.activeThreshold ?? null) !== thresholdBefore || (patch.analysis?.foil ?? null) !== foilBefore) next = withCarriedSettingsFixed(next);
    next = { ...next, analysis: patch.analysis && withOwnWatchOrigins(patch.analysis) };
  }
  for (const field of ANALYSIS_SUMMARY_FIELDS) {
    const value = patch[field];
    if (value === undefined || value === (next.summary[field] ?? null)) continue;
    const { [field]: _previous, ...others } = next.summary;
    next = { ...next, summary: value === null ? others : { ...others, [field]: value } };
  }
  const activityChanged = patch.activityId !== undefined && patch.activityId !== next.activityId;
  if (activityChanged) next = { ...next, activityId: patch.activityId ?? null };
  const sportChanged = patch.sport !== undefined && patch.sport !== next.sport;
  if (sportChanged) {
    const before = next.sport;
    const after = patch.sport ?? null;
    const treatmentChanged = before !== null && after !== null && sportTreatment(before) !== sportTreatment(after);
    const familyChanged = before !== null && after !== null && sportFamily(before) !== sportFamily(after);
    next = { ...next, sport: after };
    if (next.analysis) {
      // Le sens des vagues décrit le lieu : il reste d'une activité de surf à l'autre, pas dans une autre famille.
      const cleared = {
        ...next.analysis,
        activeThreshold: null,
        waveThreshold: null,
        ...(treatmentChanged ? { speedRange: null } : {}),
        ...(familyChanged ? { waveDirectionDeg: null } : {}),
      };
      if (
        cleared.activeThreshold !== next.analysis.activeThreshold || cleared.speedRange !== next.analysis.speedRange
        || cleared.waveThreshold !== (next.analysis.waveThreshold ?? null)
        || (cleared.waveDirectionDeg ?? null) !== (next.analysis.waveDirectionDeg ?? null)
      ) {
        next = { ...next, analysis: withOwnWatchOrigins(cleared) };
      }
    }
  }
  if (next === original) return { record: original, resummarize: false };
  // Activité ou calcul changé : ce que le résumé portait était à l'ancienne ; la nouvelle prend ceux de l'appareil.
  if (activityChanged || sportChanged) next = withoutCarriedSettings(next);
  const analysisChanged =
    (next.analysis?.activeThreshold ?? null) !== thresholdBefore ||
    (next.analysis?.referenceSpeedMs ?? null) !== referenceBefore ||
    (next.analysis?.foil ?? null) !== foilBefore ||
    (next.analysis?.waveThreshold ?? null) !== waveBefore ||
    (next.analysis?.waveDirectionDeg ?? null) !== waveDirectionBefore ||
    (isTreatedAs(next.sport, 'voile') && (next.analysis?.windDeg ?? null) !== windBefore) ||
    (isTreatedAs(next.sport, 'velo') && (next.analysis?.bikeWeightKg ?? null) !== bikeBefore);
  return { record: next, resummarize: sportChanged || activityChanged || analysisChanged || elevationChanged || intervalsChanged };
};
