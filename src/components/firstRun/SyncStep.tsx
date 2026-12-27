import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RECENT_PATH } from '../../core/parentPage';
import { goToFirstRunStep } from '../../hooks/firstRunGuide';
import { isRecordingActive } from '../../hooks/useRecorder';
import { useRouteLibrary } from '../../hooks/useRouteLibrary';
import { useRunnerProfile } from '../../hooks/useRunnerProfile';
import {
  cancelPhoneSyncWait, leavePhoneSyncQuestion, phoneHistory, phoneSyncStep, synchronizeWithPhone, useLibraryFields, usePhoneSync,
  type PhoneSyncStep,
} from '../../hooks/useSessionLibrary';
import { beforeSyncText, firstSyncProgressText, phoneLostText, readyTiles } from '../../library/firstRun';
import { PROFILE_PROMPT_FIELDS, missingProfileFields } from '../../library/profilePrompt';
import {
  SYNC_RUNNING_TITLE, computerScanText, describePhoneSync, describeQuestion, describeWait, syncProgressText, syncStepText,
  type SyncReport, type SyncWait,
} from '../../library/syncReport';
import { wirelessAvailable, wirelessPhones } from '../../platform/wirelessPhone';
import { Detail, QuestionView, ReportExtras, ReportView, WaitView } from '../PhoneSyncViews';
import Button from '../ui/Button';
import FirstRunFrame from './FirstRunFrame';
import PhoneDrawing from './PhoneDrawing';

const run = () => void synchronizeWithPhone({ recording: isRecordingActive });

/** Le nom du dernier téléphone relié sans câble, `null` s'il n'y en a pas (ou pas encore lu). */
const usePhoneName = (): string | null => {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!wirelessAvailable()) return;
    let alive = true;
    wirelessPhones().then((phones) => {
      const latest = [...phones].sort((a, b) => b.ajouteLe - a.ajouteLe)[0];
      if (alive && latest) setName(latest.nom);
    }, () => undefined);
    return () => { alive = false; };
  }, []);
  return name;
};

/** Avant le clic : ce qui va se passer. « Rien ne sera supprimé » ne se dit que si ce dossier n'a jamais connu de téléphone. */
function BeforeSync({ onStart, onClose }: { onStart: () => void; onClose: () => void }) {
  const { sessions } = useLibraryFields('sessions');
  const name = usePhoneName();
  const [firstMeeting, setFirstMeeting] = useState(false);
  useEffect(() => {
    let alive = true;
    void phoneHistory().then((history) => { if (alive) setFirstMeeting(history !== null && !history.met); });
    return () => { alive = false; };
  }, []);
  return (
    <FirstRunFrame title={name === null ? 'Première synchronisation' : `${name} est relié`} step="sync" screen="pret" onClose={onClose}
      actions={<Button variant="primary" onClick={onStart}>Synchroniser</Button>}>
      <p>{beforeSyncText(sessions.length > 0)}{firstMeeting && <strong> Rien ne sera supprimé.</strong>}</p>
      <p>L'écran du téléphone restera allumé pendant toute la synchronisation : posez-le, sans le verrouiller.</p>
    </FirstRunFrame>
  );
}

/** L'échange : la sortie en cours, une barre, et le téléphone qui reste allumé. */
function Running({ step, onClose }: { step: PhoneSyncStep; onClose: () => void }) {
  const counted = (step.step === 'syncing' || step.step === 'computerBusy') && step.total > 0;
  const text = step.step === 'syncing' ? (step.sessions ? firstSyncProgressText(step.sessions) : syncProgressText(0, 0))
    : step.step === 'computerBusy' ? computerScanText(step.done, step.total)
      : syncStepText(step.step === 'comparing' ? 'comparing' : 'searching');
  const bar = <progress className="first-run__bar" value={counted ? step.done : undefined} max={counted ? step.total : undefined} aria-label={SYNC_RUNNING_TITLE} />;
  return (
    <FirstRunFrame title={SYNC_RUNNING_TITLE} step="sync" screen="en-cours" later={false} onClose={onClose} actions={<Button onClick={onClose}>Fermer</Button>}>
      <div className="first-run__two">
        <div className="first-run__fields">
          <p className="num">{text}</p>
          {bar}
          <p className="first-run__quiet">Vous pouvez fermer cette fenêtre : la synchronisation continue.</p>
        </div>
        <PhoneDrawing>
          <strong>Synchronisation en cours</strong>
          {bar}
          <span>L'écran reste allumé jusqu'à la fin.</span>
        </PhoneDrawing>
      </div>
    </FirstRunFrame>
  );
}

/** Vrai quand la liaison sans câble est tombée en route et que rien, côté ordinateur, ne l'explique. */
const phoneWentSilent = (wait: SyncWait): boolean =>
  wait.reason === 'lost' && wait.wireless && wait.cable === null && wait.firewall === null && !wait.wirelessOff;

/** Tout s'est bien passé : ce que tient maintenant ce PC, et les remarques du compte rendu. */
function AllReady({ said, onClose }: { said: SyncReport; onClose: () => void }) {
  const navigate = useNavigate();
  const { sessions, scanning } = useLibraryFields('sessions', 'scanning');
  const { routes, loaded } = useRouteLibrary();
  const { profile } = useRunnerProfile();
  const reading = scanning !== null && scanning.creating.done < scanning.creating.total;
  const tiles = readyTiles({
    sessions: reading ? null : sessions.length, routes: loaded ? routes.length : null,
    profile: missingProfileFields(profile).length < PROFILE_PROMPT_FIELDS.length,
  });
  const see = () => {
    onClose();
    navigate(RECENT_PATH);
  };
  return (
    <FirstRunFrame title="Tout est prêt" step="done" screen="fini" later={false} onClose={onClose}
      actions={<Button variant="primary" onClick={see}>Voir mes sorties</Button>}>
      <div className="first-run__got">
        {tiles.map(({ count, label }) => <div key={label}><strong className="num">{count}</strong>{label}</div>)}
      </div>
      <p>La prochaine fois, un clic sur « Synchroniser », en haut de l'écran, suffira.</p>
      {/* La phrase des anciennes versions gardées est la dernière du compte rendu, juste avant leur dossier. */}
      {said.folder !== null && <p>{said.paragraphs[said.paragraphs.length - 1]}</p>}
      {/* Les tuiles disent ce qui est arrivé ; ce qui a été supprimé, lui, se dit toujours. */}
      <ReportExtras said={{ ...said, rows: said.rows.filter((row) => row.label.startsWith('Supprimé')), detail: null }} succeeded />
    </FirstRunFrame>
  );
}

/**
 * Troisième étape : la première synchronisation, au clic. Les mêmes moteurs que « Synchroniser » (`usePhoneSync`), et ses
 * écrans pour une question, une attente due à l'ordinateur et un compte rendu qui n'est pas entier ; les siens pour le
 * reste. Fermée pendant l'échange, elle le laisse continuer ; pendant une attente, « Annuler » l'arrête.
 */
function SyncStep({ onClose }: { onClose: () => void }) {
  const step = usePhoneSync();
  // Un compte rendu d'avant l'ouverture ne se montre pas ; une synchronisation ou une question en cours, si.
  const [launched, setLaunched] = useState(() => !['idle', 'noPhone', 'over'].includes(phoneSyncStep().step));
  const start = () => {
    setLaunched(true);
    run();
  };
  const cancel = () => void cancelPhoneSyncWait().then(onClose);

  // Le téléphone a été oublié entre-temps : il se relie à l'étape d'avant.
  const noPhone = launched && step.step === 'noPhone';
  useEffect(() => {
    if (noPhone) void cancelPhoneSyncWait().then(() => goToFirstRunStep('phone'));
  }, [noPhone]);

  if (!launched || step.step === 'idle') return <BeforeSync onStart={start} onClose={onClose} />;
  if (step.step === 'noPhone') return null;

  if (step.step === 'waiting') {
    if (phoneWentSilent(step.wait)) {
      return (
        <FirstRunFrame title="Le téléphone ne répond plus" step="sync" screen="coupe" later={false} onClose={cancel} actions={<Button onClick={cancel}>Annuler</Button>}>
          <div className="first-run__alert" role="alert"><strong>Rallumez l'écran du téléphone sur Tracker.</strong></div>
          <p>{phoneLostText(step.wait.sessions, step.wait.departure)}</p>
          {step.wait.detail !== null && <Detail text={step.wait.detail} />}
        </FirstRunFrame>
      );
    }
    const text = describeWait(step.wait, step.atMs);
    return (
      <FirstRunFrame title={text.title} step="sync" screen="attente" later={false} onClose={cancel}>
        {text.subtitle !== null && <p className="first-run__quiet">{text.subtitle}</p>}
        <WaitView wait={step.wait} atMs={step.atMs} firewallMessage={step.firewallMessage} onCancel={cancel} />
      </FirstRunFrame>
    );
  }

  if (step.step === 'question') {
    return (
      <FirstRunFrame title={describeQuestion(step.question).title} step="sync" screen="question" later={false} onClose={leavePhoneSyncQuestion}>
        <QuestionView question={step.question} />
      </FirstRunFrame>
    );
  }

  if (step.step === 'over') {
    const said = describePhoneSync(step.result, step.unanswered ?? null, step.answerFailed ?? null);
    const outcome = step.result.kind === 'synced' && step.result.outcome.refusal === null ? step.result.outcome : null;
    if (outcome !== null && outcome.first !== 'olderCopy' && said.action === 'close') return <AllReady said={said} onClose={onClose} />;
    return (
      <FirstRunFrame title={said.title} step="sync" screen="compte-rendu" later={false} onClose={onClose}>
        <ReportView said={said} succeeded={outcome !== null && said.action !== 'restart'} onRestart={run} onClose={onClose} />
      </FirstRunFrame>
    );
  }

  return <Running step={step} onClose={onClose} />;
}

export default SyncStep;
