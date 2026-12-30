import { roundBearingDeg } from '../core/angles';
import { errorMessage } from '../core/basics';
import { STORAGE_KEYS } from '../core/storageKeys';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { SETTINGS_SENSORS_PATH } from '../core/parentPage';
import ActivitySelect from '../components/ActivitySelect';
import BeltStatus from '../components/BeltStatus';
import { zoneLabel } from '../components/heartRateColors';
import Button from '../components/ui/Button';
import Card from '../components/ui/Card';
import HoldButton from '../components/ui/HoldButton';
import FitnessTestCard from '../components/FitnessTestCard';
import FollowedElevation from '../components/FollowedElevation';
import FollowTracePicker from '../components/FollowTracePicker';
import IntervalCard from '../components/IntervalCard';
import PageArranger from '../components/PageArranger';
import PageHeader from '../components/ui/PageHeader';
import SegmentedControl from '../components/ui/SegmentedControl';
import { ChoiceOption, ChoiceSheet } from '../components/ui/ChoiceSheet';
import { PendingSessionCard, SavedSessionCard } from '../components/RecordingEndCards';
import { IconFlag, IconLock, IconPause, IconPlay, IconRoute } from '../components/icons';
import { parseGpx } from '../core/gpxParser';
import {
  FAMILY_ACCENT, FAMILY_LABEL, FAMILY_SHADES, activitiesOfFamily, activityFamily, baseActivity, kindActivityLabel, trainingKindsOf, type Activity,
} from '../core/activities';
import {
  TRAINING_KIND_LABEL, hasPositions, isIntervalSport, isLandTreatment, isSilentSport, isTestSport, sportFamily, sportTreatment, trainingKind, usesMarkCourse,
  type SportFamily, type TrainingKind,
} from '../core/sportProfiles';
import { formatClock, formatDistance, formatShortDistance, formatShortDuration, formatSpeed, formatMeters, formatDecimal } from '../core/units';
import LiveMap from '../components/LiveMap';
import { RecordingSunset } from '../components/SunsetLine';
import { clearFollowedTrace, reverseFollowedTrace, useFollowedTrace } from '../hooks/useFollowedTrace';
import { askThen, confirmDesk } from '../hooks/confirmDialog';
import { armFitnessTest, useFitnessTest } from '../hooks/useFitnessTest';
import { armHeartBand, armZoneAlert, setLiveBand, useZoneAlert } from '../hooks/useZoneAlert';
import { useIntervalTimerOpen, useIntervalTimerRunning } from '../hooks/useIntervalTimer';
import { useTransientValue } from '../hooks/useTransientValue';
import { useStopwatchOpen, useStopwatchRunning } from '../hooks/useStopwatch';
import { liveStatsOptionsFor, useLiveRecording } from '../hooks/useLiveRecording';
import { useBeltLive } from '../hooks/useBeltLive';
import { useBeltWarmup } from '../hooks/useBeltWarmup';
import { useSatellites } from '../hooks/useSatellites';
import { usePermissions } from '../hooks/usePermissions';
import { setBeepsMuted, skipMark, useMarkGuide } from '../hooks/useMarkGuide';
import { useAreaHold } from '../hooks/useAreaHold';
import { usePerActivityChoice } from '../hooks/usePerActivityChoice';
import { useStoredRecord } from '../hooks/useStoredRecord';
import { useOpenSections } from '../hooks/useOpenSections';
import { useNarrowScreen, usePhoneLandscape } from '../hooks/useNarrowScreen';
import { useNow } from '../hooks/useNow';
import { readHeartRateZoneBounds, readHeartRateZones } from '../hooks/useRunnerProfile';
import {
  effectiveCadence, effectiveDistanceUnit, effectiveFoil, effectiveHeartRate, effectiveJumpSettings, effectiveLiveFields, effectivePumping, effectiveSpeedUnit, effectiveStopHoldMs, effectiveTurns, lastRecordActivity, lastRecordedOrFirst, readHeartBandPicks, rememberHeartBandPicks, rememberRecordActivity, useVisibility,
} from '../hooks/useSportSettings';
import { getMotionCapabilities, type MotionCapabilities } from '../platform/motion';
import { beltLabels } from '../platform/beltList';
import { BELT_STATE_LABEL, EXAMPLE_BELT, chooseSavedBelt, savedBelt, savedBelts, setExampleBeltBpm, type BeltState, type HeartRateBelt } from '../platform/heartRate';
import { JUMP_PLACEMENT_LABEL } from '../recording/jumpSettings';
import { PERMISSION_LABEL, batteryRestricted, missingPermissions as missingOf } from '../recording/permissionsPrompt';
import { beltRetryOffer, beltRetryUnderAlert, gpsRetryOffer, gpsWaitText, warmupRetryShown } from '../recording/recordingRetry';
import { recorderAlertText } from '../recording/recorderAlerts';
import { requestPermission } from '../platform/permissions';
import {
  addRecordingMark, changeRecordingActivity, getLastFix, getLiveFixes,
  getLiveHeadingFixes, getLiveSegmentCount, openRecordingLocationSettings, pauseRecording,
  resumeRecording, retakeRecordingBelt, retryRecordingBelt, retryRecordingGps, startRecording, stopRecording, stopRecordingBeltSearch,
  type RecorderState,
  useLivePosition, useRecordingClock, useRecorderSelector, useRecorderStatus,
} from '../hooks/useRecorder';
import { followedProfile, hasFollowedElevation } from '../recording/followedProfile';
import { followedTraceLengthM, splitFollowedTrace, type FollowProgress, type FollowedTrace } from '../recording/followedTrace';
import { travelHeading } from '../recording/heading';
import {
  recentWindowLabel,
  liveFieldLabel, liveFieldValue, type LiveFieldContext, type LiveFieldUnits,
} from '../recording/liveFields';
import { LIVE_LEG_DEFAULTS, type LiveLeg } from '../recording/liveLegs';
import { courseMarks, markName, type LatLon, type MarkGuideView } from '../recording/markGuide';
import { LIVE_STATS_DEFAULTS, type LiveStats, type LiveStatsOptions } from '../recording/liveStats';
import { DEFAULT_PAGE_ORDER, PAGE_BLOCKS, movePageBlock, readPageOrder, type PageBlock } from '../recording/pageOrder';
import { readPickedFile } from '../platform/files';
import { createReplaySource, deviceLocationSource, type LocationFix } from '../platform/location';
import { buzz } from '../platform/beeper';
import { isNativeApp } from '../platform/runtime';
import { canLockOrientation, isOrientationLocked, keepScreenOn, lockOrientation, subscribeOrientationLock } from '../platform/screen';
import { fixesFromRawPoints, recordingDurationMs, isAutoPause, isManualPause } from '../recording/session';
import { FITNESS_TESTS, FITNESS_TEST_IDS, isFitnessTestId, type FitnessTestId } from '../recording/fitnessTest';
import { RESTING_HR_TEST, type RestingHrTestId } from '../recording/restingHrTest';
import { NIGHT_HR_TEST, exampleNightHr, type NightHrTestId } from '../recording/nightHrTest';
import { NO_BAND_PICKS, ZONE_TARGETS, armableBand, bandLabel, type HeartBand, type HeartBandPicks, type ZoneTarget } from '../recording/zoneAlert';
import HeartBandPicker from '../components/HeartBandPicker';
import Dialog from '../components/ui/Dialog';
import { WORKOUT_LISTS } from '../recording/workoutLists';
import './RecordingPage.css';

/**
 * Enregistrement d'une session : support, démarrer, arrêter, et ce qu'il faut
 * pour juger en direct que l'enregistrement tient (points, durée, plus long
 * trou, précision). À l'arrêt, la session est rangée dans la mémoire, puis
 * la carte « Session terminée » mène à son analyse (lot 212). L'onglet « Enregistrer » de la
 * barre de navigation.
 *
 * « Suivre une trace » choisit un itinéraire rangé ou une session déjà
 * enregistrée, dessiné sous la trace en cours, la partie faite en gris, avec
 * la distance restante le long de la trace ; au repos, la carte le montre en
 * aperçu. À terre, « Dénivelé » ouvre son profil sous la carte, avec la position
 * (`FollowedElevation`). En voile, un itinéraire est un parcours : ses balises se valident
 * une à une, avec des bips d'approche (`useMarkGuide`), et l'avancement se
 * compte par balises.
 *
 * En fractionné, le compteur (`IntervalCard`) vit à côté de l'enregistrement,
 * sans en dépendre : lancé avant, pendant ou sans lui.
 *
 * En muscu (lot I du 25/10), une session sans GPS : ni source, ni trace à
 * suivre, ni carte ; la carte du compteur porte les séances du Timer. La
 * ceinture est cochée d'office et se décoche (lot 210) : sans elle, la séance
 * est chronométrée, sans FC ; cochée mais pas connectée, « Démarrer » demande
 * s'il faut partir sans elle. Dans le navigateur, la FC d'exemple
 * (`EXAMPLE_BELT`) en tient lieu.
 *
 * FC de nuit (lot 213), choisie dans la rangée « Test » ou par « Lancer » de sa page (`&test=fc-nuit`) : la session
 * part sur l'activité de base du calcul `night-hr`, sans GPS, ceinture comme la muscu ; ni zone, ni bornes, ni
 * compteur, ni guidage ; silencieuse (`isSilentSport`), l'écran n'est pas gardé allumé et la page en cours passe en
 * sombre (`rec-page--nuit`).
 *
 * En mode Timer (`?minuterie`, « Lancer » d'une séance du Timer, 25/10), hors
 * d'un enregistrement, la page n'est que le compteur : ni activité, ni carte,
 * ni « Démarrer », donc ni GPS ni session.
 *
 * Dans le navigateur, une source « rejeu » relit un GPX en accéléré : toute la
 * chaîne s'éprouve sur le PC, jusqu'à l'analyse de la session obtenue.
 */

const REPLAY_SPEEDS = [1, 10, 60, 600];

type SourceChoice = 'device' | 'replay';

interface ReplayTrack {
  fileName: string;
  fixes: LocationFix[];
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="rec-stat">
    <span className="ui-muted ui-text-s">{label}</span>
    <span className="num rec-stat__value">{value}</span>
  </div>
);

/** Fréquence cardiaque du direct : tuile allongée sur une ligne, plus grosse que les autres. Seulement avec une ceinture ;
 *  hors mesure, l'état de la ceinture tient la place du chiffre. Avec des bips de zone, la zone visée suit le libellé. */
const BpmTile = ({ belt, target }: { belt: { state: BeltState; bpm: number | null }; target: ZoneTarget }) => {
  const measured = belt.state === 'connected' && belt.bpm !== null;
  const text = measured
    ? String(Math.round(belt.bpm as number))
    : belt.state === 'connected' ? 'connectée, sans contact avec la peau' : BELT_STATE_LABEL[belt.state];
  return (
    <div className="rec-bpm">
      <span className="rec-bpm__label">{target > 0 ? `BPM · visée ${zoneLabel(target)}` : 'BPM'}</span>
      <span className={measured ? 'num rec-bpm__value' : 'rec-bpm__state'}>{text}</span>
    </div>
  );
};

/**
 * Course à bornes en cours (05/11), sous la tuile BPM : la bande, et « Modifier »,
 * qui ouvre les mêmes bornes qu'avant le départ ; les bips suivent la nouvelle
 * bande dès la mesure suivante, le compte repart de zéro (`setLiveBand`).
 */
function LiveHeartBand({ activity, band }: { activity: Activity; band: HeartBand }) {
  const [editing, setEditing] = useState<HeartBandPicks | null>(null);
  const zones = readHeartRateZones(activity);
  const open = () => setEditing(readHeartBandPicks(activity.id) ?? {
    min: { choice: band.minBpm === null ? 'aucune' : 'bpm', bpm: band.minBpm },
    max: { choice: band.maxBpm === null ? 'aucune' : 'bpm', bpm: band.maxBpm },
  });
  const next = editing ? armableBand(editing, zones) : null;
  const apply = () => {
    if (!editing || next === null) return;
    rememberHeartBandPicks(activity.id, editing);
    setLiveBand(next);
    setEditing(null);
  };
  return (
    <div className="rec-band">
      <span>Bornes {bandLabel(band)}</span>
      <Button size="s" onClick={open}>Modifier</Button>
      {editing && (
        <Dialog title="Bornes cardio" onClose={() => setEditing(null)}>
          <HeartBandPicker picks={editing} onChange={setEditing} zones={zones} />
          <div className="rec-band__actions">
            <Button size="s" onClick={() => setEditing(null)}>Annuler</Button>
            <Button size="s" variant="primary" disabled={next === null} onClick={apply}>Appliquer</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

const STAT_GRID = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 'var(--space-2)' } as const;

/** Guidage cardio de l'Entraînement : aucun, zone visée, ou bornes de BPM (course à bornes, 05/11). */
type HeartGuideMode = 'aucun' | 'zone' | 'bornes';
const HEART_GUIDE_MODES: readonly HeartGuideMode[] = ['aucun', 'zone', 'bornes'];
const HEART_GUIDE_LABEL: Record<HeartGuideMode, string> = { aucun: 'aucun', zone: 'zone', bornes: 'bornes' };

/** Note de la case « Ceinture cardio » en muscu (lot 210). */
const WITHOUT_BELT_NOTE = 'Sans elle, la séance est chronométrée, sans FC.';

/**
 * Activité d'une nuit (FC de nuit, lot 213) : celle de base du calcul, jamais une activité de la liste. Choisie par la
 * rangée « Test », elle tient lieu de l'activité de test pour tout le départ (ceinture, sans GPS, enregistreur).
 */
const NIGHT_ACTIVITY = baseActivity('night-hr');

/** Note de la case « Ceinture cardio » pendant la FC de nuit. */
const NIGHT_WITHOUT_BELT_NOTE = 'Sans elle, ce test ne mesure rien.';

/** Nom d'une famille dans « Aucune activité … ». */
const FAMILY_NOUN: Record<SportFamily, string> = { voile: 'voile', course: 'à pied', velo: 'vélo', fractionne: "d'entraînement", surf: 'de surf' };


/** Distance restante et part faite de la trace suivie ; « à rejoindre » tant qu'on ne l'a pas rejointe. */
const followStatItems = (activity: Activity, progress: FollowProgress | null, totalM: number): { label: string; value: string }[] => {
  const distanceUnit = effectiveDistanceUnit(activity);
  const total = formatDistance(totalM, distanceUnit, 1);
  return [
    { label: 'Restant', value: progress ? formatDistance(progress.remainingM, distanceUnit) : '—' },
    {
      label: `Fait, sur ${total}`,
      value: progress ? `${Math.round((100 * progress.progressM) / Math.max(1, progress.totalM))} %` : 'à rejoindre',
    },
  ];
};

/** Avancement d'un parcours de voile : distance restante par les balises, et balises validées. */
const courseStatItems = (activity: Activity, view: MarkGuideView): { label: string; value: string }[] => [
  { label: 'Restant', value: view.remainingM !== null ? formatDistance(view.remainingM, effectiveDistanceUnit(activity)) : '—' },
  { label: 'Balises validées', value: `${view.outcomes.filter((o) => o === 'validated').length}/${view.marks.length}` },
];

/**
 * Guidage vers la balise visée : son nom, sa distance et son cap ; « Passer »
 * la laisse pour la suivante, « Bips » coupe ou remet sons et vibrations.
 */
const MarkGuideCard = ({ view, activity }: { view: MarkGuideView; activity: Activity }) => {
  const count = view.marks.length;
  const aim = view.finished
    ? 'Parcours fini'
    : view.distanceM === null || view.bearingDeg === null
      ? 'en attente du GPS'
      : `${formatShortDistance(view.distanceM, effectiveDistanceUnit(activity))} · ${roundBearingDeg(view.bearingDeg)}°`;
  return (
    <Card>
      <div className="rec-mark-row">
        <div className="rec-mark-text">
          <span className="ui-muted ui-text-s">
            {view.finished ? `${count} balises` : `${markName(view.target, count)} · ${view.target + 1}/${count}`}
          </span>
          <span className="num rec-mark-aim">{aim}</span>
        </div>
        <div className="rec-mark-actions">
          <Button compact onClick={skipMark} disabled={view.finished}>Passer</Button>
          <Button compact variant={view.muted ? 'secondary' : 'ghost'} aria-pressed={!view.muted} onClick={() => setBeepsMuted(!view.muted)}
            title={view.muted ? 'Remettre les bips et les vibrations' : 'Couper les bips et les vibrations'}>
            {view.muted ? 'Bips coupés' : 'Bips'}
          </Button>
        </div>
      </div>
    </Card>
  );
};

/**
 * Statistiques en direct propres au traitement du calcul de l'activité ; sans position (muscu), la FC moyenne et la zone,
 * rien sans ceinture (`withBelt` faux, lot 210 : la durée seule), la FC moyenne seule pour une nuit (lot 213). Libellés
 * tirés des options du calcul (`options`).
 */
const liveStatItems = (
  activity: Activity, live: LiveStats, heartRateBpm: number | null, options: LiveStatsOptions, withBelt: boolean,
): { label: string; value: string }[] => {
  const unit = effectiveSpeedUnit(activity);
  const distanceUnit = effectiveDistanceUnit(activity);
  if (!hasPositions(activity.base)) {
    if (!withBelt) return [];
    const units: LiveFieldUnits = { speedUnit: unit, distanceUnit, options };
    const context: LiveFieldContext = {
      ...units, stats: live, durationMs: 0, nowMs: null, remainingM: null, headingDeg: null, markDistanceM: null, markBearingDeg: null,
      heartRateBpm, heartRateZoneBounds: readHeartRateZoneBounds(activity),
    };
    // Nuit silencieuse (FC de nuit, lot 213) : la FC moyenne seule, pas de zone.
    const keys = isSilentSport(activity.base) ? (['averageHeartRate'] as const) : (['averageHeartRate', 'heartRateZone'] as const);
    return keys.map((key) => ({ label: liveFieldLabel(key, units), value: liveFieldValue(key, context) }));
  }
  if (sportTreatment(activity.base) === 'voile') {
    return [
      ...options.topDurationsS.map((d, i) => ({
        label: `Top ${d} s (${recentWindowLabel(options)})`,
        value: formatSpeed(live.recentTopsMs[i] ?? null, unit, distanceUnit),
      })),
      { label: 'Distance', value: formatDistance(live.distanceM, distanceUnit) },
    ];
  }
  if (sportTreatment(activity.base) === 'surf') {
    return [
      { label: 'Vitesse', value: formatSpeed(live.currentSpeedMs, unit, distanceUnit) },
      // Sur toute la trace : pas la « Vitesse max » de l'analyse, celle d'une vague, que le direct ne détecte pas.
      { label: liveFieldLabel('max', { speedUnit: unit, distanceUnit, options }), value: formatSpeed(live.maxSpeedMs, unit, distanceUnit) },
      { label: 'Distance', value: formatDistance(live.distanceM, distanceUnit) },
    ];
  }
  // Course : l'allure ; vélo : la vitesse.
  const speedWord = sportTreatment(activity.base) === 'velo' ? 'Vitesse' : 'Allure';
  return [
    { label: speedWord, value: formatSpeed(live.currentSpeedMs, unit, distanceUnit) },
    { label: 'Distance', value: formatDistance(live.distanceM, distanceUnit) },
    { label: distanceUnit === 'nm' ? 'Dernier mille' : 'Dernier km', value: formatSpeed(live.lastDistanceSpeedMs, unit, distanceUnit) },
    { label: `${speedWord} moyenne`, value: formatSpeed(live.averageSpeedMs, unit, distanceUnit) },
    { label: 'D+', value: formatMeters(live.elevationGainM) },
    { label: 'D−', value: formatMeters(live.elevationLossM) },
    { label: `D+ ${recentWindowLabel(options)}`, value: formatMeters(live.recentGainM) },
  ];
};

/** Durée d'un bord : m:ss, h:mm:ss au-delà d'une heure. */
const formatLegDuration = (ms: number): string => {
  const clock = formatClock(ms);
  return clock.startsWith('0:') ? clock.slice(2).replace(/^0(?=\d:)/, '') : clock;
};

/**
 * Un bord de voile en direct : cap moyen (le vent est inconnu, donc pas
 * d'amure), durée, vitesse moyenne et max sur 2 s. `leg` nul : `empty`.
 */
const LegCard = ({ title, leg, empty, activity }: { title: string; leg: LiveLeg | null; empty: string; activity: Activity }) => {
  const unit = effectiveSpeedUnit(activity);
  const distanceUnit = effectiveDistanceUnit(activity);
  const detail = leg
    ? `${leg.headingDeg === null ? 'cap —' : `cap ${roundBearingDeg(leg.headingDeg)}°`} · ${formatLegDuration(leg.endMs - leg.startMs)}`
    : empty;
  return (
    <div className="ui-stack-2">
      <div className="rec-leg-head">
        <span className="ui-bold">{title}</span>
        <span className="num ui-muted ui-text-s">{detail}</span>
      </div>
      <div className="rec-leg-grid">
        <Stat label="Moyenne" value={formatSpeed(leg?.averageSpeedMs ?? null, unit, distanceUnit)} />
        <Stat label={`Max (${LIVE_LEG_DEFAULTS.topDurationS} s)`} value={formatSpeed(leg?.maxSpeedMs ?? null, unit, distanceUnit)} />
      </div>
    </div>
  );
};

/**
 * Chiffres en grand quand la carte est réduite : ceux choisis pour l'activité
 * dans Réglages (`effectiveLiveFields`), déjà formatés.
 */
const LiveSummary = ({ items }: { items: { label: string; value: string }[] }) => (
  <Card>
    <div className="ui-stack-2">
      {items.map((item) => (
        <div key={item.label} className="rec-live-row">
          <span className="rec-live-label">{item.label}</span>
          {/* Une valeur longue (« sous Z1 · 142 ») passe à la ligne à son « · », jamais au milieu d'un morceau. */}
          <span className="num rec-live-value">
            {item.value.split(' · ').map((part, i) => (
              <Fragment key={i}>{i > 0 && ' · '}<span className="ui-nowrap">{part}</span></Fragment>
            ))}
          </span>
        </div>
      ))}
    </div>
  </Card>
);

/** Lignes de la carte réduite, dans les unités de l'activité, libellés tirés des options du calcul (`options`). */
const liveSummaryItems = (
  activity: Activity, context: Omit<LiveFieldContext, keyof LiveFieldUnits>, options: LiveStatsOptions,
): { label: string; value: string }[] => {
  const units: LiveFieldUnits = { speedUnit: effectiveSpeedUnit(activity), distanceUnit: effectiveDistanceUnit(activity), options };
  return effectiveLiveFields(activity).map((key) => ({
    label: liveFieldLabel(key, units),
    value: liveFieldValue(key, { ...units, ...context }),
  }));
};

/** Nom de chaque bloc dans le mode « ranger » (lot 360), et ce qu'il contient. */
const BLOCK_TEXT: Record<PageBlock, { name: string; detail: string }> = {
  commandes: { name: 'Pause et Arrêter', detail: "les commandes de l'enregistrement" },
  note: { name: 'Note', detail: "et le cadenas de l'écran" },
  etat: { name: 'GPS et activité', detail: "la ligne d'état" },
  trace: { name: 'Trace suivie', detail: 'son nom et ses boutons' },
  compteur: { name: 'Compteur', detail: 'anneau, répétitions, ses boutons' },
  balise: { name: 'Balise visée', detail: 'sa distance et son cap' },
  carte: { name: 'Carte', detail: 'le trajet en direct' },
  denivele: { name: 'Dénivelé', detail: 'celui de la trace suivie' },
  chiffres: { name: 'Grands chiffres', detail: 'ceux de la carte réduite' },
  coeur: { name: 'Cœur', detail: 'les battements, seuls' },
  encours: { name: 'En cours', detail: 'durée, vitesse, distance' },
  gps: { name: 'GPS détaillé', detail: 'points, précision, satellites' },
};
/** Un test guidé prend la place du compteur ; sans trace suivie, son bloc n'est que le bouton qui en choisit une. */
const TEST_BLOCK_TEXT = { name: 'Test', detail: 'la phase, la cible, ses boutons' };
const PICK_BLOCK_TEXT = { name: 'Suivre une trace', detail: 'le bouton pour en choisir une' };

/** Au repos et téléphone tourné : l'ordre de départ, les alertes après la trace suivie. */
const IDLE_SLOTS: readonly (PageBlock | 'alertes')[] = PAGE_BLOCKS.flatMap((id) => (id === 'trace' ? [id, 'alertes' as const] : [id]));

/** Carte de l'enregistrement en cours, réduite ou non, et dénivelé de la trace suivie, ouvert ou non ; mémorisé sur l'appareil. */
const RECORDING_SECTION_DEFAULTS = { carte: true, denivele: false, chiffres: true, compteur: true };

/**
 * « Arrêter » : tenu le temps réglé dans Réglages (2 s par défaut), pour qu'un
 * geste involontaire ne coupe pas la session ; un appui court le rappelle. À 0,
 * un simple appui arrête. Le grand cadran montre l'appui sous le doigt (`HoldButton`).
 * `inCounter` : le même arrêt, proposé par l'écran « Séance terminée » du compteur (lot 103).
 */
function StopButton({ status, inCounter = false }: { status: RecorderState['status']; inCounter?: boolean }) {
  const stop = useCallback(() => void stopRecording(), []);
  return (
    <HoldButton onHold={stop} getHoldMs={effectiveStopHoldMs} disabled={status === 'starting' || status === 'stopping'}
      size={inCounter ? undefined : 'l'} compact style={inCounter ? undefined : { flex: 1 }} lead={<span className="ui-record-dot ui-record-dot--stop" />}
      dialTitle={inCounter ? "Arrêter l'enregistrement" : 'Arrêter'}
      label={status === 'stopping' ? 'Enregistrement du fichier…' : inCounter ? "Arrêter l'enregistrement" : 'Arrêter'} />
  );
}

/** Durée du retour du bouton « Note », en millisecondes. */
const NOTE_FEEDBACK_MS = 3000;
/** Vibration qui confirme une note posée, en millisecondes. */
const NOTE_BUZZ_MS = 80;

/**
 * Bouton « Note » : pose un repère à cet instant et à la dernière position
 * (`addRecordingMark`), sans rien saisir, puisqu'on est en mouvement ; il se
 * nomme ensuite dans l'analyse. Le bouton dit lui-même « Note N posée »
 * quelques secondes, et le téléphone vibre.
 */
function NoteButton({ className }: { className?: string }) {
  const [feedback, setFeedback] = useTransientValue<string>(NOTE_FEEDBACK_MS);
  const note = () => {
    const added = addRecordingMark();
    setFeedback(added ? `Note ${added.n} posée` : 'Pas encore de position : note impossible');
    if (added) void buzz(NOTE_BUZZ_MS).catch(() => undefined);
  };
  return (
    <Button variant="secondary" size="l" compact block className={className ? `ui-btn--hold ${className}` : 'ui-btn--hold'} onClick={note} aria-live="polite">
      <IconFlag size={20} />
      {feedback ?? 'Note'}
    </Button>
  );
}

/**
 * Cadenas à droite de « Note » (téléphone seulement) : fige l'écran dans son orientation du moment, pour qu'un
 * geste ne le fasse pas tourner pendant la séance ; un second toucher le libère, l'arrêt de l'enregistrement aussi
 * (`AppShell`).
 */
function OrientationLockButton() {
  const locked = useSyncExternalStore(subscribeOrientationLock, isOrientationLocked);
  return (
    <Button variant={locked ? 'primary' : 'secondary'} size="l" compact aria-pressed={locked} onClick={() => lockOrientation(!locked)}
      aria-label={locked ? "Libérer l'orientation de l'écran" : "Figer l'écran dans son orientation"}
      title={locked ? 'Orientation figée : toucher pour la libérer' : "Figer l'écran dans son orientation"}>
      <IconLock size={20} open={!locked} />
    </Button>
  );
}

/** Écran gardé allumé tant que `on`, sur la page qui le demande seulement. */
const useScreenOnWhile = (on: boolean): void => {
  useEffect(() => {
    if (!on) return undefined;
    keepScreenOn(true, 'recording');
    return () => keepScreenOn(false, 'recording');
  }, [on]);
};

/**
 * Case d'une mesure proposée au départ (sauts, cadence, ceinture, pumping) et
 * son explication dessous ; `children` après elle (état de la ceinture).
 */
function CaptureOption({ label, checked, disabled, onChange, note, noteAlert, children }: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
  note: React.ReactNode;
  /** La note s'affiche dans un cadre d'alerte rouge (état qui empêche la mesure demandée, lot 232). */
  noteAlert?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="ui-stack-1">
      <label className="ui-row-10 ui-center">
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
      {noteAlert
        ? <div className="ui-alert ui-alert--danger rec-alert-link">{note}</div>
        : <span className="ui-muted ui-text-s rec-indent">{note}</span>}
      {children}
    </div>
  );
}

/** Trace suivie : itinéraire, ou balises d'un parcours de voile ; `null` sans trace. */
interface FollowedProps {
  followed: FollowedTrace | null;
  /** Balises d'un parcours guidé (voile, surf), `null` hors parcours : l'avancement se compte alors le long de la trace. */
  courseMarksOf: LatLon[] | null;
}

/**
 * Carte du direct, ou aperçu de la trace suivie au repos : redessinée à chaque
 * position (position et cap), à chaque calcul du direct (trace, avancement) et
 * à chaque pas du guidage, sans le reste de la page.
 */
function RecordingMap({ busy, followed, courseMarksOf, liveActivity, family, onReduce, hoverPoints }: FollowedProps & {
  busy: boolean;
  liveActivity: Activity | null;
  family: SportFamily;
  onReduce: () => void;
  /** Lignes du graphe de dénivelé ouvert : son survol pose un repère sur la carte. */
  hoverPoints?: ReadonlyArray<{ lat: number; lon: number }>;
}) {
  // La carte suit chaque position gardée, et en pause manuelle chaque position reçue (le GPS reste allumé), avec son cap ;
  // pendant le calage du GPS au départ, la dernière position reçue, pas encore gardée.
  const livePosition = useLivePosition();
  const notes = useRecorderSelector((s) => s.marks);
  // Incertitude de la position pendant le calage du GPS : un cercle autour d'elle, effacé quand la trace commence. En
  // pause manuelle, plus de cercle : l'incertitude n'y est plus relevée, son rayon serait périmé.
  const settlingAccuracyM = useRecorderSelector((s) => (isManualPause(s) ? null : s.settlingAccuracyM));
  const live = useLiveRecording();
  const markGuide = useMarkGuide();
  /** Balises laissées derrière soi : toutes celles d'avant la visée. */
  const leftMarks = markGuide.active ? markGuide.target : 0;
  // Avancement sur la trace suivie, recalculé avec la trace en direct (toutes les 2 s au plus).
  const progress = busy && followed && !courseMarksOf ? live.progress : null;
  // Au mètre près : un nouveau calcul sans avancée ne redécoupe pas la trace suivie, et la carte ne la redessine pas.
  const progressM = progress ? Math.round(progress.progressM) : null;
  const guide = useMemo(() => {
    // Sur un parcours de balises, il va de balise en balise : fait jusqu'à la dernière laissée, à faire ensuite.
    if (courseMarksOf) return { done: courseMarksOf.slice(0, leftMarks), remaining: courseMarksOf.slice(Math.max(0, leftMarks - 1)) };
    return followed && progressM !== null ? splitFollowedTrace(followed, progressM) : { done: [], remaining: followed?.points ?? [] };
  }, [followed, progressM, courseMarksOf, leftMarks]);
  const mapMarks = useMemo(
    () => (courseMarksOf ? courseMarks(courseMarksOf, markGuide.active ? markGuide : null) : undefined),
    [courseMarksOf, markGuide]
  );
  const travel = busy ? travelHeading(getLiveHeadingFixes()) : undefined;
  // Une position de la pause manuelle n'est pas gardée : aucun trait ne la joint à la trace.
  const position = busy ? livePosition : null;
  const positionSegment = position !== null && position === getLastFix() ? getLiveSegmentCount() - 1 : null;
  return (
    // Au repos, un aperçu de la trace suivie, sans position : remonté à chaque trace pour s'y cadrer. Sur un téléphone
    // tourné, la carte se fixe à droite (`RecordingPage.css`).
    <div className="rec-map">
      <LiveMap key={busy ? 'direct' : `apercu-${followed?.name}-${followed?.points.length}`}
        segments={busy ? live.segments : []} position={position} positionSegment={positionSegment} height="45vh"
        accuracyM={busy ? settlingAccuracyM : null}
        guide={guide.remaining} guideDone={guide.done} travel={travel}
        marks={mapMarks} validationRadiusM={markGuide.active ? markGuide.validationRadiusM : undefined}
        notes={busy ? notes : undefined}
        hoverPoints={hoverPoints}
        color={FAMILY_SHADES[liveActivity ? sportFamily(liveActivity.base) : 'voile'][0]}
        family={liveActivity ? activityFamily(liveActivity) : family}
        overlay={busy ? (
          <Button size="s" onClick={onReduce} className="rec-tool-shadow">
            Réduire la carte
          </Button>
        ) : undefined} />
    </div>
  );
}

/** Carte du guidage vers la balise visée, pendant un parcours guidé : redessinée à chaque pas du guidage seulement. */
function MarkGuideSlot({ activity }: { activity: Activity }) {
  const markGuide = useMarkGuide();
  return markGuide.active ? <MarkGuideCard view={markGuide} activity={activity} /> : null;
}

/**
 * Secours de la ceinture à proposer pendant l'enregistrement (`beltRetryOffer`, lot 232), `null` sans rien à proposer.
 * `underAlert` : ils vont sous l'alerte rouge, quand elle parle de la ceinture ; sinon dans le bloc du cœur. Un seul jeu
 * de boutons, comme pour le GPS.
 */
const useBeltRescue = () => {
  const status = useRecorderSelector((s) => s.status);
  const heartRate = useRecorderSelector((s) => s.heartRate);
  const beltLost = useRecorderSelector((s) => s.beltLost);
  const beltAside = useRecorderSelector((s) => s.beltAside);
  const retrying = useRecorderSelector((s) => s.beltRetrying);
  const withPositions = useRecorderSelector((s) => s.sport === null || hasPositions(s.sport));
  const input = { active: status === 'recording' || status === 'paused', withPositions, heartRate, beltLost, beltAside };
  const offer = beltRetryOffer(input);
  const underAlert = useRecorderSelector((s) => recorderAlertText(s.alerts) !== null) && beltRetryUnderAlert(input);
  return offer.retry || offer.stop || offer.retake ? { offer, retrying, underAlert } : null;
};

/** Secours de la ceinture sous l'alerte rouge, quand c'est elle qui la dit perdue. */
function BeltAlertRescue() {
  const rescue = useBeltRescue();
  return rescue?.underAlert ? <BeltRescue rescue={rescue} /> : null;
}

/**
 * Boutons de secours de la ceinture : « Réessayer » une ceinture cherchée, perdue ou injoignable, « Arrêter de chercher »
 * (sans confirmation : « Reprendre la ceinture » la rend), et « Reprendre la ceinture » après l'abandon. Aucun ne touche
 * à la trace ni à la notification.
 */
function BeltRescue({ rescue: { offer, retrying, underAlert } }: { rescue: NonNullable<ReturnType<typeof useBeltRescue>> }) {
  return (
    <div className="rec-rescue">
      {!underAlert && offer.stop && <span className="ui-muted">Sans elle, l'enregistrement continue, sans cardio.</span>}
      <span className="rec-rescue__actions">
        {offer.retry && (
          <Button size="s" disabled={retrying} onClick={() => void retryRecordingBelt()}>
            {retrying ? 'nouvelle tentative…' : 'Réessayer'}
          </Button>
        )}
        {offer.stop && <Button size="s" onClick={stopRecordingBeltSearch}>Arrêter de chercher</Button>}
        {offer.retake && (
          <Button size="s" disabled={retrying} onClick={() => void retakeRecordingBelt()}>
            {retrying ? 'nouvelle tentative…' : 'Reprendre la ceinture'}
          </Button>
        )}
      </span>
    </div>
  );
}

/**
 * Attente de la première position (`gpsWaitText`, lot 384), seule redessinée chaque seconde. Le conseil des 30 s prend
 * sa propre ligne sous la rangée (CSS) : « Réessayer » reste à sa place quand il paraît.
 */
function GpsWaiting({ sinceMs }: { sinceMs: number }) {
  const { line, hint } = gpsWaitText(sinceMs, useNow(1000));
  return (
    <>
      <span className="rec-rescue__wait ui-muted">{line}</span>
      {hint && <span className="rec-rescue__hint ui-muted">{hint}</span>}
    </>
  );
}

/**
 * Boutons de secours du GPS pendant l'enregistrement (`gpsRetryOffer`, lot 232) : « Réessayer » tant qu'aucune
 * position n'est venue ou que le GPS est perdu, hors pause manuelle, « nouvelle tentative… » quelques secondes après
 * l'appui ; « Activer la localisation » quand elle est coupée. `underAlert` : la rangée posée sous l'alerte rouge (GPS
 * perdu, localisation coupée) ; sinon sous la ligne d'état, avec l'attente écrite. Pendant le calage du GPS au départ,
 * à la même place, « le GPS se cale » et l'incertitude de la dernière position, sans bouton. Aucun ne touche à la
 * trace ni à la notification.
 */
function GpsRescue({ underAlert }: { underAlert: boolean }) {
  const status = useRecorderSelector((s) => s.status);
  const pausedReason = useRecorderSelector((s) => s.pausedReason);
  const awaitingFix = useRecorderSelector((s) => s.awaitingFix);
  const awaitingSinceMs = useRecorderSelector((s) => s.awaitingSinceMs);
  const settlingAccuracyM = useRecorderSelector((s) => s.settlingAccuracyM);
  const gpsLost = useRecorderSelector((s) => s.gpsLost);
  const locationOff = useRecorderSelector((s) => s.locationOff);
  const retrying = useRecorderSelector((s) => s.gpsRetrying);
  const offer = gpsRetryOffer({
    active: status === 'recording' || status === 'paused',
    manualPause: isManualPause({ status, pausedReason }),
    awaitingFix,
    settling: settlingAccuracyM !== null,
    gpsLost,
    locationOff,
  });
  if (offer.underAlert !== underAlert || (!offer.retry && !offer.openSettings && !offer.settling)) return null;
  return (
    <div className="rec-rescue">
      {offer.waiting && awaitingSinceMs !== null && <GpsWaiting sinceMs={awaitingSinceMs} />}
      {offer.settling && settlingAccuracyM !== null && (
        <span className="ui-muted">le GPS se cale (± {formatMeters(settlingAccuracyM)})</span>
      )}
      {(offer.retry || offer.openSettings) && (
        <span className="rec-rescue__actions">
          {offer.retry && (
            <Button size="s" disabled={retrying} onClick={() => void retryRecordingGps()}>
              {retrying ? 'nouvelle tentative…' : 'Réessayer'}
            </Button>
          )}
          {offer.openSettings && (
            <Button size="s" onClick={() => void openRecordingLocationSettings()}>Activer la localisation</Button>
          )}
        </span>
      )}
    </div>
  );
}

/**
 * Ce que suivent les chiffres du direct, grands ou petits : l'horloge, le
 * calcul, la ceinture et le guidage. Lu par ces seuls blocs : le reste de la
 * page n'est pas redessiné à chaque position. `clockShown` : le chiffre
 * « Heure » est affiché, l'horloge bat chaque seconde.
 */
const useLiveFigures = (activity: Activity | null, { followed, courseMarksOf }: FollowedProps, clockShown: boolean) => {
  const heartRate = useRecorderSelector((s) => s.heartRate);
  const clock = useRecordingClock(clockShown);
  // Calculé hors de la page, repris par la notification de l'enregistrement.
  const live = useLiveRecording();
  const markGuide = useMarkGuide();
  // Libellés sur les options du calcul du direct, celles de l'activité.
  const options = useMemo(() => (activity ? liveStatsOptionsFor(activity) : LIVE_STATS_DEFAULTS), [activity]);
  return { heartRate, ...clock, live, markGuide, options, progress: followed && !courseMarksOf ? live.progress : null };
};

/** Grands chiffres de la carte réduite, ou du téléphone tourné. */
function RecordingSummary({ clockShown, liveActivity, followed, courseMarksOf }: FollowedProps & {
  clockShown: boolean;
  liveActivity: Activity;
}) {
  const { heartRate, nowMs, durationMs, live, markGuide, options, progress } = useLiveFigures(liveActivity, { followed, courseMarksOf }, clockShown);
  return (
    <LiveSummary items={liveSummaryItems(liveActivity, {
      stats: live.stats,
      durationMs,
      nowMs,
      remainingM: courseMarksOf ? (markGuide.active ? markGuide.remainingM : null) : progress?.remainingM ?? null,
      headingDeg: travelHeading(getLiveFixes()).headingDeg ?? null,
      markDistanceM: markGuide.active ? markGuide.distanceM : null,
      markBearingDeg: markGuide.active ? markGuide.bearingDeg : null,
      heartRateBpm: heartRate?.bpm ?? null,
      heartRateZoneBounds: readHeartRateZoneBounds(liveActivity),
    }, options)} />
  );
}

/**
 * Le cœur, dans son propre bloc (lot 360) pour se ranger près du compteur : les battements, puis les secours de la
 * ceinture et les bornes de la course à bornes. Rien sans ceinture ni secours à proposer.
 */
function HeartBlock({ activity, folded }: { activity: Activity | null; folded: boolean }) {
  const heartRate = useRecorderSelector((s) => s.heartRate);
  const zoneAlert = useZoneAlert();
  const rescue = useBeltRescue();
  // Replié, les battements ne restent que si la ceinture ne mesure pas (FC perdue : une alerte).
  const bpmShown = heartRate !== null && (!folded || heartRate.state !== 'connected' || heartRate.bpm === null);
  const rescueShown = rescue !== null && !rescue.underAlert;
  const band = zoneAlert.active && activity ? zoneAlert.band : null;
  if (!bpmShown && !rescueShown && !band) return null;
  return (
    <section className="rec-heart" aria-label="Cœur">
      {bpmShown && <BpmTile belt={heartRate} target={zoneAlert.active ? zoneAlert.target : 0} />}
      {/* Ceinture cherchée, perdue, injoignable ou laissée (lots 198 et 232) : réessayer, y renoncer, la reprendre. */}
      {rescueShown && <BeltRescue rescue={rescue} />}
      {band && activity && <LiveHeartBand activity={activity} band={band} />}
    </section>
  );
}

/** Carte « En cours » : la durée, la trace suivie et les chiffres de l'activité, en tuiles ; les bords en voile. */
function RecordingFigures({ liveActivity, followed, courseMarksOf, followedLengthM, foldable, folded, onToggleFold }: FollowedProps & {
  /** Muscu (lot 228) : les tuiles de chiffres se replient ; `folded` : elles le sont, les alertes restent. */
  foldable: boolean;
  folded: boolean;
  onToggleFold: () => void;
  liveActivity: Activity | null;
  followedLengthM: number;
}) {
  const { heartRate, durationMs, live, markGuide, options, progress } = useLiveFigures(liveActivity, { followed, courseMarksOf }, false);
  return (
    <Card heading="En cours">
      {!folded && (
        <div style={STAT_GRID}>
          <Stat label="Durée" value={formatClock(durationMs)} />
          {liveActivity && followed && (courseMarksOf && markGuide.active
            ? courseStatItems(liveActivity, markGuide)
            : followStatItems(liveActivity, progress, followedLengthM)
          ).map((item) => <Stat key={item.label} {...item} />)}
          {liveActivity && liveStatItems(liveActivity, live.stats, heartRate?.bpm ?? null, options, heartRate !== null)
            .map((item) => <Stat key={item.label} {...item} />)}
        </div>
      )}
      {foldable && <Button size="s" variant="secondary" onClick={onToggleFold}>{folded ? 'Afficher les chiffres' : 'Réduire les chiffres'}</Button>}
      {liveActivity && sportFamily(liveActivity.base) === 'voile' && (
        <div className="rec-grid-fit">
          <LegCard title="Bord en cours" leg={live.stats.legs.current}
            empty={live.stats.movingTimeMs > 0 ? 'en manœuvre' : 'pas encore'} activity={liveActivity} />
          <LegCard title="Bord précédent" leg={live.stats.legs.previous} empty="pas encore" activity={liveActivity} />
        </div>
      )}
    </Card>
  );
}

/**
 * Partie « GPS » : durée couverte par les positions, points, intervalle, trou,
 * précision et satellites ; redessinée à chaque position, à part du reste. Les
 * satellites sont suivis sur le téléphone tant que le GPS tourne (coupé en
 * pause manuelle), que la partie soit affichée ou non.
 */
function RecordingGpsCard({ busy, liveHeartOnly, deviceGps }: {
  busy: boolean;
  liveHeartOnly: boolean;
  /** GPS du téléphone (pas le navigateur, pas un rejeu) : le nombre de satellites a un sens. */
  deviceGps: boolean;
}) {
  const stats = useRecorderSelector((s) => s.stats);
  const recording = useRecorderSelector((s) => s.status === 'recording');
  const satellites = useSatellites(deviceGps && recording);
  const firstFixWaitMs = useRecorderSelector((s) => s.firstFixWaitMs);
  if (!((busy || stats.pointCount > 0) && !liveHeartOnly)) return null;
  // Durée couverte par les positions : celle du GPS ; la durée affichée de la session suit l'horloge (`useRecordingClock`).
  const pointsDurationMs = recordingDurationMs(stats);
  const meanIntervalS = stats.pointCount > 1 ? pointsDurationMs / 1000 / (stats.pointCount - 1) : null;
  return (
    <Card heading={busy ? undefined : 'Dernier enregistrement'}>
      <details open={!busy}>
        <summary className="ui-eyebrow rec-summary">GPS</summary>
        <div style={STAT_GRID}>
          <Stat label="Durée" value={formatClock(pointsDurationMs)} />
          <Stat label="Points" value={String(stats.pointCount)} />
          <Stat label="Intervalle moyen" value={meanIntervalS === null ? '—' : `${formatDecimal(meanIntervalS, 1)} s`} />
          <Stat label="Plus long trou" value={`${Math.round(stats.longestGapS)} s`} />
          <Stat label="Précision" value={stats.lastAccuracyM === null ? '—' : `${Math.round(stats.lastAccuracyM)} m`} />
          {busy && deviceGps && (
            <Stat label="Satellites utilisés" value={satellites === null ? '—' : `${satellites.used} sur ${satellites.visible}`} />
          )}
          {/* Attente de la première position (lot 384), encore lisible après l'arrêt. */}
          {deviceGps && (busy || firstFixWaitMs !== null) && (
            <Stat label="Première position" value={firstFixWaitMs === null ? '—' : `après ${formatShortDuration(firstFixWaitMs / 1000)}`} />
          )}
        </div>
      </details>
    </Card>
  );
}

function RecordingScreen() {
  const status = useRecorderSelector((s) => s.status);
  const pausedReason = useRecorderSelector((s) => s.pausedReason);
  const recordedActivity = useRecorderSelector((s) => s.activity);
  const sourceLabel = useRecorderSelector((s) => s.sourceLabel);
  const measuringMotion = useRecorderSelector((s) => s.measuringMotion);
  // Une ceinture suit l'enregistrement : sans elle, une muscu est chronométrée, sans FC (lot 210).
  const liveWithBelt = useRecorderSelector((s) => s.heartRate !== null);
  const motionSetup = useRecorderSelector((s) => s.motionSetup);
  const pending = useRecorderSelector((s) => s.pending);
  const rangeFailed = useRecorderSelector((s) => s.rangeFailed);
  const saved = useRecorderSelector((s) => s.saved);
  const error = useRecorderSelector((s) => recorderAlertText(s.alerts));
  const manualPause = isManualPause({ status, pausedReason });
  const autoPause = isAutoPause({ status, pausedReason });
  // Session rangée trouvée en ouvrant la page : sa carte reste, l'analyse ne s'ouvre pas d'elle-même (lot 212).
  const [savedAtMount] = useState(saved);
  const followed = useFollowedTrace();
  const [picking, setPicking] = useState(false);
  // Choix de trace refermé au démarrage comme à l'arrêt : celui du repos propose une activité, celui d'en route non.
  const [pickingIdle, setPickingIdle] = useState(status === 'idle');
  if (pickingIdle !== (status === 'idle')) {
    setPickingIdle(status === 'idle');
    setPicking(false);
  }
  const native = isNativeApp();
  const { open: shown, toggle: toggleShown } = useOpenSections<'carte' | 'denivele' | 'chiffres' | 'compteur'>('recording', RECORDING_SECTION_DEFAULTS);

  // Famille puis activité : celle demandée par l'adresse (« Lancer » d'une page de l'Entraînement, `?activite=`),
  // sinon celle de la trace suivie, sinon la dernière enregistrée.
  // Seules les visibles sont proposées : une activité cachée dans Réglages n'est pas reprise (§10, point 100).
  const [params] = useSearchParams();
  const { activities, families, isShown } = useVisibility();
  const shownActivities = useMemo(() => activities.filter(isShown), [activities, isShown]);
  const [chosenId, setChosenId] = useState<string | null>(() => {
    const last = lastRecordActivity();
    const asked = shownActivities.find((a) => a.id === params.get('activite'));
    // FC de nuit demandée par l'adresse (lot 213) sans activité de test lisible : la dernière enregistrée des tests, sinon la première.
    const askedTest = params.get('test') === NIGHT_HR_TEST.id && !(asked && isTestSport(asked.base))
      ? lastRecordedOrFirst(shownActivities.filter((a) => isTestSport(a.base)))
      : null;
    return (askedTest ?? asked ?? shownActivities.find((a) => a.id === followed?.activityId) ?? (last && isShown(last) ? last : null) ?? shownActivities[0])?.id ?? null;
  });
  const chosen = activities.find((a) => a.id === chosenId) ?? null;
  const [family, setFamily] = useState<SportFamily>(chosen ? sportFamily(chosen.base) : families[0] ?? 'voile');
  const familyActivities = activitiesOfFamily(shownActivities, family);
  const pickFamily = (next: SportFamily) => {
    setFamily(next);
    setChosenId(activitiesOfFamily(shownActivities, next)[0]?.id ?? null);
  };
  const pickActivity = (activity: Activity) => {
    setFamily(sportFamily(activity.base));
    setChosenId(activity.id);
  };
  // Entraînement : le type d'abord (Fractionné, Tests, Muscu), puis ses activités (à pied, vélo), 24/10.
  const kinds = family === 'fractionne' ? trainingKindsOf(familyActivities) : [];
  const chosenKind = kinds.length > 0 && chosen ? trainingKind(chosen.base) : null;
  const rowActivities = chosenKind ? familyActivities.filter((a) => trainingKind(a.base) === chosenKind) : familyActivities;
  /** Un type choisi : la dernière activité enregistrée de ce type, sinon la première. */
  const pickKind = (kind: TrainingKind) => {
    setChosenId(lastRecordedOrFirst(familyActivities.filter((a) => trainingKind(a.base) === kind))?.id ?? null);
  };
  // Tests : le test choisi sous « Tests » (rangée « Test »), celui de l'adresse (`&test=`, « Lancer » d'un protocole), sinon la FC max.
  // La FC repos s'y choisit aussi, mais se fait sur sa page, sans enregistreur ni GPS (les sessions sans GPS viendront avec la muscu).
  // La FC de nuit (lot 213) s'y choisit de même, et part par l'enregistreur, sur l'activité de base de son calcul.
  const [testId, setTestId] = useState<FitnessTestId | RestingHrTestId | NightHrTestId>(() => {
    const asked = params.get('test');
    return isFitnessTestId(asked) || asked === RESTING_HR_TEST.id || asked === NIGHT_HR_TEST.id ? asked : 'fc-max';
  });
  const isTest = chosen !== null && isTestSport(chosen.base);
  const nightChosen = isTest && testId === NIGHT_HR_TEST.id;
  /** Activité du départ : la choisie, sauf la FC de nuit, qui part sur celle de son calcul (ceinture, sans GPS, réglages). */
  const startActivity = nightChosen ? NIGHT_ACTIVITY : chosen;
  // Muscu et FC de nuit : sans position, la ceinture (ou le chrono seul, lot 210), ni source ni trace à suivre.
  const heartOnly = startActivity !== null && !hasPositions(startActivity.base);
  const restingChosen = isTest && testId === RESTING_HR_TEST.id;
  const guidedTestId: FitnessTestId = isFitnessTestId(testId) ? testId : 'fc-max';
  const navigate = useNavigate();
  /** Une trace choisie propose son activité (celle de l'itinéraire, ou de la session). */
  const proposeActivityOf = (trace: FollowedTrace) => {
    const activity = shownActivities.find((a) => a.id === trace.activityId);
    if (activity) pickActivity(activity);
  };
  /** Changement d'activité en cours d'enregistrement : l'enregistreur la prend, la page la garde pour la suite. */
  const changeLiveActivity = (activity: Activity) => {
    changeRecordingActivity(activity);
    pickActivity(activity);
  };
  // Sauts : proposés seulement si l'activité les mesure (case de Réglages, 05/11), cochés d'office alors, sur le
  // téléphone seulement ; la case vaut pour cet enregistrement.
  const activityJumps = startActivity ? effectiveJumpSettings(startActivity) : null;
  const jumpSettings = activityJumps?.enabled === true ? activityJumps : null;
  const chosenActivityId = startActivity?.id ?? null;
  const [jumpPicked, setJumpPicked] = usePerActivityChoice(chosenActivityId, true);
  const measureJumps = startActivity !== null && jumpSettings !== null && jumpPicked;
  // Pumping foil : proposé par l'activité de surf ou de voile (foil et pumping cochés dans Réglages), coché d'office ; la case vaut pour cet enregistrement.
  const pumpingOffered = startActivity !== null && effectiveFoil(startActivity) === true && effectivePumping(startActivity) === true;
  const [pumpPicked, setPumpPicked] = usePerActivityChoice(chosenActivityId, true);
  const measurePumping = pumpingOffered && pumpPicked;
  // Virages du surf (lot 40) : proposés par l'activité (case « Mesurer les virages » de Réglages), cochés d'office ; la case vaut
  // pour cet enregistrement. Avec le pumping, une seule capture.
  const turnsOffered = startActivity !== null && effectiveTurns(startActivity) === true;
  const [turnsPicked, setTurnsPicked] = usePerActivityChoice(chosenActivityId, true);
  const measureTurns = turnsOffered && turnsPicked;
  // Cadence à pied : proposée par l'activité (course, marche, fractionné à pied), cochée d'office sauf si Réglages la décoche ; la case vaut pour cet enregistrement.
  const cadenceSetting = startActivity ? effectiveCadence(startActivity) : null;
  const [cadencePicked, setCadencePicked] = usePerActivityChoice(chosenActivityId, cadenceSetting ?? false);
  const measureCadence = startActivity !== null && cadenceSetting !== null && cadencePicked;
  // Ceinture cardio : proposée par l'activité (course, vélo, fractionné), cochée d'office si Réglages le dit, et toujours pour un test ;
  // la case vaut pour cet enregistrement.
  const heartRateOffered = startActivity ? effectiveHeartRate(startActivity) : null;
  const heartRateSetting = heartRateOffered === null ? null : heartRateOffered || isTest;
  // Appareil actif, changé d'un geste par « Changer » s'il y en a plusieurs de retenus (lot 198) ; jamais une fois parti.
  const [retainedBelt, setRetainedBelt] = useState<HeartRateBelt | null>(savedBelt);
  const retainedBelts = useMemo(() => savedBelts(), []);
  const [choosingBelt, setChoosingBelt] = useState(false);
  const pickBelt = (next: HeartRateBelt) => {
    chooseSavedBelt(next);
    setRetainedBelt(savedBelt());
    setChoosingBelt(false);
  };
  // Dans le navigateur, la muscu prend la FC d'exemple.
  const belt = heartOnly && !native ? EXAMPLE_BELT : retainedBelt;
  const withoutBeltNote = nightChosen ? NIGHT_WITHOUT_BELT_NOTE : WITHOUT_BELT_NOTE;
  // Noms montrés : un nom porté par deux appareils prend la fin de leur adresse.
  const retainedLabels = useMemo(() => beltLabels(retainedBelts), [retainedBelts]);
  const beltLabel = belt === null ? '' : retainedLabels[retainedBelts.findIndex((b) => b.address === belt.address)] ?? belt.name;
  // Muscu : cochée d'office, quel que soit Réglages, et elle se décoche (lot 210) ; rien n'est retenu d'une fois à l'autre.
  const [heartRatePicked, setHeartRatePicked] = usePerActivityChoice(chosenActivityId, heartOnly || (heartRateSetting ?? false));
  const measureHeartRate = startActivity !== null && heartRateSetting !== null && belt !== null && !restingChosen && heartRatePicked;
  const [motionCaps, setMotionCaps] = useState<MotionCapabilities | null>(null);
  useEffect(() => {
    let alive = true;
    void getMotionCapabilities().then((caps) => { if (alive) setMotionCaps(caps); });
    return () => { alive = false; };
  }, []);
  const [sourceChoice, setSourceChoice] = useState<SourceChoice>('device');
  const [replay, setReplay] = useState<ReplayTrack | null>(null);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [replaySpeed, setReplaySpeed] = useState(60);

  const busy = status !== 'idle';
  // Ceinture cochée : connectée dès maintenant, avant le départ, pour voir qu'elle répond.
  const beltWarmup = useBeltWarmup(belt, (heartOnly || (native && sourceChoice === 'device')) && measureHeartRate && !busy && pending === null);
  const beltLive = useBeltLive();
  const { status: permissions } = usePermissions();
  // Batterie restreinte (lot 232) : dite au repos par son alerte et son bouton, donc retirée de la note de bas de page.
  const batteryAlertShown = native && !busy && pending === null && batteryRestricted(permissions);
  const missingPermissions = (permissions ? missingOf(permissions, savedBelt() !== null) : [])
    .filter((key) => !(batteryAlertShown && key === 'battery'));
  const analyzing = useRecorderSelector((s) => s.analyzing);
  // Muscu : « Démarrer » jamais grisé, sans la ceinture la séance est chronométrée (lot 210).
  const canStart = !busy && pending === null && chosen !== null && !restingChosen
    && (heartOnly || sourceChoice === 'device' || replay !== null);
  // Zone visée : bips de sortie de zone, proposés avec la ceinture connectée et les zones de Pratiquant, jamais pour un test ;
  // « aucune » à chaque ouverture de la page.
  const zoneBounds = startActivity ? readHeartRateZoneBounds(startActivity) : null;
  const [zonePicked, setZonePicked] = usePerActivityChoice<ZoneTarget>(chosenActivityId, 0);
  const zoneOffered = !isTest && measureHeartRate && beltLive.state === 'connected'
    && (heartOnly || (native && sourceChoice === 'device')) && zoneBounds !== null;
  // Course à bornes (05/11) : en Entraînement seulement, aux conditions de la zone visée ; « aucun » à chaque ouverture
  // de la page, les dernières bornes de l'activité pré-remplies.
  const guideOffered = zoneOffered && startActivity !== null && activityFamily(startActivity) === 'fractionne';
  const [guidePicked, setGuidePicked] = usePerActivityChoice<HeartGuideMode>(chosenActivityId, 'aucun');
  const guideMode: HeartGuideMode = guideOffered ? guidePicked : 'zone';
  const [bandPicked, setBandPicked] = usePerActivityChoice<HeartBandPicks | null>(chosenActivityId, null);
  const bandPicks = bandPicked ?? (startActivity ? readHeartBandPicks(startActivity.id) : null) ?? NO_BAND_PICKS;
  const guideZones = startActivity && guideOffered ? readHeartRateZones(startActivity) : null;
  /** Arme le guidage cardio choisi au départ : zone visée, bornes (retenues pour l'activité) ou rien. */
  const armHeartGuide = () => {
    if (!zoneOffered || guideMode === 'aucun') {
      armZoneAlert(0);
      return;
    }
    if (guideMode === 'bornes' && startActivity) {
      const band = armableBand(bandPicks, guideZones);
      if (band !== null) {
        rememberHeartBandPicks(startActivity.id, bandPicks);
        armHeartBand(band);
      } else {
        armZoneAlert(0);
      }
      return;
    }
    armZoneAlert(zonePicked);
  };
  const liveActivity = recordedActivity ?? startActivity;
  // Session sans position, en cours ou choisie : ni carte, ni GPS, ni trace suivie.
  const liveHeartOnly = liveActivity !== null && !hasPositions(liveActivity.base);
  const mapReduced = busy && !shown.carte && !liveHeartOnly;
  // Téléphone tourné : les grands chiffres à gauche de la carte, sans avoir à la réduire.
  const landscape = usePhoneLandscape();
  const summaryShown = (mapReduced || (busy && landscape)) && liveActivity !== null && !liveHeartOnly;
  const clockShown = summaryShown && effectiveLiveFields(liveActivity).includes('clock');
  // Muscu (lot 228) : « Réduire les chiffres » replie aussi la tuile du cœur.
  const figuresFolded = liveHeartOnly && !shown.chiffres;
  // Compteur : pour le fractionné choisi (au repos) ou enregistré, pas pour un test, et tant qu'une séance ou le chrono est lancé.
  const counterOpen = useIntervalTimerOpen();
  const stopwatchOpen = useStopwatchOpen();
  const counterActivity = busy ? liveActivity : pending ? null : startActivity;
  const counterFamily = busy ? (liveActivity ? activityFamily(liveActivity) : null) : pending ? null : family;
  // Muscu : le compteur sur les séances du Timer, lançable avant ou pendant l'enregistrement ; pas pendant une nuit (lot 213).
  const counterTimer = counterActivity !== null && !hasPositions(counterActivity.base) && !isSilentSport(counterActivity.base);
  const showCounter = counterOpen || stopwatchOpen
    || (counterFamily === 'fractionne' && (counterActivity === null || isIntervalSport(counterActivity.base) || counterTimer));
  // Carte du test : à la place du compteur, pour un test guidé choisi au repos ou en cours ; la FC de nuit n'est pas guidée.
  const fitnessTest = useFitnessTest();
  const showTest = busy ? fitnessTest.active : pending === null && isTest && !restingChosen && !nightChosen;
  // Écran allumé tant qu'un enregistrement (pause comprise), une séance du compteur (pause comprise) ou le chrono en marche, sur cette page seulement.
  // Pas pendant une session silencieuse (FC de nuit, lot 213) : l'écran s'éteint comme d'ordinaire.
  const counterRunning = useIntervalTimerRunning();
  const stopwatchRunning = useStopwatchRunning();
  const silentLive = busy && liveActivity !== null && isSilentSport(liveActivity.base);
  useScreenOnWhile((busy && !silentLive) || counterRunning || stopwatchRunning);
  // Dans le navigateur, la ceinture d'exemple joue une FC de nuit pour ce test, choisi ou en cours (seul calcul
  // silencieux) ; rien à rendre en quittant la page : l'enregistrement en cours la garde, le prochain la repose.
  const nightBelt = liveActivity !== null && isSilentSport(liveActivity.base);
  useEffect(() => {
    setExampleBeltBpm(nightBelt ? exampleNightHr : null);
  }, [nightBelt]);

  // Parcours de balises : la trace suivie a des balises et l'activité navigue sur un parcours (voile, surf). L'avancement se compte par balises.
  const courseMarksOf = followed?.marks && liveActivity && usesMarkCourse(sportFamily(liveActivity.base)) ? followed.marks : null;
  const followedLengthM = useMemo(() => (followed ? followedTraceLengthM(followed) : 0), [followed]);
  // Dénivelé de la trace suivie : à terre, hors parcours de balises, si elle a une altitude.
  const followedHasElevation = useMemo(() => followed !== null && hasFollowedElevation(followed), [followed]);
  const elevationOffered = followedHasElevation && !pending && !courseMarksOf && liveActivity !== null && isLandTreatment(sportTreatment(liveActivity.base));
  const elevationShown = elevationOffered && shown.denivele;
  // Téléphone debout : le nom de la trace suivie sur sa ligne, ses boutons dessous.
  const phoneUpright = useNarrowScreen() && !landscape;
  // Trace à suivre choisie en route (lot 222) : seulement sans trace suivie (pour en changer, « Retirer » d'abord),
  // et sans changer ni l'activité ni la trace enregistrée.
  const recordingNow = status === 'recording' || status === 'paused';
  const pickOffered = busy ? recordingNow && !liveHeartOnly && followed === null : !pending && !heartOnly;

  const handleReplayFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const fixes = fixesFromRawPoints(parseGpx(await readPickedFile(file)).rawPoints);
      if (fixes.length < 2) throw new Error('Le fichier ne contient pas assez de points horodatés.');
      setReplay({ fileName: file.name, fixes });
      setReplayError(null);
    } catch (err) {
      setReplay(null);
      setReplayError(errorMessage(err, 'Lecture du fichier impossible.'));
    }
  };

  /** Ce que mesurent les capteurs pendant l'enregistrement : sauts (pumping et virages en surf, sauts et pumping en voile sur foil), cadence. */
  const motionWhat = (() => {
    const setup = motionSetup;
    const what: string[] = [];
    const treatment = liveActivity ? sportTreatment(liveActivity.base) : null;
    const pumpingToo = treatment === 'voile' && setup?.foil === true && liveActivity !== null && effectivePumping(liveActivity) === true;
    // Pumping seul en voile : les sauts n'ont pas été mesurés (case de Réglages ou de l'enregistrement décochée).
    const surfWhat = measurePumping && measureTurns ? 'Pumping et virages' : measureTurns ? 'Virages' : 'Pumping';
    if (setup?.jumps !== false) what.push(treatment === 'surf' ? surfWhat : pumpingToo ? (measureJumps ? 'Sauts et pumping' : 'Pumping') : 'Sauts');
    if (setup?.cadence) what.push(what.length > 0 ? 'cadence' : 'Cadence');
    return what.join(' et ');
  })();

  /** Dernier `start` rendu, relancé après la confirmation : la ceinture a pu se connecter entre-temps. */
  const latestStart = useRef<(confirmed: boolean) => void>(() => undefined);
  const askStart = (question: string) => askThen(question, () => latestStart.current(true));

  /** Départ ; `confirmed` : l'utilisateur a accepté de partir sans la ceinture, dont l'état est relu à cet instant. */
  const start = (confirmed: boolean) => {
    if (!chosen || !startActivity || (confirmed && !canStart)) return;
    if (heartOnly) {
      const beltConnected = measureHeartRate && beltLive.state === 'connected';
      if (nightChosen) {
        // FC de nuit (lot 213) : sans ceinture connectée, case décochée comprise, on demande, sans bloquer.
        if (!confirmed && !beltConnected) {
          askStart('Sans ceinture cardio connectée, ce test ne mesure rien. Démarrer quand même ?');
          return;
        }
      } else if (!confirmed && measureHeartRate && !beltConnected) {
        // Case cochée, ceinture pas encore connectée : on demande avant de partir sans elle (lot 210).
        askStart("La ceinture n'est pas connectée : partir sans elle ? La séance sera chronométrée, sans FC.");
        return;
      }
      // Une nuit n'est pas une activité de la liste : la dernière enregistrée reste celle d'avant.
      if (!nightChosen) rememberRecordActivity(chosen.id);
      // Ni zone ni bornes pour une nuit (un test) : rien d'armé.
      armHeartGuide();
      const heartRate = beltConnected ? belt : null;
      void beltWarmup.handOver(() => startRecording(startActivity, null, { heartRate }));
      return;
    }
    // Test de FC max sans ceinture connectée (ni FC dans le fichier rejoué) : on demande, sans bloquer. La VO2max (263b) s'en passe.
    const replayHasHr = sourceChoice === 'replay' && replay !== null && replay.fixes.some((f) => f.heartRateBpm !== undefined);
    const beltReady = native && sourceChoice === 'device' && measureHeartRate && beltLive.state === 'connected';
    if (!confirmed && isTest && guidedTestId === 'fc-max' && !beltReady && !replayHasHr) {
      askStart(`Aucune ceinture cardio connectée. Le test ${FITNESS_TESTS[guidedTestId].label} guide l'échauffement sur la FC et en mesure le maximum : `
        + "sans elle, ni l'un ni l'autre. Démarrer quand même ?");
      return;
    }
    rememberRecordActivity(chosen.id);
    if (isTest) armFitnessTest(guidedTestId);
    armHeartGuide();
    const source = sourceChoice === 'replay' && replay
      ? createReplaySource(replay.fixes, replaySpeed)
      : deviceLocationSource();
    const capture = motionCaps?.available === true && sourceChoice === 'device';
    const cadence = capture && measureCadence;
    const motion = capture && measureJumps && jumpSettings
      ? { placement: jumpSettings.placement, foil: effectiveFoil(chosen) ?? false, jumps: true, cadence }
      : capture && (measurePumping || measureTurns)
        // Pumping et virages : une seule capture, téléphone sur la poitrine.
        ? { placement: 'poitrine' as const, foil: effectiveFoil(chosen) ?? false, jumps: true, cadence: false }
        : cadence
          ? { placement: activityJumps?.placement ?? ('taille' as const), foil: false, jumps: false, cadence: true }
          : null;
    const heartRate = native && sourceChoice === 'device' && measureHeartRate ? belt : null;
    void beltWarmup.handOver(() => startRecording(chosen, source, { motion, heartRate }));
  };
  useEffect(() => {
    latestStart.current = start;
  });
  // Écran quitté sans changer de page (« ?minuterie ») : sa question part avec lui.
  useEffect(() => () => confirmDesk.dismiss(), []);

  // Blocs rangés par l'utilisateur (lot 360) : pendant un enregistrement, téléphone droit ou ordinateur. Tourné ou au
  // repos, la disposition ne change pas, alertes comprises.
  const { value: pageOrder, update: updatePageOrder } = useStoredRecord(STORAGE_KEYS.sections, 'recording-order', DEFAULT_PAGE_ORDER, readPageOrder);
  const alertsOnTop = busy && !landscape;
  const blockList = useRef<HTMLDivElement>(null);
  const arrangeButton = useRef<HTMLButtonElement>(null);
  /** Blocs à l'écran quand le mode « ranger » s'est ouvert, `null` hors de lui. */
  const [arranged, setArranged] = useState<readonly PageBlock[] | null>(null);
  if (arranged !== null && !alertsOnTop) setArranged(null);
  const arranging = arranged !== null && alertsOnTop;
  /** Seuls les blocs qui montrent quelque chose se rangent ; les autres gardent leur place. */
  const startArranging = () => setArranged([...(blockList.current?.children ?? [])]
    .filter((node) => node.childElementCount > 0)
    .map((node) => (node as HTMLElement).dataset.bloc as PageBlock));
  const holdBlocks = useAreaHold(startArranging, alertsOnTop && !arranging);
  const stopArranging = () => {
    setArranged(null);
    window.scrollTo(0, 0);
    // Rendu au clavier là où il était ; ce bouton ne se voit pas au doigt.
    requestAnimationFrame(() => arrangeButton.current?.focus({ preventScroll: true }));
  };
  const arrangedRows = arranging
    ? pageOrder.blocs.filter((id) => arranged.includes(id)).map((id) => ({
      id,
      ...(id === 'compteur' && !showCounter ? TEST_BLOCK_TEXT : id === 'trace' && !followed ? PICK_BLOCK_TEXT : BLOCK_TEXT[id]),
    }))
    : [];

  /**
   * Message de pause. Téléphone droit, il suit la ligne d'état et non les alertes du haut : paru ou retiré au-dessus
   * des boutons, il les ferait glisser sous le doigt (second appui sur « Reprendre » tombé sur « Note »).
   */
  const pauseMessage = (
    <>
      {manualPause && (
        <div className="ui-alert ui-alert--warning">
          {liveHeartOnly
            ? liveWithBelt ? 'En pause : les mesures de la ceinture ne sont pas gardées.' : 'En pause : la durée ne compte pas.'
            : `En pause : rien n'est compté ; le GPS reste allumé pour la carte${measuringMotion ? ', la mesure des capteurs est suspendue' : ''}.`}
        </div>
      )}
      {autoPause && (
        <div className="ui-alert ui-alert--warning">En pause automatique : aucun mouvement détecté. Reprend dès que vous bougez.</div>
      )}
    </>
  );

  /** Alertes et leurs boutons de secours : sous le titre pendant l'enregistrement, toujours au même endroit. */
  const alerts = (
    <>
      {!alertsOnTop && pauseMessage}

      {error && <div className="ui-alert ui-alert--danger">{error}</div>}
      {/* Sous l'alerte qui dit la panne (lot 232) : GPS perdu ou localisation coupée, ceinture perdue ou injoignable. */}
      {error && busy && !liveHeartOnly && sourceChoice === 'device' && <GpsRescue underAlert />}
      {error && busy && <BeltAlertRescue />}
      {batteryAlertShown && (
        // Prévient sans jamais empêcher le départ : l'état se relit au retour de l'écran d'Android.
        <div className="ui-alert ui-alert--danger ui-row-10 ui-center ui-wrap">
          <span className="ui-grow">Batterie restreinte : Android peut couper l'enregistrement, application fermée.</span>
          <Button size="s" onClick={() => void requestPermission('battery').catch(() => undefined)}>Autoriser</Button>
        </div>
      )}
    </>
  );

  const blocks: Record<PageBlock, ReactNode> = {
    commandes: busy && (
      <div className="ui-row-10">
        {status === 'recording' && (
          <Button variant="secondary" size="l" compact className="ui-btn--hold ui-grow" onClick={() => void pauseRecording()}>
            <IconPause size={20} />
            Pause
          </Button>
        )}
        {manualPause && (
          <Button variant="record" size="l" compact className="ui-btn--hold ui-grow" onClick={() => void resumeRecording()}>
            <IconPlay size={20} />
            Reprendre
          </Button>
        )}
        <StopButton status={status} />
      </div>
    ),
    note: recordingNow && (canLockOrientation() ? (
      <div className="ui-row-10">
        <NoteButton className="ui-grow" />
        <OrientationLockButton />
      </div>
    ) : <NoteButton />),
    etat: busy && (
      <>
        {/* Source du GPS et activité : au-dessus de la carte, pour rester visibles carte ouverte. */}
        <div className="rec-status">
          {sourceLabel && <span className="rec-status__source">{sourceLabel}</span>}
          {liveActivity && silentLive && (
            // Session silencieuse (FC de nuit, lot 213) : l'activité ne se change pas en route, une muscu ferait
            // revenir les sons ; son nom reste affiché.
            <span className="rec-status__activity">
              <span className="ui-eyebrow">Activité</span>
              <span>{liveActivity.name}</span>
            </span>
          )}
          {liveActivity && !silentLive && (
            // Changer d'activité en route, d'une famille à l'autre comprise : la session sera rangée sous la nouvelle.
            <label className="rec-status__activity">
              <span className="ui-eyebrow">Activité</span>
              <ActivitySelect
                activities={activities.filter((a) => hasPositions(a.base) === !liveHeartOnly)}
                value={liveActivity.id}
                extra={liveActivity}
                className="ui-field"
                disabled={status !== 'recording' && status !== 'paused'}
                onChange={changeLiveActivity} />
            </label>
          )}
        </div>
        {/* GPS sans position depuis le départ : « Réessayer », sous la ligne d'état (lot 232) ; pas pour un rejeu. */}
        {!liveHeartOnly && sourceChoice === 'device' && <GpsRescue underAlert={false} />}
        {measuringMotion && status !== 'paused' && (
          <div className="ui-alert">{motionWhat} : les capteurs du téléphone mesurent.</div>
        )}
        {alertsOnTop && pauseMessage}
      </>
    ),
    trace: (
      <>
        {busy && pickOffered && !picking && (
          // En route, sans trace suivie : en choisir une (lot 222), retirée par erreur par exemple.
          <div className="ui-row-10">
            <Button size="s" variant="ghost" onClick={() => setPicking(true)}>
              <IconRoute size={18} />
              Suivre une trace
            </Button>
          </div>
        )}

        {picking && pickOffered && (
          <FollowTracePicker onClose={() => setPicking(false)} onPicked={busy ? undefined : proposeActivityOf} />
        )}

        {followed && !liveHeartOnly && (
          <div className={`ui-alert ui-row-10 ui-center ui-wrap rec-follow${phoneUpright ? ' rec-follow--stacked' : ''}`}>
            <IconRoute size={18} />
            <span className="ui-grow">
              Trace suivie : <strong>{followed.name}</strong>{followed.source === 'session' ? ' (session)' : ''}
              {liveActivity && <> · {formatDistance(followedLengthM, effectiveDistanceUnit(liveActivity), 1)}</>}
            </span>
            {elevationOffered && (
              <Button size="s" variant={shown.denivele ? 'secondary' : 'ghost'} aria-pressed={shown.denivele} onClick={() => toggleShown('denivele')}>Dénivelé</Button>
            )}
            {/* Dans l'autre sens, avant comme pendant l'enregistrement (lot 222) ; pas sur un parcours de balises. */}
            {!courseMarksOf && <Button size="s" variant="ghost" onClick={reverseFollowedTrace}>Inverser</Button>}
            <Button size="s" variant="ghost" onClick={clearFollowedTrace}>Retirer</Button>
          </div>
        )}
      </>
    ),
    compteur: (
      <>
        {showCounter && <IntervalCard kind={counterTimer ? 'timer' : 'fractionne'} recording={busy} muscu={counterTimer}
          stopRecording={<StopButton status={status} inCounter />}
          fold={busy && liveHeartOnly ? { folded: !shown.compteur, onToggle: () => toggleShown('compteur') } : undefined} />}
        {showTest && <FitnessTestCard testId={guidedTestId} activity={liveActivity} />}
      </>
    ),
    balise: liveActivity && <MarkGuideSlot activity={liveActivity} />,
    carte: (
      <>
        {(busy || (followed && !pending)) && !mapReduced && !liveHeartOnly && (
          <RecordingMap busy={busy} followed={followed} courseMarksOf={courseMarksOf} liveActivity={liveActivity} family={family}
            onReduce={() => toggleShown('carte')} hoverPoints={elevationShown && followed ? followedProfile(followed).rows : undefined} />
        )}
        {/* Carte réduite : elle n'est plus dessinée, les vitesses prennent sa place ; tourné, elles sont à côté d'elle. */}
        {mapReduced && !liveHeartOnly && <Button variant="secondary" block onClick={() => toggleShown('carte')}>Afficher la carte</Button>}
      </>
    ),
    denivele: elevationShown && followed && liveActivity && <FollowedElevation trace={followed} activity={liveActivity} busy={busy} />,
    chiffres: summaryShown && <RecordingSummary clockShown={clockShown} liveActivity={liveActivity} followed={followed} courseMarksOf={courseMarksOf} />,
    coeur: busy && <HeartBlock activity={liveActivity} folded={figuresFolded} />,
    encours: busy && (
      <RecordingFigures liveActivity={liveActivity} followed={followed} courseMarksOf={courseMarksOf} followedLengthM={followedLengthM}
        foldable={liveHeartOnly} folded={figuresFolded} onToggleFold={() => toggleShown('chiffres')} />
    ),
    gps: <RecordingGpsCard busy={busy} liveHeartOnly={liveHeartOnly} deviceGps={native && sourceChoice === 'device'} />,
  };

  return (
    // FC de nuit en cours (lot 213) : la page en sombre et sobre, sur les variables du thème sombre (`ui-dark-scope`).
    <div className={`ui-page rec-page${silentLive ? ' rec-page--nuit ui-dark-scope' : ''}`}>
      {arranging ? (
        <PageArranger rows={arrangedRows} note={`L'enregistrement${counterRunning ? ' et le compteur continuent' : ' continue'}. Glissez les poignées.`}
          onMove={(id, to) => updatePageOrder((order) => movePageBlock(order, arrangedRows.map((r) => r.id), id, to))} onDone={stopArranging}>
          {alerts}
        </PageArranger>
      ) : (
        <>
          <PageHeader title={busy ? 'Enregistrement…' : 'Enregistrer'}
            subtitle={busy ? undefined : "Une position par seconde, gardée brute : l'analyse se fait ensuite."} />
          {alertsOnTop && <Button ref={arrangeButton} size="s" className="ui-spoken" onClick={startArranging}>Ranger la page</Button>}
          {alertsOnTop && alerts}
        </>
      )}

      {!busy && !pending && <Card className="rec-options">
        <div className="rec-test-form">
          {/* Boutons glissants en cascade : la famille, puis ses activités ; en Entraînement, le type d'entraînement entre les deux,
              et ses activités seulement s'il en a plusieurs ; sous Tests, le test et son protocole. */}
          <div className="ui-stack-2">
            <SegmentedControl fit label="Famille" items={families.map((f) => ({ key: f, label: FAMILY_LABEL[f] }))} value={family}
              accent={FAMILY_ACCENT[family]} onChange={pickFamily} />
            {kinds.length > 0 && (
              <SegmentedControl label="Type" items={kinds.map((k) => ({ key: k, label: TRAINING_KIND_LABEL[k] }))} value={chosenKind ?? kinds[0]}
                accent={FAMILY_ACCENT[family]} onChange={pickKind} />
            )}
            {rowActivities.length > (chosenKind ? 1 : 0) && (
              <SegmentedControl label="Activité" value={chosenId ?? ''} accent={FAMILY_ACCENT[family]} onChange={setChosenId}
                items={rowActivities.map((a) => ({ key: a.id, label: chosenKind ? kindActivityLabel(a, chosenKind) : a.name, title: a.name }))} />
            )}
            {isTest && (
              <>
                <SegmentedControl label="Test" value={testId} accent={FAMILY_ACCENT[family]} onChange={setTestId}
                  items={[
                    ...FITNESS_TEST_IDS.map((id) => ({ key: id, label: FITNESS_TESTS[id].label })),
                    { key: RESTING_HR_TEST.id, label: RESTING_HR_TEST.label },
                    { key: NIGHT_HR_TEST.id, label: NIGHT_HR_TEST.label },
                  ]} />
                <Link to={`/fractionne/tests/${testId}`} className="ui-text-s">Voir le protocole</Link>
              </>
            )}
          </div>
          {familyActivities.length === 0 && (
            <div className="ui-alert ui-alert--warning">
              Aucune activité {FAMILY_NOUN[family]} : ajoutez-en une dans <Link to="/parametres">Réglages</Link>.
            </div>
          )}

          {chosen && jumpSettings && native && !restingChosen && (
            <CaptureOption label="Mesurer les sauts" checked={measureJumps && motionCaps?.available === true} disabled={!motionCaps?.available}
              onChange={setJumpPicked}
              note={<>
                {motionCaps && !motionCaps.available
                  ? motionCaps.reason
                  : `Téléphone fixé au corps : ${JUMP_PLACEMENT_LABEL[jumpSettings.placement].toLowerCase()}${effectiveFoil(chosen) ? ', sur foil' : ''} (Réglages).`}
                {motionCaps?.available && motionCaps.accelMaxG !== null && motionCaps.accelMaxG < 8 &&
                  ` L'accéléromètre plafonne à ${Math.round(motionCaps.accelMaxG)} g : les chocs à l'atterrissage seront écrêtés.`}
              </>} />
          )}

          {chosen && cadenceSetting !== null && native && !restingChosen && (
            <CaptureOption label="Mesurer la cadence" checked={measureCadence && motionCaps?.available === true} disabled={!motionCaps?.available}
              onChange={setCadencePicked}
              note={motionCaps && !motionCaps.available
                ? motionCaps.reason
                : 'Téléphone porté sur soi, où vous voulez : poche, main, brassard, ceinture.'} />
          )}

          {chosen && heartRateSetting !== null && (native || heartOnly) && !restingChosen && (
            // Muscu : cochée d'office, elle se décoche ; sans elle, la séance est chronométrée (lot 210).
            // Case jamais grisée (lot 232) : elle montre la demande ; cochée sans ceinture retenue, la note passe en rouge.
            <CaptureOption label="Ceinture cardio" checked={heartRatePicked} disabled={false}
              onChange={setHeartRatePicked} noteAlert={belt === null && heartRatePicked}
              note={belt === null
                ? <>Aucune ceinture choisie : <Link to={SETTINGS_SENSORS_PATH}>Réglages</Link>, bloc « Connexion ».{heartOnly && ` ${withoutBeltNote}`}</>
                : belt === EXAMPLE_BELT
                  ? `FC d'exemple du navigateur, pour éprouver ${nightChosen ? 'le test' : 'la muscu'} : la vraie ceinture est sur le téléphone. ${withoutBeltNote}`
                  : <>
                    {`${beltLabel}, portée et humidifiée : elle n'émet qu'au contact de la peau.`}
                    {heartOnly && ` ${withoutBeltNote}`}
                    {retainedBelts.length >= 2 && (
                      <>{' '}<Button size="s" onClick={() => setChoosingBelt(true)}>Changer</Button></>
                    )}
                  </>}>
              {measureHeartRate && (sourceChoice === 'device' || heartOnly) && (
                <span className="ui-text-s rec-indent">
                  <BeltStatus state={beltLive.state} bpm={beltLive.bpm}
                    offText={beltWarmup.error ? `connexion impossible : ${beltWarmup.error}` : null}>
                    {/* Échec de la connexion, ou ceinture encore cherchée : un essai tout de suite, sans attendre le suivant (lot 232). */}
                    {warmupRetryShown(beltLive.state, beltWarmup.error !== null) && (
                      <Button size="s" disabled={beltWarmup.retrying} onClick={beltWarmup.retry}>
                        {beltWarmup.retrying ? 'nouvelle tentative…' : 'Réessayer'}
                      </Button>
                    )}
                    {/* Ceinture encore cherchée (lot 198) : on peut y renoncer, comme en décochant la case, muscu comprise (lot 210). */}
                    {(beltLive.state === 'connecting' || beltLive.state === 'searching' || beltLive.state === 'lost') && (
                      <Button size="s" onClick={() => setHeartRatePicked(false)}>Annuler la recherche</Button>
                    )}
                  </BeltStatus>
                </span>
              )}
            </CaptureOption>
          )}
          {choosingBelt && (
            // Appareil du prochain départ, parmi ceux retenus dans Réglages › Connexion : liste dessinée, jamais le menu d'Android.
            <ChoiceSheet label="Appareil cardio" onClose={() => setChoosingBelt(false)}>
              <div className="activity-select__heading"><strong>Appareil cardio</strong></div>
              {retainedBelts.map((b, i) => (
                <ChoiceOption key={b.address} label={retainedLabels[i]} selected={b.address === retainedBelt?.address} onClick={() => pickBelt(b)} />
              ))}
            </ChoiceSheet>
          )}

          {chosen && guideOffered && (
            // Entraînement : zone visée ou bornes de BPM (course à bornes, 05/11).
            <div className="ui-stack-1 rec-indent">
              <span className="ui-muted ui-text-s">Guidage cardio</span>
              <SegmentedControl label="Guidage cardio" value={guidePicked} onChange={setGuidePicked}
                items={HEART_GUIDE_MODES.map((mode) => ({ key: mode, label: HEART_GUIDE_LABEL[mode] }))} />
            </div>
          )}

          {chosen && zoneOffered && guideMode === 'zone' && (
            // Bips de sortie de zone : deux bips trop haut, trois trop bas, un au retour.
            <div className="ui-stack-1 rec-indent">
              <span className="ui-muted ui-text-s">Zone visée</span>
              <SegmentedControl label="Zone visée" value={String(zonePicked)} onChange={(key) => setZonePicked(Number(key) as ZoneTarget)}
                items={ZONE_TARGETS.map((zone) => ({ key: String(zone), label: zone === 0 ? 'aucune' : zoneLabel(zone) }))} />
            </div>
          )}

          {chosen && guideOffered && guideMode === 'bornes' && (
            // Mêmes bips que la zone visée, hors des bornes.
            <div className="rec-indent">
              <HeartBandPicker picks={bandPicks} onChange={setBandPicked} zones={guideZones} />
            </div>
          )}

          {chosen && pumpingOffered && native && (
            <CaptureOption label="Mesurer le pumping" checked={measurePumping && motionCaps?.available === true} disabled={!motionCaps?.available}
              onChange={setPumpPicked}
              note={motionCaps && !motionCaps.available
                ? motionCaps.reason
                : 'Téléphone fixé sur la poitrine : fréquence de pumping, distance par coup et décollage de chaque vol (Réglages).'} />
          )}

          {chosen && turnsOffered && native && (
            <CaptureOption label="Mesurer les virages" checked={measureTurns && motionCaps?.available === true} disabled={!motionCaps?.available}
              onChange={setTurnsPicked}
              note={motionCaps && !motionCaps.available
                ? motionCaps.reason
                : 'Téléphone fixé sur la poitrine : virages de chaque vague, plus fins que ceux du GPS (Réglages).'} />
          )}

          {restingChosen || heartOnly ? null : native ? (
            <div><span className="ui-eyebrow">Source</span> <span className="ui-ml-8">GPS du téléphone</span></div>
          ) : (
            <div className="ui-stack-8">
              <span className="ui-eyebrow">Source</span>
              <label>
                <input type="radio" checked={sourceChoice === 'device'} disabled={busy}
                  onChange={() => setSourceChoice('device')} /> GPS du navigateur
              </label>
              <label>
                <input type="radio" checked={sourceChoice === 'replay'} disabled={busy}
                  onChange={() => setSourceChoice('replay')} /> Rejeu d'un GPX, pour éprouver l'enregistrement
              </label>
              {sourceChoice === 'replay' && (
                <div className="rec-replay-row">
                  <input type="file" accept=".gpx" disabled={busy} onChange={handleReplayFile} />
                  <label>
                    Vitesse :{' '}
                    <select value={replaySpeed} disabled={busy} onChange={(e) => setReplaySpeed(Number(e.target.value))} className="ui-field ui-field--s">
                      {REPLAY_SPEEDS.map((s) => <option key={s} value={s}>×{s}</option>)}
                    </select>
                  </label>
                  {replay && <span className="ui-muted">{replay.fixes.length} points</span>}
                </div>
              )}
              {replayError && <div className="ui-danger-text">{replayError}</div>}
            </div>
          )}
        </div>
      </Card>}

      {!busy && !pending && nightChosen && (
        // FC de nuit (lot 213) : comment s'installer, avant « Démarrer ».
        <Card heading="Pour la nuit">
          <ul className="rec-night-steps">
            <li>Ceinture cardio humidifiée, bien ajustée, portée toute la nuit.</li>
            <li>Téléphone en charge près du lit, Bluetooth allumé.</li>
            <li>« Démarrer » au coucher, « Arrêter » au matin (bouton tenu).</li>
          </ul>
          <p className="ui-muted ui-text-s rec-night-note">
            Ni son ni vibration de toute la nuit, et l'écran s'éteint comme d'ordinaire : une ceinture perdue n'est dite que par
            écrit, dans la notification et sur cette page.
          </p>
        </Card>
      )}

      {!busy && (!pending && restingChosen ? (
        // FC repos : pas d'enregistrement, le test se fait sur sa page.
        <Card>
          <p className="rec-lead">
            Test de {RESTING_HR_TEST.durationS / 60} min, assis ou allongé, ceinture cardio portée, sans GPS : il se fait sur sa page.
          </p>
          <Button variant="record" size="l" block onClick={() => navigate(`/fractionne/tests/${RESTING_HR_TEST.id}`)}>
            Ouvrir le test
          </Button>
        </Card>
      ) : !pending && (
        // Au repos, la moitié du bouton choisit une trace à suivre ; l'un sous l'autre quand la place manque (écran
        // étroit, texte d'Android agrandi).
        <div className="rec-actions ui-row-10 ui-wrap">
          <Button variant="record" size="l" className="rec-action-btn" onClick={() => start(false)} disabled={!canStart}>
            <span className="ui-record-dot" />
            Démarrer
          </Button>
          {!heartOnly && (
            <Button variant="secondary" size="l" className="rec-action-btn" onClick={() => setPicking((p) => !p)} aria-expanded={picking}>
              <IconRoute size={20} />
              Suivre une trace
            </Button>
          )}
        </div>
      ))}

      {/* Un bloc garde sa place dans l'arbre, quel que soit l'ordre et pendant qu'on range : ni la carte, ni le compteur,
          ni un appui en cours ne sont remontés. */}
      <div ref={blockList} className={arranging ? 'rec-blocks rec-blocks--away' : 'rec-blocks'} onPointerDown={holdBlocks}>
        {(alertsOnTop ? pageOrder.blocs : IDLE_SLOTS).map((id) => (
          <div key={id} className="rec-block" data-bloc={id}>{id === 'alertes' ? alerts : blocks[id]}</div>
        ))}
      </div>

      {pending && <PendingSessionCard pending={pending} analyzing={analyzing} rangeFailed={rangeFailed} />}

      {saved && <SavedSessionCard key={saved.fileName + saved.location} saved={saved} arrivedHere={saved !== savedAtMount}
        activities={shownActivities} native={native} />}

      {native && !busy && !pending && (
        <p className="rec-footnote">
          {missingPermissions.length > 0 && (
            <>
              Pour un enregistrement écran éteint, il manque : {missingPermissions.map((key) => PERMISSION_LABEL[key].toLowerCase()).join(', ')}
              {' '}(<Link to="/parametres">Réglages</Link>, bloc « Autorisations »).{' '}
            </>
          )}
          Pendant l'enregistrement, ne pas balayer l'application hors des applications récentes.
        </p>
      )}

      {/* Tout en bas, hors des blocs qui se rangent, sa hauteur toujours gardée : parue ou retirée, elle ne déplace rien. */}
      {!arranging && (busy ? !liveHeartOnly : !pending && !heartOnly && !restingChosen) && <RecordingSunset />}
    </div>
  );
}

/**
 * Enregistrer en mode Timer : la carte du compteur seule, sur les séances du
 * Timer, écran allumé tant qu'une séance ou le chrono tourne. Rien n'y
 * démarre le GPS ; « Enregistrer une session » rend la page ordinaire.
 */
function TimerScreen() {
  const counterRunning = useIntervalTimerRunning();
  const stopwatchRunning = useStopwatchRunning();
  useScreenOnWhile(counterRunning || stopwatchRunning);
  return (
    <div className="ui-page rec-page" style={{ '--help-accent': FAMILY_ACCENT.fractionne } as React.CSSProperties}>
      <PageHeader title="Timer" back={{ to: WORKOUT_LISTS.timer.listPath, label: 'Séances' }}
        subtitle="Le compteur seul : sans GPS, aucune session n'est enregistrée." />
      <IntervalCard kind="timer" recording={false} />
      <Link to="/enregistrer" replace className="rec-link-start">Enregistrer une session</Link>
    </div>
  );
}

/** Enregistrer : en mode Timer (`?minuterie`) tant que rien n'enregistre, sinon la page ordinaire. */
function RecordingPage() {
  const [params] = useSearchParams();
  const idle = useRecorderStatus() === 'idle';
  return params.has('minuterie') && idle ? <TimerScreen /> : <RecordingScreen />;
}

export default RecordingPage;
