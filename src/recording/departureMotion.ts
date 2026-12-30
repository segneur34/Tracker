import type { JumpPlacement } from '../core/domainTypes';
import type { MotionSetup } from '../platform/motion';
import { DEFAULT_JUMP_PLACEMENT } from './jumpSettings';

/** Ce qu'un départ veut mesurer avec les capteurs : les cases d'Enregistrer, ou les réglages de l'activité au poignet. */
export interface MotionWishes {
  jumps: boolean;
  pumping: boolean;
  /** Virages du surf. */
  turns: boolean;
  cadence: boolean;
  /** Emplacement du téléphone réglé pour les sauts, `null` si l'activité n'en mesure pas. */
  placement: JumpPlacement | null;
  foil: boolean;
}

/**
 * Capture des capteurs d'un départ, la même depuis la page Enregistrer et depuis la montre (élément 377) ; `null` : rien à
 * mesurer. Les sauts l'emportent, à leur emplacement ; pumping et virages, une seule capture, téléphone sur la poitrine ;
 * la cadence seule, là où il est, à la taille par défaut.
 */
export const departureMotion = ({ jumps, pumping, turns, cadence, placement, foil }: MotionWishes): MotionSetup | null => {
  if (jumps) return { placement: placement ?? DEFAULT_JUMP_PLACEMENT, foil, jumps: true, cadence };
  if (pumping || turns) return { placement: 'poitrine', foil, jumps: true, cadence: false };
  return cadence ? { placement: placement ?? 'taille', foil: false, jumps: false, cadence: true } : null;
};
