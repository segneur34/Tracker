import type { RawTrackPoint } from '../core/types';
import { T0, at } from './geo.fixture';

/**
 * Trace d'essai tirée d'une fonction du temps : la même sortie à toute cadence
 * (règle 2). Fichier de test seulement : le code de l'application ne l'importe pas.
 */

/** Position (mètres à l'est et au nord du départ) et vitesse de l'appareil d'un instant, en secondes depuis le départ. */
export type Sample = { eastM: number; northM?: number; speedMs?: number };

/** Point brut à `eastM` mètres à l'est et `northM` au nord du départ, `s` secondes après lui. */
export const pointAt = (eastM: number, s: number, northM = 0): RawTrackPoint => ({
  ...at(eastM, northM),
  time: new Date(T0 + s * 1000).toISOString(),
});

/** Trace de `seconds` s à `hz`, chaque point tiré de `sampleAt` à son instant : la même trace à toute cadence. */
export const sampled = (seconds: number, hz: number, sampleAt: (t: number) => Sample): RawTrackPoint[] => {
  const raw: RawTrackPoint[] = [];
  for (let k = 0; k <= seconds * hz; k++) {
    const t = k / hz;
    const { eastM, northM = 0, speedMs } = sampleAt(t);
    raw.push({ ...pointAt(eastM, t, northM), ...(speedMs !== undefined ? { speedMs } : {}) });
  }
  return raw;
};
