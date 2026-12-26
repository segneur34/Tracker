import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { confirmDesk, type ConfirmQuestion } from '../hooks/confirmDialog';
import Button from './ui/Button';
import Dialog from './ui/Dialog';

/** Une question qui en remplace une autre (nom, puis brouillon, en quittant) n'écoute « Confirmer » qu'après ce délai : un double appui répondrait aux deux. */
const CHAINED_CONFIRM_DELAY_MS = 500;

/** La fenêtre d'une question ; « Annuler » a le focus : une touche Entrée restée appuyée ne confirme rien. */
function ConfirmDialog({ question }: { question: ConfirmQuestion }) {
  const actions = useRef<HTMLDivElement>(null);
  /** Quand cette question en a remplacé une autre dans la fenêtre ouverte ; 0 pour la première. */
  const chainedAt = useRef(0);
  const shown = useRef<ConfirmQuestion | null>(null);
  useEffect(() => {
    const page = document.getElementById('root');
    const before = document.activeElement;
    // La page dessous ne prend plus ni le clavier ni le toucher, comme sous la question du navigateur.
    if (page) page.inert = true;
    return () => {
      if (page) page.inert = false;
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (shown.current !== null && shown.current !== question) chainedAt.current = performance.now();
    shown.current = question;
    actions.current?.querySelector('button')?.focus();
  }, [question]);
  const answer = (yes: boolean) => confirmDesk.answer(question, yes);
  const confirm = () => {
    if (chainedAt.current === 0 || performance.now() - chainedAt.current >= CHAINED_CONFIRM_DELAY_MS) answer(true);
  };
  return (
    <Dialog title="Confirmation" className="ui-confirm" onClose={() => answer(false)}>
      <p className="ui-m-0">{question.message}</p>
      <div className="ui-dialog__actions" ref={actions}>
        <Button onClick={() => answer(false)}>Annuler</Button>
        <Button variant={question.danger ? 'danger' : 'primary'} onClick={confirm}>Confirmer</Button>
      </div>
    </Dialog>
  );
}

/**
 * Fenêtre de confirmation commune (lot 332), montée une fois dans le routeur ; les écrans la demandent par `askThen`
 * (`hooks/confirmDialog.ts`). Fond, ×, Échap et retour d'Android valent « Annuler » ; une page quittée aussi.
 */
function ConfirmHost() {
  const question = useSyncExternalStore(confirmDesk.store.subscribe, confirmDesk.store.get);
  const { pathname } = useLocation();
  useEffect(() => () => confirmDesk.dismiss(), [pathname]);
  return question && <ConfirmDialog question={question} />;
}

export default ConfirmHost;
