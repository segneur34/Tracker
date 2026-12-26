import { plainError } from '../platform/errorText';
import { useEffect, useMemo, useState } from 'react';
import type { ImuRecording } from '../core/imuFile';
import {
  longestPumpSeries, measureFlightPumping, sessionPumpSeries, summarizePumping, type FlightPumping, type FlightSpan, type PumpDetection, type PumpingSeries, type PumpJump,
} from '../core/pumping';
import type { CumulativeTrack, TrackPoint } from '../core/types';
import { cachedSessionMotion, loadSessionMotion, useSessionMotionReader } from './sessionMotion';
import { hasSessionMotion, useLibrarySession } from './useSessionLibrary';
import { useKeptForTrack } from './useTrackAnalysis';

/**
 * Capteurs d'une session sur foil, surf ou voile, pour le pumping des vols
 * (`core/pumping.ts`) : son `.imu` lu et décodé à l'ouverture de l'analyse
 * (des onglets « vols » ou « pumping »), si le pumping est coché.
 * Le pumping se recalcule à chaque seuil (il suit les vols) : rien n'est rangé
 * dans la fiche. La capture est partagée avec les sauts (`loadSessionMotion`).
 */

/**
 * `none` : pas de capteurs pour cette session, ou pumping décoché ;
 * `loading` : lecture en cours ; `ready` : mesures disponibles ; `error` :
 * lecture impossible (`error` en dit la raison).
 */
export type PumpingStatus = 'none' | 'loading' | 'ready' | 'error';

export const useSessionPumping = (file: string | null, enabled: boolean) => {
  const session = useLibrarySession(file);
  const motion = file !== null && session !== undefined && hasSessionMotion(file);
  const wanted = enabled && motion && file !== null;
  const [state, setState] = useState<{ file: string; recording: ImuRecording | null; error: string | null } | null>(null);
  useSessionMotionReader();
  const hit = wanted ? cachedSessionMotion(file) : null;

  useEffect(() => {
    if (!wanted || file === null || hit) return;
    let cancelled = false;
    loadSessionMotion(file).then(
      (recording) => {
        if (!cancelled) setState({ file, recording, error: null });
      },
      (err: unknown) => {
        if (!cancelled) setState({ file, recording: null, error: plainError(err, 'Lecture des capteurs impossible.') });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [wanted, file, hit]);

  const mine = state !== null && state.file === file ? state : null;
  const recording = wanted ? hit ?? mine?.recording ?? null : null;
  const error = wanted ? mine?.error ?? null : null;
  const status: PumpingStatus = !wanted ? 'none' : recording ? 'ready' : error ? 'error' : 'loading';
  return { status, recording, error, hasMotion: motion };
};

/** Aucune série : la même liste d'un rendu à l'autre. */
const NO_SERIES: PumpingSeries[] = [];
/** Aucun saut : la même liste d'un rendu à l'autre. */
const NO_JUMPS: readonly PumpJump[] = [];

/** Ce que la mesure lit des vols, en texte : numéro, début et fin de chacun. */
const flightSpansKey = (flights: readonly Pick<FlightSpan, 'n' | 'startMs' | 'endMs'>[]): string =>
  flights.map((f) => `${f.n}|${f.startMs}|${f.endMs}`).join(';');

/**
 * Pumping des vols (voile, surf), mesuré sur la capture lue par `useSessionPumping` :
 * par vol (`byFlight`, par numéro), son résumé, les séries de coups de la
 * session, numérotées dans l'ordre (`series`), et les 3 plus longues
 * (`seriesPodium`), le haut de l'onglet ; les 3 plus longs vols (`podium`).
 * Il suit les vols, donc le seuil du brouillon, et les sauts de la session, qui
 * n'ont aucun coup (`jumps` : liste stable d'un rendu à l'autre, tout se recalcule sinon).
 */
export const useFlightPumping = <F extends Pick<FlightSpan, 'n' | 'startMs' | 'endMs' | 'durationS'>>(
  recording: ImuRecording | null, detection: PumpDetection | null, track: TrackPoint[], cumulative: CumulativeTrack, flights: F[],
  jumps: readonly PumpJump[] = NO_JUMPS
) => {
  // Un réglage qui rend les mêmes vols dans une liste neuve ne refait pas la mesure (T2-1).
  const spans = useKeptForTrack(track, flightSpansKey(flights), () => flights);
  const byFlight = useMemo(() => {
    if (!recording || !detection || spans.length === 0) return null;
    const list = measureFlightPumping(recording, detection, track, cumulative, spans, jumps);
    return new Map(list.flatMap((x): [number, FlightPumping][] => (x ? [[x.n, x]] : [])));
  }, [recording, detection, track, cumulative, spans, jumps]);
  const summary = useMemo(() => (byFlight ? summarizePumping([...byFlight.values()]) : null), [byFlight]);
  const series = useMemo(() => (byFlight ? sessionPumpSeries([...byFlight.values()]) : NO_SERIES), [byFlight]);
  const seriesPodium = useMemo(() => longestPumpSeries(series, 3), [series]);
  const podium = useMemo(() => [...flights].sort((a, b) => b.durationS - a.durationS).slice(0, 3), [flights]);
  return { byFlight, summary, series, seriesPodium, podium };
};
