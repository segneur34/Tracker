import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { SafetyNote } from './Help';
import Button from './ui/Button';
import Card from './ui/Card';
import SegmentedControl from './ui/SegmentedControl';
import { FAMILY_ACCENT, type Activity } from '../core/activities';
import { formatDecimal, formatLandSpeed, formatMeters, msToKmh } from '../core/units';
import { askThen } from '../hooks/confirmDialog';
import { finishFitnessRamp, fitnessTestRunner, startFitnessEffortNow, useFitnessTest, type FitnessTestView } from '../hooks/useFitnessTest';
import { useRunnerProfile } from '../hooks/useRunnerProfile';
import { effectiveDistanceUnit, effectiveSpeedUnit, saveFitnessTestSettings, useFitnessTestSettings } from '../hooks/useSportSettings';
import {
  FITNESS_SAFETY_TEXT, FITNESS_TESTS, TEST_SIGNAL_LABEL, effortOf, resolveFitnessTestParams, type EffortProtocol, type FitnessTestId, type TestPhase,
} from '../recording/fitnessTest';
import type { TestSignal } from '../recording/signalTones';
import { formatIntervalClock } from '../recording/intervalTimer';
import './IntervalCard.css';

/**
 * Carte « Test » de la page Enregistrer, à la place du compteur pour une
 * activité de test (24/10) : au repos, le résumé du protocole et sa cible ;
 * pendant l'enregistrement, la phase et son décompte, la cible et la valeur
 * lue (FC à l'échauffement, vitesse sur la rampe), le palier, le dernier bip
 * en clair, et « Finir la rampe ». Test de VO2max (263b) : au repos, la durée
 * de l'effort (6 ou 12 min) ; pendant, la minute, le décompte, la distance, et
 * « Partir maintenant » à l'échauffement. Le guidage tourne hors de la page
 * (`useFitnessTest`) : la carte ne fait que le montrer.
 */

const PHASE_LABEL: Record<TestPhase, string> = {
  attente: 'En attente du GPS',
  echauffement: 'Échauffement',
  rampe: 'Rampe',
  effort: 'Effort',
  recuperation: 'Récupération',
  fini: 'Test fini',
};

const bpm = (value: number | null): string => (value === null ? '—' : `${Math.round(value)} bpm`);

/** Dernier bip en clair ; sur la rampe, « trop vite » veut dire en avance sur sa progression, pas de freiner l'effort (31/10). */
const lastSignalText = (signal: TestSignal, phase: TestPhase): string =>
  signal === 'trop' && phase === 'rampe' ? 'en avance sur la rampe' : TEST_SIGNAL_LABEL[signal].toLowerCase();

/** Résumé du protocole avant le départ. */
function TestPreview({ testId, activity }: { testId: FitnessTestId; activity: Activity | null }) {
  const protocol = FITNESS_TESTS[testId];
  const settings = useFitnessTestSettings(testId);
  const { profile } = useRunnerProfile();
  // Avec l'activité, comme le guidage : son décalage de seuil donne la même bande d'échauffement.
  const params = useMemo(
    () => resolveFitnessTestParams(protocol, settings, fitnessTestRunner(profile, activity)), [protocol, settings, profile, activity]
  );
  const warmup = `Échauffement ${Math.round(params.warmupS / 60)} min, FC de ${params.warmupLowBpm} à ${params.warmupHighBpm} bpm`;
  return (
    <>
      <div className="ivl-live">
        <span className="ivl-live__phase ivl-live__phase--small">Test {protocol.label}</span>
        {protocol.kind === 'effort' ? (
          <EffortPreview protocol={protocol} effortS={params.effortS ?? protocol.effortChoicesS[0]} warmup={warmup} />
        ) : (
          <>
            <span className="ivl-live__rule">{warmup}</span>
            <span className="ivl-live__rule">Rampe : +{formatDecimal(msToKmh(protocol.stepMs))} km/h par minute, jusqu'à ne plus tenir</span>
            <span className="ivl-live__rule">Récupération {Math.round(protocol.recoveryS / 60)} min</span>
          </>
        )}
      </div>
      <div className="ivl-safety"><SafetyNote>{FITNESS_SAFETY_TEXT}</SafetyNote></div>
      <p className="ivl-note ivl-note--small">
        « Démarrer » lance le test ; les bips guident. <Link to={`/fractionne/tests/${testId}`}>Protocole et réglages</Link>
      </p>
    </>
  );
}

/** Durée de l'effort de la VO2max, choisie avant le départ (6 min par défaut), et le terrain voulu. */
function EffortPreview({ protocol, effortS, warmup }: { protocol: EffortProtocol; effortS: number; warmup: string }) {
  const items = protocol.effortChoicesS.map((s) => ({ key: String(s), label: `${Math.round(s / 60)} min`, title: effortOf(protocol, s).name }));
  return (
    <>
      <SegmentedControl label="Durée de l'effort" value={String(effortS)} items={items} accent={FAMILY_ACCENT.fractionne}
        onChange={(key) => saveFitnessTestSettings(protocol.id, { effortS: Number(key) })} />
      <span className="ivl-live__rule">{warmup}</span>
      <span className="ivl-live__rule">Puis {Math.round(effortS / 60)} min à fond ({effortOf(protocol, effortS).name})</span>
      <span className="ivl-live__rule">Piste ou route plate ; ceinture facultative</span>
    </>
  );
}

/** Test en cours. */
function TestLive({ view, activity }: { view: FitnessTestView; activity: Activity }) {
  const unit = effectiveSpeedUnit(activity);
  const distanceUnit = effectiveDistanceUnit(activity);
  const { phase, params } = view;
  const effortTest = params?.protocol.kind === 'effort';
  const title = phase === 'rampe'
    ? `${PHASE_LABEL.rampe} · palier ${view.step}`
    : phase === 'effort' ? `${PHASE_LABEL.effort} · minute ${view.step} sur ${view.stepOf ?? '—'}` : PHASE_LABEL[phase];
  const reading = phase === 'echauffement'
    ? `Cible ${params ? `${params.warmupLowBpm} à ${params.warmupHighBpm}` : '—'} bpm · lue ${bpm(view.hrBpm)}`
    : phase === 'rampe'
      ? `Cible ${formatLandSpeed(view.targetMs, unit, distanceUnit)} · lue ${formatLandSpeed(view.speedMs, unit, distanceUnit)} · FC ${bpm(view.hrBpm)}`
      : phase === 'effort' || (phase === 'fini' && effortTest)
        ? `${formatMeters(view.effortDistanceM)} · ${formatLandSpeed(view.speedMs, unit, distanceUnit)} · FC ${bpm(view.hrBpm)}`
        : phase === 'recuperation' || phase === 'fini' ? `FC ${bpm(view.hrBpm)}` : null;
  const askFinish = () => {
    askThen('Finir la rampe maintenant ? La récupération commence, et le dernier palier commencé ne compte pas.', finishFitnessRamp);
  };
  const askStart = () => {
    const minutes = view.effortS === null ? '' : ` de ${Math.round(view.effortS / 60)} min`;
    askThen(`Partir maintenant ? L'effort${minutes} commence, à fond.`, startFitnessEffortNow);
  };
  return (
    <>
      <div className="ivl-live" aria-live="polite">
        <span className="ivl-live__phase">{title}</span>
        {view.remainingS !== null && <span className="ivl-live__clock num">{formatIntervalClock(view.remainingS)}</span>}
        {reading && <span className="ivl-live__left num">{reading}</span>}
        {view.lastSignal && <span className="ivl-live__left">Dernier bip : {lastSignalText(view.lastSignal.signal, phase)}</span>}
      </div>
      {phase === 'rampe' && (
        <div className="ivl-actions">
          <Button variant="secondary" size="l" compact className="ivl-launch" onClick={askFinish}>Finir la rampe</Button>
        </div>
      )}
      {phase === 'echauffement' && effortTest && (
        <div className="ivl-actions">
          <Button variant="secondary" size="l" compact className="ivl-launch" onClick={askStart}>Partir maintenant</Button>
        </div>
      )}
      {phase === 'fini' && (
        <p className="ivl-note">
          Test fini : arrêtez l'enregistrement, son analyse donne {effortTest ? 'la VO2 max' : 'les résultats'}.
        </p>
      )}
    </>
  );
}

function FitnessTestCard({ testId, activity }: { testId: FitnessTestId; activity: Activity | null }) {
  const view = useFitnessTest();
  return (
    <Card>
      <div style={{ '--ivl-color': FAMILY_ACCENT.fractionne } as React.CSSProperties}>
        {view.active && activity ? <TestLive view={view} activity={activity} /> : <TestPreview testId={testId} activity={activity} />}
      </div>
    </Card>
  );
}

export default FitnessTestCard;
