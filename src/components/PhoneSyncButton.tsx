import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { SETTINGS_PAIRING_PATH } from '../core/parentPage';
import { createStore } from '../hooks/createStore';
import { useCloseOnOutsideOrEscape } from '../hooks/useDismiss';
import { isRecordingActive } from '../hooks/useRecorder';
import {
  cancelPhoneSyncWait, leavePhoneSyncQuestion, phoneSyncStep, startWatchAutoSync, syncConnected, synchronizeWithPhone, usePhoneSync,
  useWatchRereading, type PhoneSyncStep,
} from '../hooks/useSessionLibrary';
import type { SyncChoice } from '../library/syncChoice';
import { firstRunShown } from '../hooks/firstRunGuide';
import { routeStore } from '../hooks/routeFiles';
import {
  SYNC_RUNNING_TITLE, SYNC_WINDOW_TITLE, describeNoPhone, describePhoneSync, describeQuestion, describeWait, linkedPhoneText, syncSubtitle,
  type SyncReport,
} from '../library/syncReport';
import { phoneCableAvailable } from '../platform/phoneCable';
import {
  onWirelessArrival, onWirelessDeparture, wirelessAvailable, wirelessPhones,
} from '../platform/wirelessPhone';
import { watchRereadAvailable } from '../platform/watchCable';
import { IconChevronDown, IconRefresh } from './icons';
import { ProgressView, QuestionView, ReportView, WaitView } from './PhoneSyncViews';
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
 * ouverte (`?bloc=relier`). Pendant l'échange, des conseils : laisser le téléphone sur Tracker (Wi-Fi, lot 369), et ce
 * qu'est une première synchronisation, qui part sans clic de plus. Si elle a remplacé des fichiers, son compte rendu dit
 * où sont leurs anciennes versions, avec « Ouvrir le dossier » (lot 368). Après une synchronisation réussie, les copies
 * interrompues d'une version précédente peuvent partir à la corbeille de Windows (`InterruptedCopies`). À côté du bouton, « Redmi relié » tant que le sans-fil tient un téléphone ; rien
 * ne se lance à son arrivée. Absent ailleurs (navigateur, téléphone).
 * Depuis le lot 257, « Synchroniser » ouvre aussi la fenêtre depuis la barre du haut (`PhoneSyncTopButton`), sur
 * n'importe quelle page : la fenêtre (`PhoneSyncWindow`) est posée une fois par le cadre, ouverte par l'un ou l'autre.
 * Depuis le lot 297, elle s'ouvre aussi seule après l'import d'une montre branchée, téléphone relié (`startWatchAutoSync`).
 * Ses écrans (avancement, attente, question, compte rendu) sont dans `PhoneSyncViews.tsx`, communs avec la fenêtre du
 * premier lancement (lot 367).
 */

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
    return () => {
      alive = false;
      stops.forEach((stop) => stop());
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
    case 'computerBusy':
    case 'comparing':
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
 * une synchronisation en cours n'est pas doublée. Rien tant que la fenêtre du premier lancement est ouverte (lot 367) :
 * jamais deux fenêtres, et la première synchronisation attend son clic, même montre branchée.
 */
const openPhoneSyncWindow = () => {
  if (firstRunShown()) return;
  windowOpen.set(true);
  const now = phoneSyncStep().step;
  if (now === 'idle' || now === 'over') run();
};

/** Étapes où la synchronisation tourne : recherche, attente du téléphone, comparaison, échange. */
const RUNNING_STEPS: ReadonlySet<PhoneSyncStep['step']> = new Set(['searching', 'waiting', 'computerBusy', 'comparing', 'syncing']);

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
 * un menu dessiné par l'application, « Téléphone seulement » et « Montre seulement ». Hors du programme Windows,
 * le bouton n'existe pas. La flèche tourne aussi pendant la lecture de la montre.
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
  const view = windowOf(step);
  // Fermer la question ne décide rien : la fenêtre passe au compte rendu de ce qui est fait, qui la rappelle. Fermer
  // pendant une attente vaut « Annuler » ; pendant l'échange, la synchronisation continue.
  const onClose = step.step === 'question' ? leavePhoneSyncQuestion
    : step.step === 'waiting' || step.step === 'noPhone' ? cancel : close;
  const succeeded = step.step === 'over' && step.result.kind === 'synced' && step.result.outcome.refusal === null && view.said?.action !== 'restart';

  return (
    <Dialog title={view.title} onClose={onClose} className="phone-sync__dialog">
      {view.subtitle !== null && <p className="phone-sync__subtitle">{view.subtitle}</p>}
      {step.step === 'question' ? <QuestionView question={step.question} />
        : step.step === 'waiting' ? <WaitView wait={step.wait} atMs={step.atMs} firewallMessage={step.firewallMessage} onCancel={cancel} />
          : step.step === 'noPhone' ? <NoPhoneView onClose={cancel} onPair={pair} />
            : view.said !== null ? <ReportView said={view.said} succeeded={succeeded} onRestart={run} onClose={close} />
              : <ProgressView step={step} />}
    </Dialog>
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

export default PhoneSyncButton;
