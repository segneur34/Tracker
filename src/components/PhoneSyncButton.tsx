import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { SETTINGS_PAIRING_PATH } from '../core/parentPage';
import { createStore } from '../hooks/createStore';
import { useCloseOnOutsideOrEscape } from '../hooks/useDismiss';
import { isRecordingActive } from '../hooks/useRecorder';
import {
  answerPhoneSyncQuestion, authorizePhoneSyncFirewall, cancelPhoneSyncWait, chooseFirstSyncFolder, declineFirstSync, leavePhoneSyncQuestion, openSafetyCopyFolder,
  phoneSyncStep, pickSafetyFolder, reopenPhoneSyncQuestion, startFirstSync, startWatchAutoSync, syncConnected, synchronizeWithPhone, usePhoneSync,
  useWatchRereading,
  type PhoneSyncAnswer, type PhoneSyncStep,
} from '../hooks/useSessionLibrary';
import type { SyncChoice } from '../library/syncChoice';
import { routeStore } from '../hooks/routeFiles';
import {
  SYNC_RUNNING_TITLE, SYNC_WINDOW_TITLE, computerScanText, describeFirstStart, describeNoPhone, describePhoneSync, describeQuestion,
  describeWait, linkedPhoneText, safetyCopyProgressText, safetyFolderChosenText, syncProgressText, syncStepText, syncSubtitle, type SyncQuestion,
  type SyncReport, type SyncReportRow, type SyncWait,
} from '../library/syncReport';
import { AUTHORIZATION_NOTICE } from '../library/wirelessPhone';
import { phoneCableAvailable, safetyCopyFolderChoosable, safetyCopyOpenable } from '../platform/phoneCable';
import {
  onWirelessArrival, onWirelessDeparture, wirelessAuthorizable, wirelessAvailable, wirelessDeparturesNotified, wirelessPhones,
} from '../platform/wirelessPhone';
import { watchRereadAvailable } from '../platform/watchCable';
import { IconChevronDown, IconChevronRight, IconRefresh } from './icons';
import Button from './ui/Button';
import Dialog from './ui/Dialog';
import './PhoneSyncButton.css';

/**
 * « Synchroniser avec le téléphone », dans Réglages › Mémoire du programme Windows (lot 242-2, fenêtre de Gtracker
 * validée par l'utilisateur le 22/11, décisions A2, B1 et C1) : met à jour l'ordinateur et le téléphone, relié par le
 * Wi-Fi (lot 250-6) ou branché par câble, en un clic. Une fenêtre suit la synchronisation : son titre dit l'étape, le sous-titre le téléphone et par où
 * il est lu ; une phrase et une barre pendant l'avancement ; la seule question possible (suppressions en nombre, ou
 * sessions de la corbeille encore sur le téléphone), à deux réponses qui la règlent pour de bon ; puis le compte rendu,
 * une ligne par geste qui se déplie en noms, les exceptions dans un encadré, et « Fermer », accompagné de
 * « Recommencer » quand quelque chose a mal tourné. Fermer la question ne décide rien : le compte rendu de ce qui est
 * fait le rappelle, avec « Répondre ». Fermée en route, la synchronisation continue, et une question attend : le bouton
 * rouvre la fenêtre où elle en est. Téléphone pas là ou pas prêt, liaison tombée, ordinateur occupé : la fenêtre
 * attend en disant quoi faire (pare-feu de Windows compris, avec « Autoriser Tracker »), repart seule, et « Annuler »
 * arrête l'attente ; un ordinateur qui ne connaît aucun téléphone mène à Réglages › Connexion, fenêtre du code
 * ouverte (`?bloc=relier`). Première synchronisation d'un téléphone :
 * un écran de départ, avec « Commencer » (le fermer arrête tout) et « Choisir un autre dossier » pour la copie de
 * sécurité (lot 242-3) ; le compte rendu dit où est la copie, avec « Ouvrir le dossier », et une copie ratée propose
 * aussi « Choisir un autre dossier ». À côté du bouton, « Redmi relié » tant que le sans-fil tient un téléphone ; rien
 * ne se lance à son arrivée. Absent ailleurs (navigateur, téléphone, coquille plus ancienne).
 * Depuis le lot 257, « Synchroniser » ouvre aussi la fenêtre depuis la barre du haut (`PhoneSyncTopButton`), sur
 * n'importe quelle page : la fenêtre (`PhoneSyncWindow`) est posée une fois par le cadre, ouverte par l'un ou l'autre.
 * Depuis le lot 297, elle s'ouvre aussi seule après l'import d'une montre branchée, téléphone relié (`startWatchAutoSync`).
 */

/** Relecture des téléphones reliés, pour une coquille qui n'annonce pas les départs. */
const LINKED_REFRESH_MS = 5000;

const run = () => void synchronizeWithPhone({ recording: isRecordingActive });

/** Le téléphone que le sans-fil tient en ce moment, suivi par ses arrivées et ses départs ; `null` s'il n'y en a pas. */
const useLinkedPhone = (): { id: string; name: string } | null => {
  const [linked, setLinked] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    if (!wirelessAvailable()) return;
    let alive = true;
    const read = () => {
      wirelessPhones().then((phones) => {
        const phone = phones.find((p) => p.relie);
        if (alive) setLinked(phone ? { id: phone.id, name: phone.nom } : null);
      }, () => undefined);
    };
    read();
    const stops = [
      onWirelessArrival((arrival) => setLinked({ id: arrival.id, name: arrival.name })),
      onWirelessDeparture((departure) => setLinked((now) => (now?.id === departure.id ? null : now))),
    ];
    const timer = wirelessDeparturesNotified() ? null : setInterval(read, LINKED_REFRESH_MS);
    return () => {
      alive = false;
      stops.forEach((stop) => stop());
      if (timer !== null) clearInterval(timer);
    };
  }, []);
  return linked;
};

/** Titre et sous-titre de la fenêtre à cette étape, et le compte rendu quand elle en est à l'issue. */
const windowOf = (step: PhoneSyncStep): { title: string; subtitle: string | null; said: SyncReport | null } => {
  switch (step.step) {
    case 'idle':
    case 'searching':
      return { title: SYNC_WINDOW_TITLE, subtitle: null, said: null };
    case 'waiting': {
      const text = describeWait(step.wait, step.atMs);
      return { title: text.title, subtitle: text.subtitle, said: null };
    }
    case 'noPhone':
      return { title: describeNoPhone().title, subtitle: null, said: null };
    case 'firstStart':
      return { title: describeFirstStart(step.phone).title, subtitle: syncSubtitle(step.phone, step.channel), said: null };
    case 'computerBusy':
    case 'comparing':
    case 'safetyCopy':
    case 'syncing':
      return { title: SYNC_RUNNING_TITLE, subtitle: syncSubtitle(step.phone, step.channel), said: null };
    case 'question':
      return { title: describeQuestion(step.question).title, subtitle: syncSubtitle(step.result.phone, step.result.channel), said: null };
    default: {
      const said = describePhoneSync(step.result, step.unanswered ?? null, step.answerFailed ?? null);
      const subtitle = step.result.kind === 'synced' ? syncSubtitle(step.result.phone, step.result.channel) : null;
      return { title: said.title, subtitle, said };
    }
  }
};

/** Fenêtre de synchronisation ouverte ou non : une seule, qu'elle parte de la barre du haut ou de Réglages › Mémoire. */
const windowOpen = createStore(false);

/**
 * Ouvre la fenêtre de synchronisation, par-dessus la page où l'on est. Une question en attente se rouvre telle quelle ;
 * une synchronisation en cours n'est pas doublée.
 */
const openPhoneSyncWindow = () => {
  windowOpen.set(true);
  const now = phoneSyncStep().step;
  if (now === 'idle' || now === 'over') run();
};

/** Étapes où la synchronisation tourne : recherche, attente du téléphone, comparaison, copie, échange. */
const RUNNING_STEPS: ReadonlySet<PhoneSyncStep['step']> = new Set(['searching', 'waiting', 'computerBusy', 'comparing', 'safetyCopy', 'syncing']);

/** « Synchroniser avec le téléphone », dans Réglages › Mémoire, précédé de « Redmi relié » tant que le sans-fil tient un téléphone. */
function PhoneSyncButton() {
  const [available] = useState(phoneCableAvailable);
  const linked = useLinkedPhone();
  if (!available) return null;
  return (
    <>
      {linked !== null && (
        <span className="phone-sync__linked" role="status" title={linkedPhoneText(linked.name)}>
          <span className="phone-sync__dot" aria-hidden="true" />{linkedPhoneText(linked.name)}
        </span>
      )}
      <Button className="phone-sync" onClick={openPhoneSyncWindow}>
        <IconRefresh size={18} />
        Synchroniser avec le téléphone
      </Button>
    </>
  );
}

/** Titre du bouton de la barre du haut pendant la lecture de la montre. */
const WATCH_READING_TITLE = 'Lecture de la montre…';

/**
 * « Synchroniser », dans la barre du haut du programme Windows, à la place d'« Enregistrer » (lot 257) : la même fenêtre
 * que le bouton de Réglages › Mémoire. Un point vert tant que le sans-fil tient un téléphone, la flèche qui tourne pendant
 * la synchronisation, rien de plus. Rendu seulement là où la synchronisation existe : c'est `AppShell` qui le choisit
 * (programme Windows qui sait lire un téléphone), et garde « Enregistrer » ailleurs. Quand la place manque, le libellé
 * se raccourcit en « Synchro » (lot 273) : la fin du mot, à part, s'efface (`AppShell.css`).
 *
 * Bouton à flèche quand la coquille sait relire la montre branchée (lot 304, `hooks/sessionLibrary/syncConnected.ts`) :
 * le bouton traite tout ce qui est relié (la montre branchée d'abord, puis le téléphone), la petite flèche à droite ouvre
 * un menu dessiné par l'application, « Téléphone seulement » et « Montre seulement ». Sans montre possible (coquille
 * plus ancienne), le bouton reste tel qu'avant. La flèche tourne aussi pendant la lecture de la montre.
 */
export function PhoneSyncTopButton({ className }: { className: string }) {
  const step = usePhoneSync();
  const linked = useLinkedPhone();
  const watchReading = useWatchRereading();
  const [split] = useState(watchRereadAvailable);
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useCloseOnOutsideOrEscape(menuOpen, () => rootRef.current, () => setMenuOpen(false));
  const running = RUNNING_STEPS.has(step.step) || watchReading;
  const title = watchReading ? WATCH_READING_TITLE : running ? SYNC_RUNNING_TITLE : linked !== null ? linkedPhoneText(linked.name) : undefined;
  const choose = (choice: SyncChoice) => {
    setMenuOpen(false);
    void syncConnected(choice, openPhoneSyncWindow);
  };
  const main = (
    <button type="button" className={`${className}${running ? ` ${className}--running` : ''}${split ? ` ${className}--split` : ''}`} title={title}
      onClick={split ? () => choose('all') : openPhoneSyncWindow}>
      <IconRefresh size={16} strokeWidth={2.5} className={`${className}__icon`} aria-hidden="true" />
      <span>Synchro<span className={`${className}__end`}>niser</span></span>
      {linked !== null && <span className={`${className}__linked`} aria-label={linkedPhoneText(linked.name)} />}
    </button>
  );
  if (!split) return main;
  return (
    <div className={`${className}-group`} ref={rootRef}>
      {main}
      <button type="button" className={`${className}__more`} aria-label="Choisir quoi synchroniser" title="Choisir quoi synchroniser"
        aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
        <IconChevronDown size={14} strokeWidth={2.5} aria-hidden="true" />
      </button>
      {menuOpen && (
        <div className={`${className}__menu`} role="menu" aria-label="Synchroniser">
          <button type="button" role="menuitem" className={`${className}__item`} onClick={() => choose('phone')}>Téléphone seulement</button>
          <button type="button" role="menuitem" className={`${className}__item`} onClick={() => choose('watch')}>Montre seulement</button>
        </div>
      )}
    </div>
  );
}

/**
 * La fenêtre de synchronisation, posée une fois par le cadre (`AppShell`) dans le programme Windows : elle s'ouvre par-dessus
 * n'importe quelle page, depuis la barre du haut comme depuis Réglages › Mémoire.
 */
export function PhoneSyncWindow() {
  const [available] = useState(phoneCableAvailable);
  const open = useSyncExternalStore(windowOpen.subscribe, windowOpen.get);
  const step = usePhoneSync();
  const navigate = useNavigate();

  // Montre branchée dont l'import a rangé une session (lot 297) : la même fenêtre s'ouvre seule, si un téléphone est relié.
  useEffect(() => (available ? startWatchAutoSync(openPhoneSyncWindow) : undefined), [available]);

  // La synchronisation a pu changer les itinéraires de l'ordinateur : leur liste est relue à son issue, question
  // comprise (les itinéraires sont faits avant qu'elle soit posée).
  const ended = step.step === 'over' || step.step === 'question';
  useEffect(() => {
    if (ended) routeStore.reload();
  }, [ended]);

  if (!available || !open) return null;

  const close = () => windowOpen.set(false);
  // Annuler l'attente (ou fermer pendant l'attente) : la fenêtre se ferme, sauf si une passe partielle laisse un compte
  // rendu de ce qui est fait, qu'elle montre alors.
  const cancel = () => {
    void cancelPhoneSyncWait().then(() => {
      if (phoneSyncStep().step === 'idle') close();
    });
  };
  const pair = () => {
    cancel();
    navigate(SETTINGS_PAIRING_PATH);
  };
  const declineStart = () => {
    declineFirstSync();
    close();
  };
  const view = windowOf(step);
  // Fermer la question ne décide rien : la fenêtre passe au compte rendu de ce qui est fait, qui la rappelle. Fermer
  // l'écran de départ arrête la synchronisation, rien n'étant fait. Fermer pendant une attente vaut « Annuler » ;
  // pendant l'échange, la synchronisation continue.
  const onClose = step.step === 'question' ? leavePhoneSyncQuestion
    : step.step === 'firstStart' ? declineStart
      : step.step === 'waiting' || step.step === 'noPhone' ? cancel : close;

  return (
    <Dialog title={view.title} onClose={onClose} className="phone-sync__dialog">
      {view.subtitle !== null && <p className="phone-sync__subtitle">{view.subtitle}</p>}
      {step.step === 'question' ? <QuestionView question={step.question} />
        : step.step === 'waiting' ? <WaitView wait={step.wait} atMs={step.atMs} firewallMessage={step.firewallMessage} onCancel={cancel} />
          : step.step === 'noPhone' ? <NoPhoneView onClose={cancel} onPair={pair} />
            : step.step === 'firstStart' ? <FirstStartView step={step} />
              : view.said !== null ? <ReportView said={view.said} onClose={close} />
                : <ProgressView step={step} />}
    </Dialog>
  );
}

const answer = (a: PhoneSyncAnswer) => () => void answerPhoneSyncQuestion(a);

/** Avancement : une phrase et une barre, sans nombres tant que le total n'est pas connu. */
function ProgressView({ step }: { step: PhoneSyncStep }) {
  const busy = step.step === 'computerBusy';
  const text = step.step === 'syncing' ? syncProgressText(step.done, step.total)
    : busy ? computerScanText(step.done, step.total)
      : step.step === 'safetyCopy' ? safetyCopyProgressText(0, 0)
        : syncStepText(step.step === 'comparing' ? 'comparing' : 'searching');
  const counted = (step.step === 'syncing' || busy) && step.total > 0;
  return (
    <div className="phone-sync__body" aria-live="polite">
      <p className="num">{text}</p>
      <progress className="phone-sync__bar" value={counted ? step.done : undefined} max={counted ? step.total : undefined} aria-label={text} />
      <p className="phone-sync__hint">
        {busy ? "L'échange avec le téléphone commence juste après." : 'Vous pouvez fermer cette fenêtre : la synchronisation continue.'}
      </p>
    </div>
  );
}

/** L'attente : quoi faire sur le téléphone, le pare-feu qui bloque, et « Annuler ». Elle repart seule. */
function WaitView({ wait, atMs, firewallMessage, onCancel }: { wait: SyncWait; atMs: number; firewallMessage: string | null; onCancel: () => void }) {
  const text = describeWait(wait, atMs);
  const authorize = wait.firewall?.canAuthorize === true && wirelessAuthorizable();
  return (
    <>
      <div className="phone-sync__body" aria-live="polite">
        {text.alert !== null && <Alert text={text.alert} />}
        {wait.firewall !== null && (
          <div className="phone-sync__note phone-sync__firewall">
            <p>
              <strong>{wait.firewall.text}</strong>
              {authorize && <> {AUTHORIZATION_NOTICE}</>}
            </p>
            {firewallMessage !== null && <p className="ui-danger-text">{firewallMessage}</p>}
          </div>
        )}
        {text.lead !== null && <p>{text.lead}</p>}
        {text.folder !== null && <code className="phone-sync__folder">{text.folder}</code>}
        {text.steps.length > 0 && (
          <>
            <p>Sur le téléphone :</p>
            <ul className="phone-sync__steps">{text.steps.map((s) => <li key={s}>{s}</li>)}</ul>
          </>
        )}
        {text.closing !== null && <p><strong>{text.closing}</strong></p>}
        {text.notes.map((note) => <p key={note} className="phone-sync__hint">{note}</p>)}
        {wait.detail !== null && <Detail text={wait.detail} />}
      </div>
      <div className="phone-sync__actions">
        <Button variant={authorize ? 'secondary' : 'primary'} onClick={onCancel}>Annuler</Button>
        {authorize && <Button variant="primary" className="phone-sync__authorize" onClick={() => void authorizePhoneSyncFirewall()}>Autoriser Tracker</Button>}
      </div>
    </>
  );
}

/** Aucun téléphone connu : cela se fait une fois, par un code, dans Réglages › Connexion (lot 250-6). */
function NoPhoneView({ onClose, onPair }: { onClose: () => void; onPair: () => void }) {
  return (
    <>
      <div className="phone-sync__body">
        <p>{describeNoPhone().text}</p>
      </div>
      <div className="phone-sync__actions">
        <Button variant="secondary" onClick={onClose}>Fermer</Button>
        <Button variant="primary" onClick={onPair}>Relier mon téléphone</Button>
      </div>
    </>
  );
}

/** Lignes qui se déplient en noms : le geste, ce qu'il a touché, puis la liste. */
function Rows({ rows, open = false }: { rows: SyncReportRow[]; open?: boolean }) {
  return (
    <div className="phone-sync__rows">
      {rows.map((row, i) => (
        <details key={`${row.label}-${i}`} className="phone-sync__row" open={open}>
          <summary>
            <strong className="phone-sync__row-label">{row.label}</strong>
            <span className="phone-sync__row-text num">{row.text}</span>
            <IconChevronRight size={14} className="phone-sync__row-mark" aria-hidden="true" />
          </summary>
          <ul className="phone-sync__names num">
            {row.names.map((name, j) => <li key={`${name}-${j}`}>{name}</li>)}
          </ul>
        </details>
      ))}
    </div>
  );
}

/** La première chose à faire, en tête, en gras et en rouge (« Allumez l'écran du téléphone sur Tracker. », lot 269). */
function Alert({ text }: { text: string }) {
  return <p className="ui-danger-text"><strong>{text}</strong></p>;
}

/** Une raison technique, repliée sous « Détail ». */
function Detail({ text }: { text: string }) {
  return (
    <details className="phone-sync__detail">
      <summary>Détail</summary>
      <p>{text}</p>
    </details>
  );
}

/** Écran de départ d'une première synchronisation : ce qui va se passer, où ira la copie de sécurité, puis « Commencer ». */
function FirstStartView({ step }: { step: Extract<PhoneSyncStep, { step: 'firstStart' }> }) {
  const text = describeFirstStart(step.phone, step.folder);
  return (
    <>
      <div className="phone-sync__body">
        <p>{text.lead}</p>
        <p>{text.copy}</p>
        {step.folder !== null && <code className="phone-sync__folder">{step.folder}</code>}
        {step.problem !== null && <p className="ui-danger-text" role="status">{step.problem}</p>}
      </div>
      <div className="phone-sync__actions">
        {safetyCopyFolderChoosable() && (
          <Button variant="secondary" disabled={step.choosing} onClick={() => void chooseFirstSyncFolder()}>Choisir un autre dossier</Button>
        )}
        <Button variant="primary" disabled={step.choosing} onClick={startFirstSync}>Commencer</Button>
      </div>
    </>
  );
}

function ReportView({ said, onClose }: { said: SyncReport; onClose: () => void }) {
  const [openProblem, setOpenProblem] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ folder: string | null; problem: string | null } | null>(null);
  const [picking, setPicking] = useState(false);
  const extra = said.action === 'restart' ? { label: 'Recommencer', onClick: run }
    : said.action === 'retry' ? { label: 'Réessayer', onClick: run }
      : said.action === 'answer' ? { label: 'Répondre', onClick: reopenPhoneSyncQuestion }
        : null;
  const openFolder = (folder: string) => {
    setOpenProblem(null);
    void openSafetyCopyFolder(folder).then(setOpenProblem);
  };
  const choose = async () => {
    if (picking) return;
    setPicking(true);
    setPicked(await pickSafetyFolder());
    setPicking(false);
  };
  return (
    <>
      <div className="phone-sync__body" aria-live="polite">
        {said.alert !== null && <Alert text={said.alert} />}
        {said.paragraphs.map((text, i) => <p key={i}>{text}</p>)}
        {said.folder && <code className="phone-sync__folder">{said.folder}</code>}
        {said.folder && safetyCopyOpenable() && (
          <div className="ui-row-s2 ui-wrap">
            <Button size="s" onClick={() => openFolder(said.folder ?? '')}>Ouvrir le dossier</Button>
          </div>
        )}
        {openProblem !== null && <p className="ui-danger-text" role="status">{openProblem}</p>}
        {picked !== null && (picked.problem !== null
          ? <p className="ui-danger-text" role="status">{picked.problem}</p>
          : picked.folder !== null && <p role="status">{safetyFolderChosenText(picked.folder)}</p>)}
        {said.detail && <Detail text={said.detail} />}
        {said.rows.length > 0 && <Rows rows={said.rows} />}
        {said.notes.map((note, i) => (
          <div key={i} className="phone-sync__note">
            <p>{note.text}</p>
            {note.detail && <Detail text={note.detail} />}
          </div>
        ))}
      </div>
      <div className="phone-sync__actions">
        {said.chooseFolder && safetyCopyFolderChoosable() && (
          <Button variant="secondary" disabled={picking} onClick={() => void choose()}>Choisir un autre dossier</Button>
        )}
        {extra && <Button variant="primary" onClick={extra.onClick}>{extra.label}</Button>}
        <Button variant={extra ? 'secondary' : 'primary'} onClick={onClose}>Fermer</Button>
      </div>
    </>
  );
}

function QuestionView({ question }: { question: SyncQuestion }) {
  const text = describeQuestion(question);
  const guard = question.kind === 'guard';
  return (
    <>
      <div className="phone-sync__body">
        <p>{text.intro}</p>
        {text.rows.length > 0 && <Rows rows={text.rows} open />}
        {text.names.length > 0 && (
          <ul className="phone-sync__names phone-sync__names--list num">
            {text.names.map((name, i) => <li key={`${name}-${i}`}>{name}</li>)}
          </ul>
        )}
        {text.ask !== null && <p>{text.ask}</p>}
      </div>
      <div className="phone-sync__actions">
        <Button variant="secondary" onClick={answer(guard ? 'keepAll' : 'keepHeld')}>{text.keepLabel}</Button>
        <Button variant="danger" onClick={answer(guard ? 'deleteBoth' : 'removeHeld')}>{text.removeLabel}</Button>
      </div>
      <p className="phone-sync__hint">{text.hint}</p>
    </>
  );
}

export default PhoneSyncButton;
