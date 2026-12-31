import { describe, expect, it } from 'vitest';
import { toFixedNumber } from '../core/basics';
import { commaDecimal, formatDistance, type DistanceUnit } from '../core/units';
import { loopReturnText } from './loopReturnText';
import type { LoopReturn, RouteLeg } from './route';

type Leg = Pick<RouteLeg, 'status' | 'loopReturn'>;
type Distances = { cumulativeM: number; legM: number }[];

/** Copie gelée du texte tel qu'il était calculé dans `PlanningPage.tsx` avant le lot 317. */
const frozen = (returnLeg: Leg | undefined, distances: Distances, distanceUnit: DistanceUnit, loopRatio: number | null): string | null => {
  const returnMark = returnLeg?.loopReturn;
  if (!returnMark || returnLeg?.status !== 'ready') return null;
  if (!returnMark.outcome || returnMark.sharedM === undefined) return 'Retour enregistré avec l\'itinéraire.';
  const n = distances.length;
  const returnM = distances[n - 1].legM;
  const outboundM = distances[n - 2].cumulativeM;
  const km = (m: number) => formatDistance(m, distanceUnit, 1);
  const variant = returnMark.variant > 0 ? ` (variante ${returnMark.variant + 1})` : '';
  if (returnMark.outcome === 'avoided') {
    const ratio = outboundM > 0 ? ` (${commaDecimal(toFixedNumber(returnM / outboundM, 2))} × l'aller)` : '';
    return `Retour par d'autres voies${variant} : ${km(returnM)}${ratio}, ${km(returnMark.sharedM)} sur l'aller.`;
  }
  const why = returnMark.tooLong
    ? 'Aller trop long pour éviter ses voies'
    : `Pas de retour par d'autres voies sous ${loopRatio ?? '—'} × l'aller`;
  return `${why} : retour le plus court${variant}, ${km(returnMark.sharedM)} sur l'aller. Posez des points sur le retour pour le modeler.`;
};

/** Boucle A, B, A : 4 km d'aller, 5,2 km de retour. */
const LOOP: Distances = [{ cumulativeM: 0, legM: 0 }, { cumulativeM: 4000, legM: 4000 }, { cumulativeM: 9200, legM: 5200 }];
const EMPTY_OUTBOUND: Distances = [{ cumulativeM: 0, legM: 0 }, { cumulativeM: 0, legM: 0 }, { cumulativeM: 700, legM: 700 }];
const leg = (status: RouteLeg['status'], mark?: Partial<LoopReturn>): Leg =>
  ({ status, ...(mark && { loopReturn: { basis: 'aller', variant: 0, ...mark } }) });

describe('texte du retour d’une boucle', () => {
  it('rien hors d’un retour calculé à part et prêt', () => {
    const of = (l: Leg | undefined) => loopReturnText({ leg: l, distances: LOOP, distanceUnit: 'km', maxRatio: 1.5 });
    expect(of(undefined)).toBeNull();
    expect(of(leg('ready'))).toBeNull();
    expect(of(leg('pending', { outcome: 'avoided', sharedM: 100 }))).toBeNull();
    expect(of(leg('error', { outcome: 'avoided', sharedM: 100 }))).toBeNull();
  });

  it('dit le retour rangé, celui qui évite l’aller et le plus court', () => {
    const of = (mark: Partial<LoopReturn>, maxRatio: number | null = 1.5) =>
      loopReturnText({ leg: leg('ready', mark), distances: LOOP, distanceUnit: 'km', maxRatio });
    expect(of({})).toBe('Retour enregistré avec l\'itinéraire.');
    expect(of({ outcome: 'avoided', sharedM: 300 })).toBe('Retour par d\'autres voies : 5,2 km (1,3 × l\'aller), 0,3 km sur l\'aller.');
    expect(of({ outcome: 'shortest', sharedM: 4000, variant: 1 })).toBe(
      'Pas de retour par d\'autres voies sous 1.5 × l\'aller : retour le plus court (variante 2), 4,0 km sur l\'aller. Posez des points sur le retour pour le modeler.'
    );
  });

  it('identique à la copie gelée, dans tous les cas', () => {
    const marks: (Partial<LoopReturn> | undefined)[] = [undefined, {}];
    for (const outcome of ['avoided', 'shortest'] as const) {
      for (const variant of [0, 3]) {
        for (const sharedM of [undefined, 0, 1234]) for (const tooLong of [undefined, true]) marks.push({ outcome, variant, sharedM, tooLong });
      }
    }
    let compared = 0;
    for (const status of ['pending', 'ready', 'error'] as const) {
      for (const mark of marks) {
        for (const distances of [LOOP, EMPTY_OUTBOUND]) {
          for (const distanceUnit of ['km', 'nm'] as DistanceUnit[]) {
            for (const maxRatio of [null, 1.5, 2]) {
              const l = leg(status, mark);
              expect(loopReturnText({ leg: l, distances, distanceUnit, maxRatio })).toBe(frozen(l, distances, distanceUnit, maxRatio));
              compared += 1;
            }
          }
        }
      }
    }
    expect(compared).toBe(3 * 26 * 2 * 2 * 3);
  });
});
