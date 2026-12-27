import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useCloseOnEscapeOrBack } from '../../hooks/useDismiss';
import './Dialog.css';

/**
 * Fenêtre modale au milieu de l'écran, au-dessus des barres et du menu « … » :
 * un titre, ×, et son contenu. Le fond, × et Échap la ferment. `className`
 * s'ajoute à la fenêtre pour ce qui lui est propre (partage, profil). Le
 * retour d'Android la ferme aussi, sans quitter la page. `closeOnBackdrop`
 * faux : un clic à côté ne la ferme pas (fenêtre du premier lancement).
 */
function Dialog({ title, onClose, className, closeOnBackdrop = true, children }: {
  title: string;
  onClose: () => void;
  className?: string;
  closeOnBackdrop?: boolean;
  children: ReactNode;
}) {
  useCloseOnEscapeOrBack(onClose);

  return createPortal(
    <div className="ui-modal-backdrop ui-dialog__backdrop" onClick={closeOnBackdrop ? onClose : undefined}>
      <div className={className ? `ui-dialog ${className}` : 'ui-dialog'} role="dialog" aria-modal="true" aria-label={title}
        onClick={(e) => e.stopPropagation()}>
        <div className="ui-dialog__head">
          <strong>{title}</strong>
          <button type="button" className="ui-dialog__close" onClick={onClose} aria-label="Fermer">×</button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

export default Dialog;
