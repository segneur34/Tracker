import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { useLongPress } from '../../hooks/useLongPress';
import { useTransientValue } from '../../hooks/useTransientValue';
import Button from './Button';
import HoldDial from './HoldDial';

/** Carré rouge de l'arrêt, dans le grand cadran. */
const STOP_ICON = <span className="ui-record-dot ui-record-dot--stop" style={{ width: '48px', height: '48px', borderRadius: '8px' }} />;

/**
 * Bouton qu'on tient pour agir (arrêt de l'enregistrement, arrêt d'une séance
 * du compteur) : tenu `getHoldMs()`, le grand cadran sous le doigt ; un appui
 * court rappelle le geste quelques secondes. À 0, un simple appui agit.
 */
function HoldButton({ onHold, getHoldMs, label, sub, lead, hintAction = 'arrêter', dialTitle, color = 'var(--recording)', icon = STOP_ICON, disabled = false, size, compact, style }: {
  onHold: () => void;
  /** Lue au rendu et à chaque appui : un réglage changé vaut au retour sur la page. */
  getHoldMs: () => number;
  label: string;
  /** Complément en petit, centré sous le texte (« Arrêter / le timer »). */
  sub?: string;
  /** Devant le texte, gardé pendant le rappel du geste (le carré de l'arrêt). */
  lead?: ReactNode;
  /** Verbe du rappel du geste : « Maintenir 2 s pour arrêter ». */
  hintAction?: string;
  dialTitle: string;
  color?: string;
  icon?: ReactNode;
  disabled?: boolean;
  size?: 's' | 'm' | 'l';
  /** Un peu plus petit que sa taille (`Button`) : les arrêts de la page Enregistrer. */
  compact?: boolean;
  style?: CSSProperties;
}) {
  const holdMs = getHoldMs();
  const { pressingMs, handlers } = useLongPress(onHold, getHoldMs, holdMs > 0 && !disabled);
  /** Rappel du geste après un appui trop court, effacé au bout de quelques secondes. */
  const [hint, setHint] = useTransientValue<true>(3000);

  const onClick = (e: MouseEvent) => {
    if (holdMs === 0) {
      onHold();
      return;
    }
    handlers.onClick(e);
    // Le clic qui suit un appui long abouti est annulé par `useLongPress` : seul un appui court rappelle le geste.
    if (!e.defaultPrevented) setHint(true);
  };

  const holdS = (holdMs / 1000).toLocaleString('fr-FR');
  return (
    <>
      <Button variant="danger" size={size} compact={compact} className="ui-btn--hold" style={style} disabled={disabled} {...handlers} onClick={onClick}>
        {lead}
        {hint ? `Maintenir ${holdS} s pour ${hintAction}` : sub ? <span className="ui-btn__stack">{label} <small>{sub}</small></span> : label}
      </Button>
      {pressingMs !== null && <HoldDial pressMs={pressingMs} color={color} icon={icon} title={dialTitle} hint="Maintenez le bouton" />}
    </>
  );
}

export default HoldButton;
