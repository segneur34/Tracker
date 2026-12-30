/** État de navigation de la page de comparaison (élément 388), à part de son adresse : il ne vaut que pour cette ouverture. */
export interface CompareLinkState {
  /** Tableau ouvert depuis sa liste, juste avant dans l'historique. */
  fromList?: boolean;
}

export const compareLinkState = (state: unknown): CompareLinkState => (typeof state === 'object' && state !== null ? state : {});
