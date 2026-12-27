import { useEffect, useRef, type ReactNode } from 'react';
import type { InstallStep } from '../../library/firstRun';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';

const STEPS: readonly { step: InstallStep; label: string }[] = [
  { step: 'folder', label: 'Dossier' },
  { step: 'phone', label: 'Téléphone' },
  { step: 'sync', label: 'Synchronisation' },
];

/**
 * Le cadre d'un écran du premier lancement : titre, les trois étapes, son contenu et ses boutons. `step` : l'étape en
 * cours, `done` quand tout est fait. `screen` change à chaque écran : le bouton principal prend alors le clavier. `later`
 * faux : pas de « Plus tard » (l'écran a son propre bouton pour fermer). ×, Échap et « Plus tard » font `onClose` ; un
 * clic à côté ne fait rien.
 */
function FirstRunFrame({ title, step, screen, later = true, onClose, actions, children }: {
  title: string;
  step: InstallStep | 'done';
  screen: string;
  later?: boolean;
  onClose: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = body.current?.querySelector<HTMLElement>('.ui-btn--primary:not(:disabled)') ?? body.current?.querySelector<HTMLElement>('.ui-btn:not(:disabled)');
    target?.focus();
  }, [screen]);

  const current = step === 'done' ? STEPS.length : STEPS.findIndex((s) => s.step === step);
  return (
    <Dialog title={title} onClose={onClose} className="first-run" closeOnBackdrop={false}>
      <div className="first-run__body" ref={body} data-ecran={screen}>
        <ol className="first-run__steps">
          {STEPS.map(({ step: key, label }, i) => (
            <li key={key} className={i < current ? 'first-run__step--done' : i === current ? 'first-run__step--now' : undefined}
              aria-current={i === current ? 'step' : undefined}>
              {label}{i < current && <span aria-label="fait"> ✓</span>}
            </li>
          ))}
        </ol>
        {children}
        {(later || actions) && (
          <div className="first-run__actions">
            {later && <Button variant="ghost" className="first-run__later" onClick={onClose}>Plus tard</Button>}
            {actions}
          </div>
        )}
      </div>
    </Dialog>
  );
}

export default FirstRunFrame;
