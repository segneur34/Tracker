import { toFixedNumber } from '../core/basics';
import { commaDecimal, formatDistance, type DistanceUnit } from '../core/units';
import type { RouteLeg, waypointDistances } from './route';

/**
 * Ligne d'état du retour calculé d'une boucle, sous la carte de planification :
 * longueur, rapport à l'aller, part commune avec lui. `null` sans retour
 * calculé à part (`loopReturn`) ou tant qu'il n'est pas prêt.
 */
export const loopReturnText = ({ leg, distances, distanceUnit, maxRatio }: {
  /** Tronçon du retour, le dernier de la boucle ; `undefined` hors du mode « Boucle ». */
  leg: Pick<RouteLeg, 'status' | 'loopReturn'> | undefined;
  /** Distances de chaque point (`waypointDistances`), le retour au départ en dernier. */
  distances: ReturnType<typeof waypointDistances>;
  distanceUnit: DistanceUnit;
  /** Au plus tant de fois l'aller (Réglages) ; `null` : pas d'évitement. */
  maxRatio: number | null;
}): string | null => {
  const mark = leg?.loopReturn;
  if (!mark || leg?.status !== 'ready') return null;
  if (!mark.outcome || mark.sharedM === undefined) return 'Retour enregistré avec l\'itinéraire.';
  const n = distances.length;
  const returnM = distances[n - 1].legM;
  const outboundM = distances[n - 2].cumulativeM;
  const km = (m: number) => formatDistance(m, distanceUnit, 1);
  const variant = mark.variant > 0 ? ` (variante ${mark.variant + 1})` : '';
  if (mark.outcome === 'avoided') {
    const ratio = outboundM > 0 ? ` (${commaDecimal(toFixedNumber(returnM / outboundM, 2))} × l'aller)` : '';
    return `Retour par d'autres voies${variant} : ${km(returnM)}${ratio}, ${km(mark.sharedM)} sur l'aller.`;
  }
  const why = mark.tooLong
    ? 'Aller trop long pour éviter ses voies'
    : `Pas de retour par d'autres voies sous ${maxRatio ?? '—'} × l'aller`;
  return `${why} : retour le plus court${variant}, ${km(mark.sharedM)} sur l'aller. Posez des points sur le retour pour le modeler.`;
};
