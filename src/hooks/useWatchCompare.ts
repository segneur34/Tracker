import { useEffect, useMemo, useState } from 'react';
import { trackBounds } from '../core/displayConfig';
import { kinematicsProfileOf } from '../core/prepareTrack';
import type { KinematicsProfile } from '../core/sessionSpeed';
import type { SportProfile } from '../core/sportProfiles';
import type { TrackPoint } from '../core/types';
import { compareSummary, compareWatch, watchPositionAt, type WatchComparison, type WatchGap } from '../core/watchCompare';
import type { HeartDevice } from '../core/watchHeartRate';
import { GAP_MARGIN_SHARE, gapAxisRange, gapPoints, nextGapIndex, watchCurves, type WatchCurves } from '../core/watchView';
import type { SessionSource } from '../library/record';
import { runInWorker } from '../library/trackWorkerClient';
import { WATCH_COMPARE_PROBLEMS, comparableWatchTexts, wristDistanceM, type WatchCompareProblem } from '../library/watchComparison';
import type { WatchTrace } from '../library/watchTraces';
import { isNativeApp } from '../platform/runtime';
import { useNarrowScreen } from './useNarrowScreen';
import { listSessionWatchTraces, readSessionWatchTraces } from './useSessionLibrary';
import type { MapFocus, ZoomedChart } from './useZoomOnMap';

/**
 * Interrupteur « Montre » d'une analyse (lot 296, étape 3), le même pour toutes : la trace de la montre rangée à côté de
 * la session du téléphone, comparée à celle qui est affichée. Sur ordinateur seulement, pour une session enregistrée par
 * le téléphone qu'une trace de `montre/` recouvre assez ; sinon `null`, et la page n'en sait rien.
 *
 * - Une fois la trace affichée, un seul listage du dossier. La montre n'est lue et calculée qu'au premier allumage, avec
 *   le calcul, l'allure et le seuil de la session du téléphone ; éteinte puis rallumée, rien n'est relu.
 * - Lecture seule : ni fiche, ni trace, ni brouillon n'est touché.
 * - Tout est rattaché au fichier de la session : une autre session, ou la page quittée, jette ce qui se lisait. Rien
 *   n'est retenu d'une ouverture à l'autre : l'interrupteur est éteint à chaque fois.
 * - Un écart choisi est la surbrillance de la carte : il efface celle des onglets, et l'inverse.
 */
export interface WatchCompareInput {
  /** Fichier de la session affichée, `null` hors de la mémoire. */
  file: string | null;
  /** D'où vient la session (`SessionRecord.source`) : seule une session enregistrée par le téléphone se compare. */
  source: SessionSource | null;
  /** Trace affichée, et si elle répond aux réglages courants (`GpxAnalysisInput.settled`). */
  track: TrackPoint[];
  settled: boolean;
  profile: SportProfile;
  /** Allure de la session du téléphone, en m/s : les filtres de la montre s'y accordent. */
  referenceSpeedMs: number;
  /** Seuil d'activité de la session, brouillon compris, dans `thresholdUnit`. */
  threshold: number;
  /** Appareil d'où vient la FC de la session (`heartOriginOf`) ; `null` : la fiche ne le dit pas, la comparaison le cherche. */
  heartOrigin: HeartDevice | null;
  /** Lissage de plus de la vitesse dans les graphes de l'analyse, en secondes ; 0 par défaut (voile, surf) : la vitesse de la trace. */
  chartSmoothingS?: number;
  /** Graphes qui montrent la montre : un écart choisi les zoome. */
  charts: readonly ZoomedChart[];
  /** Surbrillance des onglets (`useMapHighlight`). */
  highlight: { active: boolean; clear: () => void };
}

/** La montre lue et comparée. */
export interface WatchResult {
  comparison: WatchComparison;
  /** Courbes de la montre sur les points du téléphone. */
  curves: WatchCurves;
  /** Distance affichée au poignet, sur toute la sortie de la montre, en mètres ; `null` si la trace ne la porte pas. */
  wristM: number | null;
  /** Phrase de synthèse. */
  summary: string;
  /** Premier instant de la session. */
  startMs: number;
}

export interface WatchCompareView {
  /** Traces de la montre comparées, par leurs noms. */
  traces: readonly WatchTrace[];
  on: boolean;
  toggle: () => void;
  /** Montre comparée ; `null` éteint, pendant la lecture, ou s'il n'y a rien à comparer. */
  result: WatchResult | null;
  /** Pourquoi il n'y a rien à comparer, une fois allumé. */
  problem: string | null;
  /** Écart choisi, et son rang ; `null` et -1 : aucun. */
  gap: WatchGap | null;
  gapIndex: number;
  /** Une flèche mène à un autre écart. */
  canStep: (direction: 1 | -1) => boolean;
  step: (direction: 1 | -1) => void;
  /** « Tout voir » : plus d'écart choisi, carte et graphes entiers. */
  showAll: () => void;
  /** Cadrage de la carte demandé par un écart, « Tout voir » ou l'extinction. */
  focus: MapFocus | null;
}

/** Ce qu'il faut lire : une autre demande (calcul, allure) relit la montre. */
interface WatchRequest {
  traces: WatchTrace[];
  profile: KinematicsProfile;
  referenceSpeedMs: number;
}

type WatchReading = { tracks: TrackPoint[][]; wristM: number | null } | { problem: WatchCompareProblem };

interface WatchState {
  file: string | null;
  /** Traces à comparer, par leurs noms ; `null` : pas encore listées. */
  traces: WatchTrace[] | null;
  on: boolean;
  read: { request: WatchRequest; reading: WatchReading } | null;
  gap: WatchGap | null;
  focus: MapFocus | null;
}

const newState = (file: string | null): WatchState => ({ file, traces: null, on: false, read: null, gap: null, focus: null });

/** Lit les traces de la montre et les passe par la cinématique du téléphone. Ne lève pas. */
const readWatch = async ({ traces, profile, referenceSpeedMs }: WatchRequest): Promise<WatchReading> => {
  const { gpx, problem } = comparableWatchTexts(await readSessionWatchTraces(traces));
  if (problem) return { problem };
  try {
    const prepared = await Promise.all(gpx.map((text) => runInWorker('prepare', text, { profile, referenceSpeedOverrideMs: referenceSpeedMs })));
    return { tracks: prepared.map((p) => p.track), wristM: wristDistanceM(gpx) };
  } catch {
    return { problem: 'illisible' };
  }
};

/** Calcul fait à la première demande, puis gardé. */
const lazily = <T>(compute: () => T): (() => T) => {
  let done: { value: T } | null = null;
  return () => (done ??= { value: compute() }).value;
};

export const useWatchCompare = ({
  file, source, track, settled, profile, referenceSpeedMs, threshold, heartOrigin, chartSmoothingS = 0, charts, highlight,
}: WatchCompareInput): WatchCompareView | null => {
  const narrow = useNarrowScreen();
  const [stored, setState] = useState(() => newState(file));
  // Autre session : tout repart de zéro pendant ce rendu même, rien de la précédente ne se montre.
  const state = stored.file === file ? stored : newState(file);
  if (state !== stored) setState(state);
  /** Change l'état de cette session ; sans effet si une autre est venue entre-temps. */
  const change = (patch: Partial<WatchState>) => setState((s) => (s.file === file ? { ...s, ...patch } : s));

  const eligible = !narrow && file !== null && source === 'enregistrement' && track.length > 1 && !isNativeApp();
  const { traces, on, read } = state;
  const { minOverlapS } = profile.watchCompare;
  const listed = traces !== null;
  useEffect(() => {
    if (!eligible || listed) return undefined;
    let alive = true;
    void listSessionWatchTraces({ startMs: track[0].timeMs, endMs: track[track.length - 1].timeMs }, minOverlapS).then((found) => {
      if (alive) setState((s) => (s.file === file ? { ...s, traces: found } : s));
    });
    return () => {
      alive = false;
    };
  }, [eligible, listed, file, track, minOverlapS]);

  const available = eligible && traces !== null && traces.length > 0;
  const request = useMemo(
    (): WatchRequest | null => (available && traces ? { traces, profile: kinematicsProfileOf(profile), referenceSpeedMs } : null),
    [available, traces, profile, referenceSpeedMs]
  );
  const reading = read !== null && read.request === request ? read.reading : null;
  const mustRead = on && settled && reading === null;
  useEffect(() => {
    if (!mustRead || !request) return undefined;
    let alive = true;
    void readWatch(request).then((next) => {
      if (alive) setState((s) => (s.file === file ? { ...s, read: { request, reading: next } } : s));
    });
    return () => {
      alive = false;
    };
  }, [mustRead, request, file]);

  const compared = useMemo(
    () => lazily((): WatchResult | null => {
      if (!reading || 'problem' in reading) return null;
      const comparison = compareWatch(track, reading.tracks, profile, { threshold, heartOrigin });
      return comparison && {
        comparison, curves: watchCurves(comparison, profile, chartSmoothingS), wristM: reading.wristM,
        summary: compareSummary(comparison, profile.watchCompare), startMs: track[0].timeMs,
      };
    }),
    [reading, track, profile, threshold, heartOrigin, chartSmoothingS]
  );

  // Une surbrillance d'onglet montrée : l'écart choisi et son cadrage s'effacent (une seule à la fois sur la carte).
  if (highlight.active && (state.gap !== null || state.focus !== null)) change({ gap: null, focus: null });

  if (!available) return null;
  const done = on && settled && reading !== null;
  const result = done ? compared() : null;
  const gaps = result?.comparison.gaps ?? [];
  // Comparaison refaite (seuil, calcul) : l'écart choisi dans la précédente n'y est plus.
  const gapIndex = state.gap === null || highlight.active ? -1 : gaps.indexOf(state.gap);

  const wholeFocus = (points: readonly TrackPoint[]): MapFocus | null => {
    const bounds = trackBounds(points);
    return bounds && { bounds };
  };
  const select = (gap: WatchGap) => {
    if (!result) return;
    const { alignment, watchTrack } = result.comparison;
    const [start, end] = gapPoints(gap, track.length);
    const seen = track.slice(start, end + 1).flatMap(({ lat, lon }, k) => {
      const watch = watchPositionAt(alignment, watchTrack, start + k);
      return watch ? [{ lat, lon }, { lat: watch[0], lon: watch[1] }] : [{ lat, lon }];
    });
    const bounds = trackBounds(seen);
    highlight.clear();
    for (const { zoom, axis } of charts) zoom.set(gapAxisRange(axis, gap, GAP_MARGIN_SHARE));
    change({ gap, focus: bounds && { bounds } });
  };
  const resetCharts = () => {
    for (const { zoom } of charts) zoom.reset();
  };

  return {
    traces,
    on,
    toggle: () => {
      if (!on) {
        // Un échec se retente à l'allumage suivant.
        change({ on: true, ...(reading && 'problem' in reading ? { read: null } : {}) });
        return;
      }
      if (gapIndex >= 0) resetCharts();
      change({ on: false, gap: null, focus: gapIndex >= 0 ? wholeFocus(track) : null });
    },
    result,
    problem: !done ? null : 'problem' in reading ? WATCH_COMPARE_PROBLEMS[reading.problem] : result === null ? WATCH_COMPARE_PROBLEMS.courte : null,
    gap: gapIndex >= 0 ? state.gap : null,
    gapIndex,
    canStep: (direction) => nextGapIndex(gaps.length, gapIndex, direction) !== null,
    step: (direction) => {
      const next = nextGapIndex(gaps.length, gapIndex, direction);
      if (next !== null) select(gaps[next]);
    },
    showAll: () => {
      resetCharts();
      change({ gap: null, focus: wholeFocus(result ? [...track, ...result.comparison.watchTrack] : track) });
    },
    focus: highlight.active ? null : state.focus,
  };
};
