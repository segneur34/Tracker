import { useEffect, useRef, useState } from 'react';
import { getRecorderState, useRecorderSelector, type RecorderState } from '../hooks/useRecorder';
import { isRestingHrTestRunning } from '../hooks/useRestingHrTest';
import {
  countErasable, eraseEverything, factoryReset, phoneSyncStep, readLibraryState, useLibraryFields, usePhoneSync, useWatchRereading,
  type LibraryState, type PhoneSyncStep, type ResetProgress,
} from '../hooks/useSessionLibrary';
import { exchangeScreenOnUntil } from '../library/computerLink';
import { resetConfirmText, resetRefusal, type EraseCounts, type ResetContext, type ResetKind } from '../library/resetPlan';
import { computerLink, type ComputerLinkStatus } from '../platform/computerLink';
import { isFolderDesignated } from '../platform/memoryFolder';
import { HelpText } from './Help';
import { IconTrash, IconUndo } from './icons';
import PanelTitle from './PanelTitle';
import Button from './ui/Button';
import Dialog from './ui/Dialog';
import HoldButton from './ui/HoldButton';

/**
 * Zone « Remise à zéro », au bas de la carte Mémoire de Réglages, repliée au départ (lot 252) : « Réglages d'usine »
 * et « Tout supprimer », chacun tenu une seconde puis confirmé dans une fenêtre de l'application, refusés avec une
 * phrase pendant un enregistrement, une session qui attend d'être rangée, un import, une synchronisation, l'ouverture
 * de la mémoire ou un dossier fermé (`resetRefusal`). Pendant l'effacement, une fenêtre qu'on ne ferme pas en dit
 * l'avancée ; l'application se recharge ensuite d'elle-même. Une remise à zéro interrompue est dite dans la carte.
 */

/** Durée de l'appui : une seconde, puis la confirmation. */
const RESET_HOLD_MS = 1000;
const resetHoldMs = (): number => RESET_HOLD_MS;

const NO_COUNTS: EraseCounts = { sessions: 0, pending: 0, routes: 0 };

const TITLES: Record<ResetKind, string> = { usine: "Réglages d'usine", tout: 'Tout supprimer' };

/** Étapes de la synchronisation avec le téléphone où rien n'est en route ni attendu. */
const SYNC_AT_REST: ReadonlySet<PhoneSyncStep['step']> = new Set(['idle', 'over', 'noPhone']);

/** Ce que dit la fenêtre pendant l'effacement. */
const runningText = (kind: ResetKind, progress: ResetProgress | null): string => {
  if (kind === 'usine') return "Retour aux réglages d'usine…";
  if (progress === null || progress.total === 0) return 'Suppression en cours…';
  return `Suppression en cours : ${progress.done.toLocaleString('fr-FR')} fichiers sur ${progress.total.toLocaleString('fr-FR')}…`;
};

/** Enregistrement en cours ou session arrêtée qui attend d'être rangée, lus dans l'enregistreur. */
const recorderBusy = (s: RecorderState): { recording: boolean; pendingSession: boolean } => ({
  recording: s.status !== 'idle',
  pendingSession: s.pending !== null || s.analyzing,
});

/** Import en cours, de la montre compris, ou question d'un import qui attend sa réponse. */
const importBusy = (l: Pick<LibraryState, 'importing' | 'importQuestion' | 'watchQuestion' | 'activityQuestion'>, rereading: boolean): boolean =>
  l.importing || l.importQuestion !== null || l.watchQuestion !== null || l.activityQuestion !== null || rereading;

/** Un échange avec l'ordinateur (téléphone relié sans fil) a eu lieu il y a moins de 30 s. */
const exchanging = (status: ComputerLinkStatus | null, nowMs: number): boolean => {
  const until = status === null ? null : exchangeScreenOnUntil(status);
  return until !== null && until > nowMs;
};

/**
 * Sur le téléphone, un échange avec l'ordinateur est en cours (`exchanging`), suivi par l'état de la liaison et
 * retombé de lui-même à la fin de sa fenêtre ; rend aussi le dernier état, relu à l'instant de confirmer.
 */
const useComputerExchange = (): { busy: boolean; status: ComputerLinkStatus | null } => {
  const [seen, setSeen] = useState<{ busy: boolean; status: ComputerLinkStatus | null }>({ busy: false, status: null });
  useEffect(() => {
    const link = computerLink();
    if (link === null) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const apply = (status: ComputerLinkStatus) => {
      if (!live) return;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      const until = exchangeScreenOnUntil(status);
      const left = until === null ? 0 : until - Date.now();
      setSeen({ busy: left > 0, status });
      if (left > 0) timer = setTimeout(() => { if (live) setSeen({ busy: false, status }); }, left);
    };
    void link.status().then(apply).catch(() => undefined);
    const stop = link.onStatus(apply);
    return () => {
      live = false;
      stop();
      if (timer !== null) clearTimeout(timer);
    };
  }, []);
  return seen;
};

function ResetZone() {
  const [open, setOpen] = useState(false);
  const recording = useRecorderSelector((s) => recorderBusy(s).recording);
  const pendingSession = useRecorderSelector((s) => recorderBusy(s).pendingSession);
  const library = useLibraryFields('status', 'memoryReadOnly', 'importing', 'importQuestion', 'watchQuestion', 'activityQuestion');
  const rereading = useWatchRereading();
  const syncStep = usePhoneSync();
  const exchange = useComputerExchange();
  /** Question ouverte : le geste confirmé et ce que « Tout supprimer » effacera. */
  const [asking, setAsking] = useState<{ kind: ResetKind; counts: EraseCounts } | null>(null);
  const [running, setRunning] = useState<{ kind: ResetKind; progress: ResetProgress | null } | null>(null);
  /** Phrase d'une remise à zéro refusée au dernier moment ou interrompue. */
  const [problem, setProblem] = useState<string | null>(null);
  /**
   * Geste en cours, du début du compte à la fin : les deux boutons sont grisés aussitôt, pour qu'un second appui
   * pendant le listage du dossier n'ouvre pas une seconde question. Le verrou suit aussi un rendu en retard (`ref`).
   */
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  /** Un dossier est désigné, ouvert ou non : relu à chaque changement d'état de la mémoire. */
  const [designated, setDesignated] = useState(true);
  useEffect(() => {
    let alive = true;
    void isFolderDesignated().then((yes) => { if (alive) setDesignated(yes); }).catch(() => undefined);
    return () => { alive = false; };
  }, [library.status]);

  const context: ResetContext = {
    recording,
    pendingSession,
    memoryStatus: library.status,
    readOnly: library.memoryReadOnly,
    importing: importBusy(library, rereading),
    syncing: !SYNC_AT_REST.has(syncStep.step) || exchange.busy,
    designated,
  };
  const refusals: Record<ResetKind, string | null> = { usine: resetRefusal('usine', context), tout: resetRefusal('tout', context) };
  const phrases = [...new Set([refusals.usine, refusals.tout].filter((p): p is string => p !== null))];

  /** Le contexte relu à l'instant de confirmer : un enregistrement, un import ou une synchronisation partis entre-temps. */
  const liveRefusal = (kind: ResetKind): string | null => {
    const state = readLibraryState();
    const live = recorderBusy(getRecorderState());
    return resetRefusal(kind, {
      ...context,
      recording: live.recording || isRestingHrTestRunning(),
      pendingSession: live.pendingSession,
      memoryStatus: state.status,
      readOnly: state.memoryReadOnly,
      importing: importBusy(state, rereading),
      syncing: !SYNC_AT_REST.has(phoneSyncStep().step) || exchanging(exchange.status, Date.now()),
    });
  };

  const release = () => {
    busyRef.current = false;
    setBusy(false);
  };

  /** Après l'appui tenu : les comptes, puis la question. */
  const ask = async (kind: ResetKind) => {
    if (refusals[kind] !== null || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setProblem(null);
    const counts = kind === 'tout' ? await countErasable() : NO_COUNTS;
    setAsking({ kind, counts });
  };

  const cancel = () => {
    setAsking(null);
    release();
  };

  /** Confirmé : l'effacement ; sans refus ni interruption, l'application se recharge d'elle-même. */
  const confirm = async () => {
    if (asking === null) return;
    const { kind } = asking;
    setAsking(null);
    const refusal = liveRefusal(kind);
    if (refusal !== null) {
      setProblem(refusal);
      release();
      return;
    }
    setRunning({ kind, progress: null });
    const refused = kind === 'usine'
      ? await factoryReset()
      : await eraseEverything((progress) => setRunning({ kind, progress }));
    if (refused !== null) {
      setRunning(null);
      setProblem(refused);
      release();
    }
  };

  return (
    <div className="ui-stack-2">
      <PanelTitle label="Remise à zéro" open={open} onToggle={() => setOpen((o) => !o)} helpKey="memoire:remise" />
      {open && (
        <>
          <HelpText helpKey="memoire:remise">
            « Réglages d'usine » remet tous les réglages de cet appareil à leur valeur de départ : activités de départ et
            leurs pré-réglages, unités, onglets, tailles des panneaux, couleurs de trace, thème, fond de carte, ceintures
            retenues, tutoriels lus… Il retire aussi du dossier mémoire le fichier de réglages de cet appareil ; ceux des
            autres appareils restent. Les activités que vous avez créées, vos listes de matériel et vos séances du
            compteur sont effacées ; leurs sessions restent, rangées sous l'activité de départ de leur calcul. Il ne
            touche ni aux sessions, ni aux itinéraires, ni au profil, ni aux tests de FC repos.
            <br />
            « Tout supprimer » est définitif : il efface de cet appareil toutes les sessions du dossier, leurs fiches, les
            itinéraires, la corbeille, les fichiers de réglages de tous les appareils, le profil, les tests de FC repos,
            les réglages et les cartes gardées. Les fichiers posés à la main dans le dossier restent, et le dossier reste
            choisi. Un appareil synchronisé avec celui-ci garde tout, et le lui rendra à la prochaine synchronisation.
            <br />
            Chaque bouton se tient une seconde, puis demande confirmation.
          </HelpText>
          <div className="ui-row-s2 ui-wrap">
            <HoldButton onHold={() => void ask('usine')} getHoldMs={resetHoldMs} label={TITLES.usine}
              lead={<IconUndo size={18} />} hintAction="revenir aux réglages d'usine" dialTitle={TITLES.usine}
              color="var(--danger)" icon={<IconUndo size={48} />} disabled={refusals.usine !== null || busy} />
            <HoldButton onHold={() => void ask('tout')} getHoldMs={resetHoldMs} label={TITLES.tout}
              lead={<IconTrash size={18} />} hintAction="tout supprimer" dialTitle={TITLES.tout}
              color="var(--danger)" icon={<IconTrash size={48} />} disabled={refusals.tout !== null || busy} />
          </div>
          {phrases.map((phrase) => <p key={phrase} className="ui-muted ui-text-s ui-m-0">{phrase}</p>)}
          {problem && <div role="alert" className="ui-alert ui-alert--danger">{problem}</div>}
        </>
      )}
      {asking && (
        <Dialog title={TITLES[asking.kind]} onClose={cancel}>
          <p className="ui-hint">{resetConfirmText(asking.kind, asking.counts)}</p>
          <div className="ui-dialog__actions">
            <Button variant="danger" onClick={() => void confirm()}>Confirmer</Button>
            <Button variant="ghost" onClick={cancel}>Annuler</Button>
          </div>
        </Dialog>
      )}
      {running && (
        <Dialog title="Remise à zéro" onClose={() => undefined}>
          <p className="ui-m-0" aria-live="polite">{runningText(running.kind, running.progress)}</p>
        </Dialog>
      )}
    </div>
  );
}

export default ResetZone;
