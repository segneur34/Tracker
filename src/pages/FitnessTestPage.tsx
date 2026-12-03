import { roundTo } from '../core/basics';
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import FitnessTestPlanChart from '../components/FitnessTestPlanChart';
import { HelpText, SafetyNote } from '../components/Help';
import FoldCard from '../components/ui/FoldCard';
import { useOpenSections } from '../hooks/useOpenSections';
import { zonesOriginText } from '../components/heartRateOrigin';
import Button from '../components/ui/Button';
import PageHeader from '../components/ui/PageHeader';
import { IconPlay } from '../components/icons';
import { FAMILY_ACCENT, activitiesOfFamily } from '../core/activities';
import { isTestSport } from '../core/sportProfiles';
import { formatDecimal, kmhToMs, msToKmh } from '../core/units';
import { fitnessTestRunner } from '../hooks/useFitnessTest';
import { useRunnerProfile } from '../hooks/useRunnerProfile';
import type { RunnerProfile } from '../library/athleteProfile';
import { lastRecordedOrFirst, saveFitnessTestSettings, useFitnessTestSettings, useVisibility } from '../hooks/useSportSettings';
import {
  FITNESS_SAFETY_TEXT, FITNESS_TESTS, FITNESS_TEST_LIMITS, effortOf, resolveFitnessTestParams, type FitnessTestId, type FitnessTestParams,
} from '../recording/fitnessTest';
import { WORKOUT_LISTS, recordPath } from '../recording/workoutLists';
import './TrainingPages.css';

const PROTOCOL = FITNESS_TESTS['fc-max'];
/** Cartes repliables de chaque page, toutes ouvertes par défaut (état gardé sur l'appareil). */
const FC_MAX_SECTIONS = { deroule: true, bips: true, image: true, reglages: true };
const VO2MAX_SECTIONS = { deroule: true, bips: true, reglages: true };
/** Rampe d'exemple du graphique, dite telle dans sa légende. */
const EXAMPLE_V0_MS = kmhToMs(8);
const EXAMPLE_STEPS = 10;

const range = (min: number, max: number, step: number): number[] => {
  const out: number[] = [];
  for (let v = min; v <= max + 1e-9; v += step) out.push(roundTo(v, 2));
  return out;
};
const WARMUP_CHOICES_S = range(FITNESS_TEST_LIMITS.warmupS.min, FITNESS_TEST_LIMITS.warmupS.max, FITNESS_TEST_LIMITS.warmupS.step);
const CEILING_CHOICES_BPM = range(
  FITNESS_TEST_LIMITS.warmupCeilingBpm.min, FITNESS_TEST_LIMITS.warmupCeilingBpm.max, FITNESS_TEST_LIMITS.warmupCeilingBpm.step
);

/** Une vitesse du protocole en km/h, en clair (« 0,6 »). */
const kmh = (ms: number): string => formatDecimal(msToKmh(ms));
/** Règle de fin automatique, tirée du protocole : « 20 % sous la cible pendant 30 s, ou 50 % pendant 10 s ». */
const COLLAPSE_TEXT = PROTOCOL.collapseRules
  .map((r, i) => `${Math.round(r.deficitRatio * 100)} %${i === 0 ? ' sous la cible' : ''} pendant ${r.holdS} s`)
  .join(', ou ');

/** D'où viennent les zones de l'échauffement, en clair. */
function ZonesSource({ params, runner }: { params: FitnessTestParams; runner: RunnerProfile }) {
  const { zones, age, ageSource } = params;
  return (
    <>
      Zones calées sur {zonesOriginText(zones, runner)}
      {zones.estimated && <> Âge : {age} ans{ageSource === 'defaut' ? " par défaut, faute d'année de naissance" : ''}.</>}
      {' '}À régler dans Pratiquant, dans <Link to="/parametres">Réglages</Link>.
    </>
  );
}

/** Ce que partagent les pages des tests guidés : réglages, profil, activité de test, paramètres résolus, « Lancer ». */
const useTestPage = (testId: FitnessTestId) => {
  const navigate = useNavigate();
  const settings = useFitnessTestSettings(testId);
  const { profile } = useRunnerProfile();
  const { activities, isShown } = useVisibility();
  const activity = useMemo(
    () => lastRecordedOrFirst(activitiesOfFamily(activities.filter(isShown), 'fractionne').filter((a) => isTestSport(a.base))),
    [activities, isShown]
  );
  const params = useMemo(
    () => resolveFitnessTestParams(FITNESS_TESTS[testId], settings, fitnessTestRunner(profile, activity)), [testId, settings, profile, activity]
  );
  const launch = () => {
    if (activity) navigate(recordPath(activity.id, testId));
  };
  return { profile, activity, params, launch };
};

/** Avertissement sans activité de test visible. */
const NoTestActivity = () => (
  <div className="ui-alert ui-alert--warning">
    Aucune activité de test visible : ajoutez-en une, ou ré-affichez « Tests », dans <Link to="/parametres">Réglages</Link>.
  </div>
);

/** Durée et plafond de l'échauffement, communs aux tests. */
function WarmupSettings({ testId, params }: { testId: FitnessTestId; params: FitnessTestParams }) {
  return (
    <>
      <label className="fit-settings__row">
        <span>Échauffement</span>
        <select className="ui-field ui-field--s" value={params.warmupS}
          onChange={(e) => saveFitnessTestSettings(testId, { warmupS: Number(e.target.value) })}>
          {WARMUP_CHOICES_S.map((s) => <option key={s} value={s}>{s / 60} min</option>)}
        </select>
      </label>
      <label className="fit-settings__row">
        <span>Plafond d'échauffement</span>
        <select className="ui-field ui-field--s" value={params.warmupCeilingBpm}
          onChange={(e) => saveFitnessTestSettings(testId, { warmupCeilingBpm: Number(e.target.value) })}>
          {CEILING_CHOICES_BPM.map((v) => <option key={v} value={v}>{v} bpm</option>)}
        </select>
      </label>
    </>
  );
}

/** Consignes de santé, communes aux tests à fond : derrière le « ! » rouge, en bref (lot 281). */
const HealthWarning = () => (
  <SafetyNote>{FITNESS_SAFETY_TEXT}</SafetyNote>
);

/** « Lancer », vers Enregistrer prêt. */
const LaunchRow = ({ disabled, onLaunch }: { disabled: boolean; onLaunch: () => void }) => (
  <div className="train-actions">
    <Button variant="primary" disabled={disabled} onClick={onLaunch}>
      <IconPlay size={18} />
      Lancer
    </Button>
    <span className="ui-hint">Ouvre Enregistrer, prêt ; le bouton rond démarre.</span>
  </div>
);

/**
 * Test de VO2max (263b), depuis Tests : le protocole (déroulé, bips, terrain,
 * santé), ses réglages (durée de l'effort, 6 ou 12 min ; durée et plafond de
 * l'échauffement), et « Lancer », qui ouvre Enregistrer prêt. Pas de graphique :
 * le déroulé tient en deux phases.
 */
function Vo2maxTestPage() {
  const protocol = FITNESS_TESTS.vo2max;
  const { profile, activity, params, launch } = useTestPage('vo2max');
  const { open, toggle } = useOpenSections('tests.vo2max', VO2MAX_SECTIONS);
  const effortS = params.effortS ?? protocol.effortChoicesS[0];
  const effortMin = Math.round(effortS / 60);
  const { from, to } = protocol.warmupZones;
  const choices = protocol.effortChoicesS.map((s) => `${Math.round(s / 60)} min (${effortOf(protocol, s).name})`).join(' ou ');

  return (
    <div className="ui-page train-page train-page--help train-page--test">
      <PageHeader title="VO2 max" back={{ to: WORKOUT_LISTS.fractionne.listPath, label: WORKOUT_LISTS.fractionne.title }}
        subtitle="Un échauffement, puis un effort à fond : la distance donne la VO2 max." />

      {!activity && <NoTestActivity />}

      <div className="ui-alert ui-alert--warning">Piste ou route plate, sans arrêt. Ceinture cardio facultative.</div>

      <FoldCard title="Déroulé" open={open.deroule} onToggle={() => toggle('deroule')} helpKey="test:deroule">
        <HelpText helpKey="test:deroule" note>
          Avec la ceinture, l'échauffement est guidé par les bips sur la FC (zones {from} à {to} du cardio, plafond {params.warmupCeilingBpm} bpm)
          et la FC de l'effort est mesurée. « Partir maintenant » avance le départ de l'effort ; une pause arrête son chrono ; un effort
          interrompu ne donne pas de VO2 max. La distance est ramenée au plat d'après la pente ; au-delà de {protocol.hillyClimbMPerKm} m de D+
          par km d'effort, le terrain est dit vallonné et le résultat moins sûr. Résultat dans l'analyse de la session : la distance de
          l'effort et la VO2 max qu'elle donne ; 6 min : VO2 max = 3,5 × VMA en km/h (Léger) ; 12 min : (distance − 504,9) ÷ 44,73 (Cooper).
          Fait depuis moins de 4 mois, le test prime sur les autres estimations de la VO2 max (Profil, Statistiques).
        </HelpText>
        <ol className="fit-steps">
          <li><strong>Échauffement, {Math.round(params.warmupS / 60)} min</strong> : FC de {params.warmupLowBpm} à {params.warmupHighBpm} bpm.</li>
          <li><strong>Effort, {choices}</strong> : la plus grande distance, à allure régulière.</li>
          <li><strong>Fin</strong> : marchez, puis arrêtez l'enregistrement.</li>
        </ol>
      </FoldCard>

      <FoldCard title="Les bips" open={open.bips} onToggle={() => toggle('bips')}>
        <ul className="fit-beeps">
          <li><span className="fit-beeps__sound">1 court</span>début de l'échauffement</li>
          <li><span className="fit-beeps__sound">1, 2 ou 3 courts</span>échauffement, avec la ceinture : bien, trop vite, accélère</li>
          <li><span className="fit-beeps__sound">1 long</span>départ de l'effort</li>
          <li><span className="fit-beeps__sound">1 court</span>chaque minute d'effort</li>
          <li><span className="fit-beeps__sound">court, long, long double</span>fin de l'effort, fin du test</li>
        </ul>
      </FoldCard>

      <FoldCard title="Réglages" open={open.reglages} onToggle={() => toggle('reglages')} helpKey="test:reglages">
        <HelpText helpKey="test:reglages" note>
          Effort de {effortMin} min, choisi aussi sur la carte du test dans Enregistrer. Échauffement en zones {from} à {to}, sans passer le
          plafond : {params.warmupLowBpm} à {params.warmupHighBpm} bpm. <ZonesSource params={params} runner={profile} />
        </HelpText>
        <div className="fit-settings">
          <label className="fit-settings__row">
            <span>Durée de l'effort</span>
            <select className="ui-field ui-field--s" value={effortS}
              onChange={(e) => saveFitnessTestSettings('vo2max', { effortS: Number(e.target.value) })}>
              {protocol.effortChoicesS.map((s) => <option key={s} value={s}>{Math.round(s / 60)} min, {effortOf(protocol, s).name}</option>)}
            </select>
          </label>
          <WarmupSettings testId="vo2max" params={params} />
        </div>
      </FoldCard>

      <HealthWarning />
      <LaunchRow disabled={!activity} onLaunch={launch} />
    </div>
  );
}

/**
 * Test de FC max (24/10), depuis Tests : le protocole (déroulé, bips,
 * ceinture, santé), son graphique annoté, ses réglages (durée et plafond de
 * l'échauffement ; sa bande vient des zones du cardio de Pratiquant, coupée au plafond), et « Lancer », qui ouvre Enregistrer
 * prêt (Entraînement › Tests › FC max, ceinture cochée). Le bouton rond démarre.
 */
function FcMaxTestPage() {
  const { profile, activity, params, launch } = useTestPage('fc-max');
  const { open, toggle } = useOpenSections('tests.fc-max', FC_MAX_SECTIONS);
  const warmupMin = Math.round(params.warmupS / 60);
  const { from, to } = PROTOCOL.warmupZones;

  return (
    <div className="ui-page train-page train-page--test" style={{ '--help-accent': FAMILY_ACCENT.fractionne } as React.CSSProperties}>
      <PageHeader title="FC max" back={{ to: WORKOUT_LISTS.fractionne.listPath, label: WORKOUT_LISTS.fractionne.title }}
        subtitle="Un échauffement, une rampe de vitesse jusqu'à ne plus tenir, une récupération." />

      {!activity && <NoTestActivity />}

      <div className="ui-alert ui-alert--warning">Ceinture cardio connectée avant de commencer : sans elle, pas de FC max.</div>

      <FoldCard title="Déroulé" open={open.deroule} onToggle={() => toggle('deroule')} helpKey="test:deroule">
        <HelpText helpKey="test:deroule" note>
          Échauffement en zones {from} à {to} du cardio (plafond {params.warmupCeilingBpm} bpm), en trottinant ou en marchant vite.
          La rampe part à la vitesse moyenne de la dernière minute d'échauffement, arrondie au {kmh(PROTOCOL.startRoundMs)} km/h, puis la
          vitesse cible monte de {kmh(PROTOCOL.stepMs)} km/h toutes les {PROTOCOL.stepS} s : donnez-vous à fond. Elle finit quand la vitesse
          s'effondre ({COLLAPSE_TEXT}) ; un ralentissement passager (virage, côte) ne la finit pas. La baisse de la FC est mesurée pendant la
          récupération, en marchant. Résultats dans l'analyse de la session : FC max, vitesse du dernier palier tenu, vitesse max, récupération.
        </HelpText>
        <ol className="fit-steps">
          <li><strong>Échauffement, {warmupMin} min</strong> : FC de {params.warmupLowBpm} à {params.warmupHighBpm} bpm.</li>
          <li><strong>Rampe</strong> : +{kmh(PROTOCOL.stepMs)} km/h par minute, tenez le plus longtemps possible.</li>
          <li><strong>Fin</strong> : quand la vitesse s'effondre, ou « Finir la rampe ».</li>
          <li><strong>Récupération, {Math.round(PROTOCOL.recoveryS / 60)} min</strong>, en marchant.</li>
        </ol>
      </FoldCard>

      <FoldCard title="Les bips" open={open.bips} onToggle={() => toggle('bips')} helpKey="test:bips">
        <HelpText helpKey="test:bips" note>
          Un bip court au départ. Les corrections viennent au plus toutes les 10 s, et toutes les 30 s quand la même revient trois fois de suite ; « bien » au plus toutes les 30 s ; rien dans les 10 s qui suivent un palier.
          Pendant l'échauffement, les bips suivent la FC ; comme elle suit l'allure avec retard, ils ne demandent pas de ralentir
          (ou d'accélérer) quand votre vitesse baisse (ou monte) déjà.
          Pendant la rampe, ils suivent la vitesse : « accélère » sous la cible ; « trop vite » seulement à {kmh(PROTOCOL.rampTooFastMs)} km/h
          au-dessus pendant {PROTOCOL.rampTooFastS} s, pour tenir la progression de {kmh(PROTOCOL.stepMs)} km/h par palier sans monter la rampe
          trop vite, jamais pour freiner l'effort ; un peu au-dessus, rien.
        </HelpText>
        <ul className="fit-beeps">
          <li><span className="fit-beeps__sound">1 court</span>bien</li>
          <li><span className="fit-beeps__sound">2 courts</span>trop vite ; sur la rampe : en avance sur la progression</li>
          <li><span className="fit-beeps__sound">3 courts</span>accélère</li>
          <li><span className="fit-beeps__sound">1 long</span>début de la rampe, puis chaque palier</li>
          <li><span className="fit-beeps__sound">court, long, long double</span>fin de la rampe</li>
          <li><span className="fit-beeps__sound">1 long</span>fin du test, après la récupération</li>
        </ul>
      </FoldCard>

      <FoldCard title="En image" open={open.image} onToggle={() => toggle('image')}>
        <FitnessTestPlanChart params={params} v0Ms={EXAMPLE_V0_MS} steps={EXAMPLE_STEPS} />
      </FoldCard>

      <FoldCard title="Réglages" open={open.reglages} onToggle={() => toggle('reglages')} helpKey="test:reglages">
        <HelpText helpKey="test:reglages" note>
          Échauffement en zones {from} à {to}, sans passer le plafond : {params.warmupLowBpm} à {params.warmupHighBpm} bpm.
          {' '}<ZonesSource params={params} runner={profile} />
        </HelpText>
        <div className="fit-settings">
          <WarmupSettings testId="fc-max" params={params} />
        </div>
      </FoldCard>

      <HealthWarning />
      <LaunchRow disabled={!activity} onLaunch={launch} />
    </div>
  );
}

/** Page du protocole d'un test guidé, par son identifiant (`/fractionne/tests/fc-max`, `/fractionne/tests/vo2max`). */
function FitnessTestPage({ testId = 'fc-max' }: { testId?: FitnessTestId }) {
  return testId === 'vo2max' ? <Vo2maxTestPage /> : <FcMaxTestPage />;
}

export default FitnessTestPage;
