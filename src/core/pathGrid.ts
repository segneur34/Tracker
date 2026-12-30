/**
 * Trace d'une sortie ramenée à un pas fixe de distance, pour comparer des sorties entre elles (élément 388) : une case
 * tous les `stepM` mètres de distance retenue. Colonnes de même longueur, de la première case à la dernière.
 */
export interface ComparePath {
  startMs: number;
  endMs: number;
  stepM: number;
  lat: Float64Array;
  lon: Float64Array;
  /** Temps écoulé depuis le départ, arrêts compris, en secondes. */
  tS: Float64Array;
  /** Part de `tS` passée à l'arrêt, cumulée, en secondes. */
  stopS: Float64Array;
  /** Altitude lissée en mètres, `NaN` sans altitude. */
  ele: Float64Array;
  /** Fréquence cardiaque, `NaN` sans mesure. */
  hr: Float64Array;
}
