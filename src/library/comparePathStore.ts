import { comparePathsDocument, type PreviewBackend } from '../platform/previewStore';
import { COMPARE_PATH_VERSION, parseCompareDocument, type EncodedPath } from './comparePath';
import { createTrackStore, flushedWhenHidden, type TrackStore, type TrackStoreOptions } from './outingTrackStore';

/**
 * Traces de la comparaison (élément 388), gardées sur l'appareil : le magasin de la carte des sorties
 * (`outingTrackStore.ts`), sur un document à elles. Il pèse dix fois celui de la carte (8 Ko par sortie, 3 Mo pour 400) et
 * s'écrit d'un bloc : l'écriture attend plus longtemps, pour que la première préparation le réécrive une dizaine de
 * fois et non à chaque sortie (13 Mo écrits en tout pour 400, au lieu de 600). Une page quittée ou cachée l'écrit
 * aussitôt ; une application tuée d'un coup perd au plus ce délai de calcul, refait à la visite suivante.
 */
export const COMPARE_STORE_DEFAULTS: TrackStoreOptions = { writeEvery: 50, writeDelayMs: 30_000 };

export const createComparePathStore = (backend: PreviewBackend, options: TrackStoreOptions = COMPARE_STORE_DEFAULTS): TrackStore<EncodedPath> =>
  createTrackStore({ version: COMPARE_PATH_VERSION, parse: parseCompareDocument }, backend, options);

/** Celui de l'appareil. */
export const comparePathStore: TrackStore<EncodedPath> = flushedWhenHidden(createComparePathStore(comparePathsDocument));
