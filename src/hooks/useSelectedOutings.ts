import { useMemo } from 'react';
import type { OutingSelection } from '../library/outingSelection';
import { OUTING_FILTERS_DEFAULT } from '../library/outingsView';
import { useFoundOutings } from './useFoundOutings';
import { useOutingsMap } from './useOutingsMap';

/**
 * Sorties d'une sélection de la carte des sorties, relues de son adresse (`selectionOf`) : pour la page qui les liste
 * (lot 378) et la comparaison qui en part (élément 394). `selection` stable d'un rendu à l'autre, et le résultat
 * tant que rien n'est lu de plus.
 */
export const useSelectedOutings = (selection: OutingSelection) => {
  const zone = selection.kind === 'zone' ? selection.zone : null;
  const sourceFile = selection.kind === 'similar' ? selection.file : null;
  const filters = selection.kind === 'zone' ? selection.filters : OUTING_FILTERS_DEFAULT;
  const { traced, tracks, reading, settled } = useOutingsMap(filters, sourceFile);
  const found = useFoundOutings({ traced, tracks, zone, sourceFile, filters });
  return useMemo(() => ({ traced, found, reading, settled }), [traced, found, reading, settled]);
};
